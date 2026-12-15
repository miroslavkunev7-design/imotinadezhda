// Capture the real street renderer without overlays. The six hemispheres
// serve only as sources of reflected light on exterior surfaces. For the
// WebGL fallback, export the same 3D views at the original camera locations.
// Run "probes" first, then "views" after the material atlas is in place.
'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const {chromium}=require('playwright');
const sharp=require('sharp');
const {buildSync}=require('esbuild');
const scene=path.resolve(__dirname,'../../mobile/tour/shumen');
const {nodes}=require(path.join(scene,'coordinates.json'));
const probes=require(path.join(scene,'street-probes.json'));
const web=path.resolve(process.env.TOUR_WORK||'.','web');
const out=process.env.EXTERIOR_OUT||scene;
const mode=process.argv[2];
const baking=mode==='probes';
const faceSize=Number(process.env.FACE_SIZE)||(baking?800:1600);
const rad=Math.PI/180;
const faces=[[0,0],[90,0],[180,0],[-90,0],[0,90],[0,-90]];

async function start(browser){
  const page=await browser.newPage({viewport:{width:faceSize,height:faceSize},deviceScaleFactor:1});
  await page.route('**/*',route=>{
    const {origin,pathname}=new URL(route.request().url());
    if(origin!=='https://tour.invalid')return route.abort();
    if(pathname==='/')return route.fulfill({contentType:'text/html',body:'<!doctype html><body style="margin:0"><div id="look" style="position:fixed;inset:0"></div>'});
    if(!/^\/models\/[\w.-]+\.(bin|webp)$/.test(pathname))return route.abort();
    // Do not feed the result of a previous reflection bake back into itself.
    if(baking&&pathname.startsWith('/models/bounce'))return route.abort();
    return route.fulfill({path:path.join(scene,pathname)});
  });
  const source=buildSync({stdin:{contents:"import {World} from './world.js';window.World=World",resolveDir:scene},
    write:false,platform:'browser',format:'iife',bundle:true}).outputFiles[0].text;
  await page.goto('https://tour.invalid/');
  await page.addScriptTag({content:source});
  await page.evaluate(async bake=>{
    const w=window.world=new World(document.getElementById('look'),()=>{},()=>{throw Error('WebGL context lost')});
    w.dpr=1;
    w.resize();
    await Promise.all(['shell','core','bds','site'].map(name=>w.load(name)));
    w.setMode(false);
    if(!w.verges?.length||!w.shopMap||!w.vegetation||!w.vegetation.userData.maps?.length||
       w.details?.filter(o=>o.name.startsWith('parked-')).length!==4||!w.details.some(o=>o.name.startsWith('fronts-'))||
       !w.daylight.hasSun.value||!w.daylight.hasStreet.value||
       !w.daylight.hasRoots.value||!bake&&!w.daylight.hasBounce?.value)throw Error('Incomplete street materials');
  },baking);
  return page;
}

async function shot(page,point,yaw,pitch,doors={},fov=90,width=faceSize,height=faceSize){
  const [x,y,z]=point;
  const png=await page.evaluate(({state,width,height,fov})=>{
    const w=window.world;
    w.pose(state);
    // Custom rectilinear framing is only needed for the loading cover.
    // Recalculate all frustum tests with the correct camera before drawing.
    if(width!==w.canvas.width||height!==w.canvas.height||fov!==90){
      w.renderer.setSize(width,height,false);
      w.camera.aspect=width/height;
      w.camera.fov=360/Math.PI*Math.atan(Math.tan(fov*Math.PI/360)*height/width);
      w.camera.updateProjectionMatrix();
      w.visibility(state);
      w.scene.updateMatrixWorld();
    }
    w.renderer.render(w.scene,w.camera);
    return w.canvas.toDataURL();
  },{state:{x,y,z,yaw,pitch,zoom:.955,doors,lift:{height:.25,level:0,gap:0}},width,height,fov});
  return Buffer.from(png.split(',')[1],'base64');
}

// Equirectangular sampling of six 90 degree rectilinear renders. Vertical
// texture coordinate 0 is the zenith in a file and the nadir on the GPU.
function project(cube,yaw,width,horizontal){
  const h=horizontal===360?width/2:width;
  const data=Buffer.alloc(3*width*h);
  const a=Float64Array.from({length:width},(_,i)=>(yaw+((i+.5)/width-.5)*horizontal)*rad);
  const cos=a.map(x=>Math.cos(x)),sin=a.map(x=>Math.sin(x));
  const size=faceSize,k=size*.5;
  for(let row=0;row<h;row++){
    const up=Math.tan((.5-(row+.5)/h)*Math.PI);
    const az=Math.abs(up);
    for(let i=0;i<width;i++){
      const x=sin[i],y=cos[i],ax=Math.abs(x),ay=Math.abs(y);
      let index,dx,dy;
      if(az>=ax&&az>=ay){
        index=up>0?4:5;
        dx=x/az;dy=y/up;
      }else if(ax>ay){
        index=x>0?1:3;
        dx=-y/x;dy=-up/ax;
      }else{
        index=y>0?0:2;
        dx=x/y;dy=-up/ay;
      }
      const face=cube[index];
      const u=Math.max(0,Math.min(size-1.00001,k*(1+dx)-.5));
      const v=Math.max(0,Math.min(size-1.00001,k*(1+dy)-.5));
      const ix=Math.floor(u),iy=Math.floor(v),fx=u-ix,fy=v-iy;
      const p=3*(ix+iy*size),q=p+3*size;
      const dst=3*(row*width+i);
      for(let d=0;d<3;d++){
        const top=face[p+d]+fx*(face[p+3+d]-face[p+d]);
        const bottom=face[q+d]+fx*(face[q+3+d]-face[q+d]);
        data[dst+d]=Math.round(top+fy*(bottom-top));
      }
    }
  }
  return sharp(data,{raw:{width,height:h,channels:3}});
}

