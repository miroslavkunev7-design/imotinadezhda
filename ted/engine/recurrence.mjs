// When something repeats: an RFC 5545 RRULE subset in local time, plain Bulgarian phrases, and the sentence the owner reads.
import { KapkaError } from './errors.mjs';
import { addMs, fromLocal, localParts } from './time.mjs';

/** @typedef {import('./types.mjs').Schedule} Schedule */
/** @typedef {{rrule:string, dtstart:string, timezone:string}} TimeTrigger */
/** `day` 0 = Sunday … 6 = Saturday; `n` = which one of the month (−1 = last) or null.
 * @typedef {{freq:string, interval:number, byday:Array<{day:number, n:number|null}>|null, bymonthday:number[]|null, byhour:number[]|null, byminute:number[]|null,
 *   bysetpos:number|null, count:number|null, until:{kind:'utc'|'local'|'date', value:string}|null}} Rule */

const MINUTE = 60000;
const HOUR = 3600000;
const DAY = 86400000;
/** A rule with no hit in this many years never has one. */
const HORIZON = 50 * 366 * DAY;
const MAX_STEPS = 20000;
const CODES = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
const WORKDAYS = [1, 2, 3, 4, 5];

// ---------- The shape of a trigger (used by scheduler and by proposals) ----------

const text = (maxLength) => ({ type: 'string', minLength: 1, maxLength });
const closed = (required, properties) => ({ type: 'object', additionalProperties: false, required, properties });

const EVENT_SOURCE_SCHEMA = closed(['source'], {
  source: { enum: ['email', 'channel', 'app', 'watch'] },
  channel_id: text(100),
  connection_id: text(100),
  event: text(100),
  filter: closed([], { from: text(300), contains: text(300), channel: text(300) }),
  url: { type: 'string', format: 'uri', maxLength: 2000, pattern: '^[hH][tT][tT][pP][sS]?://' },
  check_every_minutes: { type: 'integer', minimum: 15, maximum: 43200 },
});

/** Time and event can never be in one trigger: every form is closed. */
export const TRIGGER_SCHEMA = Object.freeze({
  oneOf: [
    closed(['kind', 'rrule'], { kind: { const: 'time' }, rrule: text(500), dtstart: text(16), timezone: text(100) }),
    closed(['kind', 'at'], { kind: { const: 'once' }, at: { type: 'string', format: 'date-time' }, timezone: text(100) }),
    closed(['kind', 'any'], { kind: { const: 'event' }, any: { type: 'array', minItems: 1, maxItems: 5, items: EVENT_SOURCE_SCHEMA } }),
    closed(['kind', 'text'], { kind: { const: 'phrase' }, text: text(300) }),
  ],
});

// ---------- RRULE ----------

const FREQS = ['MINUTELY', 'HOURLY', 'DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'];
const KEYS = new Set(['FREQ', 'INTERVAL', 'BYDAY', 'BYMONTHDAY', 'BYHOUR', 'BYMINUTE', 'BYSETPOS', 'COUNT', 'UNTIL']);

class RuleError extends Error {}
const refuse = (sentence) => { throw new RuleError(sentence); };

function numbers(name, value, min, max) {
  const list = value.split(',').map((part) => {
    const n = /^[+-]?\d{1,4}$/.test(part) ? Number(part) : NaN;
    if (!(n >= min && n <= max) || (min < 0 && n === 0)) refuse(`${name}: недопустима стойност „${part}“.`);
    return n;
  });
  return [...new Set(list)].sort((a, b) => a - b);
}

function weekdays(value) {
  return value.split(',').map((part) => {
    const m = /^([+-]?\d{1,2})?(SU|MO|TU|WE|TH|FR|SA)$/.exec(part);
    const n = m?.[1] === undefined ? null : Number(m[1]);
    if (!m || n === 0 || Math.abs(n ?? 1) > 5) refuse(`BYDAY: недопустима стойност „${part}“.`);
    return { day: CODES.indexOf(m[2]), n };
  });
}

function readUntil(value) {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/.exec(value);
  const iso = m && `${m[1]}-${m[2]}-${m[3]}T${m[4] ?? '23'}:${m[5] ?? '59'}`;
  if (!m || Number.isNaN(Date.parse(`${iso}:00Z`)) || new Date(`${iso}:00Z`).toISOString().slice(0, 16) !== iso || Number(m[6] ?? 0) > 59) {
    refuse(`UNTIL: „${value}“ не е дата.`);
  }
  if (m[7]) return { kind: 'utc', value: `${iso}:${m[6]}.000Z` };
  return { kind: m[4] ? 'local' : 'date', value: iso };
}

/**
 * RFC 5545 subset: FREQ, INTERVAL, BYDAY (with an ordinal only for MONTHLY), BYMONTHDAY (also from the end), BYHOUR, BYMINUTE, COUNT, UNTIL,
 * and BYSETPOS for MONTHLY, without which "on the 30th, or the last day of a shorter month" cannot be written.
 * @param {string} rrule @returns {{ok:true, rule:Rule}|{ok:false, error:string}} the error is a Bulgarian sentence
 */
export function parseRRule(rrule) {
  try {
    return { ok: true, rule: readRule(rrule) };
  } catch (e) {
    if (e instanceof RuleError) return { ok: false, error: e.message };
    throw e;
  }
}

