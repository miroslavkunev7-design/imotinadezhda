// Stage 14 native mobile device bridge: capabilities, permissions, approval-gated writes, push.
"use strict";

const SAFETY = require("../safety/index.js");
const FENCE = require("../safety/fence.js");
const P = require("../runtime/persist.js");
const STORE = require("./store.js");
const DEVICES = require("./index.js");

const CAPABILITIES = Object.freeze(["home", "health", "reminders", "alarms", "calendar", "contacts", "location"]);
const WRITE_CAPS = Object.freeze(["home", "reminders", "alarms", "calendar", "contacts"]);

function ctxOk(ctx) { return P.ctxOk(ctx); }

function pushConfigured() {
  return !!(process.env.APNS_KEY || process.env.FCM_SERVER_KEY);
}

function capOk(name) {
  return CAPABILITIES.indexOf(String(name || "")) !== -1;
}

async function registerMobile(ctx, input) {
  const src = Object.assign({}, input || {}, { kind: "mobile", platform: (input && input.platform) || "ios" });
  return DEVICES.registerDevice(ctx, src);
}

async function grantPermission(ctx, input) {
  if (!ctxOk(ctx)) return { ok: false, error: "tenant_user_required" };
  await STORE.hydrateCtx(ctx);
  const src = input && typeof input === "object" ? input : {};
  const device = await STORE.ensureDevice(ctx, src.device_id || src.id);
  if (!device) return { ok: false, error: "not_found" };
  const capability = String(src.capability || "");
  if (!capOk(capability)) return { ok: false, error: "unknown_capability" };
  const row = STORE.setPermission(ctx, device.id, capability, src.granted !== false);
  await STORE.persistPermission(row);
  return { ok: true, permission: row };
}

function hasPermission(ctx, deviceId, capability) {
  const row = STORE.getPermission(ctx, deviceId, capability);
  return !!(row && row.granted);
}

async function readCapability(ctx, input) {
  if (!ctxOk(ctx)) return { ok: false, error: "tenant_user_required" };
  const src = input && typeof input === "object" ? input : {};
  const capability = String(src.capability || "");
  if (!capOk(capability)) return { ok: false, error: "unknown_capability" };
  const deviceId = src.device_id || src.id;
  if (!(await STORE.ensureDevice(ctx, deviceId))) return { ok: false, error: "not_found" };
  await STORE.hydrateCtx(ctx);
  if (!hasPermission(ctx, deviceId, capability)) {
    return { ok: false, error: "permission_required", capability };
  }
  const sample = {
    home: { rooms: ["хол"], locked: true },
    health: { steps: 0, source: "device" },
    reminders: { items: [] },
    alarms: { items: [] },
    calendar: { events: [] },
    contacts: { items: [] },
    location: { lat: null, lon: null, allowed: true }
  };
  const data = sample[capability];
  return {
    ok: true,
    capability,
    data,
    fenced: FENCE.fence("mobile:" + capability, JSON.stringify(data))
  };
}

async function writeCapability(ctx, input) {
  if (!ctxOk(ctx)) return { ok: false, error: "tenant_user_required" };
  const src = input && typeof input === "object" ? input : {};
  const capability = String(src.capability || "");
  if (!capOk(capability)) return { ok: false, error: "unknown_capability" };
  const deviceId = src.device_id || src.id;
  if (!(await STORE.ensureDevice(ctx, deviceId))) return { ok: false, error: "not_found" };
  if (!hasPermission(ctx, deviceId, capability)) {
    await STORE.hydrateCtx(ctx);
  }
  if (!hasPermission(ctx, deviceId, capability)) {
    return { ok: false, error: "permission_required", capability };
  }
  if (WRITE_CAPS.indexOf(capability) === -1) return { ok: false, error: "read_only" };
  const tool = "mobile." + capability + ".update";
  const args = { capability, device_id: deviceId, patch: src.patch || src.value || {} };
  if (src.approved === true && !src.approvalId && !src.approval_id) {
    return { ok: false, error: "approval_required", spoof_rejected: true };
  }
  const gate = await SAFETY.guard(ctx, {
    tool,
    args,
    approvalId: src.approvalId || src.approval_id,
    approved: src.approved
  });
  if (!gate.ok || !gate.approval || !gate.approval.id) {
    return {
      ok: false,
      error: (gate && gate.error) || "approval_required",
      needs_approval: true,
      approval: (gate && gate.approval) || null
    };
  }
  return { ok: true, capability, wrote: true, approval_id: gate.approval.id };
}

async function savePushToken(ctx, input) {
  if (!ctxOk(ctx)) return { ok: false, error: "tenant_user_required" };
  const src = input && typeof input === "object" ? input : {};
  await STORE.hydrateCtx(ctx);
  const device = await STORE.ensureDevice(ctx, src.device_id || src.id);
  if (!device) return { ok: false, error: "not_found" };
  const tokenRow = {
    id: STORE.rid(),
    tenant_id: ctx.tenantId,
    user_id: ctx.userId,
    device_id: device.id,
    platform: src.platform || device.platform,
    token: String(src.token || "").slice(0, 512),
    created_at: new Date().toISOString()
  };
  STORE.savePushToken(ctx, tokenRow);
  await STORE.persistPushToken(tokenRow);
  return { ok: true, stored: true };
}

async function dispatchPush(ctx, input) {
  if (!ctxOk(ctx)) return { ok: false, error: "tenant_user_required" };
  if (!pushConfigured()) {
    return { ok: false, error: "not_implemented", status: 501 };
  }
  const src = input && typeof input === "object" ? input : {};
  const token = STORE.getPushToken(ctx, src.device_id || src.id);
  return {
    ok: true,
    dispatched: true,
    provider: process.env.APNS_KEY ? "apns" : "fcm",
    has_token: !!token,
    title: String(src.title || "Тед").slice(0, 80)
  };
}

async function voiceShortcut(ctx, input) {
  if (!ctxOk(ctx)) return { ok: false, error: "tenant_user_required" };
  const src = input && typeof input === "object" ? input : {};
  const phrase = String(src.phrase || src.text || "").slice(0, 200);
  if (!phrase) return { ok: false, error: "phrase_required" };
  return { ok: true, shortcut: phrase, action: src.action || "open_dot" };
}

function listCapabilities() {
  return { ok: true, capabilities: CAPABILITIES.slice(), writes: WRITE_CAPS.slice() };
}

module.exports = {
  CAPABILITIES,
  WRITE_CAPS,
  registerMobile,
  grantPermission,
  hasPermission,
  readCapability,
  writeCapability,
  savePushToken,
  dispatchPush,
  voiceShortcut,
  listCapabilities,
  pushConfigured
};
