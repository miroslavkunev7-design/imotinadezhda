// CHROMIUM_PATH=/path/to/chrome node tests/crm-detail-layout.cjs
// The original property reader and the five related readers use their own
// real open/full/restore/close handlers. Only records and services are local mocks.
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const root = path.resolve(__dirname, "..");
const titles = {
  imoti:"Тристаен апартамент", klienti:"Даниела Димова", brokeri:"Иван Иванов",
  kompanii:"Проект 27", naemi:"Апартамент в центъра", sdelki:"Продажба на мезонет"
};
const names = Object.keys(titles);
const sizes = [[320,667], [390,844], [1366,800]];

function sampleData() {
  const img = "/mobile/crm/assets/card-properties.webp";
  const user = {id:"me", name:"Тест", role:"admin", email:"demo@example.test"};
  const data = {
    events:[{id:"ev",date:"2026-12-30",from:"10:00",to:"11:00",title:"Среща",type:"view",note:"Представяне на имота",client:"Даниела Димова"}],
    mail:[{id:"mail",folder:"in",from:"Анна <anna@example.test>",to:["demo@example.test"],at:"2026-12-30T09:00:00Z",subject:"Запитване за апартамент",body:"Моля за оглед в петък.",text:"Моля за оглед в петък.",read:true,files:[]}],
    clients:[{id:"cl", notes:"Примерен текст за оглед и следваща среща. ".repeat(28), name:"Даниела Димова", cat:"sales", city:"Шумен", type:"Купувач", budget:120000}],
    properties:[{id:"pr", num:"25", title:"Тристаен апартамент", deal:"sale", type:"Апартамент", city:"Шумен",
      quarter:"Център", area:81, price:118000, photo:img, pics:[img], cover:0, code:"М25", status:"Активен"}],
    companies:[{id:"co", name:"Проект 27", type:"Строител", city:"Шумен", status:"Активна"}],
    brokers:[{id:"b", name:"Иван Иванов", role:"Брокер", city:"Шумен"}],
    rentals:[{id:"r", title:"Апартамент в центъра", name:"Апартамент", property:"Тристаен апартамент",
      tenant:"Мария Петрова", rent:440, price:440, city:"Варна", start:"2026-11-01", end:"2027-10-31", day:2}],
    deals:[{id:"d", title:"Продажба на мезонет", client:"Даниела Димова", stage:"Оглед", amount:120000, kind:"Продажба"}]
  };
  window.ND = {
    ready:async()=>user, broker:()=>user, user:()=>user, load:async k=>data[k]||[],
    say(){}, busy(){}, newId:()=>"test-id", pref:async(k,f)=>f, token:async()=>null, sync:async()=>{},
    fileUrl:async()=>img, fileUrls:async paths=>Object.fromEntries(paths.map(x=>[x,img])),
    sb:()=>({from(){return this}, select(){return this}, order(){return this}, limit:async()=>({data:[]}),
      rpc:async()=>({data:[]}), auth:{getSession:async()=>({data:{}})}})
  };
}

function localOnly(route) {
  const req=route.request(), url=new URL(req.url()), p=path.resolve(root,"."+url.pathname);
  if(req.method()!=="GET" || url.origin!=="https://crm.test" || !p.startsWith(path.join(root,"mobile")+path.sep))
    return route.abort();
  if(p.endsWith("/crm-data.js"))
    return route.fulfill({ contentType:"application/javascript",body:"("+sampleData.toString()+")()" });
  if(/\/(?:crm-(?:push|me|video|realchat|inquiries|chatheads|dictate|collect|assistant|publish|scan)|ted-ui|ash)\.js$/.test(p))
    return route.fulfill({ contentType:"application/javascript",body:"" });
  if(fs.existsSync(p) && fs.statSync(p).isFile()) return route.fulfill({path:p});
  return route.fulfill({status:404});
}

