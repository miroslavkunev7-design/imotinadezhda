// Stage 10 unified 24/7 routines + watchers engine.
"use strict";

const P = require("../runtime/persist.js");
const SAFETY = require("../safety/index.js");
const FENCE = require("../safety/fence.js");
const SCHED = require("./scheduler.js");
const FILTERS = require("./filters.js");
const THROTTLE = require("./throttle.js");
const HOOKS = require("./webhooks.js");
const STORE = require("./store.js");
const WATCH = require("../watchers/index.js");

let llmWakes = 0;
let llmImpl = null;

function resetEngine() {
  STORE.resetStore();
  THROTTLE.resetThrottle();
  llmWakes = 0;
}

function setLlm(fn) { llmImpl = typeof fn === "function" ? fn : null; }
function llmCount() { return llmWakes; }

function ctxOk(ctx) { return P.ctxOk(ctx); }

function testMode() {
  return !P.isProd() && process.env.TED_ROUTINE_TEST === "1";
}

function prefsOf(ctx) {
  const k = STORE.prefKey(ctx);
  if (!STORE.prefs.has(k)) {
    STORE.prefs.set(k, {
      tenant_id: ctx.tenantId,
      user_id: ctx.userId,
      timezone: "Europe/Sofia",
      quiet_hours: Object.assign({}, THROTTLE.DEFAULT_QUIET),
      max_per_hour: 5,
      cooldown_ms: 60000,
      critical_override: true
    });
  }
  return STORE.prefs.get(k);
}

function scopedGet(map, ctx, id) {
  const row = map.get(STORE.keyOf(ctx, id));
  return STORE.owns(ctx, row) ? row : null;
}

async function wakeLlm(ctx, prompt, untrusted) {
  llmWakes += 1;
  const fenced = untrusted ? FENCE.fence("webhook", untrusted) : "";
  const text = String(prompt || "") + (fenced ? "\n" + fenced : "");
  if (llmImpl) return llmImpl(ctx, text);
  return { ok: true, text: "ok", tokens: Math.min(200, Math.max(8, Math.ceil(text.length / 8))) };
}

function budgetOk(row, addTokens, addCost) {
  const budget = SCHED.finiteBudget(row.token_budget, null);
  if (row.token_budget != null && budget == null) return { ok: false, error: "invalid_budget" };
  const costBudget = SCHED.finiteBudget(row.cost_budget, null);
  if (row.cost_budget != null && costBudget == null) return { ok: false, error: "invalid_budget" };
  if (budget != null) {
    const used = Number(row.tokens_used || 0) + Number(addTokens || 0);
    if (!Number.isFinite(used)) return { ok: false, error: "invalid_budget" };
    if (used > budget) return { ok: false, error: "budget_exceeded" };
  }
  if (costBudget != null) {
    const usedCost = Number(row.cost_used || 0) + Number(addCost || 0);
    if (!Number.isFinite(usedCost)) return { ok: false, error: "invalid_budget" };
    if (usedCost > costBudget) return { ok: false, error: "budget_exceeded" };
  }
  return { ok: true, budget, costBudget };
}

async function maybeExternal(ctx, action) {
  if (!action || !action.tool) return { ok: true };
  const gate = await SAFETY.guard(ctx, { tool: action.tool, args: action.args || {} });
  if (gate && gate.ok) return gate;
  return { ok: false, error: "approval_required", approval: gate && gate.approval };
}

