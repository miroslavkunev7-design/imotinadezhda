import {
  DataTexture, RedFormat, LinearFilter, WebGLRenderer, PerspectiveCamera, Scene, Group, Mesh, SphereGeometry, Frustum, LinearSRGBColorSpace,
  ShaderMaterial, RawShaderMaterial, GLSL3, BufferGeometry, BufferAttribute, InterleavedBuffer,
  InterleavedBufferAttribute, Vector3, Vector2, Matrix4, TextureLoader,
  Raycaster, DoubleSide, FrontSide, BackSide, RepeatWrapping, LinearMipMapLinearFilter
} from 'three';
import {Mirrors} from './mirrors';
import {prepareRaycast,castSurface,trimStatic} from './raycast';
import { MeshoptDecoder } from 'meshoptimizer/meshopt_decoder.module.js';
import {unpack} from './archive';
import {vehicleFragment} from './vehicles';
import {streetProps} from './street-props';
import {parkedCars} from './parking';
import {frontages} from './neighbours';
import {balconyGarden} from './balcony-garden';
import {verges} from './verges';
import { surfaceVertex, surfaceFragment, skyVertex, skyFragment } from './surfaces';
import building from './building.json';
import {plant} from './grove.js';
import {horizon} from './horizon.js';
import {blossoms} from './blossoms.js';
import {Section} from './section.js';
import {DoorLight,leafPhase} from './door-light';
import {Visibility,behindFacade,behindSlab,throughWindow,openingsFor} from './visibility.js';
import { radians, clamp, ease } from './lens';

import {asset,buffer,readAsset} from './assets.js';

const url = name => asset('models/'+name);
const move = (x,y,z)=>new Matrix4().makeTranslation(x,z,-y);
const point = ([x,y,z])=>new Vector3(x,z,-y);
const lift = building.elevator;
const download=(name,signal)=>buffer(url(name+'.bin'),signal,async data=>{
  const model=await unpack(data);
  const length=new DataView(model.buffer,model.byteOffset).getUint32(0,true);
  const header = JSON.parse(new TextDecoder().decode(model.subarray(4,length+4)));
  if(header.schema!==2)throw Error('Непозната версия на модела.');
  const size=header.groups.reduce((n,b)=>n+b.vb+b.ib,4+length);
  if(size!==model.byteLength)throw Error('Непълен модел на сградата.');
  return {header,model,offset:4+length};
});

async function floorContacts(bytes){
  const data=await unpack(bytes);
  if(data.length!==1536*1536)throw Error('Непълна карта на пода.');
  const map=new DataTexture(data,1536,1536,RedFormat);
  map.magFilter=LinearFilter;
  map.minFilter=LinearMipMapLinearFilter;
  map.generateMipmaps=true;
  map.needsUpdate=true;
  return map;
}

function geometry(block, file) {
  const {model,header}=file;
  const packed=new Uint8Array(block.nv*20);
  const short=block.nv<65535;
  const elements=short ? new Uint16Array(block.ni) : new Uint32Array(block.ni);
  MeshoptDecoder.decodeVertexBuffer(packed,block.nv,20,model.subarray(file.offset,file.offset+block.vb));
  file.offset+=block.vb;
  MeshoptDecoder.decodeIndexBuffer(new Uint8Array(elements.buffer),block.ni,short?2:4,
    model.subarray(file.offset,file.offset+block.ib));
  file.offset+=block.ib;
  const geo=new BufferGeometry();
  const pos=new Float32Array(block.nv*3), xyz=new Int16Array(packed.buffer);
  for(let i=0;i<block.nv;i++){
    for(let d=0;d<3;d++){
      const v=xyz[i*10+d], a=Math.abs(v);
      pos[i*3+d]=header.district?Math.sign(v)*(a<=21504?a/768:28+(a-21504)/62.56):v*header.radius/32766;
    }
  }
  geo.setAttribute('position',new BufferAttribute(pos,3));
  const attr=new InterleavedBuffer(packed,20);
  const lightUV=new Uint16Array(block.nv*2);
  for(let i=0;i<block.nv;i++){lightUV[i*2]=xyz[i*10+6];lightUV[i*2+1]=xyz[i*10+7]}
  geo.setAttribute('uv',new BufferAttribute(lightUV,2,true));
  geo.setAttribute('data',new InterleavedBufferAttribute(attr,2,6,false));
  geo.setAttribute('stone',new InterleavedBufferAttribute(attr,4,8,true));
  geo.setAttribute('shade',new InterleavedBufferAttribute(attr,4,16,true));
  geo.setIndex(new BufferAttribute(elements,1));
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  prepareRaycast(geo);
  return geo;
}