function readRule(rrule) {
  if (typeof rrule !== 'string' || !rrule.trim()) refuse('Правилото за повторение е празно.');
  const given = new Map();
  for (const part of rrule.trim().toUpperCase().replace(/^RRULE:/, '').replace(/;$/, '').split(';')) {
    const at = part.indexOf('=');
    const key = part.slice(0, at);
    if (at < 1 || at === part.length - 1) refuse(`Не разбирам „${part}“.`);
    if (!KEYS.has(key)) refuse(`${key} не се поддържа.`);
    if (given.has(key)) refuse(`${key} е зададено два пъти.`);
    given.set(key, part.slice(at + 1));
  }
  const freq = given.get('FREQ');
  if (!FREQS.includes(freq)) refuse('Липсва FREQ или стойността му не се поддържа.');
  const read = (key, fn) => (given.has(key) ? fn(given.get(key)) : null);
  const one = (key, min, max) => read(key, (v) => {
    const list = numbers(key, v, min, max);
    return list.length === 1 ? list[0] : refuse(`${key} иска едно число.`);
  });
  const rule = {
    freq, interval: one('INTERVAL', 1, 1000) ?? 1,
    byday: read('BYDAY', weekdays), bymonthday: read('BYMONTHDAY', (v) => numbers('BYMONTHDAY', v, -31, 31)),
    byhour: read('BYHOUR', (v) => numbers('BYHOUR', v, 0, 23)), byminute: read('BYMINUTE', (v) => numbers('BYMINUTE', v, 0, 59)),
    bysetpos: one('BYSETPOS', -31, 31), count: one('COUNT', 1, 1000), until: read('UNTIL', readUntil),
  };
  if (rule.count !== null && rule.until !== null) refuse('COUNT и UNTIL не може да са заедно.');
  if (freq !== 'MONTHLY' && rule.byday?.some((d) => d.n !== null)) refuse('Пореден ден от седмицата (например 1MO) може само при FREQ=MONTHLY.');
  if (freq === 'WEEKLY' && rule.bymonthday) refuse('BYMONTHDAY не може при FREQ=WEEKLY.');
  if (rule.bysetpos !== null && freq !== 'MONTHLY') refuse('BYSETPOS може само при FREQ=MONTHLY.');
  if (freq === 'MINUTELY' && rule.interval % 60 === 0 && !rule.byminute) Object.assign(rule, { freq: 'HOURLY', interval: rule.interval / 60 });
  return rule;
}

/** A local wall clock is kept as if it were UTC, so days and months can be counted; only fromLocal turns it into a real moment. */
const wallText = (wall) => new Date(wall).toISOString().slice(0, 16);
const toInstant = (wall, tz) => Date.parse(fromLocal(wallText(wall), tz));

function daysInMonth(year, month) {
  return new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
}

/** Does this day (midnight, wall clock) pass BYDAY and BYMONTHDAY? */
function dayFits(rule, wall) {
  const d = new Date(wall);
  const date = d.getUTCDate();
  const last = daysInMonth(d.getUTCFullYear(), d.getUTCMonth());
  if (rule.bymonthday && !rule.bymonthday.some((n) => (n > 0 ? n === date : last + n + 1 === date))) return false;
  return !rule.byday || rule.byday.some(({ day, n }) => day === d.getUTCDay()
    && (n === null || (n > 0 ? Math.ceil(date / 7) === n : Math.ceil((last - date + 1) / 7) === -n)));
}

/** Days of period number k, oldest first. A month without the asked day gives none (RFC 5545). */
function daysOf(rule, startDay, k) {
  const s = new Date(startDay);
  if (rule.freq === 'DAILY') {
    const day = startDay + k * rule.interval * DAY;
    return dayFits(rule, day) ? [day] : [];
  }
  if (rule.freq === 'WEEKLY') {
    const monday = startDay - ((s.getUTCDay() + 6) % 7) * DAY + k * rule.interval * 7 * DAY;
    const wanted = rule.byday ? rule.byday.map((d) => d.day) : [s.getUTCDay()];
    return [0, 1, 2, 3, 4, 5, 6].filter((i) => wanted.includes((i + 1) % 7)).map((i) => monday + i * DAY);
  }
  const free = !rule.byday && !rule.bymonthday;
  const yearly = rule.freq === 'YEARLY';
  const months = yearly ? (free ? [s.getUTCMonth()] : Array.from({ length: 12 }, (_, i) => i)) : [s.getUTCMonth() + k * rule.interval];
  const year = s.getUTCFullYear() + (yearly ? k * rule.interval : 0);
  const out = [];
  for (const month of months) {
    const first = Date.UTC(year, month, 1);
    const f = new Date(first);
    for (let i = 0; i < daysInMonth(f.getUTCFullYear(), f.getUTCMonth()); i++) {
      const day = first + i * DAY;
      if (free ? i + 1 === s.getUTCDate() : dayFits(rule, day)) out.push(day);
    }
  }
  return out;
}

/** The number of the period that holds `wall`, one lower for safety. */
function periodBefore(rule, startDay, wall) {
  const s = new Date(startDay);
  const w = new Date(wall);
  const months = (w.getUTCFullYear() - s.getUTCFullYear()) * 12 + w.getUTCMonth() - s.getUTCMonth();
  const passed = { DAILY: (wall - startDay) / DAY, WEEKLY: (wall - startDay) / (7 * DAY), MONTHLY: months, YEARLY: months / 12 }[rule.freq];
  return Math.max(0, Math.floor(passed / rule.interval) - 1);
}

/** Moments of a rule with whole days, from period `k` on. */
function* byDays(rule, start, tz, from) {
  const startWall = Date.parse(`${start.text}:00Z`);
  const startDay = startWall - (startWall % DAY);
  const hours = rule.byhour ?? [Number(start.text.slice(11, 13))];
  const minutes = rule.byminute ?? [Number(start.text.slice(14, 16))];
  const local = localParts(new Date(from).toISOString(), tz);
  for (let k = periodBefore(rule, startDay, Date.parse(local.date)); ; k++) {
    let walls = daysOf(rule, startDay, k).flatMap((day) => hours.flatMap((h) => minutes.map((m) => day + h * HOUR + m * MINUTE)));
    if (rule.bysetpos !== null) walls = walls.slice(...(rule.bysetpos > 0 ? [rule.bysetpos - 1, rule.bysetpos] : [rule.bysetpos, rule.bysetpos + 1 || undefined]));
    // in the spring gap 03:30 becomes 04:30, which may stand after 04:00
    for (const t of walls.map((w) => toInstant(w, tz)).sort((a, b) => a - b)) yield t;
    const passed = { DAILY: 1, WEEKLY: 7, MONTHLY: 28, YEARLY: 365 }[rule.freq] * rule.interval * k * DAY;
    if (startDay + passed > from + HORIZON) return;
  }
}

