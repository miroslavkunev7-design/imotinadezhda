// Stage 10 in-process + optional Postgres/REST persistence. Tenant+user scoped.
"use strict";

const crypto = require("crypto");
const P = require("../runtime/persist.js");

const routines = new Map();
const watchers = new Map();
const runs = new Map();
const events = new Map();
const notes = new Map();
const prefs = new Map();
const locks = new Map();

function rid() {
  return crypto.randomUUID ? crypto.randomUUID() : [
    crypto.randomBytes(4).toString("hex"),
    crypto.randomBytes(2).toString("hex"),
    "4" + crypto.randomBytes(2).toString("hex").slice(1),
    ((8 + (crypto.randomBytes(1)[0] % 4)).toString(16) + crypto.randomBytes(2).toString("hex").slice(1)),
    crypto.randomBytes(6).toString("hex")
  ].join("-");
}

function keyOf(ctx, id) {
  return String(ctx.tenantId) + ":" + String(ctx.userId) + ":" + String(id);
}

function prefKey(ctx) {
  return String(ctx.tenantId) + ":" + String(ctx.userId);
}

function owns(ctx, row) {
  return !!(row && row.tenant_id === ctx.tenantId && row.user_id === ctx.userId);
}

function resetStore() {
  routines.clear();
  watchers.clear();
  runs.clear();
  events.clear();
  notes.clear();
  prefs.clear();
  locks.clear();
}

