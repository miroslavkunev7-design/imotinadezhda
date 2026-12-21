// Shared Stage 08 persistence: psql + Supabase REST. Never an in-memory-only source of truth.
"use strict";

const { spawnSync } = require("child_process");

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isUuid(v) { return UUID_RE.test(String(v || "")); }
function sqlText(v) { return v == null ? "null" : "'" + String(v).replace(/'/g, "''") + "'"; }
function sqlUuid(v) { return isUuid(v) ? sqlText(String(v).toLowerCase()) + "::uuid" : "null"; }
function sqlJson(v) { return sqlText(JSON.stringify(v == null ? {} : v)) + "::jsonb"; }

function dbName() {
  return process.env.TED_DEVICES_PG_DB || process.env.TED_PAGES_PG_DB || process.env.TED_CARDS_PG_DB || process.env.TED_VOICE_PG_DB || process.env.TED_CHANNEL_PG_DB || process.env.TED_SANDBOX_PG_DB || process.env.TED_SAFETY_PG_DB || process.env.TED_GATEWAY_PG_DB || process.env.TED_RUNTIME_PG_DB || "";
}

function psql(sql) {
  const db = dbName();
  const url = process.env.DATABASE_URL || "";
  if (!url && !db) return { ok: false, missing: true };
  const args = url
    ? ["psql", url, "-v", "ON_ERROR_STOP=1", "-t", "-A", "-F", "\t", "-c", sql]
    : ["sudo", "-u", "postgres", "psql", "-d", db, "-v", "ON_ERROR_STOP=1", "-t", "-A", "-F", "\t", "-c", sql];
  const r = spawnSync(args[0], args.slice(1), { encoding: "utf8" });
  if (r.error || r.status !== 0) return { ok: false, error: String(r.stderr || r.error || "").slice(0, 400) };
  return { ok: true, stdout: String(r.stdout || "") };
}

function restReady() {
  const url = process.env.SUPABASE_URL || process.env.ND_SUPABASE_URL || "";
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  return !!(url && key && typeof fetch === "function");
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
  const r = await fetch(url + "/rest/v1/" + rel, Object.assign({ signal: AbortSignal.timeout(8000) }, init || {}, { headers }));
  if (r.status === 204) return { ok: true, json: null, status: 204 };
  const json = await r.json().catch(() => null);
  return { ok: r.ok, status: r.status, json };
}

function ctxOk(ctx) {
  return !!(ctx && ctx.tenantId && ctx.userId);
}

function isProd() {
  return !!(process.env.VERCEL || process.env.VERCEL_ENV === "production" || process.env.NODE_ENV === "production");
}

module.exports = { isUuid, sqlText, sqlUuid, sqlJson, psql, sbRest, restReady, ctxOk, isProd, dbName };
