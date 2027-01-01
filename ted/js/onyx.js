// Връзката на Тед с Onyx 7.3: моделът, страниците от мрежата, командите и гласът. Всичко върви към същия адрес, от който е отворена страницата.
import { KapkaError } from '../engine/errors.mjs';
import { abortedError } from '../engine/model/model.mjs';
import { crmState } from './crm.js';

const API = '/api/v1/dot';
/** Пробните поща, календар и контакти се скриват, щом истинските са в CRM: моделът да не ги бърка. */
const TRIAL_ONLY = /^(?:mail_(?:search|read|draft|send)|calendar_(?:list|create)|contact_search)$/;
const HEAD = { 'X-Onyx-Dot': '1' }; // чужд сайт не може да сложи този ред, затова влизането важи само оттук
const JSON_HEAD = { ...HEAD, 'Content-Type': 'application/json' };
const QUIET_MS = 45_000; // Onyx дава знак на всеки 10 секунди; толкова тишина значи прекъсната връзка

const AWAY = 'Onyx 7.3 не отговаря на този адрес. Отвори Тед от адреса на Onyx.';
const LOST = 'Няма връзка с Onyx 7.3. Опитай пак след малко.';
const SIGN_IN = 'Влез с паролата си за Onyx 7.3, за да може Тед да работи.';

/** 'unknown' докато не е питано · 'ready' · 'signin' · 'away' (тук няма Onyx) · 'lost' (няма връзка) */
let state = 'unknown';
let ask = null; // () => Promise<boolean>, показва полето за парола
let asking = null;
const watchers = new Set();
const set = (next) => {
  if (state === next) return;
  state = next;
  watchers.forEach((fn) => fn(next));
};
export const onyxState = () => state;
export const watchOnyx = (fn) => { watchers.add(fn); return () => watchers.delete(fn); };
export const onSignIn = (fn) => { ask = fn; };

const KNOWN = new Set(['forbidden', 'not_found', 'rate_limited', 'upstream', 'bad_request', 'timeout']);
function failure({ code, message, retryable } = {}) {
  const kind = KNOWN.has(code) ? code : { busy: 'rate_limited', auth: 'needs_key', offline: 'upstream', too_long: 'payload_too_large' }[code] ?? 'upstream';
  return new KapkaError(kind, `onyx: ${code ?? 'error'}`, { userMessage: message || 'Onyx 7.3 не успя да отговори. Опитай пак.', details: { retryable: retryable === true } });
}
const away = () => new KapkaError('needs_key', 'onyx: not at this address', { userMessage: AWAY });

/** @returns {Promise<string>} the state after a look */
export async function checkOnyx() {
  try {
    const res = await fetch(`${API}/status`, { headers: HEAD, cache: 'no-store' });
    const isJson = /json/.test(res.headers.get('content-type') ?? '');
    set(!isJson || res.status === 404 ? 'away' : res.status === 401 ? 'signin' : res.ok ? 'ready' : 'lost');
  } catch {
    set('lost');
  }
  return state;
}

