// Remote MCP servers over Streamable HTTP. Speaks the current protocol (2026-07-28, no handshake) and the older ones that begin with `initialize`.
// Everything the server says is outside text: names, descriptions, results and errors.
import { KapkaError } from '../errors.mjs';
import { nowIso } from '../time.mjs';
import { cleanText, expiry, newPkce, oneLine, shareRefresh, signinNeeded } from './base.mjs';

/** @typedef {import('../types.mjs').Connection} Connection */
/** @typedef {import('./base.mjs').Connector} Connector */
/** @typedef {import('./base.mjs').ConnectorTool} ConnectorTool */
/** @typedef {import('../web.mjs').SafeFetch} SafeFetch */

const MODERN = '2026-07-28';
const LEGACY = ['2025-11-25', '2025-06-18', '2025-03-26'];
const CLIENT = { name: 'kapka', title: 'Тед', version: '0.1.0' };
const TIMEOUT_MS = 30000;
const MAX_BYTES = 5 * 1024 * 1024;
const MAX_TOOLS = 500;
const MAX_PAGES = 20;
const MAX_SCHEMA = 50000;
const MAX_LIST = 1000000;
const MAX_IMAGES = 5;
const MAX_IMAGE = 5000000;
const IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);
/** JSON-RPC errors that only a server of the current protocol gives: header mismatch, missing capability, unsupported version. */
const MODERN_ERRORS = new Set([-32020, -32021, -32022]);

const upstream = (message, userMessage, details) => new KapkaError('upstream', message, { userMessage, details });
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** Tokens go only over https. http is left for a server on the owner's own machine, which safeFetch refuses unless it is allowed by name. */
function secureUrl(value, what) {
  const url = typeof value === 'string' && URL.canParse(value) ? new URL(value) : null;
  const own = url?.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (!url || (url.protocol !== 'https:' && !own) || url.username || url.password || url.hash) {
    throw upstream(`${what} is not a secure address`, 'Сървърът даде несигурен адрес за вход. Спрях свързването.');
  }
  return url.href;
}

// ---------- answers ----------

/** The events of an SSE stream. @param {ReadableStream<Uint8Array>} body @returns {AsyncGenerator<{id:string|undefined, data:string}>} */
async function* sseEvents(body) {
  const decoder = new TextDecoder();
  let rest = '';
  let data = [];
  let id;
  const reader = body.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      rest += done ? decoder.decode() : decoder.decode(value, { stream: true });
      // a CR at the very end may be the first half of CRLF
      const lines = rest.split(/\r\n|\n|\r(?!$)/);
      rest = done ? '' : lines.pop();
      for (const line of lines) {
        if (line === '') {
          if (data.length || id !== undefined) yield { id, data: data.join('\n') };
          data = [];
        } else if (!line.startsWith(':')) {
          const at = line.indexOf(':');
          const field = at < 0 ? line : line.slice(0, at);
          const text = at < 0 ? '' : line.slice(at + 1).replace(/^ /, '');
          if (field === 'data') data.push(text);
          if (field === 'id' && !text.includes('\0')) id = text;
        }
      }
      if (done) {
        if (data.length) yield { id, data: data.join('\n') };
        return;
      }
    }
  } finally {
    void reader.cancel().catch(() => {});
  }
}

const parseJson = (text) => {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

/** The parameters of the Bearer challenge. @param {string|null} header @returns {Record<string,string>} */
export function readChallenge(header) {
  const at = /(?:^|,\s*)bearer(?:\s+|$)/i.exec(header ?? '');
  if (!at) return {};
  const out = {};
  const rest = header.slice(at.index + at[0].length);
  const param = /\s*([\w-]+)\s*=\s*(?:"((?:[^"\\]|\\.)*)"|([^\s,"]+))\s*(?:,|$)/y;
  for (let m = param.exec(rest); m; m = param.exec(rest)) out[m[1].toLowerCase()] ??= m[2]?.replace(/\\(.)/g, '$1') ?? m[3];
  return out;
}

// ---------- headers from the parameters of a tool ----------

