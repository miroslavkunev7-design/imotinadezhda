// Stage 06 Policy Engine: classify every tool call, approvals, drafts, audit, fencing, rate limits.
"use strict";

const crypto = require("crypto");
const { spawnSync } = require("child_process");
const MACHINE = require("../shared/approvalMachine.js");
const classifier = require("./classifier.js");
const RULES = require("./rules.js");
const REDACT = require("./redact.js");
const FENCE = require("./fence.js");
const RATE = require("./rateLimit.js");

const approvals = new Map();
const rejected = new Map();
const drafts = new Map();
const auditMem = [];
const MAX_AUDIT = 500;

function rid() { return crypto.randomUUID ? crypto.randomUUID() : crypto.randomBytes(16).toString("hex"); }
function isUuid(v) { return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(v || "")); }

function ctxOk(ctx) { return ctx && ctx.tenantId && ctx.userId; }

function canonical(value) {
  if (value == null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map(canonical);
  const out = {};
  Object.keys(value).sort().forEach((k) => { out[k] = canonical(value[k]); });
  return out;
}

function idemKey(ctx, tool, args) {
  return ctx.tenantId + ":" + ctx.userId + ":" + String(tool || "") + ":" +
    crypto.createHash("sha256").update(JSON.stringify(canonical(args || {}))).digest("hex");
}

function resetSafety() {
  approvals.clear();
  rejected.clear();
  drafts.clear();
  auditMem.length = 0;
  RULES.resetRules();
  RATE.reset();
  REDACT.forgetSecrets();
}

function listAudit(ctx) {
  return auditMem.filter((r) => !ctx || (r.tenant_id === ctx.tenantId && (!ctx.userId || r.user_id === ctx.userId)));
}

function sqlText(v) { return v == null ? "null" : "'" + String(v).replace(/'/g, "''") + "'"; }
function sqlUuid(v) { return isUuid(v) ? sqlText(String(v).toLowerCase()) + "::uuid" : "null"; }

function psql(sql) {
  const db = process.env.TED_SAFETY_PG_DB || process.env.TED_GATEWAY_PG_DB || process.env.TED_RUNTIME_PG_DB || "";
  const url = process.env.DATABASE_URL || "";
  if (!url && !db) return { ok: false, missing: true };
  const args = url
    ? ["psql", url, "-v", "ON_ERROR_STOP=1", "-t", "-A", "-c", sql]
    : ["sudo", "-u", "postgres", "psql", "-d", db, "-v", "ON_ERROR_STOP=1", "-t", "-A", "-c", sql];
  const r = spawnSync(args[0], args.slice(1), { encoding: "utf8" });
  if (r.error || r.status !== 0) return { ok: false, error: String(r.stderr || r.error || "").slice(0, 300) };
  return { ok: true, stdout: String(r.stdout || "") };
}

function restReady() {
  const url = process.env.SUPABASE_URL || process.env.ND_SUPABASE_URL || "";
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  return !!(url && key && typeof fetch === "function");
}

async function sbRest(rel, init) {
  if (!restReady()) return { ok: false, missing: true };
  const url = process.env.ND_CRM_USE_SITE_CONFIG === "1" ? require("../../api/_supabase-env.js").url()
    : String(process.env.SUPABASE_URL || process.env.ND_SUPABASE_URL).replace(/\/$/, "");
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const headers = Object.assign({
    apikey: key,
    Authorization: "Bearer " + key,
    "Content-Type": "application/json",
    Prefer: "return=representation"
  }, (init && init.headers) || {});
  const r = await fetch(url + "/rest/v1/" + rel, Object.assign({ signal: AbortSignal.timeout(5000) }, init || {}, { headers }));
  if (r.status === 204) return { ok: true, json: null, status: 204 };
  const json = await r.json().catch(() => null);
  return { ok: r.ok, status: r.status, json };
}

async function persistAudit(row) {
  const clean = REDACT.redact(row);
  auditMem.push(clean);
  if (auditMem.length > MAX_AUDIT) auditMem.splice(0, auditMem.length - MAX_AUDIT);
  if (!isUuid(clean.tenant_id)) return clean;
  const sql = "insert into public.audit_logs (tenant_id, actor, user_id, action, target, decision, payload, meta) values (" +
    sqlUuid(clean.tenant_id) + "," + sqlUuid(clean.user_id) + "," + sqlUuid(clean.user_id) + "," +
    sqlText(clean.action) + "," + sqlText(clean.target) + "," + sqlText(clean.decision) + "," +
    sqlText(JSON.stringify(clean.payload || {})) + "::jsonb," + sqlText(JSON.stringify(clean.meta || {})) + "::jsonb)";
  const local = psql(sql);
  if (local.ok) return clean;
  await sbRest("audit_logs", {
    method: "POST",
    headers: { Prefer: "return=minimal" },
    body: JSON.stringify({
      tenant_id: clean.tenant_id,
      actor: isUuid(clean.user_id) ? clean.user_id : null,
      user_id: isUuid(clean.user_id) ? clean.user_id : null,
      action: clean.action,
      target: clean.target,
      decision: clean.decision,
      payload: clean.payload || {},
      meta: clean.meta || {}
    })
  }).catch(() => null);
  return clean;
}

async function audit(ctx, entry) {
  const row = {
    id: rid(),
    tenant_id: ctx && ctx.tenantId,
    user_id: ctx && ctx.userId,
    action: entry.action || "classify",
    target: entry.target || entry.tool || "",
    decision: entry.decision || "",
    payload: REDACT.redact(entry.payload || {}),
    meta: REDACT.redact(entry.meta || {}),
    created_at: new Date().toISOString()
  };
  return persistAudit(row);
}

function rowFromRemote(row) {
  if (!row) return null;
  const action = row.action && typeof row.action === "object" ? row.action : {};
  return {
    id: row.id,
    tenant_id: row.tenant_id,
    userId: row.user_id || action.user_id || null,
    action,
    state: row.state,
    expires_at: row.expires_at,
    decided_by: row.decided_by || null,
    idempotency_key: row.idempotency_key || null,
    consumed: row.consumed === true || row.consumed === "t"
  };
}

async function persistApproval(rec) {
  if (!rec || !isUuid(rec.tenant_id) || !isUuid(rec.id)) return;
  const sql = "insert into public.approvals (id, tenant_id, user_id, action, state, expires_at, idempotency_key, consumed) values (" +
    sqlUuid(rec.id) + "," + sqlUuid(rec.tenant_id) + "," + sqlUuid(rec.userId) + "," +
    sqlText(JSON.stringify(rec.action || {})) + "::jsonb," + sqlText(rec.state) + "," +
    sqlText(rec.expires_at) + "::timestamptz," + sqlText(rec.idempotency_key) + "," +
    (rec.consumed ? "true" : "false") +
    ") on conflict (id) do update set state = excluded.state, consumed = excluded.consumed, decided_by = excluded.decided_by";
  const local = psql(sql);
  if (local.ok) return;
  await sbRest("approvals?on_conflict=id", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify({
      id: rec.id,
      tenant_id: rec.tenant_id,
      user_id: rec.userId,
      action: rec.action || {},
      state: rec.state,
      expires_at: rec.expires_at,
      idempotency_key: rec.idempotency_key,
      consumed: !!rec.consumed,
      decided_by: rec.decided_by || null
    })
  }).catch(() => null);
}

async function createApproval(ctx, tool, args, classified) {
  const rec = MACHINE.createPending({
    id: rid(),
    tenantId: ctx.tenantId,
    action: {
      tool,
      args: REDACT.redact(args || {}),
      title: classified && classified.draft ? "Чернова за изпращане" : "Чака одобрение: " + tool,
      user_id: ctx.userId,
      risk: classified && classified.risk,
      draft: classified && classified.draft ? REDACT.redact(args || {}) : null
    },
    idempotencyKey: idemKey(ctx, tool, args)
  });
  const stored = Object.assign(rec, { userId: ctx.userId, consumed: false });
  approvals.set(rec.id, stored);
  await persistApproval(stored);
  return stored;
}

async function loadApproval(ctx, approvalId) {
  const id = String(approvalId || "");
  if (!id) return null;
  if (approvals.has(id)) {
    const mem = approvals.get(id);
    if (!ctx || (mem.tenant_id === ctx.tenantId && mem.userId === ctx.userId)) return mem;
  }
  if (isUuid(id)) {
    const sql = "select id, tenant_id, user_id, action, state, expires_at, decided_by, idempotency_key, consumed from public.approvals where id = " + sqlUuid(id) +
      (ctx && isUuid(ctx.tenantId) ? " and tenant_id = " + sqlUuid(ctx.tenantId) : "") +
      (ctx && isUuid(ctx.userId) ? " and user_id = " + sqlUuid(ctx.userId) : "");
    const pg = psql(sql);
    if (pg.ok && String(pg.stdout || "").trim()) {
      const p = String(pg.stdout).trim().split("\t");
      let action = {};
      try { action = JSON.parse(p[3] || "{}"); } catch (e) { action = {}; }
      const rec = rowFromRemote({
        id: p[0], tenant_id: p[1], user_id: p[2], action, state: p[4], expires_at: p[5],
        decided_by: p[6], idempotency_key: p[7], consumed: p[8]
      });
      if (rec) approvals.set(rec.id, rec);
      return rec;
    }
    let rel = "approvals?id=eq." + encodeURIComponent(id) + "&select=id,tenant_id,user_id,action,state,expires_at,decided_by,idempotency_key,consumed";
    if (ctx && ctx.tenantId) rel += "&tenant_id=eq." + encodeURIComponent(ctx.tenantId);
    if (ctx && ctx.userId) rel += "&user_id=eq." + encodeURIComponent(ctx.userId);
    const rest = await sbRest(rel);
    if (rest.ok && Array.isArray(rest.json) && rest.json[0]) {
      const rec = rowFromRemote(rest.json[0]);
      if (rec) approvals.set(rec.id, rec);
      return rec;
    }
  }
  return approvals.get(id) || null;
}

async function dbRejected(ctx, approvalId, idem) {
  if (approvalId && isUuid(approvalId)) {
    const rec = await loadApproval(ctx, approvalId);
    if (rec && (rec.state === "rejected" || rec.state === "aborted")) return true;
  }
  if (idem && ctx && isUuid(ctx.tenantId)) {
    const sql = "select id from public.approvals where tenant_id = " + sqlUuid(ctx.tenantId) +
      " and user_id = " + sqlUuid(ctx.userId) +
      " and idempotency_key = " + sqlText(idem) +
      " and state in ('rejected','aborted') limit 1";
    const pg = psql(sql);
    if (pg.ok && String(pg.stdout || "").trim()) return true;
    const rest = await sbRest("approvals?tenant_id=eq." + encodeURIComponent(ctx.tenantId) +
      "&user_id=eq." + encodeURIComponent(ctx.userId) +
      "&idempotency_key=eq." + encodeURIComponent(idem) +
      "&state=in.(rejected,aborted)&select=id&limit=1");
    if (rest.ok && Array.isArray(rest.json) && rest.json.length) return true;
  }
  return false;
}

async function decideApproval(ctx, approvalId, decision) {
  const rec = await loadApproval(ctx, approvalId);
  if (!rec) return { ok: false, error: "not_found" };
  if (rec.tenant_id !== ctx.tenantId || rec.userId !== ctx.userId) return { ok: false, error: "forbidden" };
  const out = MACHINE.decide(rec, decision, { decidedBy: ctx.userId });
  if (!out.ok) return out;
  const next = Object.assign({}, rec, { state: out.state, decided_by: ctx.userId });
  approvals.set(rec.id, next);
  if (out.state === "rejected" || out.state === "aborted") {
    if (rec.idempotency_key) rejected.set(rec.idempotency_key, true);
    rejected.set("id:" + rec.id, true);
  }
  await persistApproval(next);
  await audit(ctx, { action: "approval_decide", target: rec.id, decision: out.state, payload: { decision } });
  return Object.assign({ approval: publicApproval(next) }, out);
}

function publicApproval(rec) {
  if (!rec) return null;
  return {
    id: rec.id,
    state: rec.state,
    expires_at: rec.expires_at,
    action: rec.action || {},
    tenant_id: rec.tenant_id
  };
}

async function atomicConsume(rec) {
  if (isUuid(rec.id) && isUuid(rec.tenant_id)) {
    const sql = "update public.approvals set consumed = true, state = 'resumed' where id = " + sqlUuid(rec.id) +
      " and tenant_id = " + sqlUuid(rec.tenant_id) +
      " and user_id = " + sqlUuid(rec.userId) +
      " and consumed = false and state in ('approved','resumed') returning id";
    const pg = psql(sql);
    if (pg.ok) {
      if (!String(pg.stdout || "").trim()) return false;
      return true;
    }
    const rest = await sbRest(
      "approvals?id=eq." + encodeURIComponent(rec.id) +
      "&tenant_id=eq." + encodeURIComponent(rec.tenant_id) +
      "&user_id=eq." + encodeURIComponent(rec.userId) +
      "&consumed=eq.false&state=in.(approved,resumed)",
      { method: "PATCH", body: JSON.stringify({ consumed: true, state: "resumed" }) }
    );
    if (rest.ok) {
      const rows = Array.isArray(rest.json) ? rest.json : [];
      if (restReady() && !rows.length) return false;
    }
  }
  return true;
}

async function consumeApproval(ctx, tool, args, approvalId) {
  const key = idemKey(ctx, tool, args);
  if (approvalId && rejected.get("id:" + approvalId)) return { ok: false, error: "rejected_final" };
  if (rejected.get(key)) return { ok: false, error: "rejected_final" };
  if (await dbRejected(ctx, approvalId, key)) return { ok: false, error: "rejected_final" };
  if (!approvalId) return { ok: false, error: "approval_required" };
  const rec = await loadApproval(ctx, approvalId);
  if (!rec) return { ok: false, error: "not_found" };
  if (rec.tenant_id !== ctx.tenantId || rec.userId !== ctx.userId) return { ok: false, error: "forbidden" };
  if (rec.state === "rejected" || rec.state === "aborted") return { ok: false, error: "rejected_final" };
  if (rec.consumed) return { ok: false, error: "already_consumed" };
  if (rec.expires_at && Date.parse(rec.expires_at) <= Date.now()) return { ok: false, error: "expired" };
  if (rec.state !== "approved" && rec.state !== "resumed") return { ok: false, error: "not_approved" };
  const toolOk = rec.action && rec.action.tool === tool;
  const keyOk = rec.idempotency_key && rec.idempotency_key === key;
  if (!toolOk || !keyOk) return { ok: false, error: "mismatch" };
  const consumedOk = await atomicConsume(rec);
  if (!consumedOk) return { ok: false, error: "already_consumed" };
  const next = Object.assign({}, rec, { consumed: true, state: rec.state === "approved" ? "resumed" : rec.state });
  approvals.set(rec.id, next);
  await persistApproval(next);
  return { ok: true, record: next };
}

function draftFromArgs(tool, args) {
  const a = args && typeof args === "object" ? args : {};
  const channel = /sms/i.test(tool) ? "sms" : /slack/i.test(tool) ? "slack" : "email";
  return {
    channel: a.channel || channel,
    recipients: a.to || a.to_email || a.recipients || a.recipient || "",
    subject: a.subject || a.title || "",
    body: a.body || a.text || a.message || ""
  };
}

function draftFields(src) {
  const a = src && typeof src === "object" ? src : {};
  return {
    channel: a.channel,
    recipients: a.recipients != null ? a.recipients : (a.to != null ? a.to : a.to_email),
    subject: a.subject,
    body: a.body != null ? a.body : a.text
  };
}

function draftsMatch(stored, submitted) {
  const fields = ["channel", "recipients", "subject", "body"];
  for (let i = 0; i < fields.length; i++) {
    const k = fields[i];
    if (submitted[k] == null || submitted[k] === "") continue;
    if (String(submitted[k]) !== String(stored[k] == null ? "" : stored[k])) return false;
  }
  return true;
}

async function draftMessage(ctx, input) {
  if (!ctxOk(ctx)) return { ok: false, error: "tenant_user_required" };
  const src = input && typeof input === "object" ? input : {};
  const draft = {
    channel: src.channel || "email",
    recipients: src.recipients || src.to || src.to_email || "",
    subject: src.subject || "",
    body: src.body || src.text || ""
  };
  const classified = { decision: "ask", reason: "draft_external_message", risk: "send", draft: true };
  const rec = await createApproval(ctx, "draft_message", draft, classified);
  const card = {
    type: "DraftExternalMessage",
    approvalId: rec.id,
    state: rec.state,
    channel: draft.channel,
    recipients: draft.recipients,
    subject: draft.subject,
    body: draft.body
  };
  drafts.set(rec.id, card);
  await audit(ctx, { action: "draft_message", target: rec.id, decision: "ask", payload: card });
  return { ok: true, needs_approval: true, approval: publicApproval(rec), card: REDACT.redact(card) };
}

async function sendDraft(ctx, input) {
  if (!ctxOk(ctx)) return { ok: false, error: "tenant_user_required" };
  const src = input && typeof input === "object" ? input : {};
  if (src.approved === true && !src.approvalId && !src.approval_id) {
    await audit(ctx, { action: "draft_send", decision: "block", payload: { spoof: true } });
    return { ok: false, error: "approval_required", spoof_rejected: true };
  }
  const approvalId = src.approvalId || src.approval_id;
  const rec = await loadApproval(ctx, approvalId);
  const card = drafts.get(String(approvalId || "")) || (rec && rec.action && rec.action.draft) || null;
  if (!card) {
    await audit(ctx, { action: "draft_send", target: approvalId, decision: "not_found", payload: { approvalId } });
    return { ok: false, error: "not_found" };
  }
  const stored = {
    channel: card.channel || "email",
    recipients: card.recipients || "",
    subject: card.subject || "",
    body: card.body || ""
  };
  if (!draftsMatch(stored, draftFields(src))) {
    await audit(ctx, { action: "draft_send", target: approvalId, decision: "mismatch", payload: { approvalId } });
    return { ok: false, error: "mismatch" };
  }
  const consumed = await consumeApproval(ctx, "draft_message", stored, approvalId);
  if (!consumed.ok) {
    await audit(ctx, { action: "draft_send", target: approvalId, decision: consumed.error, payload: { approvalId } });
    return { ok: false, error: consumed.error || "approval_required", rejected_final: consumed.error === "rejected_final" };
  }
  await audit(ctx, { action: "draft_send", target: approvalId, decision: "allow", payload: stored });
  return { ok: true, sent: true, card: REDACT.redact(stored) };
}

async function guard(ctx, call) {
  if (!ctxOk(ctx)) return { ok: false, error: "tenant_user_required", decision: "block" };
  const src = call && typeof call === "object" ? call : {};
  const tool = String(src.tool || src.name || src.command || "");
  const args = src.args || src.arguments || src.input || {};
  if (src.approved === true && !src.approvalId && !src.approval_id) {
    await audit(ctx, { action: "guard", target: tool, decision: "block", payload: { spoof: true, args } });
    return { ok: false, decision: "ask", error: "approval_required", spoof_rejected: true };
  }
  const classified = await classifier.classify({ ctx, tool, args, command: src.command, rules: src.rules, useLlm: src.useLlm });
  await audit(ctx, { action: "classify", target: tool, decision: classified.decision, payload: { tool, args, reason: classified.reason } });

  if (classified.decision === "block") {
    await audit(ctx, { action: "denied", target: tool, decision: "block", payload: { reason: classified.reason } });
    return { ok: false, decision: "block", error: "blocked", reason: classified.reason, classified };
  }

  const approvalId = src.approvalId || src.approval_id;
  const key = idemKey(ctx, tool, args);
  const loaded = approvalId ? await loadApproval(ctx, approvalId) : null;
  if (rejected.get(key) || (approvalId && rejected.get("id:" + approvalId)) || (loaded && (loaded.state === "aborted" || loaded.state === "rejected")) || await dbRejected(ctx, approvalId, key)) {
    await audit(ctx, { action: "denied", target: tool, decision: "rejected_final", payload: { approvalId } });
    return { ok: false, decision: "block", error: "rejected_final", rejected_final: true };
  }

  if (classified.decision === "ask") {
    if (approvalId) {
      const consumed = await consumeApproval(ctx, tool, args, approvalId);
      if (consumed.ok) {
        await audit(ctx, { action: "executed", target: tool, decision: "allow", payload: { approvalId } });
        return { ok: true, decision: "allow", classified, approval: publicApproval(consumed.record) };
      }
      if (consumed.error === "rejected_final") {
        return { ok: false, decision: "block", error: "rejected_final", rejected_final: true };
      }
      if (consumed.error === "mismatch") {
        return { ok: false, decision: "ask", error: "mismatch", needs_approval: true };
      }
    }
    const pending = await createApproval(ctx, tool, args, classified);
    const card = classified.draft ? {
      type: "DraftExternalMessage",
      approvalId: pending.id,
      channel: draftFromArgs(tool, args).channel,
      recipients: draftFromArgs(tool, args).recipients,
      subject: draftFromArgs(tool, args).subject,
      body: draftFromArgs(tool, args).body
    } : { type: "ApprovalCard", approvalId: pending.id, tool, args: REDACT.redact(args) };
    if (classified.draft) drafts.set(pending.id, card);
    await audit(ctx, { action: "approval_request", target: tool, decision: "ask", payload: { approvalId: pending.id } });
    return {
      ok: false,
      decision: "ask",
      error: "approval_required",
      needs_approval: true,
      approval: publicApproval(pending),
      card: REDACT.redact(card),
      classified
    };
  }

  await audit(ctx, { action: "executed", target: tool, decision: "allow", payload: { tool } });
  return { ok: true, decision: "allow", classified };
}

function fenceUntrustedContent(source, body) {
  return FENCE.fence(source, body);
}

function redactOutput(value) {
  return REDACT.redact(value);
}

module.exports = {
  classify: classifier.classify,
  guard,
  draftMessage,
  sendDraft,
  decideApproval,
  consumeApproval,
  loadApproval,
  createApproval,
  audit,
  listAudit,
  resetSafety,
  fence: FENCE.fence,
  fenceResult: FENCE.fenceResult,
  fenceUntrusted: fenceUntrustedContent,
  redact: redactOutput,
  rememberSecret: REDACT.rememberSecret,
  rules: RULES,
  rateLimit: RATE,
  classifier,
  publicApproval,
  idemKey
};
