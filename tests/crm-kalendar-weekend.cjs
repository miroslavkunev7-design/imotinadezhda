"use strict";
// Offline: weekend events must be visible; pages say "loading", never "none", before data arrives.
const fs=require("fs"),path=require("path"),assert=require("node:assert/strict"),{chromium}=require("playwright");
const root=path.resolve(__dirname,".."),host="https://imotinadezhda.bg";
const src=fs.readFileSync(root+"/tests/ted-chatgpt9.cjs","utf8"),crm=src.slice(src.indexOf("function crm(id)"),src.indexOf("async function openPage"));
const EV=[{id:"sat",type:"viewing",title:"Оглед събота",date:"2026-12-26",from:"10:00",to:"11:00"},{id:"sun",type:"viewing",title:"Оглед неделя",date:"2027-01-10",from:"12:00",to:"13:00"}];
(async()=>{const b=await chromium.launch();
for(const [n,w,h] of [["tel",390,844],["desk",1366,800]]){
  const c=await b.newContext({viewport:{width:w,height:h},isMobile:n==="tel",hasTouch:n==="tel"});
  await c.clock.install({time:new Date("2026-12-25T10:00:00")});
  let hold=false;
  await c.route("**/*",async r=>{const u=new URL(r.request().url());if(u.origin!==host)return r.abort();const p=path.resolve(root,"."+decodeURIComponent(u.pathname));
    if(u.pathname.startsWith("/api/"))return r.fulfill({json:{ok:true,items:[],messages:[]}});
    if(p.endsWith("/crm-data.js"))return r.fulfill({contentType:"application/javascript",body:"("+crm.trim()+")('u1');(function(){var l=ND.load;ND.load=function(k){"+(hold?"return new Promise(function(){})":"return k==='events'?Promise.resolve("+JSON.stringify(EV)+"):l.apply(ND,arguments)")+"};"+(hold?"ND.ready=function(){return new Promise(function(){})};":"")+"})()"});
    if(/\/crm-(?:push|me|video|inquiries|chatheads|dictate|collect)\.js$/.test(p))return r.fulfill({contentType:"application/javascript",body:""});
    return fs.existsSync(p)&&fs.statSync(p).isFile()?r.fulfill({path:p}):r.fulfill({status:404})});
  const p=await c.newPage(),errs=[];p.on("pageerror",e=>errs.push(e.message));
  await p.goto(host+"/mobile/crm/crm-kalendar.html");await p.waitForTimeout(1200);
  const heads=()=>p.$$eval("#k-grid .kg-h:not(.c0)",x=>x.map(e=>e.getAttribute("aria-label").split(" ")[0]));
  assert.deepEqual(await heads(),["Понеделник","Вторник","Сряда","Четвъртък","Петък","Събота"]);
  assert.match(await p.textContent("#k-grid"),/Оглед събота/);
  if(process.env.PIC){await p.evaluate(()=>{const k=document.getElementById("kcover");if(k)k.hidden=true;document.getElementById("k-grid").scrollIntoView({block:"center"})});await p.screenshot({path:process.env.PIC+"/kal-"+n+".png"})}
  const go=d=>p.evaluate(d=>{const i=document.getElementById("nd-date");i.value=d;i.dispatchEvent(new Event("change"))},d);
  await go("2027-01-06");assert.equal((await heads()).length,7);assert.match(await p.textContent("#k-grid"),/Оглед неделя/);
  await go("2027-01-13");assert.equal((await heads()).length,5);
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  hold=true;
  for(const f of ["poshta","brokeri","kompanii","chat"]){await p.goto(host+"/mobile/crm/crm-"+f+".html");await p.waitForTimeout(500);
    const t=await p.evaluate(()=>({e:(document.querySelector("#olist .empty,#bgrid .empty")||{}).textContent,b:[...document.querySelectorAll(".bell b")].some(x=>!x.hidden)}));
    assert.match(t.e||"",/^Зареждане/,f);assert.equal(t.b,false,f)}
  assert.deepEqual(errs,[]);await c.close()}
await b.close();console.log("Weekend events, loading texts and bell OK on phone and desktop")})().catch(e=>{console.error(e);process.exit(1)});
