// CHROMIUM_PATH=/path/to/chrome node tests/crm-card-sections.cjs
// Test native CRM readers with a local-only data source. No remote requests.
'use strict';
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {localOnly}=require('./crm-detail-layout.cjs');
const sections={
  klienti:'Срещи',brokeri:'Роли',sdelki:'Финанси',kalendar:'Свързани записи',
  kompanii:'Описание',naemi:'Наем и договор',poshta:'Адреси',nc:'Апартаменти',
  dogovori:'Информация',inquiry:'Документи'
};

function fixtures(route) {
  const p=new URL(route.request().url()).pathname;
  const js=body=>route.fulfill({ contentType:"application/javascript",body });
  if(p.endsWith("/crm-inquiries.js")) return route.fulfill({path:require.resolve("../mobile/crm/crm-inquiries.js")});
  if(p.endsWith("/ted-store.js")) return js(`
    window.TedStore={
      ext:()=>"txt",supported:()=>true,
      archive:async()=>({docs:[],rows:[{key:"doc",id:"doc",title:"Договор за наем",
        section:"contracts",date:"2026-12-30",source:"contract",type:"Договор"}]}),
      load:async()=>({title:"Договор за наем",text:"Примерен текст за преглед на документ."})
    }`);
  if(p.endsWith("/crm-nc-staff.js")) return js(`
    NC.boot({mode:"staff",project:async()=>({
      project:{id:"project",key:"project",title:"Градини",stage:"rough",city:"Шумен",
        status:"draft",description:"Жилищен комплекс",data:{},advantages:[]},
      buildings:[],floors:[],units:[],cover:null,gallery:[],files:[],models:{},tours:{}
    }),list:async()=>[]})`);
  return localOnly(route);
}

async function run(browser,name,[width,height]) {
  const ctx=await browser.newContext({viewport:{width,height},isMobile:width<1024,hasTouch:width<1024,
    reducedMotion:"reduce",serviceWorkers:"block"});
  try {
    await ctx.route("**/*",fixtures);
    const page=await ctx.newPage(), errors=[];
    page.setDefaultTimeout(45000);
    page.on("pageerror",err=>errors.push(err.message));
    const target=name==="inquiry"?"nachalo":name;
    const suffix=({kalendar:"#ev",poshta:"#mail",nc:"?p=project",dogovori:"#contracts"})[name]||"";
    page.on("pageerror",err=>console.log(name,err.stack?.slice(0,250)));
    await page.goto("https://crm.test/mobile/crm/crm-"+target+".html"+suffix,{timeout:45000});
    if(name==="inquiry")await page.evaluate(()=>NDInquiries.card({name:"Анна",email:"anna@example.invalid",payment:{from:200,to:300,loan:24000,years:10},property:{code:"25",title:"Апартамент"},docs:[{label:"Договор",status:"ok"}]}));
    if(name==="dogovori")await page.locator(".dh-item").first().click();
    const card=page.locator(name==="sdelki"?"button.nd-net":".ndp-card").first();
    if(!["kalendar","nc","dogovori","poshta","inquiry"].includes(name))await card.click();
    const sel={container:'[data-pc-card="'+name+'"]',tabs:".pc-head .pc-tabs",close:".pc-top .pc-close"};
    await page.locator(sel.container).waitFor({state:"visible"});
    await page.waitForFunction(s=>document.querySelector(s+" .pc-photo")?.naturalWidth>0,sel.container);
    await page.evaluate(()=>document.fonts.ready);
    await page.locator(sel.tabs).scrollIntoViewIfNeeded();
    const test=await page.evaluate(s=>{
      const root=document.querySelector(s.container);
      const tabs=root.querySelector('.pc-tabs');
      const heading=[...root.querySelectorAll('#mc-dt,.mtitle,.nr-summary>header strong,.nc-readhead h3,.nc-readhead h4,.v3-st,.od-mail,.ndg-h,.dh-caption h2')].find(el=>el.offsetWidth>0);
      if(!heading)throw Error('Missing heading');
      const label=heading.getBoundingClientRect();
      if(label.height>118||!label.height)throw Error('Heading size '+label.height);
      if(root.scrollWidth>root.clientWidth+2)throw Error('Content overflow '+root.scrollWidth+' / '+root.clientWidth);
      if(getComputedStyle(tabs).position!=='sticky')throw Error('Missing sticky tabs');
      if(!root.querySelector('.pc-photo')?.naturalWidth)throw Error('Missing photo');
      if(!getComputedStyle(root).getPropertyValue('--detail-shadow'))throw Error('Missing section style');
      return Math.round(label.height);
    },sel);
    const tab=page.locator(sel.tabs+' .pc-tab');
    const which=sections[name];
    if(name==="klienti"){
      const preview=page.locator('#nc-note-text');
      const height=async()=>Math.round((await preview.boundingBox()).height);
      assert.equal(await height(),93);
      assert.equal(await page.locator('#m-acts,#m-prefs,.m-act,.m-prefs').count(),0);
      assert.doesNotMatch(await page.locator(sel.tabs).innerText(),/Предпочитания|Активност/);
      assert.equal(await page.locator('#mc-grid .lx-cell').count(),3);
      await preview.press('Enter');
      assert.ok(await height()>200);
      await preview.press('Space');
      assert.equal(await height(),93);
      const text=await preview.textContent();
      await page.locator('#nc-note-edit').click();
      await page.fill('#m-notes','Тест на незаписани промени');
      await tab.filter({hasText:which}).first().click();
      assert.ok(await page.locator('#m-notes').isVisible());
      await page.click('#mc-cancel');
      assert.equal(await preview.textContent(),text);
      await page.evaluate(()=>{window.ND.put=async(key,record)=>{if(key==='clients')window.saved=record.notes;return record}});
      await page.locator('#nc-note-edit').click();
      await page.fill('#m-notes','Нова бележка');
      await page.click('#m-nsave');
      await preview.waitFor();
      assert.equal(await preview.textContent(),'Нова бележка');
      assert.equal(await page.evaluate(()=>window.saved),'Нова бележка');
    }
    await tab.filter({hasText:which}).first().click({timeout:9000});
    await page.locator(sel.tabs+" [aria-current=true]").filter({hasText:which}).waitFor();
    const reader=page.locator(sel.container);
    if(name==="klienti"){
      await reader.locator('#m-tabhost').waitFor();
      assert.ok(!await reader.locator('#m-fwrap').isVisible());
    }else if(name!=="nc"){
      await reader.locator('[data-pc-selected]').waitFor({state:'visible',timeout:3000});
      assert.equal(await reader.locator('[data-pc-inactive]:visible').count(),0);
    }
    const current=await reader.locator(".pc-tab[aria-current=true]").textContent();
    assert.equal(current.trim(),which);
    await tab.first().click({timeout:9500});
    if(name==="klienti")await reader.locator('#m-fwrap').waitFor();
    await reader.locator('[data-pc-inactive]').first().waitFor({state:'detached'});
    assert.equal(await reader.locator('[data-pc-inactive]').count(),0);
    await page.locator(sel.close).click({timeout:8500});
    await reader.waitFor({state:'hidden',timeout:4500});
    assert.deepEqual(errors,[]);
    console.log('PASS',name,test,which);
  } finally { await ctx.close(); }
}

(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});
  try {
    for(const name of Object.keys(sections)) await run(browser,name,[390,844]);
  } finally { await browser.close(); }
})().catch(err=>{console.error(err.message);process.exitCode=1;});
