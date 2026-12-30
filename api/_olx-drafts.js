// CRM Чернови. Run under the importing staff member's Supabase session.
"use strict";
const {createHash, randomUUID} = require("node:crypto");
const {isDeepStrictEqual} = require("node:util");
const SB = require("./_supabase-env.js");
const {direct,phone} = require("./_property-sources.js");

const sites = new Map([
  ["www.olx.bg", "OLX"], ["www.imot.bg", "Imot.bg"], ["imoti.info", "Imoti.info"],
  ["bazar.bg", "Bazar.bg"], ["www.alo.bg", "ALO.bg"]
]);
const table = "/rest/v1/nd_properties";
const objects = "/storage/v1/object/";
const bucket = "nd-files/";
const host = s => String(s || "").toLowerCase().replace(/^(?:www|m)\./, "");
const hash = b => createHash("sha256").update(b).digest("hex");
const text = s => String(s || "").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const positive = n => Number.isFinite(+n) && +n > 0 ? +n : null;
const safe = s => typeof s === "string" && !/(?:\d[\s\p{P}\p{C}+]*?){7}|@|https?:|[<>]/iu.test(s.normalize("NFKC")) ? s.trim() : "";

// The listing id is stable even if the portal changes the title in the slug.
function canonical(value) {
  if (!value) return "";
  try {
    const u = new URL(value), domain = host(u.hostname);
    if (!/^https?:$/.test(u.protocol) || u.username || u.password || u.port) return "";
    const site = sites.has(domain) ? domain : "www." + domain;
    const ad = direct("https://" + site + u.pathname,site);
    return ad ? site + "/" + ad.id : "";
  } catch { return ""; }
}

function identity(ctx, ad) {
  if (!ctx || !ctx.token || !ctx.userId || !ctx.tenantId) throw Error("crm_session_required");
  const site = ad.site || "www.olx.bg", source = sites.get(site), url = canonical(ad.url);
  if (!source || url !== site + "/" + ad.id) {
    throw Error("invalid_listing_source");
  }
  const portal = host(site).split(".")[0];
  return {source, code:portal.toUpperCase() + "-" + ad.id, id:portal + "-" + ad.id, url};
}

