// Stage 09 subagent orchestrator: isolated child budgets, type allowlists, parallel fan-out, cancel.
"use strict";

const crypto = require("crypto");
const SAFETY = require("../../../packages/safety/index.js");
const USAGE = require("../../../packages/ai/usage.js");
const STORE = require("../../../packages/subagents/store.js");
const V = require("../../../packages/subagents/validate.js");
const RT = require("../../../packages/runtime/index.js");
const MEMORY = require("../../../packages/memory/index.js");
const CORE = require("../../../packages/connectors/index.js");
const P = require("../../../packages/runtime/persist.js");

const TYPES = {
  executor: ["sandbox.status", "sandbox.fs.read", "sandbox.fs.list", "sandbox.fs.write", "sandbox.shell"],
  computerUse: ["desktop.ensure", "browser.open", "browser.look", "browser.goto", "sandbox.status"],
  knowledgeWork: ["memory.search", "github.issues", "github.pulls", "github.repos"],
  watchVideo: ["video.watch", "video.transcript"],
  videoReview: ["video.review", "video.transcript"]
};

const DEFAULT_BUDGET = { tokens: 4000, cost_usd: 0.25, steps: 8 };
const running = new Map();

function uuid() {
  return crypto.randomUUID ? crypto.randomUUID() : ("s" + Date.now().toString(16) + Math.random().toString(16).slice(2));
}

function nowIso() {
  return new Date().toISOString();
}

function pickFinite(obj, keys) {
  for (let i = 0; i < keys.length; i++) {
    if (obj && Object.prototype.hasOwnProperty.call(obj, keys[i]) && obj[keys[i]] !== undefined && obj[keys[i]] !== null && obj[keys[i]] !== "") {
      return obj[keys[i]];
    }
  }
  return undefined;
}

function budgetOf(src) {
  const b = src && src.budget && typeof src.budget === "object" ? src.budget : src || {};
  const tokensRaw = pickFinite(b, ["max_tokens", "tokens", "budget_tokens"]);
  const costRaw = pickFinite(b, ["max_cost_usd", "cost_usd", "budget_cost_usd"]);
  const stepsRaw = pickFinite(b, ["max_steps", "steps", "budget_steps"]);
  function checked(raw, fallback, min, max) {
    if (raw === undefined) return fallback;
    const n = Number(raw);
    if (!Number.isFinite(n) || n < 0) return null;
    return Math.max(min, Math.min(max, n));
  }
  const tokens = checked(tokensRaw, DEFAULT_BUDGET.tokens, 1, 100000);
  const cost_usd = checked(costRaw, DEFAULT_BUDGET.cost_usd, 0.0001, 50);
  const steps = checked(stepsRaw, DEFAULT_BUDGET.steps, 1, 40);
  if (tokens == null || cost_usd == null || steps == null) return { error: "invalid_budget" };
  return { tokens, cost_usd, steps };
}

function runKey(ctx, id) {
  return String(ctx.tenantId) + ":" + String(ctx.userId) + ":" + String(id);
}

function allowTool(kind, tool) {
  const list = TYPES[kind] || [];
  return list.indexOf(String(tool || "")) !== -1;
}

function consume(run, cost) {
  const addTokens = Number(cost && cost.tokens || 40);
  const addCost = Number(cost && cost.cost_usd || 0.002);
  run.tokens = Number(run.tokens || 0) + addTokens;
  run.cost_usd = Number(run.cost_usd || 0) + addCost;
  run.steps = Number(run.steps || 0) + 1;
  if (run.tokens > run.budget_tokens || run.cost_usd > run.budget_cost_usd || run.steps > run.budget_steps) {
    run.status = "failed";
    run.error = "budget_exceeded";
    return false;
  }
  return true;
}

function summaryOf(run, extra) {
  const text = (extra && extra.summary) || (run.kind + " " + run.status + (run.error ? " (" + run.error + ")" : ""));
  return {
    id: run.id,
    kind: run.kind,
    status: run.status,
    summary: String(text).slice(0, 400),
    tokens: run.tokens || 0,
    steps: run.steps || 0,
    cost_usd: Number(run.cost_usd || 0),
    error: run.error || null
  };
}

