/* Static sun visibility for vertical as well as horizontal receivers.
   Run after pack-trees and pack-walk. Uses only the walk's own model files
   and sharp. The map is projected along the same fixed vector as Cycles.
   Repacking a tree or changing its position requires rebuilding this map. */
'use strict';
const fs=require('node:fs');
const {join,resolve}=require('node:path');
const zlib=require('node:zlib');
const sharp=require('sharp');
const {treeSize,leafArea,streetTree}=require('../../../mobile/tour/shumen/planting.mjs');
const dir=process.env.TREE_OUT||resolve(__dirname,'../../../mobile/tour/shumen/models');
const read=name=>zlib.gunzipSync(fs.readFileSync(join(dir,name+'.bin')));
const side=3072,samples=2,w=side*samples,scale=w/64;
const pixels=Buffer.alloc(w*w*3);
const sy=.650/.486,sx=.585/.486;
const clamp=(v,b)=>Math.max(0,Math.min(v,b));
async function tree(species){
  const key='tree-'+species;
  const bytes=read(key);
  const {data,info}=await sharp(join(dir,key+'.webp')).extractChannel('alpha').raw().toBuffer({resolveWithObject:true});
  let index=0;
  return [false,true].map(foliage=>{
    const n=bytes.readUInt32LE(index), m=bytes.readUInt32LE(index+4);
    index+=8;
    const pos=Float32Array.from(new Int16Array(bytes.buffer,bytes.byteOffset+index,3*n),p=>p/6000);
    index+=6*n;
    let uv=null;
    if(foliage){
      leafArea(pos);
      uv=Float32Array.from(new Uint16Array(bytes.buffer,bytes.byteOffset+index,2*n),
        (t,i)=>((i%2)?65535-t:t)*info.width/65535-.5);
      index+=4*n;
    }
    const ids=new Uint16Array(bytes.buffer,bytes.byteOffset+index,m);
    index+=2*m;
    return {pos,uv,ids,data,size:info.width};
  });
}
function stamp({pos,uv,ids,data,size},x,y,z,angle,a,b,c){
  const p=new Float32Array(pos.length);
  const co=Math.cos(angle),si=Math.sin(angle);
  for(let i=0;i<p.length;i+=3){
    const u=a*pos[i],v=-b*pos[i+2],h=z+c*pos[i+1];
    p[i]=(25+x+co*u-si*v+sx*h)*scale-.5;
    p[i+1]=(28+y+si*u+co*v+sy*h)*scale-.5;
    p[i+2]=h;
  }
  for(let t=0;t<ids.length;t+=3){
    const i=ids[t],j=ids[t+1],k=ids[t+2];
    const x0=p[3*i],x1=p[3*j],x2=p[3*k],y0=p[3*i+1],y1=p[3*j+1],y2=p[3*k+1];
    const ax=x1-x0,ay=y1-y0,bx=x2-x0,by=y2-y0;
    const det=ax*by-bx*ay;
    if(Math.abs(det)<.01)continue;
    const xmin=Math.max(0,Math.ceil(Math.min(x0,x1,x2))),xmax=Math.min(w-1,Math.floor(Math.max(x0,x1,x2)));
    const ymin=Math.max(0,Math.ceil(Math.min(y0,y1,y2))),ymax=Math.min(w-1,Math.floor(Math.max(y0,y1,y2)));
    for(let row=ymin;row<=ymax;row++)for(let col=xmin;col<=xmax;col++){
      const u=(by*(col-x0)-bx*(row-y0))/det,v=(ax*(row-y0)-ay*(col-x0))/det;
      if(u<0||v<0||u+v>1)continue;
      const s=1-u-v;
      let alpha=1;
      if(uv){
        const tx=clamp(s*uv[2*i]+u*uv[2*j]+v*uv[2*k],size-1.001);
        const ty=clamp(s*uv[2*i+1]+u*uv[2*j+1]+v*uv[2*k+1],size-1.001);
        const fx=tx%1,fy=ty%1,q=Math.floor(ty)*size+Math.floor(tx);
        const coverage=(data[q]*(1-fx)+data[q+1]*fx)*(1-fy)+(data[q+size]*(1-fx)+data[q+size+1]*fx)*fy;
        alpha=clamp((coverage-27)/67,.935);
        if(!alpha)continue;
      }
      const top=s*p[3*i+2]+u*p[3*j+2]+v*p[3*k+2];
      const px=3*((w-1-row)*w+col);
      for(let d=0;d<3;d++){
        const a=alpha*clamp((top-d*3.86)*1.25,1);
        if(!a)break;
        pixels[px+d]=Math.round(pixels[px+d]*(1-a)+255*a);
      }
    }
  }
}
async function bake(){
  const site=read('site');
  const {garden}=JSON.parse(site.subarray(4,4+site.readUInt32LE()).toString());
  const trees=await Promise.all([tree(0),tree(1),tree(2)]);
  const bounce=process.argv[2]&&fs.openSync(process.argv[2],'w');
  garden.forEach(([trunk,x,y,z,h,key,angle,sx,sy,sz],i)=>{
    const close=x<=39&&y<=36&&x>=-54&&y>=-58;
    if(!trunk||(!close&&!bounce)||x>113||y>112||x< -126||y< -128)return;
    const species=streetTree(x,y,key,i);
    const sizes=treeSize(x,y,h,species,sx,sy,sz,key);
    const theta=angle??x+y;
    for(const layer of trees[species]){
      if(close)stamp(layer,x,y,z,theta,...sizes);
      if(!bounce)continue;
      // Sparse leaves are partially transparent to the full hemisphere.
      // Shrink the diffuse occluder by area only. Direct light above
      // resolves each leaf against the alpha of the real texture.
      const {pos,ids,uv}=layer;
      const out=new Float32Array(ids.length*3);
      const cs=Math.cos(theta),sn=Math.sin(theta);
      for(let j=0;j<ids.length;j++){
        const i=3*ids[j];
        const rx=pos[i]*sizes[0],ry=-pos[i+2]*sizes[1];
        out[3*j]=x+cs*rx-sn*ry;
        out[3*j+1]=y+sn*rx+cs*ry;
        out[3*j+2]=z+pos[i+1]*sizes[2];
      }
      if(uv)for(let t=0;t<out.length;t+=9)for(let d=t;d<t+3;d++){
        const center=(out[d]+out[d+3]+out[d+6])/3;
        for(let i=d;i<d+9;i+=3)out[i]=center+.56*(out[i]-center);
      }
      fs.writeSync(bounce,out);
    }
  });
  if(bounce)fs.closeSync(bounce);
  // Average over the solar disk. Both resolutions retain the same penumbra
  // in metres, so the apparent density stays constant on a phone.
  for(const [suffix,edge] of [['',side],['-mobile',1344]]){
    const info=await sharp(pixels,{raw:{width:w,height:w,channels:3}})
      .resize(edge,edge).blur(edge/side*1.17)
      .webp({quality:82,effort:5,smartSubsample:true}).toFile(join(dir,'sunlight'+suffix+'.webp'));
    console.log(edge,info.size);
  }
}
bake().catch(error=>{console.error(error);process.exitCode=1;});
