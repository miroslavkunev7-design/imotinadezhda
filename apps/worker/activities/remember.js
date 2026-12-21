"use strict";
async function remember(ctx) {
  if (typeof ctx.hooks.remember === "function") return ctx.hooks.remember(ctx);
  const chat = ctx.outputs.execute && ctx.outputs.execute.chat;
  const text = chat && chat.text ? chat.text : (ctx.outputs.reason && ctx.outputs.reason.planHint) || "";
  return { saved: true, text: String(text).slice(0, 8000) };
}
module.exports = { remember };
