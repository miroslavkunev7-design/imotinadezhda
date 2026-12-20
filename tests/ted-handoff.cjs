"use strict";
// Two independently loaded handlers share only a fake PostgREST store.
const {test,beforeEach,afterEach}=require("node:test");
const assert=require("node:assert/strict");
const SB=require("../api/_supabase-env.js");
const P=require("../api/_browser-profiles.js");
const path=require.resolve("../api/_ted-handoff.js");
const instance=()=>{delete require.cache[path];return require(path);};
const who={tenantId:"test-agency",userId:"test-broker",loginId:"test-session"};
const origin="https://www.olx.bg";
const real={fetch:globalThis.fetch,now:Date.now,serviceRole:SB.serviceRole,url:SB.url};
const env={...process.env};
const expired=e=>e.profileStatus===409;
const unavailable=e=>e.profileStatus===503;
let now,rows,calls,reader,writer,fail;

async function fake(target,opts) {
  const u=new URL(target),q=u.searchParams,filter=q.get("key");
  assert.equal(u.origin,"https://test.invalid");
  assert.equal(u.pathname,"/rest/v1/nd_secrets");
  assert.equal(opts.headers.Authorization,"Bearer fake-only");
  assert.equal(opts.redirect,"error");
  assert.equal(opts.cache,"no-store");
  calls.push(opts.method);
  if(opts.method===fail)return new Response("",{status:503});
  if(opts.method==="POST") {
    const data=JSON.parse(opts.body);
    assert.equal(q.get("on_conflict"),"key");
    assert.match(data.key,/^ted-control:[0-9a-f]{64}$/);
    assert.deepEqual(data,{key:data.key,value:{take:true},updated_at:new Date(Date.parse(data.updated_at)).toISOString()});
    rows.set(data.key,data);
  } else if(opts.method==="GET") {
    assert.match(filter,/^eq\.ted-control:[0-9a-f]{64}$/);
    assert.equal(q.get("select"),"value");
    const row=rows.get(filter.slice(3));
    return Response.json(row?[{value:row.value}]:[]);
  } else {
    assert.equal(opts.method,"DELETE");
    if(filter==="like.ted-control:*"){
      const cutoff=q.get("updated_at");
      assert.equal(cutoff,"lt."+new Date(now-300000).toISOString());
      for(const [key,row] of rows)
        if(key.startsWith("ted-control:")&&Date.parse(row.updated_at)<Date.parse(cutoff.slice(3)))rows.delete(key);
    }else{
      assert.match(filter,/^eq\.ted-control:[0-9a-f]{64}$/);
      rows.delete(filter.slice(3));
    }
  }
  return new Response(null,{status:204});
}
beforeEach(()=>{
  now=real.now();Date.now=()=>now;
  delete process.env.VERCEL;process.env.NODE_ENV="test";process.env.CLOUD_BROWSER_SECRET="only-for-tests";
  SB.url=()=>"https://test.invalid";SB.serviceRole=()=>"fake-only";
  rows=new Map();calls=[];fail=null;globalThis.fetch=fake;
  reader=instance();writer=instance();
});
afterEach(()=>{
  Object.assign(SB,{url:real.url,serviceRole:real.serviceRole});
  globalThis.fetch=real.fetch;Date.now=real.now;
  for(const name of ["VERCEL","NODE_ENV","CLOUD_BROWSER_SECRET"])
    if(env[name]===undefined)delete process.env[name];else process.env[name]=env[name];
  delete require.cache[path];
});

