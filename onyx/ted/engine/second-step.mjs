// The second step of signing in: a code from an authenticator app (TOTP, RFC 6238: SHA-1, 6 digits, 30 seconds) or one of ten recovery codes.
// Everything is in one column of the profile and changes only by compare-and-set, so a code can never work twice, also when two requests come together.
import { KapkaError } from './errors.mjs';
import { sha256Hex } from './secrets.mjs';
import { addMs, nowIso } from './time.mjs';

/** @typedef {import('./store/store.mjs').UserStore} UserStore */
/**
 * @typedef {Object} SecondStepRow   profiles.second_step
 * @property {string|null} secret_enc     encrypted with KAPKA_SECRET_KEY; null while it is only being set up
 * @property {string|null} pending_enc    a new secret that no code has confirmed yet
 * @property {string|null} pending_at
 * @property {string|null} enabled_at
 * @property {number} counter             the last 30-second window whose code was used
 * @property {string[]} recovery          sha256 of the recovery codes that are left
 * @property {number} fails               wrong codes from everywhere since `fails_since`
 * @property {string|null} fails_since
 * @property {Record<string, {fails:number, at:string}>} doors   wrong codes of one sign-in: the id of its link or token, or the session of Supabase
 * @property {string[]} passed            sign-ins of Supabase that have passed the step (they have no row of their own)
 */

const STEP_S = 30;
const DIGITS = 6;
/** One window back and one ahead: the clock of a phone is rarely exact. */
const DRIFT = 1;
/** Wrong codes of one sign-in, which is then refused for a while. Whoever holds a stolen link locks only that link. */
const MAX_FAILS = 5;
const LOCK_MS = 15 * 60000;
/** Wrong codes of all sign-ins together in a day; after that only a recovery code opens. Three codes are good at a time, so a whole year of guessing finds one with about 2%. */
const MAX_FAILS_DAY = 20;
const DAY_MS = 24 * 60 * 60000;
const PENDING_MS = 15 * 60000;
const RECOVERY_CODES = 10;
const MAX_PASSED = 50;
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const EMPTY = Object.freeze({ secret_enc: null, pending_enc: null, pending_at: null, enabled_at: null, counter: 0, recovery: [], fails: 0, fails_since: null, doors: {}, passed: [] });

export function toBase32(bytes) {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
    value &= (1 << bits) - 1;
  }
  return bits ? out + B32[(value << (5 - bits)) & 31] : out;
}

function fromBase32(text) {
  const out = [];
  let bits = 0;
  let value = 0;
  for (const c of text) {
    value = (value << 5) | B32.indexOf(c);
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
    value &= (1 << bits) - 1;
  }
  return Uint8Array.from(out);
}

