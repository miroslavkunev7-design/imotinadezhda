// Durable Agent Runtime: checkpoint/resume, interrupt/steer, approvals, SSE fan-out.
"use strict";

const MACHINE = require("../../packages/shared/approvalMachine.js");
const { createStore } = require("./store.js");
const adapters = require("./adapters/index.js");
const workflow = require("./workflows/agentTask.js");

function createRuntime(opts) {
  const options = opts || {};
  const store = createStore(options);
  const adapter = adapters.pickAdapter(options.env || process.env);
  const hooks = options.hooks || {};
  const listeners = new Map();
  const stops = new Set();
  const steers = new Map();
  const waiters = new Map();
  const running = new Map();

  function emitLocal(taskId, event) {
    const set = listeners.get(taskId);
    if (!set) return;
    for (const fn of set) {
      try { fn(event); } catch (e) { /* listener errors stay local */ }
    }
  }

  const runtime = {
    store,
    adapter,
    hooks,
    subscribe(taskId, fn) {
      const set = listeners.get(taskId) || new Set();
      set.add(fn);
      listeners.set(taskId, set);
      return () => { set.delete(fn); };
    },
    isStopped(taskId) { return stops.has(taskId); },
    steerOf(taskId) { return steers.get(taskId) || null; },
    takeSteer(taskId) {
      const v = steers.get(taskId) || null;
      steers.delete(taskId);
      return v;
    },
    waitForDecision(approvalId, timeoutMs) {
      return new Promise((resolve) => {
        const timer = setTimeout(async () => {
          waiters.delete(approvalId);
          const row = await store.getApproval(approvalId);
          if (row && row.state === "pending") {
            const expired = MACHINE.transition(row, "expired", { force: true });
            if (expired.ok) {
              row.state = "expired";
              await store.putApproval(row);
              const aborted = MACHINE.transition(row, "aborted");
              if (aborted.ok) { row.state = "aborted"; await store.putApproval(row); }
            }
          }
          resolve(await store.getApproval(approvalId));
        }, Math.max(10, timeoutMs || MACHINE.DEFAULT_TIMEOUT_MS));
        waiters.set(approvalId, { resolve, timer });
      });
    },
    async start(input) {
      const src = input || {};
      const tenantId = src.tenantId || src.tenant_id;
      if (!tenantId) throw new Error("tenant_id_required");
      const id = src.id || workflow.uuid();
      const task = {
        id,
        tenant_id: tenantId,
        user_id: src.userId || src.user_id || null,
        title: String(src.title || src.text || "Ted task").slice(0, 200),
        status: "queued",
        workflow_id: "ted-runtime:" + id,
        input: src.input || src,
        outputs: {},
        stepIdx: 0,
        context: [],
        steer: null,
        approvalGranted: false,
        created_at: new Date().toISOString()
      };
      await store.putTask(task);
      await adapters.enqueue(adapter, { id, taskId: id });
      const run = Promise.resolve().then(() => workflow.runAgentTask(runtime, id, {
        emit: (ev) => emitLocal(id, ev)
      })).finally(() => running.delete(id));
      running.set(id, run);
      return { task, run };
    },
    async resume(taskId, tenantId) {
      const task = await store.getTask(taskId, tenantId);
      if (!task) return null;
      stops.delete(taskId);
      const run = Promise.resolve().then(() => workflow.runAgentTask(runtime, taskId, {
        emit: (ev) => emitLocal(taskId, ev)
      })).finally(() => running.delete(taskId));
      running.set(taskId, run);
      return { task, run };
    },
    async interrupt(taskId, tenantId) {
      const task = await store.getTask(taskId, tenantId);
      if (!task) return { ok: false, error: "not_found" };
      stops.add(taskId);
      await adapters.signal(adapter, taskId, { op: "stop" });
      return { ok: true, taskId, checkpoint: task.checkpoint || null };
    },
    async steer(taskId, instruction, tenantId) {
      const task = await store.getTask(taskId, tenantId);
      if (!task) return { ok: false, error: "not_found" };
      const text = String(instruction || "").slice(0, 4000);
      steers.set(taskId, text);
      stops.delete(taskId);
      await adapters.signal(adapter, taskId, { op: "steer", instruction: text });
      if (task.status === "interrupted" || task.status === "waiting_approval") {
        task.steer = text;
        task.context = (task.context || []).concat([{ role: "user", text, steer: true }]);
        await store.putTask(task);
        return this.resume(taskId, tenantId);
      }
      return { ok: true, taskId, instruction: text };
    },
    async decide(approvalId, decision, opts) {
      const options = opts || {};
      let row = await store.getApproval(approvalId, options.tenantId);
      if (!row) return { ok: false, error: "not_found" };
      const moved = MACHINE.decide(row, decision, { decidedBy: options.userId, now: options.now });
      if (!moved.ok && moved.error !== "invalid_transition") return moved;
      if (moved.ok) {
        row = Object.assign({}, row, { state: moved.state, decided_by: options.userId || row.decided_by });
        await store.putApproval(row);
      } else {
        row = await store.getApproval(approvalId, options.tenantId);
      }
      const waiter = waiters.get(approvalId);
      if (waiter) {
        clearTimeout(waiter.timer);
        waiters.delete(approvalId);
        waiter.resolve(row);
      }
      if (row.state === "resumed" && row.task_id) {
        const task = await store.getTask(row.task_id, row.tenant_id);
        if (task) {
          task.approvalGranted = true;
          await store.putTask(task);
        }
      }
      return { ok: true, approval: row, idempotent: !!moved.idempotent };
    },
    async expireDue(now) {
      const rows = await store.listApprovals(null, "pending");
      const out = [];
      for (const row of rows) {
        const check = MACHINE.expireIfNeeded(row, now);
        if (check.changed) {
          const aborted = MACHINE.transition(check.record, "aborted");
          const next = Object.assign({}, check.record, { state: aborted.ok ? "aborted" : "expired" });
          await store.putApproval(next);
          const waiter = waiters.get(row.id);
          if (waiter) { clearTimeout(waiter.timer); waiters.delete(row.id); waiter.resolve(next); }
          out.push(next);
        }
      }
      return out;
    },
    async recover() {
      const tasks = await store.listTasks();
      const resumed = [];
      for (const task of tasks) {
        if (task.status === "running" || task.status === "queued" || task.status === "interrupted") {
          resumed.push(await this.resume(task.id, task.tenant_id));
        }
      }
      return resumed;
    }
  };
  return runtime;
}

let singleton = null;
function getRuntime(opts) {
  if (!singleton) singleton = createRuntime(opts);
  else if (opts && opts.hooks) Object.assign(singleton.hooks, opts.hooks);
  return singleton;
}
function resetRuntime() { singleton = null; }

module.exports = { createRuntime, getRuntime, resetRuntime };
