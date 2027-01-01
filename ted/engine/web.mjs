// The only way out to addresses that somebody else chose: every address is checked before the connection. Also the reader that turns a page into plain text.
import { KapkaError } from './errors.mjs';

/** @typedef {import('./types.mjs').AdapterStatus} AdapterStatus */
/** @typedef {(url:string, init?:{method?:string, headers?:object, body?:unknown, signal?:AbortSignal, max_bytes?:number, max_redirects?:number}) => Promise<Response>} SafeFetch */
/** @typedef {{url:string, title:string, text:string, links:Array<{text:string, href:string}>, truncated:boolean}} WebPage */
/** @typedef {Object} WebAdapter
 * @property {() => AdapterStatus} status
 * @property {(url:string, opts?:{max_chars?:number, selector?:string, signal?:AbortSignal}) => Promise<WebPage>} fetch   ≤3 redirects, 5 MB, readable text without scripts
 */

const MAX_BYTES = 5 * 1024 * 1024;
const MAX_REDIRECTS = 3;
const TIMEOUT_MS = 30000;
const PORTS = new Set(['', '80', '443', '8080', '8443']);
/** What may go with a request to another site after a redirect. Everything else may hold a key. */
const HARMLESS_HEADERS = new Set(['accept', 'accept-language', 'user-agent']);

const bad = (message, userMessage) => new KapkaError('bad_request', message, { userMessage });
const upstream = (message, userMessage, details) => new KapkaError('upstream', message, { userMessage, details });

// ---------- which addresses are public ----------

const v4 = (text) => {
  const parts = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(text)?.slice(1).map(Number);
  return parts?.every((n) => n < 256) ? parts : null;
};

/** The eight 16-bit groups of an IPv6 address, or null. */
function v6(text) {
  let s = text.replace(/^\[|\]$/g, '').toLowerCase();
  const tail = /^(.*:)(\d+\.\d+\.\d+\.\d+)$/.exec(s);
  if (tail) {
    const b = v4(tail[2]);
    if (!b) return null;
    s = `${tail[1]}${((b[0] << 8) | b[1]).toString(16)}:${((b[2] << 8) | b[3]).toString(16)}`;
  }
  const halves = s.split('::');
  if (halves.length > 2) return null;
  const read = (half) => (half === '' ? [] : half.split(':'));
  const [head, rest] = [read(halves[0]), read(halves[1] ?? '')];
  const missing = 8 - head.length - rest.length;
  if (halves.length === 2 ? missing < 1 : missing !== 0) return null;
  const groups = [...head, ...new Array(missing).fill('0'), ...rest];
  return groups.every((g) => /^[0-9a-f]{1,4}$/.test(g)) ? groups.map((g) => parseInt(g, 16)) : null;
}

/** [first address, prefix length] of the IPv4 networks that are not the public internet (IANA special-purpose registry). */
const NOT_PUBLIC_V4 = [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
  ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
].map(([base, bits]) => [toNumber(v4(base)), bits]);

function toNumber(b) {
  return b[0] * 2 ** 24 + b[1] * 2 ** 16 + b[2] * 2 ** 8 + b[3];
}

/**
 * True only for an address on the public internet. Everything unreadable is not public. IPv6 addresses that carry an IPv4 address inside
 * (mapped, 6to4, NAT64, Teredo) are refused as a whole.
 * @param {string} address @returns {boolean}
 */
export function isPublicAddress(address) {
  const four = v4(String(address));
  if (four) {
    const n = toNumber(four);
    return !NOT_PUBLIC_V4.some(([base, bits]) => Math.floor(n / 2 ** (32 - bits)) === Math.floor(base / 2 ** (32 - bits)));
  }
  const g = v6(String(address));
  if (!g || (g[0] & 0xe000) !== 0x2000) return false;
  if (g[0] === 0x2001 && (g[1] < 0x0200 || g[1] === 0x0db8)) return false;
  return g[0] !== 0x2002 && !(g[0] === 0x3fff && g[1] < 0x1000);
}

/** @param {unknown} url @returns {URL} */
export function readWebUrl(url) {
  if (typeof url !== 'string' || !URL.canParse(url)) throw bad('not an address', 'Това не е адрес на страница.');
  const u = new URL(url);
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw bad('only http and https', 'Отварям само адреси, които започват с http или https.');
  if (u.username || u.password) throw bad('an address with a login inside', 'Адресът съдържа потребител или парола. Не го отварям.');
  return u;
}

