// Compatible Stage 02 endpoints multiplexed through /api/assistant so Hobby stays at 12 functions.
// Safe fallback: unless TED_RUNTIME=1 or TED_RUNTIME_URL is set, clients keep POST /api/assistant.
"use strict";

const TENANT = require("./_tenant-auth.js");
const STORE = require("./_approvals-store.js");
const MACHINE = require("../packages/shared/approvalMachine.js");
const { getRuntime } = require("../apps/worker/runtime.js");
const { attachStream } = require("../apps/worker/sse.js");

const ACTIONS = new Set([
  "runtime_start",
  "runtime_status",
  "runtime_control",
  "approvals_list",
  "approvals_create",
  "approvals_decide"
]);

function runtimeEnabled() {
  return process.env.TED_RUNTIME === "1" || !!process.env.TED_RUNTIME_URL;
}

function send(res, status, body) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(body));
}

function isAction(action) {
  return ACTIONS.has(action);
}

function runtimeHooks() {
  return {
    chat: async (ctx) => {
      const input = ctx.task.input || {};
      if (typeof input._chatText === "string") return { ok: true, text: input._chatText };
      const last = (input.messages || []).filter((m) => m && m.role === "user").slice(-1)[0];
      return { ok: true, text: last && last.text ? String(last.text) : "" };
    }
  };
}

function localRuntime() {
  const rt = getRuntime({ hooks: runtimeHooks(), kind: process.env.TED_RUNTIME_STORE || "memory" });
  if (!rt.hooks.chat) rt.hooks.chat = runtimeHooks().chat;
  return rt;
}

async function proxyRemote(path, init) {
  const base = String(process.env.TED_RUNTIME_URL || "").replace(/\/$/, "");
  const r = await fetch(base + path, init);
  return r;
}

async function handleGet(req, res) {
  const url = new URL(req.url, "https://imotinadezhda.bg");
  const action = url.searchParams.get("action") || "";
  const streamPath = url.pathname.match(/^\/api\/stream\/([^/]+)$/);
  const taskId = url.searchParams.get("taskId") || (streamPath && decodeURIComponent(streamPath[1]));
  if (action !== "stream" && !streamPath) return send(res, 405, { ok: false, error: "POST only" });
  const token = TENANT.bearer(req);
  const tenant = await TENANT.resolve(token).catch(() => null);
  if (!tenant) return send(res, 401, { ok: false, error: "Няма достъп." });
  if (!runtimeEnabled()) {
    res.statusCode = 200;
    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.write("event: fallback\ndata: " + JSON.stringify({ ok: true, fallback: true }) + "\n\n");
    res.end();
    return;
  }
  if (process.env.TED_RUNTIME_URL) {
    const remote = await proxyRemote("/api/stream/" + encodeURIComponent(taskId) + "?tenant_id=" + encodeURIComponent(tenant.tenantId), {
      headers: { Authorization: "Bearer " + token, "x-tenant-id": tenant.tenantId }
    });
    res.statusCode = remote.status;
    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    const buf = Buffer.from(await remote.arrayBuffer());
    res.end(buf);
    return;
  }
  return attachStream(localRuntime(), req, res, taskId, tenant.tenantId);
}

