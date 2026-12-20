// CHROMIUM_PATH=/path/to/chrome node tests/ted-desk.cjs
// TED_SHOTS=1 also captures the fixture UI in /tmp. No remote services or credentials.
"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");
const root = path.resolve(__dirname, "..");
const host = "https://crm.test";
const accounts = [
  {id:"11111111-2222-4333-8444-555555555551", name:"Луна", nick:"Брокер 71", goal:"Следи капаро Север-71",
    text:"Провери оглед Север-71", reply:"Оглед Север-71 е в 11 ч.", task:"Оглед утре",
    project:"Нов дом", note:"При огледи напомняй за ключ Син-71",
    repo:"https://github.com/offline-broker71/house-demo",site:"broker71.example.test",
    job:"Отчет Син-71",prompt:"Преброй огледите за район Син-71"},
  {id:"11111111-2222-4333-8444-555555555552", name:"Сириус", nick:"Брокер 23", goal:"Следи срок Изток-23",
    text:"Провери имот Изток-23", reply:"Имот Изток-23 е активен.",
    site:"broker23.example.test",job:"Справка Лила-23",prompt:"Прегледай задачите за район Лила-23"}
];
const pdfFixtureUrl = host + "/f/translationdemo.pdf?k=abc.1234567890abcdef";
const pdfFixture = (() => {
  let out = "%PDF-1.4\n";
  const objects = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>", "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] >>"];
  const offsets = objects.map((body, i) => {const at = out.length; out += (i+1)+" 0 obj\n"+body+"\nendobj\n"; return at;});
  const xref = out.length;
  out += "xref\n0 4\n0000000000 65535 f \n"+offsets.map((o)=>String(o).padStart(10,"0")+" 00000 n \n").join("")+"trailer\n<< /Size 4 /Root 1 0 R >>\nstartxref\n"+xref+"\n%%EOF\n";
  return Buffer.from(out, "ascii");
})();
const common={text:"Провери адрес Запад-35",reply:"Запад-35 е в центъра."};
const gitFile={name:"README.md",text:"# Тестов проект 71\n",sha:"b".repeat(40)};
const dotFields = a=>[a.name,a.nick,a.goal,a.text,a.reply,a.task,a.project,a.note,a.repo].filter(Boolean);
const privateValues = a=>[...dotFields(a),a.site,a.job,a.prompt];
const markers = [...accounts.flatMap(privateValues),gitFile.text.trim()];
const contains = (obj,values) => values.some(s=>JSON.stringify(obj).includes(s));

// The Supabase test double is re-created on navigation. Its data lives only in
// the test process, so genuine reloads cannot recover it from browser storage.
function crm(id) {
  const session = uid => ({user:{id:uid},access_token:"test-"+uid});
  let current = session(id);
  const subscribers = new Set();
  const client = {
    auth:{
      getSession:async()=>({data:{session:current},error:null}),
      getUser:async()=>({data:{user:current.user},error:null}),
      onAuthStateChange(fn) {
        subscribers.add(fn);
        return {data:{subscription:{unsubscribe:()=>subscribers.delete(fn)}}};
      }
    },
    rpc:async()=>({data:{total:0},error:null}),
    storage:{from:bucket=>({
      list:async()=>({data:[],error:null}),
      upload:async(key,file,opts)=>window.__tedUpload({bucket,key,name:file.name,text:await file.text(),opts})
    })},
    from(table) {
      const q = {table,op:"read",filters:{}};
      const run = () => window.__tedQuery(q);
      return {
        select(cols){q.cols=cols;return this;},
        eq(key,value){q.filters[key]=value;return this;},
        order(){return this;}, limit(){return this;},
        insert(row){q.op="insert";q.row=row;return this;},
        update(row){q.op="update";q.row=row;return this;},
        maybeSingle:run, single:run,
        then(ok,err){return run().then(ok,err);}
      };
    }
  };
  window.ND = {
    user:current.user,broker:{name:"Тестови брокер"},sb:()=>client,ready:async()=>current,
    token:async()=>current.access_token,load:async()=>[],pref:async(k,v)=>v,setPref:async()=>{},
    say(){}, busy(){}, newId:()=>crypto.randomUUID()
  };
  window.__tedSwitch = uid => {
    if(!subscribers.size) throw Error("No auth listener registered");
    current=session(uid);
    window.ND.user=current.user;
    for(const fn of [...subscribers]) fn("SIGNED_IN",current);
    const win=document.querySelector(".nda-win");
    if(win && (!win.hidden||win.childElementCount)) throw Error("Ted UI retained after account change");
  };
}

// Only the Dot worker owns these records. The test process never dispatches a job.
function workQuery(state,{op,filters,row},guard) {
  const user=state.account, owner=user.id, deny={data:null,error:{code:"42501"}};
  const jobs=state.jobs.filter(j=>j.owner_id===owner);
  if(op==="read")return {data:jobs,error:null};
  const timestamp=new Date().toISOString();
  if(op==="insert"){
    const project=state.spaces.get(owner+"/dot")?.payload.projects.find(p=>p.title===user.project);
    if(!guard(row.title===user.job && row.prompt===user.prompt &&
       row.cadence==="once" && Number.isFinite(Date.parse(row.next_at)) &&
       row.project_id===(project?.id??null) && !!row.include_tasks===!!user.project,
       "Incorrect owner-specific Dot job fields"))return deny;
    const job={...row,id:"88888888-9999-4222-8333-00000000000"+state.jobs.length,
      enabled:true,status:"queued",result:null,last_error:null,created_at:timestamp,updated_at:timestamp};
    state.jobs.unshift(job);
    return {data:[job],error:null};
  }
  const job=jobs.find(j=>j.id===filters.id);
  if(!guard(job && op==="update" && typeof row.enabled==="boolean" && Object.keys(row).length===1,
     "Invalid queue operation or edited a different owner's job"))return deny;
  job.enabled=row.enabled;job.updated_at=timestamp;
  return {data:[job],error:null};
}

