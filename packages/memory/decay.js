// Confidence + time decay. Accessed memories are reinforced; unused ones age down.
"use strict";

const HALF_LIFE_DAYS = 30;
const MIN_WEIGHT = 0.02;

function daysBetween(from, to) {
  const a = Date.parse(from || "") || 0;
  const b = to ? (typeof to === "number" ? to : Date.parse(to) || Date.now()) : Date.now();
  if (!a) return 0;
  return Math.max(0, (b - a) / 86400000);
}

function weightOf(memory, now) {
  const m = memory || {};
  if (m.pinned) return Math.max(Number(m.importance) || 0.5, 0.85);
  const confidence = Number.isFinite(Number(m.confidence)) ? Number(m.confidence) : 0.5;
  const accessed = m.last_accessed_at || m.updated_at || m.created_at;
  const age = daysBetween(accessed, now);
  const recency = Math.pow(0.5, age / HALF_LIFE_DAYS);
  const uses = Math.max(0, Number(m.access_count) || 0);
  const reinforce = 1 + Math.log(1 + uses) * 0.15;
  let w = confidence * recency * reinforce;
  if (m.expires_at && Date.parse(m.expires_at) < (typeof now === "number" ? now : Date.now())) w *= 0.15;
  if (m.superseded_by) w *= 0.05;
  return Math.max(MIN_WEIGHT, Math.min(1, w));
}

function applyDecay(memory, now) {
  const next = Object.assign({}, memory);
  next.importance = weightOf(next, now);
  return next;
}

function reinforce(memory, now) {
  const next = Object.assign({}, memory);
  next.access_count = (Number(next.access_count) || 0) + 1;
  next.last_accessed_at = new Date(typeof now === "number" ? now : (now ? Date.parse(now) : Date.now())).toISOString();
  next.confidence = Math.min(1, (Number(next.confidence) || 0.5) + 0.03);
  next.importance = weightOf(next, now);
  return next;
}

function decayAll(rows, now) {
  return (rows || []).map((row) => applyDecay(row, now));
}

module.exports = { HALF_LIFE_DAYS, weightOf, applyDecay, reinforce, decayAll, daysBetween };
