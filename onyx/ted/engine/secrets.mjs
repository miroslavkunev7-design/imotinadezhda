// Encryption at rest, hashes, and the removal of secrets from everything that is logged or shown to the model.
import { KapkaError } from './errors.mjs';
import { canonical } from './json.mjs';

const HIDDEN = '[скрито]';
const VERSION = 'v1';
const encoder = new TextEncoder();

function toBase64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

function fromBase64(text) {
  return Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
}

/**
 * AES-256-GCM with the key from env KAPKA_SECRET_KEY (base64, 32 bytes). Output 'v1.' + base64(iv) + '.' + base64(ct).
 * `aad` is the id of the row that holds the value (DATA-MODEL §0): a value copied to another row then does not decrypt.
 * It is optional, but both calls must give the same one.
 * @param {string} keyB64
 * @returns {{encrypt(plain:string, aad?:string):Promise<string>, decrypt(enc:string, aad?:string):Promise<string>}}
 */
export function createCipher(keyB64) {
  let raw = null;
  try {
    raw = fromBase64(keyB64 ?? '');
  } catch {
    // falls through to the length check, so the message never repeats the key
  }
  if (raw?.length !== 32) {
    throw new KapkaError('needs_key', 'KAPKA_SECRET_KEY must be 32 bytes in base64', {
      userMessage: 'Ключът KAPKA_SECRET_KEY липсва или не е правилен.',
    });
  }
  let imported;
  const key = () => (imported ??= crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']));
  const params = (iv, aad) => (aad === undefined ? { name: 'AES-GCM', iv } : { name: 'AES-GCM', iv, additionalData: encoder.encode(aad) });

  return {
    async encrypt(plain, aad) {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const ct = await crypto.subtle.encrypt(params(iv, aad), await key(), encoder.encode(plain));
      return `${VERSION}.${toBase64(iv)}.${toBase64(new Uint8Array(ct))}`;
    },
    async decrypt(enc, aad) {
      try {
        const [version, iv, ct, ...rest] = enc.split('.');
        if (version !== VERSION || !iv || !ct || rest.length) throw new Error('unknown format');
        const plain = await crypto.subtle.decrypt(params(fromBase64(iv), aad), await key(), fromBase64(ct));
        return new TextDecoder().decode(plain);
      } catch {
        throw new KapkaError('internal', 'stored secret cannot be decrypted (changed key, wrong row or damaged value)', {
          userMessage: 'Запазеният достъп не може да се прочете. Свържи го наново.',
        });
      }
    },
  };
}

/** @param {string} s @returns {Promise<string>} hex sha256 */
export async function sha256Hex(s) {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(s));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

const SECRET_KEY_NAME = /pass|secret|token|key|otp|code|cookie|authorization/i;

/** Shapes that are secrets wherever they stand. */
const TOKEN_SHAPES = [
  /-----BEGIN [A-Z ]{0,30}PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]{0,30}PRIVATE KEY-----|$)/g,
  /(?<![\w-])sk-[\w-]{16,}/g,
  /(?<![\w-])[srp]k_(?:live|test)_\w{10,}/g,
  /(?<![\w-])(?:xox[a-z]|xapp)-[\w-]{8,}/g,
  /(?<![\w-])eyJ[\w-]{8,}\.[\w-]{4,}(?:\.[\w-]*)?/g,
  /(?<!\w)(?:gh[pousr]_|github_pat_)\w{20,}/g,
  /(?<![\w-])AIza[\w-]{30,}/g,
  /(?<![\w-])ya29\.[\w.-]{20,}/g,
  /(?<!\w)whsec_[\w+/=-]{16,}/g,
  /(?<!\w)AKIA[0-9A-Z]{16}(?!\w)/g,
  /(?<!\w)\d{8,10}:[\w-]{35}(?![\w-])/g, // Telegram bot
];

const SEPARATOR = String.raw`\\?["']?[ \t]{0,3}[:=][ \t]{0,3}`;
const VALUE = String.raw`"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|\\?["']?[^\s"'\\,;&<>]+`;

