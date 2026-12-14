'use strict';
// node tests/receipt-editor.cjs — Playwright, Chromium, no server or real ID required.
const test=require('node:test');
const assert=require('node:assert/strict');
const {join}=require('node:path');
const {chromium}=require('playwright');
const {deposit}=require('../api/_contract-templates.js');
const crm=join(__dirname,'../mobile/crm');

async function open(page,device=false){
  await page.context().route('**/*',route=>{
    const url=new URL(route.request().url());
    if(url.origin!=='https://test.invalid')return route.abort();
    if(url.pathname==='/mobile/nd-brand.css')return route.fulfill({path:join(crm,'../nd-brand.css')});
    if(url.pathname==='/mobile/crm/editor')return route.fulfill({contentType:'text/html',body:
      '<meta name="viewport" content="width=device-width,initial-scale=1"><main id="dhost" class="dh-editor"></main>'});
    if(device&&/^\/mobile\/(?:crm\/contract-local\.js$|vendor\/ocr-0\.11\.0\/[\w.-]+$)/.test(url.pathname))
      return route.fulfill({path:join(crm,'../..',url.pathname)});
    return route.abort();
  });
  await page.goto('https://test.invalid/mobile/crm/editor');
  await page.evaluate(({template,device})=>{
    window.NDUI={};
    window.ND={ready:async()=>{},token:async()=>'test',say:message=>{throw Error(message)},
      newId:()=>'sample',upload:async(path,file)=>{window.saved=await file.text()},
      put:async(table,row)=>{window.row=row},fileUrl:async()=>'https://test.invalid/saved'};
    const load=window.fetch;
    window.fetch=async (url,options)=>{
      if(device&&url instanceof URL&&url.pathname.endsWith('/bul.traineddata.gz'))return load(url,options);
      if(url==='https://test.invalid/saved')return new Response(window.saved);
      if(url!=='/api/assistant')throw Error('Unexpected request');
      const body=JSON.parse(options.body);
      if(body.action==='contract_template')return Response.json({ok:true,text:template,readOnDevice:device});
      window.scan=body;
      return new Promise(resolve=>{window.reply=(json,status)=>{window.reply=null;resolve(Response.json(json,{status}))}});
    };
  },{template:deposit,device});
  for(const name of ['../nd-brand','ted-draft','contract-panel'])await page.addStyleTag({path:join(crm,name+'.css')});
  for(const name of ['crm-contracts','ted-letter','contract-layout','ted-store','contract-panel','ted-draft'])
    await page.addScriptTag({path:join(crm,name+'.js')});
  await page.evaluate(()=>TedDraft.open(null,{inline:document.querySelector('#dhost'),section:'receipts'}));
  await page.click('.dc-start');
  await page.click('[data-kind=deposit]');
  await page.waitForSelector('.dc-property[contenteditable="plaintext-only"]');
}

async function attach(page,labels){
  for(const side of ['front','back']){
    const data=await page.evaluate(label=>{
      const c=document.createElement('canvas'),g=c.getContext('2d');
      c.width=1450;c.height=900;
      g.fillStyle='white';g.fillRect(0,0,c.width,c.height);
      g.fillStyle='#111';g.font='44px DejaVu Sans';
      label.split('\n').forEach((line,i)=>g.fillText(line,40,70+i*88));
      return c.toDataURL().split(',')[1];
    },labels?.[side]||side);
    const area=page.locator('[data-photo="'+side+'"]');
    await area.locator('input').setInputFiles({name:side+'.png',mimeType:'image/png',buffer:Buffer.from(data,'base64')});
    await area.locator('.dc-thumb img').waitFor();
  }
}

test('All 13 dotted fields allow typing and clearing and stay printable on A4',async t=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:1366,height:768}});
  await open(page);
  const fields=page.locator('.dc-layout [data-slot]');
  assert.equal(await fields.count(),13);
  const original=await page.inputValue('.td-text');
  for(const field of await fields.all()){
    const dots=()=>field.evaluate(el=>getComputedStyle(el,'::before').content.includes('.......'));
    assert.ok(await dots());
    await field.click();
    await page.keyboard.insertText('17');
    assert.equal(await field.textContent(),'17');
    assert.equal(await dots(),false);
    await page.keyboard.press('Control+a');await page.keyboard.press('Backspace');
    assert.ok(await dots());
    assert.equal(await page.inputValue('.td-text'),original);
  }
  const [print]=await Promise.all([page.waitForEvent('popup'),page.click('[data-b=print]')]);
  await print.emulateMedia({media:'print'});
  const visible=await print.locator('.dc-empty').evaluateAll(nodes=>nodes.filter(el=>getComputedStyle(el,'::before').content.includes('.......')).length);
  assert.equal(visible,13);
  const pdf=await print.pdf({preferCSSPageSize:true,printBackground:false});
  assert.equal((pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)||[]).length,1);
});

