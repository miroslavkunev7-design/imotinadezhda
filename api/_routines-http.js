// Stage 10 routines / watchers / webhooks on existing Hobby functions.
// Vercel: /api/tools?action=routine_*|watcher_*|webhook_ingest|quiet_hours_*|briefing_*
//         /api/assistant?action=routine_*|watcher_*|...
// Worker: POST /api/routines, /api/watchers, POST /api/webhooks/:source
"use strict";

const TENANT = require("./_tenant-auth.js");
const SAFETY = require("../packages/safety/index.js");
const ENGINE = require("../packages/routines/index.js");
const P = require("../packages/runtime/persist.js");

const ACTIONS = /^(routine_list|routine_create|routine_get|routine_update|routine_pause|routine_resume|routine_delete|routine_runs|routine_tick|watcher_list|watcher_create|watcher_update|watcher_pause|watcher_resume|watcher_delete|watcher_events|watcher_eval|webhook_ingest|quiet_hours_get|quiet_hours_set|briefing_get|routine_notify_list)$/;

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
  if (req.body !== undefined && typeof req.body === "object") return Buffer.from(JSON.stringify(req.body || {}));
  return Buffer.alloc(0);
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
  if (process.env.TED_ROUTINE_TEST !== "1" && process.env.TED_SAFETY_TEST !== "1") return null;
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

