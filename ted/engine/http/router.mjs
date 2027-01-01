// The one door of the HTTP API: finds the route, asks who is calling, checks the Origin, the size and the form of the body, and turns every error into the same JSON.
import { KapkaError } from '../errors.mjs';
import { newId } from '../ids.mjs';
import { validate } from '../json.mjs';
import { redact, redactText } from '../secrets.mjs';
import { checkOrigin, corsHeaders, preflight } from './cors.mjs';
import { createStreams } from './sse.mjs';

/** @typedef {import('../auth.mjs').Principal} Principal */
/** @typedef {import('../services.mjs').Services} Services */
/** @typedef {'owner'|'embed'|'device'|'share'|'webhook'|'none'} AuthMode */
/**
 * @typedef {Object} RouteOptions
 * @property {AuthMode} [auth]        who may call; 'owner' when left out. An array: any of them
 * @property {object} [body]          JSON schema of the body; checked before the handler runs
 * @property {number} [max_bytes]     1 MB when left out
 * @property {{name:string, max:number, per_ms:number}} [limit]   calls from one address; several routes with one name share the count
 * @property {boolean} [own_page]     only our own pages may call it: the Origin must be there and must be ours
 */
/**
 * @typedef {{store:import('../store/store.mjs').Store, adapters:import('../adapters.mjs').Adapters, auth:import('../auth.mjs').Auth, servicesFor:(userId:string) => Promise<Services>,
 *   env:Record<string,string|undefined>, ip?:string, log?:(line:string) => void}} Deps   `ip`: the address of the caller as the HOST sees it; never a header the caller can write
 * @typedef {Deps & {req:Request, url:URL, params:Record<string,string>, principal:Principal|null, services:Services|null, streams:ReturnType<typeof createStreams>, limiter:ReturnType<typeof createLimiter>,
 *   body:() => Promise<any>, rawBody:() => Promise<Uint8Array>}} Ctx
 * @typedef {(ctx:Ctx) => Promise<Response>|Response} Handler
 * @typedef {{method:string, pattern:string, auth:AuthMode|AuthMode[]}} Route
 */

const JSON_BYTES = 1024 * 1024;
const MAX_DEPTH = 64;
const MAX_PARAM = 500;

/** @param {unknown} data @param {number} [status] */
export function ok(data, status = 200) {
  return new Response(JSON.stringify(data ?? {}), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
}

/** An error we did not expect says nothing about itself: its message can hold addresses, keys or rows. @param {unknown} err */
export function fail(err) {
  const known = KapkaError.from(err);
  const isOurs = err instanceof KapkaError && known.code !== 'internal';
  const shown = isOurs
    ? { code: known.code, message: redactText(known.message), user_message: redactText(known.userMessage), ...(known.details !== undefined && { details: redact(known.details) }) }
    : new KapkaError(known.code, known.code === 'timeout' ? 'timeout' : 'internal error').toJSON().error;
  const res = ok({ error: shown }, known.status);
  if (Number.isFinite(known.details?.retry_after)) res.headers.set('Retry-After', String(Math.ceil(known.details.retry_after)));
  return res;
}

/**
 * Counts calls in windows, in the memory of this process. The codes and tokens have their own limits in the store; this one keeps the noise away from them.
 * @param {{now?:() => number, max_keys?:number}} [opts]
 */
export function createLimiter({ now = Date.now, max_keys: maxKeys = 10000 } = {}) {
  /** @type {Map<string, {until:number, count:number}>} */
  const windows = new Map();
  return {
    /** Throws rate_limited. @param {string} name @param {string} who @param {{max:number, per_ms:number}} rule */
    hit(name, who, { max, per_ms: per }) {
      const at = now();
      const key = `${name}|${who}`;
      let seen = windows.get(key);
      if (!seen || seen.until <= at) {
        if (windows.size >= maxKeys) for (const [k, w] of windows) if (w.until <= at) windows.delete(k);
        if (windows.size >= maxKeys) windows.delete(windows.keys().next().value);
        seen = { until: at + per, count: 0 };
        windows.set(key, seen);
      }
      seen.count += 1;
      if (seen.count > max) throw new KapkaError('rate_limited', `too many calls: ${name}`, { details: { retry_after: Math.max(1, Math.ceil((seen.until - at) / 1000)) } });
    },
  };
}

const tooLarge = (max) => new KapkaError('payload_too_large', `the body is larger than ${max} bytes`);

/** Reads no more than allowed, whatever Content-Length says. @param {Request} req @param {number} max */
async function readBytes(req, max) {
  if (Number(req.headers.get('content-length')) > max) {
    await req.body?.cancel().catch(() => {});
    throw tooLarge(max);
  }
  if (!req.body) return new Uint8Array(0);
  const parts = [];
  let size = 0;
  const reader = req.body.getReader();
  for (;;) {
    let piece;
    try {
      piece = await reader.read();
    } catch {
      throw new KapkaError('bad_request', 'the body was cut off');
    }
    if (piece.done) break;
    size += piece.value.length;
    if (size > max) {
      await reader.cancel().catch(() => {});
      throw tooLarge(max);
    }
    parts.push(piece.value);
  }
  if (parts.length === 1) return parts[0];
  const all = new Uint8Array(size);
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }
  return all;
}

