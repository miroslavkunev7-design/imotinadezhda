// Durable task/approval store. Memory for unit tests, JSON files for local/CI restart,
// optional Postgres when DATABASE_URL / TED_RUNTIME_PG is set.
"use strict";

const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

function clone(v) {
  return v == null ? v : JSON.parse(JSON.stringify(v));
}

function createMemoryStore() {
  const tasks = new Map();
  const steps = new Map();
  const approvals = new Map();
  const events = new Map();
  const effects = new Map();

  const keyStep = (tenantId, idem) => tenantId + ":" + idem;

  return {
    kind: "memory",
    async putTask(task) {
      tasks.set(task.id, clone(task));
      return clone(task);
    },
    async getTask(id, tenantId) {
      const t = tasks.get(id);
      if (!t) return null;
      if (tenantId && t.tenant_id !== tenantId) return null;
      return clone(t);
    },
    async listTasks(tenantId) {
      return [...tasks.values()].filter((t) => !tenantId || t.tenant_id === tenantId).map(clone);
    },
    async putStep(step) {
      const k = keyStep(step.tenant_id, step.idempotency_key || (step.task_id + ":" + step.idx));
      const prev = steps.get(k);
      if (prev && prev.status === "done") return clone(prev);
      steps.set(k, clone(step));
      return clone(step);
    },
    async getStep(tenantId, idempotencyKey) {
      return clone(steps.get(keyStep(tenantId, idempotencyKey)) || null);
    },
    async listSteps(taskId, tenantId) {
      return [...steps.values()]
        .filter((s) => s.task_id === taskId && (!tenantId || s.tenant_id === tenantId))
        .sort((a, b) => (a.idx || 0) - (b.idx || 0))
        .map(clone);
    },
    async putApproval(row) {
      approvals.set(row.id, clone(row));
      return clone(row);
    },
    async getApproval(id, tenantId) {
      const row = approvals.get(id);
      if (!row) return null;
      if (tenantId && row.tenant_id !== tenantId) return null;
      return clone(row);
    },
    async listApprovals(tenantId, state) {
      return [...approvals.values()]
        .filter((r) => (!tenantId || r.tenant_id === tenantId) && (!state || r.state === state))
        .map(clone);
    },
    async appendEvent(taskId, event) {
      const list = events.get(taskId) || [];
      list.push(clone(event));
      events.set(taskId, list);
      return clone(event);
    },
    async listEvents(taskId) {
      return (events.get(taskId) || []).map(clone);
    },
    async recordEffect(taskId, key) {
      const k = taskId + ":" + key;
      const n = (effects.get(k) || 0) + 1;
      effects.set(k, n);
      return n;
    },
    async effectCount(taskId, key) {
      return effects.get(taskId + ":" + key) || 0;
    },
    snapshot() {
      return {
        tasks: [...tasks.values()].map(clone),
        steps: [...steps.values()].map(clone),
        approvals: [...approvals.values()].map(clone),
        events: Object.fromEntries([...events.entries()].map(([k, v]) => [k, v.map(clone)])),
        effects: Object.fromEntries(effects)
      };
    },
    load(data) {
      tasks.clear(); steps.clear(); approvals.clear(); events.clear(); effects.clear();
      for (const t of (data && data.tasks) || []) tasks.set(t.id, clone(t));
      for (const s of (data && data.steps) || []) steps.set(keyStep(s.tenant_id, s.idempotency_key || (s.task_id + ":" + s.idx)), clone(s));
      for (const a of (data && data.approvals) || []) approvals.set(a.id, clone(a));
      for (const [k, v] of Object.entries((data && data.events) || {})) events.set(k, (v || []).map(clone));
      for (const [k, v] of Object.entries((data && data.effects) || {})) effects.set(k, v);
    }
  };
}

