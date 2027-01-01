// Bulgarian dates and relative times for the screens. Words come from texts/common.js, month and weekday names from Intl.
import { T } from '../texts/common.js';

const W = T.common.time;
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const cache = new Map();

/** Intl formatters are slow to build, so each is built once. */
function fmt(options, tz) {
  const key = JSON.stringify([options, tz]);
  if (!cache.has(key)) cache.set(key, new Intl.DateTimeFormat('bg', { ...options, ...(tz ? { timeZone: tz } : {}) }));
  return cache.get(key);
}

const valid = (iso) => {
  const d = iso === null || iso === undefined || iso === '' ? new Date(NaN) : new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
};

/** @returns {string} 'YYYY-MM-DD' in the zone, for grouping lists by day; '' for a missing date */
export function dayKey(iso, tz) {
  const d = valid(iso);
  if (!d) return '';
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', ...(tz ? { timeZone: tz } : {}) }).formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}

const dayDiff = (iso, now, tz) => Math.round((Date.parse(dayKey(iso, tz)) - Date.parse(dayKey(now, tz))) / DAY);

/** @returns {string} '14:05' */
export function clock(iso, tz) {
  const d = valid(iso);
  return d ? fmt({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }, tz).format(d) : '';
}

/** Today, Yesterday, Tomorrow, or a date; the year only when it is not the current one. */
export function dayLabel(iso, { tz, now = new Date() } = {}) {
  const d = valid(iso);
  if (!d) return '';
  const diff = dayDiff(d, now, tz);
  if (diff === 0) return W.today;
  if (diff === -1) return W.yesterday;
  if (diff === 1) return W.tomorrow;
  const sameYear = dayKey(d, tz).slice(0, 4) === dayKey(now, tz).slice(0, 4);
  return fmt({ day: 'numeric', month: 'long', ...(sameYear ? {} : { year: 'numeric' }) }, tz).format(d);
}

/** Day and time: for lists and tooltips. */
export function dateTime(iso, opts = {}) {
  return valid(iso) ? W.at(dayLabel(iso, opts), clock(iso, opts.tz)) : '';
}

/** Near times as distance ("5 minutes ago"), the rest as day and time. */
export function relative(iso, { tz, now = new Date() } = {}) {
  const d = valid(iso);
  if (!d) return '';
  const ms = d.getTime() - new Date(now).getTime();
  const abs = Math.abs(ms);
  if (abs < 45_000) return W.now;
  const minutes = Math.max(1, Math.round(abs / MIN));
  if (minutes < 60) return ms < 0 ? W.agoMin(minutes) : W.inMin(minutes);
  if (abs < 6 * HOUR) {
    const hours = Math.round(abs / HOUR);
    return ms < 0 ? W.agoHour(hours) : W.inHour(hours);
  }
  return dateTime(d, { tz, now });
}

/** How long something took. */
export function duration(ms) {
  if (!Number.isFinite(ms) || ms < 0) return '';
  if (ms < 1000) return `${Math.round(ms)} ${W.ms}`;
  const sec = Math.round(ms / 1000);
  if (sec < 60) return `${sec} ${W.sec}`;
  const min = Math.floor(sec / 60);
  if (min < 60) return sec % 60 ? `${min} ${W.min} ${sec % 60} ${W.sec}` : `${min} ${W.min}`;
  return min % 60 ? `${Math.floor(min / 60)} ${W.hour} ${min % 60} ${W.min}` : `${Math.floor(min / 60)} ${W.hour}`;
}

/** Running timer of a call or a meeting: '04:07', '1:02:09'. */
export function timer(ms) {
  const s = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
  const two = (n) => String(n).padStart(2, '0');
  const h = Math.floor(s / 3600);
  return `${h ? `${h}:` : ''}${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`;
}
