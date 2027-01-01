// The only module of the web app that talks to the network: requests, uploads, the live event stream and one method per route of API.md.
import { T } from './texts/common.js';

const MESSAGES = T.common.errors;
const CODE_BY_STATUS = {
  400: 'bad_request', 401: 'unauthorized', 403: 'forbidden', 404: 'not_found', 409: 'conflict', 413: 'payload_too_large',
  429: 'rate_limited', 502: 'upstream', 503: 'adapter_unavailable', 504: 'timeout',
};
/** The same names as TRANSIENT in the server's events.mjs (a test compares them): the browser cannot import server files. */
export const TRANSIENT_EVENTS = Object.freeze(['message.delta', 'computer.screen', 'meeting.segment']);

/** What every failed call throws. `user_message` is ready to show. */
export class ApiError extends Error {
  /** @param {{code:string, message?:string, user_message?:string, details?:any, status?:number}} e */
  constructor({ code, message, user_message, details = {}, status = 0 }) {
    super(message || code);
    this.name = 'ApiError';
    this.code = code;
    this.user_message = user_message || MESSAGES[code] || MESSAGES.internal;
    this.details = details;
    this.status = status;
  }
}

/**
 * Splits a text/event-stream into frames, whatever the size of the pieces it arrives in.
 * @param {(frame:{id:string|null, event:string, data:string}) => void} onFrame @returns {(text:string) => void}
 */
export function createFrameParser(onFrame) {
  let rest = '';
  let id = null;
  let event = '';
  let data = [];
  const line = (text) => {
    if (text === '') {
      if (data.length) onFrame({ id, event: event || 'message', data: data.join('\n') });
      id = null;
      event = '';
      data = [];
      return;
    }
    if (text[0] === ':') return;
    const colon = text.indexOf(':');
    const name = colon < 0 ? text : text.slice(0, colon);
    const value = colon < 0 ? '' : text.slice(colon + 1).replace(/^ /, '');
    if (name === 'data') data.push(value);
    else if (name === 'event') event = value;
    else if (name === 'id') id = value;
  };
  return (text) => {
    rest += text;
    let from = 0;
    for (;;) {
      let end = from;
      while (end < rest.length && rest[end] !== '\n' && rest[end] !== '\r') end += 1;
      // a trailing \r may be the first half of \r\n: wait for the next piece
      if (end >= rest.length || (rest[end] === '\r' && end === rest.length - 1)) break;
      line(rest.slice(from, end));
      from = end + (rest[end] === '\r' && rest[end + 1] === '\n' ? 2 : 1);
    }
    rest = rest.slice(from);
  };
}

/** @param {object|undefined} query arrays become comma lists, true/false become 1/0, empty values are left out */
function queryString(query) {
  const out = new URLSearchParams();
  for (const [key, value] of Object.entries(query || {})) {
    if (value === undefined || value === null || value === '') continue;
    out.set(key, Array.isArray(value) ? value.join(',') : value === true ? '1' : value === false ? '0' : String(value));
  }
  const text = out.toString();
  return text ? `?${text}` : '';
}

const isRaw = (body) => (typeof Blob !== 'undefined' && body instanceof Blob) || (typeof FormData !== 'undefined' && body instanceof FormData)
  || body instanceof ArrayBuffer || ArrayBuffer.isView(body);

/** One path segment. An empty id would silently call another route, so it is refused. */
function seg(value) {
  const text = value === undefined || value === null ? '' : String(value);
  if (!text || text === '.' || text === '..') throw new ApiError({ code: 'bad_request', message: 'empty id in an address' });
  return encodeURIComponent(text);
}

/**
 * @typedef {{seq:number|null, type:string, data:any, at:string, transient:boolean}} KapkaEvent
 * @typedef {{base:string, getToken?:() => Promise<string|null>, onEvent:(e:KapkaEvent)=>void, onReset:()=>void,
 *   onStatus:(s:'online'|'offline'|'reconnecting')=>void, fetch?:typeof fetch,
 *   onUnauthorized?:()=>void, onSecondStep?:()=>void, onDemo?:(demo:boolean)=>void, supabaseUrl?:string, supabaseKey?:string,
 *   timeoutMs?:number, backoffMs?:[number, number], silenceMs?:number}} ApiOptions
 *   Beyond the contract, all optional: onUnauthorized (any 401 of a signed-in call), onDemo (X-Kapka-Demo seen), the public Supabase
 *   address and key for sign-in by mail, and the three times (used by tests).
 */
