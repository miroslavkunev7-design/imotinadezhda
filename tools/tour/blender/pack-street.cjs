/* Calibrated sRGB albedo detail for the exterior. Run with TOUR_WORK set to
   the same asset cache as pack-surfaces. All scans are CC0 from Poly Haven.
   Local colour variation is relative to each scan's mean: the renderer keeps
   the global colour and illumination from the original architectural model. */
'use strict';
const sharp=require('sharp');
const path=require('node:path');
const src=path.join(process.env.TOUR_WORK,'assets/tex');
const dst=path.resolve(__dirname,'../../../mobile/tour/shumen/models');
const tiles=[
  'marble_01','concrete_pavers_02','concrete_tiles_02',
  'concrete_pavement_02','asphalt_02','asphalt_04',
  'grass_ground','white_plaster_02','grass_path_2'
];
const channel=v=>Math.max(0,Math.min(255,Math.round(v)));
async function assemble(size,suffix,quality){
  // The gutter is 1/64 of the cell width at both resolutions.
  const pad=size/64,edge=size-2*pad;
  const raw={width:3*size,height:3*size,channels:3};
  const atlas=Buffer.alloc(raw.width*raw.height*3);
  for(const [index,name] of tiles.entries()){
    const pixels=await sharp(path.join(src,name,name+'_diff_2k.jpg'))
      .resize(edge,edge,{fit:'fill'}).removeAlpha().raw().toBuffer();
    const mean=[0,0,0],count=edge*edge;
    for(let i=0;i<pixels.length;i++)mean[i%3]+=pixels[i]/count;
    let variance=0;
    for(let i=0;i<pixels.length;i++)variance+=(pixels[i]-mean[i%3])**2;
    const gain=Math.min(3.55,24/Math.sqrt(variance/pixels.length));
    const x0=(index%3)*size,y0=(2-Math.floor(index/3))*size;
    for(let y=0;y<size;y++)for(let x=0;x<size;x++){
      const from=3*(((y+edge-pad)%edge)*edge+(x+edge-pad)%edge);
      const to=3*((y+y0)*raw.width+x+x0);
      for(let c=0;c<3;c++)atlas[to+c]=channel(127.5+gain*(pixels[from+c]-mean[c]));
    }
  }
  const info=await sharp(atlas,{raw}).webp({quality,effort:5,smartSubsample:true})
    .toFile(path.join(dst,'street'+suffix+'.webp'));
  console.log(raw.width,info.size);
}
(async()=>{
  await assemble(896,'',76);
  await assemble(384,'-mobile',78);
})().catch(err=>{console.error(err);process.exitCode=1;});
