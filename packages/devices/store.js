// Stage 14 device persistence: memory cache + Postgres/Supabase REST. Tenant scoped.
"use strict";

const crypto = require("crypto");
const P = require("../runtime/persist.js");

const devices = new Map();
const creds = new Map();
const heartbeats = [];
const commands = new Map();
const audit = [];
const permissions = new Map();
const pushTokens = new Map();
const onboard = new Map();

function rid() {
  return crypto.randomUUID ? crypto.randomUUID() : crypto.randomBytes(16).toString("hex");
}

function keyOf(ctx, id) {
  return String(ctx.tenantId) + ":" + String(id);
}

function userKey(ctx) {
  return String(ctx.tenantId) + ":" + String(ctx.userId);
}

function resetStore() {
  devices.clear();
  creds.clear();
  heartbeats.length = 0;
  commands.clear();
  audit.length = 0;
  permissions.clear();
  pushTokens.clear();
  onboard.clear();
}

function dbReady() {
  return P.restReady() || !!(process.env.DATABASE_URL || process.env.TED_DEVICES_PG_DB || P.dbName());
}

function parsePgRows(stdout, cols) {
  return String(stdout || "").split("\n").map((line) => line.trim()).filter(Boolean).map((line) => {
    const parts = line.split("\t");
    const row = {};
    cols.forEach((c, i) => { row[c] = parts[i] === "" || parts[i] === undefined ? null : parts[i]; });
    return row;
  });
}

function parseJson(v, fallback) {
  if (v == null || v === "") return fallback;
  if (typeof v === "object") return v;
  try { return JSON.parse(v); } catch (e) { return fallback; }
}

function publicDevice(row) {
  if (!row) return null;
  return {
    id: row.id,
    tenant_id: row.tenant_id,
    user_id: row.user_id,
    kind: row.kind,
    name: row.name || "",
    platform: row.platform || "",
    status: row.status || "pending",
    capabilities: parseJson(row.capabilities, []),
    last_seen_at: row.last_seen_at || null,
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

function publicCommand(row) {
  if (!row) return null;
  return {
    id: row.id,
    device_id: row.device_id,
    action: row.action,
    tool: row.tool,
    args: parseJson(row.args, {}),
    approval_id: row.approval_id || null,
    status: row.status,
    result: parseJson(row.result, row.result || null),
    fenced: row.fenced || null,
    created_at: row.created_at,
    executed_at: row.executed_at || null
  };
}

function listDevices(ctx) {
  return [...devices.values()].filter((row) => row && row.tenant_id === ctx.tenantId && row.user_id === ctx.userId).map(publicDevice);
}

function getDevice(ctx, id) {
  const row = devices.get(keyOf(ctx, id));
  if (!row || row.tenant_id !== ctx.tenantId || row.user_id !== ctx.userId) return null;
  return row;
}

function getDeviceAnyUser(deviceId) {
  for (const row of devices.values()) {
    if (row && row.id === deviceId) return row;
  }
  return null;
}

function saveDevice(ctx, row) {
  devices.set(keyOf(ctx, row.id), row);
  return row;
}

function saveCred(deviceId, row) {
  creds.set(String(deviceId), row);
  return row;
}

function getCred(deviceId) {
  return creds.get(String(deviceId)) || null;
}

function saveCommand(ctx, row) {
  commands.set(keyOf(ctx, row.id), row);
  return row;
}

function getCommand(ctx, id) {
  const row = commands.get(keyOf(ctx, id));
  if (!row || row.tenant_id !== ctx.tenantId) return null;
  if (ctx.userId && row.user_id !== ctx.userId) return null;
  return row;
}

function listQueued(deviceId) {
  return [...commands.values()].filter((row) => row && row.device_id === deviceId && row.status === "queued");
}

function permKey(ctx, deviceId, capability) {
  return userKey(ctx) + ":" + deviceId + ":" + capability;
}

function setPermission(ctx, deviceId, capability, granted) {
  const row = {
    id: rid(),
    tenant_id: ctx.tenantId,
    user_id: ctx.userId,
    device_id: deviceId,
    capability,
    granted: !!granted,
    updated_at: new Date().toISOString()
  };
  permissions.set(permKey(ctx, deviceId, capability), row);
  return row;
}

function getPermission(ctx, deviceId, capability) {
  return permissions.get(permKey(ctx, deviceId, capability)) || null;
}

function listPermissions(ctx, deviceId) {
  return [...permissions.values()].filter((row) => row.tenant_id === ctx.tenantId && row.user_id === ctx.userId && (!deviceId || row.device_id === deviceId));
}

function savePushToken(ctx, row) {
  pushTokens.set(userKey(ctx) + ":" + row.device_id, row);
  return row;
}

function getPushToken(ctx, deviceId) {
  return pushTokens.get(userKey(ctx) + ":" + deviceId) || null;
}

function saveOnboarding(ctx, row) {
  onboard.set(userKey(ctx), row);
  return row;
}

function getOnboarding(ctx) {
  const row = onboard.get(userKey(ctx));
  if (!row || row.tenant_id !== ctx.tenantId || row.user_id !== ctx.userId) return null;
  return row;
}

function pushAudit(row) {
  audit.push(row);
  if (audit.length > 500) audit.shift();
  return row;
}

function listAudit(ctx) {
  return audit.filter((row) => row.tenant_id === ctx.tenantId && row.user_id === ctx.userId);
}

function addHeartbeat(row) {
  heartbeats.push(row);
  if (heartbeats.length > 500) heartbeats.shift();
  return row;
}

async function persistDevice(row) {
  if (!dbReady() || !P.isUuid(row.tenant_id) || !P.isUuid(row.user_id) || !P.isUuid(row.id)) return;
  const sql = "insert into public.devices (id, tenant_id, user_id, kind, name, platform, status, cert_fp, capabilities, last_seen_at, created_at, updated_at) values (" +
    P.sqlUuid(row.id) + ", " + P.sqlUuid(row.tenant_id) + ", " + P.sqlUuid(row.user_id) + ", " +
    P.sqlText(row.kind) + ", " + P.sqlText(row.name) + ", " + P.sqlText(row.platform) + ", " +
    P.sqlText(row.status) + ", " + P.sqlText(row.cert_fp) + ", " + P.sqlJson(row.capabilities || []) + ", " +
    (row.last_seen_at ? P.sqlText(row.last_seen_at) + "::timestamptz" : "null") + ", now(), now()) " +
    "on conflict (id) do update set status = excluded.status, last_seen_at = excluded.last_seen_at, capabilities = excluded.capabilities, updated_at = now()";
  P.psql(sql);
  await P.sbRest("devices", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify(row) }).catch(() => null);
}

async function persistCommand(row) {
  if (!dbReady() || !P.isUuid(row.id)) return;
  await P.sbRest("device_commands", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify(row) }).catch(() => null);
}

