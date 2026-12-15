/* Street trees use the same local axes and species as the Cycles render.
   Only distant plantings use a single orthographic silhouette. */
import {
  Group, Mesh, InstancedMesh, PlaneGeometry, BufferAttribute, BufferGeometry,
  DoubleSide, ShaderMaterial, Object3D, Color, RepeatWrapping
} from 'three';
import {unpack} from './archive';
import {buffer} from './assets.js';
import {diffuse,localSun} from './canopy';
import {treeSize,leafArea,streetTree} from './planting.mjs';

const treeVertex=/* glsl */`
varying vec3 local;
varying vec3 worldPos;
varying vec2 tile;
varying vec3 N;
varying vec3 trunkN;
uniform float scale;
attribute vec2 attenuation;
varying float access;
varying vec2 canopy;
void main(){
  local=position;
  trunkN=normal;
  tile=uv;
  vec3 radial=position-vec3(.05,.70*scale,.18);
  worldPos=(modelMatrix*vec4(position,1.)).xyz;
  canopy=attenuation;
  #ifdef LEAF
    vec3 n=radial+vec3(.01);
  #else
    vec3 n=normal;
  #endif
  vec3 squaredScale=vec3(dot(modelMatrix[0].xyz,modelMatrix[0].xyz),
      dot(modelMatrix[1].xyz,modelMatrix[1].xyz),dot(modelMatrix[2].xyz,modelMatrix[2].xyz));
  N=normalize(mat3(modelMatrix)*(n/squaredScale));
  access=.4*position.y/scale+.6*clamp(length(radial)/2.05,0.,1.);
  gl_Position=projectionMatrix*viewMatrix*vec4(worldPos,1.);
}`;
const treeFragment=/* glsl */`
uniform sampler2D tex;
uniform float scale;
varying vec3 local;
varying vec3 worldPos;
varying vec2 tile;
varying vec3 N;
varying vec3 trunkN;
varying float access;
varying vec2 canopy;
void main(){
  vec3 n=normalize(N);
  vec3 sun=normalize(vec3(-.585,.486,.650));
  vec3 offset=cameraPosition-worldPos;
  float dist=length(offset);
  float lighting=max(0.,dot(n,sun));
  float shadow=mix(.75,1.,smoothstep(.2,4.5,worldPos.y));
  // The west side of the schoolyard is in the building's shadow.
  shadow*=1.-.4*smoothstep(14.5,16.9,worldPos.x)*(1.-smoothstep(8.,13.,worldPos.y))*
      smoothstep(-1.,7.,-worldPos.z)*(1.-smoothstep(14.,21.,-worldPos.z));
  bool broad=scale>4.65&&scale<4.88;
  float alpha=1.;
  vec3 color;
  #ifdef LEAF
    vec4 leaf=texture2D(tex,tile);
    float threshold=mix(broad?.304:.244,broad?.153:.095,smoothstep(3.,25.,dist));
    if(leaf.a<threshold*.46)discard;
    alpha=smoothstep(threshold*.46,threshold+.129,leaf.a);
    // Warm translucent rims against the sun and cool, much darker inner
    // leaves. Both vary across branches, not with the camera's azimuth.
    float beam=dot(sun,-normalize(offset));
    float through=pow(max(0.,beam),4.);
    float top=.32*access+.68*canopy.y;
    float surface=.5+.5*sin(dot(local,vec3(7.5,9.3,4.2)))*sin(dot(local,vec3(3.1,-13.,5.)));
    float shift=sin(dot(worldPos-local,vec3(.63,.203,-.47)));
    float diffuse=pow(canopy.x,broad?1.26:1.76)*(.29+.52*lighting+.37*surface);
    float y=dot(leaf.rgb,vec3(.25,.68,.07));
    vec3 spring=vec3(.631+.117*shift,.843,.354+.101*shift)*y;
    vec3 green=mix(spring,leaf.rgb,.38);
    if(broad)green=mix(green,vec3(y),.171)*vec3(1.,.911,.853);
    vec3 sky=vec3(.134,.173,.238)+vec3(.296,.339,.426)*top;
    vec3 key=vec3(1.286,1.046,.538)*diffuse;
    float back=through*(.22+.78*canopy.x);
    vec3 bounced=vec3(.65,.526,.236)*back;
    color=green*(sky+key+bounced);
    color+=vec3(.106,.134,.069)*diffuse*diffuse*surface+.012*top;
    color/=max(1.,.68+.535*color.g);
  #else
    // Non-uniform scale and twisted trunks need two independent bark
    // projections. Blend around the cylinder, including at a fork.
    float split=pow(abs(trunkN.x),4.);
    split/=max(.001,split+pow(abs(trunkN.z),4.));
    float size=scale>4.9?1.73:broad?1.64:1.55;
    float h=(local.y+dot(local.xz,vec2(.084,.041)))*size*(scale>4.9?.48:.93);
    vec2 u=vec2(local.x+.024*sin(local.y*3.),0.);
    vec2 w=vec2(local.z-.026*cos(local.y*3.4),0.);
    vec3 grain=mix(texture2D(tex,vec2(u.x*size,h)).rgb,
                   texture2D(tex,vec2(w.x*size,h+.43)).rgb,split);
    float base=.41+.55*smoothstep(-.02,.37,local.y);
    vec3 dry=grain*(scale>4.9?vec3(1.39,1.416,1.51):vec3(1.,.959,.977));
    if(broad){
      dry=(dry*1.27-.13)*vec3(.817,.833,.82);
      base*=.648+.302*smoothstep(-.02,.475,local.y);
    }
    color=max(vec3(.019),dry*1.11-.023)*base*(vec3(.479,.557,.649)+.16*canopy.y+
      vec3(1.24,1.11,.88)*canopy.x*lighting);
  #endif
  color*=shadow;
  color=mix(color,vec3(.78,.82,.86),smoothstep(19.,161.,dist)*.57);
  gl_FragColor=vec4(color,alpha);
}`;
const farVertex=/* glsl */`
varying vec2 tile;
varying vec3 tint;
varying float dist;
void main(){
  vec3 center=instanceMatrix[3].xyz;
  vec3 diff=cameraPosition-center;
  vec3 right=normalize(vec3(diff.z,0.,-diff.x));
  vec3 point=center+right*position.x*instanceMatrix[0].x+vec3(0.,uv.y*instanceMatrix[1].y,0.);
  tile=uv;
  float crown=.17*smoothstep(.15,.83,uv.y);
  float balance=.62+crown+.185*smoothstep(.29,.96,uv.y-uv.x*.39);
  tint=instanceColor*balance;
  dist=length(diff);
  gl_Position=projectionMatrix*viewMatrix*vec4(point,1.);
}`;
const farFragment=/* glsl */`
uniform sampler2D tex;
varying vec2 tile;
varying vec3 tint;
varying float dist;
void main(){
  vec4 leaf=texture2D(tex,tile);
  if(leaf.a<.15) discard;
  float alpha=smoothstep(.15,.43,leaf.a);
  float height=smoothstep(.001,.139,tile.y);
  vec3 plant=max(vec3(.018),leaf.rgb*vec3(.983,.952,.802)-vec3(.057,.062,.032));
  plant*=.57+.43*height;
  vec3 col=mix(plant*tint,vec3(.728,.78,.85),smoothstep(19.,165.,dist)*.65);
  gl_FragColor=vec4(col,alpha);
}`;

