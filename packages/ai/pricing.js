// Token pricing for Ted Dot cost tracking. USD per 1M tokens. Keys are never read here.
"use strict";

const PRICES = Object.freeze({
  "gpt-4.1-mini": { in: 0.4, out: 1.6 },
  "gpt-4.1": { in: 2, out: 8 },
  "gpt-4o-mini": { in: 0.15, out: 0.6 },
  "gpt-4o": { in: 2.5, out: 10 },
  "grok-3-mini": { in: 0.3, out: 0.5 },
  "grok-3": { in: 3, out: 15 },
  "grok-4": { in: 3, out: 15 },
  "grok-4-fast": { in: 0.2, out: 0.5 },
  "claude-haiku-4-5": { in: 0.8, out: 4 },
  "claude-sonnet-4-5": { in: 3, out: 15 },
  "claude-sonnet-4.5": { in: 3, out: 15 },
  "gemini-flash-lite-latest": { in: 0.1, out: 0.4 },
  "gemini-flash-latest": { in: 0.15, out: 0.6 },
  "gemini-2.5-flash-lite": { in: 0.1, out: 0.4 },
  "gemini-2.5-flash": { in: 0.15, out: 0.6 }
});

const DEFAULT = Object.freeze({ in: 1, out: 3 });

function normalizeModel(model) {
  return String(model || "").replace(/^(oai|ant):/, "").toLowerCase();
}

function priceFor(model) {
  const id = normalizeModel(model);
  if (PRICES[id]) return PRICES[id];
  const hit = Object.keys(PRICES).find((k) => id.indexOf(k) !== -1);
  return hit ? PRICES[hit] : DEFAULT;
}

function estimateTokens(text) {
  const n = String(text || "").length;
  return n ? Math.max(1, Math.ceil(n / 4)) : 0;
}

function costUsd(model, promptTokens, completionTokens) {
  const p = priceFor(model);
  const inn = Math.max(0, Number(promptTokens) || 0);
  const out = Math.max(0, Number(completionTokens) || 0);
  const usd = (inn * p.in + out * p.out) / 1e6;
  return Math.round(usd * 1e6) / 1e6;
}

module.exports = { PRICES, priceFor, costUsd, estimateTokens, normalizeModel };