/**
 * Resolves the host and refuses it when any of its addresses is not public. Also for the browser, which connects by itself.
 * @param {URL} url @param {{resolve:(host:string)=>Promise<string[]>, allowHosts?:string[], signal?:AbortSignal}} opts @returns {Promise<string[]>} the checked addresses; empty for an allowed host
 */
export async function checkHost(url, { resolve, allowHosts = [], signal }) {
  if (allowHosts.includes(url.hostname) || allowHosts.includes(url.host)) return [];
  if (!PORTS.has(url.port)) throw new KapkaError('forbidden', 'the port is not allowed', { userMessage: 'Този порт не е разрешен.' });
  const host = url.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '');
  let addresses;
  if (v4(host) || host.includes(':')) addresses = [host];
  else {
    try {
      addresses = await abortable(resolve(host), signal);
    } catch (e) {
      if (signal?.aborted) throw stopped(signal);
      throw e instanceof KapkaError ? e : upstream('the host cannot be resolved', 'Не намирам такъв сайт.', { reason: 'dns' });
    }
  }
  if (!Array.isArray(addresses) || !addresses.length) throw upstream('the host has no address', 'Не намирам такъв сайт.', { reason: 'dns' });
  if (!addresses.every(isPublicAddress)) {
    throw new KapkaError('forbidden', 'the address is not on the public internet', { userMessage: 'Този адрес води към вътрешна мрежа. Не го отварям.' });
  }
  return addresses;
}

function abortable(promise, signal) {
  if (!signal) return promise;
  return new Promise((resolve, reject) => {
    if (signal.aborted) reject(signal.reason);
    signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    promise.then(resolve, reject);
  });
}

const stopped = (signal) => (signal.reason instanceof KapkaError ? signal.reason : new KapkaError('timeout', 'the request was stopped or took too long', { details: { reason: 'timeout' } }));

// ---------- the request ----------

/** Node only, without an import, so the same file loads in Deno. */
function nodeModules() {
  const get = globalThis.process?.getBuiltinModule;
  if (typeof get !== 'function' || 'Deno' in globalThis) return null;
  const [http, https, zlib, stream] = ['node:http', 'node:https', 'node:zlib', 'node:stream'].map((name) => get(name));
  return http && https && zlib && stream ? { http, https, zlib, stream } : null;
}

/** One request to exactly the addresses that were checked: a second look-up of the name could give another answer. No redirects. */
function pinnedFetch({ http, https, zlib, stream }, url, { method, headers, body, signal }, addresses) {
  return new Promise((resolve, reject) => {
    const list = addresses.map((address) => ({ address, family: address.includes(':') ? 6 : 4 }));
    const options = { method, headers: { 'accept-encoding': 'gzip, deflate, br', ...headers }, signal, agent: false };
    if (list.length) options.lookup = (_host, opts, done) => (opts?.all ? done(null, list) : done(null, list[0].address, list[0].family));
    const request = (url.protocol === 'https:' ? https : http).request(url, options, (res) => {
      const answer = new Headers();
      for (let i = 0; i < res.rawHeaders.length; i += 2) {
        try {
          answer.append(res.rawHeaders[i], res.rawHeaders[i + 1]);
        } catch {
          // a header that is not valid is left out
        }
      }
      const unpack = { gzip: () => zlib.createGunzip(), 'x-gzip': () => zlib.createGunzip(), deflate: () => zlib.createInflate(), br: () => zlib.createBrotliDecompress() }[answer.get('content-encoding')?.trim().toLowerCase()];
      let source = res;
      if (unpack) {
        source = stream.pipeline(res, unpack(), () => {});
        answer.delete('content-encoding');
        answer.delete('content-length');
      }
      if ([204, 205, 304].includes(res.statusCode) || method === 'HEAD') {
        res.resume();
        resolve(new Response(null, { status: res.statusCode, headers: answer }));
      } else resolve(new Response(stream.Readable.toWeb(source), { status: res.statusCode, headers: answer }));
    });
    request.on('error', reject);
    request.end(body ?? undefined);
  });
}

const MAX_HEAD = 65536;

/**
 * The same in Deno, whose fetch looks the name up by itself: a small HTTP/1.1 client over a connection to a checked address.
 * `startTls` gets the name of the site, so the certificate must be for the name although the connection is to an address. One request, then the connection is closed.
 */
