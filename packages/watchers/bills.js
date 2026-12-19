// Stage 10 watcher: bill spike versus baseline.
"use strict";

function num(v) {
  if (v == null || v === "" || typeof v === "boolean") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function evaluate(input) {
  const amount = num(input && (input.amount != null ? input.amount : input.current));
  const baseline = num(input && (input.baseline != null ? input.baseline : input.average));
  const pct = num(input && (input.spikePct != null ? input.spikePct : input.pct));
  const threshold = pct == null ? 25 : pct;
  if (amount == null || baseline == null || baseline <= 0) {
    return { hit: false, reason: "invalid_input", kind: "bills" };
  }
  const rise = ((amount - baseline) / baseline) * 100;
  const hit = rise >= threshold;
  return {
    hit,
    kind: "bills",
    amount,
    baseline,
    risePct: Math.round(rise * 10) / 10,
    threshold,
    score: hit ? Math.min(100, 50 + Math.round(rise / 2)) : 10,
    title: hit ? "Скок в сметка" : "Сметката е в норма",
    summary: hit
      ? "Сметката е " + amount + " спрямо база " + baseline + " (+" + Math.round(rise) + "%)."
      : "Няма скок спрямо базата."
  };
}

module.exports = { evaluate };
