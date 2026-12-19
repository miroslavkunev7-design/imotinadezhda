// Stage 10: multi-source verified webhook receiver. Fail closed on bad/missing signatures.
"use strict";

const crypto = require("crypto");
const P = require("../runtime/persist.js");

const SOURCES = ["slack", "github", "linear", "sentry", "pagerduty", "email", "group"];
const REPLAY_MS = {
  slack: 5 * 60 * 1000,
  github: 5 * 60 * 1000,
  linear: 5 * 60 * 1000,
  sentry: 5 * 60 * 1000,
  pagerduty: 5 * 60 * 1000,
  email: 5 * 60 * 1000,
  group: 5 * 60 * 1000
};

const SECRET_ENV = {
  slack: "SLACK_SIGNING_SECRET",
  github: "GITHUB_WEBHOOK_SECRET",
  linear: "LINEAR_WEBHOOK_SECRET",
  sentry: "SENTRY_WEBHOOK_SECRET",
  pagerduty: "PAGERDUTY_WEBHOOK_SECRET",
  email: "EMAIL_WEBHOOK_SECRET",
  group: "GROUP_WEBHOOK_SECRET"
};

function header(headers, name) {
  if (!headers) return "";
  const want = String(name).toLowerCase();
  const keys = Object.keys(headers);
  for (const k of keys) if (k.toLowerCase() === want) return String(headers[k] || "");
  return "";
}

function secretOf(source) {
  const envName = SECRET_ENV[source];
  const v = envName ? process.env[envName] : "";
  return v ? String(v) : "";
}

function safeEqual(a, b) {
  const left = Buffer.from(String(a || ""), "utf8");
  const right = Buffer.from(String(b || ""), "utf8");
  if (left.length !== right.length) {
    const dummy = Buffer.alloc(left.length || 1);
    crypto.timingSafeEqual(dummy, dummy);
    return false;
  }
  return crypto.timingSafeEqual(left, right);
}

function hmacHex(secret, payload) {
  return crypto.createHmac("sha256", secret).update(payload).digest("hex");
}

function hmacB64(secret, payload) {
  return crypto.createHmac("sha256", secret).update(payload).digest("base64");
}

function parseTs(raw) {
  if (raw == null || raw === "") return null;
  const n = Number(raw);
  if (Number.isFinite(n)) return n < 1e12 ? n * 1000 : n;
  const d = Date.parse(String(raw));
  return Number.isFinite(d) ? d : null;
}

function replayOk(source, ts, now) {
  if (ts == null) return source === "github" || source === "linear" || source === "sentry" || source === "pagerduty" || source === "email" || source === "group";
  const window = REPLAY_MS[source] || 5 * 60 * 1000;
  return Math.abs((now || Date.now()) - ts) <= window;
}