function createRoutine(ctx, body) {
  if (!ctxOk(ctx)) return { ok: false, error: "forbidden" };
  const cron = String(body.cron || "").trim();
  if (cron && !SCHED.parseCron(cron)) return { ok: false, error: "invalid_cron" };
  const tokenBudget = body.token_budget != null ? body.token_budget : body.tokenBudget;
  if (tokenBudget != null && SCHED.finiteBudget(tokenBudget, null) == null) return { ok: false, error: "invalid_budget" };
  const costBudget = body.cost_budget != null ? body.cost_budget : body.costBudget;
  if (costBudget != null && SCHED.finiteBudget(costBudget, null) == null) return { ok: false, error: "invalid_budget" };
  const early = body.earlyMinutes != null ? body.earlyMinutes : body.early_minutes;
  const late = body.lateMinutes != null ? body.lateMinutes : body.late_minutes;
  if (early != null && SCHED.finiteBudget(early, null) == null) return { ok: false, error: "invalid_window" };
  if (late != null && SCHED.finiteBudget(late, null) == null) return { ok: false, error: "invalid_window" };
  const id = STORE.rid();
  const tz = String(body.timezone || prefsOf(ctx).timezone || "Europe/Sofia");
  if (!SCHED.validTimezone(tz)) return { ok: false, error: "invalid_timezone" };
  if (body.timing != null && body.timing !== "exact" && body.timing !== "flexible") return { ok: false, error: "invalid_timing" };
  const now = new Date();
  const next = cron ? SCHED.nextCron(cron, tz, now) : (body.next_run || body.at ? new Date(body.next_run || body.at) : null);
  const row = {
    id,
    tenant_id: ctx.tenantId,
    user_id: ctx.userId,
    title: String(body.title || body.name || "Рутина").slice(0, 120),
    cron: cron || null,
    timezone: tz,
    timing: body.timing === "flexible" ? "flexible" : "exact",
    early_minutes: Number(early || 0),
    late_minutes: Number(late || 0),
    prompt: String(body.prompt || body.text || "").slice(0, 4000),
    kind: String(body.kind || "cron"),
    status: "active",
    enabled: body.enabled !== false,
    token_budget: tokenBudget == null ? null : Number(tokenBudget),
    cost_budget: costBudget == null ? null : Number(costBudget),
    tokens_used: 0,
    filter: body.filter && typeof body.filter === "object" ? body.filter : {},
    quiet_hours: body.quiet_hours || body.quietHours || prefsOf(ctx).quiet_hours,
    next_run: next && Number.isFinite(new Date(next).getTime()) ? new Date(next).toISOString() : null,
    once: !cron,
    last_run_at: null,
    page_id: body.page_id || body.pageId || null,
    canvas_id: body.canvas_id || body.canvasId || null,
    data_slot: body.data_slot || body.slot || null,
    created_at: now.toISOString(),
    updated_at: now.toISOString()
  };
  STORE.routines.set(STORE.keyOf(ctx, id), row);
  STORE.persistRoutine(row).catch(() => null);
  return { ok: true, routine: STORE.publicRoutine(row) };
}

function listRoutines(ctx) {
  if (!ctxOk(ctx)) return { ok: false, error: "forbidden" };
  return { ok: true, routines: STORE.listMap(STORE.routines, ctx).map(STORE.publicRoutine) };
}

function getRoutine(ctx, id) {
  if (!ctxOk(ctx)) return { ok: false, error: "forbidden" };
  const row = scopedGet(STORE.routines, ctx, id);
  return row ? { ok: true, routine: STORE.publicRoutine(row) } : { ok: false, error: "not_found" };
}

