// The glass has the same outline as the actual mirror (round, arched or
// square). A single planar pass is reused for every floor and the lift.
// No offscreen target is drawn when no mirror is in view.
import {BufferGeometry,BufferAttribute,DoubleSide,Matrix4,PlaneGeometry,
        Vector3,Vector4,PerspectiveCamera,Frustum,Sphere,Box3,UnsignedByteType} from 'three';
import {Reflector} from 'three/examples/jsm/objects/Reflector.js';
import {levels} from './building.json';
import {doorsOn} from './paths';
import {leafVector} from './door-light';
import sections from './sections.json';

const panels=new Set(['APT3_HALL','APT4_HALL','APT3_BATH','APT4_BATH','APT4_BED2']);
const shader={
  ...Reflector.ReflectorShader,
  // All surfaces already arrive in display space, including the sky.
  fragmentShader:'uniform sampler2D tDiffuse; varying vec4 vUv; void main(){'+
    'vec3 c=texture2DProj(tDiffuse,vUv).rgb;gl_FragColor=vec4(c*vec3(.917,.941,.934)+.014,1.);}',
};
const forward=new Vector3(0,0,1);

// Tightly frame the visible piece of the glass in the offscreen pass.
// A half-metre mirror seen from the corridor used to get just a few dozen
// pixels across, even when the main view was very sharp. No larger texture
// or additional copy of the room is needed. Only the reflected camera uses
// this projection; the visitor's real viewport is never changed.
function frameGlass(mesh){
  const corners=Array.from({length:4},()=>new Vector4());
  const vp=new Matrix4(),crop=new Matrix4();
  const camera=new PerspectiveCamera();
  const draw=mesh.onBeforeRender;
  mesh.onBeforeRender=function(renderer,scene,eye){
    const pane=mesh.geometry;
    if(!pane.boundingBox)pane.computeBoundingBox();
    const {min,max}=pane.boundingBox;
    vp.multiplyMatrices(eye.projectionMatrix,eye.matrixWorldInverse).multiply(mesh.matrixWorld);
    let left=1,right=-1,bottom=1,top=-1;
    const bound=(x,y)=>{
      left=Math.min(left,x);right=Math.max(right,x);
      bottom=Math.min(bottom,y);top=Math.max(top,y);
    };
    for(let i=0;i<4;i++){
      const v=corners[i].set(i===1||i===2?max.x:min.x,i>1?max.y:min.y,0,1).applyMatrix4(vp);
      if(v.w>=eye.near)bound(v.x/v.w,v.y/v.w);
    }
    // Include both intersections with the near plane when walking past a
    // mirror. Projecting a corner behind the eye would invert the bounds.
    for(let i=0;i<4;i++){
      const a=corners[i],b=corners[(i+1)%4];
      if((a.w>=eye.near)===(b.w>=eye.near))continue;
      const t=(eye.near-a.w)/(b.w-a.w);
      bound((a.x+t*(b.x-a.x))/eye.near,(a.y+t*(b.y-a.y))/eye.near);
    }
    left=Math.max(-1,left);right=Math.min(1,right);
    bottom=Math.max(-1,bottom);top=Math.min(1,top);
    if(left>=right||bottom>=top)return;
    const sx=2/Math.max(.24,right-left+.022);
    const sy=2/Math.max(.24,top-bottom+.022);
    // Reflection reverses camera handedness. The projected mirror has
    // the same vertical centre and the opposite horizontal centre.
    crop.set(sx,0,0,sx*(right+left)*.5,
             0,sy,0,-sy*(top+bottom)*.5,
             0,0,1,0,
             0,0,0,1);
    camera.far=eye.far;
    camera.matrixWorld.copy(eye.matrixWorld);
    camera.projectionMatrix.multiplyMatrices(crop,eye.projectionMatrix);
    draw.call(mesh,renderer,scene,camera);
  };
}

