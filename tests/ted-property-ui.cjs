// Local browser fixtures only. No live portals, logins, cloud writes or phone calls.
'use strict';
const fs=require('node:fs'),path=require('node:path');
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const mobile=name=>path.join(__dirname,'..','mobile',name);
const sites=['www.olx.bg','www.imot.bg','imoti.info','bazar.bg','www.alo.bg'];
const ownerId='ca330ae2-ae99-451a-bb70-43ddf4b24e4f';
async function test(browser,width) {
  const page=await browser.newPage({viewport:{width,height:width<=320?620:850}});
  const calls=[],failures=[];
  const standard=()=>({seen:6,eligible:3,saved:2,duplicates:1,missingPhone:1,missingPhotos:1,folderId:'folder_01'});
  let result=standard;
  page.setDefaultTimeout(4500);
  page.on('pageerror',err=>failures.push(err.message));
  await page.route('**/*',async r=>{
    const req=r.request(),url=new URL(req.url());
    if(url.host!=='ted.test') {failures.push(url.host);return r.abort()}
    if(url.pathname==='/') return r.fulfill({contentType:'text/html',body:
      '<!doctype html><meta charset="utf-8"><style>*{box-sizing:border-box}'+fs.readFileSync(mobile('ted-desk.css'),'utf8')+
      '</style><div class="nda-win tg-app tg-full"><div class="tg-overlay"><section class="tg-dialog"><div class="tg-bar"><strong>Имоти от собственик</strong></div><div class="tg-scroll" id="root"></div></section></div></div>'});
    if(['/ted-screen.mjs','/ted-live-view.mjs'].includes(url.pathname))return r.fulfill({path:mobile(url.pathname.slice(1)),contentType:'text/javascript'});
    if(url.pathname==='/module.mjs') return r.fulfill({path:mobile('ted-property-search.mjs'),contentType:'text/javascript'});
    if(url.pathname.endsWith('/15.webp') && fs.existsSync(mobile('crm/assets/agreements/15.webp')))
      return r.fulfill({path:mobile('crm/assets/agreements/15.webp'),contentType:'image/webp'});
    if(url.pathname!=='/api/voice'||url.search!=='?fn=browser') return r.abort();
    const data=req.postDataJSON();
    if(req.method()!=='POST'||req.headers().authorization!=='Bearer mock'||data.action!=='owner_search'||
       data.approval!=='drafts-drive-v1'||data.ownerId!==ownerId||!sites.includes(data.site)) failures.push('bad request');
    calls.push(data);
    const response=await result(data);
    await r.fulfill({status:response.http||200,json:{ok:true,status:'ok',site:data.site,city:data.city,...response}}).catch(()=>{});
  });
  const button=(name)=>page.getByRole('button',{name,exact:true});
  const visible=(s)=>page.getByText(s,{exact:true}).first().waitFor();
  const fit=async()=>assert.deepEqual(await page.evaluate(()=>[...document.querySelectorAll('.tg-dialog,.tg-scroll,.tpo-card,.tpo-layout,.tpo-site,.tpo-total,.tpo-result')]
    .filter(x=>x.scrollWidth>x.clientWidth+1).map(x=>x.className)),[]);
  const mount=async source=>{
    calls.length=0;
    await page.evaluate(async({source,ownerId})=>{
      const {propertySearch}=await import('/module.mjs');
      window.ctx={userKey:ownerId,isOwner:()=>window.validUser,token:async()=>'mock',computer:s=>window.pc=s,open:s=>window.opened=s};
      window.validUser=true;
      propertySearch(document.querySelector('#root'),window.ctx,source);
    },{source,ownerId});
  };
  const submit=()=>button('Търси и запази').click();
  const complete=()=>visible('Проверката приключи');
  const startOne=async()=>{
    await mount('olx');
    await button('Бургас').click();await submit();
  };
  await page.goto('https://ted.test/');
  await mount();
  assert.equal(await page.locator('input:checked').count(),5);
  assert.equal(await page.locator('[aria-pressed=true]').count(),2);
  await fit();
  assert(await page.locator('.tg-dialog').evaluate(el=>getComputedStyle(el).backgroundImage.includes('15.webp')));
  assert(await page.locator('.tpo-action').first().evaluate(el=>el.clientWidth>=el.parentElement.clientWidth-38));
  for(let i=0;i<5;i++){
    await page.locator('.tpo-site button').nth(i).click();
    assert.equal(await page.evaluate(()=>window.pc),'https://'+sites[i]+'/');
  }
  assert.equal(calls.length,0);
  await submit();await complete();await fit();
  assert.deepEqual(calls.map(x=>[x.site,x.city]),sites.flatMap(site=>['Шумен','Бургас'].map(city=>[site,city])));
  assert.deepEqual(await page.locator('.tpo-count b').allTextContents(),['60','30','20','10','10','10']);
  assert.equal(await page.locator('.tpo-result a').first().getAttribute('href'),'https://drive.google.com/drive/folders/folder_01');
  await button('Ново търсене').click();
  await button('Изчисти').click();
  assert(await button('Търси и запази').isDisabled());
  await button('Всички').click();
  assert.equal(await page.locator('input:checked').count(),5);
  const links=['/d/ad/apartament-IDaB0.html','/obiava-1a123456789-test','/obiava/1245678','/obiava-1234567/test','/imot-7654321'];
  for(const [i,site] of sites.entries()){
    const url='https://'+site+links[i];
    await mount(url+'/?utm=untrusted#here');
    assert(await button('Провери и запази').isDisabled());
    await button('Бургас').click();
    await button('Провери и запази').click();
    await complete();
    assert.deepEqual(calls,[{action:'owner_search',ownerId,site,city:'Бургас',approval:'drafts-drive-v1',url}]);
  }
  await mount('olx');
  const field=page.locator('input[type=url]');
  await button('Бургас').click();
  for(const url of ['http://www.olx.bg','https://foo@www.olx.bg','https://www.olx.bg.evil.test','https://www.olx.bg:8443','https://www.olx.bg/redirect?target=']){
    await field.fill(url+links[0]);assert(await button('Търси и запази').isDisabled());
  }
  assert.equal(calls.length,0);
  result=()=>({...standard(),cursor:calls.length<9?'token'+calls.length:undefined});
  await startOne();await visible('Има още обяви за проверка');
  assert.equal(calls.length,8);
  assert.equal(calls[7].cursor,'token7');
  assert(!(await page.locator('#root').innerText()).includes('token'));
  await button('Продължи').click();await complete();
  assert.equal(calls[8].cursor,'token8');
  assert.equal(await page.locator('.tpo-count b').first().innerText(),'54');
  for(const status of ['login','captcha','consent','drive_required','drive_unconfirmed','draft_failed','drive_private','busy','photo_error','blocked','unavailable','invalid','wrongCity','http']) {
    result=()=>({status:status==='wrongCity'?'ok':status,city:status==='wrongCity'?'Друг град':'Шумен',http:status==='http'?500:200,
      message:'SENSITIVE_DATA',folderId:'../SENSITIVE_DATA',saved:1});
    await startOne();await visible('Има непотвърдени резултати');
    assert(!(await page.locator('#root').innerText()).includes('SENSITIVE_DATA'));
    assert.equal(await page.locator('.tpo-result a').count(),0);
    if(['login','captcha','consent'].includes(status)){
      await page.locator('.tpo-result button').click();
      assert.equal(await page.evaluate(()=>window.pc),'https://www.olx.bg/');
    }
    if(status==='drive_required'){
      await button('Свържи Google Drive').click();
      assert.equal(await page.evaluate(()=>window.opened),'apps');
    }
    await fit();
  }
  let release;
  result=()=>new Promise(resolve=>{release=()=>resolve(standard())});
  await mount();await Promise.all([page.waitForRequest('**/api/voice?fn=browser'),submit()]);
  await button('Спри търсенето').click();await visible('Търсенето е спряно');
  release();
  assert.equal(calls.length,1);
  result=standard;
  await button('Продължи').click();await complete();
  assert.equal(calls.length,11);
  await mount();
  await page.evaluate(()=>window.ctx.token=()=>new Promise(resolve=>window.releaseToken=()=>resolve('mock')));
  await submit();
  await page.evaluate(()=>{window.validUser=false;window.releaseToken()});
  await page.locator('.tpo-search').waitFor({state:'detached'});
  assert.equal(calls.length,0);
  await mount();
  result=()=>new Promise(resolve=>{release=()=>resolve(standard())});
  await Promise.all([page.waitForRequest('**/api/voice?fn=browser'),submit()]);
  await page.evaluate(()=>window.ctx.userKey='other');
  release();
  await page.locator('.tpo-search').waitFor({state:'detached'});
  assert.equal(calls.length,1);
  assert.deepEqual(failures,[]);
  await page.close();
  console.log('PASS',width,'scope, 5 portals, private computer, direct links, cursor, status, stop, session isolation');
}
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||(fs.existsSync('/tmp/chromium')?'/tmp/chromium':undefined)});
  try{await Promise.all([320,390,1366].map(width=>test(browser,width)))}finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
