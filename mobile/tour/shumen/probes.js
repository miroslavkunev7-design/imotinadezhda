// Coarse, local, box-projected reflection probes from the *same* apartment.
// The runtime does not need to fetch full panoramas for the continuous walk.
import names from './probe-layout.json';
import {nodes} from './coordinates.json';
import {rooms} from './paths';

const gl=n=>Number(n).toFixed(4);
const v=(...args)=>'vec'+args.length+'('+args.map(gl).join(',')+')';
function room(id){
  const key=id.replace('_kitchen','_living').replace('a4_hall','a4_entry');
  const bounds=rooms[key]||[[9.38,14.01,6.20,8.10]];
  const [x0,x1,y0,y1]=[0,1,2,3].map(i=>Math[i%2?'max':'min'](...bounds.map(b=>b[i])));
  return `cell=${gl(names.indexOf(id))};eye=${v(...nodes[id].slice(0,2))};low=${v(x0,y0)};high=${v(x1,y1)};`;
}
export const localLight=/* glsl */`
uniform sampler2D roomMaps;
uniform float localMaps;
vec3 roomLight(vec3 reflected,float blur){
  float level=slab(pos.y);
  vec3 p=vec3(pos.x,-pos.z,pos.y-level);
  vec3 d=vec3(reflected.x,-reflected.z,reflected.y);
  float cell;
  vec2 low,high,eye;
  if(level<1. || (p.x>9.30&&p.y>6.17)){
    ${room('lobby_mid')}
    if(level>1.){
      ${room('f1_hall')}
      cell=level>9.?3.:level>6.?2.:1.;
    }else if(p.y>8.){
      ${room('stair_g')}high.y=11.6;low.x=11.32;
    }else if(p.x>12.5){${room('lobby_entry')}}
  }else if(p.y>=6.19){
    if(p.y>7.84&&p.x>8.24){${room('a3_util')}}
    else if(p.y>7.84&&p.x>4.29){${room('a3_bed4')}}
    else if(p.y>8.29||(p.y>7.84&&p.x>2.59)){${room('a3_bed5')}}
    else if(p.x<2.59){${room('a3_bath')}}
    else{${room('a3_entry')}}
  }else if(p.x<3.86){
    if(p.y>3.32){${room('a3_kitchen')}}
    else{${room('a3_living')}}
  }else if(p.x>11.90&&p.y>4.16){${room('a4_bath')}}
  else if(p.x<6.24&&p.y>5.09){${room('a4_utility')}}
  else if(p.y>4.49&&p.x>6.20){${room('a4_hall')}}
  else if(p.x>10.69){${room('a4_bed2')}}
  else if(p.x>7.46){${room('a4_bed1')}}
  else if(p.y>2.18){${room('a4_kitchen')}}
  else{${room('a4_living')}}
  vec3 lo=vec3(low,0.),hi=vec3(high,2.685);
  p=clamp(p,lo+.018,hi-.018);
  vec3 plane=mix(lo,hi,step(vec3(.0),d));
  vec3 t=abs(plane-p)/max(abs(d),vec3(.0001));
  float span=min(min(t.x,t.y),t.z);
  vec3 from=normalize(p+d*span-vec3(eye,1.60));
  vec2 uv=vec2(atan(from.x,from.y)*.15915494,asin(clamp(from.z,-1.,1.))*.31830989)+.5;
  float lod=clamp(blur,.0,4.);
  vec2 margin=vec2(1./256.,1./128.)*exp2(ceil(lod)-.91);
  vec2 corner=vec2(mod(cell,4.),7.-floor(cell*.25));
  return textureLod(roomMaps,(corner+clamp(uv,margin,1.-margin))*vec2(.25,.125),lod).rgb;
}
`;
