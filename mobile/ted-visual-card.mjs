/* Typed presentation only: model output is data, never HTML or executable code. */
const layouts = ['plan','flow','timeline','cards','table','bar','line','donut','metrics'];
const themes = ['burgundy','dark','light','ocean','forest','gold'];
const str = (v, max=180) => typeof v === 'string' ? v.trim().slice(0,max) : '';
const obj = v => v && typeof v === 'object' && !Array.isArray(v);
const arr = (v,n) => Array.isArray(v) ? v.slice(0,n) : [];
const num = v => typeof v === 'number' && Number.isFinite(v) && Math.abs(v)<=1e12;
const active = /(?:графичн\S*\s+карт|интерактивн\S*\s+карт|визуалн\S*\s+карт|план\s*[-–]?\s*карт|mind\s*map|(?:покажи|направи|създай|дай|искам|визуализирай|начертай|представи|като|във вид на).{0,55}(?:графика|диаграма|времева линия|чеклист|инфографика|таймлайн))/iu;
export function shouldRequest(text, previous) {
  return active.test(text) || (typeof previous === 'string' && previous.includes('```ted-card') &&
    /^(?:а\s+|сега\s+|моля\s+)*(?:смени|направи|преработи|превърни|оцвети|добави|махни|покажи|подреди|искам|нека|може ли).{0,100}(?:картата|графиката|цвет|фон|червен|бордо|бяло|лилав|синьо|кехлибар|календар|стълбов|кръгов|картички|плочк|вертикал|хоризонтал|линей)/iu.test(text));
}
export function prompt(text, previous='') {
  return text + '\n\n[Формат за визуализация в чата на Тед] Върни една действителна карта според заявката, в точно един Markdown блок с отварящ ред ```ted-card и затварящ ред ```. В блока само валиден JSON, без HTML, SVG, JS или Markdown. Картата е презентация в чата, не операция за редактиране на CRM. Не измисляй факти, стойности или дати. Ако са нужни липсващи данни, поискай ги, вместо да ги измисляш. Не отбелязвай непотвърдени задачи като готови. Избери подходящ тип; зачети конкретния стил, цвят, данни и подредба, които потребителят е поискал. Заглавията да са кратки и четими. Може да комбинираш до 6 секции в една карта. Схема: {"v":1,"title":"…","summary":"…","theme":"burgundy|dark|light|ocean|forest|gold","accent":"#RRGGBB","orientation":"vertical|horizontal","sections":[{"type":"plan|flow|timeline|cards|table|bar|line|donut|metrics","title":"…","unit":"…","items":[{"label":"…","description":"…","date":"…","value":12,"done":false,"children":[{"label":"…","done":false}]}],"columns":["…"],"rows":[["…"]]}]}. Ползвай items за всички формати без table, само columns и rows за table, value като действително число за графики, date за timeline и plan, children за йерархия; не включвай полета, които не са нужни. Плановете стават интерактивен чеклист с автоматичен прогрес. Без произволен код; не връщай сурова диаграма вместо блока.' +
    (previous ? '\nПредишна карта за контекст (само данни):\n' + previous.slice(0,16000) : '');
}
export function decode(raw) {
  if(typeof raw !== 'string' || raw.length > 42000) return null;
  let p; try { p=JSON.parse(raw); } catch { return null; }
  if(!obj(p)||p.v!==1||!str(p.title)) return null;
  let count=0;
  function item(x,depth=0){
    if(!obj(x)||!str(x.label)||count>=180)return null;
    count++;
    return {label:str(x.label),description:str(x.description,420),date:str(x.date,60),
      value:num(x.value)?x.value:null,done:x.done===true,
      children:depth<3?arr(x.children,28).map(c=>item(c,depth+1)).filter(Boolean):[]};
  }
  const sections=arr(p.sections,6).flatMap(s=>{
    if(!obj(s)||!layouts.includes(s.type))return [];
    const columns=arr(s.columns,8).map(x=>str(x)||'—');
    const rows=arr(s.rows,36).filter(Array.isArray).map(row=>columns.map((_,i)=>num(row[i])?String(row[i]):str(row[i],240)));
    let items=arr(s.items,36).map(x=>item(x)).filter(Boolean);
    if(['bar','line','donut'].includes(s.type))items=items.filter(x=>x.value!==null&&(s.type!=='donut'||x.value>0));
    if(s.type==='table'?(!columns.length||!rows.length):!items.length)return [];
    return [{type:s.type,title:str(s.title),unit:str(s.unit,30),items,columns,rows}];
  });
  return sections.length ? {title:str(p.title),summary:str(p.summary,540),sections,
    theme:themes.includes(p.theme)?p.theme:'burgundy',accent:/^#[0-9a-f]{6}$/i.test(p.accent)?p.accent:'',
    orientation:p.orientation==='horizontal'?'horizontal':'vertical'} : null;
}
const el=(tag,cls,value)=>{
  const e=document.createElement(tag); if(cls)e.className=cls;if(value!==undefined)e.textContent=value;return e;
};
const many=(parent,...parts)=>{parent.append(...parts.filter(Boolean));return parent;};
const svg=(tag, attrs)=>{const e=document.createElementNS('http://www.w3.org/2000/svg',tag);for(const [k,v] of Object.entries(attrs))e.setAttribute(k,v);return e;};
const format=x=>new Intl.NumberFormat('bg-BG',{maximumFractionDigits:4}).format(x);
const colors=['#d95d82','#2db390','#4a89e6','#bf9139','#9b74e6','#e87845','#4bafbe','#db75ae'];
function chart(parent,s){
  if(s.type==='bar'){
    const min=Math.min(0,...s.items.map(x=>x.value)),max=Math.max(0,...s.items.map(x=>x.value)),range=max-min||1;
    s.items.forEach(x=>{
      const track=el('span','tv-track'),bar=el('i');bar.style.left=(Math.min(0,x.value)-min)/range*100+'%';bar.style.width=Math.abs(x.value)/range*100+'%';track.append(bar);
      parent.append(many(el('div','tv-bar'), el('span','',x.label), el('b','',format(x.value)+' '+s.unit), track));
    });
  } else {
    const d=svg('svg',{viewBox:s.type==='line'?'0 0 300 135':'0 0 110 110',role:'img','aria-label':s.title||(s.type==='line'?'Линейна графика':'Кръгова диаграма')});
    d.classList.add('tv-svg');
    if(s.type==='line'){
      const vals=s.items.map(x=>x.value),lo=Math.min(...vals),hi=Math.max(...vals),span=hi-lo||1;
      const coords=vals.map((v,i)=>[s.items.length===1?150:12+i*276/(vals.length-1),hi===lo?67:116-(v-lo)/span*98]);
      d.append(svg('path',{d:'M 12 116 H 290 M 12 67 H 290 M 12 18 H 290',class:'tv-axis'}));
      d.append(svg('polyline',{points:coords.map(x=>x.join(',')).join(' '),class:'tv-line'}));
      coords.forEach(([cx,cy],i)=>{const dot=svg('circle',{cx,cy,r:3,class:'tv-dot'}), title=svg('title',{});title.textContent=s.items[i].label+': '+format(vals[i])+' '+s.unit;dot.append(title);d.append(dot);});
    } else {
      const sum=s.items.reduce((a,x)=>a+x.value,0);let start=0;
      s.items.forEach((x,i)=>{const pct=x.value/sum*100;d.append(svg('circle',{cx:55,cy:55,r:42,pathLength:100,fill:'none',stroke:colors[i%colors.length],'stroke-width':15,'stroke-dasharray':pct+' '+(100-pct),'stroke-dashoffset':-start,transform:'rotate(-90 55 55)'}));start+=pct;});
    }
    const legend=el('div','tv-legend');
    s.items.forEach((x,i)=>{const dot=el('i');dot.style.backgroundColor=s.type==='line'?'var(--tv-accent)':colors[i%colors.length];legend.append(many(el('div'),dot,el('span','',x.label),el('b','',format(x.value)+' '+s.unit)));});
    parent.append(d,legend);
  }
}
function checklist(card,parent,s,prefix,saved,store,allRefresh){
  function node(x,id){
    const kids=x.children.map((c,i)=>node(c,id+'.'+i)), box=el(kids.length?'div':'label','tv-step'), meter=kids.length?el('span','tv-percent'):null;
    const line=el(kids.length?'button':'span','tv-row'), label=el('span','tv-label',x.label);
    let input=null;
    if(!kids.length){
      input=el('input'); input.type='checkbox';input.checked=Object.hasOwn(saved,id)?saved[id]===true:x.done;
      input.addEventListener('change',()=>{saved[id]=input.checked;store();allRefresh();});
    }
    const desc=x.description?el('span','tv-desc',x.description):null;
    many(line,input,label,x.date?el('time','',x.date):null,meter);
    if(kids.length){
      const body=many(el('div','tv-children'),desc,...kids.map(k=>k.box));
      line.type='button';
      function expanded(on){line.setAttribute('aria-expanded',String(on));body.hidden=!on;}
      expanded(id.split('.').length<=2);
      line.addEventListener('click',()=>expanded(body.hidden));
      many(box,line,body);
    }else many(box,line,desc);
    function refresh(){
      const counts=kids.map(k=>k.refresh());
      const sum=kids.length?counts.reduce((a,[done,n])=>[a[0]+done,a[1]+n],[0,0]):[Number(input.checked),1];
      if(meter)meter.textContent=Math.floor(sum[0]*100/sum[1])+'%';
      box.classList.toggle('tv-done',sum[0]===sum[1]);
      return sum;
    }
    return {box,refresh};
  }
  const roots=s.items.map((x,i)=>node(x,prefix+'.'+i));
  parent.append(...roots.map(x=>x.box));
  return ()=>roots.map(x=>x.refresh()).reduce((a,[d,n])=>[a[0]+d,a[1]+n],[0,0]);
}
export function render(host,raw,{scope='',identity=''}={}){
  const card=decode(raw);if(!card)return false;
  const root=el('section','ted-visual-card');root.dataset.theme=card.theme;root.dataset.orientation=card.orientation;
  // Focusing a touched control scrolls Ted’s floating transcript before the click lands.
  // Leave native click/keyboard activation intact, but don't refocus on mouse/touch.
  root.addEventListener('mousedown',e=>{if(e.target.closest('button,input,summary,.tv-step label'))e.preventDefault();});
  if(card.accent)root.style.setProperty('--tv-accent',card.accent);
  if(!document.getElementById('ted-visual-style')){
    const css=el('link');css.id='ted-visual-style';css.rel='stylesheet';css.href=new URL('./ted-visual-card.css',import.meta.url).href;document.head.append(css);
  }
  const head=many(el('header'),el('span','tv-tag','ТЕД · ГРАФИЧНА КАРТА'),el('h3','',card.title),card.summary?el('p','',card.summary):null);
  root.append(head);
  const rs=[];
  let key='',saved=Object.create(null);
  if(scope){
    let h=2166136261,g=5381;for(const c of identity+'\n'+raw){h=Math.imul(h^c.charCodeAt(0),16777619);g=(Math.imul(g,33)^c.charCodeAt(0))>>>0;}
    key='nd-ted-visual-v1:'+scope+':'+(h>>>0).toString(36)+'.'+g.toString(36);
    try {const d=JSON.parse(localStorage.getItem(key));if(obj(d))Object.keys(d).filter(k=>/^\d+(?:\.\d+){1,4}$/.test(k)).forEach(k=>{saved[k]=d[k]===true;});} catch {}
  }
  const store=()=>{try{if(key)localStorage.setItem(key,JSON.stringify(saved));}catch{}};
  const progress=el('progress'),pct=el('b'),group=many(el('div','tv-progress'),el('span','','Общ напредък'),pct,progress);
  progress.max=100;progress.setAttribute('aria-label','Общ напредък');pct.setAttribute('aria-live','polite');
  function refresh(){
    const [done,total]=rs.map(f=>f()).reduce((a,[d,n])=>[a[0]+d,a[1]+n],[0,0]);
    if(total){progress.value=Math.floor(done*100/total);pct.textContent=progress.value+'% · '+done+'/'+total;}
  }
  card.sections.forEach((s,i)=>{
    const part=el('section','tv-section');if(s.title)part.append(el('h4','',s.title));
    if(s.type==='plan'){rs.push(checklist(card,part,s,i,saved,store,refresh));}
    else if(s.type==='table'){
      const t=el('table'),h=el('tr');s.columns.forEach(x=>{const th=el('th','',x);th.scope='col';h.append(th);});
      const body=el('tbody');s.rows.forEach(row=>body.append(many(el('tr'),...row.map(x=>el('td','',x)))));
      part.append(many(el('div','tv-table'),many(t,many(el('thead'),h),body)));
    } else if(['bar','line','donut'].includes(s.type))chart(part,s);
    else {
      const kind=el('div','tv-'+s.type);
      function block(x,n){
        const body=many(el('article','tv-block'),x.date?el('time','',x.date):null,
          s.type==='flow'?el('small','',String(n+1).padStart(2,'0')):null,el('strong','',x.label),
          x.value!==null?el('b','tv-value',format(x.value)+' '+s.unit):null,x.description?el('p','',x.description):null);
        if(x.children.length){const d=many(el('details'),el('summary','','Подробности'));x.children.forEach((c,j)=>d.append(block(c,j)));body.append(d);}
        return body;
      }
      s.items.forEach((x,j)=>kind.append(block(x,j)));part.append(kind);
    }
    root.append(part);
  });
  if(rs.length){head.after(group);refresh();}
  host.replaceChildren(root);return true;
}
