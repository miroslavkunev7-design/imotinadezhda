/* Изпълнява се с node --test tests/translation.cjs. Само измислени примери. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const window = {};
const context = vm.createContext({window, Blob, TextEncoder, Intl, AbortController});
for (const name of ['stats','engine','export']) {
  vm.runInContext(fs.readFileSync(path.resolve(__dirname,'../mobile/crm/tr-'+name+'.js'),'utf8'),context);
}
const S = window.NDTrStats;
const invoice = n => 'Factuur\nFactuurnummer: 2030-00'+n+'\nDatum: 04-03-2030\nTotaal incl. btw € 123,45';
test('Фактури, номерация и подреждане',()=>{
  const input = [3,1,2].map(n=>({id:String(n),name:n+'.pdf',page:1,source:invoice(n)}));
  const result = S.order(input);
  assert.equal(result.map(p=>p.id).join(''),'123');
  assert.ok(result.every(p=>p.lang==='nl'));
  assert.equal(S.kind(input[0].source),'Фактура');
  assert.equal(S.gaps(input).length,0);
  assert.ok(S.gaps(input.slice(0,2)).length);
  assert.ok(S.gaps([{...input[0],source:'Pagina 1 van 2'}]).length);
});
test('Числа, дубликати, знак, валута и непълен превод',()=>{
  for (const [a,b] of [['-21,00','21,00'],['42 42','42'],['€ 15','15'],['1.290,50','1.290,05'],['19%','19'],['test@example.org','test@example.net']]) {
    assert.ok(S.check(a,b));
  }
  assert.equal(S.check('€ 1.290,50','1.290,50 €'),'');
  assert.ok(S.review('Some text','Some text','bg'));
  assert.match(S.review('BTW: NLOO1234567B89','ДДС: NLOO1234567B89','bg',{ocr:true}),/ДДС номер/);
});
test('Структурираният превод запазва фирмите и финансовите данни',()=>{
  const input='Test Onderhoud B.V. Datum 02-04-2030\nFactuurnummer: 2030-102\nAanneemsom schilderwerk € 20,00\nBTW Verlegd € -\nTotaalexclbtw € 20,00';
  const out=S.structured(input);
  assert.match(out,/Test Onderhoud B\.V\./);
  assert.match(out,/Общо без ДДС/);
  assert.match(out,/Обратно начисляване на ДДС/);
  assert.equal(S.check(input,out),'');
});
test('Литералните полета не се подават за машинен превод',async()=>{
  const calls=[];
  window.Translator={create:async()=>({translate:async text=>{calls.push(text);return text},destroy(){}})};
  const engine=await window.NDLocalTranslate.create('nl','bg',()=>{},new AbortController().signal);
  const input='Naam: Test Persoon\nIBAN: NL00 TEST 0000000000\nPrijs € 512,50\nmail@example.org\nReferentie: AB-5678';
  assert.equal(await engine.page(input),input);
  assert.ok(calls.length);
  assert.doesNotMatch(calls.join(' '),/Persoon|TEST|512|example|5678/);
  engine.destroy();
});
test('Заглавие, продължение, безопасен текст и празна страница',()=>{
  const d={from:'Нидерландски',to:'Български',rate:15,pages:[{name:'a',page:1,text:'<script>\n'+'ред\n'.repeat(90)},{name:'b',page:2,text:'Нова фактура'}]};
  const html=window.NDExport.preview(d);
  assert.equal(html.split('<h1>Превод от Нидерландски език</h1>').length-1,3);
  assert.match(html,/Продължение/);
  assert.ok(!html.includes('<script>'));
  d.pages[1].text=' ';
  assert.throws(()=>window.NDExport.preview(d));
});
const scans = [
  {id:'a',page:1,name:'all.pdf',source:invoice(3)+'\nPagina 1 van 2'},
  {id:'a',page:2,name:'all.pdf',source:'Vervolg\nPagina 2 van 2'},
  {id:'a',page:3,name:'all.pdf',source:invoice(1)},
  {id:'b',page:1,name:'another.pdf',source:'Contract\nOvereenkomst'},
];
test('Задача без команда дава един общ Word без пропуснати страници',()=>{
  for (const q of ['', 'Един Word файл','Преведи ги и ми върни файл']) {
    const job=S.plan(q,scans);
    assert.equal(job.format,'docx');
    assert.equal(job.groups.length,1);
    assert.equal(job.selected.length,4);
    assert.equal(job.selected[0].page,1);
  }
});
test('Разделя многостранична фактура от останалите документи в същия файл',()=>{
  const sizes=q=>S.plan(q,scans).groups.map(g=>g.length).join(',');
  assert.equal(sizes('Раздели по фактури'),'2,1,1');
  assert.equal(sizes('Раздели по файлове'),'3,1');
  assert.equal(sizes('Раздели по страници в PDF'),'1,1,1,1');
  assert.equal(sizes('Раздели по вид'),'3,1');
  assert.equal(sizes('Само договорите'),'1');
  assert.equal(sizes('Покажи документите'),'4');
  assert.equal(S.plan('Покажи документите',scans).entries.length,3);
  assert.match(S.plan('Покажи документите',scans).entries[0].label,/Фактура № 2030-003/);
  assert.equal(sizes('Само документ 1'),'2');
  assert.equal(sizes('Само файл 1'),'3');
  assert.equal(sizes('Фактура № 2030-003'),'2');
  assert.equal(S.plan('Подреди по номер в PDF',scans).selected.filter(p=>p.id==='a').map(p=>p.page).join(''),'312');
});
test('Избор на диапазон и отделни страници, коректен ред, без дублиране',()=>{
  const job=S.plan('Преведи страници 1–2, 2 и 4 в PDF',scans);
  assert.equal(job.format,'pdf');
  assert.equal(job.selected.map(p=>p.id+p.page).join(' '),'a1 a2 b1');
  assert.equal(S.plan('Файл 1 страници от 2 до 3',scans).selected.length,2);
  assert.equal(S.plan('Само документ 2 в Word',scans).selected[0].page,3);
  assert.equal(S.plan('Подреди по дата и върни PDF',scans).format,'pdf');
  assert.equal(scans[0].page,1);
});
test('Не заменя неясен или невалиден избор с целия файл',()=>{
  for(const q of ['изтрий всичко','изпрати ми PDF','Файл 9','Фактура № 2030-005','Страница 0','Преведи страници 3–2','Страници 1–10','PDF и Word','Раздели в един файл','Само първите пет документа','Без последната страница в PDF','Преведи 5 и 6']) {
    assert.throws(()=>S.plan(q,scans),q);
  }
});
const fields=[
  'REPUBLIC OF BULGARIA','IDENTITY CARD','Surname: EXAMPLE Name: SAMPLE  Sex: M/M',
  "Father’s name: DEMO",'Nationality: BULGARIA/BGR','Date of birth: 01.01.1900',
  'EGN/Personal No.: 0000000000','Card No: XX0000','Issued by: Ministry of Interior',
  'Permanent address: TEST STREET 0','Signature of holder:'
].join('\n');
const localOnly=async()=>{throw Error('Неочаквано извикване на модел')};
const translateText=(raw,fn=localOnly)=>window.NDLocalTranslate.content(raw,S.analyze(raw).lang,'bg',fn);
test('Полета на един ред, заглавия и последен ред на личен документ',async()=>{
  assert.equal(S.analyze(fields).lang,'en');
  assert.equal(S.kind(fields),'Лична карта');
  const {text}=await translateText(fields);
  assert.match(text,/^Република България\nЛична карта\nФамилия: EXAMPLE\nИме: SAMPLE\nПол: M\/M\nБащино име: DEMO/);
  assert.match(text,/Гражданство: България\/BGR/);
  assert.match(text,/Номер на картата: XX0000/);
  assert.match(text,/Издаден от: Министерство на вътрешните работи/);
  assert.match(text,/Постоянен адрес: TEST STREET 0\nПодпис на притежателя$/);
  assert.equal(S.check(fields,text),'');
  assert.equal(S.remaining(fields,text,'bg').length,0);
});
test('Предишното заглавие и българският текст не маскират чуждия език',async()=>{
  const old='Превод от Български\nАвтоматичен превод с AI – за преглед. Оригинал: пример.pdf\n'+fields;
  const {text}=await translateText(old);
  assert.equal(S.analyze(old).lang,'en');
  assert.match(text,/Заглавие на предходния файл/);
  assert.doesNotMatch(text,/REPUBLIC|Surname|Name:|Personal|Signature/);
  const bg='Документ за превод на български език\nСрок за плащане: 20 дни';
  assert.equal((await translateText(bg+'\nConfidential')).text,bg+'\nПоверително');
  await assert.rejects(translateText(bg),/same/);
});
test('Проверява и по една чужда дума на първия, средния и последния ред',()=>{
  const text='Header\nИме: EXAMPLE\nДокумент с foreign текст\nУсловия: TAX\nFooter';
  assert.equal(S.remaining(fields,text,'bg').join(','),'1,3,4,5');
  for(const word of ['Υπογραφή','付款','только подпись','سعر','Ödeme','Ім’я']) {
    assert.equal(S.remaining(fields,'Заглавие\n'+word,'bg').join(','),'2');
  }
  assert.ok(S.remaining(fields,'Фамилия: EXAMPLE Name: SAMPLE','bg').length);
  assert.ok(S.check('First\nSecond\nLast','Първи ред\nПоследен ред'));
});
test('Непълен резултат на модела спира превода при липсващ ред',async()=>{
  const raw='IMPORTANT\nThe document must be signed today.\nThe payment is due.\nFooter';
  await assert.rejects(translateText(raw,async()=> 'Единствен ред.'),/Непълен превод/);
  await assert.rejects(translateText(raw,async()=> 'Един ред.\n '),/Непълен превод/);
});
test('Двуезични полета и липсващи разделители не променят имената',async()=>{
  for(const raw of [
    'IDENTITY CARD\nSurname TEST\nName SAMPLE\nDate of birth 01.01.1900\nEGN/Personal No. 0000000000\nSignature of holder',
    'ЛИЧНА КАРТА / IDENTITY CARD\nФамилия / Surname: TEST\nИме / Name: SAMPLE\nДата на раждане / Date of birth: 01.01.1900\nЕГН / Personal No.: 0000000000\nПодпис на притежателя / Signature of holder'
  ]){
    const {text}=await translateText(raw);
    assert.equal(text,'Лична карта\nФамилия: TEST\nИме: SAMPLE\nДата на раждане: 01.01.1900\nЕГН / Личен номер: 0000000000\nПодпис на притежателя');
    assert.equal(S.check(raw,text),'');
    assert.match(S.check(raw,text.replace('SAMPLE','XYZ')),/Име или адрес/);
  }
});
test('Сверяване на неясен инициал само по един и същ банков ред от същия PDF',()=>{
  const text='Bank: NL00 TEST 0000000000 I.B. EXAMPLE';
  const sample=(id,source,ocr)=>({id,source,info:{ocr}});
  const bad=sample('same',text.replace('I.B.','|.B.'),true);
  const good=sample('same',text,false);
  assert.equal(S.reconcile([bad,good,good])[0].source,text);
  assert.equal(S.reconcile([bad,good])[0].source,bad.source);
  assert.equal(S.reconcile([bad,good,sample('different',text,false)])[0].source,bad.source);
  assert.equal(S.reconcile([bad,good,sample('same',text.replace('0000000000','1234567890'),false)])[0].source,bad.source);
  assert.equal(S.reconcile([bad,good,sample('same',text,true)])[0].source,bad.source);
  assert.ok(S.check(bad.source,bad.source));
});
test('Различава сходна кирилица и включва непреведения ред в проверката',()=>{
  assert.equal(S.analyze('Настоящий документ действителен только при наличии печати.').lang,'ru');
  assert.equal(S.analyze('Настоящият документ важи за срок от шест месеца.').lang,'bg');
  assert.equal(S.analyze('Заяву прийнято на розгляд.').lang,'uk');
  const source='CONFIDENTIAL\nРешение принято в соответствии с законом.\nSignature';
  const lines=S.fieldPlan(source,'en');
  assert.equal(lines[1].lang,'ru');
  assert.deepEqual([...S.remaining(source,'Поверително\nРешение принято в соответствии с законом.\nПодпис','bg')],[2]);
  assert.deepEqual([...S.remaining(source,'Поверително\nРешението е взето в съответствие със закона.\nПодпис','bg')],[]);
});
test('Не приема подзаглавие, последен ред или инструкция след поле за име като собствено име',()=>{
  const text='Invoice\nTest B.V.\nFooter';
  assert.deepEqual([...S.remaining(text,'Фактура\nTest B.V. (дружество с ограничена отговорност)\nFooter','bg')],[3]);
  const raw='IDENTITY CARD\nSurname\nPlease keep this card in a safe place.';
  assert.equal(S.fieldPlan(raw,'en').at(-1).lang,'en');
  assert.deepEqual([...S.remaining(raw,'Лична карта\nФамилия\nPlease keep this card in a safe place.','bg')],[3]);
  assert.deepEqual([...S.remaining('Name: EXAMPLE Footer','Име: EXAMPLE Footer','bg')],[1]);
});
test('Кратък остатък или липсваща дума на ред с числа се маркира дори при същия брой редове',()=>{
  const raw='Payment due within 14 days of receipt.\nPlease contact the office before signing the form.\nPage 1 of 1';
  const prefix='Плащането е дължимо до 14 дни от получаването.\n';
  assert.match(S.check(raw,prefix+'Моля.\nСтраница 1 от 1'),/пропуск на редове 2/);
  assert.match(S.check('Invoice\nTax 42,20\nTotal 212,50','Фактура\n42,20\nОбщо 212,50'),/пропуск на редове 2/);
  assert.equal(S.check(raw,prefix+'Свържете се с офиса, преди да подпишете формуляра.\nСтраница 1 от 1'),'');
});
test('Изречение след надпис за подпис остава за превод дори без двоеточие',()=>{
  const text='IDENTITY CARD\nHolder’s signature:\nThis card is the property of the issuing authority.';
  const rows=S.fieldPlan(text,'en');
  assert.equal(rows.at(-1).lang,'en');
  assert.equal(rows[1].text,'Подпис на притежателя');
  assert.deepEqual([...S.remaining(text,'Лична карта\nПодпис на притежателя\nThis card is the property of the issuing authority.','bg')],[3]);
  assert.deepEqual([...S.remaining(text,'Лична карта\nПодпис на притежателя\nТази карта е собственост на издаващия орган.','bg')],[]);
});
test('Запазва имената и адреса на страните и забелязва промяна в код при запазени цифри',async()=>{
  const src='Rental agreement\nLandlord: EXAMPLE SURNAME\nTenant: SAMPLE TENANT\nProperty address: TEST STREET 123';
  const {text}=await translateText(src);
  assert.equal(text,'Договор за наем\nНаемодател: EXAMPLE SURNAME\nНаемател: SAMPLE TENANT\nАдрес на имота: TEST STREET 123');
  assert.equal(S.check(src,text),'');
  assert.ok(S.check(src,text.replace('EXAMPLE','TEST')));
  assert.deepEqual([...S.remaining(src,text,'bg')],[]);
  const invoice='Tax invoice\nInvoice No: TEST-2030-0002\nVAT number: BG000000000\nCustomer: EXAMPLE LTD\nDescription Quantity Unit price Amount';
  const {text:out}=await translateText(invoice);
  assert.equal(out,'Данъчна фактура\nНомер на фактура: TEST-2030-0002\nИдентификационен номер по ДДС: BG000000000\nКлиент: EXAMPLE LTD\nОписание Количество Единична цена Сума');
  assert.equal(S.check(invoice,out),'');
  assert.ok(S.check(invoice,out.replace('TEST-','TST-')));
  assert.deepEqual([...S.remaining(invoice,out,'bg')],[]);
});
test('При свободен текст във фактура от нидерландски запазва клетките, ДДС и клиента',()=>{
  const a='Factuur\nKlant: EXAMPLE BV\nOmschrijving  Aantal  Bedrag\nSchilderwerk   2   € 500,00\nTotaal incl. btw € 500,00\nWilt u dit document zorgvuldig bewaren?';
  const plan=S.fieldPlan(a,'nl');
  assert.equal(plan[1].text,'Клиент: EXAMPLE BV');
  assert.equal(plan[2].text,'Описание  Количество  Сума');
  assert.equal(plan[3].text,'Бояджийски работи   2   € 500,00');
  assert.equal(plan[4].text,'Общо с ДДС € 500,00');
  assert.equal(plan[5].lang,'nl');
});