async function sphere(page,point,yaw,doors,width,hemi=false){
  const cube=[];
  for(const [angle,rise] of faces){
    if(hemi&&(angle-yaw+360)%360===180&&!rise){cube.push(null);continue}
    const frame=await shot(page,point,angle,rise,doors);
    const {data,info}=await sharp(frame).removeAlpha().raw().toBuffer({resolveWithObject:true});
    if(info.width!==faceSize||info.height!==faceSize||info.channels!==3)throw Error('Bad capture');
    cube.push(data);
  }
  return project(cube,yaw,width,hemi?180:360);
}
async function bake(page){
  const inputs=[];
  const span=896;
  for(const [i,p] of probes.entries()){
    const hemi=await sphere(page,p,p[3],{},span*1.5,true);
    const input=await hemi.resize(span).png().toBuffer();
    inputs.push({input,top:(1-Math.floor(i/3))*span,left:i%3*span});
    console.log('Exterior probe',i,p.slice(0,3));
  }
  const combined=await sharp({create:{width:span*3,height:span*2,channels:3,background:'#7f7f7f'}})
    .composite(inputs).png().toBuffer();
  const maps=path.join(out,'models');
  await fs.mkdir(maps,{recursive:true});
  for(const [size,suffix] of [[span,''],[384,'-mobile']]){
    const f=await sharp(combined).removeAlpha().resize(size*3).webp({quality:85,effort:5})
      .toFile(path.join(maps,'bounce'+suffix+'.webp'));
    console.log('Reflection atlas',f.width,f.height,f.size);
  }
}
async function views(page,ids){
  const furnished=mode==='furnished';
  if(furnished)await page.evaluate(async()=>{
    await world.load('interior');
    if(!world.planters?.length)throw Error('Missing furnished balcony props');
    world.setMode(true);
  });
  const folder=path.join(out,furnished?'pano-furnished':'pano');
  const originals=path.join(process.env.TOUR_WORK,'renders',furnished?'furnished':'bds','4096-12');
  await fs.mkdir(folder,{recursive:true});
  await fs.mkdir(originals,{recursive:true});
  const locations=furnished?{}:Object.fromEntries(Object.entries(nodes).filter(([id])=>id.startsWith('ext_')));
  for(const n of [1,2,3,4,5,6]){
    for(const key of n%2?['balcony','loggia']:['balcony']){
      const [x,y,z]=nodes['a'+(n%2?3:4)+'_'+key];
      locations['a'+n+'_'+key]=[x,y,z+(Math.ceil(n/2)-2)*2.90];
    }
  }
  for(const [id,p] of Object.entries(locations)){
    if(ids.length&&!ids.includes(id))continue;
    const doors={};
    if(id.startsWith('a'))doors[id]=1;
    const pano=await sphere(page,p,0,doors,5120);
    const image=pano.resize(4096);
    await image.clone().png().toFile(path.join(originals,id+'.png'));
    const f=await image.webp({quality:89,effort:5}).toFile(path.join(folder,id+'.webp'));
    console.log(id,p,f.size);
  }
  if(furnished||ids.length&&!ids.includes('cover'))return;
  const shotPng=await shot(page,nodes.ext_street,52,17,{},96,2400,1620);
  await fs.mkdir(web,{recursive:true});
  await fs.writeFile(path.join(web,'cover.png'),shotPng);
  for(const [w,suffix] of [[1800,''],[1200,'-mobile']]){
    const info=await sharp(shotPng).resize(w).webp({quality:88,effort:5}).toFile(path.join(out,'cover'+suffix+'.webp'));
    console.log('Cover',info.width,info.height,info.size);
  }
}

(async()=>{
  if(!['probes','views','furnished'].includes(mode)||!process.env.TOUR_WORK)
    throw Error('TOUR_WORK=… node capture-street.cjs probes|views|furnished [ext_front …]');
  const browser=await chromium.launch({
    executablePath:process.env.CHROMIUM_PATH||undefined,
    args:['--disable-dev-shm-usage',...(process.env.WALK_MESA?['--ignore-gpu-blocklist','--use-gl=angle','--use-angle=gl-egl']:['--enable-unsafe-swiftshader'])]
  });
  try{
    const page=await start(browser);
    if(baking)await bake(page);
    else await views(page,process.argv.slice(3));
  }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
