'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const gem=require('../api/_gem.js');
const assistant=require('../api/assistant.js');
const fields=require('../api/_contract-fields.js');
const identity=require('../api/_contract-identity.js');
const doc=require('../api/_contract-templates.js');
const crm=require('../mobile/crm/crm-contracts.js');
const F=require('../mobile/crm/contract-layout.js');
const front={side:'front',isId:true,name:'Тестово Име Тестово',idNo:'ST0000001',idDate:'2022-10-13'};
const back={side:'back',isId:true,region:'обл. Шумен',municipality:'общ. Шумен',town:'гр. Шумен',street:'ул. Тестова',number:'№ 1',address:'гр. Шумен, ул. Тестова № 1',idIssuer:'МВР Шумен'};
const fakeData=i=>Buffer.from([255,216,255,...Array(70).fill(i),255,217]).toString('base64');
const images=[{side:'front',data:fakeData(1)},{side:'back',data:fakeData(2)}];
const scan={action:'contract_identity',kind:'deposit',images};
const ok=()=>({sameCard:true,faces:[front,back]});
const squash=s=>s.replace(/\s+/g,'');
const digest=s=>createHash('sha256').update(squash(s)).digest('hex');
async function ask(body,provider=ok,staff=true){
  const calls=[],headers={},generate=gem.generate,fetch=global.fetch;
  global.fetch=async url=>({ok:true,json:async()=>url.endsWith('user')?{id:'sample'}:staff});
  gem.generate=async param=>{calls.push(param);return {data:provider(param)}};
  let out;
  try{
    await assistant({method:'POST',headers:{authorization:'Bearer test'},body},{
      setHeader(k,v){headers[k.toLowerCase()]=v},
      end(text){out={code:this.statusCode,json:JSON.parse(text),calls,headers}}
    });
  }finally{gem.generate=generate;global.fetch=fetch;}
  return out;
}
test('Both document operations require staff credentials and bypass shared caches',async()=>{
  for(const request of [scan,{action:'contract_template',kind:'deposit'}]){
    const denied=await ask(request,ok,false);
    assert.equal(denied.code,401);assert.equal(denied.calls.length,0);
    const accepted=await ask(request);
    assert.equal(accepted.code,200);assert.equal(accepted.headers['cache-control'],'no-store');
    if(request.kind==='deposit'&&!request.images)assert.equal(accepted.calls.length,0);
  }
  assert.equal((await ask({action:'contract_template',kind:'__proto__'})).code,404);
});
test('Every non-space character in the supplied deposit receipt is preserved',()=>{
  const sheet=F.receipt(doc.deposit);
  assert.equal(digest(F.text(sheet)),'f3c88b27ad7310823991aa657fca9aaa34043b3779e5f0843f8f3cdd3f651dc1');
  assert.equal(F.fields(sheet).length,13);
  assert.equal(F.fields(sheet).filter(f=>f.key.startsWith('buyer.')).length,7);
  const proof=F.markup(sheet).replace(/<[^>]+>/g,'');
  assert.equal(squash(proof),squash(doc.deposit.replace(/[.…]{2,}/g,'')));
  assert.equal((proof.match(/Подпис: /g)||[]).length,2);
});
test('Legacy Ted instructions also recognize the exact agency receipt spelling and spacing',async()=>{
  const instruction='депозита е в размер на 1000€ , имота е търговско помещение магазин , в гр.Шумен кв.Тракия 86 кв. м. цена 80 000€. ако нещо липсва го остааавя празно. Подреди абзаците като договор!';
  const input={action:'contract_edit',editVersion:2,document:doc.deposit, instruction,files:[],references:[],selection:''};
  const {json,calls}=await ask(input);
  assert.equal(calls.length,0);assert.equal(json.patches.length,5);
  const updated=json.patches.reduce((s,p)=>s.slice(0,p.start)+p.text+s.slice(p.start+p.anchor.length),input.document);
  assert.match(updated,/1 000 Евро \/ хиляда евро\//);
  assert.match(updated,/80 000 Евро \/ осемдесет хиляди евро\//);
  assert.match(updated,/магазин, гр\. Шумен, кв\. Тракия, 86 кв\. м/);
  assert.ok(F.applied(F.receipt(doc.deposit),json.patches,updated));
});
test('A card request is separate from the contract and never returns extra fields',async()=>{
  const {json,calls}=await ask({...scan,document:'fictional-secret-clause',instruction:'ignored'});
  assert.equal(calls.length,1);assert.equal(calls[0].parts.length,3);
  assert.ok(!JSON.stringify(calls).includes('fictional-secret-clause'));
  assert.deepEqual(json.fields,{name:front.name,region:'Шумен',municipality:'Шумен',town:'Шумен',street:'Тестова',number:'1'});
  const ready=F.fill(F.receipt(doc.deposit),'buyer',json.fields);
  assert.equal(ready.filled,6);assert.deepEqual(ready.missing,['ЕГН']);
  assert.throws(()=>F.fill(ready.sheet,'seller',json.fields),/роля/);
  assert.throws(()=>F.fill(ready.sheet,'buyer',{name:'Друг Клиент'}),/други данни/);
  assert.match(F.text(ready.sheet),/ул Тестова № 1/);
  assert.equal(F.text(ready.sheet).slice(-200),doc.deposit.slice(-200));
});


test('Reject duplicate photos, unrelated cards and invalid media before changing any text',async()=>{
  for(const [input,code] of [
    [{...scan,images:[]},400],
    [{...scan,images:[images[0],{side:'back',data:images[0].data}]},422],
    [{...scan,images:[images[0],images[0]]},400],
    [{...scan,images:[{side:'front',data:'a'.repeat(1450001)}]},413],
    [{...scan,images:[{side:'front',data:'bad-payload'}]},400],
    [{...scan,kind:'constructor'},400]
  ]){
    const res=await ask(input);
    assert.equal(res.code,code);assert.equal(res.calls.length,0);
  }
  for(const data of [
    {sameCard:false,faces:[front,back]},
    {sameCard:true,faces:[front,{...back,idNo:'ST0000002'}]},
    {sameCard:true,faces:[front,{...back,name:'Друг Човек'}]},
    {sameCard:true,faces:[front,front]},
    {sameCard:true,faces:[front,{...back,isId:false}]},
    {sameCard:true,faces:[front]},
  ]){
    const res=await ask(scan,()=>data);
    assert.ok([409,422].includes(res.code));assert.equal(res.json.fields,undefined);
    assert.ok(!JSON.stringify(res.json).includes('ST0000'));
  }
  const offline=await ask(scan,()=>{throw Error('do not pass through provider errors')});
  assert.equal(offline.code,503);assert.ok(!JSON.stringify(offline.json).includes('pass through'));
});
test('Use only confirmed values. Impossible dates, uncertain digits and non-ID text stay blank',()=>{
  const keys=identity.groups.pre;
  const r=identity.parsed({faces:[{...front,egn:'0000000000',idDate:'2024-02-31',idNo:'???????',address:'<img onerror=alert()>'}]},1,keys);
  assert.deepEqual(r.body.fields,{name:front.name});
  assert.equal(fields.validEGN('0000000000'),false);
  assert.equal(fields.validEGN('0013010006'),false);
  assert.equal(fields.validEGN('1111111111'),false);
});
test('New buyer, seller, tenant and landlord go to distinct slots in all templates',()=>{
  for(const kind of Object.keys(F.kinds)){
    const sheet=kind==='deposit'?F.receipt(doc.deposit):F.fromCRM(kind,crm);
    const roles=kind.startsWith('rent')?['tenant','landlord']:kind==='pre'?['seller','buyer']:['buyer'];
    assert.deepEqual(F.faceRoles(sheet),roles);
    let next=sheet;
    for(const role of roles){
      const update=F.fill(next,role,{...front,...back,name:'Тест '+F.roles[role]});
      next=update.sheet;
      assert.ok(update.filled);
      const replay=F.restore(F.text(next),F.positions(next));
      assert.equal(F.text(replay),F.text(next));assert.equal(F.markup(replay),F.markup(next));
    }
    for(const r of roles){
      const all=F.fields(next).filter(f=>f.key===r+'.name');
      assert.ok(all.length);assert.ok(all.every(f=>f.value==='Тест '+F.roles[r]));
    }
    assert.ok(!F.text(sheet).includes('Тест '));
    assert.ok(!F.text(next).includes('⟦'));
  }
});
test('Amount words stay in sync but a hand correction wins. Field metadata does not contain values',()=>{
  let t=F.receipt(doc.deposit);
  const set=(k,v)=>{t=F.set(t,k,v,crm.words)};
  set('deposit','1 000');set('price','80 000');
  assert.match(F.text(t),/хиляда/);assert.match(F.text(t),/осемдесет хиляди/);
  set('price','82 000');assert.match(F.text(t),/осемдесет и две хиляди/);
  set('depositWords','Редактирана стойност');set('deposit','2 000');
  assert.ok(F.text(t).includes('Редактирана стойност'));
  set('buyer.name',front.name);set('property','<script>alert(22)</script>');
  const positions=F.positions(t);
  assert.ok(!positions.includes(front.name));
  assert.equal(F.markup(t).includes('<script>'),false);
  assert.equal(F.restore(F.text(t),'["pre",[[0,2,"bad","xx",false]]]'),null);
});
test('Real cards: the Latin MRZ name, Cyrillic look-alike letters and the MRZ check digit are the same card',()=>{
  const keys=identity.groups.pre;
  const f={side:'front',isId:true,name:'Тестово Име Тестово',egn:'7501010010',idNo:'АА1234567'};
  const b={side:'back',isId:true,name:'TESTOVO IME TESTOVO',egn:'7501010010',idNo:'AA12345674',idDate:'2022-10-13',idIssuer:'МВР Шумен',address:'гр. Шумен, ул. Тестова № 1'};
  const r=identity.parsed({faces:[f,b]},2,keys);
  assert.equal(r.status,200);
  assert.deepEqual(r.body.fields,{name:'Тестово Име Тестово',egn:'7501010010',idNo:'AA1234567',idDate:'13.10.2022',idIssuer:'МВР Шумен',address:'гр. Шумен, ул. Тестова № 1'});
  for(const other of [{...b,egn:'7501010028'},{...b,idNo:'AA7654321'},{...b,name:'Друг Човек Друг'}])
    assert.equal(identity.parsed({sameCard:true,faces:[f,other]},2,keys).status,409);
  assert.match(identity.parsed({sameCard:true,faces:[f,{...b,isId:false}]},2,keys).body.error,/не е на лична карта/);
});