/** "На всеки 30 минути" and "всеки час" are real elapsed time: the hour that comes twice in autumn has its runs both times. */
function* byElapsed(rule, start, tz, from) {
  const hourly = rule.freq === 'HOURLY';
  const minutes = hourly ? (rule.byminute ?? [Number(start.text.slice(14, 16))]) : null;
  const base = hourly ? start.ms - Number(start.text.slice(14, 16)) * MINUTE : start.ms;
  const step = hourly ? HOUR : rule.interval * MINUTE;
  let t = base + Math.max(0, Math.floor((from - base) / step)) * step;
  for (let i = 0; i < MAX_STEPS; i++) {
    const { date, time } = localParts(new Date(t).toISOString(), tz);
    let next = t + step;
    if (!dayFits(rule, Date.parse(date))) next = base + Math.ceil((toInstant(Date.parse(date) + DAY, tz) - base) / step) * step;
    else if (rule.byhour && !rule.byhour.includes(Number(time.slice(0, 2)))) next = base + Math.ceil((t + (60 - Number(time.slice(3))) * MINUTE - base) / step) * step;
    else if (hourly) for (const m of minutes) yield t + m * MINUTE;
    else if (!rule.byminute || rule.byminute.includes(Number(time.slice(3)))) yield t;
    t = Math.max(next, t + step);
  }
}

/** "На всеки 2 часа" keeps to the clock (10:00, 12:00 …), so BYHOUR still fits after the clock changes. */
function* byClockHours(rule, start, tz, from) {
  const startWall = Date.parse(`${start.text}:00Z`);
  const base = startWall - (startWall % HOUR);
  const minutes = rule.byminute ?? [Number(start.text.slice(14, 16))];
  const step = rule.interval * HOUR;
  const wall = Date.parse(`${localParts(new Date(from).toISOString(), tz).date}T00:00Z`);
  let k = Math.max(0, Math.floor((wall - base) / step) - 1);
  for (let i = 0; i < MAX_STEPS; i++, k++) {
    const w = base + k * step;
    const inDay = w % DAY;
    if (!dayFits(rule, w - inDay) || (rule.byhour && !rule.byhour.includes(inDay / HOUR))) continue;
    for (const m of minutes) yield toInstant(w + m * MINUTE, tz);
  }
}

/** Every moment ≥ `from` (and ≥ dtstart), in order, without repeats. @returns {Generator<number>} */
function* moments(trigger, from) {
  const parsed = parseRRule(trigger?.rrule);
  if (!parsed.ok) throw new KapkaError('bad_request', `bad rrule: ${String(trigger?.rrule)}`, { userMessage: parsed.error, details: { rrule: parsed.error } });
  const { rule } = parsed;
  const tz = trigger.timezone;
  const start = { text: trigger.dtstart, ms: Date.parse(fromLocal(trigger.dtstart, tz)) };
  const until = rule.until === null ? Infinity : Date.parse(rule.until.kind === 'utc' ? rule.until.value : fromLocal(rule.until.value, tz));
  const walk = rule.freq === 'MINUTELY' || (rule.freq === 'HOURLY' && rule.interval === 1) ? byElapsed : rule.freq === 'HOURLY' ? byClockHours : byDays;
  let last = -Infinity;
  let seen = 0;
  // COUNT counts from the beginning, whatever is asked
  for (const t of walk(rule, start, tz, rule.count === null ? Math.max(from, start.ms) : start.ms)) {
    if (t < start.ms || t <= last) continue;
    if (t > until || (rule.count !== null && seen >= rule.count)) return;
    last = t;
    seen++;
    if (t >= from) yield t;
  }
}

function msOf(iso) {
  const ms = Date.parse(iso);
  if (typeof iso !== 'string' || Number.isNaN(ms)) throw new KapkaError('bad_request', `not a time: ${String(iso)}`);
  return ms;
}

/**
 * Local time is kept when the clock changes: 09:00 stays 09:00. A time in the spring gap moves one hour forward that day; a doubled one fires once, the first time.
 * @param {TimeTrigger} trigger @param {string} afterIso @returns {string|null} next occurrence strictly after `afterIso`; null when exhausted
 */
export function nextOccurrence(trigger, afterIso) {
  for (const t of moments(trigger, msOf(afterIso) + 1)) return new Date(t).toISOString();
  return null;
}

/**
 * @param {TimeTrigger} trigger @param {string} fromIso inclusive @param {string} toIso inclusive @param {number} [max] default 1000
 * @returns {string[]}
 */
export function occurrencesBetween(trigger, fromIso, toIso, max = 1000) {
  const to = msOf(toIso);
  const out = [];
  if (max < 1) return out;
  for (const t of moments(trigger, msOf(fromIso))) {
    if (t > to) break;
    out.push(new Date(t).toISOString());
    if (out.length >= max) break;
  }
  return out;
}

// ---------- Bulgarian phrases ----------

