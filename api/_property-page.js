'use strict';
// Serialized into a top-level browser document. Read rendered public ad fields
// only. The caller makes the owner decision before requesting a reveal.
function readPage(mode) {
  const stop=status=>mode==='list'?{status,links:[],hints:[]}:(mode==='reveal'||mode==='point')?{status,clicked:false}:
    {status,title:'',description:'',location:'',sellerType:'',price:0,area:0,photos:[],phone:'',canReveal:false};
  const site=location.hostname, pattern={
    'www.imot.bg':/^\/obiava-([0-9][a-z][0-9]{8,20})(?:-[a-z0-9-]+)?$/i,
    'imoti.info':/^\/obiava\/(\d{6,11})(?:[-/][a-z0-9-]+)?$/i,
    'bazar.bg':/^\/obiava-(\d{6,11})(?:\/[a-z0-9-]+)?$/i,
    'www.alo.bg':/^\/(?:[a-z0-9-]+-)?(\d{6,10})$/i
  }[site];
  if(!(pattern instanceof RegExp)||window!==window.top||!document.body||location.origin!=='https://'+site||
    location.username||location.password||!['list','detail','reveal','point'].includes(mode))return stop('unavailable');
  const all=s=>Array.from(document.querySelectorAll(s));
  const compact=s=>(s||'').replace(/\s+/gu,' ').trim();
  const skip='footer,nav,[hidden],[inert],.relatedObiavi,.similarMoreList,app-similar,[class*=recommend i],[class*=similar i],.other-ads,.otherAds,.myNote';
  const visible=e=>e&&!e.closest(skip+',[aria-hidden=true]')&&e.getClientRects().length&&
    e.checkVisibility({opacityProperty:true,visibilityProperty:true});
  const first=s=>all(s).find(visible);
  const field=s=>compact(first(s)?.innerText);
  const modal=all('dialog[open],[role=dialog],[aria-modal=true]').filter(visible).map(e=>e.innerText).join(' ');
  const notice=compact(document.title+' '+field('h1')+' '+modal);
  if(first('#challenge-running,#challenge-form,iframe[src*="captcha" i]:not([src*="size=invisible"]),.g-recaptcha')||
    /captcha|just a moment|verify you are human|не сте робот|проверка за робот|потвърдете, че сте човек/i.test(notice))return stop('captcha');
  if(first('#onetrust-banner-sdk,.fc-consent-root .fc-dialog,.cookie-consent,#cookie-banner')||
    /бисквитки|cookies?\b/i.test(modal))return stop('consent');
  if(first('input[type=password]')||/^\/(?:vhod|login|auth)(?:\/|$)/i.test(location.pathname)||
    /влез(?:те)? в профил|вход в профил|sign in to/i.test(modal))return stop('login');
  if(/обявата (?:вече )?(?:не е активна|е изтекла|е деактивирана|е изтрита|не съществува)|страницата не е намерена|access denied|too many requests/i.test(notice))return stop('unavailable');
  function ad(raw) {
    try {
      const u=new URL(raw,location.href),path=u.pathname.replace(/\/$/,''),id=pattern.exec(path)?.[1];
      if(id&&u.origin===location.origin&&!u.username&&!u.password&&path.length<=220)return {id,url:u.origin+path};
    } catch {}
  }
  const current=ad(location.href);
  if(mode==='list'){
    if(current)return stop('unavailable');
    const found=new Map();
    for(const a of all('a[href]')){
      const row=ad(a.href);
      if(!row||!visible(a))continue;
      const hint=compact(a.innerText).slice(0,320),prior=found.get(row.id);
      if(!prior||hint.length>prior.hint.length)found.set(row.id,{url:row.url,hint});
      if(found.size===120)break;
    }
    const items=[...found.values()];
    return {status:items.length||/няма (?:намерени |активни )?(?:обяви|резултати)/i.test(document.body.innerText)?'ok':'unavailable',
      links:items.map(x=>x.url),hints:items.map(x=>x.hint)};
  }
  const canonical=document.querySelector('link[rel=canonical]');
  if(!current||canonical&&ad(canonical.href)?.id!==current.id)return stop('unavailable');
  const imot=site==='www.imot.bg',info=site==='imoti.info',bazar=site==='bazar.bg',alo=site==='www.alo.bg';
  const spec=imot?[
    '.advHeader .title','.moreInfo .text','.advHeader .location','.adPrice .cena','.adParams',
    '.dealer2023 .type,.galleryInfo .params,.contactsBox .dealer .name','.contactsBox .phone,.dealer2023 .infoBox .phone','#rezon-gallery img.carouselimg'
  ]:info?[
    '.zaglavie h1','.obiava .description .text','.obiava .location p','.obiava .price','.obiava .parameters',
    '.advertiserBox .broker,.rightPanel .broker','.advertiserBox .phone,.contactForm .phone','.obiava .carousel.pic img,.obiava .static.pic img,.obiava .item.photos img'
  ]:bazar?[
    'h1.adName [itemprop=name]','.bObiavaItem .text','.adPlace .location','.adPrice .price','.adParameters',
    '.adSeller .sellerType,.adSeller .business','.adConnectButtonPhone,.adSeller .phone','.mpic .gallery-element img.picture'
  ]:[
    'h1','[itemprop=description],.ad-description,#ad_description','[itemprop=address],.ad-location',
    '.ad-price,.price','.ad-params','.seller-type,.advertiser-type','.ad-contact,.contact-phone,.showPhone,.phone,[itemprop=telephone]',
    '.gallery img,#gallery img,[class*=gallery i] img,[itemprop=image],.swiper-slide img'
  ];
  const [heading,desc,place,cost,params,seller,contacts,gallery]=spec;
  let title=field(heading)||field('h1');
  if(!title)return stop('unavailable');
  const body=alo?document.body.innerText.split(/подобни обяви|други обяви от|препоръчани обяви/i)[0].slice(0,24000):'';
  const after=label=>compact(body.match(new RegExp('(?:^|\\n)\\s*'+label+'\\s*:?\\s*([^\\n]+)','i'))?.[1]);
  const type=bazar?field('.adParameters .productInfo .span8'):after('Вид на имота');
  if(type&&/апартамент|стаен|мезонет|гарсониера/i.test(type)&&!/апартамент|стаен|мезонет|гарсониера/i.test(title))
    title+=' · '+type;
  const address=field(place)||after('Местоположение');
  const description=(first(desc)?.innerText||body.split(/\n\s*Описание\s*:?\s*\n/i)[1]?.split(/\n\s*Контакт с подателя/i)[0]||'').trim().slice(0,18000);
  const labels=all(seller).filter(visible).map(e=>compact(e.innerText)).join(' ');
  const sellerType=/агенция|фирма|брокер|бизнес|\b(?:ltd|estate)\b|(?:^|\s)(?:е?оод|е?ад)(?:\s|$)/iu.test(labels)?'Агенция':
    /частно лице|физическо лице/i.test(labels)?'Частно лице':/собственик/i.test(labels)?'Собственик':'';
  const attrs=field(params)||after('Квадратура');
  const amount=field(cost)||after('Цена');
  const price=Number(amount.match(/^(?:цена(?: на имота)?\s*:?\s*)?(\d{1,3}(?:[ .]\d{3})+|\d{1,9})([.,]\d{1,2})?\s*(?:€|EUR|евро)(?!\s*\/)/i)
    ?.slice(1).map((part,i)=>i?part?.replace(',','.'):part.replace(/[ .]/g,'')).join(''))||0;
  const area=Number(attrs.match(/(?:^|[^\d.,])(\d{1,5}(?:[.,]\d{1,2})?)\s*(?:кв\.?\s*м|[mм][²2])/i)?.[1]?.replace(',','.'))||0;
  const photos=new Set();
  for(const img of all(gallery)){
    if(img.tagName!=='IMG'||img.closest(skip+',.thumbnail-gallery,.smallPicturesGallery,.dealer,.adSeller'))continue;
    const link=img.closest('a[href]');
    if(link&&ad(link.href)&&ad(link.href).id!==current.id)continue;
    const src=img.dataset.srcGallery||img.dataset.src||img.currentSrc||img.src;
    if(!src)continue;
    try {
      const u=new URL(src,location.href);
      if(u.protocol!=='https:'||u.port||u.username||u.password||u.search||u.hash||!/(?:\.webp|\.jpe?g|\.png)$/i.test(u.pathname)||
        /avatar|logo|icon|banner|thumb|placeholder|nophoto/i.test(u.pathname))continue;
      if(alo?!/^(?:[a-z0-9-]+\.)*alo\.bg$/.test(u.hostname):
        bazar?!/^cdn\d+\.focus\.bg$/.test(u.hostname)||!/^\/bazar\/\w+\/pics\//.test(u.pathname):
        !/^(?:imotstatic|cdn)\d+\.focus\.bg$/.test(u.hostname)||!/^\/imot\/photosimotbg\//.test(u.pathname))continue;
      if(info&&img.alt.includes('|')&&!img.alt.includes('| '+current.id))continue;
      if(imot&&!u.pathname.includes('/'+current.id+'_'))continue;
      photos.add(u.href);
      if(photos.size===40)break;
    } catch {}
  }
  const containers=all(contacts).filter(e=>visible(e)&&!e.closest('form,.description,.moreInfo,.ad-description,[itemprop=description]'));
  function number(s){
    const digits=compact(s).match(/(?:^|[^\d+*])((?:\+359|00359|0)[ .()-]*(?:[89](?:[ .()-]*\d){8}|[2-7](?:[ .()-]*\d){7}))(?!\d|[ ()-]*[\d*ХX])/iu);
    return digits?.[1].replace(/[ .()-]/g,'')||'';
  }
  const phone=containers.map(e=>number(e.innerText)).find(Boolean)||number(description);
  function safe(b){
    const show=bazar&&b.matches('a.adConnectButtonPhone.showPhone')&&b.dataset.id===current.id&&
      [null,'','#'].includes(b.getAttribute('href'))&&!b.matches('[target],[download],[ping]');
    if(!visible(b)||b.form||b.closest('form,[role=link],[onclick],[aria-disabled=true],[disabled],[data-tel]')||
      (!show&&b.closest('a,[href]'))||b.parentElement.closest('a,[href]')||
      b.matches(':disabled,[form],[formaction],[type=submit i],[type=reset i],[popovertarget],[commandfor]')||
      b.querySelector('a,input,button,[href],[role=link],[onclick]')||getComputedStyle(b).pointerEvents==='none')return false;
    const label=compact(b.innerText),ok=/^(?:покажи|виж) (?:телефона?|номера?|телефонния номер|телефонен номер)$/iu;
    const masked=info&&b.matches('.phone span[jsaction*="click"]')&&/^\(покажи\)$/i.test(label)&&/0\d+[xх*]{2}/i.test(b.parentElement.innerText);
    const bzMask=show&&/^0\d{1,2}[xх* .]{4,15}\(покажи\)$/i.test(label);
    const desktop=e=>!navigator.maxTouchPoints&&!navigator.userAgentData?.mobile&&!/mobile|android|iphone/i.test(navigator.userAgent)&&
      e.matches('button.showPhone,button[data-testid="show-phone"],button[data-action="show-phone"],button[data-action="reveal-phone"]')&&
      !e.matches('[data-action="call"],[data-phone],[data-href],[target]')&&/^(?:обади се|позвъни)$/i.test(label);
    return (ok.test(label)||masked||bzMask||desktop(b))&&['title','aria-label'].every(k=>!b.getAttribute(k)||ok.test(compact(b.getAttribute(k)))||desktop(b)&&compact(b.getAttribute(k))===label);
  }
  const buttons=new Set(containers.flatMap(e=>[e,...e.querySelectorAll('button,[role=button],.phone span[jsaction]')]));
  const reveal=!phone&&[...buttons].find(e=>e.matches('button,[role=button],.phone span[jsaction],a.adConnectButtonPhone.showPhone')&&safe(e));
  if(mode==='reveal'||mode==='point'){
    if(!reveal)return stop('ok');
    reveal.scrollIntoView({block:'center',behavior:'instant'});
    const r=reveal.getBoundingClientRect(),hit=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
    if(!hit||!reveal.contains(hit)||!safe(reveal)||ad(location.href)?.id!==current.id)return stop('unavailable');
    if(mode==='point')return {status:'ok',pointer:{x:(r.left+r.width/2)/innerWidth,y:(r.top+r.height/2)/innerHeight}};
    reveal.click();
    return {status:'ok',clicked:true};
  }
  return {status:'ok',title:title.slice(0,320),description,location:address.slice(0,240),sellerType,price,area,photos:[...photos],phone,canReveal:!!reveal};
}
module.exports=readPage;
module.exports.readPage=readPage;
