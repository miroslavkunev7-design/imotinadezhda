// Shared HTTP, fencing, and Stage 06 write-approval for core connectors.
"use strict";

const SAFETY = require("../safety/index.js");
const TOKENS = require("./tokens.js");

const WRITE_OPS = {
  "gmail.send": 1,
  "gmail.create_draft": 1,
  "calendar.create": 1,
  "calendar.update": 1,
  "drive.upload": 1,
  "drive.rename": 1,
  "github.pr_comment": 1,
  "github.issue_write": 1,
  "notion.create": 1,
  "notion.update": 1
};

const deps = {
  fetch: (u, i) => globalThis.fetch(u, i)
};

function ctxOk(ctx) { return ctx && ctx.tenantId && ctx.userId; }

function fencePayload(source, data) {
  return SAFETY.fenceResult(source, data);
}

function toolName(provider, op) {
  return String(provider) + "." + String(op);
}

async function api(url, init) {
  const r = await deps.fetch(url, Object.assign({ signal: AbortSignal.timeout(12000) }, init || {}));
  const ct = String((r.headers && r.headers.get && r.headers.get("content-type")) || "");
  let json = null;
  let text = "";
  if (init?.asText) text=await r.text();
  else if (/json/i.test(ct) || !ct) json = await r.json().catch(() => null);
  else text = await r.text().catch(() => "");
  return { ok: r.ok, status: r.status, json, text, headers: r.headers };
}

async function authed(ctx, provider, url, init) {
  const tok = await TOKENS.ensureAccess(ctx, provider);
  if (!tok.ok) return tok;
  if (tok.read_only && init?.method && init.method!=="GET") {
    const target=new URL(url);
    const safeRead=init.method==="POST" && (
      (provider==="notion" && target.origin==="https://api.notion.com" && /^\/v1\/(search|(?:databases|data_sources)\/[a-f0-9-]+\/query)$/i.test(target.pathname)) ||
      (provider==="calendar" && target.pathname==="/calendar/v3/freeBusy")
    );
    if (!safeRead) return {ok:false,error:"read_only"};
  }
  const headers = Object.assign({
    Authorization: "Bearer " + tok.access_token,
    Accept: "application/json"
  }, (init && init.headers) || {});
  const out = await api(url, Object.assign({}, init || {}, { headers }));
  if (!out.ok) return { ok: false, error: "upstream_" + out.status, status: out.status };
  return Object.assign({ ok: true }, out);
}

function draftCard(kind, rec, fields) {
  return Object.assign({
    type: kind === "email" ? "DraftExternalMessage" : "DraftApproval",
    kind: kind || "email",
    approvalId: rec.id,
    state: rec.state
  }, fields || {});
}

async function requireWrite(ctx, provider, op, args, approvalId) {
  const tool = toolName(provider, op);
  const classified = await SAFETY.classify({ ctx, tool, args });
  await SAFETY.audit(ctx, { action: "connector_classify", target: tool, decision: classified.decision, payload: args });
  if (classified.decision === "block") return { ok: false, error: "blocked", reason: classified.reason };
  if (approvalId) {
    const consumed = await SAFETY.consumeApproval(ctx, tool, args, approvalId);
    if (consumed.ok) return { ok: true, approval: SAFETY.publicApproval(consumed.record) };
    if (consumed.error === "rejected_final") {
      return { ok: false, error: "rejected_final", rejected_final: true };
    }
    if (consumed.error === "mismatch") {
      return { ok: false, error: "mismatch", needs_approval: true };
    }
    if (consumed.error === "forbidden") return { ok: false, error: "forbidden" };
    if (consumed.error === "already_consumed" || consumed.error === "expired" || consumed.error === "not_approved" || consumed.error === "not_found") {
      return { ok: false, error: consumed.error };
    }
  }
  const pending = await SAFETY.createApproval(ctx, tool, args, { decision: "ask", reason: "connector_write", risk: "write", draft: provider === "gmail" });
  const card = draftCard(provider === "gmail" ? "email" : provider, pending, args);
  return {
    ok: false,
    error: "approval_required",
    needs_approval: true,
    approval: SAFETY.publicApproval(pending),
    card
  };
}

async function prepareEmailDraft(ctx, draft) {
  return SAFETY.draftMessage(ctx, {
    channel: "email",
    recipients: draft.recipients || draft.to || "",
    subject: draft.subject || "",
    body: draft.body || ""
  });
}

module.exports = {
  deps,
  WRITE_OPS,
  ctxOk,
  fencePayload,
  toolName,
  api,
  authed,
  requireWrite,
  prepareEmailDraft,
  draftCard,
  SAFETY,
  TOKENS
};