// Exercise the real read-only repository UI. Only three fixed public paths
// have responses, and no credentials, referrer or CRM data may go to GitHub.
function githubFixture(route,state,guard) {
  const req=route.request(), h=req.headers(), headers={"access-control-allow-origin":host};
  const slug=new URL(accounts[0].repo).pathname.slice(1);
  const base="https://api.github.com/repos/"+slug;
  const tree=base+"/git/trees/main?recursive=1", blob=base+"/git/blobs/"+gitFile.sha;
  if(!guard(state.account===accounts[0] && req.method()==="GET" && !h.authorization && !h.cookie &&
      !h.referer && [base,tree,blob].includes(req.url()),"Unexpected GitHub request or credentials"))return route.abort();
  if(req.url()===base)return route.fulfill({headers,json:{private:false,full_name:slug,default_branch:"main"}});
  if(req.url()===tree)return route.fulfill({headers,json:{sha:"a".repeat(40),tree:[
    {type:"blob",mode:"100644",path:gitFile.name,sha:gitFile.sha,size:Buffer.byteLength(gitFile.text)}
  ]}});
  return route.fulfill({headers,contentType:"application/octet-stream",body:Buffer.from(gitFile.text)});
}

async function fixture(ctx) {
  const state={account:accounts[0],spaces:new Map(),jobs:[],computers:[],uploads:[],errors:[],turns:[],commonTurns:[]};
  const guard=(ok,message)=>{if(!ok)state.errors.push(message);return ok;};
  await ctx.exposeFunction("__tedUpload",({bucket,key,name,text,opts})=>{
    const user=state.account, project=state.spaces.get(user.id+"/dot")?.payload.projects.find(p=>p.repo===user.repo);
    if(!guard(user===accounts[0] && project && bucket==="nd-dot-files" &&
        key.startsWith(user.id+"/"+project.id+"/") && key.split("/").length===3 &&
        name===gitFile.name && text===gitFile.text && opts?.upsert===false,
        "Invalid private project file or destination"))return {data:null,error:{code:"42501"}};
    state.uploads.push(user.id);
    return {data:{path:key},error:null};
  });
  await ctx.exposeFunction("__tedQuery",({table,op,filters,row})=>{
    const owner=state.account.id;
    const source=op==="insert"?row:filters;
    const denied={data:null,error:{code:"42501"}};
    if(!guard(source.owner_id===owner,"Missing or incorrect owner_id on "+table))return denied;
    if(table==="nd_dot_daily"){
      guard(op==="read","Reading the agenda must not modify a daily task");
      return {data:[{id:"example",owner_id:owner,title:"Моят дневен план",prompt:"Примерна инструкция",at_time:"12:00",starts_on:"2025-01-01",
        ready:true,enabled:true,latest_text:"Личен въпрос "+state.account.name,latest_at:"2026-01-01T10:00:00Z",latest_date:"2026-01-01"}],error:null};
    }
    if(table==="nd_dot_work")return workQuery(state,{op,filters,row},guard);
    if(table==="nd_dot_runs" || table==="nd_dot_schedules")return {data:[],error:null};
    if(!guard(table==="nd_ted_spaces" && ["dot","chat"].includes(source.space),"Unexpected table or space"))return denied;
    const key=owner+"/"+source.space;
    const prev=state.spaces.get(key);
    if(op==="read")return {data:prev??null,error:null};
    if(op==="insert" && prev)return {data:null,error:{code:"23505"}};
    if(op==="update" && (!prev || filters.version!==prev.version)) {
      state.errors.push("Missing or stale space revision");
      return {data:null,error:null};
    }
    const next={...prev,...row};
    if(!guard(next.owner_id===owner && next.space===source.space && next.payload!=null,"Invalid space write"))return denied;
    if(next.space==="chat")guard(!contains(next.payload,markers),"Private conversation leaked into common space");
    if(next.space==="dot" || owner!==accounts[0].id)
      guard(!contains(next.payload,Object.values(common)),"Ordinary chat saved under the wrong space or owner");
    const other=accounts.find(a=>a.id!==owner);
    guard(!contains(next.payload,privateValues(other)),"Space contains another profile's data");
    state.spaces.set(key,next);
    return {data:{version:next.version},error:null};
  });
  // Catch even temporary storage of private fields, removed before a reload.
  await ctx.exposeFunction("__tedStorageLeak",()=>state.errors.push("Private data written to web storage"));
  await ctx.addInitScript(values=>{
    const set=Storage.prototype.setItem;
    Storage.prototype.setItem=function(key,value){
      if(values.some(s=>String(key).includes(s)||String(value).includes(s))) window.__tedStorageLeak();
      return set.call(this,key,value);
    };
  },markers);
  await ctx.route("**/*",route=>{
    const req=route.request(), url=new URL(req.url());
    if(url.origin==="https://api.github.com")return githubFixture(route,state,guard);
    if(url.origin!==host)return route.abort();
    if(url.pathname==="/f/translationdemo.pdf" && url.searchParams.get("k")==="abc.1234567890abcdef"){
      return route.fulfill({ contentType:"application/pdf", body:pdfFixture, headers:{
        "Content-Disposition": (url.searchParams.get("dl")==="1" ? "attachment" : "inline") + '; filename="translation.pdf"'
      } });
    }
    if(req.method()==="POST" && url.pathname.startsWith("/storage/v1/object/nd-files/ted-chat/")){
      guard(req.postDataBuffer()?.equals(pdfFixture), "Original PDF bytes changed before upload");
      guard(req.headers().authorization==="Bearer test-"+state.account.id, "Wrong translation upload principal");
      state.pdfPath=url.pathname.split("/nd-files/")[1];
      return route.fulfill({json:{Key:state.pdfPath}});
    }
    if(url.pathname==="/api/tools" && req.method()==="POST"){
      const body=req.postDataJSON();
      guard(req.headers().authorization==="Bearer test-"+state.account.id, "Wrong translation tool principal");
      guard(body.tool==="documents.translate", "Wrong tool for a plain translation");
      if(body.input.job_id){
        guard(body.input.job_id==="translation-job-test", "Wrong job resumed");
        const file={name:"Превод – demo.pdf",mime:"application/pdf",download_url:pdfFixtureUrl};
        return route.fulfill({json:{ok:true,result:{status:"done",source_pages:1,translated_pages:1,files:[file]}}});
      }
      guard(body.input.path===state.pdfPath && body.input.review_draft && body.input.target==="bg" && body.input.mime==="application/pdf" && !body.input.client_id, "Expected private PDF review without extra prompt");
      return route.fulfill({json:{ok:true,result:{status:"in_progress",job_id:"translation-job-test",name:"demo.pdf",total_pages:1}}});
    }
    if(url.pathname==="/api/voice" && url.searchParams.get("fn")==="browser" && req.method()==="POST"){
      const body=req.postDataJSON(), user=state.account;
      guard(req.headers().authorization==="Bearer test-"+user.id,"Wrong computer credentials");
      guard(body.action==="dot_browser" && body.operation==="profile_list" && body.dot===true &&
        body.profile===true && body.ownerId===user.id,"Expected owner-scoped Dot browser profile list");
      guard(!contains(body,markers),"Private conversation leaked into profile request");
      state.computers.push(user.id);
      return route.fulfill({json:{ok:true,dot:true,ownerId:user.id,available:true,
        profiles:[{origin:"https://"+user.site}]}});
    }
    if(url.pathname==="/api/assistant" && req.method()==="POST"){
      const body=req.postDataJSON(), user=state.account;
      if(body.action==="dot_chat"){
        guard(req.headers().authorization==="Bearer test-"+user.id,"Missing current session token");
        guard(body.ownerId===user.id,"Incorrect ownerId");
        guard(Array.isArray(body.privateMessages) && body.privateMessages.length===1 &&
          body.privateMessages[0].role==="user" && body.privateMessages[0].text===user.text,
          "Private request is missing its message or contains local commands");
        guard(!("messages" in body),"Private request includes a public messages array");
        const profile=body.personalization;
        guard(profile?.name===user.name && profile.nick===user.nick && profile.instructions?.includes(user.goal),
          "Incorrect Dot personalization");
        if(user.note)guard(profile?.instructions?.includes(user.note),"Saved Dot note missing in the next private request");
        guard(!contains(body,Object.values(common)),"Ordinary conversation in private request");
        guard(!accounts.some(a=>a!==user && contains(body,privateValues(a))),"Other user's context in private request");
        state.turns.push(user.id);
        return route.fulfill({json:{ok:true,privateChat:true,text:user.reply}});
      }
      guard(!contains(body,markers),"Private content posted to "+body.action);
      if(!body.action && Array.isArray(body.messages)){
        guard(user===accounts[0] && body.messages.at(-1)?.text===common.text,"Unexpected ordinary chat request");
        guard(!("privateMessages" in body),"Private messages array posted to ordinary chat");
        state.commonTurns.push(user.id);
        return route.fulfill({json:{ok:true,text:common.reply,actions:[],staff:true}});
      }
      if(body.action==='n8n_chat'){
        guard(req.headers().authorization==="Bearer test-"+user.id,"Wrong principal for n8n");
        guard(body.model==="gpt" && body.directText==="Тест на избрания модел","Wrong model or text for n8n");
        return route.fulfill({json:{ok:true,text:"Потвърден тестов маршрут n8n",actions:[]}});
      }
      if(body.action==='learn_list'){
        guard(req.headers().authorization==="Bearer test-"+user.id,'Missing instruction owner');
        guard(Object.keys(body).length===1,'Unexpected personal data sent to learned instruction list');
        return route.fulfill({json:{ok:true,items:[
          {kind:'skill',title:'Запазена инструкция',text:'За оглед '+user.name},
          {kind:'rule',title:'Моето правило',text:'Подготви кратък план за '+user.name}
        ]}});
      }
      const replies={
        public_config:{runtime:{available:false},supabaseUrl:host,supabaseAnonKey:"test-public-key"},models:{
          models:[
            {id:"test-gemini",name:"Gemini тестов",provider:"gemini",pdf:true,vision:true},
            {id:"test-ollama",name:"Ollama тестов",provider:"ollama"}
          ],
          n8n_models:[{id:"n8n:gpt"}]
        },chat_history:{messages:[]},
        n8n_inbox:{items:[]},approvals_list:{approvals:[]}
      };
      if(guard(Object.hasOwn(replies,body.action),"Unexpected action "+body.action))
        return route.fulfill({json:{ok:true,...replies[body.action]}});
    }
    const p=path.resolve(root,"."+url.pathname);
    if(req.method()!=="GET" || !p.startsWith(path.join(root,"mobile")+path.sep)){
      if(req.method()!=="GET")state.errors.push("Unexpected write "+url.pathname);
      return route.abort();
    }
    if(p.endsWith("/crm-data.js"))return route.fulfill({contentType:"application/javascript",body:"("+crm.toString()+")("+JSON.stringify(state.account.id)+")"});
    if(/\/crm-(?:push|me|video|inquiries|chatheads|dictate|collect)\.js$/.test(p))
      return route.fulfill({contentType:"application/javascript",body:""});
    if(fs.existsSync(p) && fs.statSync(p).isFile())return route.fulfill({path:p});
    if(/\/ted-(desk|skills)\.(mjs|css)$/.test(p))state.errors.push("Missing local asset "+url.pathname);
    return route.fulfill({status:404});
  });
  return state;
}

