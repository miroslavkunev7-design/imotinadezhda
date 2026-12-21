// Auto-Review classifier: allow / ask / block before every shell, MCP, or CRM tool call.
// Deterministic rules first; optional cheap LLM via packages/ai/router.js.
"use strict";

const RULES = require("./rules.js");

const MUTATING = /\.(create|update|delete|set_status|add_note|send|generate|merge|split|translate|bank_statements_pack|create_pdf|assign|remember|mark_paid|add_employee|attach|publish|pay|forget)$|^video\.|^email\.send$|^събиране/i;
const SEND = /(^|[._-])(send|email\.send|send_email|send_sms|sms|slack|publish|post_message|notify|phone\.call|phone|call_out|outbound_call)([._-]|$)/i;
const DELETE = /(^|[._-])(delete|remove|drop|destroy|rm)([._-]|$)/i;
const PAY = /(^|[._-])(pay|payment|charge|refund|transfer|mark_paid|purchase|booking|book|order|checkout)([._-]|$)/i;
const PUBLISH = /(^|[._-])(publish|unpublish|set_status|archive)([._-]|$)/i;
const SHELL_BLOCK = /\brm\s+(-[a-zA-Z]*f[a-zA-Z]*\s+)*\/|\brm\s+-rf\b|\bmkfs\b|\bdd\s+if=|\bshutdown\b|\breboot\b|:\(\)\s*\{\s*:\|:&\s*\};:/i;
const READ = /\.(search|get|list|match|preview|inspect|download_link|summary|live|help|stats|finance|read|result)$|^(web_search|read_page|clients\.search)$/i;

function blobOf(tool, args, command) {
  return [tool, command, typeof args === "string" ? args : JSON.stringify(args || {})].filter(Boolean).join(" ");
}

function builtin(tool, args, command) {
  const name = String(tool || command || "");
  const blob = blobOf(tool, args, command);
  if (SHELL_BLOCK.test(blob) || SHELL_BLOCK.test(name)) {
    return { decision: "block", reason: "destructive_shell", risk: "shell" };
  }
  if (SEND.test(name) || /send_email|email\.send|slack|sms|phone\.call|outbound.?call/i.test(name)) {
    return { decision: "ask", reason: "external_send", risk: "send", draft: true };
  }
  if (DELETE.test(name) || PAY.test(name) || PUBLISH.test(name)) {
    return { decision: "ask", reason: "high_risk", risk: DELETE.test(name) ? "delete" : PAY.test(name) ? "pay" : "publish" };
  }
  if (MUTATING.test(name) || /(?:^|[._-])(create|update|write|insert|patch|upload|attach)(?:[._-]|$)/i.test(name)) {
    return { decision: "ask", reason: "mutating_crm", risk: "write" };
  }
  if (READ.test(name) || /^(web_search|read_page|collect_page|find_owner_listings)$/i.test(name)) {
    return { decision: "allow", reason: "read", risk: "read" };
  }
  if (/^(shell|bash|sh|zsh|exec|run_command|mcp)/i.test(name) || command) {
    return { decision: "ask", reason: "shell_or_mcp", risk: "shell" };
  }
  return { decision: "allow", reason: "default_read", risk: "read" };
}

function stricter(a, b) {
  const rank = { allow: 0, ask: 1, block: 2 };
  return (rank[b] || 0) > (rank[a] || 0) ? b : a;
}

async function llmHint(tool, args) {
  if (process.env.TED_SAFETY_LLM !== "1") return null;
  try {
    const AI = require("../ai/index.js");
    if (!AI.hasLiveKeys || !AI.hasLiveKeys()) return null;
    const out = await AI.complete({
      taskClass: "cheap",
      timeoutMs: 2500,
      messages: [{ role: "user", text: "Classify tool call as allow, ask, or block. Reply with one word only.\nTool: " + tool + "\nArgs: " + JSON.stringify(args || {}).slice(0, 400) }]
    });
    const word = String((out && out.text) || "").toLowerCase();
    if (/\bblock\b/.test(word)) return "block";
    if (/\bask\b/.test(word)) return "ask";
    if (/\ballow\b/.test(word)) return "allow";
  } catch (e) { /* deterministic path stays authoritative */ }
  return null;
}

async function classify(input) {
  const src = input && typeof input === "object" ? input : {};
  const tool = String(src.tool || src.name || src.command || "");
  const args = src.args || src.arguments || src.input || {};
  const command = src.command || (args && args.command) || "";
  const base = builtin(tool, args, command);
  let decision = base.decision;
  let reason = base.reason;
  const rules = src.rules || (src.ctx ? await RULES.loadRules(src.ctx) : []);
  const hit = RULES.matchRule(rules, tool, args);
  if (hit) {
    const rd = RULES.decisionOf(hit);
    decision = stricter(decision, rd);
    reason = "user_rule:" + (hit.pattern || hit.text || rd);
    if (hit.kind === "you" || rd === "block") decision = "block";
    if ((hit.kind === "ask" || hit.kind === "say" || rd === "ask") && decision === "allow") decision = "ask";
  }
  if (src.useLlm) {
    const hint = await llmHint(tool, args);
    if (hint) decision = stricter(decision, hint);
  }
  return {
    decision,
    reason,
    risk: base.risk,
    draft: !!base.draft || SEND.test(tool),
    tool,
    rule: hit ? RULES.publicRule(hit) : null
  };
}

function isMutatingName(name) {
  return MUTATING.test(String(name || ""));
}

module.exports = { classify, builtin, isMutatingName, MUTATING, SEND, DELETE, PAY, PUBLISH, SHELL_BLOCK };
