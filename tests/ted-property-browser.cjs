"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {run}=require("../api/_property-browser.js");
const source=require("../api/_property-sources.js");
const cloud=require("../api/_cloud-browser.js")._test;
const ctx={userId:"demo",tenantId:"team",loginId:"session",token:"unused"};
const site="www.olx.bg",city="Шумен",base="https://"+site;
const job={site,city,approval:"drafts-drive-v1",ownerId:ctx.userId};
const url=base+"/d/ad/dvustaen-CID368-IDa1BcD.html",photo="https://frankfurt.apollo.olxcdn.com/v1/files/testA-BG/image;s=1024x768";
const ad=source.direct(url,site);
const detail={title:"Двустаен апартамент",description:"Директно от собственик. Без брокери.",sellerType:"Частна",location:"гр. Шумен, Център",area:"81 кв.м",price:"110 000 €",canReveal:true,photos:[photo],phone:""};
const phone="0880123456";
function mock(fields={},count=1){
 const stored=new Set(),calls=[];
 const deps={desktop:async(_,host)=>{
   assert.equal(host,site);
   return {async visit(path,a){
    calls.push(a?"ad":"list");
    return !a?{links:Array.from({length:count},(_,i)=>url.replace("a1BcD","bAd"+i))}:{...detail,...fields};
   },async close(){calls.push("close");},async reveal(){calls.push("click");return {...detail,...fields,phone};}};
  },
  storage:{preflight:async()=>({}),persist:async(_,item)=>{
    assert.equal(item.phone,phone);assert.equal(item.price,110000);assert.equal(item.area,81);
    calls.push("save");const duplicate=stored.has(item.id);stored.add(item.id);return {duplicate,folderId:"test"};
  }}};
 return {calls,deps};
}
test("owner scan reveals an allowed number and only counts confirmed imports",async()=>{
 const {calls,deps}=mock();
 const a=await run(ctx,job,{},deps);
 assert.equal(a.saved,1);assert.equal(a.eligible,1);assert.equal(a.restored,false);
 assert.deepEqual(calls,["list","ad","click","save","close"]);
 assert.ok(!JSON.stringify(a).includes(phone));
 const repeat=await run(ctx,job,{},deps);assert.equal(repeat.saved,0);assert.equal(repeat.duplicates,1);
 assert.equal((await run(ctx,{...job,cursor:a.cursor},{},deps)).seen,0);
 for(const changed of [{city:"Бургас"},{site:"bazar.bg"},{cursor:a.cursor+"x"}]){
   await assert.rejects(run(ctx,{...job,cursor:a.cursor,...changed},{},deps),/invalid_request/);
 }
 await assert.rejects(run({...ctx,loginId:"different"},{...job,cursor:a.cursor},{},deps),/invalid_request/);
});
test("no action for intermediaries, unclear attribution, villages, rentals, absent photos or phone",async()=>{
 for(const fields of [{sellerType:"Бизнес"},{description:"Луксозен апартамент с тераса"},{description:"Агенция предлага директно от собственик"},{description:"Не съм собственик"},{title:"Гараж"},{location:"с. Мадара, област Шумен"},{location:"гр. Бургас"},{title:"Двустаен под наем"},{photos:[]},{canReveal:false}]){
   const {calls,deps}=mock(fields);
   const report=await run(ctx,{...job,url},{},deps);assert.equal(report.saved,0);
   assert.deepEqual(calls,["ad","close"]);
 }
});
test("refuses an unapproved, foreign or mismatched task before navigation",async()=>{
 const {deps,calls}=mock();
 for(const fields of [{ownerId:"other"},{approval:""},{city:"Варна"},{site:"__proto__"},{url:"https://other.invalid/"+url},{url:"tel:"+phone},{url:base+"/profile/"},{url:url.replace("www.","user@www.")}]){
   await assert.rejects(run(ctx,{...job,...fields},{},deps),/invalid_request/);
 }
 assert.deepEqual(calls,[]);
});
test("no storage after access denial, failed phone reveal or gallery failure",async()=>{
 const {deps,calls}=mock();
 deps.storage.preflight=async()=>{throw Error("drive_required")};
 const r=await run(ctx,job,{},deps);assert.equal(r.status,"drive_required");
 assert.deepEqual(calls,["list","close"]);
 const second=mock();second.deps.storage.persist=async()=>{throw Error("photo_error")};
 const report=await run(ctx,job,{},second.deps);assert.equal(report.status,"photo_error");assert.equal(report.saved,0);
 const third=mock();const pc=await third.deps.desktop(ctx,site);
 pc.reveal=async()=>{throw Error("login")};third.deps.desktop=async()=>pc;
 assert.equal((await run(ctx,job,{},third.deps)).status,"login");assert.ok(!third.calls.includes("save"));
});
test("CDP reads approved public assets while blocking writes, third-party documents and telephone links",async()=>{
 const cdn=new URL(photo).hostname;
 const p={readOnly:true,propertySite:site,origin:base,allowedHosts:new Set([site,cdn])};
 const check=(url,resourceType,method="GET")=>cloud.allowedRequest(p,{request:{url,method},resourceType}).catch(()=>false);
 assert.equal(await check(url,"Document"),true);assert.equal(await check(photo,"Image"),true);
 for(const args of [[url,"Fetch","POST"],[photo,"Document"],[photo,"XHR"],["tel:"+phone,"Document"],[base+"/logout","Document"],["https://internal.invalid/","Image"]])assert.equal(await check(...args),false);
 assert.equal(source.photoUrl(photo,site),photo);assert.equal(source.photoUrl("https://olxcdn.com.invalid/image.jpg",site),null);
 assert.equal(source.phone("+359 880 123 456"),phone);assert.equal(source.phone("0880***"),"");
});
test("Ted launches the same panel from a natural command, /olx and /собственици",async()=>{
 const {ownerCommand,runDotSkill}=await import("../mobile/ted-skills.mjs");
 assert.equal(ownerCommand("Тед, търси апартаменти от собственик в Бургас и Шумен"),"all");
 assert.equal(ownerCommand("Провери пощата"),"");
 const opened=[];const ui={isOwner:()=>true,open:(...a)=>opened.push(a)};
 for(const prompt of ["/olx","/собственици","/olx "+url])await runDotSkill(prompt,ui);
 assert.deepEqual(opened,[["owners","olx"],["owners","all"],["owners",url]]);
});