test("a second instance signals just one window, without storing any account or page data",async()=>{
  const a=reader.create(who,origin),b=reader.create(who,origin);
  assert.notEqual(a.ticket,b.ticket);
  assert.equal(await a.requested(),false);
  assert.equal(await writer.request(who,origin,a.ticket),true);
  assert.equal(await a.requested(),true);
  assert.equal(await b.requested(),false);
  assert.equal(rows.size,1);
  assert.equal(await writer.request(who,origin,a.ticket),true);
  assert.equal(rows.size,1);
  rows.clear();
  assert.equal(await a.requested(),false);
  assert.deepEqual(calls,["GET","POST","GET","GET","POST","GET"]);
});
test("a local confirmed request avoids polling and clear retires only that window",async()=>{
  const a=reader.create(who,origin),b=reader.create(who,origin);
  await reader.request(who,origin,a.ticket);
  await reader.request(who,origin,b.ticket);
  assert.equal(await a.requested(),true);
  assert.equal(await a.requested(),true);
  assert.deepEqual(calls,["POST","POST"]);
  await a.clear();
  assert.equal(rows.size,1);
  assert.equal(await a.requested(),false);
  await assert.rejects(reader.request(who,origin,a.ticket),expired);
  await b.clear();assert.equal(rows.size,0);
});
test("invalid origin, missing identity, another CRM login and cross-purpose tickets cannot signal",async()=>{
  const a=reader.create(who,origin);
  for(const field of Object.keys(who)){
    assert.throws(()=>reader.create({...who,[field]:""},origin));
    await assert.rejects(writer.request({...who,[field]:"another"},origin,a.ticket),expired);
  }
  for(const u of [null,"","http://www.olx.bg","https://127.0.0.1","https://user@www.olx.bg","https://www.olx.bg/foo"]){
    assert.throws(()=>reader.create(who,u));
    await assert.rejects(writer.request(who,u,a.ticket));
  }
  await assert.rejects(writer.request(who,"https://bazar.bg",a.ticket),expired);
  const s=P.scope(who,origin),browser=P.ticket(s,P.create(s));
  assert.throws(()=>P.open(s,a.ticket),expired);
  const tampered=a.ticket.slice(0,8)+(a.ticket[8]==="x"?"y":"x")+a.ticket.slice(9);
  for(const ticket of [browser,tampered,a.ticket+"=",null,"",a.ticket+"!"])
    await assert.rejects(writer.request(who,origin,ticket),expired);
  assert.deepEqual(calls,[]);
});
test("expired and future tickets fail, cleanup leaves other namespaces and fresh signals intact",async()=>{
  const a=reader.create(who,origin);
  now--;await assert.rejects(writer.request(who,origin,a.ticket),expired);now++;
  rows.set("ted-browser:unrelated",{updated_at:new Date(now).toISOString()});
  await writer.request(who,origin,a.ticket);
  now+=299999;
  assert.equal(await a.requested(),true);
  now+=2;
  assert.equal(await a.requested(),false);
  await assert.rejects(writer.request(who,origin,a.ticket),expired);
  const b=reader.create(who,origin);
  await writer.request(who,origin,b.ticket);
  await reader.create(who,origin).clear();
  assert.equal(rows.size,2);
  assert.ok(rows.has("ted-browser:unrelated"));
  assert.equal(await b.requested(),true);
});
test("failed, malformed or missing storage does not grant a signal",async()=>{
  const a=reader.create(who,origin);
  fail="POST";await assert.rejects(reader.request(who,origin,a.ticket),unavailable);
  assert.equal(await a.requested(),false);
  fail="GET";await assert.rejects(a.requested(),unavailable);
  globalThis.fetch=async()=>Response.json([{value:{take:"yes"}}]);
  await assert.rejects(a.requested(),unavailable);
  globalThis.fetch=async()=>{throw Error("offline");};
  await assert.rejects(a.requested(),unavailable);
  await assert.rejects(a.clear(),unavailable);
  assert.equal(await a.requested(),false);
  SB.serviceRole=()=>"";process.env.NODE_ENV="production";
  assert.throws(()=>reader.create(who,origin),unavailable);
});
test("local test mode works without a database only on the creating instance",async()=>{
  SB.serviceRole=()=>"";
  const a=reader.create(who,origin);
  assert.equal(await a.requested(),false);
  await assert.rejects(writer.request(who,origin,a.ticket),expired);
  assert.equal(await reader.request(who,origin,a.ticket),true);
  assert.equal(await a.requested(),true);
  await a.clear();
  assert.equal(await a.requested(),false);
  assert.deepEqual(calls,[]);
});
