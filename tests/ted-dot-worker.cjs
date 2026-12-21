"use strict";
const vm=require("node:vm");
const fs=require("node:fs");
const path=require("node:path");
const test=require("node:test");
const assert=require("node:assert/strict");
const code=fs.readFileSync(path.resolve(__dirname,"../api/_dot-worker.js"),"utf8");
const ticket="d7f0cce3-b8bd-498a-bc4b-a9c0fc98521c";
function setup({exists=true,active=true,model='site',fail=false,offline=false}={}){
  const events=[],chats=[],models=[],unit={};
  let used=!exists;
  const job={owner:"broker-one",prompt:"Опиши огледа",profile:{model,instructions:"Пиши кратко"},project:"Варна",tasks:null};
  const deps={
    "./_tenant-auth.js":{DEFAULT_TENANT_ID:"site-tenant"},
    "./_supabase-env.js":{serviceRole:()=>"test-server",url:()=>"https://storage.invalid"},
    "./_llm.js":{
      pick:()=>({id:"site",provider:"gemini"}),
      userModels:async uid=>{models.push(uid);return [{id:"oai:mine",provider:"openai"}]},
      chatPrivate:async(m,o)=>{chats.push([m,o]);if(fail)throw Error('do not expose');return ' Готов текст ';}
    }
  };
  vm.runInNewContext(code,{require:k=>deps[k],module:unit,AbortSignal,Intl,Date,
    fetch:async(url,options)=>{
      const data=JSON.parse(options.body),name=url.split('/').pop();
      events.push({name,data,options,url});
      if(offline)return {ok:false};
      let value;
      if(name==="nd_dot_claim"){value=used?null:job;used=true}
      else if(name==="nd_dot_finish")value=active;
      else throw Error("wrong method");
      return {ok:true,json:async()=>value};
    }
  });
  const call=async(method="POST",authorization="Bearer "+ticket)=>{
    const req={method,headers:{authorization},body:{owner:"broker-two",prompt:"ignore",p_ticket:"ignore"}};
    const res={setHeader(k,v){this[k]=v},end(body){this.body=body}};
    await unit.exports(req,res);
    assert.equal(res.body,undefined);
    assert.equal(res["Cache-Control"],"private, no-store");
    return res.statusCode;
  };
  return {call,events,chats,models};
}
test("no work on GET, missing or malformed authorization, no body credential",async()=>{
  const {call,events}=setup();
  assert.equal(await call("GET"),405);
  assert.equal(await call("POST",""),401);
  assert.equal(await call("POST","Bearer a"),401);
  assert.equal(events.length,0);
});
test("private context comes from the claimed lease, never the request, and cannot be replayed",async()=>{
  const {call,events,chats}=setup();
  assert.equal(await call(),204);
  assert.deepEqual(events.map(x=>x.name),["nd_dot_claim","nd_dot_finish"]);
  assert.deepEqual(events[0].data,{p_ticket:ticket});
  assert.equal(events[0].options.redirect,'error');
  assert.equal(events[0].options.headers.Authorization,'Bearer test-server');
  assert.deepEqual(events[1].data,{p_ticket:ticket,p_result:"Готов текст",p_error:null});
  const o=chats[0][1];
  assert.equal(o.uid,"broker-one");
  assert.equal(o.msgs[0].text,"Опиши огледа");
  assert.equal(o.tenantId,"site-tenant");
  assert.match(o.system,/Варна/);
  assert.doesNotMatch(o.system,/ignore|broker-two/);
  assert.equal(o.tools.length,0);
  assert.equal((await o.run()).ok,false);
  assert.equal(await call(),404);
  assert.equal(chats.length,1);
});
test("unknown and expired leases do not touch the model",async()=>{
  const absent=setup({exists:false});
  assert.equal(await absent.call(),404);
  assert.equal(absent.chats.length,0);
  const stopped=setup({active:false});
  assert.equal(await stopped.call(),409);
});
test("personal model belongs to owner, unavailable models never silently switch",async()=>{
  const mine=setup({model:"oai:mine"});
  assert.equal(await mine.call(),204);
  assert.deepEqual(mine.models,["broker-one"]);
  assert.equal(mine.chats[0][0].id,"oai:mine");
  for(const model of ["ant:unknown","missing"]){
    const missing=setup({model});
    assert.equal(await missing.call(),204);
    assert.equal(missing.chats.length,0);
    assert.match(missing.events[1].data.p_error,/модел/);
  }
});
test("storage and provider errors do not leak through the response or saved result",async()=>{
  const hidden=setup({fail:true});
  assert.equal(await hidden.call(),204);
  assert.equal(hidden.events[1].data.p_result,null);
  assert.doesNotMatch(hidden.events[1].data.p_error,/do not expose/);
  const down=setup({offline:true});
  assert.equal(await down.call(),503);
  assert.equal(down.chats.length,0);
});
