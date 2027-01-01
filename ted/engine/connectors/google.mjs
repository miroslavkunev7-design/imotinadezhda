// Gmail, Google Calendar, Drive, Docs with Sheets, and Contacts over their REST addresses, with the smallest scopes that do the work. A read-only connection gets a token that cannot write.
import { KapkaError } from '../errors.mjs';
import { extractText } from '../file-text.mjs';
import { sha256Hex } from '../secrets.mjs';
import { addMs, nowIso } from '../time.mjs';
import { PROVIDERS, checkAddresses, cleanText, expiry, needId, needText, needTime, newPkce, oneLine, readAddressList, shareRefresh, signinNeeded } from './base.mjs';

/** @typedef {import('../types.mjs').Connection} Connection */
/** @typedef {import('./base.mjs').Connector} Connector */
/** @typedef {import('./base.mjs').ConnectorEvent} ConnectorEvent */

const AUTH = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN = 'https://oauth2.googleapis.com/token';
const REVOKE = 'https://oauth2.googleapis.com/revoke';
const GMAIL = 'https://gmail.googleapis.com/gmail/v1/users/me';
const CALENDAR = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';
const DRIVE = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
const DOCS = 'https://docs.googleapis.com/v1/documents';
const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets';
const CONTACTS = 'https://people.googleapis.com/v1/people:searchContacts';
const TIMEOUT_MS = 25000;
const MAX_BYTES = 12 * 1024 * 1024;
const MAX_DRAFT = 4 * 1024 * 1024;
const MAX_TEXT = 25000;
const POLL_MAX = 50;

const scope = (name) => `https://www.googleapis.com/auth/${name}`;
/** `write_reads`: the writing scope reads too, so the reading one is not asked for next to it. Contacts are only read.
 * Drive alone never gets the right to touch what Kapka has not made; the owner gives that on purpose, by connecting google_docs for writing. */
const SCOPES = {
  gmail: { read: [scope('gmail.readonly')], write: [scope('gmail.compose')] },
  google_calendar: { read: [scope('calendar.events.readonly')], write: [scope('calendar.events')], write_reads: true },
  google_drive: { read: [scope('drive.readonly')], write: [scope('drive.file')] },
  google_docs: { read: [scope('documents.readonly'), scope('spreadsheets.readonly')], write: [scope('documents'), scope('spreadsheets')], write_reads: true },
  google_contacts: { read: [scope('contacts.readonly')], write: [] },
};
const wantedScopes = (provider, access) => {
  const { read, write, write_reads: both } = SCOPES[provider];
  return access !== 'read_write' ? read : both ? write : [...read, ...write];
};
const hasAll = (scopes, wanted) => wanted.every((s) => scopes?.includes(s));
const canRead = (provider, scopes) => hasAll(scopes, SCOPES[provider].read) || (SCOPES[provider].write_reads === true && hasAll(scopes, SCOPES[provider].write));
const canWrite = (provider, scopes) => SCOPES[provider].write.length > 0 && hasAll(scopes, SCOPES[provider].write);

// ---------- tools ----------

const S = (maxLength, description) => ({ type: 'string', maxLength, description });
const LIST = (description) => ({ type: 'array', items: { type: 'string', maxLength: 320 }, maxItems: 100, description });
const object = (properties, required = []) => ({ type: 'object', additionalProperties: false, properties, ...(required.length && { required }) });
const MAIL = { to: LIST('Recipients'), cc: LIST('Copies'), subject: S(500, 'Subject'), body_md: S(100000, 'Text of the letter'), reply_to_message_id: S(200, 'Id of the message this answers') };
const EVENT = {
  title: S(500, 'Title'), start: S(40, 'ISO 8601'), end: S(40, 'ISO 8601'), attendees: LIST('Addresses of the guests'), location: S(500, 'Place'), description: S(8000, 'Description'),
};

/** One change in a document or a table. */
export const EDIT = {
  file_id: S(200, 'File id'), mode: { type: 'string', enum: ['append', 'after', 'replace'], description: 'Only for a document' }, find: S(5000, 'The exact old text, only once in the document'), text: S(50000, 'The new text'),
  range: S(300, 'Cells of a table, A1 notation'), values: { type: 'array', maxItems: 500, items: { type: 'array', maxItems: 50, items: { type: ['string', 'number', 'boolean'] } }, description: 'Rows of cells' },
};

/** The tools of each kind of app; the simulated and the Microsoft apps have the same ones. */
export const AREA_TOOLS = {
  mail: {
    search: ['Search messages.', object({ query: S(500, 'Search words, Gmail syntax'), max: { type: 'integer', minimum: 1, maximum: 50 }, newer_than_days: { type: 'integer', minimum: 1, maximum: 3650 } }), true],
    read: ['Read one message or a whole thread.', object({ message_id: S(200, 'Message id'), thread_id: S(200, 'Thread id') }), true],
    draft: ['Create a draft. Nothing is sent.', object(MAIL, ['to', 'subject', 'body_md']), false],
    draft_read: ['Read a draft: its recipients, subject, text and hash.', object({ draft_id: S(200, 'Draft id') }, ['draft_id']), true],
    send: ['Send a letter or an existing draft. With draft_id only the draft whose hash is expected_hash is sent.', object({ draft_id: S(200, 'Draft id'), expected_hash: S(64, 'Hash from draft_read'), ...MAIL }), false],
  },
  calendar: {
    list: ['Events in a range, or one event by id.', object({ from: S(40, 'ISO 8601'), to: S(40, 'ISO 8601'), query: S(200, 'Search words'), event_id: S(1024, 'One event') }), true],
    create: ['Create an event. The guests get an invitation.', object(EVENT, ['title', 'start', 'end']), false],
    update: ['Change an event. The guests are told about it.', object({ event_id: S(1024, 'Event id'), expected_version: S(200, 'Version from the list'), ...EVENT }, ['event_id']), false],
  },
  drive: {
    search: ['Search files by name and content.', object({ query: S(300, 'Words'), max: { type: 'integer', minimum: 1, maximum: 50 } }), true],
    read: ['Read a file as text, or only its details.', object({ file_id: S(200, 'File id'), max_chars: { type: 'integer', minimum: 1000, maximum: 200000 }, details_only: { type: 'boolean' } }, ['file_id']), true],
    write: ['Create a document, or replace the whole content of one.', object({ file_id: S(200, 'File id'), name: S(300, 'Name'), content_md: S(200000, 'Content in Markdown'), folder_id: S(200, 'Folder'), expected_version: S(100, 'Version from drive.read') }, ['content_md']), false],
  },
  docs: {
    state: ['What one change would touch: the name, the old text or cells, and the version.', object(EDIT, ['file_id']), true],
    edit: ['Change one place in a document or some cells of a table. Only the version from docs.state is changed.', object({ ...EDIT, expected_version: S(200, 'Version from docs.state') }, ['file_id', 'expected_version']), false],
  },
  contacts: {
    search: ['Search the contacts by the beginning of a name, address or phone number.', object({ query: S(200, 'Name, address or number'), max: { type: 'integer', minimum: 1, maximum: 30 } }, ['query']), true],
  },
  home: {
    list: ['The devices of the home and their state.', object({ query: S(200, 'Words from the name') }), true],
    state: ['One device.', object({ device_id: S(200, 'Device id') }, ['device_id']), true],
    control: ['Change the state of one device.', object({ device_id: S(200, 'Device id'), action: S(40, 'What to do'), value: { type: 'number' }, expected_state: S(100, 'State from home.state') }, ['device_id', 'action']), false],
  },
};
const PREFIX = { gmail: 'gmail', google_calendar: 'calendar', google_drive: 'drive', google_docs: 'docs', google_contacts: 'contacts' };
const EVENTS_OF = { mail: ['mail.new'], calendar: ['event.changed'], drive: ['file.changed'], docs: [], contacts: [], home: [] };