async function persistOnboarding(row) {
  if (!dbReady() || !P.isUuid(row.tenant_id) || !P.isUuid(row.user_id)) return;
  const sql = "insert into public.onboarding_profiles (id, tenant_id, user_id, name, timezone, goals, connectors, boundaries, completed, created_at, updated_at) values (" +
    P.sqlUuid(row.id) + ", " + P.sqlUuid(row.tenant_id) + ", " + P.sqlUuid(row.user_id) + ", " +
    P.sqlText(row.name) + ", " + P.sqlText(row.timezone) + ", " + P.sqlJson(row.goals || []) + ", " +
    P.sqlJson(row.connectors || []) + ", " + P.sqlJson(row.boundaries || []) + ", " +
    (row.completed ? "true" : "false") + ", now(), now()) " +
    "on conflict (tenant_id, user_id) do update set name = excluded.name, timezone = excluded.timezone, goals = excluded.goals, connectors = excluded.connectors, boundaries = excluded.boundaries, completed = excluded.completed, updated_at = now()";
  P.psql(sql);
  if (P.isUuid(row.user_id)) {
    P.psql("update public.profiles set dot_name = " + P.sqlText(row.name) + ", timezone = " + P.sqlText(row.timezone) +
      ", boundaries = " + P.sqlJson(row.boundaries || []) + ", goals = " + P.sqlJson(row.goals || []) +
      ", connectors = " + P.sqlJson(row.connectors || []) + ", onboarding_completed = true where tenant_id = " +
      P.sqlUuid(row.tenant_id) + " and user_id = " + P.sqlUuid(row.user_id));
  }
  await P.sbRest("onboarding_profiles?on_conflict=tenant_id,user_id", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify(row)
  }).catch(() => null);
}

async function hydrateOnboarding(ctx) {
  if (!dbReady() || !P.isUuid(ctx.tenantId) || !P.isUuid(ctx.userId)) return getOnboarding(ctx);
  const db = process.env.TED_DEVICES_PG_DB || P.dbName();
  if (db || process.env.DATABASE_URL) {
    const prev = process.env.TED_DEVICES_PG_DB;
    if (db) process.env.TED_RUNTIME_PG_DB = process.env.TED_RUNTIME_PG_DB || db;
    const r = P.psql("select id, tenant_id, user_id, name, timezone, goals, connectors, boundaries, completed from public.onboarding_profiles where tenant_id = " +
      P.sqlUuid(ctx.tenantId) + " and user_id = " + P.sqlUuid(ctx.userId) + " limit 1");
    if (prev) process.env.TED_DEVICES_PG_DB = prev;
    if (r.ok && r.stdout) {
      const rows = parsePgRows(r.stdout, ["id", "tenant_id", "user_id", "name", "timezone", "goals", "connectors", "boundaries", "completed"]);
      if (rows[0]) {
        const row = Object.assign({}, rows[0], {
          goals: parseJson(rows[0].goals, []),
          connectors: parseJson(rows[0].connectors, []),
          boundaries: parseJson(rows[0].boundaries, []),
          completed: rows[0].completed === true || rows[0].completed === "t"
        });
        saveOnboarding(ctx, row);
        return row;
      }
    }
  }
  const rest = await P.sbRest("onboarding_profiles?tenant_id=eq." + encodeURIComponent(ctx.tenantId) + "&user_id=eq." + encodeURIComponent(ctx.userId) + "&select=*");
  if (rest.ok && Array.isArray(rest.json) && rest.json[0]) {
    saveOnboarding(ctx, rest.json[0]);
    return rest.json[0];
  }
  return getOnboarding(ctx);
}

module.exports = {
  rid,
  resetStore,
  publicDevice,
  publicCommand,
  listDevices,
  getDevice,
  getDeviceAnyUser,
  saveDevice,
  saveCred,
  getCred,
  saveCommand,
  getCommand,
  listQueued,
  setPermission,
  getPermission,
  listPermissions,
  savePushToken,
  getPushToken,
  saveOnboarding,
  getOnboarding,
  pushAudit,
  listAudit,
  addHeartbeat,
  persistDevice,
  persistCommand,
  persistOnboarding,
  hydrateOnboarding,
  parseJson
};
