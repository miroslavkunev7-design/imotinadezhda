"use strict";
async function observe(ctx) {
  const input = ctx.task.input || {};
  const messages = Array.isArray(input.messages) ? input.messages : [];
  const last = messages.filter((m) => m && m.role === "user").slice(-1)[0];
  return {
    messages,
    lastUser: last ? String(last.text || "") : String(input.text || ""),
    steer: ctx.task.steer || null,
    untrusted: true
  };
}
module.exports = { observe };
