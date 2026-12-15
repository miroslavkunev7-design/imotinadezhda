/* Street trees use the same local axes and species as the Cycles render.
   Only distant plantings use a single orthographic silhouette. */
import {
  Group, Mesh, InstancedMesh, PlaneGeometry, BufferAttribute, BufferGeometry,
  DoubleSide, ShaderMaterial, Object3D, Color, RepeatWrapping
} from 'three';
import {unpack} from './archive';
import {buffer} from './assets.js';
import {diffuse,localSun} from './canopy';

const treeVertex=/* glsl */`
varying vec3 local;
varying vec3 worldPos;
varying vec2 tile;
varying vec3 N;
uniform float scale;
attribute vec2 attenuation;
varying float access;
varying vec2 canopy;
void main(){
  local=position;
  tile=uv;
  vec3 radial=position-vec3(.05,.70*scale,.18);
  worldPos=(modelMatrix*vec4(position,1.)).xyz;
  canopy=attenuation;
  #ifdef LEAF
    vec3 n=radial+vec3(.01);
  #else
    vec3 n=normal;
  #endif
  N=normalize(mat3(modelMatrix)*n);
  access=.4*position.y/scale+.6*clamp(length(radial)/2.05,0.,1.);
  gl_Position=projectionMatrix*viewMatrix*vec4(worldPos,1.);
}`;
const treeFragment=/* glsl */`
uniform sampler2D tex;
varying vec3 local;
varying vec3 worldPos;
varying vec2 tile;
varying vec3 N;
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
  float alpha=1.;
  vec3 color;
  #ifdef LEAF
    vec4 leaf=texture2D(tex,tile);
    float threshold=mix(.29,.11,smoothstep(3.,22.,dist));
    if(leaf.a<threshold*.55)discard;
    alpha=smoothstep(threshold*.55,threshold+.12,leaf.a);
    float transmission=pow(max(0.,dot(sun,-normalize(offset))),5.);
    float top=.4*access+.6*canopy.y;
    float diffuse=canopy.x*(.48+.65*lighting);
    vec3 sky=vec3(.246,.293,.311)+vec3(.35,.391,.375)*top;
    vec3 key=vec3(.854,.835,.602)*diffuse;
    float mottling=.032*sin(1.7*worldPos.x+worldPos.y*5.7+3.1*worldPos.z);
    color=leaf.rgb*(sky+key+vec3(.32,.33,.23)*transmission+mottling);
    color+=vec3(.054,.072,.036)*diffuse*diffuse;
  #else
    vec2 uv=vec2(dot(local.xz,vec2(.73,.71))*.91,(local.y+local.x*.12)*.54);
    vec3 grain=texture2D(tex,uv).rgb;
    float base=.51+.29*smoothstep(0.,.9,local.y);
    color=grain*base*(vec3(.62,.67,.72)+.16*canopy.y+
      vec3(.96,.87,.61)*canopy.x*lighting);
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
  tint=instanceColor*(.85+.22*uv.y);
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
  vec3 col=mix(leaf.rgb*tint,vec3(.78,.82,.86),smoothstep(19.,161.,dist)*.57);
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
  const density=g.subarray(offset.p);
  if(density.length!==48**3)throw new Error('Непълен модел на короната.');
  return {geometryWood,geometryTop,density};
}
async function detailed(parent,species,locations,resources){
  const {signal,url,image}=resources;
  const path='tree-'+species;
  const [leaves,bark,crown,items]=await Promise.all([
    image(url(path+'.webp')),image(url(path+'-wood.webp')),
    buffer(url(path+'.bin'),signal,decodeCrown),locations
  ]);
  if(signal.aborted||!items.length){leaves.dispose();bark.dispose();return}
  bark.wrapS=bark.wrapT=RepeatWrapping;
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
    uniforms:{tex:{value:map},scale:{value:species?5.007:4.533}},
    defines:isLeaf?{LEAF:1}:{},
    vertexShader:treeVertex,fragmentShader:treeFragment,side:DoubleSide,
    alphaToCoverage:isLeaf, toneMapped:false
  });
  const woodMaterial=material(bark,false), leafMaterial=material(leaves,true);
  geometryWood.computeBoundingBox();geometryTop.computeBoundingBox();
  parent.userData.maps.push(leaves,bark);
  let lastYield=performance.now();
  for(const [,x,y,z,h,,angle,sx,sy,sz] of items){
    const tree=new Group();
    tree.position.set(x,z,-y);
    tree.rotation.y=angle??x+y;
    const k=h/(species?5.026:4.556);
    tree.scale.set(sx||k,sz||k,sy||k);
    const sun=localSun(tree.rotation.y,tree.scale.x,tree.scale.z,tree.scale.y);
    tree.add(plantMesh(geometryWood,ambientWood,sun,woodMaterial),
             plantMesh(geometryTop,ambientTop,sun,leafMaterial));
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
    t.position.set(x,z-.025,-y);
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
  const close=[[],[]],far=[[],[],[]];
  garden.forEach((g,i)=>{
    const [tree,x,y,,,key]=g;
    if(!tree){far[2].push(g);return}
    const type=key?Number(key==='island_tree_01'):Number(i%3===0);
    if(key||g.length<6&&Math.hypot(x-7.1,y-4.85)<22)close[type].push(g);
    else far[type].push(g);
  });
  return {close,far};
}

// Both tree species and the hedge are in the model. Fetch their materials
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
    return distant(group,species,positions,resources).catch(warn);
  });
  await Promise.all(stands);
  return group;
}
