// Stage 09 subagents / coding / teammates on existing Hobby functions.
// Vercel: /api/tools?action=subagent_*|coding_*|teammate_*|room_*
//         /api/assistant?action=subagent_*|coding_*|teammate_*|room_*
// Worker: /api/subagents, /api/coding, /api/teammates, /api/rooms
"use strict";

const TENANT = require("./_tenant-auth.js");
const SAFETY = require("../packages/safety/index.js");
const FACADE = require("../packages/subagents/index.js");

const ACTIONS = /^(subagent_spawn|subagent_fanout|subagent_status|subagent_list|subagent_cancel|subagent_stop_all|coding_run|coding_status|teammate_upsert|teammate_list|room_create|room_list|room_message|room_messages|room_inbox|room_drain)$/;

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
    if (/^(access_token|refresh_token|private_key|GITHUB_PRIVATE_KEY|E2B_API_KEY|enc_access_token)$/i.test(k)) return;
    out[k] = stripSecrets(value[k]);
  });
  return out;
}

function queryOf(req) {
  try { return new URL(req.url, "https://imotinadezhda.bg").searchParams; }
  catch (e) { return new URLSearchParams(); }
}

async function readBody(req) {
  if (req.body !== undefined) return typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
  const chunks = [];
  for await (const c of req) chunks.push(c);
  if (!chunks.length) return {};
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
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

function productionLike() {
  return process.env.VERCEL === "1" || process.env.VERCEL_ENV === "production" || process.env.NODE_ENV === "production";
}

function testCtx(req, body) {
  if (productionLike()) return null;
  if (process.env.TED_SUBAGENT_TEST !== "1" && process.env.TED_SAFETY_TEST !== "1" && process.env.TED_CODING_TEST !== "1") return null;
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

async function proxyWorker(req, action, body, ctx) {
  const base = String(process.env.TED_RUNTIME_URL || "").replace(/\/$/, "");
  if (!base) return null;
  const path = action.indexOf("coding") === 0 ? "/api/coding"
    : action.indexOf("teammate") === 0 || action.indexOf("room") === 0 ? "/api/teammates"
    : "/api/subagents";
  try {
    const q = queryOf(req);
    q.set("action", action);
    const r = await fetch(base + path + "?" + q.toString(), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: req.headers.authorization || "",
        "x-tenant-id": ctx.tenantId,
        "x-user-id": ctx.userId
      },
      body: JSON.stringify(Object.assign({}, body, { action, tenantId: ctx.tenantId, userId: ctx.userId })),
      signal: AbortSignal.timeout(25000)
    });
    const json = await r.json().catch(() => null);
    return json || { ok: false, error: "worker_bad_response" };
  } catch (e) {
    return { ok: false, error: "worker_unavailable", unavailable: true };
  }
}

function mergeQuery(body, query) {
  const b = Object.assign({}, body || {});
  const q = query || new URLSearchParams();
  ["id", "room_id", "roomId", "task_id", "taskId", "to_teammate", "to", "queued", "teammateId"].forEach((k) => {
    if ((b[k] == null || b[k] === "") && q.get(k) != null) b[k] = q.get(k);
  });
  return b;
}

async function dispatch(ctx, action, body, query) {
  const b = mergeQuery(body, query);
  const q = query || new URLSearchParams();
  if (action === "subagent_spawn") return FACADE.SUB.spawn(ctx, b);
  if (action === "subagent_fanout") return FACADE.SUB.fanout(ctx, b);
  if (action === "subagent_status") return FACADE.SUB.status(ctx, b.id || q.get("id"));
  if (action === "subagent_list") return FACADE.SUB.list(ctx, b);
  if (action === "subagent_cancel") return FACADE.SUB.cancel(ctx, b.id || q.get("id"));
  if (action === "subagent_stop_all") return FACADE.SUB.stopAll(ctx, b);
  if (action === "coding_run") return FACADE.CODING.run(ctx, b);
  if (action === "coding_status") return FACADE.CODING.status(ctx, b.id || q.get("id"));
  if (action === "teammate_upsert") return FACADE.TEAM.upsertBot(ctx, b);
  if (action === "teammate_list") return FACADE.TEAM.listBots(ctx);
  if (action === "room_create") return FACADE.TEAM.createRoom(ctx, b);
  if (action === "room_list") return FACADE.TEAM.listRooms(ctx);
  if (action === "room_message") return FACADE.TEAM.postMessage(ctx, b);
  if (action === "room_messages" || action === "room_inbox") return FACADE.TEAM.listMessages(ctx, b);
  if (action === "room_drain") return FACADE.TEAM.drain(ctx, b);
  return { ok: false, error: "unknown_action" };
}

async function handle(req, res, opts) {
  const options = opts || {};
  let body = {};
  if (req.method === "POST" || req.method === "PUT" || req.method === "PATCH") {
    try { body = await readBody(req); } catch (e) { return send(res, 400, { ok: false, error: "invalid_json" }); }
  }
  const q = queryOf(req);
  const action = actionOf(req, body) || options.action || options.defaultAction || "";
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
      : out && out.ok === false && (out.error === "path_traversal" || out.error === "invalid_repo" || out.error === "invalid_branch" || out.error === "invalid_path" || out.error === "invalid_id" || out.error === "invalid_test_command" || out.error === "invalid_budget" || out.error === "invalid_issue" || out.error === "too_many_members" || out.error === "invalid_sender" || out.error === "max_hops") ? 400
      : out && out.ok === false && out.error === "approval_required" ? 409
      : out && out.ok === false && (out.error === "github_app_unconfigured" || out.error === "e2b_unconfigured" || out.error === "coding_secrets_missing") ? 503
      : 200;
    return send(res, status, Object.assign({ ok: out && out.ok !== false }, out));
  } catch (e) {
    return send(res, 500, { ok: false, error: "subagent_error" });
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
