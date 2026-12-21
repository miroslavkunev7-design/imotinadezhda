// CHROMIUM_PATH=/path/to/chrome node tests/crm-dashboard-layout.cjs
// Test the served dashboard, including its real zoom, header, dock and rail scripts.
// Only the data layer and unrelated services are stubbed. No external traffic or account.
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const root = path.resolve(__dirname, "..");
const sizes = [[320,667],[360,800],[375,812],[390,844],[430,932],[568,320],[600,900],[768,1024],[844,390],[1024,1366],[1024,768],[1366,800],[1920,1080]];

function sampleData(){
  const now=new Date(),date=[now.getFullYear(),...[now.getMonth()+1,now.getDate()].map(x=>String(x).padStart(2,"0"))].join("-");
  const sample={
    clients:[{id:"sample"}],properties:[{title:"Примерен имот"}],deals:[{stage:"Приключена"}],
    events:["Обаждане на клиент за оглед на апартамент","Среща за договор"].map((title,i)=>({title,client:"Демо клиент",date,from:(10+i)+":00"})),
    activities:["Добавен имот","Нов клиент","Промяна в сделка"].map((text,i)=>({text,client:"Демо клиент",at:now-i*60000}))
  };
  window.ND={ready:async()=>{},load:async k=>sample[k]||[],sb:()=>({rpc:async()=>({data:{total:12345}})}),
    say:msg=>{throw Error(msg);}};
}

async function probe(){
  const $=s=>document.querySelector(s),all=s=>[...document.querySelectorAll(s)];
  const rect=el=>el.getBoundingClientRect();
  const problems=[];
  const fail=(msg)=>problems.push(msg);
  const label=el=>el.getAttribute("aria-label")||el.innerText.trim().split("\n")[0].slice(0,25)||el.className;
  const contains=(a,b,t=1)=>b.left>=a.left-t&&b.right<=a.right+t&&b.top>=a.top-t&&b.bottom<=a.bottom+t;
  const overlap=(a,b)=>Math.min(a.right,b.right)-Math.max(a.left,b.left)>1&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>1;
  const separate=items=>items.forEach((a,i)=>items.slice(i+1).forEach(b=>{
    if(overlap(rect(a),rect(b)))fail(label(a)+" overlaps "+label(b));
  }));
  const round=n=>Math.round(n*10)/10;
  const box=el=>{const b=rect(el);return [b.x,b.y,b.width,b.height].map(round);};
  const frame=()=>new Promise(resolve=>requestAnimationFrame(resolve));
  await document.fonts.ready;
  await Promise.all(all(".tile img.ph").map(x=>x.decode()));
  await frame();await frame();
  const root=document.documentElement,stage=$("#stage"),hero=$("#top"),rail=$("#ndside"),dock=$("#nc-card-dock");
  const tiles=all("#canvas>.tile"),panels=all("#canvas>.panel"),sections=[...tiles,...panels];
  const desk=root.classList.contains("desk"),header=rect(hero);
  if(!window.NDZoomFix?.mode||!window.__ndV3Head||!window.NDRoutes||!dock)fail("Missing geometry scripts");
  if(desk?!rail||!rect(rail).width:!rect(dock).height)fail("Missing navigation");
  if(tiles.length!==4||panels.length!==4)fail("Wrong number of dashboard sections");
  if(root.scrollWidth>innerWidth+1)fail("Page wider than viewport");
  if(all(".panel .act[data-go]").length!==3||all(".panel .ev[data-go]").length!==2)fail("Sample rows not mounted");
  const inset=header.bottom-rect(tiles[0]).top;
  if(inset<1||inset>header.height*.28)fail("First row overlap with header "+round(inset)+"px");
  for(const tile of tiles.filter(t=>t.dataset.row==="1")){
    const b=rect(tile);
    if(Math.abs(b.top-rect(tiles[0]).top)>1)fail("First row not aligned");
    if(inset>=1&&!tile.contains(document.elementFromPoint(b.x+b.width/2,b.top+inset/2)))
      fail("Hero on top of "+label(tile));
  }
  const headerControls=all("#top :is(.ctrl,.avatar,.logo-link,.nd-head-nc)");
  separate([...headerControls,...sections]);
  for(const item of sections){
    const b=rect(item);
    if(b.left<(desk?rect(rail).right:0)-1||b.right>innerWidth+1||!b.height||!b.width)fail("Section outside available width: "+label(item));
  }
  for(const tile of tiles){
    const b=rect(tile);
    // Prior mobile cards measured 236 units on a 1024-unit canvas.
    if(innerWidth<1024&&b.height<236*innerWidth/1024*1.05)fail("Card still compact: "+label(tile));
    const pieces=[...tile.querySelectorAll("h3,p,.go,.ic svg")];
    separate(pieces);
    for(const piece of pieces)if(!contains(b,rect(piece)))fail("Cropped card content: "+label(tile));
  }
  for(const panel of panels){
    const parts=[...panel.querySelectorAll("h2,button,.metric,.daycard")].filter(x=>rect(x).width);
    separate(parts);
    for(const x of parts)if(!contains(rect(panel),rect(x),x.matches("h2")?2:1))fail("Control outside panel: "+label(x)+" "+box(x)+" vs "+box(panel));
  }
  for(const el of all("#top .hero-title,#top .hero-sub,.tile h3,.tile p,.panel h2,.panel .qa,.panel .pillbtn,.panel .linkbtn,.metric span,#today")){
    const owner=el.closest("#top,.tile,.panel");
    if(!rect(el).width||!rect(el).height||getComputedStyle(el).visibility==="hidden"){fail("Hidden label: "+label(el));continue;}
    const r=document.createRange(),lines=[];
    const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);
    while(walker.nextNode()){
      if(!walker.currentNode.textContent.trim())continue;
      r.selectNodeContents(walker.currentNode);
      lines.push(...r.getClientRects());
    }
    const bounds=rect(owner);
    if(!lines.length||lines.some(b=>!contains(bounds,b,2)||b.left<rect(el).left-2||b.right>rect(el).right+2))fail("Clipped label: "+label(el));
    if(owner===hero&&lines.some(b=>sections.some(section=>overlap(b,rect(section)))))fail("Header text obscured: "+label(el));
  }
  function checkCalendar(){
    const day=rect($(".daycard")), event=rect($(".panel .ev"));
    if(Math.abs(day.top-event.top)>1 || event.left-day.right>rect(panels[2]).width*.1)
      fail("Calendar entries not aligned with date");
  }
  checkCalendar();
  const stats={tiles:tiles.map(box),panels:panels.map(box),inset:round(inset)};
  // Follow the user's scroll axes only. scrollIntoView would also move overflow:hidden containers.
  const scroller=/^(auto|scroll)$/.test(getComputedStyle(stage).overflowY)?stage:document.scrollingElement;
  const footer=()=>rect(dock).height?rect(dock).top:innerHeight;
  for(const el of [...headerControls,...tiles,...all("#canvas>.panel :is(button,.metric)")]){
    let b=rect(el);
    if(b.bottom>footer()||b.top<0){
      scroller.scrollBy({top:b.y+b.height/2-footer()/2,behavior:"instant"});
      await frame(); b=rect(el);
    }
    const target=document.elementFromPoint(b.x+b.width/2,b.y+b.height/2);
    if(!target||!el.contains(target)||el.disabled||b.width<1||b.height<1)fail("Unreachable control: "+label(el));
  }
  scroller.scrollTo({top:scroller.scrollHeight,behavior:"instant"});await frame();
  const end=rect(panels.at(-1)).bottom;
  if(end>footer()+1||end<1)fail("Last panel out of reach by "+round(end-footer())+"px");
  // Check sparse data too. This is how the dashboard hides unused event rows.
  const second=all(".panel .ev")[1];
  second.style.visibility="hidden";
  await frame();await frame();
  checkCalendar();
  if(rect(second).height||Math.abs(rect($(".daycard")).bottom-rect($(".panel .ev")).bottom)>1)
    fail("Calendar reserves an empty event row");
  return {stats,problems};
}

