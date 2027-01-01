// The one clock, and local time with Intl. Dates never leave this module: only ISO strings do.
import { KapkaError } from './errors.mjs';

const DAY_MS = 86400000;
const WEEKDAYS_BG = ['нд', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];
const MONTHS_BG = ['ян', 'фев', 'март', 'апр', 'май', 'юни', 'юли', 'авг', 'септ', 'окт', 'ноем', 'дек'];

const realClock = () => new Date().toISOString();
let clock = realClock;

/** @returns {string} ISO now; the only clock. Tests replace it with `setClock(() => fixedIso)`. */
export function nowIso() {
  return clock();
}

/** @param {() => string} [fn] without an argument the real clock comes back */
export function setClock(fn) {
  clock = fn ?? realClock;
}

/** @param {string} iso @returns {number} */
function toMs(iso) {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) throw new KapkaError('bad_request', `not a time: ${String(iso)}`);
  return ms;
}

/** @param {string} iso @param {number} ms @returns {string} */
export function addMs(iso, ms) {
  const date = new Date(toMs(iso) + ms);
  if (Number.isNaN(date.getTime())) throw new KapkaError('bad_request', 'time out of range');
  return date.toISOString();
}

/** @type {Map<string, Intl.DateTimeFormat>} */
const formatters = new Map();

/** @param {string} tz */
function formatterFor(tz) {
  let f = formatters.get(tz);
  if (!f) {
    // undefined would silently mean "the zone of this machine"
    if (typeof tz !== 'string' || !tz) throw new KapkaError('bad_request', 'time zone is missing');
    try {
      f = new Intl.DateTimeFormat('en-US', {
        timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
      });
    } catch (cause) {
      throw new KapkaError('bad_request', `unknown time zone: ${tz}`, { userMessage: 'Не познавам тази часова зона.', cause });
    }
    formatters.set(tz, f);
  }
  return f;
}

/** The wall clock of `tz` at `ms`, written as if it were UTC. */
function wallMs(ms, tz) {
  const p = {};
  for (const { type, value } of formatterFor(tz).formatToParts(ms)) p[type] = Number(value);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
}

/** Minutes to add to UTC, in ms. */
function offsetMs(ms, tz) {
  return wallMs(ms, tz) - Math.floor(ms / 1000) * 1000;
}

/**
 * @param {string} iso @param {string} tz
 * @returns {{date:string, time:string, weekday:number}} 'YYYY-MM-DD', 'HH:mm', weekday 0 = Sunday … 6 = Saturday (as Date.getUTCDay)
 */
export function localParts(iso, tz) {
  const wall = new Date(wallMs(toMs(iso), tz));
  const text = wall.toISOString();
  return { date: text.slice(0, 10), time: text.slice(11, 16), weekday: wall.getUTCDay() };
}

/**
 * A time inside the spring gap moves forward by the length of the gap (03:30 → 04:30), as RFC 5545 says.
 * A time that happens twice in autumn is the first one.
 * @param {string} localYmdHm 'YYYY-MM-DDTHH:mm' @param {string} tz @returns {string} ISO UTC
 */
export function fromLocal(localYmdHm, tz) {
  const wall = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(localYmdHm) ? Date.parse(`${localYmdHm}:00.000Z`) : NaN;
  // Date.parse accepts 30 February in some engines; the round trip does not
  if (Number.isNaN(wall) || new Date(wall).toISOString().slice(0, 16) !== localYmdHm) {
    throw new KapkaError('bad_request', `not a local time YYYY-MM-DDTHH:mm: ${String(localYmdHm)}`);
  }
  const before = wall - offsetMs(wall - DAY_MS, tz);
  const after = wall - offsetMs(wall + DAY_MS, tz);
  const real = [before, after].filter((ms) => wallMs(ms, tz) === wall);
  return new Date(real.length ? Math.min(...real) : before).toISOString();
}

/**
 * The year is added only when the date is more than half a year away and in another year.
 * @param {string} iso @param {string} tz @returns {string} 'вчера 18:00', 'днес 14:30', 'утре 09:00', 'ср 7 ян 10:00'
 */
export function formatBg(iso, tz) {
  const { date, time, weekday } = localParts(iso, tz);
  const today = localParts(nowIso(), tz).date;
  const days = Math.round((Date.parse(date) - Date.parse(today)) / DAY_MS);
  if (days === 0) return `днес ${time}`;
  if (days === 1) return `утре ${time}`;
  if (days === -1) return `вчера ${time}`;
  const [year, month, day] = date.split('-');
  const withYear = Math.abs(days) > 183 && year !== today.slice(0, 4) ? ` ${year}` : '';
  return `${WEEKDAYS_BG[weekday]} ${Number(day)} ${MONTHS_BG[Number(month) - 1]}${withYear} ${time}`;
}
