/* A template owns the prose. The editor, saved file and print view use the
   same ordered fields, so repeated dotted lines never identify a person. */
(function(w){
'use strict';
const kinds = Object.freeze({
  deposit:'Разписка за депозит',
  'rent-mgmt':'Договор за управление на наем',
  rent:'Договор за наем',
  viewing:'Договор за оглед при покупко-продажба на недвижим имот',
  pre:'Предварителен договор'
});
const roles = { seller:'Продавач', tenant:'Наемател', landlord:'Наемодател', buyer:'Купувач' };
const labels = {
  name:'Име и фамилия',egn:'ЕГН',address:'Постоянен адрес',idNo:'Номер на личната карта',
  idIssuer:'Издадена от',idDate:'Дата на издаване',region:'Област',municipality:'Община',
  town:'Населено място',street:'Улица или квартал',number:'Номер, блок, вход, етаж, апартамент',
  deposit:'Депозит в евро',depositWords:'Депозит с думи',price:'Цена в евро',priceWords:'Цена с думи',
  deed:'Данни за нотариалния акт',cadastre:'Кадастрален идентификатор на имота',property:'Описание на имота',date:'Дата',phone:'Телефон'
};
const receiptKeys = ['buyer.name','buyer.egn','buyer.region','buyer.municipality','buyer.town','buyer.street','buyer.number','deposit','depositWords','property','price','priceWords','date'];
const idKeys = ['name','egn','idNo','idDate','idIssuer','address','region','municipality','town','street','number'];
const esc = s => String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const blank = (key,dots='………………')=>({key,dots,value:''});
const raw = f => typeof f==='string' ? f : f.value||f.dots;
const text = sheet => sheet.parts.map(raw).join('');
const fields = sheet => sheet.parts.filter(p=>typeof p!=='string');
const supports = (sheet,role)=>!!sheet && Object.hasOwn(roles,role)&&fields(sheet).some(f=>f.key.startsWith(role+'.'));
const faceRoles = sheet => Object.keys(roles).filter(role=>supports(sheet,role));
function label(key){
  const [a,b]=key.split('.');
  if(b)return roles[a]+' · '+labels[b];
  return labels[key]||'Поле '+key.slice(1);
}
function receipt(original) {
  // Do not change any original words, punctuation or signature lines.
  let count=0;
  const parts=original.split(/([.…]{2,})/g).map((s,i)=>i%2?blank(receiptKeys[count++],s):s);
  if(count!==receiptKeys.length||!original.startsWith('Недвижими\n\nРАЗПИСКА\n'))throw Error('Разписката не е цяла. Отвори отново образеца.');
  return {kind:'deposit',parts};
}
// Older versions used a generic dotted slot here. Only upgrade the slot
// following this exact heading. Never use a guessed numeric field index.
const prefixes={deed:'Описан в документ за собственост ',cadastre:'Кадастрален идентификатор на имота '};
function identifyDeed(sheet){
  if(sheet.kind!=='pre')return sheet;
  const i=sheet.parts.findIndex((f,i)=>/^f\d+$/.test(f.key)&&sheet.parts[i-1]?.endsWith?.(prefixes.deed));
  if(i>=0)sheet.parts[i]={...sheet.parts[i],key:'deed'};
  return sheet;
}
function preMode(sheet){
  if(sheet?.kind!=='pre')return '';
  return sheet.parts.find((f,i)=>Object.hasOwn(prefixes,f.key)&&sheet.parts[i-1]?.endsWith?.(prefixes[f.key]))?.key||'';
}
function switchDeed(sheet,mode,value){
  const was=preMode(sheet);
  if(!was||!Object.hasOwn(prefixes,mode))throw Error('В тази версия липсва полето за имота.');
  const parts=sheet.parts.slice(),i=parts.findIndex(p=>p.key===was);
  parts[i-1]=parts[i-1].slice(0,-prefixes[was].length)+prefixes[mode];
  parts[i]={...parts[i],key:mode,value};
  return {kind:'pre',parts};
}
function fromCRM(kind,contracts) {
  if(!Object.hasOwn(kinds,kind)||kind==='deposit')throw Error('Непознат вид документ.');
  const rent=kind==='rent'||kind==='rent-mgmt';
  const markers=[];
  const point=key=>{markers.push(key);return '⟦'+(markers.length-1)+'⟧';};
  const party=role=>Object.fromEntries(['name','egn','idNo','idDate','idIssuer','address','phone'].map(k=>[k,point(role+'.'+k)]));
  // Existing CRM templates determine exactly which attributes occur in each role.
  // Never run arbitrary pasted HTML. Only use the bundled renderer with sentinel strings.
  const source=contracts.render(kind,{date:point('date')},party(rent?'tenant':'buyer'),party(rent?'landlord':'seller'),null).html;
  const body=source.split(/<body[^>]*>/i)[1].split('</body>')[0];
  const plain=body.replace(/<br\s*\/?>/gi,'\n').replace(/<\/h1>/gi,'\n\n').replace(/<\/(?:p|h2|div)>/gi,'\n')
    .replace(/<[^>]*>/g,'').replace(/&(?:amp|nbsp|lt|gt|quot|#39);/g,x=>({'&amp;':'&','&nbsp;':' ','&lt;':'<','&gt;':'>','&quot;':'"','&#39;':"'"})[x])
    .replace(/\n{3,}/g,'\n\n').trim();
  const parts=[];let end=0,index=0;
  for(const match of plain.matchAll(/⟦(\d+)⟧|…[.…]+|\.{3,}/g)){
    const start=match.index, before=plain.slice(end,start);
    if(before)parts.push(before);
    if(match[1]!=null){
      const key=markers[Number(match[1])];
      if(!key)throw Error('Неуспешно зареждане на полетата.');
      parts.push(blank(key,key.endsWith('.name')?'……………………………………':key.endsWith('.address')?'…………………………………………':'………………'));
    }else if(/(?:подпис|продавач[иа]?|купувач[иа]?|наемател[ия]?|наемодател[ия]?)[:\s\d.]*$/iu.test(before.split('\n').pop()))parts.push(match[0]);
    else parts.push(blank('f'+(++index),match[0]));
    end=start+match[0].length;
  }
  if(end<plain.length)parts.push(plain.slice(end));
  return identifyDeed({kind,parts});
}
function amountWords(value,words) {
  const entry=value.trim();
  if(!/^(?:\d{1,9}|\d{1,3}(?:[ \u00a0\u202f]\d{3}){1,2})(?:[.,]\d{1,2})?$/.test(entry))return '';
  const clean=entry.replace(/[\s\u00a0]/g,'').replace(',','.');
  if(!/^\d{1,9}(\.\d{1,2})?$/.test(clean)||Number(clean)<=0)return '';
  const [whole,cents]=clean.split('.');
  return words(Number(whole))+(cents&&Number(cents)?' и '+cents.padEnd(2,'0')+'/100':'');
}
function set(sheet,key,value,words){
  const old=fields(sheet).find(f=>f.key===key)?.value;
  const money=(key==='deposit'||key==='price')&&words;
  const parts=sheet.parts.map(p=>{
    if(p.key===key)return {...p,value};
    if(money&&p.key===key+'Words'&&(key==='deposit'&&sheet.kind==='deposit'&&old!==value||!p.value||p.value===amountWords(old||'',words)))return {...p,value:amountWords(value,words)};
    return p;
  });
  return {kind:sheet.kind,parts};
}
function fill(sheet,role,values) {
  if(!supports(sheet,role))throw Error('За избраната роля няма полета в този образец.');
  const target=fields(sheet).filter(f=>f.key.startsWith(role+'.')&&idKeys.includes(f.key.split('.')[1]));
  const norm=s=>s.toUpperCase().replace(/[\s.,–-]/g,'');
  for(const f of target){
    const key=f.key.split('.')[1];
    if(f.value&&['name','idNo','egn'].includes(key)&&values[key]&&norm(f.value)!==norm(values[key]))
      throw Error('В полетата за '+roles[role].toLowerCase()+' има други данни. Провери ролята и картата. Няма промяна.');
  }
  const names=target.filter(f=>['name','idNo','egn'].includes(f.key.split('.')[1])&&f.value);
  if(names.length&&!names.some(f=>norm(f.value)===norm(values[f.key.split('.')[1]]||'')))
    throw Error('Картата не потвърждава въведените данни за този човек. Добави и другата страна или допиши ръчно.');
  const done=new Set(),missing=new Set(),kept=new Set();
  const parts=sheet.parts.map(p=>{
    if(!target.includes(p))return p;
    const k=p.key.split('.')[1];
    if(p.value){kept.add(k);return p;}
    if(typeof values[k]!=='string'||!values[k].trim()){missing.add(k);return p;}
    done.add(k);
    return {...p,value:values[k].trim()};
  });
  return {sheet:{kind:sheet.kind,parts},filled:done.size,missing:[...missing].map(k=>labels[k]),kept:kept.size};
}

// Keep only positions and field names alongside the document, never a second
// copy of the scanned card, an OCR transcript or information absent from the form.
function positions(sheet){
  let at=0;
  const list=[];
  for(const p of sheet.parts){
    if(p.key)list.push([at,raw(p).length,p.key,p.dots,!!p.value]);
    at+=raw(p).length;
  }
  return JSON.stringify([sheet.kind,list]);
}
function restore(source,serialized) {
  try {
    if(!serialized||typeof serialized!=='string'||serialized.length>32768)return null;
    const [kind,slots]=JSON.parse(serialized);
    if(!Object.hasOwn(kinds,kind)||!Array.isArray(slots)||!slots.length||slots.length>150)return null;
    const parts=[];
    let at=0;
    for(const [start,n,key,dots,used] of slots){
      if(!Number.isInteger(start)||!Number.isInteger(n)||n<1||start<at||start+n>source.length||
        typeof key!=='string'||typeof dots!=='string'||!/^[.…_]{1,2048}$/.test(dots))return null;
      const [role,field,...more]=key.split('.');
      if(more.length||!(field?Object.hasOwn(roles,role)&&Object.hasOwn(labels,field):
        Object.hasOwn(labels,key)||/^f\d{1,3}$/.test(key)))return null;
      if(start>at)parts.push(source.slice(at,start));
      const v=source.slice(start,start+n);
      if(!used&&v!==dots)return null;
      parts.push({key,dots,value:used?v:''});
      at=start+n;
    }
    if(at<source.length)parts.push(source.slice(at));
    return identifyDeed({kind,parts});
  }catch{return null;}
}
// Reuse exact offsets for Ted's explicit field updates. A change to prose
// goes to the ordinary text editor instead of restoring an obsolete layout.
function applied(sheet,patches,source) {
  if(!sheet||!Array.isArray(patches))return null;
  let at=0;
  const parts=sheet.parts.map(p=>{
    const start=at;
    at+=raw(p).length;
    if(!p.key)return p;
    const patch=patches.find(item=>item.start===start&&item.op==='replace'&&item.anchor===raw(p));
    if(!patch)return p;
    return {...p,value:patch.text};
  });
  const result={kind:sheet.kind,parts};
  return text(result)===source?result:null;
}

// Generated punctuation stays out of editable text and prints with backgrounds off.
const leader='.'.repeat(216);
const printCSS=`
.nd-doc{font:12pt/1.36 "Times New Roman",Times,"Liberation Serif",serif;color:#111;overflow-wrap:anywhere;white-space:normal;overflow:visible}
.nd-doc p{margin:0 0 .45em;text-align:justify;orphans:2;widows:2;line-height:inherit;color:inherit;font:inherit}
.nd-doc .dc-brand{text-align:center;color:#66021c;font-style:italic;font-weight:bold;margin:0 0 .08em}
.nd-doc .dc-heading{text-align:center;margin:0 0 .85em;font:bold 1.24em/1.22 "Times New Roman",Times,serif;break-after:avoid}
.nd-doc.deposit .dc-heading{letter-spacing:.08em;font-size:1.55em}
.nd-doc .dc-value{font-weight:bold;white-space:pre-wrap;overflow-wrap:anywhere}
.nd-doc .dc-empty{display:inline-block;vertical-align:baseline;line-height:1;height:1.06em;min-width:5.5em;max-width:100%;position:relative;box-sizing:border-box}
.nd-doc .dc-empty::before,.nd-doc .dc-ink::before{content:"${leader}";position:absolute;bottom:-.18em;left:0;right:0;overflow:hidden;text-align:left;text-indent:0;font:normal 1em/1 "Times New Roman",Times,"Liberation Serif",serif;color:#242124;letter-spacing:.055em;white-space:nowrap;pointer-events:none;user-select:none}
.nd-doc .dc-ink{position:relative;display:inline-block;width:7em;max-width:100%;height:1em;vertical-align:baseline}
.nd-doc .dc-ink>span{display:none}
.nd-doc .dc-signatures{break-inside:avoid;margin-top:1.5em}
.nd-doc .dc-signatures p{display:grid;grid-template-columns:58% 42%;text-align:left;margin-bottom:1.52em;font-weight:700}
.nd-doc.deposit .dc-indent{text-indent:2em}
.nd-doc.deposit .dc-buyer{margin-bottom:1em}
.nd-doc.deposit .dc-buyer{line-height:1.73;text-align:left}
.nd-doc.deposit .dc-name.dc-empty{width:53%}
.nd-doc.deposit .dc-egn.dc-empty{width:19%}
.nd-doc.deposit .dc-region.dc-empty{width:35%}
.nd-doc.deposit .dc-municipality.dc-empty{width:26%}
.nd-doc.deposit .dc-town.dc-empty{width:21%}
.nd-doc.deposit .dc-street.dc-empty{width:40%}
.nd-doc.deposit .dc-number.dc-empty{width:7%;min-width:1.6em}
.nd-doc.deposit .dc-payment{line-height:1.62;text-align:left;margin-bottom:.62em}
.nd-doc.deposit :is(.dc-depositWords,.dc-priceWords).dc-empty{width:40%}
.nd-doc.deposit :is(.dc-deposit,.dc-price).dc-empty{width:20%}
.nd-doc.deposit .dc-property{display:inline;box-sizing:border-box;text-align:justify;line-height:1.55;white-space:pre-wrap}
.nd-doc.deposit .dc-property.dc-empty{display:inline-block;vertical-align:baseline;width:98%;height:13.6em}
.nd-doc.deposit .dc-property.dc-empty::before{content:"${leader.repeat(8)}";top:.18em;bottom:-.18em;white-space:normal;word-break:break-all;line-height:1.7}
.nd-doc.deposit p.dc-indent{line-height:1.46;margin-top:.62em}
.nd-doc.deposit .dc-signatures{margin-top:2.1em}
.nd-doc .dc-empty.dc-line{display:block;width:99%;height:1.2em}
.nd-doc .dc-party{margin-top:.7em}
.nd-doc p.dc-line-p{margin:0 0 .1em}
@media print{.nd-doc .dc-signatures p:last-child{margin-bottom:0}.nd-doc .dc-heading{break-after:avoid}.nd-doc .dc-property{break-inside:avoid}}
`;

function markup(sheet,edit=false) {
  function cell(f,i) {
    const key=f.key.split('.').at(-1);
    const separateLine=(!sheet.parts[i-1]||sheet.parts[i-1].endsWith?.('\n'))&&(!sheet.parts[i+1]||sheet.parts[i+1].startsWith?.('\n'));
    const cls='dc-value dc-'+key+(f.value.trim()?'':' dc-empty')+((separateLine||f.dots.length>53)&&key!=='property'?' dc-line':'');
    const attr=edit?' data-slot="'+i+'" role="textbox" aria-label="'+esc(label(f.key))+'" title="'+esc(label(f.key))+'" contenteditable="plaintext-only" tabindex="0" spellcheck="false" autocapitalize="off" data-nodictate'+
      (['egn','price','deposit'].includes(key)?' inputmode="'+(key==='egn'?'numeric':'decimal')+'"':''):'';
    return '<span class="'+cls+'"'+attr+'>'+esc(f.value)+'</span>';
  }
  const printed=s=>esc(s).replace(/(\S)?(_{3,})/g,(_,prev,stroke)=>(prev||'')+(prev===':'?' ':'')+'<span class="dc-ink"><span>'+stroke+'</span></span>');
  let html=sheet.parts.map((p,i)=>p.key?cell(p,i):printed(p)).join('');
  if(sheet.kind==='deposit'){
    const [brand,title,buyer,confirm,payment,terms,fee,ending,date,signature]=html.split('\n\n');
    if(!signature||!date.includes('\t')||!signature.includes('\t'))return '<div class="nd-doc">'+esc(text(sheet))+'</div>';
    const close=ending.split(' При отказ ');
    const pair=row=>'<p>'+row.split('\t').map(s=>'<span>'+s+'</span>').join('')+'</p>';
    html='<p class="dc-brand">'+brand+'</p><p class="dc-heading">'+title+'</p>'+
      '<p class="dc-buyer">'+buyer.replace(/,\s*с постоянен/,',<br>с постоянен').replace(/, гр\s*</,',<br>гр <')+'</p>'+
      '<p class="dc-indent"><b>'+confirm+'</b></p>'+
      '<p class="dc-payment">'+payment.replace('Платих сумата','<b>Платих сумата</b>').replace('евро/ , като','евро/ ,<br>като').replace('<span class="dc-value dc-property','<br><span class="dc-value dc-property').replace(', за сумата от',',<br><b>за сумата от</b>')+'</p>'+
      [terms,fee,close[0],close.length>1?'При отказ '+close.slice(1).join(' При отказ '):''].filter(Boolean).map(s=>'<p class="dc-indent">'+s.replace('КУПУВАЧЪТ','<b>КУПУВАЧЪТ</b>').replace('3 – три  %','<b>3 – три %</b>')+'</p>').join('')+
      '<div class="dc-signatures">'+pair(date)+pair(signature)+'</div>';
  }else{
    const split=html.indexOf('\n\n');
    const heading=html.slice(0,split<0?html.indexOf('\n'):split);
    html='<p class="dc-heading">'+heading.replace(/\n/g,'<br>')+'</p>'+html.slice(heading.length).trim().split('\n').filter(Boolean).map(line=>{
      const cls=line.includes('dc-line')?'dc-line-p':line.includes('dc-name')?'dc-party':'';
      return '<p class="'+cls+'">'+line+'</p>';
    }).join('');
  }
  return '<div class="nd-doc '+esc(sheet.kind)+'">'+html+'</div>';
}
const API=Object.freeze({kinds,roles,labels,label,text,fields,supports,faceRoles,receipt,fromCRM,preMode,switchDeed,amountWords,set,fill,restore,positions,markup,printCSS,applied});
if(w){
  w.DocForms=API;
  if(w.document&&!w.document.getElementById('dc-print-style')){
    const style=w.document.createElement('style');style.id='dc-print-style';style.textContent=printCSS;w.document.head.appendChild(style);
  }
}else if(typeof module!=='undefined'&&module.exports)module.exports=API;
})(typeof window==='object'?window:null);
