"use strict";
// Only disposable GitHub-hosted CI. Never use a connection string or an existing DB.
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const {spawnSync,execFile} = require("node:child_process");
const {promisify} = require("node:util");
const fs = require("node:fs");
const path = require("node:path");
if (process.env.GITHUB_ACTIONS !== "true" || process.env.RUNNER_ENVIRONMENT !== "github-hosted")
  throw Error("Run only on a disposable GitHub-hosted CI runner");
const db = "ted15_" + crypto.randomBytes(10).toString("hex");
const env = {PATH:"/usr/bin:/bin",LC_ALL:"C"};
const base = ["-u","postgres","psql","-X","-h","/var/run/postgresql","-qAt","-v","ON_ERROR_STOP=1","-d"];
function run(input,target=db) {
  const r=spawnSync("sudo",[...base,target],{env,input,encoding:"utf8"});
  assert.equal(r.status,0,r.stderr || r.error?.message);
  return r.stdout.trim();
}
const a=crypto.randomUUID(), b=crypto.randomUUID(), u=crypto.randomUUID(), v=crypto.randomUUID();
const limits=JSON.stringify({free:{video:[1,1],llm:[100,1000],cloud:[1,1]},pro:{video:[1,2],llm:[100,1000]}});
const reserve=(tenant,user,kind,units)=>"select public.ted_reserve('"+tenant+"','"+user+"','"+kind+"',"+units+",'"+limits+"',null)";
async function check() {
  run("CREATE DATABASE "+db+";","postgres");
  try {
    run("create schema auth; create table auth.users(id uuid primary key,email text);"+
      "create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;"+
      "create function auth.jwt() returns jsonb language sql stable as $$ select '{}'::jsonb $$;"+
      "create table public.nd_staff(user_id uuid primary key, role text);");
    for (const name of ["0001_ted_dot_multitenant","0003_ted_dot_stage03_usage","0015_ted_dot_stage15_billing","0015_ted_dot_stage15_billing"]) {
      run(fs.readFileSync(path.join(__dirname,"../supabase/migrations/"+name+".sql"),"utf8"));
    }
    run("insert into auth.users(id,email) values ('"+u+"','a@example.test'),('"+v+"','b@example.test');"+
        "insert into tenants(id,name) values ('"+a+"','A'),('"+b+"','B');"+
        "insert into tenant_members(tenant_id,user_id,role) values ('"+a+"','"+u+"','owner'),('"+b+"','"+v+"','owner');"+
        "insert into tenant_subscriptions(tenant_id,customer_id) values ('"+a+"','cus_A');");
    const sql = s => run("set role service_role; "+s+";");
    const race=await Promise.all(Array.from({length:8},async()=>{
      const res=await promisify(execFile)("sudo",[...base,db,"-c","set role service_role; "+reserve(a,u,"video",1)],{env});
      return JSON.parse(res.stdout);
    }));
    assert.equal(race.filter(r=>r.ok && r.soft).length,1);
    assert.equal(race.filter(r=>r.error==="quota_exceeded").length,7);
    assert.equal(JSON.parse(sql(reserve(b,v,"video",1))).ok,true);
    assert.throws(()=>sql(reserve(a,v,"video",1)),/invalid_meter_context/);
    const hold=JSON.parse(sql(reserve(a,u,"llm",900)));
    const settle="select ted_settle('"+a+"','"+u+"','"+hold.id+"',110,17,0.015,'test','test-model',120,'chat',null)";
    assert.equal(sql(settle),"t"); assert.equal(sql(settle),"f");
    const report=JSON.parse(sql("select ted_usage('"+a+"','"+u+"')"));
    assert.equal(report.used.llm,127);assert.equal(report.used.video,1);
    assert.ok(report.daily.every(row=>row.user_id===u));
    assert.equal(report.daily.find(r=>r.kind==="llm").cost_usd,0.015);
    const cloud=sql(reserve(a,u,"cloud",1)+";"+reserve(a,u,"cloud",1)).split("\n").map(x=>JSON.parse(x));
    assert.equal(cloud[0].id,cloud[1].id);
    // Connect the actual webhook handler and quota gate to this disposable
    // PostgreSQL instance. Replace only Stripe and the PostgREST transport.
    const handler = require("../api/_billing-http.js");
    const meter = require("../packages/billing/index.js");
    Object.assign(process.env,{
      TED_BILLING:"enforce", TED_QUOTAS_JSON:JSON.stringify({...JSON.parse(limits),
        ...Object.fromEntries(["free","pro","team"].map(k=>[k,{
          video:[1,k==="free"?1:2],llm:[100,1000],cloud:[1,1],voice:[1,2]
        }]))}),
      SUPABASE_URL:"https://stage15.invalid",SUPABASE_SERVICE_ROLE_KEY:"test",
      STRIPE_SECRET_KEY:"sk_test_fixture",STRIPE_WEBHOOK_SECRET:"whsec_fixture",
      STRIPE_PRICE_PRO:"price_pro",STRIPE_PRICE_TEAM:"price_team",TED_BILLING_RETURN_URL:"https://test.invalid/"
    });
    let upstream=0;
    const value = x => "'" + String(x).replaceAll("'","''") + "'";
    global.fetch=async (url,init)=>{
      const x=new URL(url);
      if (x.hostname==="api.stripe.com" && x.pathname==="/v1/subscriptions" && x.searchParams.get("customer")==="cus_A") {
        upstream++;
        return Response.json({data:[{id:"sub_A",status:"active",customer:"cus_A",livemode:false,
          items:{data:[{price:{id:"price_pro"}}]}}]});
      }
      assert.equal(x.hostname,"stage15.invalid");
      if (x.pathname==="/rest/v1/tenant_subscriptions") {
        assert.equal(x.searchParams.get("customer_id"),"eq.cus_A");
        return Response.json([{revision:Number(sql("select revision from tenant_subscriptions where customer_id='cus_A'"))}]);
      }
      if (x.pathname==="/rest/v1/billing_receipts") {
        assert.equal(x.searchParams.get("event_id"),"eq.evt_A");
        return Response.json(sql("select event_id from billing_receipts where event_id='evt_A'") ? [{event_id:"evt_A"}] : []);
      }
      const p=JSON.parse(init.body);
      if (x.pathname==="/rest/v1/rpc/ted_apply_plan") {
        const args=[p.p_customer,p.p_revision,p.p_event,p.p_subscription,p.p_status,p.p_plan].map(value);
        return Response.json(sql("select ted_apply_plan("+args.join(",")+")"));
      }
      if (x.pathname==="/rest/v1/rpc/ted_reserve") {
        const args=[p.p_tenant,p.p_user,p.p_kind,p.p_units,JSON.stringify(p.p_limits)].map(value);
        return Response.json(JSON.parse(sql("select ted_reserve("+args.join(",")+",null)")));
      }
      throw Error("offline test: unexpected path");
    };
    const ts=Math.floor(Date.now()/1000);
    const raw=Buffer.from(JSON.stringify({type:"customer.subscription.updated",id:"evt_A",livemode:false,
      data:{object:{customer:"cus_A",metadata:{tenant_id:b}}}}));
    const signature="t="+ts+",v1="+crypto.createHmac("sha256","whsec_fixture").update(ts+".").update(raw).digest("hex");
    async function deliver(bytes) {
      const res={setHeader(){},end(s){this.body=JSON.parse(s);}};
      await handler.handle({method:"POST",headers:{"stripe-signature":signature},body:bytes},res,"stripe_webhook");
      return res;
    }
    const actor={tenantId:a,userId:u};
    assert.equal((await deliver(Buffer.concat([raw,Buffer.from(" ")]))).statusCode,400);
    await assert.rejects(meter.reserve(actor,"video"),/quota_exceeded/);
    assert.equal((await deliver(raw)).body.result,"applied");
    assert.equal((await deliver(raw)).body.result,"duplicate");
    assert.equal(upstream,1);
    assert.equal((await meter.reserve(actor,"video")).ok,true);
    await assert.rejects(meter.reserve(actor,"video"),/quota_exceeded/);
    await assert.rejects(meter.reserve({tenantId:b,userId:v},"video"),/quota_exceeded/);
    console.log("Stage 15 signed HTTP fixture -> PostgreSQL -> quota gate passed; no network.");
    const grant="select ted_apply_plan('cus_A',0,'evt_A','sub_A','active','pro')";
    assert.equal(sql(grant),"duplicate");
    assert.equal(sql(grant.replace("evt_A","evt_B")),"retry");
    assert.equal(sql("select ted_apply_plan('cus_A',1,'evt_C','sub_A','canceled','pro')"),"applied");
    assert.equal(JSON.parse(sql("select ted_usage('"+a+"',null)")).plan,"free");
    assert.equal(JSON.parse(sql(reserve(a,u,"video",1))).ok,false);
    for (const role of ["anon","authenticated"]) {
      assert.throws(()=>run("set role "+role+"; "+reserve(a,u,"video",1)),/permission denied/);
      for(const name of ["tenant_subscriptions","tenant_quotas","billing_receipts","telegram_inbox"]) {
        assert.equal(run("select relrowsecurity and relforcerowsecurity from pg_class where oid='public."+name+"'::regclass"),"t");
        assert.throws(()=>run("set role "+role+"; select * from "+name),/permission denied/);
      }
      assert.equal(run("select has_table_privilege('"+role+"','public.usage_events','UPDATE')"),"f");
    }
    console.log("Stage 15 PostgreSQL passed: migration x2, 1/8 reservations, independent tenants, settlement, UTC minute, plan CAS, RLS.");
  } finally { run("DROP DATABASE "+db+";","postgres"); }
}
check().catch(e=>{ console.error(e);process.exitCode=1; });
