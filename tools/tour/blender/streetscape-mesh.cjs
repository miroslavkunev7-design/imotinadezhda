/* Build-time surface patches for the street props. Model coordinates:
   local X forward, Y left, Z up. The runtime shares each compressed mesh
   between instances, without registering new click or walk targets. */
'use strict';
const fs=require('node:fs');
const {join,resolve}=require('node:path');
const zlib=require('node:zlib');
const {MeshoptEncoder}=require('meshoptimizer');
const clamp=t=>Math.max(0,Math.min(1,t));
const mix=(a,b,t)=>a+(b-a)*t;
const arc=(a,b,n)=>Array.from({length:n+1},(_,i)=>mix(a,b,i/n));
const blend=(a,b,t)=>a.map((v,i)=>mix(v,b[i],t));
const diff=(a,b)=>a.map((v,i)=>v-b[i]);
const sum=(a,b)=>a.map((v,i)=>v+b[i]);
const mul=(a,f)=>a.map(v=>v*f);
const cross=([x,y,z],[a,b,c])=>[y*c-z*b,z*a-x*c,x*b-y*a];
const normal=v=>mul(v,1/(Math.hypot(...v)||1));
const order=p=>[p[0],p[2],-p[1]];
const fine=rows=>rows.flatMap((item,i)=>i===0?[item[0]]:arc(rows[i-1][0],item[0],item[1]).slice(1));
function spline(list,t){
  const k=Math.max(0,Math.min(list.length-2,Math.floor(t)));
  const x=t-k;
  const [a,b,c,d]=[-1,0,1,2].map(n=>list[Math.max(0,Math.min(list.length-1,k+n))]);
  return b.map((v,i)=>v+.5*x*((c[i]-a[i])+x*((2*a[i]-5*v+4*c[i]-d[i])+x*(-a[i]+3*v-3*c[i]+d[i]))));
}

class Mesh {
  constructor(){this.vertices=[];this.indices=[]}
  point(p,n,mat,u,v){
    if(!Number.isFinite(p[0]+p[1]+p[2]+n[0]+n[1]+n[2]+mat+u+v))throw Error('Invalid surface point');
    return this.vertices.push({p,n,mat,u,v})-1;
  }
  // Patch normals follow the two principal tangents. Breaks at adjacent
  // patches preserve crisp material boundaries on curved panels.
  patch(mat,u,v,fn,uv,follow=false){
    const points=u.map((x,i)=>v.map((y,j)=>fn(x,y,i,j)));
    const last=u.length-1,high=v.length-1;
    const ids=points.map((row,i)=>row.map((p,j)=>{
      const a=points[i>0?i-1:follow?last-1:0][j];
      const b=points[i<last?i+1:follow?1:last][j];
      const c=row[Math.max(0,j-1)],d=row[Math.min(high,j+1)];
      const norm=normal(cross(diff(b,a),diff(d,c)));
      const pair=uv?uv(u[i],v[j],i,j):[i/last,j/high];
      return this.point(p,norm,mat,pair[0],pair[1]);
    }));
    for(let i=0;i<last;i++)for(let j=0;j<high;j++){
      const a=ids[i][j],b=ids[i+1][j],c=ids[i+1][j+1],d=ids[i][j+1];
      this.indices.push(a,b,c,a,c,d);
    }
  }
  oval(mat,center,size,n=12,m=6){
    this.patch(mat,arc(0,2*Math.PI,n),arc(-1.569,1.569,m),(a,b)=>
      sum(center,[size[0]*Math.cos(a)*Math.cos(b),size[1]*Math.sin(a)*Math.cos(b),size[2]*Math.sin(b)]),null,true);
  }
  pipe(mat,path,radius,n=7){
    const tangents=path.map((p,i)=>normal(diff(path[Math.min(path.length-1,i+1)],path[Math.max(0,i-1)])));
    const basis=tangents.map(t=>normal(cross(t,Math.abs(t[2])>.94?[0,1,0]:[0,0,1])));
    this.patch(mat,arc(0,Math.PI*2,n),path.map((_,i)=>i),(a,i)=>{
      const h=basis[i],v=cross(tangents[i],h);
      const r=typeof radius==='number'?radius:radius(i);
      return sum(path[i],sum(mul(h,r*Math.cos(a)),mul(v,r*Math.sin(a))));
    },null,true);
  }
  panel(mat,corners){
    const [a,b,c,d]=corners;
    this.patch(mat,[0,1],[0,1],(x,y)=>blend(blend(a,b,x),blend(d,c,x),y));
  }
  encode(scale=10000){
    const stride=12,verts=Buffer.alloc(this.vertices.length*stride);
    for(const [i,{p,n,mat,u,v}] of this.vertices.entries()){
      const offset=i*stride;
      order(p).forEach((value,k)=>verts.writeInt16LE(Math.round(value*scale),offset+2*k));
      order(n).forEach((value,k)=>verts.writeInt8(Math.round(value*127),offset+6+k));
      verts[offset+9]=mat;
      verts[offset+10]=Math.round(255*clamp(u));
      verts[offset+11]=Math.round(255*clamp(v));
    }
    const ids=Uint32Array.from(this.indices);
    const [remap,nv]=MeshoptEncoder.reorderMesh(ids,true,true);
    const sorted=Buffer.alloc(nv*stride);
    for(const [i,id] of remap.entries()){
      if(id<nv)verts.copy(sorted,stride*id,stride*i,stride*(i+1));
    }
    const vertices=MeshoptEncoder.encodeVertexBuffer(sorted,nv,stride);
    const indices=MeshoptEncoder.encodeIndexBuffer(new Uint8Array(ids.buffer),ids.length,4);
    return {header:{nv,ni:ids.length,vb:vertices.length,ib:indices.length,scale},chunks:[vertices,indices]};
  }
}

async function writeMeshes(name,objects){
  await MeshoptEncoder.ready;
  const groups=[],chunks=[];
  for(const {mesh,scale,...props} of objects){
    const packed=mesh.encode(scale);
    groups.push({...props,...packed.header});
    chunks.push(...packed.chunks);
    console.log(props.type,packed.header.nv,packed.header.ni/3,'triangles');
  }
  const content=Buffer.from(JSON.stringify({version:1,groups}));
  const size=Buffer.alloc(4);
  size.writeUInt32LE(content.length);
  const bytes=zlib.gzipSync(Buffer.concat([size,content,...chunks]),{level:9});
  const dir=process.env.STREET_OUT||resolve(__dirname,'../../../mobile/tour/shumen/models');
  fs.writeFileSync(join(dir,name+'.bin'),bytes);
  console.log(name,bytes.length,'bytes');
}
module.exports={Mesh,writeMeshes,clamp,mix,arc,blend,diff,sum,mul,cross,normal,fine,spline};
