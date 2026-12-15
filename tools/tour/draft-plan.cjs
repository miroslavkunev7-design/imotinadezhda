#!/usr/bin/env node
// Generate the display drawings from walk_sections.py and the actual door
// transforms. All numbers used as coordinates here are metres, not CSS px.
const fs=require('node:fs');
const path=require('node:path');
const dir=path.join(__dirname,'../../mobile/tour/shumen');
const sections=require(path.join(dir,'sections.json'));
const building=require(path.join(dir,'building.json'));
const {point,render}=require(path.join(dir,'lot-plan.js'));

const n=x=>Math.round(x*100)/100;
const pt=(x,y)=>point([x,y],render).map(Number);
const line=(pts,close=true)=>'M'+pts.map(([x,y])=>pt(x,y).join(' ')).join('L')+(close?'Z':'');
function rect([a,b,c,d]){
  return line([[a,d],[b,d],[b,c],[a,c]]);
}
function perimeter(rects){
  // Unite tangent detail layers so a stucco join never appears as a doorway.
  const sorted=a=>[...new Set(a)].sort((a,b)=>a-b);
  const x=sorted(rects.flatMap(b=>b.slice(0,2))),y=sorted(rects.flatMap(b=>b.slice(2)));
  const on=(i,j)=>rects.some(([a,b,c,d])=>x[i]>=a&&x[i+1]<=b&&y[j]>=c&&y[j+1]<=d);
  let faces='',top='',front='',side='';
  // Parallel projection of the cut walls. Floor XY stays registered to the
  // survey. Only the raised reveal moves relative to its footprint.
  const raise=key=>{
    const [u,v]=key.split(' ').map(Number);
    return n(u-13)+' '+n(v-24);
  };
  const reveal=(p,q)=>'M'+[p,q,raise(q),raise(p)].join('L')+'Z';
  const v=(i,j)=>pt(x[i],y[j]).join(' ');
  for(let i=0;i<x.length-1;i++)for(let j=0;j<y.length-1;j++){
    if(!on(i,j))continue;
    const a=v(i,j),b=v(i+1,j),c=v(i+1,j+1),d=v(i,j+1);
    top+='M'+[a,b,c,d].join('L')+'Z';
    if(!on(i,j-1)){faces+='M'+a+'L'+b;front+=reveal(a,b);}
    if(!on(i+1,j)){faces+='M'+b+'L'+c;side+=reveal(b,c);}
    if(!on(i,j+1))faces+='M'+c+'L'+d;
    if(!on(i-1,j))faces+='M'+d+'L'+a;
  }
  return {top,faces,front,side};
}
const defs=`<defs>
 <linearGradient id="plaster" x2="0.62" y2="1"><stop stop-color="#fffefa"/><stop offset="1" stop-color="#eae6de"/></linearGradient>
 <linearGradient id="cut" x1="0" x2="1" y2="0.78"><stop stop-color="#655e58"/><stop offset="0.56" stop-color="#423d3b"/><stop offset="1" stop-color="#524d49"/></linearGradient>
 <linearGradient id="bronze" x2="1" y2=".13"><stop stop-color="#a8825d"/><stop offset=".46" stop-color="#ead6bb"/><stop offset=".75" stop-color="#b79b7c"/><stop offset="1" stop-color="#937256"/></linearGradient>
 <linearGradient id="trim" x1="0" x2="0" y2="1"><stop stop-color="#f8f6f1"/><stop offset="1" stop-color="#b6a997"/></linearGradient>
 <linearGradient id="glass" x2=".95" y2=".35"><stop stop-color="#c2d4d7"/><stop offset=".45" stop-color="#f8ffff"/><stop offset=".54" stop-color="#dae9ea"/><stop offset="1" stop-color="#aec4ca"/></linearGradient>
 <linearGradient id="step" x2="0" y2="1"><stop stop-color="#d4cbc0"/><stop offset=".36" stop-color="#ece7df"/><stop offset="1" stop-color="#faf5ea"/></linearGradient>
 <filter id="offset" x="-14%" y="-14%" width="135%" height="135%" color-interpolation-filters="sRGB"><feGaussianBlur stdDeviation="10"/><feOffset dx="11" dy="13"/></filter>
 <filter id="contact" x="-12%" y="-12%" width="125%" height="125%" color-interpolation-filters="sRGB"><feGaussianBlur stdDeviation="5.6"/></filter>
 <pattern id="stone" width="60" height="60" patternUnits="userSpaceOnUse"><rect width="60" height="60" fill="#ece7df"/><path d="M60 0H0V60" fill="none" stroke="#bdb6af" stroke-width="2.1"/><path d="M60 2H2V60" fill="none" stroke="white" opacity=".8" stroke-width="1"/></pattern>
</defs>`;

