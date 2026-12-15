/* All recognition and translation takes place on this device. Only explicit archive actions use CRM storage. */
;(function(w    ){
'use strict';
const {React:R,ND:D,NDExport:X,NDTrStats:S}=w,h=R.createElement,{useState:state,useEffect:effect,useRef:ref}=R;
const glyphs    ={
 cloud:'M6 17H5a4 4 0 0 1-.7-7.9 7 7 0 0 1 13.4-1.6A5 5 0 0 1 19 17h-1m-6 4V10m-4 4 4-4 4 4',
 layers:'M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5',
 chart:'M2 21h20M5 18v-5h2v5zm6 0V4h2v14zm6 0V8h2v10z',
 calc:'M4 3h16v18H4zM7 6h10v3H7zm0 7h1m4 0h1m3 0h1M7 17h1m4 0h1m3 0h1',
 folder:'M2 5h8l2 2h10v13H2zM2 10h20',
 eye:'M2 12Q12-3 22 12 12 27 2 12zm13 0a3 3 0 1 1-6 0 3 3 0 0 1 6 0z',
 print:'M6 9V3h12v6M6 17H2V9h20v8h-4M6 14h12v7H6zm11-2h1',
 send:'M2 10 22 2 14 22l-3-9zm9 3L22 2',
 file:'M5 2h9l5 5v15H5zM14 2v6h5M8 12h8M8 16h6',
 coin:'M2 7a6 2.5 0 1 0 12 0 6 2.5 0 1 0-12 0M2 7v9c0 3 6 3 7 3M2 11q2 3 7 2M14 7v3m-4 6a6 6 0 1 0 12 0 6 6 0 1 0-12 0m3-1h5m-5 2h4',
 translate:'M2 5h12M8 2v3M5 8q2 5 7 7M12 5Q10 13 3 16m9 6 5-13 5 13m-8-4h6',
 settings:'M2 6h9m4 0h7M2 12h3m4 0h13M2 18h13m4 0h3M11 4h4v4h-4zM5 10h4v4H5zm10 6h4v4h-4z',
 date:'M3 5h18v16H3zM7 2v6m10-6v6M3 10h18M7 14h1m3 0h1m3 0h1m-9 4h1m3 0h1',
 arrow:'M2 12h20m-6-6 6 6-6 6',
 check:'M4 12l5 5L20 6',
 edit:'M3 21l5-1L21 7l-4-4L4 16zM14 6l4 4'
};
const ic=(k       )=>h('svg',{viewBox:'0 0 24 24','aria-hidden':true,className:'tr-icon'},h('path',{d:glyphs[k]}));
const box=(cls       ,...args      )=>h('div',{className:'tr-'+cls},...args);
const heading=(icon       ,title       )=>h('h3',null,ic(icon),title);
const euros=(n       )=>n.toLocaleString('bg-BG',{minimumFractionDigits:2,maximumFractionDigits:2})+' €';
const day=()=>new Date().toLocaleDateString('sv-SE',{timeZone:'Europe/Sofia'});
const format='.pdf,.jpg,.jpeg,.png,.docx,.txt';
const initial={number:'',issueDate:day(),client:'',provider:'Недвижими имоти Надежда',details:''};

const good=(p     )=>p.source.trim()&&p.text.trim()&&!p.partial&&!p.failure&&(!(p.note||p.info?.error)||p.verified);

async function hash(f     ,signal             ){
 // Bound peak memory independently of PDF size. File objects stay in the tab.
 const chunks             =[];
 for(let i=0;i<f.size;i+=4194304){
  signal?.throwIfAborted();
  const block=await f.slice(i,i+4194304).arrayBuffer();
  chunks.push(new Uint8Array(await crypto.subtle.digest('SHA-256',block)));
 }
 const digest=await crypto.subtle.digest('SHA-256',new Uint8Array(chunks.flatMap(c=>Array.from(c))));
 return Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('');
}
function ownerOf(doc    ){
 const pathOwner=/^clients\/([^/]+)\//.exec(doc.path||'')?.[1];
 const id=doc.client_id||'';
 if((pathOwner&&pathOwner!==id)||(!id&&doc.client)||id&&!/^[\w-]+$/.test(id))throw Error('Нееднозначно клиентско досие. Провери документа в CRM.');
 return id;
}
function Window({children,close,kind,busy}    ){
 const el=ref(null);
 effect(()=>{
  const dialog=el.current;
  dialog.showModal();
  return ()=>dialog.close();
 },[]);
 return h('dialog',{className:'tr-drawer tr-window-'+kind,ref:el,'aria-label':'Документи · Легализиран превод',onCancel:(e    )=>{e.preventDefault();if(!busy)close()}},...R.Children.toArray(children))
}
function Original({file,page,onTotal}    ){
 const [large,expand]=state(false),[zoom,scale]=state(100);

 const [url,setUrl]=state(''),[error,fail]=state('');
 effect(()=>{
  const controller=new AbortController();let owned='';
  setUrl('');fail('');
  (async()=>{
   try{
    const blob=onTotal||/\.pdf$/i.test(file.name)?await w.NDIntake.renderPage(file,page,controller.signal,onTotal):file;
    if(!controller.signal.aborted){owned=URL.createObjectURL(blob);setUrl(owned)}
   }catch{if(!controller.signal.aborted)fail('Прегледът на оригинала е недостъпен.')}
  })();
  return ()=>{controller.abort();if(owned)URL.revokeObjectURL(owned)}
 },[file,page]);
 return url?h(R.Fragment,null,h('button',{type:'button',className:'tr-visual',onClick:()=>expand(true),'aria-label':'Увеличи оригинала'},h('img',{src:url,alt:'Оригинал, стр. '+page})),
 large&&h(Window,{kind:'original',close:()=>expand(false)},
   box('line',heading('eye','Оригинал · стр. '+page),h('button',{type:'button',className:'tr-b',onClick:()=>expand(false)},'Затвори')),
   box('line',h('label',null,'Мащаб · '+zoom+'%',h('input',{type:'range',min:70,max:250,value:zoom,onChange:(e    )=>scale(+e.target.value)}))),
   box('zoom',h('img',{src:url,alt:'Увеличен оригинал',style:{width:zoom+'%',height:'auto',maxWidth:'none'}})))):h('p',null,error||'Зареждане…');
}
// Reuse the page renderer and zoom window in the translation archive.
// On iOS an embedded native PDF can show only part of its first page.
function ArchivePDF({file,url}    ){
 const [page,go]=state(1),[pages,total]=state(0),[native,switchView]=state(false);
 return h('div',{className:'tr-app tr-archive'},
  box('line',
   !native&&pages>1&&h(R.Fragment,null,
     h('button',{type:'button',className:'tr-b wine',disabled:page===1,onClick:()=>go(page-1)},'Предишна'),
     h('select',{'aria-label':'Страница в архива',value:page,onChange:(e    )=>go(+e.target.value)},
      Array.from({length:Math.min(pages,1000)},(_,i)=>h('option',{key:i,value:i+1},(i+1)+' от '+pages))),
     h('button',{type:'button',className:'tr-b wine',disabled:page>=pages,onClick:()=>go(page+1)},'Следваща')),
   h('button',{type:'button',className:'tr-b wine',onClick:()=>switchView(!native)},native?'Преглед по страници':'PDF в браузъра')),
  native?h('iframe',{src:url,title:'Оригинален PDF',className:'dh-pdf'}):h(Original,{key:page,file,page,onTotal:total}));
}
function revised(p     ,update    ){
 const copy={...p,...update};
 if(!('text' in update||'source' in update)||p.text===copy.text&&p.source===copy.source)return copy;
 const {undo,redo,...before}=p;
 return {...copy,undo:[...(undo||[]).slice(-29),before],redo:[]};
}
function Workspace({actions,docs,langs,dirty,task,refresh}    ){
 const [rows,set]=state([]),[files,remember]=state([]),[index,select]=state(0),[from,sourceLang]=state('auto'),[to,targetLang]=state('bg');
 const [paused,pause]=state(null),[reading,progress]=state(null),[docCount,documents]=state(''),[image,showImage]=state(false);
 const [newTranslation,fromArchive]=state(null);
 const [rejected,rejections]=state('');
 const [parent,version]=state(null),interrupted=ref(false);
 const [cleared,clearField]=state('');
 const [manual,billed]=state(''),[fixed,override]=state(''),[auto,automatic]=state(true);
 const [rate,price]=state('15,00'),[busy,loading]=state(''),[msg,tell]=state(''),[fail,warn]=state(''),[pane,view]=state(''),[engine,method]=state('local');
 const [bill,invoice]=state(initial),[client,pick]=state(''),[clients,directory]=state([]),[selected,choose]=state(''),[working,step]=state(0),[saved,done]=state(false);
 const picker=ref(null),upload=ref(null),amount=ref(null),op=ref(null),review=ref(null),tools=ref(null),drag=ref(null),alive=ref(true);
 const current     =rows[index],active       =rows.filter((p     )=>!p.skip);
 const total=active.length,filled=active.filter(p=>p.text.trim()&&!p.partial&&!p.failure).length;
 const countDocs=docCount===''?files.length:/^\d{1,6}$/.test(docCount)?Number(docCount):NaN;
 const owner=parent?.client_id||files.find((f    )=>f.owner)?.owner||paused?.doc?.client_id||'';
 const currentFile=files.find((f    )=>f.id===current?.id);
 const retryable=active.some(p=>(!p.source.trim()||p.info?.error)&&files.some((f    )=>f.id===p.id&&f.file&&/\.(?:pdf|jpe?g|png)$/i.test(f.name)));
 const [sourceRevision,reanalyze]=state(0);
 const sourceKey=R.useMemo(()=>rows.map((p     )=>p.source).join('\n'),[files,sourceRevision]);
 const issues=R.useMemo(()=>S.gaps(rows),[files,sourceKey]);
 const errors=active.filter(p=>p.failure||p.info?.error||!p.source.trim()).length;
 const pct=total?Math.floor(filled/total*100):0;

 const unit=/^\d{1,6}([.,]\d{1,2})?$/.test(rate.trim())?Math.round(Number(rate.replace(',','.'))*100):NaN;
 const n=manual===''?total:/^\d{1,6}$/.test(manual)&&Number(manual)>0?Number(manual):NaN;
 const totalPrice=fixed===''?unit*n/100:/^\d{1,9}([.,]\d{1,2})?$/.test(fixed)?Number(fixed.replace(',','.')):NaN;
 const estimate=files.some((f    )=>f.estimated),sum=Number.isFinite(totalPrice)?totalPrice.toFixed(2).replace('.',','):'';
 const analysis=R.useMemo(()=>S.analyze(sourceKey,files.map((f    )=>f.name).join(' ')),[files,sourceKey]);
 const srcLang=(p     )=>from==='auto'?(p.lang||analysis.lang):from;
 const detected=[...new Set(active.map(p=>langs[srcLang(p)]).filter(Boolean))].join(', ');
 const complete=!paused&&!rejected&&total>0&&active.every(p=>good(p)&&Object.hasOwn(langs,srcLang(p))&&!p.failure);
 const stage=working||(paused?2:total&&filled===total&&!errors?5:rows.length?3:1);
 const payload={...bill,documents:countDocs,rate:unit/100,count:n,total:totalPrice,from:langs[from]||detected||'оригинален',to:langs[to],pages:active.map(p=>({name:p.name,page:p.original||p.page,text:p.text,from:langs[srcLang(p)],period:p.period,title:p.title}))};
 const eligible=docs.filter((d    )=>d.path&&(!client||!d.client_id||client===d.client_id)&&/^(pdf|jpe?g|png|docx|txt)$/.test(w.TedStore.ext(d)));
 const customer=clients.find((c    )=>c.id===client);
 const button=(label       ,action    ,glyph='',disabled=false,cls='')=>h('button',{key:label,type:'button',className:'tr-b '+cls,disabled:!!busy||disabled,onClick:action},glyph&&ic(glyph),h('span',null,label));
 function focus(r    ){requestAnimationFrame(()=>r.current?.scrollIntoView({block:'nearest',behavior:'smooth'}))}
 function open(name       ){view(name);warn('')}
 function inspect(i=index){select(Math.max(0,i));focus(review)}
 function change(i       ,update    ){
  if('source' in update)reanalyze((n       )=>n+1);
  set((a       )=>a.map((p,j)=>i===j?revised(p,update):p));done(false);tell('');warn('');
 }
 function historyMove(direction              ){
  const other=direction==='undo'?'redo':'undo';
  const {undo=[],redo=[],...cur}=current;
  const stack=current[direction]||[];
  if(!stack.length)return;
  const copy=rows.slice();
  copy[index]={...stack.at(-1),[direction]:stack.slice(0,-1),[other]:[...(current[other]||[]),cur]};
  set(copy);reanalyze((n       )=>n+1);done(false);tell('');warn('');
 }
 function reset(){
  if((paused||rows.length)&&!w.confirm('Да изчистя текущите страници и редакции? Файловете в архива се запазват.'))return false;
  typeRequest('');apply('');prepared(null);rejections('');pause(null);progress(null);version(null);showImage(false);documents('');billed('');override('');sourceLang('auto');method('local');set([]);remember([]);select(0);done(false);view('');tell('');warn('');pick('');choose('');invoice({...initial,issueDate:day()});
 }
 effect(()=>{
  alive.current=true;
  const guard=(e    )=>{if(dirty.current||op.current){e.preventDefault();e.returnValue=''}};
  w.addEventListener('beforeunload',guard);
  D.ready().then(()=>D.load('clients')).then((r    )=>{if(alive.current)directory(r)}).catch(()=>{if(alive.current)warn('Списъкът с клиенти не е достъпен.')});
  return ()=>{alive.current=false;op.current?.abort();w.removeEventListener('beforeunload',guard)}
 },[]);
 effect(()=>{dirty.current=!!paused||!!rows.length&&!saved},[rows,saved,paused]);
 async function run(label       ,n       ,f    ){
  if(op.current)return;
  interrupted.current=false;const c=new AbortController();op.current=c;loading(label);tell('');warn('');step(n);task(true);
  try{await f(c.signal)}
  catch(e    ){interrupted.current=c.signal.aborted;if(alive.current)warn(c.signal.aborted?'Операцията е спряна.':e.message||'Грешка при обработката.')}
  finally{op.current=null;if(alive.current){loading('');task(false);step(0)}}
 }
 async function ingest(batch       ,doc     ,resume=false){
  if(!batch.length&&!doc)return;
  if(paused&&!resume){warn('Първо продължи прекъснатото четене или започни нова партида.');return}
  let arranged       =[],newFiles      =[],notices='';
  if(!resume)apply(request);
  focus(output);
  await run('Подготовка на документите…',2,async(signal            )=>{
   const errors         =[],rejectedFiles         =[],seen=new Set(files.map((f    )=>f.id));let count=rows.length;
   if(doc&&!resume){
    const owner=ownerOf(doc);
    if(owner&&!clients.some((c    )=>c.id===owner))throw Error('Клиентът не е достъпен. Провери правата и досието.');
    if(owner&&client&&client!==owner)throw Error('Документът е към друг клиент. Започни нова партида.');
    const blob=await w.TedStore.original(doc);
    batch=[new File([blob],(doc.name||'Документ').replace(/\.[^.]+$/,'')+'.'+w.TedStore.ext(doc),{type:blob.type})];
    if(owner)clientChange(owner);
   }
   if(batch.length+files.length>400){rejections('Добави до 400 документа в една партида.');throw Error('Добави до 400 документа в една партида.')}
   let j=0;
   let checkpoint=resume?paused.checkpoint:null;
   function commit(){
    if(!arranged.length)return;
    arranged=S.order([...rows,...arranged]);
    set(arranged);select(0);done(false);billed('');override('');documents('');
    const merged=[...files,...newFiles];remember(Array.from(new Set(arranged.map(p=>p.id)),id=>merged.find(f=>f.id===id)));
    view('');focus(review);
   }
   for(;j<batch.length;j++){
    const file=batch[j];
    try{
     signal.throwIfAborted();
     if(!file.size||file.size>(/\.pdf$/i.test(file.name)?512:20)*1048576)throw Error('Избери непразен PDF до 512 MB или друг файл до 20 MB.');
     const id=await hash(file,signal);if(seen.has(id))throw Error('Вече е добавен.');
     if(!checkpoint)checkpoint={pages:[],info:[],total:0};
     const cp=checkpoint;
     const only=cp.total?Array.from({length:cp.total-cp.pages.length},(_,i)=>cp.pages.length+i+1):undefined;
     const result=only?.length===0?cp:await w.NDIntake.read(file,{lang:from,maxPages:400-count,signal,only,
      progress:(m       )=>loading((j+1)+' / '+batch.length+' · '+m),
      onPage:(page       ,total       ,text       ,info    )=>{
       cp.total=total;cp.pages[page-1]=text;cp.info[page-1]=info;
       progress({files:files.length+newFiles.length+1,total:count+total,read:count+page,recognized:cp.pages.filter(Boolean).length+arranged.filter(p=>p.source).length+rows.filter((p     )=>p.source).length});
      }});
     signal.throwIfAborted();
     const input=cp.total?cp.pages:result.pages;
     if(!input.length||count+input.length>400)throw Error('Допустими са общо до 400 страници.');
     if(from==='auto')await S.prepareLanguage(input,loading);
     signal.throwIfAborted();
     const pages=input.map((source       ,i       )=>({id,name:file.name,page:i+1,source,text:'',verified:false,skip:false,note:'',partial:false,info:cp.info[i]||result.info?.[i]||{}}));
     arranged.push(...(/\.pdf$/i.test(file.name)?S.reconcile(pages):pages));
     newFiles.push({id,name:file.name,file,estimated:result.estimated,warning:result.warning,owner:doc?ownerOf(doc):'',documentId:doc?.id});
     count+=pages.length;seen.add(id);
    }catch(e    ){
     if(signal.aborted){commit();pause({batch:batch.slice(j),doc,checkpoint});throw e}
     const message=file.name+' — '+e.message;
     errors.push(message);if(e.message!=='Вече е добавен.')rejectedFiles.push(message);
    }
    checkpoint=null;
   }
   pause(null);progress(null);
   notices=errors.join('\n');if(notices)warn(notices);
   if(rejectedFiles.length)rejections(rejectedFiles.join('\n'));else if(!resume)rejections('');
   commit();
   if(arranged.length)tell('Документите са подредени. Провери разчетения текст и избраните езици.');
  });
  if((auto||request.trim())&&arranged.length&&alive.current&&!op.current&&arranged.some(p=>!p.text)&&!interrupted.current){
   let planned;
   try{planned=S.plan(request,arranged.filter(p=>!p.skip))}catch{focus(output);return}
   if(planned.catalog){focus(output);return}
   if(planned.selected.some((p     )=>!p.text.trim()||p.failure))await generate(arranged,undefined,planned.selected);
   if(notices)warn((s       )=>[s,notices].filter(Boolean).join('\n'))
  }
 }
 async function retry(single        ){
  const targets=rows.filter((p     )=>!p.skip&&(single?p===current:!p.source.trim()||p.info?.error));
  if(!targets.length)return;
  if(targets.some((p     )=>p.text)&&!w.confirm('Да разчета отново избраните оригинали? Старият превод ще остане за сверяване.'))return;
  await run('Повторно разчитане…',2,async(signal            )=>{
   for(const f of files){
    const pages=targets.filter((p     )=>p.id===f.id);
    if(!pages.length||!/\.(?:pdf|jpe?g|png)$/i.test(f.name))continue;
    if(!f.file)throw Error('Оригиналът не е зареден в тази версия.');
    if(from==='auto')await S.prepareLanguage([],loading);
    await w.NDIntake.read(f.file,{lang:from==='auto'&&single?current.lang||'auto':from,only:pages.map((p     )=>p.page),signal,forceOCR:single,progress:loading,
     onPage:(page       ,total       ,text       ,info    )=>{
      const i=rows.findIndex((p     )=>p.id===f.id&&p.page===page);
      if(!text){change(i,{info,partial:true,verified:false,note:'Нечетлива страница. Провери оригинала.'});return}
      const source=text,prev=rows[i];
      change(i,{source,info,lang:S.analyze(text,f.name).lang||prev.lang,partial:!!prev.text,verified:false,note:'Свери повторно разчетения оригинал.'});
     }});
   }
   tell('Повторното разчитане приключи. Провери резултатите.');
  });
 }
 function move(dir       ){
  const copy=rows.slice();copy.splice(index+dir,0,...copy.splice(index,1));set(copy);select(index+dir);done(false)
 }
 function remove(id       ){
  if(rows.some((p     )=>p.id===id&&p.text)&&!w.confirm('Да премахна документа заедно с превода му от тази партида?'))return;
  billed('');override('');documents('');remember(files.filter((f    )=>f.id!==id));set(rows.filter((p     )=>p.id!==id));select(0);done(false);tell('');warn('');view('')
 }
 function language(a       ,b       ){
  if(paused){warn('Продължи четенето или започни нова партида преди смяна на езика.');return}
  if(from===a&&to===b)return;
  if(rows.some((p     )=>p.text)&&!w.confirm('При смяна на езиците текущият превод ще се изчисти. Да продължа?'))return;
  sourceLang(a);targetLang(b);method('local');
  set(rows.map((p     )=>({...p,text:'',via:'',partial:false,note:'',verified:false,undo:[],redo:[],failure:''})));done(false);tell('');warn('');view('')
 }
 const visiblePages=rows;
 async function generate(ordered        ,one        ,selection        ){
  const rows       =ordered||visiblePages,active=selection||rows.filter(p=>!p.skip),total=active.length;
  const included=new Set(active);
  if(!rows.length){picker.current.click();return}
  if(!total||one!==undefined&&!rows[one].source.trim()){warn('Добави липсващия текст или пропусни празните страници.');inspect(rows.findIndex((p     )=>!p.source.trim()&&!p.skip));return}
  const dict=engine==='dictionary';
  if(dict&&(to!=='bg'||active.some((p     )=>(from==='auto'?p.lang:from)!=='nl'))){warn('Речникът работи само от нидерландски на български. Провери изходния език.');return}
  const all=active.every(p=>p.text.trim()&&!p.partial&&!p.failure);
  if(one!==undefined&&rows[one].text&&!w.confirm('Да заменя превода само на тази страница?'))return;
  if(one===undefined&&all&&!w.confirm('Да заменя превода на всички включени страници, включително ръчните редакции?'))return;
  if(one===undefined&&!ordered&&!all&&active.some(p=>p.partial)&&!w.confirm('Да повторя превода на непотвърдените чернови?'))return;
  view('');
  await run('Подготовка…',4,async(signal            )=>{
   let model    ,produced=0,unavailable=false;
   // One server request per page; after a server outage the rest stays on the device.
   const route={server:true,local:0};
   const failed         =[],incomplete         =[];
   let same=0;
   try{
    const pending=rows.map((p,i)=>({p,i,lang:from==='auto'?p.lang:from})).filter(({p,i})=>included.has(p)&&(one===undefined?(all||!p.text.trim()||p.partial||p.failure):one===i));
    const unknown=pending.filter(({lang,p})=>!langs[lang||'']||!p.source.trim());
    const queue=pending.filter(r=>!unknown.includes(r)).sort((a,b)=>a.lang .localeCompare(b.lang ));
    let last='',memo=new Map               ();
    for(const {p,i,lang} of queue){
     signal.throwIfAborted();
     const number=produced+failed.length+1;
     loading('Превеждам '+number+' от '+queue.length+' · '+langs[lang ]+'…');
     try{
      async function translate(text       ,language       ){
       if(last!==language){
        model?.destroy();model=null;last=language;memo.clear();unavailable=false;
       }
       if(memo.has(text))return memo.get(text) ;
       if(unavailable)throw Error();
       if(!model){
        try{model=await w.NDLocalTranslate.create(language,to,loading,signal)}
        catch(e){unavailable=true;throw e}
       }
       const result=await model.page(text);
       if(memo.size<500)memo.set(text,result);
       return result;
      }
      const result=dict?{text:S.structured(p.source)||S.glossary(p.source).text,via:'Частичен речник'}:
       await w.NDLocalTranslate.content(p.source,lang,to,translate,{progress:loading,signal,route});
      const translated=result.text;
      signal.throwIfAborted();
      if(!translated.trim())throw Error('Не е получен текст.');
      const note=S.review(p.source,translated,to,p.info);
      const partial=!!(dict||S.remaining(p.source,translated,to).length||S.check(p.source,translated)||
       translated.trim()===p.source.trim()&&/\p{L}/u.test(p.source));
      if(partial)incomplete.push(i);
      change(i,{text:translated,verified:false,via:result.via,note,partial,failure:''});produced++;
     }catch(e    ){
      signal.throwIfAborted();
      failed.push(i);if(e.message==='same')same++;
      const cause=e.message==='same'?'Изходният и целевият език съвпадат. Избери различни езици.':unavailable?'Неуспешно зареждане на езиковия пакет.':e.message==='Променени числа в превода.'?e.message:'Непълен превод.';
      change(i,{failure:cause+' Опитай отново или довърши ръчно.',verified:false});
     }
     if(number%8===0)await new Promise(r=>setTimeout(r,0));
    }
    if(failed.length||unknown.length){
     select(failed[0]??unknown[0].i);
     warn([same?'На '+same+' стр. текстът е разпознат като '+langs[to].toLowerCase()+'. Свери оригинала и изходния език.':'',
      failed.length>same?'Преводът не завърши за '+(failed.length-same)+' стр. Провери причината при всяка от тях и повтори само проблемните страници.':'',
      unknown.length?'Липсва текст или разпознат език на '+unknown.length+' стр. Провери оригинала и задай език.':'',
      produced?'Успешно преведените страници са запазени в този прозорец.':''].filter(Boolean).join(' '));
     return;
    }
    if(incomplete.length&&!dict){
     select(incomplete[0]);warn('Провери '+incomplete.length+' стр. с възможен пропуск или несъответствие. Файлът изчаква проверката.');return;
    }
    tell(dict?'Речникът заменя само познати термини. Допълни и потвърди всяка страница.':'Преводът е готов за проверка. Свери имената, числата и датите с оригинала.'+(route.local?' '+route.local+' стр. са преведени на устройството, защото сървърът не завърши превода.':''));
   }finally{model?.destroy();focus(one===undefined?output:review)}
  })
 }
 function clientChange(v       ){if(owner&&owner!==v){warn('Тази партида е свързана с друг клиент.');return}choose('');pick(v);invoice({...bill,client:clients.find((c    )=>c.id===v)?.name||''});done(false)}
 effect(()=>{
  if(!actions)return;
  actions.current=(doc    ,bg=false)=>{
   if(paused){warn('Първо продължи прекъснатото четене.');return}
   if(bg){
    try{
     if(client&&ownerOf(doc)!==client)throw Error('Започни нова партида преди работа с друго досие.');
     if(reset()===false)return;
     targetLang('bg');automatic(true);fromArchive(doc);
    }catch(e    ){warn(e.message)}
   }else if(doc.translation_version)reopen(doc);else ingest([],doc);
  };
  return ()=>{actions.current=null};
 });
 effect(()=>{
  if(!newTranslation)return;
  fromArchive(null);ingest([],newTranslation);
 },[newTranslation]);
 async function loadOriginal(){
  const item=docs.find((d    )=>d.id===currentFile.documentId);
  await run('Зареждам свързания оригинал…',2,async(signal            )=>{
   if(!item||ownerOf(item)!==client)throw Error('Оригиналът не е наличен в избраното досие.');
   const blob=await w.TedStore.original(item);
   const file=new File([blob],currentFile.name,{type:blob.type});
   if(await hash(file,signal)!==currentFile.id)throw Error('Архивираният файл се различава от оригинала на превода.');
   signal.throwIfAborted();
   remember(files.map((f    )=>f===currentFile?{...f,file}:f));showImage(true)
  })
 }
 const selectedDoc=eligible.find((d    )=>d.id===selected);
 function archive(file      ,original=false){
  const c=customer;
  if((client&&!c)||(c&&!/^[\w-]+$/.test(c.id))||owner&&client!==owner){warn('Провери избрания клиент.');return}
  if(!file&&!complete)return;
  if(!w.confirm('Запис на '+(original?'оригинала':file?'файла':'DOCX и работния текст за редакция')+' '+(c?'в досието на '+c.name+' ('+(c.num||c.id)+')':'в общия архив без клиент')+'?'))return;
  run('Записвам в архива…',5,async()=>{
   await D.ready();
   if(c&&!(await D.load('clients')).some((r    )=>r.id===c.id&&r.name===c.name))throw Error('Досието е променено или вече не е достъпно.');
   const v=parent?1+Math.max(parent.translation_version,...docs.filter((d    )=>d.translation_group===parent.translation_group&&d.client_id===client).map((d    )=>Number(d.translation_version)||0)):1;
   const out=file||new File([X.docxBlob(payload)],'Превод за преглед – '+active[0].name.replace(/\.[^.]+$/,'').slice(0,90)+(files.length>1?' и други':'')+' · v'+v+'.docx',{type:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'});
   if(!out.size||out.size>52428800||!/[.](pdf|docx|jpe?g|png|txt)$/i.test(out.name))throw Error('Избери PDF, DOCX, JPG, PNG или TXT до 50 MB.');
   const path=(c?'clients/'+c.id+'/':'')+'translations/'+crypto.randomUUID()+'.'+out.name.split('.').pop() .toLowerCase();
   const folder=original?'Оригинали за превод':'Преводи';
   const client_id=c?.id||'';
   const data    ={path,folder,name:out.name,client_id,client:c?.name||'',mime:out.type,size:out.size,at:new Date().toISOString()};
   if(!file){
    const included=files.filter((f    )=>active.some(p=>p.id===f.id));
    const snapshot={format:1,client_id,from,to,rows:active.map(({undo,redo,...p}     )=>p),files:included.map(({id,name,estimated,warning,documentId}    )=>({id,name,estimated,warning,documentId}))};
    const blob=new Blob([JSON.stringify(snapshot)],{type:'application/json'});
    if(blob.size>52428800)throw Error('Работното копие е над 50 MB. Раздели партидата.');
    await D.upload(path+'.json',blob);
    Object.assign(data,{source_language:from==='auto'?detected:from,target_language:to,translated_pages:total,review_required:true,translation_version:v,parentId:parent?.id||'',translation_group:parent?.translation_group||crypto.randomUUID(),source_document_ids:included.map((f    )=>f.documentId).filter(Boolean)});
   }
   await D.upload(path,out);
   const item=await D.put('documents',data);
   if(original)remember(files.map((f    )=>f===currentFile?{...f,documentId:item.id,owner:client_id}:f));
   if(!file){version(item);done(true)}
   tell('Записано в „'+folder+'“'+(c?' към '+c.name:'')+'.');view('');refresh()
  })
 }
 function reopen(doc    ){
  if(!doc?.translation_version||paused)return;
  if(rows.length&&!saved&&!w.confirm('Да заменя текущата партида със запазената версия?'))return;
  run('Отварям версията…',2,async()=>{
   const id=ownerOf(doc);
   if(id&&!clients.some((c    )=>c.id===id)||client&&id!==client||!doc.path.startsWith((id?'clients/'+id+'/':'')+'translations/'))throw Error('Провери клиента и достъпа до версията.');
   const blob=await w.TedStore.original({path:doc.path+'.json'});
   if(blob.size>52428800)throw Error('Версията е прекалено голяма.');
   const data=JSON.parse(await blob.text());
   if(data.format!==1||data.client_id!==id||!Array.isArray(data.rows)||!data.rows.length||data.rows.length>400||
    !Array.isArray(data.files)||data.files.length>400||!Object.hasOwn(langs,data.to)||data.from!=='auto'&&!Object.hasOwn(langs,data.from)||
    data.rows.some((p    )=>typeof p.source!=='string'||typeof p.text!=='string'||typeof p.name!=='string'||!Number.isInteger(p.page)||!data.files.some((f    )=>f.id===p.id)))throw Error('Невалидна версия.');
   const list=data.files.map((f    )=>({id:f.id,name:String(f.name),documentId:f.documentId,estimated:!!f.estimated,owner:id}));
   typeRequest('');apply('');prepared(null);rejections('');
   set(data.rows.map((r    )=>({...r,undo:[],redo:[]})));remember(list);
   pick(id);invoice({...initial,client:doc.client||'',issueDate:day()});select(0);sourceLang(data.from);targetLang(data.to);version(doc);done(true);
   method('local');billed('');override('');documents('');view('');choose('');showImage(false);focus(review);
   tell('Отворена е версия '+doc.translation_version+'. Редакциите се записват като нова версия.');
  })
 }
 function exportFile(what       ){
  warn('');
  if(what==='pdf'){run('Подготвям PDF…',5,()=>X.pdf(payload));return}
  try{
   if(what==='docx')X.docx(payload);
   else X.print(payload,what==='invoice')
  }catch(e    ){warn(e.message)}
 }
 const languages=(label       ,value       ,a        )=>h('label',null,label,box('language',h('i',{'data-lang':value,'aria-hidden':true}),h('select',{value,disabled:!!busy,onChange:(e    )=>a?language(e.target.value,to===e.target.value?(from==='auto'?(to==='bg'?'en':'bg'):from):to):language(from===e.target.value?to:from,e.target.value),'aria-label':label},a&&choice('auto',detected?'Авто · '+detected:'Автоматично'),Object.entries(langs).map(([v,n])=>h('option',{key:v,value:v},n)))));
 const selectClient=h('label',null,'Клиент в CRM',h('select',{value:client,disabled:!!busy||!!owner,onChange:(e    )=>clientChange(e.target.value)},h('option',{value:''},'Без връзка с клиент'),clients.map((c    )=>h('option',{key:c.id,value:c.id},[c.num?'К#'+c.num:'',c.name].filter(Boolean).join(' · ')))));
 const stat=(icn       ,label       ,val    ,tail     )=>box('stat',ic(icn),h('div',null,h('small',null,label),h('strong',null,val),tail));
 const field=(k       ,title       ,type='text')=>h('label',null,title,h('input',{type,value:bill[k],onChange:(e    )=>invoice({...bill,[k]:e.target.value})}));
 const choice=(v       ,t       )=>h('option',{value:v},t);
 function pickFile(r    ,fn    ,multiple=false){
  return h('input',{type:'file',ref:r,accept:format,hidden:true,multiple,disabled:!!busy,onChange:(e    )=>{const a=Array.from(e.target.files);e.target.value='';if(a.length)fn(a)}})
 }
 const [request,typeRequest]=state(''),[instruction,apply]=state(''),[packet,prepared]=state(null);
 const output=ref(null);
 const job=R.useMemo(()=>{
  if(!active.length)return null;
  try{return S.plan(instruction,active,files.map((f    )=>f.id))}
  catch(e    ){return {error:e.message}}
 },[rows,instruction,from,to,files]);
 const pending=job?.selected?.filter((p     )=>!p.source.trim()||!p.text.trim()||p.partial||p.failure||p.info?.error&&!p.verified||!langs[srcLang(p)])||[];
 const checks=job?.selected?.filter((p     )=>!good(p)).length||0;
 const deliverable=job&&!rejected&&!job.error&&!paused&&!pending.length&&!job.catalog&&request===instruction;
 const packageReady=packet?.job===job&&packet?.blob&&deliverable;
 effect(()=>{
  if(!deliverable||busy||packet?.job===job)return;
  const controller=new AbortController();
  const timer=setTimeout(async()=>{
   try{
    const groups=job.groups.map((group       )=>group.map(p=>({name:p.name,page:p.page,text:p.text,from:langs[srcLang(p)],period:p.period,title:p.title})));
    const ready=await X.packageFiles(payload,groups,job.format,job.split,controller.signal);
    if(!controller.signal.aborted)prepared({...ready,job});
   }catch(e    ){if(!controller.signal.aborted)prepared({job,error:e.message})}
  },300);
  return ()=>{clearTimeout(timer);controller.abort()};
 },[job,!!busy,!!deliverable]);
 function submitTask(value=request){
  typeRequest(value);apply(value);if(value!==instruction)prepared(null);warn('');tell('');
  if(!rows.length){picker.current?.click();return}
  let requested;
  try{requested=S.plan(value,active,files.map((f    )=>f.id))}catch{return}
  if(!requested.catalog&&requested.selected.some((p     )=>!p.text.trim()||p.failure))generate(undefined,undefined,requested.selected);
  else focus(output)
 }
 function downloadTask(){
  if(!packageReady)return;
  X.download(packet.blob,packet.name);
 }
 const foreign=R.useMemo(()=>current?.text?S.remaining(current.source,current.text,to):[],[current,to]);
 function highlight(n       ){
  const area=review.current?.querySelector('.tr-texts label:last-child textarea');
  if(!area)return;
  const lines=area.value.split('\n'),start=lines.slice(0,n-1).join('\n').length+(n>1?1:0);
  area.focus();area.setSelectionRange(start,start+lines[n-1].length);
  area.scrollTop=Math.max(0,area.scrollHeight*start/area.value.length-area.clientHeight/2);
 }
 function verify(){
  if(current.partial&&(foreign.length||S.check(current.source,current.text))&&!w.confirm('Има съмнение за пропуск, чужд текст или променени стойности. Свери ги с оригинала. Потвърждаваш ли, че страницата е вярна?'))return;
  change(index,{verified:true,partial:false});
 }
 const taskBox=h('section',{className:'tr-command',ref:output,'aria-label':'Задача и резултат'},
  h('form',{onSubmit:(e    )=>{e.preventDefault();submitTask()}},
   h('label',{htmlFor:'tr-request'},ic('edit'),'Задача'),
   h('input',{id:'tr-request',value:request,disabled:!!busy,maxLength:220,placeholder:'Преведи всичко в един Word файл',onChange:(e    )=>typeRequest(e.target.value)}),
   h('button',{className:'tr-b wine',disabled:!!busy||!!paused,type:'submit'},ic('arrow'),'Изпълни')),
  box('suggestions',...['Един Word файл','Подреди по дата и върни PDF','Раздели по фактури','Покажи документите'].map(t=>button(t,()=>submitTask(t),'',!!paused,'link')),
   h('details',null,h('summary',null,'Още примери'),h('p',null,'Опитай „Преведи страници 2–5 и 8 в PDF“, „Само документ 2 в Word“, „Раздели по файлове“, „Раздели по вид“, „Само договорите“ или „Фактура № 2030-001“. Виж номерата чрез „Покажи документите“. Страниците следват текущия ред. Тези команди работят на устройството.'))),
  paused&&!busy&&box('line',h('p',{className:'tr-tip'},'Четенето е спряно. Напредъкът е в този прозорец до затварянето му.'),button('Продължи четенето',()=>ingest(paused.batch,paused.doc,true),'arrow',false,'wine')),
  busy&&box('status',h('span',{role:'status'},busy),working===2&&reading&&h('progress',{value:reading.read,max:reading.total,'aria-label':'Прочетени страници'}),[2,4].includes(working)&&h('button',{type:'button',className:'tr-b',onClick:()=>op.current?.abort()},'Спри')),
  !busy&&request!==instruction&&!!rows.length&&h('p',{className:'tr-tip'},'Избери „Изпълни“, за да приложиш задачата.'),
  !busy&&request===instruction&&job?.error&&h('p',{role:'alert'},job.error),
  !busy&&rejected&&!!rows.length&&box('notice',
   h('p',{role:'alert'},'Някои файлове не са добавени. Качи ги отново или потвърди кои страници да включиш.\n'+rejected),
   button('Продължи само с добавените страници',()=>{rejections('');warn('')})),
  !busy&&!rejected&&request===instruction&&job&&!job.error&&!paused&&(
   job.catalog?box('catalog',...job.entries.map(({p,label}    )=>button(label,()=>inspect(rows.findIndex((r     )=>r.id===p.id&&r.page===p.page))))):
   pending.length?box('line',h('p',null,'Незавършени страници · '+pending.length+' от '+job.selected.length),
    pending[0].partial&&pending[0].note&&h('p',{className:'tr-tip'},'Стр. '+pending[0].page+' · '+pending[0].note),
    button('Към страницата',()=>inspect(rows.findIndex((p     )=>p.id===pending[0].id&&p.page===pending[0].page))),
    pending.some((p     )=>p.source.trim()&&(!p.text.trim()||p.failure)&&langs[srcLang(p)])&&button('Продължи задачата',()=>submitTask(),'arrow',false,'wine')):
   packet?.job===job&&packet?.error?h('p',{role:'alert'},packet.error):
   box('result',ic('file'),h('div',null,
    h('strong',{'aria-live':'polite'},packageReady?(job.split?job.groups.length+' файла в ZIP':'Един общ файл')+' · '+job.format.toUpperCase():'Подготвям файла…'),
    h('p',null,langs[to]+' · '+job.description+' · '+job.selected.length+' от '+rows.length+' стр.'+(checks?' · за проверка '+checks:'')+' · без заверка')),
    button('Изтегли '+(job.split?'ZIP':job.format==='pdf'?'готовия PDF':'готовия Word'),downloadTask,'file',!packageReady,'wine'),
    !job.split&&button('Виж файла',()=>open('result'),'eye',!packageReady)
   )));
 const allowBill=n>0&&countDocs>0&&Number.isFinite(totalPrice)&&Number.isFinite(unit);
 const prev=R.useMemo(()=>{
  try{
   if(pane==='result'&&packageReady)return X.preview({...payload,pages:job.selected.map((p     )=>({name:p.name,page:p.page,text:p.text,from:langs[srcLang(p)],period:p.period}))});
   if(pane==='invoice'&&allowBill)return X.preview(payload,true);
   if(pane==='preview'&&complete)return X.preview(payload)
  }catch{return ''}
  return ''
 },[pane,rows,from,to,rate,bill,manual,fixed,docCount,job,packet]);
 const fileCard=h('div',{className:'tr-drop',ref:drag,onDragOver:(e    )=>{e.preventDefault();e.currentTarget.classList.add('over')},onDragLeave:(e    )=>e.currentTarget.classList.remove('over'),onDrop:(e    )=>{e.preventDefault();e.currentTarget.classList.remove('over');if(!busy)ingest(Array.from(e.dataTransfer.files))}},
  ic('cloud'),h('strong',null,'Качи документи'),h('span',null,'PDF, JPG, PNG, DOCX, TXT · до 400 стр.'),h('small',null,'Плъзни и пусни файловете тук'),
  pickFile(picker,ingest,true),button('Избери файлове',()=>picker.current.click(),'folder',false,'wine'),
  button('От архива на CRM',()=>open('crm'),'',false,'link'));
 const metrics=box('center',box('section',heading('chart','Анализ на документите'),box('stats',
  stat('file','Брой документи',(reading?.files||files.length)+' бр.'),stat('layers','Оригинални страници',(estimate?'≈ ':'')+(reading?.total||rows.length)+' стр.'),
  stat('file','Преведени страници',filled+' / '+total,box('meter',h('progress',{value:pct,max:100}),pct+'%')),
  stat('check','Разпознати',reading?.recognized??rows.filter((p     )=>p.source.trim()).length),
  stat('eye','За проверка',active.filter(p=>!good(p)&&p.text).length),
  stat('settings','С грешки',errors),
  stat('layers','Остават',(reading?.total||total)-filled),
  stat('file','Пропуснати',rows.length-total),
  stat('coin','Стойност',sum?sum+' €':'—'))),
  box('section',heading('settings','Превод и настройки'),box('langs',
   languages('Изходен език',from,true),button('Смени местата',()=>language(to,from==='auto'?current?.lang:from),'arrow',from==='auto'&&(!current?.lang||current.lang===to),'swap'),languages('Целеви език',to,false)),
   box('pair',box('value',ic('translate'),h('div',null,h('small',null,'Разпозната държава'),analysis.country||'—')),
   box('value',ic('date'),h('div',null,h('small',null,'Период на документите'),analysis.period||'—')))));
 const charge=(label       ,value       ,setter    ,cur       ,code       )=>box('rate',ic(cur?'coin':'file'),
    h('label',null,label,h('div',null,h('input',{inputMode:cur?'decimal':'numeric','aria-label':label,id:code,disabled:!!busy,value:cleared===code?'':value,onFocus:(e    )=>e.target.select(),onBlur:()=>clearField(''),onChange:(e    )=>{clearField(e.target.value?'':code);setter(e.target.value)}}),cur)),
    button('Редактирай · '+label,()=>{const el=document.getElementById(code)                    ;el.focus();el.select()},'edit',false,'edit'));
 const calc=box('calc',heading('calc','Калкулация'),
  box('rate',ic('coin'),h('label',null,'Цена на страница',h('div',null,h('input',{ref:amount,inputMode:'decimal','aria-label':'Цена на страница в евро',value:rate,disabled:!!busy,maxLength:9,onChange:(e    )=>{price(e.target.value);override('')},onBlur:()=>{if(Number.isFinite(unit))price((unit/100).toFixed(2).replace('.',','))}}),' €')),
   button('Редактирай цената',()=>{amount.current.focus();amount.current.select()},'edit',false,'edit')),
  charge('Документи за обработка',docCount||String(files.length),documents,'','tr-docs'),
  charge('Таксувани страници',manual||String(total),(v       )=>{billed(v);override('')},'','tr-count'),box('total',charge('Обща сума за превод',fixed||sum,override,' €','tr-sum')),
  (manual||fixed||docCount)&&button('Върни автоматичната сума',()=>{billed('');override('');documents('')},'',false,'link'),
  button(engine==='dictionary'?'Попълни по речник':filled&&filled<total?'Продължи превода':'Генерирай превод',()=>generate(),'send',!!paused,'wine'));
 const bar=box('actions',
  button('Преглед преди изтегляне',()=>open('preview'),'eye',!complete),
  button('Нанеси на фактурата',()=>open('invoice'),'edit',!allowBill),
  button('Печат фактура',()=>pane==='invoice'?exportFile('invoice'):open('invoice'),'print',!allowBill),
  button('Изтегли DOCX',()=>exportFile('docx'),'file',!complete),
  button('Изтегли PDF',()=>exportFile('pdf'),'file',!complete),
  button('Печат превод',()=>exportFile('print'),'print',!complete));
 const check=current&&!!(current.partial||(current.note||current.info?.error)&&!current.verified);
 return h('section',{className:'tr-app','aria-label':'Работно място за превод'},
  box('banner',ic('translate'),h('div',null,h('h2',null,'Легализиран превод'),h('p',null,'Качи документите и изтегли превода в един общ файл.'))),
  box('steps',...['Качи\nдокументи','Анализ и\nразпознаване','Езици и\nнастройки','Генериране\nна превод','Изтегли\nдокумент'].map((l,i)=>h('div',{key:l,'aria-current':stage===i+1?'step':undefined,className:i+1<stage?'past':''},h('b',null,i+1<stage?ic('check'):i+1),h('span',null,l)))),
  taskBox,box('main',fileCard,metrics,calc),bar,
  box('options',h('label',{className:'tr-auto'},h('input',{type:'checkbox',checked:auto,disabled:!!busy,onChange:(e    )=>automatic(e.target.checked)}),'Преведи при качване'),h('label',null,'Начин на превод',h('select',{value:engine,disabled:!!busy,onChange:(e    )=>method(e.target.value)},choice('local','С ИИ · сървър или устройство'),(from==='nl'||from==='auto'&&(!detected||detected===langs.nl))&&to==='bg'&&choice('dictionary','Речник за фактури · без AI'))),
   h('p',null,engine==='dictionary'?'Само познатите термини се заменят. Довърши текста ръчно.':'Превод с ИИ през сървъра на CRM. Без връзка или при грешка се превежда на устройството с изтеглени езикови пакети. Без юридическа заверка.'),
   button('Качи готов превод',()=>open('upload'),'folder'),(paused||rows.length>0)&&button('Нова партида',reset)),
  fail&&h('p',{role:'alert'},fail),msg&&h('p',{role:'status'},msg),
  issues.length>0&&h('p',{className:'tr-tip'},'Свери номерацията с оригинала. '+issues.slice(0,10).join(' · ')),
  rows.length>total&&h('p',{className:'tr-tip'},'Изключени от износа страници · '+rows.filter((p     )=>p.skip).map((p     )=>p.name+' № '+p.page).join(', ')),
  (!!docCount&&!(countDocs>0)||!Number.isFinite(unit)||!Number.isFinite(totalPrice)||!Number.isFinite(n))&&h('p',{role:'alert'},'Въведи положителен брой документи, цяло число страници и суми с до два десетични знака.'),
  estimate&&h('p',{className:'tr-tip'},'Броят страници е ориентировъчен за текстови файлове и Word. За точна калкулация използвай PDF.'),
  from!=='auto'&&analysis.lang&&langs[analysis.lang]&&analysis.lang!==from&&h('p',{className:'tr-tip'},'Открит език — '+langs[analysis.lang]+'. Провери избрания изходен език.'),
  h('div',{ref:tools},pane&&h(Window,{kind:pane,busy,close:()=>open('')},
   box('line',heading(pane==='invoice'?'coin':'file',({crm:'Оригинал от CRM',upload:'Качи готов превод',invoice:'Проект на фактура',preview:'Преглед на превода',result:'Готов файл за преглед',save:'Запис на превода'}       )[pane]),button('Затвори',()=>open(''))),
   fail&&h('p',{role:'alert'},fail),
   busy&&box('line',h('p',{role:'status'},busy),working===2&&h('button',{type:'button',className:'tr-b',onClick:()=>op.current?.abort()},'Спри')),
   pane==='result'&&checks>0&&h('p',{className:'tr-tip'},'Проект без заверка. За сверяване · '+checks+' стр.'),
   pane==='save'&&h('p',null,complete?'Записва се нов файл с работно копие за редакция.':'За запис на превода потвърди отбелязаните страници. Оригинала можеш да запишеш отделно.'),
   pane==='crm'&&box('line',selectClient,h('select',{'aria-label':'Документ от архива',value:selected,disabled:!!busy,onChange:(e    )=>choose(e.target.value)},choice('',eligible.length?'Избери документ':'Няма подходящи файлове'),eligible.map((d    )=>h('option',{key:d.id,value:d.id},[d.client,d.name].filter(Boolean).join(' · ')))),
    button('Добави за превод',()=>ingest([],selectedDoc),'file',!selectedDoc,'wine'),
    selectedDoc?.translation_version&&button('Отвори за редакция',()=>reopen(selectedDoc),'edit',!!paused,'wine'),
    selectedDoc?.translation_group&&box('versions',h('b',null,'История на версиите'),...eligible.filter((d    )=>d.translation_group===selectedDoc.translation_group&&d.client_id===selectedDoc.client_id).map((d    )=>button('Версия '+d.translation_version+' · '+new Date(d.at).toLocaleString('bg-BG'),()=>reopen(d),'file',!!paused)))),
   pane==='upload'&&box('line',selectClient,pickFile(upload,(a       )=>archive(a[0])),button('Избери и запази файл',()=>upload.current.click(),'cloud',false,'wine')),
   pane==='save'&&box('line',selectClient,
    customer&&h('a',{href:'crm-klienti.html#'+encodeURIComponent(customer.id),target:'_blank',rel:'noopener'},'Карта на клиента'),
    currentFile?.file&&button(currentFile.documentId?'Оригиналът е в CRM':'Запази оригинала',()=>archive(currentFile.file,true),'file',!!currentFile.documentId),
    button(parent?'Запази нова версия':'Запази DOCX в архива',()=>archive(),'folder',!complete||saved,'wine')),
   pane==='invoice'&&box('invoice',selectClient,field('number','Номер'),field('issueDate','Дата','date'),field('provider','Доставчик и данни'),field('client','Получател и данни'),field('details','Допълнителни данни')),
   !!prev&&h('iframe',{sandbox:'',className:'tr-preview',title:'Преглед за печат',srcDoc:prev}),
   pane==='invoice'&&button('Печат на проекта',()=>exportFile('invoice'),'print',!allowBill,'wine'),
   pane==='result'&&button('Изтегли файла',downloadTask,'file',!packageReady,'wine'),
   pane==='preview'&&button('Изтегли превода в DOCX',()=>exportFile('docx'),'file',!complete,'wine'))),
  !!current&&h('section',{ref:review,className:'tr-review'},
   box('line',heading('file','Преглед и потвърждение'),button('Запиши в CRM',()=>open('save'),'folder',!!paused,'wine')),
   box('files',files.map((f    )=>h('div',{key:f.id,className:f.id===current.id?'active':''},button(f.name,()=>inspect(rows.findIndex((p     )=>p.id===f.id))),' ',h('button',{'aria-label':'Премахни '+f.name,type:'button',disabled:!!busy,onClick:()=>remove(f.id)},'×')))),
   files.filter((f    )=>f.warning).map((f    )=>h('p',{className:'tr-tip',key:f.id},f.name+' — '+f.warning)),
   box('line',button('Предишна',()=>inspect(index-1),'',index===0),
    h('select',{'aria-label':'Страница',value:index,disabled:!!busy,onChange:(e    )=>select(+e.target.value)},rows.map((p     ,i       )=>h('option',{key:i,value:i},(i+1)+' / '+rows.length+' · '+p.name+' · стр. '+p.page+(p.skip?' · пропусната':good(p)?' ✓':!p.source.trim()?' · неразпозната':p.failure?' · грешка':p.text?' · провери':'')))),
    button('Следваща',()=>inspect(index+1),'',index+1>=rows.length),
    button(current.skip?'Включи страницата':'Пропусни страницата',()=>change(index,{skip:!current.skip}))),
   box('line',h('small',null,[S.kind(current.source),current.via,current.info?.ocr?'OCR '+(current.info.confidence||0)+'%':'',current.period,current.orderHint,'Входна стр. '+current.page].filter(Boolean).join(' · ')),button('↑ Нагоре',()=>move(-1),'',index===0),button('↓ Надолу',()=>move(1),'',index===rows.length-1)),
   !current.skip&&box('line',
    !currentFile?.file&&currentFile?.documentId&&/\.(?:pdf|jpe?g|png)$/i.test(currentFile.name)&&button('Зареди оригинала',loadOriginal,'eye'),
    currentFile?.file&&/\.(?:pdf|jpe?g|png)$/i.test(currentFile.name)&&button(image?'Покажи текста':'Виж оригинала',()=>showImage(!image),'eye'),
    currentFile?.file&&/\.(?:pdf|jpe?g|png)$/i.test(currentFile.name)&&button('Повтори OCR',()=>retry(true),'layers'),
    retryable&&button('Разчети проблемните',()=>retry(false),'layers'),
    button('Преведи страницата',()=>generate(undefined,index),'translate',!current.source.trim()),
    button('Отмени',()=>historyMove('undo'),'',!current.undo?.length),
    button('Върни',()=>historyMove('redo'),'',!current.redo?.length)),
   (current.failure||current.info?.error||!current.source.trim())&&h('p',{role:'alert'},current.failure||current.info?.error||'Неразпозната страница. Провери оригинала.'),
   !current.skip&&h('div',{className:'tr-texts',key:current.id+':'+current.page},h('label',null,'Оригинал · '+(langs[srcLang(current)]||'неразпознат език'),image&&currentFile?.file&&/\.(?:pdf|jpe?g|png)$/i.test(currentFile.name)?h(Original,{key:current.id+current.page,file:currentFile.file,page:current.page}):h('textarea',{lang:srcLang(current),disabled:!!busy,value:current.source,placeholder:'Въведи липсващия текст от оригинала',onChange:(e    )=>change(index,{source:e.target.value,info:{...current.info,error:''},failure:'',lang:S.analyze(e.target.value,current.name).lang||current.lang,note:current.text?'Оригиналът е променен. Свери превода.':'',partial:!!current.text,verified:false})})),
    h('label',null,langs[srcLang(current)]?'Превод · '+langs[srcLang(current)]+' → '+langs[to]:'Превод · '+langs[to],h('textarea',{lang:to,disabled:!!busy,value:current.text,placeholder:'Генерирай превод или го въведи ръчно.',onChange:(e    )=>change(index,{text:e.target.value,verified:false,failure:'',partial:!!(S.remaining(current.source,e.target.value,to).length||S.check(current.source,e.target.value)||current.source.trim()===e.target.value.trim()),note:S.review(current.source,e.target.value,to,current.info)})}))),
   !current.skip&&check&&box('line',h('p',{className:'tr-tip'},current.note||'Довърши и провери текста преди потвърждение.'),
    ...foreign.slice(0,6).map((n       )=>button('Покажи ред '+n,()=>highlight(n),'eye')),
    button('Потвърди страницата',verify,'check',!current.text.trim()||!current.source.trim()||current.source.trim()===current.text.trim()&&/\p{L}/u.test(current.source))),
   !complete&&!!total&&button('Към непотвърдената страница',()=>inspect(rows.findIndex((p     )=>!p.skip&&!good(p)))),
   complete&&box('line',button('Преглед',()=>open('preview'),'eye'),button('DOCX',()=>exportFile('docx'),'file'),button('PDF',()=>exportFile('pdf'),'file'),button('Печат',()=>exportFile('print'),'print'))))
}
w.NDTranslatePanel=Object.assign(Workspace,{ArchivePDF});
})(window);
