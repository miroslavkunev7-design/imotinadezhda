// Durable agent workflow: Observe → Reason → Plan → Execute → Verify → Remember → Resume.
// Each step has an idempotency key so a worker restart skips completed side effects.
"use strict";

const crypto = require("crypto");
const activities = require("../activities/index.js");
const MACHINE = require("../../../packages/shared/approvalMachine.js");

const CYCLE = ["observe", "reason", "plan", "execute", "verify", "remember"];

function uuid() {
  return crypto.randomUUID ? crypto.randomUUID() : ("t" + Date.now() + Math.random().toString(16).slice(2));
}

function idempotencyKey(taskId, idx, kind) {
  return taskId + ":" + idx + ":" + kind;
}

async function emit(store, task, event) {
  const row = Object.assign({ taskId: task.id, at: new Date().toISOString() }, event);
  await store.appendEvent(task.id, row);
  if (typeof task._emit === "function") task._emit(row);
  return row;
}

async function checkpoint(store, task, patch) {
  const next = Object.assign({}, task, patch, {
    checkpoint: {
      status: patch.status || task.status,
      stepIdx: patch.stepIdx != null ? patch.stepIdx : task.stepIdx,
      outputs: patch.outputs || task.outputs || {},
      steer: patch.steer != null ? patch.steer : task.steer || null,
      context: patch.context || task.context || [],
      approvalId: patch.approvalId != null ? patch.approvalId : task.approvalId || null
    },
    updated_at: new Date().toISOString()
  });
  delete next._emit;
  await store.putTask(next);
  return next;
}

async function runStep(store, task, idx, kind, ctx) {
  const key = idempotencyKey(task.id, idx, kind);
  const existing = await store.getStep(task.tenant_id, key);
  if (existing && existing.status === "done") {
    return { replayed: true, output: existing.output, step: existing };
  }
  const started = {
    id: existing && existing.id || uuid(),
    tenant_id: task.tenant_id,
    task_id: task.id,
    idx,
    kind,
    input: { idempotency_key: key },
    output: null,
    checkpoint: task.checkpoint || {},
    status: "running",
    idempotency_key: key
  };
  await store.putStep(started);
  const fn = activities[kind];
  const output = await fn(ctx);
  const done = Object.assign({}, started, { output, status: "done", checkpoint: { output } });
  await store.putStep(done);
  return { replayed: false, output, step: done };
}

async function waitApproval(store, runtime, task, action) {
  const timeout = MACHINE.timeoutMs(task.input && task.input.approvalTimeoutMs);
  const pending = MACHINE.createPending({
    id: uuid(),
    tenantId: task.tenant_id,
    taskId: task.id,
    action,
    timeoutMs: timeout,
    idempotencyKey: task.id + ":approval"
  });
  await store.putApproval(pending);
  task = await checkpoint(store, task, { status: "waiting_approval", approvalId: pending.id });
  await emit(store, task, { type: "approval", approval: pending });
  const decided = await runtime.waitForDecision(pending.id, timeout);
  return { task, approval: decided };
}

async function runAgentTask(runtime, taskId, opts) {
  const store = runtime.store;
  const options = opts || {};
  let task = await store.getTask(taskId);
  if (!task) throw new Error("task_not_found");
  if (task.status === "done" || task.status === "aborted") return task;

  task._emit = options.emit;
  const hooks = runtime.hooks || {};
  const ctxBase = () => ({ task, store, hooks, outputs: task.outputs || {}, runtime });

  if (task.status === "interrupted" || task.status === "waiting_approval" || (task.checkpoint && task.stepIdx > 0)) {
    const resumed = await runStep(store, task, 1000, "resume", ctxBase());
    task.outputs = Object.assign({}, task.outputs, { resume: resumed.output });
    await emit(store, task, { type: "resume", output: resumed.output });
  }

  task = await checkpoint(store, task, { status: "running" });
  await emit(store, task, { type: "token", text: "…" });

  const startIdx = Number(task.stepIdx || 0);
  for (let i = startIdx; i < CYCLE.length; i++) {
    if (runtime.isStopped(task.id)) {
      task = await checkpoint(store, Object.assign(task, { _emit: options.emit }), {
        status: "interrupted",
        stepIdx: i,
        outputs: task.outputs || {},
        context: task.context || []
      });
      await emit(store, Object.assign(task, { _emit: options.emit }), { type: "interrupted", checkpoint: task.checkpoint });
      return task;
    }
    if (runtime.steerOf(task.id)) {
      const instruction = runtime.takeSteer(task.id);
      task.steer = instruction;
      task.context = (task.context || []).concat([{ role: "user", text: instruction, steer: true }]);
      await emit(store, Object.assign(task, { _emit: options.emit }), { type: "steer", instruction });
    }

    const kind = CYCLE[i];
    if (typeof hooks.beforeStep === "function") await hooks.beforeStep(kind, task);
    const result = await runStep(store, task, i, kind, {
      task,
      store,
      hooks,
      outputs: task.outputs || {},
      runtime
    });
    task.outputs = Object.assign({}, task.outputs, { [kind]: result.output });
    task.stepIdx = i + 1;
    task = await checkpoint(store, Object.assign(task, { _emit: options.emit }), {
      status: "running",
      stepIdx: task.stepIdx,
      outputs: task.outputs,
      context: (task.context || []).concat([{ step: kind, output: result.output }])
    });
    task._emit = options.emit;
    await emit(store, task, { type: "step", kind, replayed: result.replayed, output: result.output });

    if (kind === "execute" && result.output && result.output.needsApproval) {
      const waited = await waitApproval(store, runtime, task, result.output.action);
      task = waited.task;
      task._emit = options.emit;
      const ap = waited.approval;
      if (!ap || ap.state === "aborted" || ap.state === "rejected" || ap.state === "expired") {
        task = await checkpoint(store, task, { status: "aborted", outputs: task.outputs });
        await emit(store, task, { type: "aborted", approval: ap });
        return task;
      }
      task.approvalGranted = true;
      await store.putStep({
        tenant_id: task.tenant_id,
        task_id: task.id,
        idx: i,
        kind: "execute",
        idempotency_key: idempotencyKey(task.id, i, "execute"),
        status: "pending",
        input: {},
        output: null,
        checkpoint: {}
      });
      i -= 1;
      continue;
    }

    const chat = task.outputs.execute && task.outputs.execute.chat;
    if (chat && chat.text && kind === "execute") {
      const pieces = String(chat.text).split(/(\s+)/).filter(Boolean);
      for (const piece of pieces) await emit(store, task, { type: "token", text: piece });
    }
  }

  const finalText = (task.outputs.remember && task.outputs.remember.text)
    || (task.outputs.execute && task.outputs.execute.chat && task.outputs.execute.chat.text)
    || "";
  task = await checkpoint(store, Object.assign(task, { _emit: options.emit }), {
    status: "done",
    stepIdx: CYCLE.length,
    outputs: task.outputs,
    result: { ok: true, text: finalText }
  });
  await emit(store, task, { type: "done", text: finalText, result: task.result });
  return task;
}

module.exports = { CYCLE, idempotencyKey, runAgentTask, uuid };
