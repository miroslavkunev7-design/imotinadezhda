// Phone calls through Telnyx. An incoming call: the owner's number, then the PIN, then a recording that becomes a message. An outgoing call: the text is spoken.
import { KapkaError } from '../errors.mjs';
import { sha256Hex } from '../secrets.mjs';
import { addMs, nowIso } from '../time.mjs';
import { CHANNEL_NAMES, checkCode, cleanId, fromBase64, joinBytes, sameBytes } from './base.mjs';
import { accepted, callProvider, download, hookUrl, needKeys, readHttps, readJson, refuseFiles, rejected, shortPlain } from './sms.mjs';

/** @typedef {import('./base.mjs').ChannelAdapter} ChannelAdapter */

const API = 'https://api.telnyx.com/v2';
const ENV = ['PHONE_API_KEY', 'PHONE_FROM'];
const NAME = CHANNEL_NAMES.phone;
const VOICE = 'Azure.bg-BG-KalinaNeural';
const MAX_TEXT = 1000;
const PIN_TRIES = 3;
/** Wrong PINs in a row, over all calls, before no call is taken for a while. */
const PIN_FREE = 3;
const LOCK_MS = 15 * 60000;
const MAX_LOCK_MS = 24 * 3600000;
/** A new PIN. An older one of 4 or 5 digits still opens the phone, with the same limits. */
const NEW_PIN = /^\d{6,8}$/;
const TYPED_PIN = /^\d{4,8}$/;
const MAX_AGE = 300;
const MAX_MESSAGE_SECONDS = 300;
const ROUNDS = 100000;

const utf8 = (s) => new TextEncoder().encode(s);
const b64 = (bytes) => btoa(String.fromCharCode(...bytes));

