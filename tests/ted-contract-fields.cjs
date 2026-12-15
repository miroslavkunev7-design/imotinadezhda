/* node --test tests/ted-contract-fields.cjs. No CRM account, files, or model required. */
const test = require('node:test');
const assert = require('node:assert/strict');
const gem = require('../api/_gem.js');
const assistant = require('../api/assistant.js');
const Fields = require('../api/_contract-fields.js');

const dots = '.'.repeat(65);
const receipt = [
  'РАЗПИСКА',
  'Долуподписаният '+dots+', ЕГН '+dots+', с постоянен адрес: обл. '+dots+', общ. '+dots,
  'гр. '+dots+', ул. '+dots+' № '+dots+' като Купувач',
  'С подписа си удостоверявам че:',
  'Платих сумата '+dots+' Евро / '+dots+' евро /',
  'като гаранция за сериозно намерение за закупуване на следния недвижим имот',
  dots,dots,dots,dots,dots+' за сумата от',
  dots+' Евро / '+dots, dots+' евро/',
  'С подписването на настоящия договор КУПУВАЧЪТ декларира, че е готов да сключи договор.',
  'Дължимата комисионна е 3 % от продажната цена.',
  'Подпис: '+dots
].join('\n');
const instruction='депозита е в размер на 1000€ , имота е търговско помещение магазин , в гр.Шумен кв.Тракия 86 кв. м. цена 80 000€. ако нещо липсва го остааавя празно. Подреди абзаците като договор!';
const input={document:receipt, instruction,files:[],references:[],selection:''};
const jpeg={mime:'image/jpeg',data:'/9j/2Q=='};

