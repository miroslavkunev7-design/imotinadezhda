'use strict';
// In-process browser fixtures only. No account, external site or model is used.
const {chromium}=require('playwright');
const fs=require('node:fs'),path=require('node:path');
const assert=require('node:assert/strict');

async function check(browser,width,height){
  const page=await browser.newPage({viewport:{width,height},hasTouch:width<700,serviceWorkers:'block'});
  const errors=[];
  page.on('pageerror',err=>errors.push(err.message));
  page.setDefaultTimeout(4800);
  await page.route('**/*',r=>{
    const url=new URL(r.request().url());
    if(url.hostname==='test.invalid'){
      if(url.pathname==='/')return r.fulfill({contentType:'text/html',body:'<!doctype html><meta charset="utf-8"><body></body>'});
      if(/^\/mobile\/ted-(computer\.js|live-view\.mjs|screen\.mjs)$/.test(url.pathname))
        return r.fulfill({contentType:'text/javascript',path:path.join(__dirname,'..',url.pathname)});
      if(url.pathname==='/mobile/crm/assets/ted-avatar-v1.webp')return r.abort();
    }
    errors.push(url.href);
    return r.abort();
  });
  await page.goto('https://test.invalid/');
  await page.evaluate(async()=>{
    const {openComputer}=await import('/mobile/ted-computer.js');
    const host='https://www.olx.bg';
    const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
    function frame(device) {
      canvas.width=device==='phone'?412:1280;canvas.height=800;
      ctx.fillStyle='#f8f8fc';ctx.fillRect(0,0,canvas.width,canvas.height);
      ctx.fillStyle='#183d42';ctx.fillRect(0,0,canvas.width,90);
      ctx.fillStyle='#fff';ctx.font='bold 34px sans-serif';ctx.fillText('OLX',30,56);
      ctx.fillStyle='#85b6c8';ctx.fillRect(18,122,canvas.width-36,470);
      ctx.fillStyle='#26394b';ctx.fillText('Апартамент',30,675);
      return {shot:canvas.toDataURL('image/jpeg'),w:canvas.width,h:canvas.height};
    }
    window.ND={user:{id:'test-owner'}};
    window.calls=[];window.events=[];
    window.start=opts=>openComputer({token:async()=>'fixture',url:host+'/ad',...opts});
    window.handoff=()=>start({handoff:{device:'desktop',session:'paused-session',onReturn:()=>events.push('returned')}});
    window.fetch=async (url,options)=>{
      if(url!=='/api/voice?fn=browser'||options.headers.Authorization!=='Bearer fixture'||options.method!=='POST')
        throw Error('unexpected request');
      const body=JSON.parse(options.body),op=body.operation||body.action;
      calls.push(body);events.push(op);
      const dot=body.action==='dot_browser'?{dot:true,ownerId:'test-owner'}:{};
      const result={ok:true,session:'session-'+calls.length,url:body.url||host+'/ad',...frame(body.device),...dot};
      const reply=(obj,status=200)=>new Response(JSON.stringify(obj),{status,headers:{'Content-Type':'application/json'}});
      if(op==='reset'){
        if(window.delayReset)await new Promise(r=>window.finishReset=r);
        events.push('reset-done');
        return reply({ok:true,...dot});
      }
      if(op==='owner_take'){
        if(window.delayAck)await new Promise(r=>window.finishAck=r);
        events.push('ack');
        return window.deny?reply({ok:false,error:'Отказ'},409):reply({ok:true});
      }
      if(op==='agent'){
        if(window.complete)return reply({...result,status:'done',answer:'Готово'});
        const encoder=new TextEncoder();
        return new Response(new ReadableStream({
          start(c){
            function write(obj){c.enqueue(encoder.encode(JSON.stringify(obj)+'\n'));}
            write({phase:'browser',control:'memory-only-ticket',frame:result.shot.split(',')[1]});
            write({phase:'browser',pointer:{x:.5,y:.6}});
            window.finishStream=(status,empty)=>{
              write({result:{...result,shot:empty?'':result.shot,status,session:'transferred-session',steps:[{action:'scroll',say:'Преглед'}]}});
              c.close();events.push('stream-end');
            };
          },
          cancel(){events.push('cancel');}
        }),{headers:{'Content-Type':'application/x-ndjson'}});
      }
      if(window.waiting)await new Promise(r=>window.loaded=r);
      if(window.login&&op==='look')return reply({...result,status:'login',shot:'',
        login:{origin:host,challenge:'challenge',submit:3,fields:[{i:1,label:'Имейл'},{i:2,label:'Парола',secret:true}]}});
      if(op==='signin'){window.login=false;return reply({...result,canSave:true,persist:true});}
      return reply(result);
    };
  });
  const modal=page.locator('[data-ted-modal=computer]');
  const q=selector=>modal.locator(selector);
  const visible=selector=>q(selector).waitFor({state:'visible'});
  const hidden=selector=>q(selector).waitFor({state:'hidden'});
  const calls=()=>page.evaluate(()=>window.calls);
  const waitOp=action=>page.waitForFunction(a=>calls.at(-1)?.action===a,action);
  const idle=()=>visible('main[aria-busy=false]');
  const fit=async()=>{
    const rect=await q('dialog.manual').boundingBox();
    assert.equal(Math.round(rect.width),width);assert.equal(Math.round(rect.height),height);
    assert(await q('main').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  };
  try{
    await page.evaluate(()=>{window.waiting=true;handoff();});
    await visible('#waiting');await fit();
    assert.equal(await q('#site-title span').textContent(),'Свързване…');
    assert.equal(await q('#site-title strong').textContent(),'www.olx.bg');
    assert.equal(await q('.dots i').count(),3);
    assert.equal(await q('main').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(45, 57, 72)');
    assert.deepEqual(await calls(),[{action:'look',origin:'https://www.olx.bg',profile:true,session:'paused-session',device:'desktop'}]);
    await page.evaluate(()=>{window.waiting=false;loaded();});
    await idle();await visible('#return');await fit();
    assert.equal(await q('#site-title span').textContent(),'Вие управлявате');
    const pill=await q('#return').boundingBox();
    assert(pill.y+pill.height<=height&&pill.y>height-100&&pill.width>Math.min(width*.78,350));
    const image=q('#capture img'),rect=await image.boundingBox();
    assert(rect.width>240&&rect.height>100&&rect.y+rect.height<height);
    const p={x:rect.x+rect.width*.31,y:rect.y+rect.height*.44};
    if(width<700)await page.touchscreen.tap(p.x,p.y);else await page.mouse.click(p.x,p.y);
    await waitOp('click');await idle();
    const tap=(await calls()).at(-1);
    assert(Math.abs(tap.x-1280*.31)<6&&Math.abs(tap.y-800*.44)<6);
    const prev=(await calls()).length;
    if(width<700){
      const cdp=await page.context().newCDPSession(page);
      for(const [type,dy] of [['touchStart',0],['touchMove',-55],['touchEnd',null]])
        await cdp.send('Input.dispatchTouchEvent',{type,touchPoints:dy===null?[]:[{x:p.x,y:p.y+dy}]});
      await cdp.detach();
    }else{
      await page.mouse.move(p.x,p.y);await page.mouse.wheel(0,240);
    }
    await waitOp('scroll');await idle();
    const after=await calls();
    assert.equal(after.length,prev+1);assert(after.at(-1).dy>0);
    await q('#up').click();await idle();
    assert.equal((await calls()).at(-1).dy,-560);
    await q('#zoom').click();
    assert((await image.boundingBox()).width>rect.width);
    await q('#zoom').click();
    if(height<490)await q('#menu').click();
    await q('#remote input').fill('https://other.invalid/');
    await q('#remote input').press('Enter');
    await visible('output.bad');
    assert(!(await calls()).some(r=>r.url?.includes('other.invalid')));
    await q('#remote input').fill('https://www.olx.bg/next');
    await q('#remote input').press('Enter');await waitOp('goto');await idle();
    assert.equal((await calls()).at(-1).url,'https://www.olx.bg/next');
    await page.evaluate(()=>window.delayReset=true);
    await q('#return').click();await waitOp('reset');
    assert(!(await page.evaluate(()=>events.includes('returned'))));
    await page.evaluate(()=>{window.delayReset=false;finishReset();});
    await page.waitForFunction(()=>events.includes('returned'));
    assert.deepEqual(await page.evaluate(()=>events.slice(-3)),['reset','reset-done','returned']);
    await page.evaluate(()=>{window.login=true;handoff();});
    await visible('#login');await hidden('#return');
    await q('#fields input').first().fill('broker@example.invalid');
    await q('#fields input[type=password]').fill('fixture-secret');
    await q('#login button').click();
    await visible('#choice');await hidden('#return');
    assert.equal(await q('#fields input').count(),0);
    await q('#save').click();await visible('#return');await idle();
    assert((await calls()).at(-1).confirmed);
    await q('#close').click();await hidden('dialog');
    assert.equal(await page.evaluate(()=>events.filter(e=>e==='returned').length),1);
    assert((await calls()).filter(c=>c.action!=='signin').every(c=>!JSON.stringify(c).includes('fixture-secret')));

    await page.evaluate(()=>{window.delayAck=true;start({task:'Намери обяви'});});
    await idle();await hidden('#return');
    await q('#agent button').click();await visible('.ted-live-view .card');
    await q('.ted-live-view .card').click();await visible('.take');
    await q('.take').click();await waitOp('owner_take');
    assert.deepEqual((await calls()).at(-1),{action:'owner_take',ownerId:'test-owner',origin:'https://www.olx.bg',ticket:'memory-only-ticket'});
    assert(!(await modal.evaluate(el=>el.shadowRoot.innerHTML.includes('memory-only-ticket'))));
    if(width<700){
      await page.evaluate(()=>{window.delayAck=false;finishAck();});
      await hidden('#return');await visible('main[aria-busy=true]');
      await page.evaluate(()=>finishStream('taken',true));
    }else{
      await page.evaluate(()=>finishStream('taken',false));
      await hidden('#return');await visible('main[aria-busy=true]');
      await page.evaluate(()=>{window.delayAck=false;finishAck();});
    }
    await visible('#return');await idle();await fit();
    assert.equal(await q('.ted-live-view').count(),0);
    if(width<700)assert.equal((await calls()).at(-1).session,'transferred-session');
    await page.evaluate(()=>window.complete=true);
    await q('#return').click();await visible('#result');await idle();
    assert.equal(await q('#result').innerText(),'Готово');
    await hidden('#return');
    assert.equal((await calls()).at(-1).history[0].action,'scroll');
    await q('#close').click();
    await page.evaluate(()=>{window.complete=false;window.deny=true;start({task:'Провери'});});
    await idle();await q('#agent button').click();await q('.ted-live-view .card').click();
    await q('.take').click();await waitOp('owner_take');
    await visible('main[aria-busy=true]');await hidden('#return');
    await page.evaluate(()=>finishStream('done'));
    await idle();await hidden('#return');await q('#close').click();
    await page.evaluate(()=>{start({dot:true});});
    await idle();await visible('dialog.dot');
    assert.equal(await q('#return').count(),0);assert.equal(await q('#waiting').count(),0);
    assert.equal((await calls()).at(-1).action,'dot_browser');
    await q('#close').click();
    assert.equal(await page.evaluate(()=>localStorage.length+sessionStorage.length),0);
    assert.deepEqual(errors,[]);
    console.log('PASS',width,'manual viewport, controls, private login, ordered takeover, refusal and Dot isolation');
  }finally{await page.close();}
}
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||(fs.existsSync('/tmp/chromium')?'/tmp/chromium':undefined)});
  try{await Promise.all([[320,640],[390,844],[1366,800]].map(([w,h])=>check(browser,w,h)));}
  finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
