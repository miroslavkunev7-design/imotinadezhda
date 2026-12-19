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
  if (!payload.iss || !issuerOk(payload.iss)) return { ok: false, error: "invalid_issuer" };
  const exp = Number(payload.exp);
  if (!Number.isFinite(exp)) return { ok: false, error: "missing_exp" };
  const t = now || Date.now();
  if (exp * 1000 < t - 5000) return { ok: false, error: "expired" };
  if (payload.nbf && payload.nbf * 1000 > t + 5000) return { ok: false, error: "not_yet_valid" };
  return { ok: true };
}

async function verifyJwt(headers, opts) {
  const token = bearer(headers);
  if (!token) return { ok: false, status: 401, error: "missing_token" };
  const appId = process.env.TEAMS_APP_ID || process.env.MICROSOFT_APP_ID || "";
  const secret = process.env.TEAMS_APP_SECRET || process.env.MICROSOFT_APP_PASSWORD || "";
  if (!appId) {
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
    let pem = null;
    try { pem = await C.pemForJwt(token); } catch (e) { pem = process.env.TEAMS_JWT_PUBLIC_KEY || null; }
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

async function resolveCtx(headers, opts, activity) {
  if (!P.isProd() && (process.env.TED_CHANNEL_TEST === "1" || process.env.TED_ROUTINE_TEST === "1")) {
    if (opts && opts.ctx && ROUTER.ctxOk(opts.ctx)) return opts.ctx;
    const tenantId = (opts && (opts.tenantId || opts.tenant_id)) || C.header(headers, "x-tenant-id");
    const userId = (opts && (opts.userId || opts.user_id)) || C.header(headers, "x-user-id");
    if (tenantId && userId) return { tenantId, userId, test: true };
  }
  return HOOKS.resolveWebhookTenant("teams", headers);
}

function parse(rawBody) {
  const text = Buffer.isBuffer(rawBody) ? rawBody.toString("utf8") : String(rawBody || "");
  try { return JSON.parse(text || "{}"); } catch (e) { return {}; }
}

async function handleActivity(rawBody, headers, opts) {
  const verified = await verifyJwt(headers, opts);
  if (!verified.ok) return verified;
  const activity = parse(rawBody);
  const type = String(activity.type || "");
  if (type && type !== "message" && type !== "conversationUpdate") {
    return { ok: true, ignored: true, type };
  }
  const ctx = await resolveCtx(headers, opts, activity);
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

async function botToken() {
  const appId = process.env.TEAMS_APP_ID || process.env.MICROSOFT_APP_ID || "";
  const secret = process.env.TEAMS_APP_SECRET || process.env.MICROSOFT_APP_PASSWORD || "";
  if (!appId || !secret) return null;
  const body = new URLSearchParams({
    grant_type: "client_credentials",
    client_id: appId,
    client_secret: secret,
    scope: "https://api.botframework.com/.default"
  });
  const r = await fetch("https://login.microsoftonline.com/botframework.com/oauth2/v2.0/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
    signal: AbortSignal.timeout(10000)
  });
  const json = await r.json().catch(() => ({}));
  return json.access_token || null;
}

async function reply(ctx, input) {
  return ROUTER.sendOutbound(ctx, Object.assign({ kind: "teams" }, input || {}), async () => {
    const appId = process.env.TEAMS_APP_ID || process.env.MICROSOFT_APP_ID || "";
    const secret = process.env.TEAMS_APP_SECRET || process.env.MICROSOFT_APP_PASSWORD || "";
    const serviceUrl = (input && (input.serviceUrl || input.service_url)) || process.env.TEAMS_SERVICE_URL || "";
    const conversationId = (input && (input.conversationId || input.to)) || "";
    if (!appId || !secret || !serviceUrl || !conversationId) {
      if (P.isProd() && process.env.TED_CHANNEL_TEST !== "1") {
        return { ok: false, status: 501, error: "not_implemented" };
      }
      return { ok: true, mocked: true, externalId: "teams-mock" };
    }
    try {
      const token = await botToken();
      if (!token) return { ok: false, error: "teams_auth_failed" };
      const url = String(serviceUrl).replace(/\/$/, "") + "/v3/conversations/" + encodeURIComponent(conversationId) + "/activities";
      const r = await fetch(url, {
        method: "POST",
        headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
        body: JSON.stringify({ type: "message", text: (input && (input.text || input.body)) || "" }),
        signal: AbortSignal.timeout(10000)
      });
      const json = await r.json().catch(() => ({}));
      if (!r.ok) return { ok: false, error: "teams_post_failed" };
      return { ok: true, externalId: json.id || null };
    } catch (e) {
      return { ok: false, error: "teams_unavailable" };
    }
  });
}

module.exports = { verifyJwt, claimsOk, handleActivity, reply, parse, bearer };
