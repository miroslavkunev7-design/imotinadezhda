"use strict";
// Metadata only. No clients, network, file IO, image processing or delivery here.
// Canonical neighbourhoods from mobile/places.js. Never interpolate a free-text
// address, location, title, caption, CRM comment or file name into a proposal.
const {createHash}=require("node:crypto");
const neighbourhoods={"Шумен":["Център","Тракия","Боян Българанов 1","Боян Българанов 2","Добруджански","Еверест","Гривица","Пети полк","Дивдядово","Мътница","Макак","Индустриална зона","Херсон","Болницата","Военно училище","Енергоремонт","Пазара","Пролет","Табашка","Под Манастира","Дивизионна болница","Лозевско шосе"],"Варна":["Център","Бриз","Чайка","Левски","Аспарухово","Виница","Цветен квартал","Младост","Трошево","Възраждане","Галата","Ален мак","Кайсиева градина","Колхозен пазар","Максуда","Траката","Златни пясъци","Св. Св. Константин и Елена","Владиславово","Владислав Варненчик","Изгрев","Чаталджа","Победа","Базар Левски","Спортна зала","ХЕИ","Окръжна болница","Гръцка махала","Морска градина","Евксиноград","Боровец","Гранд Мол","ЖП Гара","Зимно кино Тракия","Лятно кино Тракия","Погребите","Припек","Христо Ботев","Червен площад","Метро","Свети Никола","Манастирски рид","Сотира","Добрева чешма","Пчелина","Акчелар","Кочмар","Прибой","Ракитника","Перчемлията","Слънчев ден","Ривиера","Аспарухово – Горна Трака","Индустриална зона"],"Бургас":["Лазур","Славейков","Изгрев","Възраждане","Център","Братя Миладинови","Зорница","Меден рудник","Сарафово","Крайморие","Победа","Акациите","Горно Езерово","Долно Езерово","Лозово","Ветрен","Банево","Черно море","Мадика","Хоризонт","Рудник","Минерални бани","Ветрен дол","Отдих и култура","Морска градина","Индустриална зона – Север","Индустриална зона – Юг"],"Нови пазар":["Център","Изток","Запад","Север","Юг","Калугерица","Кирил и Методий","Индустриална зона","Гарата","Вилна зона"]};
const slugs={"Шумен":"shumen","Бургас":"burgas","Варна":"varna"};
const types=new Set(["Апартамент","Мезонет","Ателие / Таван","Къща","Етаж от къща","Вила","Парцел",
  "Земеделска земя","Офис","Магазин","Заведение","Склад","Гараж","Паркомясто","Хотел","Промишлен имот",
  "Едностаен апартамент","Двустаен апартамент","Тристаен апартамент","Четиристаен апартамент","Многостаен апартамент"]);
