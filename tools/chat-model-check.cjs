"use strict";
// Direct, non-personal smoke test of the server transport. No CRM user, tools or saved threads.
const ONYX=require("../api/_onyx");
const questions=require("../mobile/ted-check.json");
const {correct}=require("../api/_chat-check");
async function run(){
  const history=[];
  for(const [step,content] of Object.entries(questions)){
    const messages=(step==="context"?history:[]).concat({role:"user",content});
    if(step==="context"&&!history.length)continue;
    try{
      const answer=await ONYX.complete({messages,effort:"light",temperature:0,timeoutMs:40000,maxTokens:400});
      const ok=correct(answer.text,step);
      console.log("Model check",step,ok?"pass":"fail",/^\s*[0-9.,]+\s*$/.test(answer.text)?answer.text.trim().slice(0,20):"non-numeric");
      if(step==="chat"&&ok)history.push(...messages,{role:"assistant",content:answer.text});
    }catch(e){console.log("Model check",step,e.onyx||"unavailable");}
  }
}
async function language(){
  // No CRM records. Never send or schedule anything for a real person.
  const turns=[
    "Напиши кратка покана за оглед в Шумен в петък от 15:30. Без имена и контакти. Само текста, до 20 думи.",
    "Преведи предишната покана на английски. Запази часа в 24-часов формат. Само превода."
  ];
  const messages=[{role:"system",content:require("../api/_onyx-prompt").SYSTEM}];
  for(const [i,content] of turns.entries()){
    messages.push({role:"user",content});
    const answer=await ONYX.complete({messages,effort:"light",temperature:0,timeoutMs:45000,maxTokens:400});
    const text=String(answer.text||"").replace(/\s+/g," ").trim().slice(0,320);
    if(!text||/https?:|(?:\d[ ()+-]*){7}/i.test(text))return;
    console.log("Language check",i,JSON.stringify(text));
    messages.push({role:"assistant",content:text});
  }
}
if(require.main===module)(process.argv.includes("--language") ? language() : run()).catch(()=>console.log("Model check unavailable"));
module.exports={run,language};