function rotate(pivot, axis, degrees){
  const pos=point(pivot);
  return new Matrix4().makeTranslation(pos.x,pos.y,pos.z)
    .multiply(new Matrix4().makeRotationAxis(point(axis).normalize(),degrees*radians))
    .multiply(new Matrix4().makeTranslation(-pos.x,-pos.y,-pos.z));
}
function smooth(a,b,t){return ease(clamp((t-a)/(b-a),0,1))}
function turnDoor(model,key,spec,progress) {
  const turn = rotate(spec.pivot,spec.axis,spec.degrees*leafPhase(progress));
  if(!spec.handle){model.transform(key,spec.node,turn);return}
  const h=spec.handle;
  const down=smooth(0,.16,progress)*(1-smooth(.28,.53,progress));
  model.transform(key,spec.node,turn,Math.abs(h.degrees)*down*radians);
  model.transform(key,h.node,turn.clone().multiply(rotate(h.pivot,h.axis,h.degrees*down)));
}
const cameraRay = new Vector2();

export class World {
  constructor(host,redraw,contextLost,conserve=false,control=new AbortController()) {
    const canvas=document.createElement('canvas');
    const opts={alpha:false,powerPreference:conserve?'default':'high-performance',antialias:!conserve,stencil:false};
    let context=canvas.getContext('webgl2',opts);
    if(!context&&!conserve){
      conserve=true;opts.antialias=false;opts.powerPreference='default';
      context=canvas.getContext('webgl2',opts);
    }
    if(!context||!MeshoptDecoder.supported)throw Error('WebGL 2');
    this.renderer=new WebGLRenderer({...opts,canvas,context});
    // These shaders already map linear lighting into display values. Pass
    // them through unchanged both on canvas and on the 8-bit mirror target.
    // Using one colour pipeline avoids recompiling all programs on the
    // first step into a cabin, bathroom or hall with a mirror.
    this.renderer.outputColorSpace=LinearSRGBColorSpace;
    // A mobile graphics driver can support WebGL 2 but reject a specific
    // program. Fall back to the rendered panoramas if that happens.
    this.renderer.debug.onShaderError=(gl,program,vertex,fragment)=>{
      console.warn('3D',gl.getProgramInfoLog(program)||gl.getShaderInfoLog(fragment)||gl.getShaderInfoLog(vertex));
      throw new Error('WebGL shader');
    };
    this.scene=new Scene();
    this.studio={value:0};
    this.clipHeight={value:300};
    this.section=new Section(this.scene);
    this.coverage=new Visibility();
    this.screen=new Frustum();
    this.vp=new Matrix4();
    this.reflected=new Visibility();
    this.doorLight=new DoorLight();
    this.materials=new Set();
    this.camera=new PerspectiveCamera(71,1,.059,250);
    this.camera.rotation.order='YXZ';
    this.ray=new Raycaster();
    this.control=control;
    this.canvas=canvas;
    canvas.style.cssText='display:block;width:100%;height:100%';
    canvas.setAttribute('aria-hidden','true');
    this.host=host;
    this.redraw=redraw;
    this.parts=new Map();
    this.cabinHeight={value:building.levels[0]};
    this.roomMaps={value:null};
    this.localMaps={value:0};
    this.pending=new Map();
    this.moving=new Map();
    this.doors={};
    this.queue=[];
    this.home='bds';
    const ram=navigator.deviceMemory||4;
    this.compact=conserve||ram<4||matchMedia('(pointer:coarse)').matches||context.getParameter(context.MAX_TEXTURE_SIZE)<4096;
    this.mirrors=new Mirrors(this.scene,this.compact);
    this.scale=1;
    this.motionScale=1;
    this.slowFrames=0;
    this.fastFrames=0;
    this.dpr=Math.min(Math.max(devicePixelRatio||1,ram>=4?1.5:1),conserve?1.20:ram<4?1.35:2);
    this.resize();
    const image=this.image=path=>readAsset(path,async source=>{
      const texture=await new TextureLoader().loadAsync(source);
      // Decode off the first draw path. Images are still uploaded only
      // after their wrapping and anisotropy have been configured.
      if(texture.image?.decode)await texture.image.decode();
      texture.minFilter=LinearMipMapLinearFilter;
      return texture;
    },()=>!this.dead);
    this.worldSky=this.atlas('day','-mobile').then(tex=>{
      if(this.dead){tex.dispose();return}
      tex.wrapS=RepeatWrapping;
      const dome=new Mesh(new SphereGeometry(1,44,22),
        new ShaderMaterial({uniforms:{sky:{value:tex},studio:this.studio}, vertexShader:skyVertex,fragmentShader:skyFragment,
          side:BackSide,depthWrite:false,toneMapped:false}));
      dome.frustumCulled=false;
      dome.renderOrder=10;
      this.scene.add(dome);
      this.sky=tex;
      return tex;
    });
    this.worldSky.catch(()=>{});
    this.exteriorMap=this.atlas('reflection').then(tex=>{
      if(this.dead){tex.dispose();return}
      tex.wrapS=RepeatWrapping;
      return this.reflection=tex;
    }).catch(()=>this.worldSky);
    this.detailReady=this.atlas('detail','-mobile').then(map=>{
      if(this.dead){map.dispose();return}
      map.anisotropy=Math.min(4,this.renderer.capabilities.getMaxAnisotropy());
      return this.detail=map;
    });
    this.detailReady.catch(()=>{});
    this.finishReady=image(url('finish.webp')).then(map=>{
      if(this.dead){map.dispose();return}
      map.anisotropy=Math.min(4,this.renderer.capabilities.getMaxAnisotropy());
      return this.finish=map;
    }).catch(()=>null);
    // Only the street view needs the additional outdoor maps. The shell
    // and site share the uniforms even when their loads finish out of order.
    this.daylight={
      streetMap:{value:null},sunMap:{value:null},rootMap:{value:null},bounceMap:{value:null},
      hasRoots:{value:0},hasStreet:{value:0},hasSun:{value:0},hasBounce:{value:0}
    };
    this.groundReady=this.atlas('ground','-mobile').then(tex=>{
      if(this.dead){tex.dispose();return}
      return this.ground=tex;
    }).catch(()=>null);
    canvas.addEventListener('webglcontextlost',event=>{
      event.preventDefault();
      if(!this.dead)contextLost();
    },{signal:this.control.signal});
    host.appendChild(canvas);
  }
  resize(){
    const w=this.width=Math.max(1,this.host.clientWidth);
    const h=this.height=Math.max(1,this.host.clientHeight);
    const ratio=this.scale*Math.min(this.dpr,Math.sqrt((this.compact?1720000:2950000)/(w*h)));
    // Keep an integral drawing buffer. A fractional pixel ratio rounds the
    // main viewport differently on resize and when a mirror restores it.
    // Even a single pixel causes a visible nudge while walking past a mirror.
    const rw=Math.max(1,Math.round(w*ratio)),rh=Math.max(1,Math.round(h*ratio));
    const canvas=this.renderer.domElement;
    if(canvas.width!==rw||canvas.height!==rh)this.renderer.setSize(rw,rh,false);
    this.camera.aspect=w/h;
    this.camera.updateProjectionMatrix();
  }
  // Lower the drawing resolution only when the GPU misses several frames.
  // Stop/inspect always returns to full quality; no geometry or lighting swaps.
  adapt(elapsed,busy){
    if(busy&&elapsed>0){
      if(elapsed>41){
        // A very slow driver needs help sooner, including on CPUs doing
        // software rendering. A single slow frame never lowers quality.
        this.slowFrames+=elapsed>98?2:1;
        this.fastFrames=0;
      }else if(elapsed<24){
        this.fastFrames++;
        this.slowFrames=Math.max(0,this.slowFrames-1);
      }
      if(this.slowFrames>=5){
        this.motionScale=Math.max(.56,this.motionScale-.15);
        this.slowFrames=0;
      }
      if(this.fastFrames>=85){
        this.motionScale=Math.min(1,this.motionScale+.15);
        this.fastFrames=0;
      }
    }else if(!busy){
      this.fastFrames=this.slowFrames=0;
    }
    const scale=busy?this.motionScale:1;
    if(scale!==this.scale){
      this.scale=scale;
      this.resize();
    }
  }
  tally(){
    const r=this.renderer.info;
    return {draws:r.render.calls,triangles:r.render.triangles,textures:r.memory.textures,
            meshes:r.memory.geometries,programs:r.programs.length};
  }
  async load(name){
    if(this.parts.has(name))return;
    if(this.pending.has(name))return this.pending.get(name);
    const task=this.import(name).finally(()=>this.pending.delete(name));
    this.pending.set(name,task);
    return task;
  }
  async atlas(name,suffix='-2k'){
    const image=this.image;
    if(this.compact){
      try{return await image(url(name+suffix+'.webp'))}
      catch(e){if(this.dead)throw e}
    }
    return image(url(name+'.webp'));
  }
  async outdoorMaps(){
    const load=async(name,map,flag,anisotropy)=>{
      const texture=await this.atlas(name,'-mobile').catch(()=>null);
      if(!texture)return; // Retain the original material on a failed transfer.
      if(this.dead){texture.dispose();return}
      texture.anisotropy=Math.min(anisotropy,this.renderer.capabilities.getMaxAnisotropy());
      map.value=texture;
      flag.value=1;
    };
    const {streetMap,sunMap,hasStreet,hasSun}=this.daylight;
    await Promise.all([
      load('street',streetMap,hasStreet,this.compact?3:6),
      load('sunlight',sunMap,hasSun,2),
      load('bounce',this.daylight.bounceMap,this.daylight.hasBounce,1),
      this.atlas('roots','-mobile').then(tex=>{
        if(this.dead)tex.dispose();
        else{
          this.daylight.rootMap.value=tex;
          this.daylight.hasRoots.value=1;
        }
      }).catch(()=>null),
      this.atlas('fronts','-mobile').then(tex=>{
        if(this.dead)tex.dispose();
        else this.shopMap=tex;
      }).catch(()=>null)
    ]);
  }
  async import(name){
    const image=this.image;
    const isHome=name==='bds'||name==='interior';
    const root=new Group();
    const source=download(name,this.control.signal);
    const trees=name==='site'?plant(source.then(s=>s.header.garden),root,
      {url,image,signal:this.control.signal,compact:this.compact}):null;
    const [file,map,sky,detail,environment,ground,probes,ridges,finish,prints,textiles,contacts,parking,fronts,plants,planters,blossomShade,petals]=await Promise.all([
      source,this.atlas(name),this.worldSky,this.detailReady,
      this.exteriorMap,this.groundReady,
      isHome?image(url('rooms-'+name+'.webp')).catch(()=>null):null,
      name==='site'?buffer(url('horizon.bin'),this.control.signal).catch(()=>null):null,
      this.finishReady,
      name==='interior'?image(url('prints.webp')).catch(()=>null):null,
      name==='interior'?source.then(file=>file.header.textiles?
        image(url('textiles.webp')).catch(()=>null):null):null,
      name==='interior'?buffer(url('footprints.bin'),this.control.signal,floorContacts).catch(()=>null):null,
      name==='site'?streetProps('parking',this.control.signal):null,
      name==='site'?streetProps('fronts',this.control.signal):null,
      name==='site'?streetProps('verges',this.control.signal):null,
      name==='interior'?streetProps('geranium',this.control.signal):null,
      name==='interior'?image(url('geranium.webp')).catch(()=>null):null,
      name==='interior'?image(url('petals.webp')).catch(()=>null):null,
      name==='site'?(this.sunReady??=this.outdoorMaps()):null,
      MeshoptDecoder.ready
    ]);
    if(this.dead){petals?.dispose();blossomShade?.dispose();map.dispose();probes?.dispose();prints?.dispose();textiles?.dispose();contacts?.dispose();return}
    if(blossomShade)this.blossomShade=blossomShade;
    if(petals)this.petals=petals;
    if(file.header.stems?.length){
      this.blossoms=blossoms(file.header.stems);
      root.add(this.blossoms);
    }
    if(ridges)try{root.add(horizon(ridges))}catch(e){console.warn('Релеф',e.message)}
    const levels=[];
    for(const level of isHome?[1,2,3]:[0]){
      const group=new Group();
      group.position.y=isHome?building.levels[level]-building.levels[2]:0;
      root.add(group);
      levels.push({level,group});
    }
    // A material can be shared across spatial batches in the same part.
    // Animated nodes keep independent button and lever uniforms.
    const shared=new Map();
    const surfaces=[];
    map.anisotropy=Math.min(6,this.renderer.capabilities.getMaxAnisotropy());
    let lastYield=performance.now();
    for(const block of file.header.groups){
      const geo=geometry(block,file);
      if(name==='interior')this.mirrors.add(geo,block);
      const side=block.glass||block.layer==='garden'||/LIVING|BED|LIGHT|KITCHEN|BATH/.test(block.layer)
        ?DoubleSide:FrontSide;
      const key=block.layer==='vehicle'?'vehicle':block.glass?'glazing':side;
      // Front- and double-sided batches use the very same shader. The
      // rasterizer handles culling and the shader orients the two-sided
      // normal. Keep one program instead of generating variants per side.
      const material=(!block.node&&shared.get(key))||new RawShaderMaterial({
        glslVersion:GLSL3,
        defines:block.glass?{GLAZING:1}:{},
        uniforms:{
          ...this.doorLight.uniforms,...this.daylight,
          planterMap:{value:blossomShade||detail},hasPlanters:{value:planters?.length&&blossomShade&&petals?1:0},
          roomMaps:this.roomMaps,localMaps:this.localMaps,cabinHeight:this.cabinHeight,
          printMap:{value:prints||detail},hasPrints:{value:prints?1:0},
          textileMap:{value:textiles||detail},hasTextiles:{value:textiles?1:0},
          finishMap:{value:finish||detail},hasFinish:{value:finish?1:0},
          groundLight:{value:contacts||ground||sky},hasGround:{value:contacts?2:name==='site'&&ground?1:0},
          environment:{value:environment},studio:this.studio,core:{value:name==='core'?1:0},
          clipHeight:this.clipHeight, lightmap:{value:map},sky:{value:sky},detail:{value:detail},isPressed:{value:0},leverAngle:{value:0},
          exterior:{value:name==='site'?1:name==='shell'?.7:0},
          toneMappingExposure:{value:name==='core'?1.28:name==='site'||name==='shell'?1.3:1.4},
        },
        toneMapped:false,vertexShader:surfaceVertex,fragmentShader:key==='vehicle'?vehicleFragment:surfaceFragment,
        side,transparent:block.glass,depthWrite:!block.glass,
      });
      if(!block.node)shared.set(key,material);
      // Window panes in the source already contain both visible sides.
      if(block.glass)material.forceSinglePass=true;
      if(name!=='site'){
        this.materials.add(material);
        if(this.cutaway)material.defines.CUTAWAY=1;
      }
      for(const {level,group} of levels){
        const object = new Mesh(geo,material);
        object.userData={...block,part:name,level};
        object.userData.bounds=geo.boundingBox.clone().translate(group.position);
        object.name=block.node||block.layer;
        // Submit walls before planting or distant facades. Let the depth
        // buffer reject fragments that the observer could not possibly see.
        if(!block.glass)object.renderOrder=name==='site'?6:block.node?1:0;
        group.add(object);
        surfaces.push(object);
        if(block.node){
          object.matrixAutoUpdate=false;
          const key=level+'_'+block.node;
          if(!this.moving.has(key))this.moving.set(key,[]);
          this.moving.get(key).push(object);
        }
      }
      if(performance.now()-lastYield>14){
        await new Promise(resolve=>requestAnimationFrame(resolve));
        if(this.dead){map.dispose();probes?.dispose();prints?.dispose();textiles?.dispose();contacts?.dispose();return}
        lastYield=performance.now();
      }
    }
    if(plants?.length)this.verges=verges(plants,root,this.daylight,ground);
    else if(name==='site')this.daylight.hasRoots.value=0;
    const start=root.children.length;
    if(fronts?.length&&this.shopMap)frontages(fronts,root,environment,this.daylight,this.shopMap);
    if(parking?.length&&shared.has('vehicle')){
      parkedCars(parking,root,environment,this.daylight);
      // Retain every original picking surface and its bounds.
      shared.get('vehicle').visible=false;
    }
    // The parked cars and shop details are outside the picking tree.
    // Test their fine bounds too when rendering from indoors or behind walls.
    if(name==='site')this.details=root.children.slice(start).map(mesh=>{
      mesh.updateMatrix();
      mesh.geometry.computeBoundingBox();
      mesh.userData.bounds=mesh.geometry.boundingBox.clone().applyMatrix4(mesh.matrix);
      return mesh;
    });
    if(planters?.length&&blossomShade&&petals)this.planters=balconyGarden(planters,root,this.daylight,petals);
    if(name==='interior')this.terrace=surfaces.some(o=>o.userData.layer==='terrace');
    this.parts.set(name,{root,surfaces,map,probes,prints,textiles,contacts});
    this.scene.add(root);
    root.visible=!isHome||name===this.home;
    if(trees){
      this.vegetation=await trees;
      if(this.dead)return;
    }
    this.sync(true);
    this.redraw();
  }
  // Schedule program creation before sending the texture atlases. Interleaving
  // a mobile GPU's first draw with uploads can synchronize the CPU and GPU
  // once per atlas. Yield between batches to keep the controls responsive.
  async prepare(state,progress){
    if(this.dead)return;
    this.pose(state);
    const materials=this.renderer.compile(this.scene,this.camera);
    const textures=new Set();
    for(const material of materials){
      for(const field of Object.values(material.uniforms||{})){
        const tex=field.value;
        if(tex?.isTexture&&!tex.isRenderTargetTexture&&(tex.image?.complete||tex.isDataTexture))textures.add(tex);
      }
    }
    let start=performance.now(),index=0;
    for(const tex of textures){
      if(this.dead)return;
      this.renderer.initTexture(tex);
      progress(++index/Math.max(1,textures.size));
      if(performance.now()-start>10){
        await new Promise(resolve=>requestAnimationFrame(resolve));
        start=performance.now();
      }
    }
  }
  setMode(furnished){
    this.home=furnished?'interior':'bds';
    const probes=this.parts.get(this.home)?.probes;
    this.roomMaps.value=probes||this.sky;
    this.localMaps.value=Number(Boolean(probes));
    for(const name of ['interior','bds']){
      const part=this.parts.get(name);
      if(part)part.root.visible=this.home===name;
    }
  }
  transform(level,node,matrix,angle) {
    for(const object of this.moving.get(level+'_'+node)||[]){
      object.matrix.copy(matrix);
      if(angle!==undefined&&level===0)object.material.uniforms.leverAngle.value=angle;
      object.userData.bounds.copy(object.geometry.boundingBox)
        .applyMatrix4(matrix).translate(object.parent.position);
      object.matrixWorldNeedsUpdate=true;
    }
  }
  show(node,on,active){
    for(const object of this.moving.get('0_'+node)||[]){
      object.visible=on;
      if(active!=null)object.material.uniforms.isPressed.value=Number(active);
    }
  }
  sync(force=false) {
    const current=this.state;
    this.doorLight.begin();
    const open=(code,spec,level=0)=>{
      const amount=current?.doors?.[code]||0;
      if(amount&&(!level||this.home==='interior'))this.doorLight.add(current,code,spec,amount,level);
      if(force||this.doors[code]!==amount){
        turnDoor(this,level,spec,amount);
        this.doors[code]=amount;
      }
    };
    open('entry',building.entry);
    for(const [no,door] of Object.entries(building.units))open('u'+no,door);
    for(const [code,door] of Object.entries(building.balconies))open(code,door);
    for(let f=1;f<=3;f++){
      for(const [code,door] of Object.entries(building.interior)){
        open('f'+f+'_'+code,door,f);
      }
    }
    this.doorLight.update(current||{});
    const z=current?.lift?.height??building.levels[0], dy=z-building.levels[0];
    const landing=current?.lift?.level??0, t=ease(current?.lift?.gap||0);
    const target=current?.lift?.target, display=current?.lift?.display??landing;
    const signature=[dy,t,landing,target,display].join('_');
    if(!force&&this.lastLift===signature)return;
    this.lastLift=signature;
    const m=move(0,0,dy);
    this.cabinHeight.value=z;
    this.transform(0,lift.node,m);
    for(const part of lift.cabin)this.transform(0,part.node,move(part.distance*t,0,dy));
    lift.landings.forEach((ls,i)=>ls.forEach(part=>
      this.transform(0,part.node,move(i===landing?part.distance*t:0,0,0))));
    const toUp=(building.levels[target]||0)>z;
    for(const [items,direction] of [[lift.displays,false],[lift.arrows,true]]){
      items.forEach((ls,i)=>ls.forEach((node,j)=>{
        if(i===4)this.transform(0,node,m);
        const visible=direction?target!=null&&j===(toUp?0:1):j===display;
        this.show(node,visible);
      }));
    }
    lift.buttons.forEach((node,i)=>{
      const active=target===i;
      this.transform(0,node,move(active?.003:0,0,dy));
      this.show(node,true,active);
    });
    lift.calls.forEach((node,i)=>this.show(node,true,target===i||landing===i&&t>.5));
  }
  pose(state){
    this.state=state;
    this.sync();
    const {x,y,z,yaw,pitch,zoom}=state;
    const cam=this.camera;
    const fov=2*Math.atan(state.model?state.lens:clamp(.955/Math.sqrt(cam.aspect),.55,1.19)/(zoom||1))/radians;
    this.studio.value=Number(!!state.model);
    this.clipHeight.value=state.model?state.cut:300;
    this.section.set(state);
    const cutaway=!!state.model&&state.cut<30;
    if(this.cutaway!==cutaway){
      if(this.cutaway!==undefined||cutaway)for(const mat of this.materials){
        if(cutaway)mat.defines.CUTAWAY=1;
        else delete mat.defines.CUTAWAY;
        mat.needsUpdate=true;
      }
      this.cutaway=cutaway;
    }
    // Keep fine joints in the cladding at distinct depths when viewed
    // from across the street or from the distant model camera.
    // A very wide phone in landscape can have a near plane several times
    // wider than its depth. Keep even its farthest corner inside the body
    // clearance, so a turn beside a jamb cannot reveal the next room.
    const tangent=Math.tan(fov*radians*.5);
    const reach=Math.sqrt(1+(1+cam.aspect*cam.aspect)*tangent*tangent);
    const near=state.model?.21:Math.min(.059,(z>3.45&&x>0&&x<14.2?.094:.112)/reach);
    if(cam.fov!==fov||cam.near!==near){cam.fov=fov;cam.near=near;cam.updateProjectionMatrix()}
    cam.position.set(x+(state.offsetX||0),z,-y-(state.offsetY||0));
    cam.rotation.set(pitch*radians,-yaw*radians,0,'YXZ');
    cam.updateMatrixWorld();
    this.mirrors.select(cam,state,this.home==='interior');
    this.visibility(state);
    this.scene.updateMatrixWorld();
  }
  visibility(state){
    const {x,y,z,model,cut,lift,doors}=state;
    const closedCabin=!model&&x>9.44&&x<10.81&&y>8.2&&y<9.82&&lift?.gap<.003;
    // From a recessed balcony the next facade can be seen above or below
    // this storey, including the contents behind the neighbour's window.
    const terrace=z>3.5&&(y<(x<4.1?-.46:x<7.75?-1.57:.04)||
      x>8.23&&x<11.15&&y>10.21);
    const street=!model&&(x<0||x>14.2||y<-1.65||y>11.8||terrace);
    const shaftWing=!model&&x>=9.5&&y>=6.35&&x<13.9&&y<11.64;
    const atFloor=z<3.6?0:z<6.5?1:z<9.4?2:3;
    const enclosedHall=shaftWing&&!doors?.['u'+(atFloor*2-1)]&&!doors?.['u'+atFloor*2];
    const site=this.parts.get('site'),shell=this.parts.get('shell');
    const inside=!model&&!street&&!closedCabin&&x>=.02&&x<14.18&&y>=.02&&y<11.76;
    const cull=inside&&!(x>=11.28&&y>7.90);
    const mirror=cull&&this.mirrors.mesh.visible;
    if(cull)this.coverage.update(state,atFloor,this.camera,null,this.home==='interior');
    if(mirror)this.reflected.update(state,atFloor,this.camera,this.mirrors,this.home==='interior');
    const seen=box=>this.coverage.visible(box)||(mirror&&this.reflected.visible(box));
    // The usual bounding spheres include substantial empty space for the
    // long wings and tree trunks. Also test their actual world-aligned extents.
    const screen=this.screen.setFromProjectionMatrix(this.vp.multiplyMatrices(
      this.camera.projectionMatrix,this.camera.matrixWorldInverse));
    const reflected=box=>mirror&&this.mirrors.cone.intersectsBox(box);
    const fits=box=>screen.intersectsBox(box)||reflected(box);
    const reaches=box=>reflected(box)||(screen.intersectsBox(box)&&(model||!behindSlab(state,box,building.levels)));
    const landscape=box=>reaches(box)&&(!cull||seen(box))&&(!street||!behindFacade(state,box));
    const visiblePart=box=>reaches(box)&&(!cull||seen(box));
    let aperture=null,base=0;
    const furnishings=box=>reaches(box)&&this.coverage.visible(box)&&
        (!aperture||throughWindow(state,box,base,aperture));
    if(site){
      site.root.visible=!model&&!closedCabin&&(!cull||this.coverage.open||mirror&&this.reflected.open);
      if(site.root.visible){
        for(const mesh of site.surfaces){
          mesh.visible=landscape(mesh.geometry.boundingBox);
          if(mesh.visible)trimStatic(mesh,landscape);
        }
        for(const prop of this.details||[])prop.visible=landscape(prop.userData.bounds);
        for(const bed of this.verges||[])bed.visible=landscape(bed.boundingBox);
        for(const bed of this.blossoms?.children||[])bed.visible=landscape(bed.boundingBox);
        for(const tree of this.vegetation?.children||[]){
          const bounds=tree.userData.bounds;
          tree.visible=!bounds||landscape(bounds);
          if(tree.visible)tree.userData.branchLevel?.(x,y,state.zoom||1);
        }
      }
    }
    if(shell){
      shell.root.visible=!closedCabin;
      const dressed=this.home==='interior'&&this.terrace;
      for(const obj of shell.surfaces){
        const {bounds,layer,node}=obj.userData;
        obj.visible=(!dressed||layer!=='bareTiles')&&visiblePart(bounds);
        if(obj.visible&&!node)trimStatic(obj,model?null:visiblePart);
      }
    }
    const active=this.parts.get(this.home);
    if(active){
      active.root.visible=!closedCabin;
      if(this.home==='interior')for(const prop of this.planters||[]){
        prop.visible=!model&&landscape(prop.userData.bounds);
      }
      // The three layouts have the same outer walls. Traverse their actual
      // openings from the street too, retaining furniture visible through
      // bedroom windows, the corner bays and the recessed balconies.
      if(street)this.coverage.update(state,atFloor||1,this.camera);
      for(const obj of active.surfaces){
        const {level,layer,node}=obj.userData;
        let visible=true;
        aperture=null;
        if(model&&building.levels[level]-.018>cut)visible=false;
        if(layer!=='layout'&&layer!=='terrace'&&!node){
          if(model)visible=visible&&state.level===level;
          else if(street){
            visible=this.coverage.visible(obj.geometry.boundingBox);
            if(visible&&z<3.35&&!/BALCONY|TERRACE|LOGGIA/.test(layer)){
              base=building.levels[level];
              aperture=openingsFor(layer,level,doors);
              visible=throughWindow(state,obj.userData.bounds,base,aperture);
            }
          }
          else visible=level===atFloor&&!enclosedHall&&
            (!cull||seen(obj.geometry.boundingBox));
        }else if(!node&&!model&&layer==='layout'&&(cull||street)&&this.home==='interior'){
          // Objects grouped on the terrace or loggia sit wholly outside
          // the walls of the apartment. A wall can hide the whole group.
          const box=obj.geometry.boundingBox;
          if(box.max.z< -10.30||box.min.z>.46)visible=street?this.coverage.visible(box):seen(box);
        }else if(node&&!model&&!street){
          // Interior door panels on other levels are hidden behind slabs.
          visible=level===atFloor;
        }
        obj.visible=visible&&(node?fits(obj.userData.bounds):reaches(obj.userData.bounds));
        if(obj.visible&&!node){
          const room=street&&layer!=='layout'&&layer!=='terrace';
          trimStatic(obj,model?null:room?furnishings:visiblePart);
        }
      }
    }
    const core=this.parts.get('core');
    if(core)for(const obj of core.surfaces){
      const {layer,node}=obj.userData;
      // Preserve dynamically selected display digits and indicators.
      if(node){
        if(!/display|up$|down$/i.test(node)){
          obj.visible=(!closedCabin||node.startsWith('CORE_CABIN'))&&reaches(obj.userData.bounds);
        }
        continue;
      }
      obj.visible=visiblePart(obj.userData.bounds)&&(closedCabin?layer==='CORE_CABIN':
        street&&x<0?layer==='structure'||layer==='CORE_G':true);
      if(obj.visible)trimStatic(obj,model?null:visiblePart);
    }
  }
  project(x,y,z){
    const p=new Vector3(x,z,-y).project(this.camera);
    if(p.z>1||p.z< -1)return null;
    return [(1+p.x)*.5*this.width,(1-p.y)*.5*this.height,p.z];
  }
  raycast(u,v,mode='solid'){
    cameraRay.set(2*u/this.width-1,1-2*v/this.height);
    this.ray.setFromCamera(cameraRay,this.camera);
    this.ray.far=this.state.model?this.camera.far:58;
    const results=[];
    for(const part of this.parts.values()){
      if(!part.root.visible)continue;
      for(const obj of part.surfaces){
        if(!obj.visible||obj.userData.glass&&mode==='solid'&&!obj.userData.node)continue;
        castSurface(obj,this.ray,results);
      }
    }
    results.sort((a,b)=>a.distance-b.distance);
    const hits=this.state.model?results.filter(h=>h.point.y<=this.clipHeight.value):results;
    const dir=this.ray.ray.direction;
    return {
      vector:[dir.x,-dir.z,dir.y],
      hits:hits.slice(0,14).map(({object,point,distance,face})=>{
        const norm=face.normal.clone().transformDirection(object.matrixWorld);
        return {...object.userData,p:[point.x,-point.z,point.y],norm:[norm.x,-norm.z,norm.y],distance};
      }),
    };
  }
  draw(state){
    this.pose(state);
    this.renderer.render(this.scene,this.camera);
  }
  dispose(){
    if(this.dead)return;
    this.dead=true;
    this.control.abort();
    const released=new Set();
    function release(value){
      if(value&&!released.has(value)){released.add(value);value.dispose()}
    }
    this.scene.traverse(o=>{
      for(const tex of o.userData?.maps||[])release(tex);
      release(o.geometry);
      release(o.material?.map);
      release(o.material);
      if(o.isInstancedMesh)o.dispose();
    });
    for(const p of this.parts.values()){p.map.dispose();p.probes?.dispose();p.prints?.dispose();p.textiles?.dispose();p.contacts?.dispose()}
    this.detail?.dispose();
    this.finish?.dispose();
    this.mirrors.dispose();
    this.reflection?.dispose();
    this.ground?.dispose();
    this.daylight.streetMap.value?.dispose();
    this.daylight.sunMap.value?.dispose();
    this.daylight.rootMap.value?.dispose();
    this.daylight.bounceMap.value?.dispose();
    this.shopMap?.dispose();
    this.blossomShade?.dispose();
    this.petals?.dispose();
    this.sky?.dispose();
    this.renderer.dispose();
    if(!this.renderer.getContext().isContextLost())this.renderer.forceContextLoss();
    this.canvas.remove();
  }
}