function apply(doc,change) {
  let text=doc;
  for(const p of [...change.patches].sort((a,b)=>b.start-a.start)) {
    assert.equal(p.op,'replace');
    assert.equal(text.slice(p.start,p.start+p.anchor.length),p.anchor);
    text=text.slice(0,p.start)+p.text+text.slice(p.start+p.anchor.length);
  }
  if(change.formatted)assert.equal(text.replace(/\s/g,''),change.formatted.replace(/\s/g,''));
  return change.formatted||text;
}
async function request(fields,provider,auth=true) {
  const calls=[];
  const oldFetch=global.fetch, oldGenerate=gem.generate;
  global.fetch=async url=>({ok:true,json:async()=>url.endsWith('user')?{id:'demo'}:true});
  gem.generate=async arg=>{calls.push(arg);return {data:provider(arg)}};
  let resp;
  try {
    await assistant({method:'POST',headers:auth?{authorization:'Bearer test'}:{},body:{action:'contract_edit',editVersion:2,...input,...fields}},{
      setHeader(){},end(text){resp={status:this.statusCode,change:JSON.parse(text),calls}}
    });
  } finally {global.fetch=oldFetch;gem.generate=oldGenerate;}
  return resp;
}
test('A receipt with long repeated dotted lines can be filled from instructions alone',async()=>{
  const {status,change,calls}=await request({});
  assert.equal(status,200);
  assert.equal(calls.length,0);
  assert.equal(change.patches.length,5);
  assert.ok(change.patches.reduce((n,p)=>n+p.anchor.length,0)>receipt.length*.4);
  const text=apply(receipt,change);
  assert.match(text,/РАЗПИСКА\n\nДолуподписаният/);
  assert.match(text,/Платих сумата 1 000 Евро \/ хиляда евро/);
  assert.match(text,/търговско помещение магазин, гр\. Шумен, кв\. Тракия, 86 кв\. м за сумата от\n80 000 Евро \/ осемдесет хиляди евро\//);
  assert.ok(text.includes('Дължимата комисионна е 3 % от продажната цена.'));
  assert.ok(text.endsWith('Подпис: '+dots));
});
test('Two attachments: accept the requested name and leave unreadable fields and signatures alone',async()=>{
  const {change,calls}=await request({files:[jpeg,jpeg]},()=>({fills:[
    {id:'F1',value:'Тестово Име'}, {id:'F2',value:'1234'}, {id:'F3',value:'неизвестно'},
    {id:'F8',value:'99'}, {id:'F13',value:'Подпис'}, {id:'F9000',value:'Друг текст'}
  ]}));
  assert.equal(calls.length,1); assert.equal(calls[0].parts.length,3);
  assert.equal(JSON.parse(calls[0].parts[0].text).supplied.F8,'1 000');
  const text=apply(receipt,change);
  assert.ok(text.includes('Долуподписаният Тестово Име, ЕГН '+dots));
  assert.ok(text.includes('Платих сумата 1 000 Евро'));
  assert.ok(text.endsWith('Подпис: '+dots));
  assert.ok(change.retainSources);
});
test('Service failure and older model response: keep known amounts and prompt a review',async()=>{
  for(const provider of [()=>{throw Error('offline')},()=>({patches:[{op:'replace',anchor:dots,text:'no'}]})]){
    const {change,status}=await request({files:[jpeg]},provider);
    assert.equal(status,200);
    assert.match(apply(receipt,change),/80 000/);
    assert.ok(change.retainSources);
    assert.match(change.message,/не успях да потвърдя/i);
  }
});
test('An older editor can handle a server-composed unique anchor',async()=>{
  const {change}=await request({editVersion:1});
  assert.equal(change.patches.length,1); assert.equal(change.patches[0].anchor,receipt);
  assert.match(change.patches[0].text,/1 000 Евро/);
});
test('Contradictory or non-euro amounts do not become euro',async()=>{
  for (const text of ['депозит 3000 лв.', 'депозит 3000€ и депозит 1234€','депозит 3000 лв. и депозит 888€']) {
    const {change}=await request({instruction:'Попълни '+text,files:[jpeg]},()=>({fills:[{id:'F8',value:'9 989'}]}));
    assert.deepEqual(change.patches,[]);
  }
});
test('Only formatting is allowed for a layout request',async()=>{
  const {change,calls}=await request({instruction:'Подреди абзаците като договор.'});
  assert.equal(calls.length,0);
  assert.deepEqual(change.patches,[]);
  const text=apply(receipt,change);
  assert.ok(text.includes('\n\nПлатих сумата'));
  assert.equal(Fields.formatParagraphs(text),text);
});
test('Disputed and ungrounded values, placeholder promises or extra markup are not inserted',async()=>{
  const {change}=await request({document:'Клиент: [Име] Град: {{град}} Дата: ____ Цена: ......',instruction:'Попълни от приложението.',
    references:[{name:'Данни',text:'Ани или Таня, <div>Шумен</div>'}]},()=>({fills:[
      {id:'F1',value:'Ани'},{id:'F1',value:'Таня'},{id:'F2',value:'<div>Шумен</div>'},{id:'F3',value:'12.01.2012'},{id:'F4',value:'...'}]}));
  assert.deepEqual(change.patches,[]);
});
test('Selected duplicate offset must match the source, other repeated anchors still fail closed',async()=>{
  const document='Ааа ббб Ааа ббб',selection='ббб';
  const base={instruction:'Смени думата с „БББ“.',document,selection};
  const provider=()=>({patches:[{op:'replace',anchor:selection,text:'БББ'}],message:'Промяна'});
  const {change}=await request({...base,selectionStart:12},provider);
  assert.equal(apply(document,change),'Ааа ббб Ааа БББ');
  assert.equal((await request({...base,selectionStart:0},provider)).status,422);
});
test('No provider call without authentication or with invalid image data',async()=>{
  const a=await request({},null,false); assert.equal(a.status,401); assert.equal(a.calls.length,0);
  const b=await request({files:[{...jpeg,data:'ZGVtbw=='}]});
  assert.equal(b.status,400); assert.equal(b.calls.length,0);
});
test('Free edits still cannot replace the whole unselected draft',async()=>{
  const {status}=await request({instruction:'Добави точка с номер две.'},()=>({patches:[{op:'replace',anchor:receipt,text:'Липсва'}],message:'Промяна'}));
  assert.equal(status,422);
});
