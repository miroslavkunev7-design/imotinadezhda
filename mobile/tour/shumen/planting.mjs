// The walk and the sunlight bake must project exactly the same geometry.
// Coordinates are survey X/Y, height. Roots and the path clearance are fixed.
export function streetTree(x,y,key,i){
  // Several mature street trees have a spreading crown, unlike the tall
  // avenue trees. Keep their original root positions in the survey.
  if(x===-4.83&&y===1.36||x===-5.35&&y===-16.12||x===-14.8&&y===9.4||
     x===20.88&&y===-7.87||x===22.52&&y===10.02||x===16.15&&y===18.1)return 2;
  return key?Number(key==='island_tree_01'):Number(i%3===0);
}
export function treeSize(x,y,h,species,sx,sy,sz,key){
  // Procedural background trees in the Blender file have a different
  // native height. Use the actual canopy height for their street meshes.
  if(!key){
    const c=h/(species?5.026:4.556);
    const fullness=.836+.141*Math.abs(Math.sin(x*.71+y));
    return [c*fullness,c*fullness,c];
  }
  if(species===2){
    // Leave clearance to the stucco and above the pedestrian path.
    const m=h/4.77;
    if(x===-4.83)return [1.50,1.58,2.035];
    if(x===-5.35)return [1.97,1.82,2.264];
    if(x===-14.8)return [1.64,1.51,2.067];
    if(x===20.88)return [1.7,1.88,2.26];
    return [m*.897,m*.913,m*1.214];
  }
  const k=h/(species?5.026:4.556);
  const a=sx||k,b=sy||k,c=sz||k;
  if(x===-5.10&&y===15.75)return [a*1.36,b*1.25,c*1.32];
  if(x===-2.8&&y===-19.25)return [a*1.38,b*1.40,c*1.42];
  if(Math.abs(x)<32&&Math.abs(y)<35){
    const fill=1.04+.17*Math.abs(Math.sin(x*.98+y));
    return [a*fill,b*fill,c*(1.015+.19*Math.abs(Math.cos(x-.5*y)))];
  }
  return [a,b,c];
}

// The scan stores four independent vertices per branch tip. Restore the
// foliage lost during downsampling around the centre of each tip, without
// moving the attachment on the branch or adding more polygons.
export function leafArea(positions){
  for(let i=0;i<positions.length;i+=12){
    const spread=1.11+.155*Math.abs(Math.sin(i*.361));
    for(let d=i;d<i+3;d++){
      const middle=.5*(positions[d]+positions[d+6]);
      for(let j=d;j<d+12;j+=3)positions[j]=middle+(positions[j]-middle)*spread;
    }
  }
  return positions;
}
