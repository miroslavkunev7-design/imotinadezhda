// Which web pages may talk to the API. One place decides it: the web app's own address, and nobody else.
import { KapkaError } from '../errors.mjs';

const EXPOSED = 'X-Kapka-Demo, X-Kapka-Mode, X-Kapka-Request-Id, Content-Disposition, Retry-After';
const ALLOWED_HEADERS = 'Accept, Authorization, Content-Type, X-Kapka-Offset-Ms, X-Kapka-Sim-Text, X-Kapka-Share';
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]']);

/** @param {unknown} address @returns {string|null} */
function originOf(address) {
  const text = String(address ?? '').trim();
  return URL.canParse(text) && /^https?:$/.test(new URL(text).protocol) ? new URL(text).origin : null;
}

/**
 * The origins of the web app itself. The address of the request counts only on the owner's own machine, or when no public address is set:
 * behind a real domain the Host header is chosen by the caller.
 * @param {URL} url @param {Record<string, string|undefined>} env @returns {Set<string>}
 */
export function ownOrigins(url, env) {
  const known = [originOf(env?.KAPKA_PUBLIC_URL), originOf(env?.KAPKA_PUBLIC_API_URL)].filter(Boolean);
  if (!known.length || LOOPBACK.has(url.hostname)) known.push(url.origin);
  return new Set(known);
}

/**
 * A page of another site must not change anything with the owner's cookie. A bearer token is never added by the browser itself, so it needs no such check.
 * @param {Request} req @param {URL} url @param {Record<string, string|undefined>} env @param {{always?:boolean, webhook?:boolean}} [opts]
 *   always = the route is only for our own pages, so the Origin must be there; webhook = the signature of the provider decides
 */
export function checkOrigin(req, url, env, { always = false, webhook = false } = {}) {
  if (req.method === 'GET' || req.method === 'HEAD' || webhook) return;
  const origin = req.headers.get('origin');
  const byCookie = req.headers.get('authorization') === null && /(?:^|;)\s*kapka_session=/.test(req.headers.get('cookie') ?? '');
  const mustHave = byCookie || always;
  if (origin === null ? !mustHave : (!always && req.headers.get('authorization') !== null) || ownOrigins(url, env).has(origin)) return;
  throw new KapkaError('forbidden', 'the request comes from another site', { userMessage: 'Тази заявка идва от друг сайт и не е изпълнена.' });
}

/** The headers for a page of the web app that stands on another address than the API. Never with credentials. @param {Request} req @param {Record<string, string|undefined>} env @returns {Record<string,string>} */
export function corsHeaders(req, env) {
  const origin = req.headers.get('origin');
  if (!origin || origin !== originOf(env?.KAPKA_PUBLIC_URL)) return { Vary: 'Origin' };
  return { Vary: 'Origin', 'Access-Control-Allow-Origin': origin, 'Access-Control-Expose-Headers': EXPOSED };
}

/** The answer to OPTIONS. @param {Request} req @param {Record<string, string|undefined>} env @param {string[]} methods */
export function preflight(req, env, methods) {
  const headers = corsHeaders(req, env);
  if (!headers['Access-Control-Allow-Origin']) return new Response(null, { status: 403, headers });
  return new Response(null, {
    status: 204,
    headers: { ...headers, 'Access-Control-Allow-Methods': methods.join(', '), 'Access-Control-Allow-Headers': ALLOWED_HEADERS, 'Access-Control-Max-Age': '600' },
  });
}