function geometry(raw,state,leaves){
  const view=new DataView(raw.buffer,raw.byteOffset+state.p);
  const nv=view.getUint32(0,true),ni=view.getUint32(4,true);
  state.p+=8;
  const g=new BufferGeometry();
  const pos=new Int16Array(raw.buffer,raw.byteOffset+state.p,nv*3);
  g.setAttribute('position',new BufferAttribute(Float32Array.from(pos,x=>x/6000),3));
  state.p+=6*nv;
  if(leaves){
    leafArea(g.attributes.position.array);
    const uv=new Uint16Array(raw.buffer,raw.byteOffset+state.p,2*nv);
    g.setAttribute('uv',new BufferAttribute(uv,2,true));
    state.p+=4*nv;
  }
  g.setIndex(new BufferAttribute(new Uint16Array(raw.buffer,raw.byteOffset+state.p,ni),1));
  state.p+=2*ni;
  if(!leaves)g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

async function decodeCrown(data){
  const g=await unpack(data);
  const offset={p:0};
  const geometryWood=geometry(g,offset,false);
  const geometryTop=geometry(g,offset,true);
  const density=g.subarray(offset.p,offset.p+48**3);
  const tail=offset.p+48**3;
  // Share the original normals, light and GPU buffers between distances.
  // Older exports end immediately after the density volume.
  if(tail<g.length){
    if((g.length-tail)%6)throw Error('Непълен модел на клоните.');
    const fine=geometryWood.index.array;
    const reduced=new Uint16Array(g.buffer,g.byteOffset+tail,(g.length-tail)/2);
    const combined=new Uint16Array(fine.length+reduced.length);
    combined.set(fine);
    combined.set(reduced,fine.length);
    geometryWood.setIndex(new BufferAttribute(combined,1));
    geometryWood.userData.branches=fine.length;
  }
  if(density.length!==48**3)throw new Error('Непълен модел на короната.');
  return {geometryWood,geometryTop,density};
}
async function detailed(parent,species,locations,resources){
  const {signal,url,image}=resources;
  const path='tree-'+species;
  const foliage=()=>image(url(path+'.webp'));
  const [leaves,bark,crown,items]=await Promise.all([
    resources.compact?foliage():image(url(path+'-high.webp')).catch(error=>{
      if(signal.aborted)throw error;
      return foliage();
    }),
    image(url(path+'-wood.webp')),
    buffer(url(path+'.bin'),signal,decodeCrown),locations
  ]);
  if(signal.aborted||!items.length){leaves.dispose();bark.dispose();return}
  bark.wrapS=bark.wrapT=RepeatWrapping;
  leaves.anisotropy=2;
  const {geometryWood,geometryTop,density}=crown;
  // The same mesh and UV buffers are reused for every specimen. Only the
  // amount of light reaching each vertex changes with the planting angle.
  // Compute this once instead of sampling a volume 20 times per vertex
  // every time the observer takes a step.
  function plantMesh(source,ambient,sun,material){
    const instance=new BufferGeometry();
    instance.setIndex(source.index);
    for(const name in source.attributes)instance.setAttribute(name,source.attributes[name]);
    instance.boundingSphere=source.boundingSphere;
    instance.boundingBox=source.boundingBox;
    const direct=diffuse(source.attributes.position.array,density,...sun);
    const shade=new Uint8Array(direct.length*2);
    for(let i=0;i<direct.length;i++){shade[2*i]=direct[i];shade[2*i+1]=ambient[i]}
    instance.setAttribute('attenuation',new BufferAttribute(shade,2,true));
    return new Mesh(instance,material);
  }
  const ambientWood=diffuse(geometryWood.attributes.position.array,density,0,1,0);
  const ambientTop=diffuse(geometryTop.attributes.position.array,density,0,1,0);
  const material=(map,isLeaf)=>new ShaderMaterial({
    uniforms:{tex:{value:map},scale:{value:species===2?4.77:species?5.007:4.533}},
    defines:isLeaf?{LEAF:1}:{},
    vertexShader:treeVertex,fragmentShader:treeFragment,side:DoubleSide,
    alphaToCoverage:isLeaf, toneMapped:false
  });
  const woodMaterial=material(bark,false), leafMaterial=material(leaves,true);
  geometryWood.computeBoundingBox();geometryTop.computeBoundingBox();
  parent.userData.maps.push(leaves,bark);
  let lastYield=performance.now();
  for(const [,x,y,z,h,key,angle,sx,sy,sz] of items){
    const tree=new Group();
    tree.position.set(x,z,-y);
    tree.rotation.y=angle??x+y;
    const [a,b,c]=treeSize(x,y,h,species,sx,sy,sz,key);
    tree.scale.set(a,c,b);
    const sun=localSun(tree.rotation.y,tree.scale.x,tree.scale.z,tree.scale.y);
    tree.add(plantMesh(geometryWood,ambientWood,sun,woodMaterial),
             plantMesh(geometryTop,ambientTop,sun,leafMaterial));
    if(geometryWood.userData.branches){
      const shape=tree.children[0].geometry;
      const full=geometryWood.userData.branches;
      shape.setDrawRange(0,full);
      tree.userData.branchLevel=(eyeX,eyeY,zoom)=>{
        const d2=(x-eyeX)**2+(y-eyeY)**2;
        // Hold the previous level when crossing the boundary slowly.
        const threshold=(shape.drawRange.start?14:16)*Math.max(1,zoom);
        if(d2<threshold*threshold)shape.setDrawRange(0,full);
        else shape.setDrawRange(full,shape.index.count-full);
      };
    }
    tree.matrixAutoUpdate=false;tree.updateMatrix();
    tree.userData.bounds=geometryWood.boundingBox.clone().union(geometryTop.boundingBox).applyMatrix4(tree.matrix);
    tree.renderOrder=8;
    parent.add(tree);
    if(performance.now()-lastYield>10){
      if(globalThis.scheduler?.yield)await globalThis.scheduler.yield();
      else await new Promise(resolve=>setTimeout(resolve,0));
      if(signal.aborted)return;
      lastYield=performance.now();
    }
  }
}
async function distant(parent,species,locations,resources){
  const {signal,url,image}=resources;
  const shrub=species===2;
  const [map,items]=await Promise.all([
    image(url(shrub?'hedge.webp':'tree-'+species+'-distant.webp')),locations
  ]);
  if(signal.aborted||!items.length){map.dispose();return}
  const group=new InstancedMesh(new PlaneGeometry(1,1),
    new ShaderMaterial({
      uniforms:{tex:{value:map}},vertexShader:farVertex,fragmentShader:farFragment,
      alphaToCoverage:true,toneMapped:false,side:DoubleSide,
    }),items.length);
  group.renderOrder=9;
  group.frustumCulled=false;
  const t=new Object3D();
  for(let i=0;i<items.length;i++){
    const [,x,y,z,h]=items[i];
    const height=shrub?Math.max(.25,h)*1.44:h*(species?1.05:1.16);
    const color=new Color(.9,.925,.91).multiplyScalar(.74+.28*Math.abs(Math.sin(x*y)));
    t.position.set(x,z-(shrub?.025:height*.022),-y);
    t.scale.set(height*(shrub?1.32:1),height,1);
    t.updateMatrix();
    group.setMatrixAt(i,t.matrix);
    group.setColorAt(i,color);
  }
  group.instanceMatrix.needsUpdate=true;
  parent.add(group);
  parent.userData.maps.push(map);
}
function plantingPlan(garden=[]){
  const close=[[],[],[]],far=[[],[],[]];
  garden.forEach((g,i)=>{
    const [tree,x,y,,,key]=g;
    if(!tree){far[2].push(g);return}
    const type=streetTree(x,y,key,i);
    if(type===2||Math.hypot(x-7.1,y-4.85)<(key?56:23.7))close[type].push(g);
    else far[type].push(g);
  });
  return {close,far};
}

// The tree species and the hedge are in the model. Fetch their materials
// alongside the main site, then use its exact coordinates when ready.
export async function plant(garden,root,resources){
  const group=new Group();
  group.userData.maps=[];
  root.add(group);
  const plan=Promise.resolve(garden).then(plantingPlan);
  const warn=e=>{if(!resources.signal.aborted)console.warn('Озеленяване',e.message)};
  const stands=[0,1,2].map(species=>{
    let positions=plan.then(({far})=>far[species]);
    if(species<2){
      const trees=plan.then(({close})=>close[species]);
      // Keep that species in the street even if its detailed geometry is
      // unavailable after retry. Reuse its outline at the same locations.
      const loss=detailed(group,species,trees,resources).then(()=>[],e=>{warn(e);return trees});
      positions=Promise.all([positions,loss]).then(([a,b])=>a.concat(b));
    }
    if(species===0){
      const large=plan.then(({close})=>close[2]);
      const loss=detailed(group,2,large,resources).then(()=>[],e=>{warn(e);return large});
      positions=Promise.all([positions,loss]).then(([a,b])=>a.concat(b));
    }
    return distant(group,species,positions,resources).catch(warn);
  });
  await Promise.all(stands);
  return group;
}
