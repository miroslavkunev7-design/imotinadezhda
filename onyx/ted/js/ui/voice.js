// Browser speech: dictation (SpeechRecognition) and reading aloud (speechSynthesis). Both say when the browser cannot do it.
import { T } from '../texts/common.js';
import { now } from '../caps.js';

const W = T.common.voice;
const Recognition = () => globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition || null;

export const canDictate = () => Boolean(now('dictation') || Recognition());
/** Чете Onyx 7.3; без него говори браузърът. */
export const canSpeak = () => Boolean(now('tts')) || browserSpeaks();
const browserSpeaks = () => typeof globalThis.speechSynthesis !== 'undefined' && typeof globalThis.SpeechSynthesisUtterance !== 'undefined';

/**
 * @param {{lang?:string, continuous?:boolean, onInterim?:(text:string)=>void, onFinal:(text:string)=>void,
 *   onState?:(on:boolean)=>void, onError?:(user_message:string)=>void}} o
 *   continuous: keeps listening until stop() (a voice call); browsers end by themselves after silence, so it starts again.
 * @returns {{start:()=>boolean, stop:()=>void, readonly on:boolean}} start() is false when the browser has no dictation
 */
export function createDictation({ lang = 'bg-BG', continuous = false, onInterim, onFinal, onState, onError }) {
  if (now('dictation')) return onyxDictation({ continuous, onInterim, onFinal, onState, onError });
  let rec = null;
  let wanted = false;
  let quick = 0;
  const off = () => {
    wanted = false;
    rec = null;
    onState?.(false);
  };
  function open() {
    const R = Recognition();
    const r = new R();
    const began = Date.now();
    rec = r;
    r.lang = lang;
    r.continuous = continuous;
    r.interimResults = true;
    r.onresult = (e) => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i += 1) {
        const text = e.results[i][0].transcript;
        if (!e.results[i].isFinal) interim += text;
        else if (text.trim()) onFinal(text.trim());
      }
      onInterim?.(interim.trim());
    };
    r.onerror = (e) => {
      if (e.error === 'no-speech' || e.error === 'aborted') return;
      wanted = false;
      onError?.({ 'not-allowed': W.denied, 'service-not-allowed': W.denied, 'audio-capture': W.noMic, network: W.network }[e.error] || W.failed);
    };
    r.onend = () => {
      if (rec !== r) return;
      quick = Date.now() - began < 500 ? quick + 1 : 0;
      if (!wanted || !continuous || quick > 3) return off();
      setTimeout(() => {
        if (!wanted || rec !== r) return;
        try {
          open();
        } catch {
          off();
        }
      }, 150);
    };
    r.start();
  }
  return {
    get on() { return wanted; },
    start() {
      if (!canDictate()) {
        onError?.(W.unsupported);
        return false;
      }
      if (wanted) return true;
      wanted = true;
      quick = 0;
      try {
        open();
      } catch {
        off();
        onError?.(W.failed);
        return false;
      }
      onState?.(true);
      return true;
    },
    stop() {
      if (!wanted) return;
      const r = rec;
      wanted = false;
      r?.stop();
    },
  };
}

/** The same shape, with the ears of Onyx 7.3. */
function onyxDictation({ continuous, onInterim, onFinal, onState, onError }) {
  const d = now('dictation');
  let wanted = false;
  let offs = [];
  const end = () => {
    if (!wanted) return;
    wanted = false;
    offs.forEach((off) => typeof off === 'function' && off());
    offs = [];
    onInterim?.('');
    onState?.(false);
  };
  const begin = () => d.start().catch((e) => {
    if (!wanted) return;
    if (e?.code !== 'dismissed') onError?.(e?.code === 'not_granted' ? W.denied : W.failed);
    end();
  });
  return {
    get on() { return wanted; },
    start() {
      if (wanted) return true;
      wanted = true;
      let heard = false;
      offs = [
        d.onPartial(({ text }) => onInterim?.(text)),
        d.onFinal(({ text }) => { if (text.trim()) onFinal(text.trim()); }),
        d.onState(({ state, reason }) => {
          if (state === 'listening') heard = true;
          else if (state === 'idle' && heard) {
            heard = false;
            // тишина в гласов разговор: слуша се пак; спряно от човека си остава спряно
            if (continuous && wanted && !['stopped', 'viewer_stopped', 'hidden'].includes(reason)) begin();
            else end();
          }
        }),
      ];
      begin();
      onState?.(true);
      return true;
    },
    stop() {
      if (!wanted) return;
      Promise.resolve(d.stop()).catch(() => {}).finally(end);
    },
  };
}

/** Markdown marks and addresses are not for the ear. */
export function speakable(text) {
  return String(text ?? '')
    .replace(/```[\s\S]*?(```|$)/g, ' ')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/^\s*(?:#{1,6}|>|[-*+•])\s+/gm, '')
    .replace(/[*_~`|]+/g, '')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

/** Long texts are read in sentences: browsers cut one long utterance after about 15 seconds. */
function pieces(text) {
  const out = [];
  for (const s of text.match(/[^.!?…\n]+[.!?…]*\n*/g) || []) {
    const last = out.length - 1;
    if (last >= 0 && (out[last] + s).length < 180) out[last] += s;
    else out.push(s);
  }
  return out.map((s) => s.trim()).filter(Boolean);
}

/**
 * @param {{lang?:string, rate?:number, onState?:(speaking:boolean)=>void}} [o]
 * @returns {{speak:(text:string)=>Promise<boolean>, stop:()=>void, readonly speaking:boolean}} speak resolves true when read to the end
 */
export function createSpeaker({ lang = 'bg-BG', rate = 1, onState } = {}) {
  let turn = 0;
  let speaking = false;
  const set = (on) => {
    if (speaking !== on) onState?.(on);
    speaking = on;
  };
  const one = (text) => (now('tts') ? now('tts').speak(text, rate === 1 ? {} : { rate: Math.min(1.5, Math.max(0.7, rate)) }).then(() => true, () => false) : new Promise((resolve) => {
    const u = new SpeechSynthesisUtterance(text);
    const voice = speechSynthesis.getVoices().find((v) => v.lang.replace('_', '-').toLowerCase().startsWith(lang.slice(0, 2).toLowerCase()));
    u.lang = lang;
    u.rate = rate;
    if (voice) u.voice = voice;
    u.onend = () => resolve(true);
    u.onerror = () => resolve(false);
    speechSynthesis.speak(u);
  }));
  return {
    get speaking() { return speaking; },
    async speak(text) {
      if (!canSpeak()) return false;
      const mine = ++turn;
      if (!now('tts')) speechSynthesis.cancel();
      set(true);
      let ok = true;
      for (const part of pieces(speakable(text))) {
        ok = await one(part);
        if (!ok || mine !== turn) break;
      }
      if (mine !== turn) return false;
      set(false);
      return ok;
    },
    stop() {
      turn += 1;
      if (now('tts')) now('tts').stop();
      else if (canSpeak()) speechSynthesis.cancel();
      set(false);
    },
  };
}
