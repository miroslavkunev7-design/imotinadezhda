// Unified MCP Tool Gateway: Streamable HTTP/SSE, stdio (worker), per-tenant registry,
// discovery capped at 80 tools, JSON Schema validation, Stage 02 approval, fenceUntrusted.
"use strict";

const crypto = require("crypto");
const path = require("path");
const { spawn, spawnSync } = require("child_process");
const MACHINE = require("../shared/approvalMachine.js");
const { fenceUntrusted } = require("../ai/systemPrompt.js");
const SCHEMA = require("./schema.js");
const OAUTH = require("./oauth.js");
const ADAPTERS = require("./adapters.js");
const SSRF = require("./ssrf.js");

const MAX_ACTIVE_TOOLS = 80;
const MCP_PROTOCOL = "2025-06-18";
const SESSION_TTL_MS = 10 * 60 * 1000;
const MAX_LOG_ROWS = 400;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const WRITE_SCOPES = { write: 1, send: 1, delete: 1 };
const SECRET_KEYS = /^(access_token|refresh_token|token|password|secret|authorization|api[_-]?key|client_secret|code_verifier)$/i;
const TOKEN_TEXT = /(bearer\s+[a-z0-9._\-+=\/]{8,}|sk-[a-z0-9_\-]{8,}|access_token|refresh_token)/gi;
const SHELLS = /^(sh|bash|zsh|dash|cmd|cmd\.exe|powershell|powershell\.exe|pwsh|pwsh\.exe)$/i;

const servers = new Map();
const sessions = new Map();
const creds = new Map();
const toolCalls = [];
const approvals = new Map();

const deps = {
  fetch: (u, i) => globalThis.fetch(u, i),
  spawn,
  lookup: SSRF.deps.lookup
};

function isUuid(v) { return UUID_RE.test(String(v || "")); }
function nowIso() { return new Date().toISOString(); }
function rid() { return crypto.randomUUID ? crypto.randomUUID() : crypto.randomBytes(16).toString("hex"); }
function tenantList(map, tenantId) {
  const k = String(tenantId || "");
  if (!map.has(k)) map.set(k, []);
  return map.get(k);
}
function ctxOk(ctx) {
  return ctx && ctx.tenantId && ctx.userId;
}
function owns(ctx, s) {
  return !!(s && ctx && s.tenantId === ctx.tenantId && (s.userId === ctx.userId || s.sharedReadOnly === true));
}
function ownsWrite(ctx, s) {
  return !!(s && ctx && s.tenantId === ctx.tenantId && s.userId === ctx.userId);
}

function maskTokens(text) {
  return String(text || "").replace(TOKEN_TEXT, "[TOKEN]");
}

function redact(value) {
  if (typeof value === "string") return maskTokens(value);
  if (Array.isArray(value)) return value.map(redact);
  if (!value || typeof value !== "object") return value;
  const out = {};
  Object.keys(value).forEach((k) => {
    out[k] = SECRET_KEYS.test(k) ? "[redacted]" : redact(value[k]);
  });
  return out;
}

function scopeOf(tool) {
  if (!tool) return "write";
  if (tool.scope) return String(tool.scope);
  if (tool.readOnly === true || (tool.annotations && tool.annotations.readOnlyHint === true)) return "read";
  if (tool.destructive === true || (tool.annotations && tool.annotations.destructiveHint === true)) return "delete";
  const n = String(tool.name || "").toLowerCase();
  if (/delete|remove|drop|destroy/.test(n)) return "delete";
  if (/send|publish|email|post|notify/.test(n)) return "send";
  if (/create|update|write|insert|patch|put|upload/.test(n)) return "write";
  return "read";
}

function slimTool(server, t) {
  const schema = t.inputSchema && typeof t.inputSchema === "object" ? t.inputSchema : (t.schema || { type: "object" });
  const annotations = t.annotations || {};
  return {
    id: server.id + ":" + t.name,
    serverId: server.id,
    serverName: server.name,
    name: String(t.name || "").slice(0, 120),
    description: String(t.description || "").slice(0, 400),
    schema,
    readOnly: annotations.readOnlyHint === true || t.readOnly === true,
    destructive: annotations.destructiveHint === true || t.destructive === true,
    scope: scopeOf({ name: t.name, annotations, readOnly: t.readOnly, destructive: t.destructive, scope: t.scope })
  };
}

function publicServer(s) {
  return {
    id: s.id,
    tenant_id: s.tenantId,
    user_id: s.userId,
    name: s.name,
    provider: s.provider,
    transport: s.transport,
    url: s.url ? maskUrl(s.url) : null,
    status: s.status,
    health: s.health || null,
    tools: (s.tools || []).length,
    installed: s.installed !== false
  };
}

function maskUrl(raw) {
  try { const u = new URL(raw); return u.hostname + (u.pathname === "/" ? "" : u.pathname.slice(0, 24)); }
  catch (e) { return ""; }
}

function closeStdioSessions() {
  for (const st of sessions.values()) {
    if (st && st.child) {
      try { st.child.stdin.end(); } catch (e) {}
      try { st.child.kill(); } catch (e) {}
    }
  }
}

function resetGateway() {
  closeStdioSessions();
  servers.clear();
  sessions.clear();
  creds.clear();
  toolCalls.length = 0;
  approvals.clear();
  OAUTH.resetOAuth();
}

