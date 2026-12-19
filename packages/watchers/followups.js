// Stage 10 watcher: missed follow-up past SLA.
"use strict";

function evaluate(input, now) {
  const slaHours = Number(input && (input.slaHours != null ? input.slaHours : input.sla_hours));
  const last = input && (input.lastContact || input.last_contact || input.lastFollowup || input.last_followup);
  const t = now instanceof Date ? now.getTime() : Date.now();
  const lastMs = last ? Date.parse(last) : NaN;
  if (!Number.isFinite(slaHours) || slaHours <= 0 || !Number.isFinite(lastMs)) {
    return { hit: false, reason: "invalid_input", kind: "followups" };
  }
  const elapsedH = (t - lastMs) / 3600000;
  const hit = elapsedH > slaHours;
  return {
    hit,
    kind: "followups",
    slaHours,
    elapsedHours: Math.round(elapsedH * 10) / 10,
    score: hit ? 75 : 10,
    title: hit ? "Пропуснато проследяване" : "Проследяването е в срок",
    summary: hit
      ? "Минали са " + Math.round(elapsedH) + " ч без контакт (SLA " + slaHours + " ч)."
      : "Контактът е в рамките на SLA."
  };
}

module.exports = { evaluate };
