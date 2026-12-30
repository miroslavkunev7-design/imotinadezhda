// node --test tests/ted-private-turn.cjs
// Run the actual HTTP, tenant, private handler and LLM loop in a VM. All external
// I/O and keys are fixtures. A request to any other service fails the test.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");

const user = (text,files) => ({role:"user",text,files});
const prefs = {nick:"Лъчо",name:"Зора",tone:"дружелюбен",instructions:"Кратки параграфи."};
const body = (extra={}) => ({
  action:"dot_chat",ownerId:"broker-a",privateMessages:[user("Лична заявка")],
  personalization:prefs,...extra
});
const crm = (tool,f={}) => ({name:"crm",args:{tool,input_json:JSON.stringify(f)}});
// What the site sent back to Onyx in the last step, one text per tool call.
const answersOf = prompt => prompt.messages.filter(m=>m.role==="tool").map(m=>m.content);
const okOf = text => JSON.parse(text.split("\n")[0]).ok;

function harness(overrides={}) {
  const local = "https://crm.invalid";
  const state = {prompts:[],usage:[],reads:[],shared:[],blocked:[],audio:[],own:[],rate:[],db:{},calls:[],files:[]};
  const env = {GEMINI_API_KEY:"fake-key",ONYX_API_URL:"https://onyx.invalid",ONYX_API_TOKEN:"onyx-key",TED_USAGE_LOG_TIMEOUT_MS:"50",...overrides};
  state.openAudio=[];
  const result = (data,status=200) => ({ok:status<300,status,json:async()=>data});
  const fetch = async (url,opt={}) => {
    const u = new URL(url), token = opt.headers?.Authorization?.replace(/^Bearer /,"");
    if(url==="https://api.openai.com/v1/chat/completions" && token==="fake-open") {
      state.prompts.push(JSON.parse(opt.body));
      return result({choices:[{message:{content:"Отговор"}}]});
    }
    if(u.origin==="https://onyx.invalid" && token==="onyx-key") {
      if(u.pathname==="/api/v1/files/text") {state.files.push(opt);return result({ok:true,text:"Текст от файла",pages:1,read_pages:1,ocr:true,cut:false});}
      state.prompts.push(JSON.parse(opt.body));
      if(state.err) throw state.err;
      if(state.busy) return result({error:{message:"SECRET",code:"busy"}},429);
      const tool_calls=state.calls.splice(0).map((c,i)=>({id:"c"+i,type:"function",function:{name:c.name,arguments:JSON.stringify(c.args)}}));
      return result({choices:[{finish_reason:"stop",message:tool_calls.length?{content:null,tool_calls}:{content:"Тестов отговор"}}]});
    }
    const id = token === "bob" ? "broker-b" : "broker-a";
    const tenant = token === "legacy" ? deps["./_tenant-auth.js"].DEFAULT_TENANT_ID : "firm-a";
    if (u.origin===local && opt.headers.apikey==="anon" && token) {
      if (u.pathname==="/auth/v1/user") return token==="bad" ? result(null,401) : result({id});
      if (u.pathname==="/rest/v1/tenant_members") return result([{tenant_id:tenant,role:"member"}]);
      if (u.pathname==="/rest/v1/rpc/nd_is_staff") return result(token!=="viewer");
      const table = u.pathname.slice("/rest/v1/".length);
      if (["nd_properties","nd_clients","nd_events"].includes(table) && opt.method==="GET") {
        state.reads.push({url,opt});
        if (state.deny) return result({message:"secret"},403);
        if (state.legacy && u.searchParams.has("tenant_id")) return result({code:"42703",message:"column tenant_id does not exist"},400);
        return result(state.db[table] || []);
      }
    }
    state.blocked.push(url);
    throw Error("Unexpected request");
  };
  const shared = name => async (...args) => {state.shared.push({name,args});return {};};
  const deps = {
    "./_ted-projects.js":{},
    "./_supabase-env.js":{url:()=>local,anon:()=>"anon"},
    "./_gem.js":{
      transcribe:async file => {state.audio.push(file);if(state.voiceErr) throw state.voiceErr;return "Запомни като умение: поверителен глас";},
      FALLBACK:{chat:[]},models:async()=>["gemini-flash-latest"],
      request:async b=>{
        state.prompts.push(JSON.parse(JSON.stringify(b)));
        if (state.err) throw state.err;
        const parts = state.calls.length ? state.calls.splice(0).map(functionCall=>({functionCall})) : [{text:"Тестов отговор"}];
        return {model:"gemini-flash-latest",index:0,json:{candidates:[{content:{parts}}]}};
      }
    },
    "./_openai.js":{PROVIDER:"oai",catalogFor:()=>[{id:"oai:own",name:"Own"}],safetyId:()=>"safe",
      call:async(key,url,opt,config)=>{
        if(url==="/audio/transcriptions") {
          state.openAudio.push({key,opt,config});
          if(state.voiceErr) throw state.voiceErr;
          return {text:"Личен аудиозапис"};
        }
        state.own.push({key,url,body:JSON.parse(opt.body)});return {output_text:"Личен модел"};
      }},
    "./_anthropic.js":{PROVIDER:"ant"},
    "./_connectors.js":{core:{oaiOf:async uid=>({key:"secret:"+uid}),antOf:async()=>null}},
    "../packages/ai/index.js":{estimateChatTokens:()=>131,estimateTokens:()=>17,costUsd:()=>0.03,
      recordUsage:async row=>state.usage.push(row),fencingAppendix:()=>"",classifyTask:()=>"chat",compact:messages=>({messages})},
    "../packages/safety/index.js":{rateLimit:{check:x=>{
      state.rate.push(x);
      if (state.rateDown) throw Error("Rate limiter unavailable");
      return {ok:!state.limited && !(x.bucket==="tools" && state.toolsLimited)};
    }}},
    "./_runtime-proxy.js":{isAction:a=>a==="runtime_start",handlePost:shared("runtime")},
    "./_ted-memory.js":{failedAnswer:require("../api/_ted-memory.js").failedAnswer,load:shared("load"),save:shared("save"),contextText:()=>""},
    "./_chat-history.js":{chrono:require("../api/_chat-history.js").chrono,append:shared("history"),load:shared("read-history")},
    "./_ted-learning.js":{turn:shared("learn"),isCommand:()=>false,context:shared("context")},
    "./_n8n-agent.js":{isN8n:id=>id==="n8n",enabled:()=>true,inbox:shared("inbox"),ask:shared("ask"),proxy:shared("proxy")},
    "./_ted-modes.js":{ALL:"",prompt:()=>"",detect:()=>""},
    "./_ted-skills.js":{names:[],SPEC:"",tools:{}}, "./_nc-tools.js":{names:[],SPEC:"",tools:{}},
    "../packages/safety/fence.js":require("../packages/safety/fence.js"),
    "./_chat-export.js":require("../api/_chat-export.js"),
    "./_web.js":{}, "./_owners.js":{}, "./_contract-fields.js":{},
    crypto: require("crypto")
  };
  function localRequire(id) {
    if (Object.hasOwn(deps,id)) return deps[id];
    if (/^\.\/_\w+-http\.js$/.test(id)) return {isAction:()=>false};
    state.blocked.push(id);
    throw Error("Missing stub "+id);
  }
  for (const id of ["./_tenant-auth.js","./_onyx.js","./_onyx-prompt.js","./_onyx-turn.js","./_document-request.js","./_llm.js","./_ted-private.js","./assistant.js"]) {
    const filename = path.join(__dirname,"..","api",id);
    const module = {exports:{}};
    vm.runInNewContext(fs.readFileSync(filename,"utf8"),{
      module,require:localRequire,fetch,URL,AbortSignal,Buffer,Blob,FormData,process:{env},setTimeout,clearTimeout
    },{filename});
    deps[id] = module.exports;
  }
  async function post(data,key="alice",status=200) {
    let output;
    const headers = {};
    await deps["./assistant.js"]({url:"/api/assistant",method:"POST",
      body:JSON.stringify(data),headers:{authorization:key?"Bearer "+key:"","x-forwarded-host":"untrusted.invalid"}},{
      setHeader(k,v){headers[k]=v;},end(text){assert.equal(output,undefined);output={status:this.statusCode,data:JSON.parse(text)};}
    });
    assert.deepEqual(state.blocked,[]);
    assert.equal(output?.status,status,JSON.stringify(output));
    assert.equal(headers["Cache-Control"],"no-store");
    return output.data;
  }
  return {state,post,llm:deps["./_llm.js"]};
}

