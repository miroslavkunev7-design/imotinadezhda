// Parked cars share local meshes and the street's lighting. The cabin glass,
// clear coat, wheel inserts and lamps all respond to the moving observer.
import {Mesh,DoubleSide,RawShaderMaterial,Vector3,GLSL3} from 'three';
import {streetLight} from './street-light';
import {propVertex} from './street-props';
const fragment=/* glsl */`
precision highp float;
precision highp int;
uniform sampler2D environment;
uniform sampler2D sunMap;
uniform float hasSun;
uniform float estate;
uniform vec3 paint;
uniform vec3 cameraPosition;
uniform mat4 modelMatrix;
flat in float kind;
in vec3 local;
in vec2 st;
in vec3 N;
in vec3 pos;
out vec4 displayColor;

float edge(float d,float w,float pixel){
  float aa=max(.0006,pixel*.57);
  return min(1.,w/aa)*(1.-smoothstep(max(.0,w-aa),w+aa,abs(d)));
}
float sq(float t){return t*t;}
float box(vec2 p,vec2 size,float r){
  vec2 d=abs(p)-size+r;
  return length(max(d,vec2(0.)))+min(0.,max(d.x,d.y))-r;
}
${streetLight}
vec3 sky(vec3 r,float gloss){
  // Finite street width keeps foliage and walls attached to the street.
  vec3 ray=normalize(r+.024*(pos-modelMatrix[3].xyz));
  vec2 uv=vec2(.5+atan(ray.x,-ray.z)*.15915494,.5+asin(clamp(ray.y,-1.,1.))*.31830989);
  vec3 env=textureLod(environment,uv,gloss).rgb;
  // The windscreens see the shop, the garage row and the sky. Use the
  // same parallax as the facade glass and let the clear coat blur the
  // secondary reflection. Do not copy the car into its own reflection.
  if(hasBounce>.5){
    float facing=r.x>.0?4.:1.;
    if(pos.x>12.)facing=r.z<-.24?5.:r.x<0.?1.:2.;
    vec3 bounced=reflectStreet(pos,r,facing,min(3.49,gloss+.49),env);
    float weight=(.42+.41*smoothstep(-.16,.52,r.y))*(1.-smoothstep(.59,.86,r.y));
    env=mix(env,bounced,weight);
  }
  env=mix(vec3(.432,.417,.409),env,smoothstep(-.54,-.055,r.y));
  return max(vec3(.012),env*1.145-.103);
}
void main(){
  float x=local.x,y=local.y,z=local.z;
  float ax=abs(x),ay=abs(y);
  vec3 eye=cameraPosition-pos;
  float dist=length(eye);
  vec3 v=normalize(eye);
  vec3 n=N/max(.001,length(N));
  if(dot(n,v)<0.)n=-n;
  float px=max(max(fwidth(z),fwidth(y)),fwidth(x));
  float nv=clamp(dot(n,v),0.,1.);
  vec3 r=reflect(-v,n);
  vec3 sun=normalize(vec3(-.585,.486,.650));
  vec2 ground=vec2(pos.x,-pos.z)+vec2(.585,.65)*pos.y/.486;
  float cover=texture(sunMap,(ground+vec2(25.,28.))/64.).r*hasSun;
  float light=(1.-cover*.82)*(pos.x< -6.?.34:1.);
  float lambert=max(0.,dot(n,sun))*light;
  float spec=pow(max(0.,dot(r,sun)),254.)*light;
  float edgeLight=pow(1.-nv,3.);
  vec3 film=sky(r,.48+1.53*smoothstep(3.,34.,dist));
  float hemi=.635+.304*n.y+.344*lambert;
  vec3 c=paint*(hemi+.05);
  vec3 env=sky(r,2.+1.2*smoothstep(3.,34.,dist));
  float ambient=.64+.36*smoothstep(.15,.64,z);
  float pearl=smoothstep(.376,.56,min(paint.r,paint.g));
  c=mix(c,env,.095+.479*edgeLight);
  c+=(film-.413)*(.19+.055*n.y-.067*pearl)+1.43*spec;
  // Uneven daylight on a painted clear coat. The primary highlight
  // follows the shoulder; diffuse paint softens the reflection below.
  c+=vec3(.895,.956,1.)*.031*pow(max(0.,r.y),4.);
  c*=1.-.131*pearl*(1.-.35*n.y);
  c*=1.-.136*cover*(.8+.2*n.y);
  c+=vec3(.041,.032,.019)*smoothstep(.77,1.42,z);
  c*=ambient;

  if(kind==10.||kind==11.){
    float t=st.x*9.;
    float q=st.y;
    bool side=kind==11.;
    float window;
    if(side){
      float a=mix(2.07,1.58,estate)+.32*sq(1.-q);
      float b=8.61-.85*sq(1.-q);
      float low=.125+(t-4.9)*(t-4.9)*.003;
      window=min(min(.831-q,q-low)*.43,min(t-a,b-t)*.24);
    }else{
      float front=min(t-6.49,8.69-t);
      float rear=min(t-.644,2.16-t);
      window=min(max(front,rear)*.305,(.926-q)*.62);
    }
    if(window>-.015){
      vec3 frame=vec3(.035,.037,.039)+film*.124;
      vec3 view=normalize(transpose(mat3(modelMatrix))*v);
      // Place seat backs and head restraints behind the glazing, with
      // the correct parallax when passing alongside the car.
      vec3 at=local-vec3(view.x,-view.z,view.y)*(.364/max(.33,nv));
      float seat=min(abs(at.x+.021),abs(at.x+.944));
      if(!side)seat=abs(abs(at.y)-.381);
      float occupancy=min(box(vec2(seat,at.z-.827),vec2(.23,.209),.063),
                          box(vec2(seat,at.z-1.159),vec2(.119,.086),.037));
      float interior=smoothstep(-.027,.023,occupancy);
      float brightness=.57+.43*smoothstep(-.973,-.32,x);
      vec3 cabin=mix(vec3(.042,.041,.045),vec3(.102,.121,.118)+.031*n.y,interior)*brightness;
      vec3 pane=mix(cabin,film*vec3(.72,.839,.914),.401+.39*edgeLight+.12*n.y);
      pane+=spec*.8;
      if(side){
        float post=min(abs(t-5.01)*.595,abs(t-3.65)*.66+.03*estate);
        if(estate>.5)post=min(post,abs(t-3.77)*.51+.016);
        pane=mix(frame+.031*film,pane,smoothstep(.036,.039+px,post));
        pane*=1.-.48*edge(post-.042,.004,px);
      }
      vec3 rim=mix(frame,pane,smoothstep(.014,.019+px,window));
      if(side)rim+=.25*edge(window-.001,.0035,px);
      c=mix(c,rim,smoothstep(-.006-px,-.002+px,window));
    }
  }else if(kind==0.){
    float well=length(vec2(x-(x<0.?-1.36:1.31),z-.319));
    if(ay>.786&&z<.935&&ax<1.735){
      float rear=-1.227+.315*(1.-smoothstep(.41,.881,z));
      float front=.952-.117*smoothstep(.21,.79,z);
      float seam=min(abs(x-rear),min(abs(x+.208-.035*sq(2.*z-1.)),abs(x-front)));
      if(well<.371)seam=.1;
      if(x>-.938&&x<.89)seam=min(seam,abs(z-.231));
      c*=1.-.791*edge(seam,.004,px);
      c*=1.-.35*edge(well-.373,.009,px);
      c+=.079*edge(well-.395,.006,px);
      c+=.054*edge(z-.732+.028*x,.004,px);
      c*=.93+.07*smoothstep(.231,.49,z);
    }
    if(x>1.17&&z>.791){
      float ridge=ay-(.602+.074*(x-1.72));
      c+=.077*edge(ridge,.017,px)-.107*edge(ridge-.013,.012,px);
      c*=1.-.685*edge(ay-.701+.052*(x-1.72),.003,px);
    }
    if(ax>1.699&&z>.14&&z<.985){
      float front=step(.0,x);
      float around=ay+max(0.,2.05-ax)*.384;
      float baseline=mix(.726,.688,front)+.099*(around-.486);
      float h=z-baseline;
      float tip=1.-smoothstep(.804,.982,around);
      float d=max(abs(h)-(.047+.038*tip),max(.31-around,1.746-ax));
      d=max(d,max((around-.786)*.16-h-.061,abs(h)*.74+.274-around));
      d=max(d,z-(.774+.021*tip));
      if(d<px*1.5){
        float shade=1.-smoothstep(-.001,.013,d+.009);
        vec3 lens;
        if(front>.5){
          float cell=length(vec2(min(abs(around-.466),abs(around-.653)),h-.008));
          float projector=edge(cell-.047,.012,px)+edge(cell-.022,.003,px);
          float runner=edge(h+.033,.007,px)+edge(h-.049,.006,px);
          float mask=.26+.74*smoothstep(.285,.466,around);
          lens=vec3(.066,.081,.11)+.321*film+.306*projector*mask+runner*.372*mask;
          lens+=.101*exp(-689.*sq(cell))+.12*edge(cell-.064,.003,px);
          lens+=vec3(.31,.16,.02)*edge(around-.815,.024,px);
        }else{
          float row=.5+.5*cos((around+ax*.422)*286.);
          float led=edge(h-.024,.019,px)+.84*edge(h+.02,.011,px);
          lens=vec3(.253,.017,.024)+film*.123+vec3(.345,.061,.041)*(led+.21*row);
          lens+=.42*edge(h+.048,.009,px)*tip*(1.-smoothstep(.49,.65,around));
        }
        lens*=.48+.52*shade;
        c=mix(c,lens,1.-smoothstep(-px,px,d));
        c*=1.-.67*edge(d,.004,px);
      }
      if(x>2.005){
        float gap=box(vec2(ay,z-.619),vec2(.373,.106),.046);
        gap=min(gap,box(vec2(ay,z-.296),vec2(.49,.075),.03));
        gap=min(gap,box(vec2(ay-.663,z-.333),vec2(.094,.064),.021));
        float lines=cos(z*235.)*.5+.5;
        vec3 mesh=vec3(.039,.042,.043)+lines*.054;
        mesh+=edge(gap+.008,.005,px)*.287;
        mesh+=edge(z-.336,.013,px)*smoothstep(.55,.617,ay)*.468;
        c=mix(c,mesh,1.-smoothstep(-px,px,gap));
      }
      if(x< -2.01){
        float gate=box(vec2(ay,z-.81),vec2(.613,.378),.17);
        c*=1.-.807*edge(gate,.0045,px);
        c+=.19*edge(z-.424,.006,px)*(1.-smoothstep(.52,.61,ay));
        float profile=box(vec2(ay-.654,z-.359),vec2(.11,.018),.014);
        c=mix(c,vec3(.404,.024,.021)+film*.083,1.-smoothstep(-px,px,profile));
      }
      float bumper=mix(.26,.205,front)+.013*ay;
      c=mix(vec3(.053,.054,.064)+.049*film,c,smoothstep(bumper,bumper+.011,z));
      c*=1.-.52*edge(z-.412,.0036,px);
    }
  }else if(kind==1.){
    float radius=length(vec2(x-(x<0.?-1.36:1.31),z-.319));
    float rubber=.082+.03*hemi+.015*sin(radius*714.);
    rubber+=.031*edge(radius-.254,.006,px)+.019*edge(radius-.292,.003,px);
    c=vec3(.94,.974,1.)*rubber*(.399+.601*smoothstep(.014,.117,z));
  }else if(kind==2.||kind==3.){
    c=vec3(.041,.046,.048)*hemi+.074*film;
    if(kind==3.)c+=.061*hemi;
  }else if(kind==4.||kind==5.){
    c=vec3(.957,.978,1.)*(.44*hemi+.107*edgeLight)+.411*film+spec;
    if(kind==5.)c*=.48;
  }else if(kind==6.)c=.497+.52*film;
  else if(kind==7.){
    c=vec3(.82,.823,.814)*(.811+.251*hemi);
    float side=y*sign(x);
    if(side<-.214)c=vec3(.084,.165,.37);
    else if(abs(st.y-.5)<.292&&abs(y)<.202){
      // A deliberately defocused registration with no legible text.
      float p=sin(y*141.+.93*cos(z*166.))+cos(201.*y-.5*sin(z*349.));
      float ink=.485+.115*sin(213.*y)+.137*p+.103*cos(291.*z);
      c*=mix(ink,.52,smoothstep(.009,.027,px));
    }
  }else if(kind==12.)c=film*.89;
  float tyreD=abs(x-(x<0.?-1.36:1.31));
  float shadow=(1.-smoothstep(.157,.468,tyreD))*(1.-smoothstep(.071,.20,z));
  c*=1.-.198*shadow;
  c*=1.-.124*cover;
  c*=1.-.32*(1.-smoothstep(.0,.181,z));
  displayColor=vec4(mix(clamp(c,.013,1.),vec3(.78,.82,.86),smoothstep(19.,161.,dist)*.57),1.);
}`;

export function parkedCars(groups,root,observer,daylight){
  for(const {geometry,type,poses} of groups)for(const {location,yaw,slope,color} of poses){
    const value=parseInt(color.slice(1),16);
    const paint=new Vector3(value>>16,(value>>8)&255,value&255).multiplyScalar(1/255);
    const material=new RawShaderMaterial({
      glslVersion:GLSL3,side:DoubleSide,toneMapped:false,
      uniforms:{environment:{value:observer},paint:{value:paint},estate:{value:Number(type==='estate')},
        sunMap:daylight.sunMap,hasSun:daylight.hasSun,
        bounceMap:daylight.bounceMap,hasBounce:daylight.hasBounce},
      vertexShader:propVertex,fragmentShader:fragment,
    });
    const object=new Mesh(geometry,material);
    const [x,y,z]=location;
    object.position.set(x,z,-y);
    object.rotation.set(0,yaw*Math.PI/180,Math.atan(slope||0),'YZX');
    if(type==='estate')object.scale.x=1.066;
    object.name='parked-'+type;
    object.renderOrder=6;
    root.add(object);
  }
}
