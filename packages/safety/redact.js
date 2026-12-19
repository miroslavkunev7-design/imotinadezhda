// Secret redactor: mask API keys, Bearer/OAuth tokens, passwords, cards, EGN, vault/env values.
"use strict";

const SECRET_KEYS = /^(access_token|refresh_token|token|password|passwd|secret|authorization|api[_-]?key|client_secret|code_verifier|encryption_key|op_service_account_token|private_key|card_number|cvv|cvc|egn|pin)$/i;

const PATTERNS = [
  { re: /\b(sk|pk|rk|whsec|ghp|gho|ghu|ghs|github_pat|xai)[-_][A-Za-z0-9_\-]{8,}\b/g, to: "[KEY]" },
  { re: /\bAIza[0-9A-Za-z\-_]{20,}\b/g, to: "[KEY]" },
  { re: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g, to: "[TOKEN]" },
  { re: /\bBearer\s+[A-Za-z0-9._\-+=\/]{8,}/gi, to: "Bearer [TOKEN]" },
  { re: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, to: "[JWT]" },
  { re: /\b(?:password|passwd|pwd)\s*[:=]\s*([^\s,;]{3,})/gi, to: "password=[REDACTED]" },
  { re: /\b(?:\d[ -]?){13,19}\b/g, to: "[CARD]" },
  { re: /(?<![0-9a-f-])\d{10}(?![0-9a-f-])/gi, to: "[EGN]" },
  { re: /\bBG\d{2}[A-Z0-9]{4}\d{6}[A-Z0-9]{8}\b/gi, to: "[IBAN]" }
];

const vaultValues = new Set();

function rememberSecret(value) {
  const s = String(value || "");
  if (s.length >= 4) vaultValues.add(s);
}

function forgetSecrets() { vaultValues.clear(); }

function maskString(text) {
  let out = String(text == null ? "" : text);
  vaultValues.forEach((v) => {
    if (v && out.indexOf(v) !== -1) out = out.split(v).join("[VAULT]");
  });
  PATTERNS.forEach((p) => {
    p.re.lastIndex = 0;
    out = out.replace(p.re, p.to);
  });
  return out;
}

function redact(value, seen) {
  if (value == null) return value;
  if (typeof value === "string") return maskString(value);
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (typeof value !== "object") return value;
  const bag = seen || new WeakSet();
  if (bag.has(value)) return "[Circular]";
  bag.add(value);
  if (Array.isArray(value)) return value.map((item) => redact(item, bag));
  const out = {};
  Object.keys(value).forEach((k) => {
    if (SECRET_KEYS.test(k)) out[k] = "[redacted]";
    else if (/^(id|approvalId|approval_id|tenant_id|tenantId|user_id|userId|idempotency_key)$/i.test(k)) out[k] = value[k];
    else out[k] = redact(value[k], bag);
  });
  return out;
}

function containsSecret(value) {
  const raw = typeof value === "string" ? value : JSON.stringify(value || {});
  if (vaultValues.size) {
    for (const v of vaultValues) if (v && raw.indexOf(v) !== -1) return true;
  }
  const masked = typeof value === "string" ? maskString(value) : JSON.stringify(redact(value));
  return masked !== raw && /\[(KEY|TOKEN|JWT|REDACTED|CARD|EGN|IBAN|VAULT|redacted)\]/.test(masked);
}

module.exports = { redact, maskString, rememberSecret, forgetSecrets, containsSecret, SECRET_KEYS };
