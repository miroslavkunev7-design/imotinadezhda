// Stage 14 cloud-to-desktop daemon: register, pair, heartbeat, command channel, approval-gated local tools.
"use strict";

const SAFETY = require("../safety/index.js");
const FENCE = require("../safety/fence.js");
const P = require("../runtime/persist.js");
const STORE = require("./store.js");
const AUTH = require("./auth.js");

const LOCAL_ACTIONS = Object.freeze({
  files: "desktop.files.update",
  files_read: "desktop.files.update",
  files_write: "desktop.files.update",
  screen: "desktop.screen.update",
  screen_capture: "desktop.screen.update",
  launch: "desktop.app.update",
  app_launch: "desktop.app.update",
  command: "desktop.command.update",
  shell: "desktop.command.update"
});

const RESULT_MAX = 8000;
const executions = [];

function ctxOk(ctx) { return P.ctxOk(ctx); }

function resetDevices() {
  STORE.resetStore();
  executions.length = 0;
}

function serverTool(action) {
  return LOCAL_ACTIONS[String(action || "")] || "";
}

function listExecutions() {
  return executions.slice();
}

async function audit(ctx, row) {
  const rec = Object.assign({
    id: STORE.rid(),
    tenant_id: ctx.tenantId,
    user_id: ctx.userId,
    created_at: new Date().toISOString()
  }, row || {});
  STORE.pushAudit(rec);
  await STORE.persistAudit(rec);
  await SAFETY.audit(ctx, { action: rec.action || "device", target: rec.device_id, decision: rec.decision, payload: rec.payload }).catch(() => null);
  return rec;
}

async function registerDevice(ctx, input) {
  if (!ctxOk(ctx)) return { ok: false, error: "tenant_user_required" };
  await STORE.hydrateCtx(ctx);
  const src = input && typeof input === "object" ? input : {};
  const now = new Date().toISOString();
  const row = {
    id: STORE.rid(),
    tenant_id: ctx.tenantId,
    user_id: ctx.userId,
    kind: src.kind === "mobile" ? "mobile" : "desktop",
    name: String(src.name || (src.kind === "mobile" ? "Телефон" : "Desktop")).slice(0, 80),
    platform: String(src.platform || "").slice(0, 40),
    status: "pending",
    cert_fp: src.cert_fp ? String(src.cert_fp).slice(0, 128) : null,
    capabilities: Array.isArray(src.capabilities) ? src.capabilities.slice(0, 20) : [],
    last_seen_at: null,
    created_at: now,
    updated_at: now
  };
  STORE.saveDevice(ctx, row);
  const issued = AUTH.issueCredentials(row.id, { tenant_id: ctx.tenantId, user_id: ctx.userId, cert_fp: row.cert_fp });
  await STORE.persistDevice(row);
  await STORE.persistCred(STORE.getCred(row.id));
  await audit(ctx, { device_id: row.id, action: "device_register", decision: "allow", payload: { kind: row.kind } });
  return {
    ok: true,
    device: STORE.publicDevice(row),
    pairing_code: issued.pairing_code,
    pairing_expires_at: issued.expires_at,
    device_secret: issued.secret,
    mtls: !!AUTH.mtlsCa(),
    channel: "long-poll"
  };
}

async function pairDevice(input, ctx) {
  const src = input && typeof input === "object" ? input : {};
  return AUTH.pairDevice(ctx || null, src.device_id || src.id, src.pairing_code || src.code, src.device_secret || src.secret);
}

async function heartbeat(deviceCtx, input) {
  const device = deviceCtx && deviceCtx.device;
  if (!device) return { ok: false, error: "unknown_device" };
  if (device.status === "pending" || device.status === "revoked") {
    return { ok: false, error: device.status === "revoked" ? "device_revoked" : "device_unpaired" };
  }
  const cred = STORE.getCred(device.id);
  if (!cred || cred.paired !== true) return { ok: false, error: "device_unpaired" };
  const now = new Date().toISOString();
  device.last_seen_at = now;
  if (device.status === "paired") device.status = "online";
  STORE.saveDevice({ tenantId: device.tenant_id, userId: device.user_id }, device);
  const beat = {
    id: STORE.rid(),
    tenant_id: device.tenant_id,
    user_id: device.user_id,
    device_id: device.id,
    seen_at: now,
    meta: (input && input.meta) || {}
  };
  STORE.addHeartbeat(beat);
  await STORE.persistHeartbeat(beat);
  await STORE.persistDevice(device);
  return { ok: true, device: STORE.publicDevice(device), server_time: now };
}

