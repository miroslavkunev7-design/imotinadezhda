"use strict";
async function execute(ctx) {
  if (typeof ctx.hooks.execute === "function") return ctx.hooks.execute(ctx);
  const planned = ctx.outputs.plan || {};
  if (planned.external && !ctx.task.approvalGranted) {
    return { needsApproval: true, action: ctx.task.input && ctx.task.input.externalAction || { kind: "external" } };
  }
  const key = "execute";
  const already = await ctx.store.effectCount(ctx.task.id, key);
  if (already > 0) return { ok: true, replayed: true, effects: already };
  const n = await ctx.store.recordEffect(ctx.task.id, key);
  let chat = null;
  if (typeof ctx.hooks.chat === "function") chat = await ctx.hooks.chat(ctx);
  return { ok: true, effects: n, chat };
}
module.exports = { execute };
