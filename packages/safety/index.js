// Stage 06 Policy Engine: classify every tool call, approvals, drafts, audit, fencing, rate limits.
"use strict";

const crypto = require("crypto");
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

function idemKey(ctx, tool, args) {
  return ctx.tenantId + ":" + ctx.userId + ":" + String(tool || "") + ":" +
    crypto.createHash("sha256").update(JSON.stringify(args || {})).digest("hex").slice(0, 16);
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

async function persistAudit(row) {
  const clean = REDACT.redact(row);
  auditMem.push(clean);
  if (auditMem.length > MAX_AUDIT) auditMem.splice(0, auditMem.length - MAX_AUDIT);
  if (!isUuid(clean.tenant_id)) return clean;
  const { spawnSync } = require("child_process");
  const db = process.env.TED_SAFETY_PG_DB || process.env.TED_GATEWAY_PG_DB || process.env.TED_RUNTIME_PG_DB || "";
  const url = process.env.DATABASE_URL || "";
  const sqlText = (v) => (v == null ? "null" : "'" + String(v).replace(/'/g, "''") + "'");
  const sqlUuid = (v) => (isUuid(v) ? sqlText(String(v).toLowerCase()) + "::uuid" : "null");
  if (url || db) {
    const sql = "insert into public.audit_logs (tenant_id, actor, user_id, action, target, decision, payload, meta) values (" +
      sqlUuid(clean.tenant_id) + "," + sqlUuid(clean.user_id) + "," + sqlUuid(clean.user_id) + "," +
      sqlText(clean.action) + "," + sqlText(clean.target) + "," + sqlText(clean.decision) + "," +
      sqlText(JSON.stringify(clean.payload || {})) + "::jsonb," + sqlText(JSON.stringify(clean.meta || {})) + "::jsonb)";
    const args = url
      ? ["psql", url, "-v", "ON_ERROR_STOP=1", "-c", sql]
      : ["sudo", "-u", "postgres", "psql", "-d", db, "-v", "ON_ERROR_STOP=1", "-c", sql];
    const r = spawnSync(args[0], args.slice(1), { encoding: "utf8" });
    if (!r.error && r.status === 0) return clean;
  }
  const sbUrl = process.env.SUPABASE_URL || process.env.ND_SUPABASE_URL || "";
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  if (sbUrl && key && typeof fetch === "function") {
    await fetch(String(sbUrl).replace(/\/$/, "") + "/rest/v1/audit_logs", {
      method: "POST",
      headers: { apikey: key, Authorization: "Bearer " + key, "Content-Type": "application/json", Prefer: "return=minimal" },
      body: JSON.stringify({
        tenant_id: clean.tenant_id,
        actor: isUuid(clean.user_id) ? clean.user_id : null,
        user_id: isUuid(clean.user_id) ? clean.user_id : null,
        action: clean.action,
        target: clean.target,
        decision: clean.decision,
        payload: clean.payload || {},
        meta: clean.meta || {}
      }),
      signal: AbortSignal.timeout(5000)
    }).catch(() => null);
  }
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

async function persistApproval(rec) {
  if (!rec || !isUuid(rec.tenant_id) || !isUuid(rec.id)) return;
  const { spawnSync } = require("child_process");
  const db = process.env.TED_SAFETY_PG_DB || process.env.TED_GATEWAY_PG_DB || "";
  const url = process.env.DATABASE_URL || "";
  const sqlText = (v) => (v == null ? "null" : "'" + String(v).replace(/'/g, "''") + "'");
  const sqlUuid = (v) => (isUuid(v) ? sqlText(String(v).toLowerCase()) + "::uuid" : "null");
  if (url || db) {
    const sql = "insert into public.approvals (id, tenant_id, user_id, action, state, expires_at, idempotency_key) values (" +
      sqlUuid(rec.id) + "," + sqlUuid(rec.tenant_id) + "," + sqlUuid(rec.userId) + "," +
      sqlText(JSON.stringify(rec.action || {})) + "::jsonb," + sqlText(rec.state) + "," +
      sqlText(rec.expires_at) + "::timestamptz," + sqlText(rec.idempotency_key) +
      ") on conflict (id) do update set state = excluded.state";
    const args = url ? ["psql", url, "-v", "ON_ERROR_STOP=1", "-c", sql] : ["sudo", "-u", "postgres", "psql", "-d", db, "-v", "ON_ERROR_STOP=1", "-c", sql];
    const r = spawnSync(args[0], args.slice(1), { encoding: "utf8" });
    if (!r.error && r.status === 0) return;
  }
  const sbUrl = process.env.SUPABASE_URL || process.env.ND_SUPABASE_URL || "";
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  if (sbUrl && key && typeof fetch === "function") {
    await fetch(String(sbUrl).replace(/\/$/, "") + "/rest/v1/approvals", {
      method: "POST",
      headers: { apikey: key, Authorization: "Bearer " + key, "Content-Type": "application/json", Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify({
        id: rec.id,
        tenant_id: rec.tenant_id,
        user_id: rec.userId,
        action: rec.action || {},
        state: rec.state,
        expires_at: rec.expires_at,
        idempotency_key: rec.idempotency_key
      }),
      signal: AbortSignal.timeout(5000)
    }).catch(() => null);
  }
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
      draft: classified && classified.draft ? args : null
    },
    idempotencyKey: idemKey(ctx, tool, args)
  });
  const stored = Object.assign(rec, { userId: ctx.userId, consumed: false });
  approvals.set(rec.id, stored);
  await persistApproval(stored);
  return stored;
}

function loadApproval(id) {
  return approvals.get(String(id || "")) || null;
}

function rejectedKey(ctx, tool, args, approvalId) {
  return (approvalId ? "id:" + approvalId : "") + "|" + idemKey(ctx, tool, args);
}

async function decideApproval(ctx, approvalId, decision) {
  const rec = loadApproval(approvalId);
  if (!rec) return { ok: false, error: "not_found" };
  if (rec.tenant_id !== ctx.tenantId || rec.userId !== ctx.userId) return { ok: false, error: "forbidden" };
  const out = MACHINE.decide(rec, decision, { decidedBy: ctx.userId });
  if (!out.ok) return out;
  const next = Object.assign({}, rec, { state: out.state, decided_by: ctx.userId });
  approvals.set(rec.id, next);
  if (out.state === "rejected" || out.state === "aborted") {
    rejected.set(rejectedKey(ctx, (rec.action && rec.action.tool) || "", rec.action && rec.action.args, rec.id), true);
    rejected.set(idemKey(ctx, (rec.action && rec.action.tool) || "", rec.action && rec.action.args), true);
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

function consumeApproval(ctx, tool, args, approvalId) {
  if (approvalId && rejected.get("id:" + approvalId)) return { ok: false, error: "rejected_final" };
  if (rejected.get(rejectedKey(ctx, tool, args, approvalId))) return { ok: false, error: "rejected_final" };
  if (!approvalId) return { ok: false, error: "approval_required" };
  const rec = loadApproval(approvalId);
  if (!rec) return { ok: false, error: "not_found" };
  if (rec.tenant_id !== ctx.tenantId || rec.userId !== ctx.userId) return { ok: false, error: "forbidden" };
  if (rec.state === "rejected" || rec.state === "aborted") return { ok: false, error: "rejected_final" };
  if (rec.consumed) return { ok: false, error: "already_consumed" };
  if (rec.expires_at && Date.parse(rec.expires_at) <= Date.now()) return { ok: false, error: "expired" };
  if (rec.state !== "approved" && rec.state !== "resumed") return { ok: false, error: "not_approved" };
  if (rec.idempotency_key && rec.idempotency_key !== idemKey(ctx, tool, args) && rec.action && rec.action.tool !== tool) {
    return { ok: false, error: "mismatch" };
  }
  const next = Object.assign({}, rec, { consumed: true, state: rec.state === "approved" ? "resumed" : rec.state });
  approvals.set(rec.id, next);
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
  const card = drafts.get(String(approvalId || ""));
  const consumed = consumeApproval(ctx, "draft_message", card ? { channel: card.channel, recipients: card.recipients, subject: card.subject, body: card.body } : src, approvalId);
  if (!consumed.ok) {
    await audit(ctx, { action: "draft_send", target: approvalId, decision: consumed.error, payload: { approvalId } });
    return { ok: false, error: consumed.error || "approval_required", rejected_final: consumed.error === "rejected_final" };
  }
  await audit(ctx, { action: "draft_send", target: approvalId, decision: "allow", payload: card || {} });
  return { ok: true, sent: true, card: card ? REDACT.redact(card) : null };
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
  if (rejected.get(idemKey(ctx, tool, args)) || rejected.get(rejectedKey(ctx, tool, args, approvalId)) || (approvalId && (rejected.get("id:" + approvalId) || (loadApproval(approvalId) && (loadApproval(approvalId).state === "aborted" || loadApproval(approvalId).state === "rejected"))))) {
    await audit(ctx, { action: "denied", target: tool, decision: "rejected_final", payload: { approvalId } });
    return { ok: false, decision: "block", error: "rejected_final", rejected_final: true };
  }

  if (classified.decision === "ask") {
    if (approvalId) {
      const consumed = consumeApproval(ctx, tool, args, approvalId);
      if (consumed.ok) {
        await audit(ctx, { action: "executed", target: tool, decision: "allow", payload: { approvalId } });
        return { ok: true, decision: "allow", classified, approval: publicApproval(consumed.record) };
      }
      if (consumed.error === "rejected_final") {
        return { ok: false, decision: "block", error: "rejected_final", rejected_final: true };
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
  publicApproval
};