async function checkStorage(page) {
  const clean=await page.evaluate(values=>[localStorage,sessionStorage].every(s=>{
    const dump=JSON.stringify(Object.entries(s));
    return values.every(v=>!dump.includes(v));
  }),markers);
  assert.ok(clean,"Private Dot data persisted in localStorage/sessionStorage");
}

async function start(page) {
  await page.waitForFunction(()=>window.NDAsh?.open);
  await page.evaluate(()=>window.NDAsh.open());
  const win=page.locator(".nda-win.tg-app");
  await win.waitFor({state:"visible"});
  await page.waitForFunction(()=>[...document.styleSheets].some(s=>s.href?.includes("/ted-desk.css") && s.cssRules.length));
  await page.evaluate(()=>document.fonts.ready);
  return win;
}

async function expand(win) {
  if(!await win.evaluate(e=>e.classList.contains("tg-full")))await win.locator(".tg-expand").click();
  await win.page().waitForFunction(()=>{
    const node=document.querySelector(".nda-win.tg-app.tg-full");
    if(!node)return false;
    const r=node.getBoundingClientRect(), vv=visualViewport;
    return Math.max(Math.abs(r.left-vv.offsetLeft),Math.abs(r.top-vv.offsetTop),
      Math.abs(r.width-vv.width),Math.abs(r.height-vv.height))<=2;
  });
  assert.ok(await win.evaluate(e=>e.scrollWidth<=e.clientWidth+2),"Fullscreen overflow");
}

