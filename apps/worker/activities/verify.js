"use strict";
async function verify(ctx) {
  if (typeof ctx.hooks.verify === "function") return ctx.hooks.verify(ctx);
  const executed = ctx.outputs.execute || {};
  if (executed.needsApproval) return { ok: true, waiting: true };
  return { ok: executed.ok !== false, executed };
}
module.exports = { verify };
