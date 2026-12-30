// CHROMIUM_PATH=/path/to/chrome node tests/crm-list-batches.cjs
// No test account or network. Exercise the real two-group client and property lists.
'use strict';
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const { localOnly } = require('./crm-detail-layout.cjs');

function sample() {
  const calls = window.calls = [];
  const clients = Array.from({length:32},(_,i)=>({
    id:'c'+i, name:'Профил '+i, num:i+1, cat:i%2?'sales':'rent', phone:'0000000',
    city:'Шумен', type:'Апартамент', source:'Стар източник', payment:'Кредит', budget:150000
  }));
  const properties = clients.map((c,i)=>({
    id:'p'+i, title:'Имот '+i, deal:i%2?'sale':'rent', num:i+1, city:c.city,
    status:'Активен',type:c.type,price:150000,photo:'assets/card-properties.webp'
  }));
  const user={id:'staff',name:'Тест'};
  window.ND = {
    ready:async()=>user, broker:()=>user, user:()=>user, say(){}, busy(){}, sync:async()=>{},
    pref:async(k,f)=>f, load:async k=>{calls.push(k);return ({clients,properties})[k]||[]},
    fileUrl:async()=>properties[0].photo, fileUrls:async()=>({}),
    sb:()=>({from(){return this},select(){return this},order(){return this},limit:async()=>({data:[]}),rpc:async()=>({data:[]})})
  };
}
async function check(browser,key) {
  const ctx=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:'block'});
  try {
    await ctx.route('**/*',route=>new URL(route.request().url()).pathname.endsWith('/crm-data.js')?
      route.fulfill({contentType:'application/javascript',body:'('+sample.toString()+')()'}):localOnly(route));
    const page=await ctx.newPage(),errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.goto('https://crm.test/mobile/crm/crm-'+key+'.html');
    const card=page.locator('article.ndp-card'),client=key==='klienti';
    await card.first().waitFor();
    assert.ok(await card.count()<32,'Initial render must be bounded');
    if(client) {
      const field=page.locator('#q-sales');
      await field.fill('Профил 31');
      await page.waitForFunction(()=>document.querySelectorAll('.ndp-card').length===1);
      assert.equal(await card.first().getAttribute('data-id'),'c31');
      await field.fill('няма резултати');
      await page.waitForFunction(()=>!document.querySelector('.ndp-card'));
      await field.fill('');
      await card.first().waitFor();
    } else {
      const group=page.locator('.ish').first();
      await group.click();
      assert.equal(await page.locator('#list-sale').isVisible(),false);
      await group.click();
    }
    const before=await card.count();
    await page.locator('.nd-list-more').first().scrollIntoViewIfNeeded();
    await page.waitForFunction(n=>document.querySelectorAll('.ndp-card').length>n,before);
    const ids=await page.evaluate(()=>{
      for(let n=0;n<10;n++)document.querySelector('.nd-list-more')?.click();
      return Array.from(document.querySelectorAll('.ndp-card'),c=>c.dataset.id);
    });
    assert.equal(ids.length,32);
    assert.equal(new Set(ids).size,32);
    await page.locator('[data-id="'+(client?'c31':'p31')+'"] .ndp-card-open').click();
    await page.locator(client?'#mwin .pc-top':'#pwin .lx-top').waitFor();
    assert.equal(await page.locator('.ndw-float,.ndp-expanded').count(),0);
    if(client) {
      await page.locator('#mc-total').click();
      await page.locator('#k-budget').waitFor();
      assert.equal(await page.inputValue('#k-pay'),'Кредит');
      assert.equal(await page.inputValue('#k-source'),'Стар източник');
      assert.ok(!await page.evaluate(()=>window.calls.includes('activities')));
    }
    assert.deepEqual(errors,[]);
    console.log('PASS',key,'pagination, filtering, single record view');
  } finally {await ctx.close()}
}
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});
  try {for(const key of ['klienti','imoti'])await check(browser,key)}
  finally {await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
