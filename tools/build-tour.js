#!/usr/bin/env node
// npm install --prefix /tmp/nd-tour --no-save esbuild@0.25.12 three@0.180.0 meshoptimizer@0.24.0 fflate@0.8.4
// NODE_PATH=/tmp/nd-tour/node_modules node tools/build-tour.js
// Run after exporting meshes, floor plans or panoramas. No server runtime needed.
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const esbuild=require('esbuild');
const base=path.join(__dirname,'..','mobile','tour','shumen');
const file=rel=>path.join(base,rel);
const hash=bytes=>crypto.createHash('sha256').update(bytes).digest('hex').slice(0,12);
const read=name=>fs.readFileSync(file(name));
const outdir=file('dist');
const digest=crypto.createHash('sha256'), assets={};
for(const folder of ['models','pano','pano-furnished','.']){
  if(!fs.existsSync(file(folder)))continue;
  for(const name of fs.readdirSync(file(folder)).sort()){
    if(!/\.(bin|webp|mp3)$/.test(name)||name.startsWith('.')||name.endsWith('-sm.webp'))continue;
    const key=path.posix.join(folder,name), bytes=read(key);
    assets[key]=hash(bytes);
    digest.update(key).update(bytes);
  }
}
const version=digest.digest('hex').slice(0,12);
const fields=require('./tour/navigation.cjs')(base);
const result=esbuild.buildSync({
  entryPoints:{walk:file('viewer.js')},outdir,
  bundle:true,splitting:true,format:'esm',target:'es2020',platform:'browser',charset:'utf8',
  minify:true,legalComments:'inline',define:{WALK_ASSETS:JSON.stringify(assets),WALK_FIELDS:JSON.stringify(fields)},
  metafile:true,entryNames:'[name]',chunkNames:'part-[name]-[hash]',
  nodePaths:process.env.NODE_PATH?.split(path.delimiter)||[],
});
const generated=new Set(Object.keys(result.metafile.outputs).map(name=>path.basename(name)));
for(const name of fs.readdirSync(outdir)){
  if(/^part-(?:world|chunk)-[A-Z0-9]+\.js$/.test(name)&&!generated.has(name))fs.unlinkSync(path.join(outdir,name));
}
const cover=text=>text.replace(/(cover(?:-mobile)?\.webp)(?:\?v=[a-z0-9]+)?/g,
  (_,name)=>name+'?v='+assets[name]);
fs.writeFileSync(file('walk.css'),cover(read('walk.css').toString('utf8')));
// Discover the two module imports while the browser is still parsing
// the viewer. The lightweight fallback does not preload the 3D engine.
const html=read('index.html').toString('utf8')
  .replace(/dist\/part-(chunk|world)-[a-zA-Z0-9]+\.js/g,(_,kind)=>{
    const candidates=[...generated].filter(n=>n.startsWith('part-'+kind+'-'));
    if(candidates.length!==1)throw Error('Viewer preload '+kind);
    return 'dist/'+candidates[0];
  })
  .replace(/lot-plan\.css\?v=[a-z0-9]+/,'lot-plan.css?v='+hash(read('lot-plan.css')))
  .replace(/walk\.css\?v=[a-z0-9]+/,'walk.css?v='+hash(read('walk.css')))
  .replace(/<script [^>]+src="(?:dist\/)?walk\.js\?v=[a-z0-9]+"/,'<script type="module" src="dist/walk.js?v='+hash(read('dist/walk.js'))+'"');
fs.writeFileSync(file('index.html'),html);
console.log('Assets',version,Object.fromEntries(Object.entries(result.metafile.outputs).map(([k,v])=>[path.basename(k),v.bytes])));

// Keep the project host and embedded viewer in sync. The plan opens both
// inline and in a lightbox; both paths must see the same assets on reload.
const mobile=path.resolve(base,'../..');
const readHost=key=>fs.readFileSync(path.resolve(mobile,key),'utf8');
const writeHost=(key,text)=>fs.writeFileSync(path.resolve(mobile,key),text);
const plans=hash(Buffer.concat(['plan-floor.svg','plan-ground.svg','plan-bds.webp','plan-furnished.webp'].map(read)));
writeHost('nc-shumen-tour.js',readHost('nc-shumen-tour.js')
  .replace(/shumen\/index\.html(?:\?v=[a-z0-9]+)?/,'shumen/index.html?v='+hash(html)));
const galleryDir=file('gallery');
const gallery=fs.existsSync(galleryDir)
  ?hash(Buffer.concat(fs.readdirSync(galleryDir).sort().filter(q=>q.endsWith('.webp')).map(q=>read('gallery/'+q)))):'1';
writeHost('nc-shumen.css',cover(readHost('nc-shumen.css'))
  .replace(/(gallery\/[\w-]+-sm\.webp)(?:\?v=[a-z0-9]+)?/g,(_,name)=>name+'?v='+gallery));
let host=cover(readHost('nc-shumen.html'))
  .replace(/var GALLERY_VERSION="[^"]+";/,'var GALLERY_VERSION="'+gallery+'";')
  .replace(/var WALK_PLAN_VERSION="[^"]+";/,'var WALK_PLAN_VERSION="'+plans+'";');
for(const key of ['nd-project-visual.css','nc-shumen.css','nc-shumen-tour.js','tour/shumen/lot-plan.js','tour/shumen/lot-plan.css','tour/shumen/fonts.css']){
  const re=new RegExp('/mobile/'+key.replace(/\./g,'\\.')+'\\?v=[a-z0-9]+');
  host=host.replace(re,'/mobile/'+key+'?v='+hash(readHost(key)));
}
writeHost('nc-shumen.html',host);
