// Ids that sort by time, and random secrets for links and codes.
import { KapkaError } from './errors.mjs';
import { nowIso } from './time.mjs';

/** Digits come first, as in ASCII, so text order = time order. */
const ALPHABET = '234567abcdefghijklmnopqrstuvwxyz';
const URL_SAFE = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const TIME_CHARS = 9;
const RANDOM_CHARS = 11;
const ID_RE = /^([a-z]{3})_[2-7a-z]{20}$/;

/** Both alphabets have a power-of-two length, so the mask adds no bias. */
function randomChars(alphabet, length) {
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  let out = '';
  for (const b of bytes) out += alphabet[b & (alphabet.length - 1)];
  return out;
}

/**
 * The time part comes from the one clock (`time.mjs`), so tests with setClock get ids in the order of their clock.
 * Ids of the same millisecond have no defined order.
 * @param {string} prefix 3 lowercase letters
 * @returns {string} `${prefix}_` + 20 chars: 9 of ms time + 11 random
 */
export function newId(prefix) {
  if (typeof prefix !== 'string' || !/^[a-z]{3}$/.test(prefix)) {
    throw new KapkaError('internal', `bad id prefix: ${String(prefix)}`);
  }
  let ms = Date.parse(nowIso());
  let time = '';
  for (let i = 0; i < TIME_CHARS; i++) {
    time = ALPHABET[ms % 32] + time;
    ms = Math.floor(ms / 32);
  }
  return `${prefix}_${time}${randomChars(ALPHABET, RANDOM_CHARS)}`;
}

/** Only ids made by newId have a prefix; 'usr_local' and Supabase user ids give null. @param {string} id @returns {string|null} */
export function prefixOf(id) {
  return typeof id === 'string' ? (ID_RE.exec(id)?.[1] ?? null) : null;
}

/** @param {string} id @param {string} [prefix] @returns {boolean} */
export function isId(id, prefix) {
  const found = prefixOf(id);
  return found !== null && (prefix === undefined || found === prefix);
}

/** @returns {string} 32 url-safe random chars (tokens, share links, sign-in links) */
export function randomToken() {
  return randomChars(URL_SAFE, 32);
}

/** @returns {string} 6 digits, for SMS/phone verification codes */
export function randomDigits6() {
  const limit = 4294000000; // the largest multiple of 1 000 000 below 2^32: higher draws are thrown away, so no digit is likelier
  const buf = new Uint32Array(1);
  do crypto.getRandomValues(buf); while (buf[0] >= limit);
  return String(buf[0] % 1000000).padStart(6, '0');
}

/** @returns {string} 10 chars of the id alphabet, WITHOUT the dash; screens show it as 'xxxxx-xxxxx' */
export function randomPairingCode() {
  return randomChars(ALPHABET, 10);
}