const TOKEN = /^[!#$%&'*+.^_`|~\dA-Za-z-]+$/;

/** Every `x-mcp-header` of a schema with its path. null = the definition is not valid and the tool must be left out. */
function headerParams(schema) {
  const found = [];
  const seen = new Set();
  let valid = true;
  const visit = (node, path, reachable, depth) => {
    if (node === null || typeof node !== 'object' || !valid) return;
    if (depth > 40) {
      valid = false;
      return;
    }
    if (!Array.isArray(node) && Object.hasOwn(node, 'x-mcp-header')) {
      const name = node['x-mcp-header'];
      const fits = reachable && path.length > 0 && typeof name === 'string' && TOKEN.test(name) && !seen.has(name.toLowerCase()) && ['string', 'integer', 'boolean'].includes(node.type);
      if (!fits) {
        valid = false;
        return;
      }
      seen.add(name.toLowerCase());
      found.push({ name, path });
    }
    for (const [key, value] of Object.entries(node)) {
      if (key === 'properties' && isObject(value) && !Array.isArray(node)) {
        for (const [prop, sub] of Object.entries(value)) visit(sub, [...path, prop], reachable, depth + 1);
      } else visit(value, path, false, depth + 1);
    }
  };
  visit(schema, [], true, 0);
  return valid ? found : null;
}

function headerValue(value) {
  const text = String(value);
  if (/^[\x20-\x7e\t]*$/.test(text) && text === text.trim() && !/^=\?base64\?.*\?=$/.test(text)) return text;
  return `=?base64?${btoa(Array.from(new TextEncoder().encode(text), (b) => String.fromCharCode(b)).join(''))}?=`;
}

// ---------- the connector ----------

/** @param {{safeFetch:SafeFetch}} opts @returns {Connector} */
export function createMcpConnector({ safeFetch }) {
  /** What is known about a server for as long as this process lives. @type {Map<string, {modern:boolean, version:string, session:string|null}>} */
  const peers = new Map();
  let lastId = 0;

  /** All steps of one call share 30 seconds. */
  const limit = (signal) => (signal ? AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]) : AbortSignal.timeout(TIMEOUT_MS));

  const tokenOf = (secret) => secret?.bearer ?? secret?.access_token ?? null;

  async function post(connection, secret, message, { peer, headers = {}, signal }) {
    const token = tokenOf(secret);
    return safeFetch(secureUrl(connection.url, 'the server'), {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        ...(peer && { 'mcp-protocol-version': peer.version }),
        ...(peer?.session && { 'mcp-session-id': peer.session }),
        ...(peer?.modern && { 'mcp-method': message.method }),
        ...headers,
        ...(token && { authorization: `Bearer ${token}` }),
      },
      body: JSON.stringify(message), signal, max_bytes: MAX_BYTES, max_redirects: 2,
    });
  }

  /** An older server may ask something in the middle of an answer. Only `ping` gets a yes. */
  function answerServer(connection, secret, peer, message, signal) {
    const reply = message.method === 'ping' ? { result: {} } : { error: { code: -32601, message: 'Method not found' } };
    void post(connection, secret, { jsonrpc: '2.0', id: message.id, ...reply }, { peer, signal }).then((r) => r.body?.cancel()).catch(() => {});
  }

  /** The JSON-RPC answer to `id`, from plain JSON or from a stream. undefined = none. */
  async function readAnswer(connection, secret, peer, response, id, signal) {
    const type = response.headers.get('content-type') ?? '';
    if (!/text\/event-stream/i.test(type)) {
      const message = parseJson(await response.text());
      return isObject(message) && (message.id === id || (message.error && (message.id === undefined || message.id === null))) ? message : undefined;
    }
    let from = response;
    for (let tries = 0; tries < 5; tries++) {
      let lastEvent;
      for await (const event of sseEvents(from.body)) {
        lastEvent = event.id ?? lastEvent;
        const message = event.data ? parseJson(event.data) : undefined;
        if (!isObject(message)) continue;
        if (message.id === id && ('result' in message || 'error' in message)) return message;
        if (typeof message.method === 'string' && message.id !== undefined && peer && !peer.modern) answerServer(connection, secret, peer, message, signal);
      }
      // servers before 2026-07-28 may close the connection and go on in a new one
      if (!lastEvent || !peer || peer.modern) return undefined;
      const token = tokenOf(secret);
      from = await safeFetch(connection.url, {
        headers: {
          accept: 'text/event-stream', 'last-event-id': lastEvent, 'mcp-protocol-version': peer.version,
          ...(peer.session && { 'mcp-session-id': peer.session }), ...(token && { authorization: `Bearer ${token}` }),
        },
        signal, max_bytes: MAX_BYTES, max_redirects: 0,
      });
      if (!from.ok || !/text\/event-stream/i.test(from.headers.get('content-type') ?? '')) {
        void from.body?.cancel().catch(() => {});
        return undefined;
      }
    }
    return undefined;
  }

  /** @returns {Promise<{status:number, message:object|undefined, headers:Headers}>} */
  async function send(connection, secret, method, params, { peer, headers, signal }) {
    const id = ++lastId;
    try {
      const response = await post(connection, secret, { jsonrpc: '2.0', id, method, params }, { peer, headers, signal });
      if (response.status === 401) {
        void response.body?.cancel().catch(() => {});
        throw signinNeeded('the MCP server asks for a sign-in');
      }
      return { status: response.status, headers: response.headers, message: await readAnswer(connection, secret, peer, response, id, signal) };
    } catch (e) {
      if (signal.aborted) throw new KapkaError('timeout', 'the MCP server did not answer in time');
      throw e instanceof KapkaError ? e : upstream('the answer of the MCP server broke off', 'Приложението прекъсна отговора.', { reason: 'network' });
    }
  }

  const meta = (peer) => ({
    _meta: { 'io.modelcontextprotocol/protocolVersion': peer.version, 'io.modelcontextprotocol/clientInfo': CLIENT, 'io.modelcontextprotocol/clientCapabilities': {} },
  });

  const refusedText = (status) => (status === 403 ? 'Приложението отказа достъп.' : status === 429 ? 'Приложението казва, че заявките са твърде много. Опитай след малко.' : 'Приложението върна грешка.');
  const refused = (status) => new KapkaError(status === 403 ? 'forbidden' : status === 429 ? 'rate_limited' : 'upstream', `the MCP server answered ${status}`, { userMessage: refusedText(status), details: { http_status: status } });

  /** Which protocol the server speaks. `server/discover` changes nothing there, so it is safe to ask even an old server. */
  async function connect(connection, secret, signal) {
    const key = `${connection.id}|${connection.url}`;
    const known = peers.get(key);
    if (known) return known;
    const modern = { modern: true, version: MODERN, session: null };
    const hello = await send(connection, secret, 'server/discover', meta(modern), { peer: modern, signal });
    if (hello.status === 403 || hello.status === 429) throw refused(hello.status);
    const offered = hello.message?.result?.supportedVersions;
    let peer = Array.isArray(offered) && offered.includes(MODERN) ? modern : null;
    if (!peer) {
      const versions = hello.message?.error?.data?.supported ?? offered;
      if (MODERN_ERRORS.has(hello.message?.error?.code) && !(Array.isArray(versions) && versions.some((v) => LEGACY.includes(v)))) {
        throw upstream('no common MCP version', 'Този сървър говори на версия на MCP, която още не познавам.');
      }
      peer = await initialize(connection, secret, signal);
    }
    if (peers.size > 500) peers.clear();
    peers.set(key, peer);
    return peer;
  }

  async function initialize(connection, secret, signal) {
    const answer = await send(connection, secret, 'initialize', { protocolVersion: LEGACY[0], capabilities: {}, clientInfo: CLIENT }, { signal });
    if (!answer.message?.result) {
      if (answer.status >= 400) throw refused(answer.status);
      throw upstream('the address is not an MCP server', 'На този адрес не отговаря MCP сървър.');
    }
    const version = answer.message.result.protocolVersion;
    if (!LEGACY.includes(version)) throw upstream('no common MCP version', 'Този сървър говори на версия на MCP, която не познавам.');
    const session = answer.headers.get('mcp-session-id');
    if (session !== null && !/^[\x21-\x7e]{1,1024}$/.test(session)) throw upstream('a session id that is not valid', 'Приложението върна грешка.');
    const peer = { modern: false, version, session };
    const ready = await post(connection, secret, { jsonrpc: '2.0', method: 'notifications/initialized' }, { peer, signal });
    void ready.body?.cancel().catch(() => {});
    return peer;
  }

  /** @returns {Promise<object>} the JSON-RPC answer with `result` or `error` */
  async function request(connection, secret, method, params, { signal, headers = {} }) {
    for (let again = false; ; again = true) {
      const peer = await connect(connection, secret, signal);
      const { status, message } = await send(connection, secret, method, peer.modern ? { ...params, ...meta(peer) } : params, { peer, headers: peer.modern ? headers : {}, signal });
      // 404 with a session id: the session is over and the request was not taken, so it may be sent again
      if (!again && status === 404 && peer.session) {
        peers.delete(`${connection.id}|${connection.url}`);
        continue;
      }
      if (MODERN_ERRORS.has(message?.error?.code)) {
        peers.delete(`${connection.id}|${connection.url}`); // the server has changed; ask it again next time
        throw refused(status);
      }
      if (message && (message.error || status < 400) && status !== 403 && status !== 429) return message;
      if (status >= 400) throw refused(status);
      throw upstream('the MCP server gave no answer to the request', 'Приложението не върна отговор.', { reason: 'no_answer' });
    }
  }

  async function listTools(connection, secret) {
    const signal = limit();
    /** @type {Map<string, ConnectorTool>} */
    const tools = new Map();
    const cursors = new Set();
    let size = 0;
    let cursor;
    for (let page = 0; page < MAX_PAGES; page++) {
      const { result, error } = await request(connection, secret, 'tools/list', cursor === undefined ? {} : { cursor }, { signal });
      if (error || !Array.isArray(result?.tools)) throw upstream('tools/list gave no list', 'Приложението не каза какви инструменти има.');
      for (const raw of result.tools) {
        const tool = readTool(raw);
        if (!tool || tools.has(tool.name)) continue;
        size += JSON.stringify(tool).length;
        if (tools.size < MAX_TOOLS && size <= MAX_LIST) tools.set(tool.name, tool);
      }
      cursor = result.nextCursor;
      if (typeof cursor !== 'string' || cursor === '' || cursors.has(cursor)) break;
      cursors.add(cursor);
    }
    return [...tools.values()];
  }

  async function callTool(connection, secret, name, input, { signal: outer }) {
    const schema = connection.tools_cache?.find((t) => t.name === name)?.input_schema;
    const headers = { 'mcp-name': headerValue(name) };
    for (const { name: header, path } of headerParams(schema ?? {}) ?? []) {
      const value = path.reduce((v, key) => (isObject(v) && Object.hasOwn(v, key) ? v[key] : undefined), input);
      if (['string', 'boolean'].includes(typeof value) || Number.isSafeInteger(value)) headers[`mcp-param-${header}`] = headerValue(value);
    }
    const { result, error } = await request(connection, secret, 'tools/call', { name, arguments: input ?? {} }, { signal: limit(outer), headers });
    if (error) return { ok: false, text: `Приложението отказа заявката: ${cleanText(error.message, 2000) || 'без обяснение'}` };
    if (result?.resultType === 'input_required') {
      return { ok: false, text: 'Приложението иска допълнителен отговор от човек, преди да продължи. Това не се поддържа. Действието не е завършено.' };
    }
    return readResult(result);
  }

  // ---------- sign-in ----------

  async function getJson(url, signal) {
    const response = await safeFetch(url, { headers: { accept: 'application/json', 'mcp-protocol-version': MODERN }, signal, max_bytes: 200000 });
    if (!response.ok) {
      void response.body?.cancel().catch(() => {});
      return null;
    }
    const value = parseJson(await response.text());
    return isObject(value) ? value : null;
  }

  /** RFC 9728: which sign-in server protects this address. */
  async function findResource(server, challenge, signal) {
    const path = server.pathname.replace(/\/$/, '');
    const places = challenge.resource_metadata
      ? [secureUrl(challenge.resource_metadata, 'the resource metadata')]
      : [...new Set([`${server.origin}/.well-known/oauth-protected-resource${path}`, `${server.origin}/.well-known/oauth-protected-resource`])];
    for (const place of places) {
      const found = await getJson(place, signal);
      if (!found) continue;
      // a token for another server must never be asked for in the name of this one
      const resource = typeof found.resource === 'string' && URL.canParse(found.resource) ? new URL(found.resource) : null;
      const base = resource?.pathname.replace(/\/$/, '');
      if (!resource || resource.origin !== server.origin || !(path === base || path.startsWith(`${base}/`))) {
        throw upstream('the metadata is about another resource', 'Сървърът описва вход за друг адрес. Спрях свързването.');
      }
      const issuer = Array.isArray(found.authorization_servers) ? found.authorization_servers.find((s) => typeof s === 'string') : null;
      if (!issuer) throw upstream('no authorization server is named', 'Сървърът не казва къде се влиза.');
      return { resource: found.resource, issuer, scopes: found.scopes_supported };
    }
    // servers from before 2025-06-18 are their own sign-in server
    return { resource: `${server.origin}${path}`, issuer: server.origin, scopes: undefined };
  }

  /** RFC 8414 and OpenID Connect discovery, in the order of the specification. */
  async function findIssuer(issuer, signal) {
    const url = new URL(secureUrl(issuer, 'the sign-in server'));
    const path = url.pathname.replace(/\/$/, '');
    const places = path
      ? [`${url.origin}/.well-known/oauth-authorization-server${path}`, `${url.origin}/.well-known/openid-configuration${path}`, `${url.origin}${path}/.well-known/openid-configuration`]
      : [`${url.origin}/.well-known/oauth-authorization-server`, `${url.origin}/.well-known/openid-configuration`];
    for (const place of places) {
      const found = await getJson(place, signal);
      if (!found) continue;
      if (found.issuer !== issuer) throw upstream('the issuer does not match', 'Сървърът за вход се представя за друг. Спрях свързването.');
      if (!Array.isArray(found.code_challenge_methods_supported) || !found.code_challenge_methods_supported.includes('S256')) {
        throw upstream('the sign-in server has no PKCE S256', 'Сървърът за вход не поддържа защитен вход (PKCE). Спрях свързването.');
      }
      return {
        issuer,
        authorization_endpoint: secureUrl(found.authorization_endpoint, 'the authorization endpoint'),
        token_endpoint: secureUrl(found.token_endpoint, 'the token endpoint'),
        registration_endpoint: found.registration_endpoint === undefined ? null : secureUrl(found.registration_endpoint, 'the registration endpoint'),
        revocation_endpoint: found.revocation_endpoint === undefined ? null : secureUrl(found.revocation_endpoint, 'the revocation endpoint'),
        methods: Array.isArray(found.token_endpoint_auth_methods_supported) ? found.token_endpoint_auth_methods_supported : null,
        scopes: Array.isArray(found.scopes_supported) ? found.scopes_supported : [],
        iss_required: found.authorization_response_iss_parameter_supported === true,
      };
    }
    throw upstream('no metadata of the sign-in server', 'Не намирам как се влиза в този сървър. Ако имаш ключ за него, свържи го с ключа.');
  }

  /** RFC 7591. */
  async function register(server, redirectUri, signal) {
    if (!server.registration_endpoint) {
      throw upstream('no dynamic registration', 'Този сървър не приема нови приложения автоматично. Ако имаш ключ за него, свържи го с ключа.');
    }
    const method = !server.methods || server.methods.includes('none') ? 'none' : ['client_secret_basic', 'client_secret_post'].find((m) => server.methods.includes(m)) ?? 'none';
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(new URL(redirectUri).hostname);
    const response = await safeFetch(server.registration_endpoint, {
      method: 'POST', signal, max_bytes: 200000, max_redirects: 0,
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({
        client_name: 'Тед', redirect_uris: [redirectUri], grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'],
        token_endpoint_auth_method: method, application_type: local ? 'native' : 'web',
      }),
    });
    const answer = parseJson(await response.text());
    if (!response.ok || typeof answer?.client_id !== 'string' || !answer.client_id) {
      throw upstream(`the registration was refused (${response.status})`, 'Сървърът отказа да регистрира Тед. Ако имаш ключ за него, свържи го с ключа.');
    }
    const secret = typeof answer.client_secret === 'string' && answer.client_secret ? answer.client_secret : null;
    const said = answer.token_endpoint_auth_method;
    const auth = !secret ? 'none' : ['none', 'client_secret_basic', 'client_secret_post'].includes(said) ? said : method === 'none' ? 'client_secret_basic' : method;
    return { client_id: answer.client_id, client_auth: auth, client_secret: secret };
  }

  async function authStart(connection, redirectUri) {
    const signal = limit();
    const url = secureUrl(connection.url, 'the server');
    const probe = await safeFetch(url, {
      method: 'POST', signal, max_bytes: MAX_BYTES, max_redirects: 2,
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'mcp-protocol-version': MODERN, 'mcp-method': 'server/discover' },
      body: JSON.stringify({ jsonrpc: '2.0', id: ++lastId, method: 'server/discover', params: meta({ version: MODERN }) }),
    });
    void probe.body?.cancel().catch(() => {});
    const challenge = probe.status === 401 ? readChallenge(probe.headers.get('www-authenticate')) : {};
    const found = await findResource(new URL(url), challenge, signal);
    const server = await findIssuer(found.issuer, signal);

    const old = connection.external ?? {};
    const reusable = old.client_id && old.client_auth === 'none' && old.issuer === server.issuer && old.redirect_uri === redirectUri;
    const client = reusable ? { client_id: old.client_id, client_auth: 'none', client_secret: null } : await register(server, redirectUri, signal);

    const wanted = challenge.scope ?? (Array.isArray(found.scopes) ? found.scopes.filter((s) => typeof s === 'string').join(' ') : '');
    const scopes = new Set(wanted.split(/\s+/).filter(Boolean));
    if (server.scopes.includes('offline_access')) scopes.add('offline_access');

    const { state, verifier, challenge: codeChallenge } = await newPkce();
    const signin = new URL(server.authorization_endpoint);
    const params = {
      response_type: 'code', client_id: client.client_id, redirect_uri: redirectUri, state, code_challenge: codeChallenge, code_challenge_method: 'S256', resource: found.resource,
      ...(scopes.size && { scope: [...scopes].join(' ') }),
    };
    for (const [name, value] of Object.entries(params)) signin.searchParams.set(name, value);
    return {
      url: signin.href, oauth_state: state, code_verifier: verifier, ...(client.client_secret && { client_secret: client.client_secret }),
      external: {
        client_id: client.client_id, client_auth: client.client_auth, issuer: server.issuer, authorization_endpoint: server.authorization_endpoint, token_endpoint: server.token_endpoint,
        ...(server.revocation_endpoint && { revocation_endpoint: server.revocation_endpoint }), resource: found.resource, redirect_uri: redirectUri, iss_required: server.iss_required,
        ...(scopes.size && { scope: [...scopes].join(' ') }),
      },
    };
  }

  /** @returns {Promise<Response>} */
  function clientPost(endpoint, external, clientSecret, form, signal) {
    const headers = { accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded' };
    const body = new URLSearchParams(form);
    if (external.client_auth === 'client_secret_basic' && clientSecret) {
      const part = (s) => new URLSearchParams({ x: s }).toString().slice(2);
      headers.authorization = `Basic ${btoa(`${part(external.client_id)}:${part(clientSecret)}`)}`;
    } else {
      body.set('client_id', external.client_id);
      if (external.client_auth === 'client_secret_post' && clientSecret) body.set('client_secret', clientSecret);
    }
    return safeFetch(secureUrl(endpoint, 'the token endpoint'), { method: 'POST', headers, body: body.toString(), signal, max_bytes: 200000, max_redirects: 0 });
  }

  async function tokens(external, clientSecret, form) {
    const response = await clientPost(external.token_endpoint, external, clientSecret, { ...form, resource: external.resource }, limit());
    const answer = parseJson(await response.text());
    if (!response.ok) {
      if (response.status < 500 && response.status !== 429 && response.status !== 408) throw signinNeeded(`the token request was refused (${response.status})`);
      throw upstream(`the sign-in server answered ${response.status}`, 'Сървърът за вход не отговаря както трябва. Опитай пак след малко.');
    }
    const token = answer?.access_token;
    if (typeof token !== 'string' || !/^[\x21-\x7e]{1,20000}$/.test(token) || (answer.token_type !== undefined && String(answer.token_type).toLowerCase() !== 'bearer')) {
      throw upstream('the sign-in server gave no usable token', 'Сървърът за вход не даде достъп.');
    }
    return answer;
  }

  function secretFrom(answer, before) {
    const expires = expiry(answer.expires_in, nowIso());
    const refresh = typeof answer.refresh_token === 'string' && answer.refresh_token ? answer.refresh_token : before.refresh_token;
    return {
      access_token: answer.access_token, ...(refresh && { refresh_token: refresh }), ...(before.client_secret && { client_secret: before.client_secret }), ...(expires && { expires_at: expires }),
    };
  }

  return {
    provider: 'mcp',
    supported_events: [],
    status: () => ({ status: 'работи', name: 'MCP сървър', kind: 'connector' }),
    listTools,
    callTool,
    authStart,

    async authFinish(connection, { code, code_verifier: verifier, redirectUri, external, client_secret: clientSecret }) {
      const answer = await tokens(external, clientSecret, { grant_type: 'authorization_code', code, redirect_uri: redirectUri, code_verifier: verifier });
      const scope = typeof answer.scope === 'string' ? answer.scope : external.scope ?? '';
      return { secret: secretFrom(answer, { client_secret: clientSecret }), account: new URL(connection.url).host, scopes: scope.split(/\s+/).filter(Boolean).map((s) => oneLine(s, 200)) };
    },

    refresh: shareRefresh(async (connection, secret) => {
      if (!secret.refresh_token) throw signinNeeded('the access has ended and there is no refresh token');
      const answer = await tokens(connection.external, secret.client_secret, { grant_type: 'refresh_token', refresh_token: secret.refresh_token });
      const next = secretFrom(answer, secret);
      return { secret: next, ...(next.expires_at && { expires_at: next.expires_at }) };
    }),

    async revoke(connection, secret) {
      const { external } = connection;
      if (!external?.revocation_endpoint || !secret.access_token) return;
      const form = secret.refresh_token ? { token: secret.refresh_token, token_type_hint: 'refresh_token' } : { token: secret.access_token, token_type_hint: 'access_token' };
      const response = await clientPost(external.revocation_endpoint, external, secret.client_secret, form, limit());
      void response.body?.cancel().catch(() => {});
      if (!response.ok) throw upstream(`the revocation was refused (${response.status})`, 'Приложението не потвърди, че достъпът е спрян.');
    },
  };
}

