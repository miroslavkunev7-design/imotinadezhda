'use strict';
const C=require('../mobile/crm/ted-core.js');
const {ok,walk,fail,bg,period}=C;
const {createHash}=require('node:crypto');
const {inflateRawSync}=require('node:zlib');
const sha=buf=>createHash('sha256').update(buf).digest('hex');
const norm=s=>String(s||'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^a-zа-я0-9]/g,'');
const latin=s=>norm(s).replace(/[а-я]/g,x=>('a b v g d e zh z i y k l m n o p r s t u f h ts ch sh sht a y yu ya'.split(' ')['абвгдежзийклмнопрстуфхцчшщъьюя'.indexOf(x)]||x));
const titles={kvk:'Регистрация на фирмата – KVK',company:'Регистрация на фирмата',bank:'Банково извлечение',annual:'Годишен финансов отчет',invoice:'Фактури',id:'Лична карта',address:'Адресна регистрация – BRP',property:'Снимка на имот',plan:'Архитектурен чертеж',video:'Видеоклип',proof:'Доказателство',other:'Документ'};
function docType(s){
 const t=norm(s);
 if(/фактур|invoice|factuur/.test(t))return 'invoice';
 if(/годиш.*(?:отчет|доклад)|финансовотчет|annual(?:financial|report)|jaarrekening/.test(t))return 'annual';
 if(/личнакарта|личникарт|identitycard|idcard|identiteitskaart/.test(t))return 'id';
 if(/адресна.*регистрац|brp|basisregistratiepersonen/.test(t))return 'address';
 if(/kvk|регистраци.*фирм|фирмен.*регист|companyregistration|kamervankoophandel/.test(t))return 'company';
 if(/банков.*извлечени|извлечени.*(?:сметк|банк)|bankstatement|accountstatement|bankafschrift|rekeningafschrift/.test(t)||/^извлечени/.test(t))return 'bank';
 if(/чертеж|архитектур/.test(t))return 'plan';
 return /снимк.*имот/.test(t)?'property':'other'
}
function identity(client,info){
 const owners=[client.name,client.company,client.companyName,client.firm].filter(v=>typeof v==='string').map(latin).filter(x=>x.length>5);
 const names=(info.owners||[]).filter(v=>typeof v==='string'&&v.trim()).map(latin);
 if(!names.length||!owners.length||info.identityClear!==true)return 'unknown';
 // A single match among unrelated holders is not proof of ownership.
 if(names.every(v=>owners.includes(v)))return 'match';
 if(names.some(v=>v.length<=5||owners.some(a=>a.includes(v)||v.includes(a))))return 'unknown';
 return 'other'
}
function idSide(n){
 const front=/(?:^|[^а-я])(?:лице|лицева)(?:$|[^а-я])|\bfront\b/i.test(n.label);
 const back=/(?:^|[^а-я])(?:гръб|обратна)(?:$|[^а-я])|\bback\b/i.test(n.label);
 if(n.sides==='both'||front&&back||front&&n.sides==='back'||back&&n.sides==='front')return 'both';
 return n.sides||(front?'front':back?'back':'both')
}
function requiredPeriod(n,parent,kind){
 const dates=String(n.label).match(/\b(?:19|20)\d{2}(?:-(?:0[1-9]|1[0-2]))?\b/g)||[];
 const y=dates[0]?.slice(0,4);
 if(new Set(dates).size>1||n.period&&parent&&n.period!==parent&&!n.period.startsWith(parent+'-'))return null;
 const p=n.period||parent||((kind==='annual'||dates[0]?.length===7)&&dates[0])||'';
 if(p&&y&&(!p.startsWith(y)||dates[0].length===7&&p!==dates[0]))return null;
 if(kind==='annual'&&p.length!==4||kind==='bank'&&p.length!==7)return null;
 return p
}
function periods(info){
 const out=new Set();
 for(const r of info.ranges||[]){
  if(!C.validDate(r.from)||!C.validDate(r.to)||r.from>r.to||r.full!==true||r.from<'1900-01-01'||r.to>'2199-12-31')continue;
  const yearly=info.kind==='annual',start=r.from.slice(0,yearly?4:7);
  for(let i=0;i<120;i++){
    const p=period(start,i,yearly),begin=p+(yearly?'-01-01':'-01');
    if(begin>r.to)break;
    const end=new Date(Date.parse(period(start,i+1,yearly)+(yearly?'-01-01':'-01'))-86400000).toISOString().slice(0,10);
    if(begin>=r.from&&end<=r.to)out.add(p)
  }
 }
 return [...out].sort()
}
function filename(info,ext){
 const p=periods(info),side=info.kind==='id'?{front:'Лице',back:'Гръб',both:'Лице и гръб'}[info.side]:'';
 const label=(['other','video'].includes(info.kind)?String(info.title||titles[info.kind]).replace(/[\\/:*?"<>|\x00-\x1f]/g,' ').slice(0,78):titles[info.kind])||'Документ';
 return [label,side||p.slice(0,8).map(k=>bg(k).replace(/ г\.$/,'').replace(/^./,z=>z.toUpperCase())).join(', ')||(C.validDate(info.date)?info.date:'')].filter(Boolean).join(' – ').slice(0,170)+'.'+ext
}
function match(cards,info,who){
 const result={ids:[],choices:[],status:'За проверка',periods:periods(info)};
 if(who!=='match'||info.clear!==true||!Object.hasOwn(titles,info.kind)||['other','proof','video','property','plan'].includes(info.kind))return result;
 if(info.complete!==true){if(info.complete===false)result.status='Непълен';return result}
 const kind=info.kind==='kvk'?'company':info.kind;
 const candidates=[];
 function visit(n,k,p,trail){
   const path=trail.concat(n.label),type=n.docKind||docType(n.label);
   const tag=type==='other'?k:type==='kvk'?'company':type;
   if(n.type==='task'&&tag===kind){
    if(/изплащ|плат[еи]|плащан|депозит|одобр|подпис|завер|потвърд|проверен|валидир|изпрат|подад|разрешение|оферт|съгласие|погася|разписк|съдлъжник|поръчител|\b(?:paid|payment|deposit|approved|signed|verified|offer)\b/i.test(path.join(' ')))return;
    if(n.status&&['Проверен','Необходима е актуализация','Одобрен от съответната институция'].includes(n.status))return;
    const per=requiredPeriod(n,p,kind);
    if(per===null||per&&!result.periods.includes(per))return;
    const side=kind==='id'?idSide(n):'';
    // Category-only matches cannot satisfy arbitrary children such as "Данъчна декларация".
    if(type==='other'&&!per&&!(kind==='id'&&(side!=='both'||n.sides||/лице|гръб|front|back/i.test(n.label))))return;
    if(kind==='id'&&(!['front','back','both'].includes(info.side)||side!=='both'&&info.side!=='both'&&info.side!==side))return;
    candidates.push({id:n.id,path:path.join(' › '),period:per,side})
   }
   for(const c of n.children||[])visit(c,tag,n.period||p,path)
 }
 for(const root of cards)visit(root,'other','',[]);
 if(['bank','annual'].includes(kind)&&!result.periods.length){result.status='Непълен';return result}
 for(const p of new Set(candidates.map(x=>x.period))){
  const group=candidates.filter(x=>x.period===p);
  if(group.length===1)result.ids.push(group[0].id);
  else if(kind==='id'&&info.side==='both'&&group.length===2&&group.some(x=>x.side==='front')&&group.some(x=>x.side==='back'))result.ids.push(...group.map(x=>x.id));
  else result.choices.push(...group)
 }
 if(result.choices.length){result.ids=[];return result}
 if(result.ids.length)result.status='Получен';
 return result
}
function link(cards,doc,ids,reviewed=false){
 const changed=[];
 for(const id of ids){
  const n=C.locate(cards,id)?.n;ok(n,'Липсва графа');
  const links=n.files||(n.files=[]);
  if(!links.some(x=>x.docId===doc.docId))links.push({docId:doc.docId,name:doc.name,side:doc.side||'',sha256:doc.sha256,manual:reviewed});
  if(n.type!=='task'||reviewed)continue;
  const sides=links.filter(x=>!x.manual).map(x=>x.side),both=sides.includes('both')||sides.includes('front')&&sides.includes('back');
  if(doc.kind==='id'&&idSide(n)==='both'&&!both){doc.status='Непълен';if(!n.done)n.status='Непълен';continue}
  if(n.done)continue;n.autoChecked=true;n.done=true;n.state='done';n.status='Получен';changed.push(id)
 }
 return changed
}
// Read only the bounded XML entries we need. Never unpack paths or run macros.
function office(buf){
 const marker=buf.lastIndexOf(Buffer.from([80,75,5,6]));
 ok(marker>=0&&marker+22<=buf.length,'Неизвестен офис файл');
 let o=buf.readUInt32LE(marker+16),size=0,out=[],shared=[];
 for(let i=0;i<Math.min(2000,buf.readUInt16LE(marker+10));i++){
   ok(o+46<=marker&&buf.readUInt32LE(o)===0x02014b50,'Невалиден архив');
   const method=buf.readUInt16LE(o+10),len=buf.readUInt32LE(o+20),n=buf.readUInt16LE(o+28),offset=buf.readUInt32LE(o+42);
   const name=buf.toString('utf8',o+46,o+46+n);
   o+=46+n+buf.readUInt16LE(o+30)+buf.readUInt16LE(o+32);
   if(!/^(word\/document|xl\/sharedStrings|xl\/worksheets\/sheet\d+)\.xml$/.test(name))continue;
   ok(offset+30<=marker&&buf.readUInt32LE(offset)===0x04034b50&&!(buf.readUInt16LE(offset+6)&1),'Защитен или повреден архив');
   const st=offset+30+buf.readUInt16LE(offset+26)+buf.readUInt16LE(offset+28);
   ok(st+len<=buf.length&&(method===0||method===8));let data=buf.subarray(st,st+len);
   if(method===8)data=inflateRawSync(data,{maxOutputLength:5e6});
   size+=data.length;ok(size<=12e6,'Обемът надвишава границата за прочит');
   let txt=data.toString('utf8');
   if(name==='word/document.xml')txt=txt.replace(/<\/w:(?:p|tr|tc)>|<w:(?:tab|br)\b[^>]*>/g,' ').replace(/<[^>]*>/g,'');
   if(name.includes('sharedStrings'))shared=Array.from(txt.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g),m=>m[1].replace(/<[^>]*>/g,''));
   else out.push(txt)
 }
 const decode=s=>s.replace(/&(lt|gt|amp|quot|apos|#\d+|#x[\da-f]+);/gi,(all,key)=>{
   if(key[0]!=='#')return {lt:'<',gt:'>',amp:'&',quot:'"',apos:"'"}[key]||all;
   const code=key[1]==='x'?parseInt(key.slice(2),16):Number(key.slice(1));return code>0&&code<=0x10ffff?String.fromCodePoint(code):all
 });
 let remaining=12000000;
 return out.map(x=>decode(x.replace(/<c\b[^>]* t="s"[^>]*>\s*<v>(\d+)<\/v>\s*<\/c>/g,(_,i)=>{const value=shared[i]||'';remaining-=value.length+2;ok(remaining>0,'Обемът надвишава границата за прочит');return ' '+value+' '}).replace(/<[^>]*>/g,' ').replace(/\s+/g,' '))).join('\n')
}
function extract(buf,ext){
 if(['txt','csv','md','rtf','tsv','json'].includes(ext)){
  if(buf[0]===255&&buf[1]===254)return new TextDecoder('utf-16le').decode(buf);
  if(buf[0]===254&&buf[1]===255)return new TextDecoder('utf-16be').decode(buf);
  try{return new TextDecoder('utf-8',{fatal:true}).decode(buf)}catch{return new TextDecoder('windows-1251').decode(buf)}
 }
 if(['xlsx','docx'].includes(ext))return office(buf);
 return ''
}
function clean(raw){
 const kind=Object.hasOwn(titles,raw.kind)?raw.kind:'other';
 const info={kind,title:String(raw.title||'').slice(0,100),date:C.validDate(raw.date)?raw.date:'',side:kind==='id'&&['front','back','both'].includes(raw.side)?raw.side:'',owners:Array.isArray(raw.owners)?raw.owners.filter(v=>typeof v==='string').slice(0,6):[],identityClear:raw.identityClear===true&&Array.isArray(raw.owners)&&raw.owners.length<=6&&raw.owners.every(v=>typeof v==='string'&&v.length>2&&v.length<280),clear:raw.clear===true,complete:typeof raw.complete==='boolean'?raw.complete:undefined,
 ranges:Array.isArray(raw.ranges)?raw.ranges.filter(r=>r&&C.validDate(r.from)&&C.validDate(r.to)&&r.full===true).slice(0,120).map(r=>({from:r.from,to:r.to,full:true})):[]};
 return info
}
// Recheck links on every read, including restored history. A manual tick stays independent.
function reconcile(cards,docs){
 const live=new Set(docs.map(x=>x.docId));
 for(const n of C.walk(cards)){
  if(!n.files?.length)continue;
  const kept=n.files.filter(f=>live.has(f.docId));
  if(kept.length===n.files.length)continue;
  const prior=n.files.filter(f=>!f.manual),sides=kept.filter(f=>!f.manual).map(f=>f.side);
  const two=prior.some(f=>f.side)&&idSide(n)==='both';
  if(!sides.length||two&&!sides.includes('both')&&!(sides.includes('front')&&sides.includes('back'))){
   if(n.autoChecked||n.autoChecked===undefined&&n.status==='Получен'&&n.done&&prior.length){
    n.done=false;n.state='waiting';delete n.autoChecked
   }
   if(n.status==='Получен'||n.status==='Непълен')n.status=sides.length?'Непълен':'Очаква се'
  }
  n.files=kept
 }
}
module.exports={reconcile,sha,titles,docType,identity,periods,filename,match,link,extract,clean};
