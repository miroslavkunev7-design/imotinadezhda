"use strict";
const {randomUUID,createHash}=require("node:crypto");
const SB=require("./_supabase-env.js");
const sources=require("./_property-sources.js");
const drafts=require("./_olx-drafts.js");
const drive=require("./_olx-drive.js");
const redaction=require("./_property-redact.js");
const privacy=require("./_photo-privacy.js");
const hash=b=>createHash("sha256").update(b).digest("hex");
const fail=code=>{throw Error(code);};

// Cross-instance lease for a single agency. No phone, link or account data
// enter the lease. A stalled invocation cannot release a newer writer's lock.
async function withLease(ctx,work){
  const key=SB.serviceRole();
  if(!key)fail("busy");
  const name="ted-property-lease:"+hash(ctx.tenantId),ticket=randomUUID();
  const url=SB.url()+"/rest/v1/nd_secrets";
  async function send(method,filter,body){
    const r=await fetch(url+filter,{method,signal:AbortSignal.timeout(6000),
      redirect:"error",cache:"no-store",headers:{apikey:key,Authorization:"Bearer "+key,
      Prefer:"return=minimal","Content-Type":"application/json"},body:body&&JSON.stringify(body)});
    if(!r.ok)fail("busy");
  }
  const filter="?key=eq."+encodeURIComponent(name);
  await send("DELETE",filter+"&updated_at=lt."+encodeURIComponent(new Date(Date.now()-600000).toISOString()));
  await send("POST","",{key:name,value:{ticket},updated_at:new Date().toISOString()});
  try{return await work();}
  finally{await send("DELETE",filter+"&value-%3E%3Eticket=eq."+ticket).catch(()=>{});}
}

function extension(bytes,mime){
  const ext=bytes[0]===255&&bytes[1]===216&&bytes[2]===255?"jpg":
    bytes.subarray(0,8).toString("hex")==="89504e470d0a1a0a"?"png":
    bytes.toString("ascii",0,4)==="RIFF"&&bytes.toString("ascii",8,12)==="WEBP"?"webp":"";
  if(!ext||mime!=="image/"+(ext==="jpg"?"jpeg":ext))fail("photo_error");
  return ext;
}

async function download(url,check){
  if(!await check(url))fail("photo_error");
  const res=await fetch(url,{headers:{Accept:"image/jpeg,image/webp,image/png"},
    signal:AbortSignal.timeout(9500),redirect:"error",credentials:"omit",cache:"no-store"});
  if(!res.ok||res.redirected||!res.body||Number(res.headers.get("content-length"))>4000000)fail("photo_error");
  let length=0; const parts=[];
  for await(const part of res.body){
    length+=part.length;
    if(length>4000000)fail("photo_error");
    parts.push(part);
  }
  const bytes=Buffer.concat(parts),mime=(res.headers.get("content-type")||"").split(";")[0].toLowerCase();
  if(length<1500)fail("photo_error");
  return {bytes,mime,ext:extension(bytes,mime),hash:hash(bytes)};
}
async function gallery(ad,check){
  const urls=[...new Set(ad.photos.map(url=>sources.photoUrl(url,ad.site)))];
  if(!urls.length||urls.includes(null)||urls.length>40)fail("photo_error");
  const files=new Map();let total=0;
  for(let i=0;i<urls.length;i+=3){
    const chunk=await Promise.all(urls.slice(i,i+3).map(u=>download(u,check)));
    chunk.forEach((image,j)=>{
      total+=image.bytes.length;
      if(total>28000000)fail("photo_error");
      if(!files.has(image.hash))files.set(image.hash,{image,url:urls[i+j]});
    });
  }
  ad.photos=[...files.values()].map(item=>item.url);
  ad.photoHashes=[...files.keys()];
  return [...files.values()].map(item=>item.image);
}