/** @returns {Promise<string|null>} null when the owner is in, else what to tell him */
export async function signIn(password) {
  let res;
  try {
    res = await fetch('/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password }) });
  } catch {
    return LOST;
  }
  if (res.status === 401) return 'Паролата не е вярна.';
  if (res.status === 429) return 'Твърде много опити. Изчакай малко и опитай пак.';
  if (!res.ok) return LOST;
  return (await checkOnyx()) === 'ready' ? null : LOST;
}

/** One question for all who wait. Work that runs in the background waits for the owner and goes on by itself. */
async function letIn(signal) {
  if (!ask) return false;
  asking ??= Promise.resolve(ask()).finally(() => { asking = null; });
  if (!signal) return asking;
  return Promise.race([asking, new Promise((_ok, no) => signal.addEventListener('abort', () => no(abortedError()), { once: true }))]);
}

/** A question to Onyx; when the sign-in has run out, the owner signs in and the same question goes again. */
async function send(path, body, signal) {
  for (let round = 0; ; round += 1) {
    if (signal?.aborted) throw abortedError();
    let res;
    try {
      res = await fetch(path, { method: 'POST', headers: body instanceof FormData ? HEAD : JSON_HEAD, body: body instanceof FormData ? body : JSON.stringify(body), signal });
    } catch (e) {
      if (signal?.aborted) throw abortedError();
      set('lost');
      throw new KapkaError('upstream', `onyx: ${e?.name ?? 'network'}`, { userMessage: LOST, details: { retryable: true } });
    }
    if (res.status === 401) {
      set('signin');
      if (round < 2 && (await letIn(signal))) continue;
      throw new KapkaError('needs_key', 'onyx: not signed in', { userMessage: SIGN_IN });
    }
    if (res.ok) {
      set('ready');
      return res;
    }
    const answer = await res.json().catch(() => null);
    if (!answer) {
      if (res.status !== 404 && res.status !== 405) throw failure({ retryable: res.status >= 500 });
      set('away');
      throw away();
    }
    throw failure(answer.error ?? { message: typeof answer.detail === 'string' ? answer.detail : undefined });
  }
}

/** One JSON object on a line, as they come. */
async function* lines(res, signal) {
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let rest = '';
  try {
    for (;;) {
      let timer;
      const quiet = new Promise((_ok, no) => { timer = setTimeout(() => no(new KapkaError('upstream', 'onyx: silence', { userMessage: LOST, details: { retryable: true } })), QUIET_MS); });
      let part;
      try {
        part = await Promise.race([reader.read(), quiet]);
      } catch (e) {
        if (signal?.aborted) throw abortedError();
        throw e instanceof KapkaError ? e : new KapkaError('upstream', 'onyx: the answer broke off', { userMessage: LOST, details: { retryable: true } });
      } finally {
        clearTimeout(timer);
      }
      if (part.done) break;
      rest += part.value;
      const all = rest.split('\n');
      rest = all.pop();
      for (const line of all) if (line.trim()) yield JSON.parse(line);
    }
    if (rest.trim()) yield JSON.parse(rest);
  } finally {
    void reader.cancel().catch(() => {});
  }
}

const STATUS = {
  ready: ['работи', 'Собственият ти модел, на твоя сървър.'], unknown: ['работи', 'Свързва се…'],
  signin: ['нужен е ключ', SIGN_IN], away: ['изключено', AWAY], lost: ['изключено', LOST],
};

/** The same contract as every other model of Ted; Onyx understands his requests as they are. @param {{mayAsk?:() => boolean}} [o] */
export function createOnyxModel({ mayAsk = () => true } = {}) {
  return {
    name: 'onyx',
    status: () => ({ name: 'Onyx 7.3', kind: 'model', status: STATUS[state][0], detail: STATUS[state][1] }),
    async stream(req, onEvent) {
      if (req.signal?.aborted) throw abortedError();
      if (!mayAsk()) throw new KapkaError('upstream', 'the page was not used yet', { userMessage: 'Тед чака да отвориш страницата и да я докоснеш.', details: { retryable: true } });
      const { system, messages, effort, max_tokens, part, signal } = req;
      const tools = crmState() === 'ready' ? req.tools?.filter((t) => !TRIAL_ONLY.test(t.name ?? '')) : req.tools;
      const res = await send(`${API}/turn`, { system, messages, tools, effort, max_tokens, part }, signal);
      for await (const event of lines(res, signal)) {
        if (event.type === 'result') return event.response;
        if (event.type === 'error') throw failure(event.error);
        if (event.type !== 'ping') onEvent(event);
      }
      if (signal?.aborted) throw abortedError();
      throw new KapkaError('upstream', 'onyx: no end of the answer', { userMessage: LOST, details: { retryable: true } });
    },
  };
}

const SELECTOR = 'Onyx 7.3 чете цялата страница, не част от нея.';
/** Real pages, read by the browser of Onyx. */
export function createOnyxWeb() {
  return {
    status: () => ({ status: state === 'ready' ? 'работи' : STATUS[state][0], name: 'Страници в интернет', kind: 'web', detail: 'Чете ги Onyx 7.3.' }),
    async fetch(url, { max_chars = 40_000, selector, signal } = {}) {
      const page = await (await send(`${API}/page`, { url: String(url), max_chars }, signal)).json();
      return selector ? { ...page, text: `[${SELECTOR}]\n${page.text}` } : page;
    },
  };
}

/** Real commands in the locked container of Onyx. @returns {Promise<{exit_code:number, stdout:string, stderr:string, truncated:boolean, files:Array<{path:string, b64?:string, dir?:true}>, removed:string[]}>} */
export const onyxShell = async (body, signal) => (await send(`${API}/run`, body, signal)).json();

function toBase64(bytes) {
  let text = '';
  for (let at = 0; at < bytes.length; at += 32768) text += String.fromCharCode(...bytes.subarray(at, at + 32768));
  return btoa(text);
}
const fromBase64 = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

/** Pictures of the pages of a PDF, as they look. Only asked when the owner is in; it never opens the field for the password. */
export async function pagesOf(bytes, first, count) {
  if (state !== 'ready') throw new KapkaError('needs_key', 'onyx: not signed in', { userMessage: SIGN_IN });
  const signal = AbortSignal.timeout(60_000);
  for await (const event of lines(await send(`${API}/translate`, { step: 'pages', b64: toBase64(bytes), first, count }, signal), signal)) {
    if (event.type === 'result') return event.response;
    if (event.type === 'error') throw failure(event.error);
  }
  throw new KapkaError('upstream', 'onyx: no end of the answer', { userMessage: LOST });
}

/** Translates a file in its own look. Short questions; a broken one is asked again. */
export function createOnyxTranslate() {
  const once = async (body, signal) => {
    for await (const event of lines(await send(`${API}/${body.work ? 'document' : 'translate'}`, body, signal), signal)) {
      if (event.type === 'result') return event.response;
      if (event.type === 'error') throw failure(event.error);
    }
    if (signal?.aborted) throw abortedError();
    throw new KapkaError('upstream', 'onyx: no end of the answer', { userMessage: LOST, details: { retryable: true } });
  };
  const step = async (body, signal) => {
    // a long scan goes on from the page where the connection broke
    for (let again = 0; ; again += 1) {
      try {
        return await once(body, signal);
      } catch (e) {
        if (again >= 3 || signal?.aborted || e?.details?.retryable !== true) throw e;
        await new Promise((ok) => { setTimeout(ok, 3000 * (again + 1)); });
      }
    }
  };
  return Object.freeze({
    read: (bytes, signal) => step({ step: 'read', b64: toBase64(bytes) }, signal),
    words: async (texts, language, terms, signal) => (await step({ step: 'words', texts, language, terms }, signal)).words,
    /** Pages, parts and small corrections; without parts and fixes it tells what stands in the file. */
    change: async (files, parts, fixes, signal) => {
      const got = await step({ step: 'change', files: files.map(toBase64), parts, fixes }, signal);
      return { ...got, files: got.files.map((file) => ({ ...file, bytes: fromBase64(file.b64), b64: undefined })) };
    },
    /** Any other work of the document module. */
    work: async ({ work, files, args }, signal) => {
      const got = await step({ work, files: files.map(({ name, bytes }) => ({ name, b64: toBase64(bytes) })), args }, signal);
      return { ...got, files: got.files.map((file) => ({ ...file, bytes: fromBase64(file.b64), b64: undefined })) };
    },
    /** The owner types it in a window of the page; it goes only to their own Onyx for this one file. */
    password: async (about, signal) => (await import('./ui/file-password.js')).askFilePassword(about, signal),
    /** Every invoice or slip with its date, week and sums; the totals are added by the program. */
    facts: (files, signal) => step({ step: 'facts', files: files.map(toBase64) }, signal),
    write: async (bytes, words, form, signal, language) => {
      const made = await step({ step: 'write', b64: toBase64(bytes), words, form, language }, signal);
      return { bytes: fromBase64(made.b64), ending: made.ending };
    },
  });
}

async function listen(blob, name, language) {
  const form = new FormData();
  form.set('file', blob, name);
  return (await send(`/api/voice/stt?language=${encodeURIComponent(language)}`, form)).json();
}
const NAMES = { 'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/mpeg': 'mp3' };
const fileOf = (mime) => `zapis.${NAMES[String(mime).split(';')[0].toLowerCase()] ?? 'webm'}`;

/** Speech to text for recordings and meetings. */
export function createOnyxStt() {
  return Object.freeze({
    status: () => ({ status: STATUS[state][0], name: 'Реч в текст', kind: 'stt', detail: 'Разпознава я Onyx 7.3.' }),
    async transcribeChunk(audio, mime, { language = 'bg' } = {}) {
      const got = await listen(new Blob([audio], { type: mime }), fileOf(mime), language);
      const ms = (s) => Math.max(0, Math.round(Number(s) * 1000) || 0);
      const text = String(got.text ?? '').trim();
      const segments = (got.segments ?? []).filter((s) => String(s?.text ?? '').trim()).map((s) => ({ t_start_ms: ms(s.start), t_end_ms: Math.max(ms(s.start), ms(s.end)), text: String(s.text).trim() }));
      return { text, segments: segments.length || !text ? segments : [{ t_start_ms: 0, t_end_ms: 0, text }] };
    },
  });
}

/** Reads aloud with the voice of Onyx. */
export function createOnyxVoice() {
  let playing = null;
  const stop = () => {
    playing?.();
    playing = null;
  };
  return {
    stop,
    async speak(text, { rate = 1 } = {}) {
      stop();
      let over = false;
      const ended = new Promise((ok) => { playing = () => { over = true; ok(false); }; });
      const mine = playing;
      const res = await send('/api/voice/tts?raw=true', { text, language: 'bg' });
      const address = URL.createObjectURL(await res.blob());
      const audio = new Audio(address);
      audio.playbackRate = rate;
      try {
        if (over) throw new Error('stopped');
        const done = new Promise((ok, no) => { audio.onended = ok; audio.onerror = no; });
        await audio.play();
        if ((await Promise.race([done, ended])) === false) throw new Error('stopped');
      } finally {
        audio.pause();
        URL.revokeObjectURL(address);
        if (playing === mine) playing = null;
      }
    },
  };
}

const LOUD = 0.012;
const PAUSE_MS = 1300;
const NOTHING_MS = 9000;
const LONGEST_MS = 60_000;
/** The microphone: records until the owner is silent and gives the recording to Onyx. The recording is not kept. */
export function createOnyxDictation() {
  const fns = { partial: new Set(), final: new Set(), state: new Set() };
  const tell = (kind, data) => fns[kind].forEach((fn) => fn(data));
  const on = (kind) => (fn) => { fns[kind].add(fn); return () => fns[kind].delete(fn); };
  let end = null;
  return {
    onPartial: on('partial'), onFinal: on('final'), onState: on('state'),
    stop: async () => end?.('stopped'),
    async start() {
      end?.('stopped');
      let mic;
      try {
        mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      } catch (e) {
        throw Object.assign(new Error('microphone'), { code: e?.name === 'NotAllowedError' ? 'not_granted' : 'failed' });
      }
      const recorder = new MediaRecorder(mic);
      const parts = [];
      const sound = new AudioContext();
      const meter = sound.createAnalyser();
      sound.createMediaStreamSource(mic).connect(meter);
      const wave = new Float32Array(meter.fftSize);
      const began = performance.now();
      let heard = 0;
      let last = began;
      let why = null;
      recorder.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
      const over = new Promise((ok) => { recorder.onstop = ok; });
      const finish = (reason) => {
        if (why) return;
        why = reason;
        clearInterval(timer);
        recorder.stop();
        mic.getTracks().forEach((t) => t.stop());
        void sound.close();
        if (end === finish) end = null;
      };
      const timer = setInterval(() => {
        meter.getFloatTimeDomainData(wave);
        const now = performance.now();
        if (Math.sqrt(wave.reduce((s, v) => s + v * v, 0) / wave.length) > LOUD) {
          heard += 1;
          last = now;
        }
        if (heard > 2 ? now - last > PAUSE_MS || now - began > LONGEST_MS : now - began > NOTHING_MS) finish('silence');
      }, 60);
      end = finish;
      recorder.start();
      tell('state', { state: 'listening' });
      void (async () => {
        await over;
        try {
          if (heard > 2) {
            tell('partial', { text: '…' });
            const { text } = await listen(new Blob(parts, { type: recorder.mimeType }), fileOf(recorder.mimeType), 'bg');
            tell('partial', { text: '' });
            if (text?.trim()) tell('final', { text });
          }
        } catch (e) {
          console.warn('dictation', e);
        }
        tell('state', { state: 'idle', reason: why });
      })();
    },
  };
}
export const canRecord = () => Boolean(globalThis.MediaRecorder && navigator.mediaDevices?.getUserMedia);
