import {clamp,radians,delta} from './lens';
import Lots from './lot-plan';
import {levels} from './building.json';
import {z as cutZ} from './sections.json';

// Camera and section only. The visitor's position, doors and lift are kept
// while viewing the model and are restored on returning to the walk.
export class ModelView {
  constructor({yaw=35,pitch=-22,zoom=1,level=null,selectedLot=1,selectedZone=0}={}){
    this.level=null;
    this.selectedLot=selectedLot;
    this.selectedZone=selectedZone;
    this.zoom=clamp(zoom,.68,2.25);
    this.yaw=yaw;
    this.pitch=pitch;
    this.select(level,true);
    this.pitch=this.target=clamp(pitch,level===null?-88:-89,-8);
    this.distanceScale=this.zoom;
  }
  select(level,immediate=false){
    this.level=Number.isInteger(level)&&level>=0&&level<=3?level:null;
    this.target=this.level===null?-22:-67;
    this.heightGoal=this.level===null?5.84:levels[this.level]+.59;
    this.cutGoal=this.level===null?14.1:levels[this.level]+cutZ;
    if(immediate){
      this.pitch=this.target;
      this.height=this.heightGoal;
      this.cut=this.cutGoal;
    }
  }
  look(dx,dy){
    this.yaw=delta(0,this.yaw+dx);
    this.pitch=this.target=clamp(this.pitch+dy,-89,-8);
  }
  advance(dt,instant){
    const t=instant?1:1-Math.exp(-dt*12);
    let more=false;
    for(const [key,target] of [['height',this.heightGoal],['cut',this.cutGoal],['pitch',this.target],['zoom',this.distanceScale]]){
      const error=target-this[key];
      if(Math.abs(error)<.002)this[key]=target;
      else{this[key]+=error*t;more=true}
    }
    return more;
  }
  // Fit the footprint at any heading between the controls. Use the support
  // of the same cylinder through a full rotation so that turning the model
  // never changes the zoom. A shift along camera-up protects small screens
  // where the row of floor controls occupies the top of the canvas.
  pose(state,aspect,frame){
    const yaw=this.yaw*radians,phi=this.pitch*radians;
    const sin=Math.sin(phi),cos=Math.cos(phi);
    const lens=clamp(.42/Math.pow(aspect,.6),.24,.96);
    const {top=.12,bottom=.87,side=.04}=frame||{};
    const ty=lens*(1-2*top),by=lens*(2*bottom-1);
    const tx=lens*aspect*(1-2*side),radius=10.05;
    const low=-.30-this.height,high=Math.min(13.08,this.cut)-this.height;
    const a=radius*Math.abs(sin+ty*cos)+high*(cos-ty*sin);
    const b=radius*Math.abs(sin-by*cos)+Math.max(-low*(cos+by*sin),-high*(cos+by*sin));
    const range=Math.max((a+b)/(ty+by),radius*Math.hypot(cos,1/tx)-high*sin);
    const shift=(a-b+(by-ty)*range)*.5;
    const r=range/Math.pow(this.zoom,.77);
    const along=r*cos+shift*sin;
    return {...state,offsetX:0,offsetY:0,
      x:7.10-along*Math.sin(yaw),y:4.85-along*Math.cos(yaw),
      z:this.height-r*sin+shift*cos,yaw:this.yaw,pitch:this.pitch,zoom:this.zoom,
      model:true,lens,cut:this.cut,level:this.level,selectedLot:this.selectedLot,selectedZone:this.selectedZone};
  }
}


// Try nearby points in each unit when a foreshortened plan would put the
// numbers on top of one another. Never push a marker across a party wall.
const shifts=[[0,0]];
for(const [x,y] of [[0,.45],[.43,0],[.46,.52],[0,.9],[.75,0],[.7,.97],[0,1.38],[.76,1.48]])
  for(const dx of x?[x,-x]:[0])for(const dy of y?[y,-y]:[0])shifts.push([dx,dy]);

export function planLabels(pins,project,frame,w,h,level){
  const out=new Map(),placed=[];
  for(const pin of pins){
    const cap=pin.style==='apartment'?11:pin.caption==='Магазин'?18:0;
    const [a,b,z]=pin.at;
    for(const [dx,dy] of shifts){
      if(Lots.sideAt(a+dx,b+dy,level)!==pin.action[1])continue;
      const p=project(a+dx,b+dy,z);
      if(!p)continue;
      const [x,y]=p;
      if(x<frame.side*w+cap+10||x>(1-frame.side)*w-cap-10||
         y<frame.top*h+9||y>frame.bottom*h-9)continue;
      // The labels are 32 px-high capsules. Test their rounded ends rather
      // than rejecting diagonal neighbours in the corners of a rectangle.
      if(placed.some(([u,v,r])=>Math.hypot(Math.max(0,Math.abs(u-x)-cap-r),v-y)<34))continue;
      placed.push([x,y,cap]);
      out.set(pin,p);
      break;
    }
  }
  // Keep every number stationary when the selection changes. Only give
  // the selected one priority at an angle too shallow to show all labels.
  const active=pins.find(p=>p.active);
  if(active&&pins[0]!==active&&!out.has(active))
    return planLabels([active,...pins.filter(p=>p!==active)],project,frame,w,h,level);
  return out;
}
