// Microsoft Teams through the Bot Framework. Every call from Microsoft carries a signed token, checked against its published keys.
import { KapkaError } from '../errors.mjs';
import { nowIso } from '../time.mjs';
import { CHANNEL_NAMES, checkCode, codeIn, fromBase64, joinBytes, splitBlockquotes, splitMarked } from './base.mjs';
import { accepted, buttonValue, callProvider, cardUrl, download, hookUrl, isHostOf, needKeys, partsOf, readButton, readHttps, readJson, refuseFiles, rejected } from './sms.mjs';

/** @typedef {import('./base.mjs').ChannelAdapter} ChannelAdapter */

const METADATA = 'https://login.botframework.com/v1/.well-known/openidconfiguration';
const ISSUER = 'https://api.botframework.com';
const BOT_SCOPE = 'https://api.botframework.com/.default';
const DEFAULT_SERVICE = 'https://smba.trafficmanager.net/teams';
const ENV = ['TEAMS_APP_ID', 'TEAMS_APP_PASSWORD'];
const NAME = CHANNEL_NAMES.teams;
const MAX_TEXT = 28000;
const SKEW = 300;
const KEYS_FOR_MS = 24 * 3600 * 1000;
const KEYS_AGAIN_MS = 60 * 1000; // an unknown key asks for new ones, but strangers cannot make us ask all the time
const GUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const FILE_CARD = 'application/vnd.microsoft.teams.file.download.info';

const nowMs = () => Date.parse(nowIso());
const unb64u = (s) => (/^[\w-]+$/.test(s) ? fromBase64(s.replaceAll('-', '+').replaceAll('_', '/')) : null);
const jsonOf = (part) => {
  const bytes = unb64u(part);
  return bytes && readJson(bytes);
};
const sameUrl = (a, b) => typeof a === 'string' && typeof b === 'string' && a.replace(/\/+$/, '').toLowerCase() === b.replace(/\/+$/, '').toLowerCase();

/** Teams reads Markdown itself; only a tag must not become one. @param {string} text */
const safeMarkdown = (text) => text.replace(/<(?=[a-z/!?])/gi, '&lt;');

const wordsOf = (text) => String(text ?? '').replace(/<br\s*\/?>/gi, '\n').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/[ \t]{2,}/g, ' ').trim();

const plainOf = (html) => wordsOf(html.replace(/<\/(?:p|div|strong|blockquote|li)\s*>/gi, '\n').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, '')).replace(/[ \t]*\n\s*/g, '\n');
const flat = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

/**
 * The words of the sender, and apart from them the message that is answered. In `text` Teams mixes the two; the HTML form next to it marks the quote.
 * @param {any} activity @param {string} raw   the text without the mention of the bot @returns {{text:string, quoted:string|null}}
 */
function partsOfAnswer(activity, raw) {
  const all = Array.isArray(activity.attachments) ? activity.attachments : [];
  const html = all.map((a) => (a?.contentType === 'text/html' && typeof a.content === 'string' ? a.content : '')).find((s) => /<blockquote\b/i.test(s)) ?? (/<blockquote\b/i.test(raw) ? raw : null);
  if (html) {
    const { own, quote } = splitBlockquotes(html);
    const me = flat(activity.recipient?.name);
    const words = own.replace(/<span\b[^>]*schema\.skype\.com\/Mention[^>]*>([^<]*)<\/span>/gi, (_all, name) => (flat(name) === me ? ' ' : name));
    const rest = splitMarked(plainOf(words));
    return { text: rest.text, quoted: [plainOf(quote), rest.quoted].filter(Boolean).join('\n\n') || null };
  }
  const text = wordsOf(raw);
  // an answer without the HTML form: it carries only a shortened preview, so nobody can say where the other person's words end
  if (all.some((a) => a?.contentType === 'messageReference')) return { text: '', quoted: text || null };
  return splitMarked(text);
}

/**
 * `tenantId`: the tenant of a bot that belongs to one organisation (new bots are like that); without it the tenant of the message is tried, then the common one.
 * @param {{appId?:string, appPassword?:string, tenantId?:string, appUrl?:string, fetch?:typeof fetch}} [opts] @returns {ChannelAdapter}
 */
