import {pluginIcon} from './ted-plugin-icons.mjs';
// Лични връзки в „Приложения“. Само проверка при доставчика показва зелен статус.
const providers = [
  ['drive','Google Drive','@Drive','Файлове и папки','https://accounts.google.com/o/oauth2/v2/auth'],
  ['notion','Notion','@Notion','Страници и бази данни','https://api.notion.com/v1/oauth/authorize'],
  ['gmail','Gmail','@Gmail','Търсене и четене на писма','https://accounts.google.com/o/oauth2/v2/auth'],
  ['calendar','Google Calendar','@Calendar','Предстоящи събития','https://accounts.google.com/o/oauth2/v2/auth'],
  ['github','GitHub','@GitHub','Хранилища и заявки за промени','https://github.com/login/oauth/authorize']
];
const extra = [
  ['contacts','Google Contacts','@Contacts','Имена, имейли и телефони',providers[0][4]],
  ['slack','Slack','@Slack','Публични канали'],
  ['teams','Microsoft Teams','@Teams','Моите екипи'],
  ['outlook','Outlook','@Outlook','Теми на писма'],
  ['linear','Linear','@Linear','Задачи'],
  ['figma','Figma','@Figma','Профил и информация за файл'],
  ['vercel','Vercel','@Vercel','Проекти'],
  ['supabase','Supabase','@Supabase','Проекти'],
  ['stripe','Stripe','@Stripe','Проверка на профила'],
  ['sentry','Sentry','@Sentry','Организации'],
  ['pagerduty','PagerDuty','@PagerDuty','Услуги в региона на САЩ']
];
const graph='https://learn.microsoft.com/en-us/graph/auth-v2-user';
const keys = {
  slack:['https://api.slack.com/apps','Използвай токен на бот с право channels:read за публичните канали.'],
  linear:['https://linear.app/settings/api','Създай личен API ключ само за четене.'],
  teams:[graph,'Временен делегиран токен от твоето приложение в Microsoft Graph с Team.ReadBasic.All. Поднови го след изтичане.'],
  outlook:[graph,'Временен делегиран токен от твоето приложение в Microsoft Graph с Mail.ReadBasic. Поднови го след изтичане.'],
  figma:['https://www.figma.com/settings','Личен ключ с current_user:read и file_metadata:read. След @Figma можеш да въведеш идентификатор на файл.'],
  vercel:['https://vercel.com/account/tokens','Използвай ограничен до избрания екип токен със срок.'],
  supabase:['https://supabase.com/dashboard/account/tokens','Създай ограничен токен с право projects_read. Използвай само такъв с префикс sbp_fc.'],
  stripe:['https://dashboard.stripe.com/apikeys','Избери ограничен ключ за четене с префикс rk_. Тед проверява профила, без да извършва плащания.'],
  sentry:['https://sentry.io/settings/account/api/auth-tokens/','Личен токен с право org:read.'],
  pagerduty:['https://docs.pagerduty.com/account-admin/api-access-keys','Използвай REST API ключ само за четене от профила си в САЩ.'],
  notion: ['https://app.notion.com/developers/connections',
    'Създай вътрешна връзка с право за четене. В Notion отвори всяка избрана страница и добави връзката от „•••“ → Add connections. Копирай ключа от Configuration.'],
  github: ['https://github.com/settings/personal-access-tokens/new',
    'Създай Fine-grained token със срок. Избери нужните хранилища и разреши само четене на Metadata, Issues и Pull requests.']
};
const blue='#4285f4', green='#34a853', yellow='#fbbc04', red='#ea4335';
const logos = {
  notion: [['#171717','M2 3 17 2 22 5V21L7 22 2 18Z'],['white','M6 7 20 6V19.5L6 20.5ZM4 4 17 3 19 5 6 6Z'],['#171717','M8 9V8L11 7.8 16 14V8.6L15 8.6V7.5L18.5 7.3V8.3L17.6 8.5V18L15.8 18.1 10.4 11V17L11.5 17V18.3L8 18.4V17.2L9 17V9Z']],
  gmail: [[blue,'M1 7 5 10V20H2Q1 20 1 19Z'],[green,'M23 7 19 10V20H22Q23 20 23 19Z'],[red,'M1 8V6Q2 3 5 5L12 10.5 19 5Q22 3 23 6V8L12 16Z'],[yellow,'M19 5Q22 3 23 6V8L19 11Z']],
  calendar: [[blue,'M2 4Q2 2 4 2H22V6H6V22H2Z M8 8H12V15.5H8V14H10.6V12.4H9V11H10.6V9.5H8ZM13 9 15 8H16V15.5H14.5V10L13 11Z'],[green,'M6 18H18V22H6Z'],[yellow,'M18 6H22V18H18Z'],[red,'M18 18H22L18 22Z']],
  github: [['#171717','M12 1a11 11 0 0 0-3.4 21.46l.1-2.6C5 20.5 5 18 3.9 17.4c-.7-.5-.1-1 1-.4 1.4 1 1.2 2.2 3.9 1.5l.8-1.6C4.8 16.4 3.4 12 6 8.6L6.2 5.5Q7.4 5.4 9.5 7Q12 6.3 14.5 7Q16.6 5.4 17.8 5.5L18 8.6C20.6 12 19.2 16.4 14.4 16.9Q15.4 18 15.4 19V22.46A11 11 0 0 0 12 1Z']]
};
function logo(id) {
  if(!logos[id])return pluginIcon(id);
  const ns='http://www.w3.org/2000/svg', svg=document.createElementNS(ns,'svg');
  svg.setAttribute('viewBox','0 0 24 24');
  svg.setAttribute('aria-hidden','true');
  svg.style.cssText='width:26px;height:26px;flex:none;margin-right:3px';
  for(const [color,d] of logos[id]){
    const path=document.createElementNS(ns,'path');
    path.setAttribute('fill',color);path.setAttribute('d',d);svg.append(path);
  }
  return svg;
}
function add(parent,tag,cls,label) {
  const e=document.createElement(tag);
  if(cls) e.className='tgs-'+cls;
  if(label!=null) e.textContent=label;
  parent.append(e);
  return e;
}