async function denoFetch(Deno, url, { method, headers, body, signal }, addresses) {
  const name = url.hostname.replace(/^\[|\]$/g, '');
  const secure = url.protocol === 'https:';
  let conn = null;
  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    signal.removeEventListener('abort', finish);
    try { conn?.close(); } catch { /* it was closed from the other side */ }
  };
  signal.addEventListener('abort', finish);
  const dial = async () => {
    let problem;
    for (const hostname of addresses.length ? addresses : [name]) {
      if (done) break;
      try {
        conn = await Deno.connect({ hostname, port: Number(url.port || (secure ? 443 : 80)) });
        if (secure && !done) conn = await Deno.startTls(conn, { hostname: name });
        // stopped while it was connecting: nobody else will close it
        if (done) conn.close();
        return;
      } catch (e) {
        problem = e;
        try { conn?.close(); } catch { /* startTls has taken it */ }
        conn = null;
      }
    }
    throw problem ?? signal.reason;
  };

  let have = new Uint8Array(0);
  /** Adds what comes next to `have`; false at the end. */
  const more = async () => {
    const piece = new Uint8Array(16384);
    const n = await conn.read(piece);
    if (n === null) return false;
    const joined = new Uint8Array(have.length + n);
    joined.set(have);
    joined.set(piece.subarray(0, n), have.length);
    have = joined;
    return true;
  };
  const take = (n) => {
    const part = have.slice(0, n);
    have = have.slice(n);
    return part;
  };
  const cut = () => new Error('the answer was cut off');
  let headLeft = MAX_HEAD;
  const line = async () => {
    for (let from = 0; ;) {
      const at = have.indexOf(10, from);
      if (at >= headLeft || (at < 0 && have.length > headLeft)) throw new Error('the head of the answer is too long');
      if (at >= 0) {
        headLeft -= at + 1;
        return Array.from(take(at + 1), (b) => String.fromCharCode(b)).join('').replace(/\r?\n$/, '');
      }
      from = have.length;
      if (!(await more())) throw cut();
    }
  };

  const ask = async () => {
    await dial();
    const bytes = typeof body === 'string' ? new TextEncoder().encode(body) : body ?? null;
    const send = { ...headers, 'accept-encoding': 'gzip, deflate', connection: 'close' };
    if (bytes || !['GET', 'HEAD'].includes(method)) send['content-length'] = String(bytes?.length ?? 0);
    const lines = [`${method} ${url.pathname}${url.search} HTTP/1.1`, `host: ${url.host}`, ...Object.entries(send).filter(([k]) => !['host', 'transfer-encoding'].includes(k)).map(([k, v]) => `${k}: ${v}`)];
    if (lines.some((l) => /[\r\n\0]/.test(l))) throw new Error('a line that is not valid');
    // the values of Headers are bytes, not UTF-8
    for (const part of [Uint8Array.from(`${lines.join('\r\n')}\r\n\r\n`, (c) => c.charCodeAt(0)), bytes ?? new Uint8Array(0)]) {
      for (let at = 0; at < part.length;) at += await conn.write(part.subarray(at));
    }

    let status;
    let answer;
    do {
      status = Number(/^HTTP\/1\.[01] (\d{3})(?: |$)/.exec(await line())?.[1]);
      if (!(status >= 100 && status <= 599) || status === 101) throw new Error('this is not an HTTP answer');
      answer = new Headers();
      for (let l = await line(); l !== ''; l = await line()) {
        const colon = l.indexOf(':');
        try {
          answer.append(l.slice(0, colon), l.slice(colon + 1).trim());
        } catch {
          // a header that is not valid is left out
        }
      }
    } while (status < 200);

    if ([204, 205, 304].includes(status) || method === 'HEAD') {
      finish();
      return new Response(null, { status, headers: answer });
    }
    const chunked = /(?:^|,)\s*chunked\s*$/i.test(answer.get('transfer-encoding') ?? '');
    const said = answer.get('content-length');
    const lengths = new Set(said?.split(',').map((s) => s.trim()));
    if (!chunked && said !== null && (lengths.size !== 1 || !/^\d{1,15}$/.test([...lengths][0]))) throw new Error('the length is not clear');
    /** What is left of the body or of this piece; null: until the other side closes. */
    let left = chunked ? 0 : said === null ? null : Number([...lengths][0]);
    let first = true;
    const next = async () => {
      if (chunked && left === 0) {
        headLeft = MAX_HEAD;
        if (!first && (await line()) !== '') throw new Error('a piece is longer than it said');
        first = false;
        const size = /^([\da-f]{1,12})\s*(?:;|$)/i.exec(await line())?.[1];
        if (!size) throw new Error('a piece without a length');
        left = parseInt(size, 16);
        if (left === 0) return null; // what may follow the last piece is not needed
      }
      if (left === 0) return null;
      if (!have.length && !(await more())) {
        if (left === null) return null;
        throw cut();
      }
      const part = take(Math.min(have.length, left ?? have.length));
      if (left !== null) left -= part.length;
      return part;
    };
    const plain = new ReadableStream({
      async pull(out) {
        try {
          const part = await next();
          if (signal.aborted) throw signal.reason;
          if (part) out.enqueue(part);
          else {
            finish();
            out.close();
          }
        } catch (e) {
          finish();
          out.error(signal.aborted ? signal.reason : e);
        }
      },
      cancel: finish,
    });
    const packed = { gzip: 'gzip', 'x-gzip': 'gzip', deflate: 'deflate' }[answer.get('content-encoding')?.trim().toLowerCase()];
    if (packed) {
      answer.delete('content-encoding');
      answer.delete('content-length');
    }
    return new Response(packed ? plain.pipeThrough(new DecompressionStream(packed)) : plain, { status, headers: answer });
  };

  try {
    return await abortable(ask(), signal);
  } catch (e) {
    finish();
    throw e;
  }
}

