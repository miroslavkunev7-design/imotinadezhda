"use strict";
const B = require("../packages/billing/index.js");
const stripe = require("../packages/billing/stripe.js");
const telegram = require("../packages/billing/telegram.js");
function send(res, status, data) {
  res.statusCode = status;
  res.setHeader("Content-Type","application/json; charset=utf-8");
  res.setHeader("Cache-Control","no-store");
  res.end(JSON.stringify(data));
}
async function raw(req) {
  const cap = 1024*1024;
  if (Buffer.isBuffer(req.body) && req.body.length <= cap) return req.body;
  if (req.body != null) throw B.fault("raw_body_required",400);
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += Buffer.byteLength(chunk);
    if (size > cap) throw B.fault("body_too_large",413);
    chunks.push(Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}
async function handle(req,res,fn,q) {
  try {
    if (req.method !== "POST") return send(res,405,{ok:false,error:"post_only"});
    if (fn === "telegram_webhook") return send(res,200,await telegram.webhook(await raw(req),q.get("bot"),req.headers["x-telegram-bot-api-secret-token"]));
    if (fn === "stripe_webhook") {
      if (!B.enabled()) throw B.fault("billing_disabled",404);
      return send(res,200,await stripe.webhook(await raw(req),req.headers["stripe-signature"]));
    }
    const ctx = await B.account(req);
    let b;
    try { b = JSON.parse((await raw(req)).toString("utf8")); }
    catch (e) { throw e.billing ? e : B.fault("invalid_json",400); }
    if (!b || typeof b.action !== "string") throw B.fault("invalid_action",400);
    if (b.action.startsWith("telegram.")) return send(res,200,await telegram.inbox(ctx,b));
    if (!B.enabled()) return send(res,200,{ok:true,enabled:false});
    if (b.action === "billing.usage") {
      const report = await B.rpc("usage",{p_tenant:ctx.tenantId,p_user:ctx.admin ? null : ctx.userId});
      const sub = ctx.admin ? await stripe.membership(ctx.tenantId) : null;
      return send(res,200,{ok:true,enabled:true,admin:ctx.admin,checkout:ctx.admin && stripe.ready(),
        portal:!!sub,limits:B.limits()[report.plan],report});
    }
    return send(res,200,await stripe.session(ctx,b));
  } catch (e) { return send(res,e?.billing ? e.status : 503,B.errorBody(e)); }
}
module.exports = {handle};
