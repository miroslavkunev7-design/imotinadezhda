'use strict';
// Direct ad routes only. Keep the opaque part of the id case-sensitive.
const sites = {
 'www.olx.bg':     ['', /^\/d\/ad\/[a-z0-9_-]+-ID([a-z0-9]{3,18})\.html$/i],
 'www.imot.bg':    ['imot', /^\/obiava-([0-9][a-z][0-9]{8,20})(?:-[a-z0-9-]+)?$/i],
 'imoti.info':     ['info', /^\/obiava\/(\d{6,11})(?:[-/][a-z0-9-]+)?$/i],
 'bazar.bg':       ['bazar', /^\/obiava-(\d{6,11})(?:\/[a-z0-9-]+)?$/i],
 'www.alo.bg':     ['alo', /^\/(?:[a-z0-9-]+-)?(\d{6,10})$/i]
};
const cities={'Шумен':'shumen','Бургас':'burgas'};
function list(site,city,page=1) {
 if(!Object.hasOwn(sites,site)||!Object.hasOwn(cities,city)||!Number.isInteger(page)||page<1||page>20) return null;
 const slug=cities[city];
 const path={
  'www.olx.bg':'/nedvizhimi-imoti/prodazhbi/apartamenti/'+slug+'/q-'+encodeURIComponent(slug==='shumen'?'от-собственик':'собственик-продава')+'/',
  'www.imot.bg':'/obiavi/prodazhbi/grad-'+slug,
  'imoti.info':'/prodazhbi/grad-'+slug+'/apartamenti',
  'bazar.bg':'/obiavi/prodazhba-apartamenti/'+slug,
  'www.alo.bg':'/obiavi/imoti-prodajbi/apartamenti-stai/?'+(slug==='burgas'?'location_ids=300&region_id=2':'location_ids=5191&region_id=26')+'&q='+encodeURIComponent('собственик')
 }[site];
 const u=new URL('https://'+site+path);
 if(page>1){
  if(site==='www.imot.bg')u.pathname+='/p-'+page;
  else if(site==='imoti.info')u.pathname+='/page-'+page;
  else u.searchParams.set('page',page);
 }
 return u.href;
}
function direct(link,site){
 if(!Object.hasOwn(sites,site)||typeof link!=='string'||link.length>1500||/[\s\\]/.test(link))return null;
 try{
  const u=new URL(link);
  if(u.origin!=='https://'+site||u.username||u.password||u.pathname.length>460)return null;
  const path=u.pathname.replace(/\/$/,'');
  const [prefix,re]=sites[site], m=path.match(re);
  return m?{site,id:prefix+m[1],url:u.origin+path}:null;
 }catch{return null;}
}
const owner=/(?:^|[^а-я])(?:собственик(?:ът|а)?\s+(?:продава|съм)|(?:директно\s+)?от\s+(?:самия\s+)?собственик(?:а|ът)?|продавам\s+(?:личния|собствения)\s+си|продавам\s+(?:личен|собствен)\s+апартамент|като\s+собственик|аз\s+съм\s+собственик)(?=$|[^а-я])/i;
const intermediary=/(?:агенци[яи]|посредник|посреднич|[а-яa-z-]+\s+имоти\s+(?:предлага|продава)|брокер|консултант|ексклузивни\s+права|предлагаме|от\s+(?:инвеститор|строител)|инвеститор\s+продава|не\s+(?:съм\s+|е\s+)?(?:от\s+)?собственик|търс[яим]+\s+(?:апартамент|да куп)|real\s+estate|realtor)/i;
const apartment=/(?:апартамент|гарсониер|мезонет|(?:едно|дву|двойно|три|четири|много|[1-6][- ]?)ста(?:ен|йно|йни|йния)|[1-4]\s*\+\s*1)/i;
const notSale=/(?:под наем|отда[вм]|дава\s+наем|за\s+наем|нощувк|краткосроч|търс[иям]|поднаем|продаден|купувам|заменям|неактивна обява|обявата е (?:изтекла|неактивна|изтрита))/i;
const clean=(s,n)=>typeof s==='string'?s.replace(/[\x00-\x1f\x7f\u200b-\u200f\u202a-\u202e\u2066-\u2069\s]+/g,' ').trim().slice(0,n):'';
function rank(data,site){
 const seen=new Map();
 (Array.isArray(data.links)?data.links:[]).slice(0,600).forEach((link,i)=>{
  const ad=direct(link,site);if(!ad)return;
  const t=clean(data.hints?.[i],600)+' '+ad.url.replace(/-/g,' ');
  const points=(owner.test(t)||/sobstvenik/i.test(t)?12:0)+(/частн[оа]/i.test(t)?3:0)+(apartment.test(t)?1:0)-(/агенция|бизнес|брокер|агенциите|imoti |real estate/i.test(t)?5:0);
  if(!seen.has(ad.id)||seen.get(ad.id).points<points)seen.set(ad.id,{...ad,points});
 });
 return [...seen.values()].sort((a,b)=>b.points-a.points).slice(0,60).map(a=>a.url);
}
function phone(input){
 const raw=clean(input,100).replace(/^tel:/i,'').replace(/[\s()-]/g,'').replace(/^(?:00359|\+359|359)0?/,'0');
 return /^0(?:8[789]\d{7}|98\d{7}|2\d{7}|[3-7]\d{7})$/.test(raw)&&!/(\d)\1{6}/.test(raw)?raw:'';
}
function amount(s,area=false){
 if(typeof s==='number')return Number.isFinite(s)&&s>0?s:0;
 const t=clean(s,200).replace(/(\d)[\s.](?=\d{3}(?:\D|$))/g,'$1');
 const m=t.match(area?/(\d{1,4}(?:[.,]\d+)?)\s*(?:кв\.?\s*м|м²|m²|м2|m2|$)/i:/(\d{1,9}(?:[.,]\d{1,2})?)\s*(?:€|EUR|евро|$)/i);
 return m?Number(m[1].replace(',','.')):0;
}
function qualify(ad,city,d){
 if(!Object.hasOwn(cities,city))return null;
 const title=clean(d.title,220),description=clean(d.description,16000),location=clean(d.location,350),seller=clean(d.sellerType,150);
 const content=title+' '+description;
 if([title,description].some(x=>/(?:^|\s)(?:не|нито)\s+(?:(?:се продава|е|съм)\s+)?(?:директно\s+)?(?:от\s+)?собственик/i.test(x)))return null;
 const place=location.replace(/(?:област|обл\.)\s*(?:Шумен|Бургас)/ig,'').trim();
 if(!title||!description||!new RegExp('(?:^|[^а-я])'+city+'(?=$|[^а-я])','i').test(place)||
    /(?:^|[\s,])(?:село|с\.|община|к\.к\.)\s*\S/i.test(place)||
    [...place.matchAll(/(?:^|[\s,])(?:гр\.|град)\s*([а-я]+)/gi)].some(m=>m[1].toLowerCase()!==city.toLowerCase()))return null;
 if(!apartment.test(title)||notSale.test(title)||/етаж от къща|продава (?:гараж|земя|парцел|къща)|заменя|стая под наем/i.test(title)||
    /(?:агенци|брокер|бизнес|професионал|фирма|посредник|строител|инвеститор|business)/i.test(seller))return null;
 const claim=content.replace(/(?:без|моля,?\s*)\s*(?:агенции|брокери|посредници)(?: и (?:агенции|брокери|посредници))?|(?:агенции|брокери|посредници)\s+(?:да\s+)?не\s+(?:звънят|ми звънят|се обаждат|ме търсят|ме безпокоят)/gi,'');
 const proof=claim.match(owner)?.[0]?.trim()||(/^собственик$/i.test(seller)?seller:'');
 if(!proof||intermediary.test(claim)||/наем\s+на|отдавам под наем|отдава се под наем|купувам|обявата е (?:неактивна|изтрита|изтекла)/i.test(claim))return null;
 const hood=clean(place.replace(/^(?:гр\.\s*|град\s*)?(Шумен|Бургас)(?:\s*,?\s*)/i,''),80);
 return {...ad,city,hood:hood!==place&&/^[а-яa-z0-9 .-]{2,64}$/i.test(hood)?hood:'',title,description,ownerEvidence:proof,price:amount(d.price),area:amount(d.area,true),deal:'sale',phone:phone(d.phone),photos:d.photos};
}
function allowedAsset(site,host){
 if(!Object.hasOwn(sites,site))return false;
 if(host===site)return true;
 if(site==='www.olx.bg')return /^(?:[a-z0-9-]+\.)*(?:olxcdn\.com|olx\.bg|olx\.com|olxgroup\.com)$/.test(host);
 if(site==='www.alo.bg')return /^(?:[a-z0-9-]+\.)*alo\.bg$/.test(host);
 return /^(?:[a-z0-9-]+\.)*(?:focus\.bg|imot\.bg|imoti\.info|bazar\.bg)$/.test(host);
}
function photoUrl(raw,site){
 try{
  if(typeof raw!=='string'||raw.length>1800)return null;
  const u=new URL(raw);
  if(u.protocol!=='https:'||u.port||u.username||u.password||!allowedAsset(site,u.hostname)||
     /(?:^|[./_-])(?:logo|avatar|placeholder|banner|no-?photo|no-?image|userpic|profile|default|blank|pixel|icon)(?:$|[./_-])/i.test(u.pathname)||
     !(/\.(?:png|webp|jpe?g)$/i.test(u.pathname)||/\/images?(?:\/|;|$)/i.test(u.pathname)))return null;
  u.hash='';return u.href;
 }catch{return null;}
}
module.exports={list,direct,rank,qualify,phone,allowedAsset,photoUrl};
