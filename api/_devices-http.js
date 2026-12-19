// Stage 14 desktop daemon, mobile bridge, onboarding on existing Hobby functions.
// Vercel: /api/tools?action=device_*|mobile_*|onboarding_*  /api/assistant  /api/push
"use strict";

const TENANT = require("./_tenant-auth.js");
const SAFETY = require("../packages/safety/index.js");
const DEVICES = require("../packages/devices/index.js");
const MOBILE = require("../packages/devices/mobile-bridge.js");
const ONBOARD = require("../packages/devices/onboarding.js");
const AUTH = require("../packages/devices/auth.js");
const P = require("../packages/runtime/persist.js");

const ACTIONS = /^(device_register|device_list|device_pair|device_heartbeat|device_poll|device_command|device_execute|device_result|mobile_register|mobile_grant|mobile_read|mobile_write|mobile_push|mobile_token|mobile_shortcut|mobile_caps|onboarding_save|onboarding_get)$/;
const READ_ACTIONS = /^(device_list|mobile_caps|onboarding_get)$/;
const DEVICE_AUTH = /^(device_pair|device_heartbeat|device_poll|device_result)$/;
const MAX_BODY = 512 * 1024;

function send(res, status, body) {
  const cleaned = SAFETY.redact(body);
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(cleaned));
}

function queryOf(req) {
  try { return new URL(req.url, "https://imotinadezhda.bg").searchParams; }
  catch (e) { return new URLSearchParams(); }
}

async function readBody(req) {
  if (req.rawBody != null) {
    const raw = Buffer.isBuffer(req.rawBody) ? req.rawBody.toString("utf8") : String(req.rawBody);
    if (Buffer.byteLength(raw) > MAX_BODY) {
      const err = new Error("payload_too_large");
      err.status = 413;
      throw err;
    }
    req._rawText = raw;
    try { return raw ? JSON.parse(raw) : {}; } catch (e) { return {}; }
  }
  if (req.body !== undefined) {
    const raw = typeof req.body === "string" ? req.body : JSON.stringify(req.body || {});
    if (Buffer.byteLength(raw) > MAX_BODY) {
      const err = new Error("payload_too_large");
      err.status = 413;
      throw err;
    }
    req._rawText = typeof req.body === "string" ? req.body : raw;
    return typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
  }
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > MAX_BODY) {
      const err = new Error("payload_too_large");
      err.status = 413;
      throw err;
    }
    chunks.push(c);
  }
  const raw = chunks.length ? Buffer.concat(chunks).toString("utf8") : "";
  req._rawText = raw;
  if (!raw) return {};
  try { return JSON.parse(raw); } catch (e) { return {}; }
}

async function authCtx(req) {
  const token = TENANT.bearer(req);
  const tenant = await TENANT.resolve(token).catch(() => null);
  if (!tenant || !tenant.user) return null;
  return { token, tenantId: tenant.tenantId, userId: tenant.user.id };
}

function testCtx(req, body) {
  if (P.isProd()) return null;
  if (process.env.TED_DEVICES_TEST !== "1" && process.env.TED_SAFETY_TEST !== "1") return null;
  const tenantId = (body && (body.tenantId || body.tenant_id)) || req.headers["x-tenant-id"];
  const userId = (body && (body.userId || body.user_id)) || req.headers["x-user-id"];
  if (!tenantId || !userId) return null;
  return { tenantId, userId, test: true };
}

async function resolveCtx(req, body, options) {
  if (options && options.ctx) return options.ctx;
  const tested = testCtx(req, body);
  if (tested) return tested;
  const authed = await authCtx(req);
  if (!authed) return null;
  const claimedTenant = (body && (body.tenantId || body.tenant_id)) || (req.headers && req.headers["x-tenant-id"]);
  const claimedUser = (body && (body.userId || body.user_id)) || (req.headers && req.headers["x-user-id"]);
  if (claimedTenant && String(claimedTenant) !== String(authed.tenantId)) return { forbidden: true };
  if (claimedUser && String(claimedUser) !== String(authed.userId)) return { forbidden: true };
  return authed;
}

function statusOf(out) {
  if (!out) return 500;
  if (out.status && out.ok === false) return out.status;
  if (out.ok === false && out.error === "not_found") return 404;
  if (out.ok === false && out.error === "forbidden") return 403;
  if (out.ok === false && (out.error === "approval_required" || out.error === "permission_required")) return 409;
  if (out.ok === false && out.error === "not_implemented") return 501;
  if (out.ok === false && /auth|sig|mtls|pairing/.test(String(out.error || ""))) return 401;
  return out && out.ok === false ? 400 : 200;
}

