// Speech to text through any service with the common /v1/audio/transcriptions form.
import { KapkaError } from '../errors.mjs';
import { AUDIO_TYPES, baseMime, durationMs } from './base.mjs';

const TIMEOUT_MS = 60000;
const PATH = '/audio/transcriptions';

/** Accepts the full address, `…/v1`, or only the host. */
function endpoint(raw) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    url = null;
  }
  if (!url || !['http:', 'https:'].includes(url.protocol)) {
    throw new KapkaError('needs_key', 'STT_URL is not an http(s) address', { userMessage: 'Адресът STT_URL не е правилен.' });
  }
  const path = url.pathname.replace(/\/+$/, '');
  if (path === '') url.pathname = `/v1${PATH}`;
  else if (path.endsWith('/v1')) url.pathname = path + PATH;
  return url.href;
}

/** The answer never goes into the error: it could repeat the key or the words said. */
function failure(status) {
  if (status === 401 || status === 403) {
    return new KapkaError('needs_key', `speech service refused the key (${status})`, { userMessage: 'Услугата за реч не приема ключа STT_API_KEY.' });
  }
  if (status === 429) return new KapkaError('rate_limited', 'speech service: too many requests', { details: { retryable: true } });
  if (status === 413) return new KapkaError('payload_too_large', 'speech service: the piece is too large');
  return new KapkaError('upstream', `speech service answered ${status}`, {
    userMessage: 'Услугата за реч върна грешка. Опитай пак след малко.', details: { retryable: status >= 500 },
  });
}

/**
 * Sends the audio, the language and the prompt (and the model name when one is set), nothing else.
 * @param {{url?:string, apiKey?:string, model?:string, fetch?:typeof fetch}} opts @returns {import('./base.mjs').SttAdapter}
 */
export function createHttpStt({ url, apiKey, model, fetch: doFetch = globalThis.fetch } = {}) {
  const env = ['STT_URL', 'STT_API_KEY'];
  const ready = Boolean(url && apiKey);
  return Object.freeze({
    status: () => ({ status: ready ? 'работи' : 'нужен е ключ', name: 'Реч в текст', kind: 'stt', env }),
    async transcribeChunk(audio, mime, opts = {}) {
      if (!ready) throw new KapkaError('needs_key', 'STT_URL and STT_API_KEY are not set', { userMessage: 'За разпознаване на реч са нужни STT_URL и STT_API_KEY.' });
      const address = endpoint(url);
      const type = baseMime(mime);
      const form = new FormData();
      form.set('file', new Blob([audio], { type }), `audio.${AUDIO_TYPES[type] ?? 'webm'}`);
      form.set('language', opts.language ?? 'bg');
      if (opts.prompt) form.set('prompt', opts.prompt);
      if (model) form.set('model', model);
      let data;
      try {
        // a redirect could carry the recording to another host
        const res = await doFetch(address, {
          method: 'POST', headers: { authorization: `Bearer ${apiKey}`, accept: 'application/json' }, body: form, redirect: 'error', signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        if (!res.ok) {
          await res.body?.cancel().catch(() => {});
          throw failure(res.status);
        }
        data = await res.json();
      } catch (e) {
        if (e instanceof KapkaError) throw e;
        const late = e?.name === 'TimeoutError' || e?.name === 'AbortError';
        throw new KapkaError(late ? 'timeout' : 'upstream', late ? 'speech service did not answer in time' : 'speech service cannot be reached', {
          userMessage: 'Няма връзка с услугата за реч. Опитай пак след малко.', details: { retryable: true },
        });
      }
      if (typeof data?.text !== 'string' && !Array.isArray(data?.segments)) throw new KapkaError('upstream', 'speech service: unknown answer');
      return read(data, durationMs(audio, type));
    },
  });
}

function read(data, length) {
  const ms = (seconds) => Math.max(0, Math.round(Number(seconds) * 1000));
  const segments = (Array.isArray(data.segments) ? data.segments : [])
    .filter((s) => typeof s?.text === 'string' && s.text.trim() && Number.isFinite(Number(s.start)) && Number.isFinite(Number(s.end)))
    .map((s) => ({ t_start_ms: ms(s.start), t_end_ms: Math.max(ms(s.start), ms(s.end)), text: s.text.trim() }));
  const text = (typeof data.text === 'string' ? data.text : segments.map((s) => s.text).join(' ')).trim();
  if (!segments.length && text) segments.push({ t_start_ms: 0, t_end_ms: length, text });
  return { text, segments };
}
