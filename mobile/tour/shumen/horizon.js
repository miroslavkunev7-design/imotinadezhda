// Real azimuths and slopes of the skyline around Shumen. Only depth is
// compressed beyond the local model, preserving angular height and parallax.
import {BufferAttribute,BufferGeometry,DoubleSide,Mesh,ShaderMaterial} from 'three';

const vertexShader=`
attribute vec4 profile;
varying vec4 field;
varying vec3 world;
void main(){
  field=profile;
  world=position;
  vec3 ray=position-cameraPosition;
  float range=length(ray);
  float z=clamp(224.+3.4*log2(range/225.),223.,248.);
  gl_Position=projectionMatrix*vec4(mat3(viewMatrix)*ray*(z/range),1.);
}`;

const fragmentShader=`
varying vec4 field;
varying vec3 world;
void main(){
  float range=length(world-cameraPosition);
  vec3 haze=vec3(.785,.825,.858);
  vec3 col;
  if(field.z<0.){
    float slope=field.y;
    float az=atan(world.x,-world.z);
    float wood=.52+.19*sin(az*121.+world.y*.006)
      +.15*cos(az*93.+world.y*.195)+.12*sin(az*234.+world.y*.111);
    vec3 hill=mix(vec3(.215,.297,.249),vec3(.307,.386,.283),wood);
    hill*=.79+.33*smoothstep(-.2,.65,slope);
    float air=clamp(.24+.065*log2(range/160.),.26,.78);
    col=mix(hill,haze,air);
  }else{
    vec2 grid=vec2(field.x/3.3,field.y/3.02);
    vec2 size=fwidth(grid);
    vec2 p=abs(fract(grid)-.5);
    float glass=1.-smoothstep(.20,.33,max(p.x,p.y));
    glass=mix(glass,.34,smoothstep(.22,.82,max(size.x,size.y)));
    float base=.675+.17*field.z;
    vec3 render=vec3(.98,.939,.917)*base;
    vec3 pane=vec3(.20,.279,.325);
    col=mix(render,pane,glass*.85);
    col*=.67+.33*smoothstep(-1.,8.,field.y);
    col=mix(col,haze,clamp(.54+.255*range/1120.,.54,.84));
  }
  gl_FragColor=vec4(col,1.);
}`;

export function horizon(buffer){
  const values=new Int16Array(buffer);
  let cursor=0;
  const count=values[cursor++],belts=values[cursor++];
  if(count!==1024||belts!==5)throw new Error('Непознат профил на релефа');
  const positions=[],detail=[],indices=[];
  function column(x,y,z,base,u,sun){
    positions.push(x+7.1,z,-y-4.85,x+7.1,base,-y-4.85);
    detail.push(u,z-base,sun,1,u,0,sun,0);
  }
  function strip(i,j){
    indices.push(i,i+1,j,j,i+1,j+1);
  }
  for(let n=0;n<belts;n++){
    const start=positions.length/3,first=cursor;
    for(let i=0;i<count;i++){
      const radius=values[cursor++],z=values[cursor++]*.1;
      const theta=i*2*Math.PI/count;
      const left=values[first+((i+count-1)%count)*2+1]*.1;
      const right=values[first+((i+1)%count)*2+1]*.1;
      const slope=Math.atan2(right-left,4*Math.PI*radius/count)*Math.cos(theta+.9);
      column(radius*Math.sin(theta),radius*Math.cos(theta),z,z-radius*.18,theta,-1);
      const k=detail.length;
      detail[k-7]=detail[k-3]=slope;
      strip(start+i*2,start+((i+1)%count)*2);
    }
  }
  while(cursor<values.length){
    const len=values[cursor++],base=values[cursor++]*.1,levels=values[cursor++];
    if(len<3||len*2>values.length-cursor)throw new Error('Непълен контур');
    const top=base+levels*3.02+.26;
    for(let i=0;i<len;i++){
      const a=cursor+2*i,b=cursor+2*((i+1)%len);
      const x=values[a]*.1,y=values[a+1]*.1,xx=values[b]*.1,yy=values[b+1]*.1;
      const w=Math.hypot(xx-x,yy-y);
      if(w<.15)continue;
      let nx=(yy-y)/w,ny=(x-xx)/w;
      if(nx*x+ny*y>0){nx=-nx;ny=-ny}
      const lighting=Math.max(0,-nx*.585-ny*.65);
      const j=positions.length/3;
      column(x,y,top,base,0,lighting);
      column(xx,yy,top,base,w,lighting);
      strip(j,j+2);
    }
    cursor+=2*len;
  }
  const geo=new BufferGeometry();
  geo.setAttribute('position',new BufferAttribute(new Float32Array(positions),3));
  geo.setAttribute('profile',new BufferAttribute(new Float32Array(detail),4));
  geo.setIndex(indices);
  const object=new Mesh(geo,new ShaderMaterial({vertexShader,fragmentShader,side:DoubleSide,toneMapped:false}));
  object.frustumCulled=false;
  object.renderOrder=9;
  return object;
}