function createFileStore(dir) {
  const root = dir || process.env.TED_RUNTIME_DIR || path.join(process.cwd(), ".ted-runtime");
  fs.mkdirSync(root, { recursive: true });
  const file = path.join(root, "store.json");
  const mem = createMemoryStore();
  if (fs.existsSync(file)) {
    try { mem.load(JSON.parse(fs.readFileSync(file, "utf8"))); } catch (e) { /* fresh store */ }
  }
  const persist = () => {
    fs.writeFileSync(file, JSON.stringify(mem.snapshot()));
  };
  const wrap = (fn) => async function () {
    const out = await fn.apply(mem, arguments);
    persist();
    return out;
  };
  return {
    kind: "file",
    dir: root,
    putTask: wrap(mem.putTask),
    getTask: mem.getTask.bind(mem),
    listTasks: mem.listTasks.bind(mem),
    putStep: wrap(mem.putStep),
    getStep: mem.getStep.bind(mem),
    listSteps: mem.listSteps.bind(mem),
    putApproval: wrap(mem.putApproval),
    getApproval: mem.getApproval.bind(mem),
    listApprovals: mem.listApprovals.bind(mem),
    appendEvent: wrap(mem.appendEvent),
    listEvents: mem.listEvents.bind(mem),
    recordEffect: wrap(mem.recordEffect),
    effectCount: mem.effectCount.bind(mem),
    snapshot: mem.snapshot.bind(mem),
    reload() {
      if (fs.existsSync(file)) mem.load(JSON.parse(fs.readFileSync(file, "utf8")));
    }
  };
}

