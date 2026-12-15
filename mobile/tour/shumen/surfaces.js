import {doorIllumination} from './door-light';
import {localLight} from './probes';
import {daylight} from './daylight';

// Static illumination comes from the actual Cycles scenes. Reflections, grazing
// highlights, texture grain and transparency follow the viewer in real time.
const skySample = /* glsl */`
uniform sampler2D sky;
vec3 fromSky(vec3 d) {
  float u = .5 + atan(d.x,-d.z) * .15915494309;
  float v = .5 + asin(clamp(d.y,-1.,1.)) * .31830988618;
  // At the rear meridian U wraps by one full turn. Ignore that jump when
  // selecting mip levels, otherwise a dashed line crosses the sky.
  vec2 st=vec2(u,clamp(2.*v-1.,.01,.999));
  vec2 dx=dFdx(st),dy=dFdy(st);
  dx.x-=floor(dx.x+.5);dy.x-=floor(dy.x+.5);
  return textureGrad(sky,st,dx,dy).rgb;
}`;

export const skyVertex = /* glsl */`
varying vec3 worldDir;
void main(){
  worldDir=position;
  vec4 p=projectionMatrix*vec4(mat3(viewMatrix)*position,1.);
  gl_Position=p.xyww;
}`;
export const skyFragment = skySample + /* glsl */`
uniform float studio;
varying vec3 worldDir;
void main(){
  vec3 d=normalize(worldDir);
  vec3 sun=fromSky(d);
  float ca=dot(d,normalize(vec3(-.585,.486,.650)));
  float bright=pow(max(0.,ca),12.);
  float blue=max(0.,sun.b-sun.r);
  vec3 noon=sun*vec3(1.034,1.067,1.061)+vec3(-.074,.039,.081)*blue;
  vec3 glare=vec3(1.,.96,.882)*(.137*bright+.163*pow(max(0.,ca),83.));
  sun=min(vec3(1.),noon+glare+vec3(.93,.916,.886)*smoothstep(.99989,.999982,ca));
  vec3 below=mix(vec3(.58,.65,.60),vec3(.76,.81,.82),smoothstep(-.04,.01,d.y));
  gl_FragColor=vec4(mix(mix(below,sun,smoothstep(-.02,.08,d.y)),vec3(.69,.64,.625),studio),1.);
}`;

