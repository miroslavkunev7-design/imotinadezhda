/* Plant low growth on the actual terrain triangles. Every grass tuft is
   a fixed, three-dimensional CC0 mesh. Nothing faces the camera or moves
   with it. No scattering on the residential plot's paths or the road. */
'use strict';
const fs=require('node:fs');
const {join,resolve}=require('node:path');
const sharp=require('sharp');
const {Vector3,Quaternion}=require('three');
const {MeshoptSimplifier}=require('meshoptimizer');
const {Mesh,writeMeshes,clamp}=require('./streetscape-mesh.cjs');
const source=process.argv[2];
if(!source)throw Error('node pack-verges.cjs <site export>');
const dst=process.env.STREET_OUT||resolve(__dirname,'../../../mobile/tour/shumen/models');
function read(name,T=Float32Array){
  const b=fs.readFileSync(join(source,name+'.bin'));
  return new T(b.buffer,b.byteOffset,b.byteLength/T.BYTES_PER_ELEMENT);
}
let tick=78261;
const rand=()=>((tick=Math.imul(tick,1664525)+1013904223>>>0)/4294967296);
const range=(a,b)=>a+(b-a)*rand();
const types=[
  ['grass_bermuda_01',8,'fescue'],['grass_medium_01',14,'meadow'],
  ['shrub_sorrel_01',7,'clover'],['shrub_02',3,'bush'],
  ['grass_medium_02',0,'tuft'],['flower_gazania',0,'daisy']
];
async function plant([name,id,type],slot){
  const folder=join(process.env.TOUR_WORK,'assets/models',name);
  const scene=JSON.parse(fs.readFileSync(join(folder,name+'_1k.gltf')));
  const src=fs.readFileSync(join(folder,scene.buffers[0].uri));
  const node=scene.nodes.find(n=>n.mesh===id);
  const quat=new Quaternion().fromArray(node.rotation||[0,0,0,1]);
  const m=scene.meshes[id].primitives[0];
  const texture=scene.materials[m.material].pbrMetallicRoughness.baseColorTexture;
  const file=scene.images[scene.textures[texture.index].source].uri;
  const pigment=await sharp(join(folder,file)).resize(512,512).removeAlpha().raw().toBuffer();
  function attribute(i){
    const d=scene.accessors[i],target=scene.bufferViews[d.bufferView];
    const T=({5126:Float32Array,5125:Uint32Array,5123:Uint16Array,5121:Uint8Array})[d.componentType];
    if(!T||target.byteStride)throw Error('Expected contiguous glTF data.');
    return new T(src.buffer,src.byteOffset+(target.byteOffset||0)+(d.byteOffset||0),d.count*({SCALAR:1,VEC2:2,VEC3:3})[d.type]);
  }
  const pos=attribute(m.attributes.POSITION),norm=attribute(m.attributes.NORMAL);
  const tex=attribute(m.attributes['TEXCOORD_'+(texture.texCoord||0)]);
  const mesh=new Mesh(),lo=new Vector3(Infinity,Infinity,Infinity),hi=new Vector3(-Infinity,-Infinity,-Infinity);
  const points=[];
  for(let i=0;i<pos.length;i+=3){
    const q=new Vector3().fromArray(pos,i).applyQuaternion(quat);
    points.push(q);lo.min(q);hi.max(q);
  }
  const size=hi.clone().sub(lo),center=hi.clone().add(lo).multiplyScalar(.5);
  center.y=lo.y;
  // Normalize tall or spreading species independently. Keep all UV
  // islands on the same scan, sampling pigment once at export time.
  const extent=Math.max(size.x,size.z);
  for(const [i,p] of points.entries()){
    p.sub(center);
    const n=new Vector3().fromArray(norm,3*i).applyQuaternion(quat);
    const k=3*((Math.floor(tex[2*i]*512)&511)+512*(Math.floor(tex[2*i+1]*512)&511));
    const r=pigment[k]/255,g=pigment[k+1]/255,b=pigment[k+2]/255;
    const hue=clamp(.43+1.36*(r-g)+.19*(r-b));
    mesh.point([p.x/extent,-p.z/extent,p.y/size.y],[n.x,-n.z,n.y],slot,
      clamp(.25*r+.68*g+.07*b),hue);
  }
  let faces=attribute(m.indices);
  if(type==='bush'){
    // Leaf colours are on the vertices. Reduce disconnected interior
    // triangles here, so all instanced copies benefit from the same cut.
    await MeshoptSimplifier.ready;
    const [reduced]=MeshoptSimplifier.simplify(Uint32Array.from(faces),
      pos,3,1790*3,.017,['Prune']);
    faces=reduced;
  }
  for(const i of faces)mesh.indices.push(i);
  return {mesh,type,poses:[]};
}

