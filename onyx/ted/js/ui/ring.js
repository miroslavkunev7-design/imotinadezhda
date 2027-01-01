// Alarms and meeting reminders: the sound of an alarm, and the buttons that stand both on the banner and in the list of notifications.
import { T } from '../texts/common.js';
import { button, h } from './components.js';
import { icon } from './icons.js';

const W = T.common.ring;
const SNOOZE_MS = 10 * 60 * 1000;
export const isAlarm = (n) => n?.ref?.type === 'alarm';
/** Unread and not older than ten minutes: only then is there something to stop or put off. */
export const isRinging = (n) => isAlarm(n) && !n.read_at && Date.now() - Date.parse(n.created_at) <= 10 * 60 * 1000;
export const isMeeting = (n) => n?.ref?.type === 'calendar_event';
export const joinUrl = (n) => (/^https:\/\//i.test(n?.ref?.join_url || '') ? n.ref.join_url : null);

/** Two notes each second until stop(). A browser that allows no sound before a touch begins at the first one. */
export function createBell() {
  let audio = null;
  let timer = null;
  const wake = () => { audio?.resume?.().catch(() => {}); };
  function strike() {
    if (audio.state === 'suspended') return;
    for (const [at, pitch] of [[0, 880], [0.22, 660]]) {
      const tone = audio.createOscillator();
      const loud = audio.createGain();
      const from = audio.currentTime + at;
      tone.frequency.value = pitch;
      loud.gain.setValueAtTime(0.25, from);
      loud.gain.exponentialRampToValueAtTime(0.001, from + 0.2);
      tone.connect(loud).connect(audio.destination);
      tone.start(from);
      tone.stop(from + 0.21);
    }
  }
  return {
    get on() { return timer !== null; },
    start() {
      if (timer !== null) return;
      timer = setInterval(() => { if (audio) strike(); }, 1000);
      timer?.unref?.();
      try {
        audio = new AudioContext();
        globalThis.addEventListener('pointerdown', wake);
        globalThis.addEventListener('keydown', wake);
        wake();
        strike();
      } catch {
        audio = null; // no sound in this browser: the banner still says it
      }
    },
    stop() {
      clearInterval(timer);
      timer = null;
      globalThis.removeEventListener('pointerdown', wake);
      globalThis.removeEventListener('keydown', wake);
      audio?.close().catch(() => {});
      audio = null;
    },
  };
}

/** "Stop" and "later" for an alarm. @param {{n:object, api:object, onDone:(n:object)=>void}} o */
export function alarmButtons({ n, api, onDone }) {
  const over = async () => {
    onDone(n); // the sound stops at once, also without a connection
    await api.notifications.read([n.id]);
  };
  return [
    button({ label: W.stop, icon: 'stop', kind: 'primary', onClick: over }),
    button({ label: W.later, icon: 'clock', onClick: async () => {
      await api.alarms.create({ title: n.title, at: new Date(Date.now() + SNOOZE_MS).toISOString() });
      await over();
    } }),
  ];
}

/** "Join and take notes" opens the question for consent; "only join" is a plain link and records nothing. */
export function meetingButtons({ n, onDone = () => {} }) {
  const url = joinUrl(n);
  return [
    button({ label: url ? W.joinNotes : W.notes, icon: 'mic', kind: 'primary', href: `#/meetings/event/${encodeURIComponent(n.ref.id)}`, onClick: () => onDone(n) }),
    url ? h('a', { class: 'b', href: url, target: '_blank', rel: 'noopener noreferrer', onClick: () => onDone(n) }, icon('out'), W.joinOnly) : null,
  ].filter(Boolean);
}
