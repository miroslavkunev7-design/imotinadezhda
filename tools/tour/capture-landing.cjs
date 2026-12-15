// Regenerate the closed-door gallery view with exactly the tour shaders,
// floor lights and cab reflections. Only serve the local 3D build.
'use strict';
const {chromium}=require('playwright');
const fs=require('node:fs/promises');
const path=require('node:path');
const root=path.resolve(__dirname,'../../mobile/tour/shumen');

async function capture(){
  const folder=path.join(process.env.TOUR_WORK,'web');
  await fs.mkdir(folder,{recursive:true});
  const index=await fs.readFile(path.join(root,'index.html'),'utf8');
  const entry=index.match(/dist\/part-world-[A-Z0-9]+\.js/);
  if(!entry)throw Error('Build the tour first');
  const browser=await chromium.launch({
    executablePath:process.env.CHROMIUM_PATH||undefined,
    args:process.env.WALK_MESA?['--ignore-gpu-blocklist','--use-gl=angle','--use-angle=gl-egl']:['--enable-unsafe-swiftshader']
  });
  try{
    const page=await browser.newPage({viewport:{width:1800,height:1350},deviceScaleFactor:1});
    await page.route('**/*',route=>{
      const {origin,pathname}=new URL(route.request().url());
      if(origin!=='https://tour.invalid')return route.abort();
      if(pathname==='/')return route.fulfill({contentType:'text/html',body:'<!doctype html><body style="margin:0"><div id="look" style="position:fixed;inset:0"></div>'});
      if(!/^\/(dist|models)\/[\w.-]+\.(js|webp|bin)$/.test(pathname))return route.abort();
      return route.fulfill({path:path.join(root,pathname)});
    });
    await page.goto('https://tour.invalid/');
    await page.evaluate(async file=>{
      const {World}=await import('/'+file);
      const world=new World(document.getElementById('look'),()=>{},()=>{throw Error('WebGL context lost')});
      await Promise.all(['shell','core','bds','site'].map(n=>world.load(n)));
      world.setMode(false);
      world.draw({x:12.25,y:7.18,z:8.1,yaw:-110,pitch:-7,zoom:.925,doors:{},
        lift:{height:.25,level:0,gap:0}});
      window.scene=world;
    },entry[0]);
    await page.screenshot({path:path.join(folder,'landing.png'),timeout:90000});
  }finally{await browser.close()}
}
capture().catch(error=>{console.error(error);process.exitCode=1});