export function createTeamsChannel({ appId, appPassword, tenantId, appUrl, fetch = globalThis.fetch } = {}) {
  const ready = Boolean(appId && appPassword);
  let known = { keys: [], at: -Infinity };
  /** @type {Map<string, {token:string, until:number}>} */
  const tokens = new Map();

  async function loadKeys() {
    const get = (url) => callProvider({ fetch, name: NAME, url, method: 'GET', timeout: 5000 });
    const meta = (await get(METADATA)).data;
    const url = readHttps(meta?.jwks_uri);
    if (!url || !isHostOf(url.hostname, ['botframework.com'])) throw new KapkaError('upstream', 'the keys of Microsoft have no address');
    const { data } = await get(url.href);
    if (!Array.isArray(data?.keys)) throw new KapkaError('upstream', 'the keys of Microsoft cannot be read');
    known = { keys: data.keys, at: nowMs() };
  }

  async function keyFor(kid) {
    const find = () => known.keys.find((k) => k.kid === kid && k.kty === 'RSA');
    const age = nowMs() - known.at;
    if (age > KEYS_FOR_MS || age < 0 || (!find() && age > KEYS_AGAIN_MS)) await loadKeys();
    return find();
  }

  /** @param {string} header @param {any} activity @returns {Promise<string|null>} what is wrong */
  async function tokenProblem(header, activity) {
    const [, head, claims, signature] = /^Bearer ([\w-]+)\.([\w-]+)\.([\w-]+)$/i.exec(header.trim()) ?? [];
    const h = head ? jsonOf(head) : null;
    const c = claims ? jsonOf(claims) : null;
    const sig = signature ? unb64u(signature) : null;
    if (!h || !c || !sig || h.alg !== 'RS256' || typeof h.kid !== 'string') return 'bad_signature';
    const jwk = await keyFor(h.kid);
    if (!jwk) return 'bad_signature';
    const key = await crypto.subtle.importKey('jwk', { kty: 'RSA', n: jwk.n, e: jwk.e }, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']).catch(() => null);
    if (!key || !await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, sig, joinBytes([`${head}.${claims}`]))) return 'bad_signature';
    if (c.iss !== ISSUER) return 'bad_issuer';
    if (c.aud !== appId) return 'bad_audience';
    const now = nowMs() / 1000;
    if (typeof c.exp !== 'number' || c.exp + SKEW < now || (typeof c.nbf === 'number' && c.nbf - SKEW > now)) return 'too_old';
    if (!readHttps(activity.serviceUrl) || !sameUrl(c.serviceurl ?? c.serviceUrl, activity.serviceUrl)) return 'bad_service_url';
    // a key of another channel (a web chat, Skype) must not speak for Teams
    if (Array.isArray(jwk.endorsements) && !jwk.endorsements.includes('msteams')) return 'not_endorsed';
    return activity.channelId === 'msteams' ? null : 'not_teams';
  }

  /** @param {string|undefined} tenant @param {string} [scope] */
  async function tokenFor(tenant, scope = BOT_SCOPE) {
    const candidates = [...new Set([GUID.test(tenantId ?? '') ? tenantId : null, ...(tenantId ? [] : [GUID.test(tenant ?? '') ? tenant : null, 'botframework.com'])].filter(Boolean))];
    const kept = candidates.map((place) => tokens.get(`${place} ${scope}`)).find((x) => x && x.until > nowMs());
    if (kept) return kept.token;
    let error;
    for (const place of candidates) {
      try {
        const { data } = await callProvider({
          fetch, name: NAME, url: `https://login.microsoftonline.com/${place}/oauth2/v2.0/token`, form: { grant_type: 'client_credentials', client_id: appId, client_secret: appPassword, scope }, timeout: 6000,
        });
        if (typeof data?.access_token !== 'string') throw new KapkaError('upstream', 'Microsoft gave no token');
        tokens.set(`${place} ${scope}`, { token: data.access_token, until: nowMs() + Math.max(0, (Number(data.expires_in) || 3600) - 300) * 1000 });
        return data.access_token;
      } catch (e) {
        error = e;
        if (!['bad_request', 'needs_key', 'forbidden', 'not_found'].includes(e?.code)) break;
      }
    }
    if (error && ['bad_request', 'needs_key', 'forbidden', 'not_found'].includes(error.code)) {
      throw new KapkaError('needs_key', 'Microsoft refused the bot', { userMessage: 'Microsoft не приема TEAMS_APP_ID и TEAMS_APP_PASSWORD.' });
    }
    // a token is asked for before anything is sent, so this is a clear "not sent" also when Microsoft was silent
    throw new KapkaError('upstream', 'Microsoft gave no token', { userMessage: 'Няма връзка с Microsoft. Опитай пак след малко.', details: { retryable: true } });
  }

  return Object.freeze({
    kind: 'teams',
    supportsButtons: true,
    maxTextLength: MAX_TEXT,
    status: () => ({ status: ready ? 'работи' : 'нужен е ключ', name: NAME, kind: 'teams', env: ENV }),

    async setup(_channel, _secret, { public_url: base, pairing_code: code }) {
      needKeys(ready, NAME, ENV);
      const url = hookUrl(base, 'teams', NAME);
      return { channel_patch: { address: 'Тед' }, instructions_bg: `Сложи ${url} като Messaging endpoint на бота в Azure и добави бота в Teams. После му изпрати в личен чат: ${code}. В канал Teams дава само съобщенията, в които Тед е споменат. За да вижда всички, добави в манифеста на приложението разрешението ChannelMessage.Read.Group и собственикът на екипа да го приеме.` };
    },

    async verify(channel, input) {
      if (!input.from_id || !await checkCode(channel, input.code)) return { ok: false };
      return { ok: true, identity: { external_id: input.from_id, display_name: input.display_name ?? null, ...(input.tenant && { tenant: input.tenant }) } };
    },

    async parseWebhook({ headers, body }) {
      needKeys(ready, NAME, ENV);
      const activity = readJson(body);
      if (!activity) return rejected('bad_payload');
      const problem = await tokenProblem(headers.get('authorization') ?? '', activity);
      if (problem) return rejected(problem);

      const from = activity.from?.aadObjectId;
      const conversation = activity.conversation?.id;
      const tenant = activity.channelData?.tenant?.id ?? activity.conversation?.tenantId;
      if (activity.type !== 'message' || !from || !conversation || !activity.id || !tenant || activity.from.role === 'bot') return accepted({ reject_reason: 'not_for_us' });
      const personal = activity.conversation.conversationType === 'personal';
      const button = readButton(activity.value?.kapka);
      if (button) return accepted({ actions: [{ ...button, from_id: from, thread_key: conversation, external_id: String(activity.id), tenant }] });

      let raw = String(activity.text ?? '');
      const me = activity.recipient?.id;
      const mentions = (activity.entities ?? []).filter((x) => x.type === 'mention' && x.mentioned?.id === me && typeof x.text === 'string');
      for (const { text } of mentions) raw = raw.replaceAll(text, ' ');
      const { text, quoted } = partsOfAnswer(activity, raw.replace(/<\/?at[^>]*>/gi, ''));
      const name = activity.from.name || null;
      const code = personal && /^\s*\/start\s+\S/i.test(text) ? codeIn(text) : null;
      if (code) return accepted({ pairing: { code, from_id: from, tenant, ...(name && { display_name: name }) } });
      const attachments = (activity.attachments ?? []).flatMap((a) => {
        if (a.contentType === FILE_CARD && a.content?.downloadUrl) return [{ name: a.name ?? 'файл', mime: 'application/octet-stream', url: a.content.downloadUrl, tenant }];
        if (/^image\//.test(a.contentType ?? '') && a.contentUrl) return [{ name: a.name ?? 'снимка', mime: a.contentType, url: a.contentUrl, tenant, service_url: activity.serviceUrl }];
        return [];
      });
      if (!text && !quoted && !attachments.length) return accepted({ reject_reason: 'nothing_to_read' });
      return accepted({
        messages: [{
          kind: 'teams', external_id: String(activity.id), thread_key: conversation, from_id: from, from_name: name, to_ids: [activity.channelData?.channel?.id].filter(Boolean), subject: null, text, quoted, attachments,
          auth: { sender_verified: 'yes', signature_ok: true }, direct: personal || mentions.length > 0, ...(!personal && { shared: true }), at: Number.isNaN(Date.parse(activity.timestamp)) ? nowIso() : new Date(activity.timestamp).toISOString(), tenant,
          ...(activity.channelData?.channel?.name && { channel_name: activity.channelData.channel.name }), provider_ref: { service_url: activity.serviceUrl, tenant },
        }],
      });
    },

    async send(_channel, _secret, msg) {
      needKeys(ready, NAME, ENV);
      refuseFiles(msg, NAME); // a bot may only ask the person to accept a file, and nobody is there to answer the question
      const conversation = msg.thread_key;
      if (!conversation) throw new KapkaError('invalid_state', 'no conversation in Teams yet', { userMessage: 'Първо пиши на Тед в Teams. След това може да ти отговаря там.' });
      const service = msg.reply_ref?.service_url ?? DEFAULT_SERVICE;
      if (!readHttps(service)) throw new KapkaError('bad_request', 'a bad service address');
      const token = await tokenFor(msg.reply_ref?.tenant);
      const parts = partsOf(msg, (piece) => safeMarkdown(piece).length <= MAX_TEXT, NAME);
      if (!parts.length) throw new KapkaError('bad_request', 'an empty message');
      const actions = (msg.buttons ?? []).map((b) => {
        const url = b.action === 'open' ? cardUrl(appUrl, b.ref) : null;
        if (b.action === 'open') return url && { type: 'Action.OpenUrl', title: b.label, url };
        return { type: 'Action.Submit', title: b.label, data: { kapka: buttonValue(b) } };
      }).filter(Boolean);
      const card = { contentType: 'application/vnd.microsoft.card.adaptive', content: { $schema: 'http://adaptivecards.io/schemas/adaptive-card.json', type: 'AdaptiveCard', version: '1.4', body: [{ type: 'TextBlock', text: 'Избери:', wrap: true }], actions } };
      let id = '';
      for (const [i, part] of parts.entries()) {
        const res = await callProvider({
          fetch, name: NAME, url: `${service.replace(/\/+$/, '')}/v3/conversations/${encodeURIComponent(conversation)}/activities`, headers: { authorization: `Bearer ${token}` }, send: true,
          json: { type: 'message', textFormat: 'markdown', text: safeMarkdown(part), ...(i === parts.length - 1 && actions.length && { attachments: [card] }) },
        }).catch((e) => {
          if (e?.code === 'needs_key') tokens.clear();
          if (i === 0) throw e;
          return { lost: true }; // the beginning is already there
        });
        if (res.lost || !res.data?.id) return { external_id: id, status: 'unknown', thread_key: conversation };
        id = String(res.data.id);
      }
      return { external_id: id, status: 'sent', thread_key: conversation };
    },

    async fetchAttachment(_channel, _secret, ref) {
      needKeys(ready, NAME, ENV);
      const url = readHttps(ref.url);
      if (!url) throw new KapkaError('forbidden', 'the address of the file is not allowed');
      let headers;
      if (ref.service_url) { // a picture lies at the service itself
        if (url.hostname === readHttps(ref.service_url)?.hostname) headers = { authorization: `Bearer ${await tokenFor(ref.tenant)}` };
      } else if (isHostOf(url.hostname, ['sharepoint.com'])) {
        // until March 2027 the address alone is enough; after that the token of the file host is needed
        const token = await tokenFor(ref.tenant, `https://${url.hostname}/.default`).catch((e) => {
          if (!url.searchParams.has('tempauth')) throw e;
          return null;
        });
        if (token) headers = { authorization: `Bearer ${token}` };
      }
      const got = await download({ fetch, name: NAME, url: ref.url, ...(headers && { headers, keyHosts: [url.hostname] }) });
      return { bytes: got.bytes, mime: got.mime === 'application/octet-stream' ? ref.mime : got.mime };
    },

    /** A bot sees the channels of a team only after somebody writes to it there, so the picker stays empty and the id is written by hand. */
    listChannels: async () => [],
    teardown: async () => {}, // the address was written into Azure by hand
  });
}
