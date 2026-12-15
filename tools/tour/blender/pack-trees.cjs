/* Compile the Poly Haven street trees into a coarse trunk and a sparse
   volume of leaf clusters. The clusters keep their world orientations and
   positions from glTF, so there is real parallax while walking past a tree.
   No camera-facing cross planes at pedestrian distance.
   Uses the same TOUR_WORK, sharp and meshoptimizer as pack-surfaces.cjs. */
const sharp=require('sharp');
const fs=require('node:fs');
const path=require('node:path');
const zlib=require('node:zlib');
const {MeshoptSimplifier}=require('meshoptimizer');
const dest=process.env.TREE_OUT||path.resolve(__dirname,'../../../mobile/tour/shumen/models');
const clamp=(x,a,b)=>Math.max(a,Math.min(x,b));
const u8=v=>clamp(Math.round(v),0,255);
const files=['tree_small_02','island_tree_01','jacaranda_tree'];

async function input(name,variant=0){
  const dir=path.join(process.env.TOUR_WORK,'assets/models',name);
  const model=JSON.parse(fs.readFileSync(path.join(dir,name+'_1k.gltf')));
  const src=fs.readFileSync(path.join(dir,model.buffers[0].uri));
  function data(n){
    const a=model.accessors[n],v=model.bufferViews[a.bufferView];
    const T=({5126:Float32Array,5125:Uint32Array,5123:Uint16Array,5121:Uint8Array})[a.componentType];
    if(!T||v.byteStride)throw Error('Expecting contiguous glTF data.');
    const length=({SCALAR:1,VEC2:2,VEC3:3})[a.type]*a.count;
    return new T(src.buffer,src.byteOffset+(v.byteOffset||0)+(a.byteOffset||0),length);
  }
  const pieces={};
  for(const p of model.meshes[variant].primitives){
    const material=model.materials[p.material];
    const map=material.pbrMetallicRoughness.baseColorTexture;
    const texture=path.join(dir,model.images[model.textures[map.index].source].uri);
    const key=/leaves/.test(material.name)?'leaves':/branches/.test(material.name)?'branches':'wood';
    const pos=data(p.attributes.POSITION), normals=data(p.attributes.NORMAL);
    const uv=data(p.attributes['TEXCOORD_'+(map.texCoord||0)]);
    const scale=map.extensions?.KHR_texture_transform?.scale;
    if(scale)for(let i=0;i<uv.length;i++)uv[i]*=scale[i%2];
    const indices=new Uint32Array(data(p.indices));
    const pixels=await sharp(texture).resize(512,512).removeAlpha().raw().toBuffer();
    pieces[key]={pos,normals,uv,indices,pixels,texture};
  }
  if(name==='jacaranda_tree'){
    // Keep the 19.3 m specimen inside the same metric density volume.
    // The survey scale is restored when planting on the street.
    for(const s of Object.values(pieces)){
      for(let i=0;i<s.pos.length;i+=3){
        const h=Math.max(0,s.pos[i+1])/19.32;
        // A pedestrian clearance of at least 2.5 m beneath the crown.
        const root=clamp(h*3.2,0,1);
        const horizontal=.247*(.603+.397*root*root*(3-2*root));
        s.pos[i]*=horizontal;
        s.pos[i+1]=h>0?4.77*(.324*(1-Math.exp(-12*h))+.676*h):s.pos[i+1]*.247;
        s.pos[i+2]*=horizontal;
      }
    }
  }
  if(name==='shrub_02'){
    const {Quaternion,Vector3}=require('three');
    const q=new Quaternion().fromArray(model.nodes[variant].rotation||[0,0,0,1]);
    const v=new Vector3(),p=pieces.wood.pos,n=pieces.wood.normals;
    const min=new Vector3(1e6,1e6,1e6),max=new Vector3(-1e6,-1e6,-1e6);
    for(let i=0;i<p.length;i+=3){
      v.fromArray(p,i).applyQuaternion(q).toArray(p,i);
      min.min(v);max.max(v);
      v.fromArray(n,i).applyQuaternion(q).toArray(n,i);
    }
    const h=max.y-min.y;
    for(let i=0;i<p.length;i+=3){
      p[i]=(p[i]-(min.x+max.x)/2)/h;
      p[i+1]=(p[i+1]-min.y)/h;
      p[i+2]=(p[i+2]-(min.z+max.z)/2)/h;
    }
  }
  return pieces;
}

