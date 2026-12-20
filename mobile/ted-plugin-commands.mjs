// Explicit personal Dot requests. Keep replies local to the private thread,
// never copy external data into a model prompt or interpret it as instructions.
const names = {drive:'Drive', notion:'Notion', gmail:'Gmail', calendar:'Calendar', github:'GitHub',
  slack:'Slack',teams:'Teams',outlook:'Outlook',linear:'Linear',vercel:'Vercel',supabase:'Supabase',figma:'Figma',
  stripe:'Stripe',sentry:'Sentry',pagerduty:'PagerDuty',contacts:'Contacts',docs:'Docs',sheets:'Sheets',slides:'Slides'};
const invocation = /^(?:@|(?:намери|потърси|търси|провери|покажи)(?:\s+ми)?\s+в(?:ъв)?\s+@?)((?:google\s+)?(?:drive|диск|calendar|календар)|гугъл\s+(?:драйв|диск|календар)|notion|gmail|github|slack|teams|outlook|linear|vercel|supabase|figma|stripe|sentry|pagerduty|contacts|docs|sheets|slides)(?:[\s,:]+([\s\S]*))?$/i;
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

function request(provider, query) {
  if (/^(?:изпрати|изпращай|напиши|редактирай|добави|запиши|запази|създай|преименувай|качи|публикувай|премахни|изтрий|промени|send|create|upload|delete|update|rename|post|draft|write)(?:$|\s|[.:])/i.test(query))
    return {reply:'Тези команди са само за преглед. Няма направени промени или изпратени съобщения.'};
  const q = query.replace(/^(?:потърси|намери|търси|search)(?:\s+|$)/i,'').trim();
  if (!['drive','gmail','notion','calendar','github'].includes(provider)) return {op:'list',args:{q}};
  if (provider === 'calendar') {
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
    if (provider==='calendar') return prefix+[eventDate(v.start),plain(v.summary)||'Събитие',plain(v.location)].filter(Boolean).join(' · ');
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
  if(out?.reply && /(?:[a-z][\w+.-]*:\/|\/\/|^www\.)/i.test(text))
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
    let provider = /drive|диск|драйв/i.test(which)?'drive':/calendar|календар/i.test(which)?'calendar':which.toLowerCase();
    if (query.length>512 || /[\r\n\0]/.test(query)) return {reply:'Използвай един ред с до 512 знака.'};
    const type={docs:'document',sheets:'spreadsheet',slides:'presentation'}[provider];
    if(type)provider='drive';
    const req=request(provider,query.trim());
    if(type && req.op==='search')req.args.q+=" and mimeType = 'application/vnd.google-apps."+type+"'";
    if (req.reply) return req;
    const token=await ctx.token();
    if (!current()) return {};
    if (!token) return {reply:'Влез отново в CRM.'};
    const response=await fetch('/api/tools?action=connector_exec',{
      method:'POST',mode:'same-origin',cache:'no-store',redirect:'error',signal,
      headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
      body:JSON.stringify({provider,op:req.op,args:req.args})
    });
    const data=await response.json().catch(()=>null);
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
