'use strict';
// Task 5. The caller supplies only rows readable by this owner. No I/O or chat history.
const {createHash}=require('node:crypto');
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0,32);
const clean=s=>typeof s==='string'?s.normalize('NFC').trim().replace(/\s+/g,' '):'';
const key=s=>clean(s).toLowerCase();
const dict=s=>new Map(s.split('|').map(v=>[key(v),v]));
const cmp=(a,b)=>a<b?-1:a>b?1:0;
const origin='https://imotinadezhda.bg/mobile/crm/crm-';
const link=(page,id)=>origin+page+'.html#id='+encodeURIComponent(id);
const validId=id=>typeof id==='string' && /^[a-z0-9][a-z0-9_-]{0,95}$/i.test(id) &&
  !/^(?:359|0)?[0-9]{9,}$/.test(id) && !['archive','new'].includes(id);
const validRow=r=>r && validId(r.id) && r.data && typeof r.data==='object' && !Array.isArray(r.data);
const number=(n,property=false)=>{
  const re=property?/^(?:И\s*[-#№]?\s*)?([0-9]{1,8})$/iu:/^(?:[KК]\s*[-#№]?\s*)?([0-9]{1,8})$/iu;
  const m=re.exec(String(n??'').trim());
  return m?Number(m[1]):0;
};
function amount(value) {
  if(typeof value==='string') {
    const s=value.trim();
    if(!/^(?:\d+|\d{1,3}(?:[\s\u202f]\d{3})+)(?:[.,]\d{1,2})?$/.test(s)) return 0;
    value=Number(s.replace(/\s/g,'').replace(',','.'));
  }
  return typeof value==='number' && value>0 && Number.isSafeInteger(Math.round(value*100)) &&
    Math.abs(value*100-Math.round(value*100))<1e-5?value:0;
}
const cents=v=>Math.round(amount(v)*100);
const fmt=new Intl.NumberFormat('fr-FR',{maximumFractionDigits:2});
const nice=n=>fmt.format(n).replace(/[\u00A0\u202F]/g,' ');
const euro=n=>nice(n/100)+' €';
const has=x=>x!==null && x!==undefined && x!=='' && x!==0 && x!=='0';

// Canonical labels from mobile/places.js and crm-{imoti,klienti}-tabs.js.
// Never interpolate an address, free-form note, arbitrary location or contact into a report.
const cities=dict('Байково|Беджене|Белокопитово|Близнаци|Браничево|Буховци|Васил Друмев|Велики Преслав|Велино|Венец|Ветрище|Вехтово|Войвода|Върбица|Градище|Дибич|Друмево|Енево|Жилино|Зайчино ореше|Златар|Златна нива|Ивански|Избул|Илия Блъсково|Имренчево|Каолиново|Каспичан|Кладенец|Коньовец|Косово|Кочово|Ловец|Лозево|Мадара|Мараш|Мировци|Могила|Мътница|Никола Козлево|Нови пазар|Новосел|Осмар|Памукчии|Панайот Волово|Пет могили|Писарево|Плиска|Правенци|Радко Димитриево|Преселка|Риш|Ружица|Салманово|Смядово|Средня|Стан|Стоян Михайловски|Струйно|Съединение|Троица|Тръница|Хитрино|Царев брод|Църквица|Черенча|Шумен');
const ambiguous=new Set('Близнаци|Венец|Съединение'.split('|').map(key));
const hoods=dict('Болницата|Боян Българанов 1|Боян Българанов 2|Вилна зона|Военно училище|Гарата|Гривица|Дивдядово|Дивизионна болница|Добруджански|Еверест|Енергоремонт|Запад|Изток|Индустриална зона|Калугерица|Кирил и Методий|Лозевско шосе|Макак|Мътница|Пазара|Пети полк|Под Манастира|Пролет|Север|Табашка|Тракия|Херсон|Център|Юг');
const types=dict('Апартамент|Мезонет|Ателие / Таван|Къща|Етаж от къща|Вила|Парцел|Земеделска земя|Офис|Магазин|Заведение|Склад|Гараж|Паркомясто|Хотел|Промишлен имот');
const conditions=dict('Ново строителство|Обзаведен|Необзаведен|За ремонт|Без строеж');
const floors=dict('Без значение|Не първи|Не последен|Не първи и не последен|Само първи / партер');
const district='Област Шумен';
const town=v=>key(v).replace(/^(?:гр\.?|град|с\.?|село)\s+/,'');
const hood=v=>hoods.get(key(v).replace(/^(?:кв\.?|квартал|ж\.к\.)\s+/,''))||'';
function city(data,regional) {
  const name=town(data.city), region=key(data.region).replace(/^(?:обл\.?|област)\s+/,'');
  if(region && region!=='шумен') return '';
  if(regional && (/^(?:обл\.? шумен|област шумен|шумен и областта|шуменска област)$/.test(name) ||
      (!name && region==='шумен'))) return district;
  if(ambiguous.has(name) && region!=='шумен') return '';
  return cities.get(name)||'';
}
function floor(value) {
  if(key(value)==='партер') return {at:0,label:'партер'};
  const m=/^(\d{1,2})(?:\s*(?:\/|от)\s*(\d{1,2}))?$/.exec(String(value??'').trim());
  if(!m || (m[2] && (+m[2]===0 || +m[1]>+m[2]))) return null;
  return {at:+m[1],top:+m[2]||0,label:+m[1]+(m[2]?'/'+(+m[2]):'')};
}
function satisfiesFloor(pref,f) {
  if(!pref || pref==='Без значение') return true;
  if(!f) return false;
  if(pref==='Само първи / партер') return f.at<=1;
  if(pref.includes('първи') && f.at<=1) return false;
  return !pref.includes('последен') || (f.top>0 && f.at<f.top);
}
const requirements=new Map([
  ['асансьор',p=>p.elevator===true],
  ['тераса',p=>amount(p.terraces)>=1],
  ['паркинг',p=>['паркомясто','гараж','подземен паркинг','в двора'].includes(key(p.parking))],
  ['гараж',p=>key(p.parking)==='гараж'],
  ['паркомясто',p=>key(p.parking)==='паркомясто'],
  ['акт 16',p=>key(p.act)==='акт 16'],
  ...Array.from(conditions.keys(),s=>[s,p=>key(p.cond)===s])
]);

function criteria(c,location) {
  const type=types.get(key(c.type)),budget=cents(c.budget),rooms=amount(c.rooms),area=amount(c.areaMin);
  const pref=floors.get(key(c.floorPref));
  const must=key(c.must).split(/[,;]+|\s+и\s+/).map(key).filter(Boolean);
  const quarters=clean(c.hood).split(/[,;]+/).map(hood);
  const zones=clean(c.hood)?quarters:[];
  if(!type || !budget || !Number.isInteger(rooms) || !['sales','rent'].includes(c.cat) ||
     (has(c.rooms) && !rooms) || (has(c.areaMin) && !area) || (has(c.floorPref) && !pref) ||
     (has(c.hood) && (!zones.length || zones.includes(''))) || (has(c.must) && !must.length) ||
     must.some(k=>!requirements.has(k))) return null;
  const rent=c.cat==='rent';
  const label=[type,location,zones.join(' / '),rooms?'стаи от '+rooms:'',
    area?'площ от '+nice(area)+' м²':'',pref,must.join(', '),'до '+euro(budget)+(rent?' месечно':'')].filter(Boolean).join(' · ');
  return {location,type,budget,rooms,area,pref,must,zones,rent,label};
}
function clientScope(row,job) {
  const c=row.data,id=row.id,location=city(c,true),status=key(c.status),stage=key(c.stage);
  if(!location || (Array.isArray(job.excludedClientIds) && job.excludedClientIds.includes(id)) ||
    c.excluded===true || c.isOwner===true ||
    ['продава се','отдава','собственик'].includes(key(c.leadType)) ||
    /приключ|затвор|отказ|неактив|архив|кредит|изключ|completed|closed|inactive|credit/.test(status+' '+stage)) return;
  const ref=number(c.num);
  const client={id,ref,tag:ref?'К-'+ref:'Без CRM номер',rent:c.cat==='rent'};
  // Active is not evidence of selection, nor is a payment method evidence of a credit stage.
  const manual=Array.isArray(job.confirmedClientIds) && job.confirmedClientIds.includes(id);
  const approved=c.selectionConfirmed===true || manual;
  if(!approved || (!['','активен','в процес','подбор','потвърден'].includes(status) && !(manual && status==='потенциален')) ||
     !['','подбор','подбор на имот','подбор на имоти','selection'].includes(stage)) return {...client,ask:'етап и статус'};
  const filter=criteria(c,location);
  return filter?{...client,filter}:{...client,ask:'бюджет и твърди критерии'};
}

const statuses=dict('Публикуван|Активен|Чернова|Архивиран');
function property(row) {
  const p=row.data,location=city(p,false),type=types.get(key(p.type)),price=cents(p.price);
  const status=statuses.get(key(p.status));
  if(!location || !type || !price || !status || !['sale','rent'].includes(p.deal)) return;
  const stage=key(p.stage),availability=key(p.availability);
  const conflict=(stage && !['активен','публикуван','свободен'].includes(stage)) ||
    (availability && !['available','свободен','наличен'].includes(availability)) || p.available===false;
  const internal=!!p.archived || status!=='Публикуван' || !!conflict;
  const code=/^[PПИ]-\d{1,8}$/iu.test(clean(p.code))?clean(p.code).toUpperCase():'';
  const num=number(p.num,true);
  const ref=code || (num?'И-'+num:'CRM имот');
  const label=[status,p.archived && status!=='Архивиран'?'в архив':'',conflict?'разминаване в наличността':''].filter(Boolean).join(', ');
  return {id:row.id,p,location,type,price,internal,ref,num,code,label,rent:p.deal==='rent',
    area:amount(p.area),rooms:amount(p.rooms),floor:floor(p.floor),condition:conditions.get(key(p.cond)),zone:hood(p.hood)};
}
function match(client,prop) {
  const c=client.filter,p=prop.p;
  if(c.rent!==prop.rent || prop.type!==c.type || (c.location!==district && c.location!==prop.location) ||
     (c.zones.length && !c.zones.includes(prop.zone)) || prop.area<c.area || prop.rooms<c.rooms ||
     !satisfiesFloor(c.pref,prop.floor) || c.must.some(k=>!requirements.get(k)(p)) ||
     client.id===p.owner_id || client.id===p.client_id) return;
  const delta=prop.price-c.budget;
  if(delta>(c.rent?0:5000000)) return;
  const line=[
    prop.type,prop.location,prop.zone,prop.area?nice(prop.area)+' м²':'площ без данни',
    prop.rooms?nice(prop.rooms)+' стаи':'','етаж '+(prop.floor?.label||'без данни'),
    prop.condition||'състояние без данни',euro(prop.price)+(c.rent?' месечно':''),
    delta===0?'точно в бюджета':(delta>0?'+':'−')+euro(Math.abs(delta)),prop.label
  ].filter(Boolean).join(' · ');
  // State contains only opaque fingerprints. A price or availability change reopens this pair.
  const pair=hash([client.id,prop.id]);
  const signature=hash([client.tag,c.label,prop.ref,line]);
  return {pair,signature,line,prop,delta};
}
function rank(a,b) {
  return Number(a.prop.internal)-Number(b.prop.internal) ||
    Number(a.delta>0)-Number(b.delta>0) || a.delta-b.delta || cmp(a.prop.id,b.prop.id) || cmp(a.line,b.line);
}
function sorted(a,b) {
  return Number(!a.ref)-Number(!b.ref) || Number(a.rent)-Number(b.rent) || a.ref-b.ref || cmp(a.id,b.id);
}

// A stale published copy cannot override a conflicting archive/sold record for the same property.
function inventory(rows) {
  const statusByRef=new Map(),conflicts=new Set(),stock=[];
  for(const row of rows) {
    const p=row.data;
    const refs=['id:'+row.id];
    if(clean(p.code)) refs.push('code:'+key(p.code));
    if(number(p.num,true)) refs.push('num:'+number(p.num,true));
    const signal=JSON.stringify([key(p.status),!!p.archived,key(p.stage),key(p.availability),p.available===false]);
    for(const ref of refs) {
      if(statusByRef.has(ref) && statusByRef.get(ref)!==signal) conflicts.add(ref);
      statusByRef.set(ref,signal);
    }
    const listing=property(row);
    if(listing) stock.push({...listing,refs});
  }
  for(const listing of stock) if(listing.refs.some(ref=>conflicts.has(ref))) {
    listing.internal=true;
    listing.label+=', противоречиви CRM записи';
  }
  return stock;
}

const coverage='Проверени са само структурираните CRM полета. Интернет и Drive не са проверени. Няма архивиране. Наличността и допустимият телефон изискват проверка в CRM преди предложение.';
const title='Шумен и областта · вътрешен подбор';
module.exports=async function agendaMatch({clients,properties,state={},job={}}={}) {
  const prior=state?.seen||{},seen={};
  if(!Array.isArray(clients) || !Array.isArray(properties)) {
    const missing=[!Array.isArray(clients)?'клиенти':'',!Array.isArray(properties)?'имоти':''].filter(Boolean).join(' и ');
    const issue=hash(['unavailable',missing]);
    return {status:'blocked',text:[title,'Липсват достъпни CRM данни за '+missing+'.',coverage].join('\n'),
      state:{seen:prior,issue},notify:state?.issue!==issue};
  }
  const validClients=clients.filter(validRow);
  const review=validClients.map(row=>clientScope(row,job||{})).filter(Boolean).sort(sorted);
  const validProperties=properties.filter(validRow);
  const stock=inventory(validProperties);
  const skipped=clients.length-validClients.length+properties.length-validProperties.length;
  const checks=review.filter(c=>c.ask),ready=review.filter(c=>!c.ask);
  const body=[],notes=[];
  let fresh=0,changed=0,withdrawn=0;
  let section='';
  for(const client of ready) {
    const matches=stock.map(p=>match(client,p)).filter(Boolean).sort(rank);
    const candidates=[],references=new Set();
    for(const item of matches) {
      const keys=item.prop.refs;
      if(keys.some(x=>references.has(x))) continue;
      keys.forEach(x=>references.add(x));
      if(prior[item.pair]===item.signature) seen[item.pair]=item.signature;
      else if(candidates.length<3) {
        candidates.push(item);
        seen[item.pair]=item.signature;
        if(prior[item.pair]) changed++;else fresh++;
      }
    }
    const group=!client.ref?'Клиенти без CRM номер':client.rent?'Наематели':'Купувачи';
    if(group!==section){body.push('\n'+group);section=group}
    const offers=candidates.filter(i=>!i.prop.internal).length;
    const internal=candidates.length-offers;
    body.push('\n'+client.tag+' · '+(client.rent?'Наем':'Покупка'),client.filter.label,
      'Нови или променени предложения — '+offers+' от 3. Вътрешни следи — '+internal+'.');
    const refs=[client.tag+' '+link('klienti',client.id)];
    let last='';
    for(const item of candidates) {
      const p=item.prop;
      const group=p.internal?'Само вътрешна следа, без предложение':item.delta>0?'Алтернатива над бюджета':'В бюджета';
      if(group!==last){body.push(group);last=group}
      body.push('• '+p.ref+' · '+(prior[item.pair]?'Промяна · ':'')+item.line);
      refs.push(p.ref+' '+link('imoti',p.id));
    }
    body.push(...refs);
  }
  // Old rows absent from a complete, readable snapshot no longer qualify. Do not claim a sale.
  for(const pair of Object.keys(prior)) if(!seen[pair]) withdrawn++;
  if(withdrawn) notes.push('Предишни съвпадения извън текущия подбор — '+withdrawn+'. Причината не е потвърдена.');
  if(checks.length) {
    notes.push('За уточнение преди подбор — '+checks.length+'.');
    for(const category of ['етап и статус','бюджет и твърди критерии']) {
      const rows=checks.filter(c=>c.ask===category);
      if(!rows.length) continue;
      const refs=rows.filter(c=>c.ref).map(c=>c.tag);
      const unnumbered=rows.length-refs.length;
      notes.push([category,refs.join(', '),unnumbered?'без CRM номер — '+unnumbered:''].filter(Boolean).join(' · '));
    }
  }
  if(skipped) notes.push('Непълни CRM записи извън проверката — '+skipped+'.');
  if(!ready.length) notes.push('Няма потвърден подбор с достатъчно критерии в подадените данни.');
  const issue=hash([checks.map(c=>[c.id,c.ref,c.ask]),skipped,ready.length===0]);
  const text=[title,'Клиенти в подбора — '+ready.length+'. Нови съвпадения — '+fresh+'. Променени — '+changed+'.',
    ...body,...notes,'',coverage].join('\n');
  return {status:!ready.length && (checks.length || skipped)?'blocked':'partial',text,state:{issue,seen},
    notify:!!(fresh || changed || withdrawn || (state?.issue!==issue && (checks.length || skipped || state?.issue)))};
};