async function capture(page,label) {
  if(!process.env.TED_SHOTS)return;
  const file="/tmp/ted-desk-"+page.viewportSize().width+"-"+label+".png";
  await page.screenshot({path:file,animations:"disabled"});
}

const nav=(win,view)=>win.locator('.tg-bottom [data-view="'+view+'"]');

async function closeDialog(win) {
  const dialog=win.locator(".tg-dialog");
  await dialog.locator('[aria-label="Затвори панела"]').click();
  await dialog.waitFor({state:"hidden"});
}

async function more(win,view) {
  await nav(win,"more").click();
  await win.locator('.tg-dialog [data-view="'+view+'"]').click();
}

async function computer(win,user) {
  await more(win,"computer");
  const modal=win.page().locator('[data-ted-modal="computer"]');
  const dialog=modal.locator("dialog[open]");
  await dialog.waitFor({state:"visible"});
  await dialog.locator("#profiles").getByText(user.site,{exact:true}).waitFor({state:"visible"});
  assert.equal(await dialog.locator("#profiles .saved").count(),1,"Unexpected Dot browser profiles");
  assert.ok(await dialog.locator("main").evaluate(el=>el.scrollWidth<=el.clientWidth+2),"Dot browser overflow");
  if(user===accounts[0])await capture(win.page(),"computer");
  await dialog.locator("#expand").click();
  const bounds=await dialog.boundingBox(), viewport=win.page().viewportSize();
  assert.ok(Math.abs(bounds.height-viewport.height)<2 && Math.abs(bounds.width-viewport.width)<2,'Cloud browser did not fill viewport');
  await dialog.locator("#expand").click();
  assert.equal(await dialog.locator("#expand").getAttribute("aria-pressed"),"false");
  await dialog.locator("#close").click();
  await modal.waitFor({state:"detached"});
  await win.locator(".tg-private .nda-c").waitFor({state:"visible"});
}

async function repository(win,user) {
  await more(win,"repository");
  const dialog=win.locator(".tg-dialog");
  await dialog.getByRole("button",{name:user.project,exact:true}).click();
  await dialog.getByRole("button",{name:"Преглед на файловете в GitHub"}).click();
  const repo=dialog.locator(".tgr-repo");
  await repo.locator(".tgr-name").filter({hasText:gitFile.name}).click();
  assert.ok(await repo.locator(".tgr-code").textContent()===gitFile.text,"Wrong file preview");
  await capture(win.page(),"repository");
  await repo.locator(".tgr-viewer .tgr-save").click();
  await repo.locator(".tgr-viewer .tgr-saved").waitFor({state:"visible"});
  await repo.getByRole("button",{name:"Към файловете"}).click();
  await repo.locator(".tgr-browser .tgr-saved").waitFor({state:"visible"});
  await closeDialog(win);
}

async function queue(win,user,create=true) {
  await more(win,"queue");
  const panel=win.locator(".tg-dialog .tdq-panel");
  const form=panel.locator("form"), jobs=panel.locator("article.tdq-job");
  if(create) {
    await panel.locator(".tdq-empty").waitFor({state:"visible"});
    await panel.getByRole("button",{name:"Нова задача",exact:true}).click();
    await form.locator('input[name="title"]').fill(user.job);
    await form.locator('textarea[name="prompt"]').fill(user.prompt);
    const project=form.locator('select[name="project_id"]');
    const include=form.locator('input[name="include_tasks"]');
    assert.ok(!await include.isChecked(),"Dot tasks must require an explicit choice");
    if(user.project){
      await project.selectOption({label:user.project});
      await include.check();
    }else{
      assert.equal(await project.locator("option").count(),1,"Other account's project in the queue editor");
    }
    await form.locator('select[name="start"]').selectOption("now");
    await form.locator('select[name="cadence"]').selectOption("once");
    await form.locator('button[type="submit"]').click();
  }
  const job=jobs.filter({hasText:user.job});
  await job.locator('[data-state="queued"]').waitFor({state:"visible"});
  assert.equal(await jobs.count(),1,"Other account's job in Dot queue");
  await job.locator("summary").click();
  await job.getByText(user.prompt,{exact:true}).waitFor({state:"visible"});
  if(user===accounts[0] && create){
    if(process.env.TED_SHOTS)await win.locator(".tg-notice").waitFor({state:"hidden"});
    await capture(win.page(),"queue");
    await job.getByRole("button",{name:"Пауза",exact:true}).click();
    await job.locator('[data-state="paused"]').waitFor({state:"visible"});
    await job.getByRole("button",{name:"Възобнови",exact:true}).click();
    await job.locator('[data-state="queued"]').waitFor({state:"visible"});
  }
  await closeDialog(win);
  await checkStorage(win.page());
}

