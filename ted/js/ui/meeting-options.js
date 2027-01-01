// The choices about meetings that stand both on the meetings screen and in the settings.
import { T } from '../texts/work.js';
import { select, toggle } from './components.js';

const W = T.work.meetings;
const MINUTES = [1, 5, 10, 15, 30, 60];

/** @param {{features:object, save:(patch:object)=>Promise<any>}} o @returns {HTMLElement[]} */
export function meetingOptions({ features, save }) {
  const now = features.meeting_reminder_minutes ?? 10;
  return [
    select({
      label: W.reminders, value: features.meeting_reminders === false ? 'off' : String(now),
      options: [{ value: 'off', label: W.remindersOff }, ...[...new Set([...MINUTES, now])].sort((a, b) => a - b).map((n) => ({ value: String(n), label: W.minutesBefore(n) }))],
      onChange: (v) => save(v === 'off' ? { meeting_reminders: false } : { meeting_reminders: true, meeting_reminder_minutes: Number(v) }),
    }),
    toggle({ label: W.autostart, hint: W.autostartHint, checked: features.meeting_autostart === true, onChange: (on) => save({ meeting_autostart: on }) }),
  ];
}
