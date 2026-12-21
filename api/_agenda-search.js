'use strict';
// Публично четене. Няма достъп до въведени адреси, профили, съобщения или Drive.
// Състоянието съдържа само напредък, отпечатъци и непотвърдени кандидати.
const {createHash}=require('node:crypto');
const hash=s=>createHash('sha256').update(String(s)).digest('hex').slice(0,20);
const sites=[
  ['www.olx.bg',/^\/d\/ad\/[a-z0-9_-]+-ID([a-z0-9]{3,18})\.html$/i],
  ['www.imot.bg',/^\/obiava-([0-9][a-z][0-9]{8,20})(?:-[a-z0-9-]+)?$/i],
  ['imoti.info',/^\/obiava\/(\d{6,11})(?:[-/][a-z0-9-]+)?$/i],
  ['bazar.bg',/^\/obiava-(\d{6,11})(?:\/[a-z0-9-]+)?$/i],
  ['www.alo.bg',/^\/(?:[a-z0-9-]+-)?(\d{6,10})$/i]
];
const places=[
  ['Шумен','shumen',26,5191],['Бургас','burgas',2,300],['Варна','varna',3,554]
];
const areas=['град','град','град','села','други градове','област','област'];
const locations=[0,1,2,0,0,1,2];
const archive='11601006';
const MAX_BYTES=2_500_000;
const own=(s,k)=>Object.prototype.hasOwnProperty.call(s,k);
function step(index,shops){
  const area=shops?0:Math.floor(index/sites.length)%areas.length;
  const source=index%sites.length;
  const [city,slug,region,id]=places[locations[area]];
  const rental=index>=sites.length*areas.length;
  const deal=rental?'naemi':'prodazhbi',urban=area<3,place=(urban?'grad-':'oblast-')+slug;
  const path=[
    '/nedvizhimi-imoti/'+deal+'/'+(shops?'magazini/':'')+(urban?'':'oblast-')+slug+'/',
    '/obiavi/'+deal+'/'+place+(shops?'/magazin':''),
    '/'+deal+'/'+place+(shops?'/magazini':''),
    '/obiavi/'+(shops?'prodazhba-magazini':rental?'naemi-imoti':'prodazhba-imoti')+'/'+slug,
    '/obiavi/'+(rental?'imoti-naemi/':'imoti-prodajbi/')+(shops?'magazini-ofisi/':'')+'?'+(urban?'location_ids='+id+'&':'')+'region_id='+region
  ][source];
  const site=sites[source][0];
  return {source,city,region:areas[area],area,rental,deal:rental?'наем':'продажба',site,base:'https://'+site+path};
}
function pageUrl(s,n){
  if(n===1)return s.base;
  if(s.source===1 || s.source===2)return s.base+(s.source===1?'/p-':'/page-')+n;
  const u=new URL(s.base);u.searchParams.set('page',String(n));return u.href;
}
function direct(link,s){
  if(typeof link!=='string'||link.length>750)return;
  try {
    const u=new URL(link,s.base);
    if(u.origin!=='https://'+s.site||u.username||u.password||u.pathname.length>180)return;
    const path=u.pathname.replace(/\/$/,'');
    const m=sites[s.source][1].exec(path);
    if(!m)return;
    // Do not retain URL parameters, phone numbers or street-address slugs.
    const slug=path.replace(m[1],'');
    if(/(?:^|[-/])(?:ul|ulitsa|bul|bulevard|blok|vh|tel|telefon|gsm)(?:-|$)|(?:359|0[2-9])[-\d]{7,}/i.test(slug))return;
    return {url:u.origin+path,id:m[1],site:s.site};
  }catch{return;}
}
function decode(s){
  const entities={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' ',euro:'€',sup2:'²',thinsp:' '};
  return String(s).replace(/&(#x[\da-f]{1,6}|#\d{1,7}|[a-z0-9]{2,9});/gi,(_,k)=>{
    if(k[0]!=='#')return own(entities,k)?entities[k]:' ';
    const n=k[1]==='x'?parseInt(k.slice(2),16):Number(k.slice(1));
    return n<=0x10ffff?String.fromCodePoint(n):' ';
  });
}
function visible(html,navigation=false){
  if(!navigation)html=html.replace(/<nav\b[^>]*>[\s\S]*?<\/nav\s*>/gi,' ');
  return html.replace(/<(script|style|template|noscript|footer|aside|svg)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,' ')
    .replace(/<([a-z]+)\b[^>]{0,800}(?:\shidden\b|aria-hidden=["']true|display\s*:\s*none)[^>]*>[\s\S]*?<\/\1\s*>/gi,' ')
    .replace(/<!--[\s\S]*?-->/g,' ');
}
const text=html=>decode(html.replace(/<[^>]{0,6000}>/g,' ')).replace(/\s+/g,' ').trim();
const attr=(tag,name)=>decode(tag.match(new RegExp('(?:^|\\s)'+name+'\\s*=\\s*["\']([^"\']{1,1200})["\']','i'))?.[1]||'');
async function publicPage(url,{signal}){
  const response=await fetch(url,{signal,method:'GET',redirect:'error',credentials:'omit',
    headers:{Accept:'text/html,application/xhtml+xml','Accept-Language':'bg'}});
  if(!response.ok||response.redirected||response.url!==url||!response.body)throw Error('http');
  const mime=response.headers.get('content-type')||'';
  if(!/^(?:text\/html|application\/xhtml\+xml)/i.test(mime)||Number(response.headers.get('content-length'))>MAX_BYTES)throw Error('format');
  const chunks=[];let size=0;
  for await (const chunk of response.body) {
    if((size+=chunk.length)>MAX_BYTES)throw Error('size');
    chunks.push(chunk);
  }
  const bytes=Buffer.concat(chunks);
  const win=/windows-1251|cp1251/i.test(mime+' '+bytes.subarray(0,1024).toString('ascii'));
  return new TextDecoder(win?'windows-1251':'utf-8').decode(bytes);
}
async function retrieve(url,fn,until){
  const remaining=Math.min(4500,until-Date.now());
  if(remaining<=0)throw Error('timeout');
  const ctrl=new AbortController();let timer;
  try{
    const read=async()=>{
      const r=await fn(url,{signal:ctrl.signal});
      if(!r||r.redirected||r.ok===false||(r.status && r.status!==200)||(r.url&&r.url!==url))throw Error('http');
      const html=typeof r==='string'?r:r.html??await r.text();
      if(typeof html!=='string'||Buffer.byteLength(html)>MAX_BYTES||!html.trim()||
        /<title[^>]*>[^<]{0,150}(?:just a moment|captcha|access denied|потвърдете|sign in|вход[ |–-])|cf-chl-|challenge-platform|verify you are human|потвърдете, че сте човек/i.test(html))throw Error('blocked');
      return html;
    };
    return await Promise.race([read(),new Promise((_,reject)=>{timer=setTimeout(()=>{ctrl.abort();reject(Error('timeout'));},remaining);})]);
  }finally{clearTimeout(timer);}
}
function indexPage(html,s,page){
  const clean=visible(html,true),found=new Map();
  let next=false;
  for(const a of clean.matchAll(/<(?:a|link)\b[^>]{1,2500}>/gi)){
    const href=attr(a[0],'href');
    if(!href)continue;
    const detail=/^<a\b/i.test(a[0])&&direct(href,s);
    if(detail){
      if(found.has(detail.id))continue;
      const title=text(clean.slice(a.index+a[0].length,a.index+a[0].length+240).split(/<\/a>/i)[0]);
      // Some portals mix district and city cards on one index. Re-evaluate only
      // the relevant geographic slice, retaining the per-slice revision.
      found.set(detail.id,{url:detail.url,rev:hash([s.deal,s.area,detail.url,title].join('|'))});
      continue;
    }
    try{
      const u=new URL(href,s.base),expected=new URL(pageUrl(s,page+1));
      u.searchParams.sort();expected.searchParams.sort();
      if(u.href===expected.href)next=true;
    }catch{}
  }
  return {items:[...found.values()],next,empty:/няма (?:намерени |активни )?(?:обяви|резултати)|не намерихме обяви/i.test(text(clean))};
}
const noAgency=t=>!/(?:агенци[яи]|брокер|посредничеств|консултант|ексклузивн[аои] прав|нашите оферти|от инвеститор|строителна фирма)/iu.test(
  t.replace(/(?:без|не (?:желая|искам|работя с)|моля без)\s+(?:агенци[ия]|брокери|посредничество)/giu,''));
function phone(body,plain){
  const full=value=>/^(?:0|00359|359)(?:[89]\d{8}|[2-7]\d{7})$/.test(value.replace(/[^\d]/g,''));
  for(const a of body.matchAll(/<a\b[^>]{1,1700}>/gi)){
    const href=attr(a[0],'href');
    if(/^tel:[+\d ().-]+$/i.test(href)&&full(href))return true;
  }
  const hits=plain.match(/(?:^|[^\d])(?:\+359|00359|0)[ .()-]?[89](?:[ .()-]?\d){8}(?!\d)/g)||[];
  return hits.some(v=>full(v))||/(?:тел(?:ефон)?|контакт)\s*[.:+-]*\s*(?:359|0)[2-7](?:[ .-]?\d){7}(?!\d)/i.test(plain);
}
function price(t){
  const areas=[...t.matchAll(/(?:^|[^\d.,/])(\d{1,5}(?:[.,]\d{1,2})?)\s*(?:кв\.?\s*м|[mм][²2])(?![а-яa-z])/giu)]
    .map(m=>Number(m[1].replace(',','.'))).filter(n=>n>0);
  const area=areas[0];
  if(!area)return;
  const amounts=[];
  for(const m of t.matchAll(/(?:^|[^\d.,])(\d{1,3}(?:[ .,'’]\d{3})+|\d{1,9})([.,]\d{1,2})?\s*(?:€|eur(?:o)?|евро)(?![a-zа-я])\s*((?:\/|за|на)\s*(?:кв\.?\s*м|[mм][²2]))?/giu)){
    const amount=Number(m[1].replace(/\D/g,'')+(m[2]?'.'+m[2].slice(1):''));
    const prefix=t.slice(Math.max(0,m.index-36),m.index+1);
    const per=!!m[3]||/(?:цена\s*)?(?:\/|за|на)\s*(?:кв\.?\s*м(?:етър)?|[mм][²2])\.?\s*[:=-]?\s*$/i.test(prefix);
    if(amount>0)amounts.push({amount,per});
  }
  const totals=[...new Set(amounts.filter(a=>!a.per).map(a=>a.amount))];
  const units=[...new Set(amounts.filter(a=>a.per).map(a=>a.amount))];
  if(totals.length>1||(!totals.length&&(units.length!==1||new Set(areas).size!==1)))return;
  const subtotal=totals[0]??units[0]*area;
  const vat=t.match(/(?:\+|плюс|допълнително|отделно)\s*(\d{1,2}(?:[.,]\d{1,2})?)\s*%\s*ддс|(?:\+|плюс|допълнително|отделно)\s*ддс\s*(\d{1,2})\s*%/iu);
  if(!vat&&/(?:без|\+|плюс|не включва)\s*ддс|ддс\s+не е включен/i.test(t))return;
  const extra=vat?Number((vat[1]||vat[2]).replace(',','.')):0;
  const priceEUR=Math.round(subtotal*(100+extra))/100;
  if(!Number.isFinite(priceEUR)||priceEUR<=0)return;
  return {area,priceEUR,vat:vat?'+'+extra+'%':/с (?:включен[оа]? )?ддс|ддс е включен/i.test(t)?'включен':'неуточнен'};
}
function inspect(html,d,s,shops){
  const clean=visible(html);
  const body=(clean.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1]||clean)
    .split(/подобни обяви|още от този|други предложения|препоръчани обяви|подобни имоти/i)[0];
  const plain=text(body).slice(0,18000),t=plain.toLowerCase();
  if(!t||/деактивирана|неактивна|изтекла|изтрита|не е активна|обявата е свалена|вече не е наличн|продаден[оаи]?(?![а-я])|отдаден[оа]? под наем|не е намерена|не съществува|обявата е архивирана/.test(t))return;
  const canonical=clean.match(/<link\b[^>]{0,600}\brel=["']canonical["'][^>]*>/i);
  if(canonical&&direct(attr(canonical[0],'href'),s)?.id!==d.id)return;
  const heading=text(clean.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1]||'').toLowerCase();
  if(!heading&&!canonical)return;
  const label=heading||t.slice(0,160);
  const scope=t.slice(0,1800);
  const city=s.city.toLowerCase();
  const region=new RegExp('(?:обл[.]?|област)\\s*'+city+'(?![а-я])','u');
  const village=/(?:^|[ ,])(?:с\.|село)\s*[а-я]{2}/u.test(scope);
  if(s.area<3){
    if(region.test(scope)&&!scope.includes('гр. '+city)&&!scope.includes('град '+city))return;
    if(village||!new RegExp('(?:^|[^а-я])'+city+'(?![а-я])','u').test(scope))return;
  }else if(!region.test(scope)||s.area===3&&!village||s.area===4&&(village||!/(?:гр\.|град)\s*[а-я]/.test(scope)))return;
  const sale=/прода(?:ва|жба|м|вам)/.test(t),rental=/под наем|дава наем|отдава[м]?|за наем/.test(t);
  if(s.rental?(!rental||sale):(!sale||rental))return;
  if(!noAgency(t)||!/от (?:пряк |директен )?собственик(?:а)?(?![а-я])|(?:съм|като) собственик|собственикът продава|директно от собственика/.test(t))return;
  if(/не (?:е |съм )?(?:от )?собственик|търс[ия] (?:да куп|имот)|представител на собственик/.test(t))return;
  const isShop=/(?:^|[^а-я])магазин(?![а-я])/.test(label)&&!/(?:до|срещу|над|под|близо до) магазин/.test(label);
  const type=isShop||/статут (?:на )?магазин/.test(t)?'магазин':
    label.match(/апартамент|стаен|къща|вила|парцел|земя|гараж|офис|студио|мезонет|склад|имот/)?.[0];
  if(!type)return;
  if(shops && (type!=='магазин'||/статут (?:на )?(?:офис|склад|гараж)|син[яьио].{0,14}фасад|фасад.{0,15}син[яьио]/.test(t)||
     /офис/.test(label)&&!/статут (?:на )?магазин/.test(t)))return;
  const p=price(t);
  if(!p||shops&&p.priceEUR>85000)return;
  if(d.site==='www.alo.bg'&&d.id===archive || shops&&p.area===50&&p.priceEUR===82500)return {duplicate:true};
  if(!phone(body,plain))return {noPhone:true,reload:s.source===0&&/покажи (?:телефон|номер)|телефонен номер/i.test(t)};
  const floor=t.match(/етаж\s*[:№]?\s*(-?\d{1,2})|(-?\d{1,2})\s*(?:-?и )?етаж/)?.[0]||'';
  const hood=t.match(/(?:кв\.|квартал|ж\.к\.)\s*([а-я-]+(?: [а-я-]+)?)/u)?.[1]||'';
  const feature=hash([s.city,s.deal,type,p.area,p.priceEUR,hood,floor.replace(/[^\d-]/g,'')].join('|'));
  const photos=[];
  for(const img of body.matchAll(/<img\b[^>]{1,1800}>/gi)){
    const src=attr(img[0],'src')||attr(img[0],'data-src');
    if(!src||/avatar|logo|icon|banner|placeholder/i.test(src))continue;
    try{
      const path=new URL(src,d.url).pathname;
      if(/\.(?:jpe?g|png|webp)$/i.test(path))photos.push(hash(path));
    }catch{}
    if(photos.length===4)break;
  }
  return {...d,...p,type,feature,photos,checkFacade:shops&&/тракийски/.test(t),folderEUR:Math.round((p.priceEUR+(s.rental?0:5000))*100)/100};
}
const integer=(v,min,max)=>Number.isSafeInteger(v)&&v>=min&&v<=max?v:min;
const digest=v=>typeof v==='string'&&/^[a-f0-9]{20}$/.test(v);
function restore(raw,scope,shops,count){
  const r=raw?.scope===scope?raw:{};
  const index=integer(r.index,0,count-1);
  const s=step(index,shops);
  const pending=[];
  for(const entry of Array.isArray(r.pending)?r.pending.slice(0,100):[]){
    const d=direct(entry?.url,s);
    if(d&&digest(entry.rev))pending.push({url:d.url,rev:entry.rev});
  }
  const candidates=[];
  for(const rec of Array.isArray(r.candidates)?r.candidates.slice(0,shops?4:24):[]){
    const pos=integer(rec?.sourceIndex,0,count-1),src=step(pos,shops);
    const d=direct(rec?.url,src);
    if(!d||!digest(rec.feature)||!Number.isFinite(rec.priceEUR)||!Number.isFinite(rec.area)||
      typeof rec.type!=='string'||!/^[а-я]{3,15}$/u.test(rec.type)||typeof rec.vat!=='string'||!/^(?:включен|неуточнен|\+\d{1,2}(?:\.\d{1,2})?%)$/.test(rec.vat))continue;
    candidates.push({...d,sourceIndex:pos,city:src.city,region:src.region,deal:src.deal,type:rec.type,area:rec.area,
      priceEUR:rec.priceEUR,folderEUR:Math.round((rec.priceEUR+(src.rental?0:5000))*100)/100,vat:rec.vat,feature:rec.feature,
      checkFacade:rec.checkFacade===true,photos:Array.isArray(rec.photos)?rec.photos.filter(digest).slice(0,4):[]});
  }
  return {scope,index,page:integer(r.page,1,10000),cycle:integer(r.cycle,1,1e8),pending,candidates,
    seen:Array.isArray(r.seen)?r.seen.filter(digest).slice(-950):[],hasNext:r.hasNext===true,more:r.more===true,
    blocker:digest(r.blocker)?r.blocker:'',prev:digest(r.prev)?r.prev:''};
}
module.exports=async function search({job,state={},fetchPage=publicPage}){
  if(!['shops','owners'].includes(job?.kind))return {status:'blocked',state:{},text:'Непозната задача.',notify:true};
  const until=Date.now()+13500,shops=job.kind==='shops';
  const count=sites.length*(shops?1:areas.length*2);
  const scope=hash([job.owner,job.kind,job.rules,job.prompt].join('|'));
  const r=restore(state,scope,shops,count),seen=new Set(r.seen);
  const missed=new Set();
  let requests=0,checked=0,rejected=0,noPhone=0,duplicates=0,added=0;
  let listed=false;
  function advance(){
    r.pending=[];r.hasNext=false;r.more=false;r.page=1;r.prev='';
    if(++r.index===count){r.index=0;r.cycle++;}
  }
  const capacity=shops?4:24;
  while(requests<7&&Date.now()<until-300&&r.candidates.length<capacity){
    const s=step(r.index,shops);
    if(!r.pending.length){
      if(listed)break;
      try{
        requests++;
        const page=indexPage(await retrieve(pageUrl(s,r.page),fetchPage,until),s,r.page);
        if(!page.items.length&&!page.empty)throw Error('unsupported');
        const signature=hash(page.items.map(v=>v.url).join('|'));
        if(r.prev===signature&&!r.more)throw Error('repeated');
        r.prev=signature;
        const fresh=page.items.filter(v=>!seen.has(v.rev));
        r.pending=fresh.slice(0,100);
        r.more=fresh.length>r.pending.length;
        r.hasNext=page.next;
        listed=true;
      }catch{
        missed.add(s.site);
        advance();
        if(r.index===0||missed.size===sites.length)break;
        continue;
      }
    }else listed=true;
    while(r.pending.length&&requests<7&&Date.now()<until-300&&r.candidates.length<capacity){
      const entry=r.pending[0],d=direct(entry.url,s);
      if(!d||seen.has(entry.rev)){r.pending.shift();continue;}
      if(d.site==='www.alo.bg'&&d.id===archive){duplicates++;seen.add(entry.rev);r.pending.shift();continue;}
      try{
        requests++;
        let result=inspect(await retrieve(d.url,fetchPage,until),d,s,shops);
        if(result?.reload&&requests<7&&Date.now()<until-500){
          requests++;
          result=inspect(await retrieve(d.url,fetchPage,until),d,s,shops);
        }
        checked++;
        if(!result)rejected++;
        else if(result.noPhone)noPhone++;
        else if(result.duplicate||r.candidates.some(c=>(c.id===d.id&&c.site===d.site)||c.feature===result.feature||
          (c.area===result.area && c.city===s.city && c.deal===s.deal && c.photos.some(p=>result.photos.includes(p)))))duplicates++;
        else {r.candidates.push({...result,sourceIndex:r.index,city:s.city,region:s.region,deal:s.deal});added++;}
        seen.add(entry.rev);r.pending.shift();
      }catch{
        // Stop this run. Preserve all remaining unvisited details for the next run.
        missed.add(s.site);
        r.pending.shift();
        if(!r.pending.length&&!r.more){
          if(r.hasNext)r.page++;
          else advance();
        }
        break;
      }
    }
    if(!r.pending.length&&!r.more&&!missed.has(s.site)){
      if(r.hasNext)r.page++;
      else advance();
    }
    break;
  }
  r.seen=[...seen].slice(-950);
  const {city,region,site,deal}=step(r.index,shops);
  r.cursor={city,region,site,deal,page:r.page,remaining:r.pending.length};
  // Keep the durable cursor and candidates even if a large results page fills the state budget.
  while(Buffer.byteLength(JSON.stringify(r))>62000&&r.seen.length)r.seen.splice(0,75);
  const blocked=[...missed];
  const issue=hash([blocked.sort().join(','),!!noPhone,!!r.candidates.length].join(':'));
  const notify=issue!==r.blocker;
  r.blocker=issue;
  const report=[
    shops?'Архивът Alo.bg №11601006 вече е отчетен по заданието. Текущият брой от 5 не е сверен.':'Търсене на имоти от собственик.',
    'Прегледани страници на обяви: '+checked+'. Отпаднали: '+rejected+'. Дубликати: '+duplicates+'.',
    noPhone?'Номерът не е потвърден за '+noPhone+' обяви.':'',
    added?'За допълнителна проверка: '+added+'. Не са архивирани.':'',
    blocked.length?'Непроверени или прекъснати източници: '+blocked.join(', ')+'.':'',
    'Липсва потвърден достъп за проверка и запис в „ИМОТИ“ в Drive. Facebook и Marketplace не са проверени. Няма качвания и контакти.',
    r.candidates.length===capacity?'Изчаква се сверяване с архива.':'Следва: '+[deal,city,region,site,'стр. '+r.page].join(' · ')+'.'
  ];
  return {status:'blocked',text:report.filter(Boolean).join(' '),state:r,notify};
};
