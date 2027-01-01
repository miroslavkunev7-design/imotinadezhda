// SMS through Twilio. This file also holds what all outside providers here share: one way to call them, one way to download, one way to turn Markdown into what they can show.
import { KapkaError } from '../errors.mjs';
import { nowIso } from '../time.mjs';
import { CHANNEL_NAMES, checkCode, checkSignature, cleanId, MAX_ATTACHMENT_BYTES } from './base.mjs';

/** @typedef {import('./base.mjs').ChannelAdapter} ChannelAdapter */

// ---------- calls to a provider ----------

/** The connection was never made, so nothing was sent for sure. Any other broken call may have done its work. */
const NEVER_LEFT = new Set(['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'UND_ERR_CONNECT_TIMEOUT']);

/** @param {string|null} value the Retry-After header, or a number of seconds @returns {number|undefined} seconds */
export function secondsOf(value) {
  if (value === null || value === undefined || value === '') return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.max(0, Math.ceil(seconds));
  const at = Date.parse(value);
  return Number.isNaN(at) ? undefined : Math.max(0, Math.ceil((at - Date.parse(nowIso())) / 1000));
}

const CODE_OF = { 400: 'bad_request', 401: 'needs_key', 403: 'forbidden', 404: 'not_found', 409: 'conflict', 413: 'payload_too_large', 422: 'bad_request', 429: 'rate_limited' };

/** A clear "no". The provider's own words stay out: they can repeat a key or a private text. @param {string} name @param {number} status @param {{retry_after?:number, code?:string|number}} [more] */
export function refusal(name, status, { retry_after: retryAfter, code } = {}) {
  const kind = CODE_OF[status] ?? 'upstream';
  const said = /^[\w.-]{1,60}$/.test(String(code ?? '')) ? `, ${code}` : '';
  const userMessage = {
    needs_key: `${name} не приема ключа. Провери го в настройките на сървъра.`, forbidden: `${name} не разрешава това.`, not_found: `${name} не намира получателя.`, bad_request: `${name} не прие съобщението.`,
    rate_limited: `${name} не приема толкова много съобщения наведнъж. Опитай пак след малко.`, payload_too_large: `Съобщението е твърде голямо за ${name}.`,
  }[kind];
  // Twilio: this number has sent STOP, and only a START from it opens the way again
  const stopped = String(code ?? '') === '21610' ? 'Този номер е пратил STOP и не приема съобщения от Тед. Отваря се пак, когато от него се прати START.' : null;
  return new KapkaError(stopped ? 'forbidden' : kind, `${name} refused (${status}${said})`, {
    ...((stopped ?? userMessage) && { userMessage: stopped ?? userMessage }), details: { retryable: status === 429, ...(retryAfter !== undefined && { retry_after: retryAfter }) },
  });
}

/**
 * One request. `send: true` marks a call that does something which must not happen twice: when nobody can know whether it did, the answer is {lost: true}.
 * A clear refusal is always a KapkaError, except for the statuses in `accept`.
 * @param {{fetch:typeof fetch, name:string, url:string, method?:string, headers?:Record<string, string>, json?:unknown, form?:Record<string, string>|FormData, body?:Uint8Array, timeout?:number, send?:boolean, accept?:number[]}} request
 * @returns {Promise<{lost:true}|{lost?:undefined, status:number, headers:Headers, text:string, data:any}>}
 */
export async function callProvider({ fetch, name, url, method = 'POST', headers = {}, json, form, body, timeout = 12000, send = false, accept = [] }) {
  const payload = json !== undefined ? JSON.stringify(json) : form instanceof FormData ? form : form ? new URLSearchParams(form) : body;
  let res = null;
  let text;
  try {
    // a redirect could carry the key and the message to another host
    res = await fetch(url, {
      method, headers: { accept: 'application/json', ...(json !== undefined && { 'content-type': 'application/json; charset=utf-8' }), ...headers }, ...(payload !== undefined && { body: payload }), redirect: 'error', signal: AbortSignal.timeout(timeout),
    });
    text = await res.text();
  } catch (e) {
    if (!res && NEVER_LEFT.has(e?.cause?.code ?? e?.code)) throw new KapkaError('upstream', `${name} cannot be reached`, { userMessage: `Няма връзка с ${name}.`, details: { retryable: true } });
    if (res && res.status >= 400 && res.status < 500) text = '';
    else if (send) return { lost: true };
    else throw new KapkaError(e?.name === 'TimeoutError' ? 'timeout' : 'upstream', `${name} did not answer`, { details: { retryable: true } });
  }
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    // some answers have no body, and an error page is no JSON
  }
  const { status } = res;
  if (res.ok || accept.includes(status)) return { status, headers: res.headers, text, data };
  if (status >= 500 || status === 408) {
    if (send) return { lost: true };
    throw new KapkaError('upstream', `${name} answered ${status}`, { userMessage: `${name} не работи в момента. Опитай пак след малко.`, details: { retryable: true } });
  }
  throw refusal(name, status, { retry_after: secondsOf(res.headers.get('retry-after') ?? data?.parameters?.retry_after), code: data?.code ?? data?.error_code ?? data?.name });
}

/** Only an https address of the open internet, by name. @param {unknown} url @returns {URL|null} */
export function readHttps(url) {
  if (typeof url !== 'string' || !URL.canParse(url)) return null;
  const u = new URL(url);
  const named = /\.[a-z][a-z0-9-]+$/i.test(u.hostname) && !/\.(?:local|localhost|internal|lan|home|arpa)$/i.test(u.hostname);
  return u.protocol === 'https:' && !u.username && !u.password && named ? u : null;
}
/** @param {string} host @param {string[]} domains */
export const isHostOf = (host, domains) => domains.some((d) => host === d || host.endsWith(`.${d}`));

/**
 * An attachment. `headers` (a key) go only to the hosts in `keyHosts`, also after a redirect.
 * @param {{fetch:typeof fetch, name:string, url:string, headers?:Record<string, string>, keyHosts?:string[], timeout?:number}} request @returns {Promise<{bytes:Uint8Array, mime:string}>}
 */
export async function download({ fetch, name, url, headers, keyHosts = [], timeout = 50000 }) {
  const failed = (why, code = 'upstream') => new KapkaError(code, `${name}: ${why}`, { userMessage: 'Прикаченият файл не може да бъде изтеглен.' });
  const signal = AbortSignal.timeout(timeout);
  let address = readHttps(url);
  try {
    for (let step = 0; step < 5; step++) {
      if (!address) throw failed('the address of the file is not allowed', 'forbidden');
      const res = await fetch(address.href, { method: 'GET', headers: headers && isHostOf(address.hostname, keyHosts) ? headers : {}, redirect: 'manual', signal });
      if (res.status >= 300 && res.status < 400) {
        await res.body?.cancel();
        const next = res.headers.get('location') ?? '';
        address = URL.canParse(next, address.href) ? readHttps(new URL(next, address.href).href) : null;
        continue;
      }
      if (!res.ok) {
        await res.body?.cancel();
        throw failed(`the file answered ${res.status}`, res.status === 404 || res.status === 410 ? 'not_found' : 'upstream');
      }
      const chunks = [];
      let size = 0;
      for await (const chunk of res.body ?? []) {
        size += chunk.length;
        if (size > MAX_ATTACHMENT_BYTES) throw failed('the file is too large', 'payload_too_large');
        chunks.push(chunk);
      }
      const bytes = new Uint8Array(size);
      let at = 0;
      for (const chunk of chunks) {
        bytes.set(chunk, at);
        at += chunk.length;
      }
      return { bytes, mime: (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase() || 'application/octet-stream' };
    }
    throw failed('too many redirects');
  } catch (e) {
    // the address can hold a key, so the original error is not passed on
    throw e instanceof KapkaError ? e : failed('the file did not come');
  }
}

/** @param {boolean} ready @param {string} name @param {string[]} env */
export function needKeys(ready, name, env) {
  if (!ready) throw new KapkaError('needs_key', `${name}: a key is not set`, { userMessage: `За ${name} са нужни: ${env.join(', ')}.` });
}

/** The address for webhooks. Providers refuse anything but https. @param {string} base @param {string} path @param {string} name */
export function hookUrl(base, path, name) {
  const root = String(base ?? '').replace(/\/+$/, '');
  if (!readHttps(root)) {
    throw new KapkaError('invalid_state', 'the public address is not https', { userMessage: `${name} трябва да стига до Тед през интернет. Задай KAPKA_PUBLIC_API_URL с адрес, който започва с https.` });
  }
  return `${root}/v1/hooks/${path}`;
}

/** The address of a card in the app, for real buttons; null when it is not known. @param {string|undefined} appUrl @param {string} ref */
export const cardUrl = (appUrl, ref) => (readHttps(appUrl) ? `${String(appUrl).replace(/\/+$/, '')}/#/approvals/${encodeURIComponent(ref)}` : null);

/** @param {string} reason */
export const rejected = (reason) => ({ ok: false, messages: [], actions: [], reject_reason: reason });
export const accepted = (more = {}) => ({ ok: true, messages: [], actions: [], ...more });

/** @param {Uint8Array} body @returns {any} an object, or null */
export function readJson(body) {
  try {
    const data = JSON.parse(new TextDecoder().decode(body));
    return data && typeof data === 'object' ? data : null;
  } catch {
    return null;
  }
}

/** The value of a button and back: "approve:apr_…". @param {{action:string, ref:string}} button */
export const buttonValue = ({ action, ref }) => `kapka:${action}:${ref}`;
/** @param {unknown} value @returns {{action:'approve'|'deny'|'handoff', approval_id:string}|null} */
export function readButton(value) {
  const found = /^kapka:(approve|deny|handoff):([\w-]{1,60})$/.exec(String(value ?? '').trim());
  return found ? { action: /** @type {any} */ (found[1]), approval_id: found[2] } : null;
}

/** @param {{files?:Array<object>}} msg @param {string} name */
export function refuseFiles(msg, name) {
  if (msg.files?.length) throw new KapkaError('bad_request', `${name} cannot carry files`, { userMessage: `През ${name} не мога да пратя файл. Изпрати го по имейл или го отвори в Тед.` });
}

// ---------- text ----------

const L = '[\\p{L}\\p{N}_]';
const ADDRESS = 'https?:\\/\\/(?:[^\\s()<>]|\\([^\\s()<>]*\\))+';
const INLINE = new RegExp([
  '`([^`\\n]+)`', `\\[([^\\]\\n]+)\\]\\((${ADDRESS}|mailto:[^\\s()<>]+)\\)`, `(${ADDRESS})`, '\\*\\*(?=\\S)(.+?)(?<=\\S)\\*\\*', `(?<!${L})__(?=\\S)(.+?)(?<=\\S)__(?!${L})`, '~~(?=\\S)(.+?)(?<=\\S)~~',
  `(?<![\\p{L}\\p{N}_*])\\*(?=[^\\s*])([^*\\n]*[^\\s*])\\*(?![\\p{L}\\p{N}_*])`, `(?<!${L})_(?=[^\\s_])([^_\\n]*[^\\s_])_(?!${L})`, '\\\\([\\\\`*_{}\\[\\]()#+.!~>|-])',
].join('|'), 'gu');

/** How one place shows Markdown. Every text goes through `text`, so nothing of the message can become a tag.
 * @typedef {{text:(s:string)=>string, code:(s:string)=>string, pre:(s:string)=>string, link:(label:string, url:string)=>string, bold:(s:string)=>string, italic:(s:string)=>string, strike:(s:string)=>string, heading:(s:string)=>string, quote:(s:string)=>string, newline?:string}} TextStyle */

function inline(text, style) {
  let out = '';
  let at = 0;
  for (const m of text.matchAll(INLINE)) {
    out += style.text(text.slice(at, m.index));
    at = m.index + m[0].length;
    const [all, code, label, url, bare, bold1, bold2, strike, italic1, italic2, escaped] = m;
    if (code !== undefined) out += style.code(code);
    else if (url !== undefined) out += style.link(label, url);
    else if (bare !== undefined) {
      const tail = /[.,;:!?'"]+$/.exec(bare)?.[0] ?? '';
      const clean = bare.slice(0, bare.length - tail.length);
      out += style.link(clean, clean) + style.text(tail);
    } else if (bold1 ?? bold2) out += style.bold(inline(bold1 ?? bold2, style));
    else if (strike !== undefined) out += style.strike(inline(strike, style));
    else if (italic1 ?? italic2) out += style.italic(inline(italic1 ?? italic2, style));
    else out += style.text(escaped ?? all);
  }
  return out + style.text(text.slice(at));
}

/** @param {string} markdown @param {TextStyle} style @returns {string} */
export function renderMarkdown(markdown, style) {
  const out = [];
  let fence = null;
  for (const line of String(markdown ?? '').replace(/\r\n?/g, '\n').split('\n')) {
    if (fence) {
      if (/^\s*```\s*$/.test(line)) {
        out.push(style.pre(fence.join('\n')));
        fence = null;
      } else fence.push(line);
      continue;
    }
    if (/^\s*```[^`]*$/.test(line)) {
      fence = [];
      continue;
    }
    if (/^\s*\|?(?:\s*:?-{3,}:?\s*\|)+\s*(?::?-{3,}:?\s*)?$/.test(line)) continue; // the line under the head of a table
    const heading = /^\s{0,3}#{1,6}\s+(.+?)\s*#*$/.exec(line);
    const quote = /^\s{0,3}>\s?(.*)$/.exec(line);
    const bullet = /^(\s*)[-*+]\s+(.*)$/.exec(line);
    const row = /^\s*\|(.+)\|\s*$/.exec(line);
    if (heading) out.push(style.heading(inline(heading[1].replace(/^\*\*(.+)\*\*$/, '$1'), style)));
    else if (/^\s{0,3}(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line)) out.push(style.text('———'));
    else if (quote) out.push(style.quote(inline(quote[1], style)));
    else if (bullet) out.push(`${bullet[1]}• ${inline(bullet[2], style)}`);
    else if (row) out.push(inline(row[1].split('|').map((c) => c.trim()).join(' | '), style));
    else out.push(inline(line, style));
  }
  if (fence) out.push(style.pre(fence.join('\n')));
  return out.join(style.newline ?? '\n');
}

const same = (s) => s;
/** @type {TextStyle} */
export const PLAIN = { text: same, code: same, pre: same, link: (label, url) => (label === url || url === `mailto:${label}` ? label : `${label} (${url})`), bold: same, italic: same, strike: same, heading: same, quote: (s) => `> ${s}` };

export const escapeHtml = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/**
 * Pieces that each fit, cut at an empty line, a line end or a space. A block of code that is cut stays a block of code in both pieces.
 * @param {string} text @param {(piece:string) => boolean} fits @returns {string[]}
 */
export function splitText(text, fits) {
  const pieces = [];
  let rest = String(text ?? '').trim();
  while (rest && !fits(rest)) {
    let low = 1;
    let high = rest.length;
    while (low < high) { // the longest beginning that fits; 4 signs stay free for the end of a block of code
      const middle = Math.ceil((low + high) / 2);
      if (fits(`${rest.slice(0, middle)}\n\`\`\``)) low = middle;
      else high = middle - 1;
    }
    let end = low;
    for (const mark of ['\n\n', '\n', ' ']) {
      const at = rest.lastIndexOf(mark, low);
      if (at > low / 2) {
        end = at;
        break;
      }
    }
    if (/[\ud800-\udbff]/.test(rest[end - 1]) && end > 1) end--; // never through the middle of a sign
    let piece = rest.slice(0, end).trimEnd();
    rest = rest.slice(end).replace(/^\s*\n|^ +/, '');
    if ((piece.match(/^\s*```/gm) ?? []).length % 2) {
      piece += '\n```';
      rest = `\`\`\`\n${rest}`;
      if (rest.length >= text.length + 4) break; // a limit smaller than the marks themselves
    }
    if (piece) pieces.push(piece);
  }
  if (rest) pieces.push(rest);
  return pieces;
}

const MAX_PARTS = 10;
/** The pieces to send. More than ten are never sent: to the owner the end is left in the app, to others nothing goes out. @param {{text:string, automatic?:boolean}} msg @param {(piece:string) => boolean} fits @param {string} name */
export function partsOf(msg, fits, name) {
  const parts = splitText(msg.text, fits);
  if (parts.length <= MAX_PARTS) return parts;
  if (!msg.automatic) throw tooLong(name);
  return [...parts.slice(0, MAX_PARTS - 1), 'Отговорът е много дълъг. Останалото е в приложението.'];
}
const tooLong = (name) => new KapkaError('payload_too_large', `the text is too long for ${name}`, { userMessage: `Текстът е твърде дълъг за ${name}. Направи го по-кратък.` });

const REST_IN_APP = '… (още в приложението)';
/** For a place that takes one short text. @param {{text:string, automatic?:boolean}} msg @param {number} max @param {string} name */
export function shortPlain(msg, max, name) {
  const text = renderMarkdown(msg.text, PLAIN).replace(/\n{3,}/g, '\n\n').trim();
  if (text.length <= max) return text;
  if (!msg.automatic) throw tooLong(name);
  return `${text.slice(0, max - REST_IN_APP.length).toWellFormed().trimEnd()}${REST_IN_APP}`;
}

// ---------- SMS ----------

const API = 'https://api.twilio.com/2010-04-01';
const ENV = ['SMS_ACCOUNT_SID', 'SMS_AUTH_TOKEN', 'SMS_FROM'];
const NAME = CHANNEL_NAMES.sms;
const MAX_TEXT = 1500;

/** What Twilio signs: the address, then every field with its value, sorted by name. @param {string} url @param {URLSearchParams} fields */
function signedText(url, fields) {
  const names = [...new Set(fields.keys())].sort();
  return url + names.map((name) => [...new Set(fields.getAll(name))].sort().map((value) => name + value).join('')).join('');
}

/** @param {{accountSid?:string, authToken?:string, from?:string, fetch?:typeof fetch}} [opts] @returns {ChannelAdapter} */
export function createSmsChannel({ accountSid, authToken, from, fetch = globalThis.fetch } = {}) {
  const ready = Boolean(accountSid && authToken && from);
  const authorization = () => `Basic ${btoa(`${accountSid}:${authToken}`)}`;

  async function sendText(to, text) {
    const res = await callProvider({
      fetch, name: NAME, url: `${API}/Accounts/${encodeURIComponent(accountSid)}/Messages.json`, headers: { authorization: authorization() }, form: { To: to, From: from, Body: text }, send: true,
    });
    return res.lost || typeof res.data?.sid !== 'string' ? { external_id: '', status: 'unknown', thread_key: to } : { external_id: res.data.sid, status: 'sent', thread_key: to };
  }

  return Object.freeze({
    kind: 'sms',
    supportsButtons: false,
    maxTextLength: MAX_TEXT,
    status: () => ({ status: ready ? 'работи' : 'нужен е ключ', name: NAME, kind: 'sms', env: ENV }),

    async setup(_channel, _secret, { public_url: base, pairing_code: code, input }) {
      needKeys(ready, NAME, ENV);
      const url = hookUrl(base, 'sms', NAME);
      const sent = await sendText(input.phone, `Код за Тед: ${code}. Важи 10 минути. Не го давай на никого.`);
      return {
        channel_patch: { address: from },
        instructions_bg: `${sent.status === 'sent' ? `Пратих код на ${input.phone}.` : `Не е сигурно дали кодът е стигнал до ${input.phone}. Ако не дойде до минута, започни отначало.`} Въведи го тук. За да получава Тед отговорите ти, в Twilio отвори номера ${from} и за входящи съобщения сложи този адрес с метод HTTP POST: ${url}`,
      };
    },

    /** The code went to that phone, so only that number is proven. */
    async verify(channel, input) {
      const target = cleanId('sms', channel.verify?.target);
      const given = input.from_id === undefined ? target : cleanId('sms', input.from_id);
      if (!target || given !== target || !await checkCode(channel, input.code)) return { ok: false };
      return { ok: true, identity: { external_id: target, display_name: input.display_name ?? null } };
    },

    async parseWebhook({ headers, body, url }) {
      needKeys(authToken, NAME, ENV);
      const fields = new URLSearchParams(new TextDecoder().decode(body));
      // behind a proxy the server can see http although Twilio called https; the signature decides which one is right
      const addresses = [...new Set([url.href, url.href.replace(/^http:/, 'https:')])];
      let problem = 'bad_signature';
      for (const address of addresses) {
        problem &&= await checkSignature({ secret: authToken, data: [signedText(address, fields)], signatures: [headers.get('x-twilio-signature') ?? ''], encoding: 'base64', hash: 'SHA-1' });
      }
      if (problem) return rejected(problem);
      const id = fields.get('MessageSid') ?? fields.get('SmsSid');
      const sender = fields.get('From')?.trim();
      if (accountSid && fields.get('AccountSid') !== accountSid) return rejected('other_account');
      if (!id || !sender || fields.get('Body') === null) return accepted(); // news about a message of ours
      const count = Math.min(Number(fields.get('NumMedia')) || 0, 10);
      const attachments = [];
      for (let i = 0; i < count; i++) {
        const address = fields.get(`MediaUrl${i}`);
        const mime = fields.get(`MediaContentType${i}`) || 'application/octet-stream';
        if (address) attachments.push({ name: `файл-${i + 1}.${mime.split('/')[1]?.replace(/[^a-z0-9]/gi, '') || 'bin'}`, mime, url: address });
      }
      const fromId = cleanId('sms', sender) ?? sender;
      return accepted({
        messages: [{
          kind: 'sms', external_id: id, thread_key: fromId, from_id: fromId, from_name: null, to_ids: [fields.get('To') ?? ''].filter(Boolean), subject: null, text: fields.get('Body'), quoted: null, attachments,
          auth: { sender_verified: 'yes', signature_ok: true }, direct: true, at: nowIso(),
        }],
      });
    },

    async send(_channel, _secret, msg) {
      needKeys(ready, NAME, ENV);
      refuseFiles(msg, NAME);
      const to = cleanId('sms', msg.to_id);
      if (!to) throw new KapkaError('bad_request', 'not a phone number', { userMessage: 'Това не е телефонен номер с код на държавата.' });
      return sendText(to, shortPlain(msg, MAX_TEXT, NAME));
    },

    async fetchAttachment(_channel, _secret, ref) {
      needKeys(ready, NAME, ENV);
      const address = readHttps(ref.url);
      if (!address || !isHostOf(address.hostname, ['twilio.com'])) throw new KapkaError('forbidden', 'the file is not at Twilio');
      const got = await download({ fetch, name: NAME, url: ref.url, headers: { authorization: authorization() }, keyHosts: ['api.twilio.com'] });
      return { bytes: got.bytes, mime: ref.mime || got.mime };
    },

    teardown: async () => {}, // the address was written into Twilio by hand
  });
}
