// Web Push with Web Crypto only: RFC 8291 (keys), RFC 8188 (aes128gcm), RFC 8292 (VAPID).
import { KapkaError } from './errors.mjs';
import { nowIso } from './time.mjs';

/** @typedef {import('./types.mjs').AdapterStatus} AdapterStatus */
/** @typedef {import('./types.mjs').PushSubscription} PushSubscription */
/** `actions`, `token`, `join` and `ring`: what the notification itself offers, see notifications.mjs.
 * @typedef {{title:string, body:string, url:string, tag?:string, actions?:object[], token?:string, join?:string, ring?:boolean}} PushPayload */
/** @typedef {Object} PushAdapter
 * @property {() => AdapterStatus} status
 * @property {() => {publicKey:string}} vapidPublicKey
 * @property {(sub:PushSubscription, payload:PushPayload) => Promise<{ok:boolean, gone:boolean}>} send   gone = this browser will never get anything again, so the row can go
 */

/** One record of 4096 bytes: 86 bytes of header, 1 mark and 16 bytes of tag. */
const MAX_PLAIN = 3993;
const TTL_SECONDS = 24 * 3600;
const TOKEN_SECONDS = 12 * 3600; // RFC 8292 allows at most 24 hours
const TIMEOUT_MS = 15000;

const utf8 = (s) => new TextEncoder().encode(s);
export const b64u = (bytes) => btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
export const unb64u = (s) => Uint8Array.from(atob(s.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));

function join(...parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

const EC = (name) => ({ name, namedCurve: 'P-256' });
const jwk = (pub, d) => ({ kty: 'EC', crv: 'P-256', x: b64u(pub.subarray(1, 33)), y: b64u(pub.subarray(33, 65)), ...(d && { d }) });

async function hkdf(salt, ikm, info, length) {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, length * 8));
}

/** A new pair for VAPID, in the form of VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY. @returns {Promise<{publicKey:string, privateKey:string}>} */
export async function generateVapidKeys() {
  const pair = await crypto.subtle.generateKey(EC('ECDSA'), true, ['sign', 'verify']);
  const { d } = await crypto.subtle.exportKey('jwk', pair.privateKey);
  return { publicKey: b64u(new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey))), privateKey: d };
}

/**
 * @param {Uint8Array} plain @param {{p256dh:string, auth:string}} keys of the browser
 * @param {{salt:Uint8Array, publicKey:Uint8Array, privateKey:Uint8Array}} [fixed] only for the published vector: a used salt or key gives the message away
 * @returns {Promise<Uint8Array>} the body of the request
 */
