// CHROMIUM_PATH=/path/to/chrome node tests/crm-suite-nav.cjs
// Test each route with and without the new stylesheet. All requests stay local.
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const root = path.resolve(__dirname, "..");
const pages = fs.readdirSync(path.join(root, "mobile/crm")).filter(f => /^crm-.*\.html$/.test(f));
const sizes = [[320,667],[390,844],[768,1024],[1366,800]];

function sampleData() {
  const db = {
    from(){ return this; }, select(){ return this; }, order(){ return this; },
    limit:async()=>({data:[]}), rpc:async()=>({data:{total:0}})
  };
  window.ND = {
    ready:async()=>{}, load:async()=>[], fileUrls:async()=>({}), busy(){}, say(){},
    pref:async(k,fallback)=>fallback, sb:()=>db, token:async()=>"local"
  };
}

// Preserve real geometry and icon paths along with the colors, typography and effects.
function snapshot(selector) {
  const el = document.querySelector(selector);
  const props = "display position zIndex visibility pointerEvents opacity background border borderRadius boxShadow color font textShadow letterSpacing padding gap transform filter backdropFilter fill stroke strokeWidth".split(" ");
  const style = s => props.map(k => s[k]);
  const nodes = [el,...el.querySelectorAll("*")].filter(e => e.getClientRects().length);
  return nodes.map(e => {
    const {x,y,width,height} = e.getBoundingClientRect();
    const before = getComputedStyle(e,"::before");
    return [
      e.localName,e.getAttribute("d"),e.getAttribute("aria-current"),e.getAttribute("href"),
      e.matches("button,a,h2,h3") ? e.innerText : null,
      [x,y,width,height],style(getComputedStyle(e)),
      before.content==="none" ? null : style(before),
      e.matches("dialog") ? style(getComputedStyle(e,"::backdrop")) : null
    ];
  });
}

async function probe(browser,file,[width,height],enabled) {
  const phone = width<1024;
  const ctx = await browser.newContext({ viewport:{width,height}, isMobile:phone, hasTouch:phone,
    serviceWorkers:"block", reducedMotion:"reduce" });
  try {
    await ctx.route("**/*",route=>{
      const req=route.request(), url=new URL(req.url()), p=path.resolve(root,"."+url.pathname);
      if(req.method()!=="GET" || url.origin!=="https://crm.test" || !p.startsWith(root+path.sep) || url.pathname.startsWith("/api/"))
        return route.abort();
      if(!enabled && (p.endsWith("/nd-suite.css") || p.endsWith("/nd-record-card.css"))) return route.fulfill({ contentType:"text/css", body:"" });
      if(!enabled && p.endsWith("/nd-record-card.js")) return route.fulfill({ contentType:"application/javascript",body:"" });
      if(p.endsWith("/crm-data.js")) return route.fulfill({ contentType:"application/javascript",body:"("+sampleData.toString()+")()" });
      if(p.endsWith(".js") && !/\/(?:crm-(?:zoomfix|v3-head|router|ui|lux|inquiries|imoti-tabs|klienti-tabs|kal-types|record-write)|nd-(?:card-nav|listing-card|head-logo|detail-controls|record-card))\.js$/.test(p))
        return route.fulfill({ contentType:"application/javascript",body:"" });
      if(fs.existsSync(p) && fs.statSync(p).isFile()) return route.fulfill({path:p});
      return route.fulfill({status:404});
    });
    const page=await ctx.newPage(), errors=[];
    page.setDefaultTimeout(5000);
    page.on("pageerror",e=>errors.push(e.message));
    await page.goto("https://crm.test/mobile/crm/"+file);
    for (const css of ["nd-suite.css","nd-record-card.css"]) {
      const loaded=await page.evaluate(name=>[...document.styleSheets].some(s=>s.href?.includes("/"+name) && s.cssRules.length),css);
      assert.equal(loaded,enabled,"Unexpected "+css+" state");
    }
    const bar=phone?"#nc-card-dock":"#ndside";
    const menu=phone?"#nc-card-sheet":"#ndside .sb-sub";
    const toggle=page.locator(bar+(phone?' [aria-controls="nc-card-sheet"]':' .sb-dd'));
    await toggle.waitFor({state:"visible"});
    await page.evaluate(()=>document.fonts.ready);
    assert.equal(await page.locator(bar+(phone?" > button":" .nv")).count(),phone?5:9);
    const closed=await page.evaluate(snapshot,bar);
    assert.ok(closed.length>5);
    if(phone) {
      const covered=await page.locator(bar+" > button").evaluateAll(items=>items.filter(b=>{
        const {left,top,width,height}=b.getBoundingClientRect();
        return width<1 || height<1 || !b.contains(document.elementFromPoint(left+width/2,top+height/2));
      }).map(b=>b.innerText));
      assert.deepEqual(covered,[],"Obscured dock button");
    }
    await toggle.click();
    await page.locator(menu).waitFor({state:"visible"});
    await page.waitForFunction(()=>[...document.getAnimations()].every(a=>a.effect.getTiming().iterations===Infinity || a.playState!=="running" || !a.effect.target.closest("#ndside,#nc-card-sheet")));
    assert.equal(await toggle.getAttribute("aria-expanded"),"true");
    assert.equal(await page.locator(menu+(phone?" .sheet-groups button":" a")).count(),phone?(file==="crm-chat.html"?17:18):4);
    const opened=await page.evaluate(snapshot,menu);
    if(phone) {
      const last=page.locator(menu+" .sheet-groups button").last();
      await last.scrollIntoViewIfNeeded();
      assert.ok(await last.evaluate(b=>{
        const r=b.getBoundingClientRect();
        return b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
      }),"Last menu item unreachable");
    }
    if(phone) await page.locator(menu+" header button").click();
    else await page.keyboard.press("Escape");
    await page.locator(menu).waitFor({state:"hidden"});
    await page.locator(bar+' [aria-expanded="false"]').waitFor({state:"visible"});
    assert.deepEqual(errors,[]);
    return {closed,opened};
  } finally { await ctx.close(); }
}

(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});
  const failures=[];
  try {
    for(const size of sizes) {
      const queue=pages.slice();
      await Promise.all([1,2].map(async()=>{
        while(queue.length) {
          const file=queue.shift();
          try {
            const [off,on]=await Promise.all([false,true].map(flag=>probe(browser,file,size,flag)));
            assert.deepEqual(on,off);
          } catch(e) { failures.push(file+" "+size.join("×")+" "+e.message.slice(0,600)); }
        }
      }));
    }
    assert.ok(!failures.length,failures.join("\n"));
    console.log("Navigation and menus unchanged on "+pages.length+" pages at "+sizes.map(s=>s.join("×")).join(", "));
  } finally { await browser.close(); }
})().catch(e=>{console.error(e.message);process.exitCode=1;});
