/* Offline integration exercise. CHROMIUM_PATH=/path/to/chrome node tests/pre-browser.cjs */
const {chromium}=require('playwright');
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path');
const root=path.resolve(__dirname,'..'),base='http://localhost:3729';
const stub='<script>window.NDUI={esc:v=>String(v??"").replaceAll("&","&amp;").replaceAll("<","&lt;"),money:String,ic:()=>""};window.ND={ready:async()=>{},token:async()=>"test-token",load:async()=>[],say:console.error,newId:()=>crypto.randomUUID(),objects:new Map(),saved:[],upload:async(k,v)=>ND.objects.set(k,v),put:async(k,row)=>{ND.saved.push(row);return row}}</script>';
const fields=['name','egn','idNo','idDate','idIssuer','address'];
const people={
 buyer:['ТЕСТОМИР ДЕМОНОВ ПРИМЕРОВ','0021010008','000000000','20.05.2021','МВР-ШУМЕН','ПРИМЕРНА № 15'],
 seller:['ДЕМОМИР ТЕСТОВ ОБРАЗЦОВ','0021010013','000000002','20.05.2021','МВР-ШУМЕН','ТЕСТОВА № 51']
};
function sides([full,egn,id,date,by,street]){
 const [name,middle,last]=full.split(' ');
 return [['Фамилия: '+last,'Име: '+name,'Презиме: '+middle,'ЕГН: '+egn,'Документ № '+id],
  ['Дата на издаване: '+date,'Издадена от '+by,'Постоянен адрес:','обл. ШУМЕН, общ. ШУМЕН','гр. ШУМЕН','ул. '+street,'Документ № '+id]];
}
async function check(browser,width){
 const context=await browser.newContext({viewport:{width,height:width<600?844:920}});
 const failed=[];
 await context.route('**/*',async r=>{
  const req=r.request(),url=new URL(req.url());
  if(url.protocol==='blob:')return r.continue();

  if(url.origin!==base||req.method()!=='GET'){
   failed.push(req.method()+' '+url.pathname);return r.abort();
  }
  const file=path.resolve(root,'.'+url.pathname);
  if(!file.startsWith(root+path.sep))return r.abort();
  if(file.endsWith('crm-dogovori.html')){
   const html=(await fs.readFile(file,'utf8')).replace(/<script src="crm-data.js"><\/script>[\s\S]*?(?=<script src="ted-react)/,stub);
   assert.ok(html.includes(stub));
   return r.fulfill({contentType:'text/html',body:html});
  }
  try{await fs.access(file)}catch{
   if(!/\.(woff2?|png|jpg|webp|svg|ico)$/i.test(file))failed.push(url.pathname);
   return r.abort()
  }
  return r.fulfill({path:file});
 });
 const demo=await context.newPage();await demo.setViewportSize({width:1080,height:840});
 const images=[];
 for(const side of Object.values(people).flatMap(sides)){
  await demo.setContent('<meta charset=utf-8><style>body{margin:40px 62px;color:#141414;font:48px/1.82 "DejaVu Sans",Arial,sans-serif;}h1{font-size:30px;color:#5c5c5c;margin:0 0 35px}</style><h1>ТЕСТОВИ ДАННИ • НЕ Е ДОКУМЕНТ</h1>'+side.join('<br>'));
  images.push({name:'test'+images.length+'.jpg',mimeType:'image/jpeg',buffer:await demo.screenshot({type:'jpeg',quality:96})});
 }
 await demo.setContent('<meta charset=utf-8><h1>ПРОБЕН ФАЙЛ</h1><p>Това е тест на прикачването. Не е нотариален акт.</p>');
 const deed={name:'test-only.pdf',mimeType:'application/pdf',buffer:await demo.pdf({format:'A4'})};
 if(process.env.QA_DIR&&width===390){
  const files=['buyer-front.jpg','buyer-back.jpg','seller-front.jpg','seller-back.jpg','test-only.pdf'];
  await Promise.all([...images,deed].map((f,i)=>fs.writeFile(path.join(process.env.QA_DIR,files[i]),f.buffer)));
 }
 await demo.close();
 const p=await context.newPage();p.setDefaultTimeout(7500);p.on('pageerror',e=>failed.push(e.message));
 const q=s=>p.locator(s);
 const shot=async n=>{if(process.env.QA_DIR)await p.screenshot({path:path.join(process.env.QA_DIR,n+width+'.png')})};
 const press=async name=>await p.getByRole('button',{name,exact:true}).click();
 try{
  await p.goto(base+'/mobile/crm/crm-dogovori.html');
  await press('Създай');
  await p.getByRole('menuitem',{name:'Предварителен договор',exact:true}).click();
  const toggle=q('.pc-no input'),id=q('[data-pkey=cadastre]'),act=q('.pc-act input[type=file]');
  await toggle.waitFor();await shot('start');
  assert.equal(await q('.dc-role').isVisible(),false);
  assert.equal(await q('.pc-id').isVisible(),false);
  const capture=async (role,start,reject=false)=>{
   const button=q('[data-party='+role+']');
   await button.click();
   await q('.pc-person-modal').waitFor();
   for(const [side,i] of [['front',0],['back',1]]){
    const sel='[data-pre-side='+side+']';
    await q(sel+' input').setInputFiles(images[start+i]);
    await q(sel+' img').waitFor();
   }
   await press('Попълни от лична карта');
   await p.waitForFunction(()=>document.querySelector('.pc-note').textContent.match(/Попълнени полета|съвпада с другата/)||document.querySelector('.pc-note.pc-bad'),null,{timeout:70000});
   if(reject){
    assert.match(await q('.pc-note').textContent(),/съвпада с другата/);
    assert.equal(await q('[data-part=name]').inputValue(),'');
   }else{
    if(await q('.pc-note.pc-bad').count())throw Error(await q('.pc-note').innerText());
    await shot(role);
    for(const [i,key] of fields.entries()){
     const v=await q('[data-part='+key+']').inputValue();
     assert.ok(v.includes(people[role][i]),key+' '+v);
    }
    assert.equal(await q('[data-pre-side] img').count(),0);
   }
   await press('Готово');await q('.pc-person-modal').waitFor({state:'hidden'});
   assert.equal(await q('[data-pre-side] img').count(),0);
  };
  await capture('buyer',0);
  if(width===390)await capture('seller',0,true);
  await capture('seller',2);
  assert.deepEqual(await q('.dc-layout .dc-name').allTextContents(),[people.seller[0],people.buyer[0]]);
  await q('[data-party=buyer]').click();
  await q('[data-part=address]').fill('гр. ПРИМЕР, ул. ТЕСТ № 44');
  await press('Готово');
  assert.match(await q('.dc-layout').innerText(),/ул. ТЕСТ № 44/);
  const name=q('.pc-file strong');
  await act.setInputFiles({...deed,buffer:Buffer.from('not pdf')});
  await q('.pc-message.pc-bad').waitFor();
  assert.equal(await name.isVisible(),false);
  await act.setInputFiles(deed);
  await name.waitFor();
  assert.equal(await name.innerText(),deed.name);
  await q('[data-pkey=deed]').fill('ТЕСТОВО ОПИСАНИЕ');
  assert.equal(await q('.dc-layout .dc-deed').textContent(),'ТЕСТОВО ОПИСАНИЕ');
  await shot('attached');
  await toggle.check();await id.fill('83510.123.456.1.2');await shot('number');
  assert.equal(await q('.pc-add').isVisible(),false);
  assert.equal(await q('.dc-layout .dc-cadastre').textContent(),'83510.123.456.1.2');
  assert.doesNotMatch(await q('.dc-layout').innerText(),/ТЕСТОВО ОПИСАНИЕ|Описан в документ/);
  await toggle.uncheck();
  assert.equal(await name.innerText(),deed.name);
  assert.equal(await q('[data-pkey=deed]').inputValue(),'ТЕСТОВО ОПИСАНИЕ');
  assert.doesNotMatch(await q('.dc-layout').innerText(),/83510\.123/);
  await press('Отмени');assert.equal(await id.inputValue(),'83510.123.456.1.2');
  await press('Повтори');assert.equal(await name.innerText(),deed.name);
  await toggle.check();
  await q('.dc-layout .dc-cadastre').fill('83510.123.456.1.7');
  assert.equal(await id.inputValue(),'83510.123.456.1.7');
  await press('Преглед на договора');
  const frame=p.frameLocator('.dc-proof iframe');
  await frame.locator('.dc-cadastre').waitFor();
  assert.equal(await frame.locator('.dc-cadastre').innerText(),'83510.123.456.1.7');
  assert.deepEqual(await frame.locator('.dc-egn').allTextContents(),[people.seller[1],people.buyer[1]]);
  await shot('review');
  const [popup]=await Promise.all([p.waitForEvent('popup'),q('.dc-print').click()]);
  await popup.locator('.nd-doc .dc-cadastre').waitFor();
  assert.deepEqual(await popup.locator('.nd-doc .dc-value').allTextContents(),await frame.locator('.nd-doc .dc-value').allTextContents());
  assert.equal(await popup.locator('img').count(),0);
  const bytes=await popup.pdf({preferCSSPageSize:true,printBackground:false});
  if(process.env.QA_DIR)await fs.writeFile(path.join(process.env.QA_DIR,'print'+width+'.pdf'),bytes);
  await popup.close();await press('Редактирай');
  assert.equal(await p.evaluate(()=>ND.objects.size),0);
  if(width>600)await toggle.uncheck();
  await press('Запази');
  await p.waitForFunction(()=>ND.saved.length>0);
  const saved=await p.evaluate(async()=>{
    const row=ND.saved[0],html=await ND.objects.get(row.path).text();
    const meta=html.match(/<meta name="nd-contract-slots" content="([^"]+)">/)[1];
    const raw=html.match(/<div id="contract">([^<]+)<\/div>/)[1];
    const sheet=DocForms.restore(raw,meta.replaceAll('&quot;','"'));
    return [ND.objects.size,!!row.fields.deed,DocForms.preMode(sheet),html.includes('test-only.pdf'),html.includes('83510.123.456.1.7'),html.includes('ТЕСТОВО ОПИСАНИЕ')];
  });
  assert.deepEqual(saved,width>600?[2,true,'deed',false,false,true]:[1,false,'cadastre',false,true,false]);
  p.once('dialog',d=>d.accept());await press('Създай');
  await p.getByRole('menuitem',{name:'Договор за наем',exact:true}).click();
  await q('.dc-role').waitFor();
  assert.equal(await q('.pc').isVisible(),false);
  assert.deepEqual(failed,[]);
  console.log('PASS',width,'2 parties, 12 fields, attachment, ID toggle, history, print, separate save');
 }catch(e){await shot('error');console.error(failed,await q('.td-foot').allInnerTexts());throw e}
 finally{await context.close()}
}
(async()=>{const br=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});try{await Promise.all([390,1366].map(w=>check(br,w)))}finally{await br.close()}})().catch(e=>{console.error(e);process.exitCode=1});