const tooLarge = () => new KapkaError('payload_too_large', 'the answer is larger than allowed', { userMessage: 'Страницата или отговорът е твърде голям.' });

function capped(response, max, url) {
  if (Number(response.headers.get('content-length')) > max) {
    void response.body?.cancel().catch(() => {});
    throw tooLarge();
  }
  let size = 0;
  const body = response.body?.pipeThrough(new TransformStream({
    transform(chunk, out) {
      size += chunk.byteLength;
      if (size > max) out.error(tooLarge());
      else out.enqueue(chunk);
    },
  })) ?? null;
  const result = new Response(body, { status: response.status, headers: response.headers });
  Object.defineProperty(result, 'url', { value: url.href });
  return result;
}

/** @param {unknown} body @returns {{body:string|Uint8Array|undefined, type:string|null}} */
function readBody(body) {
  if (body === undefined || body === null) return { body: undefined, type: null };
  if (typeof body === 'string' || body instanceof Uint8Array) return { body, type: null };
  if (body instanceof URLSearchParams) return { body: body.toString(), type: 'application/x-www-form-urlencoded;charset=UTF-8' };
  throw new KapkaError('internal', 'safeFetch takes text, bytes or a form');
}

/**
 * http(s) only, no user:pass, ports 80/443/8080/8443; every address of the host must be public; each redirect is followed by hand and checked again.
 * With the built-in fetch of Node or Deno the connection goes to the very addresses that were checked. Another `fetch` (tests) gets the request after the check.
 * A redirect to another site loses every header that may hold a key, and a request with a body is never sent on to another site.
 * `allowHosts` ('host' or 'host:port') are not checked: only for tests and for servers of the owner's own machine.
 * @param {{fetch:typeof fetch, resolve:(host:string)=>Promise<string[]>, allowHosts?:string[]}} deps @returns {SafeFetch}
 */
