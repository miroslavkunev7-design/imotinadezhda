// Coated metal and glass share local metre coordinates, even on a slope.
// Keep moving reflections out of the baked diffuse atlas. A single small
// probe is shared with the windows of the building.
export const vehicleFragment=/*glsl*/`
precision highp float;
precision highp int;
uniform vec3 cameraPosition;
uniform sampler2D environment;
flat in vec4 kind;
in vec2 tile;
in vec2 original;
in vec3 surface;
in vec3 pos;
in vec3 N;
out vec4 displayColor;

float edge(float d,float w,float pixel){
  float halfPixel=max(pixel*.58,.0005);
  return min(1.,w/halfPixel)*(1.-smoothstep(max(0.,w-halfPixel),w+halfPixel,abs(d)));
}
vec3 coating(vec3 r,float gloss){
  vec2 uv=vec2(.5+atan(r.x,-r.z)*.15915494,.5+asin(clamp(r.y,-1.,1.))*.31830989);
  return textureLod(environment,uv,gloss).rgb;
}
void main(){
  float x=(tile.x-.5)*5.,y=(tile.y-.5)*2.5,h=original.x/16.;
  float ax=abs(x),ay=abs(y);
  vec3 n=normalize(N), eye=cameraPosition-pos, v=normalize(eye);
  float dist=length(eye);
  float px=max(max(fwidth(x),fwidth(y)),fwidth(h));
  float style=floor(kind.y+.5);
  float yaw=kind.w*6.28318530718;
  vec3 lateral=vec3(-sin(yaw),0.,-cos(yaw));
  float side=abs(dot(n,lateral));
  float axle=x<0.?-1.36:1.31;
  vec2 hub=vec2(x-axle,h-.316);
  float radius=length(hub);
  // Add a small crown to the lower door panels and the rolled lip
  // around the wheel arch. The sill turns away from the sky.
  if(style==36.&&h<.97&&ay>.78){
    float sidePanel=side*smoothstep(.78,.89,ay);
    n=normalize(n+vec3(0.,sidePanel*(.17*(h-.55)+.09*tanh((h-.705)*48.)
              -.32*(1.-smoothstep(.20,.32,h))+.12*edge(radius-.397,.017,.025)),0.));
  }
  vec3 r=reflect(-v,n);
  float grazing=pow(1.-clamp(dot(n,v),0.,1.),3.);
  vec3 sun=normalize(vec3(-.585,.486,.650));
  float spec=pow(max(0.,dot(r,sun)),195.);
  float diffusion=max(0.,dot(sun,n));
  float hemi=.64+.29*n.y+.20*diffusion;
  vec3 probe=coating(r,(style==37.?.32:1.14)+smoothstep(4.,39.,dist)*1.85);
  vec3 c;
  if(style==36.){
    vec3 paint=vec3(kind.x/255.,kind.z,surface.z);
    float ambient=smoothstep(.17,.95,h);
    c=paint*(hemi+.065*ambient);
    vec3 reflected=mix(probe,vec3(.49,.48,.45),.61*(1.-smoothstep(-.55,-.05,r.y)));
    c=mix(c,reflected,.086+.35*grazing);
    c+=(reflected-.46)*(.126+.012*n.y)+.60*spec;
    c*=.81+.19*smoothstep(.17,.49,h);
    if(h<.95&&h>.19){
      float seam=0.;
      if(ay>.82&&ax<1.6){
        float bend=.042*pow(2.*h-1.,2.);
        float d=min(abs(x+.211-bend),abs(x-.882+bend));
        float back=-.91-.385*smoothstep(.38,.875,h);
        d=min(d,abs(x-back));
        d=min(d,max(abs(x)-.871,abs(h-.258)));
        seam=edge(d,.0045,px);
        c*=1.-.33*edge(radius-.368,.012,px);
        c+=.072*edge(radius-.389,.005,px);
        c+=.10*edge(h-.731,.005,px)-.07*edge(h-.721,.008,px);
        float pull=length(vec2(min(abs(x+.04),abs(x+1.12)),(h-.800)*2.25));
        c*=1.-.33*(1.-smoothstep(.028,.12,pull));
      }
      if(ax>1.75){
        float d=min(abs(h-(x<0.?.538:.494)),abs(ay-(x<0.?.64:.70)));
        seam=max(seam,edge(d,.004,px)*smoothstep(1.82,2.1,ax));
      }
      c*=1.-.75*seam;
    }
  }else if(style==37.){
    vec3 cabin=vec3(.054,.078,.099)+.041*smoothstep(.85,1.45,h);
    vec3 glass=probe*vec3(.69,.80,.85);
    c=mix(cabin,glass,.44+.43*grazing+.12*n.y);
    c+=.9*spec;
  }else if(style==98.){
    c=vec3(.043,.052,.061)*hemi+probe*(.057+.18*grazing);
    if(x>2.09&&h<.685&&ay<.43)c*=.63+.19*cos(y*242.)*step(px,.024);
    if(ay>.85&&radius<.186){
      c+=.116*edge(radius-.142,.027,px);
      c+=.35*(1.-smoothstep(.03,.039,radius))+.13*edge(radius-.048,.0035,px);
    }
  }else if(style==99.){
    c=vec3(.51,.54,.565)*hemi+probe*.35+.23*grazing+.5*spec;
    if(radius<.23){
      float spoke=cos(11.*atan(hub.y,hub.x)-.856);
      c*=.72+.08*spoke+.15*edge(radius-.204,.005,px);
    }
    if(x>2.105&&h<.675&&h>.545)c*=.66;
    if(ax>2.15&&ay<.202&&abs(h-.478)<.020){
      float bar=smoothstep(-.4,.1,cos((y+.015)*118.));
      c=mix(vec3(.59,.59,.56),vec3(.21,.213,.22),mix(bar,.52,smoothstep(.021,.05,px)));
    }
  }else if(style==100.||style==101.){
    float u=ay-(x>0.?.61:.535);
    float z=(h-.739)-.07*(ay-.47);
    float lens=length(vec2(u,z*1.28));
    float led=edge(z+.022,.009,px);
    float ring=edge(lens-.050,.012,px)+edge(lens-.025,.005,px);
    if(style==101.)c=vec3(.35,.027,.021)+vec3(.29,.063,.029)*(ring+led);
    else c=vec3(.39,.42,.46)+vec3(.24,.25,.26)*ring+.38*led;
    c+=probe*.205+.30*spec+.026*cos(z*380.)*step(px,.016);
  }else if(style==102.){
    c=vec3(.096,.099,.11)*(.83+.32*n.y+.21*diffusion);
    c+=.026*edge(radius-.238,.004,px)+.022*edge(radius-.289,.003,px);
    c*=.56+.44*smoothstep(0.,.11,h);
  }else{
    c=vec3(.86,.87,.86)*(.92+.08*n.y);
    if(abs(h-.478)<.059&&ay<.243){
      float rule=min(.24-ay,.056-abs(h-.478));
      c*=1.-.85*edge(rule,.006,px);
      if(y*sign(x)>.202)c=vec3(.11,.23,.46);
    }
  }
  // Blend the lamp surrounds into the curved wing. Slim connecting
  // strips sit just above the bumper and below the main lenses.
  if(ax>1.64&&style!=102.){
    float end=x>0.?1.:-1.;
    float lateralLamp=ay-.24*min(0.,ax-2.1);
    float d=clamp((lateralLamp-.29)*1.7,0.,1.);
    float z=h-.737-.021*d;
    float cap=.048+.011*d;
    float box=max(max(.30-lateralLamp,abs(z)-cap),1.78+.104*pow(abs(z-.025)*11.,2.)-ax);
    float fade=1.-smoothstep(-.002,.006+.26*px,box);
    if(box<.012+.4*px&&h>.615&&h<.89){
      float edgeGloss=edge(box,.004,px);
      float strip=edge(z+.018,.0075,px);
      if(end<0.){
        float bars=.5+.5*cos((lateralLamp+ax*.40)*189.)*(1.-smoothstep(.021,.048,px));
        vec3 tail=vec3(.38,.019,.018)+vec3(.21,.027,.014)*bars+.071*probe;
        tail+=vec3(.30,.03,.016)*edge(z-.014,.017,px);
        tail+=vec3(.14,.17,.17)*strip*(1.-smoothstep(.43,.59,lateralLamp));
        c=mix(c,tail,fade);
      }else{
        float cell=min(abs(lateralLamp-.467),abs(lateralLamp-.616));
        float circle=length(vec2(cell,(z-.011)*1.27));
        float ring=edge(circle-.040,.010,px)+.46*edge(circle-.024,.006,px);
        vec3 lamp=vec3(.118,.14,.164)+probe*.32+vec3(.34,.355,.37)*ring;
        lamp+=.31*strip+.17*edge(z-.038,.005,px);
        c=mix(c,lamp,fade);
      }
      c*=1.-.55*edgeGloss;
    }
    if(h<.51&&h>.18&&style==36.){
      float bumper=edge(h-.448,.004,px)*smoothstep(.42,.72,ay);
      c*=.89+.11*smoothstep(.28,.435,h)-.56*bumper;
      c+=.051*edge(h-.459,.003,px);
    }
  }
  float haze=smoothstep(19.,161.,dist)*.57;
  displayColor=vec4(mix(clamp(c,.018,1.),vec3(.78,.82,.86),haze),1.);
}`;