function windows(ground){
  // Sills underneath glazing, and light jambs between the cut faces.
  let s='';
  const win=(x,y,length,vertical=false,count=2)=>{
    const l=n(length*100);
    const front=vertical?[24,-13]:[-13,-24], [dx,dy]=front;
    s+=`<g transform="translate(${pt(x,y).join(' ')}) rotate(${vertical?-90:0})">
    <rect y="-16" width="${l}" height="32" fill="#ece7df" stroke="#bab1a8"/>
    <path d="M0 0H${l}l${dx} ${dy}H${dx}Z" fill="#bfd5d9" stroke="#718485" stroke-width="1.8"/>
    <path d="M0 0H${l}M${dx} ${dy}H${l+dx}" fill="none" stroke="#435153" stroke-width="4.2"/>`;
    for(let i=0;i<=count;i++)s+=`<path d="M${n(i*l/count)} 0l${dx} ${dy}" stroke="#3b4549" stroke-width="4.4"/>`;
    s+=`<rect x="${dx}" y="${dy-5}" width="${l}" height="10" fill="url(#glass)" stroke="#475759" stroke-width="1.9"/>`;
    s+='</g>';
  };
  if(ground){
    for(const x of [.75,3.55,6.35])win(x,11.625,2.8);
    win(.175,5.43,2.7,true);win(.175,8.95,1.10,true,1);
    win(14.03,7.37,.53,true,1);
    for(const [x,y,w] of [[.55,-1.925,3],[4.15,-1.475,3],[7.63,-1.475,3],[11.03,.175,2.82]]){
      s+=`<g transform="translate(${pt(x,y).join(' ')})"><rect y="-9" width="${w*100}" height="18" fill="#6b6864"/><path d="M0 -4h${w*100}M0 3h${w*100}" stroke="#c1bdb7" stroke-width="2"/></g>`;
    }
  }else{
    win(5.29,11.625,2);win(.175,8.90,2,true);win(.175,2.68,1,true,1);
    win(14.025,6.45,1.5,true);
    win(.55,-.325,2.1);win(4.35,-1.475,2.70,false,3);
    win(8.82,.175,1.30,false,1);win(11.60,.175,2);
  }
  return s;
}
function swings(ground){
  const defs=ground?[building.entry,
    {pivot:[.36,11.05],center:[.175,10.55],width:1,degrees:90},
    {pivot:[9.32,11.34],center:[9.26,10.95],width:.8,degrees:90}]:
    [building.units[3],building.units[4],...Object.values(building.interior),...Object.values(building.balconies).slice(0,4)];
  let s='';
  for(const {pivot:[x,y],center:[cx,cy],width,degrees} of defs){
    const len=n((width-.055)*100),theta=Math.abs(cx-x)>Math.abs(cy-y)?(cx>x?0:180):(cy>y?-90:90);
    const alpha=-Math.sign(degrees)*Math.min(90,Math.abs(degrees));
    const dy=n(len*Math.sin(alpha*Math.PI/180));
    s+=`<g transform="translate(${pt(x,y).join(' ')}) rotate(${theta})">
    <path d="M0 0H${len} A${len} ${len} 0 0 ${dy>0?1:0} 0 ${dy} Z" fill="#fffcf6" opacity=".72"/>
    <path d="M${len} 0A${len} ${len} 0 0 ${dy>0?1:0} 0 ${dy}" stroke="#8f7664" stroke-width="1.85" fill="none"/>
    <g transform="rotate(${alpha})"><rect x="-2" y="-3" width="${len+3}" height="6" rx=".7" fill="url(#bronze)" stroke="#735d47" stroke-width="1.1"/>
    <path d="M${len-8} -6v12" fill="none" stroke="#665949" stroke-width="2.4"/></g>
    </g>`;
  }
  return s;
}
function landing(ground){
  const stairs=building.stairs[ground?0:1];
  let s=`<path d="${rect([9.49,11.06,8.13,9.91])}" fill="#b0a79b" stroke="#555253" stroke-width="3"/><path d="${rect([9.60,10.93,8.19,9.74])}" fill="#e1dfdb" stroke="#fff" stroke-width="4"/><path d="${rect([9.57,10.67,8,8.14])}" stroke="#535357" stroke-width="1.6" fill="url(#glass)"/><path d="${line([[10.12,8],[10.12,8.14]],false)}" stroke="#535357" stroke-width="2"/>`;
  s+=`<path d="${rect([11.35,13.85,ground?8.01:8.57,11.45])}" fill="#8f877f"/>`;
  for(const {lane:[x1,x2],dir,y0,n,t} of stairs.flights){
    for(let i=0;i<n;i++){
      const y=y0+dir*i*t;
      s+=`<path d="${rect([x1,x2,y,y+dir*t])}" fill="url(#step)" stroke="#b5ac9e" stroke-width="1.25"/>`;
    }
  }
  for(const tri of stairs.triangles)s+=`<path d="${line(tri)}" fill="#ede6db" stroke="#aea597" stroke-width="1.45"/>`;
  s+=`<path d="${line([[12.60,10.25],[12.60,8.57]],false)}" stroke="#f8f2e7" stroke-width="4"/>
  <g transform="translate(${pt(10.27,8.96).join(' ')})" fill="none" stroke="#7d7472" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="M-11 13V-14l-8 9m8-9 8 9M11-14v27l-8-9m8 9 8-9"/></g>`;
  return s;
}