/** A name that always means a secret: any value after it is hidden. */
const STRONG = new RegExp(String.raw`((?:password|passwd|passphrase|pwd|secret|otp|парола)${SEPARATOR})(${VALUE})`, 'giu');
/** A name that may be harmless ("key: value"): only a long random-looking value is hidden. Our own thread_key and the like are ids the model needs. */
const WEAK = new RegExp(
  String.raw`((?:token|cookie|code|(?<!(?:thread|idempotency|dedupe|occurrence|storage|public)[_-])key)${SEPARATOR}\\?["']?)([\w+/=.~-]{20,})`, 'giu',
);
const AUTH_HEADER = new RegExp(String.raw`(authorization${SEPARATOR}\\?["']?(?:(?:bearer|basic)[ \t]+)?)([^\s"'\\,;]+)`, 'gi');
const COOKIE_HEADER = /(cookie[ \t]{0,3}:[ \t]{0,3})([^\n"'=]{1,200}=[^\n"']*)/gi;
const BEARER = /(\bbearer[ \t]+)([\w+/=.~-]{16,})/gi;
const URL_LOGIN = /(\b[a-z][a-z0-9+.-]{0,20}:\/\/[^\s/:@]{1,100}:)([^\s/@]{1,300})(?=@)/gi;
const SIGNIN_LINK = /((?:signin\?t=|private-signin(?:\.html#|\/)))([\w-]{20,})/gi;
const ONE_TIME_CODE = /((?:one-time (?:code|password)|(?:verification|security|login|sign-in) code|код за (?:потвърждение|вход|достъп|сигурност)|еднократ\p{L}* (?:код|парола))[^\d\n]{0,20})(\d{4,8})(?!\d)/giu;

const looksRandom = (s) => /\d/.test(s) || (/[a-z]/.test(s) && /[A-Z]/.test(s));

/**
 * For free text (tool results, page content before logging). Doing it twice changes nothing more.
 * @param {string} text @returns {string}
 */
export function redactText(text) {
  let out = String(text ?? '');
  for (const shape of TOKEN_SHAPES) out = out.replace(shape, HIDDEN);
  const hideRandom = (all, before, value) => (looksRandom(value) ? before + HIDDEN : all);
  const hideAll = (all, before) => before + HIDDEN;
  return out
    .replace(URL_LOGIN, hideAll)
    .replace(SIGNIN_LINK, hideAll)
    .replace(COOKIE_HEADER, hideAll)
    .replace(AUTH_HEADER, hideAll)
    .replace(BEARER, hideRandom)
    .replace(STRONG, (all, before, value) => {
      const open = /^\\?["']/.exec(value)?.[0] ?? '';
      const close = open && value.length > open.length && value.endsWith(open) ? open : '';
      return before + open + HIDDEN + close;
    })
    .replace(WEAK, hideRandom)
    .replace(ONE_TIME_CODE, hideAll);
}

/**
 * Replaces everything that looks like a secret in a JSON value: the whole value under a key matching
 * /pass|secret|token|key|otp|code|cookie|authorization/i (only true, false and null stay), and token shapes inside every other string.
 * Returns a deep copy; the input is not changed.
 * @template T @param {T} value @returns {T}
 */
export function redact(value) {
  return copy(value, []);
}

function copy(value, parents) {
  if (typeof value === 'string') return redactText(value);
  if (value === null || typeof value !== 'object') return value;
  if (parents.includes(value)) return '[цикъл]';
  if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer) return `[${value.byteLength} байта]`;
  if (typeof value.toJSON === 'function') return copy(value.toJSON(), [...parents, value]);
  const inside = [...parents, value];
  if (Array.isArray(value)) return value.map((item) => copy(item, inside));
  return Object.fromEntries(Object.entries(value).map(([key, item]) => {
    const harmless = item === null || item === undefined || typeof item === 'boolean';
    return [key, SECRET_KEY_NAME.test(key) && !harmless ? HIDDEN : copy(item, inside)];
  }));
}

/** Canonical JSON (sorted keys, no whitespace) → sha256 hex. Used for approval.input_hash and dedupe keys. @param {unknown} value @returns {Promise<string>} */
export function hashCanonical(value) {
  return sha256Hex(canonical(value));
}
