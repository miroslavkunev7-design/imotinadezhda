// Who is asking. Our own tokens are stored only as hashes; in Supabase mode a signed-in browser brings the token of Supabase Auth.
// Every request is checked again, so a revoked token, or an address that is not allowed any more, ends at the next request.
import { KapkaError } from './errors.mjs';
import { randomToken } from './ids.mjs';
import { clearSecondStep, codeNeeded, createSecondStep, secondStepOn } from './second-step.mjs';
import { sha256Hex } from './secrets.mjs';
import { sessionHash } from './sign-ins.mjs';
import { addMs, nowIso } from './time.mjs';

/** @typedef {import('./types.mjs').AuthToken} AuthToken */
/** @typedef {import('./types.mjs').AuthTokenPublic} AuthTokenPublic */
/** @typedef {import('./types.mjs').PageShare} PageShare */
/** @typedef {import('./store/store.mjs').Store} Store */
/** @typedef {import('./store/store.mjs').UserStore} UserStore */
/** @typedef {{user_id:string, kind:'session'|'device'|'api'|'embed'|'share'|'supabase'|'notice', scopes:string[], token_id?:string, session_ref?:string, code_needed?:true, computer_id?:string, share?:Omit<PageShare, 'token_hash'>}} Principal   `session_ref`: which sign-in of Supabase; `code_needed`: it has not shown its second-step code yet, so `require` lets it nowhere */
/** @typedef {Object} Auth
 * @property {(req:Request) => Promise<Principal|null>} authenticate   order: `Authorization: Bearer <token>` (our token, or a JWT in Supabase mode) → cookie `kapka_session` → `X-Kapka-Share: <token>`.
 *   A request with an Authorization header is judged by that header alone. Throws only when the keys of Supabase cannot be read at the moment ('upstream')
 * @property {(userId:string, kind:'session'|'device'|'api'|'signin'|'embed', opts:{label:string, scopes?:string[], computer_id?:string, ttl_ms?:number}) => Promise<{token:string, row:AuthTokenPublic}>} issue   the token is returned once and only its hash is stored
 * @property {(token:string, opts?:{code?:string, client?:string|null}) => Promise<{token:string, row:AuthTokenPublic, user_id:string, by:'link'|'code'|'recovery', recovery_left?:number}>} exchange   a 'signin' token → a session; works once. With the second step on, the code is asked first and the link stays good until the code is right
 * @property {ReturnType<typeof createSecondStep>|null} second_step   null without a cipher
 * @property {(userId:string, exceptId?:string|null) => Promise<string[]>} revokeSessions   every browser at once, with its notifications; the ids that ended. In Supabase mode also every session that began before now and that we have never seen
 * @property {(userId:string) => Promise<boolean>} resetSecondStep   without a code: only for whoever holds the data folder
 * @property {(userId:string, tokenId:string) => Promise<void>} revoke
 * @property {(userId:string) => Promise<AuthTokenPublic[]>} list   newest first, without used links and revoked or expired tokens
 * @property {(principal:Principal|null, need:'owner'|'embed'|'device'|'share'|'notice') => void} require
 * @property {'local'|'supabase'} mode
 * @property {string|null} problem_bg   what the owner must set before anybody can sign in
 */

const MINUTE = 60000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** How long each kind lives when nothing else is asked; null = until it is revoked. */
const TTL = Object.freeze({ session: 30 * DAY, signin: 10 * MINUTE, embed: 12 * HOUR, api: null, device: null });
const SCOPES = Object.freeze({ session: ['owner'], api: ['owner'], device: ['device'], embed: ['embed'], signin: [] });
const TOUCH_EVERY = 5 * MINUTE;
const KEYS_VALID = 10 * MINUTE;
/** Tokens with invented key names must not make us ask Supabase again and again. */
const REFETCH_EVERY = 30000;
const CLOCK_SKEW = MINUTE;
const MAX_TOKEN = 8192;
const UNKNOWN_CLIENT = 'непозната програма';
const TOKEN_RE = /^[A-Za-z0-9_-]{20,200}$/;

const unauthorized = () => new KapkaError('unauthorized', 'no valid sign-in');

/** @param {AuthToken} row @returns {AuthTokenPublic} */
export function publicToken(row) {
  const { token_hash: _hash, ...rest } = row;
  return rest;
}

