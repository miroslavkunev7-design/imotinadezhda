// Standalone Ted Dot runtime. Does not replace Vercel api/voice.js until this server is deployed.
// Routes: GET /api/stream/:taskId, WS /api/control, POST /api/tasks, voice demux,
// GET /api/marketplace, POST /api/connectors/:id/connect, GET /api/skills,
// POST /api/connectors/exec, POST /api/github/webhook, GET /api/oauth/callback,
// POST /api/sandbox, /api/browser, /api/takeover, /api/desktop,
// POST /api/subagents, /api/coding, /api/teammates, /api/rooms,
// POST /api/routines, /api/watchers, POST /api/webhooks/:source,
// POST /api/channels, POST /api/channels/:source,
// POST /api/voice/phone, POST /api/voice/meetings,
// POST /api/pages, /api/canvas, /api/cards, /api/devices, /api/onboarding, /api/mobile.
"use strict";

const http = require("http");
const { URL } = require("url");
const { getRuntime, createRuntime } = require("./runtime.js");
const { attachStream } = require("./sse.js");
const { handleUpgrade } = require("./ws.js");
const MACHINE = require("../../packages/shared/approvalMachine.js");

function send(res, status, body) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(body));
}

async function readBody(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  if (!chunks.length) return {};
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

function tenantOf(req, body) {
  return (body && (body.tenantId || body.tenant_id))
    || req.headers["x-tenant-id"]
    || "7e0d4a11-0d01-4e0d-8ade-000000000001";
}

async function control(runtime, body, tenantId) {
  const op = String(body.op || body.command || body.action || "");
  const taskId = body.taskId || body.task_id;
  if (op === "stop" || op === "interrupt") return runtime.interrupt(taskId, tenantId);
  if (op === "steer") return runtime.steer(taskId, body.instruction || body.text, tenantId);
  if (op === "approve" || op === "reject") {
    return runtime.decide(body.approvalId || body.approval_id, op === "approve" ? "allow" : "deny", { tenantId, userId: body.userId });
  }
  return { ok: false, error: "unknown_op" };
}

function routeVoice(req, res) {
  // Prepared demux for the standalone runtime. Vercel keeps serving api/voice.js until this deploys.
  return require("../../api/voice.js")(req, res);
}

function createServer(opts) {
  const runtime = (opts && opts.runtime) || getRuntime(opts);
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, "http://127.0.0.1");
      if (url.pathname === "/health") return send(res, 200, { ok: true, adapter: runtime.adapter.name });
      if (url.pathname === "/api/memories") {
        return require("../../api/_memories-http.js").handle(req, res);
      }
      if (url.pathname === "/api/marketplace") {
        req.url = "/api/marketplace?action=marketplace" + (url.search ? "&" + url.search.slice(1) : "");
        return require("../../api/_gateway-http.js").handle(req, res, { action: "marketplace", allowStdio: true });
      }
      const connectorConnect = url.pathname.match(/^\/api\/connectors\/([^/]+)\/connect$/);
      if (connectorConnect && (req.method === "POST" || req.method === "GET")) {
        const id = decodeURIComponent(connectorConnect[1]);
        req.url = "/api/connectors/" + encodeURIComponent(id) + "/connect?action=connector_connect&id=" + encodeURIComponent(id);
        return require("../../api/_gateway-http.js").handle(req, res, { action: "connector_connect", allowStdio: true });
      }
      if (url.pathname === "/api/skills") {
        req.url = "/api/skills?action=skills" + (url.search ? "&" + url.search.slice(1) : "");
        return require("../../api/_gateway-http.js").handle(req, res, { action: "skills", allowStdio: true });
      }
      if (url.pathname === "/api/connectors/exec" || url.pathname === "/api/connectors/core") {
        const action = url.pathname === "/api/connectors/core" ? "core_connectors" : "connector_exec";
        req.url = url.pathname + "?action=" + encodeURIComponent(action) + (url.search ? "&" + url.search.slice(1) : "");
        return require("../../api/_connectors-http.js").handle(req, res, { action });
      }
      if (url.pathname === "/api/oauth/callback" || url.pathname === "/api/oauth/revoke") {
        const action = url.pathname === "/api/oauth/revoke" ? "oauth_revoke" : "oauth_callback";
        req.url = url.pathname + "?action=" + encodeURIComponent(action) + (url.search ? "&" + url.search.slice(1) : "");
        if (action === "oauth_callback") return require("../../api/_gateway-http.js").handle(req, res, { action });
        return require("../../api/_connectors-http.js").handle(req, res, { action });
      }
      if (url.pathname === "/api/github/webhook") {
        req.url = "/api/github/webhook?action=github_webhook" + (url.search ? "&" + url.search.slice(1) : "");
        return require("../../api/_connectors-http.js").handle(req, res, { action: "github_webhook" });
      }
      const webhookSrc = url.pathname.match(/^\/api\/webhooks\/([^/]+)$/);
      if (webhookSrc && req.method === "POST") {
        const source = decodeURIComponent(webhookSrc[1]);
        const q = url.searchParams;
        q.set("action", "webhook_ingest");
        q.set("source", source);
        req.url = url.pathname + "?" + q.toString();
        return require("../../api/_routines-http.js").handle(req, res, { action: "webhook_ingest", source, local: true, webhook: true });
      }
      const channelSrc = url.pathname.match(/^\/api\/channels\/([^/]+)$/);
      if (channelSrc && (req.method === "POST" || req.method === "GET")) {
        const source = decodeURIComponent(channelSrc[1]);
        const q = url.searchParams;
        if (!q.get("action")) {
          q.set("action", source === "slack" ? "slack_events"
            : source === "teams" ? "teams_events"
            : source === "email" ? "email_inbound"
            : source === "sms" ? "sms_inbound"
            : source === "widget" || source === "widget.js" ? "widget_sdk"
            : "channel_inbound");
        }
        req.url = url.pathname + "?" + q.toString();
        return require("../../api/_channels-http.js").handle(req, res, { source, local: true });
      }
      if (url.pathname === "/api/channels") {
        const qAction = url.searchParams.get("action");
        return require("../../api/_channels-http.js").handle(req, res, { defaultAction: qAction || "channel_list", local: true });
      }
      if (url.pathname === "/api/routines" || url.pathname === "/api/watchers") {
        const qAction = url.searchParams.get("action");
        const fallback = url.pathname === "/api/watchers" ? "watcher_list" : "routine_list";
        return require("../../api/_routines-http.js").handle(req, res, { defaultAction: qAction || fallback, local: true });
      }
      if (url.pathname === "/api/subagents" || url.pathname === "/api/coding" || url.pathname === "/api/teammates" || url.pathname === "/api/rooms") {
        const qAction = url.searchParams.get("action");
        const fallback = url.pathname === "/api/coding" ? "coding_run"
          : url.pathname === "/api/rooms" ? "room_list"
          : url.pathname === "/api/teammates" ? "teammate_list"
          : "subagent_list";
        return require("../../api/_subagents-http.js").handle(req, res, { defaultAction: qAction || fallback, local: true });
      }
      if (url.pathname === "/api/sandbox" || url.pathname === "/api/browser" || url.pathname === "/api/takeover" || url.pathname === "/api/desktop" || url.pathname === "/api/cloud") {
        const qAction = url.searchParams.get("action");
        const fallback = url.pathname === "/api/browser" ? "browser_open"
          : url.pathname === "/api/takeover" ? "takeover_start"
          : url.pathname === "/api/desktop" ? "desktop_ensure"
          : "sandbox_status";
        const action = qAction || fallback;
        req.url = url.pathname + "?action=" + encodeURIComponent(action);
        return require("../../api/_sandbox-http.js").handle(req, res, { defaultAction: fallback, local: true });
      }
      if (url.pathname === "/api/rules" || url.pathname === "/api/vault" || url.pathname === "/api/audit" || url.pathname === "/api/draft_message") {
        const action = url.pathname === "/api/draft_message" ? (req.method === "POST" && url.searchParams.get("send") === "1" ? "draft_send" : "draft_message")
          : url.pathname.slice(5);
        req.url = url.pathname + "?action=" + encodeURIComponent(action) + (url.search ? "&" + url.search.slice(1) : "");
        return require("../../api/_safety-http.js").handle(req, res, { action });
      }
      if (url.pathname === "/api/voice/phone" || url.pathname === "/api/voice/meetings") {
        const q = url.searchParams;
        if (!q.get("fn")) q.set("fn", url.pathname.endsWith("meetings") ? "meeting_webhook" : "phone_webhook");
        req.url = url.pathname + "?" + q.toString();
        return require("../../api/_voice-http.js").handle(req, res, { local: true });
      }
      if (url.pathname === "/api/voice" || url.pathname === "/api/tts" || url.pathname === "/api/transcribe") {
        return routeVoice(req, res);
      }
      if (url.pathname === "/api/pages" || url.pathname === "/api/canvas") {
        const qAction = url.searchParams.get("action");
        const fallback = url.pathname === "/api/canvas" ? "canvas_list" : "page_list";
        return require("../../api/_pages-http.js").handle(req, res, { defaultAction: qAction || fallback, local: true });
      }
      if (url.pathname === "/api/cards") {
        const qAction = url.searchParams.get("action");
        return require("../../api/_cards-http.js").handle(req, res, { defaultAction: qAction || "card_list", local: true });
      }
      if (url.pathname === "/api/devices" || url.pathname === "/api/onboarding" || url.pathname === "/api/mobile") {
        const qAction = url.searchParams.get("action");
        const fallback = url.pathname === "/api/onboarding" ? "onboarding_get"
          : url.pathname === "/api/mobile" ? "mobile_caps"
          : "device_list";
        return require("../../api/_devices-http.js").handle(req, res, { defaultAction: qAction || fallback, local: true });
      }
      const stream = url.pathname.match(/^\/api\/stream\/([^/]+)$/);
      if (req.method === "GET" && stream) {
        return attachStream(runtime, req, res, decodeURIComponent(stream[1]), url.searchParams.get("tenant_id") || tenantOf(req));
      }
      if (req.method === "POST" && url.pathname === "/api/tasks") {
        const body = await readBody(req);
        const started = await runtime.start(Object.assign({}, body, { tenantId: tenantOf(req, body) }));
        return send(res, 200, { ok: true, taskId: started.task.id, status: started.task.status });
      }
      if (req.method === "POST" && (url.pathname === "/api/control" || url.pathname === "/api/approvals")) {
        const body = await readBody(req);
        if (url.pathname === "/api/approvals" && (body.action === "list" || !body.op)) {
          const rows = await runtime.store.listApprovals(tenantOf(req, body), body.state || "pending");
          return send(res, 200, { ok: true, approvals: rows, timeoutMs: MACHINE.DEFAULT_TIMEOUT_MS });
        }
        return send(res, 200, await control(runtime, body, tenantOf(req, body)));
      }
      if (req.method === "GET" && url.pathname === "/api/approvals") {
        const rows = await runtime.store.listApprovals(tenantOf(req), url.searchParams.get("state") || "pending");
        return send(res, 200, { ok: true, approvals: rows });
      }
      return send(res, 404, { ok: false, error: "not_found" });
    } catch (e) {
      return send(res, 500, { ok: false, error: String(e && e.message || e) });
    }
  });
  server.on("upgrade", (req, socket) => {
    const url = new URL(req.url, "http://127.0.0.1");
    if (url.pathname === "/api/devices") {
      const AUTH = require("../../packages/devices/auth.js");
      Promise.resolve(AUTH.verifyDeviceRequest(req, "")).then((checked) => {
        if (!checked || !checked.ok) {
          try {
            socket.write("HTTP/1.1 401 Unauthorized\r\nConnection: close\r\nContent-Type: application/json\r\n\r\n" + JSON.stringify({ ok: false, error: (checked && checked.error) || "device_auth_required" }));
          } catch (e) {}
          socket.destroy();
          return;
        }
        handleUpgrade(req, socket, async (body, rawText) => {
          const DEVICES = require("../../packages/devices/index.js");
          const frame = await AUTH.verifyDeviceFrame(body, rawText || "");
          if (!frame.ok) return { ok: false, error: frame.error };
          if ((body && body.op) === "heartbeat") return DEVICES.heartbeat(frame, body);
          return DEVICES.pollCommands(frame);
        });
      }).catch(() => { try { socket.destroy(); } catch (e) {} });
      return;
    }
    if (url.pathname !== "/api/control") { socket.destroy(); return; }
    handleUpgrade(req, socket, (body) => control(runtime, body, tenantOf(req, body)));
  });
  server.runtime = runtime;
  return server;
}

if (require.main === module) {
  const port = Number(process.env.TED_RUNTIME_PORT || process.env.PORT || 8787);
  const runtime = createRuntime({
    kind: process.env.TED_RUNTIME_STORE || (process.env.DATABASE_URL || process.env.TED_RUNTIME_PG === "1" ? "postgres" : "file"),
    hooks: {
      chat: async (ctx) => {
        const input = ctx.task.input || {};
        const last = (input.messages || []).filter((m) => m && m.role === "user").slice(-1)[0];
        return { ok: true, text: last && last.text ? String(last.text) : "Готово." };
      }
    }
  });
  const server = createServer({ runtime });
  server.listen(port, () => {
    runtime.recover().catch(() => null);
    const ENGINE = require("../../packages/routines/index.js");
    setInterval(() => { ENGINE.tick(null, new Date()).catch(() => null); }, 30000).unref();
    process.stdout.write("ted-runtime listening on " + port + " adapter=" + runtime.adapter.name + "\n");
  });
}

module.exports = { createServer, routeVoice };
