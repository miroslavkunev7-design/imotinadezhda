"use strict";
// Real CRM forms and serialization with a local, deliberately unreliable database.
const {chromium}=require("playwright");
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
const root=path.resolve(__dirname,".."), host="https://crm.test";
function fakeDatabase(){
  const rows={
    mail:[{id:"mail1",subject:"Тест",folder:"in",read:false,_light:true,from:"test@example.invalid",to:[]}],
    events:[{id:"task1",type:"task",title:"Оглед",from:"10:00",to:"11:00",date:"2026-12-29",_updated:"old",broker:"Брокер 2"}],
    brokers:[{id:"b1",name:"Брокер 1",user_id:"u1",seeAllEvents:true},{id:"b2",name:"Брокер 2",user_id:"u2"}],
    companies:[{id:"co",name:"Тест",cat:"bank",emps:[{name:"Един"},{name:"Двама"}],_updated:"old"}]
  };
  window.writes=[];
  window.ND.mailFull=async id=>{
    if(window.noBody||id==="missing")return null;
    return {id,subject:"Тест",folder:"in",read:false,text:"Пълно писмо",from:"test@example.invalid",to:[],_updated:"old"};
  };
  window.fail=true;
  const db={
    auth:{onAuthStateChange(){},getSession:async()=>({data:{session:null}})},
    from(table){
      const op={table,filters:{}};
      const q={
        update(row){op.action="update";op.row=row;return this},
        upsert(row){op.action="insert";op.row=row;return this},
        delete(){op.action="delete";return this},
        select(){return this},eq(k,v){op.filters[k]=v;return this},order(){return this},
        limit:async()=>({data:[]}),
        async single(){
          writes.push(op);
          if(window.hold)await new Promise(r=>window.release=r);
          if(window.fail)return {data:null,error:{code:"PGRST116"}};
          const id=op.filters.id||op.row.id;
          return {data:{id,updated_at:"v"+writes.length}};
        }
      };
      return q;
    }
  };
  window.supabase={createClient:()=>db};
  Object.assign(window.ND,{user:{id:"u1"},busy(){},ready:async()=>{},load:async k=>structuredClone(rows[k]||[]),pref:async(k,v)=>v,token:async()=>null});
}
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});
  try{
    const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:"block"});
    const errors=[];
    page.on("pageerror",e=>{errors.push(e.message);console.error(e.message)});
    page.setDefaultTimeout(20000);
    await page.route("**/*",route=>{
      const u=new URL(route.request().url()),f=path.resolve(root,"."+u.pathname);
      if(u.origin!==host||!f.startsWith(root+"/mobile/"))return route.abort();
      if(f.endsWith("/crm-data.js"))return route.fulfill({contentType:"application/javascript",body:fs.readFileSync(f,"utf8")+"\n;("+fakeDatabase.toString()+")();"});
      if(/\/(?:crm-(?:push|me|video|realchat|inquiries|chatheads|dictate|collect|assistant|publish|scan)|ted-ui|ash)\.js$/.test(f))
        return route.fulfill({contentType:"application/javascript",body:""});
      return fs.existsSync(f)&&fs.statSync(f).isFile()?route.fulfill({path:f}):route.fulfill({status:404});
    });
    const load=name=>page.goto(host+"/mobile/crm/crm-"+name);
    const click=sel=>page.locator(sel).first().evaluate(b=>b.click());
    const fail=flag=>page.evaluate(v=>window.fail=v,flag);
    const writes=()=>page.evaluate(()=>window.writes);
    const error=key=>page.locator("#"+key+"-err").filter({hasText:"недостъпен"}).waitFor({state:"attached"});
    await load("kompanii.html#id=co");
    await click("[data-emp]");
    assert.equal(await page.inputValue("#f-name"),"Един");
    await page.locator("#f-name").evaluate(e=>e.value="Редакция");
    await click("#f-save");await error("f");
    assert.equal(await page.inputValue("#f-name"),"Редакция");
    assert.match(await page.textContent("[data-emp]"),/Един/);
    await fail(false);await click("#f-save");
    await page.locator("[data-emp]").filter({hasText:"Редакция"}).waitFor({state:"attached"});
    const w=await writes(), data=w[1].row.data;
    assert.deepEqual(w[1].filters,{id:"co",updated_at:"old"});
    assert.equal(data.emps.length,2);
    assert.ok(data.emps.every(e=>e.id));assert.notEqual(data.emps[0].id,data.emps[1].id);
    assert.equal(data.emps[0].id,w[0].row.data.emps[0].id);
    assert.ok(!("id" in data)&&!("_updated" in data));
    await click("#f-del");await click("#f-close");await click("[data-emp]");
    await click("#f-del");assert.equal((await writes()).length,2);
    await fail(true);await click("#f-del");await error("f");
    assert.equal(await page.locator("[data-emp]").count(),2);
    assert.equal((await writes())[2].filters.updated_at,"v2");
    await load("kalendar.html#id=task1");
    await page.waitForSelector("#ewin.show");
    assert.equal(await page.inputValue("#ev-desc"),"");
    await click("#ev-del");await click("#ev-del");await error("ev");
    assert.equal((await writes())[0].action,"delete");
    assert.equal((await writes())[0].filters.updated_at,"old");
    await click("#ev-close");
    await page.waitForSelector("#ewin",{state:"hidden"});
    await page.evaluate(()=>location.hash="new");
    await page.waitForSelector("#ewin.show");
    await click('#ev-tlist [data-t="task"]');
    await page.locator("#ev-name").evaluate(e=>e.value="Тест");
    await click("#ev-save");await error("ev");
    assert.equal(await page.inputValue("#ev-name"),"Тест");
    await page.evaluate(()=>{window.fail=false;window.hold=true});
    await click("#ev-save");
    await page.waitForFunction(()=>!!window.release);
    await page.evaluate(()=>{document.querySelector("#evcv").requestSubmit();document.querySelector("#ev-close").click()});
    assert.equal((await writes()).length,3);
    assert.ok(await page.isVisible("#ewin"));
    await page.evaluate(()=>window.release());
    await page.waitForSelector("#ewin",{state:"hidden"});
    const saved=await writes();
    assert.equal(saved[1].row.id,saved[2].row.id);
    await load("poshta.html#missing");
    await page.waitForSelector("[data-retry]",{state:"attached"});
    assert.equal((await writes()).length,0);
    await page.evaluate(()=>location.hash="id=mail1");
    await page.waitForFunction(()=>window.writes.length===1);
    assert.match(await page.textContent("#odet"),/Пълно писмо/);
    assert.equal((await writes())[0].row.data.text,"Пълно писмо");
    await click("#odet [data-del]");await click("#odet [data-del]");
    await page.waitForFunction(()=>window.writes.length===2&&!document.querySelector("#odet [data-del]").disabled);
    assert.match(await page.textContent("#odet"),/Пълно писмо/);
    await fail(false);await click("#odet [data-del]");await click("#odet [data-del]");
    await page.waitForFunction(()=>window.writes.length===3&&!document.querySelector("#odet [data-del]"));
    assert.equal((await writes())[2].row.data.folder,"trash");
    assert.deepEqual(errors,[]);
    console.log("PASS CRM calendar links, failed writes, retry, duplicate submission, delete confirmation nested employee IDs and mail recovery");
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
