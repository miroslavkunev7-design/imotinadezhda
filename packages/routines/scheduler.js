// Stage 10: timezone-aware cron parser and 24/7 scheduler (exact + flexible).
"use strict";

const THROTTLE = require("./throttle.js");

const DOW = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
const INT = /^-?\d+$/;

function parseIntField(v) {
  if (!INT.test(String(v))) return null;
  const n = Number(v);
  return Number.isInteger(n) ? n : null;
}

function parseField(expr, min, max) {
  const out = new Set();
  const raw = String(expr == null ? "*" : expr).trim();
  if (!raw) return null;
  for (const part of raw.split(",")) {
    const stepSplit = part.split("/");
    if (stepSplit.length > 2) return null;
    const range = stepSplit[0];
    let step = 1;
    if (stepSplit[1] != null) {
      step = parseIntField(stepSplit[1]);
      if (step == null || step < 1) return null;
    }
    let a = min; let b = max;
    if (range !== "*") {
      const bits = range.split("-");
      if (bits.length > 2) return null;
      a = parseIntField(bits[0]);
      b = bits[1] != null ? parseIntField(bits[1]) : a;
      if (a == null || b == null) return null;
    }
    if (a < min || b > max || a > b) return null;
    for (let v = a; v <= b; v += step) out.add(v);
  }
  return out.size ? out : null;
}

function parseCron(expr) {
  const parts = String(expr || "").trim().split(/\s+/);
  if (parts.length !== 5) return null;
  const minute = parseField(parts[0], 0, 59);
  const hour = parseField(parts[1], 0, 23);
  const dom = parseField(parts[2], 1, 31);
  const month = parseField(parts[3], 1, 12);
  const dowRaw = parseField(parts[4] === "7" ? "0" : parts[4], 0, 7);
  if (!minute || !hour || !dom || !month || !dowRaw) return null;
  const dow = new Set([...dowRaw].map((d) => (d === 7 ? 0 : d)));
  return { minute, hour, dom, month, dow, expr: parts.join(" ") };
}

function validTimezone(tz) {
  const zone = String(tz || "");
  if (!zone) return false;
  try {
    Intl.DateTimeFormat("en-GB", { timeZone: zone }).format(new Date());
    return true;
  } catch (e) {
    return false;
  }
}

function matches(parsed, parts) {
  if (!parsed) return false;
  const wd = DOW[parts.wd] != null ? DOW[parts.wd] : 0;
  return parsed.minute.has(parts.mm)
    && parsed.hour.has(parts.hh)
    && parsed.dom.has(parts.d)
    && parsed.month.has(parts.m)
    && parsed.dow.has(wd);
}

function addMinutes(date, mins) {
  return new Date(date.getTime() + mins * 60000);
}

function dayMatches(parsed, p) {
  const wd = DOW[p.wd] != null ? DOW[p.wd] : 0;
  return parsed.month.has(p.m) && parsed.dom.has(p.d) && parsed.dow.has(wd);
}

function walkCron(parsed, tz, start, dir, inclusive) {
  let cursor = new Date(start.getTime());
  cursor.setUTCSeconds(0, 0);
  if (!inclusive) cursor = addMinutes(cursor, dir);
  const seenLocal = new Set();
  for (let i = 0; i < 400 * 24 * 4; i++) {
    const p = THROTTLE.partsInTz(cursor, tz || "Europe/Sofia");
    if (!dayMatches(parsed, p) || !parsed.hour.has(p.hh)) {
      const jump = dir > 0 ? Math.max(1, 60 - p.mm) : Math.max(1, p.mm + 1);
      cursor = addMinutes(cursor, dir * jump);
      continue;
    }
    if (parsed.minute.has(p.mm) && matches(parsed, p)) {
      const localKey = p.y + "-" + p.m + "-" + p.d + "T" + p.hh + ":" + p.mm;
      if (!seenLocal.has(localKey)) {
        seenLocal.add(localKey);
        return new Date(cursor.getTime());
      }
    }
    cursor = addMinutes(cursor, dir);
  }
  return null;
}

function nextCron(expr, tz, after) {
  const parsed = typeof expr === "object" && expr && expr.minute ? expr : parseCron(expr);
  if (!parsed) return null;
  const start = after instanceof Date ? after : new Date(after || Date.now());
  return walkCron(parsed, tz, start, 1, false);
}

function prevCron(expr, tz, at) {
  const parsed = typeof expr === "object" && expr && expr.minute ? expr : parseCron(expr);
  if (!parsed) return null;
  const start = at instanceof Date ? at : new Date(at || Date.now());
  return walkCron(parsed, tz, start, -1, true);
}

function finiteBudget(value, fallback) {
  if (value == null || value === "") return fallback;
  if (typeof value === "boolean") return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return null;
  return n;
}

function slotWindow(routine, now) {
  const tz = routine.timezone || "Europe/Sofia";
  const timing = routine.timing === "flexible" ? "flexible" : "exact";
  const early = timing === "flexible" ? (finiteBudget(routine.earlyMinutes != null ? routine.earlyMinutes : routine.early_minutes, 0) || 0) : 0;
  const late = timing === "flexible" ? (finiteBudget(routine.lateMinutes != null ? routine.lateMinutes : routine.late_minutes, 0) || 0) : 0;
  const prev = routine.cron ? prevCron(routine.cron, tz, now) : null;
  const next = routine.cron ? nextCron(routine.cron, tz, now) : null;
  let slot = null;
  if (!routine.cron && routine.next_run) {
    slot = new Date(routine.next_run);
  } else if (timing === "exact") {
    slot = prev;
  } else if (next && now.getTime() >= next.getTime() - early * 60000 && now.getTime() < next.getTime()) {
    slot = next;
  } else {
    slot = prev;
  }
  if (!slot || !Number.isFinite(slot.getTime())) return null;
  const start = new Date(slot.getTime() - early * 60000);
  const end = !routine.cron
    ? new Date(slot.getTime() + 60000)
    : timing === "exact"
      ? new Date(slot.getTime() + 60000)
      : new Date(slot.getTime() + (late + 1) * 60000);
  return { slot, start, end, timing, tz };
}

function isDue(routine, now) {
  if (!routine || routine.enabled === false || routine.status === "paused") return false;
  if (!routine.cron && !routine.next_run) return false;
  if (!routine.cron && routine.last_run_at) return false;
  const win = slotWindow(routine, now);
  if (!win) return false;
  const t = now.getTime();
  if (!routine.cron) return t >= win.slot.getTime() && t < win.end.getTime();
  return t >= win.start.getTime() && t < win.end.getTime();
}

function lockKey(routine, slot) {
  const tz = routine.timezone || "Europe/Sofia";
  const p = THROTTLE.partsInTz(slot instanceof Date ? slot : new Date(slot), tz);
  const local = p.y + "-" + String(p.m).padStart(2, "0") + "-" + String(p.d).padStart(2, "0") +
    "T" + String(p.hh).padStart(2, "0") + ":" + String(p.mm).padStart(2, "0") + "@" + tz;
  return String(routine.tenant_id || routine.tenantId) + ":" + String(routine.id) + ":" + local;
}

module.exports = {
  parseCron, parseField, matches, nextCron, prevCron,
  finiteBudget, slotWindow, isDue, lockKey, validTimezone
};
