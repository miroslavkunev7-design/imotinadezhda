// What every channel shares: the shapes, signature checks for webhooks, pairing codes, and the reading of mail that a machine or somebody else wrote.
import { KapkaError } from '../errors.mjs';
import { sha256Hex } from '../secrets.mjs';
import { addMs, nowIso } from '../time.mjs';

/** @typedef {import('../types.mjs').ChannelKind} ChannelKind */
/** @typedef {import('../types.mjs').Channel} Channel */
/** @typedef {import('../types.mjs').ChannelPublic} ChannelPublic */
/** @typedef {import('../types.mjs').ChannelIdentity} ChannelIdentity */
/** @typedef {import('../types.mjs').Profile} Profile */
/** @typedef {import('../types.mjs').AdapterStatus} AdapterStatus */

/** The fields marked "optional" are additions to the contract that an adapter gives when it knows them.
 * @typedef {Object} InboundMessage
 * @property {ChannelKind} kind
 * @property {string} external_id         the provider's stable event/message id (AgentMail: event_id, not svix-id)
 * @property {string} thread_key          email: thread id · Telegram, Viber, SMS, phone: the person's id · Slack: `channel:ts` · Teams: conversation id
 * @property {string} from_id             sender's external id (lowercase email without a name, chat id, user id, E.164)
 * @property {string|null} from_name
 * @property {string[]} to_ids
 * @property {string|null} subject
 * @property {string} text                only the new text the sender wrote
 * @property {string|null} quoted         quoted or forwarded part; always external data, also when the owner sent it
 * @property {Array<InboundAttachment>} attachments   fetched by processInbound through adapter.fetchAttachment, ≤25 MB each, ≤10
 * @property {{sender_verified:'yes'|'no'|'unknown', dmarc?:string, dkim_aligned?:boolean, signature_ok:boolean}} auth   from the provider's SIGNED payload or API only, never from headers the sender can write. 'unknown' holds the message until the owner confirms it, so only email gives it
 * @property {boolean} direct              DM, private chat, mail to Kapka, or an @mention; false = a message in a watched channel
 * @property {string} at
 * @property {boolean} [automatic]        optional: written by a machine (see isAutomatic)
 * @property {string[]} [in_reply_to]     optional: outgoing external_ids this message answers; ties an answer to a mail whose thread was not known when it was sent
 * @property {string} [tenant]            optional: Slack team id, Teams tenant id
 * @property {boolean} [shared]           optional: other people can read this thread too (a mention in a public channel); private answers then go to the owner's own chat
 * @property {string} [channel_name]      optional: name of the watched channel
 * @property {string[]} [cc_ids]          optional, email: which of to_ids stood in the copy line
 * @property {DeliveryReceipt} [receipt]  optional: this is no message but news about one that Kapka sent; the router only marks that row
 * @property {object} [provider_ref]      optional, small, no secrets: what the adapter needs to answer this message; comes back as OutboundMessage.reply_ref
 * @property {object} [body_ref]          optional: the body was too large for the webhook; processInbound gets it with adapter.fetchBody
 */
/** `quoted`: it belongs to a forwarded message. `voice`: recorded by the sender in this very chat; only then are the words in it the sender's own, any other sound file is outside text. Other fields are kept and given to fetchAttachment.
 * @typedef {{name:string, mime:string, bytes?:Uint8Array, url?:string, quoted?:boolean, voice?:boolean}} InboundAttachment */
/** What the provider says later about a sent letter. `recipients` are those the news is about; `reason` is a short code of the provider, never free text.
 * @typedef {{status:'delivered'|'failed'|'complained', message_id:string, recipients:string[], reason?:string}} DeliveryReceipt */
