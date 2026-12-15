// The same stem positions as the Cycles garden. Reuse a single curved mesh
// across inflorescences instead of flattening or decimating the tiny petals.
import {Group,BufferGeometry,Float32BufferAttribute,InstancedMesh,DoubleSide,ShaderMaterial,
  Vector3,Matrix4} from 'three';

function inflorescence(){
  const p=[],tint=[],index=[];
  let seed=4271;
  const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  const push=(pt,u,v,brightness,kind=0)=>{
    p.push(pt.x,pt.y,pt.z);tint.push(u,v,brightness,kind);
    return p.length/3-1;
  };
  const top=new Vector3(0,1,0),tau=Math.PI*2;
  for(let i=0;i<94;i++){
    const y=1-1.855*(i+.33)/94, r=Math.sqrt(1-y*y);
    const a=2.399963*i+rand()*.064;
    const axis=new Vector3(Math.sin(a)*r,y,Math.cos(a)*r);
    const right=axis.clone().cross(top).normalize(),up=right.clone().cross(axis);
    const centre=axis.clone().multiplyScalar(.091+rand()*.016);
    const rotation=rand()*tau;
    const radius=.0175+rand()*.006;
    const intensity=(.84+rand()*.15)*(.79+.20*y);
    for(let s=0;s<4;s++){
      const along=right.clone().applyAxisAngle(axis,rotation+s*Math.PI/2+rand()*.08);
      const side=along.clone().cross(axis);
      const height=.14+rand()*.33;
      const scale=radius*(.87+.28*rand());
      const point=(u,v,h)=>centre.clone().addScaledVector(along,u*scale)
        .addScaledVector(side,v*scale).addScaledVector(axis,h*scale);
      const middle=push(point(.61,0,height*.44),.6,0,intensity*1.04);
      // Curved, slightly asymmetric lobes. Vertex lighting falls toward
      // the sepals and the crown turns from ivory to sage underneath.
      for(const [x,z,rise] of [[0,0,0],[.4,.34,.29],[.86,.52,.86],[1.16,.33,.98],
          [1.25,-.04,.94],[1.10,-.44,1],[.72,-.49,.89],[.28,-.29,.34]]){
        const u=x+rand()*.06;
        push(point(u,z,height*rise+rand()*.079),u,z,
          intensity*(.73+.33*Math.min(u,1)+.09*z+rand()*.065));
      }
      for(let k=0;k<8;k++)index.push(middle,middle+1+k,middle+1+(k+1)%8);
    }
    const bud=push(centre.clone().addScaledVector(axis,.0042),0,0,intensity,1);
    for(let k=0;k<5;k++){
      const point=centre.clone().addScaledVector(right,.0035*Math.sin(tau*k/5))
        .addScaledVector(up,.0035*Math.cos(tau*k/5)).addScaledVector(axis,.001);
      push(point,0,0,intensity*.84,1);
      index.push(bud,bud+1+k,bud+1+(k+1)%5);
    }
  }
  // Opposite pairs of serrated leaves under the flowers. Fold each blade
  // around a lower central vein and let the tip drop under its own weight.
  for(let j=0;j<7;j++){
    const a=j*2.40,dir=new Vector3(Math.cos(a),0,Math.sin(a));
    const across=dir.clone().cross(top);
    const len=.102+rand()*.08;
    const root=new Vector3(0,-.076-j*.0195,0);
    const light=.76+rand()*.31;
    const start=p.length/3;
    for(let k=0;k<=11;k++){
      const x=k/11,w=.34*len*Math.pow(Math.sin(Math.PI*x**.77),.74);
      for(const z of [-1,0,1]){
        const v=root.clone().addScaledVector(dir,x*len)
          .addScaledVector(across,z*w*(k%2?1:.95));
        v.y+=.043*Math.sin(x*3.25)-.046*x*x+Math.abs(z)*.21*w;
        push(v,x,z,light*(.63+.32*x+.058*z),2);
      }
      if(k)for(let m=0;m<2;m++){
        const i=start+k*3+m;
        index.push(i,i+1,i-3,i-3,i+1,i-2);
      }
    }
  }
  const geo=new BufferGeometry();
  geo.setAttribute('position',new Float32BufferAttribute(p,3));
  geo.setAttribute('plant',new Float32BufferAttribute(tint,4));
  geo.setIndex(index);
  return geo;
}

export function blossoms(stems){
  const material=new ShaderMaterial({
    side:DoubleSide,toneMapped:false,
    vertexShader:/* glsl */ `
      attribute vec4 plant;
      varying vec4 blade;
      varying vec3 point;
      varying float sun;
      void main(){
        vec4 p=instanceMatrix*vec4(position,1.);
        point=p.xyz;
        blade=plant;
        sun=.86+.14*clamp((p.y-.89)*2.5,0.,1.);
        sun*=.85+.17*clamp(.5+(p.x-instanceMatrix[3].x)*4.7,0.,1.);
        gl_Position=projectionMatrix*modelViewMatrix*p;
      }`,
    fragmentShader:/* glsl */ `
      varying vec4 blade;
      varying vec3 point;
      varying float sun;
      void main(){
        vec3 n=normalize(cross(dFdx(point),dFdy(point)));
        float softLight=.9+.1*dot(n,normalize(vec3(.8,.95,.45)));
        vec3 col;
        if(blade.w<.5){
          col=mix(vec3(.75,.79,.46),vec3(1.,.992,.957),smoothstep(.15,.83,blade.x));
          col*=1.08+.042*abs(blade.y);
        }else if(blade.w<1.5){
          col=vec3(.964,.829,.422);
        }else{
          float side=abs(blade.y);
          float angle=blade.x-side*.246;
          float width=clamp(fwidth(blade.y),.012,.22);
          float veins=1.-smoothstep(.002,width+.006,abs(fract(angle*7.)-.5));
          float centre=1.-smoothstep(.01,.027+width,side);
          col=mix(vec3(.111,.252,.078),vec3(.394,.498,.175),.56*side+.38*blade.x);
          col+=vec3(.083,.098,.041)*veins+vec3(.18,.167,.077)*centre;
          softLight+=.22*abs(n.y);
        }
        gl_FragColor=vec4(col*blade.z*sun*softLight,1.);
      }`
  });
  const root=new Group(),geo=inflorescence(),m=new Matrix4();
  const beds=new Map();
  for(const p of stems){
    const row=Math.round(p[1]);
    if(!beds.has(row))beds.set(row,[]);
    beds.get(row).push(p);
  }
  let seed=0;
  for(const bed of beds.values()){
    const mesh=new InstancedMesh(geo,material,bed.length);
    bed.forEach(([x,y,z],i)=>{
      const width=.90+.19*Math.sin(seed*17.53)**2;
      m.makeRotationY(seed++*2.4).scale(new Vector3(width,1,width)).setPosition(x,z,-y);
      mesh.setMatrixAt(i,m);
    });
    mesh.computeBoundingSphere();
    mesh.computeBoundingBox();
    mesh.renderOrder=7;
    root.add(mesh);
  }
  return root;
}