export function createSafeFetch({ fetch, resolve, allowHosts = [] }) {
  return async function safeFetch(address, init = {}) {
    const signal = init.signal ? AbortSignal.any([init.signal, AbortSignal.timeout(TIMEOUT_MS)]) : AbortSignal.timeout(TIMEOUT_MS);
    const max = init.max_bytes ?? MAX_BYTES;
    let left = init.max_redirects ?? MAX_REDIRECTS;
    let method = (init.method ?? 'GET').toUpperCase();
    let headers = Object.fromEntries(new Headers(init.headers ?? {}));
    let { body, type } = readBody(init.body);
    if (type && !headers['content-type']) headers['content-type'] = type;
    let url = readWebUrl(address);
    for (;;) {
      const addresses = await checkHost(url, { resolve, allowHosts, signal });
      const own = fetch === globalThis.fetch;
      const node = own ? nodeModules() : null;
      const request = { method, headers, body, signal };
      let response;
      try {
        // in Deno there is no way back to its fetch: better no page than an address nobody has checked
        if (own && 'Deno' in globalThis) response = await denoFetch(globalThis.Deno, url, request, addresses);
        else response = await (node ? pinnedFetch(node, url, request, addresses) : fetch(url.href, { ...request, redirect: 'manual' }));
      } catch (e) {
        if (signal.aborted) throw stopped(signal);
        // the reason may hold the address with its parameters, so it is not kept
        throw upstream(`the site cannot be reached (${/^[A-Z_]{3,40}$/.test(e?.code ?? '') ? e.code : 'network error'})`, 'Сайтът не отговаря.', { reason: 'network' });
      }
      const location = [301, 302, 303, 307, 308].includes(response.status) ? response.headers.get('location') : null;
      if (location === null) return capped(response, max, url);
      void response.body?.cancel().catch(() => {});
      if (left-- <= 0) throw upstream('too many redirects', 'Сайтът препраща твърде много пъти.', { reason: 'redirect' });
      if (!URL.canParse(location, url.href)) throw upstream('a redirect to nowhere', 'Сайтът препраща към грешен адрес.', { reason: 'redirect' });
      const next = readWebUrl(new URL(location, url.href).href);
      const keeps = response.status === 307 || response.status === 308;
      if (method !== 'HEAD' && method !== 'GET' && !keeps) {
        method = 'GET';
        body = undefined;
        delete headers['content-type'];
      }
      if (next.origin !== url.origin) {
        if (body !== undefined || !['GET', 'HEAD'].includes(method)) throw upstream('a request with data was redirected to another site', 'Сайтът препраща данните към друг адрес. Спрях.', { reason: 'redirect' });
        headers = Object.fromEntries(Object.entries(headers).filter(([name]) => HARMLESS_HEADERS.has(name)));
      }
      url = next;
    }
  };
}

// ---------- a page as text ----------

const VOID = new Set('area base br col embed hr img input link meta param source track wbr'.split(' '));
const RAW = new Set('script style noscript template textarea title iframe xmp noembed noframes'.split(' '));
const SKIP = new Set('script style noscript template textarea title iframe svg canvas object audio video select button xmp noembed noframes head'.split(' '));
const BLOCK = new Set('address article aside blockquote body dd details dialog div dl dt fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 header hr li main nav ol p pre section summary table tbody thead tr ul'.split(' '));
/** An opening tag that ends an open one of the same family, up to the border. */
const CLOSES = { li: [['li'], ['ul', 'ol']], p: [['p'], ['div', 'td', 'li', 'section', 'article']], td: [['td', 'th'], ['tr', 'table']], th: [['td', 'th'], ['tr', 'table']], tr: [['tr'], ['table']], dt: [['dt', 'dd'], ['dl']], dd: [['dt', 'dd'], ['dl']] };
/** Blocks without an empty line around them. */
const TIGHT = new Set('div li tr dt dd summary figcaption tbody thead'.split(' '));
const MAX_DEPTH = 200;
/** A real page has a few thousand; what comes after this many is not read, so a hostile page cannot keep the server busy. */
const MAX_TAGS = 100000;

const ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…', laquo: '«', raquo: '»', bdquo: '„', ldquo: '“', rdquo: '”',
  lsquo: '‘', rsquo: '’', sbquo: '‚', bull: '•', middot: '·', copy: '©', reg: '®', trade: '™', euro: '€', pound: '£', deg: '°', times: '×', shy: '', ensp: ' ', emsp: ' ', thinsp: ' ',
  numero: '№', sect: '§', larr: '←', rarr: '→', frac12: '½', plusmn: '±',
};

function decode(text) {
  return text.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|([a-z][a-z\d]{1,10}));?/gi, (all, dec, hex, name) => {
    if (name) return ENTITIES[name] ?? ENTITIES[name.toLowerCase()] ?? all;
    const n = dec ? Number(dec) : parseInt(hex, 16);
    return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : '';
  });
}