/** @param {string|null|undefined} text @returns {string[]} small letters, no blanks */
export const readEmails = (text) => String(text ?? '').split(/[,;\s]+/).map((e) => e.trim().toLowerCase()).filter((e) => e.includes('@'));

/**
 * The rows every signed-in owner has. Called for an owner only, never for a stranger.
 * @param {UserStore} store @param {{email?:string|null}} [known]
 */
/**
 * Which browser on which system, in rough words. A session that suddenly speaks with another one has most likely been copied.
 * New versions, the "desktop site" switch of a phone and an iPad that calls itself a Mac stay the same client.
 * @param {string|null|undefined} agent @returns {string|null} null: not a browser we know, so nothing can be said
 */
export function clientOf(agent) {
  const ua = String(agent ?? '');
  const isApple = /iPhone|iPad|Macintosh/.test(ua); // an app on the home screen of an iPhone leaves the word Safari out
  const browser = /\bEdgA?\/|\bEdgiOS\//.test(ua) ? 'Edge' : /\bOPR\//.test(ua) ? 'Opera' : /\bFirefox\/|\bFxiOS\//.test(ua) ? 'Firefox' : /\bChrome\/|\bCriOS\//.test(ua) ? 'Chrome' : /\bSafari\//.test(ua) || (isApple && /\bAppleWebKit\//.test(ua)) ? 'Safari' : null;
  const system = /Windows/.test(ua) ? 'Windows' : isApple ? 'Apple' : /Android|Linux|CrOS/.test(ua) ? 'Android/Linux' : null;
  return browser && system ? `${browser}, ${system}` : null;
}

export async function ensureOwner(store, { email = null } = {}) {
  const make = async (collection, row) => {
    const found = await store.get(collection, store.userId);
    if (found) return found;
    try {
      return await store.insert(collection, row);
    } catch (e) {
      if (e?.code !== 'conflict') throw e;
      return store.get(collection, store.userId); // another request was faster
    }
  };
  const profile = await make('profiles', { ...(email && { email }) });
  if (email && profile && !profile.email) await store.updateIf('profiles', store.userId, { email }, { email: null });
  await make('settings', {});
  return profile;
}

// ---------- tokens of Supabase ----------

function fromB64u(text) {
  if (!/^[A-Za-z0-9_-]+$/.test(text)) throw new Error('not base64url');
  return Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));
}

function readPart(text) {
  const value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(fromB64u(text)));
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new Error('not an object');
  return value;
}