function publicRoutine(row) {
  if (!row) return null;
  return {
    id: row.id,
    tenant_id: row.tenant_id,
    user_id: row.user_id,
    title: row.title || null,
    cron: row.cron,
    timezone: row.timezone,
    timing: row.timing || "exact",
    early_minutes: row.early_minutes || 0,
    late_minutes: row.late_minutes || 0,
    prompt: row.prompt || "",
    kind: row.kind || "cron",
    status: row.status || "active",
    enabled: row.enabled !== false,
    token_budget: row.token_budget,
    cost_budget: row.cost_budget,
    tokens_used: row.tokens_used || 0,
    next_run: row.next_run || null,
    last_run_at: row.last_run_at || null,
    filter: row.filter || {},
    quiet_hours: row.quiet_hours || null,
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

function publicWatcher(row) {
  if (!row) return null;
  return {
    id: row.id,
    tenant_id: row.tenant_id,
    user_id: row.user_id,
    source: row.source,
    kind: row.kind || row.source,
    filter: row.filter || {},
    target: row.target || {},
    priority_threshold: row.priority_threshold,
    quiet_hours: row.quiet_hours,
    max_per_hour: row.max_per_hour,
    enabled: row.enabled !== false,
    timezone: row.timezone || "Europe/Sofia",
    token_budget: row.token_budget,
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

function publicRun(row) {
  if (!row) return null;
  return {
    id: row.id,
    tenant_id: row.tenant_id,
    user_id: row.user_id,
    routine_id: row.routine_id,
    status: row.status,
    tokens: row.tokens || 0,
    filter_decision: row.filter_decision || null,
    skip_reason: row.skip_reason || null,
    started_at: row.started_at,
    finished_at: row.finished_at,
    created_at: row.created_at
  };
}

function publicEvent(row) {
  if (!row) return null;
  return {
    id: row.id,
    tenant_id: row.tenant_id,
    user_id: row.user_id,
    watcher_id: row.watcher_id,
    score: row.score,
    notified: !!row.notified,
    deferred: !!row.deferred,
    source: row.source || null,
    created_at: row.created_at
  };
}

async function persistRoutine(row) {
  if (!row || !P.isUuid(row.tenant_id) || !P.isUuid(row.id)) return row;
  const sql = "insert into public.routines (id, tenant_id, user_id, cron, timezone, prompt, next_run, title, timing, early_minutes, late_minutes, kind, status, enabled, token_budget, cost_budget, tokens_used, filter, quiet_hours, last_run_at, created_at, updated_at) values (" +
    P.sqlUuid(row.id) + "," + P.sqlUuid(row.tenant_id) + "," + P.sqlUuid(row.user_id) + "," +
    P.sqlText(row.cron) + "," + P.sqlText(row.timezone) + "," + P.sqlText(row.prompt) + "," +
    (row.next_run ? P.sqlText(row.next_run) + "::timestamptz" : "null") + "," +
    P.sqlText(row.title) + "," + P.sqlText(row.timing || "exact") + "," +
    Number(row.early_minutes || 0) + "," + Number(row.late_minutes || 0) + "," +
    P.sqlText(row.kind || "cron") + "," + P.sqlText(row.status || "active") + "," +
    (row.enabled === false ? "false" : "true") + "," +
    (row.token_budget == null ? "null" : Number(row.token_budget)) + "," +
    (row.cost_budget == null ? "null" : Number(row.cost_budget)) + "," +
    Number(row.tokens_used || 0) + "," + P.sqlJson(row.filter || {}) + "," + P.sqlJson(row.quiet_hours || {}) + "," +
    (row.last_run_at ? P.sqlText(row.last_run_at) + "::timestamptz" : "null") + ", now(), now()) " +
    "on conflict (id) do update set cron = excluded.cron, timezone = excluded.timezone, prompt = excluded.prompt, next_run = excluded.next_run, title = excluded.title, timing = excluded.timing, early_minutes = excluded.early_minutes, late_minutes = excluded.late_minutes, kind = excluded.kind, status = excluded.status, enabled = excluded.enabled, token_budget = excluded.token_budget, cost_budget = excluded.cost_budget, tokens_used = excluded.tokens_used, filter = excluded.filter, quiet_hours = excluded.quiet_hours, last_run_at = excluded.last_run_at, updated_at = now() where public.routines.tenant_id = excluded.tenant_id and public.routines.user_id = excluded.user_id";
  const local = P.psql(sql);
  if (local.ok) return row;
  await sbUpsert("routines", row, "id").catch(() => null);
  await P.sbRest("routines?id=eq." + encodeURIComponent(row.id) + "&tenant_id=eq." + encodeURIComponent(row.tenant_id) + "&user_id=eq." + encodeURIComponent(row.user_id), {
    method: "PATCH",
    headers: { Prefer: "return=representation" },
    body: JSON.stringify({
      cron: row.cron, timezone: row.timezone, prompt: row.prompt, next_run: row.next_run,
      title: row.title, timing: row.timing, status: row.status, enabled: row.enabled,
      token_budget: row.token_budget, tokens_used: row.tokens_used, updated_at: new Date().toISOString()
    })
  }).catch(() => null);
  return row;
}

async function sbUpsert(table, row, conflict) {
  return P.sbRest(table + "?on_conflict=" + encodeURIComponent(conflict || "id"), {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=representation" },
    body: JSON.stringify(row)
  });
}

async function persistRun(row) {
  if (!row || !P.isUuid(row.tenant_id) || !P.isUuid(row.id)) return row;
  const sql = "insert into public.routine_runs (id, tenant_id, user_id, routine_id, trigger_event, status, output, tokens, filter_decision, skip_reason, slot_key, dedup_hash, deferred, started_at, finished_at, created_at) values (" +
    P.sqlUuid(row.id) + "," + P.sqlUuid(row.tenant_id) + "," + P.sqlUuid(row.user_id) + "," + P.sqlUuid(row.routine_id) + "," +
    P.sqlJson(row.trigger_event || {}) + "," + P.sqlText(row.status) + "," + P.sqlJson(row.output || {}) + "," +
    Number(row.tokens || 0) + "," + P.sqlText(row.filter_decision) + "," + P.sqlText(row.skip_reason) + "," +
    P.sqlText(row.slot_key) + "," + P.sqlText(row.dedup_hash) + "," + (row.deferred ? "true" : "false") + "," +
    (row.started_at ? P.sqlText(row.started_at) + "::timestamptz" : "null") + "," +
    (row.finished_at ? P.sqlText(row.finished_at) + "::timestamptz" : "null") + ", now()) " +
    (row.slot_key
      ? "on conflict (tenant_id, routine_id, slot_key) do nothing"
      : "on conflict (id) do update set status = excluded.status, output = excluded.output, tokens = excluded.tokens, filter_decision = excluded.filter_decision, skip_reason = excluded.skip_reason, finished_at = excluded.finished_at where public.routine_runs.tenant_id = excluded.tenant_id and public.routine_runs.user_id = excluded.user_id");
  const local = P.psql(sql);
  if (!local.ok) {
    await sbUpsert("routine_runs", {
      id: row.id, tenant_id: row.tenant_id, user_id: row.user_id, routine_id: row.routine_id,
      trigger_event: row.trigger_event || {}, status: row.status, output: row.output || {},
      tokens: row.tokens || 0, filter_decision: row.filter_decision, skip_reason: row.skip_reason,
      slot_key: row.slot_key || null, dedup_hash: row.dedup_hash || null, deferred: !!row.deferred,
      started_at: row.started_at, finished_at: row.finished_at
    }, row.slot_key ? "tenant_id,routine_id,slot_key" : "id").catch(() => null);
  }
  return row;
}

function findSlotRun(tenantId, routineId, slotKey) {
  if (!slotKey) return null;
  for (const row of runs.values()) {
    if (row.tenant_id === tenantId && row.routine_id === routineId && row.slot_key === slotKey) return row;
  }
  const sql = "select id::text from public.routine_runs where tenant_id = " + P.sqlUuid(tenantId) +
    " and routine_id = " + P.sqlUuid(routineId) + " and slot_key = " + P.sqlText(slotKey) + " limit 1";
  const local = P.psql(sql);
  if (local.ok && String(local.stdout || "").trim()) return { id: String(local.stdout).trim() };
  return null;
}

function findDedup(ctx, hash, now) {
  const t = now instanceof Date ? now.getTime() : Date.now();
  for (const row of events.values()) {
    if (!owns(ctx, row) || row.dedup_hash !== hash) continue;
    const exp = row.expires_at ? Date.parse(row.expires_at) : 0;
    if (exp > t) return row;
  }
  const sql = "select id::text, expires_at from public.watcher_events where tenant_id = " + P.sqlUuid(ctx.tenantId) +
    " and user_id = " + P.sqlUuid(ctx.userId) + " and dedup_hash = " + P.sqlText(hash) + " limit 1";
  const local = P.psql(sql);
  if (local.ok && String(local.stdout || "").trim()) {
    const parts = String(local.stdout).trim().split("\t");
    const exp = parts[1] ? Date.parse(parts[1]) : 0;
    if (!parts[1] || exp > t) return { id: parts[0], expires_at: parts[1] };
    return { id: parts[0], expired: true };
  }
  return null;
}

async function deleteRoutineDb(ctx, id) {
  if (!P.isUuid(id) || !P.isUuid(ctx.tenantId)) return;
  P.psql("delete from public.routines where id = " + P.sqlUuid(id) + " and tenant_id = " + P.sqlUuid(ctx.tenantId) + " and user_id = " + P.sqlUuid(ctx.userId));
  await P.sbRest("routines?id=eq." + encodeURIComponent(id) + "&tenant_id=eq." + encodeURIComponent(ctx.tenantId) + "&user_id=eq." + encodeURIComponent(ctx.userId), { method: "DELETE" }).catch(() => null);
}

async function deleteWatcherDb(ctx, id) {
  if (!P.isUuid(id) || !P.isUuid(ctx.tenantId)) return;
  P.psql("delete from public.watchers where id = " + P.sqlUuid(id) + " and tenant_id = " + P.sqlUuid(ctx.tenantId) + " and user_id = " + P.sqlUuid(ctx.userId));
  await P.sbRest("watchers?id=eq." + encodeURIComponent(id) + "&tenant_id=eq." + encodeURIComponent(ctx.tenantId) + "&user_id=eq." + encodeURIComponent(ctx.userId), { method: "DELETE" }).catch(() => null);
}

async function persistWatcher(row) {
  if (!row || !P.isUuid(row.tenant_id) || !P.isUuid(row.id)) return row;
  const sql = "insert into public.watchers (id, tenant_id, user_id, source, filter, priority_threshold, quiet_hours, max_per_hour, enabled, kind, target, timezone, token_budget, created_at, updated_at) values (" +
    P.sqlUuid(row.id) + "," + P.sqlUuid(row.tenant_id) + "," + P.sqlUuid(row.user_id) + "," +
    P.sqlText(row.source) + "," + P.sqlJson(row.filter || {}) + "," + Number(row.priority_threshold || 60) + "," +
    P.sqlJson(row.quiet_hours || {}) + "," + Number(row.max_per_hour || 5) + "," + (row.enabled === false ? "false" : "true") + "," +
    P.sqlText(row.kind) + "," + P.sqlJson(row.target || {}) + "," + P.sqlText(row.timezone || "Europe/Sofia") + "," +
    (row.token_budget == null ? "null" : Number(row.token_budget)) + ", now(), now()) " +
    "on conflict (id) do update set source = excluded.source, filter = excluded.filter, enabled = excluded.enabled, kind = excluded.kind, target = excluded.target, quiet_hours = excluded.quiet_hours, max_per_hour = excluded.max_per_hour, timezone = excluded.timezone, token_budget = excluded.token_budget, updated_at = now() where public.watchers.tenant_id = excluded.tenant_id and public.watchers.user_id = excluded.user_id";
  const local = P.psql(sql);
  if (!local.ok) await sbUpsert("watchers", row, "id").catch(() => null);
  return row;
}

async function persistEvent(row) {
  if (!row || !P.isUuid(row.tenant_id) || !P.isUuid(row.id)) return row;
  const sql = "insert into public.watcher_events (id, tenant_id, user_id, watcher_id, dedup_hash, payload, score, notified, deferred, source, expires_at, created_at) values (" +
    P.sqlUuid(row.id) + "," + P.sqlUuid(row.tenant_id) + "," + P.sqlUuid(row.user_id) + "," + P.sqlUuid(row.watcher_id) + "," +
    P.sqlText(row.dedup_hash) + "," + P.sqlJson(row.payload || {}) + "," + Number(row.score || 0) + "," +
    (row.notified ? "true" : "false") + "," + (row.deferred ? "true" : "false") + "," + P.sqlText(row.source) + "," +
    (row.expires_at ? P.sqlText(row.expires_at) + "::timestamptz" : "null") + ", now()) " +
    "on conflict (tenant_id, user_id, dedup_hash) where dedup_hash is not null do update set notified = excluded.notified, deferred = excluded.deferred, score = excluded.score, expires_at = excluded.expires_at, payload = excluded.payload where public.watcher_events.tenant_id = excluded.tenant_id and public.watcher_events.user_id = excluded.user_id";
  const local = P.psql(sql);
  if (!local.ok) {
    await sbUpsert("watcher_events", {
      id: row.id, tenant_id: row.tenant_id, user_id: row.user_id, watcher_id: row.watcher_id,
      dedup_hash: row.dedup_hash, payload: row.payload || {}, score: row.score, notified: !!row.notified,
      deferred: !!row.deferred, source: row.source, expires_at: row.expires_at
    }, "tenant_id,user_id,dedup_hash").catch(() => null);
  }
  return row;
}

function listMap(map, ctx) {
  const out = [];
  for (const row of map.values()) if (owns(ctx, row)) out.push(row);
  return out;
}

module.exports = {
  rid, keyOf, prefKey, owns, resetStore,
  routines, watchers, runs, events, notes, prefs, locks,
  publicRoutine, publicWatcher, publicRun, publicEvent,
  persistRoutine, persistRun, persistWatcher, persistEvent, listMap,
  sbUpsert, findSlotRun, findDedup, deleteRoutineDb, deleteWatcherDb
};