/** What Postgres or a careless copy could stumble over: too deep, zero characters, halves of a character, a key that changes an object. */
function assertPlain(value, left = MAX_DEPTH) {
  const no = (what) => { throw new KapkaError('bad_request', `the body holds ${what}`); };
  if (typeof value === 'string') {
    if (value.includes('\0') || !value.isWellFormed()) no('characters that cannot be stored');
  } else if (value !== null && typeof value === 'object') {
    if (left === 0) no('too many levels');
    for (const [key, item] of Object.entries(value)) {
      if (key === '__proto__') no('a forbidden key');
      assertPlain(key, left - 1);
      assertPlain(item, left - 1);
    }
  }
}

/** @param {Uint8Array} bytes @param {string|null} type @returns {any} undefined = there is no body */
function readJson(bytes, type) {
  if (!bytes.length) return undefined;
  if (!/^application\/json\s*(?:;|$)/i.test(type ?? '')) throw new KapkaError('bad_request', 'the body must be application/json');
  let value;
  try {
    value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    throw new KapkaError('bad_request', 'the body is not JSON');
  }
  assertPlain(value);
  return value;
}

/** The part of the check that every body goes through. @param {object} schema @param {unknown} value */
export function checkBody(schema, value) {
  const result = validate(schema, value);
  if (!result.ok) throw new KapkaError('bad_request', `wrong data: ${result.errors.slice(0, 5).join('; ').slice(0, 1000)}`, { details: { errors: result.errors.slice(0, 20).map((e) => e.slice(0, 300)) } });
}

function readParams(names, values) {
  return Object.fromEntries(names.map((name, i) => {
    let value;
    try {
      value = decodeURIComponent(values[i]);
    } catch {
      throw new KapkaError('bad_request', 'the address cannot be read');
    }
    if (!value || value.length > MAX_PARAM || /\p{Cc}/u.test(value) || !value.isWellFormed()) throw new KapkaError('bad_request', 'the address cannot be read');
    return [name, value];
  }));
}