async function recordUsage(ctx, run) {
  try {
    await USAGE.record({
      tenant_id: ctx.tenantId,
      user_id: ctx.userId,
      kind: "subagent",
      model: run.kind,
      tokens_in: run.tokens || 0,
      tokens_out: 0,
      cost_usd: run.cost_usd || 0
    });
  } catch (e) { /* usage must not fail the run */ }
}

function testMocks() {
  if (P.isProd()) return false;
  return process.env.TED_SUBAGENT_TEST === "1";
}

async function invokeAllowed(ctx, run, tool, args) {
  if (!allowTool(run.kind, tool)) {
    run.status = "failed";
    run.error = "tool_not_allowed";
    return { ok: false, error: "tool_not_allowed" };
  }
  if (!consume(run, { tokens: 80, cost_usd: 0.004 })) {
    return { ok: false, error: "budget_exceeded" };
  }
  if (tool === "sandbox.status") return RT.SANDBOX.statusBox(ctx);
  if (tool === "sandbox.fs.list") return RT.SANDBOX.listDir(ctx, (args && args.path) || ".");
  if (tool === "sandbox.fs.read") return RT.SANDBOX.readFile(ctx, args && args.path);
  if (tool === "sandbox.fs.write") return RT.SANDBOX.writeFile(ctx, args && args.path, args && args.content, { approvalId: args && args.approvalId });
  if (tool === "sandbox.shell") return RT.SANDBOX.runShell(ctx, args && args.command, { approvalId: args && args.approvalId });
  if (tool === "desktop.ensure") return RT.DESKTOP.ensureDisplay(ctx, "dot");
  if (tool === "browser.open") return RT.BROWSER.openBrowser(ctx, { agentId: "dot" });
  if (tool === "browser.look") return RT.BROWSER.look(ctx, { agentId: "dot" });
  if (tool === "browser.goto") return RT.BROWSER.gotoUrl(ctx, args && args.url, { agentId: "dot", approvalId: args && args.approvalId });
  if (tool === "memory.search") {
    const hits = await MEMORY.searchMemories({ tenantId: ctx.tenantId, userId: ctx.userId, forceLocalEmbed: true }, String((args && args.query) || ""), { limit: 5, forceLocalEmbed: true });
    return { ok: true, hits: (hits || []).map((h) => ({ id: h.id, content: SAFETY.fence("memory-search", String(h.content || "").slice(0, 200)) })) };
  }
  if (tool === "github.issues" || tool === "github.pulls" || tool === "github.repos") {
    const op = tool.split(".")[1];
    return CORE.exec(ctx, { provider: "github", op, args: args || {} });
  }
  if (tool === "video.watch" || tool === "video.transcript" || tool === "video.review") {
    const raw = String((args && (args.url || args.video)) || "");
    if (!raw) return { ok: true, video: null, note: "no_url" };
    try {
      const safe = await RT.BROWSER.assertPublicUrl(raw);
      return { ok: true, video: safe, fenced: SAFETY.fence("subagent:video", safe) };
    } catch (e) {
      return { ok: false, error: (e && e.code) || "ssrf" };
    }
  }
  return { ok: false, error: "unknown_tool" };
}

async function doWork(ctx, run, input) {
  const kind = run.kind;
  const delay = testMocks() ? Math.max(0, Math.min(200, Number(input.delayMs || 40))) : 0;
  if (delay) await new Promise((r) => setTimeout(r, delay));
  if (run._canceled) {
    run.status = "canceled";
    run.canceled_at = nowIso();
    return { summary: kind + " canceled" };
  }
  const requested = input.tool || (TYPES[kind] && TYPES[kind][0]);
  if (requested && !allowTool(kind, requested) && kind !== "coding") {
    run.status = "failed";
    run.error = "tool_not_allowed";
    return { summary: kind + " rejected tool " + String(requested).slice(0, 40) };
  }
  if (testMocks()) {
    if (!consume(run, { tokens: 80, cost_usd: 0.004 })) {
      return { summary: kind + " exceeded budget" };
    }
    if (kind === "executor") {
      const st = await RT.SANDBOX.statusBox(ctx).catch(() => ({ ok: false }));
      return { summary: "executor inspected sandbox " + ((st && st.sandbox && st.sandbox.status) || "unavailable") };
    }
    return { summary: kind + " completed" };
  }
  const tools = input.tool ? [input.tool] : (TYPES[kind] || []).slice(0, 3);
  const notes = [];
  for (let i = 0; i < tools.length; i++) {
    if (run._canceled) break;
    const out = await invokeAllowed(ctx, run, tools[i], {
      query: input.prompt || input.query,
      repo: input.repo,
      url: input.url || input.video,
      path: input.path,
      command: input.command,
      content: input.content,
      approvalId: input.approvalId
    });
    if (run.error === "budget_exceeded" || run.error === "tool_not_allowed") {
      return { summary: kind + " " + run.error };
    }
    notes.push(tools[i] + ":" + (out && out.ok === false ? (out.error || "fail") : "ok"));
  }
  return { summary: kind + " " + notes.join(",") };
}

