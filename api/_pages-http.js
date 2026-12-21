// Stage 13 collaborative pages / live canvases on existing Hobby functions.
// Vercel: /api/tools?action=page_*  /api/assistant action=page_*
"use strict";

const TENANT = require("./_tenant-auth.js");
const SAFETY = require("../packages/safety/index.js");
const ENGINE = require("../packages/pages/index.js");
const P = require("../packages/runtime/persist.js");

const ACTIONS = /^(page_create|page_get|page_list|page_update|page_comment|page_mention|page_share|page_versions|page_sync|canvas_create|canvas_get|canvas_list|page_slot_set|set_page_data)$/;
const READ_ACTIONS = /^(page_get|page_list|page_versions|canvas_get|canvas_list)$/;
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
  if (req.body !== undefined) {
    const raw = typeof req.body === "string" ? req.body : JSON.stringify(req.body || {});
    if (Buffer.byteLength(raw) > MAX_BODY) {
      const err = new Error("payload_too_large");
      err.status = 413;
      throw err;
    }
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
  if (!chunks.length) return {};
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch (e) { return {}; }
}

async function authCtx(req) {
  const token = TENANT.bearer(req);
  const tenant = await TENANT.resolve(token).catch(() => null);
  if (!tenant || !tenant.user) return null;
  return { token, tenantId: tenant.tenantId, userId: tenant.user.id };
}

function testCtx(req, body) {
  if (P.isProd()) return null;
  if (process.env.TED_PAGES_TEST !== "1" && process.env.TED_SAFETY_TEST !== "1") return null;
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
  if (out.ok === false && out.error === "approval_required") return 409;
  return out && out.ok === false ? 400 : 200;
}

async function dispatch(ctx, action, body) {
  const b = body || {};
  if (action === "page_create") return ENGINE.createPage(ctx, b);
  if (action === "page_get") return ENGINE.getPage(ctx, b.id || b.page_id);
  if (action === "page_list") return ENGINE.listPages(ctx);
  if (action === "page_update" || action === "page_sync") return ENGINE.applyUpdate(ctx, b);
  if (action === "page_comment") return ENGINE.addComment(ctx, b);
  if (action === "page_mention") return ENGINE.mentionTed(ctx, b);
  if (action === "page_share") return ENGINE.sharePage(ctx, b);
  if (action === "page_versions") return ENGINE.listVersions(ctx, b.page_id || b.id);
  if (action === "canvas_create") return ENGINE.createCanvas(ctx, b);
  if (action === "canvas_get") return ENGINE.getCanvas(ctx, b.id || b.canvas_id);
  if (action === "canvas_list") return ENGINE.listCanvases(ctx);
  if (action === "page_slot_set" || action === "set_page_data") return ENGINE.setPageData(ctx, b);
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
  const ctx = await resolveCtx(req, body, options);
  if (!ctx) return send(res, 401, { ok: false, error: "Няма достъп." });
  if (ctx.forbidden) return send(res, 403, { ok: false, error: "forbidden" });
  const limited = SAFETY.rateLimit.check({ tenantId: ctx.tenantId, userId: ctx.userId, bucket: "pages" });
  if (!limited.ok) return SAFETY.rateLimit.applyHttp(res, limited);
  try {
    const out = await dispatch(ctx, action, Object.assign({}, qToObj(q), body));
    return send(res, statusOf(out), Object.assign({ ok: out && out.ok !== false }, out));
  } catch (e) {
    return send(res, 500, { ok: false, error: "pages_error" });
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

module.exports = { handle, matchesToolsAction, isAction, dispatch, send, ACTIONS };
