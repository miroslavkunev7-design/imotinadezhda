'use strict';
// Local fixtures only. No external requests, accounts or real phone numbers.
const {test,before,after}=require('node:test');
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const readPage=require('../api/_property-page.js');
let browser;
before(async()=>{browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined})});
after(async()=>browser?.close());
const paths=[
  'https://www.imot.bg/obiava-1c123456789012345-prodava-apartament',
  'https://imoti.info/obiava/12345678-prodava-apartament',
  'https://bazar.bg/obiava-12345678/apartament',
  'https://www.alo.bg/apartament-12345678'
];
async function fixture(t,url,html){
  const page=await browser.newPage();
  t.after(()=>page.close());
  await page.route('**/*',r=>r.request().url()===url?r.fulfill({contentType:'text/html; charset=utf-8',body:'<!doctype html><meta charset="utf-8">'+html}):r.abort());
  await page.goto(url);
  return {page,read:mode=>page.evaluate('('+readPage.toString()+')('+JSON.stringify(mode)+')')};
}
test('Direct same-site ad links only, with visible hints and no tracking or hidden cards',async t=>{
  for(const path of paths){
    const origin=new URL(path).origin,other=path.replace('12345678','76543210');
    const {read}=await fixture(t,origin+'/obiavi/',`
      <a href="${path}?tracking=x#top">Обява</a><a href="${path}">Апартамент от собственик</a>
      <a hidden href="${other}">Hidden</a><a href="https://invalid.test${new URL(path).pathname}">Друг</a>
      <footer><a href="${other}">Обява</a></footer>`);
    assert.deepEqual(await read('list'),{status:'ok',links:[path],hints:['Апартамент от собственик']});
    assert.equal((await read('reveal')).clicked,false);
  }
});
const photo='https://imotstatic1.focus.bg/imot/photosimotbg/1/345/big1/1c123456789012345_1d.jpg';
const bazarPhoto='https://cdn8.focus.bg/bazar/fe/pics/test.webp';
const aloPhoto='https://www.alo.bg/user_files/photo.jpg';
const desc='От собственик, без посредници.';
const pages=[
  `<div class="advHeader"><div class="title">Продава 3-СТАЕН</div><div class="location">град Бургас</div></div>
  <div class="moreInfo"><div class="text">${desc}</div></div><div class="adParams">Площ: 75 m<sup>2</sup></div>
  <div class="adPrice"><div class="cena">120 000 €</div></div><div class="contactsBox"><div class="phone">088 000 12 34</div></div>
  <div id="rezon-gallery"><img class="carouselimg" data-src-gallery="${photo}"><img class="carouselimg" src="${photo.replace('345_1d','346_1d')}"></div>`,
  `<div class="obiava"><div class="zaglavie"><h1>Продава 3-стаен</h1></div><div class="description"><div class="text">${desc}</div></div>
  <div class="parameters">Квадратура: 75 кв.м.</div><div class="location"><p>град Бургас</p></div><div class="price">120&nbsp;000 €</div>
  <div class="carousel pic"><img src="${photo}" alt="Имот | 12345678"></div></div>
  <div class="advertiserBox"><div class="phone" hidden>0880001234</div><div class="phone">089XXX... <span jsaction="click:;">(покажи)</span></div>
  <div class="broker">Частно лице</div></div>`,
  `<div class="bObiavaItem"><h1 class="adName"><span itemprop="name">Апартамент от собственик</span></h1>
  <div class="adPlace"><a class="location">гр. Бургас</a></div><div class="adParameters">Квадратура 75 кв. м.</div>
  <div class="text">${desc}</div><div class="mpic"><span class="gallery-element"><img class="picture" src="${bazarPhoto}"></span></div></div>
  <div class="adPrice"><span class="price">120 000 €</span></div>
  <a class="adConnectButtonPhone showPhone" data-id="12345678">08XX XXX XXX <span>(покажи)</span></a>`,
  `<h1>От собственик</h1><div>Цена</div><div>120 000 €</div><div>Местоположение</div><div>град Бургас</div>
  <div>Вид на имота</div><div>Двустаен апартамент</div><div>Квадратура</div><div>75 кв.м</div>
  <div>Описание</div><div>${desc}</div><div>Контакт с подателя</div><div class="gallery"><img src="${aloPhoto}"></div>
  <div class="phone"><button type="button">Покажи телефон</button></div>`
];
test('Four site layouts, main gallery only, public numbers only and precise phone controls',async t=>{
  for(const [i,path] of paths.entries()){
    const {page,read}=await fixture(t,path,pages[i]+`<div class="similar-ads"><div class="gallery"><img src="${aloPhoto}"></div>
      <div class="mpic"><div class="gallery-element"><img class="picture" src="${bazarPhoto.replace('test','other')}"></div></div>
      <div class="phone">0890001234</div></div>`);
    const data=await read('detail');
    assert.equal(data.status,'ok');assert.equal(data.description,desc);assert.match(data.location,/Бургас/);
    assert.equal(data.price,120000);assert.equal(data.area,75);assert.deepEqual(data.photos,[[photo],[photo],[bazarPhoto],[aloPhoto]][i]);
    assert.equal(data.phone,i?'':'0880001234');assert.equal(data.canReveal,i!==0);
    if(i===1)assert.equal(data.sellerType,'Частно лице');
    await page.evaluate(()=>document.addEventListener('click',()=>document.body.dataset.hit='yes'));
    assert.equal((await read('reveal')).clicked,i!==0);
    assert.equal(await page.locator('body').getAttribute('data-hit'),i?'yes':null);
  }
});
test('Reject unsafe phone links, hidden controls, forms and unrelated ads',async t=>{
  const {page,read}=await fixture(t,paths[2],pages[2]);
  const a=page.locator('a.showPhone');
  for(const href of ['#','','tel:0880001234','javascript:void(0)','https://example.invalid/','/login']){
    await a.evaluate((el,v)=>el.setAttribute('href',v),href);
    assert.equal((await read('detail')).canReveal,['#',''].includes(href));
  }
  await a.evaluate(el=>{el.removeAttribute('href');el.dataset.id='88888888'});
  assert.equal((await read('reveal')).clicked,false);
  const x=await fixture(t,paths[3],`<h1>Обява</h1><div class="phone">
    <form><button>Покажи телефон</button></form><button type="submit">Покажи телефон</button>
    <a href="tel:0880001234">Покажи телефон</a><button hidden>Покажи телефон</button>
    <button aria-label="Обади се">Покажи телефон</button><button>Изпрати съобщение</button></div>`);
  assert.equal((await x.read('reveal')).clicked,false);
});
test('Stop at sign-in, challenge, consent, canonical mismatch and unsupported hosts',async t=>{
  for(const [html,status] of [['<input type=password>','login'],['<h1>Captcha</h1>','captcha'],
    ['<dialog open>Бисквитки</dialog>','consent'],['<link rel="canonical" href="/other">','unavailable']]){
    const {read}=await fixture(t,paths[3],html+pages[3]);
    assert.equal((await read('detail')).status,status);assert.deepEqual(await read('reveal'),{status,clicked:false});
  }
  const {read}=await fixture(t,paths[3].replace('www.alo.bg','www.alo.bg.invalid'),pages[3]);
  assert.equal((await read('detail')).status,'unavailable');
});
