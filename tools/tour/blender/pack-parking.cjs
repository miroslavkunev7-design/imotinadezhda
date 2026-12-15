/* Compact, unbranded European estate and hatchback. Keep the four parking
   positions in vehicles.json (also used for the shadows and the coarse
   picking hulls). Material IDs correspond to the paint shader in parking.js. */
'use strict';
const {Mesh,writeMeshes,clamp,mix,arc,blend,sum,fine,spline}=require('./streetscape-mesh.cjs');
const vehicles=require('./vehicles.json');
const {abs,sin,cos,sqrt,PI,max,min,exp}=Math;
const sq=x=>x*x;
const smooth=t=>clamp(t)**2*(3-2*clamp(t));
const axles=[-1.36,1.31];
const delta=x=>min(...axles.map(c=>abs(x-c)));
function body(g,wagon){
  // Continuous sheet round the corners of both bumpers and along the
  // shoulders. Superelliptic cross-sections tighten at the wheel arches.
  function skin(x){
    const base=x>0?1.708:1.757,reach=2.133-base;
    const t=clamp((abs(x)-base)/reach);
    const bend=Math.pow(max(0,1-t**2.48),1/2.48);
    const fender=exp(-sq(delta(x)/.46));
    const width=(.879+.026*fender)*bend;
    const nx=Math.sign(x)*t**1.48/Math.hypot(t**1.48,.5*bend**1.48);
    const ny=sqrt(max(0,1-sq(nx)));
    const trunk=smooth((-x-1.787)/.42);
    const hood=clamp((x-.59)/1.69);
    const rim=.362;
    const baseZ=delta(x)>rim?.168:.319+sqrt(max(0,rim*rim-sq(delta(x))));
    const high=.946-.043*trunk-.118*hood**1.65-.033*t*t-.023*x+.014*fender;
    return {width,nx,ny,bottom:baseZ,high,fender};
  }
  function contour(x,t,s){
    const {width,nx,ny,bottom,high,fender}=skin(x);
    const z=mix(bottom,high,t);
    const h=high-z;
    let offset=-.071*exp(-h*31.)-.078*exp(-(z-.167)*15.);
    offset+=.012*exp(-sq((h-.127)/.027))+.011*exp(-sq((h-.080)/.033));
    offset-=.014*exp(-sq((h-.218)/.055));
    offset+=.011*sin(clamp((z-.13)/.84)*PI)+.015*fender*exp(-sq((z-bottom-.021)/.023));
    offset*=1.-.52*nx*nx;
    offset-=.032*nx*nx*exp(-sq(h/.136))+.024*exp(-sq((z-.48)/.074))*nx*nx;
    return [x+nx*offset,s*(width+ny*offset),z];
  }
  const slots=[...arc(-1.726,1.676,36),-1.757,1.708,0,-.214,.846];
  for(const s of [-1,1]){
    const lo=s>0?1.708:1.757;
    for(const a of arc(0,1.570796,20))slots.push(s*(lo+(2.133-lo)*(1-cos(a)**2.12)));
  }
  for(const axle of axles){
    for(const a of arc(0,PI,27))slots.push(axle+.362*cos(a));
    for(const s of [-1,1])slots.push(axle+s*.369,axle+s*.395,axle+s*.441);
  }
  const stations=Array.from(new Set(slots.map(x=>+x.toFixed(5)))).sort((a,b)=>a-b);
  const heights=[0,.031,.072,.135,.215,.308,.413,.524,.644,.714,.767,.808,.844,.883,.928,.966,.985,1];
  for(const s of [-1,1]){
    g.patch(0,stations,heights,(x,t)=>contour(x,t,s));
    g.patch(2,stations,[0,1],(x,t)=>{
      const p=contour(x,0,s);
      return [p[0],p[1]*(1-t),p[2]-.007*t];
    });
    g.patch(0,stations,[0,.033,.09,.17,.43,.75,1],(x,t)=>{
      const [u,v,z]=contour(x,1,s);
      const f=sq(v/.861);
      return [u,v*(1-t),z+f*(.039*t*(2.-t)+.014*(1-exp(-t*14)))];
    });
    // The matte plastic wells return behind the metal arch. Keep the
    // opening above the tire, even when viewed down at a steep angle.
    for(const centre of axles){
      const theta=arc(-.31,PI+.31,32);
      g.patch(2,theta,[0,.82,1],(a,t)=>{
        const x=centre+.358*cos(a),z=.319+.358*sin(a);
        return [x,s*(.56+.341*t),z];
      });
      g.patch(3,theta,[.354,.361,.369],(a,r)=>[centre+r*cos(a),s*.918,.319+r*sin(a)]);
    }
    const sill=arc(-.939,.889,16);
    g.patch(2,sill,[0,.15,.57,.85,1],(x,q)=>[x,s*(.788+.086*sin(q*PI*.78)),.14+.09*q]);
    g.pipe(4,sill.map(x=>[x,s*.881,.212+.009*x]),.007);
  }
  // The door glass, roof and screen are lofted together at the belt line.
  const back=wagon?-2.057:-1.902,peak=wagon?1.475:1.407;
  const ribs=[
    [back,.869,.622,back+.023],
    [wagon?-1.974:-1.696,1.129,.689,wagon?-1.947:-1.678],
    [wagon?-1.742:-1.244,peak-.055,.662,wagon?-1.749:-1.369],
    [wagon?-1.661:-1.132,peak-.021,.646,wagon?-1.615:-1.178],
    [-.963,peak+.004,.646,-1.035],[-.2,peak,.658,-.228],
    [.224,peak-.066,.654,.278],[.423,peak-.144,.673,.452],
    [.873,1.103,.717,.834],[1.257,.87,.764,1.262]
  ];
  const longitudinal=fine([[0],[1,4],[2,5],[3,4],[4,4],[5,5],[6,4],[7,4],[8,5],[9,5]]);
  function roof(t,q){
    const [x,z,r]=spline(ribs,t);
    const slope=smooth((t-5.73)/2.3)-smooth((3.-t)/2.34);
    return [x+.095*slope*(1-q*q),q*r,z+.052*(1-q*q)+.024*(1-q**8)];
  }
  function side(t,q,s){
    const [x,z,r,x0]=spline(ribs,t);
    const lip=skin(x0);
    const y0=lip.width-.011;
    const t0=clamp((q-.872)/.128);
    return [mix(x,x0,q),s*(mix(r,y0,q)+.034*sin(PI*q)-.024*t0*t0),mix(z,lip.high-.056,q)];
  }
  const topQ=[0,.21,.45,.63,.74,.842,.903,.946,.972,1];
  const sideQ=[0,.034,.081,.127,.208,.36,.53,.73,.798,.847,.881,.913,.962,1];
  for(const s of [-1,1]){
    g.patch(10,longitudinal,topQ,(t,q)=>roof(t,s*q),(t,q)=>[t/9,q]);
    g.patch(11,longitudinal,sideQ,(t,q)=>side(t,q,s),(t,q)=>[t/9,q]);
    // Metal brightwork follows the actual glass rather than the body axes.
    g.pipe(4,arc(wagon?1.64:1.89,8.48,33).map(t=>sum(side(t,.823,s),[0,s*.003,.001])),.0074);
    if(wagon){
      const rails=arc(2.63,6.12,26);
      const rail=t=>sum(roof(t,s*.814),[0,0,.053*smooth(min(t-2.63,6.12-t)/.52)]);
      g.pipe(4,rails.map(rail),.0165,8);
      for(const t of [3.15,5.63])g.pipe(2,[rail(t),roof(t,s*.814)],.019);
    }
    // Side mirrors and inset pulls.
    g.pipe(2,[side(7.43,.694,s),[.508,s*.972,1.021]],.028);
    g.oval(2,[.536,s*.989,1.053],[.103,.123,.068]);
    g.oval(0,[.548,s*.991,1.069],[.098,.124,.058]);
    g.oval(12,[.466,s*.996,1.052],[.023,.107,.049]);
    g.pipe(6,arc(-.94,.72,8).map(a=>[.552+.091*cos(a),s*(.997+.119*sin(a)),1.046]),.005);
    for(const xp of [-1.079,-.048]){
      const ya=abs(contour(xp,.81,1)[1]);
      const za=skin(xp).high-.152;
      g.oval(2,[xp,s*(ya+.001),za],[.093,.012,.026],12);
      g.oval(0,[xp,s*(ya+.012),za+.005],[.095,.019,.016],14);
      g.pipe(4,[[-.072,0,0],[.051,0,0]].map(o=>sum(o,[xp,s*(ya+.032),za+.009])),.003);
    }
    const wiper=arc(.018,.85,8).map((q,i)=>sum(roof(8.49+.017*i,q*s),[.008,0,.009]));
    g.pipe(2,wiper,.008);
  }
  g.pipe(2,arc(-.31,.74,10).map(q=>sum(roof(.779,q),[-.011,0,.011])),.010);
  if(wagon){
    g.patch(0,arc(-.974,.974,12),[0,.13,.39,.68,.864,1],(q,t)=>{
      const tail=roof(2.604,q);
      return sum(tail,[-.201*t+.013*q*q,0,.010+.018*sin(PI*t)-.018*t]);
    });
  }
}
function wheels(g){
  for(const axle of axles)for(const side of [-1,1]){
    function polar(a,y,r){return [axle+cos(a)*r,side*y,.319+sin(a)*r]}
    const loop=(mat,profile,n=32)=>g.patch(mat,arc(0,2*PI,n),profile,
      (a,[r,y])=>polar(a,y,r),null,true);
    loop(1,[[.146,.649],[.269,.652],[.304,.663],[.319,.689],[.319,.841],[.309,.864],
      [.282,.876],[.244,.881],[.217,.876],[.211,.859]]);
    loop(4,[[.216,.867],[.216,.882],[.207,.887],[.197,.878],[.193,.838]]);
    loop(2,[[.198,.859],[.189,.859],[.017,.86]]);
    loop(5,[[.161,.858],[.159,.864],[.081,.864],[.064,.862]],24);
    loop(4,[[.054,.881],[.049,.896],[.036,.898],[.031,.899],[.001,.9]],18);
    for(let i=0;i<10;i++){
      const a=i/10*PI*2;
      for(const q of [-1,1]){
        const b=a+q*.037;
        g.patch(q>0?4:5,[.043,.08,.161,.205],[-1.,0.,1.],(radius,f)=>{
          const s=smooth((radius-.043)/.16);
          return polar(b+q*.085*s+f*(.042+.084*(1-s)),.89-.014*s+.003*(1-f*f),radius);
        });
      }
    }
  }
}
function fittings(g){
  // Tapered registration recess and polished bumper tabs. The registration
  // is deliberately anonymous. There are no real plate numbers or brands.
  for(const end of [-1,1]){
    const z=end<0?.519:.475;
    g.patch(2,arc(-1,1,6),[-1.,1.],(q,t)=>[end*(2.127-.008*q*q),.279*q,z+.071*t]);
    for(const [m,w,h,d] of [[2,.274,.068,.018],[7,.259,.055,.022]]){
      g.patch(m,arc(-1,1,6),[-1,1],(q,t)=>[end*(2.125+d-q*q*.009),w*q,z+h*t]);
    }
    g.oval(4,[end*(end<0?2.135:2.141),0,end<0?.754:.663],[.021,.051,.041]);
  }
}
function build(wagon){
  const mesh=new Mesh();
  body(mesh,wagon);wheels(mesh);fittings(mesh);
  const poses=vehicles.filter(v=>v.wagon===wagon);
  return {mesh,type:wagon?'estate':'hatchback',poses};
}
writeMeshes('parking',[build(true),build(false)]).catch(error=>{console.error(error);process.exitCode=1;});
