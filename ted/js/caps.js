// Какво може страницата тук: гласът и диктовката идват от Onyx 7.3, свалянето от браузъра.
import { canRecord, createOnyxDictation, createOnyxVoice, onyxState, watchOnyx } from './onyx.js';

const made = {};
const paint = (state) => {
  const on = state === 'ready' || (state !== 'unknown' && state !== 'away' && Boolean(made.tts));
  made.tts = on ? made.tts ?? createOnyxVoice() : null;
  made.dictation = on && canRecord() ? made.dictation ?? createOnyxDictation() : null;
};
watchOnyx(paint);
paint(onyxState());
/** What is here now: 'tts' or 'dictation'; null means that the browser does it by itself. */
export const now = (name) => made[name] ?? null;

/** @param {Blob} blob */
export async function saveBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: name, hidden: true });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return true;
}
