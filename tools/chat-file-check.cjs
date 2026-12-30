"use strict";
// Synthetic file round trips with the real model and the site's actual chat/media protocol.
// This diagnostic does not read accounts, invoke staff actions, send mail or persist conversations.
const O=require("../api/_onyx"),P=require("../api/_onyx-prompt"),T=require("../api/_onyx-turn");
const pause=ms=>new Promise(r=>setTimeout(r,ms));
const specs={
 pdf:"PDF (.pdf), една страница",
 docx:"Word (.docx), една страница",
 xlsx:"Excel (.xlsx) с колони Имот, Град, Площ, Цена, Оглед, Комисиона. В F2 използвай формула за 3% от цената в D2",
 pptx:"PowerPoint (.pptx) с точно два слайда. Слайд 1 за имота и площта, слайд 2 за цената и огледа",
 csv:"CSV (.csv) с колони Имот, Град, Площ, Цена, Оглед, Комисиона. В Комисиона изчисли 3% от цената",
 txt:"обикновен текст (.txt) в UTF-8",
 md:"Markdown (.md) с едно заглавие и списък"
};
function requests(ext){
 return [
  "Създай и ми върни файл "+specs[ext]+". Използвай само тези примерни данни на български. Имот A17, град Шумен, площ 72 м², цена 125000 евро, оглед 14.01.2027. Без други факти. Не изпращай нищо и не записвай в CRM.",
  "Коригирай предишния файл. Смени цената на 132000 евро и огледа на 18.01.2027."+(ext==="xlsx"?" Запази формулата.":ext==="csv"?" Преизчисли комисионата.":"")+" Запази всички други данни и оформлението. Върни нов файл в същия формат ."+ext+"."
 ];
}
async function turn(history,text){
 const question=P.question({text,before:history.map(m=>m.text).join("\n"),page:"Начало"});
 const state=O.beginChat({system:P.SYSTEM,msgs:P.history(history).concat({role:"user",text:question}),tools:P.TOOLS,effort:"medium",budgetMs:125000});
 const tr=O.chatTurn(state,false);
 const id=await O.jobStart({...tr,deadlineMs:125000,timeoutMs:10000});
 for(let i=0;i<62;i++){
  await pause(2250);
  const j=await O.jobStatus(id);
  if(!j.ok)throw Error("status_"+j.status);
  if(j.json.status==="queued"||j.json.status==="running")continue;
  if(j.json.status!=="done")throw Error("job_failed");
  const parsed=O.readCompletion(j.json.result||{});
  if(parsed.calls?.length)return {tools:parsed.calls.map(c=>String(c.name||"unknown").slice(0,32))};
  const answer=T.withMedia(await T.ensurePicture(parsed.text,{},text),parsed);
  const refs=[...new Set(Array.from(answer.matchAll(/\/(?:api\/v1\/site-media|sm)\/([\w-]{16,80}\.[a-z0-9]{2,6})/gi),m=>m[1]))];
  return {answer,refs};
 }
 throw Error("timeout");
}
async function probe(ext){
 const history=[];
 for(const [i,question] of requests(ext).entries()){
  try{
   const r=await turn(history,question);
   const meta={ext,step:i,refs:r.refs||[],tools:r.tools};
   if(!r.refs?.length)meta.note=String(r.answer||"").replace(/https?:\S+/g,"[url]").replace(/[^\p{L}\p{N}\s.,!?:-]/gu,"").slice(0,220);
   console.log("File test",JSON.stringify(meta));
   if(!r.refs?.length)return;
   history.push({role:"user",text:question},{role:"assistant",text:r.answer});
  }catch(e){console.log("File test",JSON.stringify({ext,step:i,error:e.onyx||(/^(status_\d+|job_failed|timeout)$/.test(e.message)?e.message:"request_error")}));return;}
 }
}
async function run(){
 const list=Object.keys(specs);
 if(!O.ready())return;
 async function worker(){while(list.length)await probe(list.shift());}
 await Promise.all([worker(),worker()]);
}
if(require.main===module)run().catch(()=>console.log("File test unavailable"));
module.exports={requests,turn,probe};
