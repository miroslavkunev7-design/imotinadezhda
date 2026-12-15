#!/usr/bin/env node
// Run node tools/tour/verify-assets.cjs after building. --live checks the
// exact public GET URLs and compares the served bytes with this checkout.
// --partial is a work-in-progress check while Cycles is still rendering.
'use strict';
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {gunzipSync}=require('node:zlib');
const {promisify}=require('node:util');
const execFile=promisify(require('node:child_process').execFile);
const root=path.resolve(__dirname,'../../mobile');
const tour='tour/shumen/';
const partial=process.argv.includes('--partial'), live=process.argv.includes('--live');
assert.ok(!(live&&partial),'Only complete builds can be checked on the public site');
const hash=data=>createHash('sha256').update(data).digest('hex');
const digest=data=>hash(data).slice(0,12);
const read=name=>fs.readFileSync(path.join(root,name));
const source=name=>read(name).toString('utf8');
const served=new Map();
const add=(name,ver='')=>{
  const data=read(name), key=name+(ver?'?v='+ver:'');
  served.set(key,hash(data));
  return data;
};
const host=add('nc-shumen.html').toString();
function checkReference(text,ref,folder=''){
  const name=folder+ref;
  const ver=digest(read(name));
  assert.ok(text.includes(ref+'?v='+ver),'Stale reference to '+name);
  return add(name,ver).toString('utf8');
}
for(const name of ['nc-shumen.css','nd-project-visual.css',tour+'lot-plan.js',tour+'lot-plan.css'])checkReference(host,name);
const fontList=tour+'fonts.css';
const fontVersion=digest(read(fontList));
const family='family=Bitter:wght@500;600;700';
assert.ok(host.includes(fontList+'?v='+fontVersion+'&amp;'+family),'Stale listing font references');
const fonts=add(fontList,fontVersion+'&'+family).toString('utf8');
for(const match of fonts.matchAll(/url\(\.\/(fonts\/[\w.-]+\.woff2)\)/g)){
  assert.equal(add(tour+match[1]).subarray(0,4).toString(),'wOF2');
}
for(const match of host.matchAll(/url\(\/mobile\/(crm\/assets\/fonts\/[\w.-]+\.woff2)\)/g)){
  assert.equal(add(match[1]).subarray(0,4).toString(),'wOF2');
}
add(tour+'fonts/Bitter-OFL.txt');
const bridge=checkReference(host,'nc-shumen-tour.js');
const frame=checkReference(bridge,tour+'index.html');
for(const name of ['walk.css','lot-plan.css','dist/walk.js'])checkReference(frame,name,tour);
const chunks=fs.readdirSync(path.join(root,tour,'dist')).filter(s=>s.endsWith('.js'));
const bundle=chunks.map(n=>source(tour+'dist/'+n)).join('\n');
for(const chunk of chunks){
  if(chunk==='walk.js')continue;
  assert.ok(bundle.includes('./'+chunk),'Unreferenced chunk '+chunk);
  assert.ok(frame.includes('dist/'+chunk),'Missing module preload '+chunk);
  add(tour+'dist/'+chunk);
}
for(const m of bundle.matchAll(/\.\/(part-[\w-]+\.js)/g))assert.ok(chunks.includes(m[1]),'Missing '+m[1]);
for(const id of [0,1,2,3,'section']){
  const file=`nc-shumen/sheet-${id}.png`;
  assert.ok(host.includes(file),'Missing plan '+file);
  assert.equal(add(file).readUInt32BE(),0x89504e47);
}
add(tour+'credits.txt');
const waiting=[];
function asset(name,{optional=false}={}){
  if(partial&&optional&&!fs.existsSync(path.join(root,tour,name))){
    waiting.push(name);
    return;
  }
  const bytes=read(tour+name),ver=digest(bytes);
  assert.ok(bundle.includes('"'+name+'":"'+ver+'"'),'Missing or stale asset digest for '+name);
  return add(tour+name,ver);
}
function dimensions(bytes){
  const format=bytes.toString('ascii',12,16);
  assert.equal(bytes.toString('ascii',0,4),'RIFF');
  assert.equal(bytes.readUInt32LE(4)+8,bytes.length);
  assert.equal(bytes.toString('ascii',8,12),'WEBP');
  if(format==='VP8X')return [1+bytes.readUIntLE(24,3),1+bytes.readUIntLE(27,3)];
  if(format==='VP8L')return [1+(bytes.readUInt16LE(21)&16383),1+((bytes.readUInt32LE(21)>>>14)&16383)];
  assert.equal(format,'VP8 ');
  return [bytes.readUInt16LE(26)&16383,bytes.readUInt16LE(28)&16383];
}
function size(bytes,w,h,name){
  if(bytes)assert.deepEqual(dimensions(bytes),[w,h],name);
}
const nodes=Object.keys(JSON.parse(source(tour+'coordinates.json')).nodes);
const rooms=nodes.filter(id=>/^a[34]_/.test(id));
assert.equal(nodes.length,39);
assert.equal(rooms.length,22);
const photos=new Map();
const balconies=[1,2,5,6].flatMap(n=>n%2?['a'+n+'_balcony','a'+n+'_loggia']:['a'+n+'_balcony']);
for(const [folder,locations] of [['pano',nodes.concat(balconies)],['pano-furnished',rooms.concat(balconies)]]){
  for(const id of locations){
    const file=folder+'/'+id+'.webp',bytes=asset(file,{optional:true});
    if(!bytes)continue;
    size(bytes,4096,2048,file);
    const sha=hash(bytes);
    assert.ok(!photos.has(sha),file+' duplicates '+photos.get(sha));
    photos.set(sha,file);
  }
}
const gallery=JSON.parse(host.match(/var GAL=(\[[^;]+?\])\.map/)[1]);
assert.equal(gallery.length,12);
const groups=[
  [gallery.flatMap(([n])=>['gallery/'+n+'.webp','gallery/'+n+'-sm.webp']).sort(),'GALLERY_VERSION'],
  [['plan-floor.svg','plan-ground.svg','plan-bds.webp','plan-furnished.webp'],'WALK_PLAN_VERSION'],
];
for(const [names,varName] of groups){
  const files=names.filter(name=>fs.existsSync(path.join(root,tour,name)));
  if(partial)waiting.push(...names.filter(name=>!files.includes(name)));
  else assert.deepEqual(files,names);
  const ver=digest(Buffer.concat(files.map(n=>read(tour+n))));
  assert.ok(host.includes(varName+'="'+ver+'"'),'Rebuild '+varName);
  if(varName==='GALLERY_VERSION'){
    const css=source('nc-shumen.css');
    const refs=[...css.matchAll(/gallery\/[\w-]+\.webp\?v=[a-z0-9]+/g)].map(m=>m[0]);
    assert.ok(refs.length>=4);
    for(const ref of refs){
      const [image,version]=ref.split('?v=');
      assert.ok(files.includes(image),image);
      assert.equal(version,ver,ref);
    }
  }
  for(const n of files){
    const bytes=add(tour+n,ver);
    if(n.startsWith('gallery/'))size(bytes,...(n.endsWith('-sm.webp')?[600,450]:[1440,1080]),n);
    else if(n.endsWith('.webp'))size(bytes,1908,1870,n);
  }
}
for(const [name,width,height] of [['cover.webp',1800,1215],['cover-mobile.webp',1200,810]]){
  const data=asset(name);
  size(data,width,height,name);
  const ref=name+'?v='+digest(data);
  for(const doc of [host,source('nc-shumen.css'),source(tour+'walk.css')]){
    assert.ok(doc.includes(ref),'Missing or stale cover '+name);
  }
}
let triangles=0;
for(const name of ['shell','core','bds','interior','site']){
  const model=gunzipSync(asset('models/'+name+'.bin'));
  const headSize=4+model.readUInt32LE(0);
  const meta=JSON.parse(model.subarray(4,headSize));
  assert.equal(meta.schema,2,name);
  assert.ok(meta.groups.length,name);
  let length=headSize;
  for(const g of meta.groups){
    assert.ok(g.ni>0&&g.ni%3===0&&g.nv>=3&&g.ib>0&&g.vb>0,'Invalid mesh in '+name);
    triangles+=g.ni/3;
    length+=g.ib+g.vb;
  }
  assert.equal(length,model.length,name+' truncated');
  if(name==='interior'){
    if(meta.textiles)size(asset('models/textiles.webp'),2048,2048,'textiles');
    else if(partial)waiting.push('textiles');
    else assert.fail('Interior needs the textile lightmap');
  }
  size(asset('models/'+name+'.webp'),4096,4096,name);
  size(asset('models/'+name+'-2k.webp'),2048,2048,name+'-2k');
}
for(const name of ['detail','finish','hedge','prints','rooms-bds','rooms-interior']){
  const [w,h]=dimensions(asset('models/'+name+'.webp'));
  assert.ok(w>0&&h>0,name);
}
for(const [name,w,h=w] of [
  ['day',4096,1024],['day-mobile',2048,512],['ground',2048],['ground-mobile',1536],
  ['sunlight',3072],['sunlight-mobile',1344],['street',2688],['street-mobile',1152],
  ['bounce',2688,1792],['bounce-mobile',1152,768],['roots',1536],['roots-mobile',768],
  ['fronts',1536],['fronts-mobile',768],['geranium',512,128],['petals',512,256]
])size(asset('models/'+name+'.webp'),w,h,name);
for(const id of [0,1,2]){
  const name='tree-'+id;
  for(const [suffix,w,h] of [['',1024,1024],['-high',1536,1536],['-wood',512,id===1?1024:512]]){
    size(asset('models/'+name+suffix+'.webp'),w,h,name+suffix);
  }
  if(id<2)size(asset('models/'+name+'-distant.webp'),512,512,name+'-distant');
  const bytes=gunzipSync(asset('models/'+name+'.bin'));
  let p=0;
  function verifyIndices(v,n){
    assert.ok(n>0&&n%3===0&&p+n*2<=bytes.length,name+' truncated');
    for(let i=0;i<n;i++,p+=2)assert.ok(bytes.readUInt16LE(p)<v,name+' index out of bounds');
  }
  function geometry(stride){
    const v=bytes.readUInt32LE(p),n=bytes.readUInt32LE(p+4);
    assert.ok(v>0&&v<65535,name+' vertices');
    p+=8+v*stride;
    verifyIndices(v,n);
    return v;
  }
  const trunk=geometry(6);
  geometry(10);
  p+=48**3;  // 3D crown density
  verifyIndices(trunk,(bytes.length-p)/2);
  assert.equal(p,bytes.length,name);
}
for(const name of ['fronts','parking','verges','geranium']){
  const model=gunzipSync(asset('models/'+name+'.bin'));
  let p=4+model.readUInt32LE(0);
  const {version,groups}=JSON.parse(model.subarray(4,p));
  assert.equal(version,1,name);
  assert.ok(groups.length>0,name);
  for(const g of groups){
    assert.ok(g.ni>0&&g.ni%3===0&&g.nv>=3&&g.ib>0&&g.vb>0&&g.scale>0,'Invalid mesh '+name);
    p+=g.vb+g.ib;
    if(name!=='fronts')assert.ok(g.poses.length>0,name+' missing locations');
    if(name==='verges'){
      for(const row of g.poses)assert.ok(row.length===7&&row.every(Number.isFinite)&&row.slice(4).every(v=>v>0),'verge pose');
    }
    if(name==='geranium'){
      // Fixtures hang on the street side. No tray occupies a walking route.
      for(const [x,y,z] of g.poses){
        assert.ok([3.6,6.5,9.4].includes(z),'balcony level');
        assert.ok((x>.38&&x<3.72&&y===-2.05)||(x>8.08&&x<10.6&&y===-1.6),'railing');
      }
    }
  }
  if(name==='parking'){
    const vehicles=require('./blender/vehicles.json');
    assert.deepEqual(groups.flatMap(g=>g.poses).sort((a,b)=>a.name.localeCompare(b.name)),
      vehicles.slice().sort((a,b)=>a.name.localeCompare(b.name)),'vehicle footprints');
  }
  assert.equal(p,model.length,name+' length');
}
assert.ok(asset('models/horizon.bin').length>0,'horizon');
assert.equal(gunzipSync(asset('models/footprints.bin')).length,1536*1536,'floor contacts');
size(asset('models/detail-mobile.webp'),1596,1596,'detail-mobile');
size(asset('models/reflection-2k.webp'),2048,1024,'reflection-2k');
const recordings=asset('foley.mp3');
assert.equal(recordings.toString('ascii',0,3),'ID3');
// The mono MP3 contains 23 half-second cues. Check the seek table
// against its actual size as well as the version stamped into the build.
const info=recordings.indexOf('Info');
assert.ok(info>12&&info<1024,'Missing MP3 frame table');
const samples=recordings.readUInt32BE(info+8)*576/24000;
assert.ok(samples>=11.5&&samples<11.64,'Truncated sound recording');
assert.equal(recordings.readUInt32BE(info+12),recordings.length-(info-13),'Incomplete MP3');
const env=asset('models/reflection.webp');
if(partial&&dimensions(env)[0]===2048)waiting.push('reflection 4k');
else size(env,4096,2048,'reflection');