// The original meshes are kept only in the build cache. Weld UV seams and
// prune sub-pixel twigs before simplifying the woody skeleton.
function trunk(source,target){
  let {pos,indices}=source;
  const welded=new Uint32Array(pos.length/3),vertices=new Map();
  for(let i=0;i<welded.length;i++){
    const key=[0,1,2].map(j=>Math.round(pos[3*i+j]*100000)).join(',');
    if(!vertices.has(key))vertices.set(key,i);
    welded[i]=vertices.get(key);
  }
  let faces=indices.map(i=>welded[i]);
  if(target>3000){
    // Some two-sided scans contain the same triangle twice with reversed
    // winding. They pin the entire one-ring during quadric simplification.
    const seen=new Set(),unique=[];
    for(let i=0;i<faces.length;i+=3){
      const a=faces[i],b=faces[i+1],c=faces[i+2];
      if(a===b||b===c||a===c)continue;
      const lo=Math.min(a,b,c),hi=Math.max(a,b,c);
      const key=lo+','+(a+b+c-lo-hi)+','+hi;
      if(seen.has(key))continue;
      seen.add(key);
      unique.push(a,b,c);
    }
    faces=Uint32Array.from(unique);
    // Opposite copies may not have been exported in a consistent order.
    // Flood winding across the shared edges of each branch.
    const half=new Map(),edges=new Int32Array(faces.length).fill(-1);
    for(let i=0;i<faces.length;i++){
      const a=faces[i],b=faces[i%3===2?i-2:i+1];
      const key=Math.min(a,b)*welded.length+Math.max(a,b);
      const old=half.get(key);
      if(old===undefined)half.set(key,i);
      else{
        edges[i]=old;
        edges[old]=i;
        half.delete(key);
      }
    }
    const flip=new Int8Array(faces.length/3).fill(-1);
    for(let t=0;t<flip.length;t++)if(flip[t]<0){
      const stack=[t];
      flip[t]=0;
      while(stack.length){
        const current=stack.pop();
        for(let i=current*3;i<current*3+3;i++){
          const edge=edges[i],u=Math.floor(edge/3);
          if(edge<0||flip[u]>=0)continue;
          flip[u]=flip[current]^Number(faces[i]===faces[edge]);
          stack.push(u);
        }
      }
    }
    for(let i=0;i<flip.length;i++)if(flip[i]){
      const a=i*3;
      [faces[a],faces[a+1]]=[faces[a+1],faces[a]];
    }
    const [order,total]=MeshoptSimplifier.compactMesh(faces);
    const compact=new Float32Array(total*3);
    for(let i=0;i<order.length;i++)if(order[i]<total){
      compact.set(pos.subarray(i*3,i*3+3),3*order[i]);
    }
    pos=compact;
  }
  let [cut]=MeshoptSimplifier.simplify(faces,pos,3,target*3,.05,['Prune']);
  if(cut.length>target*3.4){
    // Slender twigs in the original meshes are disconnected. Preserve
    // continuous stems in their entirety rather than dropping random faces.
    const parent=Uint32Array.from(welded,(_,i)=>i);
    const root=i=>{while(parent[i]!==i){parent[i]=parent[parent[i]];i=parent[i]}return i};
    for(let i=0;i<cut.length;i+=3){
      const a=root(cut[i]);
      parent[root(cut[i+1])]=a;
      parent[root(cut[i+2])]=a;
    }
    const groups=new Map();
    for(let i=0;i<cut.length;i+=3){
      const key=root(cut[i]);
      if(!groups.has(key))groups.set(key,{size:0,tri:[]});
      const g=groups.get(key),a=3*cut[i],b=3*cut[i+1],c=3*cut[i+2];
      const x=pos[b]-pos[a],y=pos[b+1]-pos[a+1],z=pos[b+2]-pos[a+2];
      const u=pos[c]-pos[a],v=pos[c+1]-pos[a+1],w=pos[c+2]-pos[a+2];
      g.size+=Math.hypot(y*w-z*v,z*u-x*w,x*v-y*u);
      g.tri.push(a/3,b/3,c/3);
    }
    const top=[];
    for(const g of Array.from(groups.values()).sort((a,b)=>b.size-a.size)){
      if(top.length>=target*3)break;
      for(const i of g.tri)top.push(i);
    }
    cut=top;
  }
  const remap=new Map(),output=[],idx=[];
  for(const i of cut){
    if(!remap.has(i)){
      remap.set(i,remap.size);
      output.push(pos[3*i],pos[3*i+1],pos[3*i+2]);
    }
    idx.push(remap.get(i));
  }
  return {pos:output,idx};
}