const w = (source) => new RegExp(String.raw`(?<![\p{L}\p{N}])(?:${source})(?![\p{L}\p{N}])`, 'iu');
const NUMBER_WORDS = {
  един: 1, една: 1, едно: 1, два: 2, две: 2, три: 3, четири: 4, пет: 5, шест: 6, седем: 7, осем: 8, девет: 9, десет: 10, единайсет: 11, единадесет: 11, дванайсет: 12, дванадесет: 12,
  петнайсет: 15, петнадесет: 15, двайсет: 20, двадесет: 20, трийсет: 30, тридесет: 30, четиресет: 40, четиридесет: 40, петдесет: 50,
};
const NUMBER_WORD = new RegExp(w(Object.keys(NUMBER_WORDS).join('|')).source, 'giu');
const DAY_WORDS = { понеделник: 1, вторник: 2, сряда: 3, четвъртък: 4, петък: 5, събота: 6, неделя: 0 };
const DAY_NAME = `(?:${Object.keys(DAY_WORDS).join('|')})`;
const DAY_LIST = `${DAY_NAME}(?:(?:\\s*,\\s*|\\s+и\\s+)(?:в(?:ъв)?\\s+|всеки\\s+|всяка\\s+)?${DAY_NAME})*`;
const EVERY = 'вс(?:еки|яка|яко|ички)';
const MONTHS = ['януари', 'февруари', 'март', 'април', 'май', 'юни', 'юли', 'август', 'септември', 'октомври', 'ноември', 'декември'];
const MONTH_NAME = `(${MONTHS.join('|')})`;
const YEAR = String.raw`(?:\s+(\d{4}))?(?:\s*(?:година|г\.?))?`;
const ORDINALS = [['първ', 1], ['втор', 2], ['трет', 3], ['четвърт', 4], ['последн', -1], ['последен', -1]];
const ORDINAL = '(първ|втор|трет|четвърт|последн|последен)(?:ият|ия|и|ата|а|ото|о)?';
const CLOCK = String.raw`(\d{1,2})(?:[:.](\d{2}))?(?:\s*(?:часа|час|ч\.?)(?!\p{L}))?(?:\s+(сутринта|следобед|вечерта|през нощта))?`;
const CLOCK_LIST = `${CLOCK}(?:(?:\\s*,\\s*|\\s+и\\s+)(?:в\\s+)?${CLOCK})*`;
const DAY_NUMBER = String.raw`\d{1,2}(?:\s*-?\s*(?:во|ви|ро|ри|то|ти|мо|ми|о))?`;
/** What may be left over without changing the meaning. Anything else means the phrase was not understood. */
const FILLER = new Set(['на', 'в', 'във', 'от', 'и', 'по', 'през', 'точно', 'винаги', 'само', 'месеца', 'г', 'ч']);
const DEFAULT_CLOCK = { утро: 8, следобед: 15, вечер: 20 };

const ordinalOf = (stem) => ORDINALS.find(([s]) => s === stem.toLowerCase())[1];
const daysIn = (s) => [...new Set([...s.matchAll(new RegExp(DAY_NAME, 'giu'))].map((m) => DAY_WORDS[m[0]]))];
const byWeek = (a, b) => ((a + 6) % 7) - ((b + 6) % 7);
const dayList = (days) => [...days].sort(byWeek).map((d) => CODES[d]).join(',');

/** The words that are not read yet. */
function reader(phrase) {
  let rest = phrase;
  return {
    has: (re) => re.test(rest),
    take(re) {
      const m = re.exec(rest);
      if (m) rest = `${rest.slice(0, m.index)} ${rest.slice(m.index + m[0].length)}`.replace(/\s+/g, ' ');
      return m;
    },
    done: () => rest.split(/[\s,]+/).every((word) => !word || FILLER.has(word)),
  };
}

/** @returns {number|null} the hour of the day */
function hourOf(h, marker) {
  if (h > 23 && !(h === 24 && !marker)) return null;
  if (h === 24) return 0;
  if (marker === 'сутринта') return h < 12 ? h : null;
  if (marker === 'следобед') return h < 12 ? (h >= 1 && h <= 7 ? h + 12 : null) : h <= 19 ? h : null;
  if (marker === 'вечерта' || marker === 'вечер') return h === 12 ? 0 : h >= 4 && h < 12 ? h + 12 : h >= 16 ? h : null;
  if (marker === 'през нощта') return h === 12 ? 0 : h >= 9 && h < 12 ? h + 12 : h;
  return h;
}

/** All times of the phrase, or null when one of them is wrong. @returns {{hours:number[], minutes:number[]}|null|undefined} undefined = none said */
function readClock(r, part) {
  const found = [];
  if (r.take(w(`(?:12\\s+)?(?:на|по)\\s+обяд|на\\s+обед|${EVERY}\\s+об(?:яд|ед)`))) found.push([12, 0]);
  if (r.take(w('в\\s+полунощ'))) found.push([0, 0]);
  const spoken = [];
  for (let m; (m = r.take(new RegExp(String.raw`(?<![\p{L}\p{N}])(?:(?:в(?:ъв)?|от)\s+${CLOCK_LIST}|\d{1,2}:\d{2}(?:\s*(?:часа|ч\.?)(?!\p{L}))?|\d{1,2}\s*(?:часа|ч\.?)(?!\p{L}))(?![\p{N}:]|\.\d|\s+до\s)`, 'iu')));) spoken.push(m[0]);
  for (const piece of spoken) {
    const items = [...piece.matchAll(new RegExp(CLOCK, 'giu'))];
    const marker = items.at(-1)[3]; // "в 8 и 9 вечерта"
    for (const m of items) {
      let h = hourOf(Number(m[1]), m[3]?.toLowerCase() ?? marker?.toLowerCase());
      if (h !== null && !m[3] && !marker && part === 'вечер') h = h >= 4 && h < 12 ? h + 12 : h;
      if (h !== null && !m[3] && !marker && part === 'следобед' && h >= 1 && h <= 7) h += 12;
      if (h === null || Number(m[2] ?? 0) > 59) return null;
      found.push([h, Number(m[2] ?? 0)]);
    }
  }
  if (!found.length) return undefined;
  const hours = [...new Set(found.map((f) => f[0]))].sort((a, b) => a - b);
  const minutes = [...new Set(found.map((f) => f[1]))];
  // 8:30 and 17:00 cannot be said with one rule: BYHOUR × BYMINUTE would also give 8:00 and 17:30
  return minutes.length === 1 ? { hours, minutes } : null;
}

/** A real date, or null. */
function dateText(year, month, day) {
  return month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth(year, month - 1)
    ? `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}` : null;
}

/** 'на 15 януари 2027' or 'на 15.01.2027'. @returns {{day:number, month:number, year:number|null}|null} */
function takeDate(r, before) {
  const named = r.take(w(`${before}(\\d{1,2})(?:-?(?:ви|ри|ти|ми))?\\s+${MONTH_NAME}${YEAR}`));
  if (named) return { day: Number(named[1]), month: MONTHS.indexOf(named[2].toLowerCase()) + 1, year: named[3] ? Number(named[3]) : null };
  const plain = r.take(w(`${before}(\\d{1,2})\\.(\\d{1,2})(?:\\.(\\d{4}))?(?:\\s*г\\.?)?`));
  return plain && { day: Number(plain[1]), month: Number(plain[2]), year: plain[3] ? Number(plain[3]) : null };
}

const pad = (n) => String(n).padStart(2, '0');

