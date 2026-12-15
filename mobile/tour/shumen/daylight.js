// World-space finishes for Шумен. These shaders are used only on the site and
// the outside of its shell. All distances are metres in the survey model.
import {streetLight} from './street-light';
export const daylight=/* glsl */`
uniform sampler2D streetMap;
uniform sampler2D sunMap;
uniform sampler2D rootMap;
uniform float hasRoots;
uniform float hasStreet;
uniform float hasSun;
float luminanceOf(vec3 c){return dot(c,vec3(.2126,.7152,.0722));}

// At equal height on the light ray, the same leaf covers the pavement,
// garage, balcony or wall. Resolve the receiver's height before filtering
// so a tree below a balcony cannot cast a shadow onto the roof.
float leafShade(){
  vec2 p=vec2(pos.x,-pos.z)+vec2(.585,.650)/.486*pos.y;
  vec2 uv=(p+vec2(25.,28.))/64.;
  float fade=1.-smoothstep(.415,.499,max(abs(uv.x-.5),abs(uv.y-.5)));
  vec3 layer=texture(sunMap,uv).rgb;
  float cover=mix(layer.r,layer.g,smoothstep(.6,3.8,pos.y));
  cover=mix(cover,layer.b,smoothstep(4.23,7.68,pos.y));
  return clamp(cover,0.,1.)*fade*(1.-smoothstep(8.13,11.86,pos.y))*hasSun;
}

// Centred, colour calibrated Poly Haven reflectance scans. Wrap only after
// calculating the footprint. Seams have no influence on the mip selector.
vec3 scan(float id,vec2 coord){
  vec2 index=vec2(mod(id,3.),floor(id/3.));
  const float size=(62./64.)/3.;
  vec2 m=(index+.5)/3.+(fract(coord)-.5)*size;
  return (textureGrad(streetMap,m,dFdx(coord)*size,dFdy(coord)*size).rgb-.5)*hasStreet;
}
float coarse(vec2 uv){return luminanceOf(scan(7.,uv));}

#ifdef GLAZING
${streetLight}
// A ray reflected by a recessed living room also sees its own balcony.
// Intersect the actual ceiling, side return, light fitting and rail before
// sampling the more distant street. All intervals are floor-relative.
vec3 balconyBounce(vec3 light,vec3 ray,float pane){
  if(pos.y<3.55||pos.z<-.4||abs(pos.x-5.7)<1.9||pos.x>11.01)return light;
  bool left=pos.x<3.80;
  float floorY=slab(pos.y);
  float limit=left?2.10:1.65;
  float back=left?.50:0.;
  float wall=left?3.65:7.75;
  float direction=left?1.:-1.;
  float height=pos.y-floorY;
  float upper=step(0.,ray.y);
  float t=abs(upper*2.7-height)/max(.0003,abs(ray.y));
  vec3 hit=pos+t*ray;
  float across=left?hit.x:10.98-hit.x;
  float side=(wall-hit.x)*direction;
  float depth=min(limit-hit.z,min(across,side));
  float covered=smoothstep(-.018,.027,min(depth,hit.z-back+.17));
  float recess=clamp(min(side,hit.z-back),0.,1.4);
  vec3 ceiling=vec3(.584,.538,.489)*(.54+.45*recess+.081*upper);
  float spot=length(hit.xz-(left?vec2(1.82,1.20):vec2(9.30,.82)));
  ceiling+=vec3(.647,.55,.473)*(1.-smoothstep(.046,.089,spot))*upper;
  vec3 result=mix(light,ceiling,covered);
  float crossing=(wall-pos.x)/(abs(ray.x)<.00001?.00001:ray.x);
  float z=pos.z+crossing*ray.z;
  if(crossing>.066&&crossing<t&&direction*ray.x>.0&&z<1.65&&z>back-.06){
    float sideZ=height+ray.y*crossing;
    float opening=smoothstep(.04,.31,min(sideZ,2.7-sideZ));
    vec3 sideLight=vec3(.525,.434,.373)*(.61+.39*opening);
    if(!left&&z>.354&&z<1.14&&sideZ<2.49)sideLight*=.37;
    result=mix(result,sideLight,1.-smoothstep(1.63,1.665,z));
  }
  // Slim aluminium cap and clear glass of the balustrade.
  float crossRail=(limit-.05-pos.z)/max(.001,ray.z);
  float railY=height+ray.y*crossRail;
  float railX=pos.x+ray.x*crossRail;
  if(railX>(left?.05:7.75)&&railX<(left?4.05:10.93)&&
     crossRail>.05&&crossRail<t&&ray.z>.02){
    float below=(1.-smoothstep(.98,1.04,railY))*smoothstep(.02,.05,railY);
    result*=1.-below*vec3(.121,.061,.041);
    result*=1.-.618*(1.-smoothstep(.009,.027,abs(railY-1.034)));
  }
  return mix(light,result,pane);
}
void outerPane(inout vec3 rgb,inout float opacity,vec3 n,vec3 v,vec3 r,
               float edge,float outside,bool railing,float dist){
  // Slight thermal bow of a double glazed unit, including a weaker reflection
  // from its second surface. The variation stays with each actual pane.
  vec2 p=vec2(abs(n.z)>.66?pos.x:-pos.z,pos.y);
  vec2 spring=sin(p*vec2(4.61,2.44)+.71*sin(p.yx*2.83));
  vec3 along=vec3(n.z,0.,-n.x);
  vec3 bump=along*spring.x+vec3(0.,spring.y,0.);
  vec3 ray=normalize(r+bump*(railing?.0023:.0063));
  float blur=.012+smoothstep(7.,32.,dist)*.52;
  float id=(pos.x<.39&&abs(n.x)>.655)?1.:(pos.x>13.79&&abs(n.x)>.655)?2.:
           (pos.z< -8.)?3.:0.;
  vec3 reflected=reflectStreet(pos,ray,id,blur,district(ray,blur));
  if(!railing){
    vec3 ref2=normalize(ray+.0065*along+vec3(0.,.004,0.));
    vec3 second=reflectStreet(pos,ref2,id,blur+.69,reflected);
    reflected=mix(reflected,second,.147);
  }
  float skyReturn=smoothstep(.325,.72,ray.y);
  reflected=mix(reflected,fromSky(ray),.357*skyReturn);
  if(!railing&&id==0.)reflected=balconyBounce(reflected,ray,.943);
  // Very bright outside, much lower exposure behind the glass. The
  // blue-green absorption is weaker in the clear tempered railings.
  vec3 white=railing?vec3(.758,.861,.848):vec3(.571,.615,.674);
  vec3 tint=max(reflected*1.126-.088,vec3(.019))*white;
  float grazing=pow(max(0.,1.-dot(n,v)),2.6);
  float lower=1.-smoothstep(2.95,3.46,pos.y);
  float unit=.5+.5*sin(p.x*1.634+cos(p.y*1.11)*1.32);
  float density=railing?.164:mix(.685+.143*unit,.649,lower);
  float alpha=mix(density,.942,grazing);
  tint+=vec3(.016,.03,.031)*(1.-grazing);
  if(railing){
    // Tempered panels meet in a clear butt joint. Keep the seal beneath
    // the real metal cap and give the polished edges a slight green bias.
    float h=pos.y-slab(pos.y);
    float span=pos.x<4.2?1.:pos.z< -9.?1.235:1.06;
    float offset=pos.x<4.2?.05:pos.z< -9.?8.53:7.75;
    float side=abs(n.x)>.68?1.:0.;
    float u=mix((pos.x-offset)/span,(pos.z-(pos.x<4.2?.5:0.))/.794,side);
    float joint=(fract(u+.5)-.5)*mix(span,.794,side);
    float seam=band(joint,.0041);
    float flash=band(joint-.005,.0027);
    float gasket=1.-smoothstep(.0,.017,min(h-.054,1.022-h));
    tint*=1.-.56*gasket;
    tint+=vec3(.003,.017,.016);
    tint=mix(tint,vec3(.084,.211,.185),seam*.844);
    tint+=vec3(.39,.455,.423)*flash;
    float polish=1.-smoothstep(.0,.06,abs(joint));
    tint+=vec3(.071,.104,.104)*polish*smoothstep(-.4,.85,ray.y);
    alpha+=clamp(.17*flash+.37*seam+.22*gasket,0.,1.-alpha);
  }else{
    // At the head the clear pane looks back into the shadow of its
    // 130 mm reveal.
    float h=pos.y-slab(pos.y);
    float head=(1.-smoothstep(.0,.14,abs(h-2.418)))*smoothstep(3.55,3.8,pos.y);
    tint*=1.-.14*head;
  }
  float sun=dot(ray,normalize(vec3(-.585,.486,.650)));
  tint+=vec3(1.,.914,.758)*(.56*pow(max(0.,sun),113.)+1.6*pow(max(0.,sun),2061.));
  rgb=mix(rgb,tint,outside);
  opacity=mix(opacity,alpha,outside);
}
#else
float westGrade(float y){
  float grade=mix(.80,.35,clamp((y+8.50)/8.,0.,1.));
  grade=mix(grade,.135,clamp((y+.50)/5.,0.,1.));
  return mix(grade,.01,clamp((y-4.50)/4.60,0.,1.));
}
float streetGrade(vec2 xy){
  // The building side of the ramp stays level at the garage thresholds
  // before dropping to the footpath. The opposite kerb has another grade.
  float y=xy.y;
  if(xy.x<.05){
    if(y>=-.5)return westGrade(y)-.002;
    return mix(.792,.348,clamp((y+2.10)/1.60,0.,1.));
  }
  float east=.35-.215*clamp((y+1.20)/5.60,0.,1.)-.065*clamp((y-10.)/3.3,0.,1.);
  if(y>11.78)return mix(.010,east,clamp((xy.x-11.8)/2.4,0.,1.));
  if(xy.x>14.13){
    if(y>1.65)return east;
    return mix(.792,.35-.215*(2.85/5.6),clamp(y/1.65,0.,1.));
  }
  return .792;
}
float perimeter(vec2 p){
  // Footprint of the three setbacks. A tight band of contact occlusion is
  // narrower than a single texel of the terrain bake.
  vec2 a=abs(p-vec2(2.05,4.85))-vec2(2.05,6.95);
  vec2 b=abs(p-vec2(7.54,5.075))-vec2(3.44,6.725);
  vec2 c=abs(p-vec2(12.59,5.90))-vec2(1.61,5.90);
  return min(length(max(a,0.)),min(length(max(b,0.)),length(max(c,0.))));
}
vec3 limestone(vec3 c,vec2 uv,float dist){
  // Individual honed 600 x 300 mm stones with alternated headers. Remap
  // the inside of a scanned block, keeping grout on the survey grid.
  vec2 id=uv/vec2(.60,.30);
  id.x+=mod(floor(id.y),2.)*.5;
  float seed=hash(vec3(floor(id),4.6));
  vec2 local=fract(id)-.5;
  const vec2 patchSize=vec2(.386,.237);
  vec2 flip=vec2(seed<.5?-1.:1.,mod(seed*2.,1.)<.5?-1.:1.);
  vec2 q=vec2(.564,.158)+patchSize*local*flip+vec2(.057,.041)*(seed-.5);
  vec2 dx=dFdx(uv)/vec2(.60,.30)*patchSize;
  vec2 dy=dFdy(uv)/vec2(.60,.30)*patchSize;
  const float size=(62./64.)/3.;
  vec3 mineral=(textureGrad(streetMap,vec2(1./6.)+(q-.5)*size,dx*size,dy*size).rgb-.5)*hasStreet;
  float cloud=coarse(uv*.74);
  vec2 g=(.5-abs(local))*vec2(.60,.30);
  float joint=min(g.x,g.y);
  float groove=band(joint,.0031);
  float bevel=band(joint-.0051,.0026);
  float lip=(g.x<g.y?local.x:-local.y);
  float height=pos.y-streetGrade(vec2(pos.x,-pos.z));
  float wear=smoothstep(0.,.36,height);
  float level=luminanceOf(c);
  float indirect=.166*(1.-smoothstep(.172,.766,level));
  c+=vec3(.93,.938,.968)*indirect;
  c*=vec3(1.019,1.015,1.009);
  c*=1.+.548*mineral+.263*cloud+.085*(seed-.5)-.225*groove+.12*lip*bevel;
  float pores=grain(1.,uv*3.1,vec3(0.)).x;
  float close=1.-smoothstep(7.,29.,dist);
  float caulk=1.-smoothstep(.0,.023,max(0.,height));
  float base=1.-smoothstep(.01,.108,height+.038*cloud);
  // Fine mineral inclusions and joint edges stop short of the rubber seal.
  c*=1.+(.23*pores-.095*(1.-wear)-.118*base-.206*caulk)*close;
  c*=vec3(1.,.992,.979)*(1.+.129*coarse(uv*vec2(.17,.254)));
  c*=1.-.064*exp(-48.*abs(pos.y-3.405));
  return c;
}
// A narrow zone of bounced light and shadow at the actual facade returns.
// The opening extents and three slab levels come from build_structure.py.
float rebate(vec2 p,vec4 opening){
  vec2 d=max(opening.xy-p,p-opening.zw);
  return min(1.,length(max(d,0.)));
}
float reveal(vec3 n,float h){
  float x=pos.x,y=-pos.z;
  if(pos.y<3.41||pos.y>12.10||abs(n.y)>.3)return 1.;
  float d=1.;
  vec2 south=vec2(x,h),side=vec2(y,h);
  if(n.z>.88){
    if(abs(y+.5)<.023){
      d=min(rebate(south,vec4(.55,.22,2.65,2.50)),rebate(south,vec4(2.65,0.,3.45,2.50)));
    }else if(abs(y+1.65)<.023)d=rebate(south,vec4(4.35,.22,7.05,2.50));
    else if(abs(y)<.023){
      d=min(rebate(south,vec4(8.82,.22,10.12,2.50)),rebate(south,vec4(8.02,0.,8.82,2.5)));
      d=min(d,rebate(south,vec4(11.60,.22,13.60,2.45)));
    }
  }else if(n.x<-.88&&abs(x)<.023){
    d=min(rebate(side,vec4(2.68,.22,3.68,2.45)),rebate(side,vec4(7.53,1.62,8.13,2.25)));
    d=min(d,rebate(side,vec4(8.9,.22,10.9,2.45)));
  }else if(n.x>.88&&abs(x-14.2)<.023){
    d=min(rebate(side,vec4(4.2,1.62,4.8,2.25)),rebate(side,vec4(6.45,.22,7.95,2.45)));
  }else if(n.z<-.88&&abs(y-11.80)<.023){
    d=rebate(south,vec4(5.29,.22,7.29,2.45));
  }
  float lip=(1.-smoothstep(.0,.013,d))*.087;
  float occlusion=(1.-smoothstep(.0,.132,d))*.046;
  float drip=(1.-smoothstep(.0,.076,d))*step(h,.22);
  return 1.+lip-occlusion-.153*drip;
}
vec3 exteriorCeiling(vec3 c,vec3 n,float h){
  if(n.y>-.84||h<2.608||pos.y<6.21)return c;
  bool left=pos.x<4.1;
  bool right=pos.x>=7.75&&pos.x<=11.00;
  bool back=right&&pos.z< -10.3;
  float outer=back?11.8:(left?2.10:1.65);
  float depth=(back?-pos.z:pos.z);
  float reach=depth-(back?10.3:(left?.5:.0));
  if((!left&&!right)||reach<0.||depth>outer+.015)return c;
  float side=left?3.65-pos.x:(back?min(pos.x-8.53,11.-pos.x):pos.x-7.75);
  float space=left&&side<0.?depth-1.65:min(reach,side);
  float margin=min(outer-depth,back?1.:(left?pos.x:10.98-pos.x));
  float d=length(pos.xz-(back?vec2(9.76,-11.04):left?vec2(1.82,1.20):vec2(9.30,.82)));
  float edge=smoothstep(.04,.63,margin);
  float gap=band(margin-.047,.0054);
  // Light rolls off towards the deep joint, with a warm return from
  // the exposed paving and a softer pool around each recessed lamp.
  c*=1.02-.066*edge-.127*(1.-smoothstep(.0,.31,space))-.29*gap;
  c+=vec3(.143,.118,.089)*exp(-9.8*d)+.052*band(margin-.038,.004);
  return c;
}
vec3 mineralRender(vec3 c,vec3 n,vec2 uv,float dist){
  float shade=1.-smoothstep(.28,.70,luminanceOf(c));
  c+=vec3(.112,.111,.117)*shade;
  float brushed=coarse(uv*vec2(.28,.506));
  float blotches=coarse(uv*.118+vec2(.08,.58));
  float grit=grain(1.,uv*3.81,vec3(0.)).x;
  float run=coarse(uv*vec2(1.23,.139)+.65);
  float top=1.-smoothstep(0.,.53,abs(pos.y-12.31));
  float amount=1.+.151*brushed+.177*blotches+.085*run-.076*top;
  // Drip grooves just below coping, soft contact under the cantilevers.
  float fromTop=12.56-pos.y;
  float eave=1.-smoothstep(.0,.05,fromTop);
  float nearest=abs(mod(pos.y-3.40+1.45,2.90)-1.45);
  float under=1.-smoothstep(0.,.115,nearest);
  float bay=1.-smoothstep(.06,.68,min(abs(pos.x-3.65),abs(pos.x-7.75)));
  amount*=1.-eave*.139-under*bay*.123;
  amount+=grit*.207*(1.-smoothstep(5.,25.,dist));
  float facing=abs(pos.x-14.2)<.03||abs(pos.x)<.03?1.:0.;
  float darker=.045*(1.-shade)*(.48+.52*facing);
  float h=mod(pos.y-3.60+.126,2.90)-.126;
  amount*=reveal(n,h);
  float edge=min(abs(h-2.70),abs(h+.20));
  float projected=step(.49,pos.z)*step(3.43,pos.y);
  float ledge=(1.-smoothstep(.0,.017,edge))*projected;
  amount+=.064*ledge;
  vec3 colour=c*amount*vec3(1.013,.998,.956)*(1.-darker);
  return exteriorCeiling(colour,n,h);
}
vec3 paving(vec3 c,vec2 source,float style,float dist){
  vec2 street=pos.xz;
  float id=style==6.?1.:style==20.?2.:3.;
  float size=id==1.?2.50:id==2.?1.80:2.45;
  vec3 chips=scan(id,source/size);
  float dust=coarse(street*.18);
  float fine=luminanceOf(scan(5.,street*.81));
  // The atlas encodes large scale energy and recesses. Keep the
  // reflectance of each stone independent of its sun visibility.
  vec3 slab=style==21.?vec3(.673,.65,.617):style==6.?vec3(.769,.71,.64):vec3(.69,.65,.602);
  c=mix(slab,c*1.11+.111,.363);
  if(style==6.){
    // Occasional wheel tracks and worn colour near the garage entrances.
    vec4 delta=abs(abs(pos.x-vec4(2.06,5.75,9.12,12.58))-.766);
    float wheel=min(min(delta.x,delta.y),min(delta.z,delta.w));
    float wear=(1.-smoothstep(.024,.219,wheel+dust*.22))*smoothstep(-.4,.4,pos.x)*
           smoothstep(-1.,1.,pos.z)*(1.-smoothstep(4.,8.,pos.z));
    c*=1.-.092*wear;
  }
  float edge=min(abs(pos.x+4.40),abs(pos.z-9.60));
  if(style==21.)edge=min(abs(pos.x+7.),abs(pos.x+14.13));
  float lip=1.-smoothstep(.011,.096,edge+.11*dust);
  float weathering=.268*coarse(street*vec2(.396,.305))+.177*dust;
  float micro=1.-smoothstep(3.,16.,dist);
  if(style!=21.){
    float wall=perimeter(vec2(pos.x,-pos.z));
    float seam=1.-smoothstep(.006,.026,wall+.017*fine);
    float joint=1.-smoothstep(.0,.21,wall+.064*weathering);
    c*=1.-.317*seam-.162*joint;
  }
  // Aggregate in the gaps remains dark even when the hard faces catch sun.
  float recess=1.-smoothstep(-.278,-.029,luminanceOf(chips));
  return c*(1.+.84*chips+weathering+.48*micro*fine-.212*lip-.085*recess);
}
vec3 bitumen(vec3 c,vec2 p,float style,float edge,float dist){
  vec2 uv=pos.xz;
  float road=style==22.?1.:0.;
  float noise=coarse(uv*.12);
  float dust=coarse(uv*vec2(.42,.083)+.47);
  vec3 weather=scan(5.,uv*vec2(.213,.254));
  vec3 grains=scan(4.,p/6.26);
  float detail=1.-smoothstep(3.,21.,dist);
  float ca=abs(pos.x+10.55);
  float curb=3.48-ca;
  float track=1.-smoothstep(.1,.52,abs(abs(ca-1.74)-.777)+dust*.33);
  float side=(1.-smoothstep(.07,.59,curb+dust*.63))*road;
  float falloff=smoothstep(.04,.331,luminanceOf(c));
  // Recover the diffusely lit aggregate even in the block's shadow.
  vec3 dry=mix(vec3(.553,.532,.507),vec3(.415,.403,.395),road);
  c=mix(dry,c+.173,.378);
  c*=1.+.36*weather+.65*grains+.235*dust+.26*noise-.074*track*road;
  c+=vec3(.045,.044,.043)*edge*(.51+.49*falloff);
  if(side>.005){
    vec3 grit=scan(8.,uv*.42);
    c=mix(c,(grit+.29)*vec3(1.16,1.04,.826),side*clamp(.358+1.16*dust,0.,.716));
    c*=.77+.23*smoothstep(.0,.11,curb);
  }
  float crumb=luminanceOf(scan(5.,uv*.96));
  c+=crumb*.31*detail;
  return c;
}
vec3 lawn(vec3 c,vec2 p){
  float height=coarse(p*.1);
  float drought=coarse(p*.033+.57);
  vec3 turf=scan(6.,p*.176);
  float blades=luminanceOf(scan(6.,p*.675));
  vec3 gravel=scan(8.,p*.41+height*.09);
  float amount=clamp(.31+height*.812+drought*1.65+turf.r*.726,.01,.956);
  vec3 color=mix(vec3(.26,.375,.138),vec3(.595,.505,.313),amount);
  float brightness=luminanceOf(c);
  return color*(.473+1.22*brightness)*(1.+turf+gravel*.615+blades*.489+height*.294);
}
vec3 outsideSurface(vec3 c,vec3 n,vec3 refl,vec2 uv,vec2 source,float style,float edge,float dist){
  vec2 xy=vec2(pos.x,-pos.z);
  if(hasStreet<.5){
    // A missing colour texture is independent of the light bake. Preserve
    // the original geometry, shadowing and contact on a failed transfer.
    if(hasGround>.5&&n.y>.69&&pos.y<1.46&&
       (style==11.||style==6.||style==8.||style==12.||(style>=20.&&style<=23.))){
      vec2 uv=(vec2(pos.x,-pos.z)+vec2(25.,28.))/64.;
      float fade=1.-smoothstep(.415,.499,max(abs(uv.x-.5),abs(uv.y-.5)));
      vec3 shade=texture(groundLight,uv).rgb*fade;
      float sunLoss=1.-(1.-shade.r)*(1.-leafShade());
      if(style==11.)c*=(1.-vec3(.316,.295,.186)*sunLoss)*(1.-.54*shade.g);
      else c*=1.-.076*sunLoss-.112*shade.b-.42*shade.g;
    }
    return c;
  }
  bool adjacent=exterior>.9;
  bool stone=style==7.;
  bool skin=style==1.&&(pos.x<.138||pos.x>14.061||pos.z>-.12||pos.z< -11.661||pos.z< -11.3&&pos.x>8.3&&pos.x<11.15);
  bool finish=stone||skin||style==83.||style==91.||style==92.;
  if(!adjacent&&!finish)return c;
  float shadow=leafShade();
  float before=luminanceOf(c);
  if(stone)c=limestone(c,source,dist);
  else if(skin)c=mineralRender(c,n,uv,dist);
  else if(style==6.||style==20.||style==21.)c=paving(c,source,style,dist);
  else if(style==8.||style==22.)c=bitumen(c,source,style,edge,dist);
  else if(style==11.)c=lawn(c,xy);
  else if(style==12.){
    float seam=abs(fract(pos.z+.50)-.5);
    float chip=luminanceOf(scan(5.,pos.xz*1.34));
    c=(c+.035)*(1.+.52*chip+.364*coarse(pos.xz*.61)-.39*band(seam,.007));
  }else if(style==83.){
    vec3 coat=district(refl,4.2);
    float highlight=.5+.5*refl.y;
    c+=coat*(.032+edge*.091)+vec3(.968,.985,.99)*(.011+.031*highlight);
    float slat=fract((pos.y-.85)*10.);
    float rib=abs(slat-.5);
    float width=fwidth(pos.y)*10.;
    float roll=1.-smoothstep(.071,.451,width);
    float along=sin(pos.x*1.07+refl.x*3.1)*.52+.48;
    float sheen=(.77+.23*along)*(.48-slat);
    float crown=1.-smoothstep(.013,.085,abs(rib-.304));
    float shade=1.-smoothstep(.011,.096,3.05-pos.y);
    vec4 delta=abs(pos.x-vec4(2.05,5.65,9.13,12.44))-vec4(1.45,1.45,1.45,1.36);
    float jamb=1.-smoothstep(.0,.113,min(min(abs(delta.x),abs(delta.y)),min(abs(delta.z),abs(delta.w))));
    float glint=smoothstep(.034,.482,refl.y)*smoothstep(.0,.61,along);
    c+=vec3(.070,.075,.078)*(.57*sheen+.31*crown+.455*glint)*roll;
    float stain=coarse(uv*vec2(.73,.216));
    c*=1.+.138*stain*(1.-smoothstep(.88,1.52,pos.y));
    c*=1.+.154*coarse(uv*vec2(.213,1.84))-.19*jamb-.134*shade;
    c*=1.-.17*(1.-smoothstep(.804,.864,pos.y));
  }else if(style==39.){
    float deposit=coarse(uv*.108);
    float runs=coarse(uv*vec2(.394,.07)+.25);
    float dust=coarse(uv*vec2(.52,.46));
    float weather=.7-.36*smoothstep(1.,15.,pos.y);
    c*=vec3(1.012,.992,.962)*(1.+weather*(.778*deposit+.64*runs+.78*dust));
  }
  // Diffuse sky fill is cooler in the penumbra; only the direct sun is
  // occluded. The baked shadows of the neighbouring blocks already carry
  // part of this loss, so avoid multiplying those edges twice.
  if(adjacent&&hasGround>.5&&pos.y<1.46&&n.y>.69&&
     (style==11.||style==6.||style==8.||style==12.||(style>=20.&&style<=23.))){
    vec2 sampleUV=(xy+vec2(25.,28.))/64.;
    float fade=1.-smoothstep(.414,.5,max(abs(sampleUV.x-.5),abs(sampleUV.y-.5)));
    vec3 light=texture(groundLight,sampleUV).rgb*fade;
    float obscured=1.-(1.-light.r)*(1.-shadow);
    float ambient=max(.096,1.-.612*light.g-.33*light.b);
    if(style==11.||style==23.)ambient*=1.-hasRoots*fade*texture(rootMap,sampleUV).r;
    float radius=max(abs(sampleUV.x-.5),abs(sampleUV.y-.5));
    if(radius>.308&&hasRoots>.5){
      vec2 broadUV=(xy+vec2(89.,92.))/192.;
      vec2 distant=texture(rootMap,broadUV).gb;
      float farFade=1.-smoothstep(1.33,1.495,radius);
      float blend=smoothstep(.308,.443,radius);
      obscured=mix(obscured,distant.r*farFade,blend);
      ambient=mix(ambient,1.-.718*distant.g*farFade,blend);
    }
    float sun=1.-obscured;
    float glitter=pow(max(0.,dot(refl,normalize(vec3(-.585,.486,.650)))),17.);
    c*=ambient*(1.-vec3(.434,.383,.305)*obscured);
    c+=sun*glitter*vec3(.152,.136,.111);
    if(style==6.||style==20.)c*=vec3(1.019,1.003,.969);
    return c;
  }
  float sunFacing=smoothstep(.01,.37,dot(n,normalize(vec3(-.585,.486,.650))));
  float direct=smoothstep(.13,.5,before);
  if(style==11.)direct=.75;
  if(style==83.)direct=.52;
  if(style==8.||style==22.)direct=.37+.63*smoothstep(.16,.403,before);
  if(style==35.||style==86.||style==85.)direct=.11;
  float visible=shadow*sunFacing*(.058+.942*direct);
  if(stone||skin){
    float bounce=.022*smoothstep(-.84,.93,n.x)*direct;
    c+=vec3(.994,.939,.917)*bounce;
  }
  return c*(1.-vec3(.439,.381,.29)*visible);
}
#endif
`;
