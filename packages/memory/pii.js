// Redact personal identifiers before a memory is persisted.
"use strict";

const EGN_RE = /\b\d{2}(?:0[1-9]|1[0-2]|2[1-9]|3[0-2]|4[1-9]|5[0-2])(?:0[1-9]|[12]\d|3[01])\d{4}\b/g;
const IBAN_RE = /\b[A-Z]{2}\d{2}(?:[\s-]?[A-Z0-9]){10,30}\b/gi;
const CARD_RE = /\b(?:\d[ -]*?){13,19}\b/g;
const SECRET_RE = /\b(?:password|passwd|pwd|парола|token|secret|api[_-]?key|bearer)\s*[:=]\s*\S+/gi;
const BEARER_RE = /\bBearer\s+[A-Za-z0-9._\-+=\/]{8,}/gi;
const SK_RE = /\b(?:sk-proj-|sk-ant-|sk_live_|ghp_|xoxb-|sk-|rk-|pk-)[A-Za-z0-9_-]{8,}\b/g;

function luhnOk(digits) {
  let sum = 0;
  let alt = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = digits.charCodeAt(i) - 48;
    if (alt) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    alt = !alt;
  }
  return sum % 10 === 0;
}

function redactCards(text) {
  return String(text || "").replace(CARD_RE, (m) => {
    const digits = m.replace(/\D/g, "");
    if (digits.length < 13 || digits.length > 19) return m;
    if (!luhnOk(digits)) return m;
    return "[CARD]";
  });
}

function redact(text) {
  let out = String(text || "");
  EGN_RE.lastIndex = 0;
  IBAN_RE.lastIndex = 0;
  CARD_RE.lastIndex = 0;
  SECRET_RE.lastIndex = 0;
  BEARER_RE.lastIndex = 0;
  SK_RE.lastIndex = 0;
  out = out.replace(EGN_RE, "[EGN]");
  out = out.replace(IBAN_RE, "[IBAN]");
  out = redactCards(out);
  out = out.replace(SECRET_RE, (m) => m.split(/[:=]/)[0] + "=[REDACTED]");
  out = out.replace(BEARER_RE, "Bearer [REDACTED]");
  out = out.replace(SK_RE, "[TOKEN]");
  return out;
}

function containsPii(text) {
  const src = String(text || "");
  EGN_RE.lastIndex = 0;
  IBAN_RE.lastIndex = 0;
  CARD_RE.lastIndex = 0;
  SECRET_RE.lastIndex = 0;
  BEARER_RE.lastIndex = 0;
  SK_RE.lastIndex = 0;
  if (EGN_RE.test(src) || IBAN_RE.test(src) || SECRET_RE.test(src) || BEARER_RE.test(src) || SK_RE.test(src)) return true;
  const cards = src.match(CARD_RE) || [];
  return cards.some((m) => {
    const digits = m.replace(/\D/g, "");
    return digits.length >= 13 && digits.length <= 19 && luhnOk(digits);
  });
}

module.exports = { redact, containsPii, luhnOk };