// ---------- reading what the server says ----------

/** null = the tool is left out: a bad name, no schema, or headers against the rules. @returns {ConnectorTool|null} */
function readTool(raw) {
  if (!isObject(raw) || typeof raw.name !== 'string' || !/^[\w./-]{1,128}$/.test(raw.name) || !isObject(raw.inputSchema)) return null;
  const json = JSON.stringify(raw.inputSchema);
  if (json.length > MAX_SCHEMA || headerParams(raw.inputSchema) === null) return null;
  const hints = isObject(raw.annotations) ? raw.annotations : {};
  return {
    name: raw.name,
    description: cleanText(raw.description ?? raw.title ?? hints.title, 4000),
    input_schema: raw.inputSchema,
    // only a claim of the server: classify() also wants a name that says "reading" and the owner's acceptance
    read_only: hints.readOnlyHint === true && hints.destructiveHint !== true,
  };
}

function readResult(result) {
  if (!isObject(result)) throw upstream('tools/call gave no result', 'Приложението не върна отговор.', { reason: 'no_answer' });
  const texts = [];
  const blocks = [];
  for (const item of Array.isArray(result.content) ? result.content.slice(0, 200) : []) {
    if (item?.type === 'text') texts.push(cleanText(item.text, 200000));
    else if (item?.type === 'image') {
      const fits = IMAGE_TYPES.has(item.mimeType) && typeof item.data === 'string' && item.data.length <= MAX_IMAGE && /^[A-Za-z\d+/]+={0,2}$/.test(item.data) && blocks.length < MAX_IMAGES;
      if (fits) blocks.push({ type: 'image', source: { type: 'base64', media_type: item.mimeType, data: item.data } });
      else texts.push('[изображение, което не мога да покажа]');
    } else if (item?.type === 'resource_link') texts.push(`[връзка: ${oneLine(item.title ?? item.name, 200)} ${oneLine(item.uri, 2000)}]`);
    else if (item?.type === 'resource' && typeof item.resource?.text === 'string') texts.push(`[${oneLine(item.resource.uri, 2000)}]\n${cleanText(item.resource.text, 200000)}`);
    else texts.push(`[съдържание от вид ${oneLine(item?.type, 40) || 'непознат'}, което не мога да покажа]`);
  }
  const structured = result.structuredContent;
  if (!texts.length && structured !== undefined) texts.push(JSON.stringify(structured));
  return {
    ok: result.isError !== true,
    text: texts.join('\n\n') || (result.isError === true ? 'Приложението върна грешка без обяснение.' : 'Готово. Приложението не върна текст.'),
    ...(blocks.length && { blocks }),
    ...(structured !== null && typeof structured === 'object' && { data: structured }),
  };
}
