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

function truthy(v) {
  return v === true || v === "t" || v === "true" || v === "1";
}

function sqlTs(v) {
  return v ? P.sqlText(v) + "::timestamptz" : "null";
}

function devicesDb() {
  if (process.env.TED_DEVICES_PG_DB) process.env.TED_RUNTIME_PG_DB = process.env.TED_RUNTIME_PG_DB || process.env.TED_DEVICES_PG_DB;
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
    executed_at: row.executed_at || row.completed_at || null,
    completed_at: row.completed_at || row.executed_at || null
  };
}

function normalizeDevice(row) {
  if (!row) return null;
  return Object.assign({}, row, {
    capabilities: parseJson(row.capabilities, []),
    cert_fp: row.cert_fp || null
  });
}

function normalizeCred(row) {
  if (!row) return null;
  return {
    id: row.id,
    tenant_id: row.tenant_id,
    user_id: row.user_id,
    device_id: row.device_id,
    hmac_secret: row.hmac_secret || null,
    hmac_secret_hash: row.hmac_secret_hash,
    pairing_code_hash: row.pairing_code_hash || null,
    paired: truthy(row.paired),
    mtls_fp: row.mtls_fp || null,
    expires_at: row.expires_at || null
  };
}

function normalizeCommand(row) {
  if (!row) return null;
  return Object.assign({}, row, {
    args: parseJson(row.args, {}),
    result: parseJson(row.result, row.result || null)
  });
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
  devices.set(keyOf({ tenantId: row.tenant_id || ctx.tenantId }, row.id), row);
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
  commands.set(keyOf({ tenantId: row.tenant_id || ctx.tenantId }, row.id), row);
  return row;
}

