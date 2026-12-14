'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {deposit}=require('../api/_contract-templates.js');
const F=require('../mobile/crm/contract-layout.js');
const templates=require('../mobile/crm/crm-contracts.js');
const face=(...text)=>({lines:text.map(t=>typeof t==='string'?{text:t,confidence:.90}:t)});
const a=face('Фамилия / Surname','ПРИМЕРОВ','Име / Name','ТЕСТОВ','Презиме / Father','ДЕМОНОВ',
  'ЕГН 0000000000','Документ Мо 5ТО000001','Дата на издаване 31.02.2023');
const b=face({text:'Постоянен адрес / Permanent address',confidence:.63},
  'о6л. ШУМЕН, общ. ШУМЕН','гр. ШУМЕН, ул. ТЕСТОВА Мо 3','Документ Мо 5ТО000001');
test('Dotted leaders are printable text, separate from the editable or saved field values',()=>{
  assert.match(F.printCSS,/\.dc-empty::before[^{]*\{content:"\.{90,}"/);
  assert.match(F.printCSS,/\.dc-property\.dc-empty::before\{content:"\.{1100,}"/);
  assert(!F.printCSS.includes('repeating-linear-gradient'));
  for(const kind of Object.keys(F.kinds)){
    const sheet=kind==='deposit'?F.receipt(deposit):F.fromCRM(kind,templates);
    const html=F.markup(sheet,true);
    assert.equal((html.match(/data-slot=/g)||[]).length,F.fields(sheet).length);
    assert.equal((html.match(/dc-empty/g)||[]).length,F.fields(sheet).length);
    assert(!F.markup(sheet).includes('data-slot='));
  }
  const sheet=F.receipt(deposit);
  assert.strictEqual(F.text(sheet),deposit);
  assert.equal((F.markup(sheet).match(/class="dc-ink"/g)||[]).length,2);
  assert(!F.markup(F.set(sheet,'property','Тестов имот')).includes('dc-property dc-empty'));
});
test('On-device reader uses Bulgarian labels and leaves invalid or ambiguous identifiers and dates blank',async()=>{
  const {pick}=await import('../mobile/crm/contract-local.js');
  assert.deepEqual(pick([a,b]),{name:'ТЕСТОВ ДЕМОНОВ ПРИМЕРОВ',region:'ШУМЕН',municipality:'ШУМЕН',town:'ШУМЕН',street:'ТЕСТОВА',number:'3',address:'обл. ШУМЕН, общ. ШУМЕН, гр. ШУМЕН, ул. ТЕСТОВА № 3'});
  assert.equal(pick([a]).address,undefined);
  assert.equal(pick([b]).name,undefined);
  assert.equal(pick([face(...a.lines,'Място на раждане','гр. ШУМЕН')]).town,undefined);
  const low=face(...a.lines,{confidence:.49,text:'Дата на издаване 15.03.2022'});
  assert.equal(pick([low]).idDate,undefined);
});
test('On-device reader rejects different or unverified sides, duplicates and blank images',async()=>{
  const {pick}=await import('../mobile/crm/contract-local.js');
  assert.throws(()=>pick([a,a]),/различните страни/);
  assert.throws(()=>pick([a,face(...b.lines.slice(0,-1),'Документ Мо 5ТО000002')]),/не съвпадат/);
  assert.throws(()=>pick([a,face(...b.lines.slice(0,-1))]),/Не се потвърди/);
  assert.throws(()=>pick([face('Лична карта')]),/Не се разчетоха/);
});

test('Read bilingual numbers without changing OCR digits or filling a place of birth',async()=>{
  const {pick}=await import('../mobile/crm/contract-local.js');
  const ref='Ме на документа / ОоситепЕ Мо. 123456789';
  const front=face('Имена: ПРИМЕР ОБРАЗЦОВ ТЕСТОВ','ЕГН / Рег5опа! Мо. 0041010002',ref);
  const back=face('Място на раждане','гр. ВАРНА','Постоянен адрес','обл. ШУМЕН общ. ШУМЕН','гр. ШУМЕН ул. ТЕСТОВА Ме 1',ref);
  const fields=pick([front,back]);
  assert.equal(fields.name,'ПРИМЕР ОБРАЗЦОВ ТЕСТОВ');
  assert.equal(fields.egn,'0041010002');
  assert.equal(fields.town,'ШУМЕН');
  assert.equal(fields.street,'ТЕСТОВА');
  assert.equal(fields.number,'1');
  assert.equal(pick([face('Имена: ПРИМЕР ОБРАЗЦОВ ТЕСТОВ','ЕГН / Рег5опа! Мо. 0041010003')]).egn,undefined);
  assert.throws(()=>pick([front,face(...back.lines.slice(0,-1),ref.replace('789','788'))],()=>true),/не съвпадат/);
  assert.throws(()=>pick([front,face(...back.lines.slice(0,-1))],()=>false),/Не се потвърди/);
  assert.equal(pick([front,face(...back.lines.slice(0,-1))],()=>true).number,'1');
});