function verifySignature(source, rawBody, headers, opts) {
  const src = String(source || "").toLowerCase();
  if (!SOURCES.includes(src)) return { ok: false, status: 401, error: "unknown_source" };
  const secret = secretOf(src);
  if (!secret) {
    if (P.isProd() || (opts && opts.requireSecret)) return { ok: false, status: 503, error: "secret_unconfigured" };
    return { ok: false, status: 401, error: "secret_unconfigured" };
  }
  const raw = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(String(rawBody || ""), "utf8");
  const now = (opts && opts.now) || Date.now();

  if (src === "slack") {
    const ts = header(headers, "x-slack-request-timestamp");
    const sig = header(headers, "x-slack-signature");
    if (!ts || !sig) return { ok: false, status: 401, error: "missing_signature" };
    const tsMs = parseTs(ts);
    if (!replayOk(src, tsMs, now)) return { ok: false, status: 401, error: "replay" };
    const base = "v0:" + ts + ":" + raw.toString("utf8");
    const expected = "v0=" + hmacHex(secret, base);
    if (!safeEqual(sig, expected)) return { ok: false, status: 401, error: "invalid_signature" };
    return { ok: true };
  }

  if (src === "github") {
    const sig = header(headers, "x-hub-signature-256") || header(headers, "x-hub-signature");
    if (!sig) return { ok: false, status: 401, error: "missing_signature" };
    const expected = "sha256=" + hmacHex(secret, raw);
    const given = sig.startsWith("sha256=") ? sig : "sha256=" + sig;
    if (!safeEqual(given, expected)) return { ok: false, status: 401, error: "invalid_signature" };
    return { ok: true };
  }

  if (src === "linear") {
    const sig = header(headers, "linear-signature") || header(headers, "x-linear-signature");
    if (!sig) return { ok: false, status: 401, error: "missing_signature" };
    const expected = hmacHex(secret, raw);
    const given = sig.replace(/^sha256=/i, "");
    if (!safeEqual(given, expected)) return { ok: false, status: 401, error: "invalid_signature" };
    const ts = parseTs(header(headers, "linear-timestamp") || header(headers, "x-linear-timestamp"));
    if (ts != null && !replayOk(src, ts, now)) return { ok: false, status: 401, error: "replay" };
    return { ok: true };
  }

  if (src === "sentry") {
    const sig = header(headers, "sentry-hook-signature") || header(headers, "x-sentry-hook-signature");
    if (!sig) return { ok: false, status: 401, error: "missing_signature" };
    const expected = hmacHex(secret, raw);
    if (!safeEqual(sig.replace(/^sha256=/i, ""), expected)) return { ok: false, status: 401, error: "invalid_signature" };
    return { ok: true };
  }

  if (src === "pagerduty") {
    const sig = header(headers, "x-pagerduty-signature");
    if (!sig) return { ok: false, status: 401, error: "missing_signature" };
    const expected = hmacHex(secret, raw);
    const candidates = sig.split(",").map((s) => s.trim().replace(/^v1=/i, ""));
    const matched = candidates.some((c) => c && safeEqual(c, expected));
    if (!matched) return { ok: false, status: 401, error: "invalid_signature" };
    return { ok: true };
  }

  // email + group: HMAC-SHA256 hex or base64 of raw body
  const sig = header(headers, "x-webhook-signature")
    || header(headers, src === "email" ? "x-email-signature" : "x-group-signature")
    || header(headers, "x-hub-signature-256");
  const ts = header(headers, "x-webhook-timestamp") || header(headers, "x-email-timestamp") || header(headers, "x-group-timestamp");
  if (!sig) return { ok: false, status: 401, error: "missing_signature" };
  if (ts) {
    const tsMs = parseTs(ts);
    if (!replayOk(src, tsMs, now)) return { ok: false, status: 401, error: "replay" };
  }
  const expectedHex = hmacHex(secret, raw);
  const expectedB64 = hmacB64(secret, raw);
  const given = sig.replace(/^sha256=/i, "");
  if (!safeEqual(given, expectedHex) && !safeEqual(given, expectedB64)) {
    return { ok: false, status: 401, error: "invalid_signature" };
  }
  return { ok: true };
}

function parsePayload(raw) {
  const text = Buffer.isBuffer(raw) ? raw.toString("utf8") : String(raw || "");
  if (!text) return {};
  try { return JSON.parse(text); } catch (e) { return { text }; }
}

function eventFrom(source, payload, headers) {
  const p = payload && typeof payload === "object" ? payload : { text: payload };
  const type = p.type || p.event || p.action || header(headers, "x-github-event") || header(headers, "sentry-hook-resource") || "event";
  const title = p.title || (p.issue && p.issue.title) || (p.pull_request && p.pull_request.title) || p.subject || p.text || type;
  return {
    source,
    type: String(type),
    title: String(title || "").slice(0, 300),
    text: String(p.text || p.body || p.message || "").slice(0, 4000),
    payload: p,
    critical: p.critical === true || p.severity === "critical" || p.urgency === "high",
    score: p.score
  };
}

module.exports = {
  SOURCES, SECRET_ENV, REPLAY_MS,
  verifySignature, parsePayload, eventFrom, header, secretOf, safeEqual
};
