// Stage 12 Voice Gateway HTTP on existing Hobby functions.
// Vercel: /api/voice?fn=session|realtime|phone|meetings|memos|phone_webhook|meeting_webhook
//         /api/tools?action=voice_*
"use strict";

const TENANT = require("./_tenant-auth.js");
const SAFETY = require("../packages/safety/index.js");
const ENGINE = require("../packages/voice/index.js");
const P = require("../packages/runtime/persist.js");

const ACTIONS = /^(voice_session|voice_interrupt|voice_tool|voice_status|phone_call|phone_list|meeting_join|meeting_leave|meeting_list|meeting_transcript|memo_save|memo_list)$/;
const PUBLIC = /^(phone_webhook|meeting_webhook|voice_twiml)$/;

function send(res, status, body) {
  const keep = body && typeof body === "object" ? {
    client_secret: typeof body.client_secret === "string" ? body.client_secret : null,
    livekit_token: typeof body.livekit_token === "string" ? body.livekit_token : null,
    livekit_url: typeof body.livekit_url === "string" ? body.livekit_url : null
  } : {};
  const cleaned = SAFETY.redact(stripSecrets(body));
  if (keep.client_secret) cleaned.client_secret = keep.client_secret;
  if (keep.livekit_token) cleaned.livekit_token = keep.livekit_token;
  if (keep.livekit_url) cleaned.livekit_url = keep.livekit_url;
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(cleaned));
}

