// Local-only browser test for group consent, probe failures, and Drive upload.
'use strict';
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const mobile=name=>fs.readFileSync(path.join(__dirname,'..','mobile',name),'utf8');

async function run(browser,width){
  const page=await browser.newPage({viewport:{width,height:800}});
  const failures=[],probes=[],writes=[];
  const services={drive:['search','read','upload','rename'],gmail:['search','read','create_draft','send'],
    calendar:['list','freebusy','create','update'],contacts:['list']};
  let saved=[],denied=true,projectNumber='123456789012',sheetsOK=false;
  const full=Object.entries(services).map(([provider,actions])=>({provider,actions,suite:true,connector_id:'fixture',connected:true}));
  page.setDefaultTimeout(4000);
  page.on('pageerror',err=>failures.push(err.message));
  await page.route('**/*',route=>{
    const req=route.request(),u=new URL(req.url());
    if(u.hostname==='accounts.google.com')return route.fulfill({contentType:'text/html',body:'Google fixture'});
    if(u.host!=='ted.test')return route.abort();
    if(u.pathname==='/')return route.fulfill({contentType:'text/html',body:
      '<!doctype html><meta charset="utf-8"><style>'+mobile('ted-desk.css')+
      '</style><div class="tgs-shell"><div class="tgs-pane"><div class="tgs-results"></div></div></div>'});
    if(['/ted-plugins.mjs','/ted-plugin-icons.mjs','/ted-plugin-commands.mjs'].includes(u.pathname))
      return route.fulfill({contentType:'text/javascript',body:mobile(u.pathname.slice(1))});
    if(u.pathname!=='/api/tools')return route.abort();
    assert.equal(req.method(),'POST');
    assert.equal(req.headers().authorization,'Bearer fixture');
    const action=u.searchParams.get('action'),data=req.postDataJSON();
    assert(!('user_id' in data));
    const reply=(obj,status=200)=>route.fulfill({json:{ok:true,...obj},status});
    switch(action){
      case 'core_connectors':return reply({env:{google:true,google_suite:true,oauth_secret:true},connected:saved});
      case 'oauth_start':
        assert.deepEqual(data,{provider:'google',mode:'dot'});
        return reply({state:'test-state',authorizeUrl:'https://accounts.google.com/o/oauth2/v2/auth?client_id=fixture&state=test-state'});
      case 'oauth_callback':
        assert.equal(data.state,'test-state');
        saved=full;
        return reply({provider:'google',connector_id:'fixture',granted:Object.keys(services),offline:true});
      case 'connector_probe':
        probes.push(data.provider);
        if(data.provider==='drive'){
          assert.equal(data.includeDriveTypes,true);
          return reply({verified:true,driveTypes:{docs:true,sheets:sheetsOK,slides:true}});
        }
        return reply(data.provider==='contacts'&&denied ?
          {ok:false,error:'api_disabled',projectNumber,activationUrl:'https://example.invalid/unsafe'}:{verified:true});
      case 'connector_exec':
        writes.push(data);
        if(data.args.decision==='preview')return reply({ok:false,needs_approval:true,error:'approval_required',approval:{id:'test-id'}},409);
        assert.equal(data.approvalId,'test-id');
        return reply(data.args.decision==='approve'?{file:{id:'file-id'}}:{rejected:true});
      default:throw Error(action);
    }
  });
  const load=async hash=>{
    await page.goto('https://ted.test/'+hash);
    await page.evaluate(async()=>{
      const {mountPlugins}=await import('/ted-plugins.mjs');
      const reload=mountPlugins(document.querySelector('.tgs-results'),{
        active:()=>true,token:async()=>'fixture',chat:value=>window.chosen=value
      });
      await reload();
    });
  };
  const button=(name,root=page)=>root.getByRole('button',{name,exact:true});
  const fit=async()=>assert(await page.evaluate(()=>[document.documentElement,...document.querySelectorAll('.tgs-google,.tgs-pane,.tgs-finder,.tgs-service')]
    .every(el=>el.scrollWidth<=el.clientWidth+1)));
  await load('');
  await fit();
  if(process.env.TED_SNAPSHOTS)await page.screenshot({path:'/tmp/ted-google-'+width+'.png'});
  assert.equal(await page.locator('.tgs-google-apps :is(img,svg)').count(),7);
  await button('Свържи всички с Google').click();
  await page.waitForURL('https://accounts.google.com/**');
  await load('#ted-plugins-return');
  assert.equal(await page.evaluate(()=>sessionStorage.getItem('ted.plugin.state')),null);
  assert.deepEqual(probes.sort(),Object.keys(services).sort());
  assert.match(await page.locator('[data-google-status]').innerText(),/3 от 4/);
  assert.equal(await page.locator('[data-access=verified]').count(),3);
  assert.match(await page.locator('[data-access=failed]').innerText(),/Google Cloud/);
  const cloud=page.getByRole('link',{name:/People API/});
  const service='https://console.cloud.google.com/apis/library/people.googleapis.com';
  assert.equal(await cloud.getAttribute('href'),service+'?project=123456789012');
  assert.equal(await cloud.getAttribute('rel'),'noopener noreferrer');
  const checks=page.locator('.tgs-editor-checks');
  assert.equal(await checks.locator('[data-ok=true]').count(),2);
  assert.match(await checks.innerText(),/Sheets · без потвърждение/);
  await fit();
  const contacts=page.locator('[data-provider=contacts]');
  projectNumber='123456789012&redirect=other';
  await button('Провери',contacts).click();
  await page.getByText('Активирай People API в Google Cloud.',{exact:true}).waitFor();
  assert.equal(await cloud.getAttribute('href'),service);
  denied=false;
  await button('Провери',contacts).click();
  await page.getByText(/Потвърдени връзки.*4 от 4/).waitFor();
  assert.equal(await cloud.count(),0);
  sheetsOK=true;
  await button('Провери връзките').click();
  await checks.getByText('✓ Sheets',{exact:true}).waitFor();
  assert.equal(await checks.locator('[data-ok=true]').count(),3);
  await fit();
  const drive=page.locator('[data-provider=drive]');
  await button('Команди',drive).click();
  assert.equal(await page.evaluate(()=>window.chosen),'@Drive помощ');
  await button('Качи файл',drive).click();
  await drive.locator('input[type=file]').setInputFiles({name:'оглед.txt',mimeType:'text/plain',buffer:Buffer.from('fixture')});
  await drive.locator('input[placeholder*="ID"]').fill('https://drive.google.com/drive/folders/folder-id?usp=sharing');
  await fit();
  await button('Преглед',drive).click();
  const modal=page.getByRole('dialog');
  await modal.waitFor();
  assert.match(await modal.innerText(),/оглед.txt/);
  assert.doesNotMatch(await modal.innerText(),/Zml4dHVyZQ==/);
  assert.equal(writes.length,1);
  assert.deepEqual(writes[0].args.parents,['folder-id']);
  await button('Качи файла',modal).click();
  await page.getByText(/Файлът е качен/).waitFor();
  assert.deepEqual(writes.map(r=>r.args.decision),['preview','approve']);
  assert.deepEqual(failures,[]);
  await page.close();
  console.log('PASS Google directory '+width);
}
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});
  try {await Promise.all([320,390,800].map(w=>run(browser,w)))}
  finally {await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