export const surfaceVertex = /* glsl */`
precision highp float;
precision highp int;
in vec3 position;
in vec2 uv;
uniform mat4 modelMatrix;
uniform mat4 viewMatrix;
uniform mat4 projectionMatrix;
in vec4 shade;
in vec4 stone;
in vec2 data;
// Evaluate UV derivatives at pixel centres. Centroid interpolation makes
// the sampling footprint vary on the diagonal of an MSAA quad.
out vec2 tile;
flat out vec4 kind;
out vec2 original;
out vec3 surface;
out vec3 pos;
out vec3 N;
void main(){
  tile=uv;
  kind=vec4(data,stone.w,shade.w);
  original=((shade.xz+shade.yw*256.)*255.-32768.)/1024.;
  surface=shade.xyz;
  pos=(modelMatrix*vec4(position,1.)).xyz;
  N=normalize(mat3(modelMatrix)*(stone.xyz*2.-1.));
  gl_Position=projectionMatrix*viewMatrix*vec4(pos,1.);
}`;
export const surfaceFragment = /* glsl */`
precision highp float;
precision highp int;
precision highp sampler2D;
uniform vec3 cameraPosition;
uniform mat4 modelMatrix;
out vec4 displayColor;
` + skySample + doorIllumination + /* glsl */`
#include <tonemapping_pars_fragment>
uniform sampler2D lightmap;
uniform sampler2D detail;
uniform sampler2D printMap;
uniform sampler2D textileMap;
uniform float hasTextiles;
uniform float hasPrints;
uniform sampler2D finishMap;
uniform float hasFinish;
uniform sampler2D environment;
uniform sampler2D groundLight;
uniform sampler2D planterMap;
uniform float hasPlanters;
uniform float hasGround;
uniform float core;
uniform float studio;
uniform float isPressed;
uniform float leverAngle;
uniform float cabinHeight;
uniform float exterior;
uniform float clipHeight;
in vec2 tile;
flat in vec4 kind;
in vec2 original;
in vec3 surface;
in vec3 pos;
in vec3 N;

// Y stores the detail in the albedo; the chroma offsets store the XY
// components of Poly Haven normals. The gutter makes adjacent tiles independent.
vec3 grain(float style,vec2 materialUV,vec3 norm){
  float id=(style==14.||style==18.)?11.:style==19.?2.:style>=20.?style-8.:style-1.;
  float size=id==0.?2.45:id==1.?3.1:id==2.?(style==19.?.9:1.45):id==3.?1.2:
      id==4.?.27:id==5.?2.50:id==6.?1.2:id==7.?6.05:id==8.?2.:id==9.?1.5:id==10.?2.:id==11.?2.4:
      id==12.?1.80:id==13.?2.45:id==14.?6.26:2.20;
  vec2 v=materialUV/size;
  vec2 up=vec2(4.);
  vec2 index=vec2(mod(id,4.),floor(id/4.));
  vec2 scale=vec2(512./532.)/up;
  vec2 coord=(index+vec2(.5))/up+(fract(v)-.5)*scale;
  vec3 tex=textureGrad(detail,coord,dFdx(v)*scale,dFdy(v)*scale).rgb;
  float luma=dot(tex,vec3(.299,.587,.114));
  return vec3(luma-.5,tex.r-luma,tex.b-luma);
}
// The light atlas includes 7-9 pixels of padding between neighbouring
// charts. At very oblique incidence a full mip footprint would mix unrelated
// walls, especially on the narrow underside of each opening.
vec3 lightingAtlas(sampler2D radiance,vec2 uv,float resolution) {
  vec2 gx=dFdx(uv),gy=dFdy(uv);
  float limit=3.45/resolution;
  gx*=min(1.,limit/max(length(gx),1e-8));
  gy*=min(1.,limit/max(length(gy),1e-8));
  return textureGrad(radiance,uv,gx,gy).rgb;
}
float hash(vec3 p){
  vec3 p3=fract(p*vec3(.1031,.1030,.0973));
  p3+=dot(p3,p3.yzx+33.33);
  return fract((p3.x+p3.y)*p3.z);
}
float band(float x,float edge){
  float aa=clamp(fwidth(x),.00024,.08);
  float thickness=1.-smoothstep(edge-.45*aa,edge+.45*aa,abs(x));
  return thickness*min(1.,edge*2./aa);
}
float grout(vec2 uv,vec2 dim,float width,bool stagger){
  if(stagger)uv.x+=mod(floor(uv.y/dim.y),2.)*dim.x*.5;
  vec2 g=(fract(uv/dim+.5)-.5)*dim;
  return max(band(g.x,width),band(g.y,width));
}
// The same probe that bounds the property is used both in handrails and
// window glass. Apply parallax compensation near the street, then blend to
// the far sky above the apartment blocks.
vec3 district(vec3 r,float gloss){
  // Intersect a reflected ray with the street, the opposite façades and
  // the ground plane. Their apparent position changes with the observer.
  vec3 center=vec3(7.10,5.75,-4.85);
  vec3 rel=pos-center;
  vec3 d=r;
  if(exterior<.91&&studio<.5){
    vec3 reach=mix(vec3(-21.0,-.10,-30.0),vec3(28.,24.,32.),step(vec3(0.),r));
    vec3 travel=abs(reach-pos)/max(abs(r),vec3(.0005));
    float t=min(min(travel.x,travel.y),travel.z);
    d=normalize(r+rel/max(t,2.0));
  }
  vec2 uv=vec2(.5+atan(d.x,-d.z)*.15915494,.5+asin(clamp(d.y,-1.,1.))*.31830989);
  vec3 local=textureLod(environment,uv,gloss).rgb;
  return mix(local,fromSky(r),smoothstep(.38,.75,d.y));
}
float slab(float y){
  return y<3.56?.25:y<6.46?3.60:y<9.36?6.50:9.40;
}
${localLight}
float lineSpot(float dx,float y,float a){
  vec3 l=vec3(dx,y,a);
  return max(0.,a+.08)/pow(.145+dot(l,l),1.25);
}
// Recessed spot positions match build_core.py. The lightmaps carry the
// indirect light and large-scale shadows. Add direct response at grazing
// angles, plus a subtle ceiling bounce and roughness-dependent hotspots.
float downlight(vec3 p,float h){
  float z=2.69-h;
  float dz=p.z+7.15;
  return lineSpot(10.0-p.x,dz,z)+lineSpot(11.17-p.x,dz,z)
        +lineSpot(12.34-p.x,dz,z)+lineSpot(13.45-p.x,dz,z);
}
vec3 plaster(vec3 light,vec3 norm,vec3 v,vec2 uv,float h){
  float ceiling=step(.73,abs(norm.y));
  float luma=dot(light,vec3(.26,.64,.10));
  float direct=min(1.,.50*downlight(pos,h));
  float b=clamp(.509+.318*luma,.39,1.05)+direct*.085;
  b=mix(b,.473+luma*.328,ceiling);
  float nearEdge=min(abs(pos.x-9.45),min(abs(pos.z+8.),abs(pos.z+6.30)));
  if(abs(norm.x)>.8)nearEdge=min(abs(pos.z+8.),abs(pos.z+6.30));
  if(abs(norm.z)>.8)nearEdge=min(abs(pos.x-9.45),abs(pos.x-13.85));
  float recess=1.-smoothstep(.01,.34,nearEdge);
  float base=1.-smoothstep(0.,.3,h);
  float cove=1.-smoothstep(0.,.32,abs(2.69-h));
  b-=.051*recess+.068*base+.044*cove*(1.-ceiling);
  // A hint of reflected light on the fine corner of the plaster reveal.
  float seam=min(nearEdge,abs(2.694-h));
  b+=.072*exp(-245.*seam)*(1.-ceiling);
  b+=.008*clamp(h-.5,0.,1.5);
  // Narrow trim and switch plates are smaller than a lightmap texel.
  // Their contact shadow follows the actual face of the wall.
  vec2 point=vec2(pos.x,h);
  float occlusion=0.;
  float frame=20.;
  if(abs(norm.x)>.85&&abs(pos.x-9.45)<.014&&pos.y>3.6){
    frame=max(abs(-pos.z-7.20)-.512,h-2.112);
    occlusion=length(max(abs(vec2(-pos.z,h)-vec2(6.584,1.300))-vec2(.034,.053),0.));
  }else if(abs(norm.z)>.85&&abs(pos.z+6.30)<.014){
    if(pos.y>3.6){
      frame=max(abs(pos.x-10.4)-.512,h-2.112);
      occlusion=length(max(abs(point-vec2(9.784,1.300))-vec2(.034,.053),0.));
    }else occlusion=10.;
    float sw=min(abs(pos.x-11.4425),abs(pos.x-13.4025));
    occlusion=min(occlusion,length(max(vec2(sw,abs(h-1.063))-vec2(.0425),0.)));
  }else if(abs(norm.z)>.85&&abs(pos.z+8.)<.012){
    frame=max(abs(pos.x-10.12)-.602,h-2.305);
    occlusion=length(max(abs(point-vec2(10.911,1.067))-vec2(.056,.114),0.));
  }else occlusion=10.;
  b-=.129*exp(-120.*occlusion)+.092*exp(-85.*max(0.,frame));
  // A brushed, matte finish. Grain remains finer than the stone skirting.
  vec3 plasterGrain=grain(1.,uv*1.94,norm);
  b+=.045*plasterGrain.x+.067*plasterGrain.y+.011*(hash(floor(pos*920.))-.5);
  b+=.08*grain(1.,uv*6.35,norm).x;
  vec3 target=mix(vec3(1.,.926,.848),vec3(1.,.91,.826),ceiling)*b;
  float spot=length(vec2(min(abs(pos.x-13.45),min(abs(pos.x-12.34),min(abs(pos.x-11.17),abs(pos.x-10.)))),pos.z+7.15));
  target+=vec3(1.,.90,.81)*ceiling*(.40*exp(-8.*spot)+.12*exp(-22.*spot));
  return mix(target,light,.174);
}
// A continuous coat of plaster covers the brick, the floor slab and the
// thin returns around the stairwell. The flight pitches differ on the ground
// floor. Follow each one when shading the skirting and underside above it.
vec3 stairPlaster(vec3 baked,vec2 uv,vec3 norm){
  float x=pos.x,y=-pos.z,z=pos.y;
  bool east=x>12.60;
  float turn=smoothstep(10.24,10.48,y);
  float treadSide=.5+.5*clamp((x-12.60)/.83,-1.,1.);
  float ground=east?3.60-.1675*clamp((y-8.01)/.28+.5,0.,9.):
                    .25+.1675*clamp((y-8.29)/.28+.5,0.,8.);
  float upper=east?6.50-.171*clamp((y-8.57)/.28+.5,0.,7.):
                   3.60+.17*clamp((y-8.57)/.28+.5,0.,7.);
  ground=mix(ground,mix(1.59,2.0925,treadSide),turn);
  upper=mix(upper,mix(4.79,5.303,treadSide),turn);
  float nearFlight=min(abs(z-ground+.045),min(abs(z-upper+.045),abs(z-upper-2.855)));
  float corner=min(abs(11.45-y),min(abs(x-11.35),abs(x-13.85)));
  if(abs(norm.x)>.7)corner=abs(11.45-y);
  else corner=min(abs(x-11.35),abs(x-13.85));
  float reach=clamp((y-8.0)/3.45,0.,1.);
  float b=.831-.121*reach+.014*norm.z;
  b-=.125*exp(-5.*nearFlight)+.053*exp(-5.*corner)+.067*exp(-9.*abs(12.1-z));
  b+=.044*exp(-340.*corner)+.018*smoothstep(2.5,4.6,z);
  b+=grain(1.,uv*1.95,norm).x*.107+grain(1.,uv*6.35,norm).x*.076+
    .012*(hash(floor(pos*920.))-.5);
  float slabDist=min(abs(z-3.49),min(abs(z-6.39),abs(z-9.29)));
  float weight=.145*smoothstep(.15,.43,slabDist);
  return mix(vec3(1.,.934,.869)*b,baked,weight);
}
vec3 satin(vec3 r,vec3 norm,vec3 v,float h,float gloss){
  // Rough brushed nickel reflects the opposite wall, door and window.
  // Intersect the actual planes to keep the highlights tied to the eye.
  float t=clamp((-pos.z-6.30)/max(.001,r.z),0.,7.);
  vec3 at=pos+r*t;
  float y=h+r.y*t;
  float lit=.32+.24*smoothstep(-.4,2.1,y)+.12*smoothstep(12.,14.,at.x);
  float door=(1.-smoothstep(.23,.94,abs(at.x-10.4)))*(1.-smoothstep(1.7,2.75,y));
  lit-=.132*door;
  lit+=.112*(1.-smoothstep(0.,1.15,abs(y-.01)));
  // Horizontal brushed reflections broaden a highlight along the grain.
  lit+=.111*exp(-3.2*abs(y-2.37))+.113*exp(-3.6*abs(y-1.10));
  // Shallow crowns in a brushed steel panel broaden reflections of the
  // ceiling lamps into horizontal lines. The glints follow the viewer.
  float glint=h+.24*r.y+.038*sin(12.*pos.x+1.4*pos.z);
  lit+=.114*exp(-15.*abs(glint-2.057))+.116*exp(-19.*abs(glint-1.875))
    +.055*exp(-13.*abs(glint-1.278))-.063*exp(-10.*abs(glint-1.015));
  lit+=.07*exp(-8.*abs(h-.48))-.17*exp(-11.*abs(h));
  lit-=.058*exp(-2.5*abs(y-.58));
  float relief=abs(norm.z);
  lit=mix(lit*.74+.15*abs(r.x),lit,relief);
  // The softly rolled edges and grain stay with each panel, while
  // reflections of the light and opposite wall remain in the landing.
  vec3 localPos=pos-modelMatrix[3].xyz;
  float span=mod(localPos.x-9.656,.464);
  float crease=min(span,.464-span);
  lit-=.074*exp(-94.*crease);
  lit+=.119*exp(-94.*abs(crease-.012));
  float banding=.027*sin(r.y*26.+r.x*3.7)+.018*sin(r.y*43.+r.x*3.1);
  float brush=hash(floor(localPos*vec3(18.,1510.,12.)))-.5;
  lit+=banding+.024*brush-.046+.029*sin(pos.x*8.+1.9*r.x);
  float highlight=.18*smoothstep(.03,1.,max(0.,r.y))+.09*exp(-8.*abs(r.x-.7));
  lit+=highlight+.24*pow(1.-abs(dot(v,norm)),4.);
  vec3 base=vec3(1.,.895,.786)*lit;
  float l=min(1.,max(0.,r.y))*smoothstep(-.2,.3,r.z);
  base+=.052*exp(-2.51*abs(y-1.10))+.021*exp(-2.*abs(y-.58));
  return base+.084*l;
}
vec3 unpackRadiance(vec3 encoded) {
  vec3 c=encoded*encoded;
  return c/max(.025,1.-max(max(c.r,c.g),c.b));
}
vec3 tone(vec3 light){
  vec3 c = AgXToneMapping(max(light,vec3(0.)));
  vec3 display=pow(max(c,vec3(0.)),vec3(.454545));
  float grey=dot(display,vec3(.2126,.7152,.0722));
  display=mix(vec3(grey),display,1.08);
  return clamp((display-.45)*1.12+.45,0.,1.);
}

${daylight}
void main(){
  vec3 dir=cameraPosition-pos;
  #ifdef CUTAWAY
    if(pos.y>clipHeight)discard;
  #endif
  float dist=length(dir);
  vec3 v=dir/max(.001,dist);
  vec3 n=normalize(N);
  if(dot(n,v)<0.)n=-n;
  float nv=max(0.,dot(n,v));
  vec3 refl=reflect(-v,n);
  float edge=pow(1.-nv,4.);
  float rough=clamp(kind.z,.09,.96);
  float style=floor(kind.y+.5);
  float type=floor(kind.x+.5);
  vec3 color=surface*surface;
  float opacity=1.;
  vec3 outRgb;
  float outside=max(exterior,step(pos.y,3.55)*max(step(14.20,pos.x), step(pos.x,-.01)));
  bool inBuilding=pos.x>.01&&pos.x<14.19&&pos.z>-11.79&&pos.z<1.67;
  bool useRoom=localMaps>.5&&inBuilding&&studio<.5&&exterior<.9;
  vec3 sun=normalize(vec3(-.585,.486,.650));
  #ifdef GLAZING
  // The exporter emits glass, frosted glass and sheers in their own
  // transparent batches. Avoid compiling the opaque PBR shader a second time.
  if(type==2. || type==3.){
    bool guard=style==15.;
    bool lobby=core>.5&&pos.y<3.48&&pos.x>12.85&&pos.z>-8.1&&pos.z< -6.1;
    vec3 reflection=district(refl,(guard?.54:.06)+smoothstep(3.,20.,dist)*1.02);
    // Evaluate each pane from its own side. Crossing a fixed boundary in
    // front of the building must never turn reflections on or off at once.
    float over=abs(n.x)>abs(n.z)?(pos.x<7.1?-dir.x:dir.x):(pos.z< -4.85?-dir.z:dir.z);
    float glassOut=(lobby||exterior>.02)?smoothstep(-.23,.23,over):0.;
    if(guard)glassOut=smoothstep(.15,2.5,max(max(-cameraPosition.x,cameraPosition.x-14.2),
      max(cameraPosition.z-1.6,-cameraPosition.z-11.80)));
    float skyFac=.89+.11*smoothstep(-.4,.15,refl.y);
    reflection=mix(vec3(.24,.30,.29),reflection,skyFac);
    vec3 inside=reflection;
    if(useRoom&&!guard)inside=roomLight(refl,.8);
    reflection=mix(inside,reflection*vec3(.74,.808,.88),glassOut);
    opacity=(guard?mix(.054,.18,glassOut):mix(.068,lobby?.165:.443,glassOut))+edge*.41;
    outRgb=mix(vec3(.34,.50,.53),reflection,.85);
    if(type==3.){
      opacity=.89;
      outRgb=mix(vec3(.72,.79,.80),reflection,.36)+.047*(hash(floor(pos*400.))-.5);
    }
    outRgb+=vec3(.90,.77,.60)*pow(max(.0001,dot(sun,refl)),80.)*.7;
    if(type==2.&&exterior>.4&&studio<.5&&glassOut>.001){
      outerPane(outRgb,opacity,n,v,refl,edge,glassOut,guard,dist);
    }else if(type==2.&&lobby&&studio<.5&&glassOut>.001&&hasBounce>.5){
      // The clear entrance door admits a view into the hall. Only its
      // outside catches the treetops and the pavement across the lane.
      vec3 street=reflectStreet(pos,refl,2.,.32,reflection);
      float fresnel=.136+.285*edge;
      outRgb=mix(outRgb,street*vec3(.763,.844,.881),glassOut*.85);
      opacity=mix(opacity,fresnel,glassOut);
    }
  } else if(type==7.){
    float fibre=.5+.5*cos((pos.x-pos.z)*370.);
    outRgb=vec3(.91,.892,.85)*(.90+.10*fibre);
    opacity=.28+.09*fibre;
  }
  #else
  if(type==4. || type==5.){
    vec3 ambient=fromSky(refl);
    float h=.45+.45*refl.y;
    vec3 steel=mix(vec3(.38,.34,.30),vec3(.99,.97,.94),smoothstep(.0,.56,h));
    float streak=sin(refl.x*12.+refl.z*4.)*.055+sin(refl.z*18.+refl.x*24.)*.04;
    float horizon=smoothstep(.0,.065,abs(h-.45));
    float side=.6+.4*(.5+.5*cos(refl.x*6.+refl.z*13.));
    vec3 room=steel*(.78+.22*horizon)*(side+streak*(1.-rough));
    room=mix(room,ambient,clamp(outside*.43+.10,0.,1.));
    if(useRoom&&style!=27.&&style!=42.&&style!=44.){
      vec3 local=roomLight(refl,clamp(rough*6.8,.18,3.9));
      float brightness=dot(local,vec3(.3,.6,.1));
      vec3 reflected=mix(vec3(brightness),local,.74);
      room=mix(room,reflected*(.85+.22*edge),type==4.?.96:.86);
      room+=max(vec3(0.),reflected-.80)*.8;
    }
    if(style==16.) room+=.022*(hash(floor(pos*vec3(4.,820.,5.)))-.5);
    vec3 tint=type==4.?vec3(.99,.99,.96):mix(color,surface,.65);
    outRgb=clamp(room*(tint*1.14+.15)+vec3(edge*.12),0.,1.);
    if(style==27.)outRgb=satin(refl,n,v,pos.y-slab(pos.y),rough);
    if(style==42.){
      // Keep the side jambs distinct from both plaster and the doors.
      // The display floats over one continuous, horizontally brushed lintel.
      float h=pos.y-slab(pos.y);
      float side=1.-abs(n.z);
      float corner=min(abs(pos.x-9.518),abs(pos.x-10.722));
      float band=.073*exp(-16.*abs(h-2.23))-.10*exp(-20.*abs(h-2.114));
      float b=.519+.10*refl.y+.053*abs(refl.x)+.055*sin(6.*refl.x+3.*refl.y)+.12*edge;
      float spec=.15*exp(-18.*abs(pos.x-10.63-.15*refl.x))+.18*exp(-22.*abs(h-2.153));
      b+=spec+.12*exp(-9.*abs(pos.x-9.59));
      float lap=.028*(hash(floor(pos*vec3(16.,1160.,14.)))-.5);
      vec3 tint=vec3(1.,.923,.866);
      vec3 trim=tint*(b+band+lap-.11*side+.11*exp(-98.*corner));
      // The horizontal underside is exactly 2.100 m above the slab.
      // Keep the branch away from that plane. Perspective interpolation
      // can put adjacent fragments a fraction of a micron on either side.
      if(h<2.099){
        float rim=.094*exp(-96.*corner)-.083*exp(-59.*abs(corner-.147));
        vec3 swept=satin(refl,n,v,h,.24);
        trim=mix(trim,swept,.58)+rim+lap-.076*exp(-6.*h);
        trim*=1.-.33*side*smoothstep(7.98,8.10,-pos.z);
      }
      outRgb=trim;
    }
    if(style==44.){
      // Millimetre grooves in the aluminium extrusion. Keep the two fixed
      // rails aligned with the actual inner and outer sliding panels.
      float y=-pos.z;
      float u=y<7.88&&y>6.36?pos.x:y;
      float aa=max(.00001,fwidth(u));
      float rib=(fract(u*122.+.5)-.5)/122.;
      float ribs=band(rib,.00115)-.56*band(rib-.00185,.00081);
      float patina=.038*(hash(floor(pos*vec3(19.,33.,1533.)))-.5);
      float sill=.37+.18*abs(n.y)+.115*refl.y+.14*edge;
      sill+=patina+min(1.,.0025/aa)*.107*ribs;
      if(y>7.90){
        float distToTrack=min(abs(y-8.127),abs(y-8.168));
        if(y>8.22)distToTrack=min(abs(y-8.25),abs(y-8.293));
        float jamb=abs(abs(pos.x-10.12)-.464);
        sill+=.148*exp(-392.*abs(distToTrack-.011))-.19*exp(-43.*distToTrack)
            -.105*exp(-22.*jamb)-.14*exp(-377.*abs(y-7.978));
      }else{
        sill+=.002+.076*sin(u*110.)*min(1.,.018/aa);
      }
      outRgb=vec3(1.,.943,.889)*sill;
    }
    if(style==50.||style==55.||style==57.){
      // Control plate and inner telescopic doors. The aluminium is brushed
      // horizontally, and stays attached to the car as it travels.
      float h=style==57.?pos.y-slab(pos.y):pos.y-cabinHeight;
      float r=dot(refl,normalize(vec3(.79,.24,.14)));
      float v=.58+.13*refl.y+.055*sin(refl.y*15.+refl.z*2.)+.07*r;
      v+=.086*exp(-9.*abs(refl.y-.33))+.062*exp(-9.*abs(refl.y+.37));
      float u=pos.x-modelMatrix[3].x;
      v+=.025*(hash(floor(vec3(u*8.,h*1540.,pos.z*13.)))-.5);
      if(style==55.){
        float crease=abs(fract((u-9.656)/.464+.5)-.5)*.464;
        v+=.065*exp(-128.*abs(crease-.010))-.084*exp(-90.*crease);
      }
      v+=edge*.13;
      if(style==50.){
        float inset=min(abs(h-1.137),abs(h-1.005));
        float keys=length(vec2(abs(pos.z+8.815)-.066,inset));
        v-=.15*exp(-97.*abs(keys-.035));
        v+=.043*exp(-51.*abs(abs(pos.z+8.815)-.142));
      }
      outRgb=vec3(1.,.945,.883)*v;
    }
    if(style==106.||style==107.){
      // Recessed spray plates. Resolve the silicone jets in concentric
      // rings on the actual underside and fade into their mean at distance.
      vec2 disc=tile*2.-1.;
      float r=length(disc);
      float aa=max(.002,.72*length(fwidth(disc)));
      float ringCount=style==106.?6.:4.;
      float stepSize=.898/ringCount;
      float row=floor(r/stepSize+.5);
      float spokeCount=max(1.,row*6.);
      float sector=atan(disc.y,disc.x+.000001)*.159154943*spokeCount+.5*row;
      float d=length(vec2((fract(sector+.5)-.5)*6.2831853*r/spokeCount,r-row*stepSize));
      float scale=style==106.?.021:.038;
      float outer=1.-smoothstep(scale*1.31-aa,scale*1.31+aa,d);
      float recess=1.-smoothstep(scale*.78-aa,scale*.78+aa,d);
      float jet=1.-smoothstep(scale*.39-aa,scale*.39+aa,d);
      float light=dot(outRgb,vec3(.24,.66,.1));
      float glow=.107*exp(-5.*abs(disc.y-.15*v.y))+.096*edge;
      float face=.251+.231*light+glow-.067*r;
      face+=(.23*outer-.111*recess-.232*jet)*(1.-smoothstep(.036,.13,aa));
      float lip=smoothstep(.936-aa,.936+aa,r);
      face-=.102*exp(-68.*abs(r-.923));
      vec3 rim=outRgb*.86+.071+.133*exp(-133.*abs(r-.968));
      outRgb=mix(vec3(.981,.99,1.)*face,rim,lip);
    }
    if(style==26.){
      // Polished edge on the lever and a dim reflection of the dark leaf
      // above the circular rose. Both follow the lighting in the landing.
      float sweep=.46+.167*refl.y+.086*n.y+.09*edge;
      sweep+=.325*exp(-35.*abs(refl.y-.225))-.183*exp(-9.*abs(refl.y+.064));
      sweep+=.22*exp(-24.*abs(refl.y-.71))+.026*(hash(floor(pos*1300.))-.5);
      vec3 nickel=vec3(1.,.938,.893)*sweep;
      outRgb=mix(nickel,room,.25)+.089*edge;
    }
    if(isPressed>.1)outRgb=mix(outRgb,vec3(1.,.80,.43),isPressed*.64);
  } else if(type==6.){
    outRgb=mix(surface,vec3(1.,.97,.91),.69);
    if(style==52.){
      // Backlit linen and the fine brass rim of each pendant.
      float h=pos.y-slab(pos.y);
      bool a=pos.x<3.86;
      bool high=h>1.36;
      float center=high?(a?1.59:1.715):(a?.855:.794);
      float halfHeight=high?(a?.12:.105):(a?.105:.0935);
      float fromEdge=halfHeight-abs(h-center);
      float shadeEdge=clamp(1.-fromEdge/halfHeight,0.,1.);
      vec2 uv=vec2(pos.x-pos.z,h);
      float weave=grain(5.,uv*1.35,n).x;
      float rib=sin(2570.*h+weave)*.016*(1.-smoothstep(.001,.0025,fwidth(h)));
      float glow=.216*(1.-shadeEdge*shadeEdge)+.091*nv;
      float bias=.099*dot(n,normalize(vec3(.46,.19,.77)));
      vec3 linen=vec3(.764,.607,.461)+vec3(.989,.938,.859)*glow+bias;
      float seam=band(fromEdge-.003,.0015);
      float hem=.092*exp(-136.*max(0.,fromEdge))+.105*seam;
      float rim=band(fromEdge-.006,.00098)*.074;
      outRgb=linen*(1.-hem)+weave*.31+rib+rim;
    }else if(style==53.){
      outRgb=vec3(1.,.942,.782)+vec3(.031,.084,.162)*nv;
    }else if(style==56.){
      outRgb=vec3(.79,.944,1.);
    }
    if(isPressed>.1)outRgb=mix(outRgb,vec3(1.,.79,.42),isPressed);
  } else {
    vec3 irradiance=surface;
    if(type==0.)irradiance=lightingAtlas(lightmap,tile,4096.);
    else if(type==8.&&hasTextiles>.5)irradiance=lightingAtlas(textileMap,tile,2048.);
    vec3 light=unpackRadiance(irradiance);
    vec3 absN=abs(n);
    vec2 boxUV=absN.y>.64?pos.xz:absN.x>.68?pos.zy:pos.xy;
    vec2 source=type==0.&&style!=11.?original:boxUV;
    float closeup=1.-smoothstep(5.,30.,dist);
    float intensity=0.;
    float textural=0.;
    float detailN=0.;
    float pattern=0.;
    if(style==13. && type==0.){
      // Door grooves follow the hinge axis, even as the panel turns.
      float u=abs(source.x);
      float q=u+abs(source.y-.95)*.74;
      float line=(fract(q/.0846+.5)-.5)*.0846;
      float channel=band(line,.0039);
      float mask=step(.012,u)*step(q,.734)*step(.02,source.y);
      textural=mask*(.16*band(line-.0055,.0012)-.59*channel);
    }else if(closeup>.001 && style>.5 && (style<12.5 || style==14. || (style>=18.&&style<=23.))){
      vec3 gr=grain(style,source,n);
      intensity=style==1.?.37:style==2.?.78:style==3.||style==4.||style==19.?.81:style==5.?1.06:
        style==6.||style>=20.?.92:style==7.?.44:style==8.||style==11.?1.15:style==9.?.64:.38;
      vec3 dx=dFdx(pos),dy=dFdy(pos);
      vec2 uvDx=dFdx(source),uvDy=dFdy(source);
      vec3 right=dx*uvDy.y-dy*uvDx.y;
      vec3 up=dy*uvDx.x-dx*uvDy.x;
      float direction=sign(uvDx.x*uvDy.y-uvDx.y*uvDy.x);
      vec3 perturb=direction*(right*gr.y+up*gr.z)/max(1e-8,max(length(right),length(up)));
      n=normalize(n+perturb*mix(.29,1.3,rough)*closeup);
      detailN=dot(sun,perturb)*.84;
      textural=gr.x*intensity+detailN;
      // Gypsum and fine screed in an apartment have a shallower relief
      // than poured concrete outdoors. Keep the aggregate, but at the
      // scale of the actual trowel marks, with the original daylight.
      if(exterior<.1&&core<.1&&(style==1.||style==2.)){
        vec3 fine=grain(style,boxUV*(style==1.?2.67:2.08),n);
        if(style==1.){
          textural=.138*gr.x+.155*fine.x+.27*detailN;
          light*=vec3(1.079,1.083,1.084);
        }else{
          textural=.225*gr.x+.161*fine.x+.38*detailN;
          light*=vec3(1.095,1.100,1.098);
        }
      }
      if(type==0.){
        if(style==7.&&(exterior<.4||studio>.5||hasStreet<.5))pattern=grout(source,vec2(.60,.30),.0025,true)*.29;
        if(style==14.)pattern=grout(source,vec2(1.20,.60),.0014,false)*.28;
        if(style==18.)pattern=grout(source,vec2(.60),.002,false)*.34;
      }
    }
    refl=reflect(-v,n);
    if(((style>=60.&&style<=68.)||style==104.||style==105.)&&hasFinish>.5&&closeup>.002){
      // Recover high-frequency pigment without applying the diffuse colour
      // twice. A coarse mip estimates the albedo already in the vertex bake.
      // The ceramic planter, its soil and its leaves share one UV sheet.
      float id=style>=104.?2.:style-60.;
      vec2 uv=(vec2(mod(id,3.),floor(id/3.))+(tile*384.+6.)/396.)/3.;
      vec3 pigment=texture(finishMap,uv).rgb;
      vec3 mean=textureLod(finishMap,uv,3.8).rgb;
      vec3 gain=clamp((pigment+.045)/(mean+.045),vec3(.49),vec3(1.7));
      float exposure=smoothstep(.03,.44,dot(light,vec3(.28,.64,.08)));
      if(id<3.&&style<104.){
        // Waxy leaves have a cooler highlight and warm subsurface light.
        float up=smoothstep(-.7,.95,n.y);
        float back=max(0.,-dot(n,sun));
        vec3 hue=mix(vec3(.32,.43,.15),pigment,.77);
        vec3 daylight=hue*hue*(.30+.24*up+.15*back);
        float wax=pow(max(.0001,dot(sun,refl)),12.)*(.029+.056*exposure);
        vec3 leaves=light*(.44+.24*up+.16*back)*gain+daylight*.14+vec3(wax);
        light=mix(light,leaves,closeup);
      }else{
        light*=mix(vec3(1.),gain*gain,closeup*.87);
        if(id>=6.||style==104.)light+=vec3(.022*edge+.031*pow(max(.0001,dot(sun,refl)),16.));
      }
    }
    if(style==89.||style==90.){
      // Low-pile wool or jute braided in circular rows. The direction is
      // anchored to the floor, with antialiasing at oblique viewpoints.
      vec2 m=pos.xz;
      float tuft=grain(5.,m*3.1,n).x;
      float fibre=grain(5.,m*.71,n).x;
      float thread=.29*fibre+.48*tuft;
      if(style==89.){
        float r=length(m-vec2(1.95,-2.02));
        float winding=sin(369.6*r+1.6*tuft);
        thread+=.14*winding*(1.-smoothstep(.004,.012,fwidth(r)));
      }else{
        float pile=sin(m.x*445.+1.9*fibre)*cos(m.y*560.);
        thread+=pile*.068*(1.-smoothstep(.003,.011,length(fwidth(m))));
      }
      light*=max(.56,1.+thread*closeup);
    }
    if(style==5. && type==1.)light*=.92+.19*max(0.,dot(n,sun))+.09*edge;
    if(style==17.)light*=.74+.54*abs(dot(n,sun));
    float sheen=(1.-rough)*(1.-rough);
    float spec=pow(max(.0001,dot(sun,refl)),mix(165.,10.,rough))*outside*.23;
    vec3 base=light*max(.24,1.+(textural-pattern)*closeup+sheen*.055);
    base+=light*(edge*.24*sheen)+spec*sheen;
    // Fresnel reflection of bright windows on low roughness surfaces.
    float coat=(.021+.94*edge)*sheen;
    vec3 windows=fromSky(refl);
    if(useRoom&&rough<.53&&exterior<.2)windows=roomLight(refl,min(3.9,6.4*rough));
    base+=coat*windows*windows*mix(.26,.76,outside)*clamp(length(light),.05,1.);
    outRgb=tone(base);
    float h=pos.y-slab(pos.y);
    float landingArea=smoothstep(9.26,9.45,pos.x)*(1.-smoothstep(13.85,14.05,pos.x))*
       smoothstep(6.07,6.27,-pos.z)*(1.-smoothstep(8.,11.25,-pos.z));
    if((style==1.||style==30.)&&landingArea>.001){
      outRgb=mix(outRgb,plaster(outRgb,n,v,boxUV,h),landingArea);
    }else if(style==96.){
      // A 130 mm plastered reveal faces the glazing. Keep the daylight
      // falling on the jamb, with contact at the frame and a thin arris.
      vec2 ends=type==0.?original/32.:tile*2.;
      float width=ends.x+ends.y;
      float fromFrame=(pos.x>13.79||-pos.z>10.9)?ends.y:ends.x;
      float illumination=dot(outRgb,vec3(.26,.64,.1));
      float side=max(0.,dot(n,sun));
      float lightV=.512+.268*illumination+.113*side+.088*step(-.5,n.y);
      if(width<.24){
        lightV-=.127*exp(-62.*fromFrame)+.063*exp(-16.*fromFrame);
        lightV+=.044*exp(-237.*abs(width-fromFrame));
      }
      lightV+=.048*grain(1.,boxUV*2.7,n).x+.017*edge;
      outRgb=vec3(1.,.972,.942)*lightV;
    }else if(style==97.){
      float luminance=dot(outRgb,vec3(.26,.64,.1));
      float bright=.332+.46*luminance+.104*max(.0,n.y);
      float polish=.055*edge+.021*smoothstep(-.27,.64,refl.y);
      outRgb=vec3(1.,.976,.949)*(bright+polish);
    }else if(style==91.||style==92.){
      // Anthracite powder coating. Two rolled lips, a slightly darker
      // gasket and a fine backlit bevel, in metres along the actual extrusion.
      vec2 ends=type==0.?original/32.:tile*2.;
      float d=min(ends.x,ends.y);
      float width=ends.x+ends.y;
      float px=clamp(fwidth(d),.0004,.045);
      float span=max(.0014,px);
      float rim=exp(-1.32*d/span)*(.0014/span);
      float lip=exp(-1.71*abs(d-.0046)/span)*(.0014/span);
      float channel=exp(-1.12*abs(d-.0062)/span)*(.0014/span);
      float sunlit=clamp(.24+1.23*dot(outRgb,vec3(.21,.72,.07))+.10*n.y,.12,.87);
      float speckle=(hash(floor(pos*460.))-.5)*.021*closeup;
      float exposure=.072+.135*sunlit+.016*n.y+speckle+.051*max(refl.y,0.);
      float offset=ends.x<ends.y?.75:1.;
      if(width<.18)exposure+=(.113*rim+.053*lip)*offset-.062*channel;
      float grazing=.031+.19*edge;
      if(style==92.)exposure=exposure*.79+.038*abs(refl.y)+.015;
      outRgb=mix(vec3(.944,.973,1.02)*exposure,outRgb,.247)+grazing*windows;
      outRgb+=.12*spec+.072*edge;
    }else if(style==28.||style==29.){
      // A 60 cm limestone grid, aligned to the threshold of the lift.
      vec2 m=(abs(n.y)>.69?pos.xz:boxUV)+vec2(-9.45,6.30);
      vec3 stoneGrain=grain(12.,m*1.35,n);
      float dirt=stoneGrain.x*.155+stoneGrain.y*.12;
      float joint=grout(m,vec2(.60),.00155,false);
      float polish=1.-abs(n.y);
      float key=.5+.5*refl.y;
      vec3 tileColor=mix(outRgb,vec3(.764,.703,.64),.33);
      outRgb=tileColor+(dirt-joint*.176)*closeup+.014*key+.018*edge;
      if(style==29.)outRgb=mix(outRgb,vec3(.78,.718,.65),.23);
    }else if(style==87.){
      // Powder-coated steel. Glints move on the upper edge of the handrail.
      float shine=pow(max(0.,dot(refl,normalize(vec3(.74,.59,.42)))),12.);
      float ink=.109+.055*n.y+.038*abs(n.z)+.037*refl.y+.064*edge;
      ink+=.102*shine+.018*(hash(floor(pos*695.))-.5);
      float side=abs(abs(pos.x-12.60)-.095);
      ink+=.056*exp(-740.*abs(side-.019))*max(.0,n.y);
      outRgb=vec3(1.,.95,.917)*ink+min(.039,dot(outRgb,vec3(.113)));
    }else if(style==88.){
      // Matching honed limestone on the straight and winding treads.
      float up=clamp(n.y,0.,1.);
      vec3 fine=grain(12.,boxUV*1.78,n);
      float pore=fine.x*.177+fine.y*.138;
      float gloss=.038*edge+.031*refl.y;
      float ambient=clamp(dot(outRgb,vec3(.257,.672,.071)),.15,.88);
      float tone=.428+.271*ambient+.112*up+pore+gloss;
      float wall=min(min(abs(pos.x-13.84),abs(pos.x-11.36)),abs(pos.z+11.44));
      tone-=.134*exp(-17.*wall);
      if(-pos.z<10.25&&up>.65){
        // Each 28 cm tread extends 6 mm over its riser. Anchor the
        // highlight to the physical nosing so it cannot wrap behind it.
        bool west=pos.x<12.60,groundFlight=pos.y<3.599;
        float startY=west?(groundFlight?8.29:8.57):10.25;
        float rise=groundFlight?.1675:(west?.17:.171);
        float startZ=groundFlight?(west?.25:2.0925):((pos.y<6.499?3.60:6.50)+(west?0.:1.703));
        float tread=floor((pos.y-startZ)/rise-.5);
        float nose=max(0.,(-pos.z-startY)*(west?1.:-1.)-.28*tread+.006);
        tone+=.041*exp(-230.*nose)-.156*exp(-56.*max(.0,.274-nose));
        float nearPost=min(abs(pos.x-12.505),abs(pos.x-12.695));
        float dy=abs(nose-.146);
        float plate=length(vec2(nearPost,min(dy,abs(dy-.0952))));
        tone-=.172*exp(-35.*max(0.,plate-.013));
        tone-=.054*band(nose-.028,.0014)+.036*band(nose-.035,.0013);
      }
      if(up<.65){
        float f0=pos.y<3.6?.25:pos.y<6.5?3.6:6.5;
        float rise=f0<1.?.1675:pos.x<12.6?.17:.171;
        if(f0>1.&&pos.x>=12.6)f0+=1.703;
        float top=rise*(1.-fract((pos.y-f0-.0005)/rise));
        // A 28 mm cap projects 6 mm past the riser. Its underside is
        // shaded, with a bright bevel where the cut edge meets the tread.
        if(-pos.z<=10.25){
          if(top>.027)
            tone-=.183*exp(-42.*(top-.027))+.101*exp(-60.*(rise-top));
          else tone+=.033+.056*exp(-290.*top);
        }
      }
      outRgb=vec3(1.,.921,.841)*tone;
    }else if(style==24.){
      // Stained walnut casings, the long grain runs along the jamb.
      vec2 wood=h>2.047?boxUV:boxUV.yx;
      float g=grain(19.,wood*vec2(.51,2.38),n).x;
      float lustre=grain(4.,wood*vec2(1.7,6.45),n).x;
      vec2 ends=type==0.?original/32.:tile*2.;
      float border=min(ends.x,ends.y);
      float rim=.053*exp(-291.*border)-.031*exp(-218.*abs(border-.005));
      float toneW=.197*dot(outRgb,vec3(.333))+.131;
      toneW+=(g*.153+lustre*.070)*closeup+.032*edge+.022*smoothstep(-.4,.64,refl.y);
      toneW-=.014*exp(-9.*h);
      outRgb=vec3(1.,.851,.749)*(toneW+rim)+edge*.062;
    }else if(style==25.){
      float bright=.55+.23*refl.y+.18*smoothstep(-.4,.15,n.y);
      outRgb=vec3(1.,.911,.818)*bright;
    }else if(style==31.||style==32.||style==33.||style==34.||style==41.){
      // Painted jambs, cabinet fronts and skirting have an enamel finish.
      // Carry the soft field across narrow bevels where the lightmap is sparse.
      float panel=dot(outRgb,vec3(.255,.645,.10));
      float side=.49+.51*abs(n.y)+.07*dot(n,normalize(vec3(.33,.86,.27)));
      vec3 finish=vec3(1.,.959,.913);
      float enamel=.474+.305*panel+.087*side;
      float shine=.032*(refl.y+.5)+.047*edge;
      if(style==31.||style==33.){
        // Narrow painted profiles do not have enough lightmap texels
        // for the bevels. Use their measured width and soft ambient falloff.
        vec2 ends=type==0.?original/32.:tile*2.;
        float border=min(ends.x,ends.y);
        float width=ends.x+ends.y;
        float satin=.063*exp(-297.*border)-.035*exp(-242.*abs(border-.004));
        float reveal=1.-smoothstep(.068,.128,width);
        if(style==31.){
          enamel=.529+.119*panel+.105*side+.063*reveal+satin;
          enamel+=.045*smoothstep(.0,1.98,h)-.083*exp(-7.*h);
          shine*=.62;
        }else{
          enamel=.419+.176*panel+.072*side+.149*smoothstep(.002,.078,h)+satin;
          shine*=.46;
        }
      }
      if(style==32.)enamel=.306+.521*panel+.068*side;
      if(style==34.){
        enamel=.211+.663*panel+.047*side;
        // The end panel curves through 90 degrees. Reconstruct the radial
        // normal across its narrow strips, including when it fills the view.
        vec2 radial=vec2(pos.x-.65,pos.z+4.88);
        if(h<.84&&all(greaterThan(radial,vec2(.0001)))&&abs(length(radial)-.30)<.0017){
          vec3 cn=normalize(vec3(radial.x,0.,radial.y));
          vec3 spec=reflect(-v,cn);
          float sourceLight=useRoom?dot(roomLight(spec,3.55),vec3(.255,.645,.10)):.43;
          float roll=smoothstep(.102,.725,h)-.58*smoothstep(.773,.845,h);
          enamel=.558+.102*cn.z+.063*roll+.049*panel;
          shine=.008+.064*sourceLight+.033*pow(max(0.,1.-dot(cn,v)),3.);
        }
      }
      if(style==41.){
        finish=vec3(1.,.974,.946);
        enamel=.328+.367*panel+.056*side;
      }
      outRgb=finish*(enamel+shine)+vec3(.006*(hash(floor(pos*1100.))-.5));
    }else if(style==83.){
      // Dark powder-coated aluminium. Each slat has its own rolled edge,
      // with cool sky fill even under the overhanging balconies.
      float facing=smoothstep(.02,.98,abs(n.z));
      float tint=.099+.041*n.y+.017*refl.y;
      float enamel=.023*grain(1.,boxUV*3.1,n).x;
      vec3 neutral=vec3(.88,.947,1.)*(tint+enamel);
      vec3 coatColor=district(refl,4.2);
      outRgb=outRgb*.60+neutral*(.78+.22*facing)+coatColor*(.037+.096*edge);
      outRgb*=.81+.19*smoothstep(.0,.17,pos.y-.79);
    }else if(style==84.){
      // Mineral-surfaced membrane with narrow overlaps and faint weathering.
      vec2 uv=mat2(.922,.388,-.388,.922)*pos.xz;
      float granules=grain(22.,uv*1.6,n).x;
      float patches=grain(2.,uv*.16,n).x;
      float seams=abs(fract(uv.x+.5)-.5);
      float soft=max(.005,fwidth(uv.x));
      float overlap=(1.-smoothstep(.0,.024+soft,seams))*min(1.,.026/soft);
      outRgb=mix(outRgb,vec3(.406,.409,.41),.24)
          *(1.+.39*granules+.22*patches-.173*overlap+.069*edge);
    }else if(style==85.){
      // A low shop front opposite the site reflects the pavement, the
      // street trees and the sky above the spectators' line of sight.
      vec3 reflection=district(refl,1.34);
      float sky=smoothstep(.03,.52,refl.y);
      float amount=.24+.31*sky+.24*edge;
      outRgb=mix(outRgb*.78,reflection*vec3(.78,.864,.92),amount);
    }else if(style==86.){
      // Neighbouring homes have curtains set back behind the glass. Their
      // movement relative to the frame comes from the current view vector.
      float seed=kind.w;
      vec2 inset=tile-vec2(v.z*n.x-v.x*n.z,v.y)*vec2(.145,.065)/max(.29,nv);
      float strand=cos(inset.x*34.+seed*21.);
      float gathers=.86+.14*strand;
      float cloth=(1.-smoothstep(.032,.096,abs(inset.x-.5)-.38))*
        smoothstep(seed*.81-.031,seed*.81+.02,inset.x);
      float shade=1.-smoothstep(.37,.72,seed);
      vec3 room=vec3(.073,.081,.087)+outRgb*.63;
      vec3 lace=vec3(.55,.516,.477)*gathers*(.68+.21*seed);
      float closed=smoothstep(.51+seed*.58,.526+seed*.58,inset.y);
      room=mix(room,lace,max(closed*.81,cloth*(.23+.40*shade)));
      vec2 edgeUV=min(tile,1.-tile);
      room*=.67+.33*smoothstep(.01,.17,min(edgeUV.x,edgeUV.y*1.9));
      float sky=smoothstep(-.075,.38,refl.y);
      vec3 reflection=mix(district(refl,2.4),fromSky(refl),sky);
      outRgb=mix(room,reflection*vec3(.72,.79,.87),.21+.155*sky+edge*.49);
      outRgb+=.08*smoothstep(.967,1.,seed);
    }else if(style==35.){
      // Glazing on the neighbouring blocks. Reflected sky varies with azimuth
      // and the height of each window. Keep panes behind railings darker.
      float window=hash(vec3(floor(pos.x*.42),floor((pos.y+.14)/2.91),floor(pos.z*.42)));
      vec3 skyGlass=fromSky(refl)*vec3(.72,.80,.85);
      float bright=smoothstep(-.28,.45,refl.y)*.25+.075+edge*.35;
      outRgb=mix(outRgb*(.73+.45*window),skyGlass,bright);
      outRgb+=.024*smoothstep(.73,.97,window);
    }else if(style==38.){
      // Narrow overlapping petals catch more sky light towards the tips.
      float raised=smoothstep(-.85,.86,n.y);
      vec3 stem=mix(vec3(.69,.70,.47),vec3(1.,.99,.968),raised);
      outRgb=mix(outRgb,stem,.26)+.024*edge;
    }else if(style==39.){
      vec2 p=boxUV;
      float render=grain(1.,p,n).x;
      float bands=grain(7.,p*vec2(.13,.33),n).x;
      float weather=grain(2.,vec2(p.x*.62,p.y*.072),n).x;
      float plinth=1.-smoothstep(.0,2.4,pos.y);
      float rain=1.-smoothstep(.0,.32,abs(fract((pos.y-.06)/2.92)-.08));
      float d=.159*render+.083*bands+.106*weather-.083*plinth-.021*rain;
      // Diffuse sky fill on rendered facades. A tree occluding the sun
      // does not also block all of the skylight from the opposite street.
      float shaded=1.-smoothstep(.0,.47,dot(outRgb,vec3(.3,.6,.1)));
      vec3 indirect=mix(outRgb,vec3(.43,.412,.398),shaded*.8);
      outRgb=indirect*(.98+d)+edge*.016;
    }else if(style==40.){
      float exposure=clamp(dot(outRgb,vec3(.29,.64,.07)),.05,1.);
      float through=.48+.40*n.y+.20*dot(n,sun);
      vec3 blade=mix(vec3(.058,.142,.054),vec3(.353,.501,.198),exposure);
      float roll=grain(11.,boxUV*4.8,n).x;
      outRgb=blade*(.83+.24*through+roll*.40)+vec3(.075,.088,.035)*edge;
    }else if(style==43.){
      outRgb=vec3(.321,.343,.337)*(.88+.21*abs(n.y)+.13*refl.y)+.064*outRgb;
    }else if(style==45.){
      float g=grain(3.,boxUV*vec2(1.63,.69),n).x;
      outRgb=mix(outRgb,vec3(.59,.427,.314),.24)+.34*g*closeup+edge*.043;
    }else if(style==108.||style==109.){
      // Both apartments use the same 460 × 330 mm basin, rotated in plan.
      // A rounded-rectangle field provides continuous cavities and contact
      // even where the rim is narrower than a texel in the lighting atlas.
      vec2 p=pos.x<7.?vec2(pos.x-1.92,-pos.z-7.986):vec2(12.43-pos.x,pos.z+4.444);
      vec2 r=abs(p)-vec2(.17,.105);
      float toSide=length(max(vec2(0.),r))+min(0.,max(r.x,r.y))-.06;
      float lit=clamp(dot(outRgb,vec3(.26,.64,.10)),.02,1.);
      if(style==108.){
        float rim=smoothstep(.950,.966,h);
        float bottom=1.-smoothstep(.855,.914,h);
        float inside=1.-smoothstep(-.013,-.004,toSide);
        float corner=exp(-56.*abs(toSide+.013))*bottom;
        float ao=.135*corner+.084*exp(-92.*abs(length(p)-.021));
        ao+=inside*(.091*bottom+.085*(1.-rim))+.121*exp(-118.*abs(h-.835));
        float through=.69+.085*n.y+.04*dot(n,normalize(vec3(.4,.8,.2)))+.156*lit+.044*rim-ao;
        vec3 china=vec3(.999,.976,.941)*through;
        outRgb=mix(china,windows,.085+.45*edge)+.44*max(vec3(0.),windows-.81);
      }else{
        float d=min(length(p-vec2(.32,.165))-.033,length(p-vec2(-.311,.139))-.049);
        d=min(d,length(p-vec2(0.,.19))-.026);
        d=max(0.,min(min(d,toSide),.234-p.y));
        float contact=.19*exp(-114.*d)+.115*exp(-24.*d);
        float salt=.081*grain(14.,p*3.3,n).x;
        float value=.644+.183*lit+.076*n.y+salt-contact;
        outRgb=mix(vec3(1.,.968,.916)*value,windows,.055+.26*edge);
      }
    }else if(style==46.){
      // Glazed porcelain. Diffuse interreflection stays soft across the
      // curved basin, while the tap, window and ceiling reflect in the glaze.
      float l=clamp(dot(outRgb,vec3(.26,.64,.10)),.08,1.);
      float through=.615+.167*n.y+.041*dot(n,normalize(vec3(.4,.8,.2)))+.116*l;
      vec3 china=vec3(.998,.961,.913)*through;
      outRgb=mix(china,windows,.086+.47*edge)+.68*max(vec3(0.),windows-.81);
    }else if(style==47.){
      // Tinted front glass on the television, oven and induction hob.
      outRgb=mix(outRgb*.50+vec3(.036,.039,.043),windows,.105+.38*edge);
      outRgb+=max(vec3(0.),windows-.85)*.26;
    }else if(style==77.&&hasPrints>.5){
      vec3 ink=texture(printMap,type==0.?original:tile).rgb;
      float bounce=clamp(dot(outRgb,vec3(.27,.65,.08)),0.,1.);
      outRgb=ink*(.77+.216*bounce)+.033*edge+.09*grain(5.,boxUV,n).x;
    }else if(style==78.||style==93.){
      // Long grain follows each veneer leaf. Both tabletops are rotated
      // 45 degrees on the plan. Their end grain follows the same datum.
      vec2 uv=boxUV;
      if(style==93.)uv=vec2(pos.x+pos.z,pos.z-pos.x)*.707107;
      float fibres=grain(4.,uv*vec2(2.29,.60),n).x;
      float pores=grain(3.,uv.yx*vec2(.89,6.14),n).x;
      float fine=grain(4.,uv*vec2(6.7,1.42),n).x;
      float lit=dot(outRgb,vec3(.26,.65,.09));
      vec3 oak=vec3(1.105,.975,.823)*(.202+.614*lit);
      float wood=(.158*fibres+.061*pores+.034*fine)*closeup;
      outRgb=mix(outRgb,oak,.67)+wood+.014*edge;
      outRgb=mix(outRgb,windows,(.023+.142*edge)*(.55+.45*lit));
      if(style==93.)outRgb-=.047*(1.-abs(n.y));
    }else if(style==94.){
      // Small stones are independent solids over a continuous bed of soil.
      float grit=grain(2.,boxUV*10.4,n).x;
      float lightV=dot(outRgb,vec3(.28,.64,.08));
      outRgb=vec3(1.09,.874,.686)*(.052+.59*lightV+.214*grit*closeup);
    }else if(style==95.){
      float terracotta=dot(outRgb,vec3(.28,.64,.08));
      float pores=grain(7.,boxUV*2.7,n).x;
      float fired=grain(1.,boxUV*.92,n).x;
      float lightV=.18+.49*terracotta+.058*n.y+.049*dot(n,sun);
      vec3 clay=vec3(1.197,.84,.659)*lightV;
      outRgb=mix(outRgb,clay,.71)+(.247*pores+.088*fired)*closeup+.051*edge;
    }else if(style==96.){
      float lit=dot(outRgb,vec3(.24,.62,.14));
      float occlusion=exp(-19.*abs(h-.107))+.46*exp(-20.*abs(h-.862));
      float sheen=.035*max(.0,refl.y)+.034*n.y+.052*edge;
      outRgb=vec3(1.,.964,.914)*(.436+.335*lit+sheen-.088*occlusion);
    }else if(style==79.){
      float diffuse=.62+.078*n.y+.142*dot(n,sun);
      vec3 flax=vec3(1.0,.915,.804)*diffuse;
      outRgb=mix(flax,outRgb,.29)+.32*grain(5.,boxUV,n).x+.04*edge;
    }else if(style==80.){
      float exposure=dot(outRgb,vec3(.26,.64,.1));
      float veins=grain(10.,boxUV*.83,n).x;
      float pores=grain(7.,boxUV*2.7,n).x;
      vec3 stone=vec3(1.04,.976,.91)*(.249+.72*exposure);
      outRgb=mix(outRgb,stone,.68)+(.274*veins+.071*pores)*closeup;
      outRgb=mix(outRgb,windows,.024+.28*edge);
    }else if(style==48.){
      // A fine open weave retains its colour even under warm lamplight.
      vec2 uv=boxUV*vec2(1.31,1.);
      vec3 thread=grain(5.,uv,n);
      vec3 shade=vec3(.82,.787,.752)*(.8+.215*n.y);
      outRgb=mix(outRgb,shade,.57)+thread.x*.21+.032*edge;
    }else if(style==49.){
      float car=pos.y-cabinHeight;
      bool side=abs(n.x)>.7;
      float w=side?-pos.z:pos.x;
      // The scans of the veneer run left to right. Bookmatch across the
      // upright panels, without moving the pattern with respect to the car.
      float seed=side?(pos.x<10.?1.21:.32):2.73;
      vec2 veneer=vec2(car*.65+seed,w*1.75);
      float timber=grain(3.,veneer,n).x;
      float fibre=grain(3.,veneer*vec2(1.35,3.8),n).x;
      float paint=dot(outRgb,vec3(.28,.62,.10));
      float shade=.305+.33*paint+.112*smoothstep(.05,2.1,car);
      shade+=.24*timber+.08*fibre+.007*(hash(floor(pos*vec3(640.,2.,558.)))-.5);
      float border=min(min(abs(pos.x-9.565),abs(pos.x-10.665)),min(abs(pos.z+8.36),abs(pos.z+9.84)));
      float corner=side?min(abs(pos.z+8.36),abs(pos.z+9.84)):min(abs(pos.x-9.565),abs(pos.x-10.665));
      shade-=.134*exp(-8.*corner)+.082*exp(-14.*min(abs(car-.10),abs(2.18-car)));
      shade-=.09*exp(-125.*max(0.,border))*(1.-step(.96,max(abs(n.z),abs(n.x))));
      if(pos.x>10.655){
        float box=max(abs(pos.z+8.815)-.155,abs(car-1.193)-.488);
        shade-=.177*exp(-53.*max(box,0.));
      }
      float spot=.079*exp(-3.7*abs(refl.y-.65))+.07*edge+.022*sin(7.*refl.z);
      outRgb=vec3(1.10,.743,.503)*shade+vec3(1.,.932,.864)*spot;
    }else if(style==51.){
      // Slightly convex face, machined edge, and warmer specular return
      // from the cabin lining. The engraving remains legible at all angles.
      float gleam=.77+.142*refl.y+.037*sin(refl.z*10.+refl.x*3.);
      outRgb=vec3(1.,.979,.93)*gleam+.15*edge;
    }else if(style==54.){
      float sheen=.019+.011*sin(4.5*refl.y+refl.x);
      outRgb=vec3(.036,.054,.062)+sheen+.082*edge+max(refl.y,0.)*.057;
    }else if(style==11.){
      // Ground sheets can extend hundreds of metres. World coordinates
      // avoid saturating the 16-bit per-object texture coordinates.
      float coarse=grain(11.,pos.xz*.095,n).x;
      float fine=grain(11.,pos.xz*1.03,n).x;
      float shift=grain(2.,pos.xz*.234,n).x;
      float lightV=dot(outRgb,vec3(.25,.65,.1));
      vec3 lawn=mix(vec3(.217,.303,.130),vec3(.544,.538,.282),
                    clamp(.56+coarse*1.17+.6*shift,0.,1.));
      outRgb=mix(lawn*(.38+lightV),outRgb,.21)*(.94+fine*.65+shift*.12);
    }else if(style==19.){
      float lightV=dot(outRgb,vec3(.25,.65,.1));
      float ribbon=grain(19.,source*vec2(.52,1.44),n).x;
      float vessel=grain(4.,source*vec2(1.03,5.6),n).x;
      float honey=.30+.53*lightV+(.46*ribbon+.097*vessel)*closeup;
      // Both sides use the same local datum at the hinge. The ambient
      // shadow stays on the moving oak strip when the handle is pressed.
      vec2 latch=vec2(.834-abs(source.y),source.x-1.05);
      float rose=min(length(latch)-.027,length(latch+vec2(.0,.125))-.024);
      vec2 lever=vec2(cos(leverAngle),-sin(leverAngle));
      float pressed=length(latch-vec2(0.,-.015)-
                           lever*clamp(dot(lever,latch),.0,.13));
      float relief=.37*exp(-137.*max(.0,rose))+.129*exp(-43.*pressed);
      float glint=.062*exp(-212.*abs(rose-.006))+.024*smoothstep(-.4,.51,refl.y);
      outRgb=vec3(1.125,.805,.576)*honey*(1.-relief)+edge*.087+glint;
    }else if(style==81.){
      // Moulded rocker switch and frame. Bevel highlights separate the two.
      float x=min(abs(pos.x-11.4425),abs(pos.x-13.4025));
      float rim=max(x,abs(h-1.0725));
      float shade=.725+.082*smoothstep(1.04,1.11,h)+.126*n.y;
      shade+=.129*exp(-794.*abs(rim-.036))-.218*exp(-1073.*abs(rim-.033));
      outRgb=vec3(1.,.948,.891)*(shade+.074*edge);
    }else if(style==82.){
      float shade=.78+.10*abs(n.y)+.06*refl.y;
      outRgb=vec3(1.,.939,.869)*(shade+.079*edge);
    }else if(style==13.){
      float micro=.015*(hash(floor(pos*750.))-.5);
      float bounced=.025*smoothstep(.03,.46,h)*(1.-smoothstep(1.76,2.05,h));
      float eye=length(vec2(abs(source.x)-.382,source.y-1.556));
      float gloss=.015*smoothstep(-.53,.81,refl.y);
      outRgb+=vec3(1.,.96,.89)*(.015+micro+bounced+gloss)+.017*edge;
      outRgb*=1.-.26*exp(-207.*max(0.,eye-.011));
    }
    if(style==1.&&pos.x>=11.330&&pos.x<=13.86&&pos.z<-7.895&&pos.z>=-11.46){
      bool side=abs(n.x)>.7&&min(abs(pos.x-11.35),abs(pos.x-13.85))<.013;
      bool rear=abs(n.z)>.7&&abs(pos.z+11.45)<.014;
      if(side||rear)outRgb=mix(outRgb,stairPlaster(outRgb,boxUV,n),
                              smoothstep(7.90,8.03,-pos.z));
    }
    // Local contact at the feet of the furniture. The map is independent
    // of the UV seams in the room atlases and follows the floor and rugs.
    if(hasGround>1.5&&abs(h)<.017&&n.y>.81){
      float occlusion=texture(groundLight,(vec2(pos.x,-pos.z)+vec2(.40,2.35))/15.).r;
      outRgb*=1.-min(.43,occlusion*.67);
    }
    if(hasPlanters>.5&&studio<.5&&style==18.&&pos.y>3.55&&pos.z>.0&&n.y>.68){
      // Three independent shadows in the furnished exterior. The two
      // terraces share a texture but never sample across the party wall.
      bool west=pos.x<4.10;
      vec2 st=west?vec2(pos.x,pos.z-.50):vec2(pos.x-7.75,pos.z);
      if(st.x>=0.&&st.x<3.99&&st.y>.0){
        vec2 uv=vec2(st.x*.125+(west?0.:.5),1.-st.y*.5);
        vec3 shadow=texture(planterMap,uv).rgb;
        float density=pos.y<6.45?shadow.r:pos.y<9.35?shadow.g:shadow.b;
        outRgb*=1.-density*vec3(.304,.268,.206)*smoothstep(.34,.88,outRgb.g);
      }
    }
    if(exterior>.4&&studio<.5){
      outRgb=outsideSurface(outRgb,n,refl,boxUV,source,style,edge,dist);
    }
    #ifdef CUTAWAY
    if(studio>.5&&clipHeight<12.5&&pos.y>clipHeight-2.02){
      // A cut model is illuminated from above. Keep the underlying light
      // variation while exposing rooms such as the enclosed garages.
      vec3 finish=vec3(.89,.855,.805);
      float fill=.068;
      if(style==1.||style==30.){finish=vec3(.992,.974,.944);fill=.48;}
      if(style==2.||style==28.||style==29.||style==14.)fill=.46;
      if(pos.y<1.6&&pos.z> -6.05&&pos.z<2.10&&pos.x<14.2&&pos.x>0.){
        fill=abs(n.y)>.9?.82:.61;
        finish=vec3(.806,.767,.718)+.033*grain(2.,boxUV,n).x;
      }
      outRgb=mix(outRgb,finish,fill);
    }
    #endif
    if(style==58.)outRgb=vec3(.079,.060,.042);
    else if(isPressed>.1)outRgb=mix(outRgb,vec3(1.,.75,.26),isPressed*.6);
  }
  // Entry panel. Button centres, speaker and lens use the measured coordinates
  // of the separate pieces. A recessed bezel catches a thin crescent of light.
  if(style>=70.&&style<=74.){
    vec2 p=vec2(-pos.z-6.185,pos.y-1.42);
    vec2 q=vec2(abs(p.x)-.045,p.y-clamp(floor(p.y/.065+.5),-1.,1.)*.065);
    float d=length(q);
    float anisotropy=hash(floor(pos*vec3(16.,1700.,9.)))-.5;
    float shadowKey=.17*exp(-69.*max(0.,d-.019));
    float specular=.25*exp(-19.*abs(refl.y-.33))+.083*sin(10.*refl.y+refl.x*3.);
    if(style==70.){
      float frame=1.-smoothstep(.0,.004,abs(abs(p.x)-.094));
      float plate=.58+.16*refl.y+specular+.033*anisotropy+frame*.16;
      plate-=shadowKey+.09*exp(-45.*abs(p.y-.116));
      outRgb=vec3(.99,.961,.934)*plate;
    }else if(style==71.){
      outRgb=vec3(.066,.065,.060)+vec3(.119,.142,.159)*(.72+.4*refl.y)
        +.077*exp(-10.*abs(p.y-.24));
      outRgb+=vec3(.89,.043,.013)*(1.-smoothstep(.001,.0035,length(p-vec2(-.045,.23))));
    }else if(style==72.){
      if(p.y>.15)d=length(p-vec2(.0,.227));
      float key=.71+.13*refl.y+specular+.04*anisotropy-.22*smoothstep(.011,.019,d);
      float rim=exp(-710.*abs(d-.017));
      outRgb=vec3(.98,.955,.933)*key+vec3(.69,.86,1.)*rim*.22;
    }else if(style==73.){
      vec2 uv=p-vec2(0.,.227);
      outRgb=vec3(.044,.075,.106)+vec3(.17,.21,.23)*exp(-192.*abs(length(uv)-.010));
      outRgb+=vec3(.78,.89,.98)*(1.-smoothstep(.001,.0032,length(uv-vec2(.004,.006))));
    }else outRgb=vec3(.021,.022,.024);
  }else if(style==75.){
    float gloss=.051+.143*smoothstep(.22,.96,refl.y);
    outRgb=mix(outRgb,vec3(.106,.092,.084),.53)+.057*edge+gloss*district(refl,3.8);
  }else if(style==76.){
    float chip=grain(23.,pos.xz*4.52,n).x;
    outRgb=vec3(.157,.102,.056)*(.97+chip*1.41);
  }
  #endif
  if((edgeCount>0||liftLight.y>.0)&&exterior<.9&&opacity>.99)outRgb=portalLight(outRgb,pos,n,dist);
  float haze=smoothstep(19.,161.,dist)*.57*(1.-studio);
  displayColor=vec4(mix(outRgb,vec3(.78,.82,.86),haze),opacity);
}`;