/** @param {keyof typeof AREA_TOOLS} area @param {string} prefix */
export function areaParts(area, prefix) {
  const tools = Object.entries(AREA_TOOLS[area]).map(([verb, [description, schema, readOnly]]) => ({ name: `${prefix}.${verb}`, description, input_schema: schema, read_only: readOnly }));
  const shortcuts = Object.fromEntries(tools.map((t) => [t.name.split('.')[1], t.name]));
  return { tools, shortcuts, supported_events: EVENTS_OF[area] };
}

// ---------- letters ----------

const toBase64 = (bytes) => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};
const toBase64url = (bytes) => toBase64(bytes).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
const binaryOf = (base64) => atob(String(base64 ?? '').replaceAll('-', '+').replaceAll('_', '/').replace(/[\s=]+/g, ''));
const bytesOf = (binary) => Uint8Array.from(binary, (c) => c.charCodeAt(0));

/** Most text is UTF-8 whatever the header says; what is not valid UTF-8 is read as the header says. */
function decodeText(bytes, charset) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    try {
      return new TextDecoder(charset || 'windows-1251').decode(bytes);
    } catch {
      return new TextDecoder().decode(bytes);
    }
  }
}

/** RFC 2047 words. */
function decodeWords(value) {
  return value.replace(/(=\?[^?\s]+\?[bq]\?[^?]*\?=)\s+(?==\?[^?\s]+\?[bq]\?)/gi, '$1').replace(/=\?([^?\s]+)\?([bq])\?([^?]*)\?=/gi, (all, charset, kind, text) => {
    try {
      const binary = kind.toLowerCase() === 'b' ? binaryOf(text) : text.replaceAll('_', ' ').replace(/=([\da-f]{2})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
      return new TextDecoder(charset.split('*')[0]).decode(bytesOf(binary));
    } catch {
      return all;
    }
  });
}

function encodeWords(text) {
  if (/^[\x20-\x7e]*$/.test(text) && !text.includes('=?')) return text;
  const words = [];
  let part = '';
  for (const c of text) {
    if (new TextEncoder().encode(part + c).length > 42) {
      words.push(part);
      part = '';
    }
    part += c;
  }
  if (part) words.push(part);
  return words.map((w) => `=?UTF-8?B?${toBase64(new TextEncoder().encode(w))}?=`).join('\r\n ');
}

/** What is approved is what is sent: the text goes as it is, in UTF-8. */
function buildMime({ to, cc, subject, body, replyTo }) {
  const lines = [
    `To: ${to.join(',\r\n ')}`, ...(cc.length ? [`Cc: ${cc.join(',\r\n ')}`] : []), `Subject: ${encodeWords(oneLine(subject, 500))}`,
    ...(replyTo?.id ? [`In-Reply-To: ${replyTo.id}`, `References: ${[...replyTo.references, replyTo.id].join('\r\n ')}`] : []),
    'MIME-Version: 1.0', 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '',
    toBase64(new TextEncoder().encode(body.replace(/\r\n?|\n/g, '\r\n'))).replace(/.{76}(?=.)/g, '$&\r\n'), '',
  ];
  return new TextEncoder().encode(lines.join('\r\n'));
}

/** Headers and body of one MIME part, from a string of bytes. */
function splitPart(binary) {
  const end = /\r?\n\r?\n/.exec(binary);
  const head = (end ? binary.slice(0, end.index) : binary).replace(/\r?\n[ \t]+/g, ' ');
  const headers = head.split(/\r?\n/).map((line) => /^([^\s:]+)[ \t]*:(.*)$/.exec(line)).filter(Boolean).map((m) => [m[1].toLowerCase(), decodeText(bytesOf(m[2].trim()))]);
  return { headers, body: end ? binary.slice(end.index + end[0].length) : '' };
}

const all = (headers, name) => headers.filter(([n]) => n === name).map(([, v]) => v);

/** The plain text of a letter; HTML only when there is no plain text. */
async function textOf({ headers, body }, depth = 0) {
  const type = all(headers, 'content-type')[0] ?? 'text/plain';
  const kind = type.split(';')[0].trim().toLowerCase();
  if (kind.startsWith('multipart/') && depth < 8) {
    const boundary = /boundary\s*=\s*(?:"([^"]+)"|([^\s;]+))/i.exec(type);
    if (!boundary) return '';
    const pieces = `\n${body}`.split(`\n--${boundary[1] ?? boundary[2]}`).slice(1, 100).filter((p) => !p.startsWith('--')).map((p) => splitPart(p.replace(/^[^\n]*\n/, '')));
    const texts = [];
    for (const piece of pieces) texts.push({ html: /^text\/html/i.test(all(piece.headers, 'content-type')[0] ?? ''), text: await textOf(piece, depth + 1) });
    const plain = texts.filter((t) => t.text && !t.html);
    return (plain.length ? plain : texts.filter((t) => t.text)).map((t) => t.text).join('\n\n');
  }
  if (!kind.startsWith('text/') || /^attachment/i.test(all(headers, 'content-disposition')[0] ?? '')) return '';
  const encoding = (all(headers, 'content-transfer-encoding')[0] ?? '').trim().toLowerCase();
  let binary = body;
  try {
    if (encoding === 'base64') binary = binaryOf(body);
    else if (encoding === 'quoted-printable') binary = body.replace(/=\r?\n/g, '').replace(/=([\da-f]{2})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
  } catch {
    return '';
  }
  const bytes = bytesOf(binary);
  if (kind === 'text/html') return (await extractText(bytes, 'text/html')) ?? '';
  return decodeText(bytes, /charset\s*=\s*"?([\w-]+)/i.exec(type)?.[1]);
}

const attachmentNames = (binary) => [...binary.matchAll(/^content-disposition:[ \t]*attachment\b(?:[^\r\n]|\r?\n[ \t])*/gim)].map((m) => /filename\*?\s*=\s*(?:"([^"]*)"|([^\s;]+))/i.exec(m[0])).map((m) => oneLine(decodeWords(decodeText(bytesOf(m?.[1] ?? m?.[2] ?? 'файл без име'.replace(/[^\x00-\xff]/g, '?')))), 200));

// ---------- the connector ----------

/**
 * One connector for one of the apps; `provider` says which (gmail when it is not given). createGoogleConnectors makes them all.
 * @param {{provider?:'gmail'|'google_calendar'|'google_drive'|'google_docs'|'google_contacts', clientId?:string, clientSecret?:string, fetch?:typeof fetch}} opts @returns {Connector}
 */
export function createGoogleConnector({ provider = 'gmail', clientId, clientSecret, fetch = globalThis.fetch }) {
  if (!SCOPES[provider]) throw new KapkaError('internal', `not a Google app: ${provider}`);
  const { area, title_bg: title } = PROVIDERS[provider];
  const parts = areaParts(area, PREFIX[provider]);
  const ready = Boolean(clientId && clientSecret);

  function status() {
    if (ready) return { status: /** @type {const} */ ('работи'), name: title, kind: 'connector' };
    return { status: /** @type {const} */ ('нужен е ключ'), name: title, kind: 'connector', detail: 'Трябват ключове от Google Cloud.', env: ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'] };
  }

  /** One request. Never repeats itself: a lost answer to a letter does not mean the letter was not sent. */
  async function http(url, init, signal) {
    const limit = AbortSignal.any([AbortSignal.timeout(TIMEOUT_MS), ...(signal ? [signal] : [])]);
    try {
      const response = await fetch(url, { ...init, signal: limit });
      const size = Number(response.headers.get('content-length'));
      if (size > MAX_BYTES) {
        void response.body?.cancel().catch(() => {});
        throw new KapkaError('payload_too_large', 'the answer is too large');
      }
      return { status: response.status, ok: response.ok, headers: response.headers, bytes: await readLimited(response) };
    } catch (e) {
      if (e instanceof KapkaError) throw e;
      if (limit.aborted) throw new KapkaError('timeout', 'Google did not answer in time');
      throw new KapkaError('upstream', 'Google cannot be reached', { details: { reason: 'network' } });
    }
  }

  async function readLimited(response) {
    const chunks = [];
    let size = 0;
    for await (const chunk of response.body ?? []) {
      size += chunk.length;
      if (size > MAX_BYTES) throw new KapkaError('payload_too_large', 'the answer is too large');
      chunks.push(chunk);
    }
    const out = new Uint8Array(size);
    let at = 0;
    for (const chunk of chunks) {
      out.set(chunk, at);
      at += chunk.length;
    }
    return out;
  }

  const json = (bytes) => {
    try {
      return JSON.parse(new TextDecoder().decode(bytes));
    } catch {
      return null;
    }
  };

  function failure({ status: code, bytes }) {
    const error = json(bytes)?.error;
    const reason = [error?.errors?.[0]?.reason, error?.details?.find?.((d) => typeof d?.reason === 'string')?.reason, error?.status].find((r) => /^[\w.]{1,60}$/.test(r ?? '')) ?? '';
    const make = (kind, userMessage) => new KapkaError(kind, `Google answered ${code} ${reason}`.trim(), { ...(userMessage && { userMessage }), details: { http_status: code, ...(reason && { reason }) } });
    if (code === 401) return signinNeeded(`Google answered 401 ${reason}`.trim());
    if (code === 429 || /ratelimit|quota|dailylimit/i.test(reason)) return make('rate_limited', 'Google казва, че заявките са твърде много. Опитай пак след малко.');
    if (/insufficient_?(?:authentication_?)?(?:permissions|scopes?)$|ACCESS_TOKEN_SCOPE_INSUFFICIENT/i.test(reason)) return make('forbidden', `Google не е дал това право. Свържи ${title} отново и отбележи всички полета.`);
    if (reason === 'domainPolicy') return make('forbidden', 'Администраторът на твоя домейн не разрешава това приложение.');
    if (reason === 'appNotAuthorizedToFile') return make('forbidden', 'Тед може да променя само документи, които сам е създал.');
    if (reason === 'exportSizeLimitExceeded') return make('payload_too_large', 'Документът е твърде голям, за да го прочета.');
    if (code === 403) return make('forbidden', 'Google отказа достъп до това.');
    if (code === 404 || (code === 410 && reason === 'deleted')) return make('not_found');
    if (code === 409 || code === 412) return make('conflict', 'Междувременно това се е променило. Провери го и опитай пак.');
    if (code === 400) return make('bad_request', 'Google не прие заявката. Провери данните.');
    return make('upstream');
  }

  async function raw(secret, url, { method = 'GET', headers = {}, body, signal } = {}) {
    const answer = await http(url, { method, headers: { ...headers, authorization: `Bearer ${secret.access_token}` }, body }, signal);
    if (!answer.ok) throw failure(answer);
    return answer;
  }

  async function api(secret, url, { query = {}, body, ...init } = {}) {
    const u = new URL(url);
    for (const [name, value] of Object.entries(query)) {
      for (const one of Array.isArray(value) ? value : [value]) if (one !== undefined && one !== null) u.searchParams.append(name, String(one));
    }
    const answer = await raw(secret, u.href, { ...init, ...(body !== undefined && { body: JSON.stringify(body), headers: { 'content-type': 'application/json', ...init.headers } }) });
    const value = json(answer.bytes);
    if (value === null) throw new KapkaError('upstream', 'Google gave an answer that is not JSON', { details: { reason: 'unreadable' } });
    return value;
  }

  // ---------- Gmail ----------

  const headerOf = (message, name) => message.payload?.headers?.find((h) => h?.name?.toLowerCase() === name)?.value ?? '';

  function brief(m, account) {
    const link = gmailLink(headerOf(m, 'message-id'), account);
    return {
      ...(link && { link }), message_id: m.id, thread_id: m.threadId, from: oneLine(headerOf(m, 'from'), 300), to: oneLine(headerOf(m, 'to'), 500), subject: oneLine(headerOf(m, 'subject'), 500),
      date: Number(m.internalDate) ? new Date(Number(m.internalDate)).toISOString() : null, unread: (m.labelIds ?? []).includes('UNREAD'), snippet: cleanText(m.snippet, 500),
    };
  }

  const metadata = (secret, id, signal) => api(secret, `${GMAIL}/messages/${needId(id, 'message_id')}`, {
    query: { format: 'metadata', metadataHeaders: ['From', 'To', 'Reply-To', 'Subject', 'Message-ID', 'References'] }, signal,
  });

  /** A few at a time, in the same order. A message that has just been deleted is left out. */
  async function briefs(secret, ids, signal) {
    const out = [];
    for (let i = 0; i < ids.length; i += 5) {
      out.push(...await Promise.all(ids.slice(i, i + 5).map((id) => metadata(secret, id, signal).catch((e) => {
        if (e?.code === 'not_found') return null;
        throw e;
      }))));
    }
    return out.filter(Boolean);
  }

  async function mailSearch(secret, input, { signal, account }) {
    const query = [input.query ?? ''];
    if (input.newer_than_days) query.push(`after:${Math.floor(Date.parse(addMs(nowIso(), -input.newer_than_days * 86400000)) / 1000)}`);
    const found = await api(secret, `${GMAIL}/messages`, { query: { q: query.join(' ').trim(), maxResults: input.max ?? 20 }, signal });
    const items = (await briefs(secret, (found.messages ?? []).map((m) => m.id), signal)).map((m) => brief(m, account));
    return { ok: true, text: mailListText(items, Boolean(found.nextPageToken)), data: { items } };
  }

  async function partsText(payload) {
    const texts = { plain: [], html: [], files: [] };
    const queue = [payload];
    for (let n = 0; queue.length && n < 500; n++) {
      const p = queue.shift();
      if (!p) continue;
      queue.unshift(...(p.parts ?? []));
      if (p.filename) texts.files.push(oneLine(p.filename, 200));
      else if (p.body?.data && /^text\/(?:plain|html)/i.test(p.mimeType ?? '')) {
        const bytes = bytesOf(binaryOf(p.body.data));
        const charset = /charset\s*=\s*"?([\w-]+)/i.exec(p.headers?.find((h) => h?.name?.toLowerCase() === 'content-type')?.value ?? '')?.[1];
        const text = decodeText(bytes, charset);
        if (/html/i.test(p.mimeType)) texts.html.push((await extractText(new TextEncoder().encode(text), 'text/html')) ?? '');
        else texts.plain.push(text);
      }
    }
    return { text: (texts.plain.some((t) => t.trim()) ? texts.plain : texts.html).join('\n\n').trim(), files: texts.files };
  }

  async function mailRead(secret, input, { signal, account }) {
    if (Boolean(input.message_id) === Boolean(input.thread_id)) throw new KapkaError('bad_request', 'give message_id or thread_id', { userMessage: 'Трябва точно едно от двете: писмо или разговор.' });
    const messages = input.message_id
      ? [await api(secret, `${GMAIL}/messages/${needId(input.message_id, 'message_id')}`, { query: { format: 'full' }, signal })]
      : (await api(secret, `${GMAIL}/threads/${needId(input.thread_id, 'thread_id')}`, { query: { format: 'full' }, signal })).messages ?? [];
    const items = [];
    for (const m of messages.slice(-30)) items.push({ ...brief(m, account), cc: oneLine(headerOf(m, 'cc'), 500), reply_to: oneLine(headerOf(m, 'reply-to') || headerOf(m, 'from'), 300), ...(await partsText(m.payload)) });
    return { ok: true, text: mailText(items), data: { items: items.map((m) => ({ ...m, text: m.text.slice(0, 2000) })) } };
  }

  async function replyContext(secret, id, signal) {
    const m = await metadata(secret, id, signal);
    const ids = (value) => value.match(/<[^<>\s]{1,300}>/g) ?? [];
    return { thread_id: m.threadId, id: ids(headerOf(m, 'message-id'))[0] ?? null, references: ids(headerOf(m, 'references')).slice(-20), subject: oneLine(headerOf(m, 'subject'), 480) };
  }

  /** The `Message` of a new letter. */
  async function compose(secret, input, signal) {
    const [to, cc] = [checkAddresses(input.to), checkAddresses(input.cc)];
    if (!to.length) throw new KapkaError('bad_request', 'no recipient', { userMessage: 'Няма получател.' });
    const replyTo = input.reply_to_message_id ? await replyContext(secret, input.reply_to_message_id, signal) : null;
    const subject = input.subject?.trim() ? input.subject : replyTo ? replyTo.subject.replace(/^(?!re:)/i, 'Re: ') : '';
    const mime = buildMime({ to, cc, subject, body: needText(input.body_md, 'текст на писмото'), replyTo });
    return { raw: toBase64url(mime), ...(replyTo && { threadId: replyTo.thread_id }) };
  }

  async function readDraft(secret, id, signal) {
    const draft = await api(secret, `${GMAIL}/drafts/${needId(id, 'draft_id')}`, { query: { format: 'raw' }, signal });
    const source = draft.message?.raw;
    if (typeof source !== 'string' || !source) throw new KapkaError('upstream', 'the draft has no content');
    const binary = binaryOf(source);
    const part = splitPart(binary);
    const recipients = (name) => [...new Set(all(part.headers, name).flatMap(readAddressList))];
    return {
      raw: source, thread_id: draft.message.threadId, hash: await sha256Hex(source), to: recipients('to'), cc: recipients('cc'), bcc: recipients('bcc'),
      subject: oneLine(decodeWords(all(part.headers, 'subject')[0] ?? ''), 500), text: cleanText(await textOf(part), 100000), files: attachmentNames(binary),
    };
  }

  async function mailSend(secret, input, { signal }) {
    if (!input.draft_id) {
      const sent = await api(secret, `${GMAIL}/messages/send`, { method: 'POST', body: await compose(secret, input, signal), signal });
      return { ok: true, text: 'Писмото е изпратено.', data: { message_id: sent.id, thread_id: sent.threadId } };
    }
    const draft = await readDraft(secret, input.draft_id, signal);
    if (!input.expected_hash || draft.hash !== input.expected_hash) return DRAFT_CHANGED;
    if (draft.raw.length > MAX_DRAFT) return { ok: false, text: 'Черновата е твърде голяма (прикачени файлове). Изпрати я от Gmail.' };
    // the checked content goes with the request, so an edit in this very second cannot slip in
    const sent = await api(secret, `${GMAIL}/drafts/send`, { method: 'POST', body: { id: input.draft_id, message: { raw: draft.raw, ...(draft.thread_id && { threadId: draft.thread_id }) } }, signal });
    return { ok: true, text: 'Черновата е изпратена.', data: { message_id: sent.id, thread_id: sent.threadId } };
  }

  const mail = {
    search: mailSearch,
    read: mailRead,
    async draft(secret, input, { signal }) {
      const draft = await api(secret, `${GMAIL}/drafts`, { method: 'POST', body: { message: await compose(secret, input, signal) }, signal });
      return { ok: true, text: `Черновата е записана. draft_id: ${draft.id}`, data: { draft_id: draft.id, message_id: draft.message?.id } };
    },
    async draft_read(secret, input, { signal }) {
      const { raw: _raw, thread_id: _thread, ...draft } = await readDraft(secret, input.draft_id, signal);
      return { ok: true, text: draftText(draft), data: draft };
    },
    send: mailSend,
  };

  /** cursor = "<historyId>.<seconds>"; the time is used only when Google has forgotten the history. */
  async function pollMail(secret, cursor) {
    const seconds = Math.floor(Date.parse(nowIso()) / 1000);
    if (cursor === null) return { cursor: `${(await api(secret, `${GMAIL}/profile`)).historyId}.${seconds}`, events: [] };
    const [from, since] = cursor.split('.');
    let ids;
    let next;
    try {
      const page = await api(secret, `${GMAIL}/history`, { query: { startHistoryId: from, historyTypes: 'messageAdded', labelId: 'INBOX', maxResults: 100 } });
      const taken = [];
      ids = new Set();
      for (const record of page.history ?? []) {
        if (ids.size >= POLL_MAX) break;
        for (const { message } of record.messagesAdded ?? []) if (message?.id && !(message.labelIds ?? []).some((l) => l === 'SENT' || l === 'DRAFT')) ids.add(message.id);
        taken.push(record.id);
      }
      const complete = !page.nextPageToken && taken.length === (page.history ?? []).length;
      next = complete ? page.historyId : taken.at(-1) ?? page.historyId;
    } catch (e) {
      if (e?.code !== 'not_found') throw e;
      next = (await api(secret, `${GMAIL}/profile`)).historyId;
      const found = await api(secret, `${GMAIL}/messages`, { query: { q: `in:inbox after:${Number(since) || seconds}`, maxResults: POLL_MAX } });
      ids = new Set((found.messages ?? []).map((m) => m.id).reverse());
    }
    const messages = (await briefs(secret, [...ids])).filter((m) => (m.labelIds ?? []).includes('INBOX'));
    return { cursor: `${next}.${seconds}`, events: messages.map((m) => mailEvent(brief(m))) };
  }

  // ---------- Calendar ----------

  const eventUrl = (id) => `${CALENDAR}/${encodeURIComponent(needId(id, 'event_id'))}`;

  function readEvent(e) {
    const video = e.hangoutLink ?? e.conferenceData?.entryPoints?.find((p) => p?.entryPointType === 'video')?.uri;
    return {
      event_id: e.id, title: oneLine(e.summary, 500), start: e.start?.dateTime ?? e.start?.date ?? null, end: e.end?.dateTime ?? e.end?.date ?? null, all_day: Boolean(e.start?.date),
      attendees: (e.attendees ?? []).filter((a) => a?.email && !a.resource).map((a) => ({ email: a.email, name: oneLine(a.displayName, 200) || null, status: a.responseStatus ?? null, self: a.self === true })),
      organizer: e.organizer?.email ?? null, location: oneLine(e.location, 500) || null, description: cleanText(e.description, 4000) || null, join_url: video ?? null,
      status: e.status, version: e.etag, updated: e.updated ?? null, guests_hidden: e.attendeesOmitted === true,
    };
  }

  const eventBody = (input) => ({
    ...(input.title !== undefined && { summary: oneLine(input.title, 500) }),
    ...(input.start !== undefined && { start: { dateTime: needTime(input.start, 'начало'), date: null } }),
    ...(input.end !== undefined && { end: { dateTime: needTime(input.end, 'край'), date: null } }),
    ...(input.location !== undefined && { location: oneLine(input.location, 500) }),
    ...(input.description !== undefined && { description: cleanText(input.description, 8000) }),
  });

  const calendar = {
    async list(secret, input, { signal }) {
      if (input.event_id) {
        const event = readEvent(await api(secret, eventUrl(input.event_id), { signal }));
        return { ok: true, text: eventsText([event], false), data: { items: [event] } };
      }
      const [timeMin, timeMax] = [needTime(input.from, 'начало'), needTime(input.to, 'край')];
      if (timeMax <= timeMin) throw new KapkaError('bad_request', 'an empty range', { userMessage: 'Краят трябва да е след началото.' });
      const items = [];
      let pageToken;
      do {
        const page = await api(secret, CALENDAR, { query: { timeMin, timeMax, singleEvents: true, orderBy: 'startTime', maxResults: 250, q: input.query || undefined, pageToken }, signal });
        items.push(...(page.items ?? []).filter((e) => e.status !== 'cancelled').map(readEvent));
        pageToken = page.nextPageToken;
      } while (pageToken && items.length < 500);
      return { ok: true, text: eventsText(items, Boolean(pageToken)), data: { items } };
    },
    async create(secret, input, { signal, idempotency_key: key }) {
      needText(input.title, 'заглавие');
      needText(input.start, 'начало');
      needText(input.end, 'край');
      if (needTime(input.end, 'край') <= needTime(input.start, 'начало')) throw new KapkaError('bad_request', 'the end is before the start', { userMessage: 'Краят трябва да е след началото.' });
      const attendees = checkAddresses(input.attendees).map((email) => ({ email }));
      // the same call gives the same id, so a second try cannot make a second event (hex letters are inside base32hex)
      const id = `k${(await sha256Hex(`kapka-event:${key}`)).slice(0, 40)}`;
      const body = { id, ...eventBody(input), ...(attendees.length && { attendees }) };
      let event;
      try {
        event = await api(secret, CALENDAR, { method: 'POST', query: { sendUpdates: attendees.length ? 'all' : 'none' }, body, signal });
      } catch (e) {
        if (e?.code !== 'conflict') throw e;
        event = await api(secret, eventUrl(id), { signal });
      }
      const saved = readEvent(event);
      return { ok: true, text: `Събитието е записано. ${eventsText([saved], false)}`, data: { items: [saved] } };
    },
    async update(secret, input, { signal }) {
      const old = await api(secret, eventUrl(input.event_id), { signal });
      if (input.expected_version !== undefined && old.etag !== input.expected_version) return EVENT_CHANGED;
      const body = eventBody(input);
      if (input.attendees !== undefined) {
        // the list is replaced as a whole, so the answers of the guests who stay are kept
        const before = new Map((old.attendees ?? []).map((a) => [String(a.email).toLowerCase(), a]));
        body.attendees = checkAddresses(input.attendees).map((email) => before.get(email) ?? { email });
      }
      if (!Object.keys(body).length) throw new KapkaError('bad_request', 'nothing to change', { userMessage: 'Няма какво да се промени.' });
      const guests = Boolean(old.attendees?.length || body.attendees?.length);
      const event = readEvent(await api(secret, eventUrl(input.event_id), { method: 'PATCH', headers: { 'if-match': old.etag }, query: { sendUpdates: guests ? 'all' : 'none' }, body, signal }));
      return { ok: true, text: `Събитието е променено. ${eventsText([event], false)}`, data: { items: [event] } };
    },
  };

  /** cursor = the time of the last seen change. */
  async function pollCalendar(secret, cursor) {
    const now = nowIso();
    if (cursor === null) return { cursor: now, events: [] };
    let page;
    try {
      page = await api(secret, CALENDAR, { query: { updatedMin: cursor, orderBy: 'updated', showDeleted: true, maxResults: 250 } });
    } catch (e) {
      if (e?.details?.http_status === 410) return { cursor: now, events: [] }; // too long ago: begin anew
      throw e;
    }
    const items = (page.items ?? []).map(readEvent);
    const last = items.map((e) => e.updated).filter(Boolean).sort().at(-1);
    // a little overlap: a change can appear a moment later than its own time, and the same change is recognised by its ref
    const quiet = addMs(now, -10 * 60000);
    const next = page.nextPageToken ? last ?? cursor : [cursor, quiet, last ?? ''].sort().at(-1);
    return { cursor: next, events: items.map(calendarEvent) };
  }

  // ---------- Drive ----------

  const FILE = 'id,name,mimeType,size,modifiedTime,version,webViewLink,trashed,shared';
  const fileUrl = (id) => `${DRIVE}/files/${needId(id, 'file_id')}`;
  const readFile = (f) => ({ file_id: f.id, name: oneLine(f.name, 300), mime: f.mimeType, size: f.size === undefined ? null : Number(f.size), modified: f.modifiedTime ?? null, version: f.version ?? null, link: f.webViewLink ?? null, shared: typeof f.shared === 'boolean' ? f.shared : null });
  const quote = (s) => s.replace(/[\\']/g, '\\$&');
  const EXPORT = { 'application/vnd.google-apps.document': 'text/markdown', 'application/vnd.google-apps.spreadsheet': 'text/csv', 'application/vnd.google-apps.presentation': 'text/plain' };

  const drive = {
    async search(secret, input, { signal }) {
      const words = quote(needText(input.query, 'какво да търся', 300).trim());
      const found = await api(secret, `${DRIVE}/files`, {
        query: { q: `(name contains '${words}' or fullText contains '${words}') and trashed = false`, pageSize: input.max ?? 20, fields: `nextPageToken,files(${FILE})`, supportsAllDrives: true, includeItemsFromAllDrives: true }, signal,
      });
      const items = (found.files ?? []).map(readFile);
      return { ok: true, text: filesText(items, Boolean(found.nextPageToken)), data: { items } };
    },
    async read(secret, input, { signal }) {
      const meta = await api(secret, fileUrl(input.file_id), { query: { fields: FILE, supportsAllDrives: true }, signal });
      const file = readFile(meta);
      if (input.details_only) return { ok: true, text: filesText([file], false), data: { file } };
      const as = EXPORT[meta.mimeType];
      if (!as && /^application\/vnd\.google-apps\./.test(meta.mimeType)) return { ok: false, text: `„${file.name}“ не е документ с текст.`, data: { file } };
      if (!as && file.size > MAX_BYTES) return { ok: false, text: `„${file.name}“ е твърде голям, за да го прочета.`, data: { file } };
      const u = new URL(as ? `${fileUrl(input.file_id)}/export` : fileUrl(input.file_id));
      if (as) u.searchParams.set('mimeType', as);
      else for (const [k, v] of [['alt', 'media'], ['supportsAllDrives', 'true']]) u.searchParams.set(k, v);
      const { bytes } = await raw(secret, u.href, { signal });
      const text = as ? new TextDecoder().decode(bytes) : await extractText(bytes, meta.mimeType);
      if (text === null || text === undefined) return { ok: false, text: `Не мога да прочета „${file.name}“ като текст.`, data: { file } };
      return { ok: true, ...fileText(file, text, input.max_chars ?? MAX_TEXT, meta.mimeType === 'application/vnd.google-apps.spreadsheet') };
    },
    async write(secret, input, { signal }) {
      const content = needText(input.content_md, 'съдържание', 1000000);
      const doc = 'application/vnd.google-apps.document';
      let mime = 'text/markdown';
      let metadataPart;
      if (input.file_id) {
        const old = await api(secret, fileUrl(input.file_id), { query: { fields: FILE, supportsAllDrives: true }, signal });
        if (input.expected_version !== undefined && String(old.version) !== input.expected_version) return FILE_CHANGED;
        if (old.mimeType !== doc && !/^text\//.test(old.mimeType)) return { ok: false, text: `„${oneLine(old.name, 300)}“ не е текстов документ. Не го променям, за да не го разваля.` };
        if (old.mimeType !== doc) mime = old.mimeType;
        metadataPart = input.name ? { name: oneLine(input.name, 300) } : {};
      } else metadataPart = { name: oneLine(needText(input.name, 'име на документа'), 300), mimeType: doc, ...(input.folder_id && { parents: [needId(input.folder_id, 'folder_id')] }) };
      const boundary = `kapka-${crypto.randomUUID()}`;
      const body = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadataPart)}\r\n--${boundary}\r\nContent-Type: ${mime}; charset=UTF-8\r\n\r\n${content}\r\n--${boundary}--\r\n`;
      const u = new URL(input.file_id ? `${DRIVE_UPLOAD}/${needId(input.file_id, 'file_id')}` : DRIVE_UPLOAD);
      for (const [k, v] of [['uploadType', 'multipart'], ['fields', FILE], ['supportsAllDrives', 'true']]) u.searchParams.set(k, v);
      const { bytes } = await raw(secret, u.href, { method: input.file_id ? 'PATCH' : 'POST', headers: { 'content-type': `multipart/related; boundary=${boundary}` }, body, signal });
      const file = readFile(json(bytes) ?? {});
      return { ok: true, text: `Документът е записан. ${filesText([file], false)}`, data: { file } };
    },
  };

  async function pollDrive(secret, cursor) {
    if (cursor === null) return { cursor: (await api(secret, `${DRIVE}/changes/startPageToken`, { query: { supportsAllDrives: true } })).startPageToken, events: [] };
    const page = await api(secret, `${DRIVE}/changes`, {
      query: { pageToken: cursor, pageSize: 100, fields: `nextPageToken,newStartPageToken,changes(fileId,removed,time,file(${FILE}))`, supportsAllDrives: true, includeItemsFromAllDrives: true },
    });
    const events = (page.changes ?? []).filter((c) => c.fileId && c.file?.mimeType !== 'application/vnd.google-apps.folder')
      .map((c) => driveEvent(c.file ? readFile(c.file) : { file_id: c.fileId, name: '', link: null }, c.time, c.removed === true || c.file?.trashed === true));
    return { cursor: page.nextPageToken ?? page.newStartPageToken ?? cursor, events };
  }

  // ---------- Docs and Sheets ----------

  /** The text of the first tab with the place of every character. A gap between two pieces (a picture, a cell border) becomes a zero character, so nothing is found across it. */
  function flatten(document) {
    let text = '';
    const at = [];
    const add = (content, start) => {
      if (at.length && at.at(-1) + 1 !== start) { text += '\0'; at.push(at.at(-1)); }
      for (let i = 0; i < content.length; i++) at.push(start + i);
      text += content;
    };
    const visit = (elements) => {
      for (const e of elements ?? []) {
        for (const p of e.paragraph?.elements ?? []) if (typeof p.textRun?.content === 'string') add(p.textRun.content, p.startIndex ?? 0);
        for (const row of e.table?.tableRows ?? []) for (const cell of row.tableCells ?? []) visit(cell.content);
      }
    };
    visit(document.body?.content);
    return { text, at, end: document.body?.content?.at(-1)?.endIndex ?? 1 };
  }

  const notWritable = () => new KapkaError('forbidden', 'no right to edit this file', { userMessage: 'Нямаш право да променяш този документ. Нищо не е променено.' });

  /** What the change would do, and the requests that do it. @returns {Promise<{shown:object, version:string, run:(signal?:AbortSignal) => Promise<unknown>}>} */
  async function planDoc(secret, input, signal) {
    const url = `${DOCS}/${needId(input.file_id, 'file_id')}`;
    // with the suggestions inside, the places are the ones a change must use
    const document = await api(secret, url, { query: { suggestionsViewMode: 'SUGGESTIONS_INLINE' }, signal });
    const { text: all0, at, end } = flatten(document);
    const added = cleanText(needText(input.text, 'нов текст', 50000), 50000);
    const { mode = 'append' } = input;
    const requests = [];
    let old = '';
    let place = end - 1;
    let content = added;
    if (mode === 'append') {
      if (all0.replaceAll('\0', '').trim() && !/\n\n$/.test(all0)) content = `\n${added}`;
    } else {
      old = needText(input.find, 'старият текст', 5000).replace(/\r\n?/g, '\n').replace(/\n+$/, '');
      if (!old || old.includes('\0')) throw new KapkaError('bad_request', 'nothing to find', { userMessage: 'Липсва старият текст.' });
      const first = all0.indexOf(old);
      if (first < 0) throw new KapkaError('not_found', 'the old text is not there', { userMessage: 'Този текст го няма в документа. Прочети го отново и дай точните думи.' });
      if (all0.indexOf(old, first + 1) >= 0) throw new KapkaError('bad_request', 'the old text is there more than once', { userMessage: 'Този текст се среща повече от веднъж. Дай по-дълъг откъс.' });
      const [from, to] = [at[first], at[first + old.length - 1] + 1];
      place = to;
      if (mode === 'replace') {
        requests.push({ deleteContentRange: { range: { startIndex: from, endIndex: to } } });
        place = from;
      }
    }
    requests.push({ insertText: { location: { index: place }, text: content } });
    if (!document.revisionId) throw notWritable();
    return {
      shown: { kind: 'document', name: oneLine(document.title, 300), old, text: added, mode }, version: document.revisionId,
      run: (s) => api(secret, `${url}:batchUpdate`, { method: 'POST', body: { requests, writeControl: { requiredRevisionId: document.revisionId } }, signal: s }),
    };
  }

  const cellsText = (rows) => (rows ?? []).map((row) => row.map((c) => oneLine(c, 500)).join(' | ')).join('\n');

  async function planSheet(secret, input, signal) {
    const range = oneLine(needText(input.range, 'клетки', 300), 300);
    if (!Array.isArray(input.values) || !input.values.length || !input.values.some((row) => row.length)) throw new KapkaError('bad_request', 'no values', { userMessage: 'Липсват стойностите за клетките.' });
    const base = `${SHEETS}/${needId(input.file_id, 'file_id')}`;
    const about = await api(secret, base, { query: { fields: 'properties.title' }, signal });
    // the formulas are what would be lost, so they are what is shown and compared
    const now = await api(secret, `${base}/values/${encodeURIComponent(range)}`, { query: { valueRenderOption: 'FORMULA' }, signal });
    return {
      shown: { kind: 'table', name: oneLine(about.properties?.title, 300), old: cellsText(now.values), text: cellsText(input.values), range: oneLine(now.range ?? range, 300), mode: 'replace' },
      version: await sha256Hex(JSON.stringify([now.range ?? range, now.values ?? []])),
      // RAW: a value that begins with "=" stays text and is never worked out as a formula
      run: (s) => api(secret, `${base}/values/${encodeURIComponent(range)}`, { method: 'PUT', query: { valueInputOption: 'RAW' }, body: { range, majorDimension: 'ROWS', values: input.values }, signal: s }),
    };
  }

  const plan = (secret, input, signal) => {
    if (input.range !== undefined && (input.text !== undefined || input.find !== undefined || input.mode !== undefined)) throw new KapkaError('bad_request', 'a range together with text', { userMessage: 'Дай или клетки, или текст, не и двете.' });
    return (input.range !== undefined ? planSheet : planDoc)(secret, input, signal);
  };

  const docs = {
    async state(secret, input, { signal }) {
      const { shown, version } = await plan(secret, input, signal);
      return { ok: true, text: `„${shown.name}“`, data: { ...shown, version } };
    },
    async edit(secret, input, { signal }) {
      const { shown, version, run } = await plan(secret, input, signal);
      if (version !== input.expected_version) return FILE_CHANGED;
      try {
        await run(signal);
      } catch (e) {
        if (e?.details?.http_status === 400 && shown.kind === 'document') return FILE_CHANGED; // Google answers 400 when the revision is no longer the last one
        throw e;
      }
      return { ok: true, text: `${shown.kind === 'table' ? 'Клетките са записани' : 'Документът е променен'}: „${shown.name}“.`, data: { file_id: input.file_id, name: shown.name } };
    },
  };

  // ---------- Contacts ----------

  const contacts = {
    async search(secret, input, { signal }) {
      const query = needText(input.query, 'какво да търся', 200).trim();
      const ask = (q) => api(secret, CONTACTS, { query: { query: q, pageSize: input.max ?? 10, readMask: 'names,emailAddresses,phoneNumbers,organizations' }, signal });
      await ask(''); // Google asks for this first request, it brings its own list up to date
      const found = await ask(query);
      const items = (found.results ?? []).map(({ person: p = {} }) => ({
        name: oneLine(p.names?.[0]?.displayName, 200), emails: (p.emailAddresses ?? []).slice(0, 10).map((e) => oneLine(e.value, 320)), phones: (p.phoneNumbers ?? []).slice(0, 10).map((n) => oneLine(n.canonicalForm ?? n.value, 60)),
        company: oneLine(p.organizations?.[0]?.name, 200) || null,
      }));
      return { ok: true, text: contactsText(items), data: { items } };
    },
  };

  // ---------- sign-in ----------

  async function token(form) {
    const answer = await http(TOKEN, {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' }, body: new URLSearchParams({ ...form, client_id: clientId, client_secret: clientSecret }).toString(),
    });
    const value = json(answer.bytes);
    if (!answer.ok) {
      const kind = /^\w{1,40}$/.test(value?.error ?? '') ? value.error : '';
      if (kind === 'invalid_grant') throw signinNeeded('Google refused the grant (invalid_grant)');
      if (['invalid_client', 'unauthorized_client', 'deleted_client'].includes(kind)) {
        throw new KapkaError('needs_key', `Google refused the client (${kind})`, { userMessage: 'Ключовете за Google не са правилни. Провери GOOGLE_CLIENT_ID и GOOGLE_CLIENT_SECRET.' });
      }
      throw new KapkaError(answer.status === 429 ? 'rate_limited' : 'upstream', `the token request was refused (${answer.status} ${kind})`);
    }
    if (typeof value?.access_token !== 'string' || !/^[\x21-\x7e]+$/.test(value.access_token)) throw new KapkaError('upstream', 'Google gave no token');
    return value;
  }

  function checkReady() {
    if (!ready) throw new KapkaError('needs_key', 'GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are not set', { userMessage: `За ${title} трябват ключове от Google Cloud: GOOGLE_CLIENT_ID и GOOGLE_CLIENT_SECRET.` });
  }

  const doers = { mail, calendar, drive, docs, contacts }[area];
  const pollers = { mail: pollMail, calendar: pollCalendar, drive: pollDrive };

  return {
    provider,
    own_tools: true,
    supported_events: parts.supported_events,
    shortcuts: parts.shortcuts,
    status,

    async authStart(connection, redirectUri) {
      checkReady();
      const { state, verifier, challenge } = await newPkce();
      const url = new URL(AUTH);
      // include_granted_scopes is left out on purpose: with it a read-only connection would get the rights of the other ones
      const params = {
        client_id: clientId, redirect_uri: redirectUri, response_type: 'code', scope: wantedScopes(provider, connection.access).join(' '), access_type: 'offline', prompt: 'consent', state,
        code_challenge: challenge, code_challenge_method: 'S256',
      };
      for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value);
      return { url: url.href, oauth_state: state, code_verifier: verifier, external: { issuer: 'https://accounts.google.com' } };
    },

    async authFinish(_connection, { code, code_verifier: verifier, redirectUri }) {
      checkReady();
      const answer = await token({ grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: redirectUri });
      const scopes = String(answer.scope ?? '').split(/\s+/).filter(Boolean);
      if (!canRead(provider, scopes)) {
        throw new KapkaError('forbidden', 'the owner did not grant reading', { userMessage: `Без право за четене ${title} не може да се ползва. Опитай пак и отбележи полетата при Google.` });
      }
      const expires = expiry(answer.expires_in, nowIso());
      const secret = { access_token: answer.access_token, ...(answer.refresh_token && { refresh_token: answer.refresh_token }), ...(expires && { expires_at: expires }) };
      let account = '';
      if (area === 'mail') account = (await api(secret, `${GMAIL}/profile`)).emailAddress;
      if (area === 'calendar') account = (await api(secret, CALENDAR, { query: { maxResults: 1, fields: 'summary' } })).summary;
      if (area === 'drive') account = (await api(secret, `${DRIVE}/about`, { query: { fields: 'user(emailAddress)' } })).user?.emailAddress;
      return { secret, account: oneLine(account, 320), scopes };
    },

    listTools: async () => structuredClone(parts.tools),

    async callTool(connection, secret, name, input, opts) {
      const tool = parts.tools.find((t) => t.name === name);
      if (!tool) throw new KapkaError('not_found', 'no such tool', { userMessage: 'Това приложение няма такъв инструмент.' });
      if (!tool.read_only && !canWrite(provider, connection.scopes)) {
        throw new KapkaError('forbidden', 'the token has no right to write', { userMessage: `Връзката с ${title} е само за четене. За промени я свържи отново с право за промяна.` });
      }
      return doers[name.split('.')[1]](secret, input ?? {}, { ...opts, account: connection.account });
    },

    ...(area === 'docs' && {
      /** There is no harmless list to ask for. A document that does not exist answers 404 only to a key that may read documents. */
      async check(_connection, secret) {
        try {
          await api(secret, `${DOCS}/kapka-proverka-nyama-takav-dokument`, { query: { fields: 'documentId' } });
        } catch (e) {
          if (e?.code !== 'not_found') throw e;
        }
        return {};
      },
    }),

    refresh: shareRefresh(async (_connection, secret) => {
      checkReady();
      if (!secret.refresh_token) throw signinNeeded('the access has ended and there is no refresh token');
      const answer = await token({ grant_type: 'refresh_token', refresh_token: secret.refresh_token });
      const expires = expiry(answer.expires_in, nowIso());
      const next = { access_token: answer.access_token, refresh_token: answer.refresh_token ?? secret.refresh_token, ...(expires && { expires_at: expires }) };
      return { secret: next, ...(expires && { expires_at: expires }) };
    }),

    async revoke(_connection, secret) {
      const answer = await http(REVOKE, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token: secret.refresh_token ?? secret.access_token }).toString() });
      // 400 = Google no longer knows this token, which is what we want
      if (!answer.ok && answer.status !== 400) throw new KapkaError('upstream', `the revocation was refused (${answer.status})`);
    },

    ...(pollers[area] && { poll: (_connection, secret, cursor) => pollers[area](secret, cursor) }),
  };
}

/** All of them, by provider. @param {{clientId?:string, clientSecret?:string, fetch?:typeof fetch}} opts @returns {Record<'gmail'|'google_calendar'|'google_drive'|'google_docs'|'google_contacts', Connector>} */
export function createGoogleConnectors(opts) {
  return /** @type {any} */ (Object.fromEntries(Object.keys(SCOPES).map((provider) => [provider, createGoogleConnector({ ...opts, provider: /** @type {any} */ (provider) })])));
}

/**
 * An address that opens the letter itself: Gmail finds it by its Message-ID. `authuser` picks the right one of several Google accounts.
 * On a phone it opens in the browser or in the Gmail app, as the phone decides. @param {string} header @param {string|null} [account] @returns {string|null}
 */
export function gmailLink(header, account) {
  const id = /<([^<>\s]{3,900})>/.exec(header ?? '')?.[1];
  return id ? `https://mail.google.com/mail/${account ? `?authuser=${encodeURIComponent(account)}` : ''}#search/${encodeURIComponent(`rfc822msgid:${id}`)}` : null;
}

// ---------- the same words for the real and the simulated apps ----------

export const DRAFT_CHANGED = Object.freeze({ ok: false, text: 'Черновата е променена след одобрението. Не е изпратена. Прегледай я и поискай одобрение отново.' });
export const EVENT_CHANGED = Object.freeze({ ok: false, text: 'Събитието е променено междувременно. Нищо не е променено от мен. Прочети го отново.' });
export const FILE_CHANGED = Object.freeze({ ok: false, text: 'Документът е променен междувременно. Не го презаписах. Прочети го отново.' });

/** @param {object[]} items @param {boolean} more */
export function mailListText(items, more) {
  if (!items.length) return 'Няма такива писма.';
  return items.map((m) => `- ${m.unread ? '[непрочетено] ' : ''}${m.date ?? ''} от ${m.from}: ${m.subject || '(без тема)'}\n  ${m.snippet}\n  message_id: ${m.message_id}, thread_id: ${m.thread_id}${m.link ? `\n  Връзка: ${m.link}` : ''}`).join('\n') + (more ? '\nИма още писма.' : '');
}

/** @param {object[]} items */
export function mailText(items) {
  const each = Math.max(1000, Math.floor(MAX_TEXT / Math.max(1, items.length)));
  return items.map((m) => [
    `От: ${m.from}`, `До: ${m.to}`, ...(m.cc ? [`Копие: ${m.cc}`] : []), `Дата: ${m.date ?? ''}`, `Тема: ${m.subject || '(без тема)'}`, `message_id: ${m.message_id}, thread_id: ${m.thread_id}`, ...(m.link ? [`Връзка: ${m.link}`] : []),
    ...(m.files?.length ? [`Прикачени: ${m.files.join(', ')}`] : []), '', cleanText(m.text, each) + (m.text.length > each ? '\n[съкратено]' : ''),
  ].join('\n')).join('\n\n---\n\n') || 'Празен разговор.';
}

export const draftText = (d) => [`До: ${d.to.join(', ')}`, ...(d.cc.length ? [`Копие: ${d.cc.join(', ')}`] : []), ...(d.bcc.length ? [`Скрито копие: ${d.bcc.join(', ')}`] : []), `Тема: ${d.subject}`, ...(d.files.length ? [`Прикачени: ${d.files.join(', ')}`] : []), '', d.text].join('\n');

/** @param {object[]} items @param {boolean} more */
export function eventsText(items, more) {
  if (!items.length) return 'Няма събития.';
  return items.map((e) => [
    `- ${e.start} – ${e.end}${e.all_day ? ' (цял ден)' : ''}: ${e.title || '(без заглавие)'}`, ...(e.location ? [`  Място: ${e.location}`] : []),
    ...(e.attendees.length ? [`  Участници: ${e.attendees.map((a) => a.email).join(', ')}`] : []), ...(e.join_url ? [`  Връзка: ${e.join_url}`] : []), ...(e.description ? [`  ${e.description.slice(0, 500).replace(/\n/g, '\n  ')}`] : []), `  event_id: ${e.event_id}`,
  ].join('\n')).join('\n') + (more ? '\nИма още събития.' : '');
}

/** @param {object[]} items @param {boolean} more */
export function filesText(items, more) {
  if (!items.length) return 'Няма такива файлове.';
  return items.map((f) => `- ${f.name || '(без име)'} (${f.mime ?? 'непознат вид'}), променен ${f.modified ?? '?'}, file_id: ${f.file_id}`).join('\n') + (more ? '\nИма още файлове.' : '');
}

/** @param {Array<{name:string, emails:string[], phones:string[], company:string|null}>} items */
export function contactsText(items) {
  if (!items.length) return 'Няма такъв контакт.';
  return items.map((c) => [`- ${c.name || '(без име)'}${c.company ? `, ${c.company}` : ''}`, ...(c.emails.length ? [`  Имейл: ${c.emails.join(', ')}`] : []), ...(c.phones.length ? [`  Телефон: ${c.phones.join(', ')}`] : [])].join('\n')).join('\n');
}

/** @param {object} file @param {string} text @param {number} max @param {boolean} [firstSheet] */
export function fileText(file, text, max, firstSheet = false) {
  const clean = cleanText(text, max);
  const notes = [...(firstSheet ? ['Това е само първият лист на таблицата.'] : []), ...(text.length > max ? [`Показани са първите ${max} знака от ${text.length}.`] : [])];
  return { text: [`Файл: ${file.name}`, ...notes, '', clean].join('\n'), data: { file, truncated: text.length > max } };
}

/** @returns {ConnectorEvent} */
export const mailEvent = (m) => ({
  event: 'mail.new', ref: m.message_id, summary: oneLine(`Ново писмо от ${m.from}: ${m.subject || '(без тема)'}`, 500),
  payload: { from: /<([^<>]+)>\s*$/.exec(m.from)?.[1] ?? m.from, from_name: oneLine(m.from.replace(/<[^<>]*>\s*$/, '').replaceAll('"', ''), 200), subject: m.subject, text: m.snippet, external_id: m.message_id },
});

const stamp = (time) => (Date.parse(time ?? '') || 0);

/** @returns {ConnectorEvent} */
export const calendarEvent = (e) => ({
  event: 'event.changed', ref: `${e.event_id}@${stamp(e.updated)}`, summary: oneLine(e.status === 'cancelled' ? `Отменено събитие: ${e.title || e.event_id}` : `Ново или променено събитие: ${e.title || '(без заглавие)'}, ${e.start ?? ''}`, 500),
  payload: { from: e.organizer ?? '', subject: e.title, text: e.description ?? '', external_id: e.event_id },
});

/** @returns {ConnectorEvent} */
export const driveEvent = (f, time, gone) => ({
  event: 'file.changed', ref: `${f.file_id}@${stamp(time ?? f.modified)}`, summary: oneLine(gone ? `Премахнат файл: ${f.name || f.file_id}` : `Нов или променен файл: ${f.name}`, 500),
  payload: { subject: f.name, text: f.link ?? '', external_id: f.file_id },
});
