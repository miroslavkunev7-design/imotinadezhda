"use strict";
// One-off, server-only migration. No public HTTP handler. Never overwrite source objects.
const {rest,rows,pics,exclusive}=require("./photo-inventory.cjs");
const {source,pathURL}=require("./photo-check.cjs");
const {hash,protect,contacts}=require("../api/_photo-privacy.js");
const sharp=require("sharp");
sharp.cache(false);
sharp.concurrency(1);
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const dir="/storage/v1/object/nd-files/photo-recovery/";
const errCode=e=>/^[\w]{1,90}$/.test(e?.message)?e.message:"unexpected";
const digest=b=>hash(Buffer.from(JSON.stringify(b)));
async function stage(url,body,type) {
  try {
    await rest(url,{method:"POST",headers:{"Content-Type":type,"x-upsert":"false"},body});
  } catch(e) { if(!/HTTP_(400|409)/.test(e.message))throw e; }
  const check=Buffer.from(await (await rest(url)).arrayBuffer());
  if(hash(check)!==hash(body))throw Error("storage_verification");
}
async function processListing(row,own,stats,apply) {
  const d=row.data,paths=pics(d),isExclusive=exclusive(d.exclusive);
  if(!paths.length)return;
  const next=paths.slice(),hashes=Array.isArray(d.photoHashes)&&d.photoHashes.length===paths.length?d.photoHashes.slice():null;
  let changed=0,views=0,phones=0,errors=0;
  const images=paths.map((_,i)=>i);
  if(+d.num===174)images.sort((a,b)=>+![5,8].includes(a)-+![5,8].includes(b));
  for(const i of images) {
    const p=paths[i];
    try{
      pathURL(p);
      if(/\/safe-v1-[0-9a-f]{64}\.jpg$/.test(p)){stats.skipped++;continue;}
      const bytes=await source(p);
      let result;
      for(let t=0;t<3;t++){
        try{result=await protect(bytes,isExclusive,own);break;}
        catch(e){if(t===2)throw e;await wait(850*(t+1));}
      }
      stats.checked++;
      if(!result.changed)continue;
      const key=hash(result.bytes);
      const path=p.slice(0,p.lastIndexOf("/")+1)+"safe-v1-"+key+".jpg";
      await sharp(result.bytes).resize(1,1,{fastShrinkOnLoad:false}).raw().toBuffer();
      if(apply)await stage(pathURL(path),result.bytes,"image/jpeg");
      next[i]=path;
      if(hashes)hashes[i]=key;
      views+=result.views;phones+=result.phones;changed++;
    }catch(e){
      const code=errCode(e);stats.errors[code]=(stats.errors[code]||0)+1;errors++;
      if(stats.checked===0&&errors>=3) throw Error("configuration");
    }
  }
  if(changed&&apply) {
    const backup={id:row.id,updated_at:row.updated_at,pics:d.pics,cover:d.cover,photoHashes:d.photoHashes,replacements:next};
    await stage(dir+digest(backup)+".json",Buffer.from(JSON.stringify(backup)),"application/json");
    const data={...d,pics:next};
    if(hashes)data.photoHashes=hashes;
    if(typeof d.cover==="string"&&paths.includes(d.cover))data.cover=next[paths.indexOf(d.cover)];
    const query=new URLSearchParams({id:"eq."+row.id,updated_at:"eq."+row.updated_at,select:"id,pics:data->pics"});
    const written=await (await rest("/rest/v1/nd_properties?"+query,{method:"PATCH",
      headers:{"Content-Type":"application/json",Prefer:"return=representation"},body:JSON.stringify({data})})).json();
    if(written.length!==1||JSON.stringify(written[0].pics)!==JSON.stringify(next))throw Error("conflict");
    stats.saved+=changed;
  }
  stats.views+=views;stats.phones+=phones;
  if(+d.num===174)console.log("Photo batch sample",JSON.stringify({changed,errors,views,phones,verified:[5,8].map(i=>next[i]!==paths[i])}));
}
async function run(apply=false) {
  const own=await contacts();
  const list=(await rows("nd_properties","id,updated_at,data")).filter(r=>r.data&&pics(r.data).length).sort((a,b)=>Number(+b.data.num===174)-Number(+a.data.num===174));
  const stats={images:list.reduce((n,r)=>n+pics(r.data).length,0),checked:0,saved:0,skipped:0,views:0,phones:0,errors:{}};
  if(stats.images>950)throw Error("check_scope");
  console.log("Photo run",apply?"apply":"dry",stats.images);
  let stop=false;
  async function worker(){
    while(!stop&&list.length){
      try{await processListing(list.shift(),own,stats,apply);}
      catch(e){const code=errCode(e);stats.errors[code]=(stats.errors[code]||0)+1;
        if(["configuration","HTTP_401","HTTP_403","HTTP_400"].includes(code))stop=true;}
      if(list.length%4===0)console.log("Photo batch",list.length,JSON.stringify(stats));
    }
  }
  await Promise.all(Array.from({length:5},worker));
  console.log("Photo run complete",JSON.stringify(stats));
}
module.exports={run,processListing};
if(require.main===module)run(process.argv.includes("--apply")).catch(e=>{console.error("Photo run error",errCode(e));process.exitCode=1;});