function sendXml(res, status, xml) {
  res.statusCode = status;
  res.setHeader("Content-Type", "text/xml; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(xml);
}

function stripSecrets(value) {
  if (Array.isArray(value)) return value.map(stripSecrets);
  if (!value || typeof value !== "object") return value;
  const out = {};
  Object.keys(value).forEach((k) => {
    if (/secret|token|signature|authorization|password|api[_-]?key/i.test(k) &&
        k !== "client_secret" && k !== "livekit_token") return;
    if (k === "transcript" || k === "fenced" || k === "join_url" || k === "recording_url" || k === "storage_path") return;
    out[k] = stripSecrets(value[k]);
  });
  return out;
}

function queryOf(req) {
  try { return new URL(req.url, "https://imotinadezhda.bg").searchParams; }
  catch (e) { return new URLSearchParams(); }
}

async function readRaw(req) {
  if (typeof req.rawBody === "string" || Buffer.isBuffer(req.rawBody)) {
    const kept = Buffer.from(req.rawBody);
    if (kept.length) return kept;
  }
  if (req.body !== undefined && (typeof req.body === "string" || Buffer.isBuffer(req.body))) {
    const kept = Buffer.from(req.body);
    if (kept.length) {
      req.rawBody = kept;
      return kept;
    }
  }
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

async function readBody(req) {
  if (req.body !== undefined) return typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
  const raw = await readRaw(req);
  if (!raw.length) return {};
  try { return JSON.parse(raw.toString("utf8")); } catch (e) { return {}; }
}

function requestUrl(req) {
  if (process.env.TWILIO_VOICE_WEBHOOK_URL) return process.env.TWILIO_VOICE_WEBHOOK_URL;
  if (process.env.TWILIO_WEBHOOK_URL) return process.env.TWILIO_WEBHOOK_URL;
  const headers = (req && req.headers) || {};
  const proto = headers["x-forwarded-proto"] || "https";
  const host = headers["x-forwarded-host"] || headers.host || "imotinadezhda.bg";
  return proto + "://" + host + (req && req.url ? req.url : "");
}

async function authCtx(req) {
  const token = TENANT.bearer(req);
  const tenant = await TENANT.resolve(token).catch(() => null);
  if (!tenant || !tenant.user) return null;
  return { token, tenantId: tenant.tenantId, userId: tenant.user.id };
}

function testCtx(req, body) {
  if (P.isProd()) return null;
  if (process.env.TED_VOICE_TEST !== "1" && process.env.TED_SAFETY_TEST !== "1") return null;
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
  if (out.ok === false && (out.error === "not_implemented" || out.error === "secret_unconfigured" || out.error === "webhook_unmapped")) return out.status || 501;
  if (out.ok === false && (out.error === "invalid_signature" || out.error === "missing_signature" || out.error === "tenant_unresolved")) return out.status || 401;
  if (out.ok === false && out.error === "not_found") return 404;
  if (out.ok === false && out.error === "forbidden") return 403;
  if (out.ok === false && out.error === "approval_required") return 409;
  if (out.ok === false && out.error === "rate_limited") return 429;
  return 200;
}

async function dispatch(ctx, action, body) {
  const b = body || {};
  if (action === "voice_session") return ENGINE.mintSession(ctx, b);
  if (action === "voice_interrupt") return ENGINE.interrupt(ctx, b.session_id || b.sessionId);
  if (action === "voice_tool") return ENGINE.handleToolCall(ctx, b);
  if (action === "voice_status") return ENGINE.REALTIME.sessionStatus(ctx, b.session_id || b.sessionId);
  if (action === "phone_call") return ENGINE.placeCall(ctx, b);
  if (action === "phone_list") return ENGINE.PHONE.listCalls(ctx);
  if (action === "meeting_join") return ENGINE.joinMeeting(ctx, b);
  if (action === "meeting_leave") return ENGINE.leaveMeeting(ctx, b);
  if (action === "meeting_list") return ENGINE.MEETINGS.listMeetings(ctx);
  if (action === "meeting_transcript") return ENGINE.MEETINGS.applyTranscript(ctx, b);
  if (action === "memo_save") return ENGINE.saveMemo(ctx, b);
  if (action === "memo_list") return ENGINE.MEMOS.listMemos(ctx);
  return { ok: false, error: "unknown_action" };
}

function actionFromFn(fn) {
  if (fn === "session" || fn === "realtime") return "voice_session";
  if (fn === "interrupt") return "voice_interrupt";
  if (fn === "phone") return "phone_call";
  if (fn === "meetings") return "meeting_join";
  if (fn === "memos") return "memo_save";
  if (fn === "phone_webhook") return "phone_webhook";
  if (fn === "meeting_webhook") return "meeting_webhook";
  if (fn === "twiml") return "voice_twiml";
  return "";
}

async function handle(req, res, opts) {
  const options = opts || {};
  const q = queryOf(req);
  let action = String(q.get("action") || options.action || options.defaultAction || "").trim();
  const fn = String(q.get("fn") || options.fn || "").trim();
  const fnAction = actionFromFn(fn);
  if (!action && PUBLIC.test(fnAction)) action = fnAction;

  const publicInbound = PUBLIC.test(action);
  let raw = null;
  let body = {};
  if (publicInbound) {
    raw = await readRaw(req);
    body = typeof req.body === "object" && req.body && !Buffer.isBuffer(req.body) ? req.body : {};
    if ((!raw || !raw.length) && typeof req.body === "string") raw = Buffer.from(req.body);
  } else if (req.method === "POST" || req.method === "PUT" || req.method === "PATCH") {
    try { body = await readBody(req); } catch (e) { return send(res, 400, { ok: false, error: "invalid_json" }); }
    action = action || String((body && body.action) || "").trim();
  }
  if (!action && fnAction) action = fnAction;

  if (action === "voice_twiml") {
    if (!raw) raw = await readRaw(req);
    if (!body || !Object.keys(body).length) {
      body = typeof req.body === "object" && req.body && !Buffer.isBuffer(req.body) ? req.body : {};
    }
    const verified = ENGINE.PHONE.verify(raw, req.headers || {}, {
      url: requestUrl(req),
      headers: req.headers || {},
      path: req.url || "",
      body
    });
    if (!verified.ok) return send(res, statusOf(verified), verified);
    return sendXml(res, 200, ENGINE.PHONE.twiml());
  }

  if (action === "phone_webhook") {
    const out = await ENGINE.PHONE.handleWebhook(raw, req.headers || {}, {
      ctx: testCtx(req, body),
      url: requestUrl(req),
      headers: req.headers || {},
      path: req.url || "",
      body
    });
    if (out && out.twiml && out.ok) return sendXml(res, 200, out.twiml);
    return send(res, statusOf(out), Object.assign({ ok: out && out.ok !== false }, out));
  }

  if (action === "meeting_webhook") {
    const out = await ENGINE.MEETINGS.handleWebhook(raw, req.headers || {}, { ctx: testCtx(req, body), body, raw });
    return send(res, statusOf(out), Object.assign({ ok: out && out.ok !== false }, out));
  }

  const ctx = await resolveCtx(req, body, options);
  if (!ctx) return send(res, 401, { ok: false, error: "Няма достъп." });
  if (ctx.forbidden) return send(res, 403, { ok: false, error: "forbidden" });
  if (!options.rateLimited) {
    const limited = SAFETY.rateLimit.check({ tenantId: ctx.tenantId, userId: ctx.userId, bucket: "voice" });
    if (!limited.ok) return SAFETY.rateLimit.applyHttp(res, limited);
  }
  try {
    if (["voice_session","voice_tool","meeting_join","memo_save"].includes(action)) {
      const hold = await require("../packages/billing").reserve(ctx,"voice");
      if (hold?.soft) res.setHeader("X-Ted-Quota-Warning","voice");
    }
    const out = await dispatch(ctx, action, body);
    return send(res, statusOf(out), Object.assign({ ok: out && out.ok !== false }, out));
  } catch (e) {
    if (e.billing) return send(res,e.status,require("../packages/billing").errorBody(e));
    return send(res, 500, { ok: false, error: "voice_error" });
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

function isVoiceFn(fn) {
  return /^(session|realtime|interrupt|phone|meetings|memos|phone_webhook|meeting_webhook|twiml)$/.test(String(fn || ""));
}

module.exports = { handle, matchesToolsAction, isAction, isVoiceFn, dispatch, send, ACTIONS, PUBLIC };