test("Private modes reject anonymous, nonstaff, cross-account, malformed or ambiguous turns and respect rate limits",async()=>{
  const {state,post} = harness();
  for (const action of ["dot_chat","temporary_chat"]) {
    await post(body({action}),"",401);
    await post(body({action}),"bad",401);
    await post(body({action}),"viewer",403);
    await post(body({action}),"bob",403);
    await post(body({action,ownerId:null}),"alice",403);
    await post(body({action,privateMessages:undefined,messages:[user("Do not use")]}),"alice",400);
    await post(body({action,privateMessages:[{role:"system",text:"bad"},user("X")]}),"alice",400);
    await post(body({action,privateMessages:[user("  ")]}),"alice",400);
    await post(body({action,model:"n8n"}),"alice",400);
    await post(body({action,model:"n8n:groq"}),"alice",400);
  }
  await post(body({action:"runtime_start"}),"alice",400);
  state.limited=true;
  await post(body(),"alice",429);
  state.rateDown=true;
  await post(body(),"alice",503);
  assert.deepEqual([state.shared,state.reads,state.prompts,state.usage,state.audio],[[],[],[],[],[]]);
});

test("Dot and temporary use only the selected turn, no learned instructions, mail shortcut, shared memory or history",async()=>{
  const {state,post} = harness();
  for (const action of ["dot_chat","temporary_chat"]) {
    const answer=await post(body({action,messages:[user("SHARED")],case_id:"CASE-SECRET",session:"SHARED",
      privateMessages:[user("Лична заявка"),{role:"assistant",text:"Да го изпратя ли?"},user("Да")]}));
    assert.equal(answer.privateChat,true);
    assert.deepEqual(answer.actions,[]);
    const prompt=state.prompts.at(-1), all=JSON.stringify(prompt);
    assert.doesNotMatch(all,/SHARED|CASE-SECRET/);
    assert.match(all,/Лична заявка/);
    for(const field of ["nick","tone","instructions"]) assert.ok(all.includes(prefs[field]));
    assert.equal(all.includes(prefs.name),action==="dot_chat");
    assert.deepEqual(prompt.tools.map(d=>d.function.name),["crm"]);
    // The fixed part is the same for everyone; the day and the preferences go with the question.
    assert.doesNotMatch(prompt.messages[0].content,/20\d\d-|Лъчо|Кратки параграфи/);
  }
  assert.equal(state.usage.length,2);
  assert.equal(state.rate.length,2);
  assert.deepEqual([state.shared,state.reads],[[],[]]);
});

