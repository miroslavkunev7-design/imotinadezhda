// Private archive for the CRM's explicitly approved property import only.
// The caller serializes imports per account. Only a verified repair can replace media.
"use strict";
const {createHash,randomBytes}=require("node:crypto");
const {TOKENS,deps}=require("../packages/connectors/runtime.js");
const {capabilities}=require("../packages/connectors/google-suite.js");
const API="https://www.googleapis.com/drive/v3/files";
const UPLOAD="https://www.googleapis.com/upload/drive/v3/files";
const FOLDER="application/vnd.google-apps.folder";
const FIELDS="id,name,parents,mimeType,shared,trashed,ownedByMe,driveId,appProperties,size,sha256Checksum";
const TYPES={"image/jpeg":"jpg","image/png":"png","image/webp":"webp"};
const sessions=new WeakMap();
const hash=b=>createHash("sha256").update(b).digest("hex");
const fail=code=>{throw Error(code);};

async function request(session,url,options={}) {
  try {
    const r=await deps.fetch(url,{
      method:options.method||(options.body?"POST":"GET"),body:options.body,redirect:"error",cache:"no-store",
      signal:AbortSignal.timeout(12000),headers:{Authorization:"Bearer "+session.access,
        Accept:"application/json",...(options.type?{"Content-Type":options.type}:{}),
        ...(options.etag?{"If-Match":options.etag}:{})}
    });
    if(!r.ok||r.redirected)throw Error();
    const data=await r.json();
    return options.withTag?{data,etag:r.headers.get("etag")}:data;
  } catch {fail("drive_unconfirmed");}
}
function privateFile(file,parent,mime) {
  if(typeof file?.id!=="string"||!/^[-\w]{1,200}$/.test(file.id)||file.shared!==false||
     file.trashed!==false||file.ownedByMe!==true||file.driveId||file.mimeType!==mime||
     (parent&&(!Array.isArray(file.parents)||file.parents.length!==1||file.parents[0]!==parent)))
    fail("drive_private");
}

async function preflight(ctx) {
  if(!ctx?.tenantId||!ctx.userId||!ctx.token)fail("drive_required");
  const auth=await TOKENS.ensureAccess(ctx,"drive").catch(()=>null);
  if(!auth?.ok||!auth.connector_id||!auth.access_token||auth.read_only!==false||
     !Array.isArray(auth.scopes)||!capabilities(auth.scopes,"drive").includes("upload"))fail("drive_required");
  const session={access:auth.access_token,tenantId:ctx.tenantId,userId:ctx.userId,token:ctx.token,
    scope:hash(JSON.stringify([ctx.tenantId,ctx.userId])).slice(0,20),expires:Date.now()+10*60*1000};
  const root=await request(session,API+"/root?fields="+FIELDS);
  privateFile(root,null,FOLDER);
  session.root=root.id;
  const handle=Object.freeze({});
  sessions.set(handle,session);
  return handle;
}