async function dispatch(ctx, action, body, deviceAuth) {
  const b = body || {};
  if (action === "device_register") return DEVICES.registerDevice(ctx, b);
  if (action === "device_list") return DEVICES.listDevices(ctx);
  if (action === "device_pair") return DEVICES.pairDevice(b);
  if (action === "device_heartbeat") return DEVICES.heartbeat(deviceAuth, b);
  if (action === "device_poll") return DEVICES.pollCommands(deviceAuth);
  if (action === "device_command") return DEVICES.enqueueCommand(ctx, b);
  if (action === "device_execute") return DEVICES.executeLocalCommand(ctx, b);
  if (action === "device_result") return DEVICES.reportResult(deviceAuth, b);
  if (action === "mobile_register") return MOBILE.registerMobile(ctx, b);
  if (action === "mobile_grant") return MOBILE.grantPermission(ctx, b);
  if (action === "mobile_read") return MOBILE.readCapability(ctx, b);
  if (action === "mobile_write") return MOBILE.writeCapability(ctx, b);
  if (action === "mobile_push") return MOBILE.dispatchPush(ctx, b);
  if (action === "mobile_token") return MOBILE.savePushToken(ctx, b);
  if (action === "mobile_shortcut") return MOBILE.voiceShortcut(ctx, b);
  if (action === "mobile_caps") return MOBILE.listCapabilities();
  if (action === "onboarding_save") return ONBOARD.saveOnboarding(ctx, b);
  if (action === "onboarding_get") return ONBOARD.restoreOnboarding(ctx);
  return { ok: false, error: "unknown_action" };
}

async function handle(req, res, opts) {
  const options = opts || {};
  const q = queryOf(req);
  let action = String(q.get("action") || options.action || options.defaultAction || "").trim();
  let body = {};
  if (req.method === "POST" || req.method === "PUT" || req.method === "PATCH") {
    try { body = await readBody(req); } catch (e) {
      if (e && e.status === 413) return send(res, 413, { ok: false, error: "payload_too_large" });
      return send(res, 400, { ok: false, error: "invalid_json" });
    }
    if (body && body.action) action = String(body.action).trim();
  }
  if (req.method === "GET" && action && !READ_ACTIONS.test(action)) {
    return send(res, 405, { ok: false, error: "method_not_allowed" });
  }
  let deviceAuth = null;
  if (DEVICE_AUTH.test(action) && action !== "device_pair") {
    deviceAuth = AUTH.verifyDeviceRequest(req, req._rawText || "");
    if (!deviceAuth.ok) return send(res, 401, { ok: false, error: deviceAuth.error || "device_auth_required" });
  }
  let ctx = null;
  if (!DEVICE_AUTH.test(action) || action === "device_pair") {
    ctx = await resolveCtx(req, body, options);
    if (action !== "device_pair") {
      if (!ctx) return send(res, 401, { ok: false, error: "Няма достъп." });
      if (ctx.forbidden) return send(res, 403, { ok: false, error: "forbidden" });
      const limited = SAFETY.rateLimit.check({ tenantId: ctx.tenantId, userId: ctx.userId, bucket: "devices" });
      if (!limited.ok) return SAFETY.rateLimit.applyHttp(res, limited);
    } else if (!ctx) {
      ctx = { tenantId: "device", userId: "device" };
    }
  } else {
    ctx = deviceAuth.ctx;
  }
  try {
    const out = await dispatch(ctx, action, Object.assign({}, qToObj(q), body), deviceAuth);
    return send(res, statusOf(out), Object.assign({ ok: out && out.ok !== false }, out));
  } catch (e) {
    return send(res, 500, { ok: false, error: "devices_error" });
  }
}

function qToObj(q) {
  const out = {};
  q.forEach((v, k) => { if (k !== "action") out[k] = v; });
  return out;
}

function matchesToolsAction(req) {
  try {
    const u = new URL(req.url, "https://imotinadezhda.bg");
    return ACTIONS.test(u.searchParams.get("action") || "");
  } catch (e) { return false; }
}

function isAction(action) {
  return ACTIONS.test(String(action || ""));
}

module.exports = { handle, matchesToolsAction, isAction, dispatch, send, ACTIONS, READ_ACTIONS };
