// Optional street-side flowers in the furnished presentation. None of the
// display meshes are walk surfaces or interactive targets.
import {Mesh,DoubleSide,RawShaderMaterial,GLSL3} from 'three';
import {propVertex} from './street-props';
const fragment=/* glsl */`
precision highp float;
precision highp int;
uniform sampler2D sunMap;
uniform float hasSun;
uniform float scarlet;
uniform sampler2D petals;
uniform vec3 cameraPosition;
flat in float kind;
in vec3 local;
in vec3 N;
in vec2 st;
in vec3 pos;
out vec4 displayColor;

void main(){
  vec3 v=normalize(cameraPosition-pos),n=normalize(N);
  const vec3 sun=vec3(-.585,.486,.650);
  vec2 ground=vec2(pos.x,-pos.z)+vec2(.585,.65)*pos.y/.486;
  vec3 shadow=texture(sunMap,(ground+vec2(25.,28.))/64.).rgb;
  float cover=mix(shadow.g,shadow.b,smoothstep(5.,7.7,pos.y))*hasSun;
  float direct=max(.0,dot(n,sun))*(1.-cover*.88);
  float unlit=.51+.105*n.y;
  vec3 color=vec3(.143,.148,.135);
  vec2 uv=st*2.-1.;
  float size=length(uv);
  bool bud=kind==6.||kind==8.;
  vec2 chart=vec2(.5*(st.x+(bud?1.:0.)),st.y);
  vec4 pigment=texture(petals,chart);
  float mask=1.;
  if(bud||kind==4.||kind==5.){
    if(pigment.a<.16)discard;
    mask=smoothstep(.16,.62,pigment.a);
  }
  float seed=.5+.5*sin(dot(local,vec3(3.47,6.3,1.82))+pos.x*18.+pos.y*6.);
  float spec=pow(max(0.,dot(normalize(v+sun),n)),34.);
  if(kind<3.){
    float stone=.945+.085*sin(local.x*462.+local.z*5.);
    color*=kind==0.?stone:1.55;
    color+=.153*spec;
    if(kind==2.)color=vec3(.104,.066,.042);
  }else if(bud){
    float variation=.548+.721*pigment.g;
    vec3 ivory=mix(vec3(.951,.686,.251),vec3(.939,.905,.826),smoothstep(.0,.44,size));
    vec3 red=mix(vec3(.428,.032,.066),vec3(.887,.128,.213),smoothstep(.08,.84,size));
    color=mix(ivory,red,scarlet)*(kind==8.?.846:1.)*variation;
    direct=abs(dot(n,sun))*.45;
    unlit=.568+.186*seed;
  }else{
    color=pigment.rgb*vec3(.924,1.,.876)*(.69+seed*.304);
    color+=spec*.126;
    if(kind==5.)color=color*vec3(.89,1.,1.23)+.013;
    if(kind==7.)color=vec3(.165,.354,.047);
    if(kind==7.)color*=.574;
    direct=.65*direct+.21*abs(dot(n,sun));
  }
  float occlusion=.642+.334*smoothstep(.935,1.19,local.z);
  occlusion+=.275*smoothstep(.185,.242,-local.y);
  vec3 light=vec3(.845,.926,1.07)*unlit+vec3(1.07,1.,.79)*direct;
  displayColor=vec4(clamp(color*light*occlusion,.013,1.),mask);
}`;

export function balconyGarden(groups,root,daylight,petals){
  const planters=[];
  for(const {geometry,type,poses} of groups){
    geometry.computeBoundingBox();
    const material=new RawShaderMaterial({
      glslVersion:GLSL3,side:DoubleSide,toneMapped:false,alphaToCoverage:true,
      uniforms:{petals:{value:petals},scarlet:{value:Number(type==='scarlet')},
        sunMap:daylight.sunMap,hasSun:daylight.hasSun},
      vertexShader:propVertex,fragmentShader:fragment,
    });
    for(const [x,y,z] of poses){
      const object=new Mesh(geometry,material);
      object.position.set(x,z,-y);
      object.userData.bounds=geometry.boundingBox.clone().translate(object.position);
      object.name='Balcony '+type;
      object.renderOrder=3;
      root.add(object);
      planters.push(object);
    }
  }
  return planters;
}
