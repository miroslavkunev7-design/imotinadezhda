"use strict";
const scope = new (require("node:async_hooks").AsyncLocalStorage)();
function scoped(ctx, fn) { return scope.run(ctx,fn); }
function context() { return scope.getStore(); }

const KINDS = ["llm", "cloud", "voice", "video"];
const PLANS = ["free", "pro", "team"];
const UUID = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;
function fault(code, status = 503) {
  return Object.assign(new Error(code), { billing: true, code, status });
}
function enabled() {
  const mode = process.env.TED_BILLING;
  if (!mode || mode === "off") return false;
  if (mode !== "enforce") throw fault("billing_config");
  return true;
}
function limits() {
  let obj;
  try { obj = JSON.parse(process.env.TED_QUOTAS_JSON); }
  catch { throw fault("billing_config"); }
  for (const tier of PLANS) for (const kind of KINDS) {
    const pair = obj?.[tier]?.[kind];
    if (!Array.isArray(pair) || pair.length !== 2 ||
      !pair.every(n => Number.isSafeInteger(n) && n >= 0) || pair[1] < pair[0]) throw fault("billing_config");
  }
  return obj;
}
function unitCost(kind, units) {
  const raw = process.env["TED_COST_USD_" + kind.toUpperCase()];
  if (!raw?.trim()) return null;
  const cost = Number(raw) * units;
  if (!Number.isFinite(cost) || cost < 0) throw fault("billing_config");
  return cost;
}
async function rest(path, method = "GET", data, prefer = "return=representation") {
  const url = (process.env.SUPABASE_URL || process.env.ND_SUPABASE_URL || "").replace(/\/+$/, "");
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY;
  if (!key || !/^https:\/\/[^/?#@]+$/.test(url)) throw fault("billing_config");
  try {
    const res = await fetch(url + "/rest/v1/" + path, {
      method, redirect: "error", signal: AbortSignal.timeout(7000),
      headers: { apikey:key, Authorization:"Bearer " + key, "Content-Type":"application/json", Prefer:prefer },
      body: data === undefined ? undefined : JSON.stringify(data)
    });
    if (!res.ok) throw Error();
    return await res.json();
  } catch { throw fault("billing_storage_unavailable"); }
}
function rpc(name, data) { return rest("rpc/ted_" + name, "POST", data); }
function ids(ctx) {
  const p_tenant = ctx?.tenantId || ctx?.tenant_id;
  const p_user = ctx?.userId || ctx?.user_id || ctx?.user?.id || ctx?.uid;
  if (!UUID.test(p_tenant) || !UUID.test(p_user)) throw fault("billing_identity_required",403);
  return { p_tenant, p_user };
}
async function account(req) {
  const auth = require("../../api/_tenant-auth.js");
  const ctx = await auth.resolve(auth.bearer(req)).catch(() => null);
  if (!ctx) throw fault("unauthorized",401);
  const {p_user,p_tenant} = ids(ctx);
  const rows = await rest("tenant_members?select=role&tenant_id=eq." + p_tenant + "&user_id=eq." + p_user);
  if (rows.length !== 1) throw fault("membership_required",403);
  // A tenant role alone is insufficient on legacy CRM deployments.
  const allowed = (process.env.TED_BILLING_ADMINS || "").split(",").map(s => s.trim());
  const admin = ["admin","owner"].includes(rows[0].role) && allowed.includes(p_tenant + "/" + p_user);
  return {tenantId:p_tenant, userId:p_user, admin};
}
async function reserve(ctx, kind, units = 1) {
  if (!enabled()) return null;
  if (!KINDS.includes(kind) || !Number.isSafeInteger(units) || units < 1) throw fault("invalid_meter",400);
  const row = await rpc("reserve", {...ids(ctx),p_kind:kind,p_units:units,p_limits:limits(),
    p_cost:kind === "llm" ? null : unitCost(kind,units)});
  if (row?.error === "quota_exceeded") throw fault("quota_exceeded",429);
  if (row?.ok !== true || !UUID.test(row.id)) throw fault("billing_storage_unavailable");
  return row;
}
function errorBody(e) {
  return {ok:false, error:e?.billing ? e.code : "billing_unavailable", quota:e?.status === 429};
}
async function before(req,res,kind,units) {
  try {
    if (!enabled()) return true;
    const ctx = await account(req);
    const hold = await reserve(ctx,kind,units);
    if (hold.soft) res.setHeader("X-Ted-Quota-Warning",kind);
    return ctx;
  } catch (e) {
    res.statusCode = e.billing ? e.status : 503;
    res.setHeader("Content-Type","application/json");
    res.setHeader("Cache-Control","no-store");
    res.end(JSON.stringify(errorBody(e)));
    return false;
  }
}
async function llm(ctx, model, input, maxOutput, provider, taskClass) {
  if (!enabled()) return null;
  // Conservative UTF-8 envelope, including tools and attachments, plus a bounded completion.
  const estimate = Buffer.byteLength(JSON.stringify(input)) + 256;
  const hold = await reserve(ctx, "llm", estimate + maxOutput);
  const start = Date.now();
  return async (reply, reason) => {
    const usage = reply?.usageMetadata || reply?.usage || {};
    const prompt = usage.prompt_tokens ?? usage.input_tokens ?? usage.promptTokenCount ?? estimate;
    const count = usage.total_tokens ?? usage.totalTokenCount;
    const completion = count != null ? Math.max(0,count-prompt) :
      (usage.completion_tokens ?? usage.output_tokens ?? usage.candidatesTokenCount ?? maxOutput);
    const valid = [prompt,completion].every(n => Number.isSafeInteger(n) && n >= 0);
    if (!valid) throw fault("invalid_provider_usage");
    const billedModel = reply?.model || model;
    const settled = await rpc("settle",{...ids(ctx),p_id:hold.id,p_in:prompt,p_out:completion,
      p_cost:require("../ai/pricing.js").costUsd(billedModel,prompt,completion),
      p_provider:provider || null,p_model:billedModel,p_latency:Date.now()-start,
      p_class:taskClass || null,p_reason:reason || null});
    if (settled !== true) throw fault("billing_settlement_failed");
    return {ok:true,via:"billing",soft:hold.soft};
  };
}
module.exports = { scoped, context, KINDS, PLANS, UUID, enabled, limits, fault, rest, rpc, ids, account, reserve, before, llm, errorBody };