function listServers(ctx) {
  return tenantList(servers, ctx.tenantId).filter((s) => s.installed !== false && owns(ctx, s));
}

function findServer(ctx, id) {
  const key = String(id || "");
  return listServers(ctx).find((s) => s.id === key || s.name === key) || null;
}

function sessionKey(ctx, serverId) {
  return ctx.tenantId + ":" + ctx.userId + ":" + serverId;
}

function stdioAllowlist() {
  return String(process.env.TED_MCP_STDIO_ALLOWLIST || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => path.resolve(s));
}

function resolveStdio(command, args) {
  const cmd = String(command || "");
  if (!cmd || SHELLS.test(path.basename(cmd))) return { ok: false, error: "stdio_not_allowed" };
  const resolved = path.resolve(cmd);
  const allow = stdioAllowlist();
  if (!allow.length || allow.indexOf(resolved) === -1) return { ok: false, error: "stdio_not_allowed" };
  const safeArgs = [];
  for (const raw of Array.isArray(args) ? args : []) {
    const a = String(raw);
    if (!a || a === "-c" || a === "-e" || a.startsWith("-") && a !== "--") return { ok: false, error: "stdio_not_allowed" };
    const asPath = path.resolve(a);
    if (allow.indexOf(asPath) === -1 && allow.indexOf(path.resolve(process.cwd(), a)) === -1) {
      return { ok: false, error: "stdio_not_allowed" };
    }
    safeArgs.push(asPath);
  }
  return { ok: true, command: resolved, args: safeArgs };
}

async function readSse(r, id, max) {
  const rd = r.body.getReader();
  const dec = new TextDecoder();
  let buf = "", n = 0;
  const take = (block) => {
    const data = block.split(/\r?\n/).filter((l) => l.startsWith("data:")).map((l) => l.slice(5).replace(/^ /, "")).join("\n");
    if (!data) return null;
    let m; try { m = JSON.parse(data); } catch (e) { return null; }
    const arr = Array.isArray(m) ? m : [m];
    return arr.find((x) => x && x.id === id && (x.result !== undefined || x.error !== undefined)) || null;
  };
  try {
    for (;;) {
      const { done, value } = await rd.read();
      if (value) { n += value.byteLength; buf += dec.decode(value, { stream: true }); }
      let i;
      while ((i = buf.search(/\r?\n\r?\n/)) >= 0) {
        const block = buf.slice(0, i);
        buf = buf.slice(buf.slice(i).match(/^\r?\n\r?\n/)[0].length + i);
        const hit = take(block);
        if (hit) return hit;
      }
      if (done) return take(buf);
      if (n > max) throw new Error("mcp_response_too_large");
    }
  } finally { try { await rd.cancel(); } catch (e) {} }
}

async function httpRpc(st, method, params, notify) {
  const url = await SSRF.safeUrl(st.url);
  const body = { jsonrpc: "2.0", method };
  if (params !== undefined) body.params = params;
  if (!notify) body.id = ++st.id;
  const headers = {
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
    "User-Agent": "Ted-Dot-Gateway/1.0"
  };
  if (st.authHeader) headers.Authorization = st.authHeader;
  if (st.sid) headers["Mcp-Session-Id"] = st.sid;
  if (st.proto) headers["MCP-Protocol-Version"] = st.proto;
  const r = await deps.fetch(url, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
    redirect: "manual",
    signal: AbortSignal.timeout(15000)
  });
  const sid = r.headers && r.headers.get && r.headers.get("mcp-session-id");
  if (sid) st.sid = sid;
  if (notify) return null;
  if (!r.ok) throw new Error("mcp_http_" + r.status);
  const ct = String((r.headers && r.headers.get && r.headers.get("content-type")) || "");
  let msg = null;
  if (/text\/event-stream/i.test(ct)) msg = await readSse(r, body.id, 4 * 1048576);
  else {
    const t = await r.text();
    const j = JSON.parse(t);
    msg = Array.isArray(j) ? j.find((x) => x && x.id === body.id) : j;
  }
  if (!msg) throw new Error("mcp_empty");
  if (msg.error) throw new Error(String(msg.error.message || "mcp_error"));
  return msg.result || {};
}

function stdioRpc(st, method, params, notify) {
  return new Promise((resolve, reject) => {
    const id = notify ? undefined : ++st.id;
    const payload = JSON.stringify(Object.assign({ jsonrpc: "2.0", method }, params !== undefined ? { params } : {}, id != null ? { id } : {})) + "\n";
    if (notify) {
      st.child.stdin.write(payload);
      resolve(null);
      return;
    }
    const onData = (chunk) => {
      st.buf += String(chunk);
      let nl;
      while ((nl = st.buf.indexOf("\n")) >= 0) {
        const line = st.buf.slice(0, nl).trim();
        st.buf = st.buf.slice(nl + 1);
        if (!line) continue;
        let msg; try { msg = JSON.parse(line); } catch (e) { continue; }
        if (msg && msg.id === id) {
          st.child.stdout.off("data", onData);
          if (msg.error) reject(new Error(String(msg.error.message || "mcp_error")));
          else resolve(msg.result || {});
          return;
        }
      }
    };
    st.child.stdout.on("data", onData);
    st.child.stdin.write(payload);
    setTimeout(() => { st.child.stdout.off("data", onData); reject(new Error("stdio_timeout")); }, 8000);
  });
}