async function list(session,q) {
  // Include trashed items. Never silently recreate an archive removed by the user.
  const query=new URLSearchParams({q,spaces:"drive",corpora:"user",pageSize:"100",
    fields:"nextPageToken,incompleteSearch,files("+FIELDS+")"});
  const data=await request(session,API+"?"+query);
  if(!Array.isArray(data?.files)||data.incompleteSearch||data.nextPageToken)fail("drive_unconfirmed");
  return data.files;
}
async function folder(session,parent,key,name) {
  const tag=session.scope+":"+key;
  // A moved, shared, or duplicate folder with this key is a conflict.
  const candidates=await list(session,"appProperties has { key='ndTed' and value='"+tag+"' }");
  if(candidates.length>1)fail("drive_private");
  const file=candidates[0]||await request(session,API+"?fields="+FIELDS,{
    type:"application/json",body:JSON.stringify({name,mimeType:FOLDER,parents:[parent],appProperties:{ndTed:tag}})
  });
  privateFile(file,parent,FOLDER);
  if(file.appProperties?.ndTed!==tag)fail("drive_private");
  return file.id;
}
function payload(ad,images,originalUnits=false) {
  if(!/^[a-zA-Z0-9]{1,128}$/.test(ad?.id||"")||!ad.site||!ad.url||!ad.title||!ad.ownerEvidence||
     !ad.description?.trim()||!/^\d{8,9}$/.test(String(ad.phone||"").replace(/\D/g,"").replace(/^(?:00359|359|0)/,""))||
     !["Бургас","Шумен"].includes(ad.city)||!Array.isArray(images)||!images.length)fail("drive_incomplete");
  const files=images.map(({bytes,mime,ext,hash:digest},i)=>{
    if(!Buffer.isBuffer(bytes)||!bytes.length||bytes.length>5_000_000||
       !Object.hasOwn(TYPES,mime)||TYPES[mime]!==ext||hash(bytes)!==digest)
      fail("drive_incomplete");
    const index=String(i+1).padStart(2,"0");
    return {name:"Снимка "+index+"."+ext,mimeType:mime,bytes,digest,key:"photo"+index};
  });
  const bytes=Buffer.from([ad.title,[ad.city,ad.hood].filter(Boolean).join(", "),
    ad.deal==="rent"?"Под наем":ad.deal==="sale"?"Продажба":"",
    "Източник – "+ad.site+" · "+ad.id,ad.url,"Цена – "+(ad.price?ad.price+(originalUnits?"":" €"):"не е посочена"),
    ad.area?"Площ – "+ad.area+(originalUnits?"":" кв.м"):"","Телефон – "+ad.phone,ad.ownerEvidence||"",
    "",ad.description||"",""].join("\n"));
  files.push({name:"Обява.txt",mimeType:"text/plain",bytes,digest:hash(bytes),key:"listing"});
  return files;
}
function verify(file,parent,part) {
  privateFile(file,parent,part.mimeType);
  if(file.appProperties?.ndTed!==part.key||file.sha256Checksum!==part.digest||
     String(file.size)!==String(part.bytes.length))fail("drive_unconfirmed");
}
async function upload(session,parent,part) {
  const meta={name:part.name,mimeType:part.mimeType,parents:[parent],appProperties:{ndTed:part.key}};
  const boundary=randomBytes(24).toString("hex");
  const body=Buffer.concat([Buffer.from("--"+boundary+"\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n"+
    JSON.stringify(meta)+"\r\n--"+boundary+"\r\nContent-Type: "+part.mimeType+"\r\n\r\n"),
    part.bytes,Buffer.from("\r\n--"+boundary+"--\r\n")]);
  const file=await request(session,UPLOAD+"?uploadType=multipart&fields="+FIELDS,{
    body,type:"multipart/related; boundary="+boundary});
  verify(file,parent,part);
}
function active(ctx,access) {
  const s=sessions.get(access);
  if(!s||s.expires<=Date.now()||s.tenantId!==ctx?.tenantId||s.userId!==ctx.userId||s.token!==ctx.token)
    fail("drive_required");
  return s;
}
function archive(ad) {
  const title=ad.title.replace(/[\\/\p{C}]+/gu," ").trim().slice(0,110);
  return [["root","ИМОТИ · Тед"],["city"+hash(ad.city).slice(0,20),ad.city],
    ["ad"+hash(String(ad.id)),ad.site+" · "+ad.id+" · "+title]];
}
async function save(ctx,ad,images,access) {
  const s=active(ctx,access);
  const parts=payload(ad,images);
  const [base,place,listingFolder]=archive(ad);
  const root=await folder(s,s.root,...base);
  const city=await folder(s,root,...place);
  const [adKey]=listingFolder;
  const folderId=await folder(s,city,...listingFolder);
  const existing=await list(s,"'"+folderId+"' in parents");
  const missing=[];
  for(const part of parts) {
    const files=existing.filter(f=>f.appProperties?.ndTed===part.key||f.name===part.name);
    if(files.length>1)fail("drive_private");
    if(files.length)verify(files[0],folderId,part);
    else missing.push(part);
  }
  // Keep the contact details out of Drive until every original photo is present.
  const listing=missing.at(-1)?.key==="listing"?missing.pop():null;
  for(let i=0;i<missing.length;i+=3) {
    const batch=await Promise.allSettled(missing.slice(i,i+3).map(part=>upload(s,folderId,part)));
    const failure=batch.find(r=>r.status==="rejected");
    if(failure)throw failure.reason;
  }
  if(listing)await upload(s,folderId,listing);
  const final=await request(s,API+"/"+folderId+"?fields="+FIELDS);
  privateFile(final,city,FOLDER);
  if(final.id!==folderId||final.appProperties?.ndTed!==s.scope+":"+adKey)fail("drive_private");
  return {folderId};
}

