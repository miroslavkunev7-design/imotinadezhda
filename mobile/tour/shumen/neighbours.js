// Separate the street windows from the angular neighbourhood panorama.
// Project a ray through the recess into its own local room, then combine
// with reflections from the real scene as the observer moves.
import {Mesh,DoubleSide,RawShaderMaterial,GLSL3} from 'three';
import {streetLight} from './street-light';
import {propVertex} from './street-props';
const fragment=/* glsl */`
precision highp float;
precision highp int;
uniform sampler2D environment;
uniform sampler2D interiors;
uniform sampler2D sunMap;
uniform float hasSun;
uniform vec3 cameraPosition;
flat in float kind;
in vec3 N;
in vec2 st;
in vec3 pos;
out vec4 displayColor;
${streetLight}

vec2 spherical(vec3 d){
  return vec2(.5+atan(d.x,-d.z)*.15915494,.5+asin(clamp(d.y,-1.,1.))*.31830989);
}
vec3 room(float id,vec3 d,float angle,float lod){
  vec2 uv=spherical(normalize(d));
  uv.x=fract(uv.x+angle);
  vec2 m=(vec2(mod(id,2.),floor(id*.5))+clamp(uv,.012,.988))*vec2(.5,.25);
  return textureLod(interiors,m,lod).rgb;
}
float line(float d,float w,float pixel){
  float aa=max(.0004,pixel*.57);
  return min(1.,w/aa)*(1.-smoothstep(max(.0,w-aa),w+aa,abs(d)));
}
float rand(float n){
  return fract((n*.753843+1.837)*fract(n*.31239));
}
vec3 displayRoom(float seed,vec2 tangent,vec3 n,float lod,bool cafe){
  vec2 p=vec2(dot(pos,vec3(n.z,0.,-n.x)),pos.y);
  vec2 through=vec2((st.x-.5)*1.93,pos.y-2.28)-tangent*1.71;
  float index=cafe?6.:7.;
  float turn=cafe?.351:.372;
  turn+=.081*(rand(seed+1.7)-.5);
  vec3 ray=vec3(through,-1.51);
  vec3 shop=room(index,ray,turn,max(.025,lod-.317));
  shop=pow(shop,vec3(1.47))*vec3(.883,.82,.77);
  if(!cafe){
    // Seen through the open aisle between the shelves and the windows.
    // Products sit behind a second plane so that shelf edges pass in
    // front of them when looking along the frontage.
    vec2 aisle=p-tangent*.655;
    float shelf=abs(fract(aisle.y/.391)-.5);
    float breakAt=smoothstep(.03,.092,abs(fract(aisle.x*.44)-.5));
    float low=1.-smoothstep(2.51,2.54,aisle.y);
    float ridge=(1.-smoothstep(.0,.099,shelf))*breakAt*low;
    shop*=1.-.52*ridge;
    shop+=vec3(.35,.239,.088)*ridge;
    vec2 light=p-tangent*1.18;
    float led=exp(-189.*abs(light.y-2.82));
    shop+=vec3(1.,.959,.86)*led;
  }
  return shop;
}
void main(){
  vec3 ray=cameraPosition-pos;
  float dist=length(ray);
  vec3 v=ray/max(.001,dist);
  vec3 n=normalize(N);
  if(dot(n,v)<0.)n=-n;
  float nv=max(.075,dot(n,v));
  vec3 r=reflect(-v,n);
  float glare=pow(1.-nv,3.);
  vec3 sun=normalize(vec3(-.585,.486,.650));
  vec2 ground=vec2(pos.x,-pos.z)+vec2(.585,.65)*pos.y/.486;
  vec2 treeUV=(ground+vec2(25.,28.))/64.;
  float mask=1.-smoothstep(.412,.498,max(abs(treeUV.x-.5),abs(treeUV.y-.5)));
  float canopy=texture(sunMap,treeUV).r*hasSun*mask*(1.-smoothstep(2.,9.,pos.y));
  float beam=max(0.,dot(n,sun))*(1.-canopy*.92);
  float light=(.584+.19*n.y+.54*beam)*(.906+.094*smoothstep(.41,5.,pos.y));
  float type=mod(kind,10.);
  float seed=floor(kind*.1)+.52;
  float a=rand(seed),b=rand(seed+.61),f=rand(seed+1.2);
  float px=max(fwidth(st.x),fwidth(st.y));
  vec3 col;
  if(type<5.){
    vec2 tangent=vec2(dot(v,vec3(n.z,0.,-n.x)),v.y)/nv;
    float lod=clamp(log2(max(.01,dist*.056)),.32,2.4);
    vec3 reflection=textureLod(environment,spherical(r),lod+1.08).rgb*
      vec3(.701,.807,.916);
    if(type<2.){
      // Three lights per bay, a lower sash on selected enclosed balconies.
      vec2 uv=st-.5;
      float width=type<1.?2.271:.712;
      vec2 rear=uv*vec2(width,1.825)-tangent*1.345;
      vec3 interior=room(floor(a*6.),vec3(rear,-1.312),b,lod);
      interior*=vec3(.565,.543,.5)*(.483+.46*f);
      vec2 drape=uv-tangent*vec2(.12/width,.081);
      float folds=.74+.187*cos(drape.x*103.+sin(drape.y*1.667))+.094*sin(drape.x*67.);
      vec3 fabric=mix(vec3(.792,.782,.751),vec3(.558,.484,.413),f);
      float drawn=smoothstep(.093,.14,abs(drape.x)-.303*b+.034*sin(3.*drape.y+3.46*a));
      interior=mix(interior,fabric*folds*light*.897,drawn*smoothstep(.25,.283,a));
      float roller=smoothstep(.655,.69,f);
      float drop=smoothstep(.71-b*.947,.714-b*.947,drape.y);
      float slat=.71+.091*sin(drape.y*164.)*(1.-smoothstep(.011,.027,px));
      interior=mix(interior,vec3(.901,.89,.856)*slat*light,drop*roller);
      vec2 recess=min(st,1.-st);
      float edge=min(recess.x*width,recess.y*1.825);
      float seal=min(edge,.933);
      if(type<1.){
        float division=abs(abs(uv.x)-.167)*width;
        seal=min(seal,division*1.74+.013);
      }
      if(b>.736&&st.x<.67)seal=min(seal,abs(st.y-.747)*2.555+.009);
      float depth=.56+.44*smoothstep(.047,.208,edge);
      interior*=depth*(.84+.16*folds);
      float sky=smoothstep(.0,.3,r.y);
      float amount=.168+.144*sky+.435*glare+.081*f;
      col=mix(interior,reflection,amount);
      col+=.13*pow(max(0.,dot(r,sun)),63.);
      col*=1.-.281*line(seal-.061,.011,px);
      vec3 frame=mix(vec3(.914,.892,.819),vec3(.169,.192,.188),smoothstep(.72,.76,b))*light;
      frame*=.77+.23*smoothstep(.021,.055,seal);
      col=mix(frame,col,smoothstep(.041-px*.51,.054+px*.51,seal));
    }else{
      reflection=reflectStreet(pos,r,4.,lod+.047,reflection)*vec3(.871,.916,.972);
      vec3 inside=displayRoom(seed,tangent,n,lod,type==3.);
      float deep=min(min(st.x,1.-st.x),min(st.y,1.-st.y));
      float trans=.371+glare*.444;
      col=mix(inside,reflection,trans)*(.73+.269*smoothstep(.009,.058,deep));
      if(type==2.){
        float brand=max(line(st.y-.919,.069,px),line(st.y-.051,.024,px));
        col=mix(col,vec3(.152,.437,.193)*light,brand*.91);
      }
    }
  }else if(type==6.){
    // Heat-pump housings, radial grille and the compressor fan.
    vec2 center=(st-vec2(.375,.5))*vec2(1.36,1.);
    float d=length(center);
    float theta=atan(center.y,center.x);
    float oscillate=cos(theta*4.-d*4.)*.5+.5;
    float ring=line(abs(fract(d*16.)-.5),.12,px*14.);
    float bars=line(abs(fract(theta*2.544)-.5),.039,px*2.1);
    float grid=max(ring,bars);
    vec3 fan=vec3(.141,.161,.161)+.141*oscillate+.397*grid;
    fan=mix(fan,vec3(.561),1.-smoothstep(.053,.081,d));
    col=mix(fan,vec3(.842,.822,.758),smoothstep(.388,.43,d))*light;
    col*=1.-.231*line(st.x-.712,.014,px);
    if(st.x>.78&&st.x<.924&&st.y>.623&&st.y<.764)col*=vec3(.4,.611,.71);
  }else if(type==7.||type==8.){
    col=type==7.?vec3(.418,.41,.38)*light:vec3(.205,.222,.213)*light;
  }else{
    col=vec3(.767,.737,.684)*light;
  }
  displayColor=vec4(mix(clamp(col,.016,1.),vec3(.78,.82,.86),smoothstep(19.,161.,dist)*.57),1.);
}`;

export function frontages(groups,root,observer,daylight,interiors){
  const material=new RawShaderMaterial({
    glslVersion:GLSL3,side:DoubleSide,toneMapped:false,
    uniforms:{environment:{value:observer},interiors:{value:interiors},
      sunMap:daylight.sunMap,hasSun:daylight.hasSun,
      bounceMap:daylight.bounceMap,hasBounce:daylight.hasBounce},
    vertexShader:propVertex,fragmentShader:fragment,
  });
  for(const {geometry,type} of groups){
    const object=new Mesh(geometry,material);
    object.name=type;
    object.renderOrder=7;
    root.add(object);
  }
}
