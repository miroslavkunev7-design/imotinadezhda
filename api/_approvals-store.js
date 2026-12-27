// Persist approvals and task checkpoints in existing Stage 01 tables.
// Missing tables or RLS failures stay non-fatal so live CRM keeps using /api/assistant.
"use strict";

const SB = require("./_supabase-env.js");
const MACHINE = require("../packages/shared/approvalMachine.js");

const missing = (status, body) => status === 404 || status === 406 || /does not exist|Could not find the table|schema cache/i.test(JSON.stringify(body || {}));

async function q(token, path, init) {
  const headers = Object.assign({
    apikey: SB.anon(),
    Authorization: "Bearer " + token,
    "Content-Type": "application/json"
  }, (init && init.headers) || {});
  const r = await fetch(SB.url() + "/rest/v1/" + path, Object.assign({}, init || {}, { headers }));
  if (r.status === 204) return { ok: true, json: null, status: 204 };
  const json = await r.json().catch(() => null);
  return { ok: r.ok, json, status: r.status };
}

async function insertApproval(token, tenantId, row) {
  const body = {
    tenant_id: tenantId,
    task_id: row.task_id || null,
    action: row.action || {},
    state: row.state || "pending",
    expires_at: row.expires_at,
    decided_by: row.decided_by || null
  };
  const r = await q(token, "approvals", { method: "POST", headers: { Prefer: "return=representation" }, body: JSON.stringify(body) });
  if (!r.ok) return { unavailable: missing(r.status, r.json), row: null };
  return { unavailable: false, row: Array.isArray(r.json) ? r.json[0] : r.json };
}

async function listApprovals(token, tenantId, state) {
  let path = "approvals?select=id,tenant_id,task_id,action,state,expires_at,decided_by&tenant_id=eq." + encodeURIComponent(tenantId) + "&order=expires_at.asc&limit=50";
  if (state) path += "&state=eq." + encodeURIComponent(state);
  const r = await q(token, path);
  if (!r.ok) return { unavailable: missing(r.status, r.json), approvals: [] };
  const now = Date.now();
  const approvals = [];
  for (const row of r.json || []) {
    const expired = MACHINE.expireIfNeeded(row, now);
    if (expired.changed) {
      await q(token, "approvals?id=eq." + encodeURIComponent(row.id) + "&tenant_id=eq." + encodeURIComponent(tenantId), {
        method: "PATCH",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({ state: "expired" })
      });
      approvals.push(Object.assign({}, row, { state: "expired" }));
    } else approvals.push(row);
  }
  return { unavailable: false, approvals };
}

async function patchApproval(token, tenantId, id, patch) {
  const r = await q(token, "approvals?id=eq." + encodeURIComponent(id) + "&tenant_id=eq." + encodeURIComponent(tenantId), {
    method: "PATCH",
    headers: { Prefer: "return=representation" },
    body: JSON.stringify(patch)
  });
  if (!r.ok) return { unavailable: missing(r.status, r.json), row: null };
  return { unavailable: false, row: Array.isArray(r.json) ? r.json[0] : r.json };
}

async function decideApproval(token, tenantId, id, decision, userId, restored) {
  if (decision === "deny" && restored) {
    const conflict = { ok: false, error: "refusal_unconfirmed" };
    if (!tenantId || !userId || restored.tenantId !== tenantId || restored.ownerId !== userId) return conflict;
    const target = "approvals?id=eq." + encodeURIComponent(id) + "&tenant_id=eq." + encodeURIComponent(tenantId) +
      "&state=eq.pending&task_id=" + (restored.taskId === null ? "is.null" : "eq." + encodeURIComponent(restored.taskId));
    const read = await q(token, target + "&select=id,tenant_id,task_id,state,expires_at&limit=1");
    if (!read.ok) return conflict;
    const row = Array.isArray(read.json) && read.json.length === 1 && read.json[0];
    if (!row || row.id !== id || row.tenant_id !== tenantId || row.task_id !== restored.taskId ||
        row.state !== "pending" || !(Date.parse(row.expires_at) > Date.now())) return conflict;
    const moved = MACHINE.decide(row, decision, { decidedBy: userId });
    if (!moved.ok || moved.state !== "aborted") return conflict;
    // Повторна проверка на състоянието и срока в самия условен запис.
    const write = await q(token, target + "&expires_at=gt.now&select=id,tenant_id,task_id,state,decided_by", {
      method: "PATCH", headers: { Prefer: "return=representation" },
      body: JSON.stringify({ state: moved.state, decided_by: userId })
    });
    const saved = write.ok && Array.isArray(write.json) && write.json.length === 1 && write.json[0];
    if (!saved || saved.id !== id || saved.tenant_id !== tenantId || saved.task_id !== row.task_id ||
        saved.state !== "aborted" || saved.decided_by !== userId) return conflict;
    return { ok: true, approval: saved, persisted: true };
  }
  const listed = await listApprovals(token, tenantId, null);
  if (listed.unavailable) return listed;
  const row = (listed.approvals || []).find((a) => a.id === id);
  if (!row) return { ok: false, error: "not_found" };
  const moved = MACHINE.decide(row, decision, { decidedBy: userId });
  if (!moved.ok) return moved;
  const patched = await patchApproval(token, tenantId, id, { state: moved.state, decided_by: userId || null });
  return { ok: true, approval: patched.row || Object.assign({}, row, { state: moved.state }), unavailable: patched.unavailable };
}

async function upsertTask(token, tenantId, task) {
  const body = {
    tenant_id: tenantId,
    user_id: task.user_id || null,
    title: task.title || "Ted runtime",
    status: task.status || "queued",
    workflow_id: task.workflow_id || ("ted-runtime:" + task.id)
  };
  if (task.id) body.id = task.id;
  const r = await q(token, "tasks", { method: "POST", headers: { Prefer: "return=representation,resolution=merge-duplicates" }, body: JSON.stringify(body) });
  if (!r.ok) return { unavailable: missing(r.status, r.json), row: null };
  return { unavailable: false, row: Array.isArray(r.json) ? r.json[0] : r.json };
}

async function upsertStep(token, tenantId, step) {
  const body = {
    tenant_id: tenantId,
    task_id: step.task_id,
    idx: step.idx,
    kind: step.kind,
    input: step.input || {},
    output: step.output || null,
    checkpoint: step.checkpoint || {},
    status: step.status || "done"
  };
  const r = await q(token, "task_steps", { method: "POST", headers: { Prefer: "return=representation" }, body: JSON.stringify(body) });
  if (!r.ok) return { unavailable: missing(r.status, r.json), row: null };
  return { unavailable: false, row: Array.isArray(r.json) ? r.json[0] : r.json };
}

module.exports = {
  insertApproval,
  listApprovals,
  patchApproval,
  decideApproval,
  upsertTask,
  upsertStep,
  MACHINE
};
