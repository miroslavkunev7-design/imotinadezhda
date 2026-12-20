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

async function lookup(ctx, ad) {
  const key = identity(ctx, ad);
  // An RLS-denied select can look like an empty CRM. Check before any Drive writes.
  const staff = await request(ctx,"/rest/v1/rpc/nd_is_staff",{method:"POST",headers:{"Content-Type":"application/json"},body:"{}"});
  if (!staff.ok || await staff.json() !== true) throw Error("crm_staff_required");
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

async function save(ctx, ad, images, driveFolderId) {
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
    pics, photoHashes, cover:0, docs:[],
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

module.exports = {lookup,save};
