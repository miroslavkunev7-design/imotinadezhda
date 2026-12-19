"use strict";
async function reason(ctx) {
  if (typeof ctx.hooks.reason === "function") return ctx.hooks.reason(ctx);
  const observed = ctx.outputs.observe || {};
  const text = observed.steer || observed.lastUser || "";
  const delay = Number(ctx.task.input && ctx.task.input.delayMs);
  if (Number.isFinite(delay) && delay > 0) await new Promise((r) => setTimeout(r, delay));
  return { planHint: text, summary: "reasoned" };
}
module.exports = { reason };
