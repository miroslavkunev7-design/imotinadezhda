/* Document library for the existing CRM. Authentication and file access stay with ND. */



 (function(w    ){
'use strict';
const {React:R,ReactDOM:DOM,ND:D,TedStore:Store}=w;
const h=R.createElement,{useState:state,useEffect:effect,useRef:ref}=R;
const host=document.getElementById('dhost')               ;
const start=new URLSearchParams(location.hash.replace(/^#\??/,''));
const queryStart=new URLSearchParams(location.search);
if(!location.hash&&queryStart.has('translations'))start.set('translations','');
const labels={contracts:'Договори',translations:'Легализиран превод',receipts:'Разписки'};
const singles={contracts:'Нов договор',translations:'Нов превод',receipts:'Нова разписка'};
const icons={contracts:'file-pen',translations:'languages',receipts:'coins'};
const langs={bg:'Български',en:'Английски',nl:'Нидерландски',de:'Немски',tr:'Турски',fr:'Френски',ru:'Руски',uk:'Украински',el:'Гръцки',it:'Италиански',ro:'Румънски',es:'Испански',pl:'Полски'};
const paths={languages:'M3 5h12M9 3v2M6 8a14 14 0 0 0 7 7M12 5a17 17 0 0 1-9 12m9 4 5-13 5 13m-8-4h6',right:'M9 5l7 7-7 7',back:'M19 12H5m7-7-7 7 7 7',down:'m6 9 6 6 6-6',generate:'M10 3l2.4 6.6L19 12l-6.6 2.4L10 21l-2.4-6.6L1 12l6.6-2.4L10 3Zm9-1v6m-3-3h6',download:'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5',upload:'M12 16V4m-5 5 5-5 5 5M4 16v5h16v-5',paper:'M5 2h10l4 4v16H5zM14 2v5h5M8 11h8m-8 4h8m-8 3h5',refresh:'M20 6v5h-5m5 0A8 8 0 1 0 19 16',search:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5 6 6',pen:'M4 16 16 4l4 4-12 12-5 1zM14 6l4 4'};
function icon(name       ){
 const d=paths[name];return h('svg',{className:'dh-icon',viewBox:'0 0 24 24','aria-hidden':true},d?h('path',{d}):h('use',{href:'#'+name}));
}
const btn=(title       ,fn    ,glyph       ,props    ={})=>h('button',{type:'button',onClick:fn,...props},glyph&&icon(glyph),h('span',null,title));
const norm=(s    )=>String(s||'').trim().normalize('NFC').toLocaleLowerCase('bg-BG');
const byDate=(r              )=>{const d=new Date(r.at);return isNaN(d.getTime())?'Без дата':d.toLocaleDateString('bg-BG',{day:'2-digit',month:'2-digit',year:'numeric'})};
const titleFor=(r              )=>r.title||r.name||'Без заглавие';
const fileLabel=(r              )=>[r.client,r.seller,r.prop_code||r.prop].filter(Boolean).join(' · ');
const ext=(r              )=>Store.ext(r);
const typeLabel=(r              )=>r.section==='translations'?(r.folder==='Оригинали за превод'?'Оригинал':r.translation_version?'Превод · версия '+r.translation_version:r.by==='ted'?'Автоматичен превод':'Качен документ'):r.parentId?'Нова версия':Store.supported(r)?'Текстов документ':r.kind==='deposit-rent'?'Наем':r.kind==='deposit'?'Покупко-продажба':r.kind?'По образец':'Качен документ';
function download(blob     ,name       ){
 const url=URL.createObjectURL(blob),a=document.createElement('a');
 a.href=url;a.download=name.replace(/[\\/:*?"<>|\x00-\x1f]/g,'-');document.body.appendChild(a);a.click();a.remove();
 setTimeout(()=>URL.revokeObjectURL(url),60000);
}
function printDraft(draft      ){
 const markup=Store.html(draft),page=w.open('','_blank');if(!page)throw Error('Разрешете изскачащите прозорци за печат.');
 page.opener=null;page.document.open();page.document.write(markup);page.document.close();
 Promise.all(Array.from(page.document.images,(im    )=>im.decode().catch(()=>{}))).then(()=>{page.focus();page.print()});
}
function Reader({row,back,edit,translate}    ){
 const [draft,setDraft]=state(null),[warning,warn]=state(''),[loading,wait]=state(true),[file,setFile]=state(null),[url,setURL]=state(''),[source,original]=state(false);
 const t=ext(row),pdf=t==='pdf',image=/^(jpg|jpeg|png|webp)$/.test(t);
 const savedTranslation=row.section==='translations'&&row.folder!=='Оригинали за превод'&&!row.translation_version&&row.path&&/^(pdf|jpe?g|png|docx|txt)$/.test(t);
 const [reading,scan]=state(false),[recognized,note]=state('');
/* „/translate-for-bank“ – същият превод като в Тед: PDF с празно място за шапка, „Превод от … на български език“, декларация на преводача. Дългите файлове – на части. */
 const [bankRun,setBankRun]=state(''),[bankDone,setBankDone]=state(null);
 async function bankTranslate(){
  if(bankRun||!row.document_id)return;
  setBankDone(null);warn('');setBankRun('Маршал започва превода…');
  try{
   /* запазен превод → превеждаме оригинала му (иначе се превежда самият превод) */
   let input={doc_id:row.source_document_id||row.document_id,max_ms:240000},tries=0;
   for(;;){
    const token=await D.token();
    const res=await fetch('/api/tools',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({tool:'documents.translate',input})});
    const value=await res.json().catch(()=>null),r=value&&value.result;
    if(!res.ok||!value||!value.ok||!r){if(input.job_id&&tries++<3&&(res.status>=500||!res.ok&&res.status===0)){await new Promise((ok)=>setTimeout(ok,3000));continue}throw Error((value&&value.error)||'Преводът спря. Опитайте отново.')}
    tries=0;
    if(r.status==='in_progress'){setBankRun('Преведени '+r.translated_pages+' от '+r.total_pages+' страници'+(r.language?' ('+r.language+')':'')+'…');input={job_id:r.job_id,max_ms:240000};continue}
    setBankDone(r);break;
   }
  }catch(e){warn(e.message||'Преводът спря.')}finally{setBankRun('')}
 }
 async function ocr(){
  if(reading||!row.document_id)return;
  if(!w.confirm('Да изпратя този документ за разчитане с AI от Маршал? Резултатът е за преглед и няма да промени оригинала.'))return;
  scan(true);warn('');
  try{
   const token=await D.token();
   const res=await fetch('/api/tools',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({tool:'documents.extract_text',input:{doc_id:row.document_id}})});
   const value=await res.json().catch(()=>null);
   const text=value?.result?.text;
   if(!res.ok||!value?.ok||value.result?.id!==row.document_id||!text?.trim())throw Error(value?.error||'Не е получен четим текст.');
   setDraft({title:titleFor(row),text,header:'',parentId:row.source==='contract'?row.id:'',meta:{
    source_document_id:row.source==='document'?row.id:row.source_document_id||'',client:row.client||'',client_id:row.client_id||'',seller:row.seller||'',seller_id:row.seller_id||'',prop:row.prop||'',prop_id:row.prop_id||'',prop_code:row.prop_code||'',date:row.date||'',kind:row.kind||(row.section==='receipts'?'receipt':'custom')
   }});
   original(false);note(text.length>=20000?'Достигнат е лимитът от 20 000 знака. Текстът може да е непълен. Сравнете го с оригинала.':'Маршал разчете текста автоматично. Сверете го с оригинала преди запис.');
  }catch(e){warn(e.message||'Неуспешен прочит.')}finally{scan(false)}
 }
 effect(()=>{
  let alive=true,local='';
  (async()=>{
    try{
     let blob;
     if(!Store.supported(row)){
      blob=await Store.original(row);if(!alive)return;
      setFile(blob);
      if(pdf||image){
       local=URL.createObjectURL(blob.slice(0,blob.size,pdf?'application/pdf':'image/'+(t==='jpg'?'jpeg':t)));
       setURL(local);if(image||row.section==='translations'){original(true);return}
      }
     }
     if(!image){
       const data=await Store.load(row,blob);
       if(alive)setDraft(data);
     }
    }catch(e){if(alive){if(!(local&&row.document_id&&row.section!=='translations'&&/^(Липсва четим текст|Документът няма четим текст)/i.test(e.message)))warn(e.message||'Неуспешен прочит.');original(!!local)}}
    finally{if(alive)wait(false)}
  })();return ()=>{alive=false;if(local)URL.revokeObjectURL(local)};
 },[row.key]);
 async function getFile(){try{download(file||await Store.original(row),titleFor(row)+(t?'.'+t:''))}catch(e){warn(e.message)}}
 return h('section',{className:'dh-reader'+(row.section==='translations'?' tr-reader':''),'aria-label':'Преглед на документ'},
  h('div',{className:'dh-controls'},btn('Назад',back,'back'),
   row.section==='translations'&&row.path&&/^(pdf|jpe?g|png|docx|txt)$/.test(t)&&btn(row.translation_version?'Отвори за редакция':'Добави за превод',()=>translate(false),'pen',{className:'dh-wine'}),
   savedTranslation&&btn('Преведи на български',()=>translate(true),'languages',{className:'dh-wine'}),
   row.document_id&&row.section==='translations'&&/^(pdf|jpe?g|png)$/.test(t)&&btn(bankRun?'Превеждам…':'Превод за банка (PDF)',bankTranslate,'languages',{className:'dh-wine',disabled:!!bankRun}),
   draft&&row.section!=='translations'&&btn(Store.supported(row)?'Редактирай':'Редактирай текста',()=>edit(draft),'pen',{className:'dh-wine'}),
   draft&&btn('Изтегли TXT',()=>download(new Blob(['\uFEFF',draft.text],{type:'text/plain;charset=utf-8'}),titleFor(row)+'.txt'),'download'),
   draft&&btn('Печат / PDF',()=>{try{printDraft(draft)}catch(e){warn(e.message)}},'printer'),
   draft&&url&&btn(source?'Текст':'Виж оригинала',()=>original(!source),'paper'),
   !loading&&row.section!=='translations'&&row.document_id&&url&&(!draft||source)&&!recognized&&btn(reading?'Маршал разчита…':'Разчети с Маршал',ocr,'generate',{disabled:reading,className:draft?'':'dh-wine'}),
   row.path&&btn('Оригинал'+(t?' · '+t.toUpperCase():''),getFile,'download')),
  h('div',{className:'dh-caption'},h('h2',null,titleFor(row)),h('p',null,[typeLabel(row),byDate(row),fileLabel(row)].filter(Boolean).join(' · '))),
  savedTranslation&&h('p',{className:'dh-note'},'Показан е запазеният файл. „Превод от“ посочва изходния език. За нов превод на целия текст избери „Преведи на български“. Запазеният файл остава непроменен.'),
  loading&&h('p',{role:'status'},'Отварям документа…'),warning&&h('p',{role:'alert'},warning),
  bankRun&&h('p',{className:'dh-note',role:'status'},bankRun),
  bankDone&&h('p',{className:'dh-note',role:'status'},'Готово: ',...(bankDone.files&&bankDone.files.length?bankDone.files:[bankDone]).map((f,k)=>h(R.Fragment,{key:k},k?' · ':'',h('a',{href:f.download_url,target:'_blank',rel:'noopener'},f.name))),' · '+bankDone.source_pages+' стр. · '+(bankDone.heading||'')+'. Записан'+((bankDone.files||[]).length>1?'и са':' е')+' в „Преводи“.'+(bankDone.warnings&&bankDone.warnings.length?' Провери: '+bankDone.warnings.join('; '):'')),
  !loading&&url&&!warning&&!draft&&row.document_id&&row.section!=='translations'&&h('p',{className:'dh-note'},(image?'Изображение. ':'Сканиран документ. ')+'Натисни „Разчети с Маршал“ за текстов преглед. Оригиналът се запазва.'),
  recognized&&h('p',{className:'dh-note'},recognized),
  source&&url&&(pdf&&row.section==='translations'&&w.NDTranslatePanel?.ArchivePDF?h(w.NDTranslatePanel.ArchivePDF,{file,url}):pdf?h('iframe',{src:url,title:'Оригинален PDF',className:'dh-pdf'}):h('img',{src:url,alt:titleFor(row),className:'dh-picture'})),
  !source&&draft&&h('article',{className:'dh-paper'},draft.header&&h('img',{src:draft.header,alt:'Шапка'}),draft.sheet&&w.DocForms?h('div',{className:'dh-layout',dangerouslySetInnerHTML:{__html:w.DocForms.markup(draft.sheet)}}):h('div',null,draft.text)));
}
function Documents(){
 const deep=!start.has('translations')&&!!(start.get('client')||start.get('prop')||start.get('kind'));
 const entry=start.has('translations')?'translations':start.has('receipts')||/^deposit(-rent)?$/.test(start.get('kind')||'')?'receipts':'contracts';
 const [area,select]=state(entry),[mode,change]=state(deep?'generate':!location.hash&&!queryStart.has('translations')?'draft':'list'),[menu,open]=state(false),[query,search]=state(''),[data,set]=state({rows:[],docs:[]}),[loading,wait]=state(true),[error,fail]=state(''),[notice,tell]=state(''),[row,pick]=state(null),[busy,task]=state(false);
 const translationPanel=ref(null),ticket=ref(0),dirty=ref(false),link=ref(deep),newButton=ref(null),dropdown=ref(null),returnTo=ref(0);
 const editing=mode==='draft',gen=mode==='generate',receipt=area==='receipts',translation=area==='translations';
 const port=document.getElementById('stage');
 function scroll(to=0){requestAnimationFrame(()=>{if(port)port.scrollTop=to})}
 async function refresh(){
  const req=++ticket.current;wait(true);fail('');
  try{const result=await Store.archive();if(req===ticket.current)set(result)}
  catch(e){if(req===ticket.current)fail(e.message||'Документите не се заредиха.')}
  finally{if(req===ticket.current)wait(false)}
 }
 effect(()=>{
  if(editing)return;
  refresh();
  const onfocus=()=>{if(document.visibilityState==='visible'&&!document.getElementById('ted-draft'))refresh()};
  document.addEventListener('visibilitychange',onfocus);
  return ()=>{++ticket.current;document.removeEventListener('visibilitychange',onfocus)};
 },[editing]);
 effect(()=>{
  if(!menu)return;
  const outside=(e    )=>{if(!dropdown.current?.contains(e.target)&&!newButton.current?.contains(e.target))open(false)};
  const key=(e    )=>{if(e.key==='Escape'){open(false);newButton.current?.focus()}};
  document.addEventListener('pointerdown',outside);document.addEventListener('keydown',key);
  dropdown.current?.querySelector('button')?.focus({preventScroll:true});
  return ()=>{document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',key)};
 },[menu]);
 function leave(){
  if(busy)return false;
  if(dirty.current&&!w.confirm('Да затворя формата без запис на промените?'))return false;
  dirty.current=false;return true;
 }
 function list(next        =area,notice='',restore=false){
  if((next!==area||!translation)&&!leave())return;
  link.current=false;
  const params=new URLSearchParams(location.search);
  params.delete('translations');
  history.replaceState(null,'',location.pathname+(params.size?'?'+params:'')+(next==='contracts'?'':'#'+next));
  select(next);open(false);change('list');pick(null);tell(notice);if(!restore)search('');
  scroll(restore?returnTo.current:0);
 }
 function showEditor(initial       ,unsaved=false){
  open(false);
  w.TedDraft.open(gen?host:null,{initial,unsaved,section:area,writing:true,
   onSaved:()=>refresh(),onClose:(saved    )=>{
    if(!saved)return;
    const dest=Store.section(saved);
    if(gen&&unsaved)dirty.current=false;
    list(dest,saved.warning||'Записано • '+saved.title);refresh();
   }});
 }
 effect(()=>{
  host.hidden=!(gen||editing);
  if(editing){
   let active=true;
   host.classList.add('dh-editor');
   w.TedDraft.open(null,{inline:host,active:()=>active,section:area,writing:true,
    onClose:(saved    ,next       )=>{
     if(!active)return;
     link.current=false;
     if(next==='generator'){change('generate');scroll();return;}
     const dest=next==='translations'?'translations':saved?Store.section(saved):area;
     list(dest,saved?saved.warning||'Записано • '+saved.title:'');
    }});
   return ()=>{active=false;host.classList.remove('dh-editor');host.hidden=true;};
  }
  if(!gen)return;
  let active=true;
  const qs=link.current?start:new URLSearchParams();
  if(!w.NDContracts){fail('Генераторът не се зареди. Презаредете страницата.');return}
  w.NDContracts.open({inline:host,section:area,kind:qs.get('kind')||(receipt?'deposit':'pre'),client_id:qs.get('client')||'',prop_id:qs.get('prop')||'',
    onBusy:(v        )=>{if(active)task(v)},onDirty:(v        )=>{if(active)dirty.current=v},
    onSaved:(item    )=>{if(active){dirty.current=false;task(false);list(Store.section(item),item.warning||'Записано • '+item.title);refresh()}},
    onEdit:(draft      )=>{if(active)showEditor(draft,true)}
  });
  const protect=(e    )=>{if(dirty.current){e.preventDefault();e.returnValue=''}};
  w.addEventListener('beforeunload',protect);
  return ()=>{active=false;w.removeEventListener('beforeunload',protect);if(host.querySelector('#nd-fwin')){const b=host.querySelector('#nd-f-body')       ;w.NDUI.detachInline();if(b?._ctListeners){const listener=b._ctListeners;queueMicrotask(()=>listener.abort())}}delete (host       ).contractSnapshot;host.hidden=true};
 },[gen,area,editing]);
 function begin(next       ){
  open(false);tell('');search('');scroll();
  if(next==='manual')change('draft');else change(next);
 }
 const files=data.rows.filter((d              )=>d.section===area);
 const terms=norm(query).split(/\s+/);
 const shown=files.filter((d              )=>{
  const hay=norm([titleFor(d),fileLabel(d),d.date,byDate(d),typeLabel(d),ext(d)].join(' '));
  return terms.every((part       )=>hay.includes(part));
 });
 const searchbar=h('label',{className:'fld o-q'},icon('search'),h('input',{id:'o-q',type:'search',autoComplete:'off',value:query,placeholder:gen?'Клиент или имот':'Търси документ', 'aria-label':gen?'Търси клиент или имот':'Търси документ, клиент, имот или дата',onChange:(e    )=>search(e.target.value)}));
 const tabs=h('nav',{className:'dh-tabs','aria-label':'Раздели на документи'},Object.keys(labels).map((id        )=>
  h('button',{key:id,type:'button','aria-pressed':id===area,disabled:busy,onClick:()=>{if(id!==area||mode!=='list')list(id);else open(false)}},
   icon(icons[id]),h('span',null,labels[id]),h('small',null,loading?'…':data.rows.filter((r              )=>r.section===id).length))));
 const bar=!translation&&(gen||mode==='list')&&h('div',{className:'otools'},
  gen?btn('Назад',()=>list(),'back',{id:'o-new',disabled:busy}):
  h('button',{id:'o-new',className:'o-new',ref:newButton,type:'button','aria-expanded':menu,'aria-controls':'dh-create',onClick:()=>open(!menu)},icon('file-pen'),singles[area],icon('down')),
  searchbar,
  menu&&h('div',{className:'dh-create',id:'dh-create',ref:dropdown},

    [btn('Създай от образец или празен лист',()=>begin('manual'),'pen',{key:1}),btn('Генериране',()=>begin('generate'),'generate',{key:2})]));
 const listing=mode==='list'&&h('div',{className:'dh-list'},
  h('div',{className:'dh-heading'},h('h2',null,translation?'Преводи и оригинали':receipt?'Запазени разписки':'Запазени договори'),
   h('span',null,loading?'…':shown.length),btn('Обнови',()=>{tell('');refresh()},'refresh',{className:'dh-refresh',disabled:loading})),
  notice&&h('p',{className:'dh-status',role:'status'},notice),
  translation&&h('div',{className:'tr-find'},searchbar),
  loading&&!files.length&&h('p',{role:'status'},'Зареждане…'),
  !loading&&!error&&!shown.length&&h('div',{className:'dh-empty'},icon('paper'),h('p',null,query.trim()?'Няма съвпадения.':'Няма запазени документи в този раздел.'),
   query.trim()&&btn('Изчисти търсенето',()=>search(''),'back')),
  h('div',{className:'dh-grid'},shown.map((r              )=>
    h('button',{key:r.key,type:'button',className:'dh-item',onClick:()=>{if(busy)return;returnTo.current=port?.scrollTop||0;pick(r);change('reader');open(false);scroll();if(translation)requestAnimationFrame(()=>document.querySelector('.tr-reader')?.scrollIntoView({block:'start'}))}},
     h('span',{className:'dh-type'},icon('paper'),typeLabel(r)),
     h('strong',null,titleFor(r)),
     fileLabel(r)&&h('span',{className:'dh-details'},fileLabel(r)),
     h('span',{className:'dh-foot'},icon('calendar'),byDate(r),h('b',null,'Отвори',icon('right')))))));
 if(editing)return null;
 return h(R.Fragment,null,tabs,bar,error&&h('div',{role:'alert'},error,btn('Повтори',refresh,'refresh')),
  translation&&w.NDTranslatePanel&&h('div',{hidden:mode!=='list'},h(w.NDTranslatePanel,{actions:translationPanel,docs:data.docs,langs,dirty,task,refresh,icon})),
  listing,mode==='reader'&&row&&h(Reader,{key:row.key,row,translate:(bg        )=>{list(area,'',true);translationPanel.current?.(row,bg)},back:()=>list(area,'',true),edit:(d      )=>showEditor(d,!Store.supported(row))}),
  null);
}
DOM.flushSync(()=>DOM.createRoot(document.getElementById('doc-hub')).render(h(Documents)));
})(window);
