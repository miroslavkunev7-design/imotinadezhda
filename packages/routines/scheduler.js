// Stage 10: timezone-aware cron parser and 24/7 scheduler (exact + flexible).
"use strict";

const THROTTLE = require("./throttle.js");

const DOW = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

function parseField(expr, min, max) {
  const out = new Set();
  const raw = String(expr == null ? "*" : expr).trim();
  if (!raw) return null;
  for (const part of raw.split(",")) {
    const stepSplit = part.split("/");
    const range = stepSplit[0];
    const step = stepSplit[1] != null ? Number(stepSplit[1]) : 1;
    if (!Number.isFinite(step) || step < 1) return null;
    let a = min; let b = max;
    if (range !== "*") {
      const bits = range.split("-");
      a = Number(bits[0]);
      b = bits[1] != null ? Number(bits[1]) : a;
      if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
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

function nextCron(expr, tz, after) {
  const parsed = typeof expr === "object" && expr && expr.minute ? expr : parseCron(expr);
  if (!parsed) return null;
  const start = after instanceof Date ? after : new Date(after || Date.now());
  let cursor = new Date(start.getTime());
  cursor.setUTCSeconds(0, 0);
  cursor = addMinutes(cursor, 1);
  for (let i = 0; i < 366 * 24 * 60; i++) {
    const p = THROTTLE.partsInTz(cursor, tz || "Europe/Sofia");
    if (matches(parsed, p)) return new Date(cursor.getTime());
    cursor = addMinutes(cursor, 1);
  }
  return null;
}

function prevCron(expr, tz, at) {
  const parsed = typeof expr === "object" && expr && expr.minute ? expr : parseCron(expr);
  if (!parsed) return null;
  const start = at instanceof Date ? at : new Date(at || Date.now());
  let cursor = new Date(start.getTime());
  cursor.setUTCSeconds(0, 0);
  for (let i = 0; i < 366 * 24 * 60; i++) {
    const p = THROTTLE.partsInTz(cursor, tz || "Europe/Sofia");
    if (matches(parsed, p)) return new Date(cursor.getTime());
    cursor = addMinutes(cursor, -1);
  }
  return null;
}

function finiteBudget(value, fallback) {
  if (value == null || value === "") return fallback;
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return null;
  return n;
}

function slotWindow(routine, now) {
  const tz = routine.timezone || "Europe/Sofia";
  const timing = routine.timing === "flexible" ? "flexible" : "exact";
  const early = timing === "flexible" ? (finiteBudget(routine.earlyMinutes != null ? routine.earlyMinutes : routine.early_minutes, 0) || 0) : 0;
  const late = timing === "flexible" ? (finiteBudget(routine.lateMinutes != null ? routine.lateMinutes : routine.late_minutes, 0) || 0) : 0;
  const prev = prevCron(routine.cron, tz, now);
  const next = nextCron(routine.cron, tz, now);
  let slot = null;
  if (timing === "exact") {
    slot = prev;
  } else if (next && now.getTime() >= next.getTime() - early * 60000 && now.getTime() < next.getTime()) {
    slot = next;
  } else {
    slot = prev;
  }
  if (!slot) return null;
  const start = new Date(slot.getTime() - early * 60000);
  const end = timing === "exact"
    ? new Date(slot.getTime() + 60000)
    : new Date(slot.getTime() + (late + 1) * 60000);
  return { slot, start, end, timing, tz };
}

function isDue(routine, now) {
  if (!routine || routine.enabled === false || routine.status === "paused") return false;
  if (!routine.cron) return false;
  const win = slotWindow(routine, now);
  if (!win) return false;
  const t = now.getTime();
  return t >= win.start.getTime() && t < win.end.getTime();
}

function lockKey(routine, slot) {
  return String(routine.tenant_id || routine.tenantId) + ":" + String(routine.id) + ":" + new Date(slot).toISOString();
}

module.exports = {
  parseCron, parseField, matches, nextCron, prevCron,
  finiteBudget, slotWindow, isDue, lockKey
};