async function render(browser,[width,height]){
  const ctx=await browser.newContext({viewport:{width,height},isMobile:width<1024,hasTouch:width<1024,reducedMotion:"reduce",serviceWorkers:"block"});
  const errors=[];
  try{
    await ctx.route("**/*",route=>{
      const req=route.request(),u=new URL(req.url()),p=path.resolve(root,"."+u.pathname);
      if(req.method()!=="GET"||u.origin!=="https://crm.test"||!p.startsWith(root+path.sep)||u.pathname.startsWith("/api/")){
        errors.push("Unexpected request "+u.pathname);return route.abort();
      }
      if(p.endsWith("/crm-data.js"))return route.fulfill({contentType:"application/javascript",body:"("+sampleData.toString()+")()"});
      if(p.endsWith(".js")&&!/\/(?:crm-(?:zoomfix|v3-head|router|ui|lux)|nd-(?:card-nav|head-logo|detail-controls|(?:home|dashboard)[\w-]*))\.js$/.test(p))
        return route.fulfill({contentType:"application/javascript",body:""});
      if(fs.existsSync(p))return route.fulfill({path:p});
      if(!["image","font","manifest"].includes(req.resourceType()))errors.push("Missing "+u.pathname);
      return route.fulfill({status:404});
    });
    const page=await ctx.newPage();
    page.on("pageerror",error=>errors.push(error.message));
    await page.goto("https://crm.test/mobile/crm/crm-nachalo.html");
    if(width===390){
      await page.addStyleTag({content:":root{--sat:47px!important;--sab:34px!important}"});
      await page.evaluate(()=>window.dispatchEvent(new Event("resize")));
    }
    await page.waitForSelector("html.nd-placed .tile",{timeout:5000});
    const {stats,problems}=await page.evaluate(probe);
    if(process.env.ND_LAYOUT_DEBUG)console.log(width,JSON.stringify(stats));
    errors.push(...problems);
  }catch(e){errors.push(e.message);}
  finally{await ctx.close();}
  return errors.length?width+"×"+height+" "+errors.join(" / "):null;
}
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});
  try{
    const failures=(await Promise.all(sizes.map(s=>render(browser,s)))).filter(Boolean);
    assert.ok(!failures.length,failures.join("\n"));
    console.log("Dashboard layout OK at "+sizes.map(s=>s.join("×")).join(", "));
  }finally{await browser.close();}
})().catch(err=>{console.error(err.message);process.exitCode=1;});
