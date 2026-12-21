/* Offline integration exercise. CHROMIUM_PATH=/path/to/chrome node tests/receipt-browser.cjs */
const {chromium}=require('playwright');
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path');
const root=path.resolve(__dirname,'..'),base='http://localhost:3729';
const sample=require('../api/_contract-templates.js').deposit;
const stub='<script>window.NDUI={esc:v=>String(v??"").replaceAll("&","&amp;").replaceAll("<","&lt;"),money:String,ic:()=>""};window.ND={ready:async()=>{},token:async()=>"test-token",load:async()=>[],say:console.error}</script>';
const sampleSides=[['Фамилия: ПРИМЕРОВ','Име: ТЕСТОМИР','Презиме: ДЕМОНОВ','ЕГН: 0021010008','Документ № 000000000'],
 ['Постоянен адрес:','обл. ШУМЕН, общ. ШУМЕН','гр. ШУМЕН','ул. ПРИМЕРНА № 15','Документ № 000000000']];
async function check(browser,width){
 const context=await browser.newContext({viewport:{width,height:width<600?844:920}});
 const failed=[],calls=[];
 await context.route('**/*',async r=>{
  const req=r.request(),url=new URL(req.url());
  if(url.protocol==='blob:')return r.continue();
  if(url.origin===base&&req.method()==='POST'&&url.pathname==='/api/assistant'){
   const body=req.postDataJSON();
   calls.push(body.action);
   if(body.action==='contract_template'&&body.kind==='deposit'&&!body.images)return r.fulfill({json:{ok:true,text:sample}});
  }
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
 const demo=await context.newPage();await demo.setViewportSize({width:1080,height:665});
 const images=[];
 for(const side of sampleSides){
  await demo.setContent('<meta charset=utf-8><style>body{margin:40px 62px;color:#141414;font:48px/1.82 "DejaVu Sans",Arial,sans-serif;}h1{font-size:30px;color:#5c5c5c;margin:0 0 35px}</style><h1>ТЕСТОВИ ДАННИ • НЕ Е ДОКУМЕНТ</h1>'+side.join('<br>'));
  images.push({name:'test'+images.length+'.jpg',mimeType:'image/jpeg',buffer:await demo.screenshot({type:'jpeg',quality:96})});
 }
 await demo.close();
 const p=await context.newPage();p.setDefaultTimeout(7500);p.on('pageerror',e=>failed.push(e.message));
 const q=s=>p.locator(s);
 const shot=async n=>{if(process.env.QA_DIR)await p.screenshot({path:path.join(process.env.QA_DIR,n+width+'.png')})};
 const press=async name=>await p.getByRole('button',{name,exact:true}).click();
 try{
  await p.goto(base+'/mobile/crm/crm-dogovori.html');
  await press('Създай');
  await p.getByRole('menuitem',{name:'Разписка за депозит'}).click();
  const sum=q('#dc-sum');
  await sum.waitFor();await sum.fill('1234,56');
  assert.match(await q('.dc-depositWords').innerText(),/хиляда двеста тридесет и четири и 56\/100/);
  assert.equal(await q('.dc-deposit').innerText(),'1234,56');
  await press('Отмени');assert.equal(await sum.inputValue(),'');
  await press('Повтори');assert.equal(await sum.inputValue(),'1234,56');
  await sum.fill('-10');assert.equal(await q('.dc-preview').isDisabled(),true);
  assert.equal(await q('.dc-depositWords').textContent(),'');
  await q('.dc-deposit').fill('1500');assert.equal(await sum.inputValue(),'1500');
  await sum.fill('1 250,50');
  assert.equal(await q('.dc-depositWords').textContent(),'хиляда двеста и петдесет и 50/100');
  const upload=async(side,file)=>{
   await q('[data-photo='+side+'] input').setInputFiles(file);
   await q('[data-photo='+side+'] img').waitFor();
  };
  await upload('front',images[0]);assert.equal(await q('.dc-fill').isDisabled(),true);
  await upload('back',images[1]);await shot('before');
  await press('Попълни');
  await p.waitForFunction(()=>!!document.querySelector('.dc-proof[open]')||!!document.querySelector('.dc-hint.dc-warn'),null,{timeout:65000});
  if(!(await q('.dc-proof').isVisible()))throw Error(await q('.dc-hint').innerText());
  const frame=p.frameLocator('.dc-proof iframe');
  await frame.locator('.dc-name').waitFor();
  const values=['ТЕСТОМИР ДЕМОНОВ ПРИМЕРОВ','0021010008','ШУМЕН','ШУМЕН','ШУМЕН','ПРИМЕРНА','15','1 250,50','хиляда двеста и петдесет и 50/100','','','',''];
  assert.deepEqual(await frame.locator('.nd-doc .dc-value').allTextContents(),values);
  assert.equal(await q('.dc-photo img').count(),0);
  await shot('review');
  async function checkPrint(filename){
    const [popup]=await Promise.all([p.waitForEvent('popup'),q('.dc-print').click()]);
    await popup.locator('.nd-doc .dc-signatures').waitFor();
    assert.deepEqual(await popup.locator('.nd-doc .dc-value').allTextContents(),await frame.locator('.nd-doc .dc-value').allTextContents());
    assert.equal(await popup.locator('img').count(),0);
    const bytes=await popup.pdf({preferCSSPageSize:true,printBackground:false});
    assert.equal(bytes.toString('latin1').match(/\/Type\s*\/Page\b/g).length,1);
    if(process.env.QA_DIR)await fs.writeFile(path.join(process.env.QA_DIR,filename+width+'.pdf'),bytes);
    await popup.close();
  }
  await checkPrint('buyer');
  await press('Редактирай');
  await q('.dc-property').fill('ПРИМЕРЕН ИМОТ ЗА ПРОВЕРКА НА ПЕЧАТА');
  await q('.dc-price').fill('123000');
  await q('.dc-date').fill('01.01.2030');
  await press('Преглед на разписката');
  await frame.locator('.dc-property').waitFor();
  await checkPrint('print');await press('Редактирай');
  await sum.fill('2000');assert.equal(await q('.dc-depositWords').textContent(),'две хиляди');
  assert.equal(await q('.dc-name').textContent(),values[0]);
  p.once('dialog',d=>d.accept());
  await press('Създай');
  await p.getByRole('menuitem',{name:'Договор за наем',exact:true}).click();
  await sum.waitFor({state:'hidden'});
  assert.equal(await q('.dc-preview').isVisible(),false);
  assert.equal(await q('.dc-role').isVisible(),true);
  assert.deepEqual(failed,[]);assert.deepEqual(calls,['contract_template']);
  console.log('PASS',width,'7/7 identity, amount mirrored, undo, redo, preview, print A4 x1, no identity transmission');
 }catch(e){await shot('error');console.error(failed,await q('.td-foot').allInnerTexts());throw e}
 finally{await context.close()}
}
(async()=>{const br=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});try{await Promise.all([390,1366].map(w=>check(br,w)))}finally{await br.close()}})().catch(e=>{console.error(e);process.exitCode=1});
