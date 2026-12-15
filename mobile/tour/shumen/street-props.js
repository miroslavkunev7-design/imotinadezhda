// Optional high-detail render meshes. Intersection tests continue to use
// the surfaces from the survey. A failed transfer leaves those visible.
import {BufferGeometry,BufferAttribute,InterleavedBuffer,InterleavedBufferAttribute} from 'three';
import {MeshoptDecoder} from 'meshoptimizer/meshopt_decoder.module.js';
import {unpack} from './archive';
import {asset,buffer} from './assets.js';

export function streetProps(name,signal){
  return buffer(asset('models/'+name+'.bin'),signal,async bytes=>{
    const model=await unpack(bytes);
    const start=4+new DataView(model.buffer,model.byteOffset).getUint32(0,true);
    const {version,groups}=JSON.parse(new TextDecoder().decode(model.subarray(4,start)));
    if(version!==1||!groups.length||model.length!==groups.reduce((sum,g)=>sum+g.vb+g.ib,start)){
      throw Error('Непълен модел на улицата.');
    }
    await MeshoptDecoder.ready;
    let offset=start;
    return groups.map(block=>{
      const {nv,ni,vb,ib,scale}=block;
      const packed=new Uint8Array(nv*12);
      const indices=nv<65535?new Uint16Array(ni):new Uint32Array(ni);
      MeshoptDecoder.decodeVertexBuffer(packed,nv,12,model.subarray(offset,offset+vb));
      offset+=vb;
      MeshoptDecoder.decodeIndexBuffer(new Uint8Array(indices.buffer),ni,indices.BYTES_PER_ELEMENT,model.subarray(offset,offset+ib));
      offset+=ib;
      const position=new Float32Array(3*nv),xyz=new Int16Array(packed.buffer);
      for(let i=0;i<nv;i++)for(let d=0;d<3;d++)position[3*i+d]=xyz[6*i+d]/scale;
      const obj=new BufferGeometry();
      const data=new InterleavedBuffer(packed,12);
      obj.setAttribute('position',new BufferAttribute(position,3));
      obj.setAttribute('normal',new InterleavedBufferAttribute(new InterleavedBuffer(new Int8Array(packed.buffer),12),3,6,true));
      obj.setAttribute('finish',new InterleavedBufferAttribute(data,1,9));
      obj.setAttribute('uv',new InterleavedBufferAttribute(data,2,10,true));
      obj.setIndex(new BufferAttribute(indices,1));
      obj.computeBoundingSphere();
      return {...block,geometry:obj};
    });
  }).catch(error=>{
    if(!signal.aborted)console.warn('Улица',name,error.message);
    return null;
  });
}
export const propVertex=/* glsl */`
precision highp float;
precision highp int;
in vec3 position;
in vec3 normal;
in float finish;
in vec2 uv;
uniform mat4 modelMatrix;
uniform mat4 viewMatrix;
uniform mat4 projectionMatrix;
flat out float kind;
out vec3 local;
out vec3 N;
out vec2 st;
out vec3 pos;
void main(){
  kind=finish;
  st=uv;
  local=vec3(position.x,-position.z,position.y);
  pos=(modelMatrix*vec4(position,1.)).xyz;
  N=mat3(modelMatrix)*normal;
  gl_Position=projectionMatrix*viewMatrix*vec4(pos,1.);
}`;