async function handlePost(req, res, body) {
  const token = TENANT.bearer(req);
  const tenant = await TENANT.resolve(token).catch(() => null);
  if (!tenant) return send(res, 401, { ok: false, error: "Няма достъп." });
  const action = body.action;

  if (action === "approvals_list") {
    const db = await STORE.listApprovals(token, tenant.tenantId, body.state || "pending").catch(() => ({ unavailable: true, approvals: [] }));
    if (!db.unavailable) return send(res, 200, { ok: true, approvals: db.approvals, timeoutMs: MACHINE.DEFAULT_TIMEOUT_MS, source: "db" });
    const local = runtimeEnabled() ? await localRuntime().store.listApprovals(tenant.tenantId, body.state || "pending") : [];
    return send(res, 200, { ok: true, approvals: local, timeoutMs: MACHINE.DEFAULT_TIMEOUT_MS, source: "runtime", unavailable: !!db.unavailable });
  }

  if (action === "approvals_create") {
    const pending = MACHINE.createPending({
      tenantId: tenant.tenantId,
      taskId: body.taskId || null,
      action: body.approval || body.card || {},
      timeoutMs: body.timeoutMs,
      idempotencyKey: body.idempotencyKey
    });
    const db = await STORE.insertApproval(token, tenant.tenantId, pending).catch(() => ({ unavailable: true }));
    if (runtimeEnabled()) {
      pending.id = (db.row && db.row.id) || pending.id || require("crypto").randomUUID();
      await localRuntime().store.putApproval(pending);
    }
    return send(res, 200, { ok: true, approval: db.row || pending, unavailable: !!db.unavailable });
  }

  if (action === "approvals_decide") {
    if (body.decision === "deny" && body.restored) {
      const scope = body.restored, id = body.approvalId, userId = tenant.user && tenant.user.id, tenantId = tenant.tenantId;
      if (!userId || !tenantId || scope.ownerId !== userId || scope.tenantId !== tenantId)
        return send(res, 403, { ok: false, error: "forbidden" });
      if (!(typeof id === "string" ? id.trim() : Number.isSafeInteger(id)) ||
          !(scope.taskId === null || typeof scope.taskId === "string" && scope.taskId.trim() || Number.isSafeInteger(scope.taskId)))
        return send(res, 400, { ok: false, error: "invalid_reference" });
      const unknown = { ok: false, error: "refusal_unconfirmed" };
      if (process.env.TED_RUNTIME_URL) return send(res, 409, unknown);
      const rt = runtimeEnabled() && localRuntime();
      if (rt) {
        const pending = await Promise.resolve().then(() => rt.store.getApproval(id, tenantId)).catch(() => null);
        if (!pending || pending.id !== id || pending.tenant_id !== tenantId || pending.task_id !== scope.taskId ||
            pending.state !== "pending" || !(Date.parse(pending.expires_at) > Date.now())) return send(res, 409, unknown);
      }
      const db = await STORE.decideApproval(token, tenantId, id, "deny", userId, scope).catch(() => unknown);
      if (!db || db.ok !== true || db.persisted !== true || db.unavailable) return send(res, 409, unknown);
      if (rt) {
        const local = await rt.decide(id, "deny", { tenantId, userId }).catch(() => null);
        const row = local && local.ok && local.approval;
        if (!row || row.id !== id || row.tenant_id !== tenantId || row.task_id !== scope.taskId ||
            row.state !== "aborted" || row.decided_by !== userId) return send(res, 409, unknown);
      }
      return send(res, 200, db);
    }
    const db = await STORE.decideApproval(token, tenant.tenantId, body.approvalId, body.decision, tenant.user.id).catch(() => ({ unavailable: true }));
    if (runtimeEnabled() && body.approvalId) {
      await localRuntime().decide(body.approvalId, body.decision, { tenantId: tenant.tenantId, userId: tenant.user.id }).catch(() => null);
    }
    if (db && db.ok) return send(res, 200, db);
    if (db && db.unavailable && runtimeEnabled()) {
      const local = await localRuntime().decide(body.approvalId, body.decision, { tenantId: tenant.tenantId, userId: tenant.user.id });
      return send(res, local.ok ? 200 : 400, local);
    }
    return send(res, 400, db || { ok: false, error: "decision_failed" });
  }

  if (!runtimeEnabled()) {
    return send(res, 200, { ok: true, fallback: true, assistant: "/api/assistant" });
  }

  if (process.env.TED_RUNTIME_URL) {
    if (action === "runtime_start") {
      const remote = await proxyRemote("/api/tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + token, "x-tenant-id": tenant.tenantId },
        body: JSON.stringify(Object.assign({}, body, { tenantId: tenant.tenantId, userId: tenant.user.id }))
      });
      const json = await remote.json().catch(() => ({ ok: false }));
      return send(res, remote.status, json);
    }
    if (action === "runtime_control") {
      const remote = await proxyRemote("/api/control", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-tenant-id": tenant.tenantId },
        body: JSON.stringify(body)
      });
      const json = await remote.json().catch(() => ({ ok: false }));
      return send(res, remote.status, json);
    }
  }

  const rt = localRuntime();
  if (action === "runtime_start") {
    const started = await rt.start({
      tenantId: tenant.tenantId,
      userId: tenant.user.id,
      title: body.title,
      input: body
    });
    STORE.upsertTask(token, tenant.tenantId, started.task).catch(() => null);
    return send(res, 200, { ok: true, taskId: started.task.id, stream: "/api/assistant?action=stream&taskId=" + started.task.id });
  }
  if (action === "runtime_status") {
    const task = await rt.store.getTask(body.taskId, tenant.tenantId);
    if (!task) return send(res, 404, { ok: false, error: "not_found" });
    return send(res, 200, { ok: true, task });
  }
  if (action === "runtime_control") {
    const op = String(body.op || body.command || "");
    if (op === "stop" || op === "interrupt") return send(res, 200, await rt.interrupt(body.taskId, tenant.tenantId));
    if (op === "steer") return send(res, 200, await rt.steer(body.taskId, body.instruction || body.text, tenant.tenantId));
    if (op === "approve" || op === "reject") {
      return send(res, 200, await rt.decide(body.approvalId, op === "approve" ? "allow" : "deny", { tenantId: tenant.tenantId, userId: tenant.user.id }));
    }
    return send(res, 400, { ok: false, error: "unknown_op" });
  }
  return send(res, 400, { ok: false, error: "unknown_action" });
}

function publicRuntimeConfig() {
  return {
    available: runtimeEnabled(),
    fallbackAssistant: true,
    approvalTimeoutMs: MACHINE.DEFAULT_TIMEOUT_MS,
    stream: "/api/assistant?action=stream",
    control: "/api/assistant"
  };
}

module.exports = { isAction, handleGet, handlePost, runtimeEnabled, publicRuntimeConfig };
