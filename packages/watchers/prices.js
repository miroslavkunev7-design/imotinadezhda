// Stage 10 watcher: price drop versus target or percent.
"use strict";

function num(v) {
  if (v == null || v === "" || typeof v === "boolean") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function evaluate(input) {
  const price = num(input && (input.price != null ? input.price : input.current));
  const previous = num(input && (input.previous != null ? input.previous : input.was));
  const target = num(input && input.target);
  const dropPct = num(input && (input.dropPct != null ? input.dropPct : input.pct));
  if (price == null) return { hit: false, reason: "invalid_input", kind: "prices" };
  let hit = false;
  let reason = "no_drop";
  if (target != null && price <= target) { hit = true; reason = "target"; }
  if (!hit && previous != null && previous > 0 && dropPct != null) {
    const drop = ((previous - price) / previous) * 100;
    if (drop >= dropPct) { hit = true; reason = "percent"; }
  }
  const drop = previous && previous > 0 ? ((previous - price) / previous) * 100 : 0;
  return {
    hit,
    kind: "prices",
    price,
    previous,
    target,
    dropPct: Math.round(drop * 10) / 10,
    reason,
    score: hit ? 70 : 15,
    title: hit ? "Спад на цена" : "Цената не е паднала",
    summary: hit ? "Цената е " + price + (target != null ? " (цел " + target + ")" : "") + "." : "Няма спад."
  };
}

module.exports = { evaluate };
