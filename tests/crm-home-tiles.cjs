// Dashboard layout check. Only static resources are used. No account data or server calls.
const assert=require("node:assert/strict");
const { chromium }=require("playwright");
const path=require("node:path"),fs=require("node:fs");
const root=path.resolve(__dirname,"..");
async function render(browser,width,height){
  const ctx=await browser.newContext({viewport:{width,height},deviceScaleFactor:width<600?2:1, reducedMotion:"reduce"});
  try {
    await ctx.route("**/*",route=>{
      const req=route.request(),u=new URL(req.url()),p=path.resolve(root,"."+u.pathname);
      if(u.origin!=="https://crm.test"||!p.startsWith(root+path.sep))return route.abort();
      if(u.pathname.endsWith(".js")&&!/\/(?:crm-(?:zoomfix|v3-head|router)|nd-card-nav)\.js$/.test(p))return route.fulfill({contentType:"application/javascript",body:""});
      if(!fs.existsSync(p))return route.fulfill({status:404});
      return route.fulfill({path:p});
    });
    const page=await ctx.newPage();
    await page.goto("https://crm.test/mobile/crm/crm-nachalo.html");
    await page.waitForSelector('html.nd-placed .tile',{timeout:5000});
    await page.evaluate(async()=>{await document.fonts.ready;await Promise.all([...document.querySelectorAll('.tile .ph')].map(img=>img.decode()));await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))});
    const tiles=await page.locator('#canvas>.tile').evaluateAll(all=>all.map(t=>{
      const rect=e=>{let {x,y,width,height}=e.getBoundingClientRect();return [x,y,width,height].map(n=>Math.round(n*10)/10)};
      const get=s=>t.querySelector(s);
      return {box:rect(t),name:get('h3').innerText,href:t.dataset.href||t.dataset.msg,photo:rect(get('.ph')),title:rect(get('h3')),caption:rect(get('p')),right:rect(get('.go')),icon:rect(get('.ic svg')),fade:getComputedStyle(get('.ph')).maskImage.includes("linear-gradient"),bg:getComputedStyle(t).backgroundImage.includes('radial-gradient'),overflow:get('p').scrollWidth-get('p').clientWidth};
    }));
    if(process.env.TILE_CAPTURE){
      let [x,y]=tiles[0].box,[a,b,w,h]=tiles[3].box;
      console.log(width,JSON.stringify(tiles[0]),tiles.map(t=>t.overflow));
      await page.screenshot({clip:{x:x-3,y:y-3,width:a+w-x+6,height:b+h-y+6},path:path.join(process.env.TILE_CAPTURE,"tiles-"+width+".png")});
    }
    assert.deepEqual(tiles.map(t=>t.name),['Клиенти','Имоти','Сделки','Огледи']);
    assert.deepEqual(tiles.map(t=>t.href),['crm-klienti.html','crm-imoti.html','crm-sdelki.html','crm-kalendar.html']);
    for(const t of tiles){
      const [x,y,w,h]=t.box;
      assert.ok(t.fade&&t.bg&&t.photo[2]>w*.95&&t.photo[3]>=h*.46,width+': photo');
      assert.ok(t.overflow<2,width+': '+t.name+' caption overflow '+t.overflow);
      assert.ok(x>=0&&x+w<=width+1&&t.title[1]+t.title[3]<=t.caption[1]+1,width+': title or position');
      for(const rect of [t.title,t.caption,t.icon,t.right]){
        assert.ok(rect[0]>=x-1&&rect[1]>=y-1&&rect[0]+rect[2]<=x+w+1&&rect[1]+rect[3]<=y+h+1,width+': control cropped');
      }
      assert.ok(t.caption[0]+t.caption[2]<t.right[0]&&t.icon[1]+t.icon[3]<t.title[1],width+': text collision');
    }
    assert.ok(tiles[0].box[1]+tiles[0].box[3]<tiles[2].box[1]&&tiles[0].box[0]+tiles[0].box[2]<tiles[1].box[0]);
  }finally{await ctx.close();}
}
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});
  const screens=[[320,667],[390,844],[430,932],[768,1024],[1024,768],[1366,800],[1920,1080]];
  try{
    const out=await Promise.allSettled(screens.map(([w,h])=>render(browser,w,h)));
    const errors=out.filter(r=>r.status==='rejected').map(r=>r.reason.message);
    assert.deepEqual(errors,[]);
    console.log("Dashboard tiles OK at",screens.map(s=>s[0]).join(", "));
  }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
