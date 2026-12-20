'use strict';
// Run with node tests/ted-agenda-search.cjs. No real network, Drive, CRM or messages.
const assert=require('node:assert/strict');
const run=require('../api/_agenda-search.js');
const job={kind:'shops',owner:'fixture',rules:'тест',prompt:'тест'};
const index='https://www.olx.bg/nedvizhimi-imoti/prodazhbi/magazini/shumen/';
const base='https://www.olx.bg/d/ad/shop-ID';
const post=n=>base+'abc'+n+'.html';
const list=(n=1)=>Array.from({length:n},(_,i)=>'<a href="'+post(i)+'?utm_source=tracking">магазин '+i+'</a>').join('');
const ad=(price='80 000 €',info='От собственик',phone='Телефон 0888 123 456',place='гр. Шумен',type='Магазин')=>
 '<main><h1>Продава '+type+' '+place+'</h1><p>'+info+' · 40 кв.м. '+price+'</p><p>'+phone+'</p></main>';
async function inspect(html){
 const calls=[];
 const res=await run({job,fetchPage:async u=>{calls.push(u);return u===index?list():html;}});
 assert.equal(res.status,'blocked');
 assert.match(res.text,/Drive/);
 assert(!JSON.stringify(res).includes('0888'));
 assert(!JSON.stringify(res).includes('utm'));
 assert.deepEqual(calls.slice(0,2),[index,post(0)]);
 return {candidate:res.state.candidates[0],calls,res};
}
(async()=>{
  const ok=await inspect(ad('85 000 €'));
  assert.equal(ok.candidate.priceEUR,85000);
  assert.equal(ok.candidate.folderEUR,90000);
  assert.equal(ok.candidate.url,post(0));
  assert.equal((await inspect(ad('1 500 €/м² + 20 % ДДС'))).candidate.priceEUR,72000);
  assert.equal((await inspect(ad('1 500 €/м² с ДДС'))).candidate.priceEUR,60000);
  assert.equal((await inspect(ad('80 000 €','От собственик','<a href="tel:+359888123456">Позвъни</a>'))).candidate.priceEUR,80000);
  for(const x of [
    ad('85000,01 €'),ad('1 800 €/м² +20% ДДС'),ad('Цена на кв.м: 2200 €'),ad('75000 € без ДДС'),ad('130 000 лв.'),
    ad(undefined,'Частно лице без комисионна'),ad(undefined,'Агенция, директно от собственик'),
    ad(undefined,'От собственик под наем'),ad(undefined,'От собственик. Обявата е изтекла.'),
    ad(undefined,undefined,'Телефон 0888 *** ***'),ad(undefined,undefined,'<script>0888 123 456</script>'),
    ad(undefined,undefined,undefined,'с. Стан, област Шумен'),
    ad(undefined,undefined,undefined,'гр. Варна'),ad(undefined,undefined,undefined,'гр. Шумен, Тракийски, синя фасада'),
    ad(undefined,undefined,undefined,undefined,'Офис'),ad(undefined,'От собственик със статут на офис'),
    '<link rel="canonical" href="https://example.invalid/">'+ad()
  ])assert.equal((await inspect(x)).candidate,undefined,x);
  const retry=await inspect(ad(undefined,undefined,'Покажи телефон'));
  assert.equal(retry.calls.length,3);assert.match(retry.res.text,/не е потвърден/);
  const calls=[];
  const fetchPage=async u=>{
    calls.push(u);
    if(u===index)return list(8)+'<nav><a href="?page=2">2</a></nav><a href="https://example.invalid/d/ad/w-IDabc.html">blocked</a>';
    if(u===index+'?page=2')return list(7);
    return ad();
  };
  let r=await run({job,fetchPage});
  assert.equal(r.state.candidates.length,1);assert.equal(r.state.cursor.remaining,2);
  r=await run({job,fetchPage,state:r.state});
  assert.equal(r.state.cursor.page,2);
  assert.equal(calls.filter(u=>u===index).length,1);
  assert.equal(calls.length,9);
  assert.equal(r.state.candidates.length,1);
  r=await run({job,fetchPage,state:r.state});
  assert.equal(r.state.cursor.site,'www.imot.bg');
  assert.equal(calls.length,10);
  const changed=await run({job:{...job,owner:'different'},state:r.state,fetchPage:async()=>'<p>Няма обяви</p>'});
  assert.equal(changed.state.candidates.length,0);
  const denied=[];
  const deniedResult=await run({job,fetchPage:async u=>{
    denied.push(u);
    return u.includes('alo.bg')?'<a href="/magazin-11601006">известен архив</a>':{status:403};
  }});
  assert.equal(deniedResult.status,'blocked');
  assert.equal(denied.length,5);assert.equal(deniedResult.state.cycle,2);
  assert.equal(deniedResult.state.candidates.length,0);
  assert.deepEqual(denied.map(u=>new URL(u).host),['www.olx.bg','www.imot.bg','imoti.info','bazar.bg','www.alo.bg']);
  const ownerJob={...job,kind:'owners'};
  let state={};
  const order=[];
  for(let i=0;i<70;i++){
    const out=await run({job:ownerJob,state,fetchPage:async u=>{order.push(u);return 'Няма обяви';}});
    state=out.state;
  }
  assert.equal(state.cycle,2);
  const examples=[
    '/d/ad/shop-IDabc.html',
    '/obiava-1l123456789012345-prodava-magazin-grad-shumen',
    '/obiava/12345678-prodava-magazin-grad-shumen',
    '/obiava-12345678/prodava-magazin-gr-shumen',
    '/prodava-magazin-shumen-12345678'
  ];
  for(const [i,path] of examples.entries()){
    const out=await run({job,state:{...deniedResult.state,index:i},fetchPage:async u=>u.endsWith(path)?ad():'<a href="'+path+'">Продажба</a>'});
    assert.equal(out.state.candidates.length,1,path);
  }
  const interrupted=await run({job,fetchPage:async u=>u===index?list(3):{status:429}});
  assert.equal(interrupted.state.pending.length,2);
  const resumed=await run({job,state:interrupted.state,fetchPage:async u=>{
    assert([post(1),post(2)].includes(u));return ad();
  }});
  assert.equal(resumed.state.candidates.length,1);
  assert(Buffer.byteLength(JSON.stringify(resumed.state))<64000);
  assert.match(order[0],/prodazhbi\/shumen/);
  assert.match(order[5],/prodazhbi\/burgas/);
  assert.match(order[10],/prodazhbi\/varna/);
  assert.match(order[15],/oblast-shumen/);
  assert.match(order[35],/naemi\/shumen/);
  const rent=await run({job:ownerJob,state:{...state,index:35},fetchPage:async u=>u.includes('/d/ad/')?ad('500 €').replace('Продава','Дава под наем'):list()});
  assert.equal(rent.state.candidates[0].folderEUR,500);
  const unsafe=await run({job:ownerJob,state:{...state,pending:[{url:'https://example.invalid/x',rev:'a'.repeat(20)}]},fetchPage:async u=>{
    assert.equal(new URL(u).host,'www.olx.bg');return 'Няма обяви';
  }});
  assert.equal(unsafe.state.candidates.length,0);
  const original=global.fetch;
  try{
    global.fetch=async (u,opts)=>{
      assert.equal(opts.redirect,'error');
      assert.equal(opts.credentials,'omit');
      assert(opts.signal);
      return {url:'https://example.invalid/',status:200,ok:true,redirected:true};
    };
    const response=await run({job});
    assert.equal(response.status,'blocked');assert.equal(response.state.candidates.length,0);
  }finally{global.fetch=original;}
  console.log('PASS · owners/shops · 70 ordered sources · cursor, contacts, deduplication, prices, VAT, origin and redirects');
})().catch(err=>{console.error(err);process.exitCode=1;});
