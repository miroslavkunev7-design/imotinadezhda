// The same decoded positions are shared by all floors. Meshopt already
// orders nearby triangles together. Skip a whole block with one local ray
// test, including when a door rotates or the cabin moves. No extra download.
import {Ray,Vector3,Box3,Matrix4,Triangle,DoubleSide} from 'three';

const batch=32*3;
const zero=new Vector3(),one=new Vector3(),two=new Vector3(),hit=new Vector3();
const inverse=new Matrix4(),box=new Box3(),ray=new Ray();
const ranges=new WeakMap();

export function prepareRaycast(geo){
  const indices=geo.index.array;
  if(indices.length<=batch)return;
  const pos=geo.attributes.position.array;
  const bounds=new Float32Array(6*Math.ceil(indices.length/batch));
  for(let i=0,k=0;i<indices.length;i+=batch,k+=6){
    box.makeEmpty();
    const end=Math.min(i+batch,indices.length);
    for(let j=i;j<end;++j)box.expandByPoint(zero.fromArray(pos,3*indices[j]));
    box.min.toArray(bounds,k);
    box.max.toArray(bounds,k+3);
  }
  ranges.set(geo,bounds);
}

// This is specific to opaque and double-sided, indexed tour surfaces. Tree
// crowns, labels, screen-space aids and reflected geometry aren't walk targets.
export function castSurface(object,caster,results){
  const geo=object.geometry;
  if(object.userData.bounds&&!caster.ray.intersectsBox(object.userData.bounds))return;
  ray.copy(caster.ray).applyMatrix4(inverse.copy(object.matrixWorld).invert());
  if(!ray.intersectsBox(geo.boundingBox))return;
  const bounds=ranges.get(geo),indices=geo.index.array;
  const front=object.material.side!==DoubleSide;
  const pos=geo.attributes.position.array;
  for(let start=0,k=0;start<indices.length;start+=batch,k+=6){
    if(bounds){
      box.min.fromArray(bounds,k);
      box.max.fromArray(bounds,k+3);
      if(!ray.intersectsBox(box))continue;
    }
    const end=Math.min(start+batch,indices.length);
    for(let j=start;j<end;j+=3){
      zero.fromArray(pos,3*indices[j]);
      one.fromArray(pos,3*indices[j+1]);
      two.fromArray(pos,3*indices[j+2]);
      if(!ray.intersectTriangle(zero,one,two,front,hit))continue;
      hit.applyMatrix4(object.matrixWorld);
      const distance=hit.distanceTo(caster.ray.origin);
      if(distance<caster.near||distance>caster.far)continue;
      const normal=Triangle.getNormal(zero,one,two,new Vector3());
      results.push({distance,object,point:hit.clone(),face:{normal}});
    }
  }
}

// Meshopt places neighbours together in the index buffer. Use the same
// boxes as picking, coalesced four at a time, to skip fully hidden runs at
// the two ends. Always submit one contiguous range, with no extra draws.
const trees=new WeakMap();
function buildRanges(geo){
  const tree=[ranges.get(geo)];
  while(tree[tree.length-1].length>4*6){
    const src=tree[tree.length-1];
    const next=new Float32Array(6*Math.ceil(src.length/24));
    for(let k=0,j=0;k<src.length;k+=24,j+=6){
      box.makeEmpty();
      for(let c=k;c<k+24&&c<src.length;c+=6){
        box.min.min(zero.fromArray(src,c));
        box.max.max(zero.fromArray(src,c+3));
      }
      box.min.toArray(next,j);
      box.max.toArray(next,j+3);
    }
    tree.push(next);
  }
  trees.set(geo,tree);
  return tree;
}

function boundary(tree,depth,start,sign,offset,visible){
  const data=tree[depth],last=Math.min(data.length/6,start+4);
  for(let i=sign===1?start:last-1;i>=start&&i<last;i+=sign){
    box.min.fromArray(data,i*6);
    box.max.fromArray(data,i*6+3);
    box.min.y+=offset;box.max.y+=offset;
    if(!visible(box))continue;
    if(!depth)return i;
    const hit=boundary(tree,depth-1,i*4,sign,offset,visible);
    if(hit!==-1)return hit;
  }
  return -1;
}

// The three flats of a given type share buffers. Apply the per-floor
// range immediately before drawing, including in a reflected view.
function submit(){
  this.geometry.setDrawRange(this.userData.startIndex,this.userData.indexCount);
}
export function trimStatic(obj,visible){
  const geo=obj.geometry,count=geo.index.count;
  if(count<batch*12)return;
  const data=obj.userData;
  if(data.startIndex===undefined)obj.onBeforeRender=submit;
  data.startIndex=0;data.indexCount=count;
  if(!visible)return;
  const tree=trees.get(geo)||buildRanges(geo);
  const d=tree.length-1,dy=obj.parent.position.y;
  const first=boundary(tree,d,0,1,dy,visible);
  if(first<0){obj.visible=false;data.indexCount=0;return}
  const last=boundary(tree,d,0,-1,dy,visible);
  data.startIndex=first*batch;
  data.indexCount=Math.min(count,(last+1)*batch)-data.startIndex;
}
