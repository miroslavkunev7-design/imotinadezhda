"use strict";
const privacy=require("../api/_photo-privacy");
const {rest,rows,pics,exclusive}=require("./photo-inventory.cjs");
function pathURL(p){
  if(!/^properties\/[-\w.]+\/photos\/[-\w.]+$/.test(p)||p.split("/").some(part=>/^\.+$/.test(part)))throw Error("path");
  return "/storage/v1/object/nd-files/"+p;
}
async function source(p){
  const res=await rest(pathURL(p));
  if(+res.headers.get("content-length")>16000000)throw Error("size");
  return Buffer.from(await res.arrayBuffer());
}
async function pilot(){
  const list=await rows("nd_properties","id,num:data->>num,pics:data->pics,cover:data->cover,exclusive:data->exclusive");
  const sample=list.find(r=>+r.num===174);
  if(!sample||exclusive(sample.exclusive)||pics(sample).length!==11)throw Error("sample");
  await privacy.contacts();
  for(const key of ["client_id","data->>client_id"]) {
    const r=await rest("/rest/v1/nd_documents?select=id&"+key+"=not.is.null&limit=1",{headers:{Prefer:"count=exact"}}).catch(()=>null);
    console.log("Photo audit document lookup",key,r?.headers.get("content-range")||"unavailable");
  }
  await Promise.all([6,9].map(async n=>{
    const p=pics(sample)[((+sample.cover||0)+n-1)%11], bytes=await source(p);
    const {data,info}=await privacy.preview(bytes);
    console.log("Photo audit input",n,privacy.hash(bytes),info.width,info.height);
    const plan=await privacy.detect(data,false);
    console.log("Photo audit",n,privacy.hash(bytes),info.width,info.height,plan.model,JSON.stringify(plan.views),plan.panorama,plan.phones.length);
  }));
}
if(require.main===module&&process.env.VERCEL_ENV==="production")pilot().catch(e=>console.log("Photo audit",/^[\w]+$/.test(e.message)?e.message:"unavailable"));
module.exports={source,pathURL};
