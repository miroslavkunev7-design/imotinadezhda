// Street planting. Root positions come from the uppermost terrain triangles
// and are never navigation surfaces. Camera motion does not reorient them.
import {DoubleSide,InstancedMesh,Object3D,ShaderMaterial} from 'three';
const vertexShader=/* glsl */`
attribute float finish;
uniform sampler2D sunMap;
uniform sampler2D groundLight;
uniform float hasSun;
uniform float hasGround;
varying vec3 tint;
void main(){
  mat4 world=modelMatrix*instanceMatrix;
  vec3 pos=(world*vec4(position,1.)).xyz;
  vec3 size=vec3(dot(world[0].xyz,world[0].xyz),dot(world[1].xyz,world[1].xyz),dot(world[2].xyz,world[2].xyz));
  vec3 n=normalize(mat3(world)*(normal/size));
  const vec3 sun=vec3(-.585,.486,.650);
  vec2 ground=(vec2(pos.x,-pos.z)+vec2(25.,28.))/64.;
  vec2 ray=ground-sun.xz*pos.y/sun.y/64.;
  float fade=1.-smoothstep(.418,.5,max(abs(ground.x-.5),abs(ground.y-.5)));
  float branches=texture2D(sunMap,ray).r*hasSun;
  vec3 pavement=texture2D(groundLight,ground).rgb*hasGround;
  float shadow=mix(1.,(1.-branches)*(1.-pavement.r),fade);
  float bot=.316+.684*smoothstep(-.012,.634,position.y);
  float seed=.5+.5*sin(dot(world[3].xz,vec2(6.7,31.76)));
  float sky=.53+.146*n.y+.20*position.y;
  float sunny=(.394+.536*abs(dot(n,sun)))*shadow;
  float herb=clamp(uv.x*1.21,.016,.638);
  vec3 green=mix(vec3(.416,.641,.19),vec3(.88,.85,.39),seed);
  if(finish==3.){
    green*=vec3(.829,.9,.946);
    float exposed=clamp(position.y+.32*dot(n,sun),0.,1.);
    bot*=.42+.594*exposed;
  }
  if(finish==5.)green=mix(green,vec3(1.84,.846,.193),smoothstep(.5,.71,uv.y));
  vec3 light=vec3(.81,.914,1.08)*sky+vec3(1.05,.94,.675)*sunny;
  vec3 blade=green*(herb+.086)*light*bot;
  blade*=1.-fade*(.2*pavement.g+.126*pavement.b);
  tint=mix(blade,vec3(.78,.82,.86),smoothstep(19.,161.,distance(cameraPosition,pos))*.57);
  gl_Position=projectionMatrix*viewMatrix*vec4(pos,1.);
}`;
const fragmentShader=/* glsl */`
varying vec3 tint;
void main(){
  gl_FragColor=vec4(clamp(tint,.012,1.),1.);
}`;

export function verges(groups,root,daylight,ground){
  const material=new ShaderMaterial({vertexShader,fragmentShader,toneMapped:false,side:DoubleSide,
    uniforms:{sunMap:daylight.sunMap,hasSun:daylight.hasSun,
      groundLight:{value:ground},hasGround:{value:ground?1:0}}});
  const patches=[],t=new Object3D();
  for(const {geometry,type,poses} of groups){
    // Divide each species into street sides. A view through one window
    // should not draw a thousand hidden plants behind the opposite wall.
    const corners=new Map();
    for(const entry of poses){
      const [x,y]=entry;
      const side=x>17300?0:x< -12000?1:y< -10000?2:y>12400?3:4;
      if(!corners.has(side))corners.set(side,[]);
      corners.get(side).push(entry);
    }
    for(const bed of corners.values()){
      const mesh=new InstancedMesh(geometry,material,bed.length);
      mesh.name='Verge '+type;
      for(const [index,[x,y,z,angle,a,b,h]] of bed.entries()){
        t.position.set(x*.001,z*.001,-y*.001);
        t.rotation.y=angle*Math.PI/180;
        t.scale.set(a*.001,h*.001,b*.001);
        t.updateMatrix();
        mesh.setMatrixAt(index,t.matrix);
      }
      mesh.computeBoundingSphere();
      mesh.computeBoundingBox();
      mesh.renderOrder=8;
      root.add(mesh);
      patches.push(mesh);
    }
  }
  return patches;
}
