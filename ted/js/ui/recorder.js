// Records sound as a row of complete files: MediaRecorder is started anew for each piece, so the server can read every piece alone.
import { T } from '../texts/common.js';

const W = T.common.voice;
const TYPES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/ogg', 'audio/mp4'];

export const canRecord = () => typeof globalThis.MediaRecorder !== 'undefined' && Boolean(globalThis.navigator?.mediaDevices?.getUserMedia);
export const canShareAudio = () => canRecord() && typeof navigator.mediaDevices.getDisplayMedia === 'function';

const say = (e) => {
  if (e?.user_message) return e;
  const text = { NotAllowedError: W.denied, SecurityError: W.denied, NotFoundError: W.noMic, NotReadableError: W.noMic }[e?.name] || W.failed;
  return Object.assign(new Error(e?.message || 'recording failed'), { user_message: text });
};

/**
 * @param {{source?:'mic'|'mic_system', chunkMs?:number, onChunk:(c:{blob:Blob, offset_ms:number, duration_ms:number, mime:string})=>void|Promise<void>,
 *   onStream?:(s:MediaStream)=>void, onState?:(s:'recording'|'paused'|'stopped')=>void, onError?:(e:Error & {user_message:string})=>void}} o
 *   'mic_system' also asks for the sound of a window or the screen; the picture is never recorded.
 * @returns {{start:()=>Promise<void>, pause:()=>void, resume:()=>void, stop:()=>Promise<void>, readonly state:string, readonly elapsed_ms:number}}
 *   start rejects with user_message when access is refused; stop resolves after the last piece was handed to onChunk.
 */
export function createRecorder({ source = 'mic', chunkMs = 15_000, onChunk, onState, onError, onStream }) {
  let state = 'stopped';
  let streams = [];
  let context = null;
  let input = null;
  let recorder = null;
  let timer = null;
  let kept = 0; // recorded time of finished pieces
  let since = 0;
  const waiting = new Set();
  const setState = (s) => {
    state = s;
    onState?.(s);
  };
  const release = () => {
    clearTimeout(timer);
    for (const s of streams) for (const t of s.getTracks()) t.stop();
    streams = [];
    input = null;
    context?.close().catch(() => {});
    context = null;
  };

  /** Starts a piece; the piece before it is stopped only after the new one runs, so no word falls between them. */
  function piece() {
    const before = recorder;
    const mime = TYPES.find((t) => MediaRecorder.isTypeSupported(t));
    const r = new MediaRecorder(input, mime ? { mimeType: mime, audioBitsPerSecond: 48_000 } : {});
    const began = Date.now();
    if (before) kept += began - since;
    const offset = kept;
    since = began;
    const parts = [];
    r.ondataavailable = (e) => { if (e.data?.size) parts.push(e.data); };
    const done = new Promise((resolve) => {
      r.onstop = async () => {
        const type = (r.mimeType || mime || 'audio/webm').split(';')[0];
        try {
          if (parts.length) await onChunk({ blob: new Blob(parts, { type }), offset_ms: offset, duration_ms: Date.now() - began, mime: type });
        } catch (e) {
          onError?.(say(e));
        }
        resolve();
      };
    });
    waiting.add(done);
    done.then(() => waiting.delete(done));
    r.onerror = (e) => {
      onError?.(say(e.error));
      void stop();
    };
    r.start();
    recorder = r;
    if (before && before.state !== 'inactive') before.stop();
    clearTimeout(timer);
    timer = setTimeout(piece, chunkMs);
  }

  async function open() {
    const mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    streams = [mic];
    if (source !== 'mic_system') return mic;
    // browsers give the sound only together with a picture; the picture track stays unused and is stopped with the rest
    const screen = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
    streams.push(screen);
    if (!screen.getAudioTracks().length) throw Object.assign(new Error('no shared sound'), { user_message: W.noAudioShared });
    context = new AudioContext();
    const mix = context.createMediaStreamDestination();
    context.createMediaStreamSource(mic).connect(mix);
    context.createMediaStreamSource(new MediaStream(screen.getAudioTracks())).connect(mix);
    return mix.stream;
  }

  async function stop() {
    if (state === 'stopped') return;
    if (state === 'recording') kept += Date.now() - since;
    clearTimeout(timer);
    if (recorder && recorder.state !== 'inactive') recorder.stop();
    recorder = null;
    setState('stopped');
    await Promise.all([...waiting]);
    release();
  }

  return {
    get state() { return state; },
    get elapsed_ms() { return kept + (state === 'recording' ? Date.now() - since : 0); },
    async start() {
      if (state !== 'stopped') return;
      if (!canRecord() || (source === 'mic_system' && !canShareAudio())) throw Object.assign(new Error('no recording in this browser'), { user_message: W.unsupported });
      try {
        input = await open();
        onStream?.(input);
        kept = 0;
        recorder = null;
        // unplugged microphone, or "stop sharing" pressed in the browser
        for (const s of streams) for (const t of s.getAudioTracks()) t.addEventListener('ended', () => { if (state !== 'stopped') { onError?.(say(null)); void stop(); } });
        piece();
      } catch (e) {
        release();
        throw say(e);
      }
      setState('recording');
    },
    pause() {
      if (state !== 'recording') return;
      kept += Date.now() - since;
      clearTimeout(timer);
      if (recorder && recorder.state !== 'inactive') recorder.stop();
      recorder = null;
      setState('paused');
    },
    resume() {
      if (state !== 'paused') return;
      piece();
      setState('recording');
    },
    stop,
  };
}