async function listDevices(ctx) {
  if (!ctxOk(ctx)) return { ok: false, error: "tenant_user_required" };
  await STORE.hydrateCtx(ctx);
  return { ok: true, devices: STORE.listDevices(ctx) };
}

async function requireConsumedApproval(ctx, tool, args, src) {
  if (src && src.approved === true && !src.approvalId && !src.approval_id) {
    await audit(ctx, { action: "device_command", decision: "block", payload: { spoof: true } });
    return { ok: false, error: "approval_required", spoof_rejected: true };
  }
  const gate = await SAFETY.guard(ctx, {
    tool,
    args,
    approvalId: src && (src.approvalId || src.approval_id),
    approved: src && src.approved
  });
  if (!gate.ok || !gate.approval || !gate.approval.id) {
    return {
      ok: false,
      error: (gate && gate.error) || "approval_required",
      needs_approval: true,
      approval: (gate && gate.approval) || null
    };
  }
  return { ok: true, approval: gate.approval, gate };
}

async function enqueueCommand(ctx, input) {
  if (!ctxOk(ctx)) return { ok: false, error: "tenant_user_required" };
  await STORE.hydrateCtx(ctx);
  const src = input && typeof input === "object" ? input : {};
  const device = await STORE.ensureDevice(ctx, src.device_id || src.id);
  if (!device) return { ok: false, error: "not_found" };
  const action = String(src.local_action || src.command_action || src.op || "command");
  const tool = serverTool(action);
  if (!tool) return { ok: false, error: "unknown_local_action" };
  const args = src.args && typeof src.args === "object" ? src.args : {
    path: src.path,
    content: src.content,
    command: src.command,
    app: src.app
  };
  const gate = await requireConsumedApproval(ctx, tool, args, src);
  if (!gate.ok) return gate;
  const row = {
    id: STORE.rid(),
    tenant_id: ctx.tenantId,
    user_id: ctx.userId,
    device_id: device.id,
    action,
    tool,
    args,
    approval_id: gate.approval.id,
    status: "queued",
    created_at: new Date().toISOString()
  };
  STORE.saveCommand(ctx, row);
  await STORE.persistCommand(row);
  await audit(ctx, { device_id: device.id, action: "device_command", decision: "allow", payload: { command_id: row.id, tool } });
  return { ok: true, command: STORE.publicCommand(row) };
}

async function pollCommands(deviceCtx) {
  const device = deviceCtx && deviceCtx.device;
  if (!device) return { ok: false, error: "unknown_device" };
  await STORE.hydrateCtx({ tenantId: device.tenant_id, userId: device.user_id });
  const queued = STORE.listQueued(device.id).filter((row) => row.tenant_id === device.tenant_id && row.user_id === device.user_id);
  return {
    ok: true,
    commands: queued.map((row) => ({
      id: row.id,
      action: row.action,
      tool: row.tool,
      args: row.args,
      approval_id: row.approval_id
    }))
  };
}

function simulateLocal(action, args) {
  const a = args || {};
  if (action === "files" || action === "files_read") return { ok: true, text: "file:" + String(a.path || "readme.txt") };
  if (action === "files_write") return { ok: true, wrote: true, path: a.path || "" };
  if (action === "screen" || action === "screen_capture") return { ok: true, shot: "simulated-screen" };
  if (action === "launch" || action === "app_launch") return { ok: true, launched: String(a.app || "ted") };
  return { ok: true, ran: String(a.command || "echo ok").slice(0, 200) };
}

async function persistFinished(ctx, command) {
  STORE.saveCommand(ctx, command);
  await STORE.persistCommand(command);
}

