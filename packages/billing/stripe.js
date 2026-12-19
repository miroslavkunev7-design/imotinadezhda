"use strict";
const crypto = require("node:crypto");
const { UUID, rest, rpc, ids, fault, limits } = require("./index.js");

function config() {
  const { STRIPE_SECRET_KEY:key, STRIPE_WEBHOOK_SECRET:secret, TED_BILLING_RETURN_URL:back,
    STRIPE_PRICE_PRO:pro, STRIPE_PRICE_TEAM:team } = process.env;
  // This release accepts test keys/events only.
  if (!/^sk_test_[A-Za-z0-9]+$/.test(key || "") || !secret?.startsWith("whsec_") ||
      ![pro,team].every(p => /^price_[a-zA-Z0-9]+$/.test(p || "")) || pro === team ||
      !/^https:\/\/[^/@?#\s]+(?:\/[^\s]*)?$/.test(back || "")) throw fault("stripe_test_config");
  return {key,secret,back,prices:{pro,team}};
}
function ready() { try { config(); return true; } catch { return false; } }

async function stripe(path, fields, idempotency) {
  const headers = {Authorization:"Bearer " + config().key};
  if (fields) headers["Content-Type"] = "application/x-www-form-urlencoded";
  if (idempotency) headers["Idempotency-Key"] = idempotency;
  try {
    const res = await fetch("https://api.stripe.com/v1/" + path, {
      method:fields ? "POST" : "GET", headers, redirect:"error", signal:AbortSignal.timeout(8000),
      body:fields ? new URLSearchParams(fields).toString() : undefined
    });
    if (!res.ok) throw Error();
    const out = await res.json();
    if (out.livemode === true) throw Error();
    return out;
  } catch { throw fault("stripe_unavailable",502); }
}
async function membership(tenant) {
  const rows = await rest("tenant_subscriptions?select=customer_id,plan,subscription_id&tenant_id=eq." + tenant);
  return rows[0];
}
function checkCustomer(id) {
  if (!/^cus_[a-zA-Z0-9]+$/.test(id || "")) throw fault("invalid_customer",400);
}
async function current(customer) {
  checkCustomer(customer);
  const list = await stripe("subscriptions?status=all&limit=100&customer=" + customer);
  if (!Array.isArray(list.data) || list.has_more) throw fault("stripe_snapshot_incomplete");
  const prices = config().prices;
  const rows = list.data.map(s => {
    if (s.customer !== customer || s.livemode !== false || !/^sub_[A-Za-z0-9]+$/.test(s.id)) throw fault("stripe_invalid_subscription");
    const items = s.items?.data || [];
    const plan = items.length === 1 && !s.items?.has_more &&
      Object.keys(prices).find(k => prices[k] === items[0].price?.id);
    const live = ["active","trialing"].includes(s.status);
    return {id:s.id, status:s.status, plan: live && plan || "free", live};
  });
  const active = rows.filter(r => r.live);
  if (active.length > 1) throw fault("stripe_multiple_subscriptions");
  return active[0] || rows.find(r => !["canceled","incomplete_expired"].includes(r.status)) ||
    {id:null, status:"canceled", plan:"free"};
}
async function session(ctx, body) {
  const {p_tenant} = ids(ctx);
  if (!ctx.admin) throw fault("billing_admin_required",403);
  if (body.confirmed !== true || !UUID.test(body.requestId)) throw fault("approval_required",409);
  const portal = body.action === "billing.portal";
  if (!portal && (body.action !== "billing.checkout" || !["pro","team"].includes(body.plan))) throw fault("invalid_plan",400);
  const {prices,back} = config();
  limits();
  let sub = await membership(p_tenant);
  if (!sub && !portal) {
    const created = await stripe("customers",{"metadata[tenant_id]":p_tenant},"ted-customer-" + p_tenant);
    checkCustomer(created.id);
    await rest("tenant_subscriptions?on_conflict=tenant_id","POST",
      {tenant_id:p_tenant,customer_id:created.id},"resolution=ignore-duplicates,return=representation");
    sub = await membership(p_tenant);
  }
  if (!sub) throw fault("customer_missing",409);
  const customer = sub.customer_id;
  checkCustomer(customer);
  const key = "ted-" + body.action + "-" + p_tenant + "-" + body.requestId;
  if (!portal && (await current(customer)).id) throw fault("use_customer_portal",409);
  const r = portal
    ? await stripe("billing_portal/sessions",{customer,return_url:back},key)
    : await stripe("checkout/sessions",{
        customer,mode:"subscription","line_items[0][price]":prices[body.plan],"line_items[0][quantity]":"1",
        client_reference_id:p_tenant,success_url:back,cancel_url:back
      },key);
  if (!/^https:\/\/(?:checkout|billing)\.stripe\.com\//.test(r.url)) throw fault("invalid_session");
  return {ok:true,url:r.url};
}
function verify(raw, header, now = Date.now()) {
  const {secret} = config();
  const parts = String(header || "").split(",").map(x => x.trim());
  const ts = parts.find(p => /^t=\d+$/.test(p))?.slice(2);
  if (!Buffer.isBuffer(raw) || !ts || Math.abs(Math.floor(now/1000)-Number(ts)) > 300)
    throw fault("invalid_signature",400);
  const mac = crypto.createHmac("sha256",secret).update(ts+".").update(raw).digest();
  if (!parts.some(p => /^v1=[a-f0-9]{64}$/i.test(p) &&
      crypto.timingSafeEqual(mac, Buffer.from(p.slice(3),"hex")))) throw fault("invalid_signature",400);
  let e;
  try { e = JSON.parse(raw.toString("utf8")); } catch { throw fault("invalid_event",400); }
  if (e?.livemode !== false || !/^evt_[a-zA-Z0-9]+$/.test(e?.id || "")) throw fault("invalid_event",400);
  return e;
}
async function webhook(raw,header) {
  const event = verify(raw,header);
  if (!["customer.subscription.created","customer.subscription.updated","customer.subscription.deleted",
    "customer.subscription.paused","customer.subscription.resumed","checkout.session.completed",
    "invoice.paid","invoice.payment_failed"].includes(event.type)) return {ok:true,result:"ignored"};
  const customer = event.data?.object?.customer;
  checkCustomer(customer);
  const rows = await rest("tenant_subscriptions?select=revision&customer_id=eq." + customer);
  if (!rows.length) return {ok:true,result:"unrelated"};
  // Redeliveries do not depend on the provider being reachable. The RPC
  // also verifies receipt uniqueness under the subscription row lock.
  const seen = await rest("billing_receipts?select=event_id&event_id=eq." + event.id);
  if (seen.length) return {ok:true,result:"duplicate"};
  const sub = await current(customer);
  const result = await rpc("apply_plan",{p_customer:customer,p_revision:rows[0].revision,p_event:event.id,
    p_subscription:sub.id,p_status:sub.status,p_plan:sub.plan});
  if (!["applied","duplicate"].includes(result)) throw fault("retry_webhook");
  return {ok:true,result};
}
module.exports = { ready,session,webhook,verify,membership };
