'use strict';
// Local JPEG fixtures, including a non-16:9 frame to catch misplaced cursors.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright');
const mobile=name=>path.join(__dirname,'..','mobile',name);
async function run(browser,width,mode) {
  const page=await browser.newPage({viewport:{width,height:width>600?800:654}});
  const failures=[];
  page.setDefaultTimeout(4000);
  page.on('pageerror',err=>failures.push(err.message));
  await page.route('**/*',r=>{
    const url=new URL(r.request().url());
    if(url.hostname!=='test.invalid')return r.abort();
    if(url.pathname==='/live.mjs')return r.fulfill({path:mobile('ted-live-view.mjs'),contentType:'text/javascript'});
    if(url.pathname==='/')return r.fulfill({contentType:'text/html',body:'<!doctype html><meta charset="utf-8"><style>*{box-sizing:border-box}body{margin:0}'+
      fs.readFileSync(mobile('ted-desk.css'),'utf8')+'</style><div id="mount"></div>'});
    return r.abort();
  });
  await page.goto('https://test.invalid/');
  await page.evaluate(async mode=>{
    let parent=document.querySelector('#mount');
    if(mode==='shadow') parent=parent.attachShadow({mode:'open'});
    if(mode==='dialog') {
      parent.innerHTML='<div class="nda-win tg-app tg-full"><div class="tg-overlay"><section class="tg-dialog"><div class="tg-scroll"><div class="tpo-search"><div class="tpo-stack"></div></div></div></section></div></div>';
      parent=parent.querySelector('.tpo-stack');
    }
    const {liveView}=await import('/live.mjs');
    window.preview=liveView(parent);
    window.testControl=()=>{
      window.requests=0;
      window.preview=liveView(parent,{takeover:async()=>{
        window.requests++;
        return new Promise(resolve=>window.finish=resolve);
      }});
    };
    window.jpeg=(w,h)=>{
      const canvas=document.createElement('canvas');
      canvas.width=w;canvas.height=h;
      const ctx=canvas.getContext('2d');
      ctx.fillStyle='#efe9dd';ctx.fillRect(0,0,w,h);
      ctx.fillStyle='#3d5761';ctx.fillRect(0,0,w,h*.13);
      ctx.fillStyle='#718177';ctx.fillRect(w*.08,h*.2,w*.4,h*.58);
      ctx.fillStyle='#991111';ctx.fillRect(w*.75-4,h*.3-4,9,9);
      return canvas.toDataURL('image/jpeg').split(',')[1];
    };
  },mode);
  const card=page.locator('.ted-live-view .card'),dialog=page.locator('.ted-live-view dialog');
  const update=value=>page.evaluate(v=>preview.update(v),value);
  const frame=(w=1200,h=900)=>page.evaluate(([w,h])=>preview.update({site:'www.olx.bg',city:'Шумен',phase:'reveal',frame:jpeg(w,h),pointer:{x:.75,y:.3}}),[w,h]);
  const geometry=async target=>{
    const marker=await target.locator('.pointer').boundingBox(),image=await target.locator('img').boundingBox();
    assert(image.width>90&&image.height>40);
    assert(Math.abs((marker.x+marker.width*.125-image.x)/image.width-.75)<.01);
    assert(Math.abs((marker.y+marker.height*.08-image.y)/image.height-.30)<.01);
  };
  await update({phase:'list',site:'www.olx.bg',city:'Шумен'});
  assert.equal(await card.locator('img').getAttribute('src'),null);
  assert(await card.isDisabled());
  await frame();
  await card.locator('img').waitFor();
  const bounds=await card.locator('.screen').boundingBox();
  assert(Math.abs(bounds.width/bounds.height-16/9)<.01);
  assert(bounds.width<=width);
  assert.match(await card.innerText(),/Използване на браузъра на Тед/);
  assert.equal(await card.locator('.place').innerText(),'OLX.bg · Шумен');
  await geometry(card);
  await update({phase:'draft'});
  await card.click();await dialog.waitFor();
  assert.equal(Math.round((await dialog.boundingBox()).width),width);
  await geometry(dialog);
  await dialog.getByRole('button',{name:'Увеличи'}).click();
  assert((await dialog.locator('img').boundingBox()).width>=1200);
  await geometry(dialog);
  await dialog.getByRole('button',{name:'Намали'}).click();
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'hidden'});
  assert.equal(await dialog.locator('img').getAttribute('src'),null);
  await frame(1280,720);
  await page.waitForFunction(()=>preview.element.shadowRoot.querySelector('img').naturalWidth===1280);
  await geometry(card);
  await card.click();
  await dialog.getByRole('button',{name:'Затвори'}).click();
  await dialog.waitFor({state:'hidden'});
  await update({phase:'button',pointer:{x:1.04,y:0}});
  assert(!(await card.locator('.pointer').isVisible()));
  await update({phase:'photos',pointer:{x:0,y:0}});
  assert(await card.locator('.pointer').isVisible());
  await page.evaluate(()=>preview.stop());
  assert(await card.locator('img').isVisible());
  assert.equal(await card.getAttribute('data-state'),'idle');
  await update({site:'www.alo.bg',phase:'start'});
  assert.equal(await card.locator('img').getAttribute('src'),null);
  for(const phase of ['login','blocked']){
    await frame();await card.click();await dialog.waitFor();
    await page.evaluate(phase=>{
      preview.update({phase:'detail',frame:jpeg(1300,620)});
      preview.update({phase,frame:jpeg(500,500)});
    },phase);
    await dialog.waitFor({state:'hidden'});
    assert.equal(await page.locator('.ted-live-view img[src]').count(),0);
    assert(await card.isDisabled());
  }
  await update({phase:'list',site:'<img onerror=alert()>',frame:'https://test.invalid/invalid'});
  assert.equal(await card.locator('img').getAttribute('src'),null);
  await frame();await card.click();await dialog.waitFor();
  await page.evaluate(()=>{preview.destroy();preview.destroy();preview.update({phase:'list',frame:jpeg(860,650)})});
  assert.equal(await page.locator('.ted-live-view').count(),0);
  assert.equal(await page.evaluate(()=>preview.element.shadowRoot.childElementCount),0);
  assert.equal(await page.evaluate(()=>localStorage.length+sessionStorage.length),0);
  await page.evaluate(()=>window.testControl());
  await update({phase:'start',site:'www.olx.bg',city:'Шумен'});
  const take=dialog.getByRole('button',{name:'Поемете контрола'});
  await card.click();await dialog.waitFor();
  assert.equal(await dialog.locator('.tools strong').innerText(),'www.olx.bg');
  assert.equal(await dialog.locator('.state').innerText(),'Свързване…');
  assert(await take.isDisabled());
  assert(await dialog.getByText('Свързване с браузъра…',{exact:true}).isVisible());
  assert(await dialog.locator('.scale').isHidden());
  const rect=await take.boundingBox();
  assert(rect.y>0&&rect.y+rect.height<(await dialog.boundingBox()).height&&rect.x>=0&&rect.x+rect.width<=width);
  assert(await dialog.evaluate(el=>el.clientWidth>=el.scrollWidth&&el.scrollHeight<=el.clientHeight));
  await page.evaluate(()=>preview.update({phase:'list',frame:jpeg(1280,720),address:'https://www.olx.bg/ads?q=private#hidden'}));
  await dialog.locator('.viewport img').waitFor();
  assert.equal(await dialog.locator('.address').innerText(),'https://www.olx.bg/ads');
  assert.equal(await dialog.locator('.state').innerText(),'Тед управлява');
  assert(await take.isDisabled());
  await update({phase:'list',canTake:true});
  await update({phase:'detail'});
  assert(await take.isEnabled());
  await take.click();
  assert(await take.isDisabled());
  assert.equal(await dialog.locator('.state').innerText(),'Предавам контрола…');
  await page.evaluate(()=>{preview.element.shadowRoot.querySelector('.take').click();window.finish(false)});
  assert.equal(await page.evaluate(()=>window.requests),1);
  await dialog.getByText('Неуспешно предаване на контрола').waitFor();
  await frame();
  assert(await take.isDisabled());
  await update({phase:'list',canTake:true});
  await update({phase:'start',site:'www.alo.bg'});
  assert(await dialog.isVisible());
  assert(await take.isDisabled());
  assert.equal(await dialog.locator('.address').textContent(),'');
  assert.equal(await dialog.locator('.state').innerText(),'Свързване…');
  assert.equal(await page.locator('.ted-live-view img[src]').count(),0);
  await page.evaluate(()=>preview.update({phase:'list',frame:jpeg(1024,768),address:'https://www.olx.bg/old'}));
  await dialog.locator('.viewport img').waitFor();
  assert(await dialog.locator('.address').isHidden());
  assert(await take.isDisabled());
  await update({phase:'detail',canTake:true});
  await update({phase:'check',canTake:false});
  assert(await take.isDisabled());
  await update({phase:'check',canTake:true});
  await take.click();
  await page.evaluate(()=>window.finish(true));
  await dialog.waitFor({state:'hidden'});
  assert.equal(await page.evaluate(()=>window.requests),2);
  await card.click();await dialog.waitFor();
  assert(await take.isDisabled());
  await update({phase:'detail',canTake:true});
  await page.evaluate(()=>preview.stop());
  assert(await take.isHidden());
  await update({phase:'browser'});
  assert(await take.isDisabled());
  await update({phase:'login',canTake:true});
  assert(await dialog.isHidden());
  assert(await card.isDisabled());
  await page.evaluate(()=>{preview.destroy();preview.close()});
  assert.deepEqual(failures,[]);
  console.log('PASS',width,mode,'preview, coordinates, zoom, lifecycle, site and sign-in isolation, loading, control handoff');
  await page.close();
}
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||(fs.existsSync('/tmp/chromium')?'/tmp/chromium':undefined)});
  try{await Promise.all([[320,'dialog'],[390,'shadow'],[1366,'conversation']].map(([w,m])=>run(browser,w,m)))}finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
