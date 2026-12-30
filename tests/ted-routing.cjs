// Run node --test tests/ted-routing.cjs. Execute the actual HTTP handlers, tenant
// resolver and learning module in an isolated VM. No ambient env or real fetch.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");

const user = text => ({ role:"user", text });
const chat = (text,extra={}) => ({ messages:[user(text)], ...extra });
const workflow = "При превод на фактури показвай първо броя страници в черновата.";
const save = "Запази като умение: " + workflow;
const query = "Преведи новите фактури.";
const answer = "Отговор на тестовия адаптер";

function createFixture() {
  const state = {
    env:{ GEMINI_API_KEY:"fake-transcription" }, rows:new Map(), writes:0, auth:0, ticks:0,
    llm:[], history:[], memory:[], proxy:[], ask:[], dispatch:[], runtime:[], unexpected:[]
  };
  const roles = {
    broker:{ id:"person-a", tenant:"firm-a", staff:true },
    colleague:{ id:"person-b", tenant:"firm-a", staff:true },
    elsewhere:{ id:"person-a", tenant:"firm-b", staff:true },
    viewer:{ id:"visitor", tenant:"firm-a", staff:false }
  };
  const base = "https://crm-test.invalid";
  const respond = (json,status=200) => ({ status,ok:status<300,json:async()=>json });
  const fetch = async (url,opt={}) => {
    const {origin,pathname,searchParams} = new URL(url);
    const auth = opt.headers?.Authorization;
    if (origin === base && pathname === "/rest/v1/nd_secrets" && auth === "Bearer fake-server") {
      if (state.unavailable) return respond([],503);
      const key = searchParams.get("key");
      if (opt.method === "GET") {
        assert.match(key,/^like\.tedlearn:v1:[0-9a-f]{64}:\*$/);
        const scope = key.slice(5,-1);
        return respond([...state.rows.values()].filter(r=>r.key.startsWith(scope)));
      }
      if (opt.method === "POST") {
        const row = JSON.parse(opt.body);
        state.rows.set(row.key,row);
        state.writes++;
        return respond([row],201);
      }
      if (opt.method === "DELETE") {
        const row = state.rows.get(key.slice(3));
        if (row) { state.rows.delete(row.key); state.writes++; }
        return respond(row?[row]:[]);
      }
    }
    if (pathname === "/api/tools" && JSON.parse(opt.body).tool === "documents.find") return respond({ok:true,result:{documents:[]}});
    const profile = roles[String(auth).replace(/^Bearer /,"")];
    if (origin === base && opt.headers?.apikey === "fake-anon") {
      if (pathname === "/auth/v1/user") {
        state.auth++;
        return profile ? respond({id:profile.id}) : respond({},401);
      }
      if (profile && pathname === "/rest/v1/tenant_members") {
        assert.equal(searchParams.get("user_id"),"eq."+profile.id);
        return respond([{tenant_id:profile.tenant,role:profile.staff?"member":"viewer"}]);
      }
      if (profile && pathname === "/rest/v1/rpc/nd_is_staff") return respond(profile.staff);
    }
    state.unexpected.push(pathname);
    throw Error("Unexpected request to a disabled service");
  };
  const model = {id:"onyx-7.3",provider:"onyx",name:"Onyx 7.3"};
  const adapters = {
    "./_ted-projects.js":{},
    "node:crypto":require("node:crypto"),
    "../packages/memory/pii.js":require("../packages/memory/pii.js"),
    "../packages/safety/index.js":{rateLimit:{check:()=>({ok:true})}},
    "../packages/ai/index.js":{fencingAppendix:()=>"",compact:messages=>({messages})},
    "./_supabase-env.js":{anon:()=>"fake-anon",url:()=>base,serviceRole:()=>"fake-server"},
    "./_chat-history.js":{chrono:require("../api/_chat-history.js").chrono,append:async(...args)=>state.history.push(args)},
    "./_ted-memory.js":{failedAnswer:require("../api/_ted-memory.js").failedAnswer,load:async()=>({enabled:true}),save:async(...args)=>state.memory.push(args),contextText:()=>""},
    "./_runtime-proxy.js":{
      isAction:action=>action==="runtime_start",
      handlePost:async(req,res,body)=>{
        state.runtime.push(body);res.setHeader("Cache-Control","no-store");res.statusCode=200;res.end(JSON.stringify({ok:true,taskId:"probe"}));
      }
    },
    "./_llm.js":{
      chatPick:()=>state.noModel?null:model,chatCatalog:()=>[model],classifyTask:()=>"chat",
      chat:async(_model,options)=>{state.llm.push(options);return answer;}
    },
    "./_n8n-agent.js":{
      isN8n:name=>name==="n8n",enabled:()=>true,upload:async(_token,f)=>({kind:/^audio\//.test(f&&f.mime)?"audio":"file",name:(f&&f.name)||"file",mime:f&&f.mime,bucket:"nd-files",path:"ted-chat/2026-12/test.webm"}),count:async()=>{},
      proxy:async options=>{state.proxy.push(options);return {ok:true,raw:[{ok:true,output:answer}]};},
      ask:async options=>{state.ask.push(options);return {ok:true,body:{ok:true,text:answer}};}
    },
    "./_ted-daily.js":{
      tick:async()=>{state.ticks++;if(state.tickFails)throw Error("test");return {ok:true,completed:1};},
      dispatch:async(ctx,body)=>{state.dispatch.push({ctx,body});return {ok:true};}
    },
    "./_gem.js":{transcribe:async()=>state.transcript},
    "./_ted-modes.js":{ALL:"",detect:()=>"",prompt:()=>""},
    "./_ted-skills.js":{names:[],SPEC:"",tools:{}}, "./_nc-tools.js":{names:[],SPEC:"",tools:{}},
    "../packages/safety/fence.js":require("../packages/safety/fence.js"),
    "./_chat-export.js":require("../api/_chat-export.js"),
    "./_web.js":{}, "./_owners.js":{}, "./_contract-fields.js":{},
    "./_tts.js":()=>assert.fail("Unexpected TTS"), "./_transcribe.js":()=>assert.fail("Unexpected transcribe"),
    crypto: require("crypto")
  };
  function localRequire(id) {
    if (Object.hasOwn(adapters,id)) return adapters[id];
    if (/^\.\/_(subagents|routines|channels|voice|pages|cards|devices)-http\.js$/.test(id)) return {isAction:()=>false};
    state.unexpected.push(id);
    throw Error("Unstubbed dependency " + id);
  }
  function load(name) {
    const file = path.join(__dirname,"..","api",name);
    const module = {exports:{}};
    vm.runInNewContext(fs.readFileSync(file,"utf8"), {
      module,require:localRequire,fetch,URL,AbortSignal,Buffer,process:{env:state.env},setTimeout,clearTimeout
    },{filename:file});
    return module.exports;
  }
  adapters["./_tenant-auth.js"] = load("_tenant-auth.js");
  adapters["./_ted-learning.js"] = load("_ted-learning.js");
  for(const name of ["_onyx.js","_onyx-prompt.js","_onyx-turn.js","_document-request.js"]) adapters["./"+name] = load(name);
  const assistant = load("assistant.js"), voice = load("voice.js");
  async function request(handler,req,status) {
    const headers = {};
    let body;
    await handler(req,{
      setHeader(k,v){headers[k]=v;},
      end(text){assert.equal(body,undefined);body={status:this.statusCode,data:JSON.parse(text)};}
    });
    assert.deepEqual(state.unexpected,[]);
    assert.equal(body?.status,status,JSON.stringify(body));
    assert.equal(headers["Cache-Control"],"no-store");
    return body.data;
  }
  const post = (body,key="broker",status=200)=>request(assistant,{
    url:"/api/assistant",method:"POST",body:JSON.stringify(body),headers:{authorization:key?"Bearer "+key:""}
  },status);
  const cron = (authorization,status=200)=>request(voice,{
    url:"/api/voice",method:"GET",headers:{authorization}
  },status);
  const noChat = ()=>{
    for(const name of ["llm","history","memory","proxy","ask","runtime"]) assert.equal(state[name].length,0,name);
  };
  return {state,post,cron,noChat};
}

test("Authenticated chat learns, lists, matches and forgets without a model or conversation writes",async()=>{
  const {state,post,noChat}=createFixture();
  state.noModel=true;
  const learned = await post({messages:[user(workflow),{role:"assistant",text:"irrelevant"},user("Искам това да запазиш като постоянен начин на работа")]});
  assert.equal(learned.privateControl,true);
  assert.equal(learned.learning,"save");
  assert.equal(state.writes,1);
  const items = (await post({action:"learn_list"})).items;
  assert.equal(items.length,1);
  assert.equal(items[0].text,workflow);
  assert.equal((await post({action:"learn_match",message:query})).matched[0].id,items[0].id);
  assert.deepEqual((await post({action:"learn_match",message:"Сравни две къщи."})).matched,[]);
  assert.equal((await post(chat("Покажи наученото"))).learning,"list");
  const forgotten = await post({action:"learn_manage",message:"Забрави умението #"+items[0].id});
  assert.equal(forgotten.learning,"forget");
  assert.equal(state.rows.size,0);
  assert.equal(state.writes,2);
  noChat();
});

test("Authentication and staff gates use the resolved user and tenant regardless of body identifiers",async()=>{
  const {state,post,noChat}=createFixture();
  const body = {action:"learn_manage",message:save,userId:"person-b",tenantId:"firm-b"};
  for(const key of ["","invalid"]) assert.equal((await post(body,key,401)).ok,false);
  for(const action of ["learn_manage","learn_list","learn_match","daily_list"]) {
    assert.equal((await post({...body,action},"viewer",403)).ok,false);
  }
  assert.equal(state.writes,0);
  assert.equal((await post(body)).learning,"save");
  for (const key of ["colleague","elsewhere"]) assert.deepEqual((await post({action:"learn_list"},key)).items,[]);
  assert.equal((await post({action:"learn_list"})).items.length,1);
  assert.equal((await post({action:"daily_list",userId:"person-b",tenantId:"firm-b"})).ok,true);
  assert.equal(state.dispatch.length,1);
  assert.equal(state.dispatch[0].ctx.userId,"person-a");
  assert.equal(state.dispatch[0].ctx.tenantId,"firm-a");
  noChat();
});

test("Plain chat selects matching instructions and keeps private context out of history",async()=>{
  const {state,post}=createFixture();
  await post(chat(save));
  await post(chat("Винаги първо показвай чернова за преглед."));
  const result = await post(chat(query,{action:"chat"}));
  assert.equal(result.ok,true);
  assert.equal(result.matched.length,2);
  assert.equal(state.llm.length,1);
  const req = state.llm[0];
  // Personal instructions go with the question: the system part stays the same for everyone.
  const asked = n => state.llm[n].msgs.at(-1).text;
  assert.ok(!req.system.includes(workflow));
  assert.ok(asked(0).includes(workflow));
  assert.ok(asked(0).includes("показвай чернова за преглед"));
  assert.ok(asked(0).endsWith("СЪОБЩЕНИЕ ОТ СЛУЖИТЕЛЯ\n"+query));
  assert.equal(state.history[0][3][0].text,query);
  assert.equal(state.memory[0][3],query);
  assert.ok(!JSON.stringify([state.history,state.memory]).includes(workflow));
  const other = await post(chat("Сравни две къщи."));
  assert.equal(other.matched.length,1);
  assert.equal(other.matched[0].kind,"rule");
  assert.ok(!asked(1).includes(workflow));
  await post(chat(query),"colleague");
  assert.ok(!asked(2).includes("<user_preferences>"));
});

test("Both n8n routes use instructions on tasks, never forward control messages or persist enriched prompts",async()=>{
  const {state,post,noChat}=createFixture();
  const proxy = (message,extra={})=>post({action:"n8n_chat",message,...extra});
  const learned = await proxy("Запомни това като умение",{previous:user(workflow)});
  assert.equal(learned.privateControl,true);
  assert.equal(learned.learning,"save");
  assert.equal((await proxy("Покажи наученото")).learning,"list");
  assert.equal((await proxy("Запази като правило: код за вход 1234")).learning,"blocked");
  assert.equal((await proxy(save,{attachments:[{mime:"image/png"}]})).learning,"clarify");
  noChat();
  const viaProxy = await proxy(query,{directText:query});
  assert.equal(viaProxy.matched.length,1);
  assert.ok(state.proxy[0].message.includes(workflow));
  assert.ok(state.proxy[0].message.endsWith(query));
  const viaAsk = await post(chat(query,{model:"n8n"}));
  assert.equal(viaAsk.matched.length,1);
  assert.ok(state.ask[0].msgs.at(-1).text.includes(workflow));
  assert.ok(state.ask[0].msgs.at(-1).text.endsWith(query));
  assert.equal(state.history.length,2);
  for (const call of state.history) assert.equal(call[3][0].text,query);
  assert.equal(state.llm.length,0);
});

test("A stream probe always asks for the JSON route: the separate worker uses other models",async()=>{
  const {state,post,noChat}=createFixture();
  const probe = (text,files=[])=>post({action:"runtime_start",messages:[{...user(text),files}]});
  assert.equal((await probe(save)).fallback,true);
  assert.equal(state.writes,0);
  assert.equal((await post(chat(save))).learning,"save");
  assert.equal((await probe(query)).fallback,true);
  assert.equal((await probe("Файл",[{mime:"application/pdf"}])).fallback,true);
  assert.equal(state.writes,1);
  noChat();
  assert.equal((await probe("Сравни две къщи.")).fallback,true);
  assert.equal(state.runtime.length,0);
});

test("Audio transcription may teach a rule while a control containing an attachment cannot",async()=>{
  const {state,post,noChat}=createFixture();
  const attached = (mime,text)=>post({messages:[{...user(text),files:[{mime,data:"AQ=="}]}]});
  assert.equal((await attached("image/png",save)).learning,"clarify");
  assert.equal(state.writes,0);
  state.transcript = "Запомни като правило: Преглеждай всички приложения.";
  const result = await attached("audio/webm","(гласово съобщение)");
  assert.equal(result.ok,true);
  assert.equal(result.text,answer);
  assert.equal(state.llm.length,1);
  assert.equal(state.llm[0].msgs.at(-1).files[0].mime,"audio/webm");
  assert.equal(state.writes,0);
});

test("Missing storage never claims a save and the JSON chat signals an unavailable lookup",async()=>{
  const {state,post,noChat}=createFixture();
  state.unavailable=true;
  const result = await post(chat(save));
  assert.equal(result.ok,false);
  assert.equal(result.privateControl,true);
  assert.equal((await post({action:"learn_list"},"broker",503)).ok,false);
  assert.equal((await post({action:"learn_match",message:query},"broker",503)).ok,false);
  noChat();
  assert.equal((await post(chat(query))).learningUnavailable,true);
  assert.equal(state.writes,0);
});

test("Cron rejects missing and invalid credentials before auth, ticks once on an exact match and signals tick failure",async()=>{
  const {state,cron,noChat}=createFixture();
  assert.equal((await cron("Bearer undefined",401)).ok,false);
  state.env.CRON_SECRET = "test-daily";
  for (const supplied of [undefined,"Bearer broker","Bearer test-dailY","Bearer test-daily "]) {
    assert.equal((await cron(supplied,401)).ok,false);
  }
  assert.equal(state.ticks,0);
  assert.equal((await cron("Bearer test-daily")).completed,1);
  assert.equal(state.ticks,1);
  state.tickFails=true;
  assert.equal((await cron("Bearer test-daily",503)).ok,false);
  assert.equal(state.ticks,2);
  assert.equal(state.auth,0);
  noChat();
});
