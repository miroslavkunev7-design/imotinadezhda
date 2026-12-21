"use strict";
const assert=require("node:assert/strict"),test=require("node:test");
const vm=require("node:vm"),fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto");
const code=fs.readFileSync(path.resolve(__dirname,"../api/_dot-agenda.js"),"utf8");
async function run(kind,{dry=false,modify=false,profile,rule,fail=false,credential=true,claimed=true,method="POST"}={}){
  const job={kind,owner:crypto.randomUUID(),id:crypto.randomUUID(),rules:"Rules",prompt:"Task",invitation:kind==="evening"?"Test":null,
    state:{cycle:1},clients:[],properties:[],profile,dry};
  job.expected=crypto.createHash("sha256").update([kind,job.rules,job.prompt,job.invitation||""].join("\n")).digest("hex");
  if(modify)job.prompt+="!";
  const trace=[],ticket=crypto.randomUUID(),unit={};
  let saved=null;
  vm.runInNewContext(code,{module:unit,Buffer,AbortSignal,require(name){
    if(name==="node:crypto")return crypto;
    if(name==="./_supabase-env.js")return {serviceRole:()=>"stub",url:()=>"https://test.invalid"};
    if(name==="./_tenant-auth.js")return {DEFAULT_TENANT_ID:"tenant"};
    if(name==="./_ted-learning.js")return {list:async ctx=>{
      assert.equal(ctx.userId,job.owner);trace.push("rules");
      return rule?[{kind:"rule",text:rule}]:[];
    }};
    if(!name.startsWith("./_agenda-"))throw Error("unexpected import");
    return async input=>{
      trace.push(name);
      assert.equal(input.job.owner,job.owner);
      if(fail)throw Error("private error");
      return {text:"Safe",state:job.state,status:"partial",notify:true};
    }
  },fetch:async(url,params)=>{
    const data=JSON.parse(params.body),name=url.split("/").pop();
    assert.equal(params.headers.apikey,"stub");
    assert.equal(data.p_ticket,ticket);
    trace.push(name);
    if(name==="nd_agenda_claim")return {ok:true,json:async()=>claimed?job:null};
    if(name!=="nd_agenda_finish")throw Error("other access");
    saved=data;
    return {ok:true,json:async()=>true};
  }});
  const res={setHeader(){},end(){}};
  await unit.exports({method,headers:{authorization:credential?"Bearer "+ticket:"bad"},body:{kind:"messenger",owner:"other"}},res);
  return {status:res.statusCode,saved,trace};
}
test("Each adapter reads current instructions before work and a test never delivers a push",async()=>{
  for(const [kind,f] of Object.entries({messenger:"messenger",matches:"match",campaign:"media",audit:"media",owners:"search",shops:"search"})){
    const {status,saved,trace}=await run(kind,{dry:true});
    assert.equal(status,204);
    assert.deepEqual(trace,["nd_agenda_claim","rules","./_agenda-"+f+".js","nd_agenda_finish"]);
    assert.equal(saved.p_status,"partial");
    assert.equal(saved.p_notify,false);
  }
});
test("A conversational invitation does not contact a model or another user",async()=>{
  const {saved,trace}=await run("evening");
  assert.deepEqual(trace,["nd_agenda_claim","rules","nd_agenda_finish"]);
  assert.equal(saved.p_status,"done");
  assert.equal(saved.p_text,"Test");
  assert.equal(saved.p_notify,true);
});
test("New instructions and changed policy prevent execution",async()=>{
  for(const x of [{modify:true},{profile:{note:"new rule"}},{rule:"new rule"}]){
    const {saved,trace}=await run("owners",x);
    assert.equal(saved.p_status,"blocked");
    assert.ok(!trace.some(s=>s.includes("./_agenda-")));
  }
});
test("Refuse replay, invalid ticket and GET. Do not lose progress or return errors in reports",async()=>{
  assert.equal((await run("matches",{method:"GET"})).status,405);
  assert.equal((await run("matches",{credential:false})).status,401);
  assert.equal((await run("matches",{claimed:false})).status,404);
  const {saved}=await run("matches",{fail:true});
  assert.equal(saved.p_status,"failed");
  assert.equal(saved.p_state.cycle,1);
  assert.ok(!saved.p_text.includes("private error"));
});
