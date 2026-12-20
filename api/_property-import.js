"use strict";
const {randomUUID,createHash}=require("node:crypto");
const SB=require("./_supabase-env.js");
const sources=require("./_property-sources.js");
const drafts=require("./_olx-drafts.js");
const drive=require("./_olx-drive.js");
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
  const ext=bytes[0]===255&&bytes[1]===216&&bytes[2]===255?"jpg":
    bytes.subarray(0,8).toString("hex")==="89504e470d0a1a0a"?"png":
    bytes.toString("ascii",0,4)==="RIFF"&&bytes.toString("ascii",8,12)==="WEBP"?"webp":"";
  if(length<1500||!ext||mime!=="image/"+(ext==="jpg"?"jpeg":ext))fail("photo_error");
  return {bytes,mime,ext,hash:hash(bytes)};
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

async function persist(ctx,ad,check,access){
  const images=await gallery(ad,check).catch(()=>fail("photo_error"));
  return withLease(ctx,async()=>{
    const match=await drafts.lookup(ctx,ad).catch(()=>fail("draft_failed"));
    if(match)return {duplicate:true};
    const {folderId}=await drive.save(ctx,ad,images,access);
    const saved=await drafts.save(ctx,ad,images,folderId).catch(()=>fail("draft_failed"));
    return {...saved,folderId};
  });
}
module.exports={persist,preflight:drive.preflight,gallery};
