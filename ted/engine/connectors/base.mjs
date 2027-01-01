// What every connected app looks like to the rest of the server, and the small helpers the connectors share.
import { KapkaError } from '../errors.mjs';
import { randomToken } from '../ids.mjs';
import { hashCanonical } from '../secrets.mjs';

/** @typedef {import('../types.mjs').Connection} Connection */
/** @typedef {import('../types.mjs').AdapterStatus} AdapterStatus */
/** @typedef {{name:string, description:string, input_schema:object, read_only:boolean}} ConnectorTool */
/** @typedef {{ok:boolean, text:string, blocks?:unknown[], data?:object}} ConnectorResult */
/** @typedef {{event:string, ref:string, summary:string, payload?:object}} ConnectorEvent */
/** @typedef {Object} Connector
 * @property {Connection['provider']} provider
 * @property {boolean} [own_tools]   the tools are written in this package, so a changed description is not a surprise from outside
 * @property {() => AdapterStatus} status
 * @property {(connection:Connection, redirectUri:string) => Promise<{url:string, oauth_state:string, code_verifier:string, external?:object, client_secret?:string}>} authStart   the provider sign-in URL the OWNER opens (never the agent)
 * @property {(connection:Connection, input:{code:string, code_verifier:string, redirectUri:string, external:object, client_secret?:string}) => Promise<{secret:object, account:string, scopes:string[]}>} authFinish
 * @property {(connection:Connection, secret:object) => Promise<ConnectorTool[]>} listTools
 * @property {(connection:Connection, secret:object, name:string, input:object, opts:{signal:AbortSignal, idempotency_key:string}) => Promise<ConnectorResult>} callTool
 * @property {(connection:Connection, secret:object) => Promise<{secret:object, expires_at?:string}>} [refresh]
 * @property {(connection:Connection, secret:object) => Promise<void>} [revoke]
 * @property {(connection:Connection, secret:object, cursor:string|null) => Promise<{cursor:string, events:ConnectorEvent[]}>} [poll]
 * @property {(connection:Connection, op:string, item:object) => Promise<void>} [addItem]   only the simulated apps: the owner stages demo data
 * @property {(connection:Connection, secret:object) => Promise<{account?:string}>} [check]   for `kind: 'key'` and apps without a harmless search: one real request that proves the key works
 * @property {string[]} supported_events   gmail and outlook_mail: ['mail.new'], google_calendar and outlook_calendar: ['event.changed'], google_drive: ['file.changed'], sim twins the same, all others: []
 * @property {{search?:string, read?:string, draft?:string, send?:string, list?:string, create?:string, write?:string, draft_read?:string, update?:string, edit?:string, control?:string, state?:string}} [shortcuts]   maps the short tools of the area to this connector's tool names
 */

/** `read_only`: the app is offered for reading alone. `kind: 'key'`: the owner gives an address and a key, there is no sign-in page.
 * @type {Readonly<Record<Connection['provider'], {kind:Connection['kind'], title_bg:string, area:'mail'|'calendar'|'drive'|'docs'|'contacts'|'home'|null, read_only?:boolean}>>} */
export const PROVIDERS = Object.freeze({
  gmail: { kind: 'google', title_bg: 'Gmail', area: 'mail' },
  google_calendar: { kind: 'google', title_bg: 'Google Календар', area: 'calendar' },
  google_drive: { kind: 'google', title_bg: 'Google Диск', area: 'drive' },
  google_docs: { kind: 'google', title_bg: 'Google Документи и таблици', area: 'docs' },
  google_contacts: { kind: 'google', title_bg: 'Google Контакти', area: 'contacts', read_only: true },
  outlook_mail: { kind: 'microsoft', title_bg: 'Outlook поща', area: 'mail' },
  outlook_calendar: { kind: 'microsoft', title_bg: 'Outlook календар', area: 'calendar' },
  onedrive: { kind: 'microsoft', title_bg: 'OneDrive', area: 'drive' },
  home_assistant: { kind: 'key', title_bg: 'Умен дом (Home Assistant)', area: 'home' },
  onepassword: { kind: 'key', title_bg: '1Password', area: null, read_only: true },
  mcp: { kind: 'mcp', title_bg: 'MCP сървър', area: null },
  sim_mail: { kind: 'sim', title_bg: 'Симулирана поща', area: 'mail' },
  sim_calendar: { kind: 'sim', title_bg: 'Симулиран календар', area: 'calendar' },
  sim_drive: { kind: 'sim', title_bg: 'Симулиран диск', area: 'drive' },
  sim_contacts: { kind: 'sim', title_bg: 'Симулирани контакти', area: 'contacts', read_only: true },
  sim_home: { kind: 'sim', title_bg: 'Симулиран умен дом', area: 'home' },
});

/** One line without control and invisible characters. @param {unknown} s @param {number} max */
export const oneLine = (s, max) => String(s ?? '').replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim().slice(0, max).toWellFormed();

/** Text of somebody else, without the invisible characters that can carry hidden instructions. New lines stay. @param {unknown} s @param {number} max */
export const cleanText = (s, max) => String(s ?? '').replace(/\r\n?/g, '\n').replace(/[^\P{Cc}\n\t]|\p{Cf}/gu, '').slice(0, max).toWellFormed();

// ---------- sign-in ----------

const base64url = (bytes) => btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');

/** A fresh state, verifier and its S256 challenge (RFC 7636). @returns {Promise<{state:string, verifier:string, challenge:string}>} */
export async function newPkce() {
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(48)));
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return { state: randomToken(), verifier, challenge: base64url(new Uint8Array(digest)) };
}

