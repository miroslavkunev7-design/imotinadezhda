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
  assert.doesNotMatch(JSON.stringify(result),/SECRET|bucket|living\.jpg|original\.pdf|Фамилия|вътрешна информация|Изходен рекламен текст|private\.test|@/i);
  assert.doesNotMatch(result.text,/888111122|678|82111/);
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
  assert.doesNotMatch(a.text,/от собственик|ексклузивно(?!ст)|най-гледаните/i);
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
    {pics:["bucket/p1/original.pdf"]},{title:"Адрес: Тестова 678"},{availability:"Продаден"},
    {docs:[{path:"private/paper.jpg"}],pics:["https://private.test/private/paper.jpg?token=SECRET"]}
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
  assert.deepEqual((await run("audit",null,long.state)).state,long.state);
  assert.match((await run("audit",many,long.state)).text,/променени записи • 0/);
});

test("Confirmed RPC feed requires a unique listing, same public price, ordered gallery and cover",async()=>{
  const pics=["bucket/room.jpg","bucket/view.jpg"];
  const property=row(31,{pics,cover:1});
  const live={id:property.id,price:"95000.00",pics,cover:pics[1],city:"Шумен",hood:"Тракия",deal:"sale"};
  const propose=(feed,state={})=>agenda({job:{kind:"campaign",feed},properties:[property],state});
  const good=await propose([live]);
  assert.equal(good.status,"partial");assert.deepEqual(good.refs,[31]);
  assert.ok(!("refs" in good.state));noPrivate(good);
  assert.match(good.text,/Прочетени публични записи на сайта • 1/);
  assert.match(good.text,/Съвпадащи цени • 1 • Съвпадащи галерии и корици • 1/);
  assert.equal((await propose([live],good.state)).status,"blocked");
  for(const feed of [null,[],[live,live],...[{id:"p99"},{num:37},{price:96000},{price:null},{pics:[]},{cover:pics[0]},
    {pics:[pics[1],pics[0]]},{pics:["bucket/ROOM.jpg",pics[1]]},{descr:"Телефон 0888 111 122"}].map(o=>[{...live,...o}])]){
    const outcome=await propose(feed);
    noPrivate(outcome);assert.equal(outcome.status,"blocked");assert.deepEqual(outcome.refs,[]);
    assert.equal(outcome.state.prepared.length,0);
  }
});
test("Audit includes unmatched site records and website-only changes without exposing URLs",async()=>{
  const source=row(61), item={id:source.id,price:94000,pics:["bucket/passport.jpg"],descr:"0888111122"};
  const audit=(feed,state)=>agenda({job:{kind:"audit",feed},properties:[source],state});
  const first=await audit([item,{id:"n1",pics:["doc.pdf"]}]);
  assert.ok(!("refs" in first));noPrivate(first);
  assert.match(first.text,/И#61 · Сайт/);assert.match(first.text,/различна публична цена/);
  assert.match(first.text,/различна галерия/);assert.match(first.text,/телефон на собственик/);
  assert.match(first.text,/няма съответствие/);
  assert.doesNotMatch(first.text,/https?:|passport\.jpg|doc\.pdf/);
  const change=await audit([{...item,descr:"Споменаване на нотариален акт"}],first.state);
  assert.match(change.text,/текст · споменаване на документ/);
  assert.doesNotMatch(change.text,/текст · възможен документ/);
  assert.match((await audit(null)).text,/не са достъпни/);
});
test("Office lines, UUIDs and upload timestamps are not owner phones. Real filename phones remain flagged",async()=>{
  const official=["0898 977 370","0884 872 266","0899 620 262"];
  for(const ownerPhone of official){
    const p=row(41,{ownerPhone,desc:official.join(" / ")+" · +359 898 977 370",
      pics:["s/e5abc219-0888-1111-2222-083412632990/1752111223344-room.jpg",
        "p/abc-2026-02-05-12-02-12.jpg","gallery/0999123456/room.jpg","file_0898_977_370.jpeg"]});
    assert.doesNotMatch((await run("audit",[p])).text,/телефон|Сигнали за преглед/);
  }
  for(const path of ["pics/0888111122.jpg","files/+359-888-111-122.png","img_0888_111_122.jpeg"]){
    const x=await run("audit",[row(41,{pics:[path]})]);
    noPrivate(x);assert.match(x.text,/снимка · възможен телефон на собственик/);
  }
});

test("Scan eligible photos before picking two drafts, retaining unused candidates for the next run",async()=>{
  const properties=[row(1),row(2),row(3),row(4),row(5,{status:"Чернова"})];
  const feed=properties.slice(0,4).map(({id,data})=>({id,num:data.num,price:data.price,pics:data.pics}));
  const calls=[];
  const measure=async ids=>{
    calls.push(...ids);
    return ids.map(num=>({num,checked:1,total:1,vertical:num===4||num===3?1:0}));
  };
  const args={job:{kind:"campaign",feed},properties,measure};
  const first=await agenda(args);
  assert.deepEqual(calls.sort(),[1,2,3,4]);
  assert.deepEqual(first.refs.sort(),[3,4]);
  assert.match(first.text,/4 от 4 снимки/);
  assert.match(first.text,/Точно 9:16 — 2 снимки/);
  const second=await agenda({...args,state:first.state});
  assert.deepEqual(second.refs.sort(),[1,2]);
  assert.equal(first.status,"partial");
  noPrivate(first);
});
