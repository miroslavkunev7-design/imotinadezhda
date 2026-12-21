// In-process + Postgres/REST persistence for subagent_runs. Tenant+user scoped.
"use strict";

const P = require("../runtime/persist.js");
const V = require("./validate.js");
const R = require("./rows.js");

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

function normalize(row) {
  if (!row) return null;
  let result = row.result;
  if (typeof result === "string") result = R.parseJson(result, {});
  return Object.assign({}, row, { result: result || {} });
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
    "on conflict (id) do update set status = excluded.status, result = excluded.result, tokens = excluded.tokens, steps = excluded.steps, cost_usd = excluded.cost_usd, error = excluded.error, started_at = excluded.started_at, finished_at = excluded.finished_at, canceled_at = excluded.canceled_at, updated_at = now() where public.subagent_runs.tenant_id = excluded.tenant_id and public.subagent_runs.user_id = excluded.user_id";
  const local = P.psql(sql);
  if (local.ok) return row;
  const patchRel = "subagent_runs?id=eq." + encodeURIComponent(row.id) + "&tenant_id=eq." + encodeURIComponent(row.tenant_id) + "&user_id=eq." + encodeURIComponent(row.user_id);
  const patched = await P.sbRest(patchRel, {
    method: "PATCH",
    headers: { Prefer: "return=representation" },
    body: JSON.stringify({
      status: row.status,
      result: row.result || {},
      tokens: row.tokens || 0,
      steps: row.steps || 0,
      cost_usd: row.cost_usd || 0,
      error: row.error || null,
      started_at: row.started_at || null,
      finished_at: row.finished_at || null,
      canceled_at: row.canceled_at || null,
      updated_at: new Date().toISOString()
    })
  }).catch(() => ({ ok: false }));
  if (patched && patched.ok && Array.isArray(patched.json) && patched.json.length) return row;
  await P.sbRest("subagent_runs", {
    method: "POST",
    headers: { Prefer: "return=minimal" },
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

const SELECT_COLS = "id, tenant_id, user_id, task_id, parent_run_id, kind, status, tokens, budget_tokens, budget_cost_usd, budget_steps, steps, cost_usd, error, result, started_at, finished_at, canceled_at, created_at, updated_at";

async function load(ctx, id) {
  const mem = runs.get(keyOf(ctx, id));
  if (mem && owns(ctx, mem)) return mem;
  if (!P.isUuid(id) || !V.ctxOk(ctx)) return null;
  const sql = "select " + SELECT_COLS + " from public.subagent_runs where id = " +
    P.sqlUuid(id) + " and tenant_id = " + P.sqlUuid(ctx.tenantId) + " and user_id = " + P.sqlUuid(ctx.userId) + " limit 1";
  const pg = R.psqlJson(sql);
  if (pg.ok && pg.rows[0]) {
    const row = normalize(pg.rows[0]);
    if (!owns(ctx, row)) return null;
    runs.set(keyOf(ctx, row.id), row);
    return row;
  }
  const rest = await P.sbRest("subagent_runs?id=eq." + encodeURIComponent(id) + "&tenant_id=eq." + encodeURIComponent(ctx.tenantId) + "&user_id=eq." + encodeURIComponent(ctx.userId) + "&select=" + SELECT_COLS + "&limit=1");
  if (rest.ok && Array.isArray(rest.json) && rest.json[0] && owns(ctx, rest.json[0])) {
    const row = normalize(rest.json[0]);
    runs.set(keyOf(ctx, row.id), row);
    return row;
  }
  return null;
}

async function list(ctx, filter) {
  if (!V.ctxOk(ctx)) return [];
  const taskId = filter && filter.task_id;
  let sql = "select " + SELECT_COLS + " from public.subagent_runs where tenant_id = " + P.sqlUuid(ctx.tenantId) +
    " and user_id = " + P.sqlUuid(ctx.userId);
  if (taskId && P.isUuid(taskId)) sql += " and task_id = " + P.sqlUuid(taskId);
  sql += " order by created_at desc nulls last limit 100";
  const pg = R.psqlJson(sql);
  if (pg.ok) {
    pg.rows.forEach((raw) => {
      const row = normalize(raw);
      if (owns(ctx, row)) runs.set(keyOf(ctx, row.id), row);
    });
  } else {
    let rel = "subagent_runs?tenant_id=eq." + encodeURIComponent(ctx.tenantId) + "&user_id=eq." + encodeURIComponent(ctx.userId) + "&select=" + SELECT_COLS + "&order=created_at.desc&limit=100";
    if (taskId && P.isUuid(taskId)) rel += "&task_id=eq." + encodeURIComponent(taskId);
    const rest = await P.sbRest(rel);
    if (rest.ok && Array.isArray(rest.json)) {
      rest.json.forEach((raw) => {
        const row = normalize(raw);
        if (owns(ctx, row)) runs.set(keyOf(ctx, row.id), row);
      });
    }
  }
  return listMem(ctx, filter);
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

module.exports = { publicRun, owns, persist, load, list, putMem, listMem, resetStore, save, runs };
