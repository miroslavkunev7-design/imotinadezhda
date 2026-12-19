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
    const grant="select ted_apply_plan('cus_A',0,'evt_A','sub_A','active','pro')";
    assert.equal(sql(grant),"applied");
    assert.equal(sql(grant),"duplicate");
    assert.equal(sql(grant.replace("evt_A","evt_B")),"retry");
    assert.equal(JSON.parse(sql(reserve(a,u,"video",1))).ok,true);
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