async function proxyWorker(req, action, body, ctx, raw) {
  const base = String(process.env.TED_RUNTIME_URL || "").replace(/\/$/, "");
  if (!base) return null;
  const path = action === "webhook_ingest"
    ? "/api/webhooks/" + encodeURIComponent((body && body.source) || queryOf(req).get("source") || "group")
    : action.indexOf("watcher") === 0 ? "/api/watchers" : "/api/routines";
  try {
    const q = queryOf(req);
    q.set("action", action);
    const headers = {
      "Content-Type": "application/json",
      Authorization: req.headers.authorization || "",
      "x-tenant-id": ctx && ctx.tenantId || "",
      "x-user-id": ctx && ctx.userId || ""
    };
    ["x-slack-signature", "x-slack-request-timestamp", "x-hub-signature-256", "x-github-event", "linear-signature", "x-linear-signature", "linear-timestamp", "x-linear-timestamp", "sentry-hook-signature", "x-sentry-hook-signature", "sentry-hook-resource", "x-pagerduty-signature", "x-webhook-signature", "x-webhook-timestamp", "x-email-signature", "x-email-timestamp", "x-group-signature", "x-group-timestamp", "x-ted-webhook-route"].forEach((h) => {
      if (req.headers[h]) headers[h] = req.headers[h];
    });
    const r = await fetch(base + path + "?" + q.toString(), {
      method: "POST",
      headers,
      body: action === "webhook_ingest" ? (raw || Buffer.from(JSON.stringify(body || {}))) : JSON.stringify(Object.assign({}, body, { action, tenantId: ctx && ctx.tenantId, userId: ctx && ctx.userId })),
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

function mergeQuery(body, query) {
  const b = Object.assign({}, body || {});
  const q = query || new URLSearchParams();
  ["id", "routine_id", "routineId", "watcher_id", "watcherId", "source", "kind", "now"].forEach((k) => {
    if ((b[k] == null || b[k] === "") && q.get(k) != null) b[k] = q.get(k);
  });
  return b;
}

function parseNow(value, opts) {
  if (value == null || value === "") return { ok: true, now: new Date() };
  if (P.isProd() && opts && opts.tick) return { ok: false, error: "now_forbidden" };
  const d = new Date(value);
  if (!Number.isFinite(d.getTime())) return { ok: false, error: "invalid_now" };
  return { ok: true, now: d };
}

async function dispatch(ctx, action, body, query) {
  const b = mergeQuery(body, query);
  const id = b.id || b.routine_id || b.routineId || b.watcher_id || b.watcherId;
  if (action === "routine_list") return ENGINE.listRoutines(ctx);
  if (action === "routine_create") return ENGINE.createRoutine(ctx, b);
  if (action === "routine_get") return ENGINE.getRoutine(ctx, id);
  if (action === "routine_update") return ENGINE.patchRoutine(ctx, id, b);
  if (action === "routine_pause") return ENGINE.patchRoutine(ctx, id, { status: "paused", enabled: false });
  if (action === "routine_resume") return ENGINE.patchRoutine(ctx, id, { status: "active", enabled: true });
  if (action === "routine_delete") return ENGINE.deleteRoutine(ctx, id);
  if (action === "routine_runs") return ENGINE.listRuns(ctx, id);
  if (action === "routine_tick") {
    const parsed = parseNow(b.now, { tick: true });
    if (!parsed.ok) return parsed;
    return ENGINE.tick(ctx, parsed.now);
  }
  if (action === "watcher_list") return ENGINE.listWatchers(ctx);
  if (action === "watcher_create") return ENGINE.createWatcher(ctx, b);
  if (action === "watcher_update") return ENGINE.patchWatcher(ctx, id, b);
  if (action === "watcher_pause") return ENGINE.patchWatcher(ctx, id, { enabled: false });
  if (action === "watcher_resume") return ENGINE.patchWatcher(ctx, id, { enabled: true });
  if (action === "watcher_delete") return ENGINE.deleteWatcher(ctx, id);
  if (action === "watcher_events") return ENGINE.listEvents(ctx);
  if (action === "watcher_eval") {
    const parsed = parseNow(b.now);
    if (!parsed.ok) return parsed;
    return { ok: true, result: ENGINE.evaluateWatcher(b.kind, b.input || b, parsed.now) };
  }
  if (action === "quiet_hours_get") return ENGINE.getQuietHours(ctx);
  if (action === "quiet_hours_set") return ENGINE.setQuietHours(ctx, b);
  if (action === "briefing_get") {
    const parsed = parseNow(b.now);
    if (!parsed.ok) return parsed;
    return { ok: true, briefing: ENGINE.buildBriefing(ctx, parsed.now) };
  }
  if (action === "routine_notify_list") return ENGINE.listNotifications(ctx);
  return { ok: false, error: "unknown_action" };
}

async function handle(req, res, opts) {
  const options = opts || {};
  const q = queryOf(req);
  let action = String(q.get("action") || options.action || options.defaultAction || "").trim();
  const webhook = action === "webhook_ingest" || options.webhook;
  let raw = null;
  let body = {};
  if (webhook) {
    raw = await readRaw(req);
    body = typeof req.body === "object" && req.body ? req.body : {};
    action = "webhook_ingest";
  } else if (req.method === "POST" || req.method === "PUT" || req.method === "PATCH") {
    try { body = await readBody(req); } catch (e) { return send(res, 400, { ok: false, error: "invalid_json" }); }
    action = actionOf(req, body) || action;
  }

  if (webhook) {
    const source = options.source || q.get("source") || body.source;
    const ctx = testCtx(req, body) || (options.ctx || null);
    try {
      let out;
      if (!options.local && process.env.TED_RUNTIME_URL) {
        out = await proxyWorker(req, "webhook_ingest", Object.assign({}, body, { source }), ctx, raw);
        if (!out || out.unavailable) return send(res, 503, { ok: false, error: "worker_unavailable" });
        if (out._httpStatus && out.ok === false) return send(res, out._httpStatus, out);
      } else {
        out = await ENGINE.receiveWebhook(source, raw, req.headers || {}, {
          ctx,
          now: options.now
        });
      }
      const status = out && out.ok === false ? (out.status || out._httpStatus || (out.error === "secret_unconfigured" || out.error === "webhook_unmapped" ? 503 : 401)) : 200;
      return send(res, status, Object.assign({ ok: out && out.ok !== false }, out));
    } catch (e) {
      return send(res, 500, { ok: false, error: "webhook_error" });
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
      out = await dispatch(ctx, action, body, q);
    }
    const status = out && out.ok === false && out.error === "not_found" ? 404
      : out && out.ok === false && out.error === "forbidden" ? 403
      : out && out.ok === false && (out.error === "invalid_cron" || out.error === "invalid_budget" || out.error === "invalid_window" || out.error === "invalid_timezone" || out.error === "invalid_timing" || out.error === "invalid_status" || out.error === "invalid_rate" || out.error === "invalid_now" || out.error === "now_forbidden" || out.error === "unknown_action") ? 400
      : out && out.ok === false && out.error === "budget_exceeded" ? 429
      : out && out.ok === false && out.error === "approval_required" ? 409
      : (out && out._httpStatus) || 200;
    return send(res, status, Object.assign({ ok: out && out.ok !== false }, out));
  } catch (e) {
    return send(res, 500, { ok: false, error: "routine_error" });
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

module.exports = { handle, matchesToolsAction, isAction, dispatch, send, ACTIONS };
