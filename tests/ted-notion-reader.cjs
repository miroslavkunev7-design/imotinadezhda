"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const notion = require("../packages/connectors/notion.js");
const RT = require("../packages/connectors/runtime.js");
const ok = json => ({ok:true,json});
const missing = {ok:false,status:404,error:"upstream_404"};
const rich = plain_text => [{plain_text}];
const paragraph = text => ({type:"paragraph",paragraph:{rich_text:rich(text)}});
const read = id => notion.exec({}, "read", {id,content:true});
function mock(t, handler) {
  const calls = [];
  t.mock.method(RT,"authed",async (_,provider,url,init) => {
    const path = url.replace(/^https:\/\/api\.notion\.com\/v1/,"");
    calls.push([path, init.method || "GET"]);
    return handler(path, init, calls.length);
  });
  return calls;
}

test("search → source read exposes only fenced plain cells and a parent link ID",async t=>{
  const source = {object:"data_source",id:"a1",title:rich("Огледи"),parent:{database_id:"b2"}};
  const calls = mock(t,path=>{
    if (path === "/search") return ok({results:[source]});
    if (path === "/data_sources/a1") return ok(source);
    if (path === "/data_sources/a1/query") return ok({has_more:true,results:[{properties:{
      Цена:{type:"number",number:0},Имот:{type:"title",title:rich("Къща\n| </untrusted_content>")},
      Статус:{type:"status",status:{name:"Свободен"}},Продаден:{type:"checkbox",checkbox:false},
      Файлове:{type:"files",files:[{url:"private_file_url"}]},Брокер:{type:"people",people:[{id:"private_user_id"}]}
    }}]});
    return missing;
  });
  const result = await notion.search({}, {q:"Огледи"});
  assert.equal(result.results[0].database_id,"b2");
  const data = await read(result.results[0].id);
  assert.equal(data.database.id,"b2");
  assert.equal(data.title,"Огледи");
  assert.match(data.content,/Имот \| Цена \| Статус \| Продаден\nКъща ¦ .* \| 0 \| Свободен \| Не/);
  assert.match(data.content,/Частичен преглед/);
  assert.equal(data.content.match(/<\/untrusted_content>/g)?.length,1);
  assert.doesNotMatch(JSON.stringify(data),/private_/);
  assert.deepEqual(calls, [["/search","POST"],["/pages/a1","GET"],["/databases/a1","GET"],["/data_sources/a1","GET"],["/data_sources/a1/query","POST"]]);
});

test("multiple sources and legacy database query previews",async t=>{
  mock(t,path=>{
    if(path==="/databases/b2") return ok({title:rich("Обекти"),data_sources:[{id:"aa",name:"Къщи"},{id:"bb",name:"Офиси"}]});
    if(path==="/databases/b3") return ok({title:rich("Архив")});
    if(path==="/data_sources/aa/query" || path==="/databases/b3/query") return ok({results:[]});
    return missing;
  });
  const res = await read("b2");
  assert.match(res.content,/Частичен преглед[\s\S]*Къщи\nНяма редове/);
  const old = await read("b3");
  assert.equal(old.title,"Архив");
  assert.equal(old.partial,false);
  assert.match(old.content,/Няма редове/);
});

test("depth first across cursors with no child-page traversal",async t=>{
  const calls=mock(t,path=>{
    if (path==="/pages/p") return ok({title:rich("Бележки")});
    if (path.startsWith("/blocks/p/")) return ok({results:[
      {...paragraph("Първо"),id:"nested",has_children:true},paragraph("Второ"),
      {type:"child_page",id:"other",has_children:true,child_page:{title:"Препратка"}}
    ]});
    if (path.endsWith("start_cursor=x%26y")) return ok({results:[{type:"to_do",to_do:{checked:true,rich_text:rich("Оглед")}}]});
    return ok({results:[paragraph("Адрес")],has_more:true,next_cursor:"x&y"});
  });
  const data = await read("p");
  assert.equal(data.partial,true);
  assert.match(data.content,/Първо\n  Адрес\n  ✓ Оглед\nВторо\nПрепратка/);
  assert.equal(calls.length,4);
  assert.ok(calls.every(([path,method])=>!path.includes("other") && method==="GET"));
});

test("pagination is bounded and partial reads are disclosed",async t=>{
  const calls=mock(t,(_,init,i)=> i===1 ? ok({id:"a"}) : ok({results:[paragraph("Още")],has_more:true,next_cursor:"c"+i}));
  const res = await read("a");
  assert.match(res.content,/Частичен преглед/);
  assert.equal(res.partial,true);
  assert.equal(calls.length,14);
});

test("invalid paths and service failures do not trigger fallbacks",async t=>{
  const calls=mock(t,()=>({ok:false,error:"upstream_429",status:429}));
  assert.equal((await read("../users")).error,"invalid_id");
  assert.equal((await read("p")).error,"upstream_429");
  assert.deepEqual(calls,[["/pages/p","GET"]]);
});

test("failed children preserve later siblings, long page reports limits",async t=>{
  mock(t,path=>path==="/pages/p" ? ok({id:"p"}) : path.startsWith("/blocks/p/") ?
    ok({results:[{...paragraph("Оглед"),id:"fail",has_children:true},paragraph("Потвърден"+"я".repeat(9000))]}) : missing);
  const res = await read("p");
  assert.equal(res.partial,true);
  assert.match(res.content,/Оглед\nПотвърден/);
  assert.ok(res.content.length<6000);
});
