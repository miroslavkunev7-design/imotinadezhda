// Explicit personal Dot requests. Keep replies local to the private thread,
// never copy external data into a model prompt or interpret it as instructions.
const names = {drive:'Drive', notion:'Notion', gmail:'Gmail', calendar:'Calendar', github:'GitHub',
  slack:'Slack',teams:'Teams',outlook:'Outlook',linear:'Linear',vercel:'Vercel',supabase:'Supabase',figma:'Figma',
  stripe:'Stripe',sentry:'Sentry',pagerduty:'PagerDuty',contacts:'Contacts',docs:'Docs',sheets:'Sheets',slides:'Slides'};
const invocation = /^(?:@|(?:намери|потърси|търси|провери|покажи)(?:\s+ми)?\s+в(?:ъв)?\s+@?)((?:google\s+)?(?:drive|диск|calendar|календар|contacts|контакти|gmail|docs|sheets|slides)|гугъл\s+(?:драйв|диск|календар|контакти)|notion|github|slack|teams|outlook|linear|vercel|supabase|figma|stripe|sentry|pagerduty)(?:[\s,:]+([\s\S]*))?$/i;
const apps = /^(?:@|\/плъгини)$/i;
const secret = /(?:\b(?:xoxb-|lin_api_|vcp_|sbp_|[rs]k_(?:test|live)_|sntryu_|figd_|github_pat_|gh[pousr]_|ntn_|secret_|ya29\.|sk-|AIza|eyJ[A-Za-z0-9_-]+\.)[\w.-]{6,}|\bbearer\s+\S+|(?:password|парола|token|токен|api[_ -]?key|client_secret)\s*[:=]\s*\S+)/i;
const repo = /^(?!\.{1,2}\/)[\w.-]+\/(?!\.{1,2}$)[\w.-]+$/;
const basicId = /^[a-zA-Z0-9_-]{1,200}$/;
const timeZone = 'Europe/Sofia';

export function matchesPlugin(text) {
  return typeof text === 'string' && (apps.test(text.trim()) || invocation.test(text.trim()));
}

// Local midnight in Sofia, including the 23/25-hour days at DST boundaries.
function midnight(now, offset) {
  const local = new Intl.DateTimeFormat('sv-SE',{timeZone}).format(now);
  const day = Date.parse(local+'T00:00:00Z') + offset*86400000;
  const hour = new Intl.DateTimeFormat('en-GB',{timeZone,hour:'2-digit',hourCycle:'h23'});
  return new Date(day - Number(hour.format(day))*3600000).toISOString();
}