async function cleanedGallery(originals,verifiedPhone,checkpoint,site,exclusive=false){
  const own=await privacy.contacts().catch(()=>fail("photo_ocr_unavailable"));
  const {images,redacted,matched}=await redaction.scrub(originals,verifiedPhone,checkpoint,site,own);
  if(!Array.isArray(images)||images.length!==originals.length)fail("photo_error");
  let total=0,changed=0;
  for(let i=0;i<images.length;i++){
    const image=images[i],before=originals[i];
    if(!Buffer.isBuffer(image?.bytes)||!image.bytes.length||image.bytes.length>5000000||
       image.ext!==before.ext||image.mime!==before.mime||extension(image.bytes,image.mime)!==image.ext||
       hash(image.bytes)!==image.hash)fail("photo_error");
    total+=image.bytes.length;
    if(total>28000000)fail("photo_error");
    if(before.hash!==image.hash){
      changed++;
      // Decode the newly encoded output as well. A valid header/hash alone does
      // not prove that the entire new file is readable or has the right size.
      const sharp=require("sharp"),opts={limitInputPixels:24000000,failOn:"warning"};
      const [source,result]=await Promise.all([
        sharp(before.bytes,opts).metadata(),sharp(image.bytes,opts).metadata()
      ]).catch(()=>fail("photo_error"));
      const rotated=source.orientation>=5&&source.orientation<=8;
      if(result.width!==(rotated?source.height:source.width)||result.height!==(rotated?source.width:source.height)||
         result.format!==source.format||(result.pages||1)!==1)fail("photo_error");
      await sharp(image.bytes,opts).resize(1,1,{fastShrinkOnLoad:false}).raw().toBuffer().catch(()=>fail("photo_error"));
    }
  }
  if(redacted!==changed)fail("photo_error");
  if(verifiedPhone!==undefined&&(!Number.isInteger(matched)||matched<0||matched>redacted))fail("photo_error");
  // Imports and repairs must pass the same view and phone checks as manual uploads.
  // Keep the source format so Drive and CRM store identical, correctly named files.
  const protectedImages=[];
  try {
    for(let i=0;i<images.length;i+=5){
      if(i)await checkpoint?.();
      const chunk=images.slice(i,i+5), batch=[];
      for(const image of chunk)batch.push({jpeg:(await privacy.preview(image.bytes)).data,exclusive});
      const plans=await privacy.detectMany(batch);
      for(const [j,image] of chunk.entries()){
        const result=await privacy.applyPlan(image.bytes,exclusive,own,plans[j]);
        if(!result.changed){protectedImages.push(image);continue;}
        const bytes=image.ext==="jpg"?result.bytes:await require("sharp")(result.bytes).toFormat(image.ext).toBuffer();
        total+=bytes.length-image.bytes.length;
        if(bytes.length>5000000||total>28000000||extension(bytes,image.mime)!==image.ext)fail("photo_error");
        protectedImages.push({...image,bytes,hash:hash(bytes)});
      }
    }
  } catch(e) {
    if(["taken","photo_error"].includes(e?.message))throw e;
    fail("photo_ocr_uncertain");
  }
  return {images:protectedImages,redacted:protectedImages.filter((v,i)=>v.hash!==originals[i].hash).length,matched};
}

async function persist(ctx,ad,check,access,screen){
  screen?.event?.("photos");
  const originals=await gallery(ad,check).catch(()=>fail("photo_error"));
  const lookup=()=>drafts.lookup(ctx,ad).catch(()=>fail("draft_failed"));
  const first=await lookup();
  if(first){
    if(first.driveFolderId&&typeof drafts.repair==="function"){
      return withLease(ctx,async()=>await drafts.repair(ctx,ad,access,screen)||{duplicate:true});
    }
    return {duplicate:true};
  }
  await screen?.checkpoint?.();
  screen?.event?.("clean");
  const {images,redacted}=await cleanedGallery(originals,ad.phone,screen?.checkpoint,ad.site);
  ad.photoHashes=images.map(image=>image.hash);
  await screen?.checkpoint?.();
  return withLease(ctx,async()=>{
    if(await lookup())return {duplicate:true};
    if(screen?.closed?.())fail("unavailable");
    await screen?.commit?.();
    screen?.event?.("drive");
    const {folderId}=await drive.save(ctx,ad,images,access);
    // A disconnected screen must not prevent the second half of a committed import.
    try{screen?.event?.("draft");}catch{}
    const saved=await drafts.save(ctx,ad,images,folderId,{phoneScrubbed:true}).catch(()=>fail("draft_failed"));
    return {...saved,folderId,redacted};
  });
}
module.exports={persist,preflight:drive.preflight,gallery,cleanedGallery};