async function finish(ctx, run, extra) {
  if (run.status === "running" || run.status === "queued") run.status = "completed";
  run.finished_at = nowIso();
  run.updated_at = run.finished_at;
  run.result = summaryOf(run, extra);
  await STORE.save(ctx, run);
  await recordUsage(ctx, run);
  await SAFETY.audit(ctx, { action: "subagent_finish", target: run.id, decision: run.status, payload: { kind: run.kind, tokens: run.tokens } });
  running.delete(runKey(ctx, run.id));
  return run;
}

async function spawnOne(ctx, input, parent) {
  if (!V.ctxOk(ctx)) return { ok: false, error: "tenant_user_required" };
  const kind = V.parseKind(input && input.kind);
  if (!kind || kind === "coding") return { ok: false, error: "invalid_kind" };
  const budget = budgetOf(input || {});
  if (budget.error) return { ok: false, error: "invalid_budget" };
  const id = uuid();
  const taskId = V.parseUuid(input && (input.taskId || input.task_id)) || (parent && parent.task_id) || null;
  const run = {
    id,
    tenant_id: ctx.tenantId,
    user_id: ctx.userId,
    task_id: taskId,
    parent_run_id: parent && parent.id || V.parseUuid(input && input.parentRunId) || null,
    kind,
    status: "queued",
    input: { prompt: String((input && (input.prompt || input.query)) || "").slice(0, 2000), tool: input && input.tool || null },
    result: {},
    tokens: 0,
    budget_tokens: budget.tokens,
    budget_cost_usd: budget.cost_usd,
    budget_steps: budget.steps,
    steps: 0,
    cost_usd: 0,
    error: null,
    created_at: nowIso(),
    updated_at: nowIso()
  };
  await STORE.save(ctx, run);
  running.set(runKey(ctx, run.id), run);
  run.status = "running";
  run.started_at = nowIso();
  await STORE.save(ctx, run);
  try {
    const extra = await doWork(ctx, run, input || {});
    if (run._canceled) {
      run.status = "canceled";
      run.canceled_at = nowIso();
      run.error = "canceled";
    }
    await finish(ctx, run, extra);
  } catch (e) {
    run.status = "failed";
    run.error = String(e && e.message || e).slice(0, 200);
    await finish(ctx, run, { summary: run.kind + " failed" });
  }
  return { ok: run.status === "completed", run: STORE.publicRun(run), summary: run.result };
}

async function spawn(ctx, input) {
  return spawnOne(ctx, input || {}, null);
}

