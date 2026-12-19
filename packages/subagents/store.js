// In-process + Postgres/REST persistence for subagent_runs. Tenant+user scoped.
"use strict";

const P = require("../runtime/persist.js");
const V = require("./validate.js");

const runs = new Map();

function keyOf(ctx, id) {
  return String(ctx.tenantId) + ":" + String(ctx.userId) + ":" + String(id);
}

function publicRun(row) {
  if (!row) return null;
  return {
    id: row.id,
    tenant_id: row.tenant_id,
    user_id: row.user_id,
    task_id: row.task_id || null,
    parent_run_id: row.parent_run_id || null,
    kind: row.kind,
    status: row.status,
    tokens: row.tokens || 0,
    budget_tokens: row.budget_tokens,
    budget_cost_usd: row.budget_cost_usd,
    budget_steps: row.budget_steps,
    steps: row.steps || 0,
    cost_usd: row.cost_usd || 0,
    error: row.error || null,
    summary: row.result && row.result.summary ? row.result.summary : (row.summary || null),
    started_at: row.started_at || null,
    finished_at: row.finished_at || null,
    canceled_at: row.canceled_at || null,
    created_at: row.created_at || null,
    updated_at: row.updated_at || null
  };
}

function owns(ctx, row) {
  return !!(row && row.tenant_id === ctx.tenantId && row.user_id === ctx.userId);
}

async function persist(row) {
  if (!row || !P.isUuid(row.tenant_id) || !P.isUuid(row.id)) return row;
  const sql = "insert into public.subagent_runs (id, tenant_id, user_id, task_id, parent_run_id, kind, status, input, result, tokens, budget_tokens, budget_cost_usd, budget_steps, steps, cost_usd, error, started_at, finished_at, canceled_at, created_at, updated_at) values (" +
    P.sqlUuid(row.id) + "," + P.sqlUuid(row.tenant_id) + "," + P.sqlUuid(row.user_id) + "," + P.sqlUuid(row.task_id) + "," + P.sqlUuid(row.parent_run_id) + "," +
    P.sqlText(row.kind) + "," + P.sqlText(row.status) + "," + P.sqlJson(row.input || {}) + "," + P.sqlJson(row.result || {}) + "," +
    Number(row.tokens || 0) + "," + (row.budget_tokens == null ? "null" : Number(row.budget_tokens)) + "," +
    (row.budget_cost_usd == null ? "null" : Number(row.budget_cost_usd)) + "," + (row.budget_steps == null ? "null" : Number(row.budget_steps)) + "," +
    Number(row.steps || 0) + "," + Number(row.cost_usd || 0) + "," + P.sqlText(row.error) + "," +
    (row.started_at ? P.sqlText(row.started_at) + "::timestamptz" : "null") + "," +
    (row.finished_at ? P.sqlText(row.finished_at) + "::timestamptz" : "null") + "," +
    (row.canceled_at ? P.sqlText(row.canceled_at) + "::timestamptz" : "null") + ", now(), now()) " +
    "on conflict (id) do update set status = excluded.status, result = excluded.result, tokens = excluded.tokens, steps = excluded.steps, cost_usd = excluded.cost_usd, error = excluded.error, started_at = excluded.started_at, finished_at = excluded.finished_at, canceled_at = excluded.canceled_at, updated_at = now()";
  const local = P.psql(sql);
  if (local.ok) return row;
  await P.sbRest("subagent_runs?on_conflict=id", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify({
      id: row.id,
      tenant_id: row.tenant_id,
      user_id: row.user_id,
      task_id: row.task_id || null,
      parent_run_id: row.parent_run_id || null,
      kind: row.kind,
      status: row.status,
      input: row.input || {},
      result: row.result || {},
      tokens: row.tokens || 0,
      budget_tokens: row.budget_tokens,
      budget_cost_usd: row.budget_cost_usd,
      budget_steps: row.budget_steps,
      steps: row.steps || 0,
      cost_usd: row.cost_usd || 0,
      error: row.error || null,
      started_at: row.started_at || null,
      finished_at: row.finished_at || null,
      canceled_at: row.canceled_at || null,
      updated_at: new Date().toISOString()
    })
  }).catch(() => null);
  return row;
}

async function load(ctx, id) {
  const mem = runs.get(keyOf(ctx, id));
  if (mem && owns(ctx, mem)) return mem;
  if (!P.isUuid(id)) return null;
  const sql = "select id, tenant_id, user_id, task_id, parent_run_id, kind, status, tokens, budget_tokens, budget_cost_usd, budget_steps, steps, cost_usd, error, result, started_at, finished_at, canceled_at, created_at, updated_at from public.subagent_runs where id = " +
    P.sqlUuid(id) + " and tenant_id = " + P.sqlUuid(ctx.tenantId) + " and user_id = " + P.sqlUuid(ctx.userId) + " limit 1";
  const pg = P.psql(sql);
  if (pg.ok && String(pg.stdout || "").trim()) {
    const p = String(pg.stdout).trim().split("\t");
    let result = {};
    try { result = JSON.parse(p[14] || "{}"); } catch (e) { result = {}; }
    const row = {
      id: p[0], tenant_id: p[1], user_id: p[2], task_id: p[3] || null, parent_run_id: p[4] || null,
      kind: p[5], status: p[6], tokens: Number(p[7]) || 0, budget_tokens: p[8] ? Number(p[8]) : null,
      budget_cost_usd: p[9] ? Number(p[9]) : null, budget_steps: p[10] ? Number(p[10]) : null,
      steps: Number(p[11]) || 0, cost_usd: Number(p[12]) || 0, error: p[13] || null, result,
      started_at: p[15] || null, finished_at: p[16] || null, canceled_at: p[17] || null,
      created_at: p[18] || null, updated_at: p[19] || null
    };
    if (!owns(ctx, row)) return null;
    runs.set(keyOf(ctx, row.id), row);
    return row;
  }
  const rest = await P.sbRest("subagent_runs?id=eq." + encodeURIComponent(id) + "&tenant_id=eq." + encodeURIComponent(ctx.tenantId) + "&user_id=eq." + encodeURIComponent(ctx.userId) + "&select=id,tenant_id,user_id,task_id,parent_run_id,kind,status,tokens,budget_tokens,budget_cost_usd,budget_steps,steps,cost_usd,error,result,started_at,finished_at,canceled_at,created_at,updated_at&limit=1");
  if (rest.ok && Array.isArray(rest.json) && rest.json[0] && owns(ctx, rest.json[0])) {
    runs.set(keyOf(ctx, rest.json[0].id), rest.json[0]);
    return rest.json[0];
  }
  return null;
}

function putMem(ctx, row) {
  runs.set(keyOf(ctx, row.id), row);
  return row;
}

function listMem(ctx, filter) {
  const out = [];
  runs.forEach((row) => {
    if (!owns(ctx, row)) return;
    if (filter && filter.task_id && row.task_id !== filter.task_id) return;
    if (filter && filter.parent_run_id && row.parent_run_id !== filter.parent_run_id) return;
    out.push(row);
  });
  return out;
}

function resetStore() {
  runs.clear();
}

async function save(ctx, row) {
  if (!V.ctxOk(ctx) || !owns(ctx, row)) return null;
  putMem(ctx, row);
  await persist(row);
  return row;
}

module.exports = { publicRun, owns, persist, load, putMem, listMem, resetStore, save, runs };
