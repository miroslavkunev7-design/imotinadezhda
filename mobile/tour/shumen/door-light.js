import {clamp,ease,radians} from './lens';
import building from './building.json';

// Cycles supplies the indirect light with the doors shut. Trace the moving
// contact edge over that floor and let light pass through the opening. The
// pivot and eased rotation are shared with the actual hinged geometry.
export const leafPhase=t=>ease(clamp((t-.12)/.88,0,1));
// The shadow and the mirror sight test follow the same swept edge as the
// hinged model, including the part of a handle press before it starts moving.
export function leafVector(code,spec,progress){
  const px=spec.pivot[0],py=spec.pivot[1],x=spec.center[0],y=spec.center[1];
  const angle=spec.degrees*radians*leafPhase(progress);
  const length=spec.width-(code.startsWith('a')?.14:0);
  const alongX=Math.abs(px-x)>Math.abs(py-y);
  const base=alongX?(px<x?0:Math.PI):Math.sign(y-py)*Math.PI*.5;
  return [length*Math.cos(base+angle),length*Math.sin(base+angle)];
}
const limit=6;
export class DoorLight {
  constructor(){
    this.list=[];
    this.count={value:0};
    this.edges={value:new Float32Array(8*limit)};
    this.car={value:new Float32Array(2)};
    this.uniforms={edgeCount:this.count,doorEdges:this.edges,liftLight:this.car};
  }
  begin(){
    this.list.length=0;
  }
  add(state,code,spec,progress,level){
    if(progress<=.12||state.model)return;
    const floor=level?building.levels[level]:spec.pivot[2];
    const px=spec.pivot[0],py=spec.pivot[1],x=spec.center[0],y=spec.center[1];
    const distance=Math.hypot(x-state.x,y-state.y,floor-state.z+1.6);
    if(distance>6.5||Math.abs(state.z-floor-1.6)>2.0)return;
    const angle=spec.degrees*radians*leafPhase(progress);
    const [dx,dy]=leafVector(code,spec,progress);
    const strength=Math.abs(Math.sin(angle))*(1-ease(clamp((distance-4.25)/2.25,0,1)));
    this.list.push({distance,values:[px,py,dx,dy,x,y,floor,strength]});
  }
  update(state){
    this.list.sort((a,b)=>a.distance-b.distance);
    this.count.value=Math.min(this.list.length,limit);
    for(let i=0;i<this.count.value;i++)this.edges.value.set(this.list[i].values,8*i);
    this.car.value[0]=state.lift?.height??-10;
    this.car.value[1]=state.model?0:ease(state.lift?.gap||0);
  }
}

export const doorIllumination=/* glsl */`
uniform int edgeCount;
uniform vec4 doorEdges[${2*limit}];
uniform vec2 liftLight;
vec3 portalLight(vec3 rgb,vec3 p,vec3 normal,float dist){
  if(normal.y<.72||dist>=9.)return rgb;
  vec2 ground=vec2(p.x,-p.z);
  float occlusion=0.,light=0.;
  for(int i=0;i<${limit};++i){
    if(i>=edgeCount)break;
    vec4 wall=doorEdges[2*i+1];
    vec2 d=ground-wall.xy;
    if(abs(p.y-wall.z)>.074||dot(d,d)>2.25)continue;
    vec4 leaf=doorEdges[2*i];
    vec2 foot=ground-leaf.xy;
    float t=clamp(dot(foot,leaf.zw)/dot(leaf.zw,leaf.zw),0.,1.);
    float edge=length(foot-t*leaf.zw);
    occlusion+=wall.w*(.204*exp(-23.*edge)+.092*exp(-6.*edge));
    float across=abs(leaf.x-wall.x)>abs(leaf.y-wall.y)?abs(d.x):abs(d.y);
    light+=wall.w*(1.-smoothstep(.31,.59,across))*exp(-2.39*dot(d,d));
  }
  if(liftLight.y>0.&&abs(p.y-liftLight.x)<.058){
    vec2 d=ground-vec2(10.12,8.05);
    light+=liftLight.y*(1.-smoothstep(.34,.62,abs(d.x)))*exp(-2.68*dot(d,d));
  }
  float near=1.-smoothstep(6.,9.,dist);
  return rgb*(1.-near*min(.32,occlusion))+near*min(1.,light)*vec3(.103,.087,.067)*(1.-rgb);
}
`;
