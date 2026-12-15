/* Extract the visible window and shop boundaries from the cadastral model.
   Input is the output of export_walk.py --part site. Keep local apertures,
   signs, roofline and footprints as drawn. This supplementary skin carries
   the sills, recesses, display planes and fittings seen from the street. */
'use strict';
const fs=require('node:fs');
const {join,resolve}=require('node:path');
const sharp=require('sharp');
const {Mesh,writeMeshes,clamp}=require('./streetscape-mesh.cjs');
const source=process.argv[2];
if(!source)throw Error('node pack-fronts.cjs <site export>');
const dst=process.env.STREET_OUT||resolve(__dirname,'../../../mobile/tour/shumen/models');
const {objects,materials}=JSON.parse(fs.readFileSync(join(source,'scene.json')));
function read(file,T=Float32Array){
  const b=fs.readFileSync(join(source,file+'.bin'));
  return new T(b.buffer,b.byteOffset,b.byteLength/T.BYTES_PER_ELEMENT);
}

function fronts(){
  const o=read('obj',Int32Array),m=read('mat',Int32Array),f=read('face'),p=read('pos');
  const emitted=new Set(),meshes=new Map(),types={},homes=[],singles=[];
  for(let i=0;i<o.length;i++){
    const name=objects[o[i]].name;
    if(!name.startsWith('SITE_fronts_'))continue;
    const shop=name.startsWith('SITE_fronts_555639300_');
    const material=materials[m[i]].name.slice(5);
    const nx=f[i*3],ny=f[i*3+1];
    if(Math.abs(f[3*i+2])>.002)continue;
    const a=9*i;
    const depth=nx*p[a]+ny*p[a+1];
    if(nx*7.1+ny*4.85-depth<.01)continue;
    const h=[0,3,6].map(k=>p[a+k+2]);
    const v=[0,3,6].map(k=>p[a+k]*(-ny)+p[a+k+1]*nx);
    const x0=Math.min(...v),x1=Math.max(...v),z0=Math.min(...h),z1=Math.max(...h);
    const w=x1-x0,height=z1-z0;
    const center=[nx*depth-ny*(x0+x1)/2,ny*depth+nx*(x0+x1)/2];
    const distance=Math.hypot(center[0]-7.1,center[1]-4.85);
    if(w<.38||height<.25||distance>74)continue;
    const id=[name,x0,x1,z0,z1,depth].map(s=>typeof s==='number'?s.toFixed(2):s).join(':');
    if(emitted.has(id))continue;
    emitted.add(id);
    const key=Math.floor((Math.atan2(center[1]-4.85,center[0]-7.1)+Math.PI)*4/Math.PI)%8;
    const group=meshes.get(key)||new Mesh();
    const at=(u,z,d)=>[nx*(depth+d)-ny*(u+x0),ny*(depth+d)+nx*(u+x0),z+z0];
    const seed=Math.abs(Math.round(z1*597+x0*941+depth*61))%24;
    const face=(mat,d,u0=0,u1=w,v0=0,v1=height)=>group.panel(mat+10*seed,
      [at(u0,v0,d),at(u1,v0,d),at(u1,v1,d),at(u0,v1,d)]);
    const ledge=(mat,d,a,b,z)=>group.panel(mat,
      [at(a,z,0),at(b,z,0),at(b,z-.008,d),at(a,z-.008,d)]);
    let type='';
    if(shop){
      if(!['pane','light_pane'].includes(material)||height<.88)continue;
      if(Math.abs(height-1.75)<.02&&w>1.3){
        type='display';
        face(2,.041);
      }else if(z1<3.6){
        type='cafeteria';
        face(center[1]<-9.5?3:4,.006,.003,w-.003,.005,height-.005);
      }
    }else if(height>1.59&&height<2.17&&w>2.015&&w<2.59&&
             ['paint','white','shade','lintel','stone'].includes(material)){
      type='home';
      homes.push({name,x0,x1,z0,depth});
      face(0,.037,.011,w-.011,.009,height-.009);
      // The face of the frame is recessed behind two narrow reveals.
      if(distance<56){
        for(const x of [.013,w-.013]){
          group.panel(5,[at(x,0,.0),at(x,height,.0),at(x,height,.083),at(x,0,.083)]);
          face(5,.083,x-.013,x+.013,0,height);
        }
        ledge(5,.156,-.052,w+.052,.008);
        face(5,.156,-.052,w+.052,-.049,.0);
        ledge(5,.085,.0,w,height-.003);
      }
    }else if(w>.45&&w<.88&&height>1.48&&height<2.56&&
             ['pane','light_pane','shade'].includes(material)){
      // Enclosed balconies stand clear of the apartment windows. A
      // separate pane at each mullion gives these shallow rooms depth.
      type='single';
      singles.push({name,x0,x1,z0,depth,face});
    }else if(Math.abs(height-.5)<.004&&Math.abs(w-.68)<.004&&material==='paint'){
      type='condenser';
      face(6,.029);
      group.pipe(7,[at(.67,.14,.01),at(.73,.14,.006),at(.787,.153,-.18),
        at(.804,.174,-.33),at(.816,.28,-.35)],.017,5);
    }else if(Math.abs(height-.82)<.009&&w>2.49&&w<3.18){
      type='balcony';
      // Make the upper balustrade return to the slab. The wall below
      // is retained for colour and the original building's shadow.
      if(distance<55)for(let j=0;j<=6;j++){
        const d=w*(.025+.95*j/6);
        group.pipe(8,[at(d,height,-.04),at(d,height+.166,-.04)],.017,5);
      }
    }
    if(!type)continue;
    types[type]=(types[type]||0)+1;
    meshes.set(key,group);
  }
  for(const s of singles){
    if(homes.some(h=>s.name===h.name&&s.x0>=h.x0-.01&&s.x1<=h.x1+.01&&
      Math.abs(h.z0-s.z0)<.065&&Math.abs(h.depth-s.depth)<.05))types.single--;
    else s.face(1,.012);
  }
  console.log(types);
  return Array.from(meshes,([index,mesh])=>({type:'fronts-'+index,mesh,scale:395}));
}