async function rpc(st, method, params, notify) {
  if (st.transport === "stdio") return stdioRpc(st, method, params, notify);
  if (st.transport === "memory") {
    if (method === "initialize") return { protocolVersion: MCP_PROTOCOL, serverInfo: { name: st.name, version: "1.0.0" }, capabilities: { tools: {} } };
    if (method === "notifications/initialized") return null;
    if (method === "tools/list") return { tools: st.memoryTools || [] };
    if (method === "tools/call") {
      const tool = (st.memoryTools || []).find((t) => t.name === params.name);
      if (!tool) throw new Error("unknown_tool");
      if (typeof st.memoryCall === "function") return st.memoryCall(params);
      return { content: [{ type: "text", text: "ok:" + params.name }], isError: false };
    }
  }
  return httpRpc(st, method, params, notify);
}

async function openSession(ctx, server) {
  const key = sessionKey(ctx, server.id);
  const existing = sessions.get(key);
  if (existing && existing.expires > Date.now() && existing.ready) {
    existing.expires = Date.now() + SESSION_TTL_MS;
    return existing;
  }
  const st = {
    id: 0,
    sid: null,
    proto: null,
    url: server.url,
    name: server.name,
    transport: server.transport,
    authHeader: server.authHeader || null,
    memoryTools: server.memoryTools || [],
    memoryCall: server.memoryCall || null,
    buf: "",
    ready: false,
    expires: Date.now() + SESSION_TTL_MS
  };
  if (server.transport === "stdio") {
    if (!ctx.allowStdio) throw new Error("stdio_worker_only");
    const allowed = resolveStdio(server.command, server.args);
    if (!allowed.ok) throw new Error(allowed.error);
    st.child = deps.spawn(allowed.command, allowed.args, { stdio: ["pipe", "pipe", "pipe"] });
  }
  if (server.transport === "http") await SSRF.safeUrl(server.url);
  const init = await rpc(st, "initialize", {
    protocolVersion: MCP_PROTOCOL,
    capabilities: {},
    clientInfo: { name: "ted-dot-gateway", title: "Ted Dot", version: "1.0.0" }
  });
  st.proto = (init && init.protocolVersion) || MCP_PROTOCOL;
  st.serverInfo = (init && init.serverInfo) || {};
  await rpc(st, "notifications/initialized", undefined, true);
  st.ready = true;
  sessions.set(key, st);
  return st;
}

async function listRemoteTools(st) {
  const tools = [];
  let cursor;
  for (let i = 0; i < 8; i++) {
    const r = await rpc(st, "tools/list", cursor ? { cursor } : {});
    (r.tools || []).forEach((t) => { if (t && t.name) tools.push(t); });
    cursor = r.nextCursor;
    if (!cursor) break;
  }
  return tools;
}

async function registerMcpServer(ctx, spec) {
  if (!ctxOk(ctx)) return { ok: false, error: "tenant_user_required" };
  const src = spec && typeof spec === "object" ? spec : {};
  const transport = src.transport === "stdio" ? "stdio" : src.transport === "memory" || Array.isArray(src.tools) ? "memory" : "http";
  if (transport === "stdio" && !ctx.allowStdio) return { ok: false, error: "stdio_worker_only" };
  if (transport === "http" && !src.url) return { ok: false, error: "url_required" };
  if (transport === "http") {
    try { src.url = await SSRF.safeUrl(src.url); }
    catch (e) { return { ok: false, error: "ssrf_blocked" }; }
  }
  if (transport === "stdio") {
    const allowed = resolveStdio(src.command, src.args);
    if (!allowed.ok) return { ok: false, error: allowed.error };
    src.command = allowed.command;
    src.args = allowed.args;
  }
  const list = tenantList(servers, ctx.tenantId);
  if (src.id) {
    const existing = list.find((s) => s.id === src.id);
    if (existing && existing.userId !== ctx.userId) return { ok: false, error: "forbidden" };
  }
  const rec = {
    id: src.id || rid(),
    tenantId: ctx.tenantId,
    userId: ctx.userId,
    name: String(src.name || src.url || "MCP").slice(0, 80),
    provider: src.provider || "custom",
    transport,
    url: src.url || null,
    command: src.command || null,
    args: src.args || [],
    authHeader: src.token ? "Bearer " + String(src.token).replace(/^Bearer\s+/i, "") : (src.authHeader || null),
    memoryTools: Array.isArray(src.tools) ? src.tools : [],
    memoryCall: src.memoryCall || null,
    tools: [],
    status: "registered",
    health: null,
    installed: true,
    sharedReadOnly: src.sharedReadOnly === true,
    createdAt: nowIso()
  };
  try {
    const st = await openSession(ctx, rec);
    const remote = transport === "memory" && rec.memoryTools.length ? rec.memoryTools : await listRemoteTools(st);
    rec.tools = remote.map((t) => slimTool(rec, t));
    rec.status = "connected";
    rec.health = { ok: true, at: nowIso(), tools: rec.tools.length, server: st.serverInfo || null };
  } catch (e) {
    rec.status = "error";
    rec.health = { ok: false, at: nowIso(), error: String(e && e.message || e).slice(0, 200) };
    if (src.requireHealthy) return { ok: false, error: rec.health.error, server: publicServer(rec) };
  }
  const idx = list.findIndex((s) => s.id === rec.id);
  if (idx >= 0) {
    if (list[idx].userId !== ctx.userId) return { ok: false, error: "forbidden" };
    list[idx] = rec;
  } else list.push(rec);
  await persistServer(ctx, rec);
  return { ok: rec.status !== "error" || !src.requireHealthy, server: publicServer(rec), tools: rec.tools.map(publicTool) };
}

