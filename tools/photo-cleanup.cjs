"use strict";
// One-off, server-only migration. No public HTTP handler. Never overwrite source objects.
const {rest,rows,pics,exclusive}=require("./photo-inventory.cjs");
const {source,pathURL}=require("./photo-check.cjs");
const {hash,detectMany,preview,applyPlan,contacts}=require("../api/_photo-privacy.js");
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
// Independent source hashes keep a retry from rescanning already checked, unchanged files.
const reviewKey=(paths,isExclusive)=>dir+"review-"+digest([paths,isExclusive])+".json";
const reviewBody=(paths,isExclusive)=>Buffer.from(JSON.stringify({version:1,digest:digest([paths,isExclusive])}));
let nextScan=0;
async function batch(items) {
  const start=Math.max(nextScan,Date.now());
  nextScan=start+3200;
  await wait(start-Date.now());
  return detectMany(items);
}
async function processListing(row,own,stats,apply) {
  const d=row.data,paths=pics(d),isExclusive=exclusive(d.exclusive);
  if(!paths.length)return;
  const next=paths.slice(),hashes=Array.isArray(d.photoHashes)&&d.photoHashes.length===paths.length?d.photoHashes.slice():null;
  let changed=0,views=0,phones=0,errors=0;
  const review=await rest(reviewKey(paths,isExclusive)).catch(()=>null);
  if(review && Buffer.from(await review.arrayBuffer()).equals(reviewBody(paths,isExclusive))){stats.skipped+=paths.length;return;}
  const images=[];
  for(let i=0;i<paths.length;i++){
    if(/\/safe-v1-[0-9a-f]{64}\.jpg$/.test(paths[i]))stats.skipped++;
    else images.push(i);
  }
  while(images.length){
    const ids=images.splice(0,6);
    const files=await Promise.all(ids.map(async i=>{
      try{
        const bytes=await source(paths[i]);
        const jpeg=(await preview(bytes)).data;
        return {i,bytes,jpeg,exclusive:isExclusive};
      }catch(e){errors++;stats.errors.read=(stats.errors.read||0)+1;return null;}
    }));
    const group=files.filter(Boolean);
    if(!group.length)continue;
    let plans;
    try { plans=await batch(group); }
    catch(e){
      if(e.quota||e.status===429)throw Error("quota");
      if(group.length>1){
        plans=[];
        for(const item of group){
          try{plans.push((await batch([item]))[0]);}catch(err){if(err.quota)throw Error("quota");plans.push(null);}
        }
      }else plans=[null];
    }
    for(let n=0;n<group.length;n++){
      const {i,bytes}=group[n],p=paths[i];
      try{
      let result;
      for(let attempt=0;attempt<4;attempt++){
        try {
          let plan=plans[n];
          if(attempt){
            const jpeg=await sharp(bytes,{limitInputPixels:40000000}).rotate()
              .resize([0,1540,900,720][attempt],[0,1540,900,720][attempt],{fit:"inside"})
              .normalize().jpeg({quality:95}).toBuffer();
            plan=(await batch([{jpeg,exclusive:isExclusive,precise:true}]))[0];
          }
          result=await applyPlan(bytes,isExclusive,own,plan);break;
        }
        catch(e){
          if(!["photo_ocr_uncertain","unverified","format","polygon","phone"].includes(e.message)||attempt===3)throw e;
        }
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
  if(!errors&&apply)await stage(reviewKey(next,isExclusive),reviewBody(next,isExclusive),"application/json");
  if(!errors)stats.complete+=paths.length;
  stats.views+=views;stats.phones+=phones;
  if(+d.num===174)console.log("Photo batch sample",JSON.stringify({changed,errors,views,phones,verified:[5,8].map(i=>next[i]!==paths[i])}));
}
async function run(apply=false) {

  const model=apply ? require("./chat-model-check.cjs").language().catch(()=>console.log("Language check unavailable")) : null;
  const own=await contacts();
  const list=(await rows("nd_properties","id,updated_at,data")).filter(r=>r.data&&pics(r.data).length).sort((a,b)=>Number(+b.data.num===174)-Number(+a.data.num===174));
  const stats={images:list.reduce((n,r)=>n+pics(r.data).length,0),complete:0,checked:0,saved:0,skipped:0,views:0,phones:0,errors:{}};
  if(stats.images>950)throw Error("check_scope");
  console.log("Photo run",apply?"apply":"dry",stats.images);
  let stop=false,consecutive=0;
  async function worker(){
    while(!stop&&list.length){
      try{await processListing(list.shift(),own,stats,apply);consecutive=0;}
      catch(e){const code=errCode(e);stats.errors[code]=(stats.errors[code]||0)+1;
        if(code==="quota"){consecutive++;if(consecutive>=3)stop=true;else await wait(30000);}
        if(["configuration","HTTP_401","HTTP_403","HTTP_400"].includes(code))stop=true;}
      if(list.length%3===0)console.log("Photo batch",list.length,JSON.stringify(stats));
    }
  }
  await Promise.all(Array.from({length:3},worker));
  console.log("Photo run complete",JSON.stringify(stats));
  if(apply)await verify();
  await model;
}
// Re-read the current rows and private receipts after the migration, including drafts.
async function verify(){
  const data=await rows("nd_properties","num:data->>num,pics:data->pics,exclusive:data->exclusive,status:data->>status,archived:data->archived");
  const totals={listings:data.length,withPhotos:0,images:0,reviewed:0,replaced:0,drafts:0,archive:0,exclusive:0,example174:[]};
  const queue=data.filter(r=>pics(r).length);
  async function check(){
    while(queue.length){
      const row=queue.shift(), paths=pics(row),ex=exclusive(row.exclusive);
      totals.withPhotos++;
      totals.images+=paths.length;
      const isProtected=p=>/\/safe-v1-[0-9a-f]{64}\.jpg$/.test(p);
      totals.replaced+=paths.filter(isProtected).length;
      if(row.status==="Чернова")totals.drafts+=paths.length;
      if(row.archived||row.status==="Архив")totals.archive+=paths.length;
      if(ex)totals.exclusive+=paths.length;
      const receipt=await rest(reviewKey(paths,ex)).catch(()=>null);
      if(receipt&&Buffer.from(await receipt.arrayBuffer()).equals(reviewBody(paths,ex)))totals.reviewed+=paths.length;
      if(+row.num===174)for(const i of [5,8]){
        const p=paths[i];
        if(!isProtected(p)){totals.example174.push(false);continue;}
        const bytes=await source(p);
        await sharp(bytes).resize(1,1,{fastShrinkOnLoad:false}).raw().toBuffer();
        totals.example174.push(p.endsWith("safe-v1-"+hash(bytes)+".jpg"));
      }
    }
  }
  await Promise.all([check(),check(),check()]);
  console.log("Photo verification",JSON.stringify(totals));
  return totals;
}
module.exports={run,processListing,verify};
if(require.main===module)run(process.argv.includes("--apply")).catch(e=>{console.error("Photo run error",errCode(e));process.exitCode=1;});