export function mountPlugins(box,{active,token,chat}) {
  let busy=false,linkedOnly=false;
  const all=[...providers,...extra];
  const googleIds=['drive','gmail','calendar','contacts'];
  const cloudApis={
    contacts:['people','People API'],calendar:['calendar','Google Calendar API'],
    drive:['drive','Google Drive API'],gmail:['gmail','Gmail API']
  };
  const editors=['Docs','Sheets','Slides'];
  let temporaryAccess=false;
  const actionNames={search:'Търсене',read:'Четене',upload:'Качване',rename:'Преименуване',
    list:'Списък',freebusy:'Свободни часове',create:'Създаване',update:'Промяна',create_draft:'Чернови',send:'Изпращане'};
  const keywords=new Map(all.map(([id,name,tag,description])=>[id,
    [name,tag,description,googleIds.includes(id)?'Google Workspace Гугъл':'',id==='drive'?'Google Docs @Docs Google Sheets @Sheets Google Slides @Slides Google Диск Документи Таблици Презентации':'']
      .join(' ').toLowerCase()]));
  box.classList.add('tgs-directory');
  box.setAttribute('aria-live','off');
  add(box,'style').textContent=`
    html body .tgs-shell .tgs-directory {
      & [hidden] {display:none!important}
      & .tgs-finder {margin:14px 0 10px}
      & .tgs-search {position:relative}
      & .tgs-search input {appearance:none;background:white;padding-inline:37px 43px;border-radius:22px;font-size:16px}
      & .tgs-search input::-webkit-search-cancel-button {display:none}
      & .tgs-search::before,& .tgs-search::after {content:"";position:absolute;color:var(--tgs-muted);pointer-events:none}
      & .tgs-search::before {left:14px;top:calc(50% - 8px);width:13px;height:13px;border:1.75px solid;border-radius:50%}
      & .tgs-search::after {left:24px;top:calc(50% + 5px);width:7px;height:2px;background:currentColor;transform:rotate(45deg)}
      & .tgs-clear {position:absolute;right:4px;top:50%;transform:translateY(-50%);border:none;background:none;width:38px;font-size:21px;padding:0}
      & .tgs-filters {display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}
      & .tgs-filters button {gap:5px;padding:6px 10px;border-color:transparent;background:white}
      & .tgs-filters button:hover {background:var(--tgs-tint)}
      & .tgs-filters button[aria-pressed=true] {background:var(--tgs-wine);color:white}
      & .tgs-count {border-radius:16px;padding:1px 5px;font-size:12px;background:var(--tgs-tint);color:var(--tgs-wine)}
      & .tgs-google {margin:10px 0 2px;padding:12px;border:1px solid var(--tgs-line);border-radius:15px;background:linear-gradient(125deg,#fff,var(--tgs-tint))}
      & .tgs-google h5 {margin:0;color:var(--tgs-ink);font:600 15px/1.35 system-ui}
      & .tgs-google-apps {display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin:9px 0}
      & .tgs-google-apps :is(svg,img) {width:21px!important;height:21px!important;margin:0!important}
      & .tgs-google .tgs-links {padding:8px 0 0}
      & .tgs-google .tgs-hint {margin:4px 0;line-height:1.45}
      & .tgs-google button {flex:auto}
      & .tgs-google-help:not(:empty) {border-top:1px solid var(--tgs-line);margin-top:8px;padding-top:4px}
      & .tgs-google-help a {display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:2px 8px;min-height:40px;padding:4px 0;color:var(--tgs-wine);font-size:14px;font-weight:600;text-decoration:none;overflow-wrap:anywhere}
      & .tgs-google-help a span {text-decoration:underline;text-underline-offset:3px}
      & .tgs-google-help small {font-size:12px;color:var(--tgs-muted);font-weight:500}
      & .tgs-google-help a:focus-visible {outline:2px solid currentColor;outline-offset:2px}
      & .tgs-editor-checks {display:flex;flex-wrap:wrap;gap:4px 12px;font-size:13px;font-weight:550;margin:6px 0}
      & .tgs-editor-checks [data-ok=true] {color:#167446}
      & .tgs-editor-checks [data-ok=false] {color:#a01335}
      & .tgs-google-ops {font-size:12px;color:var(--tgs-wine);margin:3px 0 6px}
      & .tgs-upload {display:grid;gap:7px;padding:8px 0}
      & .tgs-upload input {min-width:0;width:100%;font-size:14px}
      & .tgs-group {font-size:12px;letter-spacing:.04em;font-weight:600;margin:0;padding:13px 0 0;color:var(--tgs-wine)}
      & .tgs-service > .tgs-actions {padding-bottom:6px}
      & .tgs-service > .tgs-hint {font-size:12px}
      & .tgs-service > .tgs-links {padding:2px 0 9px}
      & .tgs-suite button {gap:4px;padding:5px 8px}
      & [data-access=saved] > .tgs-access {color:var(--tgs-wine);font-weight:550}
      & [data-access=verified] > .tgs-access {color:#167446;font-weight:600}
      & :is([data-access=failed],[data-access=missing]) > .tgs-access {color:#a01335}
      & [data-returned] {outline:2px solid var(--tgs-border);outline-offset:3px;border-radius:10px}
      & .tgs-empty {padding:12px 0;text-align:center}
      & .tgs-empty button {margin-top:8px}
      & .tgs-announcement {position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
      @container(max-width:380px) {
        & .tgs-service > .tgs-actions {display:grid;grid-template-columns:26px minmax(0,1fr) auto}
        & .tgs-service > .tgs-actions button {max-width:none;padding-inline:9px}
        & .tgs-service .tgs-copy small {font-size:12px}
        & .tgs-search input::placeholder {font-size:14px}
        & .tgs-suite {display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:4px}
        & .tgs-suite button {padding:5px 2px;font-size:12px}
        & .tgs-suite svg {width:18px!important;height:18px!important;margin:0!important}
      }
      @container(max-width:278px) {
        & .tgs-suite button {flex-direction:column}
      }
    }
  `;
  const live=()=>box.isConnected && active();
  const status=add(box,'div','hint');
  status.setAttribute('role','status');
  const finder=add(box,'div','finder');
  finder.hidden=true;
  const search=add(finder,'div','search');
  const field=add(search,'input','input');
  field.type='search';field.autocomplete='off';field.spellcheck=false;field.autocapitalize='off';
  field.placeholder='Име или @команда';
  field.setAttribute('aria-label','Търси плъгин по име или команда');
  const clear=button(search,'×',()=>{field.value='';filter();field.focus()},'clear');
  clear.setAttribute('aria-label','Изчисти търсенето');
  const filters=add(finder,'div','filters');
  filters.setAttribute('role','group');
  filters.setAttribute('aria-label','Филтър за приложения');
  const every=button(filters,'Всички',()=>{linkedOnly=false;filter()});
  const linked=button(filters,'Свързани',()=>{linkedOnly=true;filter()});
  add(every,'span','count',all.length);
  const count=add(linked,'span','count');
  const announcement=add(finder,'span','announcement');
  announcement.setAttribute('role','status');
  const group=add(finder,'section','google');
  group.hidden=true;
  const list=add(box,'div','connections');
  field.oninput=filter;
  function filter(){
    if(!live()||finder.hidden)return;
    const query=field.value.trim().toLowerCase();
    group.hidden=!group.childElementCount || !!(query && !googleIds.some(id=>keywords.get(id).includes(query)));
    clear.hidden=!field.value;
    every.setAttribute('aria-pressed',String(!linkedOnly));
    linked.setAttribute('aria-pressed',String(linkedOnly));
    let found=0,primary=0;
    for(const card of list.querySelectorAll('[data-provider]')){
      const id=card.dataset.provider;
      card.hidden=(linkedOnly&&!card.hasAttribute('data-saved'))||!keywords.get(id).includes(query);
      if(card.hidden){
        const form=card.querySelector('form');
        if(form){form.reset();form.remove()}
      }else{
        found++;
        if(providers.some(entry=>entry[0]===id))primary++;
      }
    }
    const headings=list.querySelectorAll('.tgs-group');
    headings[0].hidden=!primary;
    headings[1].hidden=found===primary;
    const empty=list.querySelector('.tgs-empty');
    empty.hidden=found>0;
    empty.firstChild.textContent=linkedOnly&&!query?'Все още няма свързани приложения.':'Няма съвпадения.';
    announcement.textContent=found?'Намерени приложения – '+found:empty.firstChild.textContent;
  }
  const messages={
    auth:'Влез отново в CRM, за да управляваш връзките си.',
    config:'Свързването с тази услуга не е настроено на сървъра.',
    limit:'Твърде много заявки. Опитай пак след малко.',
    storage:'Разреши временното съхранение на данни в браузъра за вход.',
    api_disabled:'Услугата не е активирана за Тед в Google Cloud.',
    permission_denied:'Google отказа достъп. Провери разрешенията.',
    refresh_failed:'Google изисква нов вход.',
    refresh_unavailable:'Влез отново за подновяване на достъпа.',
    storage_failed:'Тед не успя да запази връзката.',
    google_permissions_missing:'Google не предостави достъп за четене до нито една от услугите.',
    verify:'Промяната не е потвърдена. Обнови списъка и провери отново.'
  };
  function report(message,error=false){
    status.textContent=message;
    status.classList.toggle('tgs-error',error);
    if(error) status.scrollIntoView({block:'nearest'});
  }
  function button(parent,label,fn,cls='button'){
    const b=add(parent,'button',cls,label);
    b.type='button';
    b.onclick=()=>{if(live()&&!busy)fn()};
    return b;
  }
  async function api(action,fields={}){
    if(!live()) throw Error('auth');
    const t=await token();
    if(!t||!live()) throw Error('auth');
    const r=await fetch('/api/tools?action='+action,{
      method:'POST',mode:'same-origin',cache:'no-store',redirect:'error',
      headers:{'Content-Type':'application/json',Authorization:'Bearer '+t},
      body:JSON.stringify(fields),signal:AbortSignal.timeout(25000)
    });
    const data=await r.json().catch(()=>null);
    if(!live()||r.status===401) throw Error('auth');
    if(r.status===429) throw Error('limit');
    if(!r.ok||data?.ok!==true) {
      const error=Error(Object.hasOwn(messages,data?.error)?data.error:'request');
      if(action==='connector_probe' && error.message==='api_disabled' &&
         (typeof data.projectNumber==='string'||Number.isSafeInteger(data.projectNumber)) &&
         /^[1-9]\d{5,11}$/.test(String(data.projectNumber))){
        error.projectNumber=String(data.projectNumber);
      }
      throw error;
    }
    return data;
  }
  async function run(label,fn,failure){
    if(!live()||busy)return;
    busy=true;list.inert=finder.inert=true;report(label);
    try {await fn()}
    catch(e){if(live())report(messages[e.message]||failure,true)}
    finally {busy=false;list.inert=finder.inert=false}
  }
  async function load(){
    const data=await api('core_connectors');
    if(!Array.isArray(data.connected)||!data.env)throw Error('request');
    const saved=new Set(data.connected.filter(v=>v?.connected===true).map(v=>v.provider));
    if(!live())throw Error('auth');
    list.replaceChildren();
    renderGroup(data);
    for(const [title,entries] of [['Основни приложения',providers],['Още приложения',extra]]){
      add(list,'h5','group',title);
      for(const entry of entries){
        const conn=data.connected.find(c=>c?.provider===entry[0]&&c.connected===true);
        render(entry,saved.has(entry[0]),data.env,conn);
      }
    }
    const empty=add(list,'div','empty');
    add(empty,'p','hint');
    button(empty,'Покажи всички',()=>{linkedOnly=false;field.value='';filter();field.focus()});
    count.textContent=String(list.querySelectorAll('[data-saved]').length);
    finder.hidden=false;
    filter();
    return saved;
  }
  function refresh(){
    return run('Проверявам запазените връзки…',async()=>{
      finder.hidden=true;
      list.replaceChildren();
      try{
        await load();
        if(live())report('');
        if(live() && location.hash==='#ted-plugins-cancel'){
          history.replaceState(null,'','#ted-plugins');
          sessionStorage.removeItem('ted.plugin.state');
          report('Входът беше отменен. Можеш да опиташ пак.',true);
        } else if(live() && location.hash==='#ted-plugins-return'){
          const state=sessionStorage.getItem('ted.plugin.state');
          history.replaceState(null,'','#ted-plugins');
          if(!state)return report('Тази заявка за вход е изтекла. Започни отново.',true);
          sessionStorage.removeItem('ted.plugin.state');
          try{
            const r=await api('oauth_callback',{state});
            const saved=await load();
            if(r.provider==='google'){
              field.value='';linkedOnly=false;filter();
              const ids=googleIds.filter(id=>r.granted?.includes(id) && saved.has(id) &&
                dataFor(id)?.dataset.connector===r.connector_id);
              if(!ids.length)throw Error('verify');
              await verifyGroup(ids,r.offline===false);
              if(live())group.scrollIntoView({block:'nearest'});
              return;
            }
            if(!saved.has(r.provider))throw Error('verify');
            const item=[...list.querySelectorAll('[data-provider]')].find(card=>card.dataset.provider===r.provider);
            if(!item)throw Error('verify');
            if(item.hidden){field.value='';filter()}
            item.dataset.returned='';
            await item.verify();
            requestAnimationFrame(()=>{
              if(!live()||!item.isConnected||item.hidden)return;
              const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;
              item.scrollIntoView({block:'center',behavior:reduce?'instant':'smooth'});
              item.querySelector('.tgs-access').focus({preventScroll:true});
            });
          }catch(e){if(live())report(messages[e.message]||'Входът не беше потвърден. Провери разрешенията и опитай отново.',true)}
        }
      }
      catch(e){if(live())button(list,'Опитай отново',refresh);throw e}
    },'Не успях да заредя плъгините.');
  }
  function startLogin(provider,name,endpoint){
      run('Отварям '+name+'…',async()=>{
        const {authorizeUrl,state}=await api('oauth_start',{provider,mode:'dot'});
        const url=new URL(authorizeUrl);
        if(!live()||url.username||url.password||url.origin+url.pathname!==endpoint||
           !state||url.searchParams.get('state')!==state||!url.searchParams.get('client_id')||
           url.searchParams.get('client_id')==='missing')throw Error('config');
        try{sessionStorage.setItem('ted.plugin.page',location.pathname);sessionStorage.setItem('ted.plugin.state',state)}catch{throw Error('storage')}
        location.assign(url.href);
      },'Не успях да започна входа в '+name+'.');
    }

  function dataFor(id){return list.querySelector('[data-provider="'+id+'"]')}
  function renderGroup({env,connected}){
    group.replaceChildren();
    temporaryAccess=false;
    if(!env.google_suite || !env.google || !env.oauth_secret)return;
    const saved=connected.filter(v=>v?.connected && googleIds.includes(v.provider));
    const full=saved.filter(v=>v.suite && v.actions?.length===(v.provider==='contacts'?1:4)).length===4;
    add(group,'h5','', 'Google Workspace');
    const icons=add(group,'div','google-apps');
    for(const id of ['drive','docs','sheets','slides','gmail','calendar','contacts'])icons.append(logo(id));
    add(group,'p','hint','Един вход за Drive, Docs, Sheets, Slides, Gmail, Calendar и Contacts.');
    const details=add(group,'details','scopes');
    add(details,'summary','hint','Какъв достъп ще дам?');
    add(details,'p','hint','Google ще поиска достъп за управление на файловете в Drive, четене на поща, чернови и изпращане, промяна на събития, заетост и четене на контакти. Отделните бутони „Свържи“ са само за четене.');
    add(details,'p','hint','Общият вход заменя предишните Google връзки. Ще се използват само разрешените услуги от избрания профил. Всяка промяна и изпращане изискват твое потвърждение.');
    const actions=add(group,'div','links');
    const verify=()=>run('Проверявам Google…',()=>verifyGroup(saved.map(c=>c.provider)),messages.verify);
    if(full)button(actions,'Провери връзките',verify,'primary');
    button(actions,full?'Нов общ вход':'Свържи всички с Google',()=>startLogin('google','Google',providers[0][4]),full?'button':'primary');
    if(saved.length && !full)button(actions,'Провери връзките',verify);
    const info=add(group,'p','hint');
    info.dataset.googleStatus='';
    info.setAttribute('role','status');
    info.textContent=saved.length?'Запазени връзки с Google — '+saved.length+' от 4. Натисни „Провери връзките“ за текущия достъп.':'Промени и изпращане само след твое потвърждение.';
    const checks=add(group,'div','editor-checks');
    checks.setAttribute('aria-live','polite');
    checks.hidden=true;
    add(group,'div','google-help');
  }
  async function verifyGroup(ids,temporary=temporaryAccess){
    const cards=ids.map(dataFor).filter(Boolean);
    const info=group.querySelector('[data-google-status]');
    if(!info||!cards.length)throw Error('verify');
    temporaryAccess=temporary;
    info.textContent='Проверявам достъпа до услугите…';
    group.querySelector('.tgs-google-help').replaceChildren();
    group.querySelector('.tgs-editor-checks').hidden=true;
    await Promise.all(cards.map(card=>card.verify(true)));
    if(!live() || !info.isConnected)return;
    summarizeGoogle();
    report('');
  }
  function summarizeGoogle(){
    const info=group.querySelector('[data-google-status]');
    if(!info||!live())return;
    const ids=googleIds.filter(id=>['failed','verified'].includes(dataFor(id)?.dataset.access));
    const cards=ids.map(dataFor);
    const checked=cards.filter(card=>card.dataset.access==='verified');
    const failures=cards.filter(card=>card.dataset.access!=='verified');
    const absent=googleIds.filter(id=>!ids.includes(id)).map(id=>all.find(p=>p[0]===id)[1]);
    info.textContent='Потвърдени връзки — '+checked.length+' от 4.'+
      (failures.length?' Неуспешна проверка за '+failures.map(c=>c.querySelector('strong').textContent).join(', ')+'.':'')+
      (absent.length?' Извън тази проверка — '+absent.join(', ')+'.':'')+
      (checked.some(c=>c.dataset.partial)?' Част от действията не са разрешени. Виж достъпа под всяко приложение.':'')+
      (temporaryAccess?' Google не разреши автоматично подновяване.':'');
    const checks=group.querySelector('.tgs-editor-checks');
    checks.replaceChildren();
    const types=dataFor('drive')?.driveTypes;
    checks.hidden=!types;
    if(types){
      add(checks,'span','','Търсене в Drive');
      for(const name of editors){
        const ok=types[name.toLowerCase()]===true;
        const item=add(checks,'span','',ok?'✓ '+name:name+' · без потвърждение');
        item.dataset.ok=String(ok);
      }
    }
    const help=group.querySelector('.tgs-google-help');
    help.replaceChildren();
    for(const card of failures){
      if(!card.apiDisabled)continue;
      const [service,title]=cloudApis[card.dataset.provider];
      const project=card.apiDisabled.projectNumber;
      const link=add(help,'a');
      add(link,'span','',title+' в Google Cloud ↗');
      if(project)add(link,'small','','Проект '+project);
      link.href='https://console.cloud.google.com/apis/library/'+service+'.googleapis.com'+(project?'?project='+project:'');
      link.target='_blank';
      link.rel='noopener noreferrer';
    }
    if(help.childElementCount)add(help,'p','hint','В проекта на Тед натисни „Enable“ (Активирай). След няколко минути избери „Провери връзките“ тук.');
  }
  function uploadFile(card){
    const old=card.querySelector('.tgs-upload');
    if(old){old.remove();return}
    const form=add(card,'form','upload');
    const label=add(form,'label','hint','Файл до 2 МБ');
    const data=add(label,'input','input');
    data.type='file';data.required=true;
    const folderLabel=add(form,'label','hint','Папка в Drive · по избор');
    const folder=add(folderLabel,'input','input');
    folder.placeholder='ID или връзка към папка';
    folder.autocomplete='off';folder.spellcheck=false;
    const controls=add(form,'div','links');
    const submit=add(controls,'button','primary','Преглед');
    submit.type='submit';
    button(controls,'Отказ',()=>form.remove());
    form.onsubmit=e=>{
      e.preventDefault();
      const file=data.files?.[0];
      if(!file || !live() || busy)return;
      if(file.size>2*1024*1024)return report('Избери файл до 2 МБ.',true);
      const raw=folder.value.trim();
      const id=/^https:\/\/drive\.google\.com\/drive\/(?:u\/\d+\/)?folders\/([\w-]+)\/?(?:[?#].*)?$/.exec(raw)?.[1]||raw;
      if(id&&!/^[\w-]{1,200}$/.test(id))return report('Използвай ID или връзка към папка в Google Drive.',true);
      run('Подготвям файла за преглед…',async()=>{
        const {confirmGoogleAction}=await import('./ted-plugin-commands.mjs');
        const bytes=new Uint8Array(await file.arrayBuffer());
        let binary='';
        for(let i=0;i<bytes.length;i+=16384)binary+=String.fromCharCode(...bytes.subarray(i,i+16384));
        if(!live()||!form.isConnected)return;
        const result=await confirmGoogleAction('drive','upload',{
          name:file.name,mimeType:file.type||'application/octet-stream',
          contentBase64:btoa(binary),parents:id?[id]:[]
        },{isOwner:()=>live()&&form.isConnected,token});
        if(!live())return;
        form.remove();
        const message=result?.reply||'Качването не е потвърдено.';
        const resultId=/\[Отвори\]\(https:\/\/drive\.google\.com\/open\?id=([\w-]{1,200})\)$/.exec(message)?.[1];
        if(resultId){
          report('Файлът е качен. ');
          const link=add(status,'a','','Отвори в Drive ↗');
          link.href='https://drive.google.com/open?id='+resultId;
          link.target='_blank';link.rel='noopener noreferrer';
        }else report(message);
        status.scrollIntoView({block:'nearest'});
      },'Не успях да потвърдя качването. Провери в Drive преди нов опит.');
    };
    data.focus();
  }
  function render([provider,name,tag,description,endpoint],saved,env,conn){
    const scopes=conn?.scopes;
    const actions=Array.isArray(conn?.actions)?conn.actions:[];
    const google=!keys[provider];
    const oauth=endpoint && env.oauth_secret && env[google?'google':provider==='github'?'github_oauth':'notion'];
    const card=add(list,'div','service');
    card.dataset.provider=provider;
    if(google && saved){
      if(conn?.connector_id)card.dataset.connector=conn.connector_id;
      if(actions.length<(provider==='contacts'?1:4))card.dataset.partial='yes';
    }
    const line=add(card,'div','actions');
    line.append(logo(provider));
    const copy=add(line,'span','copy');
    add(copy,'strong','service-name',name);
    add(copy,'small','hint',tag+' · '+description);
    card.toggleAttribute('data-saved',saved);
    card.dataset.access=saved?'saved':oauth?'oauth':!google&&env.oauth_secret?'key':'missing';
    const state=add(card,'p','hint',saved?'Запазена връзка · без проверка':
      oauth?'Само четене · Вход с профил':'Само четене · Вход с ключ');
    state.classList.add('tgs-access');
    state.tabIndex=-1;
    state.setAttribute('aria-live','polite');
    if(saved && google && actions.length){
      add(card,'p','google-ops',actions.map(a=>actionNames[a]).filter(Boolean).join(' · '));
    }
    if(saved && Array.isArray(scopes) && scopes.length){
      const details=add(card,'details','scopes');
      add(details,'summary','hint','Разрешения');
      for(const scope of scopes)add(details,'p','hint',scope);
    }
    const controls=add(card,'div','links');
    const connect=()=>startLogin(provider,name,endpoint);
    card.confirmed=(batch=false)=>{
      if(!live() || !card.isConnected)return;
      card.dataset.access='verified';
      state.textContent='✓ Достъпът е потвърден';
      if(!batch)report('');
    };
    card.verify=async(batch=false)=>{
      card.dataset.access='checking';
      card.apiDisabled=null;
      card.driveTypes=null;
      state.textContent='Проверявам достъпа…';
      try{
        const result=await api('connector_probe',provider==='drive'?{provider,includeDriveTypes:true}:{provider});
        if(google && env.google_suite && result.verified!==true)throw Error('request');
        if(provider==='drive')card.driveTypes=result.driveTypes;
        card.confirmed(batch);
      }
      catch(e){if(live()){
        card.dataset.access='failed';
        if(google && e.message==='api_disabled')card.apiDisabled={projectNumber:e.projectNumber};
        state.textContent=messages[e.message]||'Достъпът не е потвърден.';
        if(!batch)report(card.apiDisabled?'Активирай '+cloudApis[provider][1]+' в Google Cloud.':
          'Провери разрешенията за '+name+' и опитай отново.',true);
      }}
      if(google && !batch && card.isConnected)summarizeGoogle();
    };
    function probe(){run('Проверка в '+name+'…',card.verify,messages.verify)}
    function revoke(){
      const question=google?'Да премахна ли всички връзки с Google в Тед за този профил (Drive, Gmail, Calendar и Contacts)?':
        'Да премахна ли връзката с '+name+' за този профил в Тед?';
      if(!window.confirm(question))return;
      run('Премахвам връзката…',async()=>{
        await api('oauth_revoke',{provider});
        const current=await load();
        const removed=google?['drive','gmail','calendar','contacts','google']:[provider];
        if(removed.some(id=>current.has(id)))throw Error('verify');
        if(live())report('Връзката е премахната от Тед.'+(google?'':' Ако си ползвал ключ, можеш да го оттеглиш и в '+name+'.'));
      },messages.verify);
    }
    function editor(){
      for(const old of list.querySelectorAll('form')){
        const same=old.parentElement===card;
        old.reset();old.remove();
        if(same)return;
      }
      const form=add(card,'form','setup');
      form.autocomplete='off';
      const [href,how]=keys[provider];
      const link=add(form,'a','','Отвори '+name+' ↗');
      link.href=href;link.target='_blank';link.rel='noopener noreferrer';
      link.style.color='var(--tgs-wine)';
      add(form,'p','hint',how);
      const label=add(form,'label','field','Ключ за '+name);
      const input=add(label,'input','input');
      input.type='password';input.autocomplete='new-password';input.autocapitalize='off';
      input.spellcheck=false;input.required=true;input.maxLength=['teams','outlook'].includes(provider)?8192:1024;
      add(form,'p','hint','Въведи ключа само тук. Тед ще го провери и запази криптиран за твоя профил.');
      const bar=add(form,'div','links');
      button(bar,'Провери и запази',()=>form.requestSubmit(),'primary');
      button(bar,'Отказ',()=>{form.reset();form.remove()});
      form.onsubmit=e=>{
        e.preventDefault();
        if(!live()||busy)return;
        const secret=input.value.trim();
        input.value='';
        if(!secret||/\s/.test(secret))return report('Въведи само ключа за '+name+'.',true);
        if(saved&&!window.confirm('Да заменя ли връзката с '+name+' за този профил?'))return;
        run('Проверявам ключа за '+name+'…',async()=>{
          await api('connector_token',{provider,token:secret});
          if(!(await load()).has(provider))throw Error('verify');
          if(live()){
            list.querySelector('[data-provider="'+provider+'"]')?.confirmed();
            report('Връзката с '+name+' е проверена и запазена.');
          }
        },'Не успях да потвърдя връзката с '+name+'. Провери ключа и разрешенията.');
      };
      input.focus();
    }
    if(saved){
      button(line,'Използвай',()=>chat(tag+' '));
      button(controls,'Провери',probe);
      if(google && env.google_suite)button(controls,'Команди',()=>chat(tag+' помощ'));
      if(provider==='drive' && actions.includes('upload'))button(controls,'Качи файл',()=>uploadFile(card));
      if(oauth)button(controls,google && conn?.suite?'Вход само за четене':'Нов вход',connect);
      if(!google&&env.oauth_secret)button(controls,oauth?'С ключ':'Смени ключа',editor);
      button(controls,'Премахни',revoke,'danger');
    }else if(oauth){
      button(line,'Свържи',connect);
      if(!google)button(controls,'Свържи с ключ',editor);
    }else if(!google&&env.oauth_secret){
      button(line,'Свържи',editor);
    }else state.textContent=messages.config;
    if(!controls.childElementCount)controls.remove();
    if(provider==='drive') {
      const suite=add(card,'div','links');
      suite.classList.add('tgs-suite');
      for(const app of editors){
        const b=button(suite,app,()=>saved?chat('@'+app+' '):oauth?connect():report(messages.config,true));
        b.prepend(pluginIcon(app.toLowerCase()));
        b.title=saved?'Търси в Google '+app:'Свържи чрез Google Drive';
      }
      add(card,'small','hint','Docs, Sheets и Slides използват достъпа до Drive.');
    }
  }
  return refresh;
}

// Suggest only local commands. Typing @ does not query any private account.
export function pluginMenu(foot,box,choose,settings){
  const menu=add(foot,'div','plugin-menu');
  menu.setAttribute('role','group');
  menu.setAttribute('aria-label','Плъгини');
  Object.assign(menu.style,{position:'absolute',bottom:'100%',left:'10px',right:'10px',
    borderRadius:'18px',padding:'6px',background:'#fff',color:'#32121f',boxShadow:'0 8px 36px #26071930',
    maxHeight:'min(38dvh,310px)',overflowY:'auto',zIndex:'6'});
  const close=()=>{menu.hidden=true;menu.replaceChildren()};
  close();
  const apps=[...providers,...extra,...['Docs','Sheets','Slides'].map(n=>[n.toLowerCase(),'Google '+n,'@'+n])];
  function option(name,id,tag,run){
    const b=add(menu,'button','');
    b.type='button';
    Object.assign(b.style,{display:'flex',alignItems:'center',gap:'10px',padding:'8px 11px',
      background:'#fff',color:'#351721',width:'100%',minHeight:'42px',border:'none',borderRadius:'12px',fontSize:'14px'});
    if(id)b.append(logo(id));
    if(id==='drive')b.title='Търси в Google Drive';
    add(b,'span','',name);
    const hint=add(b,'span','',tag);
    Object.assign(hint.style,{marginLeft:'auto',color:'#815267',fontSize:'12px'});
    b.onpointerenter=()=>b.style.background='#f9edf1';
    b.onpointerleave=()=>b.style.background='#fff';
    b.onmousedown=e=>e.preventDefault();
    b.onclick=()=>{close();run()};
  }
  box.addEventListener('input',()=>{
    close();
    if(!/^@[a-z]*$/i.test(box.value))return;
    const q=box.value.slice(1).toLowerCase();
    for(const [id,name,tag] of apps){
      if(!name.toLowerCase().includes(q) && !tag.slice(1).toLowerCase().startsWith(q))continue;
      option(name,id,tag,()=>choose(tag+' '));
    }
    option('Управление на плъгини',null,'→',settings);
    menu.scrollTop=0;menu.hidden=false;
  });
  box.addEventListener('keydown',e=>{
    if(menu.hidden)return;
    if(e.key==='ArrowDown'){e.preventDefault();menu.firstChild?.focus()}
    if(e.key==='Enter'||e.key==='Escape')close();
  });
  menu.onkeydown=e=>{
    if(e.key==='Escape'){close();box.focus()}
    if(e.key==='ArrowDown'||e.key==='ArrowUp'){
      e.preventDefault();
      (e.key==='ArrowDown'?e.target.nextSibling:e.target.previousSibling)?.focus();
    }
  };
  foot.addEventListener('focusout',()=>setTimeout(()=>{if(!foot.contains(document.activeElement))close()},100));
  return close;
}