// Ensure that a new exterior resource can't accidentally skip the public
// revision and checksum check after the local build.
for(const filename of fs.readdirSync(path.join(root,tour,'models'))){
  if(!/\.(webp|bin)$/.test(filename))continue;
  const name=tour+'models/'+filename;
  if(!partial)assert.ok(served.has(name+'?v='+digest(read(name))),name+' not verified');
}
async function production(){
  // Bounded parallelism, no user data, tokens, cookies or modifying requests.
  const urls=Array.from(served),errors=[];
  let bytes=0;
  async function check(){
    while(urls.length){
      const [assetPath,expected]=urls.shift();
      const url='https://imotinadezhda.bg/mobile/'+assetPath;
      try{
        const {stdout}=await execFile('curl',['-fsSL','--max-time','60','--retry','2',
          '--compressed',url],{maxBuffer:24*1024*1024,encoding:'buffer'});
        assert.equal(hash(stdout),expected,assetPath+' has different content');
        bytes+=stdout.length;
      }catch(error){errors.push([url,error.message])}
    }
  }
  await Promise.all([check(),check(),check()]);
  assert.deepEqual(errors,[]);
  console.log(`Live SHA-256 verified for ${served.size} resources (${bytes} bytes).`);
}
console.log(`Local build: ${triangles} model triangles, ${photos.size} panoramas, ${served.size} public resources.`);
if(waiting.length)console.log('Pending:',waiting.join(' '));
if(live)production().catch(error=>{console.error(error);process.exitCode=1});
