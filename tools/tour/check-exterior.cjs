#!/usr/bin/env node
// Compare what the visitor can select before and after the outdoor pass.
// Requires a second checkout (or git archive) containing mobile/tour/shumen.
// All requests are served from disk. No site or user account is involved.
'use strict';
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {buildSync}=require('esbuild');
const {createHash}=require('node:crypto');
const source=path.resolve(__dirname,'../../mobile/tour/shumen');
const materials=/^(street|sunlight|bounce|fronts|parking|roots|verges|tree-2|geranium|petals)(-mobile|-high|-wood)?\./;
const {nodes}=require(path.join(source,'coordinates.json'));
const views=[
  ['ext_street',52,16],['ext_street',18,-12],['ext_front',0,18],['ext_front',-62,-14],
  ['ext_cafe',-86,13],['ext_shop',101,0],['ext_rear',127,2],['ext_yard',-119,-14],
  ['ext_side',-124,12],['ext_entry',-91,-5],['ext_entry',-91,-5,{entry:1}],
  ['lobby_entry',-59,-6],['stair_g',14,5],['f2_hall',-127,-6],['f2_hall',-127,-6,{u3:1}],
  ['a3_entry',-91,-17],['a3_living',-161,-12,{a3_balcony:1}],
  ['a3_balcony',-140,-12,{a3_balcony:1}],['a3_loggia',-36,-5,{a3_loggia:1}],
  ['a4_balcony',-149,-8,{a4_balcony:1}],['a4_bed1',181,-13,{a4_balcony:1}],
  [[-5.31,-4.41,2.38],-4,-28],[[3.71,-6.10,2.4],58,-17],[[16.24,6.11,1.81],-61,-16]
].map(([place,yaw,pitch,doors={}])=>{
  const [x,y,z]=typeof place==='string'?nodes[place]:place;
  return {x,y,z,yaw,pitch,doors,zoom:1,lift:{height:.25,level:0,gap:0}};
});

async function run(browser,scene,touch,skip=false){
  const viewport=touch?{width:390,height:844}:{width:1280,height:800};
  const page=await browser.newPage({viewport,hasTouch:touch,deviceScaleFactor:1});
  const body='<!DOCTYPE html><body style="margin:0"><div id="look" style="position:fixed;inset:0"></div>';
  const denied=new Set(),errors=[];
  page.on('pageerror',e=>errors.push(String(e)));
  await page.route('**/*',route=>{
    const {origin,pathname}=new URL(route.request().url());
    if(origin!=='https://local.invalid')return route.abort();
    if(pathname==='/')return route.fulfill({contentType:'text/html',body});
    if(!/^\/models\/[\w.-]+\.(bin|webp)$/.test(pathname))return route.abort();
    if(skip&&materials.test(path.basename(pathname))){
      denied.add(pathname);
      return route.fulfill({status:404,body:''});
    }
    return route.fulfill({path:path.join(scene,pathname)});
  });
  const code=buildSync({stdin:{contents:"export {World} from './world.js'",resolveDir:scene},
    write:false,bundle:true,platform:'browser',format:'iife',globalName:'Engine'}).outputFiles[0].text;
  try{
    await page.goto('https://local.invalid/');
    await page.addScriptTag({content:code});
    const result=await page.evaluate(async({views,skip})=>{
      const w=new Engine.World(document.querySelector('#look'),()=>{},()=>{throw Error('Context lost')});
      const grid=[];
      try{
        await Promise.all(['shell','core','bds','site','interior'].map(n=>w.load(n)));
        if(w.daylight){
          const ready=w.daylight.hasBounce.value&&w.daylight.hasSun.value&&w.daylight.hasStreet.value&&
            w.shopMap&&w.verges?.length&&w.details?.length&&w.planters?.length;
          if(Boolean(ready)===skip)throw Error('Unexpected outdoor layer state');
          const car=w.parts.get('site').surfaces.find(o=>o.userData.layer==='vehicle');
          if(!car||car.material.visible!==skip)throw Error('Original car hull not retained');
          if(skip){
            // Simulate a connection losing all optional layers after the
            // main model has arrived. The live renderer should still draw.
            w.dpr=.5;w.resize();
            w.draw(views[0]);
            if(!w.renderer.info.render.triangles||w.renderer.getContext().isContextLost())throw Error('No fallback image');
          }
        }
        for(const furnished of [false,true]){
          w.setMode(furnished);
          for(const state of views){
            w.pose(state);
            for(let i=0;i<9;i++)for(let j=0;j<7;j++){
              const {hits,vector}=w.raycast((i+.5)*w.width/9,(j+.5)*w.height/7,(i+j)%3?'solid':'all');
              const pt=hits[0];
              const aim=vector.map(x=>+x.toFixed(7));
              grid.push(pt?[...aim,pt.node||pt.layer,...pt.p.map(x=>+x.toFixed(5))]:aim);
            }
          }
        }
        return grid;
      }finally{w.dispose()}
    },{views,skip});
    assert.deepEqual(errors,[]);
    if(skip)assert.ok(denied.size>=10,'missing-asset test did not intercept the expected resources');
    return result;
  }finally{await page.close()}
}

(async()=>{
  if(!process.argv[2])throw Error('Pass the root of a reference checkout');
  const original=path.resolve(process.argv[2],'mobile/tour/shumen');
  assert.ok(fs.existsSync(path.join(original,'world.js')));
  const browser=await chromium.launch({
    executablePath:process.env.CHROMIUM_PATH||undefined,
    args:['--disable-dev-shm-usage',...(process.env.WALK_MESA?['--ignore-gpu-blocklist','--use-gl=angle','--use-angle=gl-egl']:['--enable-unsafe-swiftshader'])]
  });
  try{
    for(const mobile of [true,false]){
      const before=await run(browser,original,mobile);
      const after=await run(browser,source,mobile);
      function compare(actual,mode){
        assert.equal(before.length,actual.length);
        for(let i=0;i<before.length;i++)assert.deepEqual(actual[i],before[i],'Ray '+i+' '+mode);
        const sum=createHash('sha256').update(JSON.stringify(actual)).digest('hex');
        console.log(mobile?'phone':'desktop',mode,before.length,'identical rays',sum.slice(0,16));
      }
      compare(after,'full');
      if(mobile)compare(await run(browser,source,mobile,true),'offline details');
    }
  }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1;});
