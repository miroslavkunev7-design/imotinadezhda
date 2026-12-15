// Optional high resolution viewpoints. The continuous walk remains the
// default. This renderer also runs in a 2D canvas when WebGL is unavailable.
import {createLens,camera,project,clamp} from './lens';
import {views,hallFloor,toUnit,linkTitle,linksFor,panoramaId} from './scenes';
import {asset,readAsset} from './assets.js';

export class Still {
  constructor(host,restore,forceCanvas=false){
    this.host=host;
    this.lens=createLens(host,restore,forceCanvas);
    this.resize();
    this.stamp=0;
  }
  resize(){
    this.width=Math.max(1,this.host.clientWidth);
    this.height=Math.max(1,this.host.clientHeight);
    const canvas=this.lens.canvas;
    const maximum=this.lens.accelerated?2_600_000:640_000;
    const dpr=Math.min(devicePixelRatio||1,Math.sqrt(maximum/(this.width*this.height)));
    canvas.width=Math.round(this.width*dpr);
    canvas.height=Math.round(this.height*dpr);
  }
  async load(id,unit,furnished){
    const view=views[id], stamp=++this.stamp;
    const name=asset((view.group&&furnished?'pano-furnished':'pano')+'/'+panoramaId(id,unit)+'.webp');
    let image=this.frame?.image;
    if(this.frame?.name!==name){
      image=await readAsset(name,src=>new Promise((ok,fail)=>{
        const loaded=new Image();
        loaded.decoding='async';
        loaded.onload=()=>ok(loaded);
        loaded.onerror=fail;
        loaded.src=src;
      }),()=>stamp===this.stamp);
      if(stamp!==this.stamp)return false;
      if(image.width>this.lens.max){
        const copy=document.createElement('canvas');
        copy.width=this.lens.max;copy.height=copy.width/2;
        copy.getContext('2d').drawImage(image,0,0,copy.width,copy.height);
        image=copy;
      }
    }
    this.frame={image,name};
    this.lens.keep([this.frame]);
    this.scene=view;
    this.unit=view.group?toUnit(Math.ceil(unit/2),view.group):unit;
    return true;
  }
  pins(){
    const scene=this.scene;
    return linksFor(scene,this.unit).map(link=>{
      const next=views[link.to];
      const unit=next?.group&&!scene.group?toUnit(hallFloor(scene.id),next.group):this.unit;
      return {label:linkTitle(scene,link,this.unit),at:[link.yaw,link.pitch],
          action:link.to==='lift'?['levels']:['scene',link.to,unit],
          style:'text',icon:link.to==='lift'?'lift':link.via?'door':'walk'};
    });
  }
  draw(state){
    if(!this.frame)return;
    const basis=camera(this.width,this.height,state);
    this.basis=basis;
    this.lens.paint(this.frame,basis);
  }
  project(yaw,pitch){return this.basis?project(this.basis,yaw,pitch):null}
  dispose(){
    this.stamp++;
    this.frame=null;
    this.lens.canvas.remove();
    this.lens.dispose();
  }
}