const office=new Set(["0898977370","0884872266","0899620262"]);
const channels=["Facebook","Instagram","Instagram Story","TikTok"];
const digest=v=>createHash("sha256").update(JSON.stringify(v??null)).digest("hex").slice(0,24);
const string=s=>typeof s==="string"?s.trim():"";
const array=v=>Array.isArray(v)?v:v?[v]:[];
const record=v=>v && typeof v==="object" && !Array.isArray(v);
const number=v=>{
  const raw=typeof v==="number"?String(v):string(v);
  return /^\d{1,8}([.,]\d{1,2})?$/.test(raw)?Number(raw.replace(",",".")):NaN;
};
const validHash=h=>typeof h==="string" && /^[a-f0-9]{24}$/.test(h);
const normalized=s=>string(s).normalize("NFKC").toLowerCase().replace(/[\u200b-\u200f\ufeff]/g,"");
function reference(p,id){
  const n=String(p.num??"");
  if(/^[1-9]\d{0,6}$/.test(n))return "И#"+n;
  if(/^P-\d{1,7}$/.test(string(p.code)))return string(p.code);
  return "Имот "+digest(id).slice(0,10).toUpperCase();
}
function mediaPath(x){
  const value=typeof x==="string"?x:x?.path||x?.url||x?.src||x?.href;
  let path=string(value).split(/[?#]/,1)[0].slice(0,2048);
  try{path=decodeURIComponent(path)}catch{}
  return path.replace(/\\/g,"/").replace(/\/+/g,"/").toLowerCase();
}
function assets(p){
  const out=[];
  const add=(slot,v,depth=0)=>{
    for(const a of array(v)){
      if(!a || (typeof a!=="string" && !record(a)))continue;
      out.push({slot,path:mediaPath(a),name:[a.name,a.filename,a.alt,a.caption,a.title,a.description,a.label,a.type,a.mime].map(string).join(" "),
        width:a.width,height:a.height});
      if(depth<2 && record(a))for(const key of ["thumbnail","thumb","preview","image","poster"])
        if(a[key])add("преглед",a[key],depth+1);
    }
  };
  for(const key of ["pics","photos","images","image","photo","gallery"])add("снимка",p[key]);
  for(const key of ["videos","video","tour"])add("видео/тур",p[key]);
  for(const key of ["thumbnail","thumb","thumbnails","preview","linkPreview","link_preview","ogImage","poster"])add("преглед",p[key]);
  if(record(p.cover) || (typeof p.cover==="string" && !/^\d+$/.test(p.cover)))add("корица",p.cover);
  return out;
}
const digits=s=>string(s).replace(/\D/g,"").replace(/^(?:00)?359/,"0");
const phonePattern=/(?:^|[^\d])((?:(?:\+|00)?359|0)(?:[\s.()/–-]*\d){8,9})(?!\d)/g;
function phones(text,asset){
  if(asset){
    // Exclude directory IDs, upload timestamps and UUID components. A filename
    // needs a complete Bulgarian phone token, not a substring of a key.
    const clean=text.replace(/[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}/ig," ")
      .replace(/(?:^|[\s_])(?:\S*\/)+/g," ").replace(/\d{11,}(?!\d)/g,n=>/^(?:00359|359)\d{8,9}$/.test(n)?n:" ");
    const pattern=/(?<![\p{L}\d])((?:(?:\+|00)?359|0)(?:[ _.-]?\d){8,9})(?![\p{L}\d])/gu;
    return [...clean.matchAll(pattern)].map(m=>digits(m[1])).filter(n=>/^0(?:8[789]\d{7}|9[89]\d{7}|[2-7]\d{7})$/.test(n));
  }
  return [...text.matchAll(phonePattern)].map(m=>digits(m[1]));
}
const documentHint=/(?:нотариал|личн[аи][ _-]*(?:карт|документ)|документ|паспорт|сканиран документ|notari|notary|passport|dokument|lichna[_. -]?karta|id[_. -]?card|лични данни|(?:^|\/)docs?\/|\.(?:docx?|xlsx?|pdf|rtf|odt)(?:$|\s)|application\/pdf)/iu;
const exterior=/(?:фасад|вход|двор|външ|изглед|гледка|от прозор|fasad|facad|yard|exterior|entrance|outdoor|street[-_ ]?view|window[-_ ]?view|dvor|vhod)/iu;
function inspect(p,source){
  const files=assets(source), risks=new Set();
  const docs=array(p.docs).map(mediaPath).filter(Boolean);
  const owner=digits(p.ownerPhone),address=normalized(p.address);
  function scan(raw,where,asset){
    const text=normalized(raw);
    if(!text)return;
    const mark=what=>risks.add(where+" · "+what);
    if(documentHint.test(text))mark(asset?"възможен документ":"споменаване на документ");
    if(/(?:от\s+собственик|телефон\s+на\s+собственика)/iu.test(text))mark("данни или текст за собственик");
    if(/(?:егн|лнч|iban|лична карта|банкова сметка|[\w.+-]{1,64}@[\w.-]{1,120}\.[a-z]{2,})/iu.test(text) ||
       [p.ownerEmail,p.ownerIdNo,p.ownerEgn,p.ownerIban,p.client].some(v=>normalized(v).length>=6&&text.includes(normalized(v))))
      mark("възможни лични данни");
    const numbers=phones(text,asset).filter(n=>!office.has(n));
    if(owner.length>=8 && !office.has(owner) && numbers.includes(owner))
      mark("възможен телефон на собственик");
    else if(numbers.length)mark("телефон извън служебния списък");
    if((address.length>=5 && text.includes(address)) ||
      /(?:^|[\s,;/_-])(?:ул(?:ица)?\.|улица |бул\.|булевард |бл\.|блок\s+\d|вх\.|адрес\s*[:№]|етаж\s+\d+\s*,\s*ап\.|ап\.\s*\d)|(?:maps\.app|google\.[a-z]+\/maps)|\d{2}\.\d{4,},\s*\d{2}\.\d{4,}/iu.test(text))
      mark("възможен точен адрес или локация");
    if(asset && p.exclusive!==true && exterior.test(text))mark("възможен външен кадър без потвърдена ексклузивност");
  }
  const texts=["title","desc","descr","description","text","caption","message","hood","city","place","type"].map(k=>string(source[k]));
  for(const text of texts)scan(text,"текст",false);
  for(const f of files){
    scan(f.name+" "+f.path,f.slot,true);
    if(f.path && docs.some(path=>f.path===path || f.path.endsWith("/"+path) || path.endsWith("/"+f.path)))
      risks.add(f.slot+" · съвпада с документ в досието");
  }
  // Hash exactly the public inputs and risk categories. A private edit cannot
  // leak into the report, and expiring URL query strings are ignored.
  const findings=[...risks].sort();
  const cover=typeof source.cover==="number"?source.cover:string(source.cover).match(/^\d+$/)?.[0];
  const version=digest([texts,files,findings,cover,source.status,source.stage,source.price,source.area,source.deal,
    source.post_id,source.at,source.scheduled_at,source.updated_at,p.exclusive===true]);
  return {findings,files,version};
}
function social(p){
  const sources=[];
  for(const [name,keys] of [["Facebook",["fb","facebook"]],["Instagram",["ig","instagram"]],["TikTok",["tiktok"]]]){
    const seen=new Set();
    for(const key of keys)for(const value of [p[key],p.portals?.[key]]){
      if(!value || value.hidden===true || value.deleted===true || (record(value)&&!Object.keys(value).length))continue;
      const keyHash=digest(value);
      if(!seen.has(keyHash)){sources.push([name,record(value)?value:{}]);seen.add(keyHash)}
    }
  }
  return sources;
}
// Compare the ordered, case-sensitive storage keys, ignoring only ephemeral
// query credentials. The public RPC may expose the cover as a path or index.
function gallery(p){
  const key=x=>string(typeof x==="string"?x:x?.path||x?.url).split(/[?#]/,1)[0];
  const paths=array(p.pics).map(key);
  if(!paths.length || paths.some(k=>!k || /^(?:data|blob|javascript):/i.test(k)))return null;
  const cover=p.cover==null||p.cover===""?0:p.cover;
  const first=/^\d+$/.test(String(cover))?paths[Number(cover)]:key(cover);
  return first && paths.includes(first)?digest([paths,first]):null;
}
function compareFeed(rows,feed){
  const byId=new Map(), extras=[];
  if(!Array.isArray(feed))return {byId,extras,required:feed!==undefined,
    text:feed===undefined?"Налични са само данни от CRM.":"Публичните данни на сайта не са достъпни. Сверка с CRM не е извършена."};
  const published=new Map(), conflicts=new Set();
  for(const row of rows)if(row?.data?.status==="Публикуван"){
    if(published.has(row.id))conflicts.add(row.id);
    published.set(row.id,row.data);
  }
  let valid=0, matched=0, prices=0, galleries=0;
  for(const item of feed){
    if(!record(item) || !string(item.id))continue;
    valid++;
    if(!byId.has(item.id))byId.set(item.id,{items:[],issues:[]});
    byId.get(item.id).items.push(item);
  }
  for(const [id,entry] of byId){
    const p=published.get(id);
    if(!p){
      extras.push({id,data:{},siteOnly:true});
      entry.issues.push("няма съответствие сред публикуваните имоти в CRM");
    }
    if(entry.items.length!==1)entry.issues.push("нееднозначен идентификатор на сайта");
    if(conflicts.has(id))entry.issues.push("нееднозначен идентификатор в CRM");
    if(!p || entry.items.length!==1 || conflicts.has(id))continue;
    matched++;
    const item=entry.items[0], price=number(item.price), photos=gallery(item);
    if(item.num!=null && p.num!=null && String(item.num)!==String(p.num))
      entry.issues.push("несъвпадащ номер на имота");
    if(price>0 && price===number(p.price))prices++;
    else entry.issues.push("липсваща или различна публична цена");
    if(photos && photos===gallery(p))galleries++;
    else entry.issues.push("липсваща или различна галерия или корица");
    if(["city","hood","deal"].some(k=>string(item[k]) && string(item[k])!==string(p[k])))
      entry.issues.push("различно местоположение или сделка");
  }
  for(const id of published.keys())if(!byId.has(id))
    byId.set(id,{items:[],issues:["не е намерен в публичните данни на сайта"]});
  const text="Прочетени публични записи на сайта • "+feed.length+
    "\nСъвпадения с CRM по идентификатор • "+matched+" от "+published.size+
    "\nСъвпадащи цени • "+prices+" • Съвпадащи галерии и корици • "+galleries+
    (valid<feed.length?"\nБез разпознаваем идентификатор • "+(feed.length-valid):"");
  return {byId,extras,required:true,text};
}
function audit(properties,state,site){
  const previous=new Set(array(state.checked).filter(validHash));
  const checked=new Set(), seen=new Set(), entries=[];
  let total=0, changed=0, files=0, socialCount=0, incomplete=0, omitted=0;
  let warnings="";
  const result=[];
  // A published site offer can still be archived in the internal CRM.
  for(const row of [...properties,...site.extras]){
    const p=row?.data;
    if(!record(p)){incomplete++;continue}
    const sources=social(p);
    if(p.status==="Публикуван" || row.siteOnly)sources.unshift(["Сайт",p]);
    for(const [channel,source] of sources){
      const info=inspect(p,source);
      const web=channel==="Сайт" && site.byId.get(row.id);
      if(web){
        const checks=web.items.map(x=>inspect(p,x));
        info.findings=[...new Set([...web.issues,...info.findings,...checks.flatMap(c=>c.findings)])];
        info.version=digest([info.version,web.issues,checks.map(c=>c.version)]);
        if(checks.length)info.files=checks.flatMap(c=>c.files);
      }
      const key=digest([row.id,reference(p,row.id),channel,info.version]);
      if(seen.has(key))continue;
      seen.add(key);total++;
      if(channel!=="Сайт")socialCount++;
      entries.push({key,count:info.files.length,line:info.findings.length?
        reference(p,row.id)+" · "+channel+" — "+info.findings.join(", ")+".":""});
    }
  }
  // The cursor can only advance for exactly the same ordered set. Retain a
  // bounded digest cache for individual changes, never raw asset metadata.
  const snapshot=digest([...seen]);
  const start=state.snapshot===snapshot && Number.isInteger(state.cursor) &&
    state.cursor>=0 && state.cursor<=total?state.cursor:0;
  let cursor=total;
  for(const [index,{key,count,line}] of entries.entries()){
    if(index>=start && !previous.has(key)){
      changed++;files+=count;
      if(line){
        if(omitted || warnings.length+line.length>15700){omitted++;cursor=Math.min(cursor,index);continue}
        warnings+=line+"\n";
      }
    }
    if(checked.size<2200)checked.add(key);
  }
  if(warnings)result.push("Сигнали за преглед по метаданни\n"+warnings.trim());
  if(omitted)result.push("Още "+omitted+" сигнала над лимита на отчета. Остават за следващ преглед.");
  result.push(site.text);
  result.push("Записи за сайта и каналите • "+total+"\nМаркери за социални мрежи • "+socialCount+
    "\nПроверени нови или променени записи • "+changed+"\nМедийни препратки в тях • "+files);
  if(!warnings&&changed)result.push("В проверените метаданни няма разпознати сигнали. Съдържанието на кадрите остава непроверено.");
  if(!total)result.push("Няма разпознаваеми данни за публикувани материали в подадения списък.");
  if(incomplete)result.push("Непълни CRM записи: "+incomplete+".");
  if(total-omitted>checked.size)result.push("При промяна на списъка част от записите извън запазената история ще се проверят повторно.");
  result.push("Не са отваряни самите уебстраници, Facebook, Instagram и TikTok. Видимостта и планираните публикации не са потвърдени. Няма визуална проверка на снимки, видеа, миниатюри и прегледи на линкове. Не са сваляни или променяни файлове.");
  return {status:total?"partial":"blocked",text:result.join("\n\n"),state:{checked:[...checked],snapshot,cursor},notify:true};
}

// Mirrors the public route in mobile/crm/crm-publish.js. Only generate links
// for an unambiguous supported city and an opaque property identifier.
function siteLink(id,p){
  if(typeof id!=="string" || !Object.hasOwn(slugs,p.city))return "";
  if(!/^[a-z0-9][a-z0-9_-]{0,62}$/i.test(id))return "";
  if(!/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(id) &&
    (!/\d/.test(id) || /\d{9}/.test(id) || /token|secret|phone|passw|owner|private/i.test(id)))return "";
  return "https://imotinadezhda.bg/mobile/ilj.html#/property/"+encodeURIComponent(id)+"/"+slugs[p.city];
}
function oldPost(p){
  return ["fb","facebook","ig","instagram","tiktok"].some(k=>[p[k],p.portals?.[k]].some(v=>
    !!v && (!record(v)||Object.keys(v).length>0)));
}
function prepare({id,data:p},site){
  if(!record(p) || p.status!=="Публикуван" || p.archived || p.deleted || p.sold || p.reserved ||
    p.available===false || p.active===false || (p.stage && !["активен","свободен","публикуван"].includes(normalized(p.stage))) ||
    (p.availability && !["available","свободен","наличен"].includes(normalized(p.availability))) || oldPost(p))return null;
  if(!types.has(p.type) || !["sale","rent"].includes(p.deal) || typeof p.city!=="string" ||
    !Object.hasOwn(neighbourhoods,p.city) || !neighbourhoods[p.city].includes(p.hood) ||
    (p.place && p.place!==p.city))return null;
  const url=siteLink(id,p),price=number(p.price),area=number(p.area);
  if(!url || !(price>0 && price<100000000) || (p.currency && !["EUR","€"].includes(p.currency)))return null;
  const web=site.byId.get(id);
  if(site.required && (!web || web.issues.length || inspect(p,web.items[0]).findings.length))return null;
  const {files,findings}=inspect(p,p);
  if(findings.length)return null;
  const pics=files.filter(f=>f.slot==="снимка" && f.path && !/^(data:|blob:|javascript:)/i.test(f.path));
  // These are eligibility signals only, never a visual approval.
  const possible=pics.filter(f=>Number(f.width)>0 && Number(f.height)>0 && f.width*16===f.height*9);
  const keys=[digest(["id",id])];
  if(/^\d{1,7}$/.test(String(p.num)))keys.push(digest(["num",String(p.num)]));
  if(/^P-\d{1,7}$/.test(string(p.code)))keys.push(digest(["code",string(p.code)]));
  if(pics.length)keys.push(digest(["gallery",Array.from(new Set(pics.map(f=>f.path))).sort()]));
  const priceText=new Intl.NumberFormat("bg-BG").format(price).replace(/\s/g," ")+" €"+(p.deal==="rent"?" на месец":"");
  const description=p.type+(p.deal==="rent"?" под наем":" за продажба")+
    (area>0 && area<=1000000?" · "+String(area).replace(".",",")+" м²":"");
  const place=p.city+", кв. "+p.hood;
  const lines=[
    reference(p,id)+" · "+place+" · "+priceText,
    "Facebook\nИмоти Надежда представя имот в "+place+". "+description+". Цена "+priceText+
      ". Пишете ни за подробности и възможност за оглед.\n"+url+" #ИмотиНадежда",
    "Instagram\n"+description+"\n"+place+" · "+priceText+"\nВижте обявата и ни пишете за оглед.\n"+url+" #ИмотиНадежда",
    "Instagram Story\n"+description+"\n"+place+"\n"+priceText+"\nОтворете обявата за подробности. #ИмотиНадежда\n"+url,
    "TikTok\nТърсите имот в "+place+"? "+description+" · "+priceText+". Разгледайте офертата и ни пишете.\n"+url,
    "Препратки към снимки • "+pics.length+(possible.length?"\nС посочено съотношение 9:16 в CRM • "+possible.length:"")+
      "\nСъдържанието и редът на кадрите предстои да се одобрят."
  ];
  const num=/^[1-9]\d{0,6}$/.test(String(p.num))?Number(p.num):null;
  return {keys,num,text:lines.join("\n\n"),rank:possible.length*1000+pics.length};
}
async function campaign(properties,state,site,measure){
  const valid=Array.isArray(state.prepared) && state.prepared.length<=2200 && state.prepared.every(validHash);
  const prepared=new Set(valid?state.prepared:[]);
  let full=state.full===true || (state.prepared!==undefined && !valid);
  const proposals=[],refs=[];
  const candidates=properties.filter(record).map(row=>prepare(row,site)).filter(Boolean)
    .sort((a,b)=>b.rank-a.rank||a.keys[0].localeCompare(b.keys[0]));
  // Match a verified gallery before ranking for vertical video. A probe cannot
  // consume the daily allowance or mark another property as previously used.
  const dimensions=new Map(),progress=[];
  const eligible=candidates.filter(c=>c.num&&!c.keys.some(k=>prepared.has(k)));
  const numbers=Array.from(new Set(eligible.map(c=>c.num)));
  if(!full && numbers.length && typeof measure==="function"){
    const deadline=Date.now()+42500;
    let total=0,checked=0,vertical=0;
    for(let i=0;i<numbers.length && i<48 && Date.now()<deadline;i+=2){
      const ids=numbers.slice(i,i+2);
      const records=await measure(ids).catch(()=>[]);
      for(const row of records){
        if(!row || !ids.includes(row.num) || dimensions.has(row.num) ||
          ![row.total,row.checked,row.vertical].every(Number.isSafeInteger) ||
          row.vertical<0 || row.checked<row.vertical || row.checked>row.total) continue;
        dimensions.set(row.num,row);
        total+=row.total;checked+=row.checked;vertical+=row.vertical;
      }
    }
    const verticalCount=c=>dimensions.get(c.num)?.vertical||0;
    candidates.sort((a,b)=>verticalCount(b)-verticalCount(a)||b.rank-a.rank);
    const complete=Array.from(dimensions.values()).filter(x=>x.checked===x.total && x.total>0).length;
    progress.push("Проверени са размерите на "+checked+" от "+total+" снимки в "+dimensions.size+" галерии. Изцяло проверени галерии — "+complete+" от "+numbers.length+". Точно 9:16 — "+vertical+" снимки.");
    if(complete!==numbers.length)progress.push("Някои размери остават непотвърдени.");
    for(const row of dimensions.values())if(row.vertical>0)progress.push("И#"+row.num+" · точно 9:16 — "+row.vertical+" от "+row.checked+" проверени.");
    progress.push("Проверката на размера не потвърждава съдържанието на кадъра.");
  }
  for(const item of candidates){
    if(full || proposals.length===2)break;
    if(item.keys.some(k=>prepared.has(k)))continue;
    if(prepared.size+item.keys.length>2200){full=true;break}
    item.keys.forEach(k=>prepared.add(k));
    proposals.push(item.text);
    if(item.num)refs.push(item.num);
  }
  const lines=[
    proposals.length?"Дневна кампания • текстове за преглед по данни на CRM":
      full?"Подборът е спрян. Нужно е сверяване на историята, за да няма повторения.":
      "Няма нов подходящ кандидат в подадения списък. Нужни са публикуван и активен имот с проверими цена, тип, квартал и публичен идентификатор, без сигнал за риск или предходна употреба.",
    site.text,...(progress.length?[progress.join("\n")]:[]),...proposals,
    "Статусът е по CRM. Самите уебстраници и служебните профили не са отваряни. Историята обхваща само местно подготвените варианти и наличните маркери за публикации. Предишни употреби извън тях не са проверени.",
    "Няма създадени видеа или избрани снимки. Липсват визуален преглед на оригиналите и монтаж. Без музика и глас. Няма проверени търговски права, сравними слушания или актуална класация на имотните хаштагове за TikTok.",
    "За прегледа са нужни чисти оригинали 9:16 без документи, лични данни или разпознаваема локация. При непотвърдена ексклузивност отпадат фасади, входове, дворове и гледки навън.",
    "Преди всяко качване са нужни окончателният опис, цената, каналите и точните снимки и файлове по ред за изрично одобрение от Миро. При промяна одобрението се подновява. Нищо не е качено, насрочено или публикувано."
  ];
  return {status:proposals.length?"partial":"blocked",text:lines.join("\n\n"),refs,
    state:{prepared:[...prepared],channels:[...channels],full},notify:true};
}

module.exports=async function agendaMedia({job,properties,state,measure}={}){
  const prior=record(state)?state:{};
  if(job?.kind==="audit"||job?.kind==="campaign"){
    const rows=Array.isArray(properties)?properties:[];
    const site=compareFeed(rows,job.feed);
    const output=job.kind==="audit"?audit(rows,prior,site):await campaign(rows,prior,site,measure);
    if(!Array.isArray(properties)){
      output.text="Данните за имотите не са достъпни. Сайтът, профилите и файловете не са проверени.";
      if(job.kind==="audit"){
        output.state.checked=array(prior.checked).filter(validHash).slice(0,2200);
        if(validHash(prior.snapshot) && Number.isSafeInteger(prior.cursor) && prior.cursor>=0){
          output.state.snapshot=prior.snapshot;output.state.cursor=prior.cursor;
        }
      }
    }
    return output;
  }
  return {status:"blocked",text:"Непозната задача. Не е изпълнена проверка.",state:{},notify:true};
};
