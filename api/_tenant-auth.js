// Tenant-aware staff auth for /api/assistant and related routes.
// Returns { user, tenantId, role } and stays compatible with existing nd_is_staff users
// by defaulting them to tenant «Имоти Надежда» until JWT app_metadata.tenant_id is set.
"use strict";

const SB = require("./_supabase-env.js");

const DEFAULT_TENANT_ID = "7e0d4a11-0d01-4e0d-8ade-000000000001";
const DEFAULT_TENANT_NAME = "Имоти Надежда";

function decodeJwt(token) {
  try {
    const part = String(token || "").split(".")[1];
    if (!part) return null;
    const json = Buffer.from(part.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");
    return JSON.parse(json);
  } catch (e) { return null; }
}

function tenantFromJwt(token) {
  const payload = decodeJwt(token);
  if (!payload || typeof payload !== "object") return null;
  const meta = payload.app_metadata && typeof payload.app_metadata === "object" ? payload.app_metadata : {};
  const raw = meta.tenant_id;
  if (typeof raw === "string" && /^[0-9a-f-]{36}$/i.test(raw)) return raw.toLowerCase();
  return null;
}

async function sbJson(path, token, init) {
  const headers = Object.assign({
    apikey: SB.anon(),
    Authorization: "Bearer " + token,
    "Content-Type": "application/json"
  }, (init && init.headers) || {});
  const r = await fetch(SB.url() + path, Object.assign({}, init || {}, { headers }));
  const j = await r.json().catch(() => null);
  return { ok: r.ok, status: r.status, json: j };
}

async function lookupMembership(token, userId, hintedTenant) {
  const q = hintedTenant
    ? "/rest/v1/tenant_members?select=tenant_id,role&user_id=eq." + encodeURIComponent(userId) + "&tenant_id=eq." + encodeURIComponent(hintedTenant) + "&limit=1"
    : "/rest/v1/tenant_members?select=tenant_id,role&user_id=eq." + encodeURIComponent(userId) + "&order=role.asc&limit=1";
  const r = await sbJson(q, token, { method: "GET" });
  if (!r.ok) return { missing: r.status === 404 || r.status === 406 || /does not exist|Could not find/i.test(JSON.stringify(r.json || {})), row: null };
  const row = Array.isArray(r.json) && r.json[0] ? r.json[0] : null;
  return { missing: false, row };
}

async function isStaff(token) {
  const r = await sbJson("/rest/v1/rpc/nd_is_staff", token, { method: "POST", body: "{}" });
  return r.ok && r.json === true;
}

async function resolve(token) {
  if (!token) return null;
  const u = await fetch(SB.url() + "/auth/v1/user", { headers: { apikey: SB.anon(), Authorization: "Bearer " + token } });
  if (!u.ok) return null;
  const user = await u.json();
  if (!user || !user.id) return null;

  const hinted = tenantFromJwt(token);
  let tenantId = hinted;
  let role = null;
  const mem = await lookupMembership(token, user.id, hinted).catch(() => ({ missing: true, row: null }));
  if (mem.row && mem.row.tenant_id) {
    tenantId = mem.row.tenant_id;
    role = mem.row.role || "member";
  } else if (mem.row === null && hinted && !mem.missing) {
    const any = await lookupMembership(token, user.id, null).catch(() => ({ missing: true, row: null }));
    if (any.row && any.row.tenant_id) {
      tenantId = any.row.tenant_id;
      role = any.row.role || "member";
    }
  }

  const staff = await isStaff(token).catch(() => false);
  if (!staff && !role) return null;
  if (!tenantId) tenantId = DEFAULT_TENANT_ID;
  if (!role) role = staff ? "member" : "viewer";
  return { user, tenantId, role, staff: !!staff };
}

function bearer(req) {
  const auth = String((req && req.headers && req.headers.authorization) || "");
  return auth.startsWith("Bearer ") ? auth.slice(7) : "";
}

module.exports = { resolve, bearer, tenantFromJwt, decodeJwt, DEFAULT_TENANT_ID, DEFAULT_TENANT_NAME, isStaff };
