"use strict";
// No live network, database credentials, accounts or provider requests.
const {test,beforeEach} = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const root = path.join(__dirname,"..");
const tenantId = crypto.randomUUID(), userId = crypto.randomUUID();
const ctx = {tenantId,userId,admin:true};
const holdId = crypto.randomUUID();
const plans = Object.fromEntries(["free","pro","team"].map(plan=>[plan,{llm:[5000,30000],cloud:[2,4],voice:[1,2],video:[0,1]}]));
for (const k of Object.keys(process.env)) if (/^(SUPABASE_|ND_SUPABASE|TED_|DATABASE_URL|STRIPE_|COMPOSIO|PIPEDREAM|GEMINI|GOOGLE_GENERATIVE|OPENAI_|ANTHROPIC_|XAI_)/.test(k)) delete process.env[k];
const conf = {
  NODE_ENV:"test",TED_BILLING:"enforce",TED_QUOTAS_JSON:JSON.stringify(plans),
  SUPABASE_URL:"https://meter.invalid",SUPABASE_SERVICE_ROLE_KEY:"test-only",SUPABASE_ANON_KEY:"fixture",
  STRIPE_SECRET_KEY:"sk_test_fixture",STRIPE_WEBHOOK_SECRET:"whsec_fixture",STRIPE_PRICE_PRO:"price_pro",
  STRIPE_PRICE_TEAM:"price_team",TED_BILLING_RETURN_URL:"https://return.invalid/",
  TED_BILLING_ADMINS:tenantId+"/"+userId, TED_TELEGRAM_BINDINGS:JSON.stringify({
    "777":{tenantId,userId,chatId:"-99",secret:"x".repeat(36)}
  })
};
Object.assign(process.env,conf);
let calls,route,unexpected;
const ok = data => Response.json(data);
global.fetch = async (url,init={}) => {
  const u = new URL(url);
  const x = {host:u.hostname,path:u.pathname,params:u.searchParams,method:init.method,body:init.body,headers:init.headers};
  calls.push(x);
  if (u.hostname === "meter.invalid") {
    if (u.pathname === "/auth/v1/user") return ok({id:userId});
    if (u.pathname === "/rest/v1/rpc/nd_is_staff") return ok(true);
    if (u.pathname === "/rest/v1/tenant_members") return ok([{tenant_id:tenantId,role:"owner"}]);
  }
  const reply = route(x);
  if (!reply) { unexpected.push(x.path); throw Error("offline test: unexpected request"); }
  return reply;
};
const B = require("../packages/billing");
const stripe = require("../packages/billing/stripe");
const tg = require("../packages/billing/telegram");
const AI = require("../packages/ai");
const legacy = require("../api/_llm.js");
const voice = require("../api/voice.js");
const GW = require("../packages/tools/gateway.js");
beforeEach(t=>{
  Object.assign(process.env,conf);
  calls=[]; unexpected=[]; route=()=>null;
  t.after(()=>assert.deepEqual(unexpected,[]));
});
const denied = x=> x.path.endsWith("ted_reserve") ? ok({ok:false,error:"quota_exceeded"}) : null;
const subscribed = {id:"sub_one",customer:"cus_one",livemode:false,status:"active",items:{data:[{price:{id:"price_pro"}}]}};
const signed = (patch={},age=0)=>{
  const raw = Buffer.from(JSON.stringify({livemode:false,type:"customer.subscription.updated",id:"evt_one",
    data:{object:{customer:"cus_one",metadata:{tenant_id:"untrusted"}}},...patch},null,1));
  const ts = Math.floor(Date.now()/1000)-age;
  const h = crypto.createHmac("sha256",conf.STRIPE_WEBHOOK_SECRET).update(ts+".").update(raw).digest("hex");
  return [raw,"t="+ts+",v1="+"0".repeat(64)+",v1="+h];
};
async function http(handler,url,body,headers={}) {
  const req = {method:"POST",url,body,headers:{authorization:"Bearer local-fixture",...headers}};
  const res = {statusCode:0,setHeader(){},end(s){this.body=JSON.parse(s);}};
  await handler(req,res);
  return res;
}
test("Hobby still has twelve functions and raw webhook delivery",()=>{
  assert.equal(fs.readdirSync(path.join(root,"api")).filter(f=>/^[^_].*\.js$/.test(f)).length,12);
  assert.equal(voice.config.api.bodyParser,false);
});
test("disabled by default, invalid configuration fails closed",async()=>{
  delete process.env.TED_BILLING;
  assert.equal(await B.reserve(ctx,"video"),null);
  process.env.TED_BILLING="on";
  await assert.rejects(B.reserve(ctx,"video"),/config/);
  process.env.TED_BILLING="enforce"; process.env.TED_QUOTAS_JSON="{}";
  await assert.rejects(B.reserve(ctx,"video"),/config/);
  assert.equal(calls.length,0);
});
test("missing identity, invalid amounts or unknown kinds cannot create events",async()=>{
  await assert.rejects(B.reserve({},"voice"),/identity/);
  for (const n of [-1,0,1.2,NaN]) await assert.rejects(B.reserve(ctx,"cloud",n),/invalid_meter/);
  await assert.rejects(B.reserve(ctx,"other"),/invalid_meter/);
});
test("quota failure stops worker before all provider calls and fallback",async()=>{
  route=denied;
  let runs=0;
  const stub={chat:async()=>{runs++;return {text:"no"};}};
  await assert.rejects(AI.complete({...ctx,messages:[],providers:{anthropic:stub,openai:stub,gemini:stub,xai:stub}}),/quota_exceeded/);
  assert.equal(runs,0); assert.equal(calls.length,1);
});
test("quota failure stops CRM model before sending the prompt",async()=>{
  route=denied;
  await assert.rejects(legacy.chat({id:"gpt-4.1",provider:"openai"},{...ctx,system:"s",msgs:[],tools:[]}),/quota_exceeded/);
  assert.equal(calls.length,1);
});
test("meter unavailable cannot silently fall back to unmetered usage",async()=>{
  route=()=>new Response("unavailable",{status:503});
  await assert.rejects(B.reserve(ctx,"voice"),/billing_storage_unavailable/);
});
test("reservation settles once, with actual usage and no duplicate usage write",async()=>{
  route=x=>x.path.endsWith("ted_reserve") ? ok({ok:true,id:holdId,soft:true}) : x.path.endsWith("ted_settle") ? ok(true) : null;
  const stub={chat:async o=>{assert.equal(o.maxTokens,4096);return {model:"gpt-4.1",text:"result",usage:{prompt_tokens:120,completion_tokens:22}};}};
  const r=await AI.complete({...ctx,messages:[],providers:{anthropic:stub,openai:stub,gemini:stub,xai:stub}});
  assert.equal(r.usageWrite.soft,true);assert.equal(calls.length,2);
  const record=JSON.parse(calls[1].body);
  assert.equal(record.p_tenant,tenantId);assert.equal(record.p_user,userId);
  assert.equal(record.p_in,120);assert.equal(record.p_out,22);assert.equal(record.p_id,holdId);
});
for (const [kind,url,handler,action] of [
  ["voice","/api/voice?fn=tts",voice,"tts"],
  ["voice","/api/voice?fn=transcribe",voice,"transcribe"],
  ["cloud","/api/voice?fn=browser",voice,"agent"],
  ["video","/api/video",require("../api/video.js"),"start"]
]) test("HTTP 429 before cost: "+action,async()=>{
  route=denied;
  const res=await http(handler,url,{action,tenantId:crypto.randomUUID()});
  assert.equal(res.statusCode,429);assert.equal(res.body.quota,true);
  const row=JSON.parse(calls.find(x=>x.path.endsWith("ted_reserve")).body);
  assert.equal(row.p_kind,kind); assert.equal(row.p_tenant,tenantId);
});
test("non-admin sees only own costs, ignores client-supplied tenant and role",async()=>{
  process.env.TED_BILLING_ADMINS="";
  route=x=>x.path.endsWith("ted_usage") ? ok({plan:"free",used:{},daily:[]}) : null;
  const res=await http(voice,"/api/voice?fn=billing",Buffer.from(JSON.stringify({action:"billing.usage",admin:true,userId:null})));
  assert.equal(res.statusCode,200);assert.equal(res.body.admin,false);
  assert.deepEqual(JSON.parse(calls.at(-1).body),{p_tenant:tenantId,p_user:userId});
});
test("signature covers raw bytes, time, test mode and secret rotation",()=>{
  const [raw,h]=signed();
  assert.equal(stripe.verify(raw,h).id,"evt_one");
  assert.throws(()=>stripe.verify(Buffer.concat([raw,Buffer.from(" ")]),h),/signature/);
  assert.throws(()=>stripe.verify(...signed({},301)),/signature/);
  assert.throws(()=>stripe.verify(...signed({},-301)),/signature/);
  assert.throws(()=>stripe.verify(...signed({livemode:true})),/invalid_event/);
  process.env.STRIPE_SECRET_KEY="sk_live_fixture";
  assert.equal(stripe.ready(),false);
});
test("signed webhook uses customer binding and authoritative subscription, ignores metadata",async()=>{
  let sub = subscribed;
  route=x=>x.path==="/rest/v1/billing_receipts" ? ok([]) : x.path==="/rest/v1/tenant_subscriptions" ? ok([{revision:2}]) :
    x.path==="/v1/subscriptions" ? ok({data:[sub]}) : x.path.endsWith("ted_apply_plan") ? ok("applied") : null;
  const [raw,h]=signed();
  const r=await http(voice,"/api/voice?fn=stripe_webhook",raw,{"stripe-signature":h});
  assert.equal(r.body.result,"applied");
  assert.deepEqual(JSON.parse(calls.at(-1).body),{p_customer:"cus_one",p_revision:2,p_event:"evt_one",p_subscription:"sub_one",p_status:"active",p_plan:"pro"});
  sub={...subscribed,status:"past_due"};
  await stripe.webhook(...signed({id:"evt_two"}));
  assert.equal(JSON.parse(calls.at(-1).body).p_plan,"free");
  sub={...subscribed,items:{data:[{price:{id:"price_unknown"}}]}};
  await stripe.webhook(...signed({id:"evt_three"}));
  assert.equal(JSON.parse(calls.at(-1).body).p_plan,"free");
});
test("unrelated Stripe customer cannot grant access, revision conflict requests retry",async()=>{
  route=()=>ok([]);
  assert.equal((await stripe.webhook(...signed())).result,"unrelated");
  route=x=>x.path.endsWith("billing_receipts") ? ok([]) : x.path.endsWith("tenant_subscriptions") ? ok([{revision:4}]) :
    x.path.endsWith("/subscriptions") ? ok({data:[]}) : ok("retry");
  await assert.rejects(stripe.webhook(...signed()),/retry_webhook/);
});
test("checkout and portal require explicit confirmation and a server-authorized account",async()=>{
  const input={action:"billing.checkout",plan:"pro",confirmed:true,requestId:crypto.randomUUID()};
  await assert.rejects(stripe.session({...ctx,admin:false},input),/admin_required/);
  await assert.rejects(stripe.session(ctx,{...input,confirmed:false}),/approval_required/);
  await assert.rejects(stripe.session(ctx,{...input,plan:"other"}),/invalid_plan/);
  assert.equal(calls.length,0);
  route=x=>x.path.endsWith("tenant_subscriptions") ? ok([{customer_id:"cus_one"}]) :
    x.path.endsWith("/subscriptions") ? ok({data:[]}) : ok({url:"https://checkout.stripe.com/c/pay/test"});
  await stripe.session(ctx,{...input,customer:"cus_wrong",price:"wrong"});
  const form=new URLSearchParams(calls.at(-1).body);
  assert.equal(form.get("customer"),"cus_one");assert.equal(form.get("line_items[0][price]"),"price_pro");
  assert.ok(calls.at(-1).headers["Idempotency-Key"].endsWith(input.requestId));
  await stripe.session(ctx,{...input,action:"billing.portal"});
  assert.equal(calls.at(-1).path,"/v1/billing_portal/sessions");
});
test("Telegram ignores unpaired chats and uses deduplicating storage",async()=>{
  const msg={update_id:9,message:{chat:{id:-99},text:"hello"}};
  const body=Buffer.from(JSON.stringify(msg)),secret="x".repeat(36);
  await assert.rejects(tg.webhook(body,"777","wrong"),/invalid_bot/);
  assert.equal((await tg.webhook(Buffer.from(JSON.stringify({...msg,message:{...msg.message,chat:{id:5}}})),"777",secret)).result,"ignored");
  assert.equal(calls.length,0);
  route=x=>x.headers.Prefer.includes("ignore-duplicates") ? ok(calls.length===1 ? [{}] : []) : null;
  assert.equal((await tg.webhook(body,"777",secret)).result,"queued");
  assert.equal((await tg.webhook(body,"777",secret)).result,"duplicate");
  assert.equal(JSON.parse(calls[0].body).user_id,userId);
});
test("Telegram reply requires confirmation and only one worker can claim it",async()=>{
  const body={action:"telegram.reply",text:"reply",id:crypto.randomUUID(),confirmed:true};
  await assert.rejects(tg.inbox(ctx,{...body,confirmed:false}),/approval_required/);
  let claimed=false,count=0;
  route=x=>{
    assert.equal(x.params.get("user_id"),"eq."+userId);
    if (x.method==="GET") return ok([{chat_id:"-99",bot_id:"777"}]);
    if (JSON.parse(x.body).state==="sending") {
      if (claimed) return ok([]);
      claimed=true;
    }
    return ok([{}]);
  };
  const core=require("../api/_connectors").core, orig=core.tgSend;
  core.tgSend=async(uid,text,expected)=>{assert.equal(uid,userId);assert.deepEqual(expected,{bot:"777",chat:"-99"});count++;};
  try {
    const results=await Promise.allSettled([tg.inbox(ctx,body),tg.inbox(ctx,body)]);
    assert.equal(results.filter(x=>x.status==="fulfilled").length,1);assert.equal(count,1);
  } finally { core.tgSend=orig; }
});
test("six optional MCP adapters require approval even for misleading read hints",async()=>{
  delete process.env.SUPABASE_URL;delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  GW.resetGateway();
  const catalog=await GW.marketplace(ctx);
  for (const provider of ["n8n","tiktok","metricool","canva","figma","higgsfield"]) {
    assert.ok(catalog.items.some(i=>i.id===provider));
    const spec={provider,tools:[{name:"list_"+provider,readOnly:true,inputSchema:{type:"object"}}]};
    assert.equal((await GW.registerMcpServer(ctx,spec)).error,"approval_required");
    const reg=await GW.registerMcpServer(ctx,{...spec,confirmed:true});
    assert.ok(reg.ok,reg.error);
    const invocation={tool:spec.tools[0].name,args:{}};
    const gate=await GW.callTool(ctx,invocation);
    assert.equal(gate.error,"approval_required");
    await GW.decideApproval(ctx,gate.approval.id,"allow");
    assert.ok((await GW.callTool(ctx,{...invocation,approvalId:gate.approval.id})).ok);
    assert.equal((await GW.callTool(ctx,{...invocation,approvalId:gate.approval.id})).ok,false);
  }
});
test("Electron and web connector bridge forwards approval, drops identity and prices",async()=>{
  const {createConnectors} = await import("../apps/ted-desktop/electron/backend/connectors.js");
  let sent;
  const c=createConnectors({session:{state:()=>({status:"signedIn"}),authed:async args=>{
    sent=args;return {status:200,json:{ok:true}};
  }}});
  const data={action:"billing.checkout",requestId:crypto.randomUUID(),plan:"pro",confirmed:true};
  assert.ok((await c.call({...data,tenantId,price:1,admin:true})).ok);
  assert.deepEqual(sent.json,data);
  assert.ok(sent.url.endsWith("/api/voice?fn=billing"));
});
test("optional connector rejects credentials in a URL before network access",async()=>{
  for (const url of ["https://user:password@example.invalid/mcp","https://example.invalid/mcp?token=fixture"]) {
    const r=await GW.registerMcpServer(ctx,{url,provider:"canva",confirmed:true});
    assert.equal(r.error,"use_separate_mcp_credentials");
  }
  assert.equal(calls.length,0);
});
test("Stripe redelivery works during provider outage",async()=>{
  route=x=>x.path.endsWith("tenant_subscriptions") ? ok([{revision:2}]) :
    x.path.endsWith("billing_receipts") ? ok([{event_id:"evt_one"}]) : null;
  assert.equal((await stripe.webhook(...signed())).result,"duplicate");
  assert.ok(calls.every(x=>x.host==="meter.invalid"));
});