/**
 * Understands the usual ways to say it, and gives null for everything else: a half-understood time is worse than a question.
 * Without an hour: 09:00 (morning 08:00, evening 20:00). A day of the month that some months do not have falls on their last day.
 * @param {string} bgPhrase 'всеки ден в 8:30', 'всеки делничен ден в 9', 'всяка седмица в понеделник 10:00', 'всеки първи понеделник', 'на всеки 30 минути', 'веднъж на 15 януари в 14:00'
 * @param {string} tz @param {string} nowIso @returns {Schedule['trigger']|null}
 */
export function parseBulgarian(bgPhrase, tz, nowIso) {
  if (typeof bgPhrase !== 'string' || bgPhrase.length > 300) return null;
  const now = localParts(nowIso, tz);
  const phrase = bgPhrase.toLowerCase().replace(/[„“”"!]/g, ' ').replace(/[.;\s]+$/, '').replace(/[–—]/g, '-')
    .replace(NUMBER_WORD, (word) => String(NUMBER_WORDS[word]))
    .replace(/(\d{1,2})\s+и\s+половина/g, '$1:30').replace(w('половин\\s+час'), '30 минути')
    .replace(w('веднъж\\s+(?:на|в)\\s+(?=\\d)'), 'на всеки ')
    .replace(w('(?:веднъж\\s+)?(?:дневно|на\\s+ден)|ежедневно|всекидневно|веднъж\\s+на\\s+всеки\\s+ден'), 'всеки ден')
    .replace(w('(?:веднъж\\s+)?(?:седмично|на\\s+седмица(?:та)?|в\\s+седмицата)|ежеседмично'), 'всяка седмица')
    .replace(w('(?:веднъж\\s+)?(?:месечно|на\\s+месец|в\\s+месеца)|ежемесечно'), 'всеки месец')
    .replace(w('(?:веднъж\\s+)?(?:годишно|на\\s+година)|ежегодно'), 'всяка година')
    .replace(w('ежечасно'), 'всеки час')
    .replace(/\s+/g, ' ').trim();
  const r = reader(phrase);
  if (/\d+\s+пъти\s+вс/u.test(phrase)) return null; // "3 пъти седмично": which days?

  const limit = readLimit(r, now);
  if (limit === null) return null;
  const once = readOnce(r, phrase, tz, nowIso, now);
  if (once !== undefined) return limit || !once || !r.done() ? null : once;

  const base = readShort(r) ?? readDays(r, now);
  if (!base) return null;
  let part = null;
  if (r.take(w('(?:всяка\\s+)?сутрин(?:та)?'))) part = 'утро';
  else if (r.take(w('(?:всяка\\s+)?вечер(?:та)?'))) part = 'вечер';
  else if (r.take(w('(?:всеки\\s+)?следобед'))) part = 'следобед';
  const clock = readClock(r, part);
  if (clock === null || !r.done()) return null;

  if (base.short) {
    if (clock) return null;
    return { kind: 'time', rrule: base.rule + limit, dtstart: `${now.date}T00:00`, timezone: tz };
  }
  const { hours, minutes } = clock ?? { hours: [DEFAULT_CLOCK[part] ?? 9], minutes: [0] };
  const at = `;BYHOUR=${hours.join(',')};BYMINUTE=${minutes[0]}`;
  // every second week is counted from the first run, not from a day on which nothing happens
  const from = { rrule: base.rule.replace(/;INTERVAL=\d+/, '') + at, dtstart: `${base.start ?? now.date}T00:00`, timezone: tz };
  const first = nextOccurrence(from, nowIso);
  if (!first) return null;
  const { date, time } = localParts(first, tz);
  const trigger = { kind: 'time', rrule: base.rule + at + limit, dtstart: `${date}T${time}`, timezone: tz };
  return nextOccurrence(trigger, nowIso) ? trigger : null;
}

/** 'до 31 януари' or '10 пъти'. @returns {string|null} '' = none, null = wrong */
function readLimit(r, now) {
  const end = takeDate(r, 'до\\s+(?:на\\s+)?');
  const times = r.take(w('(\\d{1,4})\\s+пъти'));
  if (end && times) return null;
  if (times) return Number(times[1]) >= 1 && Number(times[1]) <= 1000 ? `;COUNT=${Number(times[1])}` : null;
  if (!end) return '';
  const year = Number(now.date.slice(0, 4));
  let date = dateText(end.year ?? year, end.month, end.day);
  if (!end.year && (!date || date < now.date)) date = dateText(year + 1, end.month, end.day);
  return date && date >= now.date ? `;UNTIL=${date.replaceAll('-', '')}` : null;
}

/** One time only. @returns {Schedule['trigger']|null|undefined} undefined = the phrase is about something that repeats */
function readOnce(r, phrase, tz, nowIso, now) {
  const repeats = w(`${EVERY}|през|делнич\\p{L}*|от\\s+${DAY_NAME}\\s+до`).test(phrase) || w('число|месеца').test(phrase);
  if (repeats) return undefined;
  r.take(w('веднъж|еднократно|само\\s+1\\s+път'));
  const at = (date, time) => ({ kind: 'once', at: fromLocal(`${date}T${time}`, tz), timezone: tz });
  const future = (t) => (t.at > nowIso ? t : null);

  const after = r.take(w('след\\s+(\\d{1,4})\\s+(минут[аи]|часа?|дни|ден|седмиц[аи])'));
  if (after && /^(?:мин|час)/.test(after[2])) return { kind: 'once', at: addMs(nowIso, Number(after[1]) * (after[2].startsWith('м') ? MINUTE : HOUR)), timezone: tz };
  const plusDays = (n) => new Date(Date.parse(now.date) + n * DAY).toISOString().slice(0, 10);
  let date = null;
  let given = null;
  if (after) date = plusDays(Number(after[1]) * (after[2].startsWith('с') ? 7 : 1));
  else if (r.take(w('вдругиден'))) date = plusDays(2);
  else if (r.take(w('утре'))) date = plusDays(1);
  else if (r.take(w('днес'))) date = now.date;
  else given = takeDate(r, '(?:на\\s+)?');
  const weekday = date || given ? null : r.take(w(`(?:в(?:ъв)?\\s+)?(?:(?:следващ|идн)(?:ия|ата)\\s+)?(${DAY_NAME})`));
  const part = r.take(w('сутрин(?:та)?')) ? 'утро' : r.take(w('вечер(?:та)?')) ? 'вечер' : r.take(w('следобед')) ? 'следобед' : null;
  const clock = readClock(r, part);
  if (clock === null || clock?.hours.length > 1) return null;
  const time = clock || part || !(date === now.date) ? `${pad(clock?.hours[0] ?? DEFAULT_CLOCK[part] ?? 9)}:${pad(clock?.minutes[0] ?? 0)}` : null;
  if (!time) return null;
  if (date) return future(at(date, time));
  if (given) {
    if (given.year) {
      const exact = dateText(given.year, given.month, given.day);
      return exact && future(at(exact, time));
    }
    for (let year = Number(now.date.slice(0, 4)), i = 0; i < 9; i++) { // 29 February comes at most 8 years later
      const d = dateText(year + i, given.month, given.day);
      if (d && at(d, time).at > nowIso) return at(d, time);
    }
    return null;
  }
  if (weekday) {
    const ahead = (DAY_WORDS[weekday[1].toLowerCase()] - now.weekday + 7) % 7;
    return future(at(plusDays(ahead), time)) ?? at(plusDays(ahead + 7), time);
  }
  if (!clock) return null;
  return future(at(now.date, time)) ?? at(plusDays(1), time);
}

/** 'на всеки 30 минути (между 9 и 18) (в делнични дни)', 'всеки час'. */
function readShort(r) {
  const m = r.take(w(`(?:на\\s+)?${EVERY}\\s+(?:(\\d{1,4})\\s+)?(минут[аи]|час(?:а|ове)?)`)) ?? r.take(w('през\\s+(\\d{1,4})\\s+(минут[аи]|часа)'));
  if (!m) return null;
  const n = Number(m[1] ?? 1);
  if (n < 1 || n > 1000) return null;
  let rule = `FREQ=${m[2].startsWith('м') ? 'MINUTELY' : 'HOURLY'}${n > 1 ? `;INTERVAL=${n}` : ''}`;
  const days = readWorkdays(r) ?? readWeekdays(r);
  if (days) rule += `;BYDAY=${dayList(days)}`;
  const span = r.take(w('(?:между|от)\\s+(\\d{1,2})(?::00)?(?:\\s*(?:часа|ч\\.?))?\\s+(?:и|до)\\s+(\\d{1,2})(?::00)?(?:\\s*(?:часа|ч\\.?))?'));
  if (span) {
    const [from, to] = [Number(span[1]), Number(span[2])];
    if (from >= to || to > 24) return null;
    rule += `;BYHOUR=${Array.from({ length: to - from }, (_, i) => from + i).join(',')}`;
  }
  return { short: true, rule };
}

function readWorkdays(r) {
  if (r.take(w(`(?:(?:на|през|в)\\s+)?(?:${EVERY}\\s+)?(?:делнич|работ)(?:ен|ни|ните)\\s+(?:ден|дни|дена)`))) return WORKDAYS;
  return r.take(w('(?:през\\s+)?делник')) ? WORKDAYS : null;
}

function readWeekdays(r) {
  if (r.take(w(`(?:(?:през|на)\\s+)?(?:${EVERY}\\s+)?уикенда?`))) return [6, 0];
  const range = r.take(w(`от\\s+(${DAY_NAME})\\s+до\\s+(${DAY_NAME})`));
  if (range) {
    const out = [DAY_WORDS[range[1].toLowerCase()]];
    while (out.at(-1) !== DAY_WORDS[range[2].toLowerCase()]) out.push((out.at(-1) + 1) % 7);
    return out;
  }
  const m = r.take(w(`(?:в(?:ъв)?\\s+)?(?:${EVERY}\\s+)?${DAY_LIST}`));
  return m && daysIn(m[0]);
}

/** Rules of whole days, without the hour. @returns {{rule:string, start?:string}|null} */
function readDays(r, now) {
  const every = (unit) => {
    const n = r.take(w(`(?:на\\s+)?${EVERY}\\s+(\\d{1,3})\\s+(?:${unit})`));
    if (n) return Number(n[1]);
    if (r.take(w(`през\\s+(?:${unit})|${EVERY}\\s+втор[иао]\\s+(?:${unit})`))) return 2;
    return r.take(w(`(?:на\\s+)?${EVERY}\\s+(?:${unit})`)) ? 1 : null;
  };
  const step = (n) => (n > 1 ? `;INTERVAL=${n}` : '');

  const yearly = r.take(w(`(?:на\\s+)?${EVERY}\\s+година`));
  if (yearly) {
    const d = takeDate(r, '(?:на\\s+)?');
    // counted from last year, so that this year's day is still ahead of dtstart
    const year = Number(now.date.slice(0, 4)) - 1;
    if (!d || d.year || !dateText(2028, d.month, d.day) || (d.month === 2 && d.day === 29)) return null;
    return { rule: 'FREQ=YEARLY', start: dateText(year, d.month, d.day) };
  }

  const workdayOfMonth = r.take(w(`(?:(?:на|в|през)\\s+)?(?:${EVERY}\\s+)?(първ|последн|последен)(?:ият|ия|и)?\\s+(?:работен|делничен)\\s+ден(?:\\s+(?:на|от)\\s+(?:месеца|${EVERY}\\s+месец))?`));
  if (workdayOfMonth) {
    r.take(w(`${EVERY}\\s+месец`));
    return { rule: `FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=${ordinalOf(workdayOfMonth[1])}` };
  }
  const nth = r.take(w(`(?:в(?:ъв)?\\s+|на\\s+)?(?:${EVERY}\\s+)?${ORDINAL}\\s+(${DAY_NAME})(\\s+(?:на|от)\\s+(?:месеца|${EVERY}\\s+месец))?`));
  if (nth) {
    const ofMonth = Boolean(nth[3]) || Boolean(r.take(w(`${EVERY}\\s+месец`)));
    const code = CODES[DAY_WORDS[nth[2].toLowerCase()]];
    const n = ordinalOf(nth[1]);
    if (!ofMonth && !w(EVERY).test(nth[0])) return null;
    // "всеки втори понеделник" is every other Monday, as "всеки втори ден" is every other day
    return { rule: n === 2 && !ofMonth ? `FREQ=WEEKLY;INTERVAL=2;BYDAY=${code}` : `FREQ=MONTHLY;BYDAY=${n}${code}` };
  }

  const months = every('месец(?:а|и)?');
  if (r.take(w(`(?:в(?:ъв)?\\s+|на\\s+)?(?:${EVERY}\\s+)?последн(?:ия|ият|ото)\\s+(?:ден|число)(?:\\s+(?:на|от)\\s+(?:месеца|${EVERY}\\s+месец))?`))) {
    return { rule: `FREQ=MONTHLY${step(months ?? 1)};BYMONTHDAY=-1` };
  }
  const first = r.take(w(`(?:на\\s+)?(?:${EVERY}\\s+)?първо\\s+число`));
  const numbered = first ? null : r.take(w(`(?:на\\s+)?(?:${EVERY}\\s+)?${DAY_NUMBER}(?:(?:\\s*,\\s*|\\s+и\\s+)(?:на\\s+)?${DAY_NUMBER})*\\s+число`))
    ?? (months ? r.take(w(`на\\s+${DAY_NUMBER}(?:(?:\\s*,\\s*|\\s+и\\s+)(?:на\\s+)?${DAY_NUMBER})*`)) : null);
  if (months || first || numbered) {
    const days = numbered ? [...new Set(numbered[0].match(/\d+/g).map(Number))].sort((a, b) => a - b) : [1];
    if (days.some((d) => d < 1 || d > 31)) return null;
    return { rule: `FREQ=MONTHLY${step(months ?? 1)};${monthDays(days)}` };
  }

  const weeks = every('седмиц[аи]');
  const workdays = readWorkdays(r);
  if (workdays) return { rule: `FREQ=WEEKLY${step(weeks ?? 1)};BYDAY=${dayList(workdays)}` };
  const days = weeks ? null : every('дни|ден|дена');
  if (days) {
    const except = r.take(w(`(?:освен|без)\\s+(?:в(?:ъв)?\\s+)?${DAY_LIST}`));
    if (except) {
      const left = [1, 2, 3, 4, 5, 6, 0].filter((d) => !daysIn(except[0]).includes(d));
      return days === 1 && left.length ? { rule: `FREQ=WEEKLY;BYDAY=${dayList(left)}` } : null;
    }
    return { rule: `FREQ=DAILY${step(days)}` };
  }
  const named = readWeekdays(r);
  if (named) return { rule: `FREQ=WEEKLY${step(weeks ?? 1)};BYDAY=${dayList(named)}` };
  if (weeks) return { rule: `FREQ=WEEKLY${step(weeks)};BYDAY=MO` };
  return r.has(w(`${EVERY}\\s+(?:сутрин|вечер|следобед|об(?:яд|ед))`)) ? { rule: 'FREQ=DAILY' } : null;
}

/** The 31st is the last day; the 29th and 30th fall on the last day of a shorter month. */
function monthDays(days) {
  if (days.length === 1 && days[0] === 31) return 'BYMONTHDAY=-1';
  if (days.length === 1 && days[0] > 28) return `BYMONTHDAY=${Array.from({ length: days[0] - 27 }, (_, i) => 28 + i).join(',')};BYSETPOS=-1`;
  return `BYMONTHDAY=${days.map((d) => (d === 31 ? -1 : d)).join(',')}`;
}

// ---------- The sentence ----------

const DAY_BG = ['неделя', 'понеделник', 'вторник', 'сряда', 'четвъртък', 'петък', 'събота'];
const FEMININE = new Set([0, 3, 6]);
const NTH_BG = { 1: ['първи', 'първа'], 2: ['втори', 'втора'], 3: ['трети', 'трета'], 4: ['четвърти', 'четвърта'], 5: ['пети', 'пета'], [-1]: ['последен', 'последна'], [-2]: ['предпоследен', 'предпоследна'] };
const SOURCE_BG = { 'mail.new': 'при нов имейл в пощата ти', 'event.changed': 'при промяна в календара ти', 'file.changed': 'при промяна на файл в диска ти' };

const join = (list) => (list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} и ${list.at(-1)}`);
const every = (day) => `${FEMININE.has(day) ? 'всяка' : 'всеки'} ${DAY_BG[day]}`;
const into = (day) => `${day === 2 ? 'във' : 'в'} ${DAY_BG[day]}`;
const dateBg = (date) => `${Number(date.slice(8, 10))} ${MONTHS[Number(date.slice(5, 7)) - 1]} ${date.slice(0, 4)}`;
const sameDays = (days, other) => days.length === other.length && other.every((d) => days.includes(d));

function numberBg(n) {
  const ones = n % 10;
  const teen = n > 10 && n < 20;
  return `${n}-${teen ? 'о' : { 1: 'во', 2: 'ро', 3: 'то', 4: 'то', 7: 'мо', 8: 'мо' }[ones] ?? 'о'}`;
}

function daysBg(rule, start) {
  const { freq, interval: n, byday, bymonthday } = rule;
  const names = byday && [...new Set(byday.map((d) => d.day))].sort(byWeek);
  const numbered = bymonthday && [...bymonthday.filter((d) => d > 0), ...bymonthday.filter((d) => d < 0)]
    .map((d) => (d === -1 ? 'последния ден' : d < 0 ? `${numberBg(-d)} число отзад напред` : `${numberBg(d)} число`));
  const only = [names && `само ${join(names.map(into))}`, numbered && `само на ${join(numbered)}`].filter(Boolean).join(', ');
  if (freq === 'DAILY') {
    if (n === 1 && names && !numbered) return daysBg({ ...rule, freq: 'WEEKLY' }, start);
    return (n === 1 ? 'всеки ден' : `на всеки ${n} дни`) + (only ? ` (${only})` : '');
  }
  if (freq === 'WEEKLY') {
    const days = names ?? [new Date(`${start.slice(0, 10)}T00:00Z`).getUTCDay()];
    if (n > 1) return `на всеки ${n} седмици ${sameDays(days, WORKDAYS) ? 'в делничните дни' : into(days[0]) + (days.length > 1 ? `, ${join(days.slice(1).map((d) => DAY_BG[d]))}` : '')}`;
    if (days.length === 7) return 'всеки ден';
    if (sameDays(days, WORKDAYS)) return 'всеки делничен ден';
    return days.length === 1 ? every(days[0]) : `всяка седмица ${into(days[0])}${days.length > 2 ? ', ' : ' и '}${join(days.slice(1).map((d) => DAY_BG[d]))}`;
  }
  if (freq === 'YEARLY') {
    const year = n === 1 ? 'всяка година' : `на всеки ${n} години`;
    if (only) return `${year} (${only})`;
    return `${year} на ${Number(start.slice(8, 10))} ${MONTHS[Number(start.slice(5, 7)) - 1]}${start.slice(5, 10) === '02-29' ? ' (само във високосна година)' : ''}`;
  }
  const month = n === 1 ? 'всеки месец' : `на всеки ${n} месеца`;
  if (rule.bysetpos !== null) {
    const which = NTH_BG[rule.bysetpos]?.[0];
    if (!numbered && which && sameDays(names, WORKDAYS)) return `${month} в ${which.replace(/и$/, 'ия').replace('последен', 'последния')} работен ден`;
    if (!names && rule.bysetpos === -1 && bymonthday[0] === 28 && bymonthday.every((d, i) => d === 28 + i)) {
      return `${month} на ${numberBg(bymonthday.at(-1))} число (в по-къс месец: в последния му ден)`;
    }
    return `${month} (${only}, от тях само ${rule.bysetpos > 0 ? '' : 'отзад напред '}номер ${Math.abs(rule.bysetpos)})`;
  }
  if (names && !numbered) {
    const nth = byday.map(({ day, n: k }) => (k === null ? every(day) : `${NTH_BG[k]?.[FEMININE.has(day) ? 1 : 0] ?? `${-k}-и отзад напред`} ${DAY_BG[day]}`));
    if (n === 1 && byday.length === 1 && NTH_BG[byday[0].n]) return `${FEMININE.has(byday[0].day) ? 'всяка' : 'всеки'} ${nth[0]} от месеца`;
    return `${month}: ${join(nth)}`;
  }
  if (names) return `${month} (${only})`;
  const days = bymonthday ?? [Number(start.slice(8, 10))];
  const missing = days.filter((d) => d > 28);
  if (sameDays(days, [-1])) return n === 1 ? 'в последния ден на всеки месец' : `${month} в последния ден`;
  return `${month} на ${join(numbered ?? [`${numberBg(days[0])} число`])}${missing.length ? ` (месец без ${join(missing.map(numberBg))} число се пропуска)` : ''}`;
}

function sourceBg(s) {
  const about = [s.filter?.from && `от ${s.filter.from}`, s.filter?.channel && `в ${s.filter.channel}`, s.filter?.contains && `с „${s.filter.contains}“`].filter(Boolean).map((x) => ` ${x}`).join('');
  if (s.source === 'email') return `при нов имейл до Тед${about}`;
  if (s.source === 'channel') return `при ново съобщение в наблюдаван канал${about}`;
  if (s.source === 'watch') return `при промяна на ${s.url}${about}`;
  return (SOURCE_BG[s.event] ?? 'при събитие в свързано приложение') + about;
}

/**
 * @param {Schedule['trigger']} trigger @param {string} tz the owner's zone; another zone of the trigger is named
 * @returns {string} 'всеки делничен ден в 09:00'
 */
export function describeBg(trigger, tz) {
  if (trigger.kind === 'event') return trigger.any.map(sourceBg).join(' или ');
  if (trigger.kind === 'once') {
    const { date, time } = localParts(trigger.at, tz ?? trigger.timezone);
    return `веднъж на ${dateBg(date)} в ${time}`;
  }
  const parsed = parseRRule(trigger.rrule);
  if (!parsed.ok) return 'по неразбираемо правило';
  const { rule } = parsed;
  const start = trigger.dtstart;
  let out;
  if (rule.freq === 'MINUTELY' || rule.freq === 'HOURLY') {
    const unit = rule.freq === 'MINUTELY' ? ['всяка минута', 'минути'] : ['всеки час', 'часа'];
    out = rule.interval === 1 ? unit[0] : `на всеки ${rule.interval} ${unit[1]}`;
    if (rule.byminute || (rule.freq === 'HOURLY' && !start.endsWith(':00'))) out += ` в минута ${join((rule.byminute ?? [Number(start.slice(14))]).map(pad))}`;
    if (rule.byhour) {
      const [a, z] = [rule.byhour[0], rule.byhour.at(-1)];
      out += rule.byhour.length > 1 && z - a === rule.byhour.length - 1 ? `, между ${pad(a)}:00 и ${pad(z + 1)}:00` : `, само в часовете ${join(rule.byhour.map(pad))}`;
    }
    const days = rule.byday && [...new Set(rule.byday.map((d) => d.day))].sort(byWeek);
    if (days) out += sameDays(days, WORKDAYS) ? ', в делничните дни' : `, ${join(days.map(into))}`;
    if (rule.bymonthday) out += `, само на ${join(rule.bymonthday.map((d) => (d === -1 ? 'последния ден от месеца' : `${d} число`)))}`;
  } else {
    const hours = rule.byhour ?? [Number(start.slice(11, 13))];
    const minutes = rule.byminute ?? [Number(start.slice(14, 16))];
    out = `${daysBg(rule, start)} в ${join(hours.flatMap((h) => minutes.map((m) => `${pad(h)}:${pad(m)}`)))}`;
  }
  if (rule.count) out += rule.count === 1 ? ', само веднъж' : `, общо ${rule.count} пъти`;
  if (rule.until) out += `, до ${dateBg(rule.until.kind === 'utc' ? localParts(rule.until.value, trigger.timezone).date : rule.until.value)}`;
  return tz && trigger.timezone !== tz ? `${out} (часова зона ${trigger.timezone})` : out;
}