export function createRouter() {
  /** @type {Array<{method:string, pattern:string, parts:string[], handler:Handler, opts:RouteOptions}>} */
  const table = [];
  const limiter = createLimiter();
  const streams = createStreams();

  /** @param {string} method @param {string} pattern @param {Handler} handler @param {RouteOptions} [opts] */
  function add(method, pattern, handler, opts = {}) {
    const parts = pattern.split('/').slice(1);
    const shape = parts.map((p) => (p[0] === ':' ? ':' : p)).join('/');
    if (table.some((r) => r.method === method && r.parts.map((p) => (p[0] === ':' ? ':' : p)).join('/') === shape)) throw new KapkaError('conflict', `the route ${method} ${pattern} exists already`);
    if (opts.body) validate(opts.body, {}); // a schema with a mistake is found when the server starts
    table.push({ method, pattern, parts, handler, opts: { auth: 'owner', ...opts } });
  }

  /** The routes of an address. A static part beats a :param, from left to right. */
  function find(pathname) {
    const given = pathname.split('/').slice(1);
    const fits = table.filter((r) => r.parts.length === given.length && r.parts.every((p, i) => p === given[i] || (p[0] === ':' && given[i] !== '')));
    const rank = (r) => r.parts.map((p) => (p[0] === ':' ? '1' : '0')).join('');
    return { given, fits: fits.sort((a, b) => (rank(a) < rank(b) ? -1 : rank(a) > rank(b) ? 1 : 0)) };
  }

  /** @param {Request} req @param {Deps} deps @param {(route:object) => void} seen */
  async function answer(req, deps, seen) {
    const url = new URL(req.url);
    const { given, fits } = find(url.pathname);
    if (!fits.length) throw new KapkaError('not_found', 'no such address', { userMessage: 'Няма такъв адрес.' });
    if (req.method === 'OPTIONS') return preflight(req, deps.env, [...new Set(fits.map((r) => r.method))]);
    const route = fits.find((r) => r.method === req.method);
    if (!route) {
      const res = fail(new KapkaError('bad_request', 'this address does not take this method', { status: 405 }));
      res.headers.set('Allow', [...new Set(fits.map((r) => r.method))].join(', '));
      return res;
    }
    seen(route);
    const { opts } = route;
    const modes = [opts.auth].flat();
    const names = route.parts.flatMap((p, i) => (p[0] === ':' ? [[p.slice(1), given[i]]] : []));
    const params = readParams(names.map(([n]) => n), names.map(([, v]) => v));

    checkOrigin(req, url, deps.env, { always: opts.own_page, webhook: modes.includes('webhook') });
    // when the host does not say who is calling, all callers share one wider count
    if (opts.limit) limiter.hit(opts.limit.name, deps.ip ?? '*', deps.ip ? opts.limit : { ...opts.limit, max: opts.limit.max * 10 });

    let principal = null;
    let services = null;
    if (!modes.includes('none') && !modes.includes('webhook')) {
      principal = await deps.auth.authenticate(req);
      letIn(deps.auth, principal, modes);
      services = await deps.servicesFor(principal.user_id);
    }

    const max = opts.max_bytes ?? JSON_BYTES;
    let raw;
    const rawBody = () => (raw ??= readBytes(req, max));
    let parsed;
    const body = () => (parsed ??= rawBody().then((bytes) => readJson(bytes, req.headers.get('content-type'))));
    if (opts.body) {
      const value = (await body()) ?? {};
      checkBody(opts.body, value);
      parsed = Promise.resolve(value);
    }
    return route.handler({ ...deps, req, url, params, principal, services, streams, limiter, body, rawBody });
  }

  /** @param {Request} req @param {Deps} deps @returns {Promise<Response>} never throws */
  async function handle(req, deps) {
    const id = newId('req');
    let route = null;
    let res;
    try {
      res = await answer(req, deps, (found) => { route = found; });
    } catch (e) {
      res = fail(e);
      // the pattern and not the address: an address can hold a token
      if (res.status >= 500) (deps.log ?? console.error)(`[http] ${id} ${req.method} ${route?.pattern ?? '?'} ${KapkaError.from(e).code}: ${redactText(String(e?.message ?? e)).slice(0, 500)}`);
    }
    const set = (name, value) => { if (!res.headers.has(name)) res.headers.set(name, value); };
    for (const [name, value] of Object.entries(corsHeaders(req, deps.env))) set(name, value);
    set('Cache-Control', 'no-store');
    set('X-Content-Type-Options', 'nosniff');
    set('Referrer-Policy', 'no-referrer');
    set('X-Kapka-Request-Id', id);
    set('X-Kapka-Mode', deps.auth.mode);
    if (deps.adapters?.model?.name === 'demo') set('X-Kapka-Demo', '1');
    return res;
  }

  return Object.freeze({ add, handle, streams, limiter, routes: () => table.map(({ method, pattern, opts }) => ({ method, pattern, auth: opts.auth })) });
}

/** Any of the modes is enough; the error is that of the last one. */
function letIn(auth, principal, modes) {
  let last;
  for (const mode of modes) {
    try {
      auth.require(principal, mode);
      return;
    } catch (e) {
      last = e;
    }
  }
  throw last;
}
