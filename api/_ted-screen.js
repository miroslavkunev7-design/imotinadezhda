"use strict";
// Per-request frames only. Never persist frames in chat, schedules, Drive,
// browser profiles or server logs. Only the authenticated POST can read them.
function stream(req,res,ctx,origin) {
  if(req.headers.accept!=="application/x-ndjson"||typeof res.write!=="function")return null;
  let bytes=0,ended=false,control=null,locked=false,visible=false;
  const closed=()=>ended||res.destroyed||res.writableEnded;
  function line(data,last=false){
    if(closed())return;
    if(!res.headersSent){
      res.statusCode=200;
      res.setHeader("Content-Type","application/x-ndjson; charset=utf-8");
      res.setHeader("Cache-Control","private, no-store, no-transform");
      res.setHeader("X-Content-Type-Options","nosniff");
      res.setHeader("X-Accel-Buffering","no");
    }
    const raw=JSON.stringify(data)+"\n";
    if(last){ended=true;res.end(raw);return;}
    bytes+=Buffer.byteLength(raw);
    res.write(raw);
  }
  async function checkpoint(){
    if(locked)return;
    if(closed())throw Error("unavailable");
    if(control&&visible&&await control.requested())throw Error("taken");
  }
  function event(phase,frame,pointer,address){
    if(closed())return;
    const item={phase};
    if(frame&&typeof frame==="string"&&frame.length<650000&&bytes+frame.length<3100000&&!res.writableNeedDrain)item.frame=frame;
    if(item.frame&&pointer&&[pointer.x,pointer.y].every(n=>Number.isFinite(n)&&n>=0&&n<=1))item.pointer={x:pointer.x,y:pointer.y};
    if(item.frame&&address){
      try{
        const at=new URL(address);
        if(at.origin===origin&&at.pathname.length<500&&!at.username&&!at.password)item.address=at.origin+at.pathname;
      }catch{}
    }
    if(item.frame&&ctx&&origin&&!locked){
      if(!control)control=require("./_ted-handoff.js").create(ctx,origin);
      item.control=control.ticket;
      visible=true;
    }
    if(locked||["login","blocked","error","saved","duplicate"].includes(phase))item.control=null;
    line(item);
  }
  return {
    closed,event,checkpoint,
    async commit(){
      await checkpoint();
      // Once a write starts, finish verifying BOTH stores before handing back.
      locked=true;
      event("drive");
    },
    finish:async result=>{
      try{line({result},true);}finally{if(control)await control.clear().catch(()=>{});}
    }
  };
}
module.exports={stream};