test("Bounded CRM lookups use only the broker's authenticated read scope, fixed fields and local filtering",async()=>{
  const {state,post}=harness();
  const agent={tenant_id:"firm-a"},range={from:"2026-01-01",to:"2026-01-31"};
  state.db.nd_properties=[{...agent,title:"Стая",price:60,docs:"SECRET"},{...agent,title:"SECRET",price:100}];
  state.db.nd_clients=[{...agent,name:"Ива",email:"SECRET",notes:"SECRET"},{name:"Ива SECRET",tenant_id:"other"}];
  state.db.nd_events=[{...agent,type:"viewing",title:"Оглед",date:"2026-01-05"},{...agent,type:"task",title:"SECRET",date:"2026-01-06"}];
  state.calls=[crm("properties.search",{max_price:90}),crm("clients.search",{query:"Ива"}),crm("calendar.list",range),
    crm("clients.search",{query:"private-filter"})];
  await post(body());
  assert.equal(state.reads.length,3);
  assert.equal(state.rate.filter(x=>x.bucket==="tools" && x.userId==="broker-a").length,4);
  for (const {url,opt} of state.reads) {
    assert.equal(opt.headers.Authorization,"Bearer alice");
    assert.equal(opt.redirect,"error");
    assert.equal(new URL(url).searchParams.get("tenant_id"),"eq.firm-a");
    assert.doesNotMatch(decodeURIComponent(url),/private-filter|Ива|SECRET|notes|docs|email/);
  }
  const visible=JSON.stringify(answersOf(state.prompts.at(-1)));
  assert.doesNotMatch(visible,/SECRET/);
  for(const s of ["Стая","Ива","Оглед"]) assert.ok(visible.includes(s));
  assert.deepEqual(state.shared,[]);
});

test("The tools quota blocks lookups without switching to the shared runner",async()=>{
  const {state,post}=harness();
  state.toolsLimited=true;
  state.calls=[crm("properties.search")];
  await post(body());
  assert.equal(okOf(answersOf(state.prompts.at(-1))[0]),false);
  assert.deepEqual([state.shared,state.reads],[[],[]]);
});