/** @param {Uint8Array} secret @param {number} counter @param {number} [digits] */
export async function totp(secret, counter, digits = DIGITS) {
  const key = await crypto.subtle.importKey('raw', secret, { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
  const message = new DataView(new ArrayBuffer(8));
  message.setUint32(0, Math.floor(counter / 2 ** 32));
  message.setUint32(4, counter >>> 0);
  const mac = new DataView(await crypto.subtle.sign('HMAC', key, message.buffer));
  const at = mac.getUint8(19) & 15;
  return String((mac.getUint32(at) & 0x7fffffff) % 10 ** digits).padStart(digits, '0');
}

const windowNow = () => Math.floor(Date.parse(nowIso()) / 1000 / STEP_S);
const clean = (code) => String(code ?? '').toUpperCase().replace(/[\s-]/g, '');
const aad = (store) => `second_step:${store.userId}`;
const newRecovery = () => toBase32(crypto.getRandomValues(new Uint8Array(10))); // 80 bits
const pretty = (code) => code.match(/.{4}/g).join('-');

const wrong = () => new KapkaError('unauthorized', 'wrong second-step code', { userMessage: 'Този код не е верен или вече е използван. Изчакай следващия и опитай пак.', details: { second_step: true, wrong: true } });
/** What the sign-in screen gets when only the code is missing. */
export const codeNeeded = () => new KapkaError('unauthorized', 'a second-step code is needed', { userMessage: 'Въведи кода от приложението за удостоверяване.', details: { second_step: true } });
const isOn = (row) => Boolean(row?.enabled_at);
export { isOn as secondStepOn };

/** Runs until the row did not change under it. `make` gets the row and gives {next, answer} or throws. */
async function change(store, make) {
  for (let i = 0; i < 20; i++) {
    const before = (await store.get('profiles', store.userId))?.second_step ?? null;
    const { next, answer, error } = await make({ ...EMPTY, ...before });
    if (await store.updateIf('profiles', store.userId, { second_step: next }, { second_step: before })) {
      if (error) throw error;
      return answer;
    }
  }
  throw new KapkaError('conflict', 'the second step keeps changing');
}

/** @param {Uint8Array} secret @returns {Promise<number|null>} the window the code belongs to, only when it is later than the last used one */
async function windowOf(secret, code, after) {
  const now = windowNow();
  let found = null;
  for (let w = now - DRIFT; w <= now + DRIFT; w++) if (await totp(secret, w) === code && w > after) found ??= w;
  return found;
}

/** @param {{cipher:import('./adapters.mjs').Cipher}} deps */
export function createSecondStep({ cipher }) {
  const secretOf = async (store, enc) => fromBase32(await cipher.decrypt(enc, aad(store)));

  /** One use of a code. A wrong one is counted in the store, so a new process or another address does not start again from nothing. */
  async function spend(store, code, door, then = (row) => row) {
    const given = clean(code);
    return change(store, async (row) => {
      if (!isOn(row)) throw new KapkaError('invalid_state', 'the second step is off', { userMessage: 'Втората стъпка не е включена.' });
      const now = nowIso();
      const { locked_until: _old, ...rest } = row; // rows from before the lock belonged to one sign-in
      const doors = Object.fromEntries(Object.entries(row.doors).filter(([, d]) => addMs(d.at, LOCK_MS) > now));
      const { [door]: mine, ...others } = doors;
      // a right code does not give the others new tries, so the count of the day stays
      const good = { ...rest, doors: others };
      // 80 random bits cannot be guessed, so a recovery code opens also when the short codes are locked: nobody can shut the owner out
      if (/^[A-Z2-7]{16}$/.test(given)) {
        const hash = await sha256Hex(given);
        if (row.recovery.includes(hash)) {
          const recovery = row.recovery.filter((h) => h !== hash);
          return { next: then({ ...good, recovery }), answer: { by: 'recovery', recovery_left: recovery.length } };
        }
      }
      const isNewDay = !row.fails_since || addMs(row.fails_since, DAY_MS) <= now;
      const until = mine?.fails >= MAX_FAILS ? addMs(mine.at, LOCK_MS) : null;
      const dayUntil = !isNewDay && row.fails >= MAX_FAILS_DAY ? addMs(row.fails_since, DAY_MS) : null;
      if (until || dayUntil) {
        const wait = Math.ceil((Date.parse(dayUntil ?? until) - Date.parse(now)) / 1000);
        const userMessage = dayUntil ? `Днес имаше твърде много грешни кодове. Влез с резервен код или опитай пак след ${Math.ceil(wait / 3600)} ч.`
          : `Твърде много грешни кодове. Опитай пак след ${Math.ceil(wait / 60)} мин., влез с нова връзка или с резервен код.`;
        throw new KapkaError('rate_limited', 'too many wrong codes', { userMessage, details: { second_step: true, retry_after: wait } });
      }
      if (/^\d{6}$/.test(given)) {
        const at = await windowOf(await secretOf(store, row.secret_enc), given, row.counter);
        if (at !== null) return { next: then({ ...good, counter: at }), answer: { by: 'code', recovery_left: row.recovery.length } };
      }
      return {
        next: { ...rest, fails: isNewDay ? 1 : row.fails + 1, fails_since: isNewDay ? now : row.fails_since, doors: { ...others, [door]: { fails: (mine?.fails ?? 0) + 1, at: now } } }, error: wrong(),
      };
    });
  }

  return Object.freeze({
    /** @param {UserStore} store */
    async status(store) {
      const row = (await store.get('profiles', store.userId))?.second_step;
      return { enabled: isOn(row), enabled_at: row?.enabled_at ?? null, recovery_left: isOn(row) ? row.recovery.length : 0 };
    },

    /** A new secret that does nothing until a code from the phone has proved that it was saved there. @param {UserStore} store */
    async begin(store) {
      const secret = toBase32(crypto.getRandomValues(new Uint8Array(20)));
      const enc = await cipher.encrypt(secret, aad(store));
      await change(store, (row) => {
        if (isOn(row)) throw new KapkaError('invalid_state', 'it is on already', { userMessage: 'Втората стъпка вече е включена. За нов телефон първо я изключи.' });
        return { next: { ...row, pending_enc: enc, pending_at: nowIso() } };
      });
      return { secret: secret.match(/.{4}/g).join(' '), uri: `otpauth://totp/${encodeURIComponent('Kapka')}?secret=${secret}&issuer=Kapka&algorithm=SHA1&digits=${DIGITS}&period=${STEP_S}` };
    },

    /** @param {UserStore} store @param {string} code @param {string|null} [session] the sign-in of Supabase that turns it on stays signed in @returns {Promise<{recovery_codes:string[]}>} shown once */
    async confirm(store, code, session = null) {
      const codes = Array.from({ length: RECOVERY_CODES }, newRecovery);
      const recovery = await Promise.all(codes.map(sha256Hex));
      await change(store, async (row) => {
        if (isOn(row) || !row.pending_enc || row.pending_at < addMs(nowIso(), -PENDING_MS)) throw new KapkaError('invalid_state', 'nothing to confirm', { userMessage: 'Започни включването отначало.' });
        const at = await windowOf(await secretOf(store, row.pending_enc), clean(code), 0);
        if (at === null) throw new KapkaError('bad_request', 'the code does not fit', { userMessage: 'Кодът не съвпада. Провери дали часовникът на телефона е верен и опитай със следващия код.' });
        return { next: { ...EMPTY, secret_enc: row.pending_enc, enabled_at: nowIso(), counter: at, recovery, passed: session ? [session] : [] } };
      });
      return { recovery_codes: codes.map(pretty) };
    },

    /** @param {UserStore} store @param {string} code @param {string|null} [session] the sign-in of Supabase that passes with it @param {string} [door] whose wrong codes these are */
    spend: (store, code, session = null, door = session ?? '*') => spend(store, code, door, (row) => (session ? { ...row, passed: [session, ...row.passed.filter((s) => s !== session)].slice(0, MAX_PASSED) } : row)),

    /** Needs a code: whoever sits at an open screen must not be able to take the lock away. @param {UserStore} store @param {string} code @param {string} [door] */
    disable: (store, code, door = '*') => spend(store, code, door, () => null),

    /** Every sign-in of Supabase has to show a code again. @param {UserStore} store @param {string|null} [keep] */
    async forgetPassed(store, keep = null) {
      await change(store, (row) => ({ next: isOn(row) ? { ...row, passed: row.passed.filter((s) => s === keep) } : row.pending_enc ? row : null }));
    },
  });
}

/** Without any code. Only for whoever holds the data folder itself (`npm run signin -- --reset-second-step`). @param {UserStore} store */
export async function clearSecondStep(store) {
  const had = isOn((await store.get('profiles', store.userId))?.second_step);
  await store.update('profiles', store.userId, { second_step: null });
  return had;
}
