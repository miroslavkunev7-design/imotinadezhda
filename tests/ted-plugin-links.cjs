"use strict";
const assert = require("node:assert/strict");
const test = require("node:test");
const drive = require("../packages/connectors/drive.js");
const rt = require("../packages/connectors/runtime.js");
const ctx = {isOwner:()=>true,token:async()=>"session"};
const id = "11111111222243338444555555555555";
const run = async text => (await import("../mobile/ted-plugin-commands.mjs")).runPlugin(text,ctx);

test("Drive folder, shared drives and pagination indication", async t=>{
  const seen=[];
  t.mock.method(rt,"authed", async (_,provider,address)=>{
    const url=new URL(address);
    assert.equal(provider,"drive");
    assert.equal(url.origin,"https://www.googleapis.com");
    assert.equal(url.searchParams.get("supportsAllDrives"),"true");
    seen.push(url);
    if(url.pathname.endsWith("/abc"))return {ok:true,json:{name:"Имоти",mimeType:"application/vnd.google-apps.folder"}};
    assert.equal(url.pathname,"/drive/v3/files");
    assert.equal(url.searchParams.get("includeItemsFromAllDrives"),"true");
    assert.equal(url.searchParams.get("q"),"'abc' in parents and trashed = false");
    return {ok:true,json:{files:[{id:"x",name:"Тест"}],nextPageToken:"do-not-forward"}};
  });
  const result=await drive.read({},{id:"abc"});
  assert.equal(result.folder.name,"Имоти");
  assert.equal(result.files[0].name,"Тест");
  assert.equal(result.hasMore,true);
  assert(!JSON.stringify(result).includes("do-not-forward"));
  for (const id of ["..","' or trashed = true","a&b","a/b"])assert.equal((await drive.read({},{id})).ok,false);
  assert.equal(seen.length,2);
});

test("Drive, Docs, Sheets, Slides and Notion URLs become read-only ID requests",async t=>{
  const calls=[];
  t.mock.method(global,"fetch",async (address,init)=>{
    assert.equal(address,"/api/tools?action=connector_exec");
    const call=JSON.parse(init.body);
    calls.push(call);
    if(call.provider==="notion")return Response.json({ok:true,database:{id},title:"Оферти",content:"Шумен"});
    return Response.json({ok:true,folder:{id:"a_B-1",name:"Клиенти"},files:[
      {id:"inner",name:"Огледи",mimeType:"application/vnd.google-apps.folder"},
      {id:"doc",name:"Документ"}],hasMore:true});
  });
  for (const command of [
    "@Drive https://drive.google.com/drive/u/0/folders/a_B-1?usp=sharing&resourcekey=private",
    "@Drive отвори https://drive.google.com/file/d/a_B-1/view?usp=private",
    "@Google Drive папка https://drive.google.com/open?id=a_B-1",
    "@Drive папка a_B-1","@Docs https://docs.google.com/document/d/a_B-1/edit",
    "@Sheets https://docs.google.com/spreadsheets/d/a_B-1/edit#gid=6",
    "@Slides https://docs.google.com/presentation/d/a_B-1/view"
  ]){
    const out=await run(command);
    assert.deepEqual(calls.at(-1),{provider:"drive",op:"read",args:{id:"a_B-1"}});
    assert.match(out.reply,/Папка · Клиенти/);
    assert.match(out.reply,/@Drive папка inner/);
    assert.match(out.reply,/@Drive прочети doc/);
    assert.match(out.reply,/20 резултата/);
    if(command.includes("https"))assert.doesNotMatch(out.prompt,/https|private|a_B-1/);
  }
  for(const path of ["https://app.notion.com/p/"+id+"?pvs=204","https://www.notion.so/org/Ted-"+id+"?v=private"]){
    const out=await run("@Notion прочети "+path);
    assert.deepEqual(calls.at(-1),{provider:"notion",op:"read",args:{id,content:true}});
    assert.match(out.reply,/Шумен/);
    assert.doesNotMatch(out.prompt,/https|private/);
  }
});

test("Invalid or cross-service links, credentials and writes never reach the API",async t=>{
  const spy=t.mock.method(global,"fetch",async()=>{throw Error("unexpected call")});
  for(const cmd of ["@Notion https://app.notion.com.evil.example/p/"+id,
    "@Notion https://notion.so@evil.test/"+id,"@Drive http://drive.google.com/open?id=test",
    "@Drive https://drive.google.com/open?id=a&id=b","@Drive https://drive.google.com:442/file/d/a/view",
    "@Drive https://user@drive.google.com/open?id=a","@Drive https://drive.google.com/open?id=..",
    "@Drive https://drive.google.com/drive/folders/a/b",
    "@Drive прочети https://docs.google.com/document/d/x/edit?token=private",
    "@Notion https://drive.google.com/open?id=x","@Drive изтрий https://drive.google.com/open?id=x"]){
    assert.doesNotMatch(JSON.stringify(await run(cmd)),/private|evil\.example/);
  }
  assert.equal(spy.mock.callCount(),0);
});

test("Read-only Notion access permits source queries on the fixed origin only",async t=>{
  t.mock.method(rt.TOKENS,"ensureAccess",async()=>({ok:true,read_only:true,access_token:"test"}));
  const spy=t.mock.method(rt.deps,"fetch",async()=>Response.json({results:[]}));
  const send=(url,method="POST")=>rt.authed({},"notion",url,{method});
  const base="https://api.notion.com/v1/";
  for (const path of ["search","data_sources/"+id+"/query","databases/"+id+"/query"])
    assert.equal((await send(base+path)).ok,true);
  for (const url of [base+"pages",base+"data_sources/"+id,"https://example.com/v1/data_sources/"+id+"/query"])
    assert.equal((await send(url)).error,"read_only");
  assert.equal((await send(base+"pages/"+id,"PATCH")).error,"read_only");
  assert.equal(spy.mock.callCount(),3);
});