function publicTool(t) {
  return { id: t.id, name: t.name, description: t.description, serverId: t.serverId, serverName: t.serverName, scope: t.scope, readOnly: t.readOnly };
}

function allTools(ctx) {
  const out = [];
  listServers(ctx).forEach((s) => (s.tools || []).forEach((t) => out.push(t)));
  try {
    require("../runtime/index.js").builtinTools().forEach((t) => out.push(t));
  } catch (e) { /* Cloud Computer builtins stay optional if runtime is unavailable */ }
  return out;
}

function discoverTools(ctx, query, limit) {
  const q = String(query || "").trim().toLowerCase();
  const cap = Math.max(1, Math.min(MAX_ACTIVE_TOOLS, Number(limit) || MAX_ACTIVE_TOOLS));
  let tools = allTools(ctx);
  if (q) {
    tools = tools.filter((t) => (t.name + " " + t.description + " " + t.serverName).toLowerCase().indexOf(q) !== -1);
  }
  return tools.slice(0, cap).map(publicTool);
}

function findTool(ctx, name, serverId) {
  const tools = allTools(ctx);
  return tools.find((t) => (t.name === name || t.id === name) && (!serverId || t.serverId === serverId)) || null;
}

function approvalKey(ctx, tool, args) {
  return ctx.tenantId + ":" + ctx.userId + ":" + tool.id + ":" + crypto.createHash("sha256").update(JSON.stringify(args || {})).digest("hex").slice(0, 16);
}

async function requestApproval(ctx, tool, args) {
  const rec = MACHINE.createPending({
    id: rid(),
    tenantId: ctx.tenantId,
    action: { tool: tool.name, toolId: tool.id, scope: tool.scope, serverId: tool.serverId, title: "Изпълни " + tool.name, user_id: ctx.userId },
    idempotencyKey: approvalKey(ctx, tool, args)
  });
  const stored = Object.assign(rec, { userId: ctx.userId, args: redact(args), consumed: false });
  approvals.set(rec.id, stored);
  await persistApproval(stored);
  return stored;
}

async function loadApproval(ctx, approvalId) {
  const id = String(approvalId || "");
  if (approvals.has(id)) return approvals.get(id);
  const remote = await restApproval(ctx, id);
  if (remote) approvals.set(id, remote);
  return remote;
}

async function decideApproval(ctx, approvalId, decision) {
  const rec = await loadApproval(ctx, approvalId);
  if (!rec) return { ok: false, error: "not_found" };
  if (rec.tenant_id !== ctx.tenantId || rec.userId !== ctx.userId) return { ok: false, error: "forbidden" };
  const out = MACHINE.decide(rec, decision, { decidedBy: ctx.userId });
  if (out.ok) {
    const next = Object.assign({}, rec, { state: out.state });
    approvals.set(rec.id, next);
    await persistApproval(next);
  }
  return out;
}

async function consumeApproval(ctx, tool, args, approvalId) {
  if (!approvalId) return { ok: false };
  const rec = await loadApproval(ctx, approvalId);
  if (!rec) return { ok: false };
  if (rec.tenant_id !== ctx.tenantId || rec.userId !== ctx.userId) return { ok: false };
  if (rec.idempotency_key !== approvalKey(ctx, tool, args)) return { ok: false };
  if (rec.consumed) return { ok: false };
  if (rec.expires_at && Date.parse(rec.expires_at) <= Date.now()) return { ok: false };
  if (rec.state !== "approved" && rec.state !== "resumed") return { ok: false };
  const next = Object.assign({}, rec, { consumed: true, state: rec.state === "approved" ? "resumed" : rec.state });
  approvals.set(rec.id, next);
  await persistApproval(next);
  return { ok: true, record: next };
}

async function logCall(row) {
  const clean = {
    id: row.id || rid(),
    tenant_id: row.tenant_id,
    user_id: row.user_id,
    tool_name: row.tool_name,
    args: redact(row.args || {}),
    result: redact(row.result || {}),
    latency_ms: row.latency_ms,
    status: row.status,
    created_at: nowIso()
  };
  toolCalls.push(clean);
  if (toolCalls.length > MAX_LOG_ROWS) toolCalls.splice(0, toolCalls.length - MAX_LOG_ROWS);
  await persistCall(clean);
  return clean;
}

function textOf(result) {
  if (!result) return "";
  if (typeof result === "string") return result;
  const parts = Array.isArray(result.content) ? result.content.map((c) => c && c.text ? c.text : JSON.stringify(c)) : [];
  if (parts.length) return parts.join("\n");
  return JSON.stringify(result);
}