async function controls(win) {
  const page=win.page();
  await capture(page,"window");
  await expand(win);
  const branding=await win.evaluate(root=>{
    const css=selector=>getComputedStyle(root.querySelector(selector));
    return {
      night:getComputedStyle(root).backgroundImage.includes('ted-house-v1.webp'),
      header:css('.tg-header').backgroundImage,
      sidebar:css('.tg-side').backgroundColor,
      send:css('.tg-main .nda-c button.snd').backgroundImage,
      bottom:css('.tg-bottom').color
    };
  });
  assert.ok(branding.night,'Missing evening photo');
  for(const entry of [branding.header,branding.send,branding.bottom])
    assert.match(entry,/rgb\(116, 14, 45\)/,'Expected CRM burgundy');
  assert.equal(branding.sidebar,'rgb(255, 255, 255)');
  await capture(page,"full");
  await win.locator(".tg-expand").click();
  await page.locator(".nda-win.tg-full").waitFor({state:"detached"});
  await expand(win);
  const side=win.locator(".tg-side"), menu=win.locator('[data-view="menu"]');
  const desktop=page.viewportSize().width>=900;
  if(!desktop)await menu.click();
  await side.locator('[data-view="dot"]').waitFor({state:"visible"});
  await side.locator('.tg-brand img').evaluate(image=>image.decode());
  assert.equal(await side.locator('.tg-brand img').getAttribute('alt'),'Имоти Надежда');
  await capture(page,"menu");
  await side.locator('[aria-label="Прибери менюто"]').click();
  if(desktop){
    await page.locator(".tg-app.tg-collapsed").waitFor();
    await menu.click();
    await page.locator(".tg-app.tg-collapsed").waitFor({state:"detached"});
  } else {
    await page.locator(".tg-app.tg-drawer").waitFor({state:"detached"});
  }
  for(const name of ["home","dot","more"])await nav(win,name).waitFor({state:"visible"});
  await nav(win,"more").click();
  const dialog=win.locator(".tg-dialog");
  await dialog.locator('[data-view="activity"]').waitFor({state:"visible"});
  assert.equal(await dialog.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(255, 255, 255)');
  assert.match(await dialog.locator('.tg-bar').evaluate(el=>getComputedStyle(el).backgroundImage),/rgb\(116, 14, 45\)/);
  await capture(page,"more");
  await closeDialog(win);
  await nav(win,"home").click();
}

async function setup(win,account) {
  await nav(win,"dot").click();
  const form=win.locator("form.tg-setup"), input=form.locator('input[name="name"]');
  await input.waitFor({state:"visible"});
  assert.ok(!contains(await form.evaluate(f=>Array.from(new FormData(f).values())),markers),"Previous profile in setup");
  assert.ok(!contains(await win.innerText(),markers),"Unexpected private content on first visit");
  await form.getByRole('button',{name:'Отвори личния браузър'}).click();
  const pc=win.page().locator('[data-ted-modal="computer"]');
  await pc.locator('#profiles').getByText(account.site,{exact:true}).waitFor();
  await pc.locator('#close').click();
  await pc.waitFor({state:'detached'});
  assert.equal(await input.inputValue(),'Dot');
  await input.fill(account.name);
  await form.locator('[name="nickname"]').fill(account.nick);
  await form.locator('[name="instructions"]').fill(account.goal);
  if(account===accounts[0])await capture(win.page(),"setup");
  await form.locator('button[type="submit"]').click();
  await form.waitFor({state:"hidden"});
}

// Assert that the async save reaches the right server-side record, rather
// than inferring success solely from the immediate UI.
async function savedSpace(state,key,ready,what) {
  const id=state.account.id+"/"+key;
  for(let i=0;i<120;i++){
    const data=state.spaces.get(id)?.payload;
    if(data && ready(data))return data;
    await new Promise(resolve=>setTimeout(resolve,30));
  }
  assert.fail("Missing "+what+" in "+id);
}

async function submit(panel,text) {
  const composer=panel.locator(".nda-c");
  await composer.locator("textarea").fill(text);
  await composer.locator(".snd").click();
}

async function commands(win,state) {
  const user=state.account, dialog=win.locator(".tg-dialog"), panel=win.locator(".tg-private");
  const command=text=>submit(panel,text);
  await command("/задача "+user.task);
  await panel.locator(".nda-m.a").filter({hasText:"Добавих задачата"}).waitFor({state:"visible"});
  await savedSpace(state,"dot",d=>d.tasks.some(t=>t.title===user.task && t.state==="pending"),"pending task");
  await command("/задачи");
  const task=dialog.locator("article").filter({hasText:user.task});
  await task.locator('[data-state="pending"]').waitFor({state:"visible"});
  await capture(win.page(),"tasks");
  await closeDialog(win);

  await command("/отчет");
  const report=panel.locator(".nda-m.a").filter({hasText:"Личен отчет"});
  await report.waitFor({state:"visible"});
  assert.match(await report.innerText(),/Общо задачи\s*·\s*1\s+Чакащи\s*·\s*1\D/,"Incorrect totals from /отчет");
  await command("/умения");
  const skills=dialog.locator(".tg-row");
  await skills.filter({hasText:"/памет"}).waitFor({state:"visible"});
  assert.equal(await skills.count(),17,"Expected 16 commands plus saved Ted skills");
  await capture(win.page(),"skills");
  const button=name=>dialog.getByRole('button',{name,exact:true});
  await button("Моите умения от Тед").click();
  await button("Запазена инструкция").click();
  const preview=dialog.locator('[name="instruction"]');
  assert.equal(await preview.inputValue(),'За оглед '+user.name);
  await preview.fill("Друга инструкция");
  await button("Добави в личния чат").click();
  const draft=panel.locator('.nda-c textarea');
  assert.equal((await draft.inputValue()).trim(),"Инструкция за задачата\nДруга инструкция");
  await draft.fill('');
  await command('/умения');
  await button("Моите умения от Тед").click();
  await button("Запазена инструкция").click();
  assert.equal(await preview.inputValue(),'За оглед '+user.name);
  await button("Моите умения от Тед").click();
  await button("Моето правило").click();
  await button("Използвай за фонова работа").click();
  const prefill=dialog.locator('textarea[name="prompt"]');
  await prefill.waitFor({state:'visible'});
  assert.equal(await prefill.inputValue(),'Подготви кратък план за '+user.name);
  assert.equal(state.jobs.filter(x=>x.owner_id===user.id).length,0,"Choice scheduled a task without confirmation");
  assert.ok(!state.turns.includes(user.id),'Instruction text sent automatically');
  await closeDialog(win);

  await command("/проект "+user.project);
  const projectForm=dialog.locator('form:has(input[name="title"])');
  assert.equal(await projectForm.locator('input[name="title"]').inputValue(),user.project);
  await projectForm.locator('input[name="repo"]').fill(user.repo);
  await projectForm.locator('button[type="submit"]').click();
  await dialog.getByText(user.project,{exact:true}).first().waitFor({state:"visible"});
  await savedSpace(state,"dot",d=>d.projects.some(p=>p.title===user.project && p.repo===user.repo),"project");
  await closeDialog(win);

  await command("/памет");
  const noteForm=dialog.locator('form:has(textarea[name="note"])');
  await noteForm.locator('textarea[name="note"]').fill(user.note);
  await capture(win.page(),"memory");
  await noteForm.locator('button[type="submit"]').click();
  await dialog.waitFor({state:"hidden"});
  await savedSpace(state,"dot",d=>d.profile?.note===user.note,"private note");
  assert.deepEqual(state.turns,[],"Local commands sent to /api/assistant");
  await checkStorage(win.page());
}

async function ordinaryHistory(win) {
  const list=win.locator(".tg-main .nda-list");
  await list.locator(".nda-m.a").filter({hasText:common.reply}).waitFor({state:"visible"});
  await list.locator(".nda-m.u").filter({hasText:common.text}).waitFor({state:"visible"});
  assert.ok(!contains(await list.innerText(),markers),"Dot visible in ordinary chat history");
}

async function modelMenu(win) {
  const button=win.locator('.tg-main .tg-pick-model');
  await win.locator('.tg-main .nda-c textarea').focus();
  await button.click();
  const dialog=win.getByRole('dialog',{name:'Избор на модел',exact:true});
  const local=dialog.locator('details').filter({hasText:'Локални модели'});
  const n8n=dialog.locator('details').filter({hasText:'Агенти n8n'});
  await local.locator('summary').click();
  await local.getByRole('button',{name:/Ollama тестов/}).waitFor();
  await n8n.locator('summary').click();
  await n8n.getByRole('button',{name:/ChatGPT/}).waitFor();
  assert.strictEqual(await n8n.getByRole('button',{name:/Claude/}).count(),0);
  await n8n.getByRole('button',{name:/ChatGPT/}).click();
  await win.locator('.tg-main .tg-pick-model').filter({hasText:'n8n · ChatGPT'}).waitFor({state:'attached'});
  await submit(win.locator(".tg-main"),'Тест на избрания модел');
  await win.locator('.tg-main').getByText('Потвърден тестов маршрут n8n',{exact:true}).waitFor();
  await win.locator('.tg-main .nda-c textarea').focus();
  await button.click();
  await local.locator('summary').click();
  await local.getByRole('button',{name:/Ollama тестов/}).click();
  await button.filter({hasText:'test-ollama'}).waitFor({state:'attached'});
  await win.locator('.tg-main .nda-c textarea').focus();
  await button.click();
  await dialog.getByRole('button',{name:/Автоматично/}).click();
  await button.filter({hasText:'Автоматично'}).waitFor({state:'attached'});
}

async function pdfByDefault(win,state){
  const page=win.page(), panel=win.locator(".tg-main");
  await panel.getByRole("button",{name:"Прикачи и използвай инструменти",exact:true}).click();
  const chooser=page.waitForEvent("filechooser");
  await win.locator(".tg-dialog").getByRole("button",{name:"Файлове",exact:true}).click();
  await (await chooser).setFiles({name:"demo.pdf",mimeType:"application/pdf",buffer:pdfFixture});
  await submit(panel,"Преведи го");
  const start=panel.getByRole("button",{name:"Започни превода",exact:true});
  await start.waitFor();
  assert.equal(state.pdfPath,undefined,"Attachment was uploaded before the user accepted the provider");
  await start.click();
  const card=panel.locator(".nda-translation-file");
  await card.waitFor();
  const open=card.getByRole("link",{name:"Отвори PDF",exact:true});
  const save=card.getByRole("link",{name:"Изтегли PDF",exact:true});
  assert.equal(await open.getAttribute("href"),pdfFixtureUrl);
  const bytes=await page.evaluate(async (href)=>{
    const res=await fetch(href);
    return { type:res.headers.get("content-type"), head:(await res.text()).slice(0,8) };
  },await open.getAttribute("href"));
  assert.deepEqual(bytes,{type:"application/pdf",head:"%PDF-1.4"});
  assert.equal(await save.getAttribute("href"),pdfFixtureUrl+"&dl=1");
  assert.deepEqual(state.commonTurns,[],"Translation went to ordinary chat");
}

async function commandCatalog(win,state) {
  const page=win.page(), panel=win.locator('.tg-main');
  const box=panel.locator('.nda-c textarea');
  const card=page.getByRole('dialog',{name:'Команди на Тед'});
  const before=state.commonTurns.length;
  await submit(panel,'/COMMAND-CHEAT');
  await card.waitFor();
  assert.equal(await card.locator('summary').count(),0,'Overview leaked subsections');
  await card.getByRole('button',{name:/Имоти/}).click();
  assert.equal(await card.locator('summary').count(),7);
  const position=await card.evaluate(e=>{
    const r=e.getBoundingClientRect();
    return {centered:Math.abs(r.left+r.width/2-innerWidth/2)<2, fits:r.top>=0&&r.bottom<=innerHeight+1,
      noHorizontalScroll:e.scrollWidth<=e.clientWidth};
  });
  assert.deepEqual(position,{centered:true,fits:true,noHorizontalScroll:true});
  if(process.env.TED_SHOTS && page.viewportSize().width===390) await card.screenshot({path:'/tmp/ted-command-cheat.png'});
  await page.keyboard.press('Escape');
  await card.waitFor({state:'detached'});
  assert.equal(await box.evaluate(e=>document.activeElement===e),true);
  assert.equal(await win.isVisible(),true,'Escape closed the chat');
  await submit(panel,'command-cheat-imoti');
  await card.waitFor();
  assert.equal(await card.locator('.ted-cheat-tiles button').count(),7);
  await card.getByRole('button',{name:'Затвори картата'}).click();
  await submit(panel,'command-cheat-imoti-videa');
  await card.waitFor();
  assert.match(await card.locator('summary').innerText(),/Видеа/);
  assert.equal(await card.locator('details[open]').count(),1);
  await card.getByRole('button',{name:'Подготви в чата'}).first().click();
  await card.waitFor({state:'detached'});
  assert.match(await box.inputValue(),/property-video/);
  await submit(panel,'command-cheat-snimki');
  await card.waitFor();
  assert.match(await card.locator('summary').innerText(),/Снимки/);
  await page.keyboard.press('Escape');
  await submit(panel,'command-cheat-nesashtestvuvasht');
  await card.waitFor();
  await card.getByText('Този раздел още не е наличен.',{exact:false}).waitFor();
  await page.keyboard.press('Escape');
  assert.equal(state.commonTurns.length,before,'Catalog command reached the assistant');
}

async function ordinary(win,state) {
  await nav(win,"home").click();
  await win.locator(".tg-private .nda-c").waitFor({state:"hidden"});
  await nav(win,"more").click();
  const dialog=win.locator(".tg-dialog");
  await dialog.locator('[aria-label="Редактирай преките пътища"]').click();
  await dialog.locator('[data-view="settings"]').click();
  await dialog.getByRole("button",{name:"Закачи в долното меню"}).click();
  await nav(win,"settings").click();
  await dialog.locator('[data-tgs-section="personalization"]').click();
  const fields=dialog.locator(".tgs-pane input, .tgs-pane textarea");
  await fields.first().waitFor({state:"visible"});
  assert.ok(!contains(await fields.evaluateAll(nodes=>nodes.map(n=>n.value)),markers),"Dot in ordinary settings");
  await closeDialog(win);
  await submit(win.locator(".tg-main"),common.text);
  await ordinaryHistory(win);
  await savedSpace(state,"chat",d=>d.threads.some(t=>t.messages.some(m=>m.text===common.reply)),"ordinary chat");
  await checkStorage(win.page());
}

async function transcript(win,user) {
  const panel=win.locator(".tg-private");
  const outgoing=panel.locator(".nda-m.u").filter({hasText:user.text});
  const incoming=panel.locator(".nda-m.a").filter({hasText:user.reply});
  await incoming.waitFor({state:"visible"});
  await outgoing.waitFor({state:"visible"});
  const outgoingStyle=await outgoing.evaluate(el=>getComputedStyle(el).backgroundImage);
  assert.match(outgoingStyle,/rgba?\(29, 102, 217/,'Missing satin blue outgoing message');
  assert.match(await incoming.evaluate(el=>getComputedStyle(el).backdropFilter),/blur/,'Missing glass on Dot reply');
  // The Dot toolbar changes the viewport of the list in an animation frame.
  await panel.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
  const [u,a,box,composer]=await Promise.all([outgoing.boundingBox(),incoming.boundingBox(),
    panel.locator(".nda-list").boundingBox(),panel.locator(".nda-c").boundingBox()]);
  assert.ok(u.x>a.x+1 && u.x+u.width>a.x+a.width+1,"Messages must align user right, assistant left");
  assert.ok(u.y+u.height<=a.y+2,"Overlapping private messages");
  assert.ok(a.y+a.height<=Math.min(box.y+box.height,composer.y)+2,"Latest Dot reply clipped below the transcript");
  for(const b of [u,a])assert.ok(b.x>=box.x-2 && b.x+b.width<=box.x+box.width+2,"Bubble clipped horizontally");
  assert.ok(!contains(await panel.innerText(),accounts.filter(x=>x!==user).flatMap(privateValues)),
    "Another user's conversation visible");
}

async function send(win,state) {
  const user=state.account, page=win.page();
  await submit(win.locator(".tg-private"),user.text);
  await transcript(win,user);
  const data=await savedSpace(state,"dot",d=>d.threads.some(t=>t.messages.some(m=>m.text===user.reply)),"Dot chat");
  const saved=JSON.stringify(data);
  for(const value of dotFields(user))assert.ok(saved.includes(value),"Incomplete private record");
  await checkStorage(page);
  if(user===accounts[0] && process.env.TED_SHOTS){
    await win.locator(".tg-notice").waitFor({state:"hidden"});
    await capture(page,"dot");
  }
}

async function changeUser(page,state,user) {
  // Use one tab and one origin. Resetting the browser context would conceal leaks.
  state.account=user;
  await Promise.all([
    page.waitForEvent("domcontentloaded"),
    page.evaluate(uid=>setTimeout(()=>window.__tedSwitch(uid),0),user.id)
  ]);
  assert.equal(await page.evaluate(()=>window.ND.user.id),user.id);
  const win=await start(page);
  await expand(win);
  return win;
}

async function directLinks(page,user) {
  // Begin on a new document. Do not call NDAsh.open() or click the Dot tab.
  await page.goto("about:blank");
  const url=host+"/mobile/crm/crm-nachalo.html";
  await page.goto(url+"#ted-dot");
  const win=page.locator(".nda-win.tg-app.tg-full");
  await win.waitFor({state:"visible"});
  await transcript(win,user);
  await page.goto(url+"#ted-chat");
  await win.locator(".tg-private").waitFor({state:"hidden"});
  await ordinaryHistory(win);
  await page.goto("about:blank");
  await page.goto(url+"#ted-agenda");
  const daily=win.locator('.tdd-panel');
  await daily.getByText('Личен въпрос '+user.name,{exact:true}).waitFor();
  await capture(page,"daily");
  await daily.getByText('Продължи в личен разговор',{exact:true}).click();
  await win.locator('.tg-private .nda-m.a').filter({hasText:'Личен въпрос '+user.name}).waitFor({state:'visible'});
  await more(win,"daily");
  await daily.getByText('Продължи в личен разговор',{exact:true}).click();
  await daily.waitFor({state:'detached'});
  assert.equal(await win.locator('.tg-private .nda-m.a').count(),1);
}

async function run(browser,[width,height]) {
  const ctx=await browser.newContext({viewport:{width,height},offline:true,serviceWorkers:"block",
    isMobile:width<1024,hasTouch:width<1024,reducedMotion:"reduce"});
  const state=await fixture(ctx);
  const page=await ctx.newPage();
  page.setDefaultTimeout(12000);
  page.on("pageerror",e=>state.errors.push(e.message));
  try {
    await page.goto(host+"/mobile/crm/crm-nachalo.html");
    let win=await start(page);
    if(process.env.TED_MENU_SMOKE==="1"){
      await commandCatalog(win,state);
      await modelMenu(win);
      await pdfByDefault(win,state);
      assert.deepEqual(state.errors,[]);
      return;
    }
    await controls(win);
    await commandCatalog(win,state);
    await more(win,"daily");
    await win.locator('.tdd-panel').getByText('Личен въпрос '+accounts[0].name).waitFor();
    assert.ok(!state.spaces.has(accounts[0].id+"/dot"),"Daily view forced onboarding");
    await closeDialog(win);
    await setup(win,accounts[0]);
    // Re-selecting Dot must not invalidate the current private controller.
    await nav(win,"dot").click();
    await commands(win,state);
    await send(win,state);
    await computer(win,state.account);
    await repository(win,state.account);
    await queue(win,state.account);
    await ordinary(win,state);
    await submit(win.locator(".tg-main"),"/задачи");
    const dotText=win.locator(".tg-private .nda-c textarea");
    await dotText.waitFor({state:"visible"});
    assert.equal(await dotText.inputValue(),"/задачи");
    await dotText.fill("");
    assert.equal(state.commonTurns.length,1,"Local command escaped to shared chat");
    await nav(win,"home").click();
    await nav(win,"more").click();
    await win.locator('.tg-dialog [data-view="tools"]').click();
    await win.locator(".tg-dialog").getByRole("button",{name:"Мои правила и умения",exact:true}).click();
    const modal=page.locator("[data-ted-modal]");
    await modal.locator("summary").filter({hasText:/Умения на Dot · \d+/}).click();
    await modal.locator("details button").filter({hasText:"/отчет"}).click();
    await dotText.waitFor({state:"visible"});
    assert.equal((await dotText.inputValue()).trim(),"/отчет");
    await dotText.fill("");
    await nav(win,"home").click();
    await nav(win,"dot").click();
    await transcript(win,accounts[0]);
    win=await changeUser(page,state,accounts[1]);
    assert.ok(!contains(await win.innerText(),Object.values(common)),"Ordinary chat visible to second user");
    await setup(win,accounts[1]);
    assert.equal(await nav(win,"settings").count(),0,"Pinned shortcuts visible to second user");
    await send(win,state);
    await computer(win,state.account);
    await queue(win,state.account);
    win=await changeUser(page,state,accounts[0]);
    await ordinaryHistory(win);
    await nav(win,"settings").waitFor({state:"visible"});
    await nav(win,"dot").click();
    await transcript(win,accounts[0]);
    await queue(win,state.account,false);
    await submit(win.locator(".tg-private"),"/памет");
    assert.ok(await win.locator('.tg-dialog textarea[name="note"]').inputValue()===accounts[0].note,"Lost stored Dot note");
    await closeDialog(win);
    await directLinks(page,accounts[0]);
    await checkStorage(page);
    assert.deepEqual(state.turns,accounts.map(user=>user.id),"Unexpected message count or sender");
    assert.deepEqual(state.commonTurns,[accounts[0].id],"Unexpected ordinary chat request count or sender");
    assert.deepEqual(state.computers,accounts.flatMap(user=>[user.id,user.id]),"Unexpected browser request count or owner");
    assert.deepEqual(state.uploads,[accounts[0].id],"Unexpected project uploads");
    assert.equal(state.jobs.length,2,"Missing or duplicate queue entries");
    assert.deepEqual(state.errors,[]);
  } catch(e) {
    await capture(page,"failure").catch(()=>{});
    throw Error(width+"×"+height+" "+e.message+" "+state.errors.join(" / "));
  } finally { await ctx.close(); }
}

(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});
  try {
    const sizes=[[320,667],[390,844],[1366,800]];
    const results=await Promise.allSettled(sizes.map(size=>run(browser,size)));
    const failures=results.filter(r=>r.status==="rejected").map(r=>r.reason.message);
    assert.ok(!failures.length,failures.join("\n"));
    console.log((process.env.TED_MENU_SMOKE==="1"?"Ted command card, model menus and n8n routing (mock)":"Ted desk, commands, memory, browser, queue, GitHub, ordinary chat, direct links and two-account isolation")+" OK at "+sizes.map(s=>s.join("×")).join(", "));
  } finally { await browser.close(); }
})().catch(err=>{console.error(err.message);process.exitCode=1;});