const ALGORITHMS = Object.freeze({
  ES256: { load: { name: 'ECDSA', namedCurve: 'P-256' }, check: { name: 'ECDSA', hash: 'SHA-256' } },
  RS256: { load: { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, check: { name: 'RSASSA-PKCS1-v1_5' } },
});

/** The algorithm comes from the key. A token that names another one is refused, so a public key can never be used as a shared secret. */
function algorithmOf(jwk) {
  const name = jwk?.kty === 'EC' && jwk.crv === 'P-256' ? 'ES256' : jwk?.kty === 'RSA' ? 'RS256' : null;
  if (!name || (jwk.alg && jwk.alg !== name) || (jwk.use && jwk.use !== 'sig')) return null;
  return name;
}

/**
 * @param {{supabaseUrl:string, jwtSecret?:string, fetch:typeof fetch}} deps
 * @returns {(token:string) => Promise<{sub:string, email:string|null, session:string|null, began:number|null}|null>}   `began`: when the owner signed in, in seconds
 */
function createJwtCheck({ supabaseUrl, jwtSecret, fetch: doFetch }) {
  const issuer = `${supabaseUrl.replace(/\/+$/, '')}/auth/v1`;
  /** @type {{keys:Map<string, {name:string, key:CryptoKey}>, at:number}|null} */
  let cache = null;
  let loading = null;
  const now = () => Date.parse(nowIso());

  async function load() {
    const response = await doFetch(`${issuer}/.well-known/jwks.json`, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(10000) });
    if (!response.ok) throw new Error(`status ${response.status}`);
    const { keys } = await response.json();
    const found = new Map();
    for (const jwk of Array.isArray(keys) ? keys.slice(0, 50) : []) {
      const name = algorithmOf(jwk);
      if (!name || typeof jwk.kid !== 'string') continue;
      const { d: _private, key_ops: _ops, ext: _ext, ...open } = jwk;
      try {
        found.set(jwk.kid, { name, key: await crypto.subtle.importKey('jwk', open, ALGORITHMS[name].load, false, ['verify']) });
      } catch {
        // an unreadable key signs nothing here; the others still work
      }
    }
    cache = { keys: found, at: now() };
  }

  async function reload() {
    loading ??= load().finally(() => { loading = null; });
    try {
      await loading;
    } catch {
      if (cache) return; // the keys we know are still good while Supabase does not answer
      throw new KapkaError('upstream', 'the keys of Supabase Auth cannot be read', { userMessage: 'Входът не може да се провери в момента. Опитай пак след малко.' });
    }
  }

  async function keyFor(kid) {
    if (!cache || now() - cache.at >= KEYS_VALID) await reload();
    if (!cache.keys.has(kid) && now() - cache.at >= REFETCH_EVERY) await reload();
    return cache.keys.get(kid) ?? null;
  }

  return async function verifyJwt(token) {
    let header;
    let claims;
    let signature;
    const [head, body, sign] = token.split('.');
    try {
      [header, claims, signature] = [readPart(head), readPart(body), fromB64u(sign)];
    } catch {
      return null;
    }
    if (header.crit !== undefined) return null;
    // the cheap checks come first: a token that is wrong anyway must not reach the network
    const at = now();
    const audience = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (claims.iss !== issuer || !audience.includes('authenticated') || claims.role !== 'authenticated') return null;
    if (typeof claims.sub !== 'string' || !/^[\w-]{1,64}$/.test(claims.sub) || claims.is_anonymous === true) return null;
    if (!Number.isFinite(claims.exp) || claims.exp * 1000 <= at) return null;
    if (claims.nbf !== undefined && !(claims.nbf * 1000 <= at + CLOCK_SKEW)) return null;

    const signed = new TextEncoder().encode(`${head}.${body}`);
    let good = false;
    if (header.alg === 'HS256') {
      if (!jwtSecret) return null;
      const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(jwtSecret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
      good = await crypto.subtle.verify('HMAC', key, signature, signed);
    } else {
      if (!Object.hasOwn(ALGORITHMS, header.alg) || typeof header.kid !== 'string') return null;
      const found = await keyFor(header.kid);
      if (!found || found.name !== header.alg) return null;
      good = await crypto.subtle.verify(ALGORITHMS[found.name].check, found.key, signature, signed);
    }
    if (!good) return null;
    // session_id: one of the claims that Supabase always sets (docs: guides/auth/jwt-fields)
    const session = typeof claims.session_id === 'string' && /^[\w-]{1,64}$/.test(claims.session_id) ? claims.session_id : null;
    return { sub: claims.sub, session, began: beganAt(claims), email: typeof claims.email === 'string' && claims.email.includes('@') ? claims.email.trim().toLowerCase() : null };
  };
}

/**
 * When this sign-in was made. A refreshed token has a new `iat`, but `amr` (docs: guides/auth/jwt-fields) keeps the time of the sign-in itself; the earliest one counts.
 * `amr` is optional there: without it only the time of the token is known.
 */
function beganAt({ amr, iat }) {
  if (Array.isArray(amr) && amr.some((a) => Number.isFinite(a?.timestamp))) {
    const times = amr.filter((a) => a?.method !== 'token_refresh' && Number.isFinite(a?.timestamp)).map((a) => a.timestamp);
    return times.length ? Math.min(...times) : null;
  }
  return Number.isFinite(iat) ? iat : null;
}

// ---------- the service ----------

/** @param {Request} req @param {string} name */
function cookieOf(req, name) {
  for (const part of (req.headers.get('cookie') ?? '').split(';')) {
    const at = part.indexOf('=');
    if (at > 0 && part.slice(0, at).trim() === name) return part.slice(at + 1).trim();
  }
  return null;
}

/**
 * `ownerId` and `allowedEmails` say who may sign in with Supabase; every one that is set must fit. With neither nobody gets in: Supabase lets anybody make an account.
 * @param {{store:Store, mode:'local'|'supabase', supabaseUrl?:string, jwtSecret?:string, ownerId?:string, allowedEmails?:string|string[], fetch?:typeof fetch,
 *   cipher?:import('./adapters.mjs').Cipher, onCopied?:(userId:string, row:AuthTokenPublic, client:string) => Promise<void>}} deps   `onCopied`: a session came from another browser and has just been ended
 * @returns {Auth}
 */
export function createAuth({ store, mode, supabaseUrl, jwtSecret, ownerId, allowedEmails, fetch: doFetch = globalThis.fetch, cipher, onCopied }) {
  if (mode !== 'local' && mode !== 'supabase') throw new KapkaError('internal', `unknown auth mode: ${String(mode)}`);
  if (mode === 'supabase' && !supabaseUrl) throw new KapkaError('needs_key', 'SUPABASE_URL is not set', { userMessage: 'Липсва SUPABASE_URL.' });
  const secondStep = cipher ? createSecondStep({ cipher }) : null;
  const verifyJwt = mode === 'supabase' ? createJwtCheck({ supabaseUrl, jwtSecret: jwtSecret || undefined, fetch: doFetch }) : null;
  const emails = new Set(readEmails(Array.isArray(allowedEmails) ? allowedEmails.join(',') : allowedEmails));
  const owner = ownerId?.trim() || null;
  const nobody = mode === 'supabase' && !owner && !emails.size;

  /** Asked again for every request: a changed list works at once, also for tokens that were given out before. */
  function isAllowed(userId, email) {
    if (mode === 'local') return true;
    if (nobody || (owner && userId !== owner)) return false;
    return !emails.size || emails.has(String(email ?? '').toLowerCase());
  }

  async function emailOf(userId) {
    return mode === 'supabase' && emails.size ? (await store.forUser(userId).get('profiles', userId))?.email : null;
  }

  const isLive = (row) => row.revoked_at === null && (row.expires_at === null || row.expires_at > nowIso());

  /** Only a note for the owner's list: the request must not fail because of it. */
  async function touch(mine, row) {
    if (row.last_used_at && row.last_used_at > addMs(nowIso(), -TOUCH_EVERY)) return;
    await mine.updateIf('auth_tokens', row.id, { last_used_at: nowIso() }, { revoked_at: null }).catch(() => {});
  }

  /** The notifications of a browser end with its sign-in. */
  async function forgetPush(mine, ids) {
    for (let i = 0; i < ids.length; i += 100) await mine.removeWhere('push_subscriptions', { where: { token_id: { in: ids.slice(i, i + 100) } } });
  }

  /** @returns {Promise<Principal|null>} */
  async function byToken(token, client = null) {
    if (!TOKEN_RE.test(token)) return null;
    const found = await store.system.findToken(await sha256Hex(token));
    if (!found || found.row.kind === 'signin' || !isLive(found.row) || (found.row.kind === 'notice' && found.row.used_at !== null)) return null;
    const { user_id: userId, row } = found;
    if (!isAllowed(userId, await emailOf(userId))) return null;
    if (row.kind === 'session' && row.client !== client) {
      // a program that is no browser we know counts too: a session that began in one never comes from there
      if (row.client) {
        const ended = await store.forUser(userId).updateIf('auth_tokens', row.id, { revoked_at: nowIso() }, { revoked_at: null });
        if (ended) {
          await forgetPush(store.forUser(userId), [row.id]);
          await Promise.resolve(onCopied?.(userId, publicToken(ended), client ?? UNKNOWN_CLIENT)).catch(() => {});
        }
        return null;
      }
      await store.forUser(userId).updateIf('auth_tokens', row.id, { client }, { client: null }); // a sign-in from before this was kept
    }
    await touch(store.forUser(userId), row);
    return { user_id: userId, kind: row.kind, scopes: [...row.scopes], token_id: row.id, ...(row.computer_id && { computer_id: row.computer_id }) };
  }

  /**
   * The row of a Supabase session, made at its first request. Supabase cannot take a token back before it runs out, so what the owner has ended is refused here,
   * by the name of the session: a refreshed token has the same one.
   * @returns {Promise<AuthToken|null>} null: ended, or begun before the owner left all browsers
   */
  async function sessionRow(mine, who, ref, profile, client) {
    const hash = await sessionHash(who.sub, ref);
    const find = async () => (await store.system.findToken(hash))?.row ?? null;
    const isEarlier = (endedAt) => Boolean(endedAt) && !(who.began !== null && who.began * 1000 > Date.parse(endedAt));
    let row = await find();
    if (!row) {
      if (isEarlier(profile?.sessions_ended_at)) return null;
      try {
        row = await mine.insert('auth_tokens', { kind: 'supabase', token_hash: hash, label: client ?? 'Браузър', scopes: ['owner'], last_used_at: nowIso(), ...(client && { client }) });
      } catch (e) {
        if (e?.code !== 'conflict') throw e;
        row = await find(); // another request was faster
        return row && isLive(row) ? row : null;
      }
      // the owner may have left all browsers between the reading of the profile and this row
      if (isEarlier((await mine.get('profiles', who.sub))?.sessions_ended_at)) {
        await mine.updateIf('auth_tokens', row.id, { revoked_at: nowIso() }, { revoked_at: null });
        return null;
      }
    }
    if (!isLive(row)) return null;
    await touch(mine, row);
    return row;
  }

  /** @returns {Promise<Principal|null>} */
  async function byJwt(token, client) {
    if (!verifyJwt || nobody) return null;
    const who = await verifyJwt(token);
    if (!who || !isAllowed(who.sub, who.email)) return null; // a stranger gets no profile either
    const mine = store.forUser(who.sub);
    const profile = await ensureOwner(mine, { email: who.email });
    const session = who.session ? `sb_${who.session}` : null;
    const row = session ? await sessionRow(mine, who, session, profile, client) : null;
    // Supabase always names the session; a token without a name cannot be told from an ended one
    if (session ? !row : profile?.sessions_ended_at) return null;
    const step = profile?.second_step;
    return { user_id: who.sub, kind: 'supabase', scopes: ['owner'], ...(row && { token_id: row.id, session_ref: session }), ...(secondStepOn(step) && !step.passed.includes(session) && { code_needed: /** @type {const} */ (true) }) };
  }

  async function byShare(token) {
    if (!TOKEN_RE.test(token)) return null;
    const found = await store.system.findShare(await sha256Hex(token));
    if (!found || !isLive(found.row)) return null;
    const { token_hash: _hash, ...share } = found.row;
    return { user_id: found.user_id, kind: /** @type {const} */ ('share'), scopes: ['share'], share };
  }

  async function authenticate(req) {
    const client = clientOf(req.headers.get('user-agent'));
    const header = req.headers.get('authorization');
    if (header !== null) {
      const token = /^Bearer +(\S+)$/i.exec(header.trim())?.[1] ?? '';
      if (!token || token.length > MAX_TOKEN) return null;
      return token.split('.').length === 3 ? byJwt(token, client) : byToken(token, client);
    }
    const cookie = cookieOf(req, 'kapka_session');
    if (cookie) {
      const principal = await byToken(cookie, client);
      // the cookie is only for the browser session; an old one must not hide a shared page
      if (principal?.kind === 'session') return principal;
    }
    const share = req.headers.get('x-kapka-share');
    return share ? byShare(share.trim()) : null;
  }

  async function issue(userId, kind, { label, scopes, computer_id: computerId, ttl_ms: ttl, client } = /** @type {any} */ ({})) {
    if (!Object.hasOwn(SCOPES, kind)) throw new KapkaError('bad_request', `unknown token kind: ${String(kind)}`);
    if (kind === 'device' && !computerId) throw new KapkaError('bad_request', 'a device token belongs to a computer');
    const own = SCOPES[kind];
    // a token can be narrower than its kind, never wider
    if (scopes?.some((s) => !own.includes(s))) throw new KapkaError('forbidden', `a ${kind} token cannot have these scopes`);
    if (ttl !== undefined && !(Number.isFinite(ttl) && ttl > 0)) throw new KapkaError('bad_request', 'ttl_ms must be above 0');
    // the short ones stay short, whatever is asked
    const life = ttl === undefined ? TTL[kind] : kind === 'signin' || kind === 'embed' ? Math.min(ttl, TTL[kind]) : ttl;
    const token = randomToken();
    const row = await store.forUser(userId).insert('auth_tokens', {
      kind, token_hash: await sha256Hex(token), label: String(label ?? '').replace(/\s+/g, ' ').trim().slice(0, 100), scopes: scopes ?? [...own],
      ...(computerId && { computer_id: computerId }), ...(client && { client }), expires_at: life === null ? null : addMs(nowIso(), life),
    });
    return { token, row: publicToken(row) };
  }

  async function exchange(token, { code, client = null } = {}) {
    const dead = () => new KapkaError('unauthorized', 'the link is unknown, used or too old', { userMessage: 'Този линк за вход вече не важи. Пусни npm run signin за нов.' });
    if (typeof token !== 'string' || !TOKEN_RE.test(token)) throw dead();
    const found = await store.system.findToken(await sha256Hex(token));
    if (!found || found.row.kind !== 'signin' || found.row.used_at !== null || !isLive(found.row) || !isAllowed(found.user_id, await emailOf(found.user_id))) throw dead();
    const owner_ = store.forUser(found.user_id);
    let step = { by: 'link' };
    if (secondStepOn((await owner_.get('profiles', found.user_id))?.second_step)) {
      if (!code) throw codeNeeded();
      if (!secondStep) throw new KapkaError('internal', 'the second step is on and cannot be checked');
      step = await secondStep.spend(owner_, code, null, found.row.id);
    }
    const mine = await store.forUser(found.user_id).updateIf('auth_tokens', found.row.id, { used_at: nowIso() }, { used_at: null, revoked_at: null });
    if (!mine) throw dead();
    return { ...await issue(found.user_id, 'session', { label: client ?? (found.row.label || 'Браузър'), client }), user_id: found.user_id, ...step };
  }

  async function revokeSessions(userId, exceptId = null) {
    const mine = store.forUser(userId);
    // first the time, then the rows: a session that shows itself in between finds one or the other
    if (mode === 'supabase') await mine.update('profiles', userId, { sessions_ended_at: nowIso() });
    const open = (await list(userId)).filter((row) => ['session', 'supabase', 'embed'].includes(row.kind) && row.id !== exceptId);
    for (const row of open) await mine.updateIf('auth_tokens', row.id, { revoked_at: nowIso() }, { revoked_at: null });
    // links that were given out and not opened yet must not open the door again
    const links = await mine.list('auth_tokens', { where: { kind: 'signin', revoked_at: null, used_at: null }, limit: 500 });
    for (const row of links.items) await mine.updateIf('auth_tokens', row.id, { revoked_at: nowIso() }, { revoked_at: null });
    const ids = open.map((row) => row.id);
    await forgetPush(mine, ids);
    return ids;
  }

  async function revoke(userId, tokenId) {
    const mine = store.forUser(userId);
    const row = await mine.get('auth_tokens', tokenId);
    if (!row) throw new KapkaError('not_found', 'no such token', { userMessage: 'Няма такъв достъп.' });
    if (row.revoked_at === null) await mine.updateIf('auth_tokens', tokenId, { revoked_at: nowIso() }, { revoked_at: null });
    await forgetPush(mine, [tokenId]);
  }

  async function list(userId) {
    const rows = [];
    let cursor;
    do {
      const page = await store.forUser(userId).list('auth_tokens', { where: { revoked_at: null, kind: { in: ['session', 'supabase', 'device', 'api', 'embed'] } }, order: [['created_at', 'desc']], limit: 500, ...(cursor && { cursor }) });
      rows.push(...page.items);
      cursor = page.next_cursor;
    } while (cursor);
    return rows.filter(isLive).map(publicToken);
  }

  function require(principal, need) {
    if (!principal) throw unauthorized();
    if (principal.code_needed) throw codeNeeded();
    const { kind, scopes } = principal;
    const isOwner = ['session', 'api', 'supabase'].includes(kind) && scopes.includes('owner');
    const fits = {
      owner: isOwner,
      embed: isOwner || (kind === 'embed' && scopes.includes('embed')),
      device: kind === 'device' && scopes.includes('device') && Boolean(principal.computer_id),
      share: kind === 'share' && Boolean(principal.share),
      notice: kind === 'notice' && scopes[0] === 'notice' && scopes.length === 3,
    };
    if (!Object.hasOwn(fits, need)) throw new KapkaError('internal', `unknown need: ${String(need)}`);
    if (!fits[need]) throw new KapkaError('forbidden', `a ${kind} token cannot do this`);
  }

  return Object.freeze({
    authenticate, issue, exchange, revoke, revokeSessions, list, require, mode, second_step: secondStep,
    resetSecondStep: (userId) => clearSecondStep(store.forUser(userId)),
    problem_bg: nobody ? 'Никой не може да влезе, докато не зададеш KAPKA_ALLOWED_EMAILS (твоя имейл) или KAPKA_OWNER_ID.' : null,
  });
}