function match(row, ad, key) {
  if (row.id === key.id || row.code === key.code || (row.sourceId === ad.id && row.source === key.source) ||
      canonical(row.sourceLink) === key.url) return true;
  const old = String(row.privDesc || "");
  const links = old.match(/https?:\/\/[^\s<>"']+/gi) || [];
  if (links.some(link => canonical(link.replace(/[),.]+$/, "")) === key.url)) return true;
  if (row.city && text(row.city) !== text(ad.city)) return false;
  const number = phone(ad.phone);
  if (!number || !String(row.ownerPhone || "").split(/[,;\/\n]+/).some(s => phone(s) === number)) return false;
  const desc = text(ad.description);
  if (desc && [old.replace(/\s*Източник\s*:\s*https?:\/\/[^\s]+\s*$/i, ""), row.desc].some(s => text(s) === desc)) return true;
  if (Array.isArray(row.photoHashes) && row.photoHashes.some(h => ad.photoHashes?.includes(h))) return true;
  return !!(text(ad.hood) && text(row.hood) === text(ad.hood) && text(ad.title) && text(row.title) === text(ad.title)
    && positive(ad.area) && +row.area === +ad.area && positive(ad.price) && +row.price === +ad.price);
}

function request(ctx, path, init = {}) {
  return fetch(SB.url() + path, {...init, redirect:"error", signal:AbortSignal.timeout(15000),
    headers:{...init.headers, apikey:SB.anon(), Authorization:"Bearer " + ctx.token}});
}

function duplicate(row) {
  return {duplicate:true, ...(row.driveFolderId ? {driveFolderId:row.driveFolderId} : {})};
}

async function requireStaff(ctx) {
  // An RLS-denied select can look like an empty CRM. Check before any Drive writes.
  const staff = await request(ctx,"/rest/v1/rpc/nd_is_staff",{method:"POST",headers:{"Content-Type":"application/json"},body:"{}"});
  if (!staff.ok || await staff.json() !== true) throw Error("crm_staff_required");
}

async function lookup(ctx, ad) {
  const key = identity(ctx, ad);
  await requireStaff(ctx);
  // Only retrieve fields needed to compare listings. Never put phone numbers in request URLs.
  const fields = ["code","source","sourceId","sourceLink","city","ownerPhone","privDesc","desc","title","area","price","hood","driveFolderId"];
  const select = ["id","photoHashes:data->photoHashes",...fields.map(k => k + ":data->>" + k)].join(",");
  const q = new URLSearchParams({select, order:"id.asc", limit:"250"});
  for (let offset = 0; ; offset += 250) {
    q.set("offset",String(offset));
    const res = await request(ctx, table + "?" + q);
    const rows = res.ok && await res.json();
    if (!Array.isArray(rows)) throw Error("crm_duplicate_check_failed");
    const found = rows.find(row => match(row, ad, key));
    if (found) return duplicate(found);
    if (rows.length < 250) return null;
  }
}

async function upload(ctx, path, image) {
  const res = await request(ctx, objects + bucket + path, {method:"POST",
    headers:{"Content-Type":image.mime, "x-upsert":"false"}, body:image.bytes});
  if (!res.ok) throw Error("crm_photo_upload_failed");
  const read = await request(ctx, objects + "authenticated/" + bucket + path);
  if (!read.ok || hash(Buffer.from(await read.arrayBuffer())) !== image.hash) throw Error("crm_photo_verify_failed");
}

async function cleanup(ctx, paths) {
  const res = await request(ctx, objects + "nd-files", {method:"DELETE",
    headers:{"Content-Type":"application/json"}, body:JSON.stringify({prefixes:paths})});
  if (!res.ok) throw Error("crm_photo_cleanup_failed");
}

async function save(ctx, ad, images, driveFolderId, options = {}) {
  const key = identity(ctx, ad);
  const types = {"image/jpeg":"jpg","image/png":"png","image/webp":"webp"};
  if (!["Бургас","Шумен"].includes(ad.city) || !ad.ownerEvidence || !text(ad.description) ||
      !phone(ad.phone) ||
      !/^[\w-]+$/.test(driveFolderId || "") ||
      !Array.isArray(images) || !images.length || !Array.isArray(ad.photos) || ad.photos.length !== images.length ||
      images.some(i => !i || !Buffer.isBuffer(i.bytes) ||
        !i.bytes.length || !types[i.mime] || types[i.mime] !== i.ext || hash(i.bytes) !== i.hash)) {
    throw Error("incomplete_private_listing");
  }
  const photoHashes = images.map(i => i.hash);
  const existing = await lookup(ctx, {...ad,photoHashes});
  if (existing) return existing;
  // Each attempt owns unique object paths. A concurrent loser can safely remove only its copies.
  const prefix = "properties/" + key.code + "/photos/" + randomUUID() + "-";
  const pics = images.map((i,n) => prefix + n + "." + i.ext);
  const data = {
    status:"Чернова", type:"Апартамент", code:key.code, deal:ad.deal === "rent" ? "rent" : "sale",
    title:safe(ad.title) || "Апартамент в " + ad.city, city:ad.city, region:ad.city, hood:safe(ad.hood),
    price:positive(ad.price), area:positive(ad.area), ownerPhone:ad.phone,
    desc:"", privDesc:ad.description + "\nИзточник: " + ad.url, client:"",
    source:key.source, sourceId:ad.id, sourceLink:ad.url, ownerEvidence:ad.ownerEvidence, driveFolderId,
    pics, photoHashes, cover:0, docs:[], ...(options.phoneScrubbed===true ? {phoneScrubbed:true} : {}),
    log:[{icon:"archive",text:"Тед · " + key.source + " · от собственик",at:new Date().toISOString()}]
  };
  let canRemove = true;
  try {
    for (let n = 0; n < images.length; n += 3) {
      const batch = await Promise.allSettled(images.slice(n,n+3).map((i,j) => upload(ctx,pics[n+j],i)));
      const failure = batch.find(r => r.status === "rejected");
      if (failure) throw failure.reason;
    }
    // Never upsert a manually edited or already published listing. On a lost acknowledgement,
    // reconcile the PK before deciding whether any of the photos may be removed.
    canRemove = false;
    const posted = await request(ctx,table,{method:"POST", headers:{"Content-Type":"application/json",Prefer:"return=minimal"},
      body:JSON.stringify({id:key.id,data})}).catch(() => null);
    if (posted && posted.status >= 400 && posted.status < 500) {
      canRemove = true;
      if (posted.status !== 409) throw Error("crm_draft_rejected");
    }
    const res = await request(ctx,table + "?select=id,data&id=eq." + key.id);
    const rows = res.ok && await res.json();
    const read = rows && rows.length === 1 && rows[0].id === key.id && rows[0].data;
    if (!read) throw Error("crm_draft_unverified");
    if (posted?.status === 409 && read.sourceId === ad.id && !read.pics?.some(p => pics.includes(p))) {
      canRemove = false;
      await cleanup(ctx,pics);
      return duplicate(read);
    }
    if (Object.keys(data).some(k => !isDeepStrictEqual(data[k],read[k]))) throw Error("crm_draft_unverified");
    return {duplicate:false};
  } catch (error) {
    if (canRemove) await cleanup(ctx,pics);
    throw error;
  }
}

// A broad duplicate match (e.g. owner/price) never authorizes editing. Only the
// original, indexed, single-UUID gallery on this exact Ted draft is eligible.
function originalGallery(data,ad,key) {
  if (!data || data.phoneScrubbed===true || data.status!=="Чернова" || data.code!==key.code ||
      data.source!==key.source || data.sourceId!==ad.id || data.sourceLink!==ad.url ||
      data.city!==ad.city || !phone(ad.phone) || data.ownerPhone!==ad.phone ||
      typeof data.driveFolderId!=="string" || !/^[-\w]{1,200}$/.test(data.driveFolderId) ||
      !Array.isArray(data.pics) || !data.pics.length || data.pics.length>40 ||
      !Array.isArray(data.photoHashes) || data.pics.length!==data.photoHashes.length ||
      !data.photoHashes.every(h=>typeof h==="string"&&/^[a-f0-9]{64}$/.test(h))) return false;
  const prefix="properties/"+key.code+"/photos/";
  let batch;
  return data.pics.every((p,i)=>{
    if (typeof p!=="string" || !p.startsWith(prefix)) return false;
    const m=/^([0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})-(\d+)\.(jpg|png|webp)$/.exec(p.slice(prefix.length));
    if (!m || m[2]!==String(i)) return false;
    if (!i) batch=m[1];
    return batch===m[1];
  });
}

async function snapshot(ctx,id) {
  const q=new URLSearchParams({select:"id,updated_at,data",id:"eq."+id});
  const res=await request(ctx,table+"?"+q,{cache:"no-store"});
  const rows=res.ok && await res.json();
  if (!Array.isArray(rows)) throw Error("draft_failed");
  return rows.length===1 && rows[0].id===id && typeof rows[0].updated_at==="string" &&
    Number.isFinite(Date.parse(rows[0].updated_at)) ? rows[0] : null;
}

async function original(ctx,path,digest) {
  const res=await request(ctx,objects+"authenticated/"+bucket+path,{cache:"no-store"});
  if (!res.ok || !res.body || Number(res.headers.get("content-length"))>5000000) return null;
  const chunks=[];
  let n=0;
  for await (const chunk of res.body) {
    n+=chunk.length;
    if (n>5000000) return null;
    chunks.push(chunk);
  }
  const bytes=Buffer.concat(chunks),ext=path.split(".").at(-1);
  if (!n || hash(bytes)!==digest) return null;
  return {bytes,hash:digest,ext,mime:"image/"+(ext==="jpg"?"jpeg":ext)};
}

// Content-addressed staging within the original random album. A retry can
// reuse a prior upload, but can never overwrite an unexpected object.
async function stage(ctx,path,image) {
  const res=await request(ctx,objects+bucket+path,{method:"POST",
    headers:{"Content-Type":image.mime,"x-upsert":"false"},body:image.bytes}).catch(()=>null);
  if (res && !res.ok && ![400,409].includes(res.status)) throw Error("draft_failed");
  if (!await original(ctx,path,image.hash)) throw Error("draft_failed");
}

async function retire(ctx,row,old,changed) {
  const paths=[];
  for (const i of changed) {
    const path=old.pics[i];
    if (JSON.stringify(row.data).includes(path)) return;
    const q=new URLSearchParams({select:"id","data->pics":"cs."+JSON.stringify([path]),limit:"1"});
    const refs=await request(ctx,table+"?"+q,{cache:"no-store"});
    const rows=refs.ok && await refs.json();
    if (!Array.isArray(rows) || rows.length || !await original(ctx,path,old.photoHashes[i])) return;
    paths.push(path);
  }
  if (paths.length && isDeepStrictEqual(row,await snapshot(ctx,row.id))) await cleanup(ctx,paths);
}

async function repair(ctx,ad,access,screen) {
  let key;
  try { key=identity(ctx,ad); }
  catch(e) { if(e.message==="invalid_listing_source") return null; throw e; }
  await requireStaff(ctx);
  const row=await snapshot(ctx,key.id),data=row?.data;
  if (!originalGallery(data,ad,key)) return null;
  const originals=[];
  let total=0;
  for (let i=0;i<data.pics.length;i++) {
    const image=await original(ctx,data.pics[i],data.photoHashes[i]);
    if (!image || (total+=image.bytes.length)>28000000) return null;
    originals.push(image);
  }
  await screen?.checkpoint?.();
  screen?.event?.("clean");
  const {images,redacted}=await require("./_property-import.js").cleanedGallery(originals,ad.phone,screen?.checkpoint,ad.site,[true,1,"1","true"].includes(data.exclusive));
  if (!redacted) return null;
  const folderId=data.driveFolderId;
  let replace;
  try {
    // The source may have refreshed its text, currency or layout. Compare
    // the unchanged Drive document with the private snapshot from its import.
    const suffix="\nИзточник: "+data.sourceLink;
    const initial=data.privDesc?.endsWith(suffix)?{...ad,description:data.privDesc.slice(0,-suffix.length),
      title:data.title,hood:data.hood,area:data.area,price:data.price,deal:data.deal,ownerEvidence:data.ownerEvidence}:ad;
    replace=await require("./_olx-drive.js").planRepair(ctx,initial,originals,images,access,folderId);
  } catch(e) {
    if (["drive_private","drive_incomplete"].includes(e.message)) {
      if(screen?.closed)throw Error(e.archiveReason||"drive_private");
      return null;
    }
    throw e;
  }
  const changed=[],pics=data.pics.slice();
  images.forEach((image,i)=>{
    if (image.hash===data.photoHashes[i]) return;
    changed.push(i);
    pics[i]=pics[i].replace(/\.[a-z]+$/,"-scrub-"+image.hash+"."+image.ext);
  });
  const next={...data,pics,photoHashes:images.map(i=>i.hash),phoneScrubbed:true};
  if (!isDeepStrictEqual(row,await snapshot(ctx,key.id))) return null;
  if (screen?.closed?.()) throw Error("unavailable");
  await screen?.commit?.();
  for (const i of changed) await stage(ctx,pics[i],images[i]);
  if (!isDeepStrictEqual(row,await snapshot(ctx,key.id))) return null;
  await replace();
  try { screen?.event?.("draft"); } catch {}
  // nd_touch advances updated_at on every edit. Keep the contact and all
  // free text out of the compare-and-swap URL, including server access logs.
  const cas=new URLSearchParams({id:"eq."+key.id,updated_at:"eq."+row.updated_at,
    "data->>status":"eq.Чернова","data->>sourceId":"eq."+ad.id,"data->>driveFolderId":"eq."+folderId});
  const write=await request(ctx,table+"?"+cas,{method:"PATCH",
    headers:{"Content-Type":"application/json",Prefer:"return=representation"},
    body:JSON.stringify({data:next})}).catch(()=>null);
  const current=await snapshot(ctx,key.id);
  if (!current || !isDeepStrictEqual(current.data,next)) {
    if (current?.updated_at!==row.updated_at) return null;
    throw Error("draft_failed");
  }
  // A stale CAS or uncertain response cannot prove ownership of the old
  // objects. Retain them unless both the PATCH receipt and a fresh read agree.
  const receipt=write?.ok && await write.json().catch(()=>null);
  if (Array.isArray(receipt) && receipt.length===1 && receipt[0].id===key.id &&
      receipt[0].updated_at===current.updated_at && isDeepStrictEqual(receipt[0].data,next)) {
    await retire(ctx,current,data,changed).catch(()=>{});
  }
  return {duplicate:true,folderId,redacted};
}

module.exports = {lookup,save,repair};
