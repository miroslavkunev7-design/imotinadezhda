// The live stream of events. It is pulled by the reader: a slow one makes us wait and never fills the memory.
import { KapkaError } from '../errors.mjs';
import { shapeEvent } from './shapes.mjs';

/** @typedef {import('../store/store.mjs').UserStore} UserStore */
/** @typedef {import('../events.mjs').KapkaEvent} KapkaEvent */

const PAGE = 500;
const MAX_MS = 120000;
const PING_MS = 20000;
const IDLE_MS = 1000;
/** While something is being written the next look comes sooner. */
const BUSY_MS = 200;
const BUSY_FOR = 5000;
const CHECK_MS = 5000;
const MAX_FAILS = 3;
export const MAX_STREAMS = 20;

/** What a widget on another site may hear about. */
export const EMBED_TYPES = Object.freeze(['message.', 'run.', 'approval.', 'notification.', 'agent.']);

/** One frame. JSON.stringify leaves no line breaks. @param {string} type @param {object} data @param {number} [seq] */
const frame = (type, data, seq) => `${seq === undefined ? '' : `id: ${seq}\n`}event: ${type}\ndata: ${JSON.stringify(data)}\n\n`;

/** The position from the address. @param {string|null} text @returns {number|null} null = nothing we have ever given out */
export const readPosition = (text) => (/^\d{1,15}$/.test(text ?? '') ? Number(text) : null);

/**
 * Whether everything after `after` is still there.
 * @param {UserStore} store @param {number|null} after @returns {Promise<{reset:boolean, last_seq:number}>}
 */
export async function checkPosition(store, after) {
  const { oldest, newest } = await store.eventRange();
  const lost = after === null || after > newest || (oldest !== null && after < oldest - 1);
  return { reset: lost, last_seq: newest };
}

/** The same choice for the stream and for polling. @param {KapkaEvent} event @param {readonly string[]} [types] @returns {object|null} the public data */
export function visibleEvent(event, types) {
  if (types && !types.some((t) => (t.endsWith('.') ? event.type.startsWith(t) : event.type === t))) return null;
  return shapeEvent(event.type, event.data);
}

/**
 * First what is stored after `afterSeq`, without the passing events, then what comes, until the time is up. A client that comes back with the last id it has seen loses nothing.
 * @param {UserStore} store @param {number|null} afterSeq
 * @param {{signal?:AbortSignal, maxMs?:number, pingMs?:number, checkMs?:number, types?:readonly string[], check?:() => Promise<boolean>, onClose?:() => void}} [opts]
 *   types: names, or beginnings that end with a dot; check: false ends the stream (the sign-in is gone)
 */
export function sseResponse(store, afterSeq, { signal, maxMs = MAX_MS, pingMs = PING_MS, checkMs = CHECK_MS, types, check, onClose } = {}) {
  const encoder = new TextEncoder();
  const now = () => performance.now();
  const until = now() + maxMs;
  let closed = false;
  let wake = () => {};
  let controller;
  let position = afterSeq;
  let replayUntil = null;
  let pingAt = now() + pingMs;
  let checkAt = now() + checkMs;
  let busyUntil = 0;
  let fails = 0;

  function finish() {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    signal?.removeEventListener('abort', finish);
    try {
      controller.close();
    } catch {
      // the reader has left already
    }
    wake();
    onClose?.();
  }
  // also a reader that takes nothing any more gives its place back
  const timer = setTimeout(finish, maxMs);
  timer.unref?.();
  signal?.addEventListener('abort', finish, { once: true });

  const pause = (ms) => new Promise((resolve) => {
    const t = setTimeout(resolve, ms);
    wake = () => { clearTimeout(t); resolve(); };
  });
  const send = (text) => { if (!closed) controller.enqueue(encoder.encode(text)); };

  async function start() {
    const { reset, last_seq: last } = await checkPosition(store, afterSeq);
    if (reset) position = last;
    replayUntil = last;
    send(`: ok\n\n${reset ? frame('reset', { last_seq: last }) : ''}`);
  }

  /** One piece for the reader. It returns only when something was sent or the stream is over. */
  async function pull() {
    if (replayUntil === null) return start();
    while (!closed) {
      if (now() >= until || signal?.aborted) return finish();
      if (check && now() >= checkAt) {
        checkAt = now() + checkMs;
        if (!await check()) return finish();
      }
      const events = await store.eventsAfter(position, PAGE);
      let text = '';
      for (const event of events) {
        position = event.seq;
        if (event.transient && event.seq <= replayUntil) continue;
        const data = visibleEvent(event, types);
        if (data) text += frame(event.type, data, event.seq);
      }
      if (text) {
        busyUntil = now() + BUSY_FOR;
        pingAt = now() + pingMs;
        return send(text);
      }
      if (events.length === PAGE) continue;
      if (now() >= pingAt) {
        pingAt = now() + pingMs;
        return send(': ping\n\n');
      }
      await pause(now() < busyUntil ? BUSY_MS : IDLE_MS);
    }
    return undefined;
  }

  const body = new ReadableStream({
    start(c) {
      controller = c;
      if (signal?.aborted) finish();
    },
    async pull() {
      for (;;) {
        try {
          await pull();
          fails = 0;
          return;
        } catch {
          // the store did not answer; the client comes back with the same position if it goes on like this
          fails += 1;
          if (fails >= MAX_FAILS) return finish();
          await pause(IDLE_MS);
        }
        if (closed) return;
      }
    },
    cancel: finish,
  }, { highWaterMark: 0 });

  return new Response(body, { headers: { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store, no-transform', 'X-Accel-Buffering': 'no' } });
}

/** The open streams of this process: not too many for one owner, and closed at once when the sign-in behind them ends. */
export function createStreams({ max = MAX_STREAMS } = {}) {
  /** @type {Map<string, Set<{token:string|null, ctrl:AbortController}>>} */
  const open = new Map();
  const closeWhere = (userId, fits) => { for (const s of [...(open.get(userId) ?? [])]) if (fits(s)) s.ctrl.abort(); };
  return {
    count: (userId) => open.get(userId)?.size ?? 0,
    /** @param {string} userId @param {string|undefined} token @returns {{signal:AbortSignal, release:() => void}} */
    take(userId, token) {
      const mine = open.get(userId) ?? new Set();
      if (mine.size >= max) throw new KapkaError('rate_limited', 'too many open streams', { userMessage: 'Тед е отворен в твърде много прозорци. Затвори някои.', details: { retry_after: 30 } });
      const entry = { token: token ?? null, ctrl: new AbortController() };
      mine.add(entry);
      open.set(userId, mine);
      return {
        signal: entry.ctrl.signal,
        release() {
          mine.delete(entry);
          if (!mine.size && open.get(userId) === mine) open.delete(userId);
        },
      };
    },
    /** @param {string} userId @param {string} token */
    closeToken: (userId, token) => closeWhere(userId, (s) => s.token === token),
    closeUser: (userId) => closeWhere(userId, () => true),
  };
}
