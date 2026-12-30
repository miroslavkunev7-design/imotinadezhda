"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {normalized,render,scalar}=require("./_chat-render");
const {generate,intent}=require("./_chat-export");
const specs={
 pdf:"PDF (.pdf), една страница",
 docx:"Word (.docx), една страница",
 xlsx:"Excel (.xlsx) с колони Имот, Град, Площ, Цена, Оглед, Комисиона. В F2 използвай формула за 3% от цената в D2",
 pptx:"PowerPoint (.pptx) с точно два слайда. Слайд 1 за имота и площта, слайд 2 за цената и огледа",
 csv:"CSV (.csv) с колони Имот, Град, Площ, Цена, Оглед, Комисиона. В Комисиона изчисли 3% от цената",
 txt:"обикновен текст (.txt) в UTF-8",
 md:"Markdown (.md) с едно заглавие и списък"
};
function requests(ext){
 return [
  "Създай и ми върни файл "+specs[ext]+". Използвай само тези примерни данни на български. Имот A17, град Шумен, площ 72 м², цена 125000 евро, оглед 14.01.2027. Без други факти.",
  "Коригирай предишния файл. Смени цената на 132000 евро и огледа на 18.01.2027."+(ext==="xlsx"?" Запази формулата.":ext==="csv"?" Преизчисли комисионата.":"")+" Запази всички други данни и оформлението. Върни нов файл в същия формат ."+ext+"."
 ];
}
const storage=require("./_chat-export-store");
const file=require("./_filelink");
const source={title:"Оглед",sections:[{title:"",lines:["Имот Б24","Пловдив"]}]};
const table={title:"Справка",rows:[["Цена","Комисиона"],[13000,"=A2*5%"]]};
test("routes only explicit document commands",()=>{
  assert.equal(intent("Преведи ми документа на Рамадан и го върни в PDF"),null);
  assert.equal(intent("Как да направя Excel справка?"),null);
  assert.equal(intent("Дай ми документите на клиента в Word."),null);
  assert.equal(intent("Направи pdf и docx"),null);
  for(const ext of storage.formats)assert.equal(intent(requests(ext)[0]).ext,ext);
});
test("formula results, CSV encoding and injection protection",async()=>{
  assert.equal(scalar(table.rows,"=A2*5%").result,650);
  assert.throws(()=>scalar(table.rows,"=WEBSERVICE(A2)"));
  const doc=normalized({title:"План",rows:[...table.rows,["-cmd","@name"]]},"csv");
  assert.match((await render(doc,"csv")).toString(),/13000,650\r\n"'-cmd","'@name"/);
});
test("writes all file types, reads back signed link and enforces owner, tenant, type and prior version",async t=>{
  const before=process.env.SUPABASE_SERVICE_ROLE_KEY;
  process.env.SUPABASE_SERVICE_ROLE_KEY=require("crypto").randomUUID();
  const objects=new Map();
  t.after(()=>{if(before===undefined)delete process.env.SUPABASE_SERVICE_ROLE_KEY;else process.env.SUPABASE_SERVICE_ROLE_KEY=before;});
  t.mock.method(global,"fetch",async(url,opts)=>{
    assert.match(url,/\/nd-files\/chat-exports-v1\/exp[a-f0-9]{36}\.bin$/);
    if(opts.body){objects.set(url,opts.body);return new Response("{}");}
    return new Response(objects.get(url));
  });
  const owner="owner1",tenant="tenant1";
  for(const ext of storage.formats){
    const src=["xlsx","csv"].includes(ext)?table:source;
    const complete=async()=>({text:JSON.stringify(src)});
    const previous=await generate({text:"Създай документ ."+ext,owner,tenant},complete);
    const ref=storage.reference(previous);
    assert.equal(ref.ext,ext);
    const obj=await storage.prior(ref,owner,tenant);
    assert.equal(obj.revision,1);
    await assert.rejects(storage.prior(ref,"other",tenant));
    await assert.rejects(storage.prior(ref,owner,"other"));
    await assert.rejects(generate({text:requests(ext)[1],owner,tenant,previous},complete),/unchanged/);
    const read=async(url)=>{
      let body;
      const res={setHeader(){},end(v){body=v;}};
      await file({url},res);
      return {code:res.statusCode,body};
    };
    const link=previous.match(/\((https:.*?)\)/)[1];
    const r=await read(link);
    assert.equal(r.code,200);
    assert.equal(r.body.toString("base64"),obj.data);
    assert.equal((await read(link.replace("."+ext+"?",".json?"))).code,404);
    assert.equal((await read(link+"x")).code,404);
    const changed=JSON.stringify(src).replace("13000","15000").replace("Пловдив","Варна");
    const updated=await generate({text:requests(ext)[1],owner,tenant,previous},async()=>({text:changed}));
    const second=await storage.prior(storage.reference(updated),owner,tenant);
    assert.equal(second.revision,2);
    assert.notEqual(second.data,obj.data);
    assert.deepEqual((await read(link)).body,r.body);
  }
});
test("uses requested column order and recalculates both stored and displayed percentages",async()=>{
  const {compose}=require("./_chat-export");
  for(const ext of ["csv","xlsx"]){
    const source=await compose("Създай "+ext+" с колони Артикул, Цена, Отстъпка. "+(ext==="xlsx"?"В C2 използвай формула за 7% от цената в B2":"В Отстъпка изчисли 7% от цената."),ext,null,
      async()=>({text:JSON.stringify({title:"Оферта",rows:[["Цена",1000],["Артикул","B3"],["Отстъпка",70]]})}));
    assert.deepEqual(source.rows,[["Артикул","Цена","Отстъпка"],["B3",1000,"=B2*7%"]]);
    const edit=await compose("Смени цената на 2000, преизчисли отстъпката.",ext,{ext,source},async()=>({text:JSON.stringify({title:"Оферта",rows:[source.rows[0],["B3",2000,70]]})}));
    assert.equal(scalar(edit.rows,edit.rows[1][2]).result,140);
  }
});
test("incomplete presentations fail before a file is published",async()=>{
  const {compose}=require("./_chat-export");
  await assert.rejects(compose("Направи .pptx с три слайда","pptx",null,async()=>({text:JSON.stringify(source)})),/structure/);
});
test("structured instructions work with other fields, rates, column orders and slide topics",async()=>{
  const {compose}=require("./_chat-export");
  const noModel=()=>assert.fail("Exact inputs should not require model inference");
  const first=await compose("Направи Excel с колони Град, Сума, Имот, Отстъпка. В D2 използвай формула за 2.5% от сумата в B2. Имот K44, град Велико Търново, сума 225000 евро.","xlsx",null,noModel);
  const updated=await compose("Промени сумата на 210000 евро.","xlsx",{ext:"xlsx",source:first},noModel);
  assert.deepEqual(updated.rows[1],["Велико Търново",210000,"K44","=B2*2.5%"]);
  assert.equal(scalar(updated.rows,updated.rows[1][3]).result,5250);
  const slides=await compose("Върни PowerPoint с три слайда. Слайд 1 за града, слайд 2 за площта, слайд 3 за наема. Град Сливен, площ 40 м², наем 420 евро.","pptx",null,noModel);
  assert.equal(slides.sections.length,3);
  assert.match(slides.sections[2].lines[0],/420 евро/);
});
test("file corrections retain existing layout, fields and calculated values",async()=>{
  const {compose}=require("./_chat-export");
  for(const ext of storage.formats){
    const noModel=()=>assert.fail("Exact corrections must retain original data");
    const [create,update]=requests(ext);
    const src=await compose(create,ext,null,async()=>({text:JSON.stringify({title:"Оглед",sections:[{title:"",lines:["Имот A17","Шумен","Площ 72 м²","Цена 125000 евро","Оглед 14.01.2027"]}]})}));
    const revised=await compose(update,ext,{ext,source:src},noModel);
    assert.deepEqual(revised,JSON.parse(JSON.stringify(src).replace("125000","132000").replace("14.01.2027","18.01.2027")));
    if(ext==="csv"||ext==="xlsx"){
      assert.equal(scalar(src.rows,src.rows[1][5]).result,3750);
      assert.equal(scalar(revised.rows,revised.rows[1][5]).result,3960);
    }
  }
});
