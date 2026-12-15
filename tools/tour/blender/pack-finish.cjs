/* Supplement to the main lighting atlas. Original Poly Haven UVs are used for
   close views of the trees in pots, terrace furniture and glazed ceramics.
   The 9 scanned albedo tiles use only one texture unit and are shared between
   floors. Sixteen texture coordinates from the lightmap are never needed by
   these vertex-lit triangles. */
const path=require('node:path');
const tiles=[
  ['potted_plant_02','leaves'], ['potted_plant_01','leaves'], ['potted_plant_04'],
  ['outdoor_table_chair_set_01','chair'], ['outdoor_table_chair_set_01','table'], ['wicker_basket_02'],
  ['ceramic_vase_01'], ['ceramic_vase_02'], ['ceramic_vase_04']
];
const first=60;
const channel=(name,sub)=>[name,sub].filter(Boolean).join('_');
const style=new Map(tiles.map((spec,i)=>[channel(...spec),first+i]));
module.exports=style;

if(require.main===module){
  const sharp=require('sharp');
  const root=path.join(process.env.TOUR_WORK,'assets/models');
  const dest=path.resolve(__dirname,'../../../mobile/tour/shumen/models/finish.webp');
  const w=384,pad=6,side=w+pad*2,size=side*3;
  (async()=>{
    const parts=[];
    for(const [i,tile] of tiles.entries()){
      const src=path.join(root,tile[0],'textures',channel(...tile)+'_diff_1k.jpg');
      const input=await sharp(src).resize(w,w).removeAlpha()
        .extend({top:pad,bottom:pad,right:pad,left:pad,extendWith:'copy'})
        .raw().toBuffer();
      parts.push({input,raw:{width:side,height:side,channels:3},left:i%3*side,top:(2-Math.floor(i/3))*side});
    }
    const result=await sharp({create:{width:size,height:size,channels:3,background:'#7f7f7f'}})
      .composite(parts).webp({quality:79,effort:5}).toFile(dest);
    console.log(dest,result.size);
  })().catch(error=>{console.error(error);process.exitCode=1});
}
