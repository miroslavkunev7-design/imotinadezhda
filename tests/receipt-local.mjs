/* node --test tests/receipt-local.mjs — synthetic records only */
import test from 'node:test';
import assert from 'node:assert/strict';
import {receiptFields,readReceipt} from '../mobile/crm/contract-local.js';
const side=(side,lines)=>({side,lines:lines.map(t=>typeof t==='string'?{text:t,confidence:.95}:t)});
const check=(front,back)=>receiptFields([side('front',front),side('back',back)]);
const front=['Фамилия: ПРИМЕРОВ','Име: ТЕСТОМИР','Презиме: ДЕМОНОВ','ЕГН: 0021010008','Документ Ле 000000000'];
const back=['Постоянен адрес:','обл. ШУМЕН, общ. ШУМЕН','гр. ШУМЕН','ул. ПРИМЕРНА Ме 15','Документ Ле 000000000'];
const expected={name:'ТЕСТОМИР ДЕМОНОВ ПРИМЕРОВ',egn:'0021010008',region:'ШУМЕН',municipality:'ШУМЕН',town:'ШУМЕН',street:'ПРИМЕРНА',number:'15'};
test('OCR разпознава сходни изписвания на № само преди числа и не връща полета извън бланката',()=>{
  assert.deepEqual(check(front,back),expected);
  assert.deepEqual(check(back,front),expected);
  assert.deepEqual(check(front,back.map(t=>t.replace('Ме ',''))),expected);
  assert.equal(check(front,back.map(t=>t.replace('Ме','№'))).number,'15');
  assert.equal(check(front,back.map(t=>t.replace('Ме','No'))).number,'15');
});
test('Различни номера, различни ЕГН, двукратни лица и липса на общ номер спират попълването',()=>{
  assert.throws(()=>check(front,[...back.slice(0,-1),'Документ № 000000001']),/не съвпадат/);
  assert.throws(()=>check(front,[...back,'ЕГН: 0021010009']),/не съвпадат/);
  assert.throws(()=>check(front,front),/различните страни/);
  assert.throws(()=>check(back,back),/различните страни/);
  assert.throws(()=>check(front,back.slice(0,-1)),/общ номер/);
  assert.throws(()=>check(front.slice(0,-1),back),/общ номер/);
  assert.throws(()=>check(front,[...back,'Документ № 000000001']),/Противоречиви/);
  assert.throws(()=>check(front,[...back,'Постоянен адрес:','гр. ДРУГ']),/Противоречиви/);
});
test('Двуезични полета, постоянен адрес и отделен номер на вход',()=>{
  const front=['Фамилия / Surname','ПРИМЕРОВ','PRIMEROV','Име / Given name','ТЕСТОМИР','Бащино име / Father’s name','ДЕМОНОВ','ЕГН / Personal No. 0021010008','Номер на документа / Document No.','000000000'];
  const back=['Място на раждане','гр. ПРИМЕР','Постоянен адрес / Residence','обл. ШУМЕН общ. ШУМЕН гр. ШУМЕН','ул. ПРИМЕРНА №15, вх. А, ет. 2, ап. 6','Издадена от МВР','гр. ПРИМЕР','Документ № 000000000'];
  assert.deepEqual(check(front,back),{...expected,number:'15, вх. А, ет. 2, ап. 6'});
});
test('Редът за машинно четене служи само за сверяване с контролна цифра',()=>{
  assert.deepEqual(check(front,[...back.slice(0,-1),'IDBGR0000000000<<<<<<<<<<<<<<<']),expected);
  assert.throws(()=>check(front,[...back.slice(0,-1),'IDBGR0000000001<<<<<<<<<<<<<<<']));
  assert.throws(()=>check(front,[...back.slice(0,-1),'IDBGR0000000011<<<<<<<<<<<<<<<']));
});
test('Невалидно или слабо разчетено ЕГН не се дописва, място на раждане не е постоянен адрес',()=>{
  for(const s of ['ЕГН: 0021010009','ЕГН: OO21010008','ЕГН: 00210100080',{text:'ЕГН: 0021010008',confidence:.50}]){
    const read=check([...front.slice(0,3),s,front[4]],['Място на раждане','гр. ПРИМЕР',back.at(-1)]);
    assert.deepEqual(read,{name:expected.name});
  }
  assert.throws(()=>check(['ЕГН: 0021010009'],['ЕГН: 0021010009']),/общ номер/);
  assert.deepEqual(check(front.slice(0,-1),[...back.slice(0,-1),'ЕГН: 0021010008']),expected);
});
test('Празни, повтарящи се или отказани снимки не стартират OCR',async()=>{
  await assert.rejects(readReceipt([]));
  await assert.rejects(readReceipt([{side:'front',data:'X'},{side:'back',data:'X'}]));
  await assert.rejects(readReceipt([{side:'front',data:'X'},{side:'back',data:'Y'}],AbortSignal.abort()));
});