function patchRoutine(ctx, id, patch) {
  if (!ctxOk(ctx)) return { ok: false, error: "forbidden" };
  const row = scopedGet(STORE.routines, ctx, id);
  if (!row) return { ok: false, error: "not_found" };
  if (patch.status != null) {
    if (patch.status !== "active" && patch.status !== "paused") return { ok: false, error: "invalid_status" };
    row.status = patch.status;
  }
  if (patch.enabled != null) row.enabled = !!patch.enabled;
  if (patch.timing != null) {
    if (patch.timing !== "exact" && patch.timing !== "flexible") return { ok: false, error: "invalid_timing" };
    row.timing = patch.timing;
  }
  if (patch.timezone != null) {
    if (!SCHED.validTimezone(patch.timezone)) return { ok: false, error: "invalid_timezone" };
    row.timezone = String(patch.timezone);
  }
  if (patch.cron) {
    if (!SCHED.parseCron(patch.cron)) return { ok: false, error: "invalid_cron" };
    row.cron = patch.cron;
    const nxt = SCHED.nextCron(row.cron, row.timezone, new Date());
    row.next_run = nxt ? nxt.toISOString() : null;
  }
  if (patch.prompt != null) row.prompt = String(patch.prompt).slice(0, 4000);
  if (patch.token_budget != null || patch.tokenBudget != null) {
    const b = patch.token_budget != null ? patch.token_budget : patch.tokenBudget;
    if (SCHED.finiteBudget(b, null) == null) return { ok: false, error: "invalid_budget" };
    row.token_budget = Number(b);
  }
  if (patch.cost_budget != null || patch.costBudget != null) {
    const b = patch.cost_budget != null ? patch.cost_budget : patch.costBudget;
    if (SCHED.finiteBudget(b, null) == null) return { ok: false, error: "invalid_budget" };
    row.cost_budget = Number(b);
  }
  row.updated_at = new Date().toISOString();
  STORE.persistRoutine(row).catch(() => null);
  return { ok: true, routine: STORE.publicRoutine(row) };
}

function deleteRoutine(ctx, id) {
  if (!ctxOk(ctx)) return { ok: false, error: "forbidden" };
  const row = scopedGet(STORE.routines, ctx, id);
  if (!row) return { ok: false, error: "not_found" };
  STORE.routines.delete(STORE.keyOf(ctx, id));
  STORE.deleteRoutineDb(ctx, id).catch(() => null);
  return { ok: true };
}

function listRuns(ctx, routineId) {
  if (!ctxOk(ctx)) return { ok: false, error: "forbidden" };
  const out = STORE.listMap(STORE.runs, ctx).filter((r) => !routineId || r.routine_id === routineId).map(STORE.publicRun);
  return { ok: true, runs: out };
}

async function recordRun(ctx, fields) {
  const row = Object.assign({
    id: STORE.rid(),
    tenant_id: ctx.tenantId,
    user_id: ctx.userId,
    created_at: new Date().toISOString()
  }, fields);
  STORE.runs.set(STORE.keyOf(ctx, row.id), row);
  await STORE.persistRun(row);
  return row;
}