// Major-axis projection puts the area of each leaf in one tile only.
// Depth is local to a small 3D block, not to the tree or to the street.
function partition(s,step,tiles){
  const P=s.pos,I=s.indices,N=s.normals;
  for(let i=0;i<I.length;i+=3){
    const a=3*I[i],b=3*I[i+1],c=3*I[i+2];
    const x=(P[a]+P[b]+P[c])/3,y=(P[a+1]+P[b+1]+P[c+1])/3,z=(P[a+2]+P[b+2]+P[c+2])/3;
    const ax=Math.abs(N[a]),ay=Math.abs(N[a+1]),az=Math.abs(N[a+2]);
    const d=ax>ay&&ax>az?0:ay>az?1:2;
    const u=(d+1)%3,v=(d+2)%3;
    const key=((Math.floor(x/step)+64)*128+Math.floor(y/step))*384+(Math.floor(z/step)+64)*3+d;
    let t=tiles.get(key);
    if(!t){
      t={d,u,v,minU:10,maxU:-10,minV:10,maxV:-10,depth:0,count:0,tri:[]};
      tiles.set(key,t);
    }
    t.depth+=(P[a+d]+P[b+d]+P[c+d])/3;
    t.count++;
    t.minU=Math.min(t.minU,P[a+u],P[b+u],P[c+u]);
    t.minV=Math.min(t.minV,P[a+v],P[b+v],P[c+v]);
    t.maxU=Math.max(t.maxU,P[a+u],P[b+u],P[c+u]);
    t.maxV=Math.max(t.maxV,P[a+v],P[b+v],P[c+v]);
    t.tri.push(i);
  }
}
function layout(tiles,size){
  const list=Array.from(tiles.values()).filter(t=>t.count>5);
  list.sort((a,b)=>(b.maxV-b.minV)-(a.maxV-a.minV));
  const pad=2;
  for(let k=180;k>5;k-=2){
    let x=0,y=0,maxY=0;
    for(const t of list){
      t.w=Math.ceil((t.maxU-t.minU)*k);
      t.h=Math.ceil((t.maxV-t.minV)*k);
      if(x+t.w+pad*2>size){y=maxY;x=0}
      t.x=x+pad;t.y=y+pad;t.k=k;
      x+=t.w+2*pad;
      maxY=Math.max(maxY,t.y+t.h+pad);
      if(maxY>size)break;
    }
    if(maxY<=size){
      console.log(list.length+' clusters at '+k+' texels/m');
      return list;
    }
  }
  throw Error('Atlas too small.');
}
function raster(tile,s,raw,size,supersample,all=false,depths=null,wood=false){
  const {x,y,u,v,d,minU,minV,k}=tile;
  const P=s.pos,I=s.indices,N=s.normals,U=s.uv,C=s.pixels;
  const ss=k*supersample, ox=x*supersample-minU*ss,oy=y*supersample-minV*ss;
  const n=all?I.length/3:tile.tri.length;
  for(let j=0;j<n;j++){
    const i=all?j*3:tile.tri[j];
    const a=I[i],b=I[i+1],c=I[i+2];
    const ax=ox+P[3*a+u]*ss,bx=ox+P[3*b+u]*ss,cx=ox+P[3*c+u]*ss;
    const ay=oy+P[3*a+v]*ss,by=oy+P[3*b+v]*ss,cy=oy+P[3*c+v]*ss;
    const den=(by-cy)*(ax-cx)+(cx-bx)*(ay-cy);
    if(Math.abs(den)<.002)continue;
    const loX=Math.max(0,Math.ceil(Math.min(ax,bx,cx)-.5)),hiX=Math.min(size-1,Math.floor(Math.max(ax,bx,cx)-.5));
    const loY=Math.max(0,Math.ceil(Math.min(ay,by,cy)-.5)),hiY=Math.min(size-1,Math.floor(Math.max(ay,by,cy)-.5));
    const sun=N[3*a]*-.585+N[3*a+1]*.486+N[3*a+2]*.65;
    const l=all?(.48+.58*Math.max(0,sun)+.18*P[3*a+1])*(wood?.88:1):
      (.79+.42*Math.abs(sun)+.09*N[3*a+1]);
    for(let py=loY;py<=hiY;py++)for(let px=loX;px<=hiX;px++){
      const ux=px+.5-cx,uy=py+.5-cy;
      const wa=((by-cy)*ux+(cx-bx)*uy)/den;
      const wb=((cy-ay)*ux+(ax-cx)*uy)/den;
      const wc=1-wa-wb;
      if(wa<0||wb<0||wc<0)continue;
      const pixel=py*size+px;
      if(depths){
        const z=wa*P[3*a+d]+wb*P[3*b+d]+wc*P[3*c+d];
        if(depths[pixel]>z)continue;
        depths[pixel]=z;
      }
      const col=(Math.floor((wa*U[2*a]+wb*U[2*b]+wc*U[2*c])*512)&511);
      const row=(Math.floor((wa*U[2*a+1]+wb*U[2*b+1]+wc*U[2*c+1])*512)&511);
      const z=3*(row*512+col),dst=4*pixel;
      raw[dst]=u8(C[z]*l);raw[dst+1]=u8(C[z+1]*l);raw[dst+2]=u8(C[z+2]*l);raw[dst+3]=255;
    }
  }
}
// Static leaf-area density for transport through the canopy. Use the actual
// three-dimensional leaves, before the small branch clusters are simplified.
// A single small volume per species can then light every tree orientation.
function density({pos,indices}){
  const n=48, scale=n/6.4, side=n*n, grid=new Float32Array(side*n);
  let total=0;
  for(let i=0;i<indices.length;i+=3){
    const a=indices[i]*3,b=indices[i+1]*3,c=indices[i+2]*3;
    const dx=pos[b]-pos[a],dy=pos[b+1]-pos[a+1],dz=pos[b+2]-pos[a+2];
    const ux=pos[c]-pos[a],uy=pos[c+1]-pos[a+1],uz=pos[c+2]-pos[a+2];
    const area=.5*Math.hypot(dy*uz-dz*uy,dz*ux-dx*uz,dx*uy-dy*ux);
    const x=Math.floor(scale*(pos[a]+(dx+ux)/3+3.2));
    const y=Math.floor(scale*(pos[a+1]+(dy+uy)/3+.35));
    const z=Math.floor(scale*(pos[a+2]+(dz+uz)/3+3.2));
    if(x<1||x>=n-1||y<1||y>=n-1||z<1||z>=n-1)continue;
    grid[x+n*y+side*z]+=area*scale*scale;
    total+=area;
  }
  const blurred=new Float32Array(grid.length);
  for(const s of [1,n,side]){
    for(let i=s;i<grid.length-s;i++)blurred[i]=grid[i]*.54+.23*(grid[i+s]+grid[i-s]);
    grid.set(blurred);
  }
  const bytes=Buffer.alloc(grid.length);
  for(let i=0;i<grid.length;i++)bytes[i]=u8(Math.sqrt(Math.min(1,grid[i]*.40))*255);
  console.log('Projected canopy:',Math.round(total),'m²',zlib.gzipSync(bytes).length,'bytes');
  return bytes;
}
// A second set of indices shares positions, per-tree visibility and normals.
// Keep the full set of leaf clusters even beyond the immediate pavement.
function branchIndex(mesh,id){
  const [cut]=MeshoptSimplifier.simplify(Uint32Array.from(mesh.idx),
    Float32Array.from(mesh.pos),3,(id===2?1950:1320)*3,.004,['Prune']);
  const bytes=Buffer.alloc(cut.length*2);
  for(const [i,index] of cut.entries())bytes.writeUInt16LE(index,2*i);
  return bytes;
}
function stream(mesh,foliage){
  const n=mesh.pos.length/3,m=mesh.idx.length;
  if(n>65534)throw Error('Too many vertices '+n);
  const bytes=Buffer.alloc(8+n*(foliage?10:6)+m*2);
  bytes.writeUInt32LE(n,0);bytes.writeUInt32LE(m,4);
  let p=8;
  for(let i=0;i<mesh.pos.length;i++){
    bytes.writeInt16LE(clamp(Math.round(mesh.pos[i]*6000),-32767,32767),p);p+=2;
  }
  if(foliage)for(const v of mesh.uv){bytes.writeUInt16LE(clamp(Math.round(v*65535),0,65535),p);p+=2}
  for(const i of mesh.idx){bytes.writeUInt16LE(i,p);p+=2}
  return bytes;
}
async function encode(src,w,output,projection=false){
  const n=w/output;
  const raw=Buffer.alloc(output*output*4);
  // Preserve leaf coverage at lower resolutions with area averaging.
  for(let y=0;y<output;y++)for(let x=0;x<output;x++){
    let r=0,g=0,b=0,a=0;
    for(let i=0;i<n;i++)for(let j=0;j<n;j++){
      const index=4*((y*n+i)*w+(x*n+j));
      if(!src[index+3])continue;
      r+=src[index];g+=src[index+1];b+=src[index+2];a++;
    }
    const p=4*((output-1-y)*output+x);
    if(!a)continue;
    raw[p]=u8(r/a);raw[p+1]=u8(g/a);raw[p+2]=u8(b/a);
    raw[p+3]=u8(Math.pow(a/(n*n),projection?.72:.64)*255);
  }
  const opts={width:output,height:output,channels:4};
  return sharp(raw,{raw:opts}).webp({quality:projection?82:73,alphaQuality:projection?74:55,effort:5}).toBuffer();
}
async function shrub(){
  const n=384,ss=3,w=n*ss;
  const variants=await Promise.all([0,1,2,3].map(i=>input('shrub_02',i)));
  const buffer=Buffer.alloc(w*w*4);
  const extent=1.6;
  const depth=new Float32Array(w*w).fill(-10);
  for(let i=0;i<36;i++){
    const wood=variants[i%4].wood;
    const theta=i*2.399963,span=Math.sqrt(i/36);
    const pos=wood.pos.slice(), c=Math.cos(theta),s=Math.sin(theta);
    for(let j=0;j<pos.length;j+=3){
      const x=pos[j],y=pos[j+1],z=pos[j+2];
      pos[j]=(x*c-z*s)*.56+c*span*.42;
      pos[j+1]=y*(1.18-.66*span**2)*(.91+.14*Math.cos(i*13.4));
      pos[j+2]=(x*s+z*c)*.56+s*span*.42;
    }
    raster({x:0,y:0,u:0,v:1,d:2,minU:-extent/2,minV:-.005,k:n/extent},{...wood,pos},buffer,w,ss,true,depth);
  }
  fs.writeFileSync(path.join(dest,'hedge.webp'),await encode(buffer,w,n,true));
}
async function build(name,id){
  const source=await input(name);
  const stem=trunk(source.wood,id===2?4910:3000),branches=trunk(source.branches,id===2?6000:2500);
  console.log(name,stem.idx.length/3,'trunk triangles,',branches.idx.length/3,'branches');
  const trunkData={pos:[...stem.pos,...branches.pos],idx:[...stem.idx,...branches.idx.map(i=>i+stem.pos.length/3)]};
  let cards={pos:[],uv:[],idx:[]};
  // One UV layout for both densities. Four subpixels per texel at
  // desktop size retain the small negative spaces between leaflets.
  const size=+process.env.ATLAS||1024,ss=6;
  const atlas=Buffer.alloc((size*ss)**2*4);
  const tiles=new Map();
  if(id===2)cards=await require('./boughs.cjs')(source.leaves,size*ss,atlas);
  else partition(source.leaves,id?.405:.315,tiles);
  for(const t of tiles.size?layout(tiles,size):[]){
    raster(t,source.leaves,atlas,size*ss,ss);
    const start=cards.pos.length/3;
    for(let i=0;i<4;i++){
      const a=i===1||i===2?1:0,b=i>1?1:0;
      const p=[0,0,0];
      p[t.d]=t.depth/t.count;
      p[t.u]=t.minU+a*t.w/t.k;
      p[t.v]=t.minV+b*t.h/t.k;
      cards.pos.push(...p);
      cards.uv.push((t.x+a*t.w)/size,(t.y+b*t.h)/size);
    }
    cards.idx.push(start,start+1,start+2,start,start+2,start+3);
  }
  const packed=zlib.gzipSync(Buffer.concat([stream(trunkData,false),stream(cards,true),density(source.leaves),branchIndex(trunkData,id)]),{level:9});
  const save=(ext,buf)=>{
    console.log(ext,buf.length+' bytes');
    fs.writeFileSync(path.join(dest,'tree-'+id+ext),buf);
  };
  save('.bin',packed);
  save('.webp',await encode(atlas,size*ss,size));
  save('-high.webp',await encode(atlas,size*ss,Math.round(size*1.5)));
  // The simplified trunk has no original UVs. Seamless scans can be
  // projected along the grain without exposing a glTF atlas seam.
  const key=id===2?'bark_willow_02':id?'jolcham_oak_bark_01':'bark_brown_02';
  const scan=path.join(process.env.TOUR_WORK,'assets/tex',key,key+'_diff_2k.jpg');
  const bark=await sharp(scan).resize(512).webp({quality:83,effort:5}).toBuffer();
  save('-wood.webp',bark);
  if(id===2)return; // This full crown is used only on the nearest street trees.
  // An orthographic render is enough for trees beyond the building plot.
  const extent=5.28,r=512,samples=3,w=r*samples;
  const dist=Buffer.alloc(w*w*4);
  const depth=new Float32Array(w*w).fill(-10);
  const p={x:0,y:0,u:0,v:1,d:2,minU:-extent/2,minV:-.024,k:r/extent};
  for(const kind of ['wood','branches','leaves'])raster(p,source[kind],dist,w,samples,true,depth,kind!=='leaves');
  save('-distant.webp',await encode(dist,w,r,true));
}
(async()=>{
  fs.mkdirSync(dest,{recursive:true});
  await MeshoptSimplifier.ready;
  if(process.env.TREE_ONLY!=null){
    const id=Number(process.env.TREE_ONLY);
    await build(files[id],id);
    return;
  }
  await shrub();
  console.log('Shrubs ready');
  if(!process.env.SHRUB_ONLY)for(const [id,key] of files.entries())await build(key,id);
})().catch(err=>{console.error(err);process.exitCode=1;});
