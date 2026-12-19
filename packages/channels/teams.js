// Stage 11 Teams / Bot Framework. JWT fail-closed in prod.
"use strict";

const C = require("./crypto.js");
const ROUTER = require("./router.js");
const P = require("../runtime/persist.js");
const HOOKS = require("../routines/webhooks.js");

const ISSUERS = [
  "https://api.botframework.com",
  "https://sts.windows.net/",
  "https://login.microsoftonline.com/"
];

function bearer(headers) {
  const raw = C.header(headers, "authorization");
  return raw.toLowerCase().startsWith("bearer ") ? raw.slice(7).trim() : "";
}

function issuerOk(iss) {
  const s = String(iss || "");
  return ISSUERS.some((p) => s === p || s.indexOf(p) === 0);
}

function claimsOk(payload, now) {
  if (!payload || typeof payload !== "object") return { ok: false, error: "invalid_jwt" };
  const appId = process.env.TEAMS_APP_ID || process.env.MICROSOFT_APP_ID || "";
  if (!appId) {
    if (P.isProd()) return { ok: false, status: 503, error: "secret_unconfigured" };
    return { ok: false, status: 401, error: "secret_unconfigured" };
  }
  const aud = payload.aud;
  const audOk = Array.isArray(aud) ? aud.includes(appId) : String(aud || "") === appId;
  if (!audOk) return { ok: false, error: "invalid_audience" };
  if (payload.iss && !issuerOk(payload.iss) && P.isProd()) return { ok: false, error: "invalid_issuer" };
  const t = now || Date.now();
  if (payload.exp && payload.exp * 1000 < t - 5000) return { ok: false, error: "expired" };
  if (payload.nbf && payload.nbf * 1000 > t + 5000) return { ok: false, error: "not_yet_valid" };
  return { ok: true };
}

function verifyJwt(headers, opts) {
  const token = bearer(headers);
  if (!token) return { ok: false, status: 401, error: "missing_token" };
  const appId = process.env.TEAMS_APP_ID || process.env.MICROSOFT_APP_ID || "";
  const secret = process.env.TEAMS_APP_SECRET || process.env.MICROSOFT_APP_PASSWORD || "";
  const pem = process.env.TEAMS_JWT_PUBLIC_KEY || "";
  if (!appId || (!secret && !pem)) {
    if (P.isProd() || (opts && opts.requireSecret)) return { ok: false, status: 503, error: "secret_unconfigured" };
    return { ok: false, status: 401, error: "secret_unconfigured" };
  }
  const parts = token.split(".");
  const head = C.b64urlJson(parts[0] || "");
  const alg = head && head.alg;
  let verified;
  if (alg === "HS256") {
    if (P.isProd() && process.env.TED_CHANNEL_TEST !== "1") return { ok: false, status: 401, error: "invalid_alg" };
    if (!secret) return { ok: false, status: 401, error: "secret_unconfigured" };
    verified = C.verifyHs256(token, secret);
  } else if (alg === "RS256") {
    if (!pem) {
      if (P.isProd()) return { ok: false, status: 503, error: "jwks_unconfigured" };
      return { ok: false, status: 401, error: "jwks_unconfigured" };
    }
    verified = C.verifyRs256(token, pem);
  } else {
    return { ok: false, status: 401, error: "invalid_alg" };
  }
  if (!verified.ok) return { ok: false, status: 401, error: verified.error || "invalid_signature" };
  const claims = claimsOk(verified.payload, opts && opts.now);
  if (!claims.ok) return { ok: false, status: claims.status || 401, error: claims.error };
  return { ok: true, payload: verified.payload };
}

function resolveCtx(headers, opts, activity) {
  if (!P.isProd() && (process.env.TED_CHANNEL_TEST === "1" || process.env.TED_ROUTINE_TEST === "1")) {
    if (opts && opts.ctx && ROUTER.ctxOk(opts.ctx)) return opts.ctx;
    const tenantId = (opts && (opts.tenantId || opts.tenant_id)) || C.header(headers, "x-tenant-id");
    const userId = (opts && (opts.userId || opts.user_id)) || C.header(headers, "x-user-id");
    if (tenantId && userId) return { tenantId, userId, test: true };
  }
  return HOOKS.resolveWebhookTenant("group", headers);
}

function parse(rawBody) {
  const text = Buffer.isBuffer(rawBody) ? rawBody.toString("utf8") : String(rawBody || "");
  try { return JSON.parse(text || "{}"); } catch (e) { return {}; }
}

async function handleActivity(rawBody, headers, opts) {
  const verified = verifyJwt(headers, opts);
  if (!verified.ok) return verified;
  const activity = parse(rawBody);
  const type = String(activity.type || "");
  if (type && type !== "message" && type !== "conversationUpdate") {
    return { ok: true, ignored: true, type };
  }
  const ctx = resolveCtx(headers, opts, activity);
  if (!ROUTER.ctxOk(ctx)) {
    const status = P.isProd() && !HOOKS.mappingConfigured() ? 503 : 401;
    return { ok: false, status, error: status === 503 ? "webhook_unmapped" : "tenant_unresolved" };
  }
  const convId = activity.conversation && activity.conversation.id;
  const inbound = await ROUTER.ingestInbound(ctx, {
    kind: "teams",
    externalId: activity.id,
    text: activity.text || "",
    conversationId: convId,
    title: activity.text ? String(activity.text).slice(0, 80) : "Teams"
  });
  return Object.assign({ ok: true, conversationId: convId }, inbound);
}

async function reply(ctx, input) {
  return ROUTER.sendOutbound(ctx, Object.assign({ kind: "teams" }, input || {}), async () => {
    if (!process.env.TEAMS_APP_ID && P.isProd() && process.env.TED_CHANNEL_TEST !== "1") {
      return { ok: false, error: "teams_unconfigured" };
    }
    return { ok: true, mocked: !process.env.TEAMS_APP_SECRET, externalId: "teams-mock" };
  });
}

module.exports = { verifyJwt, claimsOk, handleActivity, reply, parse, bearer };