function getCommand(ctx, id) {
  const row = commands.get(keyOf(ctx, id)) || [...commands.values()].find((item) => item && item.id === id && item.tenant_id === ctx.tenantId);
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
  const existing = permissions.get(permKey(ctx, deviceId, capability));
  const row = {
    id: (existing && existing.id) || rid(),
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

async function restUpsert(rel, row) {
  await P.sbRest(rel, {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify(row)
  }).catch(() => null);
}

async function persistDevice(row) {
  if (!dbReady() || !P.isUuid(row.tenant_id) || !P.isUuid(row.user_id) || !P.isUuid(row.id)) return;
  devicesDb();
  const sql = "insert into public.devices (id, tenant_id, user_id, kind, name, platform, status, cert_fp, capabilities, last_seen_at, created_at, updated_at) values (" +
    P.sqlUuid(row.id) + ", " + P.sqlUuid(row.tenant_id) + ", " + P.sqlUuid(row.user_id) + ", " +
    P.sqlText(row.kind) + ", " + P.sqlText(row.name) + ", " + P.sqlText(row.platform) + ", " +
    P.sqlText(row.status) + ", " + P.sqlText(row.cert_fp) + ", " + P.sqlJson(row.capabilities || []) + ", " +
    sqlTs(row.last_seen_at) + ", now(), now()) " +
    "on conflict (id) do update set status = excluded.status, last_seen_at = excluded.last_seen_at, capabilities = excluded.capabilities, cert_fp = excluded.cert_fp, updated_at = now()";
  P.psql(sql);
  await restUpsert("devices?on_conflict=id", {
    id: row.id, tenant_id: row.tenant_id, user_id: row.user_id, kind: row.kind, name: row.name,
    platform: row.platform, status: row.status, cert_fp: row.cert_fp, capabilities: row.capabilities || [],
    last_seen_at: row.last_seen_at
  });
}

async function persistCred(row) {
  if (!dbReady() || !row || !P.isUuid(row.device_id)) return;
  devicesDb();
  const id = row.id || rid();
  row.id = id;
  const sql = "insert into public.device_credentials (id, tenant_id, user_id, device_id, hmac_secret, hmac_secret_hash, pairing_code_hash, paired, mtls_fp, expires_at, created_at) values (" +
    P.sqlUuid(id) + ", " + P.sqlUuid(row.tenant_id) + ", " + P.sqlUuid(row.user_id) + ", " + P.sqlUuid(row.device_id) + ", " +
    P.sqlText(row.hmac_secret) + ", " + P.sqlText(row.hmac_secret_hash) + ", " + P.sqlText(row.pairing_code_hash) + ", " +
    (row.paired ? "true" : "false") + ", " + P.sqlText(row.mtls_fp) + ", " + sqlTs(row.expires_at) + ", now()) " +
    "on conflict (tenant_id, device_id) do update set hmac_secret = excluded.hmac_secret, hmac_secret_hash = excluded.hmac_secret_hash, " +
    "pairing_code_hash = excluded.pairing_code_hash, paired = excluded.paired, mtls_fp = excluded.mtls_fp, expires_at = excluded.expires_at";
  P.psql(sql);
  await restUpsert("device_credentials?on_conflict=tenant_id,device_id", {
    id, tenant_id: row.tenant_id, user_id: row.user_id, device_id: row.device_id,
    hmac_secret: row.hmac_secret, hmac_secret_hash: row.hmac_secret_hash, pairing_code_hash: row.pairing_code_hash,
    paired: !!row.paired, mtls_fp: row.mtls_fp, expires_at: row.expires_at
  });
}

async function persistCommand(row) {
  if (!dbReady() || !row || !P.isUuid(row.id)) return;
  devicesDb();
  const sql = "insert into public.device_commands (id, tenant_id, user_id, device_id, action, tool, args, approval_id, status, result, fenced, created_at, executed_at, completed_at) values (" +
    P.sqlUuid(row.id) + ", " + P.sqlUuid(row.tenant_id) + ", " + P.sqlUuid(row.user_id) + ", " + P.sqlUuid(row.device_id) + ", " +
    P.sqlText(row.action) + ", " + P.sqlText(row.tool) + ", " + P.sqlJson(row.args || {}) + ", " + P.sqlUuid(row.approval_id) + ", " +
    P.sqlText(row.status) + ", " + P.sqlJson(row.result == null ? null : row.result) + ", " + P.sqlText(row.fenced) + ", now(), " +
    sqlTs(row.executed_at) + ", " + sqlTs(row.completed_at) + ") " +
    "on conflict (id) do update set status = excluded.status, result = excluded.result, fenced = excluded.fenced, " +
    "executed_at = excluded.executed_at, completed_at = excluded.completed_at, approval_id = excluded.approval_id";
  P.psql(sql);
  await restUpsert("device_commands?on_conflict=id", {
    id: row.id, tenant_id: row.tenant_id, user_id: row.user_id, device_id: row.device_id,
    action: row.action, tool: row.tool, args: row.args || {}, approval_id: row.approval_id,
    status: row.status, result: row.result, fenced: row.fenced, executed_at: row.executed_at, completed_at: row.completed_at
  });
}

async function persistHeartbeat(row) {
  if (!dbReady() || !row || !P.isUuid(row.id)) return;
  devicesDb();
  P.psql("insert into public.device_heartbeats (id, tenant_id, user_id, device_id, seen_at, meta) values (" +
    P.sqlUuid(row.id) + ", " + P.sqlUuid(row.tenant_id) + ", " + P.sqlUuid(row.user_id) + ", " + P.sqlUuid(row.device_id) + ", " +
    sqlTs(row.seen_at) + ", " + P.sqlJson(row.meta || {}) + ") on conflict (id) do nothing");
  await restUpsert("device_heartbeats?on_conflict=id", row);
}

async function persistAudit(row) {
  if (!dbReady() || !row || !P.isUuid(row.id)) return;
  devicesDb();
  P.psql("insert into public.device_audit (id, tenant_id, user_id, device_id, action, decision, payload, created_at) values (" +
    P.sqlUuid(row.id) + ", " + P.sqlUuid(row.tenant_id) + ", " + P.sqlUuid(row.user_id) + ", " + P.sqlUuid(row.device_id) + ", " +
    P.sqlText(row.action) + ", " + P.sqlText(row.decision) + ", " + P.sqlJson(row.payload || {}) + ", now()) on conflict (id) do nothing");
  await restUpsert("device_audit?on_conflict=id", {
    id: row.id, tenant_id: row.tenant_id, user_id: row.user_id, device_id: row.device_id,
    action: row.action, decision: row.decision, payload: row.payload || {}
  });
}

async function persistPermission(row) {
  if (!dbReady() || !row || !P.isUuid(row.id)) return;
  devicesDb();
  P.psql("insert into public.mobile_permissions (id, tenant_id, user_id, device_id, capability, granted, created_at, updated_at) values (" +
    P.sqlUuid(row.id) + ", " + P.sqlUuid(row.tenant_id) + ", " + P.sqlUuid(row.user_id) + ", " + P.sqlUuid(row.device_id) + ", " +
    P.sqlText(row.capability) + ", " + (row.granted ? "true" : "false") + ", now(), now()) " +
    "on conflict (tenant_id, device_id, capability) do update set granted = excluded.granted, updated_at = now()");
  await restUpsert("mobile_permissions?on_conflict=tenant_id,device_id,capability", {
    id: row.id, tenant_id: row.tenant_id, user_id: row.user_id, device_id: row.device_id,
    capability: row.capability, granted: !!row.granted
  });
}

async function persistPushToken(row) {
  if (!dbReady() || !row || !P.isUuid(row.id)) return;
  devicesDb();
  P.psql("insert into public.mobile_push_tokens (id, tenant_id, user_id, device_id, platform, token, created_at) values (" +
    P.sqlUuid(row.id) + ", " + P.sqlUuid(row.tenant_id) + ", " + P.sqlUuid(row.user_id) + ", " + P.sqlUuid(row.device_id) + ", " +
    P.sqlText(row.platform) + ", " + P.sqlText(row.token) + ", now()) on conflict (id) do update set token = excluded.token, platform = excluded.platform");
  await restUpsert("mobile_push_tokens?on_conflict=id", {
    id: row.id, tenant_id: row.tenant_id, user_id: row.user_id, device_id: row.device_id,
    platform: row.platform, token: row.token
  });
}

async function persistOnboarding(row) {
  if (!dbReady() || !P.isUuid(row.tenant_id) || !P.isUuid(row.user_id)) return;
  devicesDb();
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
    await P.sbRest("profiles?tenant_id=eq." + encodeURIComponent(row.tenant_id) + "&user_id=eq." + encodeURIComponent(row.user_id), {
      method: "PATCH",
      body: JSON.stringify({
        dot_name: row.name,
        timezone: row.timezone,
        boundaries: row.boundaries || [],
        goals: row.goals || [],
        connectors: row.connectors || [],
        onboarding_completed: true
      })
    }).catch(() => null);
  }
  await restUpsert("onboarding_profiles?on_conflict=tenant_id,user_id", row);
}

async function pgSelect(sql, cols) {
  devicesDb();
  const r = P.psql(sql);
  if (!r.ok || !r.stdout) return [];
  return parsePgRows(r.stdout, cols);
}

async function hydrateDeviceById(deviceId) {
  if (getDeviceAnyUser(deviceId)) return getDeviceAnyUser(deviceId);
  if (!dbReady() || !P.isUuid(deviceId)) return null;
  const rows = await pgSelect(
    "select id, tenant_id, user_id, kind, name, platform, status, cert_fp, capabilities, last_seen_at, created_at, updated_at from public.devices where id = " + P.sqlUuid(deviceId) + " limit 1",
    ["id", "tenant_id", "user_id", "kind", "name", "platform", "status", "cert_fp", "capabilities", "last_seen_at", "created_at", "updated_at"]
  );
  let row = rows[0] ? normalizeDevice(rows[0]) : null;
  if (!row) {
    const rest = await P.sbRest("devices?id=eq." + encodeURIComponent(deviceId) + "&select=*");
    row = rest.ok && Array.isArray(rest.json) && rest.json[0] ? normalizeDevice(rest.json[0]) : null;
  }
  if (row) saveDevice({ tenantId: row.tenant_id, userId: row.user_id }, row);
  return row;
}

async function hydrateCred(deviceId) {
  if (getCred(deviceId) && getCred(deviceId).hmac_secret) return getCred(deviceId);
  if (!dbReady() || !P.isUuid(deviceId)) return getCred(deviceId);
  const rows = await pgSelect(
    "select id, tenant_id, user_id, device_id, hmac_secret, hmac_secret_hash, pairing_code_hash, paired, mtls_fp, expires_at from public.device_credentials where device_id = " + P.sqlUuid(deviceId) + " limit 1",
    ["id", "tenant_id", "user_id", "device_id", "hmac_secret", "hmac_secret_hash", "pairing_code_hash", "paired", "mtls_fp", "expires_at"]
  );
  let row = rows[0] ? normalizeCred(rows[0]) : null;
  if (!row) {
    const rest = await P.sbRest("device_credentials?device_id=eq." + encodeURIComponent(deviceId) + "&select=*");
    row = rest.ok && Array.isArray(rest.json) && rest.json[0] ? normalizeCred(rest.json[0]) : null;
  }
  if (row) saveCred(deviceId, row);
  return row;
}

async function hydrateCommand(ctx, id) {
  const cached = ctx && id ? getCommand(ctx, id) : null;
  if (cached) return cached;
  if (!dbReady() || !P.isUuid(id)) return cached;
  const rows = await pgSelect(
    "select id, tenant_id, user_id, device_id, action, tool, args, approval_id, status, result, fenced, created_at, executed_at, completed_at from public.device_commands where id = " + P.sqlUuid(id) + " limit 1",
    ["id", "tenant_id", "user_id", "device_id", "action", "tool", "args", "approval_id", "status", "result", "fenced", "created_at", "executed_at", "completed_at"]
  );
  let row = rows[0] ? normalizeCommand(rows[0]) : null;
  if (!row) {
    const rest = await P.sbRest("device_commands?id=eq." + encodeURIComponent(id) + "&select=*");
    row = rest.ok && Array.isArray(rest.json) && rest.json[0] ? normalizeCommand(rest.json[0]) : null;
  }
  if (row) saveCommand({ tenantId: row.tenant_id, userId: row.user_id }, row);
  return row;
}

async function hydrateCtx(ctx) {
  if (!ctx || !dbReady() || !P.isUuid(ctx.tenantId) || !P.isUuid(ctx.userId)) return;
  const tenant = P.sqlUuid(ctx.tenantId);
  const user = P.sqlUuid(ctx.userId);
  const deviceRows = await pgSelect(
    "select id, tenant_id, user_id, kind, name, platform, status, cert_fp, capabilities, last_seen_at, created_at, updated_at from public.devices where tenant_id = " + tenant + " and user_id = " + user,
    ["id", "tenant_id", "user_id", "kind", "name", "platform", "status", "cert_fp", "capabilities", "last_seen_at", "created_at", "updated_at"]
  );
  deviceRows.forEach((row) => saveDevice(ctx, normalizeDevice(row)));
  if (!deviceRows.length) {
    const rest = await P.sbRest("devices?tenant_id=eq." + encodeURIComponent(ctx.tenantId) + "&user_id=eq." + encodeURIComponent(ctx.userId) + "&select=*");
    if (rest.ok && Array.isArray(rest.json)) rest.json.forEach((row) => saveDevice(ctx, normalizeDevice(row)));
  }
  const credRows = await pgSelect(
    "select id, tenant_id, user_id, device_id, hmac_secret, hmac_secret_hash, pairing_code_hash, paired, mtls_fp, expires_at from public.device_credentials where tenant_id = " + tenant + " and user_id = " + user,
    ["id", "tenant_id", "user_id", "device_id", "hmac_secret", "hmac_secret_hash", "pairing_code_hash", "paired", "mtls_fp", "expires_at"]
  );
  credRows.forEach((row) => saveCred(row.device_id, normalizeCred(row)));
  const cmdRows = await pgSelect(
    "select id, tenant_id, user_id, device_id, action, tool, args, approval_id, status, result, fenced, created_at, executed_at, completed_at from public.device_commands where tenant_id = " + tenant + " and user_id = " + user,
    ["id", "tenant_id", "user_id", "device_id", "action", "tool", "args", "approval_id", "status", "result", "fenced", "created_at", "executed_at", "completed_at"]
  );
  cmdRows.forEach((row) => saveCommand(ctx, normalizeCommand(row)));
  if (!cmdRows.length) {
    const rest = await P.sbRest("device_commands?tenant_id=eq." + encodeURIComponent(ctx.tenantId) + "&user_id=eq." + encodeURIComponent(ctx.userId) + "&select=*");
    if (rest.ok && Array.isArray(rest.json)) rest.json.forEach((row) => saveCommand(ctx, normalizeCommand(row)));
  }
  const permRows = await pgSelect(
    "select id, tenant_id, user_id, device_id, capability, granted from public.mobile_permissions where tenant_id = " + tenant + " and user_id = " + user,
    ["id", "tenant_id", "user_id", "device_id", "capability", "granted"]
  );
  permRows.forEach((row) => {
    permissions.set(permKey(ctx, row.device_id, row.capability), Object.assign({}, row, { granted: truthy(row.granted) }));
  });
  const tokenRows = await pgSelect(
    "select id, tenant_id, user_id, device_id, platform, token from public.mobile_push_tokens where tenant_id = " + tenant + " and user_id = " + user,
    ["id", "tenant_id", "user_id", "device_id", "platform", "token"]
  );
  tokenRows.forEach((row) => savePushToken(ctx, row));
  const beatRows = await pgSelect(
    "select id, tenant_id, user_id, device_id, seen_at, meta from public.device_heartbeats where tenant_id = " + tenant + " and user_id = " + user,
    ["id", "tenant_id", "user_id", "device_id", "seen_at", "meta"]
  );
  beatRows.forEach((row) => addHeartbeat(Object.assign({}, row, { meta: parseJson(row.meta, {}) })));
  const auditRows = await pgSelect(
    "select id, tenant_id, user_id, device_id, action, decision, payload, created_at from public.device_audit where tenant_id = " + tenant + " and user_id = " + user,
    ["id", "tenant_id", "user_id", "device_id", "action", "decision", "payload", "created_at"]
  );
  auditRows.forEach((row) => pushAudit(Object.assign({}, row, { payload: parseJson(row.payload, {}) })));
  await hydrateOnboarding(ctx);
}

async function hydrateOnboarding(ctx) {
  if (getOnboarding(ctx)) return getOnboarding(ctx);
  if (!dbReady() || !P.isUuid(ctx.tenantId) || !P.isUuid(ctx.userId)) return getOnboarding(ctx);
  devicesDb();
  const rows = await pgSelect(
    "select id, tenant_id, user_id, name, timezone, goals, connectors, boundaries, completed from public.onboarding_profiles where tenant_id = " +
      P.sqlUuid(ctx.tenantId) + " and user_id = " + P.sqlUuid(ctx.userId) + " limit 1",
    ["id", "tenant_id", "user_id", "name", "timezone", "goals", "connectors", "boundaries", "completed"]
  );
  if (rows[0]) {
    const row = Object.assign({}, rows[0], {
      goals: parseJson(rows[0].goals, []),
      connectors: parseJson(rows[0].connectors, []),
      boundaries: parseJson(rows[0].boundaries, []),
      completed: truthy(rows[0].completed)
    });
    saveOnboarding(ctx, row);
    return row;
  }
  const rest = await P.sbRest("onboarding_profiles?tenant_id=eq." + encodeURIComponent(ctx.tenantId) + "&user_id=eq." + encodeURIComponent(ctx.userId) + "&select=*");
  if (rest.ok && Array.isArray(rest.json) && rest.json[0]) {
    saveOnboarding(ctx, rest.json[0]);
    return rest.json[0];
  }
  return getOnboarding(ctx);
}

async function ensureDevice(ctx, id) {
  await hydrateCtx(ctx);
  if (getDevice(ctx, id)) return getDevice(ctx, id);
  const row = await hydrateDeviceById(id);
  if (!row || row.tenant_id !== ctx.tenantId || row.user_id !== ctx.userId) return null;
  return row;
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
  persistCred,
  persistCommand,
  persistHeartbeat,
  persistAudit,
  persistPermission,
  persistPushToken,
  persistOnboarding,
  hydrateOnboarding,
  hydrateCtx,
  hydrateDeviceById,
  hydrateCred,
  hydrateCommand,
  ensureDevice,
  parseJson,
  dbReady
};