/** @typedef {ReturnType<typeof createApi>} Api */
export function createApi(/** @type {ApiOptions} */ opts) {
  const base = String(opts.base || '').replace(/\/+$/, '');
  const doFetch = (url, init) => (opts.fetch || globalThis.fetch)(url, init);
  const timeoutMs = opts.timeoutMs ?? 130_000;
  const [minWait, maxWait] = opts.backoffMs ?? [1000, 30_000];
  const silenceMs = opts.silenceMs ?? 50_000;
  const address = (path, query) => `${base}${path.startsWith('/v1/') ? '' : '/v1'}${path}${queryString(query)}`;

  /** Adds the token (a header, never the address) or leaves it to the cookie. */
  async function send(path, { method = 'GET', body, query, signal, headers = {}, keepalive, anonymous } = {}) {
    const token = anonymous || !opts.getToken ? null : await opts.getToken();
    const h = { Accept: 'application/json', ...headers };
    if (token) h.Authorization = `Bearer ${token}`;
    let payload;
    if (body !== undefined) {
      if (isRaw(body)) payload = body;
      else {
        payload = JSON.stringify(body);
        h['Content-Type'] = 'application/json; charset=utf-8';
      }
    }
    const init = { method, headers: h, credentials: token ? 'omit' : 'same-origin', cache: 'no-store', referrerPolicy: 'no-referrer' };
    if (payload !== undefined) init.body = payload;
    if (signal) init.signal = signal;
    if (keepalive) init.keepalive = true;
    const res = await doFetch(address(path, query), init);
    if (res.headers.get('X-Kapka-Demo') === '1') opts.onDemo?.(true);
    return res;
  }

  async function failure(res) {
    let error = null;
    try {
      error = (await res.json())?.error;
    } catch {
      // not JSON: a proxy or a static host answered; the status says enough
    }
    const e = error && typeof error === 'object' ? error : {};
    return new ApiError({ code: e.code || CODE_BY_STATUS[res.status] || 'internal', message: e.message || `HTTP ${res.status}`, user_message: e.user_message, details: e.details, status: res.status });
  }

  /** One call with a time limit. `as` chooses what comes back: 'json' (default), 'blob' or 'file' ({blob, filename}). */
  async function call(path, init = {}) {
    const { as = 'json', timeout = timeoutMs, signal, ...rest } = init;
    const ctrl = new AbortController();
    const forward = () => ctrl.abort(signal.reason);
    if (signal?.aborted) forward();
    else signal?.addEventListener('abort', forward, { once: true });
    let late = false;
    const timer = timeout ? setTimeout(() => { late = true; ctrl.abort(); }, timeout) : null;
    try {
      const res = await send(path, { ...rest, signal: ctrl.signal });
      if (!res.ok) {
        const error = await failure(res);
        if (res.status === 401 && !rest.anonymous) (error.details?.second_step ? opts.onSecondStep : opts.onUnauthorized)?.();
        throw error;
      }
      if (as === 'blob') return await res.blob();
      if (as === 'file') {
        const name = /filename="?([^";]+)"?/i.exec(res.headers.get('Content-Disposition') || '');
        return { blob: await res.blob(), filename: name ? name[1] : null };
      }
      if (res.status === 204) return {};
      if (!/\bjson\b/i.test(res.headers.get('Content-Type') || '')) throw new ApiError({ code: 'bad_response', message: 'the answer is not JSON', status: res.status });
      return await res.json();
    } catch (e) {
      if (e instanceof ApiError) throw e;
      if (signal?.aborted) throw e;
      if (late) throw new ApiError({ code: 'timeout', message: 'no answer in time' });
      if (e instanceof SyntaxError) throw new ApiError({ code: 'bad_response', message: 'broken JSON' });
      throw new ApiError({ code: 'offline', message: String(e?.message || e) });
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', forward);
    }
  }

  /** @param {string} path @param {{method?:string, body?:unknown, query?:object, signal?:AbortSignal}} [init] */
  const request = (path, init) => call(path, init);
  const upload = (path, file, meta = {}) => {
    const form = new FormData();
    for (const [key, value] of Object.entries(meta)) if (value !== undefined && value !== null) form.append(key, String(value));
    form.append('file', file, file.name || 'file');
    return call(path, { method: 'POST', body: form, timeout: 0 });
  };

  const get = (path, query) => call(path, { query });
  const post = (path, body = {}) => call(path, { method: 'POST', body });
  const patch = (path, body = {}) => call(path, { method: 'PATCH', body });
  const del = (path, body, query) => call(path, { method: 'DELETE', body, query });

  // ---- live stream ----
  let lastSeq = null;
  let current = null;
  let status = '';
  const setStatus = (s) => {
    if (s === status) return;
    status = s;
    opts.onStatus?.(s);
  };
  const safely = (fn) => {
    try {
      fn();
    } catch (e) {
      console.error(e); // a view that throws must not cut the stream
    }
  };

  function onFrame({ id, event, data }) {
    let value;
    try {
      value = JSON.parse(data);
    } catch {
      return;
    }
    if (event === 'reset') {
      lastSeq = Number(value?.last_seq) || 0;
      safely(() => opts.onReset?.());
      return;
    }
    const seq = id === null || id === '' || !Number.isFinite(Number(id)) ? null : Number(id);
    if (seq !== null) {
      if (lastSeq !== null && seq <= lastSeq) return; // seen before the reconnect
      lastSeq = seq;
    }
    safely(() => opts.onEvent?.({ seq, type: event, data: value, at: new Date().toISOString(), transient: TRANSIENT_EVENTS.includes(event) }));
  }

  /** Reads one connection until it ends. Returns true when it was a working one. */
  async function readOnce(conn) {
    if (lastSeq === null) lastSeq = Number((await get('/auth/me')).last_event_seq) || 0;
    if (conn.stopped) return false;
    const ctrl = new AbortController();
    conn.abort = () => ctrl.abort();
    let timer = setTimeout(conn.abort, silenceMs);
    let alive = false;
    try {
      const res = await send('/events', { query: { after: lastSeq }, signal: ctrl.signal, headers: { Accept: 'text/event-stream' } });
      if (!res.ok) throw await failure(res);
      if (!/event-stream/i.test(res.headers.get('Content-Type') || '') || !res.body) throw new ApiError({ code: 'bad_response' });
      setStatus('online');
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      const parse = createFrameParser((frame) => { if (!conn.stopped) onFrame(frame); });
      for (;;) {
        const { done, value } = await reader.read();
        if (done) return alive;
        alive = true;
        clearTimeout(timer);
        timer = setTimeout(conn.abort, silenceMs); // the server pings every 20 s; silence means a dead connection
        parse(decoder.decode(value, { stream: true }));
      }
    } catch (e) {
      if (e && typeof e === 'object') e.wasAlive = alive;
      throw e;
    } finally {
      clearTimeout(timer);
      ctrl.abort();
    }
  }

  async function loop(conn) {
    let fails = 0;
    while (!conn.stopped) {
      let lost = false;
      try {
        // the server ends a stream after two minutes on purpose: that is not "no connection"
        if (await readOnce(conn)) fails = 0;
        else fails += 1;
      } catch (e) {
        if (conn.stopped) return;
        if (e?.status === 401) {
          disconnectEvents();
          (e.details?.second_step ? opts.onSecondStep : opts.onUnauthorized)?.();
          return;
        }
        fails = e?.wasAlive ? 1 : fails + 1;
        lost = true;
      }
      if (conn.stopped) return;
      if (lost) setStatus(fails >= 3 ? 'offline' : 'reconnecting');
      const wait = Math.min(maxWait, minWait * 2 ** Math.max(0, fails - 1)) * (1 + Math.random() * 0.2);
      await new Promise((resolve) => {
        const timer = setTimeout(resolve, wait);
        conn.wake = () => { clearTimeout(timer); resolve(); };
      });
      conn.wake = null;
    }
  }

  const wake = () => current?.wake?.();
  globalThis.addEventListener?.('online', wake);

  function connectEvents(afterSeq) {
    disconnectEvents();
    if (Number.isFinite(afterSeq)) lastSeq = afterSeq;
    current = { stopped: false, abort: null, wake: null };
    void loop(current);
  }
  function disconnectEvents() {
    const conn = current;
    current = null;
    status = '';
    if (!conn) return;
    conn.stopped = true;
    conn.abort?.();
    conn.wake?.();
  }

  // ---- Supabase sign-in by mail (only when config.js names a project) ----
  async function supabaseCall(path, body, query, token) {
    if (!opts.supabaseUrl || !opts.supabaseKey) throw new ApiError({ code: 'invalid_state', message: 'no Supabase address in config.js' });
    let res;
    try {
      res = await doFetch(`${opts.supabaseUrl.replace(/\/+$/, '')}/auth/v1/${path}${queryString(query)}`, {
        method: 'POST', credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer',
        headers: { apikey: opts.supabaseKey, 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) }, ...(body !== undefined && { body: JSON.stringify(body) }),
      });
    } catch (e) {
      throw new ApiError({ code: 'offline', message: String(e?.message || e) });
    }
    if (!res.ok) throw new ApiError({ code: CODE_BY_STATUS[res.status] || 'upstream', message: `HTTP ${res.status}`, status: res.status });
    return res.json().catch(() => ({}));
  }
  /**
   * Out of this browser, the others or all. Kapka refuses the sessions first; then Supabase ends them (docs: guides/auth/signout), so that they are not renewed.
   * @param {'local'|'others'|'global'} scope
   * @returns {Promise<object>} the answer of Kapka; with Supabase also `supabase_ended`: false = Kapka refuses them, but Supabase did not confirm
   */
  async function leave(scope, path, body) {
    const token = opts.supabaseUrl && opts.supabaseKey && opts.getToken ? await opts.getToken() : null;
    const isSupabase = token?.split('.').length === 3; // a key of ours has no dots
    const own = scope !== 'others';
    const done = await post(path, body).catch((e) => {
      if (isSupabase && own && e.status === 401) return {}; // refused here already
      throw e;
    });
    if (!isSupabase) return done;
    const supabase_ended = await supabaseCall('logout', undefined, { scope }, token)
      .then(() => true, (e) => scope === 'local' && [401, 403, 404].includes(e.status)); // it does not know this session any more
    if (own) opts.onUnauthorized?.(); // the browser forgets the session
    return { ...done, supabase_ended };
  }

  return {
    base, request, upload, connectEvents, disconnectEvents, wake,

    meta: {
      health: () => call('/health', { anonymous: true }),
      adapters: () => get('/adapters'),
    },
    auth: {
      exchange: (token, code) => call('/auth/exchange', { method: 'POST', body: { token, ...(code && { code }) }, anonymous: true }),
      secondStep: () => get('/auth/second-step'),
      beginSecondStep: () => post('/auth/second-step/begin'),
      confirmSecondStep: (code) => post('/auth/second-step/confirm', { code }),
      disableSecondStep: (code) => post('/auth/second-step/disable', { code }),
      passSecondStep: (code) => post('/auth/second-step', { code }),
      signoutAll: (body = {}) => leave(body.keep_this ? 'others' : 'global', '/auth/signout-all', body),
      me: () => get('/auth/me'),
      presence: (body) => call('/presence', { method: 'POST', body, keepalive: true }),
      tokens: () => get('/auth/tokens'),
      createToken: (body) => post('/auth/tokens', body),
      revokeToken: (id) => del(`/auth/tokens/${seg(id)}`),
      signout: () => leave('local', '/auth/signout'),
      sendLink: (email, redirectTo) => supabaseCall('otp', { email }, { redirect_to: redirectTo }),
      refresh: (refresh_token) => supabaseCall('token', { refresh_token }, { grant_type: 'refresh_token' }),
    },
    agent: {
      get: () => get('/agent'),
      setup: (body) => post('/agent/setup', body),
      update: (body) => patch('/agent', body),
      checkHandle: (handle) => get('/agent/handle-check', { handle }),
      pause: () => post('/agent/pause'),
      resume: () => post('/agent/resume'),
      restoreInstructions: () => post('/agent/instructions/restore'),
      stop: (body) => post('/agent/stop', body),
      reset: (body) => post('/agent/reset', body),
      remove: (typed, keep = {}) => del('/agent', { ...keep, confirm: typed }), // the word the owner typed
      exportAll: () => call('/export', { as: 'file', timeout: 0 }),
    },
    profile: { get: () => get('/profile'), update: (body) => patch('/profile', body) },
    settings: { get: () => get('/settings'), update: (body) => patch('/settings', body) },
    usage: { get: (days = 30) => get('/usage', { days }) },

    conversations: {
      list: (query) => get('/conversations', query),
      create: (body) => post('/conversations', body),
      get: (id) => get(`/conversations/${seg(id)}`),
      update: (id, body) => patch(`/conversations/${seg(id)}`, body),
      remove: (id) => del(`/conversations/${seg(id)}`),
      messages: (id, query) => get(`/conversations/${seg(id)}/messages`, query),
      fork: (id, from_message_id) => post(`/conversations/${seg(id)}/fork`, { from_message_id }),
    },
    chat: {
      send: ({ conversation_id, ...body }) => post(`/conversations/${seg(conversation_id)}/messages`, body),
      stop: (conversationId) => post(`/conversations/${seg(conversationId)}/stop`),
      regenerate: (messageId) => post(`/messages/${seg(messageId)}/regenerate`),
      edit: (messageId, text) => patch(`/messages/${seg(messageId)}`, { text }),
      feedback: (messageId, body) => post(`/messages/${seg(messageId)}/feedback`, body),
    },
    search: { all: (q, limit) => get('/search', { q, limit }) },
    events: { poll: (after) => get('/events/poll', { after }) },

    runs: { list: (query) => get('/runs', query), get: (id) => get(`/runs/${seg(id)}`), stop: (id) => post(`/runs/${seg(id)}/stop`) },
    tasks: {
      list: (query) => get('/tasks', query),
      create: (body) => post('/tasks', body),
      get: (id) => get(`/tasks/${seg(id)}`),
      update: (id, body) => patch(`/tasks/${seg(id)}`, body),
      instruct: (id, body) => post(`/tasks/${seg(id)}/instruct`, body),
      pause: (id) => post(`/tasks/${seg(id)}/pause`),
      resume: (id) => post(`/tasks/${seg(id)}/resume`),
      stop: (id) => post(`/tasks/${seg(id)}/stop`),
      redirect: (id, body) => post(`/tasks/${seg(id)}/redirect`, body),
    },
    schedules: {
      list: (query) => get('/schedules', query),
      create: (body) => post('/schedules', body),
      get: (id) => get(`/schedules/${seg(id)}`),
      update: (id, body) => patch(`/schedules/${seg(id)}`, body),
      pause: (id) => post(`/schedules/${seg(id)}/pause`),
      resume: (id) => post(`/schedules/${seg(id)}/resume`),
      end: (id) => post(`/schedules/${seg(id)}/end`),
      runNow: (id) => post(`/schedules/${seg(id)}/run-now`),
      preview: (body) => post('/schedules/preview', body),
    },
    followups: {
      list: (query) => get('/followups', query),
      create: (body) => post('/followups', body),
      update: (id, body) => patch(`/followups/${seg(id)}`, body),
      cancel: (id) => del(`/followups/${seg(id)}`),
    },

    memories: {
      list: (query) => get('/memories', query),
      create: (body) => post('/memories', body),
      update: (id, body) => patch(`/memories/${seg(id)}`, body),
      remove: (id) => del(`/memories/${seg(id)}`),
      digest: () => post('/memories/digest'),
      readImport: (text) => post('/memories/import/read', { text }),
      import: (items) => post('/memories/import', { items }),
    },
    rules: {
      list: () => get('/rules'),
      create: (body) => post('/rules', body),
      update: (id, body) => patch(`/rules/${seg(id)}`, body),
      remove: (id) => del(`/rules/${seg(id)}`),
      test: (body) => post('/rules/test', body),
    },
    sites: {
      list: () => get('/site-permissions'),
      set: (origin, effect) => post('/site-permissions', { origin, effect }),
      remove: (id) => del(`/site-permissions/${seg(id)}`),
    },
    approvals: {
      list: (query) => get('/approvals', query),
      get: (id) => get(`/approvals/${seg(id)}`),
      decide: (id, body) => post(`/approvals/${seg(id)}/decide`, body),
    },
    activity: { list: (query) => get('/activity', query), summary: (query) => get('/activity/summary', query), report: (id) => post(`/activity/${seg(id)}/report`) },
    suggestions: {
      list: (query) => get('/suggestions', query),
      accept: (id, body) => post(`/suggestions/${seg(id)}/accept`, body),
      dismiss: (id) => post(`/suggestions/${seg(id)}/dismiss`),
      snooze: (id, until) => post(`/suggestions/${seg(id)}/snooze`, { until }),
    },

    connections: {
      list: () => get('/connections'),
      create: (body) => post('/connections', body),
      reconnect: (id) => post(`/connections/${seg(id)}/reconnect`),
      update: (id, body) => patch(`/connections/${seg(id)}`, body),
      remove: (id) => del(`/connections/${seg(id)}`),
      tools: (id) => get(`/connections/${seg(id)}/tools`),
      acceptTools: (id, hashes) => post(`/connections/${seg(id)}/tools/accept`, { hashes }), // `hash` of every tool the owner has read
      test: (id) => post(`/connections/${seg(id)}/test`),
      sim: (id, op, item) => post(`/connections/${seg(id)}/sim`, { op, item }),
    },
    channels: {
      list: () => get('/channels'),
      setup: (kind, body) => post(`/channels/${seg(kind)}/setup`, body),
      verify: (kind, code) => post(`/channels/${seg(kind)}/verify`, { code }),
      update: (kind, body) => patch(`/channels/${seg(kind)}`, body),
      remove: (kind, { forget = false } = {}) => del(`/channels/${seg(kind)}`, undefined, forget ? { forget: 1 } : undefined), // forget: the mail address is given back too
      card: () => get('/channels/card'), // {name, vcard}: for the address book
      removeMessage: (id) => del(`/channel-messages/${seg(id)}`), // a letter, also at the provider
      available: (kind) => get(`/channels/${seg(kind)}/list`), // Slack and Teams channels to watch
      confirmMessage: (id, mine) => post(`/channel-messages/${seg(id)}/confirm`, { mine }),
      addIdentity: (kind, body) => post(`/channels/${seg(kind)}/identities`, body),
      removeIdentity: (id) => del(`/channels/identities/${seg(id)}`),
      messages: (kind, query) => get(`/channels/${seg(kind)}/messages`, query),
      simInbound: (kind, body) => post(`/channels/${seg(kind)}/sim-inbound`, body),
    },
    alarms: { list: () => get('/alarms'), create: (body) => post('/alarms', body), remove: (id) => del(`/alarms/${seg(id)}`) },
    push: {
      subscribe: (body) => post('/push/subscribe', body),
      unsubscribe: (endpoint) => del('/push/subscribe', { endpoint }),
      vapid: () => get('/push/vapid'),
    },

    files: {
      upload: (file, meta) => upload('/files', file, meta),
      list: (query) => get('/files', query),
      url: (id) => address(`/files/${seg(id)}`), // works alone only with the cookie; with a token use blob()
      blob: (id) => call(`/files/${seg(id)}`, { as: 'blob', timeout: 0 }),
      text: (id) => get(`/files/${seg(id)}/text`), // {text}: a Word or Excel file as Kapka reads it
      places: (id) => get(`/files/${seg(id)}/places`), // {conversations}: where the file was shown
      remove: (id) => del(`/files/${seg(id)}`),
    },
    pages: {
      list: (query) => get('/pages', query),
      create: (body) => post('/pages', body),
      get: (id) => get(`/pages/${seg(id)}`),
      update: (id, body) => patch(`/pages/${seg(id)}`, body),
      versions: (id) => get(`/pages/${seg(id)}/versions`),
      version: (id, n) => get(`/pages/${seg(id)}/versions/${seg(n)}`),
      takeAsOwn: (id, version) => post(`/pages/${seg(id)}/own`, { version }), // only from the button of the owner, with the version that was shown
      trash: (id) => post(`/pages/${seg(id)}/trash`),
      restore: (id) => post(`/pages/${seg(id)}/restore`),
      comment: (id, body) => post(`/pages/${seg(id)}/comments`, body),
      resolveComment: (id) => post(`/pages/comments/${seg(id)}/resolve`),
      conversation: (id) => post(`/pages/${seg(id)}/conversation`),
      ask: (id, body) => post(`/pages/${seg(id)}/ask`, body), // mode 'answer' only reads, 'edit' may change the page
      share: (id, body) => post(`/pages/${seg(id)}/shares`, body),
      revokeShare: (id) => del(`/pages/shares/${seg(id)}`),
      autoRefresh: (id, body) => post(`/pages/${seg(id)}/auto-refresh`, body),
    },
    shared: { // the public page of a share link, no sign-in
      get: (token) => call(`/shared/${seg(token)}`, { anonymous: true }),
      comment: (token, body) => call(`/shared/${seg(token)}/comments`, { method: 'POST', body, anonymous: true }),
      save: (token, body) => call(`/shared/${seg(token)}`, { method: 'PATCH', body, anonymous: true }),
      file: (token, id) => call(`/files/${seg(id)}`, { as: 'blob', anonymous: true, headers: { 'X-Kapka-Share': String(token) } }),
    },

    meetings: {
      list: (query) => get('/meetings', query),
      upcoming: () => get('/meetings/upcoming'),
      start: (body) => post('/meetings', body),
      /** @param {string} id @param {Blob} blob @param {{offset_ms:number, sim_text?:string}} meta a header holds only Latin letters, so sim_text travels URL-encoded */
      audio: (id, blob, { offset_ms = 0, sim_text } = {}) => call(`/meetings/${seg(id)}/audio`, {
        method: 'POST', body: blob, timeout: 0,
        headers: { 'Content-Type': blob?.type || 'audio/webm', 'X-Kapka-Offset-Ms': String(Math.round(offset_ms)), ...(sim_text ? { 'X-Kapka-Sim-Text': encodeURIComponent(sim_text) } : {}) },
      }),
      ask: (id, text) => post(`/meetings/${seg(id)}/ask`, { text }),
      stop: (id) => post(`/meetings/${seg(id)}/stop`),
      cancel: (id) => post(`/meetings/${seg(id)}/cancel`),
      get: (id) => get(`/meetings/${seg(id)}`),
      update: (id, body) => patch(`/meetings/${seg(id)}`, body),
      remove: (id, part = 'all') => del(`/meetings/${seg(id)}`, undefined, { part }),
      prepare: (body) => post('/meetings/prepare', body),
    },
    computers: {
      list: () => get('/computers'),
      startCloud: () => post('/computers/cloud/start'),
      stopCloud: () => post('/computers/cloud/stop'),
      get: (id) => get(`/computers/${seg(id)}`),
      files: (id, path) => get(`/computers/${seg(id)}/files`, { path }),
      takeOver: (id) => post(`/computers/${seg(id)}/take-over`),
      handBack: (id) => post(`/computers/${seg(id)}/hand-back`),
      input: (id, action) => post(`/computers/${seg(id)}/input`, action),
      screen: (id) => call(`/computers/${seg(id)}/screen`, { as: 'blob' }),
      registerLocal: (body) => post('/computers/local/register', body),
      confirm: (id) => post(`/computers/${seg(id)}/confirm`),
      update: (id, body) => patch(`/computers/${seg(id)}`, body),
      revoke: (id) => post(`/computers/${seg(id)}/revoke`, { confirm: true }),
      skills: (id) => get(`/computers/${seg(id)}/skills`),
      acceptSkill: (id, body) => post(`/computers/${seg(id)}/skills`, body),
      clearBrowser: (id, origin) => post(`/computers/${seg(id)}/browser/clear`, origin ? { origin } : {}),
    },
    signin: {
      list: (query) => get('/signin-requests', query),
      start: (id, method) => post(`/signin-requests/${seg(id)}/start`, { method }),
      preview: (id) => post(`/signin-requests/${seg(id)}/preview`),
      fill: (id, body) => post(`/signin-requests/${seg(id)}/fill`, body),
      done: (id, body) => post(`/signin-requests/${seg(id)}/done`, body),
      skip: (id) => post(`/signin-requests/${seg(id)}/skip`),
    },
    siteLogins: { list: () => get('/site-logins'), remove: (id) => del(`/site-logins/${seg(id)}`) },
    privateSignin: { // the private form, one-time token, no sign-in
      get: (token) => call(`/private-signin/${seg(token)}`, { anonymous: true }),
      send: (token, body) => call(`/private-signin/${seg(token)}`, { method: 'POST', body, anonymous: true }),
    },

    notifications: { list: (query) => get('/notifications', query), read: (ids = 'all') => post('/notifications/read', { ids }) },
    skills: {
      list: () => get('/skills'),
      get: (name) => get(`/skills/${seg(name)}`),
      create: (body) => post('/skills', body),
      update: (name, body) => patch(`/skills/${seg(name)}`, body),
      remove: (name) => del(`/skills/${seg(name)}`),
    },
  };
}
