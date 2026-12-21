// Per-user rate limiting keyed by (tenant_id, user_id, bucket). Returns 429 + Retry-After.
"use strict";

const buckets = new Map();
const MAX_BUCKETS = 10000;

function envInt(name, fallback) {
  const n = Number(process.env[name]);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

function limitsFor(bucket) {
  const b = String(bucket || "assistant");
  if (b === "tools") return { max: envInt("TED_RATE_TOOLS", envInt("TED_RATE_LIMIT", 120)), windowMs: envInt("TED_RATE_WINDOW_MS", 60000) };
  if (b === "voice") return { max: envInt("TED_RATE_VOICE", envInt("TED_RATE_LIMIT", 40)), windowMs: envInt("TED_RATE_WINDOW_MS", 60000) };
  return { max: envInt("TED_RATE_ASSISTANT", envInt("TED_RATE_LIMIT", 60)), windowMs: envInt("TED_RATE_WINDOW_MS", 60000) };
}

function keyOf(tenantId, userId, bucket) {
  return String(tenantId || "_") + ":" + String(userId || "_") + ":" + String(bucket || "assistant");
}

function prune(now) {
  if (buckets.size < MAX_BUCKETS) return;
  for (const [k, row] of buckets) {
    if (!row || now - row.start >= (row.windowMs || 60000)) buckets.delete(k);
  }
  while (buckets.size >= MAX_BUCKETS) {
    const first = buckets.keys().next().value;
    if (first == null) break;
    buckets.delete(first);
  }
}

function check(opts) {
  const o = opts || {};
  const lim = limitsFor(o.bucket);
  const max = o.max != null ? Number(o.max) : lim.max;
  const windowMs = o.windowMs != null ? Number(o.windowMs) : lim.windowMs;
  const now = o.now != null ? Number(o.now) : Date.now();
  prune(now);
  const k = keyOf(o.tenantId || o.tenant_id, o.userId || o.user_id, o.bucket);
  let row = buckets.get(k);
  if (!row || now - row.start >= windowMs) {
    row = { start: now, count: 0, windowMs };
    buckets.set(k, row);
  }
  row.count += 1;
  if (row.count > max) {
    const retryAfter = Math.max(1, Math.ceil((row.start + windowMs - now) / 1000));
    return { ok: false, status: 429, retryAfter, remaining: 0, limit: max, error: "rate_limited" };
  }
  return { ok: true, remaining: Math.max(0, max - row.count), limit: max, retryAfter: 0 };
}

function reset() { buckets.clear(); }

function applyHttp(res, hit) {
  if (!hit || hit.ok) return false;
  res.statusCode = 429;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Retry-After", String(hit.retryAfter || 1));
  res.end(JSON.stringify({ ok: false, error: "rate_limited", retryAfter: hit.retryAfter }));
  return true;
}

module.exports = { check, reset, applyHttp, limitsFor, keyOf, MAX_BUCKETS };
