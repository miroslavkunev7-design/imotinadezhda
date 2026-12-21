'use strict';

// Runs as one synchronous function in the document. No network, app state,
// form values, storage or scripts other than public listing metadata.
function readPage(mode) {
  const stop = status => mode === 'list' ? {status, links:[], hints:[]} :
    (mode === 'reveal'||mode === 'point') ? {status, clicked:false} : {status, title:'', description:'',
      location:'', sellerType:'', price:'', area:'', photos:[], phone:'', canReveal:false};
  if (!['list','detail','reveal','point'].includes(mode) || window.top !== window ||
      !['https://www.olx.bg','https://olx.bg'].includes(location.origin) ||
      !document.body || new URL(location.href).username || new URL(location.href).password) return stop('unavailable');

  const all = (selector, root=document) => Array.from(root.querySelectorAll(selector));
  const compact = s => (s || '').replace(/\s+/gu,' ').trim();
  const text = el => compact(el?.innerText);
  const visible = el => !!el && el.isConnected && !el.closest('[hidden],[inert],[aria-hidden=true]') &&
    el.getClientRects().length > 0 && el.checkVisibility({opacityProperty:true,visibilityProperty:true});
  const ignored = 'nav, footer, [data-cy="ad-recommendations"], [data-testid*="recommendation"], [data-testid*="similar-ads"], [data-testid="other-ads"]';
  const excluded = ignored + ', [data-cy="l-card"], [data-testid="l-card"], [data-testid="listing-grid"]';
  const first = selector => all(selector).find(el=>!el.closest(excluded) && visible(el));
  const dialog = all('dialog[open],[role=dialog],[aria-modal=true]').filter(visible).map(text).join(' ');
  const notice = document.title + ' ' + text(first('h1')) + ' ' + dialog;
  if (first('#challenge-running,#challenge-form,iframe[src*="captcha" i]:not([src*="size=invisible"]),[data-testid="captcha"]') ||
      /captcha|just a moment|verify you are human|не сте робот|не си робот|проверка за робот|потвърдете, че сте човек/i.test(notice)) return stop('captcha');
  if (first('#onetrust-banner-sdk,#onetrust-pc-sdk,[data-testid="cookie-banner"],[data-testid="cookie-consent"]') ||
      /бисквитки|cookies?\b/i.test(dialog)) return stop('consent');
  if (/^\/(?:account\/login|login|auth|myaccount)(?:\/|$)/i.test(location.pathname) ||
      first('input[type=password],[data-testid="login-modal"]') ||
      /влез(?:те)? (?:в|със?) |вход в (?:olx|профил)|log in to|sign in to/i.test(dialog)) return stop('login');
  if (/обявата (?:вече )?(?:не е активна|е изтекла|е деактивирана|е изтрита|не съществува)|страницата не е намерена|access denied|too many requests/i.test(notice)) return stop('unavailable');

  const ad = raw => {
    if (!raw) return '';
    try {
      const u = new URL(raw,location.href);
      if (u.origin===location.origin && !u.username && !u.password &&
          /^\/d\/ad\/[a-z0-9_-]+-ID[a-z0-9]{3,18}\.html$/i.test(u.pathname)) return u.origin+u.pathname;
    } catch {}
    return '';
  };
  const current = ad(location.href);
  if (mode==='list') {
    if (current) return stop('unavailable');
    const links = new Map();
    for (const a of all('[data-cy="l-card"] a[href], [data-testid="l-card"] a[href], [data-testid="listing-grid"] a[href], a[data-cy="l-card"][href], [data-testid="ad-card-title"] a[href]')) {
      const href = ad(a.href);
      if (href && !a.closest(ignored) && visible(a)) {
        const hint = text(a.closest('[data-cy="l-card"],[data-testid="l-card"],article') || a).slice(0,600);
        if (!links.has(href) || links.get(href).length<hint.length) links.set(href,hint);
      }
      if (links.size===120) break;
    }
    return {status:links.size || first('[data-testid="listing-grid"],[data-testid="no-results"],[data-cy="empty-state"]') ? 'ok' : 'unavailable',
      links:[...links.keys()], hints:[...links.values()]};
  }
  const canonical = document.querySelector('link[rel="canonical"]');
  if (!current || (canonical && ad(canonical.href)!==current)) return stop('unavailable');

  const descSelector = '[data-cy="ad_description"],[data-testid="ad_description"],[data-testid="ad-description"],[itemprop="description"]';
  const invalid = excluded+', '+descSelector;
  const contacts = '[data-testid="ad-contact-phone"],[data-testid="phones-container"],[data-testid="phone-number"],[data-testid="ad-contact-bar"]';
  function readPhone() {
    for (const block of all(contacts)) {
      if (!visible(block) || block.closest(invalid)) continue;
      const anchors = block.matches('a[href^="tel:" i]') ? [block] : all('a[href^="tel:" i]',block);
      for (const tel of anchors) {
        if (!visible(tel) || tel.closest(invalid) || /[xх*•]{2,}/i.test(text(tel))) continue;
        const n = tel.getAttribute('href').slice(4).replace(/[\s().-]/g,'');
        if (/^(?:\+359|00359|0)[2-9]\d{6,8}$/.test(n)) return n;
      }
      const found = text(block).match(/(?:^|[^\d+*])((?:\+359|00359|0)[\s().-]*[2-9](?:[\s().-]*\d){7,8})(?!\d|[\s()-]*[\d*xх])/iu);
      if (found) return found[1].replace(/[\s().-]/g,'');
    }
    return '';
  }
  const phone = readPhone();
  // Only a known reveal button, never a dial link, a form or arbitrary page text.
  const selectors = 'button[data-testid="show-phone"],button[data-testid="ad-contact-phone"],[data-testid="ad-contact-phone"] button,[data-testid="phones-container"] button';
  function safeButton(b) {
    if (!visible(b) || b.form || b.closest(invalid+', a, form, [role=link], [href], [onclick], [aria-disabled=true], [inert], [data-tel], [data-phone], [data-href], [data-action=call i]') ||
        b.matches(':disabled,[form],[formaction],[type=submit i],[type=reset i],[popovertarget],[commandfor]') ||
        b.querySelector('a, [href], [role=link], [onclick], input, button') || getComputedStyle(b).pointerEvents==='none') return false;
    // On the isolated desktop OLX also labels its show-phone control „Позвъни“.
    // On touch/mobile devices this wording could invoke a dialer.
    const desktopReveal = b.matches('button[data-testid="show-phone"]') &&
      !navigator.maxTouchPoints && !navigator.userAgentData?.mobile && !/mobile|android|iphone/i.test(navigator.userAgent) &&
      !b.closest('[data-action]');
    const allowed = label => /^(?:покажи(?: (?:телефона?|номера?|телефонния номер|телефонен номер))?(?: покажи)?|show (?:phone|number|phone number))$/iu.test(label) ||
      (desktopReveal && /^(?:позвъни|обади се)$/iu.test(label) && /^(?:позвъни|обади се)$/iu.test(text(b)));
    return allowed(text(b)) && ['aria-label','title'].every(k=>!b.getAttribute(k) || allowed(compact(b.getAttribute(k))));
  }
  const reveal = !phone && all(selectors).find(safeButton);
  if (mode==='reveal'||mode==='point') {
    if (!reveal) return stop('ok');
    reveal.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
    const r = reveal.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
    if (!hit || !reveal.contains(hit) || !safeButton(reveal) || ad(location.href)!==current) return stop('unavailable');
    if(mode==='point')return {status:'ok',pointer:{x:(r.left+r.width/2)/innerWidth,y:(r.top+r.height/2)/innerHeight}};
    reveal.click();
    return {status:'ok',clicked:true};
  }

  const title = text(first('[data-testid="offer_title"],[data-testid="ad_title"],[data-testid="ad-title"],[data-cy="ad_title"]') || first('h1'));
  const description = (first(descSelector)?.innerText || '').trim().replace(/^Описание\s*\n+/iu,'').trim().slice(0,18000);
  const price = text(first('[data-testid="ad-price-container"] h3,[data-testid="ad-price"]') || first('[data-testid="ad-price-container"]'));
  const map = first('[data-testid="ad-location"]') || first('[data-testid="map-aside-section"],[data-cy="ad-location"]');
  const locationHeading = !map && all('p,h2,h3,h4,h5').find(el=>!el.closest(invalid) && visible(el) && text(el)==='Локация');
  const locationBox = map || locationHeading?.parentElement;
  const breadcrumb=all('[data-testid="breadcrumb-item"] a[href]').find(el=>{
    if(!visible(el)||el.closest(invalid.replace('nav, ','')))return false;
    const url=new URL(el.href,location.href);
    return url.origin===location.origin && /^\/nedvizhimi-imoti\/prodazhbi\/apartamenti\/(?:shumen|burgas)\/$/.test(url.pathname);
  });
  const city=breadcrumb?(breadcrumb.pathname.endsWith('/shumen/')?'гр. Шумен':'гр. Бургас'):'';
  const address = (locationBox?.innerText || '').split(/\n/).map(compact).find(s=>/^(?:гр\.|град |с\.|село )/iu.test(s)) ||
    (map?.matches('[data-testid="ad-location"]') ? text(map) : '') || city;
  const params = all('li,[data-testid="ad-parameters-container"] p,[data-cy="ad-params"] p,[data-testid="ad-params"] p,[data-testid="ad-parameters"] p,[data-testid="seller-type"],[data-testid="ad-parameter"],[data-cy="ad-parameters"] p')
    .filter(el=>!el.closest(invalid) && visible(el)).map(text);
  const sellerType = (/професионал|бизнес|фирма|агенция|търговец/i.test(text(first('[data-testid="trader-title"]'))) ? 'Бизнес' : '') ||
    params.find(t=>/^(бизнес|фирма|агенция)$/iu.test(t)) ||
    params.find(t=>/^(частна|частно лице)$/iu.test(t)) || '';
  const area = (params.find(t=>/^Квадратура\s*:/iu.test(t)) || '').replace(/^Квадратура\s*:\s*/iu,'');

  const pictures = new Map();
  function photo(src) {
    try {
      const u = new URL(src);
      if (u.protocol!=='https:' || u.port || u.username || u.password || u.search || u.hash ||
          !/^(?:(?:(?:frankfurt|ireland)\.)?apollo\.olxcdn\.com|img\d*\.olx\.bg)$/.test(u.hostname) ||
          !/^\/(?:v\d+\/files\/[^/]+\/image(?:;|$)|images\/[^/]+)/i.test(u.pathname)) return;
      const key = u.origin + u.pathname.split(';')[0];
      const width = Number(/;s=(\d+)x/.exec(u.pathname)?.[1] || 0);
      if (!pictures.has(key) || pictures.get(key).width<width) pictures.set(key,{url:u.href,width});
    } catch {}
  }
  for (const img of all('[data-testid="ad-photo"] img,img[data-testid="ad-photo"],[data-cy="adPhotos-swiperSlide"] img,[data-testid="image-galery-container"] img,[data-testid="ad-gallery"] img,img[data-testid="swiper-image"]')) {
    if (img.closest(invalid+', [data-testid="seller_card"], [data-testid="ad-contact-bar"]')) continue;
    const link = img.closest('a[href]');
    if (!link || ad(link.href)===current) {
      photo(img.currentSrc || img.src);
      if (img.dataset.src) photo(img.dataset.src);
    }
  }
  for (const tag of all('script[type="application/ld+json"]')) {
    if (tag.textContent.length>250000) continue;
    try {
      const data = JSON.parse(tag.textContent);
      for (const item of [].concat(data?.['@graph'] || data)) {
        if (!['Product','Apartment','RealEstateListing','Offer','Accommodation'].includes(item?.['@type']) ||
            ad(item.url || item['@id'] || item.offers?.url)!==current) continue;
        for (const image of [].concat(item.image || [])) photo(typeof image==='string' ? image : image?.contentUrl || image?.url);
      }
    } catch {}
  }
  return {status:title?'ok':'unavailable', title:title.slice(0,320), description, location:address.slice(0,240), sellerType, price, area,
    photos:[...pictures.values()].slice(0,40).map(x=>x.url), phone, canReveal:!!reveal};
}

module.exports = readPage;
module.exports.readPage = readPage;