test("Model output cannot opt in to writes, unapproved CRM fields, internet, shared services or another tenant",async()=>{
  const {state,post}=harness();
  state.calls=["clients.create","clients.get","email.send","memory.remember","calendar.create","tasks.list","__proto__"].map(name=>crm(name));
  state.calls.push(crm("clients.search",{tenant_id:"bad"}),{name:"web_search",args:{query:"SECRET"}},{name:"read_page",args:{}});
  await post(body());
  const answers=answersOf(state.prompts.at(-1));
  assert.equal(answers.length,10);
  assert.ok(answers.every(text=>okOf(text)===false));
  assert.deepEqual([state.shared,state.reads],[[],[]]);
});

test("Only default-agency legacy tables can retry a missing tenant column, never a denied read",async()=>{
  const {state,post}=harness();
  state.legacy=true;
  state.db.nd_clients=[{name:"Петя"}];
  for(const [key,deny,count,ok] of [["alice",false,1,false],["legacy",false,2,true],["legacy",true,1,false]]) {
    state.reads=[];state.deny=deny;state.calls=[crm("clients.search")];
    await post(body(),key);
    assert.equal(state.reads.length,count);
    assert.equal(okOf(answersOf(state.prompts.at(-1))[0]),ok);
  }
});

test("Voice, project context, PDF and image reach Onyx as text; files are read, never stored or sent elsewhere",async()=>{
  const {state,post}=harness();
  const files=["audio/webm;codecs=opus","image/png","application/pdf"].map(mime=>({mime,data:"YQ==",url:"SECRET"}));
  const answer=await post(body({privateMessages:[user("Проект",files)]}));
  assert.equal(state.audio.length,1);
  assert.match(answer.transcript,/поверителен глас/);
  const question=state.prompts.at(-1).messages.at(-1).content;
  assert.match(question,/Проект/);
  assert.match(question,/Файл 1: „снимка 1\.png“[\s\S]*Текст от файла[\s\S]*Файл 2: „документ 2\.pdf“/);
  assert.equal(state.files.length,2);
  assert.ok(state.files.every(f=>String(f.body)==="a" && f.redirect==="error"));
  assert.doesNotMatch(question,/SECRET|YQ==|ATTACHMENTS/);
  await post(body({privateMessages:[user("X",[{mime:"image/png",data:"https://bad.invalid"}])]}),"alice",400);
  assert.deepEqual(state.shared,[]);
});

test("Models saved before Onyx are answered by Onyx with a note; usage is recorded without prompt or raw provider errors",async()=>{
  const {state,post}=harness();
  const answer=await post(body({ownerId:"broker-b",model:"oai:own"}),"bob");
  assert.equal(answer.text,"Тестов отговор");
  assert.equal(answer.model,"onyx-7.3");
  assert.equal(answer.fallback,"Избраният преди модел вече не се предлага – отговори Onyx 7.3");
  assert.deepEqual(state.own,[]);
  state.busy=true;
  const quota=await post(body(),"alice",503);
  assert.equal(quota.code,"onyx_busy");
  assert.equal(quota.privateChat,true);
  state.busy=false;
  state.err=new Error("SECRET Лична заявка");
  const err=await post(body(),"alice",503);
  assert.equal(err.code,"onyx_offline");
  // One attempt each, no other provider, and n8n is not suggested: private text never goes there.
  assert.equal(state.prompts.length,3);
  assert.doesNotMatch(quota.error+err.error,/n8n/);
  assert.equal(state.usage.length,3);
  assert.equal(state.usage[0].user_id,"broker-b");
  assert.equal(state.usage[0].prompt_tokens,131);
  assert.equal(state.usage.at(-1).failover_reason,"provider_error");
  assert.doesNotMatch(JSON.stringify([state.usage,err,quota]),/SECRET|secret:|Лична заявка|Зора|onyx-key|onyx\.invalid/);
  assert.deepEqual(state.shared,[]);
});