/** A pressed button. Accepted only from the owner's identity; used once. @typedef {{from_id:string, action:'approve'|'deny'|'handoff', approval_id:string, thread_key:string, external_id:string, tenant?:string}} InboundAction */
/** @typedef {Object} OutboundMessage
 * @property {string} to_id
 * @property {string[]} [to_ids]           email only: every address of the To line, to_id is the first
 * @property {string[]} [cc_ids]           email only
 * @property {string} [thread_key]
 * @property {string} [subject]
 * @property {string} text                 Markdown; adapters downgrade (email → HTML+text; Telegram → escaped; SMS → plain, 1500 chars)
 * @property {string[]} [file_ids]
 * @property {Array<{name:string, mime:string, bytes:Uint8Array}>} [files]   the same files, read by the router: adapters have no store
 * @property {Array<{label:string, action:'approve'|'deny'|'open', ref:string}>} [buttons]   only for adapters with supportsButtons; for the others the router has already written the choices into the text
 * @property {string} idempotency_key      passed to the provider when it supports one; always unique in channel_messages
 * @property {object} [reply_ref]          provider_ref of the newest message in the thread
 * @property {boolean} [automatic]         nobody asked for this right now: email adapters set `Auto-Submitted: auto-generated`, so other machines do not answer
 * @property {string} [notice]             to other people: one plain line that says a machine wrote this, and for whom. The email adapter puts it above the letter; for every other channel the router has put it before the text already
 * @property {boolean} [display_only]      web only: the model of that conversation does not see it
 */
/** Every method gets the channel's decrypted `secret` as an argument; adapters never read secret_enc or env.
 * @typedef {Object} ChannelAdapter
 * @property {ChannelKind} kind
 * @property {() => AdapterStatus} status
 * @property {(channel:Channel, secret:object|null, ctx:{profile:Profile, public_url:string, pairing_code:string, input:object}) => Promise<{channel_patch:Partial<Channel>, secret?:object, instructions_bg:string, auth_url?:string}>} setup   creates the inbox / registers the webhook. sms and phone send the pairing_code to input.phone themselves. channel_patch may hold status, address, external, install_state and verify:{pin_hash}
 * @property {(channel:Channel, input:{code:string, from_id?:string, display_name?:string, tenant?:string}) => Promise<{ok:boolean, identity?:Partial<ChannelIdentity>}>} verify   checkCode() below does the comparison. The router counts the attempts and uses the code up
 * @property {(req:{headers:Headers, body:Uint8Array, url:URL}, channel:Channel|null, secret:object|null, guard?:PinGuard|null) => Promise<{ok:boolean, messages:InboundMessage[], actions:InboundAction[], pairing?:Pairing, challenge?:string, reject_reason?:string}>} parseWebhook   checks the provider signature over the RAW body first. No secret configured → KapkaError('needs_key') (HTTP 503), never "ok"
 * @property {(channel:Channel, secret:object|null, msg:OutboundMessage) => Promise<{external_id:string, status:'sent'|'unknown', thread_key?:string}>} send   a timeout after the request left = 'unknown', not an error to retry. A KapkaError means "certainly not sent". thread_key: where answers to this message will arrive; email must give it
 * @property {(channel:Channel, secret:object|null, ref:object) => Promise<{bytes:Uint8Array, mime:string}>} [fetchAttachment]
 * @property {(channel:Channel, secret:object|null, ref:object) => Promise<{text:string, quoted?:string|null}>} [fetchBody]
 * @property {(channel:Channel, secret:object|null) => Promise<Array<{id:string, name:string}>>} [listChannels]   Slack/Teams, for the "watched" picker
 * @property {(channel:Channel, secret:object|null, input:object) => Promise<{identity:Partial<ChannelIdentity>, secret?:object, channel_patch?:Partial<Channel>}>} [install]   Slack: exchanges the code of the install callback; the identity is the user who installed
 * @property {(channel:Channel, secret:object|null) => Promise<void>} teardown
 * @property {(channel:Channel, secret:object|null, on:boolean) => Promise<void>} [setActive]   email: false = nothing comes in or goes out, but the address stays ours
 * @property {(channel:Channel, secret:object|null, name:string) => Promise<void>} [rename]   email: the name that people see as the sender
 * @property {(channel:Channel, secret:object|null, messageId:string) => Promise<void>} [deleteMessage]   email: gone for good at the provider; one that is not there any more is fine too
 * @property {(channel:Channel, secret:object|null, place:{thread_key:string, before:string, after?:string}) => Promise<{messages:Array<{from:string, text:string, at:string}>, complete:boolean}>} [fetchThread]   Slack: what was written earlier in a thread, oldest first
 * @property {boolean} supportsButtons
 * @property {number} maxTextLength
 * @property {boolean} [simulated]
 */