async function executeRoutine(ctx, routine, now, trigger) {
  const slotInfo = routine.cron ? SCHED.slotWindow(routine, now) : { slot: now };
  const slot = slotInfo && slotInfo.slot ? slotInfo.slot : now;
  const lk = SCHED.lockKey(routine, slot);
  if (STORE.locks.has(lk) || STORE.findSlotRun(routine.tenant_id, routine.id, lk)) {
    return { ok: true, skipped: true, reason: "idempotent" };
  }

  if (trigger) {
    const decision = FILTERS.applyFilter(routine.filter, trigger);
    if (decision.decision === "drop") {
      const run = await recordRun(ctx, {
        routine_id: routine.id,
        trigger_event: { source: trigger.source, type: trigger.type },
        status: "skipped",
        filter_decision: "drop",
        skip_reason: decision.reason,
        tokens: 0,
        slot_key: null,
        started_at: now.toISOString(),
        finished_at: now.toISOString(),
        output: { filter: decision }
      });
      return { ok: true, skipped: true, reason: "filter_drop", run: STORE.publicRun(run), llm: false };
    }
  }

  STORE.locks.set(lk, Date.now());

  const estimate = 32;
  const bud = budgetOk(routine, estimate, 0);
  if (!bud.ok) {
    const run = await recordRun(ctx, {
      routine_id: routine.id,
      status: "skipped",
      skip_reason: bud.error,
      tokens: 0,
      started_at: now.toISOString(),
      finished_at: now.toISOString()
    });
    return { ok: false, error: bud.error, run: STORE.publicRun(run) };
  }

  const started = now.toISOString();
  let output = { ok: true };
  if (routine.kind === "briefing") {
    output = buildBriefing(ctx, now);
  } else {
    const llm = await wakeLlm(ctx, routine.prompt, trigger ? JSON.stringify({ source: trigger.source, type: trigger.type, title: trigger.title }) : "");
    const tokens = llm && Number.isFinite(Number(llm.tokens)) ? Number(llm.tokens) : estimate;
    const after = budgetOk(routine, tokens, llm && llm.cost);
    if (!after.ok) {
      const run = await recordRun(ctx, {
        routine_id: routine.id, status: "failed", skip_reason: after.error, tokens: 0,
        started_at: started, finished_at: new Date().toISOString()
      });
      return { ok: false, error: after.error, run: STORE.publicRun(run) };
    }
    routine.tokens_used = Number(routine.tokens_used || 0) + tokens;
    output = { text: llm && llm.text, tokens };
  }

  try {
    const PAGES = require("../pages/index.js");
    if (PAGES && typeof PAGES.applyRoutineSlot === "function") {
      const slotted = await PAGES.applyRoutineSlot(ctx, routine, output);
      if (slotted && slotted.ok) output = Object.assign({}, output, { page_slot: slotted.slot, canvas_id: slotted.canvas && slotted.canvas.id });
    }
  } catch (e) { /* live canvas slots stay optional if pages are unavailable */ }

  if (trigger && trigger.external) {
    const ext = await maybeExternal(ctx, trigger.external);
    if (!ext.ok) {
      const run = await recordRun(ctx, {
        routine_id: routine.id, status: "queued", skip_reason: "approval_required",
        started_at: started, finished_at: new Date().toISOString(), output: { approval: true }
      });
      return { ok: false, error: "approval_required", approval: ext.approval, run: STORE.publicRun(run) };
    }
  }

  routine.last_run_at = started;
  if (routine.cron) {
    const nxt = SCHED.nextCron(routine.cron, routine.timezone, now);
    routine.next_run = nxt ? nxt.toISOString() : null;
  }
  STORE.persistRoutine(routine).catch(() => null);
  const run = await recordRun(ctx, {
    routine_id: routine.id,
    trigger_event: trigger ? { source: trigger.source, type: trigger.type } : { kind: "cron" },
    status: "succeeded",
    tokens: output.tokens || 0,
    started_at: started,
    finished_at: new Date().toISOString(),
    output,
    filter_decision: trigger ? "allow" : null,
    slot_key: lk
  });
  return { ok: true, run: STORE.publicRun(run), routine: STORE.publicRoutine(routine) };
}

async function tick(ctx, nowInput) {
  const now = nowInput instanceof Date ? nowInput : new Date(nowInput || Date.now());
  const ran = [];
  const list = ctx && ctx.tenantId ? STORE.listMap(STORE.routines, ctx) : [...STORE.routines.values()];
  for (const routine of list) {
    if (!SCHED.isDue(routine, now)) continue;
    const c = { tenantId: routine.tenant_id, userId: routine.user_id };
    const result = await executeRoutine(c, routine, now, null);
    ran.push(result);
  }
  return { ok: true, ran, at: now.toISOString() };
}

