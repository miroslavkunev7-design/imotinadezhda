/* Synthetic text extracted from two-sided image fixtures only. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {partyFields,readParty,receiptFields} from '../mobile/crm/contract-local.js';
const side=(side,lines)=>({side,lines:lines.map(t=>typeof t==='string'?{text:t,confidence:.95}:t)});
const pair=(front,back)=>[side('front',front),side('back',back)];
const check=(front,back)=>partyFields(pair(front,back));
const ref='Документ Ле 000000000';
const front=['Фамилия: ПРИМЕРОВ','Име: ТЕСТОМИР','Презиме: ДЕМОНОВ','ЕГН: 0021010008',ref];
const back=['Постоянен адрес:','обл. ШУМЕН, общ. ШУМЕН','гр. ШУМЕН','ул. ПРИМЕРНА Ме 15',ref];
const expected={name:'ТЕСТОМИР ДЕМОНОВ ПРИМЕРОВ',egn:'0021010008',idNo:'000000000',address:'обл. ШУМЕН, общ. ШУМЕН, гр. ШУМЕН, ул. ПРИМЕРНА № 15'};
test('Предварителен договор – разпознати само полетата за конкретната страна',()=>{
  const rows=[...back,'Дата на издаване: 20/05/2021','Издадена от МВР-ШУМЕН'];
  const all={...expected,idDate:'20.05.2021',idIssuer:'МВР-ШУМЕН'};
  assert.deepEqual(check(front,rows),all);
  assert.deepEqual(check(rows,front),all);
  const receipt=receiptFields(pair(front,rows));
  for(const key of ['idNo','idDate','idIssuer','address'])assert.equal(key in receipt,false);
});
test('Втори участник – собствена карта и адрес, без смесване дори при разменени снимки',()=>{
  const f=['Фамилия: ОБРАЗЦОВ','Име: ДЕМОМИР','Презиме: ТЕСТОВ','ЕГН: 0021010013','Документ № 000000002'];
  const b=['Постоянен адрес:','обл. ШУМЕН, общ. ШУМЕН','гр. ШУМЕН','ул. ТЕСТОВА № 51','Документ № 000000002'];
  assert.deepEqual(check(f,b),{name:'ДЕМОМИР ТЕСТОВ ОБРАЗЦОВ',egn:'0021010013',idNo:'000000002',address:'обл. ШУМЕН, общ. ШУМЕН, гр. ШУМЕН, ул. ТЕСТОВА № 51'});
  assert.throws(()=>check(front,b),/не съвпадат/);
  assert.throws(()=>check(f,back),/не съвпадат/);
  assert.throws(()=>check(f,f),/различните страни/);
  assert.throws(()=>check(b,b),/различните страни/);
  assert.throws(()=>check(f,b.slice(0,-1)),/общ номер/);
  assert.throws(()=>check(front,[...back,'ЕГН: 0021010013']),/не съвпадат/);
});
test('Постоянен адрес в село, жилищен комплекс и двуезични полета',()=>{
  const common=['Място на раждане','гр. РОЖДЕН','Постоянен адрес / Residence'];
  const end=['Дата на издаване / Date of issue','02.01.2020','Издаден от / Authority','МВР – ВАРНА','IDBGR0000000000<<<<<<<<<<<<<<<'];
  const village=check(front,[...common,'с. ПРИМЕРНО','ул. ТЕСТОВА № 12А',...end]);
  assert.deepEqual(village,{...expected,address:'с. ПРИМЕРНО, ул. ТЕСТОВА № 12А',idDate:'02.01.2020',idIssuer:'МВР - ВАРНА'});
  const apartment=check(front,[...common,'гр. ПРИМЕРЕН','ж.к. ПЪРВИ бл. 6','вх. Б, ет. 2, ап. 21',...end]);
  assert.equal(apartment.address,'гр. ПРИМЕРЕН, ж.к. ПЪРВИ бл. 6, вх. Б, ет. 2, ап. 21');
});
test('Отказ при противоречиви дати и номера. Пропускане на невалидни или нечетливи стойности',()=>{
  assert.throws(()=>check(front,[...back,'Дата на издаване: 12.12.2018','Дата на издаване: 12.01.2019']),/различни данни/);
  assert.throws(()=>check(front,['IDBGR0000000001<<<<<<<<<<<<<<<']));
  assert.throws(()=>check([ref],back),/имена или ЕГН/);
  const partial=check([...front.slice(0,3),'ЕГН: 0021010009',ref],['Място на раждане','гр. РОЖДЕН','Дата на раждане: 01.01.2000','Дата на издаване: 31.02.2021','Валидна до: 12.03.2036',{text:'Издадена от МВР-ШУМЕН',confidence:.52},ref]);
  assert.deepEqual(partial,{name:expected.name,idNo:expected.idNo});
  const byEgn=check(front,[...back.slice(0,-1),'ЕГН: 0021010008']);
  assert.deepEqual(byEgn,{name:expected.name,egn:expected.egn,address:expected.address});
});
test('Невалидни или спрени прикачвания не започват обработка',async()=>{
  await assert.rejects(readParty([]));
  await assert.rejects(readParty([{side:'front',data:'X'},{side:'back',data:'X'}]));
  await assert.rejects(readParty([{side:'front',data:'X'},{side:'back',data:'Y'}],AbortSignal.abort()));
});
