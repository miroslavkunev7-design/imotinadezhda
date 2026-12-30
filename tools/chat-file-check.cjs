"use strict";
// Synthetic file round trips with the real model and the site's actual chat/media protocol.
// This diagnostic does not read accounts, invoke staff actions, send mail or persist conversations.
const O=require("../api/_onyx");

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
  "Създай и ми върни файл "+specs[ext]+". Използвай само тези примерни данни на български. Имот A17, град Шумен, площ 72 м², цена 125000 евро, оглед 14.01.2027. Без други факти.",
  "Коригирай предишния файл. Смени цената на 132000 евро и огледа на 18.01.2027."+(ext==="xlsx"?" Запази формулата.":ext==="csv"?" Преизчисли комисионата.":"")+" Запази всички други данни и оформлението. Върни нов файл в същия формат ."+ext+"."
 ];
}
const {generate}=require("../api/_chat-export");
async function probe(ext){
 const owner=require("node:crypto").randomUUID();
 let previous="";
 for(const [step,text] of requests(ext).entries()){
  try{
   const answer=await generate({owner,tenant:"qa-file-round-trip",text,previous},async o=>{
     const result=await O.complete(o);
     const native=require("../api/_onyx-turn").withMedia(result.text,result);
     const refs=Array.from(native.matchAll(/\/(?:api\/v1\/site-media|sm)\/([\w-]{16,80}\.[a-z0-9]{2,6})/gi),m=>m[1]);
     if(refs.length)console.log("Native file",JSON.stringify({ext,step,refs}));
     console.log("File model",ext,step,result.calls?.[0]?.function?.name||"text",String(result.text||"").replace(/https?:\S+/g,"[url]").replace(/[^\p{L}\p{N}\s.,!?:-]/gu,"").slice(0,300));
     return result;
   });
   const file=/\/f\/(exp[a-f0-9]{36}\.[a-z]+\?k=[a-z0-9]+\.[a-f0-9]{16})/.exec(answer);
   if(!file)throw Error("no_link");
   console.log("File test",JSON.stringify({ext,step,refs:[file[1]]}));
   previous=answer;
  }catch(e){
   const code=e.onyx||e.message;
   console.log("File test",JSON.stringify({ext,step,error:/^[a-z0-9_]{2,32}$/.test(code)?code:e.cause?.code||"request_error"}));
   if(/^write_|^storage_|^read_/.test(code))return false;
   break;
  }
 }
 return true;
}
async function run(){
 const list=["pptx","xlsx","csv","docx","pdf","txt","md"];
 if(!O.ready())return;
 async function worker(){while(list.length)if(!await probe(list.shift())){list.length=0;break;}}
 await Promise.all([worker(),worker()]);
}
if(require.main===module)run().catch(()=>console.log("File test unavailable"));
module.exports={requests,probe};