function createWatcher(ctx, body) {
  if (!ctxOk(ctx)) return { ok: false, error: "forbidden" };
  const tokenBudget = body.token_budget != null ? body.token_budget : body.tokenBudget;
  if (tokenBudget != null && SCHED.finiteBudget(tokenBudget, null) == null) return { ok: false, error: "invalid_budget" };
  const tzW = String(body.timezone || prefsOf(ctx).timezone);
  if (!SCHED.validTimezone(tzW)) return { ok: false, error: "invalid_timezone" };
  if (body.max_per_hour != null) {
    const n = THROTTLE.finiteNum(body.max_per_hour);
    if (n == null || n < 0) return { ok: false, error: "invalid_rate" };
  }
  const id = STORE.rid();
  const now = new Date().toISOString();
  const row = {
    id,
    tenant_id: ctx.tenantId,
    user_id: ctx.userId,
    source: String(body.source || body.kind || "generic"),
    kind: String(body.kind || body.source || "generic"),
    filter: body.filter && typeof body.filter === "object" ? body.filter : {},
    target: body.target && typeof body.target === "object" ? body.target : (body.criteria || {}),
    priority_threshold: Number.isFinite(Number(body.priority_threshold)) ? Number(body.priority_threshold) : 60,
    quiet_hours: body.quiet_hours || body.quietHours || prefsOf(ctx).quiet_hours,
    max_per_hour: THROTTLE.finiteNum(body.max_per_hour) != null ? THROTTLE.finiteNum(body.max_per_hour) : prefsOf(ctx).max_per_hour,
    enabled: body.enabled !== false,
    timezone: tzW,
    token_budget: tokenBudget == null ? null : Number(tokenBudget),
    created_at: now,
    updated_at: now
  };
  STORE.watchers.set(STORE.keyOf(ctx, id), row);
  STORE.persistWatcher(row).catch(() => null);
  return { ok: true, watcher: STORE.publicWatcher(row) };
}

function listWatchers(ctx) {
  if (!ctxOk(ctx)) return { ok: false, error: "forbidden" };
  return { ok: true, watchers: STORE.listMap(STORE.watchers, ctx).map(STORE.publicWatcher) };
}

function patchWatcher(ctx, id, patch) {
  if (!ctxOk(ctx)) return { ok: false, error: "forbidden" };
  const row = scopedGet(STORE.watchers, ctx, id);
  if (!row) return { ok: false, error: "not_found" };
  if (patch.enabled != null) row.enabled = !!patch.enabled;
  if (patch.quiet_hours || patch.quietHours) row.quiet_hours = patch.quiet_hours || patch.quietHours;
  if (patch.max_per_hour != null) {
    const n = THROTTLE.finiteNum(patch.max_per_hour);
    if (n == null || n < 0) return { ok: false, error: "invalid_rate" };
    row.max_per_hour = n;
  }
  row.updated_at = new Date().toISOString();
  STORE.persistWatcher(row).catch(() => null);
  return { ok: true, watcher: STORE.publicWatcher(row) };
}

function deleteWatcher(ctx, id) {
  if (!ctxOk(ctx)) return { ok: false, error: "forbidden" };
  const row = scopedGet(STORE.watchers, ctx, id);
  if (!row) return { ok: false, error: "not_found" };
  STORE.watchers.delete(STORE.keyOf(ctx, id));
  STORE.deleteWatcherDb(ctx, id).catch(() => null);
  return { ok: true };
}

function listEvents(ctx) {
  if (!ctxOk(ctx)) return { ok: false, error: "forbidden" };
  return { ok: true, events: STORE.listMap(STORE.events, ctx).map(STORE.publicEvent) };
}

function listNotifications(ctx) {
  if (!ctxOk(ctx)) return { ok: false, error: "forbidden" };
  return { ok: true, notifications: STORE.listMap(STORE.notes, ctx) };
}

function evaluateWatcher(kind, input, now) {
  const k = String(kind || "");
  if (k === "bills" || k === "bill") return WATCH.bills.evaluate(input);
  if (k === "prices" || k === "price") return WATCH.prices.evaluate(input);
  if (k === "followups" || k === "followup") return WATCH.followups.evaluate(input, now);
  if (k === "listings" || k === "listing") return WATCH.listings.evaluate(input);
  if (k === "briefing") return WATCH.briefing.build(input);
  return { hit: false, reason: "unknown_kind" };
}

function buildBriefing(ctx, now) {
  if (!ctxOk(ctx)) return { ok: false, error: "forbidden" };
  const at = now || new Date();
  const deferred = STORE.listMap(STORE.notes, ctx).filter((n) => n.deferred && !n.sent_at);
  deferred.forEach((n) => { n.sent_at = at.toISOString(); n.deferred = false; });
  const hits = STORE.listMap(STORE.events, ctx).filter((e) => e.notified || e.deferred);
  return WATCH.briefing.build({
    deferred,
    calendar: [],
    tasks: [],
    hits,
    now: at.toISOString()
  });
}

