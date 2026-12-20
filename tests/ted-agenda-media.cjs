// Run offline with node tests/ted-agenda-media.cjs. All records are invented.
"use strict";
const assert=require("node:assert/strict");
const test=require("node:test");
const agenda=require("../api/_agenda-media.js");
const run=(kind,properties,state={})=>agenda({job:{kind},properties,state});
function row(n=1,patch={}){
  return {id:"p"+n,data:{
    num:n,code:"P-"+(1000+n),title:"Изходен рекламен текст",type:"Апартамент",city:"Шумен",hood:"Тракия",
    status:"Публикуван",deal:"sale",price:95000,area:68,ownerPrice:82111,
    client:"Име Фамилия",ownerPhone:"0888111122",address:"Тестова 678",privDesc:"Само вътрешна информация",
    pics:[{path:"bucket/p"+n+"/living.jpg?token=SECRET",width:1080,height:1920}],
    docs:[{path:"bucket/p"+n+"/original.pdf"}],...patch
  }};
}
function noPrivate(result){
  assert.doesNotMatch(JSON.stringify(result),/SECRET|bucket|living\.jpg|original\.pdf|Фамилия|888111122|678|82111|вътрешна информация|Изходен рекламен текст|private\.test|@/i);
  assert.ok(result.text.length<18000);
  assert.ok(Buffer.byteLength(JSON.stringify(result.state))<64000);
}
test("No external IO. Distinct Bulgarian drafts, official price, safe city and route",async t=>{
  const fetch=t.mock.method(globalThis,"fetch",()=>{throw Error("Unexpected network access")});
  const rows=[row(),row(2,{city:"Варна",hood:"Бриз",deal:"rent",price:650}),row(3,{pics:[]})];
  const saved=structuredClone(rows);
  const a=await run("campaign",rows);
  assert.equal(a.status,"partial");assert.equal(a.notify,true);
  noPrivate(a);
  for(const label of ["Facebook","Instagram","Instagram Story","TikTok"])assert.equal(a.text.split("\n"+label+"\n").length-1,2);
  assert.equal((a.text.match(/#ИмотиНадежда/g)||[]).length,6);
  assert.match(a.text,/95 000 €/);assert.match(a.text,/650 € на месец/);
  assert.match(a.text,/https:\/\/imotinadezhda\.bg\/mobile\/ilj\.html#\/property\/p2\/varna/);
  assert.match(a.text,/Няма създадени видеа/);assert.match(a.text,/Без музика/);
  assert.doesNotMatch(a.text,/от собственик|ексклузивно|най-гледаните/i);
  assert.deepEqual(rows,saved);
  assert.deepEqual(await run("campaign",rows.slice().reverse()),a);
  const b=await run("campaign",rows,a.state);
  assert.match(b.text,/property\/p3\/shumen/);
  assert.doesNotMatch(b.text,/property\/p[12]\//);
  const c=await run("campaign",rows,b.state);
  assert.equal(c.status,"blocked");assert.doesNotMatch(c.text,/https:/);
  await run("audit",rows);
  assert.equal(fetch.mock.callCount(),0);
});
test("Reject drafts, inactive, already-used, inconsistent and unsafe marketing material",async()=>{
  const rejected=[
    {status:"Активен"},{status:"Чернова"},{status:"Архивиран"},{stage:"Капариран"},
    {stage:"Депозиран"},{stage:"Продаден"},{active:false},{archived:true},
    {price:0},{price:"8e5"},{price:Infinity},{currency:"USD"},{deal:"n/a"},
    {city:"Шумен, ул. Тестова"},{place:"Макак"},{hood:"Тракия, бл. 6"},{type:"Апартамент <a>"},
    {fb:{post_id:"past",hidden:true}},{portals:{instagram:{link:"https://private.test"}}},
    {desc:"Телефон +359 888 111 122"},{pics:["улица/фасада.jpg"]},
    {pics:["bucket/p1/original.pdf"]},{title:"Адрес: Тестова 678"}
  ].map(p=>row(1,p));
  for(const id of ["../private","0899111222","?token=SECRET","https://private.test","a/b","a\nb"])rejected.push({...row(),id});
  const a=await run("campaign",rejected);
  noPrivate(a);
  assert.equal(a.status,"blocked");assert.doesNotMatch(a.text,/https:/);
});
test("A changed property, reassigned code or copied gallery is not a new campaign",async()=>{
  const first=await run("campaign",[row()]);
  for(const again of [row(1,{price:99000}),row(2,{code:"P-1001"}),row(3,{pics:["bucket/p1/living.jpg?token=NEW"]})]){
    const next=await run("campaign",[again],first.state);
    assert.equal(next.status,"blocked");
  }
  const gone=await run("campaign",undefined,first.state);
  assert.deepEqual(gone.state,first.state);
  assert.equal((await run("campaign",[row()],{prepared:["SECRET"]})).status,"blocked");
});
test("Audit reports only flags and CRM references, including social preview metadata",async()=>{
  const item=row(7,{
    title:"Тестова 678",desc:"Име Фамилия, телефон 0888 111 122, e-mail demo@private.test",
    pics:[{path:"https://private.test/bucket/p7/original.pdf?token=SECRET"}],
    videos:[{path:"clip.mp4",thumbnail:"/вход.jpg"}],
    fb:{post_id:"x",caption:"Бул. Друг 9"},portals:{
      instagram:{linkPreview:{image:"/passport.png"}},tiktok:{scheduled_at:"2026-12-20",video:"/dvor.mp4"}}
  });
  const a=await run("audit",[item,row(8,{status:"Чернова",desc:"нотариален акт"})]);
  assert.equal(a.status,"partial");assert.ok(a.notify);noPrivate(a);
  assert.doesNotMatch(JSON.stringify(a),/https?:|\.mp4|\.png|И#8|Бул\. Друг/i);
  for(const s of ["Сайт","Facebook","Instagram","TikTok","документ","външен кадър","телефон","точен адрес","лични данни"])
    assert.ok(a.text.includes(s),s);
  const b=await run("audit",[item],a.state);
  assert.doesNotMatch(b.text,/И#7/);
  item.data.portals.instagram.linkPreview.image="/документ.png";
  const c=await run("audit",[item],b.state);
  assert.match(c.text,/И#7 · Instagram/);assert.doesNotMatch(c.text,/И#7 · Сайт/);
});
test("Do not treat private documents, office contacts or private notes as public findings",async()=>{
  const item=row(5,{desc:"0898 977 370, 0884 872 266 и 0899 620 262.",privDesc:"Нотариален акт, собственик 0888111122"});
  const a=await run("audit",[item]);
  noPrivate(a);assert.doesNotMatch(a.text,/Сигнали за преглед/);
  item.data.pics[0].path="bucket/p5/living.jpg?token=ROTATED";
  const b=await run("audit",[item],a.state);
  assert.deepEqual(a.state,b.state);
  item.data.pics=[{path:"room.jpg",alt:"Гледка през прозорец"}];
  const c=await run("audit",[item],b.state);
  assert.match(c.text,/външен кадър/);
  item.data.exclusive="true";
  assert.match((await run("audit",[item])).text,/външен кадър/);
  item.data.exclusive=true;
  assert.doesNotMatch((await run("audit",[item])).text,/външен кадър/);
});
test("Unavailable data and truncated findings cannot be reported as a successful review",async()=>{
  for(const input of [null,undefined,[],[{},null]]){
    const a=await run("audit",input);
    assert.equal(a.status,"blocked");noPrivate(a);
  }
  const bad=Array.from({length:400},(_,i)=>row(i+1,{desc:"Нотариален акт с адрес: Тестова 678"}));
  const result=await run("audit",bad);
  assert.ok(result.text.length<18000);assert.match(result.text,/над лимита/);
  const next=await run("audit",bad,result.state);
  assert.match(next.text,/Сигнали за преглед/);
  assert.doesNotMatch(next.text,/И#1 ·/);
  const many=Array.from({length:2600},(_,i)=>row(i+1));
  const long=await run("audit",many);
  assert.ok(Buffer.byteLength(JSON.stringify(long.state))<64000);
  assert.match((await run("audit",many,long.state)).text,/променени записи • 0/);
});
