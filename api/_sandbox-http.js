// Stage 08 Cloud Computer / browser / takeover on existing Hobby functions.
// Vercel: /api/tools?action=sandbox_*|browser_*|takeover_*|desktop_*
// Worker: /api/sandbox, /api/browser, /api/takeover, /api/desktop
"use strict";

const TENANT = require("./_tenant-auth.js");
const SAFETY = require("../packages/safety/index.js");
const RT = require("../packages/runtime/index.js");
const P = require("../packages/runtime/persist.js");

const ACTIONS = /^(sandbox_status|sandbox_wake|sandbox_sleep|sandbox_shell|sandbox_fs|sandbox_fs_read|sandbox_fs_write|sandbox_fs_list|sandbox_screenshot|desktop_ensure|desktop_status|browser_open|browser_goto|browser_look|browser_page|browser_cookies|takeover_start|takeover_attach|takeover_handback|takeover_eval|sandbox_stream|cloud_computer)$/;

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
    if (/^(enc_cookies|stream_secret_enc|workspace_files|cookies|password)$/i.test(k)) return;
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

function testHtmlAllowed() {
  return !P.isProd() && process.env.TED_SANDBOX_TEST === "1";
}

function agentOf(body, query) {
  const raw = (body && (body.agentId || body.agent_id)) || (query && query.get("agentId")) || "dot";
  return RT.SANDBOX.assertAgentId(raw);
}

async function authCtx(req) {
  const token = TENANT.bearer(req);
  const tenant = await TENANT.resolve(token).catch(() => null);
  if (!tenant || !tenant.user) return null;
  return { token, tenantId: tenant.tenantId, userId: tenant.user.id };
}

function testCtx(req, body) {
  if (process.env.VERCEL === "1" || process.env.VERCEL_ENV === "production" || process.env.NODE_ENV === "production") return null;
  if (process.env.TED_SANDBOX_TEST !== "1" && process.env.TED_SAFETY_TEST !== "1") return null;
  const tenantId = (body && (body.tenantId || body.tenant_id)) || req.headers["x-tenant-id"];
  const userId = (body && (body.userId || body.user_id)) || req.headers["x-user-id"];
  if (!tenantId || !userId) return null;
  return { tenantId, userId, test: true };
}

