'use strict';
// In-memory OLX-shaped documents only. No requests reach OLX, Drive or the CRM.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const readPage = require('../api/_olx-page.js');

async function test(browser) {
  const host = 'https://www.olx.bg';
  const url = host+'/d/ad/apartament-CID368-IDa1BcD.html';
  const second = host+'/d/ad/drug-CID368-IDefG2.html';
  const list = host+'/nedvizhimi-imoti/prodazhbi/apartamenti/burgas/';
  const img = 'https://frankfurt.apollo.olxcdn.com/v1/files/testA-BG/image;s=1024x768';
  const extra = 'https://ireland.apollo.olxcdn.com/v1/files/testB-BG/image;s=640x480';
  const unrelated = 'https://apollo.olxcdn.com/v1/files/other-BG/image;s=320x200';
  const page = await browser.newPage({serviceWorkers:'block',viewport:{width:920,height:700}});
  const requests = [];
  let html;
  await page.route('**/*',route=>{
    const req = route.request();
    if (req.resourceType()==='image') return route.abort();
    if (req.isNavigationRequest() && req.method()==='GET' && req.url()===html.url) {
      return route.fulfill({contentType:'text/html',body:'<!doctype html><meta charset="utf-8">'+html.body});
    }
    requests.push(req.method()+' '+req.url());
    return route.abort();
  });
  async function load(body, address=url) {
    html = {body,url:address};
    await page.goto(address);
    await page.evaluate(()=>{
      window.testClicks = [];
      document.addEventListener('click', e=>{
        e.preventDefault();
        window.testClicks.push(e.target.id);
      },true);
    });
  }
  const read = mode => page.evaluate('('+readPage.toString()+')('+JSON.stringify(mode)+')');
  const clicks = () => page.evaluate(()=>window.testClicks);
  const heading = '<div data-testid="ad_title"><h4>Двустаен от собственик</h4></div>';
  const btn = '<button type="button" id="reveal" data-testid="show-phone"><span>Покажи</span></button>';
  const basic = heading+'<ul><li>Частна</li><li>Квадратура: 62 кв.м</li></ul>';
  try {
    await load(`<div data-testid="offer_title"><h4>Двустаен апартамент от собственик</h4></div>
      <nav><ol data-testid="breadcrumbs"><li data-testid="breadcrumb-item"><a href="/nedvizhimi-imoti/prodazhbi/apartamenti/shumen/">Апартаменти - Шумен</a></li></ol></nav>
      <div data-testid="map-aside-section"><p>Локация</p></div>
      <p data-testid="trader-title">Потребител</p>
      <section data-testid="ad-parameters-container"><p>Частна</p><p>Квадратура: 62 кв.м</p></section>
      <div data-cy="ad_description">Продава се от собственик</div>`);
    const publicAd=await read('detail');
    assert.equal(publicAd.title,'Двустаен апартамент от собственик');
    assert.equal(publicAd.location,'гр. Шумен');
    assert.equal(publicAd.sellerType,'Частна');
    assert.equal(publicAd.area,'62 кв.м');
    await load(`<div data-testid="listing-grid">
      <article data-cy="l-card"><a href="${url}?reason=new#foo">От собственик</a> <a href="${url}">Бургас</a></article>
      <article data-cy="l-card"><a href="${second.slice(host.length)}">Агенция</a></article>
      <article data-cy="l-card" hidden><a href="/d/ad/scam-IDe31.html">Друга</a></article>
      <a href="https://ads.example/d/ad/agent-IDaaa.html">С реклама</a>
      <a href="https://www.olx.bg.example/d/ad/fake-IDbba.html">Измама</a>
      <a href="/account/login/">Влез</a>
      <section data-cy="ad-recommendations"><a href="/d/ad/rec-IDr92.html">Още</a></section>
    </div>`, list);
    assert.deepEqual(await read('list'),{status:'ok',links:[url,second],hints:['От собственик Бургас','Агенция']});
    assert.equal((await read('reveal')).clicked,false);
    await load(`${basic}
      <section data-cy="ad_description"><h3>Описание</h3><div>Продавам лично.</div></section>
      <div data-testid="map-aside-section"><p>Локация</p><p>гр. Бургас, Център</p><p>Област Бургас</p></div>
      <div data-testid="ad-price-container"><h3>85 000 €</h3>Договаряне</div>
      <div data-cy="adPhotos-swiperSlide"><img src="${img.replace('1024x768','320x200')}"></div>
      <div data-testid="ad-gallery"><img src="https://apollo.olxcdn.com.example/v1/files/fake/image"></div>
      <div data-testid="seller_card"><img src="${unrelated}"></div>
      <section data-cy="ad-recommendations"><li>Бизнес</li><img data-testid="swiper-image" src="${unrelated}">
        <div data-testid="ad-contact-phone"><a href="tel:0800000000">0800000000</a></div>
      </section>
      <script type="application/ld+json">${JSON.stringify({'@graph':[
        {'@type':'Apartment',url:second,image:unrelated},{'@type':'Product',image:unrelated},
        {'@type':'Product',offers:{url},image:[img,{url:extra}]}
      ]})}</script>
      <script type="application/ld+json">broken</script>
      <div style="height:900px"></div>
      <div data-testid="ad-contact-phone" id="contact">xxx xxx xxx ${btn}</div>`);
    const info = await read('detail');
    assert.deepEqual(info,{status:'ok',title:'Двустаен от собственик',description:'Продавам лично.',
      location:'гр. Бургас, Център',area:'62 кв.м',sellerType:'Частна',price:'85 000 €',
      photos:[img,extra],phone:'',canReveal:true});
    assert.deepEqual(await clicks(),[]);
    await page.evaluate(()=>document.querySelector('#reveal').addEventListener('click',()=>{
      document.querySelector('#contact').innerHTML='<a href="tel:+359800000000">+359 800 000 000</a>';
    }));
    assert.deepEqual(await read('reveal'),{status:'ok',clicked:true});
    assert.equal((await read('detail')).phone,'+359800000000');
    assert.equal((await read('reveal')).clicked,false);
    assert.deepEqual(await clicks(),['reveal']);
    await load(heading+'<div data-testid="phones-container">088 000 00 00</div><ul><li>Бизнес</li></ul>');
    assert.equal((await read('detail')).phone,'0880000000');
    assert.equal((await read('detail')).sellerType,'Бизнес');
    await load(heading+`<section><p>Локация</p><p>гр. Шумен, Център</p><p>Област Шумен</p></section>
      <section data-cy="ad-params"><p>Частна</p><p>Квадратура: 78 кв.м</p></section>
      <div data-testid="trader-title">Професионален продавач</div>
      <a href="tel:0880000000" data-testid="phone-number">Позвъни</a>
      <div data-testid="ad-contact-phone">${btn}</div>`);
    const conflicting = await read('detail');
    assert.equal(conflicting.area,'78 кв.м');
    assert.equal(conflicting.location,'гр. Шумен, Център');
    assert.equal(conflicting.sellerType,'Бизнес');
    assert.equal(conflicting.phone,'0880000000');
    assert.equal((await read('reveal')).clicked,false);
    assert.deepEqual(await clicks(),[]);
    await load(basic+'<button id="desktop" data-testid="show-phone">Позвъни</button>');
    assert.deepEqual(await read('reveal'),{status:'ok',clicked:true});
    assert.deepEqual(await clicks(),['desktop']);
    await page.evaluate(()=>document.querySelector('#desktop').textContent='Обади се');
    const point=await read('point');
    assert.ok(point.pointer.x>0&&point.pointer.y>0);
    assert.deepEqual(await clicks(),['desktop']);
    assert.deepEqual(await read('reveal'),{status:'ok',clicked:true});
    await page.evaluate(()=>Object.defineProperty(navigator,'maxTouchPoints',{value:1}));
    assert.equal((await read('reveal')).clicked,false);
    assert.deepEqual(await clicks(),['desktop','desktop']);

    await load(`${heading}<section data-cy="ad_description"><ul><li>Частна</li></ul>
      <div data-testid="phones-container">0800000000</div>${btn}</section>
      <div data-testid="ad-contact-phone"><a href="tel:0800000000">08******00</a></div>
      <button>Покажи</button><button>Позвъни</button>
      <div data-testid="ad-contact-phone"><button>Позвъни</button></div>
      <button data-testid="show-phone" data-action="call">Позвъни</button>
      <button data-testid="show-phone" aria-label="Обади се">Покажи</button>
      <button data-testid="show-phone" disabled>Покажи</button>
      <a href="tel:000">${btn}</a><form>${btn}</form><div hidden>${btn}</div>
      <button data-testid="show-phone" type="submit">Покажи</button>
      <button data-testid="show-phone" onclick="return false">Покажи</button>
      <div style="opacity:0">${btn}</div>
      <section data-cy="ad-recommendations">${btn}</section>`);
    const blocked = await read('detail');
    assert.equal(blocked.phone,'');
    assert.equal(blocked.sellerType,'');
    assert.equal(blocked.canReveal,false);
    assert.deepEqual(blocked.photos,[]);
    assert.equal((await read('reveal')).clicked,false);
    assert.deepEqual(await clicks(),[]);
    await load(basic+btn+'<div style="position:fixed;inset:0;background:#eee"></div>');
    assert.equal((await read('reveal')).clicked,false);
    assert.deepEqual(await clicks(),[]);
    for (const [status,markup,address] of [
      ['consent','<div id="onetrust-banner-sdk">Бисквитки</div>'],
      ['login','<dialog open>Влез в OLX</dialog>'],
      ['captcha','<h1>Проверете дали не сте робот</h1>'],
      ['unavailable','<link rel="canonical" href="'+second+'">'],
      ['unavailable','','https://www.olx.bg.example/d/ad/fake-IDabc.html'],
      ['unavailable','',list]
    ]) {
      await load(basic+btn+markup,address);
      assert.equal((await read('detail')).status,status);
      assert.deepEqual(await read('reveal'),{status,clicked:false});
      assert.deepEqual(await clicks(),[]);
    }
    assert.deepEqual(requests,[]);
    console.log('PASS OLX public list, detail, photo scope, consent/login, reveal and dial safeguards (offline Chromium)');
  } finally { await page.close(); }
}

(async()=>{
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});
  try { await test(browser); } finally { await browser.close(); }
})().catch(err=>{console.error(err);process.exitCode=1;});
