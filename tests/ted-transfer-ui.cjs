'use strict';
// Exercise the real property search, streaming reader, preview and manual controller.
// Only the page shell, CRM identity and network are fixtures. No live browser or CRM calls.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright');
const mobile=name=>path.join(__dirname,'..','mobile',name);
const ownerId='ca330ae2-ae99-451a-bb70-43ddf4b24e4f';
const site='www.olx.bg',origin='https://'+site,url=origin+'/d/ad/test-IDaB0.html';
const ticket='control-test-only',session='p2.'+'T'.repeat(48),rotated='p2.'+'R'.repeat(48);
const fixture={ownerId,site,origin,url,ticket,session,rotated};

async function test(browser,width,height,order) {
  const page=await browser.newPage({viewport:{width,height},hasTouch:width<600});
  page.setDefaultTimeout(5000);
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/*',route=>{
    const u=new URL(route.request().url());
    if(u.hostname!=='ted.test'){errors.push('unexpected external request');return route.abort()}
    if(u.pathname==='/')return route.fulfill({contentType:'text/html',body:
      '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+
      '<style>*{box-sizing:border-box}body{margin:0}'+fs.readFileSync(mobile('ted-desk.css'),'utf8')+'</style>'+
      '<div class="nda-win tg-app tg-full"><div class="tg-pane"><div class="tg-header">Тед</div>'+
      '<div class="tg-main"><div class="nda-list"></div><div class="nda-foot"></div></div></div>'+
      '<div class="tg-overlay"><section class="tg-dialog"><div class="tg-bar"><strong>Тед · Апартаменти от собственик</strong></div>'+
      '<div class="tg-scroll"></div></section></div></div>'});
    if(/^\/mobile\/ted-(?:(?:property-search|screen|live-view)\.mjs|computer\.js)$/.test(u.pathname))
      return route.fulfill({path:mobile(path.basename(u.pathname)),contentType:'text/javascript'});
    if(!u.pathname.startsWith('/mobile/crm/assets/'))errors.push('unexpected route '+u.pathname);
    return route.abort();
  });
  await page.goto('https://ted.test/');
  await page.evaluate(async({ownerId,site,origin,url,ticket,session,rotated})=>{
    const {propertySearch}=await import('/mobile/ted-property-search.mjs');
    const root=document.querySelector('.tg-scroll'),cover=document.querySelector('.tg-overlay');
    const main=document.querySelector('.tg-main'),foot=document.querySelector('.nda-foot');
    window.ND={user:{id:ownerId}};
    const token=async()=>'synthetic-jwt';
    // Match ted-desk propertyView, including moving the standalone view outside the transcript.
    const ctx={userKey:ownerId,isOwner:()=>window.ND.user?.id===ownerId,token,
      present(){
        if(!root.classList.contains('tg-live-chat')){
          root.className='tg-live-chat';main.insertBefore(root,foot);
          cover.hidden=true;cover.replaceChildren();
        }
        root.scrollTop=0;
      },
      computer:async(url,handoff)=>{
        const pc=await import('/mobile/ted-computer.js');
        if(ctx.isOwner()&&root.isConnected)return pc.openComputer({token,url,task:'',dot:false,handoff});
      }
    };
    const encode=new TextEncoder();
    const jpeg=offset=>{
      const c=document.createElement('canvas');c.width=1280;c.height=720;
      const g=c.getContext('2d');
      g.fillStyle='#f0f3f4';g.fillRect(0,0,c.width,c.height);
      g.fillStyle='#15393a';g.fillRect(0,0,c.width,82);
      g.fillStyle='#fff';g.font='bold 30px sans-serif';g.fillText('Тестов екран · Шумен',42,51);
      for(let i=0;i<5;i++){
        const y=114+142*i;
        g.fillStyle='#fff';g.fillRect(38,y,1204,119);
        g.fillStyle=['#42777a','#678584','#97adb1'][(i+offset)%3];g.fillRect(52,y+10,190,99);
        g.fillStyle='#1b3d3f';g.fillText('Тестова обява №'+(i+offset+1),276,y+65);
      }
      return c.toDataURL('image/jpeg');
    };
    const initial=jpeg(0),scrolled=jpeg(2);
    window.calls=[];window.networkErrors=[];
    let stream,searches=0;
    const emit=(controller,obj)=>{
      const bytes=encode.encode(JSON.stringify(obj)+'\n');
      // Deliberately split a line mid-frame. It may arrive in more than one network chunk.
      const offset=bytes.indexOf(208);
      const n=offset<0?Math.floor(bytes.length/2):offset+1;
      controller.enqueue(bytes.subarray(0,n));controller.enqueue(bytes.subarray(n));
    };
    const base={ok:true,site,city:'Шумен'};
    window.sendControl=()=>emit(stream,{phase:'detail',control:ticket});
    window.sendFrame=()=>emit(stream,{phase:'list',address:url,frame:initial.split(',')[1],pointer:{x:.45,y:.3}});
    window.sendHandoff=()=>{
      emit(stream,{result:{...base,status:'taken',handoff:{device:'desktop',session,url}}});
      stream.close();
    };
    window.fetch=async(path,options)=>{
      const headers=new Headers(options.headers),data=JSON.parse(options.body);
      if(path!=='/api/voice?fn=browser'||options.method!=='POST'||headers.get('authorization')!=='Bearer synthetic-jwt'||
        options.cache!=='no-store'||options.redirect!=='error') window.networkErrors.push('invalid request');
      calls.push(data);
      switch(data.action) {
        case 'owner_search': {
          if(headers.get('accept')!=='application/x-ndjson')window.networkErrors.push('not streaming');
          const body=new ReadableStream({start(controller){
            if(++searches===1)stream=controller;
            else{
              emit(controller,{phase:'check',address:url,frame:scrolled.split(',')[1]});
              emit(controller,{result:{...base,status:'ok',seen:1,eligible:1,saved:1,duplicates:0,
                missingPhone:0,missingPhotos:0,folderId:'test-folder',restored:true}});
              controller.close();
            }
          }});
          return new Response(body,{headers:{'content-type':'application/x-ndjson; charset=utf-8'}});
        }
        case 'owner_take': return new Promise(resolve=>{window.ack=()=>resolve(Response.json({ok:true}))});
        case 'look': return new Promise(resolve=>{window.showPage=()=>resolve(Response.json({
          ok:true,url,session,shot:initial,w:1280,h:720,status:'ok'}))});
        case 'scroll': return Response.json({ok:true,url,session:rotated,shot:scrolled,w:1280,h:720,status:'ok'});
        case 'reset': return Response.json({ok:true});
        default: window.networkErrors.push('unexpected action');return Response.json({ok:false},{status:400});
      }
    };
    propertySearch(root,ctx,'olx');
  },fixture);

  const button=(name,root=page)=>root.getByRole('button',{name,exact:true});
  const calls=()=>page.evaluate(()=>window.calls);
  const card=page.locator('.ted-live-view .card'),preview=page.locator('.ted-live-view dialog');
  const manual=page.locator('[data-ted-modal=computer] dialog');
  const take=button('Поемете контрола',preview),give=button('Върнете на Тед',manual);
  const fit=async root=>{
    const issues=await root.evaluate(el=>[el,...el.querySelectorAll('header,main,.tools,.stage,#screen,#return,.take')]
      .filter(n=>n.getClientRects().length&&n.scrollWidth>n.clientWidth+2).map(n=>n.id||n.className||n.tagName));
    assert.deepEqual(issues,[]);
  };
  await button('Бургас').click();
  await button('Търси и запази').click();
  const search={action:'owner_search',ownerId,site,city:'Шумен',approval:'drafts-drive-v1'};
  await card.click();await preview.waitFor();
  assert.deepEqual(await calls(),[search]);
  assert.equal(await page.locator('.nda-list .ted-live-view').count(),0);
  assert.equal(await preview.locator('.state').innerText(),'Свързване…');
  assert(await take.isDisabled());
  await page.evaluate(()=>window.sendFrame());
  await preview.locator('.viewport img').waitFor();
  assert.equal(await preview.locator('.address').innerText(),url);
  assert.equal(await preview.locator('.state').innerText(),'Тед управлява');
  assert(await take.isDisabled());
  await page.evaluate(()=>window.sendControl());
  await fit(preview);
  await take.click();
  await page.waitForFunction(()=>typeof window.ack==='function');
  assert(await take.isDisabled());
  assert.equal(await preview.locator('.state').innerText(),'Предавам контрола…');
  assert.deepEqual(await calls(),[search,{action:'owner_take',ownerId,origin,ticket}]);
  await page.evaluate(first=>first==='ack'?window.ack():window.sendHandoff(),order);
  await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
  assert.equal((await calls()).length,2,'Neither signal alone may open the manual browser');
  assert.equal(await manual.count(),0);
  await page.evaluate(first=>first==='ack'?window.sendHandoff():window.ack(),order);
  await page.waitForFunction(()=>typeof window.showPage==='function');
  await preview.waitFor({state:'hidden'});
  await manual.waitFor();
  assert.equal(await manual.locator('#site-title span').innerText(),'Свързване…');
  const args={origin,device:'desktop',session,profile:true};
  assert.deepEqual((await calls())[2],{...args,action:'look'});
  await page.evaluate(()=>window.showPage());
  await give.waitFor();
  assert.equal(await manual.locator('#site-title span').innerText(),'Вие управлявате');
  assert.equal(await manual.locator('#remote input').inputValue(),url);
  assert.equal(await manual.locator('#site-title strong').innerText(),site);
  await fit(manual);
  await manual.locator('#capture img').evaluate(img=>{window.initialImage=img.src});
  assert(await page.evaluate(()=>window.initialImage.startsWith('data:image/jpeg;base64,')));
  await button('Надолу',manual).click();
  await page.waitForFunction(()=>window.calls.length===4);
  assert.deepEqual((await calls())[3],{...args,action:'scroll',dy:560});
  await page.waitForFunction(()=>{
    const root=document.querySelector('[data-ted-modal=computer]').shadowRoot;
    const img=root.querySelector('#capture img');
    return img.src!==window.initialImage&&img.complete&&img.naturalWidth===1280&&!root.querySelector('#return').disabled;
  });
  await give.click();
  await manual.waitFor({state:'detached'});
  await page.locator('.tpo-card').getByText('Проверката приключи',{exact:true}).waitFor();
  assert.deepEqual((await calls()).slice(4),[{...args,action:'reset',session:rotated},search]);
  assert.deepEqual(await page.locator('.tpo-count b').allTextContents(),['1','1','1','0','0','0']);
  assert.equal(await page.locator('.tpo-result a').getAttribute('href'),'https://drive.google.com/drive/folders/test-folder');
  assert.equal(await card.getAttribute('data-state'),'idle');
  assert.deepEqual(await page.evaluate(()=>window.networkErrors),[]);
  assert.equal(await page.evaluate(()=>localStorage.length+sessionStorage.length),0);
  assert.deepEqual(errors,[]);
  await page.close();
  console.log('PASS',width,order+' first','search → preview → request and handoff → look → scroll → return → search → result');
}
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||(fs.existsSync('/tmp/chromium')?'/tmp/chromium':undefined)});
  try{await Promise.all([[320,640,'ack'],[390,844,'stream'],[1366,800,'ack']].map(args=>test(browser,...args)))}
  finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