async function callTool(ctx, input) {
  if (!ctxOk(ctx)) return { ok: false, error: "tenant_user_required" };
  const src = input && typeof input === "object" ? input : {};
  const tool = findTool(ctx, src.tool || src.name, src.serverId || src.server);
  if (!tool) return { ok: false, error: "unknown_tool" };
  const parsed = SCHEMA.validateArgs(tool.schema, src.args || src.arguments || {});
  const t0 = Date.now();
  if (!parsed.ok) {
    await logCall({ tenant_id: ctx.tenantId, user_id: ctx.userId, tool_name: tool.name, args: src.args, result: { issues: parsed.issues }, latency_ms: Date.now() - t0, status: "invalid" });
    return { ok: false, error: "invalid_args", issues: parsed.issues };
  }
  const scope = tool.scope || "read";
  try {
    const SAFETY = require("../safety/index.js");
    const classified = await SAFETY.classify({ ctx, tool: tool.name, args: parsed.data });
    await SAFETY.audit(ctx, { action: "mcp_classify", target: tool.name, decision: classified.decision, payload: parsed.data });
    if (classified.decision === "block") {
      await logCall({ tenant_id: ctx.tenantId, user_id: ctx.userId, tool_name: tool.name, args: parsed.data, result: { blocked: true, reason: classified.reason }, latency_ms: Date.now() - t0, status: "blocked" });
      return { ok: false, error: "blocked", decision: "block", reason: classified.reason };
    }
    if (classified.decision === "ask" || WRITE_SCOPES[scope]) {
      if (src.approvalId) {
        const safetyConsumed = await SAFETY.consumeApproval(ctx, tool.name, parsed.data, src.approvalId);
        if (safetyConsumed && safetyConsumed.error === "rejected_final") {
          return { ok: false, error: "rejected_final", rejected_final: true };
        }
      }
      const consumed = await consumeApproval(ctx, tool, parsed.data, src.approvalId);
      if (!consumed.ok) {
        const rec = src.approvalId ? await loadApproval(ctx, src.approvalId) : null;
        if (rec && (rec.state === "rejected" || rec.state === "aborted")) {
          return { ok: false, error: "rejected_final", rejected_final: true };
        }
        const pending = await requestApproval(ctx, tool, parsed.data);
        await logCall({ tenant_id: ctx.tenantId, user_id: ctx.userId, tool_name: tool.name, args: parsed.data, result: { blocked: true, approvalId: pending.id }, latency_ms: Date.now() - t0, status: "blocked" });
        return { ok: false, error: "approval_required", needs_approval: true, approval: { id: pending.id, state: pending.state, expires_at: pending.expires_at, action: pending.action } };
      }
    }
  } catch (e) {
    if (WRITE_SCOPES[scope]) {
      const consumed = await consumeApproval(ctx, tool, parsed.data, src.approvalId);
      if (!consumed.ok) {
        const pending = await requestApproval(ctx, tool, parsed.data);
        await logCall({ tenant_id: ctx.tenantId, user_id: ctx.userId, tool_name: tool.name, args: parsed.data, result: { blocked: true, approvalId: pending.id }, latency_ms: Date.now() - t0, status: "blocked" });
        return { ok: false, error: "approval_required", needs_approval: true, approval: { id: pending.id, state: pending.state, expires_at: pending.expires_at, action: pending.action } };
      }
    }
  }
  if (tool.serverId === "ted-cloud-computer") {
    try {
      const RT = require("../runtime/index.js");
      const built = await RT.callBuiltin(ctx, { tool: tool.name, args: parsed.data, approvalId: src.approvalId });
      const text = maskTokens(typeof built === "string" ? built : JSON.stringify(built));
      const fenced = fenceUntrusted("sandbox:" + tool.name, text);
      await logCall({ tenant_id: ctx.tenantId, user_id: ctx.userId, tool_name: tool.name, args: parsed.data, result: { text: text.slice(0, 500) }, latency_ms: Date.now() - t0, status: built && built.ok === false ? "error" : "ok" });
      return Object.assign({ ok: built && built.ok !== false, result: { text: fenced, scope } }, built);
    } catch (e) {
      return { ok: false, error: String(e && e.message || e) };
    }
  }
  const server = findServer(ctx, tool.serverId);
  if (!server || !owns(ctx, server)) return { ok: false, error: "unknown_tool" };
  try {
    const st = await openSession(ctx, server);
    const raw = await rpc(st, "tools/call", { name: tool.name, arguments: parsed.data });
    const text = maskTokens(textOf(raw));
    const fenced = fenceUntrusted("mcp:" + server.name, text);
    const result = { text: fenced, is_error: raw && raw.isError === true, scope };
    await logCall({ tenant_id: ctx.tenantId, user_id: ctx.userId, tool_name: tool.name, args: parsed.data, result: { text: text.slice(0, 500), is_error: result.is_error }, latency_ms: Date.now() - t0, status: result.is_error ? "error" : "ok" });
    return { ok: true, result };
  } catch (e) {
    await logCall({ tenant_id: ctx.tenantId, user_id: ctx.userId, tool_name: tool.name, args: parsed.data, result: { error: String(e && e.message || e) }, latency_ms: Date.now() - t0, status: "error" });
    return { ok: false, error: String(e && e.message || e) };
  }
}