test("Ordinary personalized chat uses JSON fallback and preserves the original message in history",async()=>{
  const {state,post}=harness();
  const ordinary={messages:[user("Здравейте")],personalization:prefs};
  const stream=await post({...ordinary,action:"runtime_start"});
  assert.equal(stream.fallback,true);
  assert.deepEqual(state.shared,[]);
  const res=await post(ordinary);
  assert.equal(res.text,"Тестов отговор");
  assert.match(state.prompts.at(-1).messages.at(-1).content,/Кратки параграфи/);
  assert.ok(state.shared.some(c=>c.name==="history"));
  assert.match(JSON.stringify(state.shared),/Здравейте/);
  assert.doesNotMatch(JSON.stringify(state.shared),/Лъчо|Кратки параграфи|Зора/);
});

const recording = (mime="audio/webm;codecs=opus") => body({privateMessages:[user("Бележка",[{mime,data:"YQ==",name:"SECRET"}])]});
const openOnly = {GEMINI_API_KEY:"",OPENAI_API_KEY:"fake-open"};

test("Without Gemini a single OpenAI upload carries only audio, language and model",async()=>{
  for (const [mime,ext] of [["audio/webm;codecs=opus","webm"],["audio/mp4","mp4"],["audio/x-m4a","m4a"]]) {
    const {state,post}=harness(openOnly);
    const answer=await post(recording(mime));
    assert.equal(answer.transcript,"Личен аудиозапис");
    assert.equal(state.openAudio.length,1);
    const {key,opt,config}=state.openAudio[0];
    assert.equal(key,"fake-open");
    assert.equal(opt.redirect,"error");
    assert.equal(opt.cache,"no-store");
    assert.equal(config.timeoutMs,25000);
    assert.deepEqual([...opt.body.keys()],["model","language","file"]);
    assert.equal(opt.body.get("model"),"gpt-transcribe");
    assert.equal(opt.body.get("language"),"bg");
    assert.equal(opt.body.get("file").name,"voice."+ext);
    assert.equal(await opt.body.get("file").text(),"a");
    assert.match(JSON.stringify(state.prompts),/Личен аудиозапис/);
    assert.doesNotMatch(JSON.stringify(state.prompts),/YQ==|SECRET/);
    assert.doesNotMatch(JSON.stringify(state.usage),/Личен аудиозапис|YQ==|SECRET/);
    assert.deepEqual([state.shared,state.audio],[[],[]]);
  }
});

test("Both Gemini aliases take priority and a failed recording is never sent to another provider",async()=>{
  for(const env of [openOnly,{...openOnly,GEMINI_API_KEY:"fake"},{...openOnly,GOOGLE_GENERATIVE_AI_API_KEY:"fake"}]){
    const {state,post}=harness(env);
    state.voiceErr=Error("SECRET provider failure");
    const result=await post(recording(),"alice",502);
    assert.doesNotMatch(JSON.stringify(result),/SECRET/);
    assert.equal(state.audio.length,env===openOnly?0:1);
    assert.equal(state.openAudio.length,env===openOnly?1:0);
    assert.deepEqual([state.shared,state.prompts,state.usage],[[],[],[]]);
  }
});

test("Voice access, billing and format checks run before OpenAI",async()=>{
  for(const mode of ["enforce","invalid"]) {
    const {state,post}=harness({...openOnly,TED_BILLING:mode});
    await post(recording(),"alice",503);
    assert.deepEqual(state.openAudio,[]);
  }
  const {state,post}=harness(openOnly);
  await post(recording(),"bob",403);
  await post(recording("audio/aac"),"alice",415);
  assert.deepEqual(state.openAudio,[]);
  state.voiceErr=Object.assign(new Error("SECRET"),{quota:true});
  await post(recording(),"alice",429);
  assert.equal(state.openAudio.length,1);
  assert.deepEqual([state.audio,state.shared,state.prompts],[[],[],[]]);
});
test("The OpenAI adapter still passes an attached PDF inline, without a public URL or original name",async()=>{
  const {state,llm}=harness(openOnly);
  const bytes=Buffer.from("%PDF-1.4\n%%EOF").toString("base64");
  const reply=await llm.chatPrivate({id:"gpt-4.1-mini",provider:"openai",vision:true},{system:"s",tools:[],run:async()=>({}),
    msgs:[user("Провери файла",[{mime:"application/pdf",data:bytes,name:"private-client.pdf"}])]});
  assert.equal(reply,"Отговор");
  const payload=state.prompts[0].messages.at(-1).content;
  assert.deepEqual(payload[1],{type:"file",file:{filename:"document-1.pdf",file_data:"data:application/pdf;base64,"+bytes}});
  assert.doesNotMatch(JSON.stringify(state.usage),/private-client|file_data|Провери файла/);
});