function sheet(ground){
  const boxes=sections[ground?'ground':'residential'].map(row=>row.map(n));
  const {top,faces,front,side}=perimeter(boxes);
  const house=line([[0,11.8],[14.20,11.8],[14.20,0],[10.98,0],[10.98,-1.65],[4.10,-1.65],[4.10,-2.10],[0,-2.10]]);
  const tiles=ground?[[9.325,14.2,6.17,11.80],[.35,9.20,5.2,11.45],[9.32,11.1,10.2,11.45]]:
    [[9.325,14.2,6.17,9.95],[11.3,14.2,9.95,11.8],[.35,2.52,6.30,8.23],[11.97,13.85,4.20,6.05],
    [0,4.1,-2.1,-.5],[7.75,10.98,-1.65,0],[8.53,11,10.30,11.8],[8.3,9.2,7.92,9.95],[4,6.18,5.15,6.05]];
  const rails=ground?[]:[[[.052,-.44],[.052,-2.048],[4.048,-2.048],[4.048,-1.60]],[[7.70,-1.60],[10.93,-1.60],[10.93,.02]],[[8.53,11.75],[11,11.75]]];
  const w=ground?1580:1526;
  let s=`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="1496" viewBox="0 0 ${w} 1496">
  ${defs}
  <path d="${house}" fill="#492d1a" opacity=".22" filter="url(#offset)"/>
  <path d="${house}" transform="translate(3 7)" fill="#b5ac9f" stroke="#a99c8b" stroke-width="4" stroke-linejoin="round"/>
  <path d="${house}" fill="#fffdf8" stroke="#cec5b8" stroke-width="2.4"/>
  <path d="${house}" fill="url(#plaster)"/>
  <path d="${tiles.map(rect).join('')}" fill="url(#stone)"/>
  ${landing(ground)}
  ${windows(ground)}
  <path d="${top}" filter="url(#offset)" fill="#4a423b" opacity=".25"/>
  <path d="${top}" filter="url(#contact)" fill="#4a3724" stroke="#473a31" stroke-width="7" opacity=".36"/>
  ${swings(ground)}
  <path d="${top}" fill="#bcb2a7" stroke="#bcb2a7" stroke-width="1"/>
  <path d="${side}" fill="#b4a898" stroke="#b4a898" stroke-width="1.1"/>
  <path d="${front}" fill="#e1d8ce" stroke="#e1d8ce" stroke-width="1.05"/>
  <path d="${faces}" stroke="#6b6053" stroke-width="1.4" fill="none" opacity=".44"/>
  <g transform="translate(-13 -24)">
    <path d="${top}" fill="url(#cut)" stroke-linejoin="round" stroke="url(#cut)" stroke-width="1.25"/>
    <path d="${faces}" stroke="#463932" stroke-width="1.15" fill="none"/>
  </g>`;
  for(const segs of rails){
    const d=line(segs,false);
    s+=`<path d="${d}" fill="none" stroke="#5b625e" stroke-width="5"/>`;
    for(let i=1;i<segs.length;i++){
      const [x,y]=pt(...segs[i-1]),[u,v]=pt(...segs[i]);
      s+=`<path d="M${x} ${y}L${u} ${v}l-9 -16L${x-9} ${y-16}Z" fill="#b8d5d9" fill-opacity=".72" stroke="#78827f" stroke-width="1.8"/>`;
    }
    s+=`<g transform="translate(-9 -16)"><path d="${d}" fill="none" stroke="#48494a" stroke-width="8"/><path d="${d}" fill="none" stroke="#e0e7e6" stroke-width="2"/></g>`;
  }
  return (s+'</svg>\n').replace(/[ \n]+</g,'<');
}
for(const ground of [true,false]){
  const svg=sheet(ground);
  if(/NaN|undefined/.test(svg))throw Error('Missing architectural data');
  const name=ground?'plan-ground.svg':'plan-floor.svg';
  fs.writeFileSync(path.join(dir,name),svg);
  console.log(name,Buffer.byteLength(svg));
}