export async function encryptPush(plain, { p256dh, auth }, fixed) {
  if (plain.length > MAX_PLAIN) throw new KapkaError('payload_too_large', 'push payload is too large');
  const theirs = unb64u(p256dh);
  let privateKey;
  let ours;
  if (fixed) {
    ours = fixed.publicKey;
    privateKey = await crypto.subtle.importKey('jwk', jwk(ours, b64u(fixed.privateKey)), EC('ECDH'), false, ['deriveBits']);
  } else {
    const pair = await crypto.subtle.generateKey(EC('ECDH'), false, ['deriveBits']);
    privateKey = pair.privateKey;
    ours = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  }
  const salt = fixed?.salt ?? crypto.getRandomValues(new Uint8Array(16));
  const peer = await crypto.subtle.importKey('raw', theirs, EC('ECDH'), false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: peer }, privateKey, 256));
  const ikm = await hkdf(unb64u(auth), shared, join(utf8('WebPush: info\0'), theirs, ours), 32);
  const cek = await hkdf(salt, ikm, utf8('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, utf8('Content-Encoding: nonce\0'), 12);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, join(plain, Uint8Array.of(2))));
  return join(salt, Uint8Array.of(0, 0, 16, 0, ours.length), ours, body);
}

/** @param {string} endpoint @param {{publicKey:string, privateKey:string, subject?:string}} keys @param {number} [now] ms @returns {Promise<string>} the Authorization header */
export async function vapidHeader(endpoint, { publicKey, privateKey, subject }, now = Date.now()) {
  const pub = unb64u(publicKey);
  const key = await crypto.subtle.importKey('jwk', jwk(pub, privateKey), EC('ECDSA'), false, ['sign']);
  const part = (o) => b64u(utf8(JSON.stringify(o)));
  const head = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + TOKEN_SECONDS, sub: subject })}`;
  const signature = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, utf8(head)));
  return `vapid t=${head}.${b64u(signature)}, k=${publicKey}`;
}

/** The address comes from a browser: never a machine in the own network. @param {unknown} endpoint @returns {string|null} */
function readEndpoint(endpoint) {
  if (typeof endpoint !== 'string' || !URL.canParse(endpoint)) return null;
  const { protocol, hostname, username, password, href } = new URL(endpoint);
  const ok = protocol === 'https:' && !username && !password && /\.[a-z][a-z0-9-]+$/i.test(hostname) && !/\.(?:local|localhost|internal|lan|home|arpa)$/i.test(hostname);
  return ok ? href : null;
}

function usableKeys(keys) {
  try {
    const point = unb64u(keys.p256dh);
    return point.length === 65 && point[0] === 4 && unb64u(keys.auth).length === 16;
  } catch {
    return false;
  }
}

/** The text is shortened until everything fits into one record; the address and the tag stay whole. @param {PushPayload} payload */
function fitted({ title, body, url, tag, actions, token, join, ring }) {
  const extra = { ...(actions && { actions }), ...(token && { token }), ...(join && { join }), ...(ring && { ring }) };
  const make = (t, b, more = extra) => utf8(JSON.stringify({ title: t, body: b, url, ...(tag && { tag }), ...more }));
  let b = String(body ?? '');
  const t = String(title ?? '').slice(0, 200).toWellFormed();
  let out = make(t, b);
  // with a shortened text nobody can say "yes" to it, and a very long link leaves no room: then a tap only opens the app
  if (out.length > MAX_PLAIN) {
    delete extra.actions;
    delete extra.token;
    delete extra.join;
    out = make(t, b);
  }
  while (out.length > MAX_PLAIN && b) {
    b = `${b.slice(0, Math.floor(b.length * 0.8) - 1).toWellFormed().replace(/…$/, '')}${b.length > 2 ? '…' : ''}`;
    if (b === '…') b = '';
    out = make(t, b);
  }
  return out;
}

/** Push services ask for an address of the sender. @param {string|undefined} subject */
function readSubject(subject) {
  const text = String(subject ?? '').trim();
  if (/^(?:mailto:|https:\/\/)\S+$/i.test(text)) return text;
  return /^[^\s@]+@[^\s@]+$/.test(text) ? `mailto:${text}` : 'mailto:kapka@example.com';
}

/** @param {{publicKey?:string, privateKey?:string, subject?:string, fetch?:typeof fetch}} [opts] @returns {PushAdapter} */
export function createPush({ publicKey, privateKey, subject, fetch: doFetch = globalThis.fetch } = {}) {
  const env = ['VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY', 'VAPID_SUBJECT'];
  const ready = Boolean(publicKey && privateKey);
  const needKeys = () => {
    if (!ready) throw new KapkaError('needs_key', 'VAPID keys are not set', { userMessage: 'За известия в браузъра са нужни VAPID_PUBLIC_KEY и VAPID_PRIVATE_KEY.' });
  };
  const keys = { publicKey, privateKey, subject: readSubject(subject) };

  return Object.freeze({
    status: () => ({ status: ready ? 'работи' : 'нужен е ключ', name: 'Известия в браузъра', kind: 'push', env }),
    vapidPublicKey() {
      needKeys();
      return { publicKey };
    },

    async send(sub, payload) {
      needKeys();
      const endpoint = readEndpoint(sub?.endpoint);
      // nothing can ever be sent to such a row
      if (!endpoint || !usableKeys(sub.keys)) return { ok: false, gone: true };
      const body = await encryptPush(fitted(payload), sub.keys).catch((e) => {
        if (e instanceof KapkaError) throw e;
        return null; // the key of the browser is not a point of the curve
      });
      if (!body) return { ok: false, gone: true };
      const headers = {
        authorization: await vapidHeader(endpoint, keys, Date.parse(nowIso())), 'content-encoding': 'aes128gcm', 'content-type': 'application/octet-stream', ttl: String(TTL_SECONDS), urgency: 'high',
        // a second try takes the place of the first one while the browser is away
        ...(/^[\w-]{1,32}$/.test(payload.tag ?? '') && { topic: payload.tag }),
      };
      try {
        const res = await doFetch(endpoint, { method: 'POST', headers, body, redirect: 'error', signal: AbortSignal.timeout(TIMEOUT_MS) });
        await res.body?.cancel();
        return { ok: res.ok, gone: res.status === 404 || res.status === 410 };
      } catch {
        return { ok: false, gone: false };
      }
    },
  });
}
