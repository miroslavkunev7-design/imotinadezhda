// Rectilinear camera views of the rendered project. A shifted lens, like an
// architectural camera, keeps verticals parallel. No stock interiors.
// TOUR_WORK is the Blender working directory with the full resolution PNGs.
const path=require('node:path');
const fs=require('node:fs/promises');
const sharp=require('sharp');
const root=path.resolve(__dirname,'../../mobile/tour/shumen');
const gallery=process.env.GALLERY_DIR||path.join(root,'gallery');
const size=Number(process.env.WIDTH)||1440;
// slug, actual camera, heading, lens rise in degrees, horizontal angle, finish
const photos=[
  ['front','ext_front',0,21,99],
  ['entrance','ext_entry',-91,-5,97],
  ['lobby','lobby_entry',-59,-6,103],
  ['stairs','stair_g',14,5,85],
  ['landing','landing'],
  ['street','ext_street',35,17,96],
  ['living-a','a3_kitchen',-161,-12,94],
  ['living-b','a4_kitchen',175,-10,90],
  ['day-a','a3_kitchen',-166,-12,94,true],
  ['day-b','a4_kitchen',175,-10,90,true],
  ['master-a','a3_bed5',-42,-8,92,true],
  ['balcony-a','a3_balcony',-131,-13,97,true]
];
sharp.concurrency(1);
sharp.cache(false);
const rad=Math.PI/180;
function rectilinear({data,info},yaw,rise,fov,width){
  const w=Math.round(width*1.5),h=Math.round(w*.75);
  const buffer=Buffer.alloc(w*h*3);
  const W=info.width,H=info.height;
  const focal=(w/2)/Math.tan(fov*rad/2);
  const shift=Math.tan(rise*rad);
  const a=H/Math.PI;
  for(let i=0;i<w;i++){
    const dx=(i+.5-w/2)/focal;
    const u=W*((1.5+(yaw*rad+Math.atan(dx))/(Math.PI*2))%1)-.5;
    const X=Math.floor(u),x=u-X,baseline=Math.hypot(1,dx);
    const x0=(X+W)%W,x1=(x0+1)%W;
    for(let j=0;j<h;j++){
      const dz=(h/2-j-.5)/focal+shift;
      const v=Math.max(0,Math.min(H-1,H/2-.5-Math.atan2(dz,baseline)*a));
      const y0=Math.floor(v),y1=Math.min(H-1,y0+1),y=v-y0;
      const tl=(y0*W+x0)*3,tr=(y0*W+x1)*3,bl=(y1*W+x0)*3,br=(y1*W+x1)*3;
      for(let k=0;k<3;k++){
        const top=data[tl+k]*(1-x)+data[tr+k]*x;
        const bot=data[bl+k]*(1-x)+data[br+k]*x;
        buffer[(j*w+i)*3+k]=Math.round(top*(1-y)+bot*y);
      }
    }
  }
  return sharp(buffer,{raw:{width:w,height:h,channels:3}});
}
async function render([name,node,yaw,rise,fov,furnished]){
  const layer=furnished?'furnished':'bds';
  const still=yaw==null;
  const src=still?path.join(process.env.TOUR_WORK,'web',node+'.png')
    :path.join(process.env.TOUR_WORK,'renders',layer,'4096-12',node+'.png');
  try{await fs.access(src)}catch(e){
    if(process.env.OPTIONAL)return;
    throw e;
  }
  const input=sharp(src).removeAlpha().toColourspace('srgb');
  const photo=still?input:rectilinear(await input.raw().toBuffer({resolveWithObject:true}),yaw,rise,fov,size);
  const base=path.join(gallery,name);
  if(size>768)await photo.clone().resize(600).webp({quality:79,effort:5}).toFile(base+'-sm.webp');
  const output=await photo.resize(size).sharpen({sigma:.67,m1:.5,m2:.91}).webp({quality:90,effort:5}).toFile(base+'.webp');
  console.log(name,node,output.width,output.height,output.size);
}
(async()=>{
  const keys=process.argv.slice(2);
  await fs.mkdir(gallery,{recursive:true});
  for(const entry of photos)if(!keys.length||keys.includes(entry[0]))await render(entry);
})().catch(err=>{console.error(err);process.exitCode=1});
