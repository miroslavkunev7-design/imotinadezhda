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
                                                                                                                                                                                                               
const good=(p     )=>p.source.trim()&&p.text.trim()&&!p.partial&&(!p.note||p.verified);

const hash=async(f     )=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await f.arrayBuffer()))).map(n=>n.toString(16).padStart(2,'0')).join('');
function Workspace({docs,langs,dirty,task,refresh}    ){
 const [rows,set]=state([]),[files,remember]=state([]),[index,select]=state(0),[from,sourceLang]=state('auto'),[to,targetLang]=state('bg');
 const [manual,billed]=state(''),[fixed,override]=state(''),[auto,automatic]=state(true);
 const [rate,price]=state('15,00'),[busy,loading]=state(''),[msg,tell]=state(''),[fail,warn]=state(''),[pane,view]=state(''),[engine,method]=state('local');
 const [bill,invoice]=state(initial),[client,pick]=state(''),[clients,directory]=state([]),[selected,choose]=state(''),[working,step]=state(0),[saved,done]=state(false);
 const picker=ref(null),upload=ref(null),amount=ref(null),op=ref(null),review=ref(null),tools=ref(null),drag=ref(null),alive=ref(true),manualLang=ref(false);
 const current     =rows[index],active       =rows.filter((p     )=>!p.skip);
 const filled=active.filter(good).length,total=active.length,complete=total>0&&active.every(good);
 const ready=total>0&&active.every(p=>p.source.trim()),pct=total?Math.floor(filled/total*100):0;
 const stage=working||(complete?5:rows.length?3:1);
 const unit=/^\d{1,6}([.,]\d{1,2})?$/.test(rate.trim())?Math.round(Number(rate.replace(',','.'))*100):NaN;
 const n=manual===''?total:/^\d{1,6}$/.test(manual)?Number(manual):NaN;
 const totalPrice=fixed===''?unit*n/100:/^\d{1,9}([.,]\d{1,2})?$/.test(fixed)?Number(fixed.replace(',','.')):NaN;
 const estimate=files.some((f    )=>f.estimated),sum=Number.isFinite(totalPrice)?totalPrice.toFixed(2).replace('.',','):'';
 const analysis=R.useMemo(()=>S.analyze(rows.map((p     )=>p.source).join('\n'),files.map((f    )=>f.name).join(' ')),[files,busy==='']);
 const srcLang=(p     )=>from==='auto'?(p.lang||analysis.lang):from;
 const detected=[...new Set(active.map(p=>langs[srcLang(p)]).filter(Boolean))].join(', ');
 const payload={...bill,rate:unit/100,count:n,total:totalPrice,from:langs[from]||detected||'оригинален',to:langs[to],pages:active.map(p=>({name:p.name,page:p.original||p.page,text:p.text,from:langs[srcLang(p)],period:p.period,title:p.title}))};
 const eligible=docs.filter((d    )=>d.path&&/^(pdf|jpe?g|png|docx|txt)$/.test(w.TedStore.ext(d)));
 const customer=clients.find((c    )=>c.id===client);
 const button=(label       ,action    ,glyph='',disabled=false,cls='')=>h('button',{key:label,type:'button',className:'tr-b '+cls,disabled:!!busy||disabled,onClick:action},glyph&&ic(glyph),h('span',null,label));
 function focus(r    ){requestAnimationFrame(()=>r.current?.scrollIntoView({block:'nearest',behavior:'smooth'}))}
 function open(name       ){view(name);warn('');if(name)requestAnimationFrame(()=>tools.current?.scrollIntoView({block:'start'}))}
 function inspect(i=index){select(Math.max(0,i));focus(review)}
 function change(i       ,update    ){
  set((a       )=>a.map((p,j)=>i===j?{...p,...update}:p));done(false);tell('');warn('');
 }
 function reset(){
  if(rows.length&&!w.confirm('Да изчистя текущите страници и редакции? Файловете в архива се запазват.'))return;
  billed('');override('');sourceLang('auto');method('local');set([]);remember([]);select(0);done(false);view('');tell('');warn('');pick('');choose('');invoice({...initial,issueDate:day()});manualLang.current=false;
 }
 effect(()=>{
  alive.current=true;
  const guard=(e    )=>{if(dirty.current||op.current){e.preventDefault();e.returnValue=''}};
  w.addEventListener('beforeunload',guard);
  D.ready().then(()=>D.load('clients')).then((r    )=>{if(alive.current)directory(r)}).catch(()=>{if(alive.current)warn('Списъкът с клиенти не е достъпен.')});
  return ()=>{alive.current=false;op.current?.abort();w.removeEventListener('beforeunload',guard)}
 },[]);
 effect(()=>{dirty.current=!!rows.length&&!saved},[rows,saved]);
 async function run(label       ,n       ,f    ){
  if(op.current)return;
  const c=new AbortController();op.current=c;loading(label);tell('');warn('');step(n);task(true);
  try{await f(c.signal)}
  catch(e    ){if(alive.current)warn(c.signal.aborted?'Операцията е спряна.':e.message||'Грешка при обработката.')}
  finally{op.current=null;if(alive.current){loading('');task(false);step(0)}}
 }
 async function ingest(batch       ,doc     ){
  if(!batch.length&&!doc)return;
  let arranged       =[],newFiles      =[];let notices='';await run('Подготовка на документите…',2,async(signal            )=>{
   const errors         =[],seen=new Set(files.map((f    )=>f.id));let count=rows.length,added=0;
   if(doc){
    const blob=await w.TedStore.original(doc);
    batch=[new File([blob],(doc.name||'Документ').replace(/\.[^.]+$/,'')+'.'+w.TedStore.ext(doc),{type:blob.type})];
   }
   if(batch.length+files.length>400)throw Error('Добави до 400 документа в една партида.');
   for(const [j,file] of batch.entries()){
    signal.throwIfAborted();
    try{
     if(!file.size||file.size>157286400)throw Error('Избери непразен PDF до 150 MB или друг файл до 20 MB.');
     const id=await hash(file);if(seen.has(id))throw Error('Вече е добавен.');
     const result=await w.NDIntake.read(file,{lang:from,maxPages:400-count,signal,progress:(m       )=>loading((j+1)+' / '+batch.length+' · '+m)});
     signal.throwIfAborted();
     if(!result.pages.length||count+result.pages.length>400)throw Error('Допустими са общо до 400 страници.');
     const pages=result.pages.map((source       ,i       )=>({id,name:file.name,page:i+1,source,text:'',verified:false,skip:false,note:'',partial:false}));
     arranged.push(...pages);
     newFiles.push({id,name:file.name,estimated:result.estimated,warning:result.warning});
     count+=pages.length;added+=pages.length;seen.add(id);
    }catch(e    ){signal.throwIfAborted();errors.push(file.name+' — '+e.message)}
   }
   notices=errors.join('\n');if(notices)warn(notices);
   if(added){
    arranged=S.order([...rows,...arranged]);
    set(arranged);select(0);done(false);billed('');override('');
    const merged=[...files,...newFiles];remember(Array.from(new Set(arranged.map(p=>p.id)),id=>merged.find(f=>f.id===id)));
    view('');tell('Документите са подредени. Провери разчетения текст и избраните езици.');focus(review)
   }
  });
  if(auto&&arranged.length&&alive.current&&arranged.some(p=>!p.text)){await generate(arranged);if(notices)warn((s       )=>[s,notices].filter(Boolean).join('\n'))}
 }
 function move(dir       ){
  const copy=rows.slice();copy.splice(index+dir,0,...copy.splice(index,1));set(copy);select(index+dir);done(false)
 }
 function remove(id       ){
  billed('');override('');
  if(rows.some((p     )=>p.id===id&&p.text)&&!w.confirm('Да премахна документа заедно с превода му от тази партида?'))return;
  remember(files.filter((f    )=>f.id!==id));set(rows.filter((p     )=>p.id!==id));select(0);done(false);tell('');warn('');view('')
 }
 function language(a       ,b       ){
  if(from===a&&to===b)return;
  if(rows.some((p     )=>p.text)&&!w.confirm('При смяна на езиците текущият превод ще се изчисти. Да продължа?'))return;
  sourceLang(a);targetLang(b);method('local');manualLang.current=true;
  set(rows.map((p     )=>({...p,text:'',partial:false,note:'',verified:false})));done(false);tell('');warn('');view('')
 }
 const visiblePages=rows;
 async function generate(ordered        ){
  const rows       =ordered||visiblePages,active=rows.filter(p=>!p.skip),total=active.length,ready=total&&active.every(p=>p.source.trim());
  if(!rows.length){picker.current.click();return}
  if(!total||(!ready&&!ordered)){warn('Добави липсващия текст или пропусни празните страници.');inspect(rows.findIndex((p     )=>!p.source.trim()&&!p.skip));return}
  const dict=engine==='dictionary'&&active.every((p     )=>(from==='auto'?p.lang:from)==='nl');
  const all=active.every(p=>p.text.trim()&&!p.partial);
  if(all&&!w.confirm('Да заменя превода на всички включени страници, включително ръчните редакции?'))return;
  if(!ordered&&!all&&active.some(p=>p.partial)&&!w.confirm('Да заменя непотвърдените речникови чернови?'))return;
  view('');
  await run('Подготовка…',4,async(signal            )=>{
   let model    ,produced=0;
   try{
    const pending=rows.map((p,i)=>({p,i,lang:from==='auto'?p.lang:from})).filter(({p})=>!p.skip&&(all||!p.text.trim()||p.partial));
    const unknown=pending.filter(({lang,p})=>!langs[lang||'']||!p.source.trim());
    const queue=pending.filter(r=>!unknown.includes(r)).sort((a,b)=>a.lang .localeCompare(b.lang ));
    let last='',memo=new Map               ();
    for(const {p,i,lang} of queue){
     signal.throwIfAborted();
     if(last!==lang){
      model?.destroy();model=null;last=lang ;memo.clear();
      
     }
     loading('Превеждам '+(produced+1)+' от '+queue.length+' · '+langs[lang ]+'…');
     const terms=lang==='nl'&&to==='bg'?S.structured(p.source):null;
     let translated=terms||(dict?S.glossary(p.source).text:lang===to?p.source:memo.get(p.source));
     if(!translated){
      if(!model)model=await w.NDLocalTranslate.create(lang,to,loading,signal);
      translated=await model.page(p.source)
     }
     if(memo.size<500)memo.set(p.source,translated);
     signal.throwIfAborted();
     if(!translated.trim())throw Error('Не е получен текст.');
     const note=S.check(p.source,translated)||(!terms&&to==='bg'&&/[a-zÀ-ö]{3,}/i.test(translated.replace(/\S+@\S+|https?:\/\/\S+/g,''))?'Провери останалия текст на латиница. Ако това са имена или адреси, потвърди страницата.':'')||(translated.trim()===p.source.trim()&&/\p{L}/u.test(p.source)?'Текстът съвпада с оригинала. Провери превода.':'');
     change(i,{text:translated,verified:false,note,partial:dict&&!terms});produced++;if(produced%12===0)await new Promise(r=>setTimeout(r,0));
    }
    if(unknown.length){select(unknown[0].i);warn('Липсва текст или разпознат език на '+unknown.length+' стр. Провери оригинала и задай език.');return}
    tell(dict?'Речникът заменя само познати термини. Допълни и потвърди всяка страница.':'Преводът е готов за проверка. Свери имената, числата и датите с оригинала.');
   }catch(e    ){
    signal.throwIfAborted();
    throw Error('Локалният превод не завърши. Провери връзката за изтегляне на езиковия пакет или опитай в Chrome. Можеш да продължиш ръчно.'+(produced?' Готовите страници са запазени в този прозорец.':''))
   }finally{model?.destroy();focus(review)}
  })
 }
 function clientChange(v       ){pick(v);invoice({...bill,client:clients.find((c    )=>c.id===v)?.name||''});done(false)}
 function archive(file      ){
  const c=customer;
  if(client&&!c||c&&!/^[\w-]+$/.test(c.id)){warn('Провери избрания клиент.');return}
  if(!file&&!complete)return;
  run('Записвам в архива…',5,async()=>{
   const out=file||new File([X.docxBlob(payload)],'Превод за преглед – '+active[0].name.replace(/\.[^.]+$/,'').slice(0,90)+(files.length>1?' и други':'')+'.docx',{type:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'});
   if(!out.size||out.size>52428800||!/\.(pdf|docx|jpe?g|png|txt)$/i.test(out.name))throw Error('Избери PDF, DOCX, JPG, PNG или TXT до 50 MB.');
   const path=(c?'clients/'+c.id+'/':'')+'translations/'+D.newId()+'.'+out.name.split('.').pop() .toLowerCase();
   await D.upload(path,out);
   await D.put('documents',{path,folder:'Преводи',name:out.name,client_id:c?.id||'',client:c?.name||'',mime:out.type,size:out.size,at:new Date().toISOString(),...(!file?{source_language:from==='auto'?detected:from,target_language:to,translated_pages:total,review_required:true}:{})});
   if(!file)done(true);
   tell('Записано в „Преводи“'+(c?' към '+c.name:'')+'.');view('');refresh()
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
 const selectClient=h('label',null,'Клиент в CRM',h('select',{value:client,disabled:!!busy,onChange:(e    )=>clientChange(e.target.value)},h('option',{value:''},'Без връзка с клиент'),clients.map((c    )=>h('option',{key:c.id,value:c.id},[c.num?'К#'+c.num:'',c.name].filter(Boolean).join(' · ')))));
 const stat=(icn       ,label       ,val    ,tail     )=>box('stat',ic(icn),h('div',null,h('small',null,label),h('strong',null,val),tail));
 const field=(k       ,title       ,type='text')=>h('label',null,title,h('input',{type,value:bill[k],onChange:(e    )=>invoice({...bill,[k]:e.target.value})}));
 const choice=(v       ,t       )=>h('option',{value:v},t);
 function pickFile(r    ,fn    ,multiple=false){
  return h('input',{type:'file',ref:r,accept:format,hidden:true,multiple,disabled:!!busy,onChange:(e    )=>{const a=Array.from(e.target.files);e.target.value='';if(a.length)fn(a)}})
 }
 const prev=R.useMemo(()=>{
  try{
   if(pane==='invoice'&&allowBill)return X.preview(payload,true);
   if(pane==='preview'&&complete)return X.preview(payload)
  }catch{return ''}
  return ''
 },[pane,rows,from,to,rate,bill,manual,fixed]);
 const allowBill=n>0&&Number.isFinite(totalPrice)&&Number.isFinite(unit);
 const fileCard=h('div',{className:'tr-drop',ref:drag,onDragOver:(e    )=>{e.preventDefault();e.currentTarget.classList.add('over')},onDragLeave:(e    )=>e.currentTarget.classList.remove('over'),onDrop:(e    )=>{e.preventDefault();e.currentTarget.classList.remove('over');if(!busy)ingest(Array.from(e.dataTransfer.files))}},
  ic('cloud'),h('strong',null,'Качи документи'),h('span',null,'PDF, JPG, PNG, DOCX, TXT · до 400 стр.'),h('small',null,'Плъзни и пусни файловете тук'),
  pickFile(picker,ingest,true),button('Избери файлове',()=>picker.current.click(),'folder',false,'wine'),
  button('От архива на CRM',()=>open('crm'),'',false,'link'));
 const metrics=box('center',box('section',heading('chart','Анализ на документите'),box('stats',
  stat('file','Брой документи',files.length+' бр.'),stat('layers','Общ брой страници',(estimate?'≈ ':'')+rows.length+' стр.'),
  stat('file','Преведени страници',filled+' / '+total,box('meter',h('progress',{value:pct,max:100}),pct+'%')))),
  box('section',heading('settings','Превод и настройки'),box('langs',
   languages('Изходен език',from,true),button('Смени местата',()=>language(to,from==='auto'?current?.lang:from),'arrow',from==='auto'&&(!current?.lang||current.lang===to),'swap'),languages('Целеви език',to,false)),
   box('pair',box('value',ic('translate'),h('div',null,h('small',null,'Разпозната държава'),analysis.country||'—')),
   box('value',ic('date'),h('div',null,h('small',null,'Период на документите'),analysis.period||'—')))));
 const charge=(label       ,value       ,setter    ,cur       ,code       )=>box('rate',ic(cur?'coin':'file'),
    h('label',null,label,h('div',null,h('input',{inputMode:cur?'decimal':'numeric','aria-label':label,id:code,disabled:!!busy,value,onFocus:(e    )=>e.target.select(),onChange:(e    )=>setter(e.target.value)}),cur)),
    button('Редактирай · '+label,()=>{const el=document.getElementById(code)                    ;el.focus();el.select()},'edit',false,'edit'));
 const calc=box('calc',heading('calc','Калкулация'),
  box('rate',ic('coin'),h('label',null,'Цена на страница',h('div',null,h('input',{ref:amount,inputMode:'decimal','aria-label':'Цена на страница в евро',value:rate,disabled:!!busy,maxLength:9,onChange:(e    )=>{price(e.target.value);override('')},onBlur:()=>{if(Number.isFinite(unit))price((unit/100).toFixed(2).replace('.',','))}}),' €')),
   button('Редактирай цената',()=>{amount.current.focus();amount.current.select()},'edit',false,'edit')),
  charge('Преводими страници',manual||String(total),(v       )=>{billed(v);override('')},'','tr-count'),box('total',charge('Обща сума за превод',fixed||sum,override,' €','tr-sum')),
  (manual||fixed)&&button('Върни автоматичната сума',()=>{billed('');override('')},'',false,'link'),
  button(engine==='dictionary'?'Попълни по речник':'Генерирай превод',()=>generate(),'send',false,'wine'));
 const bar=box('actions',
  button('Преглед преди изтегляне',()=>open('preview'),'eye',!complete),
  button('Нанеси на фактурата',()=>open('invoice'),'edit',!allowBill),
  button('Печат фактура',()=>pane==='invoice'?exportFile('invoice'):open('invoice'),'print',!allowBill),
  button('Изтегли DOCX',()=>exportFile('docx'),'file',!complete),
  button('Изтегли PDF',()=>exportFile('pdf'),'file',!complete),
  button('Печат превод',()=>exportFile('print'),'print',!complete));
 const check=current&&!!(current.partial||current.note&&!current.verified);
 return h('section',{className:'tr-app','aria-label':'Работно място за превод'},
  box('banner',ic('translate'),h('div',null,h('h2',null,'Легализиран превод'),h('p',null,'Качи документи, провери текста и подготви превод за преглед.'))),
  box('steps',...['Качи\nдокументи','Анализ и\nразпознаване','Преглед и\nпотвърждение','Генериране\nна превод','Изтегли\nдокумент'].map((l,i)=>h('div',{key:l,'aria-current':stage===i+1?'step':undefined,className:i+1<stage?'past':''},h('b',null,i+1<stage?ic('check'):i+1),h('span',null,l)))),
  box('main',fileCard,metrics,calc),bar,
  box('options',h('label',{className:'tr-auto'},h('input',{type:'checkbox',checked:auto,disabled:!!busy,onChange:(e    )=>automatic(e.target.checked)}),'Преведи при качване'),h('label',null,'Начин на превод',h('select',{value:engine,disabled:!!busy,onChange:(e    )=>method(e.target.value)},choice('local','На устройството'),(from==='nl'||from==='auto'&&(!detected||detected===langs.nl))&&to==='bg'&&choice('dictionary','Речник за фактури · без AI'))),
   h('p',null,engine==='dictionary'?'Само познатите термини се заменят. Довърши текста ръчно.':'Без заявки към Тед. При първи превод може да се изтеглят езикови пакети. Преводът е без заверка.'),
   button('Качи готов превод',()=>open('upload'),'folder'),rows.length>0&&button('Нова партида',reset)),
  busy&&box('status',h('span',{role:'status'},busy),[2,4].includes(working)&&h('button',{type:'button',onClick:()=>op.current?.abort()},'Спри')),
  fail&&h('p',{role:'alert'},fail),msg&&h('p',{role:'status'},msg),
  (!Number.isFinite(unit)||!Number.isFinite(totalPrice)||!Number.isFinite(n))&&h('p',{role:'alert'},'Въведи цяло число страници и суми с до два десетични знака.'),
  estimate&&h('p',{className:'tr-tip'},'Броят страници е ориентировъчен за текстови файлове и Word. За точна калкулация използвай PDF.'),
  from!=='auto'&&analysis.lang&&langs[analysis.lang]&&analysis.lang!==from&&h('p',{className:'tr-tip'},'Открит език — '+langs[analysis.lang]+'. Провери избрания изходен език.'),
  h('div',{ref:tools},pane&&box('drawer',
   box('line',heading(pane==='invoice'?'coin':'file',({crm:'Оригинал от CRM',upload:'Качи готов превод',invoice:'Проект на фактура',preview:'Преглед на превода',save:'Запис на превода'}       )[pane]),button('Затвори',()=>open(''))),
   pane==='crm'&&box('line',h('select',{'aria-label':'Документ от архива',value:selected,disabled:!!busy,onChange:(e    )=>choose(e.target.value)},choice('',eligible.length?'Избери документ':'Няма подходящи файлове'),eligible.map((d    )=>h('option',{key:d.id,value:d.id},[d.client,d.name].filter(Boolean).join(' · ')))),
    button('Добави за превод',()=>ingest([],eligible.find((d    )=>d.id===selected)),'file',!selected,'wine')),
   pane==='upload'&&box('line',selectClient,pickFile(upload,(a       )=>archive(a[0])),button('Избери и запази файл',()=>upload.current.click(),'cloud',false,'wine')),
   pane==='save'&&box('line',selectClient,button('Запази DOCX в архива',()=>archive(),'folder',!complete||saved,'wine')),
   pane==='invoice'&&box('invoice',selectClient,field('number','Номер'),field('issueDate','Дата','date'),field('provider','Доставчик и данни'),field('client','Получател и данни'),field('details','Допълнителни данни')),
   !!prev&&h('iframe',{sandbox:'',className:'tr-preview',title:'Преглед за печат',srcDoc:prev}),
   pane==='invoice'&&button('Печат на проекта',()=>exportFile('invoice'),'print',!allowBill,'wine'),
   pane==='preview'&&button('Изтегли превода в DOCX',()=>exportFile('docx'),'file',!complete,'wine'))),
  !!current&&h('section',{ref:review,className:'tr-review'},
   box('line',heading('file','Преглед и потвърждение'),button(saved?'Записано в архива':'Запази превода в CRM',()=>open('save'),'folder',!complete||saved,'wine')),
   box('files',files.map((f    )=>h('div',{key:f.id,className:f.id===current.id?'active':''},button(f.name,()=>inspect(rows.findIndex((p     )=>p.id===f.id))),' ',h('button',{'aria-label':'Премахни '+f.name,type:'button',disabled:!!busy,onClick:()=>remove(f.id)},'×')))),
   files.filter((f    )=>f.warning).map((f    )=>h('p',{className:'tr-tip',key:f.id},f.name+' — '+f.warning)),
   box('line',button('Предишна',()=>inspect(index-1),'',index===0),
    h('select',{'aria-label':'Страница',value:index,disabled:!!busy,onChange:(e    )=>select(+e.target.value)},rows.map((p     ,i       )=>h('option',{key:i,value:i},(i+1)+' / '+rows.length+' · '+p.name+' · стр. '+p.page+(p.skip?' · пропусната':good(p)?' ✓':p.text?' · провери':'')))),
    button('Следваща',()=>inspect(index+1),'',index+1>=rows.length),
    button(current.skip?'Включи страницата':'Пропусни страницата',()=>change(index,{skip:!current.skip}))),
   box('line',h('small',null,[current.period,current.orderHint,'Оригинал, стр. '+(current.original||current.page)].filter(Boolean).join(' · ')),button('↑ Нагоре',()=>move(-1),'',index===0),button('↓ Надолу',()=>move(1),'',index===rows.length-1)),
   !current.skip&&box('texts',h('label',null,'Оригинал · '+(langs[srcLang(current)]||'неразпознат език'),h('textarea',{lang:srcLang(current),disabled:!!busy,value:current.source,placeholder:'Въведи липсващия текст от оригинала',onChange:(e    )=>change(index,{source:e.target.value,lang:S.analyze(e.target.value,current.name).lang||current.lang,note:current.text?'Оригиналът е променен. Свери превода.':'',partial:!!current.text,verified:false})})),
    h('label',null,langs[srcLang(current)]?'Превод от '+langs[srcLang(current)].toLowerCase()+' език':'Превод · '+langs[to],h('textarea',{lang:to,disabled:!!busy,value:current.text,placeholder:'Генерирай превод или го въведи ръчно.',onChange:(e    )=>change(index,{text:e.target.value,verified:false,note:S.check(current.source,e.target.value)})}))),
   !current.skip&&check&&box('line',h('p',{className:'tr-tip'},current.note||'Довърши и провери текста преди потвърждение.'),
    button('Потвърди страницата',()=>change(index,{verified:true,partial:false}),'check',!current.text.trim()||!current.source.trim())),
   !complete&&!!total&&button('Към непотвърдената страница',()=>inspect(rows.findIndex((p     )=>!p.skip&&!good(p)))),
   complete&&box('line',button('Преглед',()=>open('preview'),'eye'),button('DOCX',()=>exportFile('docx'),'file'),button('PDF',()=>exportFile('pdf'),'file'),button('Печат',()=>exportFile('print'),'print'))))
}
w.NDTranslatePanel=Workspace;
})(window);
