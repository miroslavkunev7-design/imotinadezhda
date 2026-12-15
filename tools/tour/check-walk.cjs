#!/usr/bin/env node
// Browser regression test. Exercise the real project iframe, geometry and hit
// testing. Read the same position a visitor gets from "Share view" without
// invoking the OS share sheet, writing to the clipboard or posting data.
'use strict';
const assert=require('node:assert/strict');

const entrance={
  unit:3, key:'entry', scene:'ext_entry', start:[16.2,7.15], finish:[12.7,7.04],
  initial:'Отвори входа', opened:'Влез в сградата', arrival:'Извикай асансьора'
};

function crossings(floor){
  const a=floor*2-1, b=floor*2, hall='f'+floor+'_hall';
  const front=(unit,scene,start,finish)=>({
    unit,key:'u'+unit,scene:hall,end:scene,start,finish,
    initial:'Отвори ап. '+unit,opened:'Влез в ап. '+unit,arrival:'Към дневната'
  });
  const terrace=(unit,key,scene,end,start,finish)=>({
    unit,key:'a'+unit+'_'+key,scene,end,start,finish,
    initial:key==='loggia'?'Към лоджията':'Към балкона',opened:'През прага',arrival:'Вътре'
  });
  return [
    front(a,'a3_entry',[10.675,7.2],[8.725,7.2]),
    front(b,'a4_entry',[10.4,7.525],[10.4,5.575]),
    terrace(a,'balcony','a3_living','a3_balcony',[3.05,1.035],[3.05,-.915]),
    terrace(b,'balcony','a4_bed1','a4_balcony',[8.42,1.535],[8.42,-.415]),
    terrace(a,'loggia','a3_bed4','a3_loggia',[7,10.75],[8.945,10.95]),
    terrace(b,'living_balcony','a4_living','a4_balcony',[6.215,-.75],[8.165,-.75])
  ];
}

async function checkWalk(page,origin,touch,door=entrance,furnished=false){
  const {unit,key,scene,start,finish}=door;
  const entry=key==='entry';
  const errors=[];
  page.on('pageerror',err=>errors.push(err.message));
  await page.addInitScript(()=>{
    if(!location.pathname.includes('/tour/shumen/'))return;
    let last,log=[],run=0;
    const intercept=async data=>{last=typeof data==='string'?data:data.url};
    Object.defineProperties(navigator,{
      share:{value:intercept},
      clipboard:{value:{writeText:intercept}}
    });
    const sample=()=>{
      document.getElementById('share').click();
      const p=new URL(last).searchParams;
      log.push([+p.get('x'),+p.get('y'),+p.get('yaw'),+p.get('pitch'),
        (p.get('open')||'').split('.'),p.get('scene'),+p.get('u'),p.get('mode')]);
    };
    window.recordWalk=()=>{
      log=[];
      const id=++run;
      const frame=()=>{if(id===run){sample();requestAnimationFrame(frame)}};
      frame();
    };
    window.readWalk=()=>{run++;sample();return log};
  });
  const dx=finish[0]-start[0],dy=finish[1]-start[1],length=Math.hypot(dx,dy);
  const yaw=entry?-92:Math.atan2(dx,dy)*180/Math.PI;
  const pitch=entry?-18:Math.atan2(-1.60,length)*180/Math.PI;
  const url=new URL('/mobile/nc-shumen.html',origin);
  const q=url.searchParams;
  for(const [k,v] of Object.entries({tour:360,u:unit,scene,yaw,pitch}))q.set(k,v);
  if(!entry){q.set('x',start[0]);q.set('y',start[1])}
  if(furnished)q.set('mode','furnished');
  await page.goto(url.href,{waitUntil:'domcontentloaded'});
  const el=await page.waitForSelector('iframe[src*="tour/shumen"]',{timeout:45000});
  const f=await el.contentFrame();
  const waitNext=text=>f.waitForFunction(text=>{
    const button=document.querySelector('#next');
    return document.querySelector('#loader')?.hidden&&button?.textContent.trim()===text;
  },text,{timeout:180000});
  await waitNext(door.initial);
  assert.equal(await f.locator('#viewer').getAttribute('data-engine'),'walk');
  assert.equal(await f.locator('#bds').getAttribute('aria-pressed'),String(!furnished));
  await f.locator('#clearView').click({timeout:30000});
  const box=await f.locator('#look').boundingBox();
  assert.ok(box);
  // One line of sight meets the moving leaf, then the destination on
  // the floor behind it. Two taps must be two independent decisions.
  const x=box.x+box.width*(entry?.502:.5);
  const y=box.y+box.height*(entry?(touch?.538:.5634):.5);
  const capture=async end=>{
    await f.evaluate(()=>window.recordWalk());
    if(touch)await page.touchscreen.tap(x,y);
    else await page.mouse.click(x,y);
    await waitNext(end);
    return f.evaluate(()=>window.readWalk());
  };
  const still=await capture(door.opened);
  const eye=still[0].slice(0,4);
  const distance=(p,q)=>Math.hypot(p[0]-q[0],p[1]-q[1]);
  assert.ok(distance(eye,start)<.002);
  assert.ok(Math.abs((eye[2]-yaw+540)%360-180)<.06&&Math.abs(eye[3]-pitch)<.06);
  assert.ok(still.length>4&&!still[0][4].includes(key)&&still.at(-1)[4].includes(key));
  for(const sample of still){
    assert.deepEqual(sample.slice(0,4),eye,'A door click moved the eye');
    assert.equal(sample[5],scene);
    assert.equal(sample[6],unit);
    assert.equal(sample[7],furnished?'furnished':null);
  }
  const walk=await capture(door.arrival);
  assert.ok(walk.length>=12);
  let progress=0,maxStep=0;
  for(const [i,s] of walk.entries()){
    const travelled=((s[0]-start[0])*dx+(s[1]-start[1])*dy)/length;
    assert.ok(travelled>=progress-.002,'Walk reversed at frame '+i);
    progress=travelled;
    if(i)maxStep=Math.max(maxStep,distance(s,walk[i-1]));
    assert.ok(s[4].includes(key),'Door closed during the walk');
    assert.deepEqual(s.slice(2,4),eye.slice(2),'Floor click overrode the viewing direction');
    assert.equal(s[6],unit);
  }
  const last=walk.at(-1);
  assert.ok(maxStep<.18,'Discontinuous position');
  if(door.end)assert.equal(last[5],door.end);
  assert.ok(distance(last,finish)<.06);
  assert.deepEqual(errors,[]);
  return {key,unit,furnished,opening:still.length,walking:walk.length,maxStep,eye,finish:last.slice(0,4)};
}

module.exports=checkWalk;
module.exports.crossings=crossings;
if(require.main===module)(async()=>{
  const browser=await require('playwright').chromium.launch();
  const origin=process.argv.slice(2).find(a=>a.startsWith('http'))||'http://127.0.0.1:8080';
  async function run(touch,door,furnished){
    const viewport=touch?{width:390,height:844}:{width:1280,height:720};
    const page=await browser.newPage({viewport,hasTouch:touch,isMobile:touch,deviceScaleFactor:1});
    try{console.log(viewport,await checkWalk(page,origin,touch,door,furnished))}
    finally{await page.context().close()}
  }
  try{
    for(const touch of [false,true])await run(touch);
    if(process.argv.includes('--all')){
      for(const f of [1,2,3])for(const [i,d] of crossings(f).entries()){
        await run(Boolean((f+i)%2),d,Boolean((Math.floor(i/2)+f)%2));
      }
    }
  }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
