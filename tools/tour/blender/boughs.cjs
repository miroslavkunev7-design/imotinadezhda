// Oriented shoots for broad street crowns. Each card is attached to the
// underlying tree in object space. Its silhouette uses individual scanned
// leaves, so it remains porous from the pavement and through a window.
'use strict';
const sharp=require('sharp');
const {join}=require('node:path');
const {Vector3}=require('three');
let seed;
const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
const between=(a,b)=>a+(b-a)*random();
const byte=x=>Math.round(Math.max(0,Math.min(x,255)));

async function foliage(resolution,data,count){
  const photo=join(process.env.TOUR_WORK,'assets/models/island_tree_01/textures/island_tree_01_leaves_diff_1k.jpg');
  const raw=await sharp(photo).resize(900,900).removeAlpha().raw().toBuffer();
  const leaves=[[3,46,3,150],[46,103,3,125],[105,149,3,126],[151,199,4,126],
    [201,247,4,130],[2,57,162,299],[62,112,162,299],[123,174,162,299]];
  const cell=resolution/count;
  for(let id=0;id<count*count;id++){
    const ox=id%count*cell,oy=Math.floor(id/count)*cell;
    const sym=random()>.5?1:-1;
    const lean=between(-.16,.16);
    const vigor=between(.77,1.19);
    function paint(x,y,r,g,b){
      if(x<.029*cell||x>.971*cell||y<.029*cell||y>.971*cell)return;
      const i=4*((oy+y)*resolution+ox+x);
      data[i]=r;data[i+1]=g;data[i+2]=b;data[i+3]=255;
    }
    function leaf(x,y,angle,s){
      const shape=leaves[Math.floor(random()*leaves.length)];
      const length=s*cell,width=length*between(.32,.68);
      const sn=Math.sin(angle),cs=Math.cos(angle);
      const u=x*cell,v=y*cell;
      const cx=u+.5*sn*length,cy=v+.5*cs*length;
      const edgeX=.5*(Math.abs(cs)*width+Math.abs(sn)*length);
      const edgeY=.5*(Math.abs(sn)*width+Math.abs(cs)*length);
      const brightness=between(.677,1.213)*vigor;
      let tone=between(.69,1.05);
      if(random()<.027)tone=1.38;
      for(let py=Math.floor(cy-edgeY);py<=cy+edgeY;py++){
        for(let px=Math.floor(cx-edgeX);px<=cx+edgeX;px++){
          const u1=px+.5-u,v1=py+.5-v;
          const localX=(u1*cs-v1*sn)/width+.5,localY=(u1*sn+v1*cs)/length;
          if(localX<0||localY<0||localX>=1||localY>=1)continue;
          const a=Math.floor(3*(shape[0]+(shape[1]-shape[0])*localX));
          const b=Math.floor(3*(shape[3]+(shape[2]-shape[3])*localY));
          const i=3*(b*900+a);
          if(raw[i+1]<23)continue;
          const r=raw[i],g=raw[i+1],blue=raw[i+2];
          const energy=brightness*(.765+.33*localY);
          paint(px,py,byte((r*.96+4)*tone*energy),byte((g*1.241+13)*energy),byte((blue*.98+6)*energy));
        }
      }
    }
    function stem(x,y,u,v,r){
      const n=Math.ceil(Math.hypot(u-x,v-y)*cell*1.2);
      for(let i=0;i<n;i++){
        const a=Math.floor((x+(u-x)*i/n)*cell);
        const b=Math.floor((y+(v-y)*i/n)*cell);
        const radius=Math.round(r*cell*(1.-.41*i/n));
        for(let j=b-radius;j<=b+radius;j++)for(let k=a-radius;k<=a+radius;k++)paint(k,j,86,71,38);
      }
    }
    const points=Array.from({length:10},(_,i)=>[.5+lean*i*.104+Math.sin(i*.65)*.027,.049+.081*i]);
    for(let i=1;i<points.length;i++){
      const [x,y]=points[i];
      stem(...points[i-1],x,y,.005-.00036*i);
    }
    for(let i=1;i<=9;i++){
      const [x,y]=points[i];
      const side=sym*(i%2===0?1:-1),pitch=between(.75,1.98)*side;
      const length=(1.-i*.049)*between(.16,.308);
      const dx=Math.sin(pitch)*length,dy=Math.cos(pitch)*length;
      stem(x,y,x+dx,y+dy,.0022);
      const h=between(.139,.21);
      for(let j=0;j<4;j++){
        const t=.257+.224*j;
        const a=pitch+(j%2?1:-1)*between(.49,1.41);
        const len=h*between(.73,1.126);
        const xx=x+t*dx,yy=y+t*dy;
        const c=xx+Math.sin(a)*len,d=yy+Math.cos(a)*len;
        const scale=Math.min(1,.405/Math.abs(c-.5),.40/Math.abs(d-.5));
        if(scale>.54)leaf(xx,yy,a,len*scale**1.36);
      }
      leaf(x+dx,y+dy,pitch+between(-.4,.4),h*.84);
      if(i>=6)leaf(x,y,-pitch*.46,h*1.07);
    }
  }
}

async function boughs(source,resolution,data){
  seed=826113;
  const cells=8;
  await foliage(resolution,data,cells);
  const {pos:p,indices:idx}=source;
  const pos=[],uv=[],indices=[];
  const samples=4096;
  // Sample actual foliage triangles by area. This preserves holes around
  // the branches without scattering extra foliage into the street.
  const areas=new Float64Array(idx.length/3);
  let total=0;
  const A=new Vector3(),B=new Vector3(),C=new Vector3();
  for(let i=0;i<areas.length;i++){
    A.fromArray(p,idx[i*3]*3);
    B.fromArray(p,idx[i*3+1]*3).sub(A);
    C.fromArray(p,idx[i*3+2]*3).sub(A);
    areas[i]=total+=B.cross(C).length();
  }
  let j=0;
  for(let i=0;i<samples;i++){
    const q=(i+random())*total/samples;
    while(j<areas.length-1&&areas[j]<q)j++;
    A.fromArray(p,idx[3*j]*3);
    B.fromArray(p,idx[3*j+1]*3);
    C.fromArray(p,idx[3*j+2]*3);
    const center=A.add(B).add(C).multiplyScalar(1/3);
    const outward=center.clone().sub(new Vector3(0,2.978,0)).normalize();
    const axis=new Vector3(between(-.86,.86),between(-.87,1.23),between(-.86,.86))
       .addScaledVector(outward,between(.545,1.6)).normalize();
    const cross=new Vector3(between(-1,1),between(-1,1),between(-1,1)).cross(axis).normalize();
    const h=between(.163,.311),w=h*between(.75,1.135);
    center.addScaledVector(axis,between(.019,.163));
    const id=Math.floor(random()*cells*cells);
    for(let k=0;k<4;k++){
      const u=k===1||k===2?1:0,v=k>1?1:0;
      const point=center.clone().addScaledVector(cross,(u-.5)*w).addScaledVector(axis,(v-.5)*h);
      pos.push(point.x,point.y,point.z);
      uv.push(((id%cells)+.009+.982*u)/cells,(Math.floor(id/cells)+.009+.982*v)/cells);
    }
    const a=4*i;
    indices.push(a,a+1,a+2,a,a+2,a+3);
  }
  return {pos,uv,idx:indices};
}
module.exports=boughs;