function sqlText(value) {
  if (value == null) return "null";
  return "'" + String(value).replace(/'/g, "''") + "'";
}

function sqlJson(value) {
  return sqlText(JSON.stringify(value == null ? null : value)) + "::jsonb";
}

function sqlUuid(value) {
  if (value == null || value === "") return "null";
  const s = String(value);
  if (!/^[0-9a-f-]{36}$/i.test(s)) throw new Error("invalid_uuid");
  return sqlText(s.toLowerCase()) + "::uuid";
}

function psql(sql, opts) {
  const o = opts || {};
  const url = o.url || process.env.DATABASE_URL || "";
  const db = o.db || process.env.TED_RUNTIME_PG_DB || "ted_stage02";
  const args = url
    ? ["psql", url, "-v", "ON_ERROR_STOP=1", "-t", "-A", "-c", sql]
    : ["sudo", "-u", "postgres", "psql", "-d", db, "-v", "ON_ERROR_STOP=1", "-t", "-A", "-c", sql];
  const r = spawnSync(args[0], args.slice(1), { encoding: "utf8" });
  if (r.status !== 0) throw new Error((r.stderr || r.stdout || "psql failed").trim());
  return String(r.stdout || "").trim();
}

function parseJson(text, fallback) {
  if (!text) return fallback;
  try { return JSON.parse(text); } catch (e) { return fallback; }
}

function taskFromRow(row) {
  if (!row) return null;
  const cp = row.checkpoint && typeof row.checkpoint === "object" ? row.checkpoint : {};
  return {
    id: row.id,
    tenant_id: row.tenant_id,
    user_id: row.user_id || null,
    title: row.title,
    status: row.status,
    workflow_id: row.workflow_id,
    input: cp.input || {},
    outputs: cp.outputs || {},
    stepIdx: cp.stepIdx || 0,
    context: cp.context || [],
    steer: cp.steer || null,
    approvalGranted: !!cp.approvalGranted,
    approvalId: cp.approvalId || null,
    result: cp.result || null,
    checkpoint: cp,
    created_at: row.created_at || null
  };
}

function createPgStore(opts) {
  const o = opts || {};
  const query = (sql) => psql(sql, o);
  query("select 1");

  function loadTaskRow(id, tenantId) {
    const where = ["id = " + sqlUuid(id)];
    if (tenantId) where.push("tenant_id = " + sqlUuid(tenantId));
    const text = query("select row_to_json(t) from (select id, tenant_id, user_id, title, status, workflow_id, checkpoint, created_at from public.tasks where " + where.join(" and ") + " limit 1) t");
    return parseJson(text, null);
  }

  function saveCheckpoint(task, extra) {
    const prev = loadTaskRow(task.id, task.tenant_id);
    const prevCp = prev && prev.checkpoint && typeof prev.checkpoint === "object" ? prev.checkpoint : {};
    return Object.assign({}, prevCp, task.checkpoint || {}, extra || {}, {
      input: task.input || prevCp.input || {},
      outputs: task.outputs || prevCp.outputs || {},
      stepIdx: task.stepIdx != null ? task.stepIdx : (prevCp.stepIdx || 0),
      context: task.context || prevCp.context || [],
      steer: task.steer != null ? task.steer : (prevCp.steer || null),
      approvalGranted: task.approvalGranted != null ? !!task.approvalGranted : !!prevCp.approvalGranted,
      approvalId: task.approvalId != null ? task.approvalId : (prevCp.approvalId || null),
      result: task.result != null ? task.result : (prevCp.result || null),
      effects: (extra && extra.effects) || prevCp.effects || {},
      events: (extra && extra.events) || prevCp.events || []
    });
  }

  return {
    kind: "postgres",
    db: o.db || process.env.TED_RUNTIME_PG_DB || (o.url || process.env.DATABASE_URL ? null : "ted_stage02"),
    async ping() {
      return query("select 1");
    },
    async putTask(task) {
      if (!task || !task.id || !task.tenant_id) throw new Error("task_id_and_tenant_id_required");
      const checkpoint = saveCheckpoint(task);
      query(
        "insert into public.tasks (id, tenant_id, user_id, title, status, workflow_id, checkpoint) values (" +
        sqlUuid(task.id) + ", " + sqlUuid(task.tenant_id) + ", " + sqlUuid(task.user_id) + ", " +
        sqlText(task.title || "Ted runtime") + ", " + sqlText(task.status || "queued") + ", " +
        sqlText(task.workflow_id || ("ted-runtime:" + task.id)) + ", " + sqlJson(checkpoint) +
        ") on conflict (id) do update set tenant_id = excluded.tenant_id, user_id = excluded.user_id, title = excluded.title, status = excluded.status, workflow_id = excluded.workflow_id, checkpoint = excluded.checkpoint"
      );
      return this.getTask(task.id, task.tenant_id);
    },
    async getTask(id, tenantId) {
      return taskFromRow(loadTaskRow(id, tenantId));
    },
    async listTasks(tenantId) {
      const where = tenantId ? " where tenant_id = " + sqlUuid(tenantId) : "";
      const text = query("select coalesce(json_agg(row_to_json(t)), '[]'::json) from (select id, tenant_id, user_id, title, status, workflow_id, checkpoint, created_at from public.tasks" + where + " order by created_at) t");
      return (parseJson(text, []) || []).map(taskFromRow);
    },
    async putStep(step) {
      if (!step || !step.tenant_id || !step.task_id) throw new Error("step_tenant_and_task_required");
      const key = step.idempotency_key || (step.task_id + ":" + step.idx + ":" + (step.kind || ""));
      const existing = await this.getStep(step.tenant_id, key);
      if (existing && existing.status === "done") return existing;
      if (existing && existing.id) {
        query(
          "update public.task_steps set idx = " + Number(step.idx || 0) +
          ", kind = " + sqlText(step.kind || "") +
          ", input = " + sqlJson(step.input || {}) +
          ", output = " + sqlJson(step.output) +
          ", checkpoint = " + sqlJson(step.checkpoint || {}) +
          ", status = " + sqlText(step.status || "running") +
          ", idempotency_key = " + sqlText(key) +
          " where id = " + sqlUuid(existing.id) + " and tenant_id = " + sqlUuid(step.tenant_id)
        );
        return this.getStep(step.tenant_id, key);
      }
      const id = step.id || null;
      query(
        "insert into public.task_steps (id, tenant_id, task_id, idx, kind, input, output, checkpoint, status, idempotency_key) values (" +
        (id ? sqlUuid(id) : "gen_random_uuid()") + ", " + sqlUuid(step.tenant_id) + ", " + sqlUuid(step.task_id) + ", " +
        Number(step.idx || 0) + ", " + sqlText(step.kind || "") + ", " + sqlJson(step.input || {}) + ", " +
        sqlJson(step.output) + ", " + sqlJson(step.checkpoint || {}) + ", " + sqlText(step.status || "running") + ", " +
        sqlText(key) + ")"
      );
      return this.getStep(step.tenant_id, key);
    },
    async getStep(tenantId, idempotencyKey) {
      const text = query(
        "select row_to_json(t) from (select id, tenant_id, task_id, idx, kind, input, output, checkpoint, status, idempotency_key from public.task_steps where tenant_id = " +
        sqlUuid(tenantId) + " and idempotency_key = " + sqlText(idempotencyKey) + " limit 1) t"
      );
      return parseJson(text, null);
    },
    async listSteps(taskId, tenantId) {
      const where = ["task_id = " + sqlUuid(taskId)];
      if (tenantId) where.push("tenant_id = " + sqlUuid(tenantId));
      const text = query("select coalesce(json_agg(row_to_json(t) order by idx), '[]'::json) from (select id, tenant_id, task_id, idx, kind, input, output, checkpoint, status, idempotency_key from public.task_steps where " + where.join(" and ") + ") t");
      return parseJson(text, []) || [];
    },
    async putApproval(row) {
      if (!row || !row.tenant_id) throw new Error("approval_tenant_id_required");
      const id = row.id;
      if (!id) throw new Error("approval_id_required");
      const existing = await this.getApproval(id, row.tenant_id);
      if (existing) {
        query(
          "update public.approvals set task_id = " + sqlUuid(row.task_id) +
          ", action = " + sqlJson(row.action || {}) +
          ", state = " + sqlText(row.state || "pending") +
          ", expires_at = " + (row.expires_at ? sqlText(row.expires_at) + "::timestamptz" : "null") +
          ", decided_by = " + sqlUuid(row.decided_by) +
          ", idempotency_key = " + sqlText(row.idempotency_key || null) +
          " where id = " + sqlUuid(id) + " and tenant_id = " + sqlUuid(row.tenant_id)
        );
      } else {
        query(
          "insert into public.approvals (id, tenant_id, task_id, action, state, expires_at, decided_by, idempotency_key) values (" +
          sqlUuid(id) + ", " + sqlUuid(row.tenant_id) + ", " + sqlUuid(row.task_id) + ", " +
          sqlJson(row.action || {}) + ", " + sqlText(row.state || "pending") + ", " +
          (row.expires_at ? sqlText(row.expires_at) + "::timestamptz" : "null") + ", " +
          sqlUuid(row.decided_by) + ", " + sqlText(row.idempotency_key || null) + ")"
        );
      }
      return this.getApproval(id, row.tenant_id);
    },
    async getApproval(id, tenantId) {
      const where = ["id = " + sqlUuid(id)];
      if (tenantId) where.push("tenant_id = " + sqlUuid(tenantId));
      const text = query("select row_to_json(t) from (select id, tenant_id, task_id, action, state, expires_at, decided_by, idempotency_key, created_at from public.approvals where " + where.join(" and ") + " limit 1) t");
      return parseJson(text, null);
    },
    async listApprovals(tenantId, state) {
      const where = [];
      if (tenantId) where.push("tenant_id = " + sqlUuid(tenantId));
      if (state) where.push("state = " + sqlText(state));
      const text = query("select coalesce(json_agg(row_to_json(t)), '[]'::json) from (select id, tenant_id, task_id, action, state, expires_at, decided_by, idempotency_key, created_at from public.approvals" + (where.length ? " where " + where.join(" and ") : "") + " order by created_at) t");
      return parseJson(text, []) || [];
    },
    async appendEvent(taskId, event) {
      const task = await this.getTask(taskId);
      if (!task) return event;
      const events = ((task.checkpoint && task.checkpoint.events) || []).concat([event]);
      const checkpoint = saveCheckpoint(task, { events });
      query("update public.tasks set checkpoint = " + sqlJson(checkpoint) + " where id = " + sqlUuid(taskId) + " and tenant_id = " + sqlUuid(task.tenant_id));
      return event;
    },
    async listEvents(taskId) {
      const task = await this.getTask(taskId);
      return (task && task.checkpoint && task.checkpoint.events) || [];
    },
    async recordEffect(taskId, key) {
      const task = await this.getTask(taskId);
      if (!task) throw new Error("task_not_found");
      const effects = Object.assign({}, (task.checkpoint && task.checkpoint.effects) || {});
      const slot = taskId + ":" + key;
      effects[slot] = (effects[slot] || 0) + 1;
      const checkpoint = saveCheckpoint(task, { effects });
      query("update public.tasks set checkpoint = " + sqlJson(checkpoint) + " where id = " + sqlUuid(taskId) + " and tenant_id = " + sqlUuid(task.tenant_id));
      return effects[slot];
    },
    async effectCount(taskId, key) {
      const task = await this.getTask(taskId);
      const effects = (task && task.checkpoint && task.checkpoint.effects) || {};
      return effects[taskId + ":" + key] || 0;
    }
  };
}

function databaseConfigured(opts) {
  const o = opts || {};
  return o.kind === "postgres" || process.env.TED_RUNTIME_STORE === "postgres" || !!process.env.DATABASE_URL || process.env.TED_RUNTIME_PG === "1";
}

function createStore(opts) {
  const o = opts || {};
  if (o.store) return o.store;
  if (o.kind === "memory" || process.env.TED_RUNTIME_STORE === "memory") return createMemoryStore();
  if (databaseConfigured(o)) return createPgStore(o);
  if (o.kind === "file" || process.env.TED_RUNTIME_STORE === "file" || process.env.TED_RUNTIME_DIR) {
    return createFileStore(o.dir);
  }
  return createMemoryStore();
}

module.exports = { createStore, createMemoryStore, createFileStore, createPgStore };