async function ingestEvent(ctx, event, opts) {
  if (!ctxOk(ctx)) return { ok: false, error: "forbidden" };
  const now = (opts && opts.now) || new Date();
  const watcher = opts && opts.watcherId ? scopedGet(STORE.watchers, ctx, opts.watcherId) : null;
  const routine = opts && opts.routineId ? scopedGet(STORE.routines, ctx, opts.routineId) : null;
  const filter = (watcher && watcher.filter) || (routine && routine.filter) || (opts && opts.filter) || {};
  const decision = FILTERS.applyFilter(filter, event);
  if (decision.decision === "drop") {
    const run = await recordRun(ctx, {
      routine_id: routine ? routine.id : null,
      trigger_event: { source: event.source, type: event.type },
      status: "skipped",
      filter_decision: "drop",
      skip_reason: decision.reason,
      tokens: 0,
      started_at: now.toISOString(),
      finished_at: now.toISOString()
    });
    return { ok: true, dropped: true, filter: decision, run: STORE.publicRun(run), llm: false, notifications: 0 };
  }

  const hash = THROTTLE.dedupHash({
    tenantId: ctx.tenantId,
    userId: ctx.userId,
    source: event.source,
    type: event.type,
    key: event.id || event.title,
    payload: event.title || event.type
  });
  const ttl = (opts && opts.ttlMs) || THROTTLE.DEFAULT_TTL_MS;
  const existing = STORE.findDedup(ctx, hash, now);
  if ((existing && !existing.expired) || THROTTLE.peekDuplicate(hash, now)) {
    return { ok: true, duplicate: true, notifications: 0, llm: false };
  }
  THROTTLE.remember(hash, ttl, now);

  const prefs = prefsOf(ctx);
  const delivery = THROTTLE.decideDelivery(ctx, event, {
    timezone: (watcher && watcher.timezone) || prefs.timezone,
    quietHours: (watcher && watcher.quiet_hours) || prefs.quiet_hours,
    priorityThreshold: watcher ? watcher.priority_threshold : 0,
    maxPerHour: watcher ? watcher.max_per_hour : prefs.max_per_hour,
    cooldownMs: prefs.cooldown_ms,
    criticalOverride: prefs.critical_override,
    ruleId: watcher ? watcher.id : (routine && routine.id)
  }, now);

  const evRow = {
    id: existing && existing.id ? existing.id : STORE.rid(),
    tenant_id: ctx.tenantId,
    user_id: ctx.userId,
    watcher_id: watcher ? watcher.id : null,
    dedup_hash: hash,
    payload: { source: event.source, type: event.type, title: event.title },
    score: delivery.score,
    notified: delivery.notify,
    deferred: delivery.action === "defer",
    source: event.source,
    expires_at: new Date(now.getTime() + ttl).toISOString(),
    created_at: now.toISOString()
  };
  STORE.events.set(STORE.keyOf(ctx, evRow.id), evRow);
  STORE.persistEvent(evRow).catch(() => null);

  let note = null;
  if (delivery.notify || delivery.action === "defer") {
    note = {
      id: STORE.rid(),
      tenant_id: ctx.tenantId,
      user_id: ctx.userId,
      channel: "ted",
      body: event.title || event.type || "event",
      title: event.title || "Известие",
      deferred: delivery.action === "defer",
      sent_at: delivery.notify ? now.toISOString() : null,
      score: delivery.score,
      created_at: now.toISOString()
    };
    STORE.notes.set(STORE.keyOf(ctx, note.id), note);
  }

  let llm = false;
  if (routine) {
    const ran = await executeRoutine(ctx, routine, now, event);
    llm = !!(ran && ran.ok && !ran.skipped);
  } else if ((opts && opts.wake) && (delivery.notify || delivery.action === "defer" || delivery.action === "hold")) {
    await wakeLlm(ctx, "watcher", JSON.stringify({ source: event.source, title: event.title }));
    llm = true;
  }

  return {
    ok: true,
    event: STORE.publicEvent(evRow),
    delivery,
    notification: note,
    notifications: delivery.notify ? 1 : 0,
    deferred: delivery.action === "defer",
    llm
  };
}