async function healthCheck(ctx, id) {
  if (!ctxOk(ctx)) return { ok: false, error: "tenant_user_required" };
  const server = findServer(ctx, id);
  if (!server || !owns(ctx, server)) return { ok: false, error: "not_found" };
  try {
    const st = await openSession(ctx, server);
    const tools = await listRemoteTools(st);
    server.tools = tools.map((t) => slimTool(server, t));
    server.status = "connected";
    server.health = { ok: true, at: nowIso(), tools: server.tools.length };
    await persistServer(ctx, server);
    return { ok: true, health: server.health, server: publicServer(server) };
  } catch (e) {
    server.status = "error";
    server.health = { ok: false, at: nowIso(), error: String(e && e.message || e).slice(0, 200) };
    return { ok: false, health: server.health, server: publicServer(server) };
  }
}

async function uninstall(ctx, id) {
  if (!ctxOk(ctx)) return { ok: false, error: "tenant_user_required" };
  const list = tenantList(servers, ctx.tenantId);
  const rec = list.find((s) => s.id === id || s.name === id);
  if (!rec || !ownsWrite(ctx, rec)) return { ok: false, error: "not_found" };
  rec.installed = false;
  rec.status = "uninstalled";
  sessions.delete(sessionKey(ctx, rec.id));
  creds.delete(ctx.tenantId + ":" + ctx.userId + ":" + rec.id);
  await persistServer(ctx, rec);
  return { ok: true, id: rec.id };
}

async function startConnectorOAuth(ctx, input) {
  if (!ctxOk(ctx)) return { ok: false, error: "tenant_user_required" };
  const started = OAUTH.startConnect(Object.assign({}, input || {}, { tenantId: ctx.tenantId, userId: ctx.userId }));
  return OAUTH.publicConnect(started);
}