/** `expires_in` of a token answer as a time. A missing or strange number means "not known". @param {unknown} seconds @param {string} now @returns {string|undefined} */
export function expiry(seconds, now) {
  const n = Number(seconds);
  return Number.isFinite(n) && n > 0 && n < 10 * 366 * 86400 ? new Date(Date.parse(now) + n * 1000).toISOString() : undefined;
}

export const signinNeeded = (message, userMessage) => new KapkaError('unauthorized', message, { userMessage: userMessage ?? 'Достъпът вече не важи. Свържи приложението отново.' });

// ---------- tools ----------

/** What the owner accepts when they open the list: if any of this changes, Kapka asks again. @param {ConnectorTool} tool @returns {Promise<string>} */
export const toolHash = ({ name, description, input_schema: schema, read_only: readOnly }) => hashCanonical({ name, description, schema, readOnly });

// ---------- addresses ----------

const ADDRESS = /^[^\s@,;:<>"'()[\]\\/\p{Cc}\p{Cf}]{1,64}@[\p{L}\d](?:[\p{L}\d.-]{0,250}[\p{L}\d])$/u;

/** A bare address in small letters, from "a@b.bg" or "Иван <a@b.bg>"; null when it cannot be read for sure. @param {unknown} s @returns {string|null} */
export function readAddress(s) {
  if (typeof s !== 'string') return null;
  const text = s.trim();
  const inside = /^[^<>]*<([^<>]+)>$/.exec(text)?.[1] ?? text;
  const address = inside.trim();
  return ADDRESS.test(address) && !address.includes('..') ? address.toLowerCase() : null;
}

/**
 * All addresses of a To, Cc or Bcc header. Throws when any part cannot be read: a hidden recipient must not go unnoticed.
 * @param {string} header @returns {string[]}
 */
export function readAddressList(header) {
  const parts = [];
  let part = '';
  let quoted = false;
  let comment = 0;
  let angle = false;
  for (let i = 0; i < header.length; i++) {
    const c = header[i];
    if (c === '\\' && (quoted || comment)) {
      i++;
      continue;
    }
    if (comment) {
      if (c === '(') comment++;
      if (c === ')') comment--;
      continue;
    }
    if (c === '"') {
      quoted = !quoted;
      continue;
    }
    if (quoted) continue; // the name in quotes is not needed, and what looks like an address there is not one
    if (c === '(') comment = 1;
    else if (c === '<') { angle = true; part += c; }
    else if (c === '>') { angle = false; part += c; }
    else if (!angle && (c === ',' || c === ';')) { parts.push(part); part = ''; }
    else if (!angle && c === ':') part = ''; // the name of a group
    else part += c;
  }
  const unreadable = () => new KapkaError('bad_request', 'a recipient cannot be read', { userMessage: 'Не мога да прочета сигурно всички получатели. Не изпращам.' });
  if (quoted || comment || angle) throw unreadable();
  parts.push(part);
  const out = [];
  for (const p of parts) {
    if (!p.trim()) continue;
    const address = readAddress(p);
    if (!address) throw unreadable();
    if (!out.includes(address)) out.push(address);
  }
  return out;
}

/** @param {unknown} list @returns {string[]} */
export function checkAddresses(list) {
  const out = [];
  for (const item of Array.isArray(list) ? list : []) {
    const address = readAddress(item);
    if (!address) throw new KapkaError('bad_request', 'not an email address', { userMessage: `Това не е имейл адрес: ${oneLine(item, 100)}` });
    if (!out.includes(address)) out.push(address);
  }
  return out;
}

const need = (what) => new KapkaError('bad_request', `missing or wrong: ${what}`, { userMessage: `Липсва или е грешно: ${what}.` });

/** @param {unknown} value @param {string} what @param {number} [max] @returns {string} */
export function needText(value, what, max = 200000) {
  if (typeof value !== 'string' || !value.trim() || value.length > max) throw need(what);
  return value;
}

/** An id that goes into the path of an address. @param {unknown} value @param {string} what @returns {string} */
export function needId(value, what) {
  if (typeof value !== 'string' || !/^[\w@.+=-]{1,1024}$/.test(value) || /^\.+$/.test(value)) throw need(what);
  return value;
}

/** @param {unknown} value @param {string} what @returns {string} ISO UTC */
export function needTime(value, what) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value) || Number.isNaN(Date.parse(value))) throw need(what);
  return new Date(value).toISOString();
}

// ---------- refresh ----------

/**
 * One refresh at a time for the same refresh token, and the answer is kept for a minute. Many servers take each refresh token only once:
 * a second job that still holds the old one gets the same new tokens instead of a refusal. A failure is not kept.
 * @param {(connection:Connection, secret:object) => Promise<{secret:object, expires_at?:string}>} refresh
 */
export function shareRefresh(refresh) {
  /** @type {Map<string, Promise<{secret:object, expires_at?:string}>>} */
  const running = new Map();
  return async (connection, secret) => {
    const key = `${connection.id}|${secret.refresh_token ?? ''}`;
    let answer = running.get(key);
    if (!answer) {
      answer = refresh(connection, secret);
      running.set(key, answer);
      const forget = () => { if (running.get(key) === answer) running.delete(key); };
      answer.then(() => {
        const timer = setTimeout(forget, 60000);
        if (typeof timer === 'object') timer.unref?.();
      }, forget);
    }
    return structuredClone(await answer);
  };
}
