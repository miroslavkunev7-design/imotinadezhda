// CHROMIUM_PATH=/path/to/chrome node tests/ted-repository.cjs
// API и хранилището са локални тестови заместители. Не се свързва с външни услуги.
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require('playwright');
const source=file=>fs.readFileSync(path.resolve(__dirname,'..',file),'utf8');
const desk=source('mobile/ted-desk.mjs'),style=source('mobile/ted-desk.css');
const built=desk.match(/^([ \t]*)function dotRepository\([^]*?^\1\}/m);
const script=built?built[0]:source('ted-work/repository.js');
const css=style.includes('.tgr-repo')?style:style+'\n'+source('ted-work/repository.css');

function fixture(){
  const uid=crypto.randomUUID(),id=crypto.randomUUID();
  const p={id,title:'Личен проект',repo:'https://github.com/offline-broker71/house-demo'};
  const root=document.querySelector('.tg-scroll'),uploads=[],log=[];
  const storage={
    from(bucket){return {async upload(path,file,options){
      uploads.push({bucket,path,name:file.name,body:await file.text(),options});
      return {data:{path}};
    }};}
  };
  const ctx={db:{storage},userKey:uid,isOwner:()=>state.active,toast:()=>{},open:view=>{state.open=view;}};
  window.state={ctx,uid,id,p,active:true,log,uploads,root};
  const text='<script>window.injected=true;<\/script>\n<img src="https://blocked.invalid">\n'+'б'.repeat(160);
  const bytes=new TextEncoder().encode(text);
  const tree=[
    {type:'tree',path:'docs',sha:'a'.repeat(40)},
    {type:'blob',path:'docs/План.html',sha:'b'.repeat(40),size:bytes.length,url:'https://blocked.invalid/'},
    {type:'blob',path:'over.bin',sha:'c'.repeat(40),size:21*1024*1024},
    {type:'blob',path:'image.bin',sha:'d'.repeat(40),size:3},
    {type:'blob',path:'../private',sha:'e'.repeat(40),size:3},
    {type:'blob',path:'symlink',mode:'120000',sha:'f'.repeat(40),size:3},
    {type:'blob',path:'foreign',sha:'https://blocked.invalid/',size:2}
  ];
  state.text=text;
  window.fetch=async (url,options)=>{
    log.push({url,options:{...options,signal:null}});
    const base='https://api.github.com/repos/offline-broker71/house-demo';
    const result=data=>new Response(JSON.stringify(data),{status:200,headers:{'Content-Type':'application/json'}});
    if(state.limit)return new Response('',{status:429});
    if(url===base)return result({private:false,full_name:'offline-broker71/house-demo',default_branch:'main'});
    if(url===base+'/git/trees/main?recursive=1')return result({tree,sha:'a'.repeat(40),truncated:!!state.large});
    if(url===base+'/git/trees/main')return result({tree:tree.slice(0,1),sha:'a'.repeat(40)});
    if(url===base+'/git/trees/'+'a'.repeat(40))return result({tree:[{...tree[1],path:'План.html'}]});
    if(url===base+'/git/blobs/'+'b'.repeat(40)){
      if(state.switchOnRead) state.active=false;
      return new Response(bytes);
    }
    if(url===base+'/git/blobs/'+'d'.repeat(40))return new Response(Uint8Array.from([0,202,255]));
    throw Error('Unexpected request');
  };
  dotRepository(root,ctx,p);
}
async function run(b,width){
  const page=await b.newPage({viewport:{width,height:760},serviceWorkers:'block'});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(2500);
  await page.route('**/*',r=>{
    if(r.request().url()==='https://crm.test/mobile/crm/assets/ted-house-v1.webp')return r.fulfill({status:204});
    if(r.request().url()!=='https://crm.test/') {errors.push('unexpected external request');return r.abort();}
    return r.fulfill({contentType:'text/html',body:'<!DOCTYPE html><body style="margin:0;background:#101825"><div class="nda-win tg-app"><div class="tg-overlay"><section class="tg-dialog"><div class="tg-scroll"></div></section></div></div></body>'});
  });
  await page.goto('https://crm.test/');
  await page.addStyleTag({content:css});
  await page.addScriptTag({content:script});
  await page.evaluate(fixture);
  const locator=name=>page.locator('.tgr-'+name);
  const click=name=>page.getByRole('button',{name,exact:true}).click();
  const ready=()=>page.locator('.tgr-repo[aria-busy=false]').waitFor();
  const fits=async()=>assert(await page.evaluate(()=>[state.root,...document.querySelectorAll('.tgr-repo,.tgr-code,.tgr-row')].every(e=>e.scrollWidth<=e.clientWidth+1)));
  await ready();await fits();
  assert.equal(await locator('row').count(),3);
  assert.equal(await locator('save').count(),1);
  await click('docs');await click('План.html');await ready();await fits();
  assert.equal(await locator('code').innerText(),await page.evaluate(()=>state.text));
  assert.equal(await page.evaluate(()=>!!window.injected),false);
  assert.equal(await page.evaluate(()=>state.uploads.length),0);
  await locator('viewer').locator('.tgr-save').click();await ready();
  const result=await page.evaluate(()=>({uid:state.uid,id:state.id,uploads:state.uploads,text:state.text}));
  assert.equal(result.uploads.length,1);
  const data=result.uploads[0];
  assert.equal(data.bucket,'nd-dot-files');assert.equal(data.name,'План.html');assert.equal(data.body,result.text);
  assert.equal(data.options.metadata.name,data.name);assert.equal(data.options.upsert,false);
  const key=data.path.split('/');
  assert.deepEqual(key.slice(0,2),[result.uid,result.id]);
  assert.equal(Buffer.from(key[2].split('.')[1],'base64url').toString('utf8'),data.name);
  await click('Към файловете');await click('Начало');
  await locator('search').fill('ПЛАН');
  assert.equal(await locator('row').count(),1);assert.equal(await locator('saved').count(),1);
  await locator('search').fill('');await click('image.bin');await ready();
  assert((await locator('viewer').innerText()).includes('UTF-8'));
  await click('Към файловете');
  await page.evaluate(()=>{state.large=true;});await click('Обнови');await ready();
  await click('docs');await ready();assert.equal(await locator('name').innerText(),'План.html');
  await page.evaluate(()=>{state.limit=true;});await click('Обнови');await ready();
  assert((await locator('message').innerText()).includes('лимитът'));
  await page.evaluate(()=>{
    state.limit=false;state.large=false;state.switchOnRead=true;
    dotRepository(state.root,state.ctx,state.p);
  });
  await ready();await click('docs');await locator('save').click();await ready();
  assert.equal(await page.evaluate(()=>state.uploads.length),1);
  await page.evaluate(()=>{state.active=true;});
  const calls=await page.evaluate(()=>state.log);
  assert(calls.length>4);
  for(const {url,options} of calls) {
    assert(url.startsWith('https://api.github.com/repos/offline-broker71/house-demo'));
    assert.equal(options.credentials,'omit');assert.equal(options.referrerPolicy,'no-referrer');
    assert.equal(options.method,'GET');assert.equal(options.redirect,'error');
    assert.deepEqual(Object.keys(options.headers),['Accept']);
    for(const secret of [result.uid,result.id,'Личен проект'])assert(!JSON.stringify({url,options}).includes(secret));
  }
  await page.evaluate(()=>{
    const {ctx,p,root}=state;
    for(const repo of ['https://github.com.evil.invalid/repo/x','https://github.com/company/..','https://github.com/company/demo?a=private','https://github.com/company/demo#fragment'])dotRepository(root,ctx,{...p,repo});
    state.active=false;dotRepository(root,ctx,p);
  });
  assert.equal(await page.evaluate(()=>state.log.length),calls.length);
  assert.deepEqual(errors,[]);
  console.log('PASS GitHub',width,built?'bundle':'module');
  await page.close();
}
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});
  try {await Promise.all([320,390,1100].map(width=>run(browser,width)));}
  finally {await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