async function receiveWebhook(source, rawBody, headers, opts) {
  const src = String(source || "").toLowerCase();
  const verified = HOOKS.verifySignature(src, rawBody, headers, opts);
  if (!verified.ok) return verified;
  const payload = HOOKS.parsePayload(rawBody);
  const event = HOOKS.eventFrom(src, payload, headers);
  let ctx = null;
  if (!P.isProd() && process.env.TED_ROUTINE_TEST === "1") {
    if (opts && opts.ctx && ctxOk(opts.ctx)) ctx = opts.ctx;
    const tenantId = (opts && (opts.tenantId || opts.tenant_id)) || (headers && (headers["x-tenant-id"] || headers["X-Tenant-Id"]));
    const userId = (opts && (opts.userId || opts.user_id)) || (headers && (headers["x-user-id"] || headers["X-User-Id"]));
    if (!ctx && tenantId && userId) ctx = { tenantId, userId, test: true };
  }
  if (!ctx) ctx = await HOOKS.resolveWebhookTenant(src, headers);
  if (!ctxOk(ctx)) {
    const status = P.isProd() && !HOOKS.mappingConfigured() ? 503 : 401;
    return { ok: false, status, error: status === 503 ? "webhook_unmapped" : "tenant_unresolved" };
  }
  const ingested = await ingestEvent(ctx, event, { now: opts && opts.now, wake: false, filter: opts && opts.filter });
  return Object.assign({ ok: true, source: src, verified: true }, ingested);
}

function setQuietHours(ctx, body) {
  if (!ctxOk(ctx)) return { ok: false, error: "forbidden" };
  const p = prefsOf(ctx);
  if (body.timezone) {
    if (!SCHED.validTimezone(body.timezone)) return { ok: false, error: "invalid_timezone" };
    p.timezone = String(body.timezone);
  }
  if (body.quiet_hours || body.quietHours) p.quiet_hours = body.quiet_hours || body.quietHours;
  if (body.start || body.end) p.quiet_hours = { start: body.start || p.quiet_hours.start, end: body.end || p.quiet_hours.end };
  if (body.max_per_hour != null) {
    const n = THROTTLE.finiteNum(body.max_per_hour);
    if (n == null || n < 0) return { ok: false, error: "invalid_rate" };
    p.max_per_hour = n;
  }
  if (body.cooldown_ms != null) {
    const n = THROTTLE.finiteNum(body.cooldown_ms);
    if (n == null || n < 0) return { ok: false, error: "invalid_rate" };
    p.cooldown_ms = n;
  }
  if (body.critical_override != null) p.critical_override = !!body.critical_override;
  return { ok: true, prefs: Object.assign({}, p) };
}

function getQuietHours(ctx) {
  if (!ctxOk(ctx)) return { ok: false, error: "forbidden" };
  return { ok: true, prefs: Object.assign({}, prefsOf(ctx)) };
}

module.exports = {
  SCHED, FILTERS, THROTTLE, HOOKS, STORE, WATCH, SAFETY,
  resetEngine, setLlm, llmCount, testMode,
  createRoutine, listRoutines, getRoutine, patchRoutine, deleteRoutine, listRuns,
  tick, executeRoutine,
  createWatcher, listWatchers, patchWatcher, deleteWatcher, listEvents, listNotifications,
  evaluateWatcher, buildBriefing, ingestEvent, receiveWebhook,
  setQuietHours, getQuietHours, prefsOf
};
