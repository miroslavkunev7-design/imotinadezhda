// Standalone offline Playwright regression check for Ted / Dot settings.
process.chdir(require("node:path").resolve(__dirname,".."));
const {chromium}=require('playwright'),fs=require('fs'),assert=require('assert/strict');
const source=fs.readFileSync('mobile/ted-desk.mjs','utf8');
const modules=['ted-plugin-icons','ted-plugins'].map(name=>fs.readFileSync('mobile/'+name+'.mjs','utf8')
  .replace(/^import .*$/gm,'').replace(/^export function /gm,'function ')).join('\n');
const js=modules+'\n'+source.slice(source.indexOf('function tgSettings('),source.indexOf('  function tdaNode(')),css=fs.readFileSync('mobile/ted-desk.css','utf8');
(async()=>{
 const b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});
 try{
 await Promise.all([320,390,800].map(async w=>{
 const page=await b.newPage({viewport:{width:w,height:820}});
 page.setDefaultTimeout(4000);
 const errors=[];
 let deleted=false,requests=[],personal={meta:{status:'off'},telegram:{status:'off'},mcp:{status:'off',items:[]},hooks:{status:'off',items:[]}};
 page.on('pageerror',err=>errors.push(err.message));
 await page.route('**/*',r=>{
  const u=new URL(r.request().url()),a=u.searchParams.get('action');
  if(u.host!=='ted.test')return r.abort();
  if(u.pathname==='/')return r.fulfill({contentType:'text/html',body:'<!doctype html><meta charset="utf-8"><style>body{padding:10px 8px;margin:0;background:#11243a url(/bg.webp) center center/cover no-repeat fixed;min-height:100vh}dialog{position:relative;max-width:720px;width:calc(100% - 24px);top:0;background:#0b1528de;border-radius:22px;border:1px solid #ffffff44;backdrop-filter:blur(16px);color:white;padding:8px}h2{font:600 19px system-ui;margin:11px 15px 20px}#root{max-height:680px;overflow:auto}'+css+'</style><dialog open><h2>Настройки</h2><div id="root"></div></dialog>'});
  if(u.pathname==='/bg.webp')return r.fulfill({status:204});
  if(u.pathname==='/api/voice'){
  assert.equal(u.searchParams.get('fn'),'connectors');assert.equal(r.request().headers().authorization,'Bearer fixture');
  const data=r.request().postDataJSON(), act=data.action;
  requests.push(act);
  assert(!('user_id' in data));let payload={ok:true};
  switch(act){
   case 'list':Object.assign(payload,personal);break;
   case 'meta.connect':if(data.token==='invalid-secret')return r.fulfill({json:{ok:false,error:'test invalid-secret'}});assert.equal(data.token,'testsecret');personal.meta={status:'choose',choose:[{id:'one',name:'Фирмен профил 1'},{id:'two',name:'Фирмен профил 2'}]};break;
   case 'meta.select':personal.meta={status:'connected',page:{id:data.page_id,instagram:{username:'testpage'}},account:'Фирмен профил 1'};break;
   case 'meta.disconnect':personal.meta={status:'off'};break;
   case 'tg.connect':assert.equal(data.token,'testsecret');payload.bot={id:'123'};personal.telegram={status:'connected',account:'@testbot',bot:payload.bot};break;
   case 'tg.find_chat':personal.telegram.chat={title:'Примерен чат'};break;
   case 'tg.disconnect':personal.telegram={status:'off'};break;
   case 'hooks.add':assert.equal(data.url,'https://test.invalid/testsecret');payload.hook={id:'h1',name:data.name};personal.hooks={status:'connected',items:[payload.hook]};break;
   case 'mcp.add':assert.equal(data.header_value,'testsecret');payload.server={id:'m1',name:data.name,tools:['a','b']};personal.mcp={status:'connected',items:[payload.server]};break;
   case 'hooks.remove':case 'mcp.remove':personal[act.split('.')[0]]={status:'off',items:[]};break;
   case 'check':break;
   default:throw Error('forbidden '+act);
  }
  return r.fulfill({json:payload})
 }
 if(!a)return r.abort();
  assert.equal(r.request().headers().authorization,'Bearer fixture');
  requests.push([a,r.request().method()]);
  if(a==='core_connectors')return r.fulfill({json:{ok:true,env:{google:true,oauth_secret:true},connected:[{provider:'calendar',connected:true,scopes:['https://www.googleapis.com/auth/calendar.events','https://www.googleapis.com/auth/calendar.readonly']},{connected:false,provider:'notion'}]}});
  if(a==='memories'&&r.request().method()==='DELETE'){deleted=true; return r.fulfill({json:{ok:true}})}
  if(a==='memories')return r.fulfill({json:{ok:true,memories:deleted?[]:[{content:'Винаги отговаряй на български. <body onload=bad()>',kind:'preference',id:'test',created_at:'2026-01-02T18:09:10Z'}]}});
  return r.abort();
 });
 await page.goto('https://ted.test/');
 await page.addScriptTag({content:js+`
 window.n8nSkill='n8n';window.skill='chat';window.inCrmPath=()=>true;window.curModel=()=>({name:'Демо модел'});window.token=async()=>'fixture';window.prefs={enterSend:true,showActions:true,voice:'male',style:'calm',autoSpeak:'voice'};window.VOICES=[{id:'male',name:'Мъжки глас'},{id:'female',name:'Женски глас'}];window.STYLES=[['calm','Спокоен'],['slow','Бавен']];window.savePrefs=()=>{};window.previewVoice=(v)=>window.v=v;
 window.owner=true;window.ctx={computer:s=>window.computer=s,isOwner:()=>window.owner,toast:s=>window.toast=s,legacy:s=>window.legacy=s,custom:{},save:()=>window.saved=true, open:s=>window.view=s};tgSettings(document.querySelector('#root'),ctx,'general');`});
 async function check(key){
  const size=await page.evaluate(()=>[document.getElementById('root'),document.querySelector('.tgs-pane')].map(e=>[e.scrollWidth,e.clientWidth]));
  if(size.some(([sw,cw])=>sw-cw>1))throw Error('overflow '+w+' '+key+' '+JSON.stringify(size));
  if(key==='apps'||key==='mcp-form')await page.screenshot({path:'/tmp/dnc-tg-'+key+w+'.png'})
 }
 const nav=key=>page.locator('[data-tgs-section='+key+']').click();
 const click=label=>page.getByRole('button',{name:label,exact:true}).click();
 await check('general');
 await page.locator('.tgs-switch').first().click();await page.locator('.tgs-slider').fill('64');await click('Избери');
 assert.deepEqual(await page.evaluate(()=>[ctx.custom.big,ctx.custom.bgDim,window.legacy]),[true,.64,'model']);
 await nav('personalization');await check('personalization');
 await page.locator('input.tgs-input').fill('Тест');await page.locator('textarea').fill('Пиши ясно');await page.locator('select').selectOption({index:2});await click('Запази');
 assert.deepEqual(await page.evaluate(()=>[ctx.custom.nick,ctx.custom.instructions,ctx.custom.tone]),['Тест','Пиши ясно','Приятелски']);
 await nav('voice');await check('voice');await page.locator('select').first().selectOption('female'); await click('Прослушай');assert.equal(await page.evaluate(()=>window.v),'female');
 await nav('data');await check('data');await click('Експорт');assert.equal(await page.evaluate(()=>window.view),'export');
 await nav('memory');await page.locator('.tgs-item').waitFor();await check('memory');
 assert.equal(await page.locator('.tgs-text').innerText(),'Винаги отговаряй на български. <body onload=bad()>');
 page.once('dialog',d=>d.dismiss());await click('Изтрий');assert.equal(deleted,false);
 page.once('dialog',d=>d.accept());await click('Изтрий');await page.getByText('Маршал все още няма запазени спомени.').waitFor();assert.equal(deleted,true);
 await nav('apps');await page.locator('[data-provider=calendar] summary').click();await check('apps');
 assert.equal(await page.locator('[data-provider] .tgs-actions :is(svg,img)').count(),16);
 const driveImages=page.locator('[data-provider=drive] .tgs-actions img,button[title*="Google Drive"] img');
 await driveImages.first().evaluate(img=>img.decode());
 assert.deepEqual(await driveImages.evaluateAll(images=>images.map(img=>[img.naturalWidth,img.naturalHeight])),[[128,128],[128,128]]);
 assert.equal(await page.locator('[data-provider]').filter({hasText:'Запазена връзка'}).count(),1);
 assert.equal(await page.locator('[data-provider=calendar]').getByText('https://www.googleapis.com/auth/calendar.events').count(),1);
 assert.equal(await page.locator('[data-provider=notion]').getByText('Свържи',{exact:true}).count(),1);
 await page.locator('.tgs-service').first().waitFor();
 await click('Google Диск');assert.equal(await page.evaluate(()=>window.computer),'https://drive.google.com/');
 await click('Настройки');assert.equal(await page.evaluate(()=>window.view),'mail');
 await click('Отвори');assert.equal(await page.evaluate(()=>window.view),'computer');
 const confirm=async(locator,ok=true)=>{page.once('dialog',d=>ok?d.accept():d.dismiss());await locator.click();await page.locator('.tgs-connections:not([inert]):has(> .tgs-service:not([data-provider]))').waitFor()};
 const services=page.locator('.tgs-service:not([data-provider])');
 async function attempt(i){
  const card=services.nth(i), btn=name=>card.getByRole('button',{name,exact:true});
  await btn(i<2?'Свържи':'Добави').click();
  const inputs=card.locator('input');
  if(i<2)await inputs.first().fill('testsecret');
  else {await inputs.nth(0).fill(i===2?'Автоматизация':'MCP връзка');await inputs.nth(1).fill('https://test.invalid/testsecret')}
  if(i===3){await card.locator('select').selectOption('header');await inputs.nth(2).fill('X-Test');await inputs.nth(3).fill('testsecret');await check('mcp-form')}
  const save=i===2?'Запази':'Провери и запази';
  if(i===0){await confirm(btn(save),false);assert.equal(await inputs.first().inputValue(),'');assert(!requests.includes('meta.connect'));await inputs.first().fill('testsecret');}
  await confirm(btn(save)); 
  if(i===0){await confirm(btn('Фирмен профил 1'));await confirm(btn('Провери'))}
  if(i===1)await confirm(btn('Намери чата'));
  await btn('Премахни').waitFor();
  assert.equal(await page.evaluate(()=>document.body.innerText.includes('testsecret')||JSON.stringify(localStorage).includes('testsecret')),false);
 }
 for(let i=0;i<4;i++)await attempt(i);
 for(let i=0;i<4;i++)await confirm(services.nth(i).getByRole('button',{name:'Премахни'}));
 
 assert.equal(await page.locator('.tgs-linked').count(),0);
 await services.nth(0).getByRole('button',{name:'Свържи'}).click();await services.nth(0).locator('input').fill('invalid-secret');await confirm(services.nth(0).getByRole('button',{name:'Провери и запази'}));
 await page.locator('.tgs-error').waitFor();
 assert.equal(await page.evaluate(()=>document.body.innerText.includes('invalid-secret')||JSON.stringify(localStorage).includes('invalid-secret')),false);
 assert.equal(await services.nth(0).locator('input').inputValue(),'');
 await click('Отказ');
 await services.nth(2).getByRole('button',{name:'Добави'}).click();
 const hookInputs=services.nth(2).locator('input');
 await hookInputs.nth(0).fill('Непозволен HTTP');
 await hookInputs.nth(1).fill('http://test.invalid/testsecret');
 const before=requests.length;
 await services.nth(2).getByRole('button',{name:'Запази'}).click();
 assert.equal(requests.length,before);
 assert.equal(await hookInputs.nth(1).inputValue(),'');
 await click('Отказ');
 await page.evaluate(()=>window.owner=false);
 const nr=requests.length;await click('Обнови списъка');assert.equal(nr,requests.length);
 assert.deepEqual(errors,[]);
 console.log('PASS',w,requests);
 await page.close();
 }));
 }finally{await b.close()}
})();