// Test the sightline, not the name assigned to the visitor's current room.
// From the kitchen in B, for example, the hall mirror remains visible through
// the open door. A room-id test made its reflection pop at the threshold.
const leaves=levels.map((_,level)=>doorsOn(level,true).map(door=>({
  door,closed:leafVector(door.code,door,0),open:leafVector(door.code,door,1)
})));
function unobstructed(x,y,u,v,floor,doors){
  const dx=u-x,dy=v-y;
  const walls=floor?sections.residential:sections.ground;
  for(const wall of walls){
    const [l,r,s,n]=wall;
    if((x<l&&u<l)||(x>r&&u>r)||(y<s&&v<s)||(y>n&&v>n))continue;
    // A horizontal slice through the actual solid wall sections. The
    // plane of a mirror is inset a few millimetres from its backing wall.
    const left=dx?(l-x)/dx:-Infinity,right=dx?(r-x)/dx:Infinity;
    const bottom=dy?(s-y)/dy:-Infinity,top=dy?(n-y)/dy:Infinity;
    if(Math.max(.001,Math.min(left,right),Math.min(bottom,top))<
       Math.min(.999,Math.max(left,right),Math.max(bottom,top)))return false;
  }
  for(const {door,open,closed} of leaves[floor]){
    const {pivot,code}=door;
    const amount=doors?.[code]||0;
    const [ex,ey]=amount===0?closed:amount===1?open:leafVector(code,door,amount);
    const det=dx*ey-dy*ex;
    if(Math.abs(det)<1e-7)continue;
    const a=pivot[0]-x,b=pivot[1]-y;
    const t=(a*ey-b*ex)/det;
    if(t<=.001||t>=.999)continue;
    const h=(a*dy-b*dx)/det;
    if(h>=0&&h<=1)return false;
  }
  return true;
}

function shape(pane,center,norm,radius){
  pane.computeBoundingBox();
  const {min,max}=pane.boundingBox;
  return {pane,center,norm,radius,width:max.x-min.x,height:max.y-min.y,at:new Vector3()};
}

