const SBENV = require("./_supabase-env.js");
/* Resolve phone login on the server; never disclose account existence or passwords. */
'use strict';
const URL=SBENV.url();
const KEY=SBENV.anon();
const limits=new Map();
const phoneCache=new Map();
const PHONE_TTL=60000;
const LIMIT='Входът е временно спрян: месечният лимит на базата данни е изчерпан. Данните ви са запазени. Обадете се на управителя.';
function phone(v){let d=String(v||'').replace(/\D/g,'');if(d.startsWith('00'))d=d.slice(2);if(/^0[89]\d{8}$/.test(d))d='359'+d.slice(1);else if(/^[89]\d{8}$/.test(d))d='359'+d;return /^\d{10,15}$/.test(d)?d:'';}
function failure(what,status){return Object.assign(Error(what),{status});}
function likeTail(p){return '*'+p.slice(-9).split('').join('*')+'*';}
async function lookupPhone(p,H){
 const hit=phoneCache.get(p);if(hit&&Date.now()-hit.at<PHONE_TTL)return hit.email;
 const q=URL+'/rest/v1/nd_brokers?select=phone:data->>phone,user_id:data->>user_id&data->>user_id=not.is.null&data->>phone=like.'+encodeURIComponent(likeTail(p))+'&limit=20';
 const r=await fetch(q,{headers:H});if(!r.ok)throw failure('lookup',r.status);
 const cards=await r.json();const matches=(Array.isArray(cards)?cards:[]).filter(x=>phone(x.phone|| (x.data&&x.data.phone))===p&&(x.user_id||(x.data&&x.data.user_id)));
 const ids=[...new Set(matches.map(x=>x.user_id||x.data.user_id))];
 let email=null;
 if(ids.length>1)email=null;
 else if(!ids.length)email='p'+p+'@tel.imotinadezhda.bg';
 else{
  const u=await fetch(URL+'/auth/v1/admin/users/'+encodeURIComponent(ids[0]),{headers:H});if(!u.ok)throw failure('user',u.status);
  email=(await u.json()).email||null;
 }
 phoneCache.set(p,{at:Date.now(),email});
 if(phoneCache.size>500){const now=Date.now();for(const [k,v] of phoneCache)if(now-v.at>PHONE_TTL)phoneCache.delete(k);}
 return email;
}
async function resolve(identifier,H){
 if(identifier.includes('@'))return identifier.toLowerCase();
 const p=phone(identifier);if(!p)return null;
 return lookupPhone(p,H);
}
module.exports=async(req,res)=>{
 const send=(s,b)=>{res.statusCode=s;res.setHeader('Content-Type','application/json');res.setHeader('Cache-Control','no-store');res.end(JSON.stringify(b));};
 if(req.method!=='POST')return send(405,{error:'POST only'});
 const origin=req.headers.origin;if(origin&&origin!=='https://imotinadezhda.bg'&&origin!=='https://'+req.headers.host)return send(403,{error:'Невалидна заявка.'});
 const ip=String(req.headers['x-forwarded-for']||'').split(',')[0];const now=Date.now();let l=limits.get(ip);if(!l||now-l.at>900000)l={at:now,n:0};l.n++;limits.set(ip,l);if(limits.size>10000)for(const[k,v]of limits)if(now-v.at>900000)limits.delete(k);if(l.n>15)return send(429,{error:'Твърде много опити. Опитайте след 15 минути.'});
 const secret=process.env.SUPABASE_SERVICE_ROLE_KEY;if(!secret)return send(503,{error:'Входът временно не е достъпен.'});
 const H={apikey:secret,Authorization:'Bearer '+secret,'Content-Type':'application/json'};
 try{
 const b=typeof req.body==='string'?JSON.parse(req.body):req.body||{};const identifier=String(b.identifier||'').trim().slice(0,254);
 if(!identifier||!['login','reset'].includes(b.action))return send(400,{error:'Въведете телефон или имейл.'});
 const email=await resolve(identifier,H);
 if(b.action==='reset'){
  const generic={ok:true,message:'Ако профилът има имейл за възстановяване, ще получите писмо. При регистрация само с телефон се свържете с управителя.'};
  if(email&&!email.endsWith('@tel.imotinadezhda.bg')){
   const rr=await fetch(URL+'/auth/v1/recover?redirect_to='+encodeURIComponent('https://imotinadezhda.bg/mobile/crm/crm-nachalo.html'),{method:'POST',headers:{apikey:KEY,'Content-Type':'application/json'},body:JSON.stringify({email})});
   if(rr.status===402)return send(503,{error:LIMIT});
   if(!rr.ok)return send(502,{error:'Възстановяването временно не е достъпно. Опитайте отново.'});
  }
  // Notification describes the request, never claims the password was changed.
  const token=process.env.TELEGRAM_BOT_TOKEN,chat=process.env.TELEGRAM_CHAT_ID;
  if(token&&chat)await fetch('https://api.telegram.org/bot'+token+'/sendMessage',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({chat_id:chat,text:'Заявка за възстановяване на парола\nВъведен телефон/имейл: '+identifier+'\n'+new Date().toISOString()+'\nТова е заявка, не потвърдена смяна на парола.'}),signal:AbortSignal.timeout(4000)}).catch(()=>null);
  return send(200,generic);
 }
 if(!email||!b.password)return send(401,{error:'Грешен имейл, телефон или парола.'});
 const r=await fetch(URL+'/auth/v1/token?grant_type=password',{method:'POST',headers:{apikey:KEY,'Content-Type':'application/json'},body:JSON.stringify({email,password:String(b.password)})});const j=await r.json().catch(()=>null);
 if(r.status===402)return send(503,{error:LIMIT});
 if(r.status===429)return send(429,{error:'Твърде много опити. Опитайте отново по-късно.'});
 if(!r.ok){
  // Supabase password errors are intentionally indistinguishable per account.
  // Never label a failed project connection as an incorrect password.
  if(r.status===400||r.status===422||j?.error_code==='invalid_credentials')return send(401,{error:'Грешен имейл, телефон или парола.'});
  return send(502,{error:'Услугата за вход временно не е достъпна. Опитайте отново.'});
 }
 if(!j?.access_token||!j?.refresh_token)return send(502,{error:'Неуспешна връзка с услугата за вход.'});
 return send(200,{ok:true,access_token:j.access_token,refresh_token:j.refresh_token});
 }catch(e){if(e&&e.status===402)return send(503,{error:LIMIT});return send(502,{error:'Няма връзка със сървъра. Опитайте отново.'});}
};
module.exports.phone=phone;
module.exports.resolve=resolve;
module.exports.likeTail=likeTail;
module.exports._resetPhoneCache=()=>phoneCache.clear();