// A small light-field atlas for the recessed panes, sampled by direction
// after parallax correction. CC0 Poly Haven captures, for indirect light
// and distant room detail only, not photographs of the site in Shumen.
async function rooms(){
  const {HDRLoader}=require('three/addons/loaders/HDRLoader.js');
  const {FloatType}=require('three');
  const src=join(process.env.TOUR_WORK,'assets/hdri');
  const names=['hotel_room','kiara_interior','small_empty_room_3','lythwood_lounge',
    'relax_inn_seaview_suite','wooden_lounge','comfy_cafe','witsand_woolshop'];
  const n=768,h=n/2,atlas=[];
  for(const [id,key] of names.entries()){
    const raw=fs.readFileSync(join(src,key+'_2k.hdr'));
    const hdr=new HDRLoader().setDataType(FloatType).parse(raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.byteLength));
    const {width,height,data}=hdr;
    let ev=0;
    const count=width*height;
    for(let i=0;i<count;i++)ev+=Math.log(.0001+data[i*4+1]);
    const exposure=.168/Math.exp(ev/count);
    const pixels=Buffer.alloc(count*3);
    for(let i=0;i<count;i++){
      for(let d=0;d<3;d++){
        const c=data[i*4+d]*exposure;
        pixels[i*3+d]=Math.round(255*clamp((c/(c+.75))**.45));
      }
    }
    const input=await sharp(pixels,{raw:{width,height,channels:3}})
      .resize(n,h).png().toBuffer();
    atlas.push({input,top:(3-Math.floor(id/2))*h,left:id%2*n});
  }
  const info=await sharp({create:{width:n*2,height:h*4,channels:3,background:'#000'}})
    .composite(atlas).webp({quality:79,effort:5}).toFile(join(dst,'fronts.webp'));
  console.log('fronts.webp',info.size);
}
(async()=>{
  await writeMeshes('fronts',fronts());
  if(!process.env.GEOMETRY_ONLY)await rooms();
})().catch(err=>{console.error(err);process.exitCode=1;});