function sampleGround(){
  const {materials}=JSON.parse(fs.readFileSync(join(source,'scene.json')));
  const pos=read('pos'),faces=read('face'),mat=read('mat',Int32Array);
  const fields=new Map();
  for(let i=0;i<mat.length;i++){
    const a=9*i;
    if(faces[3*i+2]<.5)continue;
    const x=pos[a],y=pos[a+1],z=pos[a+2];
    const dx=pos[a+3]-x,dy=pos[a+4]-y,dz=pos[a+5]-z;
    const ex=pos[a+6]-x,ey=pos[a+7]-y,ez=pos[a+8]-z;
    const plane=dx*ey-dy*ex;
    if(Math.abs(plane)<.00001)continue;
    const u0=Math.floor(Math.min(x,x+dx,x+ex)/3),u1=Math.floor(Math.max(x,x+dx,x+ex)/3);
    const v0=Math.floor(Math.min(y,y+dy,y+ey)/3),v1=Math.floor(Math.max(y,y+dy,y+ey)/3);
    const t={x,y,z,dx,dy,dz,ex,ey,ez,plane,key:materials[mat[i]].name};
    for(let u=Math.max(-17,u0);u<=Math.min(16,u1);u++)for(let v=Math.max(-16,v0);v<=Math.min(16,v1);v++){
      const id=u+v*80;
      if(!fields.has(id))fields.set(id,[]);
      fields.get(id).push(t);
    }
  }
  return (a,b)=>{
    const grid=fields.get(Math.floor(a/3)+80*Math.floor(b/3));
    let height=-4,key='';
    if(!grid)return null;
    for(const t of grid){
      const x=a-t.x,y=b-t.y;
      const u=(x*t.ey-y*t.ex)/t.plane,v=(y*t.dx-x*t.dy)/t.plane;
      if(u<0||v<0||u+v>1)continue;
      const h=t.z+u*t.dz+v*t.ez;
      if(h>height){height=h;key=t.key}
    }
    return key==='grass'||key==='SITE_aggregate'?{height,key}:null;
  };
}