export class Mirrors{
  constructor(scene,compact){
    this.shapes=[];
    this.lift=new PlaneGeometry(.875,1.08);
    this.matrix=new Matrix4();
    this.frustum=new Frustum();
    this.cone=new Frustum();
    this.virtual=new Vector3();
    this.across=new Vector3();
    this.up=new Vector3(0,1,0);
    this.bounds=new Sphere();
    this.sight=new Vector3();
    this.box=new Box3();
    this.car=shape(this.lift,new Vector3(10.115,0,-9.817),forward,.71);
    const size=compact?352:640;
    this.mesh=new Reflector(this.lift,{clipBias:.0016,textureWidth:size,textureHeight:size,
      multisample:compact?0:2,shader});
    frameGlass(this.mesh);
    // An 8 bit buffer also works on phones without floating point colour targets.
    this.mesh.getRenderTarget().texture.type=UnsignedByteType;
    this.mesh.visible=false;
    this.mesh.material.side=DoubleSide;
    scene.add(this.mesh);
  }
  add(geo,block){
    if(!panels.has(block.layer))return;
    const pos=geo.attributes.position,data=geo.attributes.data,index=geo.index;
    const points=[];
    for(let i=0;i<index.count;i+=3){
      if(data.getX(index.getX(i))!==4)continue;
      for(let j=0;j<3;j++)points.push(new Vector3().fromBufferAttribute(pos,index.getX(i+j)));
    }
    if(!points.length)return;
    const plane=new Sphere().setFromPoints(points);
    const center=plane.center;
    const norm=new Vector3().subVectors(points[1],points[0]).cross(
      new Vector3().subVectors(points[2],points[0])).normalize();
    if(norm.length()<.95||Math.abs(norm.y)>.05)return;
    const local=new Float32Array(points.length*3);
    points.forEach((v,i)=>{
      v.sub(center);
      local[i*3]=v.x*norm.z-v.z*norm.x;
      local[i*3+1]=v.y;
    });
    const pane=new BufferGeometry();
    pane.setAttribute('position',new BufferAttribute(local,3));
    this.shapes.push(shape(pane,center,norm,plane.radius));
  }
  consider(camera,state,floor,item,yLevel){
    const {norm,center,radius,pane,at,width,height}=item;
    at.copy(center);at.y=yLevel;
    const sight=this.sight.subVectors(camera.position,at);
    const facing=sight.dot(norm);
    if(facing<.022)return;
    const distance=sight.length();
    const projected=width*height*facing/(distance*distance*distance);
    if(projected<.001||projected<=this.score)return;
    const xExtent=Math.abs(norm.z)*width*.5,zExtent=Math.abs(norm.x)*width*.5;
    this.box.min.set(at.x-xExtent,at.y-height*.5,at.z-zExtent);
    this.box.max.set(at.x+xExtent,at.y+height*.5,at.z+zExtent);
    if(!this.frustum.intersectsBox(this.box))return;
    // Five sightlines cover the centre and both sides of the glass, even
    // when just a sliver can still be seen on the way through a doorway.
    let visible=0;
    const x=camera.position.x,y=-camera.position.z;
    for(let i=-2;i<=2;i++){
      const u=at.x+norm.z*width*.243*i,v=-at.z+norm.x*width*.243*i;
      if(pane===this.lift&&y<8.2){
        const t=(8.11-y)/(v-y);
        if(Math.abs(x+(u-x)*t-10.115)>.49*(state.lift?.gap||0)+.026)continue;
      }
      if(unobstructed(x,y,u,v,floor,state.doors))visible++;
    }
    const score=projected*visible*.2;
    if(score<=this.score)return;
    this.score=score;
    this.chosen=item;
    this.bounds.set(at,radius);
    const obj=this.mesh;
    this.normal=norm;
    obj.geometry=pane;
    obj.position.copy(at).addScaledVector(norm,.003);
    obj.quaternion.setFromUnitVectors(forward,norm);
    obj.visible=true;
  }
  // Test the reflected geometry against the actual sides of the mirror
  // instead of submitting the entire neighbourhood when a pane is visible.
  // Each plane passes through the virtual eye and an edge of the glass.
  frame(camera){
    const {position}=this.mesh,n=this.normal,eye=this.virtual;
    const offset=this.sight.subVectors(camera.position,position);
    const depth=offset.dot(n);
    eye.copy(camera.position).addScaledVector(n,-2*depth);
    const {width,height}=this.chosen;
    const planes=this.cone.planes;
    const across=this.across.set(n.z,0,-n.x);
    const side=offset.dot(across);
    for(let i=0;i<4;i++){
      const axis=i<2?across:this.up;
      const sign=i%2?1:-1;
      const span=(i<2?width:height)*.5+.01;
      const plane=planes[i];
      plane.normal.copy(n).multiplyScalar(span-sign*(i<2?side:offset.y))
        .addScaledVector(axis,-sign*depth).normalize();
      plane.constant=-plane.normal.dot(eye);
    }
    planes[4].setFromNormalAndCoplanarPoint(n,position);
    planes[4].constant+=.012;
    planes[5].normal.copy(n).negate();
    planes[5].constant=camera.far+n.dot(eye);
  }
  select(camera,state,furnished){
    this.mesh.visible=false;
    if(state.model)return;
    const {x,y,z,lift}=state;
    const top=lift?.height??levels[0];
    const floor=z<3.6?0:z<6.50?1:z<9.40?2:3;
    const cabin=x>9.44&&x<10.81&&y>8.2&&y<9.84;
    const canSeeCar=cabin||lift?.gap>.001&&x>8.52&&x<13.91&&y>.10&&y<8.36&&Math.abs(z-top-1.60)<1.9;
    const home=furnished&&floor>0&&!cabin&&x>0&&x<14.11&&y>-.33&&y<11.64;
    if(!canSeeCar&&!home)return;
    this.score=0;
    this.frustum.setFromProjectionMatrix(this.matrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
    if(canSeeCar)this.consider(camera,state,floor,this.car,top+1.575);
    if(home)for(const item of this.shapes)
      this.consider(camera,state,floor,item,item.center.y+levels[floor]-levels[2]);
    if(this.mesh.visible)this.frame(camera);
  }
  dispose(){
    this.mesh.dispose();
    this.lift.dispose();
    for(const s of this.shapes)s.pane.dispose();
  }
}