async function layout({top,tabs,full,close,container,title}) {
  const one=s=>document.querySelector(s), box=e=>e.getBoundingClientRect();
  const frame=()=>new Promise(resolve=>requestAnimationFrame(resolve));
  const check=(ok,msg)=>{ if(!ok) throw Error(msg); };
  await document.fonts.ready;
  await frame(); await frame();
  const header=one(top), strip=one(tabs), mount=one(container);
  let view=header.parentElement;
  while(view && !/^(auto|scroll)$/.test(getComputedStyle(view).overflowY)) view=view.parentElement;
  check(view && view.clientHeight, "No vertical reader viewport");
  view.scrollTo({top:0,behavior:"instant"});
  await frame();
  // A size transition or a late image can resize the open reader.
  let previous="", same=0;
  for(let i=0;i<30 && same<3;i++) {
    await frame();
    const key=[box(header).width,box(header).height,box(header).top,view.scrollHeight].join();
    same=key===previous?same+1:0;
    previous=key;
  }
  const bounds=box(view), head=box(header), nav=box(strip);
  const dock=one("#nc-card-dock"), bottom=dock?.offsetHeight ? box(dock).top : innerHeight;
  check(bounds.top>=-2 && bounds.bottom<=bottom+2,"Reader outside usable area "+JSON.stringify(bounds));
  check(head.width>innerWidth*.62 && head.height>120 && head.top>=-2 && head.top<innerHeight/2,
    "Missing or displaced header "+JSON.stringify(head));
  for(const node of [document.documentElement, view, mount, header]) {
    const overflow=node.scrollWidth-node.clientWidth;
    check(overflow<=2, (node.id || node.className || "page")+" overflows by "+overflow+"px");
  }
  const [photo,summary]=[...header.children].filter(e=>box(e).width>0).map(box);
  const image=header.querySelector(".pc-photo,#pm-img");
  check(image?.naturalWidth>0 && box(image).width>100,"Photo not loaded");
  check(header.querySelector(".pc-title,#pm-title")?.textContent.trim()===title,"Unexpected record title");
  check(header.querySelectorAll(".pc-fact,.lx-stat").length>=3,"Missing record facts");
  check(header.querySelectorAll(".pc-action,.lx-act").length>=2,"Missing record actions");
  check(photo && summary && photo.height>90 && summary.height>90,"Missing photo or summary");
  if(innerWidth<600) {
    check(photo.bottom<=summary.top+2 && Math.abs(photo.left-summary.left)<3 &&
      Math.min(photo.width,summary.width)>.9*head.width, "Mobile panels should stack");
  } else {
    check(photo.right<=summary.left+2 && Math.abs(photo.top-summary.top)<3 &&
      Math.min(photo.width,summary.width)>.34*head.width, "Desktop panels should be side by side");
  }
  check(nav.height>10 && nav.top>=head.bottom-2 && nav.left>=bounds.left-2 &&
    nav.right<=bounds.right+2 && strip.querySelector("button,a"), "Missing or misplaced tabs");
  for(const control of [one(full),one(close)]) {
    const b=box(control);
    check(b.width>15 && b.height>15 && b.left>=summary.left-2 && b.right<=summary.right+2 &&
      b.top>=summary.top-2 && b.bottom<=summary.bottom+2,"Window control outside summary");
  }
  // Exercise the real scrolling ancestor; horizontal tab scrolling is intentional.
  const range=view.scrollHeight-view.clientHeight;
  if(range>2) {
    for(let i=0;i<8;i++) {
      view.scrollTo({top:view.scrollHeight,behavior:"instant"});
      await frame(); await frame();
      if(view.scrollTop>=view.scrollHeight-view.clientHeight-2) break;
    }
    check(view.scrollTop>0 && view.scrollTop>=view.scrollHeight-view.clientHeight-2,
      "Cannot reach bottom of reader");
    check(box(header).top<head.top-1, "Header does not scroll with reader");
    view.scrollTo({top:0,behavior:"instant"});
    await frame();
  }
  return [head.width,head.height];
}

async function run(browser,name,[width,height]) {
  const ctx=await browser.newContext({viewport:{width,height},isMobile:width<1024,hasTouch:width<1024,
    reducedMotion:"reduce",serviceWorkers:"block"});
  try {
    await ctx.route("**/*",localOnly);
    const page=await ctx.newPage(), errors=[];
    page.setDefaultTimeout(16000);
    page.on("pageerror",err=>errors.push(err.message));
    await page.goto("https://crm.test/mobile/crm/crm-"+name+".html",{timeout:22000});
    const card=page.locator(name==="sdelki"?"button.nd-net":".ndp-card").first();
    await card.click();
    const sel=name==="imoti"
      ? {container:"#pmcv",top:"#pmcv .lx-top",tabs:"#pm-tabs",full:"#pm-full",close:"#pm-close"}
      : {container:'[data-pc-card="'+name+'"]',top:".pc-head .pc-top",tabs:".pc-head .pc-tabs",
         full:".pc-top .pc-full",close:".pc-top .pc-close"};
    sel.title=titles[name];
    const header=page.locator(sel.top), toggle=page.locator(sel.full);
    await header.waitFor({state:"visible"});
    await page.locator("html.nc-card-open").waitFor({state:"attached"});
    await page.waitForFunction(s=>document.querySelector(s+" :is(.pc-photo,#pm-img)")?.naturalWidth>0,sel.top);
    const before=await page.evaluate(layout,sel);
    const native=name==="imoti";
    await page.locator(native?"#pm-zoom":".pc-zoom").click();
    const modal=page.locator(native?"dialog.nd-lb":"dialog.pc-lightbox");
    await modal.waitFor({state:"visible"});
    await modal.locator(native?".lb-x":".pc-dismiss").click();
    await modal.waitFor({state:"hidden"});
    await toggle.click();
    await page.locator("html.nc-card-full").waitFor({state:"attached"});
    await page.locator(width<1024?"#nc-card-dock":"#ndside").waitFor({state:"hidden"});
    await page.evaluate(layout,sel);
    await toggle.click();
    await page.locator("html.nc-card-full").waitFor({state:"detached"});
    await page.locator(width<1024?"#nc-card-dock":"#ndside").waitFor({state:"visible"});
    const restored=await page.evaluate(layout,sel);
    assert.ok(before.every((v,i)=>Math.abs(v-restored[i])<=2),"Restore changed header size");
    await page.locator(sel.close).click();
    await header.waitFor({state:"hidden"});
    await page.locator("html.nc-card-open").waitFor({state:"detached"});
    await card.waitFor({state:"visible"});
    assert.deepEqual(errors,[]);
  } finally { await ctx.close(); }
}

module.exports = { sampleData, localOnly };
if(require.main===module) (async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});
  const failures=[],selected=process.env.PAGES?.split(",")||names;
  try {
    assert.ok(selected.every(n=>names.includes(n)),"Unknown PAGES filter");
    const queue=sizes.flatMap(s=>selected.map(name=>[name,s]));
    await Promise.all(Array.from({length:3},async()=>{
      while(queue.length) {
        const [name,size]=queue.shift();
        try { await run(browser,name,size); }
        catch(e) { failures.push(name+" "+size.join("×")+" "+e.message.slice(0,600)); }
      }
    }));
    assert.ok(!failures.length,failures.join("\n"));
    console.log("Detail layout, gallery, scroll, full/restore and close OK for "+selected.join(", ")+" at "+sizes.map(s=>s.join("×")).join(", "));
  } finally { await browser.close(); }
})().catch(err=>{console.error(err.message);process.exitCode=1;});
