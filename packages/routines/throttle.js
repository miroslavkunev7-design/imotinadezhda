// Stage 10: SHA-256 dedup, timezone-aware quiet hours, priority 0–100, anti-spam.
"use strict";

const crypto = require("crypto");

const DEFAULT_QUIET = { start: "22:00", end: "08:00" };
const DEFAULT_TTL_MS = 60 * 60 * 1000;
const DEFAULT_MAX_PER_HOUR = 5;
const DEFAULT_COOLDOWN_MS = 60 * 1000;

const seen = new Map(); // hash -> expiresAt
const hits = new Map(); // key -> timestamps[]
const lastHit = new Map(); // key -> ts

function nowMs(now) {
  if (now instanceof Date) return now.getTime();
  if (typeof now === "number" && Number.isFinite(now)) return now;
  return Date.now();
}

function resetThrottle() {
  seen.clear();
  hits.clear();
  lastHit.clear();
}

function dedupHash(parts) {
  const p = parts || {};
  const raw = [
    p.tenantId || p.tenant_id || "",
    p.userId || p.user_id || "",
    p.source || "",
    p.type || p.event_type || "",
    p.key || p.id || p.title || "",
    typeof p.payload === "string" ? p.payload : JSON.stringify(p.payload == null ? "" : p.payload)
  ].join("|");
  return crypto.createHash("sha256").update(raw).digest("hex");
}

function prune(now) {
  const t = nowMs(now);
  for (const [h, exp] of seen) if (exp <= t) seen.delete(h);
}

function isDuplicate(hash, ttlMs, now) {
  prune(now);
  const t = nowMs(now);
  const exp = seen.get(hash);
  if (exp && exp > t) return true;
  const ttl = Number.isFinite(Number(ttlMs)) && Number(ttlMs) > 0 ? Number(ttlMs) : DEFAULT_TTL_MS;
  seen.set(hash, t + ttl);
  return false;
}

function peekDuplicate(hash, now) {
  prune(now);
  const exp = seen.get(hash);
  return !!(exp && exp > nowMs(now));
}

function partsInTz(date, tz) {
  const zone = tz || "Europe/Sofia";
  const f = new Intl.DateTimeFormat("en-GB", {
    timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23", weekday: "short"
  });
  const p = Object.fromEntries(f.formatToParts(date).map((x) => [x.type, x.value]));
  return { y: +p.year, m: +p.month, d: +p.day, hh: +p.hour, mm: +p.minute, ss: +p.second, wd: p.weekday };
}

function hmToMin(hm) {
  const m = String(hm || "").match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const h = Number(m[1]); const min = Number(m[2]);
  if (!Number.isFinite(h) || !Number.isFinite(min) || h > 23 || min > 59) return null;
  return h * 60 + min;
}

function inQuietHours(now, quiet, tz) {
  const q = quiet && typeof quiet === "object" ? quiet : DEFAULT_QUIET;
  const start = hmToMin(q.start || q.from || DEFAULT_QUIET.start);
  const end = hmToMin(q.end || q.to || DEFAULT_QUIET.end);
  if (start == null || end == null) return false;
  const p = partsInTz(now instanceof Date ? now : new Date(nowMs(now)), tz);
  const cur = p.hh * 60 + p.mm;
  if (start === end) return false;
  if (start < end) return cur >= start && cur < end;
  return cur >= start || cur < end;
}

function scoreEvent(event) {
  const ev = event || {};
  let score = 20;
  const src = String(ev.source || "");
  const type = String(ev.type || ev.kind || "");
  if (src === "pagerduty" || type === "incident" || type === "critical") score += 50;
  if (src === "sentry" && /fatal|error/i.test(String(ev.level || ev.severity || ""))) score += 30;
  if (src === "github" && /pull_request|push|workflow/i.test(type)) score += 10;
  if (ev.critical === true || ev.urgent === true) score += 40;
  if (Number.isFinite(Number(ev.score))) score = Number(ev.score);
  if (Number.isFinite(Number(ev.priority))) score = Math.max(score, Number(ev.priority));
  if (score < 0) score = 0;
  if (score > 100) score = 100;
  return Math.round(score);
}

function rateKey(ctx, ruleId) {
  return String(ctx.tenantId) + ":" + String(ctx.userId) + ":" + String(ruleId || "user");
}

function allowRate(ctx, ruleId, opts, now) {
  const t = nowMs(now);
  const max = Number.isFinite(Number(opts && opts.maxPerHour)) ? Number(opts.maxPerHour) : DEFAULT_MAX_PER_HOUR;
  const cooldown = Number.isFinite(Number(opts && opts.cooldownMs)) ? Number(opts.cooldownMs) : DEFAULT_COOLDOWN_MS;
  const keys = [rateKey(ctx, "user"), rateKey(ctx, ruleId || "rule")];
  for (const k of keys) {
    const prev = lastHit.get(k) || 0;
    if (cooldown > 0 && t - prev < cooldown && prev !== 0) return { ok: false, reason: "cooldown" };
    const arr = (hits.get(k) || []).filter((x) => t - x < 3600 * 1000);
    if (arr.length >= max) return { ok: false, reason: "rate_limit" };
  }
  for (const k of keys) {
    const arr = (hits.get(k) || []).filter((x) => t - x < 3600 * 1000);
    arr.push(t);
    hits.set(k, arr);
    lastHit.set(k, t);
  }
  return { ok: true };
}

function decideDelivery(ctx, event, opts, now) {
  const options = opts || {};
  const tz = options.timezone || "Europe/Sofia";
  const score = scoreEvent(event);
  const threshold = Number.isFinite(Number(options.priorityThreshold)) ? Number(options.priorityThreshold) : 60;
  const critical = score >= 90 || event && (event.critical === true || event.urgent === true);
  const quiet = inQuietHours(now || new Date(), options.quietHours || DEFAULT_QUIET, tz);
  const override = options.criticalOverride !== false && critical;
  if (quiet && !override) {
    return { action: "defer", reason: "quiet_hours", score, notify: false };
  }
  if (score < threshold && !critical) {
    return { action: "hold", reason: "below_threshold", score, notify: false };
  }
  const rate = allowRate(ctx, options.ruleId, options, now);
  if (!rate.ok) return { action: "throttle", reason: rate.reason, score, notify: false };
  return { action: "notify", reason: "ok", score, notify: true };
}

module.exports = {
  DEFAULT_QUIET, DEFAULT_TTL_MS, DEFAULT_MAX_PER_HOUR,
  resetThrottle, dedupHash, isDuplicate, peekDuplicate,
  partsInTz, inQuietHours, scoreEvent, allowRate, decideDelivery
};
