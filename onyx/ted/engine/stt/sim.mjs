// The offline twin of speech to text. It hears nothing and says so.
import { durationMs } from './base.mjs';

/** Returns opts.sim_text (the UI's dev mode sends it in `X-Kapka-Sim-Text`), else "(симулация: звук 12 сек)". @returns {import('./base.mjs').SttAdapter} */
export function createSimStt() {
  return Object.freeze({
    status: () => ({
      status: 'симулация', name: 'Реч в текст', kind: 'stt', env: ['STT_URL', 'STT_API_KEY'],
      detail: 'Звукът не се разпознава наистина. Задай STT_URL и STT_API_KEY.',
    }),
    async transcribeChunk(audio, mime, opts = {}) {
      const ms = durationMs(audio, mime);
      const text = (opts.sim_text ?? '').trim() || `(симулация: звук ${Math.round(ms / 1000)} сек)`;
      return { text, segments: [{ t_start_ms: 0, t_end_ms: ms, text }] };
    },
  });
}