async function meadow(){
  const sample=sampleGround();
  const groups=await Promise.all(types.map(plant));
  const mask=Buffer.alloc(1536*1536);
  function put(kind,x,y,width,h,pit=false){
    const top=sample(x,y);
    if(!top||top.height<-.062||top.key==='SITE_aggregate'&&!pit)return;
    const site=groups[kind];
    const angle=Math.round(rand()*360);
    const z=top.height-Math.min(.034,h*.067);
    site.poses.push([Math.round(x*1000),Math.round(y*1000),Math.round(z*1000),angle,
      Math.round(width*1000),Math.round(width*range(.75,1.22)*1000),Math.round(h*1000)]);
    const radius=width*(kind===3?.62:.449);
    const a=24*(x+25),b=24*(28+y),r=24*radius;
    const strength=kind===3?.735:kind===4?.23:.134;
    for(let j=Math.floor(b-r);j<=b+r;j++)for(let i=Math.floor(a-r);i<=a+r;i++){
      if(j<0||j>=1536||i<0||i>=1536)continue;
      const d=Math.hypot(i+.5-a,j+.5-b)/r;
      if(d<1){
        const index=i+1536*(1535-j);
        mask[index]=Math.round(255-(255-mask[index])*(1-strength*(1-d*d)**2));
      }
    }
  }
  function growth(x,y,scale,pit=false){
    const slot=rand();
    if(slot<.484)put(0,x,y,range(.131,.311)*scale,range(.056,.178)*scale,pit);
    else if(slot<.821)put(1,x,y,range(.161,.345)*scale,range(.063,.255)*scale,pit);
    else if(slot<.979)put(2,x,y,range(.093,.29)*scale,range(.065,.195)*scale,pit);
    else put(5,x,y,range(.114,.23)*scale,range(.13,.25)*scale,pit);
  }
  // Existing planting pits on Dedeagach.
  for(const [x,y,r] of [[-4.83,1.36,.409],[-5.35,-16.12,.55],[-5.10,15.75,.50],
      [-14.86,-25.2,.68],[-14.8,9.40,.532]]){
    for(let j=0;j<39;j++)growth(x+range(-r+.029,r-.029),y+range(-.62,.62),range(.485,1.061),true);
    for(let j=0;j<3;j++)put(4,x+range(-r+.061,r-.061),y+range(-.56,.56),.291,range(.18,.344),true);
  }
  // Local bends in the planting line, variation in canopy height and an
  // irregular margin on the verge. The nearest roots remain off the path.
  for(const [a,b,c,d,band,count] of [
      [19.08,-16.94,19.12,18.16,2.38,574],[-6.93,-13.37,-6.96,-30.31,2.85,246],
      [-6.88,14.57,18.46,14.58,2.20,349],[-15.86,9.26,-15.86,35.42,3.01,328],
      [-15.78,10.76,-24.86,11.02,2.46,143],[-3.61,-17.07,18.46,-17.19,1.62,180],
      [-4.47,-13.33,-1.47,-13.32,2.72,91],[-6.71,14.88,-6.68,35.51,2.11,254]]){
    for(let j=0;j<count;j++){
      const t=rand(),distance=band*(rand()**1.87);
      let x=a+(c-a)*t,y=b+(d-b)*t;
      if(Math.abs(a-c)<.61)x+=a< -11?-distance:distance;
      else y+=b<0?-distance:distance;
      growth(x,y,.596+.61*rand()+.221*Math.sin(x*2.7+y));
    }
  }
  for(const [x,y,width,h] of [
      [20.2,-11.1,1.56,1.05],[19.71,-8.32,1.41,.844],[20.26,-6.47,1.82,1.05],
      [20.1,-3.18,1.56,.69],[20.1,-2.4,1.2,1.27],[19.82,1.,1.82,1.12],
      [20.,13.62,1.37,1.2],[22.75,-1.,2.48,1.63],[19.95,15.6,2.,1.3],
      [-18.13,11.33,1.43,1.18],[-18.94,11.41,1.36,.87],[-19.82,11.46,1.45,1.05],
      [-16.599,13.07,1.51,.76],[-16.967,14.25,1.75,1.09],[-17.01,14.97,1.63,1.28],
      [-16.811,17.22,1.27,.83],[-16.86,18.46,1.94,.88],[-20.4,12.77,2.23,1.33],
      [-3.24,15.31,1.14,.886],[-2.15,15.56,1.63,.713],[.35,15.93,2.61,1.39],
      [1.71,16.12,1.66,1.12],[4.01,15.61,1.82,1.08],[5.41,15.75,1.44,.751],
      [9.58,15.6,1.55,1.14],[13.46,16.21,2.31,1.53],[17.71,16.51,1.94,1.04],
      [-3.17,-14.53,1.17,.738],[-2.61,-14.19,1.608,1.15],[-5.69,-19.05,1.72,.92],
      [-4.72,-19.821,1.41,1.46],[-4.83,-20.71,2.15,1.61],[20.35,-12.1,1.46,1.31],
      [20.23,-15.72,1.73,.91],[18.75,22.17,2.48,1.781]]){
    put(3,x,y,width,h);
    for(let j=0;j<8;j++)growth(x+range(-.84,.846),y+range(-.86,.86),1.71);
  }
  const {garden}=JSON.parse(fs.readFileSync(join(source,'scene.json')));
  // The schoolyard stays open. Use the existing roots as seeds only
  // where the sampled terrain is lawn, including the two outlying rows.
  for(const [tree,x,y,,h] of garden){
    if(!tree||x<19.1||x>42||y< -40||y>32)continue;
    for(let i=0;i<13;i++){
      const radius=range(.16,.12*h+.22),angle=range(0,2*Math.PI);
      const width=range(.21,.56);
      put(rand()<.46?0:1,x+radius*Math.cos(angle),y+radius*Math.sin(angle),width,range(.12,.33));
    }
  }
  for(const g of groups)console.log(g.type,g.poses.length,'instances');
  await writeMeshes('verges',groups.filter(g=>g.poses.length));
  // One lookup close to the house covers roots and grass. Another
  // addresses the wider sun and ambient fields on the same sampler.
  const distant=fs.readFileSync(join(source,'broad.bin'));
  const side=1536;
  if(distant.length!==2*side*side)throw Error('Rebuild ground.py before packing verges');
  for(const [tree,x,y,,height] of garden){
    const radius=tree?Math.max(.53,height*.18):Math.max(.32,height*.69);
    const a=24*(x+25),b=24*(y+28),r=24*radius;
    if(tree){
      // A trunk blocks the sky close to its foot even in the middle of
      // the afternoon shade. Filter it before downsampling the wide map.
      const ax=8*(x+89),by=8*(y+92),reach=8*radius;
      for(let j=Math.max(0,Math.floor(by-reach));j<=Math.min(side-1,by+reach);j++)
      for(let i=Math.max(0,Math.floor(ax-reach));i<=Math.min(side-1,ax+reach);i++){
        const d=Math.hypot(i+.5-ax,j+.5-by)/reach;
        if(d>1)continue;
        const index=2*(i+side*(side-1-j))+1;
        const opacity=.721*Math.exp(-14*d*d)+.228*(1-d);
        distant[index]=Math.round(255-(255-distant[index])*(1-opacity));
      }
    }
    const strength=tree?.61:.324;
    for(let j=Math.max(0,Math.floor(b-r));j<=Math.min(side-1,b+r);j++)
    for(let i=Math.max(0,Math.floor(a-r));i<=Math.min(side-1,a+r);i++){
      const d=Math.hypot(i+.5-a,j+.5-b)/r;
      if(d<1){
        const index=i+side*(side-1-j);
        const opacity=strength*(.74*Math.exp(-32*d*d)+.56*(1-d)**2);
        mask[index]=Math.round(255-(255-mask[index])*(1-opacity));
      }
    }
  }
  const combined=Buffer.alloc(3*side*side);
  for(let i=0;i<side*side;i++){
    combined[i*3]=mask[i];
    combined[i*3+1]=distant[2*i];
    combined[i*3+2]=distant[2*i+1];
  }
  const raw={width:side,height:side,channels:3};
  await sharp(combined,{raw}).blur(.74).webp({quality:91,effort:5,smartSubsample:true})
    .toFile(join(dst,'roots.webp'));
}
meadow().catch(error=>{console.error(error);process.exitCode=1;});
