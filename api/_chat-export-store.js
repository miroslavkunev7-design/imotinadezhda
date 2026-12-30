"use strict";
// One immutable, encrypted object per revision. Signed links expose only the file,
// never the source, user or tenant. There is no client-supplied storage path.
const crypto = require("node:crypto");
const env = require("./_supabase-env");
const store = require("./_storage-access");
const formats = new Set(["docx","pdf","pptx","xlsx","csv","md","txt"]);
const valid = id => /^exp[a-f0-9]{36}$/.test(id);
function key() {
  if (!env.serviceRole()) throw Error("storage_config");
  return crypto.hkdfSync("sha256", env.serviceRole(), "nd-files", "chat-export-v1", 32);
}
function seal(id, obj) {
  const nonce = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm",key(),nonce);
  c.setAAD(Buffer.from(id));
  const body = Buffer.concat([c.update(JSON.stringify(obj)),c.final()]);
  return Buffer.concat([nonce,c.getAuthTag(),body]);
}
function open(id, buf) {
  const d = crypto.createDecipheriv("aes-256-gcm",key(),buf.subarray(0,12));
  d.setAAD(Buffer.from(id));
  d.setAuthTag(buf.subarray(12,28));
  return JSON.parse(Buffer.concat([d.update(buf.subarray(28)),d.final()]).toString());
}
async function object(id,body) {
  if (!valid(id) || !env.serviceRole()) throw Error("storage_config");
  const headers = {apikey:env.serviceRole(),Authorization:"Bearer "+env.serviceRole()};
  if(body) headers["Content-Type"]="application/octet-stream";
  const url = env.url()+"/storage/v1/object/nd-files/chat-exports-v1/"+id+".bin";
  const r = await fetch(url,{headers,method:body?"POST":"GET",body,redirect:"error",signal:AbortSignal.timeout(16000)});
  if (!r.ok) throw Error((body?"write_":"read_")+r.status);
  if (!body) return open(id,Buffer.from(await r.arrayBuffer()));
  await r.body?.cancel();
}
async function save({source,bytes,ext,owner,tenant,revision}) {
  if (!formats.has(ext)||!owner||!bytes.length||bytes.length>3500000) throw Error("invalid_file");
  const id = "exp"+crypto.randomBytes(18).toString("hex");
  const exp = Math.floor(Date.now()/1000+7*86400).toString(36);
  const name = (source.title.replace(/[^\p{L}\p{N} -]/gu,"").trim().slice(0,64)||"Документ")+"-v"+revision+"."+ext;
  const obj = {name,owner,tenant,ext,source,revision,data:bytes.toString("base64")};
  await object(id,seal(id,obj));
  const check = await object(id);
  if(check.data!==obj.data||check.ext!==ext||check.owner!==owner) throw Error("verify");
  const link = "https://imotinadezhda.bg/f/"+id+"."+ext+"?k="+exp+"."+require("./_filelink").sig(id,exp);
  return {link,name};
}
function reference(text) {
  const m = /(?:https:\/\/imotinadezhda\.bg)?\/f\/(exp[a-f0-9]{36})\.([a-z]{2,5})\?k=([a-z0-9]{4,10})\.([a-f0-9]{16})(?![a-f0-9])/.exec(text||"");
  return m && formats.has(m[2]) ? {id:m[1],ext:m[2],exp:m[3],signature:m[4]} : null;
}
async function prior(ref,owner,tenant) {
  const {id,ext,exp,signature}=ref;
  if (!owner || Date.now()>parseInt(exp,36)*1000 || require("./_filelink").sig(id,exp)!==signature) throw Error("previous");
  const obj = await object(id);
  if(obj.owner!==owner || obj.tenant!==tenant || obj.ext!==ext) throw Error("previous");
  return obj;
}
async function serve(res,id,suffix,dl) {
  const ext = (suffix||"").slice(1);
  if(!formats.has(ext)) throw Error("format");
  const obj=await object(id);
  if(obj.ext!==ext) throw Error("format");
  const buf=Buffer.from(obj.data,"base64");
  res.statusCode=200;
  res.setHeader("Content-Disposition",store.contentDisposition(obj.name,dl));
  res.setHeader("Content-Type",store.mimeFromName(obj.name));
  res.setHeader("Content-Length",String(buf.length));
  res.setHeader("Cache-Control","private, no-store");
  res.setHeader("X-Content-Type-Options","nosniff");
  res.end(buf);
}
module.exports={save,valid,serve,reference,prior,formats};
