import {liveView} from './ted-live-view.mjs?v=26live3';
import {readScreen} from './ted-screen.mjs?v=26live3';
// Server validates the same allowlist and checks ownership again before writing.
const portals = [
  ['www.olx.bg', 'OLX.bg', /^\/d\/ad\/[a-z0-9_-]+-ID[a-z0-9]{3,18}\.html$/i],
  ['www.imot.bg', 'Imot.bg', /^\/obiava-[0-9][a-z][0-9]{8,20}(?:-[a-z0-9-]+)?$/i],
  ['imoti.info', 'Imoti.info', /^\/obiava\/\d{6,11}(?:[-/][a-z0-9-]+)?$/i],
  ['bazar.bg', 'Bazar.bg', /^\/obiava-\d{6,11}(?:\/[a-z0-9-]+)?$/i],
  ['www.alo.bg', 'Alo.bg', /^\/(?:[a-z0-9-]+-)?\d{6,10}$/i]
];
const cities = ['Шумен','Бургас'];
const counts = {seen:'Прегледани', eligible:'Подходящи', saved:'Запазени', duplicates:'Повторени',
  missingPhone:'Без телефон', missingPhotos:'Без снимки'};
const messages = {
  expired:'Адресът е премахнат или обявата е изтекла.', layout:'Тед не разпозна съдържанието на страницата.',
  redirected:'Адресът вече води към друга страница.', network:'Неуспешно зареждане в браузъра на Тед.',
  ok:'Проверено', captcha:'Сайтът изисква човешка проверка.', consent:'Сайтът иска твое решение за условията.',
  login:'Трябва да влезеш в сайта.', unavailable:'Сайтът не отговори. Опитай по-късно.',
  drive_required:'Свържи Google Drive с право за запис.', drive_private:'Не може да се потвърди, че папката в Drive е лична.',
  drive_unconfirmed:'Записът в Drive не е потвърден. Провери папката преди повторен опит.',
  draft_failed:'Не е потвърдена чернова в CRM. Провери и папката в Drive.',
  busy:'Компютърът на Тед е зает. Опитай отново след малко.',
  archive_text:'Описанието в Drive се различава от това в черновата. Снимките са запазени без промяна.',
  archive_folder:'Папката в Drive не съвпада с първоначалната. Спрях преди редакцията.',
  archive_names:'Броят или имената на файловете в Drive са различни. Спрях преди редакцията.',
  archive_photos:'Снимките в Drive и CRM се различават. Спрях преди редакцията.',
  photo_ocr_uncertain:'На снимка може да има нечетлив телефон. Пропуснах записа за ръчна проверка.',
  photo_ocr_unavailable:'Не успях да проверя снимките за номера. Спрях преди запис.',
  photo_error:'Не успях да изтегля или обработя снимките.', blocked:'Сайтът ограничи достъпа.'
};
const pcHint = 'Тед използва запазения вход за всеки сайт поотделно. Връзката с Google Drive не осигурява вход в други сайтове.';
const metrics = () => Object.fromEntries(Object.keys(counts).map(key=>[key,0]));
const css = `
html body .nda-win.tg-app .tg-main:has(>.tg-live-chat)>:is(.tg-empty,.nda-list){display:none!important}
html body .nda-win.tg-app .tg-live-chat{overflow:auto;position:relative;min-width:0;flex:1 1 0;overscroll-behavior:contain;padding:12px clamp(10px,4vw,25px)}
html body .tg-live-chat>.tpo-search{max-width:660px;margin:0 auto}
html body .tg-live-chat .tpo-hide{display:inline-flex!important;background:#24191acf;color:white;border:1px solid #fff4;padding:7px 14px;min-height:36px;font-size:13px;border-radius:20px}
html body .tg-live-chat .tpo-hide:hover{background:#40252b!important}
html body .tpo-search .tpo-hide{display:none}
html body .tg-live-chat .tpo-note{color:white;background:#211519b8;padding:12px 14px;border-radius:18px;margin:8px 0}
html body .tg-live-chat .tpo-livehead{display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;gap:8px;color:white;font-size:14px;font-weight:600;text-shadow:0 1px 5px #1e0a12}
html body .tpo-search .tpo-livehead{display:none}
html body .tg-live-chat>.tpo-search .tpo-livehead{display:flex}
html body .tg-live-chat .tpo-card{background:rgba(255,251,249,.95)}

html body .nda-win.tg-app:is(.tg-app,#nd-ted-desk):not(.tg-solid) .tg-dialog:has(.tpo-search) {
  background:var(--tg-ivory),var(--tg-villa) center / cover no-repeat,#fffcf8;
}
html body .tpo-search {
  --wine:var(--tg-wine,#740e2d);--border:#95504935;--muted:#664650;
  min-width:0;color:#301c24;font:400 15px/1.42 -apple-system,BlinkMacSystemFont,"Segoe UI",Arial,sans-serif;
  container-type:inline-size;text-shadow:none;text-align:left;overflow-wrap:anywhere;accent-color:var(--wine);
  & *,& {box-sizing:border-box;min-width:0}
  & [hidden] {display:none!important}
  & .tpo-layout,& .tpo-stack {display:grid;gap:12px;align-content:start}
  & .tpo-card {padding:14px;background:var(--tg-glass,#fffaf5e6);border-radius:18px;border:1px solid #fff9f4;
    box-shadow:var(--tg-rim,0 1px 5px #7a3a2e16);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px)}
  & .tpo-row {display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap}
  & .tpo-title {font-weight:600;line-height:1.3;color:var(--wine);font-size:16px}
  & .tpo-muted {color:var(--muted);font-size:13px;font-weight:400}
  & p {margin:5px 0 0;font:inherit;color:inherit}
  & .tpo-note {padding:2px 6px 12px;font-size:14px}
  & :where(button,input[type=url],a) {
    appearance:none;-webkit-appearance:none;display:inline-flex;align-items:center;justify-content:center;
    font:inherit;text-transform:none;text-indent:0;text-shadow:none;letter-spacing:normal;color:var(--wine);
    border:1px solid transparent;box-shadow:none;background:transparent;white-space:normal;
    border-radius:12px;width:auto;height:auto;min-height:40px;padding:5px 8px;margin:0;
  }
  & :where(button,a) {cursor:pointer;font-size:14px;gap:6px;font-weight:550;text-align:center}
  & a {text-decoration:underline}
  & button:disabled {opacity:.55;cursor:default}
  & :focus-visible {outline:2px solid #ad2750;outline-offset:1px}
  & button:enabled:hover {background:#f9e9ea}
  & .tpo-choice {flex:1;background:#fff9f5;border-color:var(--border);min-height:43px}
  & .tpo-action {margin-top:11px;width:100%;min-height:46px;border-radius:22px;font-size:15px}
  & :is(.tpo-action,.tpo-choice[aria-pressed=true]){
    background:var(--tg-satin,#740e2d);color:white;box-shadow:0 2px 6px #58091e25,inset 0 1px #ffebcf42
  }
  & :is(.tpo-action,.tpo-choice[aria-pressed=true]):enabled:hover {background:#600c27}
  & .tpo-site,& .tpo-result {border-top:1px solid var(--border);padding:3px 0}
  & .tpo-site label {display:flex;align-items:center;gap:10px;flex:1;cursor:pointer;min-height:43px;color:#351822;font-weight:550}
  & .tpo-site input {margin:0;width:19px;height:19px;appearance:auto;-webkit-appearance:checkbox;flex:none}
  & .tpo-site button {font-size:13px;padding:4px 5px}
  & svg {width:18px;height:18px;flex:none;stroke:currentColor;fill:none;stroke-width:1.75;stroke-linecap:round;stroke-linejoin:round}
  & input[type=url] {width:100%;margin-top:8px;font-size:16px;min-height:44px;background:#fffdfaeb;border-color:var(--border);color:#301c24}
  & input[type=url]::placeholder {color:#80656d}
  & .tpo-error {color:#942341;font-size:14px;margin-top:8px}
  & .tpo-error:empty {display:none}
  & .tpo-total {display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;margin-top:10px}
  & .tpo-count {display:grid;gap:2px;padding:8px 4px;background:#fff9f5cd;border:1px solid var(--border);border-radius:12px;text-align:center;font-size:12px;color:var(--muted)}
  & .tpo-count b {font-size:21px;color:var(--wine);font-variant-numeric:tabular-nums}
  & .tpo-result {padding:10px 0}
  & .tpo-result:first-child {border:none}
  & .tpo-result:last-child {padding-bottom:0}
  & .tpo-good {color:#216649}
  & progress {display:block;accent-color:var(--wine);width:100%;height:11px;margin:10px 0 4px}
  @container (min-width:560px) {
    & .tpo-layout {grid-template-columns:minmax(0,1fr) minmax(0,1fr);align-items:start}
    & .tpo-note {font-size:15px}
    & .tpo-card {padding:16px}
  }
  @container (max-width:559px) {
    & .tpo-layout,& .tpo-stack {gap:8px}
    & .tpo-card {padding:10px 12px}
    & .tpo-site {padding:0}
    & .tpo-note {padding:0 4px 8px}
    & .tpo-action {margin-top:8px}
  }
  @container (max-width:340px) {
    & .tpo-card {padding:10px}
    & .tpo-total {grid-template-columns:repeat(2,minmax(0,1fr))}
    & .tpo-site label {font-size:14px;gap:7px}
  }
}`;
function element(parent,tag,style,text) {
  const x = document.createElement(tag);
  if(style) x.className = 'tpo-'+style;
  if(text!=null) x.textContent = text;
  parent.append(x);
  return x;
}
function direct(value) {
  if(value.length>1500 || !/^https:\/\/[a-z0-9.-]+\//i.test(value) || /[\s\\\p{C}]/u.test(value)) return null;
  try {
    const url = new URL(value);
    const portal = portals.find(([site])=>site===url.hostname);
    const path = url.pathname.replace(/\/$/,'');
    if(!portal || path.length>460 || !portal[2].test(path)) return null;
    return {portal,url:url.origin+path};
  } catch {return null}
}

export function propertySearch(root,ctx,source='all') {
  const ownerId = ctx.userKey;
  const box = document.createElement('section');
  box.className='tpo-search';
  root.replaceChildren(box);
  element(box,'style','',css);
  let request,guard,jobs=[],running=false,live,activeTask,transferring;
  // Stage 1 requests a pause. Stage 2 waits for the running browser to
  // relinquish the actual tab. A request acknowledgement alone is not control.
  async function take(){
    const task=activeTask;
    if(!running||transferring||!task?.control||!valid())return false;
    const origin='https://'+task.site;
    let resolve;
    const pending=transferring={task,ready:new Promise(r=>{resolve=r}),end:result=>resolve(result)};
    try{
      const token=await ctx.token();
      if(!token||!valid()||task!==activeTask||!task.control)return false;
      const res=await fetch('/api/voice?fn=browser',{method:'POST',cache:'no-store',redirect:'error',
        signal:AbortSignal.timeout(15000),headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},
        body:JSON.stringify({action:'owner_take',ownerId,origin,ticket:task.control})});
      if(!res.ok||!(await res.json())?.ok)return false;
      const handoff=await pending.ready;
      if(!valid()||!handoff||handoff.device!=='desktop'||typeof handoff.session!=='string'||
         !/^p2\.[\w-]{25,159997}$/.test(handoff.session)||new URL(handoff.url).origin!==origin)return false;
      const onReturn=()=>{if(!running&&valid())run()};
      const dialog=await ctx.computer(handoff.url,{session:handoff.session,device:'desktop',onReturn});
      return !!dialog;
    }finally{
      if(transferring===pending)transferring=null;
    }
  }
  // Never persist URLs, cursors or results. Discard pending responses on a panel or account change.
  function valid() {
    if(box.isConnected && root.contains(box) && ownerId && ctx.userKey===ownerId && ctx.isOwner()) return true;
    clearInterval(guard);
    request?.abort();
    live?.destroy();box.remove();
    return false;
  }
  if(!valid()) return;
  guard=setInterval(valid,500);
  function button(parent,label,fn,style) {
    const b=element(parent,'button',style,label);
    b.type='button';
    b.onclick=()=>{if(valid()) fn()};
    return b;
  }
  function pc(parent,portal,short=false,url=null) {
    const b=button(parent,short?'Вход':'Отвори на компютъра на Тед',async()=>{
      try {await ctx.computer(url||'https://'+portal[0]+'/')}
      catch {if(valid()) ctx.toast?.('Компютърът на Тед не се отвори. Опитай отново.')}
    });
    b.setAttribute('aria-label','Отвори '+portal[1]+' на компютъра на Тед');
    b.title=b.getAttribute('aria-label');
    b.insertAdjacentHTML('afterbegin','<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M3 4H21V17H3ZM12 17V21M8 21H16"/></svg>');
  }
  const livehead=element(box,'div','livehead');
  const sitesChecked=element(livehead,'span','','Тед · Търсене на имоти');
  const dismiss=button(livehead,'Към чата',()=>{
    if(running)return;
    live?.destroy();root.remove();
  },'hide');
  const form=element(box,'div');
  element(form,'div','note','Тед търси в своя облачен браузър само продажби от собственик с телефон и снимки.');
  const layout=element(form,'div','layout');
  const sites=element(layout,'div','card');
  const header=element(sites,'div','row');
  const title=element(header,'b','title');
  const all=button(header,'Всички',()=>{
    const checked=choices.some(item=>!item.input.checked);
    for(const {input} of choices) input.checked=checked;
    preview();
  });
  const choices=portals.map(portal=>{
    const row=element(sites,'div','site tpo-row');
    const label=element(row,'label');
    const input=element(label,'input');
    input.type='checkbox';
    input.checked=source!=='olx'||portal===portals[0];
    input.onchange=preview;
    label.append(portal[1]);
    pc(row,portal,true);
    return {portal,row,input};
  });
  element(sites,'p','muted',pcHint);
  const stack=element(layout,'div','stack');
  const options=element(stack,'div','card');
  element(options,'b','title','Град');
  const places=element(options,'div','row');
  places.style.margin='9px 0 14px';
  const towns=cities.map(city=>{
    const b=button(places,city,()=>{
      if(direct(link.value.trim())) {
        for(const t of towns) t.setAttribute('aria-pressed',String(t===b));
      } else b.setAttribute('aria-pressed',String(b.getAttribute('aria-pressed')!=='true'));
      preview();
    },'choice');
    b.setAttribute('aria-pressed','true');
    return b;
  });
  const label=element(options,'label');
  element(label,'b','title','Линк към обява');
  element(label,'span','muted',' · по избор');
  const link=element(label,'input');
  link.type='url';link.placeholder='https://…';link.autocomplete='off';link.spellcheck=false;
  link.setAttribute('autocapitalize','none');
  if(typeof source==='string' && !['all','olx',''].includes(source)) link.value=source;
  link.oninput=preview;
  const alert=element(options,'div','error');
  alert.setAttribute('role','alert');
  const approval=element(stack,'div','card');
  element(approval,'b','title','Чернови + Google Drive');
  const scope=element(approval,'p');
  element(approval,'p','muted','Със старта разрешаваш чернови в CRM и лична папка в Drive с описание, телефон, снимки и линк. Тед премахва разпознатите телефонни надписи и от снимките на свои по-стари чернови при повторна проверка. Без обаждания, съобщения и публикуване.');
  const start=button(approval,'Търси и запази',()=>{
    const next=preview();
    if(next.length && !running) {jobs=next;run()}
  },'action');
  function preview() {
    const value=link.value.trim(),ad=direct(value);
    const selected=choices.filter(({input})=>input.checked).map(c=>c.portal);
    const targets=ad?[ad.portal]:selected;
    const locations=cities.filter((_,i)=>towns[i].getAttribute('aria-pressed')==='true');
    title.textContent=ad?'Избран сайт':'Сайтове · '+selected.length+'/'+portals.length;
    all.textContent=selected.length===portals.length?'Изчисти':'Всички';
    all.hidden=!!ad;
    for(const {row,input,portal} of choices) {
      row.hidden=!!ad && portal!==ad.portal;
      input.hidden=!!ad;
      input.disabled=!!ad;
    }
    const error=value&&!ad?'Въведи директен HTTPS линк към обява от изброените сайтове.':
      ad&&locations.length!==1?'Избери един град за тази обява.':
      !locations.length?'Избери поне един град.':!targets.length?'Избери поне един сайт.':'';
    link.setAttribute('aria-invalid',String(!!value&&!ad));
    alert.textContent=error;
    scope.textContent=error?'Изчаква се избор.':(ad?'1 обява в '+ad.portal[1]:
      targets.length===1?targets[0][1]:targets.length+' сайта')+' · '+locations.join(' и ');
    start.disabled=!!error;
    start.textContent=ad?'Провери и запази':'Търси и запази';
    if(error) return [];
    return targets.flatMap(portal=>locations.map(city=>({portal,city,url:ad?.url,status:'waiting',metrics:metrics()})));
  }
  preview();

  const results=element(box,'div','stack');
  results.hidden=true;
  const screen=element(results,'div');
  const summary=element(results,'div','card');
  const heading=element(summary,'b','title');
  heading.setAttribute('role','status');
  const bar=element(summary,'progress');
  bar.setAttribute('aria-label','Проверени комбинации от сайтове и градове');
  const detail=element(summary,'div','muted');
  const total=element(summary,'div','total');
  const fields={};
  for(const [key,name] of Object.entries(counts)) {
    const cell=element(total,'div','count');
    fields[key]=element(cell,'b','',0);
    cell.append(name);
  }
  const stop=button(summary,'Спри търсенето',()=>request?.abort(),'action');
  const resume=button(summary,'Продължи',run,'action');
  const back=button(summary,'Ново търсене',()=>{
    live?.destroy();live=null;sitesChecked.textContent='Тед · Търсене на имоти';
    jobs=[];list.replaceChildren();results.hidden=true;form.hidden=false;root.scrollTop=0;
  });
  const list=element(results,'div','card');
  function render(active,stopped=false) {
    const n=new Set(jobs.filter(j=>j.metrics.seen>0).map(j=>j.portal[0])).size;
    sitesChecked.textContent=n?'Прегледани сайтове · '+n:'Тед · Търсене на имоти';
    dismiss.disabled=running;
    const complete=jobs.filter(j=>j.status==='ok').length;
    const remaining=jobs.filter(j=>['more','waiting'].includes(j.status)).length;
    const failed=jobs.length-complete-remaining;
    bar.max=jobs.length;bar.value=complete;
    heading.textContent=active?'Търся в '+active.portal[1]+' · '+active.city:
      stopped?'Търсенето е спряно':failed?'Има непотвърдени резултати':remaining?'Има още обяви за проверка':'Проверката приключи';
    detail.textContent='Завършени проверки · '+complete+' от '+jobs.length+
      (stopped?' · Вече изпратена заявка може да завърши. Провери черновите.':'');
    for(const [key,field] of Object.entries(fields))
      field.textContent=jobs.reduce((sum,j)=>sum+j.metrics[key],0);
    stop.hidden=!running;
    resume.hidden=running||!(remaining||failed);
    resume.textContent=failed?'Опитай отново и продължи':'Продължи';
    back.hidden=running;
    list.replaceChildren();
    for(const j of jobs) {
      const row=element(list,'div','result');
      const line=element(row,'div','row');
      element(line,'b','',j.portal[1]+' · '+j.city);
      const pending={waiting:'Изчаква',more:'Има още обяви',error:'Проверката не е потвърдена. Опитай отново.',session:'Влез отново в CRM.'};
      element(line,'span',j.status==='ok'?'good':'muted',j===active?'Проверявам…':pending[j.status]||messages[j.status]);
      if(j.status==='ok'||j.metrics.seen||j.metrics.saved)
        element(row,'div','muted','Прегледани '+j.metrics.seen+' · Запазени '+j.metrics.saved);
      if(j.attempts)element(row,'div','muted','Показани телефони · '+(j.reveals||0)+' от '+j.attempts+' натискания');
      if(j.redacted)element(row,'div','good','Снимки с премахнат телефон · '+j.redacted);
      if(j.skipped)element(row,'div','muted','Изтекли или преместени обяви · '+j.skipped);
      if(!running&&(['captcha','login','consent','layout','network','unavailable'].includes(j.status)||j.metrics.missingPhone)) {
        if(j.metrics.missingPhone)element(row,'p','muted','Сайтът не показа номер. Провери входа си и опитай отново.');
        if(j.status==='login') element(row,'p','muted',pcHint);
        pc(row,j.portal,false,j.url);
        if(j.metrics.missingPhone&&j.url)button(row,'Провери пак след вход',()=>{
          if(running)return;
          j.status='waiting';j.metrics=metrics();j.attempts=j.reveals=0;run();
        });
      }
      if(!running && j.status==='drive_required') button(row,'Свържи Google Drive',()=>ctx.open('apps'));
      if(j.folderId) {
        const a=element(row,'a','','Последна папка в Drive');
        a.href='https://drive.google.com/drive/folders/'+j.folderId;
        a.target='_blank';a.rel='noopener noreferrer';
      }
    }
  }
  async function run() {
    if(running||!valid()) return;
    running=true;form.hidden=true;results.hidden=false;root.scrollTop=0;
    ctx.present?.();
    live??=liveView(screen,{takeover:take});
    let paused=false;
    request=new AbortController();
    const {signal}=request;
    try {
      // Visit all selected cities before spending a second batch on one.
      batch: for(let i=0;i<8;i++) {
        for(const job of jobs) {
          if(job.status==='ok'||i>0&&job.status!=='more')continue;
          const site=job.portal[0],city=job.city;
          if(!valid()||signal.aborted) break batch;
          job.status='waiting';
          render(job);
          const task=activeTask={site,control:null};
          live.update({phase:'start',site,city,canTake:false});
          const token=await ctx.token();
          if(!valid()||signal.aborted) break batch;
          if(!token) {job.status='session';break batch}
          const payload={action:'owner_search',ownerId,site,city,approval:'drafts-drive-v1',url:job.url,cursor:job.cursor};
          const res=await fetch('/api/voice?fn=browser',{method:'POST',signal,cache:'no-store',redirect:'error',
            headers:{'Content-Type':'application/json',Accept:'application/x-ndjson','X-Ted-Layout':innerWidth<700?'portrait':'wide',Authorization:'Bearer '+token},body:JSON.stringify(payload)});
          if(!valid()||signal.aborted) break batch;
          if(!res.ok) {job.status=res.status===401?'session':'error';break batch}
          const data=await readScreen(res,({control,...event})=>{
            if(control!==undefined)task.control=typeof control==='string'?control:null;
            live.update({...event,site,city,canTake:!!task.control});
          },()=>valid()&&!signal.aborted);
          if(!valid()||signal.aborted) break batch;
          if(transferring?.task===task){
            paused=true;
            if(data?.ok===true&&data.site===site&&data.city===city&&data.status==='taken'){
              transferring.end(data.handoff);
              break batch;
            }
            transferring.end(null);
          }
          if(data?.ok!==true||data.site!==site||data.city!==city||typeof data.status!=='string'||!Object.hasOwn(messages,data.status)) {
            job.status='error';break batch;
          }
          for(const key of Object.keys(counts))
            if(Number.isSafeInteger(data[key])&&data[key]>0) job.metrics[key]+=data[key];
          if(Number.isSafeInteger(data.redacted)&&data.redacted>0){job.redacted=(job.redacted||0)+data.redacted;}
          if(typeof data.folderId==='string'&&/^[a-zA-Z0-9_-]{1,160}$/.test(data.folderId)&&(data.saved>0||data.redacted>0)) job.folderId=data.folderId;
          job.status=data.status;
          if(['drive_required','drive_private','drive_unconfirmed','draft_failed','busy'].includes(job.status)) break batch;
          if(Number.isSafeInteger(data.revealAttempts))job.attempts=(job.attempts||0)+data.revealAttempts;
          if(Number.isSafeInteger(data.revealed))job.reveals=(job.reveals||0)+data.revealed;
          if(Number.isSafeInteger(data.skipped))job.skipped=(job.skipped||0)+data.skipped;
          if(paused)break batch;
          if(job.status!=='ok'||!data.cursor)continue;
          if(typeof data.cursor!=='string'||data.cursor===job.cursor) {job.status='error';continue}
          job.cursor=data.cursor;job.status='more';
        }
      }
    } catch {
      const interrupted=jobs.find(j=>j.status==='waiting');
      if(interrupted&&!signal.aborted) interrupted.status='error';
    } finally {
      running=false;activeTask=null;transferring?.end(null);
      if(valid()){
        const attention=jobs.find(j=>!['ok','more','waiting'].includes(j.status));
        if(signal.aborted||paused)live.stop();
        else live.update({phase:attention?'error':'done'});
        render(null,signal.aborted);
        if(paused)heading.textContent='Тед е на пауза';
      }
    }
  }
}
