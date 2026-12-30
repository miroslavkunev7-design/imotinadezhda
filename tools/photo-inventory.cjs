"use strict";
// Read only. Logs totals, never contacts, object names or private listing data.
const SB=require("../api/_supabase-env");
async function rest(path, init={}) {
  const key=SB.serviceRole();
  if(!key||SB.host()!==new URL(SB.FALLBACK_URL).hostname) throw Error("configuration");
  const res=await fetch(SB.url()+path,{...init,signal:AbortSignal.timeout(22000),redirect:"error",headers:{apikey:key,Authorization:"Bearer "+key,...init.headers}});
  if(!res.ok)throw Error("HTTP_"+res.status);
  return res;
}
async function rows(table,fields) {
  const out=[];
  for(;;) {
    const page=await (await rest("/rest/v1/"+table+"?select="+fields+"&order=id&limit=100&offset="+out.length)).json();
    if(!Array.isArray(page)) throw Error("format");
    if(!page.length)return out;
    out.push(...page);
  }
}
function pics(r){return Array.isArray(r.pics)?r.pics:r.pics?[r.pics]:[]}
function exclusive(v){return v===true||v===1||v==="1"||v==="true"}
async function inventory(){
  const list=await rows("nd_properties","id,num:data->>num,code:data->>code,pics:data->pics,exclusive:data->exclusive,status:data->>status,archived:data->archived");
  const stats={total:list.length,images:0,other:0,exclusive:0,archive:0,drafts:0};
  for(const r of list){
    stats.images+=pics(r).length;
    stats.other+=pics(r).filter(p=>!/^properties\/[-\w.]+\/photos\/[-\w.]+$/.test(p)).length;
    if(exclusive(r.exclusive))stats.exclusive++;
    if(r.archived||r.status==="Архив")stats.archive++;
    if(r.status==="Чернова")stats.drafts++;
    if([168,174].includes(+r.num))stats["example"+r.num]=[pics(r).length,exclusive(r.exclusive)];
  }
  stats.brokers=(await rows("nd_brokers","id,phone:data->>phone")).filter(r=>r.phone).length;
  console.log("Photo inventory",JSON.stringify(stats));
}
if(require.main===module&&process.env.VERCEL_ENV==="production")inventory().catch(e=>console.log("Photo inventory",/^(HTTP_\d+|configuration)$/.test(e.message)?e.message:"unavailable"));
module.exports={rest,rows,pics,exclusive,inventory};
