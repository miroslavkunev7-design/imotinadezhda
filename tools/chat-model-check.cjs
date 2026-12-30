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
if(require.main===module)run();
module.exports={run};
