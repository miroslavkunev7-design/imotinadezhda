/* Summer planting on the street side of the glass, in the furnished version.
   All distances are metres relative to the outside of an existing handrail.
   All foliage, brackets and petals are individual surfaces. */
'use strict';
const sharp=require('sharp');
const {join,resolve}=require('node:path');
const {Mesh,writeMeshes,arc,mul,cross,normal,sum}=require('./streetscape-mesh.cjs');
const dst=process.env.STREET_OUT||resolve(__dirname,'../../../mobile/tour/shumen/models');
const {sin,cos,PI}=Math,tau=2*PI;
let seed=291103;
const r=(a=0,b=1)=>a+(b-a)*((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
function build(type,poses){
  const g=new Mesh();
  const loop=[[.32,.081],[.325,.077],[.325,-.077],[.32,-.081],[-.32,-.081],[-.325,-.077],[-.325,.077],[-.32,.081]];
  const pt=(i,z,size)=>[loop[i][0]*size,-.116+loop[i][1]*size,z];
  for(let i=0;i<8;i++){
    const j=(i+1)%8;
    for(const [a,b,z,w,material] of [[.913,.976,.793,.942,0],[.976,1.008,.942,.948,1],
        [1.008,1.008,.948,.967,0],[1.008,.954,.967,.968,1],[.954,.954,.968,.948,0]]){
      g.panel(material,[pt(j,z,a),pt(i,z,a),pt(i,w,b),pt(j,w,b)]);
    }
  }
  g.panel(0,[0,3,4,7].map(i=>pt(i,.793,.913)));
  g.panel(2,[7,4,3,0].map(i=>pt(i,.948,.954)));
  for(const x of [-.224,.224]){
    const path=[[.021,.975],[.021,1.05],[.015,1.055],[-.018,1.055],
      [-.023,1.048],[-.023,.8],[-.027,.786],[-.184,.786],[-.196,.914]];
    for(let i=1;i<path.length;i++){
      const a=path[i-1],b=path[i];
      g.panel(0,[[x-.013,...a],[x+.013,...a],[x+.013,...b],[x-.013,...b]]);
    }
  }

  function disc(mat,p,axis,rad,leaf){
    const u=normal(cross(axis,Math.abs(axis[2])>.94?[0,1,0]:[0,0,1])),v=cross(axis,u);
    const n=leaf?12:10;
    const c=g.point(p,axis,mat,.5,.5);
    const rot=r(0,tau);
    for(let i=0;i<n;i++){
      const a=i/n*tau+rot;
      const unit=sum(mul(u,cos(a)),mul(v,sin(a)));
      const size=1.+(leaf?.04:.018)*sin(3*a);
      const point=sum(p,sum(mul(unit,rad*size),mul(axis,rad*(leaf?-.24:.34)*size)));
      const nrm=normal(sum(axis,mul(unit,leaf?.48:-.54)));
      g.point(point,nrm,mat,.5+.49*cos(a)*size,.5+.49*sin(a)*size);
      g.indices.push(c,c+1+i,c+1+(i+1)%n);
    }
  }
  for(const x of [-.245,-.118,-.022,.119,.23]){
    const root=[x,r(-.152,-.087),.942];
    for(let i=0;i<14;i++){
      const a=i*2.39+r(0,.35),w=r(.02,.102);
      const n=normal([cos(a),sin(a),r(.3,1.81)]);
      const p=sum(root,[w*cos(a),Math.min(w*sin(a),.038),r(.084,.159)-w*.417]);
      if(i%2===0)g.pipe(7,[root,p],.0021,3);
      disc(r()<.73?4:5,p,n,r(.044,.075),true);
    }
    const flowers=type==='scarlet'?2:r()<.58?1:2;
    for(let i=0;i<flowers;i++){
      const head=sum(root,[r(-.047,.042),r(-.046,.028),r(.13,.239)]);
      const shoulder=sum(root,[r(-.018,.021),r(-.041,.014),.125]);
      g.pipe(7,[root,shoulder,head],j=>.0034-.0008*j,4);
      const count=type==='scarlet'?13:11;
      for(let j=0;j<count;j++){
        const a=2.399963*j,z=1.-1.64*(j+.41)/count,w=Math.sqrt(1-z*z);
        const dir=normal([cos(a)*w,sin(a)*w,z+.16]);
        const p=sum(head,mul(dir,r(.018,.028)));
        disc(r()<.21?8:6,p,dir,r(.019,.032),false);
      }
    }
  }
  // Trailing leaves start at the outer lip so they do not pass through it.
  for(let i=0;i<6;i++){
    const a=-.28+i*.114,phase=r(0,tau),drop=r(.117,.324);
    const curve=t=>[a+.041*sin(t*4.8+phase),-.225-.018*sin(3*t),1.01-t*drop];
    const start=curve(0);
    g.pipe(7,[[a,-.138,.949],start,...arc(.2,1,4).map(curve)],.0024,3);
    for(let k=0;k<8;k++){
      const t=k*.125;
      disc(k%3?5:4,sum(curve(t),[k%2?-.022:.022,-.007,0]),
        normal([r(-.91,.891),-1,r(-.24,.71)]),(.055-.021*t)*r(.74,1.11),true);
    }
  }
  return {mesh:g,type,poses};
}

// Project the actual canopy, hanger and trough onto each balcony along
// the same light vector as the street. Clip within the real slab extents.
async function shadows(objects){
  const W=1024,H=256,buffer=Buffer.alloc(3*W*H);
  for(const {mesh:{vertices,indices},poses} of objects)for(const [x,y,z] of poses){
    const floor=Math.round((z-3.6)/2.90);
    const west=x<4.1;
    const offset=west?0:512;
    const points=vertices.map(({p:[dx,dy,dz]})=>[
      offset+(x+dx+dz*.585/.486-(west?0:7.75))*128,
      -128*(y+dy+dz*.65/.486-(west?-.50:0))]);
    for(let i=0;i<indices.length;i+=3){
      const [x0,y0]=points[indices[i]],[x1,y1]=points[indices[i+1]],[x2,y2]=points[indices[i+2]];
      const xMin=Math.max(offset,Math.floor(Math.min(x0,x1,x2))),xMax=Math.min(offset+511,Math.ceil(Math.max(x0,x1,x2)));
      const yMin=Math.max(0,Math.floor(Math.min(y0,y1,y2))),yMax=Math.min(H-1,Math.ceil(Math.max(y0,y1,y2)));
      const u=x1-x0,v=y1-y0,s=x2-x0,t=y2-y0,det=u*t-v*s;
      if(Math.abs(det)<.01)continue;
      for(let h=yMin;h<=yMax;h++)for(let j=xMin;j<=xMax;j++){
        const a=((j+.5-x0)*t-(h+.5-y0)*s)/det,b=((h+.5-y0)*u-(j+.5-x0)*v)/det;
        if(a>=0&&b>=0&&a+b<=1)buffer[(h*W+j)*3+floor]=255;
      }
    }
  }
  // Use lossless RGB, each colour channel is a different floor.
  await sharp(buffer,{raw:{width:W,height:H,channels:3}}).blur(1.45).resize(W/2)
    .webp({lossless:true,effort:6}).toFile(join(dst,'geranium.webp'));
}
// The leaves retain their natural lobes and fibres from Poly Haven scans.
async function petalAtlas(){
  const src=join(process.env.TOUR_WORK,'assets','models');
  const edge=384,buf=Buffer.alloc(8*edge*edge);
  const clip=x=>Math.round(Math.max(0,Math.min(x,255)));
  for(const [id,file,x0,y0,scale] of [[0,'potted_plant_01',.232,.220,.516],
      [1,'shrub_sorrel_01',.657,.652,.563]]){
    const scan=file+(id?'':'_leaves')+'_diff_1k.jpg';
    const pixels=await sharp(join(src,file,'textures',scan)).resize(1024,1024).removeAlpha().raw().toBuffer();
    for(let i=0;i<edge;i++)for(let j=0;j<edge;j++){
      const a=(i+.5)/edge-.5,b=(j+.5)/edge-.5;
      const x=Math.floor(1024*(x0+scale*a)),y=Math.floor(1024*(y0+scale*b));
      if(x<0||y<0)continue;
      const u=3*(y*1024+x),k=4*(id*edge+i+2*edge*j);
      const r=pixels[u],g=pixels[u+1],blue=pixels[u+2],rad=Math.hypot(a,b);
      if(id){
        const flower=r>g*1.14&&blue>g*1.06;
        if(!flower&&rad>.193)continue;
        if(!flower&&rad>.161&&r<72)continue;
        const amount=flower?(r+g+blue)/3:112;
        buf[k]=clip(amount*1.25);
        buf[k+1]=clip(amount);
        buf[k+2]=clip(amount*.77);
      }else{
        if(g<16||g<r*1.046||blue>g*.96)continue;
        buf[k]=clip(1.136*r);
        buf[k+1]=clip(1.145*g);
        buf[k+2]=clip(1.188*blue);
      }
      buf[k+3]=255;
    }
  }
  // Keep the connected lamina on each chart and remove detached islands
  // from adjacent leaves in the original texture sheet.
  for(const id of [0,1]){
    const stride=edge*2;
    const queue=[(edge/2-36)*stride+(id+.5)*edge];
    const seen=new Set(queue);
    for(const k of queue)for(const d of [1,-1,stride,-stride]){
      const next=k+d;
      if(seen.has(next)||!buf[next*4+3])continue;
      if(Math.floor((next%stride)/edge)!==id)continue;
      seen.add(next);queue.push(next);
    }
    for(let i=0;i<edge;i++)for(let j=0;j<edge;j++){
      const index=i+edge*id+j*stride;
      if(!seen.has(index))buf[index*4+3]=0;
    }
  }
  await sharp(buf,{raw:{width:edge*2,height:edge,channels:4}}).resize(512)
    .webp({quality:87,alphaQuality:85,effort:5}).toFile(join(dst,'petals.webp'));
}
(async()=>{
  const models=[
    build('scarlet',[[.67,-2.05,3.60],[8.21,-1.60,3.60],[3.38,-2.05,6.50],[10.23,-1.60,6.50],
                      [.65,-2.05,9.40],[3.16,-2.05,9.40],[9.63,-1.60,9.40]]),
    build('ivory',[[3.21,-2.05,3.60],[10.14,-1.60,3.60],[.60,-2.05,6.50],[8.24,-1.6,6.50],
                   [8.44,-1.6,9.40]])
  ];
  await writeMeshes('geranium',models);
  await shadows(models);
  await petalAtlas();
})().catch(err=>{console.error(err);process.exitCode=1;});