function attributes(source) {
  const out = {};
  if (source.length < 2) return out;
  for (const m of source.slice(0, 20000).matchAll(/([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'<>]+)))?/g)) {
    const name = m[1].toLowerCase();
    if (!Object.hasOwn(out, name)) out[name] = decode(m[2] ?? m[3] ?? m[4] ?? '');
  }
  return out;
}

/** The end of a tag; a `>` inside quotes does not count. -1 when the tag never ends. */
function tagEnd(html, from) {
  let quote = '';
  for (let i = from; i < html.length; i++) {
    const c = html[i];
    if (quote) quote = c === quote ? '' : quote;
    else if (c === '>') return i;
    else if ((c === '"' || c === "'") && /[=\s]/.test(html[i - 1])) quote = c;
  }
  return -1;
}

/** A forgiving reader: one pass, no recursion, any input gives some tree. */
function parseHtml(html) {
  const root = { tag: '#root', attrs: {}, children: [], parent: null };
  const stack = [root];
  const top = () => stack[stack.length - 1];
  const text = (s) => { if (s) top().children.push(decode(s)); };
  let at = 0;
  let tags = 0;
  while (at < html.length) {
    const open = html.indexOf('<', at);
    if (open < 0) {
      text(html.slice(at));
      break;
    }
    text(html.slice(at, open));
    if (++tags > MAX_TAGS * 2) break;
    if (html.startsWith('<!--', open)) {
      const end = html.indexOf('-->', open + 4);
      at = end < 0 ? html.length : end + 3;
      continue;
    }
    const name = /^<(\/?)([a-z][^\s/>]{0,60})/i.exec(html.slice(open, open + 64));
    if (!name && !/^<[!?/]/.test(html.slice(open, open + 2))) {
      text('<');
      at = open + 1;
      continue;
    }
    const end = tagEnd(html, open + (name?.[0].length ?? 1));
    if (end < 0) break;
    at = end + 1;
    if (!name) continue;
    const tag = name[2].toLowerCase();
    if (name[1]) {
      const i = stack.findLastIndex((n) => n.tag === tag);
      if (i > 0) stack.length = i;
      continue;
    }
    if (CLOSES[tag]) {
      const [same, border] = CLOSES[tag];
      const i = stack.findLastIndex((n) => same.includes(n.tag) || border.includes(n.tag));
      if (i > 0 && same.includes(stack[i].tag)) stack.length = i;
    }
    const node = { tag, attrs: attributes(html.slice(open + name[0].length, end)), children: [], parent: top() };
    top().children.push(node);
    if (RAW.has(tag)) {
      const close = new RegExp(`</${tag}`, 'gi');
      close.lastIndex = at;
      const found = close.exec(html);
      node.children.push(tag === 'title' || tag === 'textarea' ? decode(html.slice(at, found?.index ?? html.length)) : '');
      if (!found) break;
      const closed = html.indexOf('>', found.index);
      at = closed < 0 ? html.length : closed + 1;
    } else if (!VOID.has(tag) && !html.slice(end - 1, end).startsWith('/') && stack.length < MAX_DEPTH) stack.push(node);
  }
  return root;
}

function* walk(node) {
  const queue = [node];
  while (queue.length) {
    const n = queue.pop();
    yield n;
    for (let i = n.children.length - 1; i >= 0; i--) if (typeof n.children[i] !== 'string') queue.push(n.children[i]);
  }
}

/** Text that the reader of the page cannot see is a favourite place for hidden instructions. */
const isHidden = ({ tag, attrs }) => 'hidden' in attrs || attrs['aria-hidden'] === 'true' || (tag === 'input' && attrs.type === 'hidden')
  || /(?:display\s*:\s*none|visibility\s*:\s*hidden|font-size\s*:\s*0(?![.\d]*[1-9])|opacity\s*:\s*0(?![.\d]*[1-9]))/i.test(attrs.style ?? '');

const squeeze = (s) => s.replace(/[\s\u00a0]+/g, ' ').trim();

function render(start, base, leaveOut) {
  const out = [];
  const links = new Map();
  // \x01 = a new line, but no empty one: rows and items stand right under each other
  const line = (tag) => out.push(TIGHT.has(tag) ? '\x01' : '\n\n');
  const visit = (node, pre) => {
    if (typeof node === 'string') {
      out.push(pre ? node : node.replace(/[\s\u00a0]+/g, ' '));
      return;
    }
    const { tag, attrs } = node;
    if (SKIP.has(tag) || isHidden(node) || (leaveOut.has(tag) && node !== start)) return;
    if (tag === 'br') return out.push('\n');
    if (tag === 'img') {
      if (squeeze(attrs.alt ?? '')) out.push(`[снимка: ${squeeze(attrs.alt).slice(0, 200)}]`);
      return;
    }
    const block = BLOCK.has(tag);
    if (block) line(tag);
    if (/^h[1-6]$/.test(tag)) out.push(`${'#'.repeat(Number(tag[1]))} `);
    if (tag === 'li') out.push('- ');
    const from = out.length;
    for (const child of node.children) visit(child, pre || tag === 'pre');
    if (tag === 'td' || tag === 'th') out.push(' | ');
    if (tag === 'a' && attrs.href && URL.canParse(attrs.href, base) && links.size < 200) {
      const href = new URL(attrs.href, base);
      const label = squeeze(out.slice(from).join('')).slice(0, 200);
      if (/^https?:$/.test(href.protocol) && !href.username && label && href.href.length <= 2000 && !links.has(href.href)) links.set(href.href, label);
    }
    if (block) line(tag);
  };
  visit(start, false);
  const text = out.join('').split(/((?:[ \t]*[\x01\n])+[ \t]*)/).map((part, i) => (i % 2 ? (part.split('\n').length > 2 ? '\n\n' : '\n') : part.replace(/[ \t]+/g, ' '))).join('').trim();
  return { text, links: [...links].map(([href, label]) => ({ text: label, href })) };
}

/** `main`, `#news`, `.price.big`, `article h1`, several with commas. @returns {(node:object) => boolean} */
function readSelector(selector) {
  const one = (s) => {
    const m = /^([a-z][a-z\d-]*|\*)?((?:[#.][\p{L}\d_-]+)*)$/iu.exec(s);
    if (!m || !s) throw bad('unsupported selector', 'Този избор на част от страницата не се поддържа. Използвай таг, #id или .клас.');
    const marks = m[2].match(/[#.][^#.]+/g) ?? [];
    return (n) => (!m[1] || m[1] === '*' || n.tag === m[1].toLowerCase())
      && marks.every((x) => (x[0] === '#' ? n.attrs.id === x.slice(1) : (n.attrs.class ?? '').split(/\s+/).includes(x.slice(1))));
  };
  const chains = selector.split(',').map((part) => part.trim().split(/\s+/).map(one));
  return (node) => chains.some((chain) => {
    if (node.tag === '#root' || !chain.at(-1)(node)) return false;
    let up = node.parent;
    for (let i = chain.length - 2; i >= 0; i--) {
      while (up && up.tag !== '#root' && !chain[i](up)) up = up.parent;
      if (!up || up.tag === '#root') return false;
      up = up.parent;
    }
    return true;
  });
}

/** @param {string} html @param {string} base @param {string} [selector] @returns {{title:string, text:string, links:Array<{text:string, href:string}>}} */
export function readableHtml(html, base, selector) {
  const root = parseHtml(html);
  const nodes = [...walk(root)];
  const titleNode = nodes.find((n) => n.tag === 'title') ?? nodes.find((n) => n.tag === 'h1');
  const title = titleNode ? squeeze(titleNode.children.filter((c) => typeof c === 'string').join('') || render(titleNode, base, new Set()).text.replace(/^#+ /, '')).slice(0, 300) : '';
  if (selector !== undefined) {
    const fits = readSelector(selector);
    const found = nodes.filter(fits).slice(0, 100);
    if (!found.length) throw new KapkaError('not_found', 'nothing on the page fits the selector', { userMessage: 'На страницата няма такава част.' });
    const parts = found.map((n) => render(n, base, new Set()));
    return { title, text: parts.map((p) => p.text).join('\n\n').trim(), links: parts.flatMap((p) => p.links).slice(0, 200) };
  }
  const around = new Set(['nav', 'footer', 'aside']);
  const whole = render(root, base, around);
  const mains = nodes.filter((n) => n.tag === 'main' || n.tag === 'article' || n.attrs.role === 'main');
  const main = mains.length ? render(mains[0], base, around) : null;
  // a "main" with almost nothing in it is not where the text is
  if (main && main.text.length >= 200 && main.text.length >= whole.text.length / 4) return { title, ...main };
  return { title, ...(whole.text ? whole : render(root, base, new Set())) };
}

function decodeBytes(bytes, contentType) {
  const said = /charset\s*=\s*["']?([\w-]+)/i.exec(contentType)?.[1]
    ?? /<meta[^>]{0,200}charset\s*=\s*["']?([\w-]+)/i.exec(new TextDecoder('latin1').decode(bytes.subarray(0, 2048)))?.[1];
  try {
    return new TextDecoder(said ?? 'utf-8').decode(bytes);
  } catch {
    return new TextDecoder().decode(bytes);
  }
}

const cutText = (text, max) => ({ text: text.length > max ? text.slice(0, max).toWellFormed() : text, truncated: text.length > max });

/** @param {{safeFetch:SafeFetch}} deps @returns {WebAdapter} */
export function createWebAdapter({ safeFetch }) {
  return {
    status: () => ({ status: 'работи', name: 'Страници в интернет', kind: 'web' }),

    async fetch(url, { max_chars: maxChars = 40000, selector, signal } = {}) {
      if (selector !== undefined) readSelector(selector);
      const response = await safeFetch(url, {
        signal, max_bytes: MAX_BYTES, max_redirects: MAX_REDIRECTS,
        headers: { accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,application/json;q=0.8,*/*;q=0.5', 'accept-language': 'bg,en;q=0.7', 'user-agent': 'Mozilla/5.0 (compatible; Kapka/1.0)' },
      });
      if (!response.ok) {
        void response.body?.cancel().catch(() => {});
        const code = { 401: 'forbidden', 403: 'forbidden', 404: 'not_found', 410: 'not_found', 429: 'rate_limited' }[response.status] ?? 'upstream';
        throw new KapkaError(code, `the site answered ${response.status}`, { userMessage: `Сайтът отговори с грешка ${response.status}.` });
      }
      const type = (response.headers.get('content-type') ?? '').toLowerCase();
      const isHtml = type === '' || /text\/html|xhtml/.test(type);
      if (!isHtml && !/^text\/|[/+](?:json|xml|javascript|yaml)\b/.test(type)) {
        void response.body?.cancel().catch(() => {});
        throw bad('the address is not a page with text', 'На този адрес няма текст, а файл от друг вид.');
      }
      const content = decodeBytes(new Uint8Array(await response.arrayBuffer().catch((e) => {
        throw e instanceof KapkaError ? e : signal?.aborted ? stopped(signal) : upstream('the answer broke off', 'Сайтът прекъсна отговора.', { reason: 'network' });
      })), type);
      const page = isHtml ? readableHtml(content, response.url, selector) : { title: '', text: content.trim(), links: [] };
      return { url: response.url, title: page.title, ...cutText(page.text, maxChars), links: page.links };
    },
  };
}

// ---------- the offline twin ----------

const SIM_NOTE = 'Това е симулация без интернет, не истинска страница.';
const SIM_PAGES = {
  'example.com': ['Примерен сайт', 'Това е примерна страница за опити.', []],
  'example.bg': ['Пример ООД', 'Фирма за примерни услуги.\n\nРаботно време: понеделник до петък, 9:00 до 18:00.\nТелефон: 02 000 00 00\nИмейл: ofis@example.bg', [['Цени', '/ceni']]],
  'example.bg/ceni': ['Цени · Пример ООД', '# Цени\n\n- Основен пакет: 20 лв. на месец\n- Разширен пакет: 45 лв. на месец\n\nЦените са с ДДС.', [['Начало', '/']]],
  'novini.example': ['Примерни новини', '# Днес\n\n- Нов парк отваря врати в събота\n- Библиотеката удължава работното си време\n- Времето: слънчево, до 14 градуса', []],
};

/** Offline twin: fixed Bulgarian pages for example hosts, a clear "(симулация)" page otherwise. @returns {WebAdapter} */
export function createSimWeb() {
  return {
    status: () => ({ status: 'симулация', name: 'Страници в интернет', kind: 'web', detail: 'Без интернет: само примерни страници.', env: ['KAPKA_OFFLINE'] }),

    async fetch(url, { max_chars: maxChars = 40000, selector, signal } = {}) {
      signal?.throwIfAborted();
      const u = readWebUrl(url);
      if (selector !== undefined) readSelector(selector);
      const local = u.hostname === 'localhost' || ((v4(u.hostname) || u.hostname.startsWith('[')) && !isPublicAddress(u.hostname.replace(/^\[|\]$/g, '')));
      if (local) throw new KapkaError('forbidden', 'the address is not on the public internet', { userMessage: 'Този адрес води към вътрешна мрежа. Не го отварям.' });
      const known = SIM_PAGES[`${u.hostname.replace(/^www\./, '')}${u.pathname.replace(/\/$/, '')}`];
      const [title, text, links] = known ?? ['Страница', `Тук щеше да е текстът на ${u.origin}${u.pathname}.`, []];
      return {
        url: u.href, title: `${title} (симулация)`, ...cutText(`(симулация) ${SIM_NOTE}\n\n${text}`, maxChars),
        links: links.map(([label, path]) => ({ text: label, href: new URL(path, u.origin).href })),
      };
    },
  };
}
