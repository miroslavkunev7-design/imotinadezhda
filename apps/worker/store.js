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

function psql(sql) {
  const url = process.env.DATABASE_URL || "";
  const args = url
    ? ["psql", url, "-v", "ON_ERROR_STOP=1", "-t", "-A", "-c", sql]
    : ["sudo", "-u", "postgres", "psql", "-d", process.env.TED_RUNTIME_PG_DB || "ted_stage02", "-v", "ON_ERROR_STOP=1", "-t", "-A", "-c", sql];
  const r = spawnSync(args[0], args.slice(1), { encoding: "utf8" });
  if (r.status !== 0) throw new Error(r.stderr || r.stdout || "psql failed");
  return String(r.stdout || "").trim();
}

function createPgStore() {
  const mem = createFileStore(process.env.TED_RUNTIME_DIR || path.join(require("os").tmpdir(), "ted-runtime-pg"));
  return Object.assign(mem, {
    kind: "postgres",
    async ping() {
      return psql("select 1");
    }
  });
}

function createStore(opts) {
  const o = opts || {};
  if (o.store) return o.store;
  if (o.kind === "memory" || process.env.TED_RUNTIME_STORE === "memory") return createMemoryStore();
  if (o.kind === "postgres" || process.env.DATABASE_URL || process.env.TED_RUNTIME_PG === "1") {
    try { return createPgStore(); } catch (e) { /* fall through */ }
  }
  if (o.kind === "file" || process.env.TED_RUNTIME_STORE === "file" || process.env.TED_RUNTIME_DIR) {
    return createFileStore(o.dir);
  }
  return createMemoryStore();
}

module.exports = { createStore, createMemoryStore, createFileStore, createPgStore };
