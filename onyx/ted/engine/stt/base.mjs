// What every speech-to-text adapter shares: the shape, the accepted kinds of sound and the length of a piece.

/**
 * @typedef {Object} SttAdapter
 * @property {() => import('../types.mjs').AdapterStatus} status
 * @property {(audio:Uint8Array, mime:string, opts:{language:'bg', prompt?:string, sim_text?:string}) => Promise<{text:string, segments:Array<{t_start_ms:number, t_end_ms:number, text:string}>}>} transcribeChunk   times count from the start of this piece
 */

/** Kind of sound → file ending. @type {Readonly<Record<string, string>>} */
export const AUDIO_TYPES = Object.freeze({
  'audio/webm': 'webm', 'video/webm': 'webm', 'audio/ogg': 'ogg', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/wave': 'wav',
  'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/m4a': 'm4a', 'audio/mpeg': 'mp3', 'audio/mp3': 'mp3',
});

/** @param {unknown} mime @returns {string} without ';codecs=…', lowercase */
export const baseMime = (mime) => String(mime ?? '').split(';')[0].trim().toLowerCase();

/** The recorder asks for 48 kbit/s. */
const COMPRESSED_BYTES_PER_SECOND = 6000;

/** Exact for WAV, a guess from the size for the rest. @param {Uint8Array} audio @param {string} mime @returns {number} ms, at least 1000 */
export function durationMs(audio, mime) {
  let perSecond = COMPRESSED_BYTES_PER_SECOND;
  let size = audio.length;
  if (AUDIO_TYPES[baseMime(mime)] === 'wav' && size > 44) {
    perSecond = new DataView(audio.buffer, audio.byteOffset, audio.byteLength).getUint32(28, true) || perSecond;
    size -= 44;
  }
  return Math.max(1000, Math.round((size / perSecond) * 1000));
}
