// Rules, vault, audit, draft_message on existing Hobby functions.
// Vercel: /api/tools?action=rules|vault|audit|draft_message|classify|guard
// Worker: GET /api/rules, /api/vault, /api/audit, POST /api/draft_message
"use strict";

const TENANT = require("./_tenant-auth.js");
const SAFETY = require("../packages/safety/index.js");
const VAULT = require("../packages/vault/index.js");

const ACTIONS = /^(rules|rules_save|rules_delete|vault|vault_put|vault_get|vault_list|vault_delete|audit|draft_message|draft_send|classify|guard|approval_decide|safety_decide)$/;

function send(res, status, body) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(SAFETY.redact(body)));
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
  return String((body && (body.action || body.op)) || q.get("action") || "").trim();
}

async function authCtx(req) {
  const token = TENANT.bearer(req);
  const tenant = await TENANT.resolve(token).catch(() => null);
  if (!tenant || !tenant.user) return null;
  return { token, tenantId: tenant.tenantId, userId: tenant.user.id };
}

function testCtx(req, body) {
  if (process.env.VERCEL === "1" || process.env.VERCEL_ENV === "production" || process.env.NODE_ENV === "production") return null;
  if (process.env.TED_SAFETY_TEST !== "1") return null;
  const tenantId = (body && (body.tenantId || body.tenant_id)) || req.headers["x-tenant-id"];
  const userId = (body && (body.userId || body.user_id)) || req.headers["x-user-id"];
  if (!tenantId || !userId) return null;
  return { tenantId, userId, test: true };
}

async function dispatch(ctx, action, body, query) {
  const b = body || {};
  const q = query || new URLSearchParams();
  if (action === "rules") {
    const rules = await SAFETY.rules.loadRules(ctx);
    return { ok: true, rules };
  }
  if (action === "rules_save") return SAFETY.rules.saveRule(ctx, b);
  if (action === "rules_delete") return SAFETY.rules.deleteRule(ctx, b.id || q.get("id"));
  if (action === "vault" || action === "vault_list") return VAULT.listItems(ctx);
  if (action === "vault_put") return VAULT.putItem(ctx, b);
  if (action === "vault_get") return VAULT.getItem(ctx, b.id || q.get("id"), { reveal: false });
  if (action === "vault_delete") return VAULT.deleteItem(ctx, b.id || q.get("id"));
  if (action === "audit") return { ok: true, logs: SAFETY.listAudit(ctx) };
  if (action === "draft_message") return SAFETY.draftMessage(ctx, b);
  if (action === "draft_send") return SAFETY.sendDraft(ctx, b);
  if (action === "classify") return Object.assign({ ok: true }, await SAFETY.classify(Object.assign({ ctx }, b)));
  if (action === "guard") return SAFETY.guard(ctx, b);
  if (action === "approval_decide" || action === "safety_decide") {
    return SAFETY.decideApproval(ctx, b.approvalId || b.id, b.decision || b.op);
  }
  return { ok: false, error: "unknown_action" };
}

async function handle(req, res, opts) {
  const options = opts || {};
  let body = {};
  if (req.method === "POST" || req.method === "PUT" || req.method === "PATCH") {
    try { body = await readBody(req); } catch (e) { return send(res, 400, { ok: false, error: "invalid_json" }); }
  }
  const q = queryOf(req);
  const action = options.action || actionOf(req, body);
  const ctx = options.ctx || testCtx(req, body) || await authCtx(req);
  if (!ctx) return send(res, 401, { ok: false, error: "Няма достъп." });
  const limited = SAFETY.rateLimit.check({ tenantId: ctx.tenantId, userId: ctx.userId, bucket: "tools" });
  if (!limited.ok) return SAFETY.rateLimit.applyHttp(res, limited);
  try {
    const out = await dispatch(ctx, action, body, q);
    const status = out && out.ok === false && out.error === "not_found" ? 404
      : out && out.ok === false && (out.error === "forbidden" || out.error === "rejected_final") ? 403
      : out && out.ok === false && out.error === "approval_required" ? 409
      : 200;
    return send(res, status, Object.assign({ ok: out && out.ok !== false }, out));
  } catch (e) {
    return send(res, 500, { ok: false, error: "safety_error" });
  }
}

function matchesToolsAction(req) {
  try {
    const u = new URL(req.url, "https://imotinadezhda.bg");
    return ACTIONS.test(u.searchParams.get("action") || "");
  } catch (e) { return false; }
}

async function limitRequest(req, res, bucket, ids) {
  const tenantId = (ids && ids.tenantId) || "anon";
  const userId = (ids && ids.userId) || String((req.headers && (req.headers["x-forwarded-for"] || req.headers["x-real-ip"])) || "anon");
  const hit = SAFETY.rateLimit.check({ tenantId, userId, bucket: bucket || "assistant" });
  if (!hit.ok) {
    SAFETY.rateLimit.applyHttp(res, hit);
    return false;
  }
  return true;
}

module.exports = { handle, matchesToolsAction, dispatch, send, limitRequest, ACTIONS };
