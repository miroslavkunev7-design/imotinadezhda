// Pre-filter the lighting atlases on the build machine. Smaller devices
// spend a quarter of the GPU memory on these five maps, including mipmaps.
const path = require('node:path');
const fs = require('node:fs/promises');
const sharp = require('sharp');
const models = path.resolve(__dirname, '../../mobile/tour/shumen/models');
const requested = process.argv.slice(2);
// The street masks and distant window reflections have different sampling
// densities. Preserve more detail for the shadows near the pedestrian.
const sizes=new Map([
  ['day',[2048,82]],['detail',[1596,70]],['ground',[1536,92]],
  ['roots',[768,89]],['fronts',[768,82]]
]);
sharp.cache(false);
sharp.concurrency(1);
(async()=>{
  const parts=requested.length?requested:['shell','bds','core','site','interior',...sizes.keys()];
  for(const name of parts){
    const src=path.resolve(models,name+'.webp');
    // Preserve the ratio of tile size and border on the data atlas so
    // all normal maps address the same texels at either resolution.
    const compact=sizes.get(name);
    const dest=path.resolve(models,name+(compact?'-mobile':'-2k')+'.webp');
    const meta=compact
      ?await sharp(src).resize(compact[0]).webp({quality:compact[1],effort:6,smartSubsample:true}).toFile(dest)
      :await sharp(src).resize(2048,2048,{fit:'fill',kernel:'lanczos3'})
        .sharpen({sigma:.54,m1:.36,m2:.58}).webp({quality:93,effort:5,smartSubsample:true}).toFile(dest);
    const old=(await fs.stat(src)).size;
    console.log(name,Math.round(old/1024),'→',Math.round(meta.size/1024),'KiB');
  }
})().catch(error=>{console.error(error);process.exitCode=1});