async function fanout(ctx, input) {
  if (!V.ctxOk(ctx)) return { ok: false, error: "tenant_user_required" };
  const jobs = Array.isArray(input && input.jobs) ? input.jobs : [];
  if (jobs.length < 1) return { ok: false, error: "jobs_required" };
  if (jobs.length > 8) return { ok: false, error: "too_many_jobs" };
  const parentBudget = budgetOf(input || {});
  if (parentBudget.error) return { ok: false, error: "invalid_budget" };
  const parent = {
    id: uuid(),
    tenant_id: ctx.tenantId,
    user_id: ctx.userId,
    task_id: V.parseUuid(input.taskId || input.task_id) || null,
    kind: "executor",
    status: "running",
    input: { fanout: jobs.length },
    result: {},
    tokens: 0,
    budget_tokens: parentBudget.tokens,
    budget_cost_usd: parentBudget.cost_usd,
    budget_steps: parentBudget.steps,
    steps: 0,
    cost_usd: 0,
    started_at: nowIso(),
    created_at: nowIso()
  };
  await STORE.save(ctx, parent);
  running.set(runKey(ctx, parent.id), parent);
  const started = Date.now();
  const children = await Promise.all(jobs.map((job) => spawnOne(ctx, Object.assign({}, job, { taskId: parent.task_id, parentRunId: parent.id }), parent)));
  const summaries = children.map((c) => c.summary || (c.run && { id: c.run.id, status: c.run.status, summary: c.run.summary }));
  const tokens = children.reduce((n, c) => n + Number(c.run && c.run.tokens || 0), 0);
  parent.status = children.every((c) => c.run && c.run.status === "completed") ? "completed" : (children.some((c) => c.run && c.run.status === "canceled") ? "canceled" : "failed");
  parent.tokens = tokens;
  parent.finished_at = nowIso();
  parent.result = {
    summary: children.length + " subagents, " + children.filter((c) => c.run && c.run.status === "completed").length + " completed",
    children: summaries,
    elapsed_ms: Date.now() - started
  };
  await STORE.save(ctx, parent);
  running.delete(runKey(ctx, parent.id));
  return {
    ok: parent.status === "completed",
    parent: STORE.publicRun(parent),
    runs: children.map((c) => c.run),
    summaries,
    tokens,
    summary: parent.result.summary
  };
}

async function status(ctx, id) {
  if (!V.ctxOk(ctx)) return { ok: false, error: "tenant_user_required" };
  const runId = V.parseUuid(id);
  if (!runId) return { ok: false, error: "invalid_id" };
  const row = running.get(runKey(ctx, runId)) || await STORE.load(ctx, runId);
  if (!row || !STORE.owns(ctx, row)) return { ok: false, error: "not_found" };
  return { ok: true, run: STORE.publicRun(row), summary: row.result || null };
}

async function list(ctx, filter) {
  if (!V.ctxOk(ctx)) return { ok: false, error: "tenant_user_required" };
  const taskId = filter && V.parseUuid(filter.taskId || filter.task_id);
  const rows = await STORE.list(ctx, taskId ? { task_id: taskId } : null);
  return { ok: true, runs: rows.map(STORE.publicRun) };
}

async function cancel(ctx, id) {
  if (!V.ctxOk(ctx)) return { ok: false, error: "tenant_user_required" };
  const runId = V.parseUuid(id);
  if (!runId) return { ok: false, error: "invalid_id" };
  const row = running.get(runKey(ctx, runId)) || await STORE.load(ctx, runId);
  if (!row || !STORE.owns(ctx, row)) return { ok: false, error: "not_found" };
  row._canceled = true;
  if (row.status === "queued" || row.status === "running") {
    row.status = "canceled";
    row.canceled_at = nowIso();
    row.error = "canceled";
    row.finished_at = row.canceled_at;
    row.result = summaryOf(row, { summary: row.kind + " canceled" });
    await STORE.save(ctx, row);
  }
  running.delete(runKey(ctx, runId));
  await SAFETY.audit(ctx, { action: "subagent_cancel", target: runId, decision: "canceled", payload: {} });
  return { ok: true, run: STORE.publicRun(row) };
}

async function stopAll(ctx, input) {
  if (!V.ctxOk(ctx)) return { ok: false, error: "tenant_user_required" };
  const parentId = input && V.parseUuid(input.parentRunId || input.parent_run_id || input.taskId || input.task_id);
  const rows = (await STORE.list(ctx, null)).filter((r) => {
    if (r.status !== "queued" && r.status !== "running") return false;
    if (!parentId) return true;
    return r.id === parentId || r.parent_run_id === parentId || r.task_id === parentId;
  });
  const canceled = [];
  for (let i = 0; i < rows.length; i++) {
    const out = await cancel(ctx, rows[i].id);
    if (out.ok) canceled.push(out.run);
  }
  return { ok: true, canceled };
}

function resetOrchestrator() {
  running.clear();
  STORE.resetStore();
}

module.exports = {
  TYPES,
  DEFAULT_BUDGET,
  allowTool,
  spawn,
  fanout,
  status,
  list,
  cancel,
  stopAll,
  resetOrchestrator
};