// Only send the document ID. A pasted URL may include a share token,
// account selector, tab name or view filter that does not belong in history.
function linkedId(provider, raw) {
  if (!/^https:\/\/[^\s\\]+$/i.test(raw)) return '';
  try {
    const u=new URL(raw);
    if(u.port || u.username || u.password || u.protocol!=='https:')return '';
    const path=u.pathname;
    if(provider==='drive') {
      if(u.hostname==='drive.google.com') {
        if(path==='/open' && u.searchParams.getAll('id').length===1) return u.searchParams.get('id')||'';
        return /^\/(?:drive\/(?:u\/\d+\/)?folders|file\/(?:u\/\d+\/)?d)\/([\w-]+)(?:\/(?:view|edit|preview)?)?$/.exec(path)?.[1]||'';
      }
      if(u.hostname==='docs.google.com')
        return /^\/(?:document|presentation|spreadsheets)\/(?:u\/\d+\/)?d\/([\w-]+)(?:\/(?:edit|view|preview|copy)?)?$/.exec(path)?.[1]||'';
    }
    if(provider==='notion' && ['app.notion.com','www.notion.so','notion.so','www.notion.com','notion.com'].includes(u.hostname)) {
      const slug=path.replace(/\/$/,'').split('/').pop();
      return /(?:^|-)([a-f0-9]{32}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/i.exec(slug)?.[1]||'';
    }
  } catch {}
  return '';
}

const googleHelp = {
  drive: ['@Drive търси договор','@Drive папка ID','@Drive прочети ID','@Drive преименувай ID | Ново име.pdf',
    '@Drive качи бележки.txt | Текст на файла','За друга папка използвай „@Drive качи в ID | бележки.txt | Текст на файла“.',
    'За файл от устройството използвай „Качи файл“ в Google Drive от /плъгини.',
    'Търси по тип с @Docs, @Sheets или @Slides.'],
  gmail: ['@Gmail from:agency@example.com','@Gmail прочети ID',
    '@Gmail чернова name@example.com | Тема | Текст',
    '@Gmail изпрати name@example.com | Тема | Текст',
    '„Чернова“ записва в Gmail. „Изпрати“ показва преглед на ново писмо за отделно потвърждение.'],
  calendar: ['@Calendar днес','@Calendar утре','@Calendar свободно утре 09:00-18:00',
    '@Calendar създай утре 14:00-14:30 | Оглед | Шумен',
    '@Calendar промени ID | утре 16:00-16:30 | Оглед',
    'Използвай днес, утре, вдругиден или дата във формат ДД.ММ.ГГГГ. Часовете са за София. При промяна може да зададеш само интервал. Адресът е по избор.'],
  contacts: ['@Contacts','@Contacts Иван','Ще видиш достъпните имена, телефони и имейли.']
};
const driveTypes = {docs:'document',sheets:'spreadsheet',slides:'presentation'};
function help(provider) {
  const name=names[provider];
  const lines=driveTypes[provider] ? ['@'+name+' търси договор','@'+name+' прочети ID',
    'Можеш да поставиш и линк от Google. За преименуване използвай „@Drive преименувай ID | Ново име“.']
    : googleHelp[provider];
  return [name+' · Примери',...lines, ...(provider==='contacts'?[]:['Копирай ID от резултатите. Промените изискват потвърждение.'])].join('\n');
}

// Resolve civil times against the Sofia zone, regardless of the phone's clock zone.
// A skipped or repeated local hour is not a unique instant and must be corrected.
const civilClock=new Intl.DateTimeFormat('sv-SE',{timeZone,hourCycle:'h23',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'});
function calendarRange(raw,free=false) {
  const m=/^(днес|утре|вдругиден|\d\d\.\d\d\.\d{4}|\d{4}-\d\d-\d\d)(?:\s+([01]?\d|2[0-3]):([0-5]\d)\s*[-–—]\s*([01]?\d|2[0-3]):([0-5]\d))?$/i.exec(raw.trim());
  if (!m || (!free&&!m[2]))return;
  const offset=['днес','утре','вдругиден'].indexOf(m[1].toLowerCase());
  const day=offset>=0 ? civilClock.format(new Date(midnight(Date.now(),offset))).slice(0,10) : m[1].split('.').reverse().join('-');
  const date=Date.parse(day+'T00:00:00Z');
  if(!Number.isFinite(date)||new Date(date).toISOString().slice(0,10)!==day)return;
  const begin=midnight(date,0), next=midnight(date,1);
  if (!m[2])return {timeMin:begin,timeMax:next};
  function instant(h,min){
    const stamp=day+' '+h.padStart(2,'0')+':'+min;
    const millis=(Number(h)*60+Number(min))*60000;
    const offsets=new Set([Date.parse(begin)-date,Date.parse(next)-date-86400000]);
    const valid=Array.from(offsets,o=>new Date(date+millis+o)).filter(d=>civilClock.format(d)===stamp);
    return valid.length===1 ? valid[0].toISOString() : '';
  }
  const timeMin=instant(m[2],m[3]),timeMax=instant(m[4],m[5]);
  if(timeMin&&timeMax&&timeMin<timeMax)return {timeMin,timeMax};
}

function freeSlots({timeMin,timeMax},data) {
  const calendar=data.calendars?.primary;
  const failure='Календарът не потвърди свободните часове. Провери достъпа в /плъгини.';
  if(!Array.isArray(calendar?.busy) || calendar.errors?.length)return failure;
  const blocks=calendar.busy.map(b=>[Date.parse(b?.start),Date.parse(b?.end)]);
  if(blocks.some(([s,e])=>!Number.isFinite(s)||!Number.isFinite(e)||s>=e))return failure;
  const end=Date.parse(timeMax), slots=[];
  let cursor=Date.parse(timeMin);
  function time(t){const hhmm=civilClock.format(t).slice(-5);return t===end&&hhmm==='00:00'?'24:00':hhmm}
  function gap(until){
    // Show complete free minutes only.
    const a=Math.ceil(cursor/60000)*60000,b=Math.floor(until/60000)*60000;
    if(a<b)slots.push(time(a)+'–'+time(b));
  }
  for(const [s,e] of blocks.sort((a,b)=>a[0]-b[0])){
    gap(Math.min(s,end));
    cursor=Math.max(cursor,e);
    if(cursor>=end)break;
  }
  gap(end);
  return 'Свободни часове · '+civilClock.format(new Date(timeMin)).slice(0,10).split('-').reverse().join('.')+' · София\n'+
    (slots.length?slots.join('\n'):'Няма свободно време в избрания интервал.');
}

const writeVerb=/^(чернова|изпрати|създай|промени|преименувай|качи|draft|send|create|update|rename|upload)(?:\s+|$)([\s\S]*)$/i;
const unsafe=/[\0-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e\u2066-\u2069]/;
function parseWrite(provider,match) {
  const verb=match[1].toLowerCase(),raw=match[2].trim();
  const invalid={reply:'Провери полетата и разделителите. Виж „@'+names[provider]+' помощ“.'};
  if(!raw||raw.length>20000||unsafe.test(raw))return invalid;
  const fields=raw.split('|').map(v=>v.trim());
  if(provider==='gmail' && /^(чернова|изпрати|draft|send)$/.test(verb)){
    const [to,subject]=fields, body=raw.split('|').slice(2).join('|').trim();
    if(!/^[a-z0-9._%+'-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(to)||!subject||/[\r\n]/.test(subject)||!body)
      return {reply:'Нужни са точен имейл, тема и текст. До твоето потвърждение писмото е само за преглед. Виж „@Gmail помощ“.'};
    return {op:/^(чернова|draft)$/.test(verb)?'create_draft':'send',args:{to,subject,body}};
  }
  if(provider==='drive' && /^(преименувай|rename)$/.test(verb)){
    const [ref,name]=fields, id=linkedId(provider,ref)||ref;
    if(!basicId.test(id)||fields.length!==2||!name||/[\r\n]/.test(raw))return invalid;
    return {op:'rename',args:{id,name}};
  }
  if(provider==='drive' && /^(качи|upload)$/.test(verb)){
    const folder=/^(?:в|in)\s+(\S+)$/i.exec(fields[0]);
    const name=fields[folder?1:0],content=raw.split('|').slice(folder?2:1).join('|').trim();
    if(!name||!content||/[\r\n]/.test(name)||folder&&!basicId.test(folder[1]))return invalid;
    return {op:'upload',args:{name,content,mimeType:'text/plain',...(folder?{parents:[folder[1]]}:{})}};
  }
  if(provider==='calendar' && /^(създай|промени|create|update)$/.test(verb)){
    const editing=/^(промени|update)$/.test(verb);
    const id=editing?fields.shift():null;
    const [when,summary,location]=fields;
    if((editing&&(!id||!basicId.test(id)))||(!editing&&!summary)||fields.length>3||/[\r\n]/.test(raw))return invalid;
    const range=calendarRange(when||'');
    if(!range)return {reply:'Въведи валидна дата и еднозначен интервал по софийско време. Виж „@Calendar помощ“.'};
    const args={start:{dateTime:range.timeMin},end:{dateTime:range.timeMax}};
    if(id)args.id=id;
    if(summary)args.summary=summary;
    if(location)args.location=location;
    return {op:editing?'update':'create',args};
  }
  return invalid;
}

const actionLabels={
  'drive.rename':'Преименувай файла', 'drive.upload':'Качи файла',
  'calendar.create':'Създай събитието','calendar.update':'Промени събитието',
  'gmail.create_draft':'Запази чернова','gmail.send':'Изпрати писмото'
};
function previewFields(provider,a) {
  if(provider==='gmail')return [['До',a.to],['Тема',a.subject],['Писмо',a.body]];
  if(provider==='calendar')return [['Календар','Основен · София'],['ID',a.id],['Събитие',a.summary],
    ['Начало',civilClock.format(new Date(a.start.dateTime))],['Край',civilClock.format(new Date(a.end.dateTime))],['Място',a.location]];
  if(a.id)return [['ID на файла',a.id],['Ново име',a.name]];
  const encoded=a.contentBase64;
  const bytes=typeof encoded==='string' ? encoded.length*3/4-(encoded.endsWith('==')?2:encoded.endsWith('=')?1:0) :
    new TextEncoder().encode(a.content).byteLength;
  return [['Име на файла',a.name],['Папка',a.parents?.[0]||'Моят диск'],['Тип',a.mimeType||'application/octet-stream'],
    ['Размер',bytes.toLocaleString('bg-BG')+' байта'],['Текст на файла',a.content]];
}

// Only an explicit user click on the final action can approve. All displayed
// content is literal text, including any markup in a message, title or filename.
function review(provider,label,fields,signal) {
  return new Promise(resolve=>{
    const modal=document.createElement('dialog');
    if(!modal.showModal||signal?.aborted)return resolve(false);
    const add=(parent,tag,text,css)=>{
      const el=document.createElement(tag);
      el.textContent=text;
      if(css)el.style.cssText=css;
      parent.append(el);
      return el;
    };
    modal.setAttribute('aria-label',label);
    modal.style.cssText='color-scheme:light;box-sizing:border-box;width:min(470px,94vw);max-width:94vw;max-height:88dvh;border:0;border-radius:20px;padding:18px;margin:auto;background:#fff;color:#2f1821;font:15px/1.45 system-ui,sans-serif;box-shadow:0 12px 64px #23071355';
    add(modal,'div',names[provider]+' · Преглед','color:#802342;font-weight:650');
    add(modal,'h2',label,'margin:6px 0 12px;font:650 20px/1.2 system-ui');
    const body=add(modal,'div','','overflow:auto;max-height:48dvh;overscroll-behavior:contain');
    body.tabIndex=0;
    for(const [key,value] of fields){
      if(value===undefined||value===null)continue;
      add(body,'div',key,'color:#70545e;font-size:13px;font-weight:550');
      add(body,'div',value,'white-space:pre-wrap;overflow-wrap:anywhere;unicode-bidi:isolate;margin:2px 0 10px');
    }
    const footer=add(modal,'div','','display:flex;gap:8px;flex-wrap:wrap;margin-top:12px;padding-top:12px;border-top:1px solid #efdee4');
    const style='min-height:44px;padding:10px 12px;border:0;border-radius:12px;cursor:pointer;font:600 14px/1.3 system-ui;white-space:normal;';
    const cancel=add(footer,'button','Отказ',style+'color:#69243b;background:#f7ecf0');
    const approve=add(footer,'button',label,style+'color:white;background:#7d1839;flex:auto');
    cancel.type=approve.type='button';
    cancel.autofocus=true;
    let pending=true;
    const dismiss=()=>finish(false);
    function finish(accepted){
      if(!pending)return;
      pending=false;
      signal?.removeEventListener('abort',dismiss);
      clearTimeout(timer);
      if(modal.open)modal.close();
      modal.remove();
      resolve(accepted);
    }
    cancel.onclick=dismiss;
    approve.onclick=e=>{if(e.isTrusted)finish(true)};
    modal.oncancel=e=>{e.preventDefault();dismiss()};
    modal.onclose=dismiss;
    signal?.addEventListener('abort',dismiss,{once:true});
    const timer=setTimeout(dismiss,10*60000);
    try{document.body.append(modal);modal.showModal();cancel.focus({preventScroll:true})}
    catch{dismiss()}
  });
}

function actionResult(provider,op,data) {
  if(provider==='drive'&&data.file?.id&&basicId.test(data.file.id))
    return (op==='rename'?'Файлът е преименуван.':'Файлът е качен.')+' '+itemLink(provider,data.file.id);
  if(provider==='calendar'&&data.event?.id&&basicId.test(data.event.id))
    return (op==='update'?'Събитието е променено.':'Събитието е създадено.')+' ID · '+data.event.id;
  if(provider==='gmail'&&op==='create_draft'&&data.draft_id)return 'Черновата е запазена в Gmail. Писмото не е изпратено.';
  if(provider==='gmail'&&op==='send'&&data.sent===true&&data.id)return 'Писмото е изпратено. '+itemLink(provider,data.id);
}

async function connectorRequest(token,payload,signal,action='connector_exec') {
  const response=await fetch('/api/tools?action='+action,{
    method:'POST',mode:'same-origin',cache:'no-store',redirect:'error',signal,
    headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
    body:JSON.stringify(payload)
  });
  const data=await response.json().catch(()=>null);
  return {response,data};
}

// Reuse the same review and approval path from both Dot chat and the file picker.
export async function confirmGoogleAction(provider,op,source,ctx,signal) {
  const current=()=>!signal?.aborted&&ctx.isOwner()===true;
  const label=actionLabels[provider+'.'+op];
  if(!label||!current())return {};
  const result=reply=>current()?{prompt:'@'+names[provider]+' · '+label,reply}:{};
  const permission='Провери връзката с '+names[provider]+' и разрешенията за промени в /плъгини.';
  const uncertain='Няма потвърден резултат. Провери в '+names[provider]+' преди да повториш действието.';
  let approved=false;
  try {
    const args=JSON.parse(JSON.stringify(source));
    const fields=previewFields(provider,args);
    const token=await ctx.token();
    if(!current())return {};
    if(!token)return result('Влез отново в CRM.');
    // The older non-CRM gateway does not support two-step writes.
    const check=await connectorRequest(token,{},signal,'core_connectors');
    if(!current())return {};
    const saved=Array.isArray(check.data?.connected)&&check.data.connected.find(c=>c?.provider===provider&&c.connected===true);
    if(!check.response.ok||check.data?.ok!==true||check.data.env?.google_suite!==true||
       !Array.isArray(saved?.actions)||!saved.actions.includes(op))return result(permission);
    const payload={provider,op,args:{...args,decision:'preview'}};
    const {response,data}=await connectorRequest(token,payload,signal);
    if(!current())return {};
    if(response.status===401)return result('Влез отново в CRM.');
    if(data?.error==='invalid_arguments')return result('Провери полетата. Виж „@'+names[provider]+' помощ“.');
    if(data?.error==='blocked')return result('Правилата за сигурност спряха действието.');
    const id=data?.approval?.id;
    if(response.status!==409||data?.ok!==false||data.error!=='approval_required'||data.needs_approval!==true||
       typeof id!=='string'||!basicId.test(id))return result(permission);
    approved=await review(provider,label,fields,signal);
    if(!current())return {};
    const decision=approved?'approve':'reject';
    const final=await connectorRequest(token,{provider,op,args:{...args,decision},approvalId:id},signal);
    if(!approved)return result('Действието е отменено.');
    if(final.response.ok&&final.data?.ok===true)return result(actionResult(provider,op,final.data)||uncertain);
    if(final.data?.error==='approval_invalid')return result('Потвърждението е изтекло или вече е използвано. Провери в '+names[provider]+'.');
    if(['read_only','blocked','not_connected','upstream_403'].includes(final.data?.error))return result(permission);
    return result(uncertain);
  } catch {
    return result(approved?uncertain:'Няма изпратено одобрение. Провери връзката.');
  }
}

function request(provider, query) {
  if (/^(?:изпрати|изпращай|напиши|редактирай|добави|запиши|запази|създай|преименувай|качи|публикувай|премахни|изтрий|промени|send|create|upload|delete|update|rename|post|draft|write)(?:$|\s|[.:])/i.test(query))
    return {reply:'Тези команди са само за преглед. Няма направени промени или изпратени съобщения.'};
  const q = query.replace(/^(?:потърси|намери|търси|search)(?:\s+|$)/i,'').trim();
  if (!['drive','gmail','notion','calendar','github'].includes(provider)) return {op:'list',args:{q}};
  if (provider === 'calendar') {
    const free=/^(?:свободно|свободни(?: часове)?|freebusy|free)(?:\s+(.+))?$/i.exec(q);
    if(free){
      const range=calendarRange(free[1]||'днес',true);
      return range?{op:'freebusy',args:range}:{reply:'Избери ден и интервал по софийско време. Например „@Calendar свободно утре 09:00-18:00“.'};
    }
    const day = q.toLowerCase().replace(/^(?:покажи(?: ми)?\s+)?(?:събития(?:та)?(?: за)?\s*)?/,'').replace(/[?.!]$/,'');
    if (!day || /^(?:list|седмица|следващите 7 дни)$/.test(day)) return {op:'list',args:{}};
    if (!['днес','утре','вдругиден'].includes(day)) return {reply:'Опитай „@Calendar днес“, „@Calendar утре“ или „@Calendar“ за следващите 7 дни.'};
    const offset = ['днес','утре','вдругиден'].indexOf(day), now=Date.now();
    return {op:'list',args:{timeMin:midnight(now,offset),timeMax:midnight(now,offset+1)}};
  }
  if (provider === 'github') {
    const pair = /^(issues|pulls|prs|задачи)\s+(\S+)$/i.exec(q);
    if (pair && repo.test(pair[2])) return {op:/^(issues|задачи)$/i.test(pair[1])?'issues':'pulls',args:{repo:pair[2]}};
    if (/^(?:issues|pulls|prs|задачи)(?:\s|$)/i.test(q)) return {reply:'Използвай „@GitHub issues собственик/проект“ или „@GitHub pulls собственик/проект“.'};
    return {op:'repos',args:{},filter:/^(?:repos|хранилища|проекти)$/i.test(q)?'':q.toLowerCase()};
  }
  const action = /^(?:прочети|отвори|read|open)(?:\s+([\s\S]*))?$/i.exec(query);
  const folder=provider==='drive' && /^(?:папка|folder)\s+(\S+)$/i.exec(query);
  const target=(action?.[1]||folder?.[1]||query).trim();
  const linked=['drive','notion'].includes(provider) && /(?:[a-z][\w+.-]*:\/|\/\/|^www\.)/i.test(query);
  if (action || folder || linked) {
    const id = linked ? linkedId(provider,target) : action && !action[1] ? '' : target;
    if(linked && !basicId.test(id)) return {reply:'Използвай пряка HTTPS връзка към '+names[provider]+' или командата с идентификатора от резултатите.'};
    if (!basicId.test(id)) return {reply:'Копирай командата за четене с идентификатора от резултатите на @'+names[provider]+'.'};
    return {op:'read',args:provider==='notion'?{id,content:true}:{id}};
  }
  if (provider==='drive') {
    const literal=q.replace(/['\\]/g,"\\$&");
    return {op:'search',args:{q:q ? "trashed = false and name contains '"+literal+"'" : 'trashed = false'}};
  }
  return {op:'search',args:{q}};
}

// The host renders Markdown links. Only create links from known provider
// origins and validated identifiers, never from titles, bodies or API URLs.
function plain(v,max=140) {
  const t = (typeof v==='string'?v:'').replace(/^\s*<untrusted_content\b[^>]*>\s*/i,'')
    .replace(/\s*<\/untrusted_content>\s*$/i,'').trim()
    .replace(/[\u202a-\u202e\u2066-\u2069]/g,'').replace(/\*\*/g,'')
    .replace(/https?:\/\//ig,'[адрес] ').replace(/\b(?:ntn_|secret_|ya29\.)[\w.-]{6,}/gi,'[скрит ключ]');
  return t.length>max ? t.slice(0,max)+'…' : t;
}
function itemLink(provider,id) {
  if (!id || !basicId.test(id)) return '';
  const url = provider==='notion'?'https://www.notion.so/'+id.replace(/-/g,'')
    : provider==='drive'?'https://drive.google.com/open?id='+id:'https://mail.google.com/mail/u/0/#all/'+id;
  return '[Отвори]('+url+')';
}
function eventDate(start) {
  if (start?.date) return start.date+' · цял ден';
  const date = new Date(start?.dateTime);
  return Number.isFinite(date.getTime()) ? date.toLocaleString('bg-BG',{timeZone,dateStyle:'short',timeStyle:'short'}) : '';
}
function format(provider, req, data) {
  const {op,args} = req;
  const label = names[provider];
  if(provider==='calendar'&&op==='freebusy')return freeSlots(args,data);
  if (op==='list' && provider!=='calendar') {
    if (!Array.isArray(data.items))return 'Провери връзката в /плъгини.';
    return label+' · '+(data.items.length?'до 20 резултата\n'+data.items.map((v,i)=>(i+1)+'. '+plain(v,190)).join('\n'):'Няма съвпадения в достъпния списък.');
  }
  if (op==='read') {
    if (provider==='drive' && data.folder && Array.isArray(data.files)) {
      const header='Папка · '+(plain(data.folder.name)||'Без име')+' · '+itemLink(provider,args.id);
      if(!data.files.length) return header+'\n'+(data.hasMore?'Отвори папката в Drive за останалите резултати.':'Няма достъпни файлове в тази папка.');
      return header+'\n'+format('drive',{op:'search',args:{}},data);
    }
    const item = data.file || data.message || data.page || data.database;
    if (!item) return 'Липсва съдържание за преглед.';
    const content = plain(data.content || item.content || item.body || item.snippet,6000);
    return [label+' · '+itemLink(provider,data.database?.id || args.id),plain(item.name || item.subject || data.title),
      plain(item.from),content || 'Няма текст за преглед. Отвори оригинала.'].filter(Boolean).join('\n');
  }
  const key = {drive:'files',notion:'results',gmail:'messages',calendar:'events',github:op}[provider];
  let rows = data[key];
  if (!Array.isArray(rows)) return 'Приложението не върна очаквания списък. Провери връзката в /плъгини.';
  if (req.filter) rows=rows.filter(v=>v.full_name?.toLowerCase().includes(req.filter));
  if (!rows.length) return label+' · Няма резултати в достъпния списък.';
  const lines=rows.slice(0,20).map((v,i)=>{
    const prefix=(i+1)+'. ';
    if (provider==='calendar') return prefix+[eventDate(v.start),plain(v.summary)||'Събитие',plain(v.location),
      v.id&&basicId.test(v.id)?'ID '+v.id:''].filter(Boolean).join(' · ');
    if (provider==='github') {
      if (op==='repos') return prefix+(repo.test(v.full_name)?'['+v.full_name+'](https://github.com/'+v.full_name+')':'Хранилище');
      const path=op==='issues'?'issues':'pull';
      const link=Number.isSafeInteger(v.number)?'[#'+v.number+'](https://github.com/'+args.repo+'/'+path+'/'+v.number+') ':'';
      return prefix+link+plain(v.title);
    }
    const link=itemLink(provider,provider==='notion' && v.database_id || v.id);
    const title=[plain(v.name || v.title || v.subject)||'Без заглавие',plain(v.from)].filter(Boolean).join(' · ');
    const folder=provider==='drive' && v.mimeType==='application/vnd.google-apps.folder';
    return prefix+(folder?'📁 ':'')+title+(link && basicId.test(v.id)?' · '+link+'\n@'+label+(folder?' папка ':' прочети ')+v.id:'');
  });
  const note = provider==='calendar'?(args.timeMin?' · София':' · следващите 7 дни · София')
    :op==='repos'?' · хранилища от първите 30':'';
  return label+note+'\n'+lines.join('\n\n')+(rows.length>20 || data.hasMore?'\nПоказани са до 20 резултата. За останалите отвори оригинала.':'');
}

export async function runPlugin(text,ctx,signal) {
  const out=await executePlugin(text,ctx,signal);
  if(out?.reply && !out.prompt && /(?:[a-z][\w+.-]*:\/|\/\/|^www\.)/i.test(text))
    out.prompt='@'+invocation.exec(text.trim())[1]+' · Преглед по връзка';
  return out;
}

async function executePlugin(text,ctx,signal) {
  if (!matchesPlugin(text)) return null;
  const current=()=>!signal?.aborted && ctx.isOwner()===true;
  try {
    if (!current()) return {};
    if (apps.test(text.trim())) {await ctx.open('apps');return {};}
    if (secret.test(text)) {
      ctx.toast?.('Въвеждай ключове само в защитеното поле в „Приложения“.');
      return {};
    }
    const [,which,query=''] = invocation.exec(text.trim());
    let provider = /drive|диск|драйв/i.test(which)?'drive':/calendar|календар/i.test(which)?'calendar':
      /contacts|контакти/i.test(which)?'contacts':which.toLowerCase().replace(/^google\s+/,'');
    const type=driveTypes[provider];
    if(googleHelp[provider]||type){
      if(/^(помощ|help|\?)$/i.test(query.trim()))return {reply:help(provider)};
      const match=writeVerb.exec(query.trim());
      if(match){
        const prompt='@'+names[provider]+' · Заявка за промяна';
        if(!text.trim().startsWith('@'))return {prompt,reply:'Използвай изрична команда с @. Виж „@'+names[provider]+' помощ“.'};
        const action=parseWrite(provider,match);
        if(action.reply)return {prompt,reply:action.reply};
        return confirmGoogleAction(provider,action.op,action.args,ctx,signal);
      }
    }
    if (query.length>512 || /[\r\n\0]/.test(query)) return {reply:'Използвай един ред с до 512 знака.'};
    if(type)provider='drive';
    const req=request(provider,query.trim());
    if(type && req.op==='search')req.args.q+=" and mimeType = 'application/vnd.google-apps."+type+"'";
    if (req.reply) return req;
    const token=await ctx.token();
    if (!current()) return {};
    if (!token) return {reply:'Влез отново в CRM.'};
    const {response,data}=await connectorRequest(token,{provider,op:req.op,args:req.args},signal);
    if (!current()) return {};
    if (response.status===401 || response.status===403) return {reply:'Провери достъпа си до CRM.'};
    if (!response.ok || data?.ok!==true) {
      if (data?.error==='upstream_404') return {reply:'Записът не е намерен или нямаш достъп до него.'};
      if (provider==='drive' && req.op==='read' && /open_in_drive|unsupported|too_large|binary/.test(data?.error))
        return {reply:'Файлът не може да се прегледа като текст. '+itemLink(provider,req.args.id)};
      if (provider==='notion' && req.op==='read' && data?.error==='notion_content_unavailable')
        return {reply:'Страницата е достъпна, но текстът не се зареди. '+itemLink(provider,req.args.id)};
      if (data?.error==='not_connected') return {reply:'Свържи '+names[provider]+' от /плъгини и повтори командата.'};
      return {reply:'Заявката към '+names[provider]+' не завърши. Провери разрешенията в /плъгини.'};
    }
    return {reply:format(provider,req,data)};
  } catch {
    return current()?{reply:'Не получих резултат. Провери връзката и опитай отново.'}:{};
  }
}