test('Read two synthetic images with the real local OCR worker, without uploading them',async t=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:1366,height:840}});
  await open(page,true);
  await attach(page,{
    front:"ЛИЧНА КАРТА\nФамилия / Surname\nТЕСТОВ\nИме / Given name\nПРИМЕР\nПрезиме / Father's name\nОБРАЗЦОВ\nЕГН / Personal No. 0041010002\n№ на документа / Document No. 123456789",
    back:"ПОСТОЯНЕН АДРЕС / Permanent address\nобл. ШУМЕН, общ. ШУМЕН\nгр. ШУМЕН, ул. ТЕСТОВА № 1\n№ на документа / Document No. 123456789"
  });
  await page.click('.dc-fill');
  await page.waitForFunction(()=>!document.querySelector('.dc-fill').disabled||!document.querySelector('.dc-thumb img'),null,{timeout:50000});
  assert.equal(await page.evaluate(()=>!!window.scan),false);
  const values=await page.locator('.dc-buyer [data-slot]').allTextContents();
  assert.deepEqual(values,['ПРИМЕР ОБРАЗЦОВ ТЕСТОВ','0041010002','ШУМЕН','ШУМЕН','ШУМЕН','ТЕСТОВА','1']);
  assert.equal(await page.locator('.dc-thumb img').count(),0);
  assert.doesNotMatch(await page.inputValue('.td-text'),/123456789/);
});

for(const width of [1440,390])test('Receipt editing, retry, undo, save, reopen and print at '+width+'px',async t=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width,height:844},isMobile:width<600,hasTouch:width<600});
  page.setDefaultTimeout(5000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await open(page);
  const field=k=>page.locator('.dc-layout .dc-'+k);
  const fill=page.locator('.dc-fill'), property=field('property');
  assert.equal(await page.inputValue('#dc-person'),'Купувач');
  assert.equal(await page.locator('[data-slot][contenteditable="plaintext-only"]').count(),13);
  await property.click();
  await page.keyboard.insertText('Тест');
  await page.keyboard.press('Control+a');await page.keyboard.press('Backspace');
  assert.equal(await property.textContent(),'');
  assert.ok(await property.evaluate(el=>el.classList.contains('dc-empty')));
  await property.click();await page.keyboard.insertText('Тестов имот');
  await field('town').click();await page.keyboard.insertText('Ръчно въведен град');
  const manual=await page.inputValue('.td-text');
  assert.match(manual,/Тестов имот/);
  await attach(page);
  await fill.click();
  await page.waitForFunction(()=>window.reply);
  const request=await page.evaluate(()=>window.scan);
  assert.equal(request.action,'contract_identity');assert.equal(request.kind,'deposit');
  assert.deepEqual(request.images.map(i=>i.side),['front','back']);
  assert.ok(!JSON.stringify(request).includes('Тестов имот'));
  assert.ok(await fill.isDisabled());
  assert.equal(await property.evaluate(el=>el.isContentEditable),false);
  await page.evaluate(()=>reply({ok:false,error:'Тестова грешка'},503));
  await page.waitForSelector('.dc-fill:enabled');
  assert.equal(await page.inputValue('.td-text'),manual);
  assert.equal(await page.locator('.dc-thumb img').count(),2);
  assert.ok(await property.evaluate(el=>el.isContentEditable));
  await fill.click();
  await page.waitForFunction(()=>window.reply);
  await page.evaluate(()=>reply({ok:true,fields:{name:'Тестово Име',region:'Шумен',town:'Шумен',street:'Тестова'}}));
  await page.waitForSelector('.dc-name:not(.dc-empty)');
  assert.equal(await field('town').textContent(),'Ръчно въведен град');
  assert.equal(await field('street').textContent(),'Тестова');
  assert.equal(await field('name').textContent(),'Тестово Име');
  assert.equal(await page.locator('.dc-thumb img').count(),0);
  const updated=await page.inputValue('.td-text');
  await page.click('[data-b=undo]');assert.equal(await page.inputValue('.td-text'),manual);
  await page.click('[data-b=redo]');assert.equal(await page.inputValue('.td-text'),updated);
  await attach(page);
  await fill.click();
  await page.waitForFunction(()=>window.reply);
  await page.evaluate(()=>reply({ok:true,fields:{name:'Друг Клиент',number:'9'}}));
  await page.waitForSelector('.dc-hint.dc-warn');
  assert.equal(await page.inputValue('.td-text'),updated);
  await field('street').fill('Корекция');
  await page.click('[data-b=save]');
  await page.waitForFunction(()=>window.row);
  const restored=await page.evaluate(async()=>DocForms.text((await TedStore.load(row)).sheet));
  assert.equal(restored,await page.inputValue('.td-text'));
  assert.match(restored,/Корекция/);
  assert.doesNotMatch(await page.evaluate(()=>window.saved),/data:image|Друг Клиент/);
  const [print]=await Promise.all([page.waitForEvent('popup'),page.click('[data-b=print]')]);
  assert.equal(await print.locator('#contract').textContent(),restored);
  assert.equal(await print.locator('.dc-property').textContent(),'Тестов имот');
  assert.equal((await print.pdf({preferCSSPageSize:true})).toString('ascii',0,4),'%PDF');
  assert.deepEqual(errors,[]);
});
