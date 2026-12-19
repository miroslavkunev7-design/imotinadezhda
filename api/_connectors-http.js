// Stage 07 core connectors on existing Hobby functions.
// Vercel: /api/tools?action=oauth_callback|oauth_revoke|connector_exec|github_webhook|core_connectors
// Worker: POST /api/connectors/exec, POST /api/github/webhook, GET /api/oauth/callback
"use strict";

const TENANT = require("./_tenant-auth.js");
const CORE = require("../packages/connectors/index.js");
const OAUTH = require("../packages/tools/oauth.js");
const SAFETY = require("../packages/safety/index.js");

const ACTIONS = /^(connector_exec|oauth_revoke|core_connectors|core_connectors_register|github_webhook|oauth_start)$/;

function send(res, status, body) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(SAFETY.redact(stripSecrets(body))));
}

function stripSecrets(value) {
  if (Array.isArray(value)) return value.map(stripSecrets);
  if (!value || typeof value !== "object") return value;
  const out = {};
  Object.keys(value).forEach((k) => {
    if (/^(access_token|refresh_token|code_verifier|enc_access_token|enc_refresh_token|client_secret)$/i.test(k)) return;
    out[k] = stripSecrets(value[k]);
  });
  return out;
}

function queryOf(req) {
  try { return new URL(req.url, "https://imotinadezhda.bg").searchParams; }
  catch (e) { return new URLSearchParams(); }
}

async function readRaw(req) {
  if (typeof req.rawBody === "string" || Buffer.isBuffer(req.rawBody)) return Buffer.from(req.rawBody);
  if (req.body !== undefined) {
    if (Buffer.isBuffer(req.body)) return req.body;
    if (typeof req.body === "string") return Buffer.from(req.body);
    return Buffer.from(JSON.stringify(req.body || {}));
  }
  const chunks = [];
  for await (const c of req) chunks.push(c);
  return Buffer.concat(chunks);
}

function actionOf(req, body) {
  const q = queryOf(req);
  return String(q.get("action") || (body && body.action) || "").trim();
}

async function authCtx(req) {
  const token = TENANT.bearer(req);
  const tenant = await TENANT.resolve(token).catch(() => null);
  if (!tenant || !tenant.user) return null;
  return { token, tenantId: tenant.tenantId, userId: tenant.user.id };
}

function testCtx(req, body) {
  if (process.env.VERCEL === "1" || process.env.VERCEL_ENV === "production" || process.env.NODE_ENV === "production") return null;
  if (process.env.TED_SAFETY_TEST !== "1" && process.env.TED_CONNECTORS_TEST !== "1") return null;
  const tenantId = (body && (body.tenantId || body.tenant_id)) || req.headers["x-tenant-id"];
  const userId = (body && (body.userId || body.user_id)) || req.headers["x-user-id"];
  if (!tenantId || !userId) return null;
  return { tenantId, userId, test: true };
}

async function dispatch(ctx, action, body, query) {
  const b = body || {};
  const q = query || new URLSearchParams();
  if (action === "core_connectors") return CORE.listConnectors(ctx);
  if (action === "core_connectors_register") return CORE.registerGateway(ctx);
  if (action === "oauth_start") {
    return CORE.startOAuth(ctx, {
      provider: b.provider || q.get("provider") || "google",
      connectorId: b.id || b.connector_id,
      redirectUri: b.redirect_uri || q.get("redirect_uri")
    });
  }
  if (action === "oauth_revoke") return CORE.revoke(ctx, b.provider || q.get("provider"));
  if (action === "connector_exec") {
    return CORE.exec(ctx, {
      provider: b.provider || q.get("provider"),
      op: b.connector_op || b.op || b.tool || q.get("op"),
      args: b.args || b,
      approvalId: b.approvalId || b.approval_id
    });
  }
  return { ok: false, error: "unknown_action" };
}

async function handleWebhook(req, res, raw) {
  const sig = (req.headers && (req.headers["x-hub-signature-256"] || req.headers["X-Hub-Signature-256"])) || "";
  const verified = CORE.verifyWebhook(raw, sig);
  if (!verified.ok) return send(res, 401, verified);
  let payload = {};
  try { payload = JSON.parse(Buffer.from(raw).toString("utf8") || "{}"); } catch (e) { payload = {}; }
  const fenced = SAFETY.fence("github:webhook", JSON.stringify({ action: payload.action, zen: payload.zen }).slice(0, 2000));
  return send(res, 200, { ok: true, accepted: true, fenced });
}

async function handle(req, res, opts) {
  const options = opts || {};
  const raw = await readRaw(req);
  let body = {};
  if (raw.length) {
    try { body = JSON.parse(raw.toString("utf8")); } catch (e) { body = {}; }
  }
  const q = queryOf(req);
  const action = options.action || actionOf(req, body);
  if (action === "github_webhook") return handleWebhook(req, res, raw);
  if (action === "oauth_callback" && req.method === "GET" && !TENANT.bearer(req)) {
    const GW = require("./_gateway-http.js");
    return GW.handle(req, res, { action: "oauth_callback" });
  }
  const ctx = options.ctx || testCtx(req, body) || await authCtx(req);
  if (!ctx) return send(res, 401, { ok: false, error: "Няма достъп." });
  const limited = SAFETY.rateLimit.check({ tenantId: ctx.tenantId, userId: ctx.userId, bucket: "tools" });
  if (!limited.ok) return SAFETY.rateLimit.applyHttp(res, limited);
  try {
    if (action === "oauth_callback") {
      const provider = body.provider || q.get("provider");
      const verified = OAUTH.verifyState(body.state || q.get("state"));
      if (provider && verified.ok && verified.payload.provider !== provider && !(provider === "google" && /gmail|calendar|drive|google/.test(verified.payload.provider))) {
        return send(res, 400, { ok: false, error: "provider_mismatch" });
      }
    }
    const out = await dispatch(ctx, action, body, q);
    const status = out && out.ok === false && out.error === "not_found" ? 404
      : out && out.ok === false && (out.error === "forbidden" || out.error === "rejected_final") ? 403
      : out && out.ok === false && out.error === "approval_required" ? 409
      : out && out.ok === false && out.needs_approval ? 409
      : 200;
    return send(res, status, Object.assign({ ok: out && out.ok !== false }, out));
  } catch (e) {
    return send(res, 500, { ok: false, error: "connector_error" });
  }
}

function matchesToolsAction(req) {
  try {
    const u = new URL(req.url, "https://imotinadezhda.bg");
    const a = u.searchParams.get("action") || "";
    if (ACTIONS.test(a)) return true;
    if (a === "oauth_callback" && /[?&]provider=(google|github|notion|gmail|calendar|drive)/.test(req.url || "")) return true;
    return false;
  } catch (e) { return false; }
}

module.exports = { handle, matchesToolsAction, dispatch, send, ACTIONS };