/** @param {string} pin @param {Uint8Array} salt @param {number} rounds */
async function derive(pin, salt, rounds) {
  const key = await crypto.subtle.importKey('raw', utf8(pin), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: rounds }, key, 256));
}
/** @param {string} pin @returns {Promise<string>} */
export async function hashPin(pin) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2.${ROUNDS}.${b64(salt)}.${b64(await derive(pin, salt, ROUNDS))}`;
}
/** @param {string} pin @param {unknown} hash @returns {Promise<boolean>} */
export async function checkPin(pin, hash) {
  const [kind, rounds, salt, wanted] = String(hash ?? '').split('.');
  if (kind !== 'pbkdf2' || !TYPED_PIN.test(pin) || !(Number(rounds) > 0) || !salt || !wanted) return false;
  return sameBytes(fromBase64(wanted) ?? new Uint8Array(), await derive(pin, fromBase64(salt) ?? new Uint8Array(), Number(rounds)));
}

/** How long the phone stays closed after this many wrong PINs in a row: 15 minutes, then twice as long each time, at most a day. */
const lockFor = (fails) => (fails < PIN_FREE ? 0 : Math.min(MAX_LOCK_MS, LOCK_MS * 2 ** Math.min(20, fails - PIN_FREE)));

/**
 * Counts the wrong PINs in `channels.verify`, so a new call is not a new start. A try is written down before it is compared, and only over the row it was read from:
 * of two calls at the same moment one has to read again, and sees the try of the other. Connecting the phone anew writes a new `verify` and so opens it at once.
 * @param {{store:import('../store/store.mjs').UserStore, id:string, notify:(input:object) => Promise<unknown>, log:(entry:object) => Promise<unknown>}} deps
 * @returns {import('./base.mjs').PinGuard}
 */
export function createPinGuard({ store, id, notify, log }) {
  const read = async () => (await store.get('channels', id))?.verify ?? null;
  const isLocked = (verify) => Boolean(verify?.pin_until && verify.pin_until > nowIso());
  /** @param {(verify:object|null) => object|null} next   null = nothing to write @returns {Promise<object|null>} what stood there before the write */
  async function change(next) {
    for (let tries = 0; tries < 50; tries++) {
      const verify = await read();
      const wanted = next(verify);
      if (!wanted) return null;
      if (await store.updateIf('channels', id, { verify: wanted }, { verify })) return verify;
    }
    throw new KapkaError('conflict', 'the channel keeps changing'); // the provider brings the event again
  }

  return Object.freeze({
    locked: async () => isLocked(await read()),

    async attempt(eventId, pin) {
      if (!TYPED_PIN.test(pin)) return isLocked(await read()) ? 'locked' : 'wrong'; // silence is not a guess
      let hash = null;
      let fails = 0;
      let refused = false;
      const counted = await change((verify) => {
        hash = verify?.pin_hash ?? null;
        fails = verify?.pin_fails ?? 0;
        // the same event brought again: it was counted already
        if (!hash || verify.pin_last === eventId) return null;
        refused = isLocked(verify);
        if (refused) return null;
        fails += 1;
        const wait = lockFor(fails);
        return { ...verify, pin_fails: fails, pin_last: eventId, ...(wait && { pin_until: addMs(nowIso(), wait) }) };
      });
      if (refused) return 'locked';
      if (await checkPin(pin, hash)) {
        let same = true;
        await change((verify) => {
          same = verify?.pin_hash === hash;
          if (!same || verify.pin_fails === undefined) return null;
          const { pin_fails: _fails, pin_until: _until, pin_last: _last, ...clean } = verify;
          return clean;
        });
        if (!same) return 'wrong'; // the owner has just set another one
        if (!NEW_PIN.test(pin)) {
          await notify({
            kind: 'update', title: 'Смени ПИН-а за телефона', link: { panel: 'channels' }, ref: { type: 'channel', id }, dedupe_key: `pin-short:${id}`,
            body: 'Твоят ПИН е от времето, когато стигаха 4 цифри. Той още важи, но се налучква по-лесно. В „Канали“, карта „Телефон“, натисни „Нов ПИН“ и избери поне 6 цифри.',
          });
        }
        return 'ok';
      }
      if (counted && fails === PIN_FREE) {
        await log({ type: 'error', actor: 'system', app: 'phone', summary: `Телефонът е затворен за обаждания: ${PIN_FREE} грешни ПИН-а подред`, ok: false, error_code: 'rate_limited' });
        await notify({
          kind: 'risk', importance: 'high', title: 'Грешен ПИН по телефона', link: { panel: 'channels' }, ref: { type: 'channel', id }, dedupe_key: `pin-locked:${id}:${eventId}`,
          body: `Някой набра ${PIN_FREE} пъти подред грешен ПИН от твоя номер. Номерът може да е подправен. Не приемам обаждания 15 минути, а след всеки следващ грешен ПИН чакам двойно повече, най-много ден. Ако беше ти и искаш веднага да се обадиш, отвори „Канали“, карта „Телефон“, и натисни „Нов ПИН“.`,
        });
      }
      return 'wrong';
    },
  });
}

/** Where a call is. Telnyx keeps it and gives it back inside the signed event, so the caller cannot change it. */
const packState = (state) => b64(utf8(JSON.stringify(state)));
function readState(text) {
  const bytes = typeof text === 'string' ? fromBase64(text) : null;
  return (bytes && readJson(bytes)) || {};
}

/**
 * `publicKey` (base64) checks the webhooks; without it the key is asked from Telnyx during setup and kept in the secret of the channel.
 * @param {{apiKey?:string, from?:string, publicKey?:string, fetch?:typeof fetch}} [opts] @returns {ChannelAdapter}
 */
export function createPhoneChannel({ apiKey, from, publicKey, fetch = globalThis.fetch } = {}) {
  const ready = Boolean(apiKey && from);
  const api = (path, more = {}) => callProvider({ fetch, name: NAME, url: `${API}${path}`, headers: { authorization: `Bearer ${apiKey}` }, ...more });

  async function dial(connectionId, to, text, key) {
    const res = await api('/calls', {
      send: true, json: { connection_id: connectionId, to, from, timeout_secs: 40, time_limit_secs: 600, command_id: (await sha256Hex(key)).slice(0, 36), client_state: packState({ do: 'say', text }) },
    });
    const id = res.lost ? null : res.data?.data?.call_control_id;
    return id ? { external_id: String(id), status: /** @type {const} */ ('sent'), thread_key: to } : { external_id: '', status: /** @type {const} */ ('unknown'), thread_key: to };
  }

  /** @returns {Promise<'bad_signature'|'too_old'|null>} */
  async function signatureProblem(headers, body, key) {
    const timestamp = headers.get('telnyx-timestamp') ?? '';
    const signature = fromBase64(headers.get('telnyx-signature-ed25519') ?? '');
    const raw = fromBase64(key);
    if (raw?.length !== 32) throw new KapkaError('needs_key', 'the public key of Telnyx is not readable');
    const imported = await crypto.subtle.importKey('raw', raw, { name: 'Ed25519' }, false, ['verify']);
    if (signature?.length !== 64 || !await crypto.subtle.verify({ name: 'Ed25519' }, imported, signature, joinBytes([`${timestamp}|`, body]))) return 'bad_signature';
    const age = /^\d{1,12}$/.test(timestamp) ? Math.abs(Date.parse(nowIso()) / 1000 - Number(timestamp)) : Infinity;
    return age <= MAX_AGE ? null : 'too_old';
  }

  return Object.freeze({
    kind: 'phone',
    supportsButtons: false,
    maxTextLength: MAX_TEXT,
    status: () => ({ status: ready ? 'работи' : 'нужен е ключ', name: NAME, kind: 'phone', env: ENV }),

    async setup(channel, _secret, { public_url: base, pairing_code: code, input }) {
      needKeys(ready, NAME, ENV);
      const pin = String(input?.pin ?? '');
      if (!NEW_PIN.test(pin)) throw new KapkaError('bad_request', 'a PIN of 6 to 8 digits is needed', { userMessage: 'ПИН-ът е от 6 до 8 цифри.' });
      const url = hookUrl(base, `phone/${channel.id}`, NAME);
      // before anything is changed there: calls whose events cannot be checked are of no use
      const key = publicKey ?? (await api('/public_key', { method: 'GET', accept: [404] })).data?.data?.public;
      if (fromBase64(String(key ?? ''))?.length !== 32) throw new KapkaError('needs_key', 'the public key of Telnyx is not known', { userMessage: 'Не намерих публичния ключ на Telnyx, с който се проверяват обажданията.' });
      const number = (await api(`/phone_numbers?${new URLSearchParams({ 'filter[phone_number]': from })}`, { method: 'GET' })).data?.data?.find((n) => cleanId('phone', n.phone_number) === cleanId('phone', from));
      if (!number) throw new KapkaError('not_found', 'PHONE_FROM is not a number of this account', { userMessage: `Номерът ${from} не е в профила ти в Telnyx.` });
      const app = number.connection_id ? (await api(`/call_control_applications/${encodeURIComponent(number.connection_id)}`, { method: 'GET', accept: [404] })).data?.data : null;
      if (!app) throw new KapkaError('invalid_state', 'the number has no Voice API application', { userMessage: `В Telnyx свържи номера ${from} с приложение за гласови обаждания (Voice API) и опитай пак.` });
      await api(`/call_control_applications/${encodeURIComponent(number.connection_id)}`, { method: 'PATCH', json: { application_name: app.application_name, webhook_event_url: url, webhook_api_version: '2' } });
      const digits = code.split('').join(', ');
      const call = await dial(String(number.connection_id), input.phone, `Здравей. Кодът за Тед е: ${digits}. Повтарям: ${digits}.`, `setup:${channel.id}:${code}`);
      return {
        channel_patch: { address: from, external: { connection_id: String(number.connection_id) }, verify: { pin_hash: await hashPin(pin) } }, secret: { public_key: key },
        instructions_bg: `${call.status === 'sent' ? `Звъня на ${input.phone} и казвам кода.` : `Не е сигурно дали обаждането до ${input.phone} тръгна. Ако не звънне до минута, започни отначало.`} Въведи го тук. Приложението „${app.application_name}“ в Telnyx вече изпраща обажданията към Тед.`,
      };
    },

    /** The code was spoken on that phone, so only that number is proven. */
    async verify(channel, input) {
      const target = cleanId('phone', channel.verify?.target);
      const given = input.from_id === undefined ? target : cleanId('phone', input.from_id);
      if (!target || given !== target || !await checkCode(channel, input.code)) return { ok: false };
      return { ok: true, identity: { external_id: target, display_name: input.display_name ?? null } };
    },

    /** Also leads the call: each event asks for the next step. A repeated event repeats a step with the same command_id, and Telnyx leaves that out. Without a `guard` no call is taken. */
    async parseWebhook({ headers, body }, channel, secret, guard = null) {
      needKeys(ready, NAME, ENV);
      const key = publicKey ?? secret?.public_key;
      if (!key) throw new KapkaError('needs_key', 'the public key of Telnyx is not known');
      const problem = await signatureProblem(headers, body, key);
      if (problem) return rejected(problem);
      const event = readJson(body)?.data;
      const p = event?.payload;
      if (!event?.id || !event.event_type || !p) return rejected('bad_payload');
      if (!channel) return rejected('no_channel');

      const state = readState(p.client_state);
      const step = async (action, more = {}) => {
        try {
          await api(`/calls/${encodeURIComponent(p.call_control_id)}/actions/${action}`, { json: { command_id: event.id, ...more }, timeout: 5000 });
        } catch (e) {
          // the caller has hung up meanwhile; anything else goes back as an error, and Telnyx brings the event again
          if (!['bad_request', 'not_found'].includes(e?.code)) throw e;
        }
        return accepted();
      };
      const say = (text, next) => step('speak', { payload: text, voice: VOICE, client_state: packState(next) });
      const askPin = (text, left) => step('gather_using_speak', {
        payload: text, voice: VOICE, minimum_digits: 4 /* an older PIN */, maximum_digits: 8, terminating_digit: '#', valid_digits: '0123456789', maximum_tries: 1, timeout_millis: 15000, client_state: packState({ do: 'pin', left }),
      });
      const owner = cleanId('phone', channel.verify?.target);
      const pinHash = channel.verify?.code_hash ? null : channel.verify?.pin_hash; // while a code waits nobody is the owner yet

      switch (event.event_type) {
        case 'call.initiated': {
          if (p.direction !== 'incoming') return accepted();
          if (channel.status !== 'active' || !pinHash || !owner || cleanId('phone', p.from) !== owner || !guard || await guard.locked()) return step('reject', { cause: 'CALL_REJECTED' });
          return step('answer', { client_state: packState({ do: 'pin', left: PIN_TRIES }) });
        }
        case 'call.answered':
          if (state.do === 'say') return say(state.text, { do: 'bye' });
          return state.do === 'pin' ? askPin('Здравей, тук е Тед. Набери ПИН кода си и натисни диез.', state.left) : accepted();
        case 'call.gather.ended': {
          if (state.do !== 'pin' || p.status === 'call_hangup') return accepted();
          const answer = guard && pinHash ? await guard.attempt(String(event.id), String(p.digits ?? '')) : 'locked';
          if (answer === 'locked') return say('Имаше твърде много грешни опити. Отвори Тед на екрана си. Дочуване.', { do: 'bye' });
          if (answer === 'ok') return say('Слушам те. Говори след сигнала. Когато свършиш, затвори.', { do: 'listen' });
          const left = Number(state.left) - 1;
          return left > 0 ? askPin('Кодът не е верен. Опитай пак и натисни диез.', left) : say('Кодът не е верен. Дочуване.', { do: 'bye' });
        }
        case 'call.speak.ended':
          if (state.do === 'bye') return step('hangup');
          if (state.do !== 'listen') return accepted();
          return step('record_start', { format: 'mp3', channels: 'single', recording_track: 'inbound', play_beep: true, max_length: MAX_MESSAGE_SECONDS, client_state: packState({ do: 'heard' }) });
        case 'call.recording.saved': {
          const url = p.recording_urls?.mp3;
          // only a recording that this code began after the right PIN has this mark
          if (state.do !== 'heard' || !owner || !url) return accepted();
          return accepted({
            messages: [{
              kind: 'phone', external_id: String(p.call_leg_id ?? event.id), thread_key: owner, from_id: owner, from_name: null, to_ids: [from], subject: null, text: '', quoted: null,
              attachments: [{ name: 'обаждане.mp3', mime: 'audio/mpeg', url, voice: true, ...(p.call_leg_id && { call_leg_id: p.call_leg_id }) }],
              auth: { sender_verified: 'yes', signature_ok: true }, direct: true, at: Number.isNaN(Date.parse(event.occurred_at)) ? nowIso() : new Date(event.occurred_at).toISOString(),
            }],
          });
        }
        default:
          return accepted();
      }
    },

    async send(channel, _secret, msg) {
      needKeys(ready, NAME, ENV);
      refuseFiles(msg, NAME);
      const to = cleanId('phone', msg.to_id);
      if (!to) throw new KapkaError('bad_request', 'not a phone number', { userMessage: 'Това не е телефонен номер с код на държавата.' });
      const connection = channel.external?.connection_id;
      if (!connection) throw new KapkaError('invalid_state', 'the phone is not set up', { userMessage: 'Телефонът още не е свързан.' });
      const text = shortPlain(msg, MAX_TEXT, NAME);
      if (!text) throw new KapkaError('bad_request', 'an empty message');
      return dial(connection, to, text, msg.idempotency_key);
    },

    /** The address works for ten minutes; after that a new one is asked for. */
    async fetchAttachment(_channel, _secret, ref) {
      needKeys(ready, NAME, ENV);
      const first = readHttps(ref.url) ? await download({ fetch, name: NAME, url: ref.url }).catch(() => null) : null;
      if (first) return { bytes: first.bytes, mime: 'audio/mpeg' };
      if (!ref.call_leg_id) throw new KapkaError('not_found', 'the recording is gone');
      const { data } = await api(`/recordings?${new URLSearchParams({ 'filter[call_leg_id]': ref.call_leg_id })}`, { method: 'GET' });
      const url = data?.data?.[0]?.download_urls?.mp3;
      if (!url) throw new KapkaError('not_found', 'the recording is gone');
      return { bytes: (await download({ fetch, name: NAME, url })).bytes, mime: 'audio/mpeg' };
    },

    teardown: async () => {}, // the number stays with its owner; without the secret of this channel every call is refused
  });
}