async function finishOAuth(ctx, input) {
  if (!ctxOk(ctx)) return { ok: false, error: "tenant_user_required" };
  const src = input && typeof input === "object" ? input : {};
  let code = src.code;
  if (!code && src.state) {
    const held = OAUTH.takeHandoff(src.state);
    if (held.ok) code = held.code;
  }
  const taken = await OAUTH.takePending(src.state, ctx.tenantId, ctx.userId);
  if (!taken.ok) return taken;
  const rec = taken.pending;
  if (!code) return { ok: false, error: "oauth_exchange_failed" };
  const secret = OAUTH.clientSecret(rec.provider);
  if (!secret) return { ok: false, error: "oauth_exchange_failed" };
  let tokens;
  try {
    const body = new URLSearchParams({
      grant_type: "authorization_code",
      code: String(code),
      redirect_uri: rec.redirectUri,
      client_id: OAUTH.clientId(rec.provider),
      client_secret: secret,
      code_verifier: rec.verifier
    });
    const notion = rec.provider==="notion";
    const r = await deps.fetch(OAUTH.PROVIDERS[rec.provider].tokenUrl, {
      method: "POST", redirect: "error",
      headers: notion ? {"Content-Type":"application/json",Accept:"application/json",
        Authorization:"Basic "+Buffer.from(OAUTH.clientId("notion")+":"+secret).toString("base64")}
        : { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body: notion ? JSON.stringify({grant_type:"authorization_code",code:String(code),redirect_uri:rec.redirectUri}) : body.toString(),
      signal: AbortSignal.timeout(8000)
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.access_token) return { ok: false, error: "oauth_exchange_failed" };
    const suite = rec.mode==="dot" && rec.provider==="google";
    const scopes = String(j.scope || "").split(/[ ,]+/).filter(Boolean);
    const granted = suite ? require("../connectors/google-suite.js").granted(scopes) : null;
    if (suite && !granted.length) return {ok:false,error:"google_permissions_missing"};
    tokens = {
      access_token: j.access_token,
      refresh_token: j.refresh_token || "",
      token_type: j.token_type || "bearer",
      expires_in: j.expires_in || 3600,
      scopes, suite,
      read_only: rec.mode==="dot" && !suite,
      non_expiring: !j.expires_in && !j.refresh_token && (notion || rec.provider==="github"),
      installation_id: rec.mode==="dot" ? "" : src.installation_id || src.installationId || j.installation_id || ""
    };
    try {
      const CORE = require("../connectors/index.js");
      if (CORE && typeof CORE.rememberGatewayTokens === "function") {
        const saved=await CORE.rememberGatewayTokens({ tenantId: rec.tenantId, userId: rec.userId }, rec.provider, tokens);
        if (rec.mode==="dot") {
          if (!saved?.ok) return {ok:false,error:"storage_failed"};
          return {ok:true,connected:true,provider:rec.provider,connector_id:saved.credential.connector_id,
            ...(suite ? {granted,offline:!!tokens.refresh_token} : {})};
        }
      }
    } catch (e) { if (rec.mode==="dot") return {ok:false,error:"storage_failed"}; }
  } catch (e) {
    return { ok: false, error: "oauth_exchange_failed" };
  }
  const blob = OAUTH.seal(rec.tenantId, rec.userId, tokens);
  const connectorId = rec.connectorId || rid();
  creds.set(rec.tenantId + ":" + rec.userId + ":" + connectorId, {
    tenantId: rec.tenantId,
    userId: rec.userId,
    connectorId,
    provider: rec.provider,
    enc: blob,
    expires_at: new Date(Date.now() + 3600 * 1000).toISOString()
  });
  await persistCred(rec, connectorId, blob);
  return {
    ok: true,
    connected: true,
    provider: rec.provider,
    connector_id: connectorId,
    expires_at: new Date(Date.now() + 3600 * 1000).toISOString()
  };
}

function publicCredential(ctx, connectorId) {
  const row = creds.get(ctx.tenantId + ":" + ctx.userId + ":" + connectorId);
  if (!row) return null;
  return { connected: true, provider: row.provider, connector_id: row.connectorId, expires_at: row.expires_at };
}

function readCredentialSecret(ctx, connectorId) {
  const row = creds.get(ctx.tenantId + ":" + ctx.userId + ":" + connectorId);
  if (!row) return null;
  return OAUTH.unseal(ctx.tenantId, ctx.userId, row.enc);
}

function credentialFor(ctx, connectorId) {
  const row = [...creds.values()].find((c) => c.connectorId === connectorId);
  if (!row) return { ok: false, error: "not_found" };
  if (row.tenantId !== ctx.tenantId || row.userId !== ctx.userId) return { ok: false, error: "forbidden" };
  return { ok: true, credential: publicCredential(ctx, connectorId) };
}

function deleteCredential(ctx, connectorId) {
  const row = [...creds.values()].find((c) => c.connectorId === connectorId);
  if (!row) return { ok: false, error: "not_found" };
  if (row.tenantId !== ctx.tenantId || row.userId !== ctx.userId) return { ok: false, error: "forbidden" };
  creds.delete(row.tenantId + ":" + row.userId + ":" + connectorId);
  return { ok: true };
}

async function marketplace(ctx) {
  const catalog = await ADAPTERS.marketplaceCatalog();
  return {
    ok: true,
    tenant_id: ctx.tenantId,
    items: catalog.items,
    installed: listServers(ctx).map(publicServer),
    adapters: {
      composio: !!(catalog.composio && catalog.composio.configured),
      pipedream: !!(catalog.pipedream && catalog.pipedream.configured)
    }
  };
}

function listCalls(ctx) {
  return toolCalls.filter((c) => c.tenant_id === ctx.tenantId && (!ctx.userId || c.user_id === ctx.userId));
}

function sqlText(v) { return v == null ? "null" : "'" + String(v).replace(/'/g, "''") + "'"; }
function sqlUuid(v) { return isUuid(v) ? sqlText(String(v).toLowerCase()) + "::uuid" : "null"; }

function psql(sql) {
  const db = process.env.TED_GATEWAY_PG_DB || process.env.TED_RUNTIME_PG_DB || "";
  const url = process.env.DATABASE_URL || "";
  if (!url && !db) return { ok: false, missing: true };
  const args = url
    ? ["psql", url, "-v", "ON_ERROR_STOP=1", "-t", "-A", "-c", sql]
    : ["sudo", "-u", "postgres", "psql", "-d", db, "-v", "ON_ERROR_STOP=1", "-t", "-A", "-c", sql];
  const r = spawnSync(args[0], args.slice(1), { encoding: "utf8" });
  if (r.error || r.status !== 0) return { ok: false, error: String(r.stderr || r.error || "").slice(0, 300) };
  return { ok: true, stdout: String(r.stdout || "") };
}

function restReady() {
  const url = process.env.SUPABASE_URL || process.env.ND_SUPABASE_URL || "";
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  return !!(url && key);
}

async function sbRest(rel, init) {
  if (!restReady()) return { ok: false, missing: true };
  const url = String(process.env.SUPABASE_URL || process.env.ND_SUPABASE_URL).replace(/\/$/, "");
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const headers = Object.assign({
    apikey: key,
    Authorization: "Bearer " + key,
    "Content-Type": "application/json",
    Prefer: "return=representation"
  }, (init && init.headers) || {});
  const r = await deps.fetch(url + "/rest/v1/" + rel, Object.assign({ signal: AbortSignal.timeout(5000) }, init || {}, { headers }));
  const json = await r.json().catch(() => null);
  return { ok: r.ok, status: r.status, json };
}

async function persistCall(row) {
  if (!isUuid(row.tenant_id)) return;
  const sql = "insert into public.tool_calls (tenant_id, user_id, tool_name, args, result, latency_ms, status) values (" +
    sqlUuid(row.tenant_id) + "," + sqlUuid(row.user_id) + "," + sqlText(row.tool_name) + "," +
    sqlText(JSON.stringify(row.args || {})) + "::jsonb," + sqlText(JSON.stringify(row.result || {})) + "::jsonb," +
    Number(row.latency_ms || 0) + "," + sqlText(row.status) + ")";
  const local = psql(sql);
  if (local.ok) return;
  await sbRest("tool_calls", {
    method: "POST",
    body: JSON.stringify({
      tenant_id: row.tenant_id,
      user_id: isUuid(row.user_id) ? row.user_id : null,
      tool_name: row.tool_name,
      args: row.args || {},
      result: row.result || {},
      latency_ms: row.latency_ms,
      status: row.status
    })
  });
}

async function persistServer(ctx, rec) {
  if (!isUuid(ctx.tenantId)) return;
  const sql = "insert into public.connectors (id, tenant_id, user_id, provider, name, status, mcp_url, transport, config, is_core) values (" +
    sqlUuid(rec.id) + "," + sqlUuid(ctx.tenantId) + "," + sqlUuid(ctx.userId) + "," + sqlText(rec.provider) + "," +
    sqlText(rec.name) + "," + sqlText(rec.status) + "," + sqlText(rec.url) + "," + sqlText(rec.transport) + "," +
    sqlText(JSON.stringify({ tools: rec.tools.length })) + "::jsonb, false) on conflict (id) do update set status = excluded.status, name = excluded.name" +
    " where public.connectors.tenant_id = " + sqlUuid(ctx.tenantId) + " and public.connectors.user_id = " + sqlUuid(ctx.userId);
  const local = psql(sql);
  if (local.ok) return;
  await sbRest("connectors?on_conflict=id", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=representation" },
    body: JSON.stringify({
      id: isUuid(rec.id) ? rec.id : undefined,
      tenant_id: ctx.tenantId,
      user_id: ctx.userId,
      provider: rec.provider,
      name: rec.name,
      status: rec.status,
      mcp_url: rec.url,
      transport: rec.transport,
      config: { tools: (rec.tools || []).length },
      is_core: false
    })
  });
}

async function persistCred(rec, connectorId, blob) {
  if (!isUuid(rec.tenantId) || !isUuid(connectorId)) return;
  psql(
    "insert into public.connectors (id, tenant_id, user_id, provider, name, status, is_core) values (" +
    sqlUuid(connectorId) + "," + sqlUuid(rec.tenantId) + "," + sqlUuid(rec.userId) + "," +
    sqlText(rec.provider) + "," + sqlText(rec.provider) + ", 'connected', false) on conflict (id) do nothing"
  );
  const hex = Buffer.from(blob).toString("hex");
  const local = psql(
    "insert into public.oauth_credentials (tenant_id, connector_id, user_id, enc_access_token, kms_key_id, expires_at, provider) values (" +
    sqlUuid(rec.tenantId) + "," + sqlUuid(connectorId) + "," + sqlUuid(rec.userId) + ", decode('" + hex + "','hex'), 'ted-oauth', now() + interval '1 hour'," + sqlText(rec.provider) + ")"
  );
  if (local && local.ok) return;
  await sbRest("connectors", {
    method: "POST",
    body: JSON.stringify({
      id: connectorId,
      tenant_id: rec.tenantId,
      user_id: rec.userId,
      provider: rec.provider,
      name: rec.provider,
      status: "connected",
      is_core: false
    })
  });
  await sbRest("oauth_credentials", {
    method: "POST",
    body: JSON.stringify({
      tenant_id: rec.tenantId,
      connector_id: connectorId,
      user_id: rec.userId,
      kms_key_id: "ted-oauth",
      expires_at: new Date(Date.now() + 3600 * 1000).toISOString(),
      provider: rec.provider,
      enc_access_token: "\\x" + hex
    })
  });
}

async function persistApproval(rec) {
  if (!rec || !isUuid(rec.tenant_id) || !isUuid(rec.id)) return;
  const sql = "insert into public.approvals (id, tenant_id, action, state, expires_at, idempotency_key, decided_by) values (" +
    sqlUuid(rec.id) + "," + sqlUuid(rec.tenant_id) + "," + sqlText(JSON.stringify(rec.action || {})) + "::jsonb," +
    sqlText(rec.state) + "," + sqlText(rec.expires_at) + "::timestamptz," + sqlText(rec.idempotency_key) + "," +
    sqlUuid(rec.userId) + ") on conflict (id) do update set state = excluded.state, decided_by = excluded.decided_by";
  const local = psql(sql);
  if (local.ok) return;
  await sbRest("approvals?on_conflict=id", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=representation" },
    body: JSON.stringify({
      id: rec.id,
      tenant_id: rec.tenant_id,
      action: Object.assign({}, rec.action || {}, { user_id: rec.userId, consumed: !!rec.consumed }),
      state: rec.state,
      expires_at: rec.expires_at,
      idempotency_key: rec.idempotency_key,
      decided_by: rec.userId
    })
  });
}

async function restApproval(ctx, id) {
  if (!isUuid(id) || !restReady()) return null;
  const got = await sbRest("approvals?id=eq." + encodeURIComponent(id) + "&tenant_id=eq." + encodeURIComponent(ctx.tenantId) + "&select=*", { method: "GET" });
  const row = Array.isArray(got.json) && got.json[0] ? got.json[0] : null;
  if (!row) return null;
  const action = row.action && typeof row.action === "object" ? row.action : {};
  if (action.user_id && action.user_id !== ctx.userId) return null;
  return {
    id: row.id,
    tenant_id: row.tenant_id,
    userId: action.user_id || ctx.userId,
    action,
    state: row.state,
    expires_at: row.expires_at,
    idempotency_key: row.idempotency_key,
    consumed: action.consumed === true
  };
}

module.exports = {
  MAX_ACTIVE_TOOLS,
  deps,
  resetGateway,
  closeStdioSessions,
  registerMcpServer,
  discoverTools,
  callTool,
  healthCheck,
  uninstall,
  listServers: (ctx) => listServers(ctx).map(publicServer),
  findServer,
  startConnectorOAuth,
  finishOAuth,
  publicCredential,
  credentialFor,
  deleteCredential,
  readCredentialSecret,
  marketplace,
  listCalls,
  decideApproval,
  requestApproval,
  publicServer,
  SCHEMA,
  OAUTH,
  SSRF
};
