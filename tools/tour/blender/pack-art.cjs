/* Original interior prints, shared by Cycles, the 3D plans and WebGL.
 * The four prints have their own canvas coordinates, independent of the
 * light atlas. A close-up of a frame should not reveal a 40-pixel lightmap.
 * Run with NODE_PATH pointing to sharp, as for pack-surfaces.cjs. */
const path=require('node:path');
const sharp=require('sharp');
const output=path.resolve(__dirname,'../../../mobile/tour/shumen/models/prints.webp');
const size=704;
let seed=247617;
function random(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296}
const bg=c=>'<rect width="1000" height="1000" fill="#'+c+'"/>';
const fill=(d,c,o=1)=>'<path d="'+d+'" fill="#'+c+'" opacity="'+o+'"/>';
const line=(d,c='503827',w=3)=>'<path d="'+d+'" fill="none" stroke="#'+c+'" stroke-width="'+w+'" stroke-linecap="round"/>';
const circle=(x,y,r,c)=>'<circle cx="'+x+'" cy="'+y+'" r="'+r+'" fill="#'+c+'"/>';
function ridge(h,delta,p,x0=0,x1=1000){
  let d='M'+x0+' 1020';
  for(let i=0;i<=400;i++){
    const x=(x1-x0)*i/400+x0;
    const y=h+delta*(.72*Math.sin(.006*x+p)+.35*Math.cos(.009*x+3*p)+.051*Math.sin(.047*x+p)+.032*Math.cos(.079*x+p))+.008*x+random()*5;
    d+=' L'+x.toFixed(1)+' '+y.toFixed(1);
  }
  return d+' L'+x1+' 1020Z'
}
function mountains(){
 let s=bg('eee3cf')+circle(703,334,156,'c27857');
 for(const [i,c] of ['dfccb5','c3b39e','aea893','7b7864','4d5447'].entries()){
  s+=fill(ridge(435+i*115,92+i*12,i*1.41),c);
 }
 for(let i=0;i<3;i++){
   let x=235+64*i,y=295-(i===1?52:0)+random()*20;
   s+=line('M'+x+' '+y+'q18 -4 30 9 q15 -18 33 -13','594332',4);
 }
 return s;
}
function branch(){
 let s=bg('efe9db')+circle(624,396,239,'e4c3a2')+
    fill('M0 801Q181 566 357 687T1000 823V1000H0Z','c29d79');
 s+=line('M715 990Q666 660 521 526T325 139','3c5044',5);
 for(const [i,[x,y,a,l]] of [[324,145,-17,145],[362,236,-68,202],[383,304,22,203],[419,385,-69,245],[447,425,42,247],[510,517,-92,267],[579,601,29,270],[626,704,-70,220],[669,814,37,222]].entries()){
   s+='<g transform="translate('+x+' '+y+') rotate('+a+')">'+
     fill('M0 0 Q-88 -77 0 -'+l+' C98 -120 61 -55 0 0Z',['53614a','7e886c','384d44'][i%3])+
     line('M0 -3Q-13 -65 0 -'+(l*.89),'d9c6a6',2)+'</g>';
 }
 return s;
}
function arches(){
 let s=bg('eee4d3')+fill('M67 885V435A298 298 0 0 1 663 435V885Z','b75b3b')+
   circle(755,248,134,'c8995a')+fill('M0 925C181 520 812 627 1000 534V1000H0Z','354d48');
 for(let i=0;i<18;i++){
   const x=355+i*14,r=304-i*14;
   s+=line('M'+x+' 936V570a'+r+' '+r+' 0 0 1 '+r*2+' 0V936','f0dfc0',4);
 }
 return s;
}
function harbour(){
 let s=bg('ece5d7')+circle(380,334,163,'d19568')+fill(ridge(541,105,4),'b8bdbc')+
   fill(ridge(600,82,2.1),'677e84')+fill('M0 624H1000V1000H0Z','bed0ce');
 for(let i=0;i<228;i++){
   let x=72+random()*871,y=631+random()*299;
   s+=line('M'+x+' '+y+'h'+(8+random()*60),(x>270&&x<410)?'f5e4d3':(i%2?'f0ebdd':'9ab1b3'),1+random()*5);
 }
 s+=fill('M475 785L567 590L562 785Z M608 765L578 647V763Z','fff8eb');
 s+=fill('M461 797H633L612 815H491Z M570 801V574L575 573V802Z','3d494c');
 return s;
}
async function art(){
 let html='<svg xmlns="http://www.w3.org/2000/svg" width="1408" height="1408" viewBox="0 0 2000 2000">';
 for(const [i,make] of [mountains,branch,arches,harbour].entries()){
   // The top pair of images corresponds to UV y > .5.
   html+='<g transform="translate('+i%2*1000+' '+(i<2?1000:0)+')">'+
     bg('f2eddf')+'<svg x="65" y="65" width="870" height="870" viewBox="0 0 1000 1000">'+make()+'</svg></g>';
 }
 const pixels=await sharp(Buffer.from(html+'</svg>')).removeAlpha().raw().toBuffer();
 for(let i=0;i<pixels.length;i+=3){
    const t=(random()+random()-1)*4;
    for(let n=0;n<3;n++)pixels[i+n]=Math.min(255,Math.max(0,Math.round(pixels[i+n]+t)));
 }
 const data=await sharp(pixels,{raw:{width:2*size,height:2*size,channels:3}})
  .webp({quality:86,effort:5}).toFile(output);
 console.log('prints',data.size);
}
art().catch(e=>{console.error(e);process.exitCode=1});
