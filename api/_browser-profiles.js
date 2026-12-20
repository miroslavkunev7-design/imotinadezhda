/* Saved logins are opt-in, per staff member, per tenant and per HTTPS origin.
 * Do not persist browser history, credentials, form values or raw storage.
 * Interactive tickets are separate from durable profiles and expire on idle. */
"use strict";
const crypto = require("node:crypto");
const net = require("node:net");
const SB = require("./_supabase-env.js");
const MAX_AGE = 30 * 86400000, IDLE = 10 * 60000;
const random = () => crypto.randomBytes(18).toString("base64url");
const hash = text => crypto.createHash("sha256").update(text).digest("hex");
const ephemeral = crypto.randomBytes(32).toString("hex");
const secret = () => process.env.CLOUD_BROWSER_SECRET || SB.serviceRole() || ephemeral;
const available = () => !!SB.serviceRole();
const error = (text,status=400) => Object.assign(new Error(text), { profileStatus:status });
const expired = () => error("Този прозорец е изтекъл. Отвори сайта отново.",409);
function target(raw) {
  let url;
  try { url = new URL(String(raw)); } catch (_) { throw error("Въведи пълен HTTPS адрес."); }
  const host = url.hostname.replace(/^\[|\]$/g,"");
  if (url.protocol !== "https:" || url.port || url.username || url.password || !host.includes(".") ||
      net.isIP(host) || host.endsWith(".") || /(?:^|\.)(?:local|internal|localhost|home|lan|arpa|onion)$/i.test(host))
    throw error("Избери публичен HTTPS сайт без данни за вход в адреса.");
  if ([...url.searchParams.keys()].some(k=>/(?:^|[_-])(?:token|secret|key|password|passwd|pass|auth|credential|assertion|session|code|otp|signature|jwt|ticket|samlresponse)(?:$|[_-])/i.test(k)) ||
      /(?:token|secret|key|password|auth|session|code|signature)=/i.test(url.hash))
    throw error("Не поставяй данни за вход в адреса.");
  return url;
}
function scope(owner,origin) {
  if (!owner || !owner.tenantId || !owner.userId) throw error("Липсва CRM профил.",403);
  const tenant=String(owner.tenantId),user=String(owner.userId);
  const dot=owner.dot===true;
  if(dot&&!owner.loginId)throw error("Липсва активна CRM сесия.",403);
  const prefix=(dot?"ted-dot-browser:":"ted-browser:")+hash(JSON.stringify([tenant,user]))+":";
  const host=target(origin).origin;
  const key=prefix+hash(host);
  // Saved profiles follow the broker. A live window belongs to one CRM login.
  return {prefix,origin:host,key,dot,windowKey:dot?key+":"+hash(owner.loginId):key};
}
const windowScope=s=>s.dot?{key:s.windowKey+(available()?"":":"+ephemeral)}:s;
function wrap(scope,purpose,value) {
  const key = crypto.createHmac("sha256",secret()).update("ted-browser-v2|"+purpose+"|"+scope.key).digest();
  const iv=crypto.randomBytes(12),cipher=crypto.createCipheriv("aes-256-gcm",key,iv);
  const data=Buffer.concat([cipher.update(JSON.stringify(value),"utf8"),cipher.final()]);
  return "p2."+Buffer.concat([iv,cipher.getAuthTag(),data]).toString("base64url");
}
function unwrap(scope,purpose,blob) {
  if (typeof blob!=="string" || !blob.startsWith("p2.") || blob.length>160000) throw expired();
  const key = crypto.createHmac("sha256",secret()).update("ted-browser-v2|"+purpose+"|"+scope.key).digest();
  try {
    const bytes=Buffer.from(blob.slice(3),"base64url");
    const decipher=crypto.createDecipheriv("aes-256-gcm",key,bytes.subarray(0,12));
    decipher.setAuthTag(bytes.subarray(12,28));
    return JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)),decipher.final()]).toString("utf8"));
  } catch (_) { throw expired(); }
}
// Narrow even a parent domain cookie to the original host. Never reissue a
// cross-site partition, expired cookie, password, OTP or a tracking profile.
function cookies(origin,items,now=Date.now()) {
  const host=target(origin).hostname, out=[],seen=new Set();
  let total=0;
  for (const c of Array.isArray(items)?items:[]) {
    const domain=String(c?.domain||"").toLowerCase();
    if (!domain || !(domain===host || domain==="."+host || domain[0]==="."&&host.endsWith(domain)) ||
        c.partitionKey || c.partitionKeyOpaque || c.expires>0&&c.expires*1000<=now ||
        !(c.httpOnly || c.secure) || typeof c.name!=="string" || !c.name || typeof c.value!=="string" ||
        /^(?:_ga|_gid|_fbp|_gcl|__utm|_ym_|mp_|amplitude_)/i.test(c.name) ||
        /password|passwd|passphrase|pin_code|one.?time|(^|[_-])(?:pwd|otp|pass|pin|mfa)($|[_-])/i.test(c.name))continue;
    const path=typeof c.path==="string"&&c.path.startsWith("/")?c.path:"/";
    if(c.name.length+c.value.length+path.length>6000)continue;
    const k=c.name+"|"+path;if(seen.has(k))continue;seen.add(k);
    const item={name:c.name,value:c.value,domain:host,path,secure:true,httpOnly:!!c.httpOnly};
    if (["Strict","Lax","None"].includes(c.sameSite))item.sameSite=c.sameSite;
    if (c.expires>0)item.expires=c.expires;
    total+=Buffer.byteLength(JSON.stringify(item));
    if(total>72000||out.length>=128)throw error("Сесията е твърде голяма за запазване.");
    out.push(item);
  }
  return out;
}
async function request(query,method="GET",body) {
  if (!available())throw error("Липсва защитено хранилище за запазени входове.",503);
  const key=SB.serviceRole();
  const response=await fetch(SB.url()+"/rest/v1/nd_secrets"+query,{
    method,redirect:"error",cache:"no-store",signal:AbortSignal.timeout(7000),
    headers:{apikey:key,Authorization:"Bearer "+key,"Content-Type":"application/json",Prefer:"resolution=merge-duplicates,return=minimal"},
    body:body?JSON.stringify(body):undefined
  }).catch(()=>null);
  if (!response?.ok)throw error("Няма потвърждение от защитеното хранилище.",503);
  if (method==="GET") {
    const rows=await response.json().catch(()=>null);
    if (!Array.isArray(rows))throw error("Неуспешна проверка на запазените входове.",503);
    return rows;
  }
}
function unpack(s,value) {
  if (value?.origin!==s.origin)throw expired();
  const payload=unwrap(s,"saved",value.encrypted);
  if (!Number.isFinite(payload.at)||payload.at+MAX_AGE<=Date.now())return null;
  const valid=cookies(s.origin,payload.cookies);
  return valid.length?{cookies:valid,at:payload.at}:null;
}
// In deployments without profile storage, Dot windows are local to this
// worker. Close all pre-logout tickets, including those issued before consent.
const retired=new Map();
async function restore(s,window){
  if(!available()){
    if(s.dot&&window&&window.born<=(retired.get(s.key)||0))throw expired();
    return null;
  }
  const [row]=await request("?select=value&key=eq."+encodeURIComponent(s.key)+"&limit=1");
  if(!row)return null;
  if(s.dot&&row.value?.revokedAt){
    if(window&&window.born<=row.value.revokedAt)throw expired();
    return null;
  }
  const saved=unpack(s,row.value);
  if(s.dot&&saved&&window&&!window.profileAt&&window.born<saved.at)throw expired();
  return saved;
}
async function list(owner){
  if (!available())return [];
  const {prefix}=scope(owner,"https://profiles.example");
  const rows=await request("?select=key,value&key=like."+encodeURIComponent(prefix+"*")+"&order=updated_at.desc&limit=250");
  return rows.flatMap(({key,value})=>{
    try {
      const s=scope(owner,value.origin);
      if (s.key!==key)return [];
      const data=unpack(s,value);
      return data?[{origin:s.origin,updatedAt:new Date(data.at).toISOString()}]:[];
    }catch(_){return [];}
  });
}
async function forget(s){
  if(s.dot){
    // Replace the encrypted profile atomically. Retain only a revocation
    // timestamp under the opaque key so old tickets cannot restore a login.
    const now=Date.now();
    if(available())return request("","POST",{key:s.key,updated_at:new Date(now).toISOString(),value:{revokedAt:now}});
    for(const [key,at] of retired)if(at+IDLE<now)retired.delete(key);
    retired.set(s.key,now);return;
  }
  await request("?key=eq."+encodeURIComponent(s.key),"DELETE");
}
async function save(s,state,confirmed) {
  if(confirmed!==true||state.submitted!==true||!state.consentPending||state.declined||state.login||state.origin!==s.origin)throw error("Потвърди успешния вход за този сайт преди запис.",409);
  const subset=cookies(s.origin,state.cookies);
  if (!subset.length)throw error("Сайтът не предоставя сесия, която може да се запази.");
  const at=Date.now();
  await request("","POST",{key:s.key,updated_at:new Date(at).toISOString(),
    value:{origin:s.origin,encrypted:wrap(s,"saved",{cookies:subset,at})}});
  return at;
}
function create(s){
  return {id:random(),origin:s.origin,at:Date.now(),...(s.dot?{born:Date.now()}:{}),cookies:[],url:s.origin+"/",restored:false,declined:false};
}
function open(s,blob){
  const fresh=unwrap(windowScope(s),"window",blob);
  if(fresh.origin!==s.origin||!Number.isFinite(fresh.at)||fresh.at+IDLE<Date.now()||!fresh.id)throw expired();
  return fresh;
}
module.exports={target,scope,save,restore,list,forget,cookies,available,create,open,error,expired,random,hash,
  ticket:(s,data)=>wrap(windowScope(s),"window",{...data,at:Date.now()})};

