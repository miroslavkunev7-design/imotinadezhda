"use strict";
async function plan(ctx) {
  if (typeof ctx.hooks.plan === "function") return ctx.hooks.plan(ctx);
  const input = ctx.task.input || {};
  const external = !!(input.externalAction || input.needsApproval);
  return {
    steps: ["execute"],
    external,
    tools: Array.isArray(input.tools) ? input.tools : []
  };
}
module.exports = { plan };
