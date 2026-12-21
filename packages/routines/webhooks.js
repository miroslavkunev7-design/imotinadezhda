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
  if (typeof raw === "boolean") return null;
  const n = Number(raw);
  if (Number.isFinite(n) && String(raw).trim() !== "") return n < 1e12 ? n * 1000 : n;
  const d = Date.parse(String(raw));
  return Number.isFinite(d) ? d : null;
}

function replayOk(source, ts, now) {
  if (ts == null) return false;
  const window = REPLAY_MS[source] || 5 * 60 * 1000;
  return Math.abs((now || Date.now()) - ts) <= window;
}

function mappingConfigured() {
  return !!(process.env.TED_WEBHOOK_MAP || process.env.TED_DEFAULT_TENANT_ID || process.env.TED_WEBHOOK_ROUTE_SECRET);
}

function parseMap() {
  const raw = process.env.TED_WEBHOOK_MAP;
  if (!raw) return {};
  try {
    const j = JSON.parse(raw);
    return j && typeof j === "object" ? j : {};
  } catch (e) {
    return {};
  }
}

async function lookupOwner(tenantId) {
  if (!P.isUuid(tenantId)) return "";
  const sql = "select user_id::text from public.tenant_members where tenant_id = " + P.sqlUuid(tenantId) +
    " and role = 'owner' order by user_id limit 1";
  const local = P.psql(sql);
  if (local.ok && local.stdout) return String(local.stdout).trim().split(/\s+/)[0] || "";
  const rest = await P.sbRest(
    "tenant_members?tenant_id=eq." + encodeURIComponent(tenantId) +
    "&role=eq.owner&select=user_id&order=user_id.asc&limit=1"
  ).catch(() => null);
  if (rest && rest.ok && Array.isArray(rest.json) && rest.json[0] && rest.json[0].user_id) {
    return String(rest.json[0].user_id);
  }
  return "";
}

async function resolveWebhookTenant(source, headers) {
  const src = String(source || "").toLowerCase();
  const map = parseMap();
  const row = map[src] || map["*"] || null;
  if (row && P.isUuid(row.tenantId || row.tenant_id) && P.isUuid(row.userId || row.user_id)) {
    return { tenantId: row.tenantId || row.tenant_id, userId: row.userId || row.user_id };
  }
  const routeSecret = process.env.TED_WEBHOOK_ROUTE_SECRET || "";
  if (routeSecret) {
    const given = header(headers, "x-ted-webhook-route");
    if (given && safeEqual(given, routeSecret) && row && P.isUuid(row.tenantId || row.tenant_id)) {
      const tenantId = row.tenantId || row.tenant_id;
      const userId = row.userId || row.user_id || await lookupOwner(tenantId) || process.env.TED_DEFAULT_OWNER_USER_ID;
      if (P.isUuid(userId)) return { tenantId, userId };
    }
  }
  const tenantId = process.env.TED_DEFAULT_TENANT_ID || "";
  if (P.isUuid(tenantId)) {
    const userId = process.env.TED_DEFAULT_OWNER_USER_ID || await lookupOwner(tenantId);
    if (P.isUuid(userId)) return { tenantId, userId };
  }
  return null;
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
    let payload = {};
    try { payload = JSON.parse(raw.toString("utf8") || "{}"); } catch (e) { payload = {}; }
    const ts = parseTs(payload && payload.webhookTimestamp);
    if (ts == null) return { ok: false, status: 401, error: "missing_timestamp" };
    if (!replayOk(src, ts, now)) return { ok: false, status: 401, error: "replay" };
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

  const sig = header(headers, "x-webhook-signature")
    || header(headers, src === "email" ? "x-email-signature" : "x-group-signature")
    || header(headers, "x-hub-signature-256");
  const ts = header(headers, "x-webhook-timestamp")
    || header(headers, src === "email" ? "x-email-timestamp" : "x-group-timestamp");
  if (!sig || !ts) return { ok: false, status: 401, error: "missing_signature" };
  const tsMs = parseTs(ts);
  if (!replayOk(src, tsMs, now)) return { ok: false, status: 401, error: "replay" };
  const signed = String(ts) + "." + raw.toString("utf8");
  const expectedHex = hmacHex(secret, signed);
  const expectedB64 = hmacB64(secret, signed);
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
    level: p.level || p.severity || null
  };
}

module.exports = {
  SOURCES, SECRET_ENV, REPLAY_MS,
  verifySignature, parsePayload, eventFrom, header, secretOf, safeEqual,
  resolveWebhookTenant, mappingConfigured, lookupOwner
};
