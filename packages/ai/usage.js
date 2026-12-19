// Writes LLM usage into public.usage_events. Never uses the live CRM fallback URL.
// Missing credentials or tenant_id → non-blocking no-op.
"use strict";

const { spawnSync } = require("child_process");

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

let sink = null;
function setSink(fn) { sink = typeof fn === "function" ? fn : null; }

function isUuid(value) {
  return UUID_RE.test(String(value || ""));
}

function sqlText(value) {
  if (value == null) return "null";
  return "'" + String(value).replace(/'/g, "''") + "'";
}
function sqlUuid(value) {
  if (!value) return "null";
  if (!isUuid(value)) return "null";
  return sqlText(String(value).toLowerCase()) + "::uuid";
}
function sqlInt(value) {
  const n = Number(value);
  return Number.isFinite(n) ? String(Math.round(n)) : "null";
}
function sqlNum(value) {
  const n = Number(value);
  return Number.isFinite(n) ? String(n) : "null";
}

function rowOf(event) {
  const e = event || {};
  const prompt = e.prompt_tokens != null ? e.prompt_tokens : e.tokens_in;
  const completion = e.completion_tokens != null ? e.completion_tokens : e.tokens_out;
  return {
    tenant_id: e.tenant_id || e.tenantId || null,
    user_id: e.user_id || e.userId || null,
    kind: e.kind || "llm",
    model: e.model || null,
    tokens_in: prompt,
    tokens_out: completion,
    tokens_cached: e.tokens_cached || 0,
    cost_usd: e.cost_usd,
    prompt_tokens: prompt,
    completion_tokens: completion,
    latency_ms: e.latency_ms,
    provider: e.provider || null,
    task_class: e.task_class || e.taskClass || null,
    failover_reason: e.failover_reason || null
  };
}

function insertSql(row) {
  return "insert into public.usage_events (tenant_id, user_id, kind, model, tokens_in, tokens_out, tokens_cached, cost_usd, prompt_tokens, completion_tokens, latency_ms, provider, task_class, failover_reason) values (" +
    sqlUuid(row.tenant_id) + ", " + sqlUuid(row.user_id) + ", " + sqlText(row.kind) + ", " + sqlText(row.model) + ", " +
    sqlInt(row.tokens_in) + ", " + sqlInt(row.tokens_out) + ", " + sqlInt(row.tokens_cached) + ", " + sqlNum(row.cost_usd) + ", " +
    sqlInt(row.prompt_tokens) + ", " + sqlInt(row.completion_tokens) + ", " + sqlInt(row.latency_ms) + ", " +
    sqlText(row.provider) + ", " + sqlText(row.task_class) + ", " + sqlText(row.failover_reason) + ")";
}

function writePostgres(row) {
  try {
    const url = process.env.DATABASE_URL || process.env.TED_USAGE_DATABASE_URL || "";
    const db = process.env.TED_USAGE_PG_DB || process.env.TED_RUNTIME_PG_DB || "";
    if (!url && !db) return false;
    const args = url
      ? ["psql", url, "-v", "ON_ERROR_STOP=1", "-c", insertSql(row)]
      : ["sudo", "-u", "postgres", "psql", "-d", db, "-v", "ON_ERROR_STOP=1", "-c", insertSql(row)];
    const r = spawnSync(args[0], args.slice(1), { encoding: "utf8" });
    if (r.error || r.status !== 0) return false;
    return true;
  } catch (e) {
    return false;
  }
}

async function writeRest(row) {
  const url = String(process.env.SUPABASE_URL || process.env.ND_SUPABASE_URL || "").replace(/\/$/, "");
  const key = String(process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || "");
  if (!url || !key) return false;
  if (!isUuid(row.tenant_id)) return false;
  const payload = Object.assign({}, row, {
    tenant_id: String(row.tenant_id).toLowerCase(),
    user_id: row.user_id && isUuid(row.user_id) ? String(row.user_id).toLowerCase() : null
  });
  const r = await fetch(url + "/rest/v1/usage_events", {
    method: "POST",
    headers: {
      apikey: key,
      Authorization: "Bearer " + key,
      "Content-Type": "application/json",
      Prefer: "return=minimal"
    },
    body: JSON.stringify(payload)
  });
  if (!r.ok) {
    const body = await r.text().catch(() => "");
    throw new Error("usage_events HTTP " + r.status + " " + body.slice(0, 180));
  }
  return true;
}

async function record(event) {
  const row = rowOf(event);
  try {
    if (sink) sink(row);
    if (!row.tenant_id) return { ok: true, skipped: "no_tenant" };
    if (!isUuid(row.tenant_id)) return { ok: true, skipped: "invalid_tenant" };
    if (writePostgres(row)) return { ok: true, via: "postgres" };
    if (await writeRest(row)) return { ok: true, via: "rest" };
    return { ok: true, skipped: "no_credentials" };
  } catch (e) {
    return { ok: false, error: String(e && e.message || e) };
  }
}

module.exports = { record, setSink, rowOf, isUuid, writePostgres, writeRest };
