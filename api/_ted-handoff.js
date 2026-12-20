"use strict";
// A signal requests a pause. It carries no page state and grants no control.
const P=require("./_browser-profiles.js");
const SB=require("./_supabase-env.js");
const PREFIX="ted-control:", PURPOSE="ted-control-v1", TTL=5*60*1000;
const windows=new Map();
const unavailable=()=>P.error("Няма потвърждение за заявката за управление.",503);
const valid=at=>Number.isSafeInteger(at)&&at<=Date.now()&&Date.now()-at<TTL;
const name=id=>PREFIX+P.hash(id);
const exact=key=>"?key=eq."+encodeURIComponent(key);

function scope(ctx,origin) {
  if(![ctx?.tenantId,ctx?.userId,ctx?.loginId].every(v=>typeof v==="string"&&v.trim()))
    throw P.error("Липсва активна CRM сесия.",403);
  const s=P.scope({tenantId:ctx.tenantId,userId:ctx.userId},origin);
  if(origin!==s.origin&&origin!==s.origin+"/")throw P.error("Избери точния HTTPS адрес на сайта.");
  // Distinct encryption key from stored profiles, browser sessions and other CRM logins.
  return {origin:s.origin,key:PURPOSE+":"+s.key+":"+P.hash(ctx.loginId)};
}
function storage() {
  if(SB.serviceRole())return true;
  if(process.env.VERCEL==="1"||process.env.NODE_ENV==="production")throw unavailable();
  return false;
}
async function db(method,query,body) {
  const secret=SB.serviceRole();
  if(!secret)throw unavailable();
  const response=await fetch(SB.url()+"/rest/v1/nd_secrets"+query,{
    method,redirect:"error",cache:"no-store",signal:AbortSignal.timeout(4500),
    headers:{apikey:secret,Authorization:"Bearer "+secret,"Content-Type":"application/json",
      Prefer:method==="POST"?"resolution=merge-duplicates,return=minimal":"return=minimal"},
    body:body&&JSON.stringify(body)
  }).catch(()=>null);
  if(!response?.ok||response.redirected)throw unavailable();
  if(method==="GET") {
    const rows=await response.json().catch(()=>null);
    if(!Array.isArray(rows)||rows.length>1||rows.length===1&&rows[0]?.value?.take!==true)throw unavailable();
    return rows.length===1;
  }
}
function create(ctx,origin) {
  const s=scope(ctx,origin), remote=storage(), id=P.random(), key=name(id);
  const ticket=P.ticket(s,{id,purpose:PURPOSE,origin:s.origin});
  const state={at:P.open(s,ticket).at,take:false,closed:false,remote};
  for(const [k,v] of windows)if(!valid(v.at))windows.delete(k);
  windows.set(key,state);
  return {
    ticket,
    async requested() {
      if(state.closed||!valid(state.at))return false;
      if(state.take)return true;
      if(!remote)return false;
      const take=await db("GET",exact(key)+"&select=value&limit=2");
      return !state.closed&&valid(state.at)&&(state.take||take);
    },
    async clear() {
      state.closed=true;
      state.take=false;
      if(!remote)return;
      const cutoff=new Date(Date.now()-TTL).toISOString();
      await Promise.all([
        db("DELETE",exact(key)),
        db("DELETE","?key=like."+encodeURIComponent(PREFIX+"*")+"&updated_at=lt."+encodeURIComponent(cutoff))
      ]);
    }
  };
}
async function request(ctx,origin,ticket) {
  const s=scope(ctx,origin);
  if(typeof ticket!=="string"||!/^p2\.[\w-]{60,1500}$/.test(ticket)||
     Buffer.from(ticket.slice(3),"base64url").toString("base64url")!==ticket.slice(3))throw P.expired();
  const t=P.open(s,ticket);
  if(t.purpose!==PURPOSE||!valid(t.at)||!/^[-\w]{24}$/.test(t.id))throw P.expired();
  const key=name(t.id), state=windows.get(key),remote=storage();
  if(state?.closed||(!remote&&!state)||state&&(state.remote!==remote||state.at!==t.at))throw P.expired();
  if(remote)await db("POST","?on_conflict=key",{key,value:{take:true},updated_at:new Date(t.at).toISOString()});
  if(state?.closed||!valid(t.at)) {
    if(remote)await db("DELETE",exact(key));
    throw P.expired();
  }
  if(state)state.take=true;
  return true;
}
module.exports={create,request};
