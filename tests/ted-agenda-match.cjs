'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const run=require('../api/_agenda-match.js');

const client=(num=1,fields={},id='c'+num)=>({id,data:{
  num,cat:'sales',selectionConfirmed:true,city:'Шумен',status:'Активен',
  type:'Апартамент',budget:100000,...fields
}});
const prop=(n,fields={})=>({id:'p'+n,data:{
  code:'P-'+n,deal:'sale',type:'Апартамент',price:99000,hood:'Център',city:'Шумен',
  status:'Публикуван',area:81,rooms:3,floor:'2 / 6',cond:'Обзаведен',...fields
}});
const inspect=(properties,criteria={},state)=>run({clients:[client(1,criteria)],properties,state});
const cards=result=>[...result.text.matchAll(/^• P-(\d+) /gm)].map(m=>Number(m[1]));

test('Offers are an internal partial report with direct links and no private fields',async()=>{
  const secrets={name:'TEST_CLIENT',title:'TEST_PRIVATE',ownerPhone:'0888123456',phone:'0999887766',
    notes:'DO_NOT_SEND',email:'private@example.test',address:'ул. Тайна 27',ownerEgn:'0123456789'};
  const data={clients:[client(6,secrets)],properties:[prop(17,secrets)]};
  const snapshot=JSON.stringify(data);
  const a=await run(data);
  assert.equal(JSON.stringify(data),snapshot);
  assert.equal(a.status,'partial');
  assert.equal(a.notify,true);
  assert.match(a.text,/К-6 · Покупка/);
  assert.match(a.text,/Шумен · Център · 81 м² · 3 стаи · етаж 2\/6 · Обзаведен · 99 000 € · −1 000 €/);
  assert.match(a.text,/https:\/\/imotinadezhda.bg\/mobile\/crm\/crm-klienti.html#id=c6/);
  assert.match(a.text,/https:\/\/imotinadezhda.bg\/mobile\/crm\/crm-imoti.html#id=p17/);
  assert.match(a.text,/Интернет и Drive не са проверени/);
  for(const secret of Object.values(secrets)) assert.ok(!JSON.stringify(a).includes(secret));
  for(const entry of [a.state.issue,...Object.entries(a.state.seen).flat()]) assert.match(entry,/^[0-9a-f]{32}$/);
});
test('Active, potential or in progress are not confirmed selection on their own',async()=>{
  const clients=[
    client(1,{selectionConfirmed:false,leadType:'Търси',notes:'подбор'}),
    client(3,{selectionConfirmed:false,status:'В процес'}),
    client(4,{status:'Потенциален'}),client(5,{status:'Неактивен'}),
    client(6,{isOwner:true}),client(7,{leadType:'Продава се'}),client(8,{stage:'Кредит'}),
    client(9,{excluded:true}),client(10,{status:'Приключен'}),client(11,{city:'Варна'}),
    client(12)
  ];
  const payload={clients,properties:[prop(1)],job:{excludedClientIds:['c12']}};
  const a=await run(payload);
  assert.equal(a.status,'blocked');
  assert.match(a.text,/уточнение преди подбор — 3/);
  assert.match(a.text,/К-1, К-3, К-4/);
  assert.doesNotMatch(a.text,/К-(5|6|7|8|9|10|11|12)|P-1|crm-klienti/);
  assert.equal(a.notify,true);
  assert.equal((await run({...payload,state:a.state})).notify,false);
  assert.equal((await inspect([prop(1)],{payment:'Банков кредит'})).notify,true);
});
test('Real CRM numbers, buyers before renters, no synthesized number',async()=>{
  const clients=[client(10),client(2),client(1,{cat:'rent'}),client(0,{num:''},'anonymous')];
  const a=await run({clients,properties:[prop(1),prop(2,{deal:'rent',price:620})]});
  assert.match(a.text,/Купувачи[\s\S]*К-2 · Покупка[\s\S]*К-10 · Покупка[\s\S]*Наематели[\s\S]*К-1 · Наем[\s\S]*Клиенти без CRM номер[\s\S]*Без CRM номер · Покупка/);
  assert.doesNotMatch(a.text,/К-0|К-3/);
  assert.deepEqual(a,await run({clients:clients.reverse(),properties:[prop(2,{deal:'rent',price:620}),prop(1)]}));
});
test('Purchase budget in cents, positive alternatives capped at 50,000, no fourth property',async()=>{
  const offers=[prop(5,{price:150000.01}),prop(4,{price:150000}),prop(1,{price:'100 000,00'}),
    prop(3,{price:130000}),prop(2,{price:120000}),prop(8,{price:-1}),prop(9,{price:''})];
  const first=await inspect(offers);
  assert.deepEqual(cards(first),[1,2,3]);
  assert.match(first.text,/точно в бюджета[\s\S]*Алтернатива над бюджета[\s\S]*\+20 000 €[\s\S]*\+30 000 €/);
  const second=await inspect(offers,{},first.state);
  assert.deepEqual(cards(second),[4]);
  assert.match(second.text,/\+50 000 €/);
  assert.equal((await inspect(offers,{},second.state)).notify,false);
});
test('Never exceed the monthly rent or cross deal types',async()=>{
  const a=await inspect([prop(1,{price:350}),prop(2,{price:450.01,deal:'rent'}),prop(3,{price:450,deal:'rent'})],
    {cat:'rent',budget:450});
  assert.deepEqual(cards(a),[3]);
  assert.match(a.text,/450 € месечно/);
  assert.doesNotMatch(a.text,/Алтернатива/);
});
test('Exact locality in Shumen province, floor, room, area and mandatory criteria',async()=>{
  const options={city:'Нови пазар',hood:'Център',floorPref:'Не първи и не последен',rooms:3,areaMin:80,must:'тераса, асансьор'};
  const candidate=(n,overrides)=>prop(n,{city:'Нови пазар',elevator:true,terraces:1,...overrides});
  const a=await inspect([candidate(1),candidate(2,{hood:'Изток'}),candidate(3,{area:79.99}),
    candidate(4,{rooms:2}),candidate(5,{floor:'1/6'}),candidate(6,{floor:'6/6'}),
    candidate(7,{floor:'4'}),candidate(8,{elevator:false}),candidate(9,{terraces:0}),
    candidate(10,{city:'Шумен'}),candidate(11,{region:'Варна'}),candidate(12,{type:'Къща'})],options);
  assert.deepEqual(cards(a),[1]);
  assert.deepEqual(cards(await inspect([prop(1,{city:'с. Дибич'}),prop(2,{city:'Варна'})],{city:'Област Шумен'})),[1]);
  assert.deepEqual(cards(await inspect([prop(1,{city:'Близнаци'}),prop(2,{city:'Близнаци',region:'Шумен'})],{city:'обл. Шумен'})),[2]);
  const unknown=await inspect([prop(1)],{must:'височина над 3.17 м',notes:'private'});
  assert.equal(unknown.status,'blocked');
  assert.doesNotMatch(unknown.text,/3\.17|private|P-1/);
});
test('Draft, archive and conflicting availability stay internal. Sold and reserved are excluded.',async()=>{
  const result=await inspect([prop(1,{status:'Продаден'}),prop(2,{status:'Резервиран'}),
    prop(3,{status:'Чернова'}),prop(4,{archived:true}),prop(5,{stage:'Депозиран'})]);
  assert.deepEqual(cards(result),[3,4,5]);
  assert.match(result.text,/предложения — 0 от 3. Вътрешни следи — 3/);
  assert.match(result.text,/Само вътрешна следа[\s\S]*Чернова[\s\S]*в архив[\s\S]*разминаване в наличността/);
  assert.doesNotMatch(result.text,/В бюджета/);
});
test('Duplicate references, changed prices, disconnected inputs and withdrawals do not spam',async()=>{
  const p=prop(2),duplicate=prop(3,{code:'P-2'});
  const one=await inspect([p,p,duplicate]);
  assert.deepEqual(cards(one),[2]);
  const two=await inspect([duplicate,p],{},one.state);
  assert.equal(two.notify,false);
  assert.deepEqual(two.state,one.state);
  const changed=await inspect([prop(2,{price:98500})],{},two.state);
  assert.equal(changed.notify,true);
  assert.match(changed.text,/Промяна · .*98 500 €/);
  const disconnected=await inspect(null,{},changed.state);
  assert.equal(disconnected.status,'blocked');
  assert.deepEqual(disconnected.state.seen,changed.state.seen);
  assert.equal((await inspect(null,{},disconnected.state)).notify,false);
  const gone=await inspect([prop(2,{status:'Продаден'})],{},changed.state);
  assert.equal(gone.notify,true);
  assert.match(gone.text,/извън текущия подбор — 1/);
  assert.equal((await inspect([],{},gone.state)).notify,false);
});
test('Conflicting copies and unrecognized data must not be presented as confirmed offers',async()=>{
  const current=prop(18),old=prop(19,{code:'P-18',status:'Продаден'});
  const conflict=await inspect([current,old]);
  assert.match(conflict.text,/предложения — 0 от 3[\s\S]*противоречиви CRM записи/);
  assert.deepEqual(conflict,await inspect([old,current]));
  const bad=await inspect([prop(20,{floor:'ул. Не показвай',cond:'0999887766',hood:'Иван Иванов',code:'0899222333'}),
    {...prop(2),id:'/" onclick="private'}],{});
  assert.doesNotMatch(bad.text,/Не показвай|0999887766|Иван Иванов|0899222333|onclick/);
  assert.match(bad.text,/етаж без данни/);
  const none=await inspect([prop(1,{owner_id:'c1'}),prop(2,{status:'Продаден'})]);
  assert.equal(none.notify,false);
  assert.match(none.text,/предложения — 0 от 3/);
});

test('A direct reviewed choice can qualify a potential client, without overriding exclusion or credit',async()=>{
  const base={clients:[client(28,{city:'Радко Димитриево',status:'Потенциален',selectionConfirmed:false})],properties:[prop(8,{city:'Радко Димитриево'})],job:{confirmedClientIds:['c28']}};
  assert.deepEqual(cards(await run(base)),[8]);
  base.clients[0].data.stage='Кредит';
  assert.deepEqual(cards(await run(base)),[]);
  base.clients[0].data.stage='';
  base.job.excludedClientIds=['c28'];
  assert.deepEqual(cards(await run(base)),[]);
});
