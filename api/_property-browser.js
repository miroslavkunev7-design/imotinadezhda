"use strict";
const source=require("./_property-sources.js");
const profiles=require("./_browser-profiles.js");
const storage=require("./_property-import.js");
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const fail=message=>{throw Error(message);};
const known=new Set(["archive_photos","archive_folder","archive_text","archive_names","photo_ocr_uncertain","photo_ocr_unavailable","captcha","consent","login","unavailable","blocked","busy","drive_private","drive_unconfirmed","drive_required","photo_error","draft_failed","expired","layout","redirected","network"]);
const deny=()=>Object.assign(Error("invalid_request"),{invalid:true});
function valid(ctx,b){
  return !!(ctx.userId&&ctx.tenantId&&b.ownerId===ctx.userId&&b.approval==="drafts-drive-v1"&&
    typeof b.site==="string"&&typeof b.city==="string"&&source.list(b.site,b.city)&&
    (b.url===undefined||source.direct(b.url,b.site))&&
    (b.cursor===undefined||(!b.url&&typeof b.cursor==="string"&&b.cursor.length>0&&b.cursor.length<150000)));
}
// The isolated desktop reads only through a regular page. The caller cannot
// supply a selector, a script, a phone number, a gallery or an arbitrary URL.
async function desktop(ctx,site,io,result){
  const scope=profiles.scope(ctx,"https://"+site);
  if(!await io.publicUrl(scope.origin))fail("unavailable");
  const saved=await profiles.restore(scope);
  const key=scope.key+":owners:"+profiles.random();
  result.restored=!!saved;
  const reader=site==="www.olx.bg"?require("./_olx-page.js"):require("./_property-page.js");
  let p;
  try{
    p=await io.openPage(key,"desktop",{origin:scope.origin,readOnly:true,portrait:io.portrait===true,cookies:saved?.cookies});
    p.propertySite=site;
  }catch(e){await io.closePage(key).catch(()=>{});throw e;}
  let current,lastUrl;
  async function frame(phase,pointer){
    if(!io.screen||io.screen.closed())return;
    try{
      const shot=await io.capture(p);
      if(shot&&shot.url===lastUrl&&(!current||source.direct(shot.url,site)?.id===current.id)){
        io.screen.event(phase,shot.frame,pointer,shot.url);return;
      }
    }catch{}
    io.screen.event(phase);
  }
  async function read(mode){
    const expression='({url:location.href,data:('+reader.toString()+')('+JSON.stringify(mode)+')})';
    const {result:object}=await io.evaluate(p,expression);
    const {url,data}=object?.value||{};
    if(!data||typeof url!=="string"||new URL(url).origin!==scope.origin)fail("unavailable");
    if(data.status!=="ok")fail(known.has(data.status)?data.status:"unavailable");
    if(current&&source.direct(url,site)?.id!==current.id)fail("redirected");
    lastUrl=url;
    return data;
  }
  return {
    close:()=>io.closePage(key).catch(()=>{}),
    transfer:()=>io.transfer(ctx,key,p,saved,lastUrl),
    async visit(url,ad=null){
      if(io.screen?.closed())fail("unavailable");
      if(ad&&!current&&lastUrl&&io.screen){
        // Locate the actual public card before navigating, no guessed cursor.
        const expression='('+function(target){
          const a=Array.from(document.links).find(el=>el.origin+el.pathname.replace(/\/$/,"")===target&&el.getClientRects().length);
          if(!a)return null;
          a.scrollIntoView({block:"center",behavior:"instant"});
          const r=a.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;
          return a.contains(document.elementFromPoint(x,y))?{x:x/innerWidth,y:y/innerHeight}:null;
        }.toString()+')('+JSON.stringify(ad.url)+')';
        const obj=await io.evaluate(p,expression).catch(()=>null);
        if(obj?.result?.value)await frame("open",obj.result.value);
      }
      if(lastUrl)await io.screen?.checkpoint?.();
      current=ad;
      io.screen?.event(ad?"open":"list");
      if((ad&&source.direct(url,site)?.id!==ad.id)||new URL(url).origin!==scope.origin)fail("blocked");
      await io.navigate(p,url).catch(()=>fail("network"));
      if([404,410].includes(p.responseStatus))fail("expired");
      if(p.responseStatus===401)fail("login");
      if([403,429].includes(p.responseStatus))fail("blocked");
      if(p.failedNavigation)fail("unavailable");
      const mode=ad?"detail":"list";
      let data;
      for(let n=0;n<3;n++){
        try{data=await read(mode);}
        catch(e){if(e.message!=="unavailable")throw e;if(n===2)fail("layout");}
        if(ad?data?.title&&data.description&&data.location:data?.links?.length)break;
        if(n<2)await sleep(550);
      }
      await frame(ad?"detail":"list");
      return data;
    },
    async reveal(){
      if(io.screen){
        if(io.screen.closed())fail("unavailable");
        const point=await read("point");
        if(point.pointer)await frame("button",point.pointer);
      }
      await io.screen?.checkpoint?.();
      if(!current||!(await read("reveal")).clicked)return null;
      for(let i=0;i<5;i++){
        await sleep(500);
        const detail=await read("detail");
        if(source.phone(detail.phone)){await frame("reveal");return detail;}
      }
      await frame("reveal");
      return null;
    }
  };
}
async function run(ctx,b,io,deps={desktop,storage}){
  if(!valid(ctx,b))throw deny();
  const {site,city}=b;
  const result={ok:true,site,city,status:"ok",redacted:0,seen:0,eligible:0,saved:0,duplicates:0,
    missingPhone:0,missingPhotos:0,restored:false,revealAttempts:0,revealed:0,skipped:0};
  const scope=profiles.scope(ctx,"https://"+site);
  scope.key+=":owners:"+profiles.hash(city+"|"+(ctx.loginId||""));
  let state={...profiles.create(scope),urls:[],page:1,visited:[]};
  if(b.cursor){
    try{state=profiles.open(scope,b.cursor);}catch{throw deny();}
    if(!Array.isArray(state.urls)||!Array.isArray(state.visited)||!source.list(site,city,state.page))throw deny();
  }
  let browser;
  const start=Date.now();
  try{
    io.screen?.event("start");
    browser=await deps.desktop(ctx,site,io,result);
    if(b.url)state.urls=[source.direct(b.url,site).url];
    if(!state.urls.length){
      const listing=await browser.visit(source.list(site,city,state.page));
      state.urls=source.rank(listing,site).filter(url=>!state.visited.includes(source.direct(url,site).id));
      if(!state.urls.length)return result;
    }
    const access=await deps.storage.preflight(ctx);
    while(state.urls.length&&result.seen<5&&!result.saved){
      if(result.seen&&Date.now()-start>27000)break;
      const ad=source.direct(state.urls.shift(),site);
      if(!ad)throw deny();
      state.visited.push(ad.id);
      let detail;
      try{detail=await browser.visit(ad.url,ad);}
      catch(e){
        if(!b.url&&["expired","redirected"].includes(e.message)){result.skipped++;result.seen++;continue;}
        throw e;
      }
      result.seen++;
      await io.screen?.checkpoint?.();
      io.screen?.event("check");
      let item=source.qualify(ad,city,detail);
      if(!item){io.screen?.event("skip");continue;}
      result.eligible++;
      if(!Array.isArray(item.photos)||!item.photos.length){result.missingPhotos++;continue;}
      if(!item.phone&&detail.canReveal){
        result.revealAttempts++;
        const shown=await browser.reveal();
        if(shown){
          const after=source.qualify(ad,city,shown);
          if(!after||after.title!==item.title||after.description!==item.description)fail("blocked");
          item.phone=after.phone;
          if(item.phone)result.revealed++;
        }
      }
      if(!item.phone){result.missingPhone++;continue;}
      if(io.screen?.closed())fail("unavailable");
      const saved=await deps.storage.persist(ctx,item,io.publicUrl,access,io.screen);
      io.screen?.event(saved.duplicate?"duplicate":"saved");
      if(saved.redacted>0){result.redacted+=saved.redacted;result.folderId=saved.folderId;}
      if(saved.duplicate)result.duplicates++;
      else{result.saved++;result.folderId=saved.folderId;}
    }
    await io.screen?.checkpoint?.();
    if(!b.url){
      if(!state.urls.length)state.page++;
      if(state.page<=20&&state.visited.length<600)result.cursor=profiles.ticket(scope,state);
    }
  }catch(e){
    if(e.invalid)throw e;
    if(e.message==="taken"&&browser?.transfer&&io.screen&&!io.screen.closed()){
      try{
        const handoff=await browser.transfer();
        return {ok:true,site,city,status:"taken",handoff};
      }catch{e=Error("unavailable");}
    }
    result.status=known.has(e.message)?e.message:"unavailable";
    io.screen?.event(result.status==="login"?"login":["captcha","blocked","consent"].includes(result.status)?"blocked":"error");
  }finally{await browser?.close();}
  return result;
}
module.exports={run,valid,desktop};
