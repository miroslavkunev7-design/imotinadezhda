// Stage 11 omnichannel HTTP on existing Hobby functions.
// Vercel: /api/tools?action=channel_*|slack_events|teams_events|email_inbound|sms_inbound|widget_*|push_notify|sms_send
//         /api/assistant, /api/email, /api/push
// Worker: POST /api/channels/:source
"use strict";

const TENANT = require("./_tenant-auth.js");
const SAFETY = require("../packages/safety/index.js");
const ENGINE = require("../packages/channels/index.js");
const P = require("../packages/runtime/persist.js");

const ACTIONS = /^(channel_list|channel_threads|channel_messages|channel_send|channel_inbound|channel_tasks|slack_events|teams_events|email_inbound|sms_inbound|widget_lead|widget_sdk|widget_crm|push_notify|sms_send)$/;
const PUBLIC = /^(slack_events|teams_events|email_inbound|sms_inbound|widget_lead|widget_sdk|channel_inbound)$/;

function send(res, status, body) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(SAFETY.redact(stripSecrets(body))));
}

function sendJs(res, status, src) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/javascript; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(src);
}

function stripSecrets(value) {
  if (Array.isArray(value)) return value.map(stripSecrets);
  if (!value || typeof value !== "object") return value;
  const out = {};
  Object.keys(value).forEach((k) => {
    if (/secret|token|signature|authorization|password/i.test(k) && k !== "token_budget" && k !== "tokens" && k !== "tokens_used") return;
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
  if (req.body !== undefined && (typeof req.body === "string" || Buffer.isBuffer(req.body))) return Buffer.from(req.body);
  if (!req.readableEnded && req.readable !== false) {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const raw = Buffer.concat(chunks);
    req.rawBody = raw;
    if (raw.length) {
      try { req.body = JSON.parse(raw.toString("utf8")); } catch (e) { req.body = raw.toString("utf8"); }
    }
    return raw;
  }
  return Buffer.alloc(0);
}

function requestUrl(req) {
  if (process.env.TWILIO_WEBHOOK_URL) return process.env.TWILIO_WEBHOOK_URL;
  const headers = (req && req.headers) || {};
  const proto = headers["x-forwarded-proto"] || "https";
  const host = headers["x-forwarded-host"] || headers.host || "imotinadezhda.bg";
  return proto + "://" + host + (req && req.url ? req.url : "");
}

async function readBody(req) {
  if (req.body !== undefined) return typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
  const raw = await readRaw(req);
  if (!raw.length) return {};
  try { return JSON.parse(raw.toString("utf8")); } catch (e) { return {}; }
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
  if (P.isProd()) return null;
  if (process.env.TED_CHANNEL_TEST !== "1" && process.env.TED_SAFETY_TEST !== "1" && process.env.TED_ROUTINE_TEST !== "1") return null;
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

function sourceOf(action, req, body, options) {
  if (options && options.source) return options.source;
  const q = queryOf(req);
  if (action === "slack_events") return "slack";
  if (action === "teams_events") return "teams";
  if (action === "email_inbound") return "email";
  if (action === "sms_inbound") return "sms";
  return (body && body.source) || q.get("source") || "";
}

async function proxyWorker(req, action, body, ctx, raw) {
  const base = String(process.env.TED_RUNTIME_URL || "").replace(/\/$/, "");
  if (!base) return null;
  const source = sourceOf(action, req, body, {});
  const path = PUBLIC.test(action) && action !== "widget_lead" && action !== "widget_sdk"
    ? "/api/channels/" + encodeURIComponent(source || "slack")
    : "/api/channels";
  try {
    const q = queryOf(req);
    q.set("action", action);
    const headers = {
      "Content-Type": req.headers["content-type"] || "application/json",
      Authorization: req.headers.authorization || "",
      "x-tenant-id": ctx && ctx.tenantId || "",
      "x-user-id": ctx && ctx.userId || ""
    };
    [
      "x-slack-signature", "x-slack-request-timestamp", "x-twilio-signature",
      "svix-id", "svix-timestamp", "svix-signature", "resend-signature",
      "x-email-signature", "x-email-timestamp", "x-webhook-signature", "x-webhook-timestamp",
      "x-postmark-signature", "x-postmark-timestamp", "x-sendgrid-signature", "x-sendgrid-timestamp",
      "x-twilio-email-event-webhook-signature", "webhook-id", "webhook-timestamp",
      "authentication-results", "received-spf", "x-forwarded-host", "x-forwarded-proto"
    ].forEach((h) => { if (req.headers[h]) headers[h] = req.headers[h]; });
    if (process.env.TED_RUNTIME_SECRET) headers["x-ted-runtime-secret"] = process.env.TED_RUNTIME_SECRET;
    const inbound = PUBLIC.test(action) && action !== "widget_lead" && action !== "widget_sdk";
    const r = await fetch(base + path + "?" + q.toString(), {
      method: "POST",
      headers,
      body: inbound ? (raw || Buffer.from(JSON.stringify(body || {}))) : JSON.stringify(Object.assign({}, body, { action, tenantId: ctx && ctx.tenantId, userId: ctx && ctx.userId })),
      signal: AbortSignal.timeout(25000)
    });
    const json = await r.json().catch(() => null);
    if (!json) return { ok: false, error: "worker_bad_response", status: r.status };
    if (json.status == null) json.status = r.status;
    json._httpStatus = r.status;
    return json;
  } catch (e) {
    return { ok: false, error: "worker_unavailable", unavailable: true };
  }
}

async function dispatch(ctx, action, body, query, req) {
  const b = Object.assign({}, body || {});
  if (action === "channel_list") return ENGINE.listChannels(ctx);
  if (action === "channel_threads") return ENGINE.listThreads(ctx, b.kind || (query && query.get("kind")));
  if (action === "channel_messages") return ENGINE.listMessages(ctx, b.thread_id || b.threadId);
  if (action === "channel_tasks") return ENGINE.listTasks(ctx);
  if (action === "channel_send" || action === "sms_send" || action === "push_notify") {
    if (action === "sms_send") b.kind = "sms";
    if (action === "push_notify") b.kind = "push";
    return ENGINE.outbound(ctx, b);
  }
  if (action === "widget_crm") return ENGINE.WIDGET.crmMessage(ctx, b);
  return { ok: false, error: "unknown_action" };
}

function statusOf(out) {
  if (!out) return 500;
  if (out.ok === false && (out.error === "secret_unconfigured" || out.error === "jwks_unconfigured" || out.error === "webhook_unmapped")) return out.status || 503;
  if (out.ok === false && (out.error === "invalid_signature" || out.error === "missing_signature" || out.error === "replay" || out.error === "missing_token" || out.error === "invalid_jwt" || out.error === "email_auth_failed" || out.error === "tenant_unresolved")) return out.status || 401;
  if (out.ok === false && out.error === "not_found") return 404;
  if (out.ok === false && out.error === "forbidden") return 403;
  if (out.ok === false && out.error === "approval_required") return 409;
  if (out.ok === false && out.error === "rate_limited") return 429;
  if (out.ok === false && out.error === "unknown_action") return 400;
  return out._httpStatus || out.status || 200;
}

async function handle(req, res, opts) {
  const options = opts || {};
  const q = queryOf(req);
  let action = String(q.get("action") || options.action || options.defaultAction || "").trim();
  if (options.source && !action) {
    action = options.source === "slack" ? "slack_events"
      : options.source === "teams" ? "teams_events"
      : options.source === "email" ? "email_inbound"
      : options.source === "sms" ? "sms_inbound"
      : "channel_inbound";
  }

  if (action === "widget_sdk") {
    return sendJs(res, 200, ENGINE.WIDGET.sdkSource());
  }

  const publicInbound = /^(slack_events|teams_events|email_inbound|sms_inbound|channel_inbound)$/.test(action);
  let raw = null;
  let body = {};
  if (publicInbound) {
    raw = await readRaw(req);
    body = typeof req.body === "object" && req.body && !Buffer.isBuffer(req.body) ? req.body : {};
  } else if (req.method === "POST" || req.method === "PUT" || req.method === "PATCH") {
    try { body = await readBody(req); } catch (e) { return send(res, 400, { ok: false, error: "invalid_json" }); }
    action = actionOf(req, body) || action;
  } else if (req.method === "GET") {
    action = action || actionOf(req, {});
  }

  if (action === "widget_lead") {
    const out = ENGINE.WIDGET.leadBot(req, body);
    if (out && out.error === "rate_limited") return SAFETY.rateLimit.applyHttp(res, { ok: false, retryAfter: out.retryAfter });
    return send(res, out.status || 200, out);
  }

  if (publicInbound) {
    const source = sourceOf(action, req, body, options);
    const ctx = testCtx(req, body) || (options.ctx || null);
    try {
      let out;
      if (!options.local && process.env.TED_RUNTIME_URL) {
        out = await proxyWorker(req, action, Object.assign({}, body, { source }), ctx, raw);
        if (!out || out.unavailable) return send(res, 503, { ok: false, error: "worker_unavailable" });
      } else {
        out = await ENGINE.inbound(source, raw, req.headers || {}, { ctx, now: options.now, url: options.url || requestUrl(req), headers: req.headers || {}, path: req.url || "" });
      }
      if (out && out.challenge) {
        res.statusCode = 200;
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.setHeader("Cache-Control", "no-store");
        return res.end(JSON.stringify({ challenge: out.challenge }));
      }
      return send(res, statusOf(out), Object.assign({ ok: out && out.ok !== false }, out));
    } catch (e) {
      return send(res, 500, { ok: false, error: "channel_error" });
    }
  }

  const ctx = await resolveCtx(req, body, options);
  if (!ctx) return send(res, 401, { ok: false, error: "Няма достъп." });
  if (ctx.forbidden) return send(res, 403, { ok: false, error: "forbidden" });
  const limited = SAFETY.rateLimit.check({ tenantId: ctx.tenantId, userId: ctx.userId, bucket: "tools" });
  if (!limited.ok) return SAFETY.rateLimit.applyHttp(res, limited);
  try {
    let out;
    if (!options.local && process.env.TED_RUNTIME_URL) {
      out = await proxyWorker(req, action, body, ctx);
      if (!out || out.unavailable) return send(res, 503, { ok: false, error: "worker_unavailable" });
    } else {
      out = await dispatch(ctx, action, body, q, req);
    }
    return send(res, statusOf(out), Object.assign({ ok: out && out.ok !== false }, out));
  } catch (e) {
    return send(res, 500, { ok: false, error: "channel_error" });
  }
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

module.exports = { handle, matchesToolsAction, isAction, dispatch, send, ACTIONS, PUBLIC };
