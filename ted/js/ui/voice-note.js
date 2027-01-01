// Гласово съобщение: жива вълна, докато човекът говори, после трептяща вълна, докато Onyx 7.3 го превръща в текст.
// Записът не се губи при грешка: остава тук, докато стане на текст или човекът го откаже.
import { h } from './components.js';
import { icon } from './icons.js';
import { createRecorder } from './recorder.js';
import { createOnyxStt } from '../onyx.js';
import { T } from '../texts/common.js';

const W = T.common.voice;
const PIECE_MS = 60_000; // готовите минути стават на текст още докато се говори
const LONGEST_MS = 600_000;
const STEP_MS = 55;
const BAR = 3;
const GAP = 3;

const clock = (ms) => `${Math.floor(ms / 60_000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;

/**
 * @param {{onText:(text:string, o:{send:boolean})=>void, onState:(s:'off'|'recording'|'writing'|'failed')=>void, onError:(text:string)=>void}} o
 * @returns {{el:HTMLElement, start:()=>Promise<void>, finish:(send?:boolean)=>Promise<void>, cancel:()=>void, readonly on:boolean}}
 */
export function createVoiceNote({ onText, onState, onError }) {
  const stt = createOnyxStt();
  const canvas = h('canvas', { class: 'vw', 'aria-hidden': 'true' });
  const time = h('span', { class: 'vt' });
  const say = h('span', { class: 'vs', role: 'status' });
  const round = (name, label, cls, fn) => h('button', { type: 'button', class: `ib ${cls}`.trim(), 'aria-label': label, title: label, onClick: fn }, icon(name));
  const no = round('x', W.cancel, '', () => cancel());
  const yes = round('ok', W.done, '', () => void finish(false));
  const again = round('re', W.again, '', () => void write());
  const send = round('send', W.sendNow, 'go', () => void finish(true));
  const el = h('div', { class: 'vn', role: 'group', 'aria-label': W.note }, no, h('div', { class: 'vm' }, canvas, say), time, again, yes, send);

  let state = 'off';
  let turn = 0;
  let recorder = null;
  let sound = null;
  let meter = null;
  let wave = null;
  let timer = null;
  let levels = [];
  let pieces = [];
  let sends = false;

  const set = (s) => {
    state = s;
    el.dataset.s = s;
    again.hidden = s !== 'failed';
    yes.hidden = s !== 'recording';
    send.hidden = s !== 'recording';
    say.textContent = s === 'writing' ? W.writing : s === 'failed' ? W.notWritten : '';
    onState(s);
  };

  function draw() {
    const { clientWidth: w, clientHeight: tall } = canvas;
    if (!w) return;
    const dense = Math.min(3, globalThis.devicePixelRatio || 1);
    if (canvas.width !== Math.round(w * dense)) { canvas.width = Math.round(w * dense); canvas.height = Math.round(tall * dense); }
    const c = canvas.getContext('2d');
    c.setTransform(dense, 0, 0, dense, 0, 0);
    c.clearRect(0, 0, w, tall);
    c.fillStyle = getComputedStyle(canvas).color;
    const many = Math.floor(w / (BAR + GAP));
    const last = levels.slice(-many);
    for (let i = 0; i < many; i += 1) {
      const level = last[last.length - 1 - i] ?? 0;
      const high = Math.max(BAR, Math.min(1, level) * (tall - 4));
      c.globalAlpha = level ? 1 : 0.45;
      c.beginPath();
      if (c.roundRect) c.roundRect(w - (i + 1) * (BAR + GAP) + GAP, (tall - high) / 2, BAR, high, BAR / 2); else c.rect(w - (i + 1) * (BAR + GAP) + GAP, (tall - high) / 2, BAR, high);
      c.fill();
    }
  }
  function tick() {
    meter.getFloatTimeDomainData(wave);
    let sum = 0;
    for (const v of wave) sum += v * v;
    // тихият говор пак се вижда, силният не излиза от полето
    levels.push(Math.min(1, Math.sqrt(Math.sqrt(sum / wave.length) * 4)) ** 1.4);
    if (levels.length > 2000) levels = levels.slice(-1000);
    time.textContent = clock(recorder.elapsed_ms);
    draw();
    if (recorder.elapsed_ms > LONGEST_MS) void finish(false);
  }
  const quiet = () => {
    clearInterval(timer);
    void sound?.close().catch(() => {});
    sound = null;
  };
  const read = (p) => {
    p.failed = null;
    p.text = p.blob.arrayBuffer().then((bytes) => stt.transcribeChunk(bytes, p.mime, { language: 'bg' })).then((r) => r.text, (e) => { p.failed = e; return ''; });
  };

  async function start() {
    if (state !== 'off') return;
    const mine = ++turn;
    levels = [];
    pieces = [];
    sends = false;
    time.textContent = clock(0);
    recorder = createRecorder({
      chunkMs: PIECE_MS,
      onStream: (stream) => {
        sound = new AudioContext();
        void sound.resume().catch(() => {}); // iPhone го пуска заспал
        meter = sound.createAnalyser();
        meter.fftSize = 1024;
        wave = new Float32Array(meter.fftSize);
        sound.createMediaStreamSource(stream).connect(meter);
      },
      onChunk: ({ blob, offset_ms: at, mime }) => {
        if (mine !== turn) return;
        const p = { blob, at, mime };
        pieces.push(p);
        read(p);
      },
      onError: (e) => { if (mine === turn) { onError(e.user_message); void finish(false); } },
    });
    try {
      await recorder.start();
    } catch (e) {
      quiet();
      if (mine === turn) onError(e.user_message || W.failed);
      return;
    }
    if (mine !== turn) { void recorder.stop(); quiet(); return; }
    set('recording');
    timer = setInterval(tick, STEP_MS);
    yes.focus({ preventScroll: true });
  }

  async function finish(now = false) {
    if (state !== 'recording') return;
    sends = now;
    quiet();
    set('writing');
    const mine = turn;
    await recorder.stop();
    if (mine === turn) await write();
  }

  async function write() {
    const mine = turn;
    set('writing');
    for (const p of pieces) if (p.failed) read(p);
    pieces.sort((a, b) => a.at - b.at);
    const texts = await Promise.all(pieces.map((p) => p.text));
    if (mine !== turn) return;
    if (pieces.some((p) => p.failed)) { set('failed'); return; }
    const text = texts.map((t) => t.trim()).filter(Boolean).join(' ');
    pieces = [];
    set('off');
    if (text) onText(text, { send: sends });
    else onError(W.nothing);
  }

  function cancel() {
    turn += 1;
    quiet();
    void recorder?.stop();
    pieces = [];
    if (state !== 'off') set('off');
  }
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancel(); }
  });
  el.dataset.s = 'off';
  return { el, start, finish, cancel, get on() { return state !== 'off'; } };
}