/** @typedef {{code:string, from_id:string, display_name?:string, tenant?:string}} Pairing */
/** Counts the wrong PINs of the phone over all calls. locked = too many of them, nothing is compared now. @typedef {{locked:() => Promise<boolean>, attempt:(eventId:string, pin:string) => Promise<'ok'|'wrong'|'locked'>}} PinGuard */

export const MAX_ATTACHMENTS = 10;
export const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024;
export const PAIRING_TTL_MS = 10 * 60000;
export const PAIRING_ATTEMPTS = 5;

/** One thread per person: its key is the person's id. */
export const CHAT_KINDS = Object.freeze(['telegram', 'viber', 'sms', 'phone']);

/** @type {Readonly<Record<ChannelKind, string>>} */
export const CHANNEL_NAMES = Object.freeze({
  web: 'приложението', push: 'известия в браузъра', email: 'имейл', telegram: 'Telegram', viber: 'Viber', sms: 'SMS', slack: 'Slack', teams: 'Teams', phone: 'телефон',
});

// ---------- rows ----------

/** Without anything secret. @param {Channel} row @returns {ChannelPublic} */
export function publicChannel(row) {
  const { secret_enc: _secret, install_state: _state, verify, ...rest } = row;
  return { ...rest, verify: verify?.code_hash ? { expires_at: verify.expires_at, attempts: verify.attempts, target: verify.target } : null };
}

/** Very long outside ids would break the unique index and make the provider repeat its webhook for ever. @param {string} id @returns {Promise<string>} */
export async function shortId(id) {
  return id.length > 200 ? `sha256:${await sha256Hex(id)}` : id;
}

/**
 * One plain address in lowercase, or null. Only A–Z are lowered: a look-alike letter such as "K" (Kelvin) must not turn into the owner's "k".
 * @param {unknown} value @returns {string|null}
 */
export function cleanAddress(value) {
  const address = String(value ?? '').trim();
  if (address.length > 254 || !/^[^\s@,;:<>"'()[\]\\/]+@[^\s@,;:<>"'()[\]\\/]+\.[^\s@,;:<>"'()[\]\\/.]+$/u.test(address)) return null;
  return address.replace(/[A-Z]/g, (c) => c.toLowerCase());
}

/** The form in which ids of this channel are compared and stored; null = not readable. @param {ChannelKind} kind @param {unknown} id @returns {string|null} */
export function cleanId(kind, id) {
  if (kind === 'email') return cleanAddress(id);
  const text = String(id ?? '').trim();
  if (kind !== 'sms' && kind !== 'phone') return text || null;
  const number = text.replace(/[\s().-]/g, '');
  return /^\+[1-9]\d{6,14}$/.test(number) ? number : null;
}

// ---------- who writes ----------

/** The zones of the Union that do not begin with Europe/, with its islands and overseas regions. */
const EU_FAR = new Set([
  'Africa/Ceuta', 'America/Cayenne', 'America/Guadeloupe', 'America/Marigot', 'America/Martinique', 'Asia/Famagusta', 'Asia/Nicosia', 'Atlantic/Azores', 'Atlantic/Canary', 'Atlantic/Madeira', 'Indian/Mayotte', 'Indian/Reunion',
]);
const EUROPE_OUTSIDE = new Set([
  'Andorra', 'Astrakhan', 'Belfast', 'Belgrade', 'Chisinau', 'Gibraltar', 'Guernsey', 'Isle_of_Man', 'Istanbul', 'Jersey', 'Kaliningrad', 'Kiev', 'Kirov', 'Kyiv', 'London', 'Minsk', 'Monaco', 'Moscow', 'Podgorica', 'Samara', 'San_Marino',
  'Sarajevo', 'Saratov', 'Simferopol', 'Skopje', 'Tirane', 'Tiraspol', 'Ulyanovsk', 'Uzhgorod', 'Vatican', 'Volgograd', 'Zaporozhye', 'Zurich',
]);
/** Only a zone that names a place outside the Union (and outside the European Economic Area) counts as outside; "UTC" and anything unreadable do not. @param {unknown} timezone @returns {boolean} */
export function outsideEU(timezone) {
  const zone = String(timezone ?? '');
  if (EU_FAR.has(zone)) return false;
  if (zone.startsWith('Europe/')) return EUROPE_OUTSIDE.has(zone.slice(7));
  return /^(?:Africa|America|Antarctica|Asia|Atlantic|Australia|Indian|Pacific)\/\w/.test(zone) && zone !== 'Atlantic/Reykjavik';
}

