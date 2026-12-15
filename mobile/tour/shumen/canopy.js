// Static radiance in the actual 48³ density volume of each species. Each
// voxel is 13.33 cm. A short ray integrates local attenuation. The planting
// axes and the sun stay fixed, so repeated frames need only two attributes.
export function diffuse(vertices,cells,dx,dy,dz){
  const n=vertices.length/3,values=new Uint8Array(n);
  const x=new Float64Array(10),y=new Float64Array(10),z=new Float64Array(10);
  let t=.05;
  for(let i=0;i<10;i++){
    t+=.124+i*.041;
    x[i]=(3.2+t*dx)*7.5-.5;
    y[i]=(.35+t*dy)*7.5-.5;
    z[i]=(3.2+t*dz)*7.5-.5;
  }
  for(let v=0;v<n;v++){
    const a=vertices[3*v]*7.5,b=vertices[3*v+1]*7.5,c=vertices[3*v+2]*7.5;
    let cover=0;
    for(let i=0;i<10;i++){
      const u=Math.min(46.999999,Math.max(0,a+x[i]));
      const f=Math.min(46.999999,Math.max(0,b+y[i]));
      const w=Math.min(46.999999,Math.max(0,c+z[i]));
      const j=u|0,k=f|0,l=w|0;
      const p=j+k*48+l*2304;
      const r=u-j,s=f-k,h=w-l;
      const first=(cells[p]*(1-r)+cells[p+1]*r)*(1-s)+
                  (cells[p+48]*(1-r)+cells[p+49]*r)*s;
      const last=(cells[p+2304]*(1-r)+cells[p+2305]*r)*(1-s)+
                 (cells[p+2352]*(1-r)+cells[p+2353]*r)*s;
      const area=first*(1-h)+last*h;
      cover+=area*area*(.124+i*.041);
    }
    values[v]=Math.round(255*Math.exp(-8.1*cover/65025));
  }
  return values;
}
export function localSun(angle,sx,sy,sz){
  const c=Math.cos(angle),s=Math.sin(angle);
  // Bring the world-space ray into the tree's non-uniform local frame.
  const x=(-.585*c-.650*s)/sx,y=.486/sz,z=(-.585*s+.650*c)/sy;
  const length=Math.hypot(x,y,z);
  return [x/length,y/length,z/length];
}
