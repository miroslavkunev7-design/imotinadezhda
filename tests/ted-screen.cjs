"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {stream}=require("../api/_ted-screen.js");
const signals=require("../api/_ted-handoff.js");
const {run}=require("../api/_property-browser.js");
const owner={tenantId:"test-team",userId:"test-user",loginId:"current-session"};
const origin="https://www.imot.bg",url=origin+"/obiava-1c123456789-test";
const body={ownerId:owner.userId,site:"www.imot.bg",city:"Шумен",approval:"drafts-drive-v1",url};
function pipe(ctx){
  const res={headers:{},raw:"",
    setHeader(k,v){this.headers[k]=v;},
    write(s){this.headersSent=true;this.raw+=s;},
    end(s){this.write(s);this.writableEnded=true;}};
  const screen=stream({headers:{accept:"application/x-ndjson"}},res,ctx,origin);
  return {screen,res,rows:()=>res.raw.trim().split("\n").map(x=>JSON.parse(x))};
}
test("authenticated preview strips query strings, foreign URLs, oversized frames and out-of-view coordinates",async()=>{
  const {screen,res,rows}=pipe();
  screen.event("open","/9j/test",{x:.6,y:1},url+"?unneeded=test#extra");
  screen.event("list","/9j/test",{x:1.2,y:.6},"https://other.invalid/secrets");
  screen.event("button","A".repeat(700000),{x:.2,y:.4});
  await screen.finish({ok:true});
  screen.event("never");
  assert.ok(screen.closed());assert.match(res.headers["Cache-Control"],/no-store/);
  assert.deepEqual(rows(),[{phase:"open",frame:"/9j/test",pointer:{x:.6,y:1},address:url},
    {phase:"list",frame:"/9j/test"},{phase:"button"},{result:{ok:true}}]);
});
test("a requested pause returns only the manual window and stops before revealing or recording",async()=>{
  const {screen,rows}=pipe(owner);
  const actions=[];
  const browser={visit:async()=>{
    screen.event("detail","/9j/a",null,url);
    const ticket=rows().at(-1).control;
    await signals.request(owner,origin,ticket);
    return {title:"Апартамент",description:"Директно от собственик",location:"Шумен",photos:["x"]};
  },reveal(){actions.push("reveal")},transfer(){actions.push("transfer");return {session:"demo",url,device:"desktop"};},close(){actions.push("release")}};
  const out=await run(owner,body,{screen},{desktop:async()=>browser,storage:{preflight:async()=>({}),persist:()=>actions.push("write")}});
  assert.equal(out.status,"taken");assert.equal(out.handoff.session,"demo");
  assert.deepEqual(actions,["transfer","release"]);
  await screen.finish(out);
  await assert.rejects(signals.request(owner,origin,rows()[1].control));
});
test("committing a two-store write closes takeover before the first upload",async()=>{
  const {screen,rows}=pipe(owner);
  screen.event("detail","/9j/f",null,url);
  await screen.commit();
  assert.equal(rows()[1].control,null);
  await signals.request(owner,origin,rows()[0].control);
  await screen.checkpoint();
  await screen.finish({ok:true});
});
test("the viewer reads fragmented UTF-8 once and rejects a truncated stream",async()=>{
  const {readScreen}=await import("../mobile/ted-screen.mjs");
  const e=new TextEncoder(),result={ok:true,city:"Шумен"},input={phase:"list",control:"opaque",address:url,frame:"/9j/demo"};
  const response=withResult=>new Response(new ReadableStream({start(c){
    for(const n of e.encode(JSON.stringify(input)+"\n"+(withResult?JSON.stringify({result})+"\n":"")))c.enqueue(Uint8Array.of(n));c.close();
  }}),{headers:{"content-type":"application/x-ndjson; charset=UTF-8"}});
  const events=[];
  assert.deepEqual(await readScreen(response(true),v=>events.push(v),()=>true),result);
  assert.equal(events.length,1);assert.equal(events[0].control,"opaque");
  await assert.rejects(readScreen(response(false),()=>{},()=>true),/прекъсната/);
  assert.deepEqual(await readScreen(Response.json(result),()=>assert.fail(),()=>true),result);
});
