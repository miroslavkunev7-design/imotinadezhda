/* GPU material data from the CC0 Poly Haven inputs used by the Blender files.
   One lookup returns detailed albedo variation (Y) and the two tangent-space
   normal components (Cb, Cr). Wrap each tile before atlas mipmap generation. */
const path=require('node:path');
const sharp=require('sharp');
const folder=path.join(process.env.TOUR_WORK,'assets/tex');
const target=path.resolve(__dirname,'../../../mobile/tour/shumen/models/detail.webp');
const tiles=[
  'plastered_wall','brushed_concrete','natural_walnut_veneer','oak_veneer_01',
  'rough_linen','concrete_pavers_02','beige_wall_002','asphalt_04',
  'laminate_floor_02','marble_01','leafy_grass','concrete_floor_02',
  'concrete_tiles_02','concrete_pavement_02','asphalt_02','leaf_scattered_gravel'
];
const n=512,border=10,w=4,h=4,cell=n+2*border;
const dims={width:w*cell,height:h*cell,channels:3};
const result=Buffer.alloc(dims.width*dims.height*3);
const loadMap=(key,kind)=>{
  let img=sharp(path.join(folder,key,key+'_'+kind+'_2k.jpg')).resize(n,n);
  if(kind==='diff')img=img.greyscale();
  return img.raw().toBuffer();
};
const q=v=>Math.min(255,Math.max(0,Math.round(v)));
async function place(key,idx){
  const [col,normal]=await Promise.all([loadMap(key,'diff'),loadMap(key,'nor_gl')]);
  const count=n*n, avg=col.reduce((a,b)=>a+b)/count;
  const dev=Math.sqrt(col.reduce((a,b)=>a+(b-avg)**2,0)/count);
  const x0=idx%w*cell,y0=(h-1-Math.floor(idx/w))*cell;
  const factor=Math.min(6.5,31/Math.max(1,dev));
  for(let y=0;y<cell;y++)for(let x=0;x<cell;x++){
    const i=((y-border+n)%n)*n+(x-border+n)%n;
    const dest=((y+y0)*dims.width+(x+x0))*3;
    const L=127.5+(col[i]-avg)*factor;
    const X=normal[3*i]-127.5,Y=normal[3*i+1]-127.5;
    result[dest]=q(L+X);
    result[dest+1]=q(L-.509*X-.194*Y);
    result[dest+2]=q(L+Y);
  }
  console.log(key,'mean',avg.toFixed(1),'deviation',dev.toFixed(1));
}
(async()=>{
  for(const [index,key] of tiles.entries())await place(key,index);
  const out=await sharp(result,{raw:dims}).webp({quality:71,effort:5,smartSubsample:true}).toFile(target);
  console.log(out.size,target);
})().catch(err=>{console.error(err);process.exitCode=1});
