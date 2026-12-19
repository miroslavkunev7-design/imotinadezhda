"use strict";
const AI = require("../ai.js");

async function reason(ctx) {
  if (typeof ctx.hooks.reason === "function") return ctx.hooks.reason(ctx);
  const observed = ctx.outputs.observe || {};
  const text = observed.steer || observed.lastUser || "";
  const delay = Number(ctx.task.input && ctx.task.input.delayMs);
  if (Number.isFinite(delay) && delay > 0) await new Promise((r) => setTimeout(r, delay));
  if (AI.hasLiveKeys() && process.env.TED_AI_REASON !== "0") {
    try {
      const taskClass = AI.classifyTask({ text, watcher: !!(ctx.task.input && ctx.task.input.watcher) });
      const out = await AI.complete({
        tenantId: ctx.task.tenant_id,
        userId: ctx.task.user_id,
        taskClass: taskClass === "classification" || taskClass === "cheap" ? taskClass : "reasoning",
        text,
        messages: [{ role: "user", text: text || "reason" }],
        timeoutMs: 15000
      });
      return { planHint: out.text || text, summary: "reasoned", model: out.model, provider: out.provider, taskClass: out.taskClass };
    } catch (e) {
      if (e.billing) throw e;
      /* keep durable runtime alive if every provider fails */
    }
  }
  return { planHint: text, summary: "reasoned" };
}
module.exports = { reason };