async function proxyWorker(req, action, body, ctx) {
  const base = String(process.env.TED_RUNTIME_URL || "").replace(/\/$/, "");
  if (!base) return null;
  const path = action.indexOf("browser") === 0 ? "/api/browser"
    : action.indexOf("takeover") === 0 ? "/api/takeover"
    : action.indexOf("desktop") === 0 ? "/api/desktop"
    : "/api/sandbox";
  try {
    const r = await fetch(base + path + "?action=" + encodeURIComponent(action), {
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

async function dispatch(ctx, action, body, query) {
  const b = body || {};
  const q = query || new URLSearchParams();
  let agentId;
  try { agentId = agentOf(b, q); } catch (e) { return { ok: false, error: "invalid_agent_id" }; }
  if (!P.isUuid(ctx.tenantId) || !P.isUuid(ctx.userId)) return { ok: false, error: "tenant_user_required" };
  if ((action === "browser_page" || action === "takeover_eval") && !testHtmlAllowed()) return { ok: false, error: "forbidden" };
  if (action === "sandbox_status" || action === "cloud_computer") return RT.SANDBOX.statusBox(ctx);
  if (action === "sandbox_wake") return RT.SANDBOX.wakeBox(ctx);
  if (action === "sandbox_sleep") return RT.SANDBOX.sleepBox(ctx);
  if (action === "sandbox_shell") return RT.SANDBOX.runShell(ctx, b.command, { approvalId: b.approvalId || b.approval_id });
  if (action === "sandbox_fs" || action === "sandbox_fs_list") {
    if (b.op === "read" || action === "sandbox_fs_read") return RT.SANDBOX.readFile(ctx, b.path);
    if (b.op === "write" || action === "sandbox_fs_write") return RT.SANDBOX.writeFile(ctx, b.path, b.content, { approvalId: b.approvalId || b.approval_id });
    if (b.op === "delete") return RT.SANDBOX.deletePath(ctx, b.path, { approvalId: b.approvalId || b.approval_id });
    return RT.SANDBOX.listDir(ctx, b.path);
  }
  if (action === "sandbox_fs_read") return RT.SANDBOX.readFile(ctx, b.path || q.get("path"));
  if (action === "sandbox_fs_write") return RT.SANDBOX.writeFile(ctx, b.path, b.content, { approvalId: b.approvalId || b.approval_id });
  if (action === "sandbox_screenshot") return RT.DESKTOP.screenshotDisplay(ctx, agentId);
  if (action === "desktop_ensure") return RT.DESKTOP.ensureDisplay(ctx, agentId);
  if (action === "desktop_status") return { ok: true, displays: RT.DESKTOP.listDisplays(ctx) };
  if (action === "browser_open") return RT.BROWSER.openBrowser(ctx, { agentId });
  if (action === "browser_goto") return RT.BROWSER.gotoUrl(ctx, b.url, { agentId, approvalId: b.approvalId || b.approval_id });
  if (action === "browser_look") return RT.BROWSER.look(ctx, { agentId });
  if (action === "browser_page") return RT.BROWSER.setPageContent(ctx, b.html, { agentId });
  if (action === "browser_cookies") return RT.BROWSER.saveCookies(ctx, { agentId });
  if (action === "takeover_eval") return RT.TAKEOVER.evalTakeover(ctx, b.html, { agentId });
  if (action === "takeover_start") return RT.TAKEOVER.startTakeover(ctx, { agentId });
  if (action === "takeover_attach") return RT.TAKEOVER.attachTakeover(ctx, b.token || q.get("token"), { agentId });
  if (action === "takeover_handback") return RT.TAKEOVER.handback(ctx, { agentId });
  if (action === "sandbox_stream") return RT.TAKEOVER.streamInfo(ctx, b.token || q.get("token"), { agentId });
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
  const ctx = options.ctx || testCtx(req, body) || await authCtx(req);
  if (!ctx) return send(res, 401, { ok: false, error: "Няма достъп." });
  const limited = SAFETY.rateLimit.check({ tenantId: ctx.tenantId, userId: ctx.userId, bucket: "tools" });
  if (!limited.ok) return SAFETY.rateLimit.applyHttp(res, limited);
  try {
    let out;
    if (!options.local && process.env.TED_RUNTIME_URL) {
      out = await proxyWorker(req, action, body, ctx);
      if (!out || out.unavailable) return send(res, 503, { ok: false, error: "worker_unavailable" });
    } else {
      if (!["sandbox_status","cloud_computer","sandbox_sleep","desktop_status","takeover_handback"].includes(action) && ACTIONS.test(action)) {
        const hold = await require("../packages/billing").reserve(ctx,"cloud");
        if (hold?.soft) res.setHeader("X-Ted-Quota-Warning","cloud");
      }
      out = await dispatch(ctx, action, body, q);
    }
    const status = out && out.ok === false && out.error === "not_found" ? 404
      : out && out.ok === false && (out.error === "forbidden" || out.error === "path_traversal" || out.error === "ssrf") ? 403
      : out && out.ok === false && out.error === "invalid_agent_id" ? 400
      : out && out.ok === false && out.error === "approval_required" ? 409
      : out && out.ok === false && out.error === "worker_unavailable" ? 503
      : 200;
    return send(res, status, Object.assign({ ok: out && out.ok !== false }, out));
  } catch (e) {
    if (e.billing) return send(res,e.status,require("../packages/billing").errorBody(e));
    const code = e && e.code;
    return send(res, code === "path_traversal" || code === "ssrf" ? 403 : 500, { ok: false, error: code || "sandbox_error" });
  }
}

function matchesToolsAction(req) {
  try {
    const u = new URL(req.url, "https://imotinadezhda.bg");
    return ACTIONS.test(u.searchParams.get("action") || "");
  } catch (e) { return false; }
}

module.exports = { handle, matchesToolsAction, dispatch, send, ACTIONS };