const nameOf = (text, max = 80) => String(text ?? '').replace(/[\p{C}<>]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, max).toWellFormed().trim();
/**
 * What other people are told: that a machine wrote it, and for whom. The reader may know no Bulgarian, so it is said twice; an SMS has room only for the short form.
 * @param {{agent?:string|null, owner?:string|null}} names @param {ChannelKind} [kind] @returns {string}
 */
export function aiNotice({ agent, owner }, kind = 'email') {
  // a chat reads some signs as formatting, and an SMS is paid by its length
  const clean = (text) => (kind === 'email' ? nameOf(text) : nameOf(String(text ?? '').replace(/[*_~`[\]\\|#]+/g, ' '), kind === 'sms' ? 30 : 80));
  const kapka = clean(agent) || 'Тед';
  const person = clean(owner);
  const whose = person || 'своя собственик';
  if (kind === 'sms') return `Пише ${kapka}, помощник с изкуствен интелект (AI) на ${whose}.`;
  if (kind === 'phone') return `Здравейте. Обажда се ${kapka}, помощник с изкуствен интелект, от името на ${whose}. This is an AI assistant calling on behalf of ${person || 'its owner'}.`;
  if (kind !== 'email') return `Съобщението е от ${kapka}, помощник с изкуствен интелект, от името на ${whose}. / This message was written by ${kapka}, an AI assistant, on behalf of ${person || 'its owner'}.`;
  return `Писмото е от ${kapka}, помощник с изкуствен интелект, от името на ${person || 'своя собственик'}. / This email was written by ${kapka}, an AI assistant, on behalf of ${person || 'its owner'}.`;
}

/** The whole text of a message with its line in front. @param {ChannelKind} kind @param {string|null|undefined} notice @param {string} text @returns {string} */
export const withNotice = (kind, notice, text) => (notice ? `${notice}${kind === 'sms' ? '\n' : '\n\n'}${text}` : text);

/** Kapka's card for an address book (vCard 3.0). @param {{name:string, email?:string|null, phones?:string[], url?:string|null}} card @returns {string} */
export function contactCard({ name, email, phones = [], url }) {
  const say = (text) => nameOf(text, 300).replace(/[\\;,]/g, (c) => `\\${c}`);
  const lines = ['BEGIN:VCARD', 'VERSION:3.0', `N:;${say(name)};;;`, `FN:${say(name)}`, ...(email ? [`EMAIL;TYPE=INTERNET:${say(email)}`] : []), ...phones.map((p) => `TEL:${say(p)}`), ...(url ? [`URL:${say(url)}`] : []), 'NOTE:Помощник с изкуствен интелект', 'END:VCARD'];
  // a line of the format holds 75 bytes; the rest goes on the next one after a space
  const fold = (line) => {
    const out = [''];
    let size = 0;
    for (const sign of line) {
      const n = encoder.encode(sign).length;
      if (size + n > 74) {
        out.push(' ');
        size = 1;
      }
      out[out.length - 1] += sign;
      size += n;
    }
    return out.join('\r\n');
  };
  return `${lines.map(fold).join('\r\n')}\r\n`;
}

// ---------- pairing ----------

/** @param {unknown} code @returns {string} as it was hashed: no dash, no spaces, lowercase */
export const cleanCode = (code) => String(code ?? '').replace(/[\s-]/g, '').toLowerCase();

/** What stands in channels.verify while a code waits. @param {string} code @param {string} [target] */
export async function newVerify(code, target = '') {
  return { code_hash: await sha256Hex(cleanCode(code)), expires_at: addMs(nowIso(), PAIRING_TTL_MS), attempts: 0, target };
}

/** @param {Channel} channel @param {string} code @returns {Promise<boolean>} right, in time and not tried too often */
export async function checkCode(channel, code) {
  const { verify } = channel;
  if (!verify?.code_hash || verify.expires_at <= nowIso() || verify.attempts >= PAIRING_ATTEMPTS || !cleanCode(code)) return false;
  return sameText(verify.code_hash, await sha256Hex(cleanCode(code)));
}

/** The code in "/start abcde-fghij" or in a message that is nothing but a code. @param {string} text @returns {string|null} */
export function codeIn(text) {
  const found = /^\s*(?:\/start(?:@\w+)?\s+)?([2-7a-z]{5}-?[2-7a-z]{5}|\d{6})\s*$/i.exec(String(text ?? ''));
  return found ? cleanCode(found[1]) : null;
}

// ---------- signed webhooks ----------

const encoder = new TextEncoder();
const bytesOf = (v) => (typeof v === 'string' ? encoder.encode(v) : v);

/** Takes the same time wherever the first difference is. @param {Uint8Array} a @param {Uint8Array} b */
export function sameBytes(a, b) {
  let diff = a.length ^ b.length;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ (b[i] ?? 0);
  return diff === 0;
}
/** @param {string} a @param {string} b */
export const sameText = (a, b) => sameBytes(bytesOf(String(a)), bytesOf(String(b)));

/** @param {string} text @returns {Uint8Array|null} */
export function fromBase64(text) {
  try {
    return Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
}
/** @param {string} text @returns {Uint8Array|null} */
export function fromHex(text) {
  return /^(?:[0-9a-f]{2})+$/i.test(text) ? Uint8Array.from(text.match(/../g), (h) => parseInt(h, 16)) : null;
}

/** The parts one after another, without turning the raw body into text. @param {Array<string|Uint8Array>} parts @returns {Uint8Array} */
export function joinBytes(parts) {
  const pieces = parts.map(bytesOf);
  const out = new Uint8Array(pieces.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const piece of pieces) {
    out.set(piece, at);
    at += piece.length;
  }
  return out;
}

/** @param {'SHA-256'|'SHA-1'} hash @param {string|Uint8Array} key @param {string|Uint8Array} data @returns {Promise<Uint8Array>} */
export async function hmac(hash, key, data) {
  const imported = await crypto.subtle.importKey('raw', bytesOf(key), { name: 'HMAC', hash }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', imported, bytesOf(data)));
}

/**
 * One check for every provider that signs with a shared secret. Without a secret it throws needs_key: an unsigned webhook is never accepted.
 * @param {{secret:string|Uint8Array|null|undefined, data:Array<string|Uint8Array>, signatures:string[], encoding:'hex'|'base64', hash?:'SHA-256'|'SHA-1', timestamp?:string|null, max_age_seconds?:number}} request
 *   `timestamp` in seconds; give it (also as null when the header is missing) whenever the scheme signs a time, and put it into `data` too
 * @returns {Promise<'bad_signature'|'too_old'|null>} null = good
 */
export async function checkSignature({ secret, data, signatures, encoding, hash = 'SHA-256', timestamp, max_age_seconds: maxAge = 300 }) {
  if (!secret?.length) throw new KapkaError('needs_key', 'the webhook secret is not set');
  const expected = await hmac(hash, secret, joinBytes(data));
  const decode = encoding === 'hex' ? fromHex : fromBase64;
  let good = false;
  for (const signature of signatures) {
    const given = decode(signature);
    if (given && sameBytes(expected, given)) good = true;
  }
  if (!good) return 'bad_signature';
  if (timestamp === undefined) return null;
  const at = /^\d{1,12}$/.test(timestamp ?? '') ? Number(timestamp) * 1000 : NaN;
  return Math.abs(Date.parse(nowIso()) - at) <= maxAge * 1000 ? null : 'too_old';
}

// ---------- mail ----------

const MACHINE_SENDER = /^(?:mailer-daemon|postmaster|no-?reply|do-?not-?reply|bounces?|autoreply|auto-?responder)(?:[+._=-][^@]*)?@/i;
const MACHINE_SUBJECT = /^\s*(?:automatic reply|auto(?:matic)?[- ]?(?:reply|response)|autoreply|out of (?:the )?office|undeliver(?:able|ed)[^:]*|delivery status notification|автоматичен отговор|извън офиса)\s*(?::|$)/i;

/**
 * Mail that no person wrote: vacation answers, bounces, newsletters. Kapka never answers it, otherwise two machines write to each other all night.
 * @param {{headers?:Headers|Record<string, string>, from?:string|null, subject?:string|null}} mail @returns {boolean}
 */
export function isAutomatic({ headers, from, subject }) {
  const all = headers instanceof Headers ? headers : new Headers(Object.entries(headers ?? {}).filter(([k, v]) => /^[\w-]+$/.test(k) && typeof v === 'string' && /^[\x20-\x7e]*$/.test(v)));
  const submitted = all.get('auto-submitted');
  return Boolean((submitted && !/^\s*no\b/i.test(submitted))
    || /\b(?:bulk|junk|list|auto_reply)\b/i.test(all.get('precedence') ?? '')
    || ['x-autoreply', 'x-autorespond', 'list-id', 'list-unsubscribe', 'x-failed-recipients'].some((h) => all.has(h))
    || all.get('return-path')?.trim() === '<>'
    || MACHINE_SENDER.test(from ?? '')
    || MACHINE_SUBJECT.test(subject ?? ''));
}

const FORWARD_SUBJECT = /^\s*(?:fwd?|пр|препр)\s*:/i;
/** @param {string|null|undefined} subject */
export const isForward = (subject) => FORWARD_SUBJECT.test(subject ?? '');
/** @param {string|null|undefined} subject */
export const isReply = (subject) => /^\s*(?:re|отг|отн)\s*:/i.test(subject ?? '');

/** A line that says "what follows was written by somebody else". */
const QUOTE_STARTS = [
  /^\s*>/,
  /^\s*[-_*]{2,}\s*(?:original message|forwarded message|forwarded by|препратено съобщение|оригинално съобщение|първоначално съобщение)/i,
  /^\s*begin forwarded message\s*:/i,
  /^\s*_{20,}\s*$/,
  /^\s*\**(?:from|от)\s*:\**\s*\S.*@/i,
];
/** Outlook puts a head above the older letter, often with only a name in it. */
const HEAD_FROM = /^\s*\**(?:from|от)\s*:/i;
const HEAD_DATE = /^\s*\**(?:sent|date|изпратено|дата)\s*:/i;
const INTRO = /(?:wrote|написа|писа)\s*:\s*$/i;

/**
 * For mail whose provider does not separate the quoted part.
 * @param {string} text @returns {{text:string, quoted:string|null}}
 */
export function splitQuoted(text) {
  const lines = String(text ?? '').split(/\r?\n/);
  let at = lines.findIndex((line, i) => {
    if (QUOTE_STARTS.some((re) => re.test(line))) return true;
    if (HEAD_FROM.test(line) && lines.slice(i + 1, i + 4).some((next) => HEAD_DATE.test(next))) return true;
    // "On Mon, 5 Jan 2026, Ivan <ivan@x.bg> wrote:" can be broken over two or three lines
    return /^\s*(?:on|на)\s/i.test(line) && [1, 2, 3].some((n) => i + n <= lines.length && INTRO.test(lines.slice(i, i + n).join(' ')));
  });
  if (at < 0) return { text: lines.join('\n').trim(), quoted: null };
  return { text: lines.slice(0, at).join('\n').trim(), quoted: lines.slice(at).join('\n').trim() || null };
}

/**
 * For chats that mark a quote with ">" and let the person write on below it. ">>>" (Slack) quotes all that follows.
 * @param {string} text @returns {{text:string, quoted:string|null}}
 */
export function splitMarked(text) {
  const own = [];
  const quoted = [];
  let rest = false;
  for (const line of String(text ?? '').split(/\r?\n/)) {
    rest ||= /^\s*>>>/.test(line);
    (rest || /^\s*>/.test(line) ? quoted : own).push(line);
  }
  return { text: own.join('\n').trim(), quoted: quoted.join('\n').trim() || null };
}

/** The HTML without its quotes, and the quotes. From the first beginning to the last end, so a quote inside a quote cannot leave a part outside. @param {string} html */
export function splitBlockquotes(html) {
  const [quote = ''] = /<blockquote\b[\s\S]*<\/blockquote\s*>|<blockquote\b[\s\S]*$/i.exec(html) ?? [];
  return { own: quote ? html.replace(quote, () => '\n') : html, quote };
}

/** The text above the signature: "да" with a name under it is still "да". @param {string} text */
export function withoutSignature(text) {
  const lines = String(text ?? '').split(/\r?\n/);
  const at = lines.findIndex((line) => /^(?:--|—)\s*$/.test(line) || /^\s*(?:sent from my|изпратено от моя|изпратено от (?:iphone|ipad|android|outlook))\b/i.test(line));
  return (at < 0 ? lines : lines.slice(0, at)).join('\n').trim();
}
