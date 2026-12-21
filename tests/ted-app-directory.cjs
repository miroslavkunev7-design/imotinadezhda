// Offline browser regression. Only local modules and API fixtures are served.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const mobile=name=>fs.readFileSync(path.join(__dirname,'..','mobile',name),'utf8');

async function check(browser,width){
  const page=await browser.newPage({viewport:{width,height:620},reducedMotion:width===320?'reduce':'no-preference'});
  page.setDefaultTimeout(4000);
  const errors=[],actions=[];
  const connected=new Set(['calendar']);
  let env={google:true,oauth_secret:true},probeOK=true;
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',route=>{
    const req=route.request(),u=new URL(req.url());
    if(u.host!=='ted.test')return route.abort();
    if(u.pathname==='/')return route.fulfill({contentType:'text/html',body:
      '<!doctype html><meta charset="utf-8"><style>'+mobile('ted-desk.css')+
      '</style><div class="tgs-shell"><div class="tgs-pane"><div class="tgs-results"></div></div></div>'});
    if(['/ted-plugins.mjs','/ted-plugin-icons.mjs'].includes(u.pathname)){
      return route.fulfill({contentType:'text/javascript',body:mobile(u.pathname.slice(1))});
    }
    if(u.pathname!=='/api/tools')return route.abort();
    assert.equal(req.method(),'POST');
    assert.equal(req.headers().authorization,'Bearer fixture');
    const action=u.searchParams.get('action'),data=req.postDataJSON();
    assert(!('user_id' in data));
    actions.push(action);
    switch(action){
      case 'core_connectors':return route.fulfill({json:{ok:true,env,connected:[
        ...[...connected].map(provider=>({provider,connected:true})),{provider:'notion',connected:false}
      ]}});
      case 'oauth_callback':
        assert.equal(data.state,'fixture-state');
        connected.add('contacts');
        return route.fulfill({json:{ok:true,provider:'contacts'}});
      case 'connector_probe':
        assert(connected.has(data.provider));
        return route.fulfill({json:{ok:probeOK}});
      case 'oauth_revoke':
        connected.clear();return route.fulfill({json:{ok:true}});
      default:throw Error('Unexpected request '+action);
    }
  });
  await page.goto('https://ted.test/');
  await page.evaluate(async()=>{
    const {mountPlugins}=await import('/ted-plugins.mjs');
    window.owner=true;
    window.reloadApps=mountPlugins(document.querySelector('.tgs-results'),{
      active:()=>window.owner,token:async()=>'fixture',chat:value=>window.chosen=value
    });
    await window.reloadApps();
  });
  const button=(name,root=page)=>root.getByRole('button',{name,exact:true});
  const search=page.getByRole('searchbox');
  const driveImg=page.locator('[data-provider=drive] .tgs-actions img');
  const src=await driveImg.getAttribute('src');
  assert.match(src,/^data:image\/png;base64,/);
  assert.equal(require('node:crypto').createHash('sha256').update(Buffer.from(src.split(',')[1],'base64')).digest('hex'),
    '39e2c15449e7fa75ebe3a29f3f99e2e9ee11b5ef36aebf4dda3d30e484635495');
  const menuSrc=await page.evaluate(async()=>{
    const {pluginMenu}=await import('/ted-plugins.mjs');
    const foot=document.createElement('div'),input=document.createElement('input');
    foot.append(input);document.body.append(foot);
    pluginMenu(foot,input,()=>{},()=>{});
    input.value='@Drive';input.dispatchEvent(new Event('input'));
    const img=foot.querySelector('button[title="Търси в Google Drive"] img');
    await img.decode();
    foot.remove();return img.src;
  });
  assert.equal(menuSrc,src);
  const ids=()=>page.locator('[data-provider]:visible').evaluateAll(cards=>cards.map(c=>c.dataset.provider));
  const card=id=>page.locator('[data-provider="'+id+'"]');
  const linked=page.getByRole('button',{name:/^Свързани/});
  const fit=async()=>assert(await page.evaluate(()=>[document.documentElement,...document.querySelectorAll('.tgs-pane,.tgs-finder,.tgs-service')]
    .every(el=>el.scrollWidth<=el.clientWidth+1)));
  assert.equal((await ids()).length,16);
  assert.deepEqual((await ids()).slice(0,5),['drive','notion','gmail','calendar','github']);
  assert.equal(await card('drive').getAttribute('data-access'),'oauth');
  assert.equal(await card('notion').getAttribute('data-access'),'key');
  assert.equal(await card('calendar').getAttribute('data-access'),'saved');
  assert.equal(await linked.locator('.tgs-count').innerText(),'1');
  await fit();
  for(const [query,id] of [[' @dRiVe ','drive'],['@Docs','drive'],['Google Sheets','drive'],['@Slides','drive'],['Notion','notion'],['@Slack','slack']]){
    await search.fill(query);assert.deepEqual(await ids(),[id]);
  }
  await button('Изчисти търсенето').click();
  assert.equal(await search.inputValue(),'');
  await button('Свържи',card('notion')).click();
  await card('notion').locator('input').fill('local-only');
  await linked.click();
  assert.equal(await page.locator('.tgs-directory form').count(),0);
  assert.deepEqual(await ids(),['calendar']);
  await search.fill('Notion');
  assert.deepEqual(await ids(),[]);
  await button('Покажи всички').click();
  assert.equal((await ids()).length,16);
  assert.deepEqual(actions,['core_connectors']);
  await linked.click();
  await button('Използвай',card('calendar')).click();
  assert.equal(await page.evaluate(()=>window.chosen),'@Calendar ');
  await button('Провери',card('calendar')).click();
  await page.locator('[data-access=verified]').waitFor();
  probeOK=false;
  await button('Провери',card('calendar')).click();
  await page.locator('[data-access=failed]').waitFor();
  assert.equal(await page.locator('[data-access=verified]').count(),0);
  probeOK=true;
  await search.fill('@Calendar');
  await page.evaluate(async()=>{
    sessionStorage.setItem('ted.plugin.state','fixture-state');
    location.hash='ted-plugins-return';
    await window.reloadApps();
  });
  await page.locator('[data-returned][data-provider=contacts][data-access=verified] .tgs-access:focus').waitFor();
  assert.deepEqual(await ids(),['calendar','contacts']);
  assert.equal(await linked.locator('.tgs-count').innerText(),'2');
  assert.equal(await page.evaluate(()=>sessionStorage.getItem('ted.plugin.state')),null);
  assert.equal(new URL(page.url()).hash,'#ted-plugins');
  await fit();
  page.once('dialog',dialog=>dialog.accept());
  await button('Премахни',card('contacts')).click();
  await page.locator('.tgs-empty').getByText('Все още няма свързани приложения.').waitFor();
  assert.equal(await linked.locator('.tgs-count').innerText(),'0');
  await button('Покажи всички').click();
  env={};
  await page.evaluate(()=>window.reloadApps());
  assert.equal(await page.locator('[data-access=missing]').count(),16);
  assert.equal(await button('Свържи').count(),0);
  await fit();
  const previous=actions.length;
  await page.evaluate(()=>{window.owner=false;return window.reloadApps()});
  assert.equal(actions.length,previous);
  assert.deepEqual(errors,[]);
  console.log('PASS directory',width);
  await page.close();
}

(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});
  try {await Promise.all([320,390,800].map(w=>check(browser,w)))}
  finally {await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
