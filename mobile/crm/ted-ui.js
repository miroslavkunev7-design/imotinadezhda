/* Universal Interactive Card & Deal Management. Compile with node:module stripTypeScriptTypes. */
              
                                                                                                                                              
                                                                                                                                               
                                                                     
                                  
 (function(W    ){
'use strict';
const R=W.React,h=R.createElement,{useState:state,useRef:ref,useEffect:effect}=R,C=W.NDCardCore;
const skill='universal-interactive-card-manager',path='/mobile/crm/',D=W.ND;
const names    ={card:'Карта',section:'Графа',group:'Група',category:'Категория',dropdown:'Падащо меню',task:'Задача',amount:'Сума',calculator:'Калкулатор',table:'Таблица',chart:'Диаграма',calendar:'Календар',timeline:'График',month:'Месец',year:'Година',counter:'Брояч',deadline:'Срок',document:'Документ',photo:'Снимка',video:'Видео',link:'Връзка',note:'Бележка',rule:'Правило',select:'Избор',button:'Действие'};
const btn=(label    ,click    ,cls='',attrs    ={})=>h('button',{type:'button',className:cls,onClick:click,...attrs},label);
const el=(cls       ,...args      )=>h('div',{className:cls},...args);
const eur=(n       ,u='€')=>Number(n||0).toLocaleString('bg-BG',{maximumFractionDigits:2})+' '+u;
const fmt=(d       )=>new Date(d).toLocaleString('bg-BG',{dateStyle:'short',timeStyle:'short'});
const control=(key       ,label       ,value    ,save    ,props    ={})=>h('input',{key:key+':'+String(value),defaultValue:value??'','aria-label':label,placeholder:label,onBlur:(e    )=>{if(e.target.value!==String(value??''))save(e.target.value)},onKeyDown:(e    )=>{if(e.key==='Enter'){e.preventDefault();e.currentTarget.blur()}},...props});
function Progress({node}    ){
 const p=C.progress(node);return p.total?el('dw-rate',h('span',{title:'Остават '+p.left},p.done+' / '+p.total+' · '+p.percent+'%'+(node.type==='card'?' · остават '+p.left:'')),h('progress',{value:p.done,max:p.total,'aria-label':'Напредък'})):null
}
function Graph({n,all}    ){
 const root=n.sourceId?C.locate(all,n.sourceId)?.n:n,amounts=C.walk(root?.children||[]).filter((x    )=>x.type==='amount');
 let values=amounts.map((a      )=>[a.label,Number(a.value)]);
 if(!values.length&&n.type==='chart'&&n.rows?.length)values=n.rows.map((r         )=>[r[0],Number(r[1])||0]);
 if(!values.length&&n.type==='chart'){const p=C.progress(all);values=[['Готови',p.done],['Остават',p.left]]}
 if(n.type==='calculator'){
  let total='Добавете суми';try{if(values.length)total=eur(C.finance(values.map((v    )=>v[1]),n.op),n.unit)}catch{total='Проверете стойностите'}
  return el('dw-sum',h('span',null,({sum:'Общо',difference:'Остават',percent:'Процент',average:'Средно',product:'Произведение'}       )[n.op||'sum']),h('strong',null,total))
 }
 const max=Math.max(1,...values.map((v    )=>Math.abs(v[1])));
 return el('dw-chart',...values.map(([k,v]    ,i       )=>el('dw-bar',h('span',null,k),h('i',{'aria-hidden':true,style:{width:Math.abs(v)*100/max+'%'}}),h('b',null,eur(v,n.unit??(amounts.length?'€':''))))))
}
function Grid({n,update,edit}    ){
 const cols=n.columns?.length?n.columns:['Позиция','Сума'],rows=n.rows||[],save=(i       ,j       ,v       )=>{const a=rows.map((r    )=>[...r]);a[i][j]=v;update({rows:a})};
 let sum='';try{if(rows.length&&rows.every((r    )=>r.at(-1)!==''))sum=eur(C.finance(rows.map((r    )=>r.at(-1))),n.unit)}catch{}
 return el('dw-grid',h('table',null,h('thead',null,h('tr',null,cols.map((k       ,j       )=>h('th',{key:j},k)))),h('tbody',null,rows.map((r         ,i       )=>h('tr',{key:i},cols.map((k       ,j       )=>h('td',{key:j},edit?control(i+'-'+j,k,r[j],(v       )=>save(i,j,v)):r[j]||'—')))))),el('dw-row',edit&&btn('+ Ред',()=>update({rows:[...rows,cols.map(()=>'')]})),sum&&h('b',null,'Общо '+sum)))
}
function Schedule({n,all,choose}    ){
 const root=n.sourceId?C.locate(all,n.sourceId)?.n:n;
 const items=C.walk(root?[root]:[]).filter((k      )=>k.due).sort((a      ,b      )=>a.due.localeCompare(b.due));
 const [month,selectMonth]=state((n.due||items[0]?.due||C.day()).slice(0,7)),[picked,pick]=state('');
 const line=(k      )=>el('dw-track',h('b',null,k.due.split('-').reverse().join('.')),btn((k.done?'✓ ':'')+k.label,()=>choose(k.id)));
 if(n.type==='timeline')return el('dw-timeline',...(items.length?items.map(line):['Добавете срок към графата или нейните задачи.']));
 const start=new Date(month+'-01T12:00Z'),count=new Date(Date.parse(C.period(month,1)+'-01T12:00Z')-86400000).getUTCDate();
 const jump=(step       )=>{selectMonth(C.period(month,step));pick('')};
 return el('dw-calendar',el('dw-row',btn('‹',()=>jump(-1),'',{'aria-label':'Предишен месец'}),h('strong',null,C.bg(month)),btn('›',()=>jump(1),'',{'aria-label':'Следващ месец'})),
   el('dw-days',...'Пн Вт Ср Чт Пт Сб Нд'.split(' ').map(s=>h('b',null,s)),...Array.from({length:(start.getUTCDay()+6)%7},()=>h('span')),
    ...Array.from({length:count},(_,i)=>{const d=month+'-'+String(i+1).padStart(2,'0'),any=items.some((k      )=>k.due===d);
    return btn(i+1,()=>pick(picked===d?'':d),any?'dw-primary':'',{'aria-label':d,'aria-pressed':picked===d,disabled:!any})})),
   ...items.filter((k      )=>picked?k.due===picked:k.due.startsWith(month)).map(line));
}
function NodeView({n,ctx,parent,level=0}    ){
 const {run,view,setOpen,choose,selected,offline,attach,openDoc,exportCard,docs}=ctx;
 const [edit,setEdit]=state(false),[adding,add]=state(''),[kind,setKind]=state('task'),[err,setErr]=state('');
 const type=n.type,id=n.id,task=type==='task',root=level===0;
 const nested=n.children?.length||['section','group','dropdown','category','card','month','year','calendar','timeline','calculator','chart'].includes(type);
 const expanded=view[id]??(level<2),op=(name       ,args    )=>run(name,{id,...args});
 const update=(patch    )=>op('update_card_component',{patch});
 const toggle=()=>{choose(id);if(nested)setOpen(id,!expanded)};
 const money=type==='amount',delta=n.due?Math.round((Date.parse(n.due)-Date.parse(C.day()))/86400000):null;
 const color=n.done?'green':delta!==null&&delta<0?'red':n.state==='working'?'blue':n.due||n.state==='waiting'?'amber':'gray';
 const files=(n.files||[]).filter((f    )=>offline||docs.some((d    )=>d.docId===f.docId));
 const fileLinks=files.map((f    )=>btn('↗ '+f.name,()=>openDoc(f.docId),'dw-file',{key:f.docId}));
 const showAdd=(k       )=>{choose(id);add(k);setKind(k);setOpen(id,true)};
 function submit(e    ){
  e.preventDefault();const f=new FormData(e.target),label=String(f.get('label')||'').trim();
  if(!label)return;const node    ={type:kind,label};
  try{
   if(kind==='amount'||kind==='counter')node.value=C.num(f.get('val')||0);
   if(kind==='table')node.columns=String(f.get('val')||'Позиция, Сума').split(',').map(s=>s.trim());
   if(kind==='select')node.options=String(f.get('val')||'Да, Не').split(',').map(s=>s.trim());
   if(kind==='link')node.url=String(f.get('val')||'');
   if(['note','rule'].includes(kind))node.value=String(f.get('val')||'');
   if(kind==='calculator')node.op=f.get('op');
   if(['calendar','deadline'].includes(kind)&&f.get('date'))node.due=f.get('date');
   if(f.get('series')){const y=f.get('series')==='year',start=String(f.get('start')||C.day().slice(0,7));node.children=C.checklist(y?start.slice(0,4):start,Number(f.get('count')||12),y).map(({id,children,...rest}    )=>rest)}
   C.make(node);setErr('');run('add_card_component',{parent:id,node});add('')
  }catch(e    ){setErr(e.message)}
 }
 const branch=!!nested;
 const first=task?h('label',{className:'dw-task'},h('input',{type:'checkbox',checked:!!n.done,'aria-label':n.label,onChange:()=>op('set_checkbox_status',{done:!n.done})}),h('span',null,n.label)):
 btn(h(R.Fragment,null,h('span',{className:'dw-icon','aria-hidden':true},root?'▤':money?'€':type==='chart'?'▥':type==='calculator'?'∑':type==='deadline'?'◷':branch?'▱':'·'),h('span',null,n.label),branch&&h(Progress,{node:n}),branch&&h('span',{'aria-hidden':true},expanded?'⌃':'⌄')),toggle,'dw-title',branch?{'aria-expanded':!!expanded}:{});
 const date=delta!==null&&el('dw-due',n.due.split('-').reverse().join('.')+(n.remind?' · '+(n.time||'10:00')+' 🔔':'')+' · '+(n.done?'Готово':delta===0?'Днес':delta<0?'Закъснение '+Math.abs(delta)+' дни':delta===1?'Утре':'След '+delta+' дни'));
 const value=!edit&&!offline&&['amount','note','rule'].includes(type)?el('dw-read',money?eur(n.value||0,n.unit):n.value||'—'):money?el('dw-money',control(id,n.label,n.value||0,(v       )=>{try{update({value:C.num(v)})}catch{ctx.notice('Проверете сумата')}},{inputMode:'decimal'}),n.unit||'€'):
 type==='counter'?el('dw-row',btn('−',()=>update({value:Number(n.value||0)-1})),h('strong',null,n.value||0),btn('+',()=>update({value:Number(n.value||0)+1}))):
 type==='select'?h('select',{'aria-label':n.label,value:n.value||'',onChange:(e    )=>update({value:e.target.value})},['',...(n.options||[])].map((o       )=>h('option',{key:o,value:o},o||'Изберете'))):
 type==='table'?h(Grid,{n,update,edit:edit||offline}):
 type==='button'?btn(n.value||'Отметни',()=>update({state:n.state==='done'?'upcoming':'done'}),n.state==='done'?'dw-primary':''):
 type==='link'&&/^https?:\/\//i.test(n.url)?h('a',{href:n.url,target:'_blank',rel:'noreferrer'},n.url):
 ['note','rule'].includes(type)?h('textarea',{key:id+n.value,defaultValue:n.value||'',rows:2,'data-nodictate':'','aria-label':n.label,placeholder:'Въведете текст…',onBlur:(e    )=>{if(e.target.value!==(n.value||''))update({value:e.target.value})}}):
 n.value!==undefined&&type!=='button'?h('p',null,n.value):null;
 const editor=edit&&el('dw-editor',
  h('label',null,'Име',control(id+'title','Име',n.label,(v       )=>{if(v.trim())update({label:v})})),
  (task||type==='document')&&h('select',{'aria-label':'Статус на документа',value:n.status||'',onChange:(e    )=>update({status:e.target.value})},h('option',{value:''},'Без статус на документ'),C.statuses.map((t       )=>h('option',{key:t,value:t},t))),
  task&&h('select',{'aria-label':'Статус',value:n.state||'upcoming',onChange:(e    )=>op('set_task_status',{state:e.target.value})},Object.entries({upcoming:'Предстои',waiting:'Очакваме',working:'В процес',done:'Завършено'}).map(([v,t])=>h('option',{key:v,value:v},t))),
  task&&h('label',null,h('input',{type:'checkbox',checked:n.counted!==false,onChange:()=>update({counted:n.counted===false})}),' Участва в процента'),
  h('label',null,'Срок',control(id+'date','Срок',n.due||'',(v       )=>v?op('set_deadline',{due:v,remind:!!n.remind,time:n.time||'10:00'}):update({due:'',remind:false}),{type:'date'})),
  n.due&&!offline&&el('dw-row',control(id+'time','Час',n.time||'10:00',(v       )=>update({time:v}),{type:'time'}),btn(n.remind?'Спри напомнянето':'Добави напомняне',()=>n.remind?update({remind:false}):op('create_reminder',{due:n.due,time:n.time||'10:00'}))),
  !offline&&btn('Прикачи документ',()=>attach(id)),
  !root&&!offline&&el('dw-row',btn('Най-горе',()=>op('move_card_component',{parent:parent.id,index:0})),btn('Най-долу',()=>op('move_card_component',{parent:parent.id,index:parent.children.length}))),
  root&&!offline&&btn('Запази като шаблон',()=>op('save_card_template',{})),
  !offline&&btn('Премахни',()=>op('remove_card_component',{}),'dw-danger'),btn('Готово',()=>setEdit(false),'dw-primary')
 );
 return h('section',{className:'dw-unit dw-'+color+(root?' dw-card':'')+(selected===id?' dw-focus':'')+(n.done?' dw-checked':''),'data-node':id},
  el('dw-head',first,money&&value,btn(root&&!edit?'✎ Редактирай':'⋯',()=>{setEdit(!edit);choose(id)},'dw-more',{'aria-label':(root?'Редактирай карта':'Редактирай')+' · '+n.label,'aria-expanded':edit})),
  date,editor,
  (!nested||expanded)&&h(R.Fragment,null,!money&&value,n.status&&el('dw-tag',n.status),fileLinks,
   ['photo','document','video'].includes(type)&&!offline&&btn('Прикачи към графата',()=>attach(id)),
   n.children.map((child      )=>h(NodeView,{key:child.id,n:child,ctx,parent:n,level:level+1})),
   ['calendar','timeline'].includes(type)&&h(Schedule,{n,all:ctx.cards,choose}),
   ['calculator','chart'].includes(type)&&h(Graph,{n,all:ctx.cards}),
   branch&&!offline&&el('dw-row dw-foot',btn(root?'+ Добави графа':'+ Добави подграфа',()=>showAdd('section')),btn(type==='calculator'?'+ Сума':'+ Елемент',()=>showAdd(type==='calculator'?'amount':'task')),root&&btn('Експортирай карта',()=>exportCard(id,false)),root&&btn('В Drive',()=>exportCard(id,true))),
   adding&&h('form',{className:'dw-editor',onSubmit:submit},h('select',{value:kind,'aria-label':'Компонент',onChange:(e    )=>setKind(e.target.value)},Object.entries(names).map(([v,t])=>h('option',{key:v,value:v},t))),
    h('input',{name:'label',required:true,placeholder:'Наименование',maxLength:200,autoFocus:true}),
    ['amount','counter','table','select','link','note','rule'].includes(kind)&&h('input',{name:'val',placeholder:kind==='table'?'Колони със запетая':kind==='select'?'Опции със запетая':kind==='link'?'https://…':'Стойност'}),
    ['deadline','calendar'].includes(kind)&&h('input',{type:'date',name:'date'}),
    kind==='calculator'&&h('select',{name:'op'},['sum','difference','product','average','percent'].map((v,i)=>h('option',{key:v,value:v},['Сбор','Разлика','Произведение','Средно','Процент от сума'][i]))),
    kind==='section'&&el('dw-row',h('select',{name:'series','aria-label':'Период'},h('option',{value:''},'Без периоди'),h('option',{value:'month'},'Месеци'),h('option',{value:'year'},'Години')),h('input',{name:'start',type:'month',defaultValue:C.day().slice(0,7)}),h('input',{name:'count',type:'number',min:1,max:240,defaultValue:12})),
    err&&el('dw-error',err),el('dw-row',btn('Отказ',()=>add('')),h('button',{className:'dw-primary',type:'submit'},'Добави')))))
}

let driveToken='',driveExpires=0,scriptLoad    ;
async function authorize(client       ){
 if(driveToken&&Date.now()<driveExpires)return;
 if(!client||!/^[a-zA-Z0-9._-]+\.apps\.googleusercontent\.com$/.test(client))throw Error('Нужен е Google OAuth Client ID за този сайт. Няма достъп до Drive.');
 if(!W.google?.accounts?.oauth2){
  if(!scriptLoad)scriptLoad=new Promise      ((yes,no)=>{const s=document.createElement('script');s.src='https://accounts.google.com/gsi/client';s.onload=()=>yes();s.onerror=()=>{scriptLoad=null;no(Error('Google не се зареди.'))};document.head.appendChild(s)});
  await scriptLoad
 }
 await new Promise      ((yes,no)=>{
  const t=W.google.accounts.oauth2.initTokenClient({client_id:client,scope:'https://www.googleapis.com/auth/drive.readonly https://www.googleapis.com/auth/drive.file',include_granted_scopes:false,error_callback:()=>no(Error('Входът в Drive беше прекъснат.')),callback:(r    )=>{if(!r.access_token)return no(Error('Drive не даде разрешение.'));driveToken=r.access_token;driveExpires=Date.now()+(r.expires_in-60)*1000;yes()}});
  t.requestAccessToken({prompt:''})
 })
}
async function google(route       ,init    ={},upload=false){
 const r=await fetch('https://www.googleapis.com/'+(upload?'upload/':'')+'drive/v3/files'+route,{...init,headers:{Authorization:'Bearer '+driveToken,...init.headers}});
 if(r.status===401){driveToken='';throw Error('Влезте отново в Google Drive.')}
 if(!r.ok)throw Error('Google Drive · '+r.status+'. Проверете правата и избраната папка.');
 return r
}
const folder='application/vnd.google-apps.folder';
async function toFiles(items      ){
 const result=[];
 for(const item of items){
  const formats    ={'application/vnd.google-apps.document':['application/pdf','.pdf'],'application/vnd.google-apps.spreadsheet':['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','.xlsx'],'application/vnd.google-apps.presentation':['application/pdf','.pdf']};
  const exportAs=formats[item.mimeType];if(Number(item.size)>52428800)throw Error('Файлът е над 50 MB.');
  const r=await google('/'+encodeURIComponent(item.id)+(exportAs?'/export?mimeType='+encodeURIComponent(exportAs[0]):'?alt=media&supportsAllDrives=true'));
  const b=await r.blob();result.push({file:new File([b],item.name+(exportAs?.[1]||''),{type:b.type||item.mimeType}),driveId:item.id})
 }
 return result
}
function Drive({mode,client,done,close}    ){
 const [trail,nav]=state([{id:'root',name:'Моят диск'}]),[list,set]=state([]),[picks,select]=state([]),[query,search]=state(''),[token,next]=state(''),[problem,err]=state(''),[busy,wait]=state(false);
 const cur=trail.at(-1),seq=ref(0);
 async function load(page=''){
  const gen=++seq.current;wait(true);err('');
  try{
   await authorize(client);
   let q='trashed=false and '+(query.trim()?"name contains '"+query.trim().replace(/\\/g,'\\\\').replace(/'/g,"\\'")+"'":"'"+cur.id+"' in parents");
   if(mode==='save')q+=" and mimeType='"+folder+"'";
   if(mode==='image'||mode==='video')q+=" and (mimeType='"+folder+"' or mimeType contains '"+mode+"/')";
   const r=await google('?'+new URLSearchParams({q,fields:'nextPageToken,files(id,name,mimeType,size)',orderBy:'folder,name',pageSize:'80',...(page?{pageToken:page}:{})}));const data=await r.json();if(gen!==seq.current)return;
   set(page?list.concat(data.files):data.files);next(data.nextPageToken||'')
  }catch(e    ){err(e.message)}finally{if(gen===seq.current)wait(false)}
 }
 effect(()=>{search('');set([])},[cur.id]);
 effect(()=>{if(client&&driveToken&&mode!=='update')load()},[cur.id]);
 function browse(path    ){nav(path);search('')}
 async function finish(){
  if(busy)return;
  wait(true);err('');
  try{
   if(mode==='update'||mode==='save')await authorize(client);
   await done(mode==='update'?null:mode==='save'?cur:await toFiles(picks));close()
  }catch(e    ){err(e.message)}finally{wait(false)}
 }
 if(mode==='update')return el('dw-drive',el('dw-row',h('strong',null,'Google Drive'),btn('Затвори',close,'',{disabled:busy})),
  h('p',null,'Да обновя свързаното HTML копие в същата папка?'),problem&&el('dw-error',problem),
  busy&&h('progress',{'aria-label':'Обновяване'}),btn('Обнови копието',finish,'dw-primary',{disabled:busy}));
 return el('dw-drive',el('dw-row',h('strong',null,'Google Drive'),btn('Затвори',close,'',{disabled:busy})),
  !client?el('dw-error','Не е настроен Google OAuth Client ID.'):h(R.Fragment,null,el('dw-row',trail.map((v    ,i       )=>btn(v.name,()=>browse(trail.slice(0,i+1)),'',{key:v.id}))),
   el('dw-row',h('input',{placeholder:'Търсене в Drive',value:query,onChange:(e    )=>search(e.target.value)}),btn(!driveToken?'Вход в Google':query?'Търси':'Покажи',()=>load())),
   busy&&h('progress',{'aria-label':'Зареждане'}),el('dw-files',list.map((v    )=>v.mimeType===folder?btn('▸ '+v.name,()=>browse([...trail,v]),'',{key:v.id}):h('label',{key:v.id},h('input',{type:'checkbox',checked:picks.some((x    )=>x.id===v.id),onChange:(e    )=>select(e.target.checked?[...picks,v]:picks.filter((x    )=>x.id!==v.id))}),v.name))),
   token&&btn('Още',()=>load(token)),problem&&el('dw-error',problem),btn(mode==='save'?'Запиши в тази папка':'Прикачи ('+picks.length+')',finish,'dw-primary',{disabled:busy||!driveToken||mode!=='save'&&!picks.length})))
}
async function driveSave(blob     ,id       ,label       ,target    ,folderId       ){
 const key=/^[a-zA-Z0-9_-]{1,120}$/;
 if(!key.test(id)||!key.test(folderId))throw Error('Невалидна карта или папка.');
 let fileId=target?.driveId||'';
 const name=label.replace(/[\\/:*?"<>|]/g,' ')+' – '+id.slice(0,7)+'.html';
 const meta    ={name,mimeType:'text/html',appProperties:{tedCard:id}};
 if(!fileId){
  // If Drive accepted the upload but the CRM acknowledgment was lost, find that
  // same app-owned copy in the chosen folder before creating anything else.
  const q="trashed=false and '"+folderId+"' in parents and appProperties has { key='tedCard' and value='"+id+"' }";
  const listing=await (await google('?'+new URLSearchParams({q,fields:'nextPageToken,incompleteSearch,files(id)',supportsAllDrives:'true',includeItemsFromAllDrives:'true',pageSize:'2'}))).json();
  if(!Array.isArray(listing.files)||listing.incompleteSearch||listing.nextPageToken||listing.files.length>1)throw Error('Не може да се определи еднозначно копие на картата в тази папка.');
  fileId=listing.files[0]?.id||''
 }
 if(fileId){
  if(!key.test(fileId))throw Error('Невалиден файл от Google Drive.');
  const old=await (await google('/'+encodeURIComponent(fileId)+'?fields=id,mimeType,appProperties,trashed&supportsAllDrives=true')).json();
  if(old.id!==fileId||old.trashed||old.mimeType!=='text/html'||old.appProperties?.tedCard!==id)throw Error('Избраното копие не съвпада с картата.')
 }else meta.parents=[folderId];
 const boundary='ted_'+C.uid().replace(/-/g,''),mime='multipart/related; boundary='+boundary;
 const body=new Blob(['--'+boundary+'\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n',JSON.stringify(meta),
  '\r\n--'+boundary+'\r\nContent-Type: text/html; charset=UTF-8\r\n\r\n',blob,'\r\n--'+boundary+'--\r\n'],{type:mime});
 const r=await google((fileId?'/'+encodeURIComponent(fileId):'')+'?uploadType=multipart&fields=id&supportsAllDrives=true',{method:fileId?'PATCH':'POST',headers:{'Content-Type':mime},body},true);
 const saved=await r.json();
 if(typeof saved.id!=='string'||!key.test(saved.id)||fileId&&saved.id!==fileId)throw Error('Няма потвърждение от Google Drive.');
 return saved.id
}
function safeJson(v    ){return JSON.stringify(v).replace(/</g,'\\u003c').replace(/>/g,'\\u003e').replace(/&/g,'\\u0026')}
async function exportHtml(node      ,client   ,deal   ){
 const parts=await Promise.all(['ted-react.js','ted-core.js','ted-ui.js','ted-ui.css'].map(async url=>{const r=await fetch(path+url+'?v='+revision);if(!r.ok)throw Error('Липсва ресурс за експорт');return r.text()}));
 const cap='<'+ '/script>',tag=(s       )=>'<script>'+s.replace(/<\/script/gi,'<\\/script')+cap;
 const html='<!doctype html><html lang="bg"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Имоти Надежда · Карта</title><style>'+parts[3]+'</style><body><main class="dw dw-offline" id="dw-print"></main>'+tag('window.NDStandalone='+safeJson({client,deal,card:node,at:new Date().toISOString()})+';')+parts.slice(0,3).map(tag).join('')+'</body></html>';
 return new Blob([html],{type:'text/html;charset=utf-8'})
}
function download(blob     ,label       ){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=label+'.html';a.click();setTimeout(()=>URL.revokeObjectURL(url),20000)}
function Offline({data}    ){
 const key='dw-copy-'+data.card.id+'-'+data.at;
 const [cards,put]=state(()=>{try{const a=JSON.parse(localStorage.getItem(key)||'null');if(a&&C.check(a))return a}catch{}return [data.card]});
 const [view,set]=state({}),[warning,warn]=state('');
 const run=(tool       ,args    )=>{try{const st={cards:structuredClone(cards)};C.changes(st,tool,args);put(st.cards);localStorage.setItem(key,JSON.stringify(st.cards))}catch(e    ){warn(e.message)}};
 const ctx={run,cards,view,offline:true,docs:[],setOpen:(id       ,v        )=>set({...view,[id]:v}),choose:()=>{},notice:warn,openDoc:(doc       )=>W.open('https://imotinadezhda.bg/mobile/crm/crm-klienti.html?dwdoc='+encodeURIComponent(doc)+'#'+encodeURIComponent(data.client),'_blank','noopener')};
 return h(R.Fragment,null,h('b',null,'ИМОТИ НАДЕЖДА　·　'+fmt(data.at)),h('p',null,'Самостоятелно копие. Отметките се пазят в този браузър. За документите е нужен служебен вход.'),warning&&el('dw-error',warning),h(NodeView,{n:cards[0],ctx}),btn('Печат',()=>W.print()))
}
async function frames(file     ){
 const result         =[],video=file.type.startsWith('video/')||/\.(mp4|mov|webm|m4v)$/i.test(file.name);
 if(!video&&!/\.(?:hei[cf]|gif|avif)$/i.test(file.name)&&!(file.type.startsWith('image/')&&file.size>12e6))return result;
 const url=URL.createObjectURL(file),media    =document.createElement(video?'video':'img');media.muted=true;media.playsInline=true;
 const wait=(event       )=>new Promise      ((yes,no)=>{const timeout=setTimeout(()=>no(Error()),8000);media['on'+event]=()=>{clearTimeout(timeout);yes()};media.onerror=()=>{clearTimeout(timeout);no(Error())}});
 try{
  const loaded=wait(video?'loadeddata':'load');media.src=url;await loaded;
  for(const time of video?[.08,.34,.65,.92]:[0]){
   if(video){const seek=wait('seeked');media.currentTime=media.duration*time;await seek}
   const canvas=document.createElement('canvas'),w=media.videoWidth||media.naturalWidth,h=media.videoHeight||media.naturalHeight,r=Math.min(1,(video?830:1750)/Math.max(w,h));canvas.width=w*r;canvas.height=h*r;canvas.getContext('2d') .drawImage(media,0,0,canvas.width,canvas.height);result.push(canvas.toDataURL('image/jpeg',.78).split(',')[1])
  }
 }catch{}finally{URL.revokeObjectURL(url)}
 return result
}

const revision='20261214dw4';
async function request(client       ,deal       ,version       ,tool       ,args    ={})                   {
 const token=await D.token();if(!token)throw Error('Влезте отново в CRM.');
 const r=await fetch('/api/assistant',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},cache:'no-store',body:JSON.stringify({skill,client,deal,version,tool,args}),signal:AbortSignal.timeout(113000)});
 const data=await r.json().catch(()=>({}));if(!r.ok||!data.ok)throw Object.assign(Error(data.error||'Временна грешка в CRM. Опитайте отново.'),{status:!r.ok?r.status:data.error?0:503});return data
}
// Keep only the transient upload receipt in memory. Never persist files or tokens in browser storage.
const receipts=new WeakMap            ();
function transient(e    ){
 if(e?.message==='STALE')return true;
 const code=Number(e?.statusCode||e?.status||e?.originalError?.status);
 return code?code===408||code===425||code===429||code>=500:
  ['TimeoutError','AbortError','TypeError','StorageUnknownError'].includes(e?.name)||/network|timed? out|failed to fetch|connection lost/i.test(e?.message||'')
}
async function storagePut(bucket    ,t    ,f     ){
 // The original path survives a lost ACK. A second PUT never overwrites an object.
 const attempted=t.attempted;t.attempted=true;
 let timer    ;
 try{
  const result    =await Promise.race([
   bucket.upload(t.path,f,{upsert:false,contentType:f.type||'application/octet-stream'}),
   new Promise((_,no)=>{timer=setTimeout(()=>no(Object.assign(Error('Времето за качване изтече.'),{name:'TimeoutError'})),120000)})
  ]);
  if(result?.error)throw result.error;
  if(!result?.data)throw Object.assign(Error('Липсва потвърждение от хранилището.'),{status:503})
 }catch(e    ){
  const conflict=Number(e?.statusCode||e?.status)===409||/already exists|duplicate/i.test(e?.message||'');
  if(!conflict||!attempted){if(!transient(e))t.attempted=false;throw e}
  // A retried INSERT may hit its first successful upload. The server verifies the
  // original bytes against SHA-256 before classification or commit.
 }finally{clearTimeout(timer)}
 t.uploaded=true
}
async function transfer(item    ,ctx    ){
 const f=item.file,deal=ctx.current().deal,client=ctx.current().client,user=D.user.id;
 const bucket=D.sb().storage.from('nd-files');
 function active(){if(!ctx.active()||ctx.current().deal!==deal||ctx.current().client!==client||D.user?.id!==user)throw Error('Качването е прекратено поради промяна на сделката или профила.')}
 let t=receipts.get(item);
 if(!t){
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await f.arrayBuffer()))).map(i=>i.toString(16).padStart(2,'0')).join('');
  active();
  t={deal,client,user,hash,path:'workspaces/'+user+'/'+deal+'/'+C.uid()+'.'+f.name.split('.').pop().toLowerCase()};
  receipts.set(item,t)
 }
 if(t.deal!==deal||t.client!==client||t.user!==user)throw Error('Изберете файла отново за тази сделка.');
 const status=(s       )=>ctx.wait(s+' · '+f.name);
 const existing=()=>ctx.current().docs.find((d    )=>d.sha256===t.hash);
 async function cleanup(){
  if(!t.uploaded||ctx.current().docs.some((d    )=>d.path===t.path))return;
  active();
  try{const r=await bucket.remove([t.path]);if(r.error)throw r.error;t.uploaded=false}
  catch{throw Error('Остана временен файл. Повторете почистването.')}
 }
 for(let attempt=0;attempt<3;attempt++){
  active();
  try{
   if(W.navigator?.onLine===false)throw Object.assign(Error('Няма връзка.'),{status:503});
   if(t.rejected){await cleanup();ctx.notice(t.rejected);return true}
   if(t.attempted||attempt){
    status('Сверяване на записа');
    await ctx.refresh(deal);active()
   }
   let doc=existing();
   if(!doc){
    if(!t.uploaded){
     status('Качване');await storagePut(bucket,t,f);active()
    }
    status('Маршал разчита');
    const file={path:t.path,sha256:t.hash,original:f.name,mime:f.type,driveId:item.driveId||'',frames:await frames(f)};
    active();
    const res=await ctx.send(item.driveId?'import_google_drive_file':'analyze_uploaded_file',{file});
    active();
    if(res.result?.rejected){
     t.rejected=res.result.notice||'Документът не отговаря на избрания клиент.';
     await cleanup();ctx.notice(t.rejected);return true
    }
    doc=existing();
    if(!doc||doc.docId!==res.result?.docId)throw Object.assign(Error('Непотвърден запис.'),{status:503})
   }
   if(doc.path!==t.path){
    await cleanup();ctx.notice('Вече е прикачен • '+f.name);return true
   }
   const id=ctx.target;
   if(id&&!doc.taskIds?.length&&!doc.choices?.length){
    const node=C.locate(ctx.current().state.cards,id)?.n;
    if(!node){ctx.notice('Документът е записан. Графата вече липсва.');return true}
    if(!node.files?.some((q    )=>q.docId===doc.docId)){
     status('Свързване с графата');
     await ctx.send('attach_document_to_task',{docId:doc.docId,id});active();
     if(!C.locate(ctx.current().state.cards,id)?.n.files?.some((q    )=>q.docId===doc.docId))throw Error('Документът е записан. Проверете връзката с графата.')
    }
   }
   return true
  }catch(e    ){
   active();
   if(!transient(e)){
    if(!t.uploaded)throw Error('Хранилището не прие файла. Проверете правата и формата.');
    throw e
   }
   if(attempt===2||W.navigator?.onLine===false)throw Error('Няма потвърждение за „'+f.name+'“. Файлът остава в опашката. След възстановяване на връзката натиснете „Повтори“.');
   status('Повторен опит '+(attempt+1)+' от 2');
   await new Promise      (yes=>setTimeout(yes,attempt?2600:850))
  }
 }
}
function App({client,form}    ){
 const [failed,retry]=state(''),[x,set]=state(null),latest=ref(null),[busy,wait]=state('Зареждане…'),[warn,notice]=state(''),[menu,toggle]=state(false),[queue,files]=state([]),[drive,picker]=state(null),[view,expand]=state({}),[focus,choose]=state(''),[panel,show]=state(''),[draft,typed]=state(''),[target,link]=state(''),[adding,add]=state(false),[progress,tell]=state(0);
 const box=ref(null),feed=ref(null),selectors=ref({}),chain=ref(Promise.resolve()),active=ref(true),remote=ref(false),work=ref(0),dirty=ref(null),pending=ref(false);
 function apply(data          ,full=false){
  if(!active.current)return;const old=latest.current;if(!full&&old&&(old.deal!==data.deal||old.version>data.version))return;
  latest.current=data;set(data);if(full||!dirty.current)expand(data.state.expanded||{});
  if(full){choose('');show('');link('');typed('');files([]);retry('');toggle(false);picker(null);if(box.current)box.current.value=''}
 }
 async function refresh(id       ,full=false){
  const res=await request(client.id,id,0,'open_deal');if(active.current&&(!work.current||full))apply(res,full)
 }
 function read(id=''){
  if(work.current)return;
  wait('Зареждане…');notice('');refresh(id,true).catch(e=>notice(e.message)).finally(()=>wait(''))
 }
 effect(()=>{active.current=true;read();return ()=>{active.current=false;clearTimeout(dirty.current)}},[]);
 effect(()=>{if(!x)return;
  const id=x.deal,sb=D.sb();
  const reload=()=>{if(!active.current||latest.current?.deal!==id)return;if(work.current){remote.current=true;return}refresh(id).catch(()=>notice('Без връзка. Опитайте повторно.'))};
  const chan=sb.channel('dw-'+id+'-'+C.uid()).on('postgres_changes',{event:'*',schema:'public',table:'nd_deal_spaces',filter:'deal_id=eq.'+id},(v    )=>{if(v.new.version>latest.current?.version)reload()}).on('postgres_changes',{event:'*',schema:'public',table:'nd_deals',filter:'client_id=eq.'+client.id},reload).subscribe();
  const onvis=()=>{if(document.visibilityState==='visible')reload()};
  // The head revision also catches changes during an offline period or a missed socket event.
  let checking=false;
  const audit=setInterval(async()=>{
   if(checking||document.visibilityState!=='visible'||!active.current||work.current||W.navigator?.onLine===false)return;
   checking=true;
   try{
    const answer=await sb.from('nd_deal_spaces').select('version').eq('deal_id',id).eq('client_id',client.id).maybeSingle();
    if(!answer.error&&answer.data&&answer.data.version>latest.current?.version)reload()
   }catch{}finally{checking=false}
  },30000);
  W.addEventListener('online',reload);document.addEventListener('visibilitychange',onvis);
  return ()=>{clearInterval(audit);sb.removeChannel(chan);W.removeEventListener('online',reload);document.removeEventListener('visibilitychange',onvis)}
 },[x?.deal]);
 effect(()=>{const field=box.current;if(!field)return;W.NDDictate?.attach(field);return ()=>W.NDDictate?.cancel?.(field)},[x?.deal]);
 function voicePending(){if(!W.NDDictate?.pending?.(box.current))return false;notice('Спрете диктовката и изчакайте текста.');return true}
 const jump=()=>requestAnimationFrame(()=>{if(feed.current)feed.current.scrollTop=feed.current.scrollHeight});
 effect(()=>{if(!x)return;const last=x.state.messages.at(-1);
  if(last?.role==='assistant'&&last.ids?.length){const node=feed.current?.querySelector('[data-node="'+last.ids[0]+'"]');if(node){const host=feed.current;host.scrollTop+=(node.getBoundingClientRect().top-host.getBoundingClientRect().top)/(host.getBoundingClientRect().width/host.offsetWidth)-10;return}}
  if(!last||last.role!=='event')jump()
 },[x?.deal,x?.state.messages.length]);
 function transact(fn    ,label='Запазване…'){
  const id=latest.current?.deal;work.current++;wait(label);
  const p=chain.current.then(async()=>{
   if(!active.current||id!==latest.current?.deal)return;
   try{return await fn()}catch(e    ){
    if(e.message==='STALE'){await refreshNow(id);notice('Има по-нов запис. Заредих го. Повторете последната промяна.')}
    else notice(e.name==='TimeoutError'?'Връзката прекъсна. Проверете историята преди повторение.':e.message||'Записът не е потвърден.');
    return null
   }
  }).finally(()=>{work.current--;if(!work.current){wait('');if(remote.current){remote.current=false;refresh(latest.current.deal).catch(()=>{})}}});
  chain.current=p.catch(()=>{});return p
 }
 async function refreshNow(id       ){const data=await request(client.id,id,0,'open_deal');apply(data)}
 async function send(tool       ,args    ={}){
  const old=latest.current;
  const data=await request(client.id,old.deal,old.version,tool,args);
  apply(data,tool==='create_deal');return data
 }
 const run        =(tool,args={})=>transact(()=>send(tool,args));
 function setOpen(id       ,on        ){
  const v={...view,[id]:on};expand(v);clearTimeout(dirty.current);
  dirty.current=setTimeout(()=>{dirty.current=null;run('save_view',{expanded:v})},450)
 }
 function switchDeal(id       ,create=false){
  if(busy||!create&&x.deal===id||voicePending())return;
  if(drive)return notice('Затворете избора от Drive преди смяна на сделката.');
  if((queue.length||box.current?.value)&&!confirm('Да затворя незаписаното съобщение и прикачените файлове?'))return;
  clearTimeout(dirty.current);dirty.current=null;
  if(create)run('create_deal',{request:C.uid()});else read(id)
 }
 function stage(items      ){
  if(!active.current||latest.current?.deal!==x.deal)return;
  const keep=items.filter(o=>o.file?.size>0&&o.file.size<=52428800&&/\.(pdf|docx?|xlsx?|pptx?|csv|rtf|txt|md|tsv|json|jpe?g|png|gif|webp|heic|heif|avif|mp4|m4v|mov|webm|zip)$/i.test(o.file.name));
  if(keep.length<items.length)notice('Пропуснат е празен файл, неподдържан формат или файл над 50 MB.');
  files((prev      )=>[...prev,...keep.map(o=>({...o,key:C.uid()}))]);toggle(false)
 }
 async function upload(item    ){
  return transfer(item,{active:()=>active.current,current:()=>latest.current,refresh:refreshNow,send,target,wait,notice})
 }
 async function submit(repeat=false){
  if(voicePending())return;
  const text=repeat===true?'':(box.current?.value||'').trim();
  if(pending.current||(!text&&!queue.length)||busy)return;pending.current=true;notice('');toggle(false);
  try{
   if(text){const sent=await transact(()=>send('chat',{text,...(focus?{focus}:{})}),'Маршал обработва командата…');if(!sent)return;if(box.current?.value.trim()===text){box.current.value='';typed('')}
    const operation=sent.result?.transfer;
    if(operation&&active.current&&sent.deal===latest.current?.deal){
      if(operation.mode==='export'||operation.mode==='save')await exportCard(operation.id,operation.mode==='save');
      else if(['file','image','video'].includes(operation.mode))picker({mode:operation.mode,done:stage})
    }
   }
   let i=0;
   for(const item of queue){
    if(!active.current)break;
    const complete=await transact(()=>upload(item),'Подготовка на файл…');if(!complete){retry(item.key);break}retry('');
    files((old      )=>old.filter(o=>o.key!==item.key));tell(++i/queue.length)
   }
  }finally{tell(0);pending.current=false}
 }
 function attach(id       ){link(id);toggle(true)}
 async function openDoc(id       ){
  const d=x.docs.find((d    )=>d.docId===id);if(!d)return notice('Документът вече не е наличен.');
  try{const r=await D.sb().storage.from('nd-files').createSignedUrl(d.path,120);if(!r.data?.signedUrl)throw Error();const a=document.createElement('a');a.target='_blank';a.rel='noopener noreferrer';a.href=r.data.signedUrl;a.click()}catch{notice('Файлът не е достъпен.')}
 }
 async function exportCard(id       ,driveSaveMode=false){
  if(driveSaveMode&&!x.driveClient)return notice('Google Drive още не е свързан с CRM. Можете да изтеглите HTML копие.');
  const data=await run(driveSaveMode?'save_card_to_google_drive':'export_card',{id});if(!data)return;
  try{
   const {node,target}=data.result,blob=await exportHtml(node,x.client,x.deal);
   if(!active.current||latest.current?.deal!==x.deal)return;
   if(!driveSaveMode){download(blob,node.label);return}
   picker({mode:target?.driveId?'update':'save',done:async(folder    )=>{
     if(!active.current||latest.current?.deal!==x.deal)throw Error('Сделката е променена. Изберете картата отново.');
     const driveId=await driveSave(blob,id,node.label,target,target?.folderId||folder?.id);
     if(!active.current||latest.current?.deal!==x.deal)throw Error('Не е потвърдена връзката с тази сделка.');
     const saved=await run('set_drive_target',{id,driveId,folderId:target?.folderId||folder.id});
     if(!saved)throw Error('Файлът е качен, но CRM не потвърди връзката с него.');
     notice('HTML копието е записано в Google Drive.')
   },target})
  }catch(e    ){notice(e.message)}
 }
 if(!x)return el('dw-load',busy||warn, !busy&&btn('Повтори',()=>read()),btn('Формуляр',form));
 const s=x.state,deal=x.deals.find((d    )=>d.id===x.deal),ctx={run,view,setOpen,choose,selected:focus,attach,openDoc,exportCard,docs:x.docs,cards:s.cards,notice};
 const title=deal?.title||'Нова сделка',docTarget=target&&C.locate(s.cards,target)?.n;
 function create(e    ){e.preventDefault();const label=String(new FormData(e.target).get('name')||'').trim();if(!label)return;run('create_interactive_card',{node:{label}}).then(r=>{if(r){add(false);choose(r.result.id);jump()}})}
 function renderDoc(d    ){
  const linked=C.walk(s.cards).filter((n    )=>n.files?.some((q    )=>q.docId===d.docId));
  return el('dw-doc',btn('↗ '+d.name,()=>openDoc(d.docId),'dw-file'),h('small',null,[d.status,d.origin,d.periods?.join(', ')].filter(Boolean).join(' · ')),
    linked.length?h('small',null,linked.map((n    )=>n.label).join(' · ')):null,
    h('select',{'aria-label':'Свържи с графа',defaultValue:'',onChange:(e    )=>{const id=e.target.value;if(id)run('attach_document_to_task',{docId:d.docId,id});e.target.value=''}},h('option',{value:''},'Свържи без отметка…'),s.cards.flatMap((c      )=>C.walk([c]).map((n      )=>h('option',{key:n.id,value:n.id},c.label+' › '+n.label)))))
 }
 const linked=new Set(),feedItems      =[];
 for(const m of s.messages){
  const roots=s.cards.filter((n      )=>m.ids?.includes(n.id)&&!linked.has(n.id));
  const d=m.docId&&x.docs.find((v    )=>v.docId===m.docId);
  if(m.role!=='event')feedItems.push(h('div',{key:m.id,className:'dw-msg dw-'+m.role},h('small',null,(m.role==='user'?'Вие':'Маршал')+' · '+fmt(m.at)),h('div',null,m.text),m.role==='assistant'&&d&&renderDoc(d)));
  for(const n of roots){linked.add(n.id);feedItems.push(h(NodeView,{n,ctx,key:n.id}))}
 }
 for(const n of s.cards)if(!linked.has(n.id))feedItems.push(h(NodeView,{n,ctx,key:n.id}));
 const short=(name       )=>()=>show(panel===name?'':name);
 return h(R.Fragment,null,
  el('dw-top',el('dw-row',h('strong',null,'Сделка с Маршал'),h('small',null,'№ '+(x.deals.findIndex((v    )=>v.id===x.deal)+1)+' от '+x.deals.length),btn('Формуляр',()=>{if(!voicePending())form()},'dw-small')),
   el('dw-row',h('select',{'aria-label':'Сделка',disabled:!!busy,value:x.deal,onChange:(e    )=>switchDeal(e.target.value)},x.deals.map((v    ,i       )=>h('option',{key:v.id,value:v.id},(i+1)+'. '+(v.title||'Нова сделка')+' · '+v.stage))),btn('+ Сделка',()=>switchDeal('',true),'dw-primary',{disabled:!!busy})),
   el('dw-row dw-strip',btn('+ Нова карта',()=>add(!adding),'dw-primary'),btn('Карти · '+s.cards.length,short('cards')),btn('Файлове · '+x.docs.length,short('docs')),btn('История',short('history')),btn('↶',()=>run('undo_card_change'),'dw-more',{disabled:!s.undo||!!busy,title:'Отмени последната промяна','aria-label':'Отмени последната промяна'}),btn('↷',()=>run('redo_card_change'),'dw-more',{disabled:!s.redo||!!busy,title:'Върни','aria-label':'Върни'}))),
  adding&&h('form',{onSubmit:create,className:'dw-row dw-add'},h('input',{placeholder:'Име на картата',name:'name',autoFocus:true,required:true,maxLength:220}),h('button',{type:'submit'},'Създай'),btn('Отказ',()=>add(false))),
  panel&&el('dw-panel',el('dw-row',h('b',null,panel==='history'?'История на промените':panel==='cards'?'Карти и шаблони':'Документи'),btn('Затвори',short(panel))),
   panel==='history'?[...s.history].reverse().map((a    )=>el('dw-log',fmt(a.at)+' · '+a.action)):
   panel==='cards'?[...s.cards.map((n      )=>btn(n.label,()=>{show('');choose(n.id);requestAnimationFrame(()=>feed.current?.querySelector('[data-node="'+n.id+'"]')?.scrollIntoView({block:'nearest'}))})),...s.templates.map((t    )=>btn('+ От шаблон • '+t.label,()=>run('duplicate_card_structure',{id:t.id})))]:x.docs.map(renderDoc)),
  el('dw-meta',h('a',{href:'crm-sdelki.html#id='+encodeURIComponent(x.deal),target:'_blank',rel:'noopener'},title+' ↗'),deal?.amount!=null&&h('b',null,eur(deal.amount)),h(Progress,{node:s.cards})),
  h('div',{ref:feed,className:'dw-feed',role:'region','aria-label':'Разговор за сделката'},
   !feedItems.length&&el('dw-welcome',h('strong',null,'Какво да подготвим?'),h('p',null,'Напишете, диктувайте или изпратете документ. Маршал работи само по избраната сделка.'),btn('План с документи и разходи',()=>{box.current.value='Създай карта с информация за имота, документи, банкови извлечения за 24 месеца и разходи.';typed(box.current.value);box.current.focus()})),
   feedItems),
  s.pending&&el('dw-confirm',h('strong',null,'Потвърждение'),s.pending.ops.map((o       )=>el('dw-log',o.name+' · '+(C.locate(s.cards,o.args.id)?.n.label||title)+' · '+JSON.stringify(o.args.patch||o.args))),btn('Отказ',()=>run('confirm_change',{nonce:s.pending.nonce,accept:false})),btn('Потвърди',()=>run('confirm_change',{nonce:s.pending.nonce,accept:true}),'dw-primary')),
  el('dw-compose',
   warn&&el('dw-error',h('span',{role:'status'},warn),btn('×',()=>notice(''),'dw-more',{'aria-label':'Прибери'})),
   (busy||progress>0)&&el('dw-state',h('progress',{...progress?{value:progress,max:1}:{}}),h('span',{role:'status'},busy)),
   drive&&h(Drive,{...drive,client:x.driveClient,close:()=>picker(null)}),
   menu&&el('dw-menu',...['От устройството','От Google Drive'].map((source       ,i       )=>el('dw-source',h('strong',null,i&&!x.driveClient?'Google Drive · не е свързан':source),...['Файлове','Снимки','Видео'].map((label       ,j       )=>btn(label,()=>{if(i){picker({mode:['file','image','video'][j],done:stage});toggle(false)}else selectors.current[j].click()},'',{disabled:!!i&&!x.driveClient,'aria-label':'Прикачи '+label.toLowerCase()+' '+source.toLowerCase()}))))),
   ['','image/*,.heic,.heif','video/*,.mov,.mp4'].map((accept,i)=>h('input',{key:i,type:'file',multiple:true,accept,hidden:true,'data-nodictate':'',ref:(v    )=>selectors.current[i]=v,onChange:(e    )=>{stage([...e.target.files].map(file=>({file})));e.target.value=''}})),
   !!queue.length&&el('dw-queue',!busy&&queue.some((q    )=>q.key===failed)&&btn('Повтори',()=>submit(true),'dw-primary',{'aria-label':'Повтори изпращането на файловете'}),...queue.map((q    )=>btn(q.file.name+' ×',()=>{files(queue.filter((v    )=>v.key!==q.key));if(q.key===failed){retry('');notice('')}},'',{key:q.key,disabled:!!busy,'aria-label':'Премахни '+q.file.name}))),
   docTarget&&btn('Към '+docTarget.label+' · ×',()=>link('')),
   focus&&C.locate(s.cards,focus)&&!docTarget&&btn('Избрано • '+C.locate(s.cards,focus).n.label+' ×',()=>choose(''),'dw-chip'),
   el('dw-input',btn('+',()=>toggle(!menu),'dw-plus',{'aria-label':'Прикачи','aria-expanded':menu,disabled:!!drive}),
    h('div',{className:'dw-text',key:x.deal},h('textarea',{ref:box,rows:2,placeholder:'Съобщение до Маршал…','aria-label':'Съобщение до Маршал',maxLength:8000,onInput:(e    )=>typed(e.currentTarget.value),onKeyDown:(e    )=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();submit()}}})),
    btn('↑',()=>submit(),'dw-send',{'aria-label':'Изпрати',disabled:!!busy||!queue.length&&!draft.trim()})))
 )
}
if(W.NDStandalone){W.ReactDOM.createRoot(document.getElementById('dw-print')).render(h(Offline,{data:W.NDStandalone}));return}
let mounted    ;
function unmount(){if(mounted){mounted.root.unmount();mounted.host.remove();mounted=null}}
function mount(client    ,form    ){
 unmount();W.NDAsh?.hide();
 const place=document.getElementById('m-tabhost') ,host=document.createElement('div');host.className='dw';place.append(host);
 const root=W.ReactDOM.createRoot(host);mounted={root,host};
 const size=()=>{if(!host.isConnected)return;const k=host.getBoundingClientRect().width/(host.offsetWidth||1)||.4;const h=document.getElementById('mwin')?.clientHeight||innerHeight;
 host.style.setProperty('--dw-h',Math.round(Math.max(320,Math.min(innerHeight*.82,h-(document.documentElement.classList.contains('desk')?82:24)))/k)+'px');
 host.style.setProperty('--dw-font',Math.min(40,Math.max(20,14/k))+'px')};
 const ob=new ResizeObserver(size);ob.observe(document.getElementById('mwin') );size();const teardown=unmount;
 const back=()=>{ob.disconnect();teardown();form()};
 mounted.ob=ob;root.render(h(App,{client,form:back}));
 // Scroll just the client window. Keep its controls clear of the deal buttons.
 const align=()=>{const frame=document.getElementById('mscroll');if(host.isConnected&&frame)frame.scrollTop+=host.getBoundingClientRect().top-frame.getBoundingClientRect().top};
 requestAnimationFrame(()=>requestAnimationFrame(align))
}
W.NDDealWorkspace={mount,unmount:()=>{mounted?.ob?.disconnect();unmount()},skill};
if(W.NDAsh){W.NDAsh[skill]=W.NDDealWorkspace}
})(window);

