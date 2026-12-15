// Downsample the actual Cycles views as prefiltered, local sources of
// reflected light. This texture is never used as a background in the walk.
const path=require('node:path');
const fs=require('node:fs');
const sharp=require('sharp');
const root=path.resolve(__dirname,'../../mobile/tour/shumen');
const layout=require(path.join(root,'probe-layout.json'));
const preview=process.argv.includes('--preview');
const w=256,h=128,columns=4;
sharp.cache(false);
async function compile(mode){
  const layers=[];
  for(const [index,id] of layout.entries()){
    const interior=/^a\d/.test(id);
    const source=mode==='interior'&&interior?'pano-furnished':'pano';
    let file=path.join(root,source,id+'.webp');
    if(preview&&!fs.existsSync(file)){
      file=path.join(root,'pano',interior?id.slice(0,2)+'_living.webp':'f1_hall.webp');
    }
    const input=await sharp(file).resize(w,h,{fit:'fill',kernel:'lanczos3'}).blur(.59).png().toBuffer();
    layers.push({input,top:Math.floor(index/columns)*h,left:(index%columns)*w});
  }
  const to=path.join(root,'models','rooms-'+mode+'.webp');
  const info=await sharp({create:{width:w*columns,height:8*h,channels:3,background:'#797169'}})
    .composite(layers).removeAlpha().webp({quality:87,effort:5}).toFile(to);
  console.log(mode,info.size,'bytes,',layers.length,'local probes');
}
(async()=>{
  for(const mode of ['bds','interior'])await compile(mode);
})().catch(err=>{console.error(err);process.exitCode=1});
