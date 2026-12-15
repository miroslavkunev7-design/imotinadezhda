import Lots from './lot-plan';
import {levels} from './building.json';
import {Color,LinearSRGBColorSpace,BufferAttribute,BufferGeometry,MeshBasicMaterial,Mesh,ShaderMaterial,PlaneGeometry,Group,Shape,ShapeGeometry} from 'three';
import sections from './sections.json';

// Exact display swatches, matching the display-space surface shader.
const swatch=hex=>new Color().setHex(hex,LinearSRGBColorSpace);
function caps(boxes){
  const pos=[];
  for(const [x0,x1,y0,y1] of boxes){
    pos.push(x0,0,-y0,x1,0,-y0,x0,0,-y1,x0,0,-y1,x1,0,-y0,x1,0,-y1);
  }
  const geo=new BufferGeometry();
  geo.setAttribute('position',new BufferAttribute(new Float32Array(pos),3));
  return geo;
}
// Highlight the architectural cut, not the camera plane. These metre-based
// strokes follow the section while the user orbits, zooms or changes floors.
function trace(points){
  const group=new Group();
  const surface=new Shape();
  for(const [i,[x,y]] of points.entries())i?surface.lineTo(x,y):surface.moveTo(x,y);
  surface.closePath();
  const shade=new Mesh(new ShapeGeometry(surface),new MeshBasicMaterial({
    transparent:true,opacity:.18,color:swatch(0xffc257),toneMapped:false,depthWrite:false
  }));
  shade.rotation.x=-Math.PI/2;
  shade.renderOrder=10;
  group.add(shade);
  for(const [radius,color] of [[.069,0x640323],[.033,0xffcf76]]){
    const boxes=points.map(([x,y],i)=>{
      const [u,v]=points[(i+1)%points.length];
      return [Math.min(x,u)-radius,Math.max(x,u)+radius,Math.min(y,v)-radius,Math.max(y,v)+radius];
    });
    const rim=new Mesh(caps(boxes),new MeshBasicMaterial({color:swatch(color),toneMapped:false}));
    rim.position.y=radius<.05?.013:0;
    group.add(rim);
  }
  return group;
}
export class Section {
  constructor(scene){
    const capMaterial=new MeshBasicMaterial({color:swatch(0x694e4d),toneMapped:false});
    this.upper=new Mesh(caps(sections.residential),capMaterial);
    this.lower=new Mesh(caps(sections.ground),capMaterial);
    const ground=new Mesh(new PlaneGeometry(230,230),new ShaderMaterial({
      vertexShader:`
      varying vec2 floorPos;
      void main(){
        floorPos=position.xy;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
      fragmentShader:`
      varying vec2 floorPos;
      float block(vec2 p,vec2 span){
        vec2 d=abs(p)-span;
        return length(max(d,vec2(0.)))+min(max(d.x,d.y),0.);
      }
      void main(){
        vec2 p=floorPos;
        float contact=min(block(p-vec2(-1.61,.225),vec2(5.5,6.73)),block(p-vec2(0.,1.02),vec2(7.12,5.91)));
        float shadowDistance=min(block(p-vec2(2.1,2.7),vec2(8.10,7.98)),
                       block(p-vec2(3.1,5.0),vec2(6.32,6.56)));
        float shade=.48*exp(-max(0.,contact)*1.6)+.14*(1.-smoothstep(-2.,2.,shadowDistance));
        float vignette=smoothstep(7.,70.,length(p));
        vec3 paper=mix(vec3(.96,.935,.90),vec3(.69,.64,.625),vignette);
        gl_FragColor=vec4(paper*(1.-shade),1.);
      }`,
    }));
    ground.rotation.x=-Math.PI/2;
    ground.position.set(7.10,.004,-4.85);
    this.base=ground;
    this.lots=Lots.footprints.map(trace);
    this.zones=Lots.ground.map(trace);
    scene.add(this.upper,this.lower,this.base,...this.lots,...this.zones);
    this.set({});
  }
  set({model,level,cut,selectedLot,selectedZone}){
    this.zones.forEach((g,i)=>{
      g.visible=!!model&&level===0&&selectedZone===i+1&&Math.abs(cut-levels[0]-sections.z)<.06;
      if(g.visible){
        g.position.y=cut+.012;
        g.children[0].position.y=Lots.parcels[i].base+.025-g.position.y;
      }
    });
    this.lots.forEach((g,i)=>{
      g.visible=!!model&&level>0&&selectedLot===i+1&&Math.abs(cut-levels[level]-sections.z)<.06;
      if(g.visible){
        g.position.y=cut+.012;
        g.children[0].position.y=levels[level]+.045-g.position.y;
      }
    });
    this.base.visible=!!model;
    this.lower.visible=!!model&&level===0;
    this.upper.visible=!!model&&level>0;
    this.lower.position.y=this.upper.position.y=model?cut+.002:0;
  }
}
