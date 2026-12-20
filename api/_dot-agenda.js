"use strict";
// Closed set of non-generative skills. Only a DB-issued ticket identifies
// the account and adapter. Neither the request body nor the saved text is code.
const {createHash}=require("node:crypto");
const SB=require("./_supabase-env.js");
const {DEFAULT_TENANT_ID}=require("./_tenant-auth.js");
const LEARN=require("./_ted-learning.js");
const uuid=v=>typeof v==="string"&&/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(v);
const object=v=>!!v&&typeof v==="object"&&!Array.isArray(v);
const review=(job,text)=>({status:"blocked",text,notify:true,state:job.state});
async function rpc(name,payload){
  const key=SB.serviceRole();
  if(!key)throw Error("storage");
  const response=await fetch(SB.url()+"/rest/v1/rpc/"+name,{
    method:"POST",cache:"no-store",redirect:"error",signal:AbortSignal.timeout(24000),
    headers:{apikey:key,Authorization:"Bearer "+key,"Content-Type":"application/json"},
    body:JSON.stringify(payload)
  });
  if(!response.ok)throw Error("rpc");
  return response.json();
}
async function publicListings(){
  const key=SB.anon();
  if(!key)return null;
  const r=await fetch(SB.url()+"/rest/v1/rpc/nd_public_listings2",{
    method:"POST",cache:"no-store",redirect:"error",signal:AbortSignal.timeout(10500),
    headers:{apikey:key,Authorization:"Bearer "+key,"Content-Type":"application/json"},body:"{}"
  });
  if(!r.ok)return null;
  const items=await r.json();
  if(!Array.isArray(items))return null;
  // Same public feed as the live site. Do not retain agent contact details.
  return items.map(x=>x?.nd_public_listings2||x).filter(object).map(x=>{
    const {id,num,price,deal,city,hood,title,descr,pics,cover}=x;
    return {id,num,price,deal,city,hood,title,descr,pics,cover};
  });
}
async function media(input){
  const job=input.job;
  job.feed=await publicListings().catch(()=>null);
  const out=await require("./_agenda-media.js")({...input,properties:job.properties});
  if(job.kind==="campaign" && out.refs?.length && Array.isArray(job.feed)){
    const details=await require("./_agenda-dimensions.js")({feed:job.feed,refs:out.refs}).catch(()=>[]);
    const rows=details.filter(x=>out.refs.includes(x.num) && [x.num,x.total,x.checked,x.vertical].every(Number.isSafeInteger));
    out.text+="\n\nПроверка на размерите на оригиналите\n"+(rows.length?rows.map(x=>
      "И#"+x.num+" · проверени "+x.checked+" от "+x.total+" снимки · точно 9:16 — "+x.vertical
    ).join("\n"):"Размерите не са потвърдени.")+"\nПроверката на размера не потвърждава съдържанието на кадъра.";
  }
  return out;
}
async function run(job){
  // Read latest private records on every invocation, before any network adapter.
  const key=createHash("sha256").update([job.kind,job.rules,job.prompt,job.invitation||""].join("\n")).digest("hex");
  if(key!==job.expected || !job.rules?.trim() || !job.prompt?.trim())
    return review(job,"Заданието или правилата са променени. Нужно е сверяване преди изпълнение.");
  let rules;
  try {rules=await LEARN.list({userId:job.owner,tenantId:DEFAULT_TENANT_ID});}
  catch {return review(job,"Личните правила не са достъпни. Проверката е спряна преди външна заявка.");}
  // New free-form restrictions cannot grant rights or change the reviewed adapter.
  // Stop before doing work when the new direction isn't part of its verified policy.
  const extra=[...rules.filter(s=>s.kind==="rule").map(s=>s.text),job.profile?.instructions,job.profile?.note]
    .filter(x=>typeof x==="string" && x.trim() && !job.rules.includes(x.trim()) && !job.prompt.includes(x.trim()));
  if(extra.length)return review(job,"Има нови лични указания извън потвърдените правила на графика. Нужно е сверяване, преди задачата да продължи.");
  const input={job,state:job.state};
  switch(job.kind){
    case "messenger":return require("./_agenda-messenger.js")(input);
    case "owners":case "shops":{
      const baseline=job.state?.archiveCheck;
      const verified=job.kind==="shops" && Number.isSafeInteger(baseline?.n) && baseline.n>0 &&
        baseline.n<=5 && /^\d{2}\.\d{2}\.\d{4}$/.test(baseline.date) && /^[a-zA-Z0-9_-]{20,100}$/.test(baseline.folder);
      if(verified && baseline.n===5)
        return review(job,"Достигнати са 5 от 5. Търсенето е спряно до окончателното сверяване на архива.");
      const out=await require("./_agenda-search.js")(input);
      if(verified){
        out.state.archiveCheck=baseline;
        out.text="Последно сверяване в Drive на "+baseline.date+" · "+baseline.n+"/5\n"+
          "https://drive.google.com/drive/folders/"+baseline.folder+"\n"+out.text;
      }
      return out;
    }
    case "audit":case "campaign":return media(input);
    case "matches":return require("./_agenda-match.js")({...input,clients:job.clients,properties:job.properties});
    case "evening":
      if(typeof job.invitation!=="string"||!job.invitation.trim())break;
      return {status:"done",text:job.invitation,notify:true,state:job.state};
  }
  return review(job,"Няма потвърден начин за изпълнение на тази задача.");
}
module.exports=async function agenda(req,res){
  const end=code=>{res.statusCode=code;res.end();};
  res.setHeader("Cache-Control","private, no-store");
  if(req.method!=="POST")return end(405);
  const authorization=req.headers?.authorization;
  if(typeof authorization!=="string"||!/^Bearer /i.test(authorization)||!uuid(authorization.slice(7)))return end(401);
  const p_ticket=authorization.slice(7);
  try{
    const job=await rpc("nd_agenda_claim",{p_ticket});
    if(job===null)return end(404);
    if(!uuid(job.owner)||!uuid(job.id)||typeof job.dry!=="boolean"||!object(job.state))return end(503);
    let result;
    try{
      result=await run(job);
      if(!object(result?.state)||Buffer.byteLength(JSON.stringify(result.state))>120000||
        typeof result.text!=="string"||!result.text.trim()||result.text.length>20000||
        !["partial","blocked","done"].includes(result.status)||result.status==="done"&&job.kind!=="evening")
        throw Error("unverified");
    }catch{
      result={status:"failed",text:"Няма потвърден резултат. Напредъкът е запазен до предишната проверка.",state:job.state,notify:true};
    }
    const ok=await rpc("nd_agenda_finish",{p_ticket,p_status:result.status,p_text:result.text,
      p_state:result.state,p_notify:!job.dry && result.notify===true});
    return end(ok===true?204:ok===false?409:503);
  }catch{return end(503);}
};
