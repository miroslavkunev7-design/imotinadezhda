/* Document library for the existing CRM. Authentication and file access stay with ND. */
type DocArea='contracts'|'translations'|'receipts'
type SavedDocument={id:string,key:string,section:DocArea,title:string,at:string,path?:string,client?:string,client_id?:string,kind?:string,[k:string]:any}
type Draft={title:string,text:string,header?:string,meta:Record<string,string>,parentId?:string}
;(function(w:any){
'use strict';
const {React:R,ReactDOM:DOM,ND:D,TedStore:Store}=w;
const h=R.createElement,{useState:state,useEffect:effect,useRef:ref}=R;
const host=document.getElementById('dhost') as HTMLElement;
const start=new URLSearchParams(location.hash.replace(/^#\??/,''));
const labels={contracts:'Договори',translations:'Легализиран превод',receipts:'Разписки'};
const singles={contracts:'Нов договор',translations:'Нов превод',receipts:'Нова разписка'};
const icons={contracts:'file-pen',translations:'languages',receipts:'coins'};
const langs={bg:'Български',en:'Английски',nl:'Нидерландски',de:'Немски',tr:'Турски',fr:'Френски',ru:'Руски',uk:'Украински',el:'Гръцки',it:'Италиански',ro:'Румънски',es:'Испански',pl:'Полски'};
const paths={languages:'M3 5h12M9 3v2M6 8a14 14 0 0 0 7 7M12 5a17 17 0 0 1-9 12m9 4 5-13 5 13m-8-4h6',right:'M9 5l7 7-7 7',back:'M19 12H5m7-7-7 7 7 7',down:'m6 9 6 6 6-6',generate:'M10 3l2.4 6.6L19 12l-6.6 2.4L10 21l-2.4-6.6L1 12l6.6-2.4L10 3Zm9-1v6m-3-3h6',download:'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5',upload:'M12 16V4m-5 5 5-5 5 5M4 16v5h16v-5',paper:'M5 2h10l4 4v16H5zM14 2v5h5M8 11h8m-8 4h8m-8 3h5',refresh:'M20 6v5h-5m5 0A8 8 0 1 0 19 16',search:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5 6 6',pen:'M4 16 16 4l4 4-12 12-5 1zM14 6l4 4'};
function icon(name:string){
 const d=paths[name];return h('svg',{className:'dh-icon',viewBox:'0 0 24 24','aria-hidden':true},d?h('path',{d}):h('use',{href:'#'+name}));
}
const btn=(title:string,fn:any,glyph:string,props:any={})=>h('button',{type:'button',onClick:fn,...props},glyph&&icon(glyph),h('span',null,title));
const norm=(s:any)=>String(s||'').trim().normalize('NFC').toLocaleLowerCase('bg-BG');
const byDate=(r:SavedDocument)=>{const d=new Date(r.at);return isNaN(d.getTime())?'Без дата':d.toLocaleDateString('bg-BG',{day:'2-digit',month:'2-digit',year:'numeric'})};
const titleFor=(r:SavedDocument)=>r.title||r.name||'Без заглавие';
const fileLabel=(r:SavedDocument)=>[r.client,r.seller,r.prop_code||r.prop].filter(Boolean).join(' · ');
const ext=(r:SavedDocument)=>Store.ext(r);
const typeLabel=(r:SavedDocument)=>r.section==='translations'?(r.folder==='Оригинали за превод'?'Оригинал':r.by==='ted'?'Автоматичен превод':'Качен документ'):r.parentId?'Нова версия':Store.supported(r)?'Текстов документ':r.kind==='deposit-rent'?'Наем':r.kind==='deposit'?'Покупко-продажба':r.kind?'По образец':'Качен документ';
function download(blob:Blob,name:string){
 const url=URL.createObjectURL(blob),a=document.createElement('a');
 a.href=url;a.download=name.replace(/[\\/:*?"<>|\x00-\x1f]/g,'-');document.body.appendChild(a);a.click();a.remove();
 setTimeout(()=>URL.revokeObjectURL(url),60000);
}
function printDraft(draft:Draft){
 const markup=Store.html(draft),page=w.open('','_blank');if(!page)throw Error('Разрешете изскачащите прозорци за печат.');
 page.opener=null;page.document.open();page.document.write(markup);page.document.close();
 Promise.all(Array.from(page.document.images,(im:any)=>im.decode().catch(()=>{}))).then(()=>{page.focus();page.print()});
}
function Reader({row,back,edit}:any){
 const [draft,setDraft]=state(null),[warning,warn]=state(''),[loading,wait]=state(true),[file,setFile]=state(null),[url,setURL]=state(''),[source,original]=state(false);
 const t=ext(row),pdf=t==='pdf',image=/^(jpg|jpeg|png|webp)$/.test(t);
 const [reading,scan]=state(false),[recognized,note]=state('');
 async function ocr(){
  if(reading||!row.document_id)return;
  if(!w.confirm('Да изпратя този документ за разчитане с AI от Тед? Резултатът е за преглед и няма да промени оригинала.'))return;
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
   original(false);note(text.length>=20000?'Достигнат е лимитът от 20 000 знака. Текстът може да е непълен. Сравнете го с оригинала.':'Тед разчете текста автоматично. Сверете го с оригинала преди запис.');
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
 return h('section',{className:'dh-reader','aria-label':'Преглед на документ'},
  h('div',{className:'dh-controls'},btn('Назад',back,'back'),
   draft&&row.section!=='translations'&&btn(Store.supported(row)?'Редактирай':'Редактирай текста',()=>edit(draft),'pen',{className:'dh-wine'}),
   draft&&btn('Изтегли TXT',()=>download(new Blob(['\uFEFF',draft.text],{type:'text/plain;charset=utf-8'}),titleFor(row)+'.txt'),'download'),
   draft&&btn('Печат / PDF',()=>{try{printDraft(draft)}catch(e){warn(e.message)}},'printer'),
   draft&&url&&btn(source?'Текст':'Виж оригинала',()=>original(!source),'paper'),
   !loading&&row.document_id&&url&&(!draft||source)&&!recognized&&btn(reading?'Тед разчита…':'Разчети с Тед',ocr,'generate',{disabled:reading,className:draft?'':'dh-wine'}),
   row.path&&btn('Оригинал'+(t?' · '+t.toUpperCase():''),getFile,'download')),
  h('div',{className:'dh-caption'},h('h2',null,titleFor(row)),h('p',null,[typeLabel(row),byDate(row),fileLabel(row)].filter(Boolean).join(' · '))),
  loading&&h('p',{role:'status'},'Отварям документа…'),warning&&h('p',{role:'alert'},warning),
  !loading&&url&&!warning&&!draft&&row.document_id&&row.section!=='translations'&&h('p',{className:'dh-note'},(image?'Изображение. ':'Сканиран документ. ')+'Натисни „Разчети с Тед“ за текстов преглед. Оригиналът се запазва.'),
  recognized&&h('p',{className:'dh-note'},recognized),
  source&&url&&(pdf?h('iframe',{src:url,title:'Оригинален PDF',className:'dh-pdf'}):h('img',{src:url,alt:titleFor(row),className:'dh-picture'})),
  !source&&draft&&h('article',{className:'dh-paper'},draft.header&&h('img',{src:draft.header,alt:'Шапка'}),h('div',null,draft.text)));
}
function Translation({docs,mode,cancel,saved,task}:any){
 const [clients,setClients]=state([]),[working,work]=state(''),[warning,warn]=state(''),[pick,setPick]=state(''),[target,lang]=state('bg'),[client,choose]=state(''),[file,attach]=state(null);
 const translate=mode==='translate';
 const candidates=docs.filter((d:any)=>d.path&&/^(pdf|jpe?g|png)$/.test(ext(d)));
 const uploading=!translate||!pick;
 effect(()=>{let alive=true;D.load('clients').then((all:any)=>{if(alive)setClients(all)}).catch(()=>{if(alive)warn('Клиентите не се заредиха.')});return ()=>{alive=false}},[]);
 async function submit(e:any){
  e.preventDefault();if(working)return;
  warn('');work('Подготовка…');task(true);
  try{
    let id=pick;
    if(uploading){
      if(!file?.size||file.size>52428800)throw Error('Изберете непразен файл до 50 MB.');
      const suffix=(file.name.split('.').pop()||'').toLowerCase();
      if(!(translate?/^(pdf|jpe?g|png)$/:/^(pdf|jpe?g|png|docx|txt)$/).test(suffix))throw Error('Изберете поддържан формат.');
      const c=clients.find((r:any)=>r.id===client);
      if(client&&!c)throw Error('Изберете клиент от списъка.');
      const path=(c?'clients/'+c.id+'/':'')+'translations/'+D.newId()+'.'+suffix;
      work('Качване…');await D.upload(path,file);
      const entry=await D.put('documents',{path,client_id:c?.id||'',client:c?.name||'',name:file.name,mime:file.type,size:file.size,at:new Date().toISOString(),folder:translate?'Оригинали за превод':'Преводи'});
      id=entry.id;if(translate)setPick(id);
    }
    if(translate){
      work('Тед превежда документа…');
      const token=await D.token();
      const response=await fetch('/api/tools',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({tool:'documents.translate',input:{doc_id:id,target,append_original:false}})});
      const value=await response.json().catch(()=>null);
      if(!response.ok||!value?.ok||!value.result?.document_id)throw Error(value?.error||'Няма потвърден превод. Проверете списъка преди нов опит.');
    }
    saved(translate?'Автоматичният превод е записан за преглед.':'Документът е записан.');
  }catch(e){warn(e.message||'Грешка при записа. Опитайте отново.')}
  finally{task(false);work('')}
 }
 return h('form',{className:'dh-trans',onSubmit:submit},
  h('h2',null,translate?'Превод с Тед':'Качване на готов превод'),
  translate&&h('p',null,'Тед ще обработи избрания файл с AI и ще запише PDF за преглед. Автоматичният превод няма заверка.'),
  translate&&h('label',null,'Оригинал',h('select',{value:pick,disabled:!!working,onChange:(e:any)=>{setPick(e.target.value);attach(null)}},
    h('option',{value:''},'Качи от устройството'),pick&&!candidates.some((d:any)=>d.id===pick)&&h('option',{value:pick},file?.name||'Качен оригинал'),
    candidates.map((d:any)=>h('option',{key:d.id,value:d.id},[d.client,d.name].filter(Boolean).join(' · '))))),
  uploading&&h('label',null,'Клиент',h('select',{value:client,disabled:!!working,onChange:(e:any)=>choose(e.target.value)},
   h('option',{value:''},'Без връзка с клиент'),clients.map((c:any)=>h('option',{value:c.id,key:c.id},[c.num?'К#'+c.num:'',c.name].filter(Boolean).join(' · '))))),
  uploading&&h('label',null,translate?'Файл · PDF, JPG, PNG':'Файл · PDF, JPG, PNG, DOCX, TXT',h('input',{type:'file',required:!file,disabled:!!working,accept:translate?'.pdf,.jpg,.jpeg,.png':'.pdf,.jpg,.jpeg,.png,.docx,.txt',onChange:(e:any)=>attach(e.target.files[0]||null)})),
  translate&&h('label',null,'Език на превода',h('select',{value:target,disabled:!!working,onChange:(e:any)=>lang(e.target.value)},Object.entries(langs).map(([v,n])=>h('option',{value:v,key:v},n)))),
  h('div',{className:'dh-controls'},btn('Отказ',cancel,'back',{disabled:!!working}),h('button',{className:'dh-wine',type:'submit',disabled:!!working},working||(translate?'Преведи с Тед':'Запази превода'))),
  warning&&h('p',{role:'alert'},warning));
}
function Documents(){
 const deep=!!(start.get('client')||start.get('prop')||start.get('kind'));
 const entry=start.has('translations')?'translations':start.has('receipts')||/^deposit(-rent)?$/.test(start.get('kind')||'')?'receipts':'contracts';
 const [area,select]=state(entry),[mode,change]=state(deep?'generate':'list'),[menu,open]=state(false),[query,search]=state(''),[data,set]=state({rows:[],docs:[]}),[loading,wait]=state(true),[error,fail]=state(''),[notice,tell]=state(''),[row,pick]=state(null),[busy,task]=state(false);
 const ticket=ref(0),dirty=ref(false),link=ref(deep),newButton=ref(null),dropdown=ref(null),returnTo=ref(0);
 const gen=mode==='generate',receipt=area==='receipts',translation=area==='translations';
 const port=document.getElementById('stage');
 function scroll(to=0){requestAnimationFrame(()=>{if(port)port.scrollTop=to})}
 async function refresh(){
  const req=++ticket.current;wait(true);fail('');
  try{const result=await Store.archive();if(req===ticket.current)set(result)}
  catch(e){if(req===ticket.current)fail(e.message||'Документите не се заредиха.')}
  finally{if(req===ticket.current)wait(false)}
 }
 effect(()=>{
  refresh();
  const onfocus=()=>{if(document.visibilityState==='visible'&&!document.getElementById('ted-draft'))refresh()};
  document.addEventListener('visibilitychange',onfocus);
  return ()=>{++ticket.current;document.removeEventListener('visibilitychange',onfocus)};
 },[]);
 effect(()=>{
  if(!menu)return;
  const outside=(e:any)=>{if(!dropdown.current?.contains(e.target)&&!newButton.current?.contains(e.target))open(false)};
  const key=(e:any)=>{if(e.key==='Escape'){open(false);newButton.current?.focus()}};
  document.addEventListener('pointerdown',outside);document.addEventListener('keydown',key);
  dropdown.current?.querySelector('button')?.focus({preventScroll:true});
  return ()=>{document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',key)};
 },[menu]);
 function leave(){
  if(busy)return false;
  if(dirty.current&&!w.confirm('Да затворя формата без запис на промените?'))return false;
  dirty.current=false;return true;
 }
 function list(next:DocArea=area,notice='',restore=false){
  if(!leave())return;
  if(link.current){link.current=false;history.replaceState(null,'',location.pathname+location.search)}
  select(next);open(false);change('list');pick(null);tell(notice);if(!restore)search('');
  scroll(restore?returnTo.current:0);
 }
 function showEditor(initial?:Draft,unsaved=false){
  open(false);
  w.TedDraft.open(gen?host:null,{initial,unsaved,section:area,writing:true,
   onSaved:()=>refresh(),onClose:(saved:any)=>{
    if(!saved)return;
    const dest=Store.section(saved);
    if(gen&&unsaved)dirty.current=false;
    list(dest,saved.warning||'Записано • '+saved.title);refresh();
   }});
 }
 effect(()=>{
  host.hidden=!gen;
  if(!gen)return;
  let active=true;
  const qs=link.current?start:new URLSearchParams();
  if(!w.NDContracts){fail('Генераторът не се зареди. Презаредете страницата.');return}
  w.NDContracts.open({inline:host,section:area,kind:qs.get('kind')||(receipt?'deposit':'pre'),client_id:qs.get('client')||'',prop_id:qs.get('prop')||'',
    onBusy:(v:boolean)=>{if(active)task(v)},onDirty:(v:boolean)=>{if(active)dirty.current=v},
    onSaved:(item:any)=>{if(active){dirty.current=false;task(false);list(Store.section(item),item.warning||'Записано • '+item.title);refresh()}},
    onEdit:(draft:Draft)=>{if(active)showEditor(draft,true)}
  });
  const protect=(e:any)=>{if(dirty.current){e.preventDefault();e.returnValue=''}};
  w.addEventListener('beforeunload',protect);
  return ()=>{active=false;w.removeEventListener('beforeunload',protect);if(host.querySelector('#nd-fwin')){const b=host.querySelector('#nd-f-body') as any;w.NDUI.detachInline();if(b?._ctListeners){const listener=b._ctListeners;queueMicrotask(()=>listener.abort())}}delete (host as any).contractSnapshot;host.hidden=true};
 },[gen,area]);
 function begin(next:string){
  open(false);tell('');search('');scroll();
  if(next==='manual')showEditor();else change(next);
 }
 const files=data.rows.filter((d:SavedDocument)=>d.section===area);
 const terms=norm(query).split(/\s+/);
 const shown=files.filter((d:SavedDocument)=>{
  const hay=norm([titleFor(d),fileLabel(d),d.date,byDate(d),typeLabel(d),ext(d)].join(' '));
  return terms.every((part:string)=>hay.includes(part));
 });
 const searchbar=h('label',{className:'fld o-q'},icon('search'),h('input',{id:'o-q',type:'search',autoComplete:'off',value:query,placeholder:gen?'Клиент или имот':'Търси документ', 'aria-label':gen?'Търси клиент или имот':'Търси документ, клиент, имот или дата',onChange:(e:any)=>search(e.target.value)}));
 const tabs=h('nav',{className:'dh-tabs','aria-label':'Раздели на документи'},Object.keys(labels).map((id:DocArea)=>
  h('button',{key:id,type:'button','aria-pressed':id===area,disabled:busy,onClick:()=>{if(id!==area||mode!=='list')list(id);else open(false)}},
   icon(icons[id]),h('span',null,labels[id]),h('small',null,loading?'…':data.rows.filter((r:SavedDocument)=>r.section===id).length))));
 const bar=(gen||mode==='list')&&h('div',{className:'otools'},
  gen?btn('Назад',()=>list(),'back',{id:'o-new',disabled:busy}):
  h('button',{id:'o-new',className:'o-new',ref:newButton,type:'button','aria-expanded':menu,'aria-controls':'dh-create',onClick:()=>open(!menu)},icon('file-pen'),singles[area],icon('down')),
  searchbar,
  menu&&h('div',{className:'dh-create',id:'dh-create',ref:dropdown},
   translation?[btn('Качи готов превод',()=>begin('upload'),'upload',{key:1}),btn('Превод с Тед',()=>begin('translate'),'languages',{key:2})]:
    [btn('Ръчно писане',()=>begin('manual'),'pen',{key:1}),btn('Генериране',()=>begin('generate'),'generate',{key:2})]));
 const listing=mode==='list'&&h('div',{className:'dh-list'},
  h('div',{className:'dh-heading'},h('h2',null,translation?'Преводи и оригинали':receipt?'Запазени разписки':'Запазени договори'),
   h('span',null,loading?'…':shown.length),btn('Обнови',()=>{tell('');refresh()},'refresh',{className:'dh-refresh',disabled:loading})),
  notice&&h('p',{className:'dh-status',role:'status'},notice),
  translation&&h('p',{className:'dh-note'},'Автоматичните преводи са за преглед. Тук можеш да качиш и готов превод със заверка.'),
  loading&&!files.length&&h('p',{role:'status'},'Зареждане…'),
  !loading&&!error&&!shown.length&&h('div',{className:'dh-empty'},icon('paper'),h('p',null,query.trim()?'Няма съвпадения.':'Няма запазени документи в този раздел.'),
   query.trim()&&btn('Изчисти търсенето',()=>search(''),'back')),
  h('div',{className:'dh-grid'},shown.map((r:SavedDocument)=>
    h('button',{key:r.key,type:'button',className:'dh-item',onClick:()=>{returnTo.current=port?.scrollTop||0;pick(r);change('reader');open(false);scroll()}},
     h('span',{className:'dh-type'},icon('paper'),typeLabel(r)),
     h('strong',null,titleFor(r)),
     fileLabel(r)&&h('span',{className:'dh-details'},fileLabel(r)),
     h('span',{className:'dh-foot'},icon('calendar'),byDate(r),h('b',null,'Отвори',icon('right')))))));
 return h(R.Fragment,null,tabs,bar,error&&h('div',{role:'alert'},error,btn('Повтори',refresh,'refresh')),
  listing,mode==='reader'&&row&&h(Reader,{key:row.key,row,back:()=>list(area,'',true),edit:(d:Draft)=>showEditor(d,!Store.supported(row))}),
  (mode==='translate'||mode==='upload')&&h(Translation,{mode,task,docs:data.docs,cancel:()=>{list();refresh()},saved:(msg:string)=>{list(area,msg);refresh()}}));
}
DOM.flushSync(()=>DOM.createRoot(document.getElementById('doc-hub')).render(h(Documents)));
})(window);