// Read-only until the caller explicitly commits. Never call folder() or upload()
// here: a missing, moved or ambiguous archive is not ours to recreate.
async function planRepair(ctx,ad,originals,images,access,folderId) {
  const s=active(ctx,access);
  const mismatch=archiveReason=>{throw Object.assign(Error("drive_private"),{archiveReason});};
  const before=payload(ad,originals),after=payload(ad,images);
  if(before.length!==after.length||before.some((part,i)=>part.name!==after[i].name))
    fail("drive_incomplete");
  // The initial release omitted the currency and unit suffixes in Обява.txt.
  // Compare exact bytes for both editions, never update the text file.
  const legacy=payload(ad,originals,true).at(-1);
  const folders=archive(ad);
  const check=(file,index,final=false)=>{
    const part=after[index];
    privateFile(file,folderId,part.mimeType);
    if(file.name!==part.name||file.appProperties?.ndTed!==part.key)mismatch("archive_names");
    // A previous attempt may have completed some PATCHes before losing its response.
    if(part.key==="listing"&&file.sha256Checksum===legacy.digest&&String(file.size)===String(legacy.bytes.length))return true;
    const complete=file.sha256Checksum===part.digest;
    const expected=complete||final?part:before[index];
    if(file.sha256Checksum!==expected.digest||String(file.size)!==String(expected.bytes.length))
      mismatch(part.key==="listing"?"archive_text":"archive_photos");
    return complete;
  };
  async function inspect(final=false) {
    let parent=s.root;
    for(const [key,name] of folders) {
      const tag=s.scope+":"+key;
      const candidates=await list(s,"appProperties has { key='ndTed' and value='"+tag+"' }");
      if(candidates.length!==1)mismatch("archive_folder");
      const [f]=candidates;
      privateFile(f,parent,FOLDER);
      if(f.appProperties?.ndTed!==tag||f.name!==name)mismatch("archive_folder");
      parent=f.id;
    }
    if(parent!==folderId)mismatch("archive_folder");
    const files=await list(s,"'"+folderId+"' in parents");
    if(files.length!==after.length||new Set(files.map(f=>f.id)).size!==files.length)mismatch("archive_names");
    return after.map((part,i)=>{
      const found=files.filter(f=>f.name===part.name||f.appProperties?.ndTed===part.key);
      if(found.length!==1)mismatch("archive_names");
      check(found[0],i,final);
      return found[0].id;
    });
  }
  const ids=await inspect();
  return async function replacePhotos() {
    for(let i=0;i<images.length;i++) {
      const part=after[i],id=ids[i];
      if(part.digest===before[i].digest)continue;
      active(ctx,access);
      const {data:file,etag}=await request(s,API+"/"+id+"?fields="+FIELDS,{withTag:true});
      if(file.id!==id)fail("drive_private");
      if(check(file,i))continue;
      const written=await request(s,UPLOAD+"/"+id+"?uploadType=media&fields="+FIELDS,{
        method:"PATCH",type:part.mimeType,body:part.bytes,etag});
      if(written.id!==id)fail("drive_unconfirmed");
      check(written,i,true);
    }
    const verified=await inspect(true);
    if(verified.some((id,i)=>id!==ids[i]))fail("drive_unconfirmed");
  };
}
module.exports={preflight,save,planRepair};
