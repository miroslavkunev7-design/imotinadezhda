// Compress old chat history near the context limit. Keeps system prompt, recent turns, and key facts.
"use strict";

const { estimateTokens } = require("./pricing.js");

function messageText(m) {
  if (!m) return "";
  if (typeof m === "string") return m;
  return String(m.text || m.content || "");
}

function estimateMessages(messages, system) {
  let n = estimateTokens(system || "");
  (messages || []).forEach((m) => { n += estimateTokens(messageText(m)) + 4; });
  return n;
}

function extractFacts(messages) {
  const facts = [];
  (messages || []).forEach((m) => {
    const t = messageText(m);
    const lines = t.split(/\n+/);
    lines.forEach((line) => {
      if (/реши(хме|х)|decision|client_id|имот|одобр|budget|цена|case_id/i.test(line) && line.trim().length > 8) {
        facts.push(line.trim().slice(0, 240));
      }
    });
  });
  return facts.filter((f, i, a) => a.indexOf(f) === i).slice(0, 12);
}

function compact(messages, opts) {
  const o = opts || {};
  const src = Array.isArray(messages) ? messages.slice() : [];
  const system = o.system || "";
  const limit = Number(o.limitTokens) > 0 ? Number(o.limitTokens) : 8000;
  const trigger = Number(o.triggerRatio) > 0 ? Number(o.triggerRatio) : 0.8;
  const keepRecent = Number(o.keepRecent) > 0 ? Number(o.keepRecent) : 6;
  const before = estimateMessages(src, system);
  if (before < limit * trigger) {
    return { messages: src, system, compacted: false, tokensBefore: before, tokensAfter: before, facts: [] };
  }
  const recent = src.slice(-keepRecent);
  const older = src.slice(0, Math.max(0, src.length - keepRecent));
  const facts = extractFacts(older.concat(recent));
  const summary = {
    role: "user",
    text: "[compacted history] " + (older.length ? older.map((m) => (m.role || "user") + ": " + messageText(m).slice(0, 180)).join(" | ").slice(0, 1200) : "няма по-стара история") +
      (facts.length ? "\nКлючови факти/решения: " + facts.join(" · ") : ""),
    compacted: true
  };
  const next = (older.length ? [summary] : []).concat(recent);
  const after = estimateMessages(next, system);
  return { messages: next, system, compacted: true, tokensBefore: before, tokensAfter: after, facts };
}

module.exports = { compact, estimateMessages, extractFacts };