async function executeLocalCommand(ctx, input) {
  if (!ctxOk(ctx)) return { ok: false, error: "tenant_user_required" };
  await STORE.hydrateCtx(ctx);
  const src = input && typeof input === "object" ? input : {};
  let command = src.command_id ? (STORE.getCommand(ctx, src.command_id) || await STORE.hydrateCommand(ctx, src.command_id)) : null;
  if (!command) {
    const queued = await enqueueCommand(ctx, src);
    if (!queued.ok) return queued;
    command = STORE.getCommand(ctx, queued.command.id);
  }
  if (!command) return { ok: false, error: "not_found" };
  if (src.tool && src.tool !== command.tool) {
    await audit(ctx, { device_id: command.device_id, action: "device_execute", decision: "block", payload: { spoof_tool: src.tool } });
    return { ok: false, error: "spoofed_tool", spoof_rejected: true };
  }
  if (command.status === "executed") return { ok: false, error: "already_executed" };
  if (!command.approval_id || command.status !== "queued") {
    await audit(ctx, { device_id: command.device_id, action: "device_execute", decision: "block", payload: { reason: "approval_required" } });
    return { ok: false, error: "approval_required" };
  }
  const presented = src.approvalId || src.approval_id;
  if (presented && presented !== command.approval_id) {
    return { ok: false, error: "approval_required" };
  }
  const raw = simulateLocal(command.action, command.args);
  const fenced = FENCE.fence("desktop:" + command.action, JSON.stringify(raw).slice(0, RESULT_MAX));
  const now = new Date().toISOString();
  command.status = "executed";
  command.result = raw;
  command.fenced = fenced;
  command.executed_at = now;
  command.completed_at = now;
  await persistFinished(ctx, command);
  executions.push({ command_id: command.id, action: command.action, tool: command.tool, at: command.executed_at });
  await audit(ctx, { device_id: command.device_id, action: "device_execute", decision: "allow", payload: { command_id: command.id } });
  return { ok: true, command: STORE.publicCommand(command), result: raw, fenced, untrusted: fenced };
}

function limitedResult(value) {
  if (value == null) return { ok: true, empty: true };
  if (typeof value === "string") return value.slice(0, RESULT_MAX);
  try {
    const raw = JSON.stringify(value);
    if (raw.length > RESULT_MAX) return { truncated: true, text: raw.slice(0, RESULT_MAX) };
    return value;
  } catch (e) {
    return { ok: false, error: "invalid_result" };
  }
}

async function reportResult(deviceCtx, input) {
  const device = deviceCtx && deviceCtx.device;
  if (!device) return { ok: false, error: "unknown_device" };
  const src = input && typeof input === "object" ? input : {};
  const commandId = src.command_id || src.id;
  if (!commandId) return { ok: false, error: "command_id_required" };
  const ctx = { tenantId: device.tenant_id, userId: device.user_id };
  const command = STORE.getCommand(ctx, commandId) || await STORE.hydrateCommand(ctx, commandId);
  if (!command) return { ok: false, error: "not_found" };
  if (String(command.device_id) !== String(device.id)) {
    return { ok: false, error: "forbidden_device", status: 403 };
  }
  if (command.status !== "queued" || !command.approval_id) {
    return { ok: false, error: "approval_required" };
  }
  const presented = src.approvalId || src.approval_id;
  if (presented && presented !== command.approval_id) {
    return { ok: false, error: "approval_required" };
  }
  if (src.tool && src.tool !== command.tool) {
    return { ok: false, error: "spoofed_tool", spoof_rejected: true };
  }
  const raw = limitedResult(src.result);
  const fenced = FENCE.fence("desktop:" + command.action, (typeof raw === "string" ? raw : JSON.stringify(raw)).slice(0, RESULT_MAX));
  const now = new Date().toISOString();
  command.status = "executed";
  command.result = raw;
  command.fenced = fenced;
  command.executed_at = now;
  command.completed_at = now;
  await persistFinished(ctx, command);
  await audit(ctx, { device_id: device.id, action: "device_result", decision: "allow", payload: { command_id: command.id } });
  return { ok: true, command: STORE.publicCommand(command), result: raw, fenced, untrusted: fenced };
}

module.exports = {
  LOCAL_ACTIONS,
  resetDevices,
  registerDevice,
  pairDevice,
  heartbeat,
  listDevices,
  enqueueCommand,
  pollCommands,
  executeLocalCommand,
  reportResult,
  listExecutions,
  serverTool,
  AUTH,
  STORE
};
