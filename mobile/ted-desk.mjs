/* Тед в CRM · вграден и разгънат режим. Частният Dot никога не използва
   общия контролер за изпращане, кеш, споделена памет или външни агенти. */
import { dotSkills, runDotSkill } from './ted-skills.mjs?v=26d1';
export function mount(bridge) {
  const {win,foot,list,menu,fab,token,fmt,esc,plain,fileData,tedImages,api,BOT,prefs,VOICES,STYLES,
    inCrmPath,savePrefs,previewVoice,loadModels,curModel,n8nModelName,chatSkill,n8nSkill,gptSkill,
    homeSkill,setSkill,openTedTool,setMode,MODES,openUi,embedded,skills,stopAll,followChat}=bridge;
  let skill=bridge.skill;
  const paths={
    x:'M6 6l12 12M6 18 18 6', menu:'M3 7h18M3 16h11', sidebar:'M3 6q0-2 2-2h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2zM9 4v16',
    expand:'M9 4H4v5m11-5h5v5M4 15v5h5m6 0h5v-5M4 4l5 5m11-5-5 5M4 20l5-5m6 0 5 5',
    shrink:'M4 9h5V4m6 0v5h5M9 20v-5H4m16 0h-5v5M4 4l5 5m11-5-5 5M4 20l5-5m6 0 5 5',
    new:'M11 4H6a3 3 0 0 0-3 3v11a3 3 0 0 0 3 3h11a3 3 0 0 0 3-3v-5M18 3l3 3-10 10-4 1 1-4Z',
    edit:'M16 5l3 3m-16 13 1-5L17 3Q19 1 21 5L8 20Z',check:'M4 12l5 5 11-11',down:'m6 10 6 6 6-6',right:'m10 6 6 6-6 6',
    more:'M5 4a3 3 0 1 0 .1 0m13 0a3 3 0 1 0 .1 0M5 15a3 3 0 1 0 .1 0m13 0a3 3 0 1 0 .1 0',
    options:'M5 12h.2M12 12h.2M19 12h.2',home:'M3 11l9-8 9 8v8a2 2 0 0 1-2 2h-4v-7H9v7H5a2 2 0 0 1-2-2Z',
    search:'M18 10.5A7.5 7.5 0 1 1 3 10.5a7.5 7.5 0 0 1 15 0Zm-2 5.5 5 5',
    plus:'M4 12h16M12 4v16',send:'M12 20V4m-7 7 7-7 7 7',stop:'M6 6h12v12H6z',
    mic:'M9 6a3 3 0 0 1 6 0v6a3 3 0 1 1-6 0V6M5 11a7 7 0 1 0 14 0m-7 7v3',voice:'M3 10v4m4-8v12m5-15v18m5-15v12m4-8v4',
    speaker:'M3 9h4l5-4v14l-5-4H3ZM16 8q4 4 0 8m3-11q7 7 0 14',
    copy:'M9 9h12v12H9zM15 5V3H3v12h2',retry:'M20 9a8 8 0 1 0-1 8m1-14v6h-6',
    archive:'M3 4h18v5H3zM5 9v11h14V9M10 13h4',file:'M5 3h9l5 5v13H5zM14 3v6h5M8 13h8m-8 4h5',
    folder:'M3 6a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v10H3z',library:'M4 4v16M9 4v16m5-15 6 14',
    pin:'M9 3h6v6l4 4v2H5v-2l4-4zM12 15v6',camera:'M3 7h4l2-3h6l2 3h4v13H3zM16 13a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
    image:'M3 4h18v16H3zM3 17l6-6 5 5 3-3 4 4M16 8h.1',
    settings:'M3 7h5m5 0h8M3 17h10m5 0h3M8 7a2.5 2.5 0 1 1 5 0 2.5 2.5 0 1 1-5 0m5 10a2.5 2.5 0 1 1 5 0 2.5 2.5 0 1 1-5 0',
    user:'M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM4 21q0-7 8-7t8 7',
    temporary:'M12 3a9 9 0 0 1 0 18M8 4 6 5m-2 3-1 3m0 4 1 2-1 4 5-1M12 8v4l3 2',
    clock:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2',
    activity:'M2 12h5l3-9 4 18 3-9h5',task:'M4 6l2 2 4-4m3 2h8M4 16l2 2 4-4m3 2h8',
    share:'M12 16V3L7 8m5-5 5 5M5 11H3v10h18V11h-2',download:'M12 3v13l5-5m-5 5-5-5m-3 6v4h16v-4',
    trash:'M3 6h18M9 6V3h6v3m-10 0 1 15h12l1-15m-9 4v7m4-7v7',
    tools:'M12 3l2.4 6.6L21 12l-6.6 2.4L12 21l-2.4-6.6L3 12l6.6-2.4Z',
    chat:'M20 11a8 8 0 0 1-8 8H9l-6 2 1.6-5A9 9 0 1 1 20 11Z',lock:'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3M12 14v3',
    branch:'M6 7v10M6 7a2 2 0 1 1 0-4 2 2 0 1 1 0 4Zm0 14a2 2 0 1 1 0-4 2 2 0 1 1 0 4ZM6 16c10 0 12-4 12-9m0 0a2 2 0 1 1 0-4 2 2 0 1 1 0 4Z'
  };
  const icon=n=>'<svg class="tg-icon" aria-hidden="true" viewBox="0 0 24 24" fill="'+(n==='stop'?'currentColor':'none')+'" stroke="currentColor" stroke-width="'+(n==='options'?3.4:1.75)+'" stroke-linecap="round" stroke-linejoin="round"><path d="'+(paths[n]||paths.tools)+'"/></svg>';
  function node(parent,tag,cls,text){const n=document.createElement(tag);n.className=cls||'';if(text!=null)n.textContent=text;parent?.append(n);return n}
  function btn(parent,key,name,action,cls='tg-btn',view=''){
    const b=node(parent,'button',cls);b.type='button';b.title=name;b.setAttribute('aria-label',name);
    if(view)b.dataset.view=view;if(key)b.innerHTML=icon(key);b.onclick=action;return b
  }
  function row(parent,key,label,action,note='',view=''){
    const b=btn(parent,key,label,action,'tg-row',view);
    const copy=node(b,'span','tg-row-text');node(copy,'span','',label);
    if(note)node(copy,'small','',note);return b
  }
  const uuid=()=>crypto.randomUUID();
  const el=(x,s)=>x.querySelector(s);
  function fresh(projectId=''){return {id:uuid(),title:'Нов чат',projectId,at:Date.now(),messages:[]}}
  const roles=['🌙','🌊','🌿','🦊','🐼','🦉','🐳','🐺'];
  function avatar(profile){
    return profile&&roles.includes(profile.avatar)?'<span class="tg-portrait">'+profile.avatar+'</span>':'<img class="tg-portrait" src="'+esc(BOT)+'" alt="">'
  }


/* Панел на Тед. Профилът и общите опции използват същите хранилища като чата. */
function tgSettings(root, ctx, section) {
  const custom = ctx.custom;
  const sections = [
    ['general','Общи','M4 7h8m4 0h4M4 17h3m4 0h9M16 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0ZM11 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0Z'],
    ['personalization','Персонализация','M4 21v-2a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v2M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0Z'],
    ['voice','Глас','M3 11v2m4-6v10m5-14v18m5-14v10m4-6v2'],
    ['data','Контроли за данните','M12 3 4 6v6q0 5 8 10 8-5 8-10V6ZM9 12l2 2 4-4'],
    ['memory','Памет','M5 4h13a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-5 3V5Zm3 5h8m-8 4h5'],
    ['apps','Свързани приложения','M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z']
  ];
  const aliases = { personal:'personalization', customize:'personalization', memories:'memory', connectors:'apps', applications:'apps', controls:'data' };
  const views = { general, personalization, voice, data, memory, apps };
  const memoryPath = '/api/assistant?action=memories';
  let request;
  function node(tag, name, text) {
    const n = document.createElement(tag);
    if (name) n.className = 'tgs-'+name;
    if (text != null) n.textContent = text;
    return n;
  }
  function button(label, fn, name='button') {
    const b = node('button',name,label);
    b.type = 'button';
    b.onclick = fn;
    return b;
  }
  const shell = node('div','shell');
  const layout = node('div','layout');
  const nav = node('nav','nav');
  nav.setAttribute('aria-label','Раздели на настройките');
  const pane = node('section','pane');
  root.replaceChildren(shell);
  shell.append(layout);
  layout.append(nav,pane);
  for (const [key,label,path] of sections) {
    const b = button(null,()=>show(key),'tab');
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns,'svg');
    const p = document.createElementNS(ns,'path');
    p.setAttribute('d',path);
    svg.setAttribute('viewBox','0 0 24 24');
    svg.setAttribute('aria-hidden','true');
    svg.append(p);
    b.append(svg);
    const short = {data:'Данни',apps:'Приложения'}[key];
    if (short) {
      b.setAttribute('aria-label',label);
      b.append(node('span','long',label),node('span','short',short));
    } else b.append(label);
    b.dataset.tgsSection = key;
    nav.append(b);
  }
  function show(key) {
    request?.abort();
    const [active,label] = sections.find(s => s[0]===key) || sections[0];
    for (const b of nav.children) b.setAttribute('aria-pressed',String(b.dataset.tgsSection===active));
    pane.replaceChildren(node('h3','heading',label));
    views[active]();
    root.scrollTop = 0;
  }
  function row(title, detail, control, label=false) {
    const line = node(label?'label':'div','row');
    const copy = node('span','copy',title);
    if (detail) copy.append(node('small','hint',detail));
    line.append(copy,control);
    pane.append(line);
  }
  function toggle(title, detail, on, change) {
    const input = node('input','switch');
    input.type = 'checkbox';
    input.setAttribute('role','switch');
    input.checked = !!on;
    input.onchange = () => change(input.checked);
    row(title,detail,input,true);
  }
  function field(text,control) {
    const label = node('label','field',text);
    label.append(control);
    pane.append(label);
  }
  function choices(entries,value,change) {
    const select = node('select','input');
    for (const [key,label] of entries) select.add(new Option(label,key));
    if (entries.some(([v])=>v===value)) select.value = value;
    select.onchange = ()=>change(select.value);
    return select;
  }
  function customValue(key,value) {
    custom[key] = value;
    ctx.save();
  }
  function preference(key,value) {
    prefs[key] = value;
    savePrefs();
  }
  function general() {
    const model = inCrmPath() && skill===n8nSkill ? n8nModelName() : curModel()?.name;
    row('Модел',model,button('Избери',()=>ctx.legacy('model')));
    toggle('По-едър текст','Увеличава буквите в чата.',custom.big,v=>customValue('big',v));
    toggle('Плътен фон','Намалява прозрачността на панелите.',custom.solid,v=>customValue('solid',v));
    const slider = node('input','slider');
    slider.type = 'range';
    slider.min = '0'; slider.max = '90'; slider.step = '1';
    slider.value = Math.round((custom.bgDim ?? .4)*100);
    const value = node('output','value',slider.value+'%');
    const group = node('span','range');
    group.append(slider,value);
    slider.oninput = () => {
      value.textContent = slider.value+'%';
      customValue('bgDim',Number(slider.value)/100);
    };
    row('Затъмняване на фона','',group,true);
    toggle('Изпращане с Enter','Shift + Enter за нов ред.',prefs.enterSend,v=>preference('enterSend',v));
    toggle('Показвай действията на Тед','Виж кои действия са изпълнени в CRM.',prefs.showActions,v=>preference('showActions',v));
    if (inCrmPath()) row('Тед на други устройства','Компютър, телефон или таблет.',button('Инсталиране',()=>ctx.legacy('pc')));
  }
  function personalization() {
    const nick = node('input','input');
    nick.type='text'; nick.autocomplete='off'; nick.maxLength=80;
    nick.value=custom.nick || '';
    field('Как да се обръща към теб Тед?',nick);
    const tones=['Кратък и делови','Приятелски','Професионален','Подробен и обяснителен'];
    if (custom.tone && !tones.includes(custom.tone)) tones.push(custom.tone);
    const tone = choices([['','По подразбиране'],...tones.map(t=>[t,t])],custom.tone,()=>{});
    field('Стил на отговорите',tone);
    const notes = node('textarea','input');
    notes.rows=5; notes.maxLength=1500;
    notes.value=custom.instructions || '';
    field('Лични инструкции към Тед',notes);
    const count = node('span','hint');
    function update() { count.textContent = notes.value.length+' / '+notes.maxLength; }
    notes.oninput=update;
    update();
    const actions = node('div','actions');
    actions.append(count,button('Запази',()=>{
      Object.assign(custom,{nick:nick.value.trim(),tone:tone.value,instructions:notes.value.trim()});
      ctx.save();
      ctx.toast('Персонализацията е запазена.');
    },'primary'));
    pane.append(actions);
    row('Памет','Виж какво е запазил Тед от разговорите.',button('Преглед',()=>show('memory')));
  }
  function voice() {
    field('Глас на Тед',choices(VOICES.map(v=>[v.id,v.name]),prefs.voice,v=>preference('voice',v)));
    field('Начин на говорене',choices(STYLES,prefs.style,v=>preference('style',v)));
    field('Четене на глас',choices([['voice','Само след гласов въпрос'],['always','След всеки отговор'],['never','Само при натискане на бутона']],prefs.autoSpeak,v=>preference('autoSpeak',v)));
    row('Чуй избрания глас','',button('Прослушай',e=>previewVoice(prefs.voice,e.currentTarget)));
    row('Гласови настройки','Сравни гласовете на Тед.',button('Отвори',()=>ctx.legacy('voice')));
    row('Диктовка','',button('Настройки',()=>ctx.legacy('dict')));
  }
  function data() {
    row('Архивирани чатове','',button('Отвори',()=>ctx.open('archive')));
    row('Експорт на разговори','',button('Експорт',()=>ctx.open('export')));
    row('Памет','Прегледай или изтрий отделни записи.',button('Управление',()=>show('memory')));
    row('Свързани приложения','',button('Преглед',()=>show('apps')));
  }
  async function api(url, method='GET', signal) {
    const t = await token();
    if (!t) throw new Error('auth');
    const res = await fetch(url,{method,signal,cache:'no-store',headers:{Authorization:'Bearer '+t}});
    if (res.status===401 || res.status===403) throw new Error('auth');
    const body = await res.json();
    if (!res.ok || body?.ok!==true) throw new Error('request');
    return body;
  }
  async function load(box,url,key,render,retry) {
    request?.abort();
    const ctl = request = new AbortController();
    box.replaceChildren(node('p','hint','Зареждане…'));
    try {
      const body = await api(url,'GET',ctl.signal);
      if (ctl.signal.aborted || !root.contains(box)) return;
      if (!Array.isArray(body[key])) throw new Error('invalid');
      box.replaceChildren();
      render(body[key]);
    } catch (e) {
      if (ctl.signal.aborted || !root.contains(box)) return;
      box.replaceChildren(node('p','hint',e.message==='auth'?'Влез в профила си в CRM, за да видиш тези данни.':'Данните не се заредиха.'),button('Опитай отново',retry));
    }
  }
  function memory() {
    const names = {profile:'Профил',fact:'Факт',preference:'Предпочитание',episode:'Събитие',workstream:'Работа'};
    const search = node('form','actions');
    const input = node('input','input');
    input.type='search'; input.placeholder='Търси в паметта'; input.maxLength=200;
    input.setAttribute('aria-label','Търси в паметта');
    const submit = button('Търси',null);
    submit.type = 'submit';
    search.append(input,submit);
    const box = node('div','results');
    box.setAttribute('aria-live','polite');
    pane.append(search,box);
    function refresh() {
      const query = input.value.trim();
      load(box,memoryPath+'&limit=80'+(query?'&q='+encodeURIComponent(query):''),'memories',rows=>{
        if (!rows.length) box.append(node('p','hint',query?'Няма намерени записи.':'Тед все още няма запазени спомени.'));
        for (const m of rows) {
          const article = node('article','item');
          const date = new Date(m.created_at || m.at);
          const meta = [names[m.kind] || 'Запис',isNaN(date)?'':date.toLocaleDateString('bg-BG')].filter(Boolean).join(' · ');
          article.append(node('small','hint',meta),node('p','text',m.content || m.text));
          if (m.id) article.append(button('Изтрий',async e=>{
            if (!window.confirm('Да изтрия ли този запис от паметта на Тед? Това действие е необратимо.')) return;
            const b=e.currentTarget;
            b.disabled=true;
            try {
              await api(memoryPath+'&id='+encodeURIComponent(m.id),'DELETE');
              if (root.contains(box)) refresh();
              ctx.toast('Записът е изтрит.');
            } catch (_) {
              b.disabled=false;
              ctx.toast('Записът не беше изтрит.');
            }
          },'danger'));
          box.append(article);
        }
        if (rows.length===80) box.append(node('p','hint','Показани са 80 записа. Използвай търсенето за конкретен спомен.'));
      },refresh);
    }
    input.onsearch=()=>{ if (!input.value) refresh(); };
    search.onsubmit=e=>{e.preventDefault();refresh();};
    refresh();
  }
  function apps() {
    const names = {gmail:'Gmail',google:'Google',calendar:'Google Календар',drive:'Google Диск',github:'GitHub',notion:'Notion'};
    const box = node('div','results');
    box.setAttribute('aria-live','polite');
    function refresh() {
      load(box,'/api/tools?action=core_connectors','connected',items=>{
        const connected=items.filter(item=>item?.connected===true && item.provider);
        if (!connected.length) box.append(node('p','hint','Към профила ти няма свързани приложения.'));
        for (const item of connected) {
          const block = node('div','item');
          block.append(node('strong','app',names[item.provider] || item.provider));
          if (Array.isArray(item.scopes) && item.scopes.length) {
            const details = node('details','scopes');
            details.append(node('summary','hint','Разрешения'));
            for (const scope of item.scopes) details.append(node('p','hint',scope));
            block.append(details);
          }
          box.append(block);
        }
      },refresh);
    }
    row('Връзки с профила ти','',button('Обнови',refresh));
    pane.append(box);
    refresh();
  }
  show(aliases[section] || section);
}

  // Dot използва текущия профил на Тед. Четенето на статус не стартира задача.
  function tdaNode(parent,tag,cls,text) {
    const node=document.createElement(tag);
    if(cls) node.className='tda-'+cls;
    if(text!=null) node.textContent=String(text);
    parent.append(node);
    return node;
  }
  function tdaButton(parent,text,run,style) {
    const b=tdaNode(parent,'button','button',text);
    b.type='button';
    if(style) b.classList.add('tda-'+style);
    b.addEventListener('click',run);
    return b;
  }
  function tdaTime(t,zone) {
    if(!t || !Number.isFinite(+new Date(t))) return '';
    try {
      return new Date(t).toLocaleString('bg-BG',{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',timeZone:zone||'Europe/Sofia'});
    } catch(_) { return ''; }
  }
  function tdaStatus(state) {
    const names={running:'В ход',pending:'Изчаква',stopped:'Спряна',done:'Готова',error:'Грешка'};
    return Object.hasOwn(names,state) ? names[state] : 'Няма статус';
  }
  function tdaError(code) {
    const messages={auth:'Влез отново в личния си профил.',forbidden:'Профилът няма достъп до този график.',
      recheck:'Обнови списъка и провери промяната, преди да опиташ пак.'};
    return Object.hasOwn(messages,code) ? messages[code] : 'Услугата за графици временно не е достъпна.';
  }
  // Достъп по owner_id, с повторна проверка при връщане на асинхронен резултат.
  async function tdaSchedules(ctx,op,values) {
    if(!ctx.userKey || !ctx.isOwner()) throw new Error('auth');
    if(!ctx.db) throw new Error('unavailable');
    const runs=op==='runs';
    const table=ctx.db.from(runs?'nd_dot_runs':'nd_dot_schedules');
    const fields=runs?'id,owner_id,schedule_id,title,result,created_at':'id,owner_id,title,kind,at_time,cadence,starts_on,enabled,last_run,created_at';
    let query;
    if(op==='create') query=table.insert({...values,owner_id:ctx.userKey}).select(fields);
    else if(op==='toggle') query=table.update({enabled:values.enabled}).eq('id',values.id).eq('owner_id',ctx.userKey).select(fields);
    else {
      query=table.select(fields).eq('owner_id',ctx.userKey).order('created_at',{ascending:false});
      if(runs) query=query.limit(5);
    }
    const {data,error}=await query;
    if(!ctx.isOwner()) throw new Error('auth');
    if(error || !Array.isArray(data)) throw new Error(error?.code==='42501'?'forbidden':'unavailable');
    if(data.some(r=>!r?.id || r.owner_id!==ctx.userKey)) throw new Error('forbidden');
    if(op==='create' && data.length!==1 || op==='toggle' && (data.length!==1 || data[0].id!==values.id || data[0].enabled!==values.enabled)) throw new Error('recheck');
    return data;
  }
  function tdaResults(page,ctx) {
    const {box,row}=tdaSection(page,'Последни резултати');
    const list=tdaNode(box,'div','stack');
    async function load() {
      list.replaceChildren();tdaMessage(list,'Зареждане…');
      refresh.disabled=true;
      try {
        const rows=await tdaSchedules(ctx,'runs');
        list.replaceChildren();
        if(!rows.length) tdaMessage(list,'Още няма резултати от личния ти график.');
        rows.forEach(r=>{
          const item=tdaNode(list,'article','item');
          tdaNode(item,'span','muted',tdaTime(r.created_at));
          tdaNode(item,'strong','title',r.title);
          if(r.result) tdaNode(item,'div','text',r.result);
          const controls=tdaNode(item,'div','buttons');
          tdaButton(controls,'Виж в чата',()=>{if(ctx.isOwner()) ctx.chat([r.title,r.result].filter(Boolean).join('\n'));});
        });
      } catch(e) {list.replaceChildren();tdaMessage(list,tdaError(e.message),true);}
      finally {refresh.disabled=false;}
    }
    const refresh=tdaButton(row,'Обнови',load);
    load();
  }
  function tdaSection(parent,title) {
    const box=tdaNode(parent,'section','box');
    const row=tdaNode(box,'div','row');
    tdaNode(row,'h3','heading',title);
    return {box,row};
  }
  function tdaMessage(box,text,bad) {
    const p=tdaNode(box,'div',bad?'alert':'muted',text);
    p.setAttribute('role',bad?'alert':'status');
    return p;
  }
  function tdaLabel(parent,text,kind) {
    const label=tdaNode(parent,'label','field');
    tdaNode(label,'span','field-name',text);
    const input=tdaNode(label,kind,'input');
    input.required=true;
    return input;
  }
  function tdaBusy(root,on) {
    root.querySelectorAll('button,input,textarea,select').forEach(b=>{
      if(on && !b.disabled){ b.disabled=true; b.dataset.tdaBusy='1'; }
      if(!on && b.dataset.tdaBusy){b.disabled=false;delete b.dataset.tdaBusy;}
    });
  }
  function tdaEditor(box,row,buttonLabel,submitLabel) {
    const form=tdaNode(box,'form','item');
    form.hidden=true;
    const toggle=tdaButton(row,buttonLabel,()=>show(form.hidden),'primary');
    toggle.setAttribute('aria-expanded','false');
    const title=tdaLabel(form,'Заглавие','input');
    title.maxLength=120;
    title.pattern='.*\\S.*';
    title.autocomplete='off';
    const fields=tdaNode(form,'div','stack');
    const controls=tdaNode(form,'div','buttons');
    const submit=tdaNode(controls,'button','button',submitLabel);
    submit.classList.add('tda-primary');
    submit.type='submit';
    tdaButton(controls,'Отказ',()=>show(false));
    function show(open) {
      form.hidden=!open;
      toggle.setAttribute('aria-expanded',String(open));
      if(open) title.focus();
      else {form.reset();toggle.focus();}
    }
    return {form,fields,title,toggle,show};
  }
  function tdaPrivateView(root,source) {
    const owner=source.userKey;
    const valid=()=>!!owner && source.userKey===owner && source.isOwner();
    if(!valid()) {tdaMessage(tdaNode(root,'div','page'),tdaError('auth'),true);return null;}
    return {...source,isOwner:valid};
  }
  function dotActivity(root,source) {
    const ctx=tdaPrivateView(root,source);
    if(!ctx) return;
    const page=tdaNode(root,'div','page');
    const {box,row}=tdaSection(page,'Моите задачи');
    const editor=tdaEditor(box,row,'Нова задача','Добави');
    const notes=tdaLabel(editor.fields,'Указания за Dot (по избор)','textarea');
    notes.maxLength=4000;
    notes.required=false;
    const due=tdaLabel(editor.fields,'Срок (по избор)','input');
    due.type='date';due.required=false;
    const bar=tdaNode(box,'div','row');
    const count=tdaNode(bar,'span','muted');
    count.setAttribute('role','status');
    tdaButton(bar,'Рутинни задачи',()=>ctx.open('routines'));
    const list=tdaNode(box,'div','stack');
    async function change(target,fn) {
      if(!ctx.isOwner()) {page.remove();return false;}
      tdaBusy(target,true);
      try {
        const res=await fn();
        if(!ctx.isOwner()) {page.remove();return false;}
        if(res===false || res?.ok===false) throw new Error();
        render();
        return true;
      } catch(_) {
        ctx.toast('Промяната не е потвърдена. Провери задачата.');
        return false;
      } finally {tdaBusy(target,false);}
    }
    editor.form.onsubmit=async e=>{
      e.preventDefault();
      const title=editor.title.value.trim();
      if(!title) {editor.title.focus();return;}
      if(await change(editor.form,()=>ctx.addTask({title,notes:notes.value.trim(),due:due.value}))) editor.show(false);
    };
    function render() {
      const tasks=ctx.tasks().slice();
      const order={running:0,pending:1,error:2,stopped:3,done:4};
      tasks.sort((a,b)=>(order[a.state]??5)-(order[b.state]??5) || +new Date(b.at)-new Date(a.at));
      count.textContent='В ход · '+tasks.filter(t=>t.state==='running').length+'   /   Чакат · '+tasks.filter(t=>t.state==='pending').length;
      list.replaceChildren();
      if(!tasks.length) {
        const empty=tdaNode(list,'div','item');
        tdaNode(empty,'strong','title','Още нямаш задачи');
        tdaMessage(empty,'Добави задача тук или я опиши в личния чат с Dot.');
        tdaButton(empty,'Към чата',()=>ctx.chat(''));
      }
      for(const task of tasks) {
        const card=tdaNode(list,'article','item');
        const head=tdaNode(card,'div','row');
        const status=tdaNode(head,'span','badge',tdaStatus(task.state));
        status.dataset.state=task.state;
        tdaNode(head,'span','muted',tdaTime(task.at));
        tdaNode(card,'strong','title',task.title);
        if(task.notes) tdaNode(card,'div','text',task.notes);
        if(task.due) {
          const overdue=task.state!=='done' && task.due<new Date().toLocaleDateString('sv-SE',{timeZone:'Europe/Sofia'});
          tdaNode(card,'span',overdue?'alert':'muted','Срок до '+String(task.due).split('-').reverse().join('.'));
        }
        const events=Array.isArray(task.events)?task.events.slice():[];
        if(events.length) {
          const detail=tdaNode(card,'details','details');
          tdaNode(detail,'summary','summary','Хронология · '+events.length);
          const timeline=tdaNode(detail,'ol','timeline');
          events.sort((a,b)=>+new Date(a.at)-new Date(b.at));
          for(const event of events) {
            const item=tdaNode(timeline,'li','step');
            tdaNode(item,'span','muted',tdaTime(event.at));
            tdaNode(item,'div','text',event.text);
          }
        }
        const buttons=tdaNode(card,'div','buttons');
        const text=[task.title,task.notes,task.due?'Срок до '+task.due:''].filter(Boolean).join('\n');
        const draft=prefix=>{if(ctx.isOwner()) ctx.chat(prefix+'\n'+text,task.id);};
        if(task.state==='running') {
          tdaButton(buttons,'Спри',()=>change(buttons,()=>ctx.stop(task.id)),'danger');
          tdaButton(buttons,'Дай насоки',()=>draft('Допълнителни указания по задачата'));
        } else if(task.state==='done') {
          tdaButton(buttons,'Отвори отново',()=>change(buttons,()=>ctx.update(task.id,'pending','Задачата е отворена отново.')));
        } else {
          const start=task.state==='pending';
          tdaButton(buttons,start?'Изпълни в чата':'Продължи в чата',()=>draft(start?'Изпълни задачата':'Продължи работата по задачата'),'primary');
          tdaButton(buttons,'Отбележи като готова',()=>change(buttons,()=>ctx.update(task.id,'done','Отбелязана като готова.')));
        }
      }
    }
    render();
    tdaResults(page,ctx);
  }
  function dotRoutines(root,source,reminder=null) {
    const ctx=tdaPrivateView(root,source);
    if(!ctx) return;
    const page=tdaNode(root,'div','page');
    const {box,row}=tdaSection(page,'Моите рутини');
    const editor=tdaEditor(box,row,'Нова рутина','Създай');
    tdaMessage(editor.fields,'Напомнянето показва въведения текст. Отчетът обобщава личните ти задачи в Dot.');
    const kind=tdaLabel(editor.fields,'Действие','select');
    tdaNode(kind,'option','option','Напомняне').value='reminder';
    tdaNode(kind,'option','option','Отчет за задачите').value='summary';
    editor.title.placeholder='Например „Обади се на клиент“';
    const labels={daily:'Всеки ден',weekdays:'От понеделник до петък',weekly:'Всяка седмица',once:'Еднократно'};
    const freq=tdaLabel(editor.fields,'Повторение','select');
    for(const key of Object.keys(labels)) tdaNode(freq,'option','option',labels[key]).value=key;
    const sofia=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Sofia',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'});
    const start=tdaLabel(editor.fields,'Начална дата','input');
    start.type='date';start.defaultValue=start.min=sofia.format(new Date()).slice(0,10);
    const time=tdaLabel(editor.fields,'Час за София','input');
    time.type='time';time.defaultValue='09:00';
    const hint=tdaMessage(editor.fields,'');
    function describe() {
      const weekly=freq.value==='weekly'?'Всяка седмица в деня от началната дата. ':'';
      hint.textContent=weekly+'Графикът се проверява на всеки 5 минути.';
      const expired=freq.value==='once' && start.value+' '+time.value<sofia.format(new Date());
      time.setCustomValidity(expired?'Избери бъдещ час за еднократното изпълнение.':'');
    }
    [start,time,freq].forEach(field=>field.oninput=describe);
    editor.form.onreset=()=>setTimeout(describe,0);
    describe();
    const bar=tdaNode(box,'div','row');
    const message=tdaMessage(bar,'');
    const refresh=tdaButton(bar,'Обнови',()=>load());
    const list=tdaNode(box,'div','stack');
    let ready=false;
    function notice(text,bad) {
      message.className=bad?'tda-alert':'tda-muted';
      message.textContent=text;
    }
    function render(r) {
      const card=tdaNode(list,'article','item');
      const heading=tdaNode(card,'div','row');
      const paused=!r.enabled, once=r.cadence==='once';
      const done=once && !!r.last_run;
      const status=tdaNode(heading,'span','badge',done?'Изпълнена':paused?'На пауза':'Активна');
      status.dataset.state=done?'done':paused?'stopped':'running';
      tdaNode(heading,'span','muted',r.kind==='summary'?'Отчет за задачите':'Напомняне');
      tdaNode(card,'strong','title',r.title);
      const date=val=>String(val).split('-').reverse().join('.');
      const when=r.cadence==='weekly'?'Всяка седмица · '+new Date(r.starts_on+'T12:00:00').toLocaleString('bg-BG',{weekday:'long'}):labels[r.cadence];
      tdaNode(card,'div','text',when+' · '+String(r.at_time).slice(0,5)+' · София');
      tdaNode(card,'div','muted',(once?'Дата · ':'Начало · ')+date(r.starts_on)+(r.last_run?' / Последно · '+date(r.last_run):''));
      const buttons=tdaNode(card,'div','buttons');
      if(!done) tdaButton(buttons,paused?'Възобнови':'Пауза',()=>load('toggle',{id:r.id,enabled:paused}));
      tdaButton(buttons,'Виж в чата',()=>{if(ctx.isOwner()) ctx.chat(r.title);});
    }
    async function load(action,params) {
      if(refresh.disabled) return;
      tdaBusy(box,true);
      notice(action?'Записване…':'Проверявам графика…');
      let changed;
      try {
        if(action) [changed]=await tdaSchedules(ctx,action,params);
        const routines=await tdaSchedules(ctx,'list');
        ready=true;
        list.replaceChildren();
        routines.forEach(render);
        if(changed && !routines.some(r=>r.id===changed.id && r.enabled===changed.enabled)) throw new Error('recheck');
        if(action==='create') editor.show(false);
        notice(routines.length?'Общо · '+routines.length:'Още нямаш рутини.');
        if(action) ctx.toast(action==='create'?'Рутината е добавена.':params.enabled?'Рутината е възобновена.':'Рутината е на пауза.');
      } catch(e) {
        if(!action || ['auth','forbidden'].includes(e.message)) {ready=false;list.replaceChildren();}
        notice((action?'Промяната не е потвърдена. ':'Не успях да заредя рутините. ')+tdaError(changed?'recheck':e.message),true);
      } finally {
        tdaBusy(box,false);
        editor.toggle.disabled=!ready;
        if(!ready) {editor.form.hidden=true;editor.toggle.setAttribute('aria-expanded','false');}
      }
    }
    editor.form.onsubmit=e=>{
      e.preventDefault();
      describe();
      if(!editor.form.reportValidity()) return;
      const title=editor.title.value.trim();
      if(!title){editor.title.focus();return;}
      load('create',{title,kind:kind.value,at_time:time.value,cadence:freq.value,starts_on:start.value});
    };
    load().then(()=>{
      if(ready && reminder!==null && editor.form.isConnected && ctx.isOwner()){
        editor.title.value=String(reminder).slice(0,editor.title.maxLength>0?editor.title.maxLength:160);
        freq.value='once';describe();editor.show(true)
      }
    });
    tdaResults(page,ctx);
  }

/* Частни файлове на Dot. Името е и в ключа за съвместимост с list() без user_metadata. */
function tgLibrary(root, ctx, projectId) {
  const box=document.createElement('section');
  box.className='tgl-library';
  root.replaceChildren(box);
  const uid=ctx.userKey, max=20*1024*1024;
  const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
  let disposed=false, previewUrl='',sessionListener;
  const current=()=>!disposed && root.contains(box) && ctx.userKey===uid && uuid.test(uid) && ctx.isOwner();
  const el=(parent,tag,cls,label)=>{
    const node=document.createElement(tag);
    node.className='tgl-'+cls;
    if(label!=null) node.textContent=label;
    parent.append(node);
    return node;
  };
  if(!current() || !ctx.db?.storage) {
    el(box,'p','empty','Влез в личния си профил в Dot, за да отвориш файловете си.');
    return;
  }
  const store=ctx.db.storage.from('nd-dot-files');
  // Освобождаваме файловете и при затваряне на модала или смяна на профила.
  const lifecycle=new MutationObserver(()=>{
    if(!box.isConnected || !current()) dispose();
  });
  lifecycle.observe(document.body,{childList:true,subtree:true});
  function dispose() {
    if(disposed) return;
    disposed=true;
    lifecycle.disconnect();
    sessionListener?.unsubscribe();
    if(previewUrl) URL.revokeObjectURL(previewUrl);
    box.replaceChildren();
  }
  sessionListener=ctx.db.auth?.onAuthStateChange?.((event,session)=>{
    if(event==='SIGNED_OUT' || (session?.user?.id && session.user.id!==uid)) queueMicrotask(dispose);
  })?.data?.subscription;
  const projects=new Map(ctx.projects().filter(p=>uuid.test(p.id)).map(p=>[p.id,p.title]));
  const title=id=>id==='inbox'?'Без проект':projects.get(id)||'Архивиран проект';
  const types={jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',webp:'image/webp',pdf:'application/pdf',
    txt:'text/plain',md:'text/markdown',csv:'text/csv'};
  const glyphs={
    upload:'M4 16v4h16v-4M12 16V4m-5 5 5-5 5 5',
    save:'M4 16v4h16v-4M12 4v12m-5-5 5 5 5-5',
    photo:'M3 4h18v16H3zM3 17l5-5 4 4 4-5 5 6M10 8a1 1 0 1 1-2 0 1 1 0 0 1 2 0',
    file:'M5 3h9l5 5v13H5zM14 3v6h5M9 13h6m-6 4h4',
    remove:'M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15m-8 5v6m4-6v6',
    plus:'M12 5v14M5 12h14', search:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5 6 6',
    back:'M20 12H4m7-7-7 7 7 7', refresh:'M20 4v6h-6M4 20v-6h6M20 10a8 8 0 0 0-15-2M4 14a8 8 0 0 0 15 2',
    attach:'M20 12l-8 8a6 6 0 0 1-8-8l9-9a4 4 0 1 1 6 6l-9 9a2 2 0 0 1-3-3l8-8'
  };
  function icon(parent,name) {
    const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),p=document.createElementNS(ns,'path');
    svg.setAttribute('viewBox','0 0 24 24');
    svg.setAttribute('aria-hidden','true');
    p.setAttribute('d',glyphs[name]);
    svg.append(p);parent.prepend(svg);
  }
  function button(parent,label,run,cls='btn',sign,compact=false) {
    const btn=el(parent,'button',cls,compact?null:label);
    btn.type='button';btn.title=label;btn.setAttribute('aria-label',label);
    if(sign) icon(btn,sign);
    btn.onclick=()=>{if(current() && !busy) run();};
    return btn;
  }
  const encode=name=>btoa(String.fromCharCode(...new TextEncoder().encode(name)))
    .replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
  const clean=name=>String(name||'').replace(/[\\/\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,'_').trim();
  function record(id,r) {
    // Ключът се изгражда от текущия профил. Не използваме външни пътища или URL.
    const match=/^([\da-f-]{36})(?:\.([\w-]{1,840}))?\.([a-z0-9]{1,12})$/i.exec(r.name);
    if(!match || !uuid.test(match[1])) return;
    let name=r.user_metadata?.name || r.userMetadata?.name;
    if(!name && match[2]) try {
      name=new TextDecoder('utf-8',{fatal:true}).decode(Uint8Array.from(atob(match[2].replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0)));
    } catch(_) {}
    const ext=match[3].toLowerCase(),mime=Object.hasOwn(types,ext)?types[ext]:'';
    const photo=/^(jpe?g|png|webp|heic|heif|avif|gif|bmp|tiff?)$/.test(ext);
    return {id,path:uid+'/'+id+'/'+r.name,name:clean(name)||r.name,ext,mime,photo,
      size:Number(r.metadata?.size),time:Date.parse(r.created_at||r.updated_at)||0};
  }
  let files=[],filter='all',busy=false;
  const controls=el(box,'div','controls'),row=el(controls,'div','tools');
  const select=el(row,'select','select');
  select.setAttribute('aria-label','Проект');
  select.add(new Option('Всички проекти',''));
  select.add(new Option(title('inbox'),'inbox'));
  for(const [id] of projects) select.add(new Option(title(id),id));
  select.value=projects.has(projectId)||projectId==='inbox'?projectId:'';
  button(row,'Нов проект',()=>ctx.newProject(),'btn','plus');
  const input=el(row,'input','input');
  input.type='file';input.multiple=true;input.hidden=true;
  button(row,'Качи файл',()=>input.click(),'primary','upload');
  const tip=el(controls,'p','hint');
  const find=el(controls,'div','find');
  icon(find,'search');
  const search=el(find,'input','search');
  search.type='search';search.placeholder='Търси файлове';search.setAttribute('aria-label',search.placeholder);
  const tabs=el(controls,'div','filters');
  for(const [key,label] of [['all','Всички'],['images','Снимки'],['docs','Документи']]){
    const tab=button(tabs,label,()=>{filter=key;render();},'tab');
    tab.dataset.filter=key;
  }
  button(tabs,'Обнови списъка',load,'btn','refresh',true);
  const status=el(controls,'div','status');
  status.setAttribute('role','status');
  const list=el(box,'div','list'),preview=el(box,'div','preview');
  preview.hidden=true;
  select.onchange=()=>{if(current()) load();};
  search.oninput=()=>{if(current()) render();};
  input.onchange=()=>{const picked=Array.from(input.files);input.value='';if(picked.length && !busy && current()) upload(picked);};

  function lock(value,message='') {
    busy=value;
    box.setAttribute('aria-busy',String(value));
    box.querySelectorAll('button,input,select').forEach(b=>b.disabled=value);
    status.textContent=message;
  }
  async function entries(path) {
    const rows=[];
    for(let offset=0; ;offset+=100) {
      if(!current()) throw Error();
      const {data,error}=await store.list(path,{limit:100,offset,sortBy:{column:'name',order:'asc'}});
      if(error || !Array.isArray(data)) throw Error();
      rows.push(...data);
      if(data.length<100) return rows;
    }
  }
  async function load() {
    lock(true,'Зареждам файловете…');
    list.replaceChildren();files=[];
    tip.textContent='Само за теб · до 20 МБ на файл'+(!select.value?' · Качваш в „Без проект“':'');
    try {
      const ids=select.value?[select.value]:(await entries(uid)).map(r=>r.name);
      const queue=ids.filter(id=>id==='inbox'||uuid.test(id)),collected=[];
      async function worker() {
        while(queue.length) {
          const id=queue.shift(),rows=await entries(uid+'/'+id);
          for(const row of rows) {const f=record(id,row); if(f) collected.push(f);}
        }
      }
      await Promise.all(Array.from({length:Math.min(queue.length,4)},worker));
      if(!current()) return;
      files=collected.sort((a,b)=>b.time-a.time);
      lock(false);render();
    } catch(_) {
      lock(false,'Не успях да заредя файловете. Опитай отново.');
      button(list,'Опитай отново',load,'btn','refresh');
    }
  }
  async function upload(batch) {
    const id=select.value||'inbox';
    if(id!=='inbox' && !projects.has(id)) return;
    let done=0,large=0;
    lock(true);
    for(const [i,file] of batch.entries()) {
      if(!current()) return;
      if(file.size>max) {large++;continue;}
      status.textContent='Качвам '+(i+1)+' от '+batch.length+'…';
      try {
        const ext=file.name.match(/\.([a-z0-9]{1,12})$/i)?.[1].toLowerCase()||'bin';
        const code=encode(file.name);
        if(code.length>840 || !code) continue;
        const path=uid+'/'+id+'/'+crypto.randomUUID()+'.'+code+'.'+ext;
        const {error}=await store.upload(path,file,{upsert:false,cacheControl:'0',metadata:{name:file.name}});
        if(!error) done++;
      } catch(_) {}
    }
    if(!current()) return;
    if(done) {search.value='';filter='all';}
    await load();
    if(current()) ctx.toast('Качени файлове: '+done+' от '+batch.length+(large?' · Над 20 МБ: '+large:'')+
      (done+large<batch.length?' · Има неуспешни качвания.':''));
  }
  function render() {
    const query=search.value.toLocaleLowerCase('bg').trim();
    const matches=files.filter(f=>(filter==='all'||(filter==='images')===f.photo) &&
      f.name.toLocaleLowerCase('bg').includes(query));
    for(const b of tabs.querySelectorAll('[data-filter]')) b.setAttribute('aria-pressed',String(b.dataset.filter===filter));
    list.replaceChildren();
    status.textContent=matches.length===1?'1 файл':matches.length+' файла';
    if(!matches.length) {
      const empty=el(list,'div','empty');
      icon(empty,'file');
      el(empty,'strong','heading',files.length?'Няма съвпадения':'Все още няма файлове');
      if(files.length) button(empty,'Изчисти филтрите',()=>{search.value='';filter='all';render();});
      else el(empty,'span','hint','Избери „Качи файл“, за да добавиш първия.');
    }
    for(const f of matches) {
      const item=el(list,'div','file'),head=el(item,'div','info');
      const badge=el(head,'span','badge');
      icon(badge,f.photo?'photo':'file');
      const text=el(head,'div','text');
      const canPreview=f.mime.startsWith('image/')||f.ext==='pdf';
      if(canPreview) button(text,f.name,()=>read(f,'preview'),'name');
      else el(text,'span','name',f.name);
      const size=Number.isFinite(f.size)?(f.size<1048576?Math.ceil(f.size/1024)+' КБ':(f.size/1048576).toFixed(1)+' МБ'):'';
      el(text,'div','meta',[select.value?'':title(f.id),size,f.time?new Date(f.time).toLocaleDateString('bg-BG'):''].filter(Boolean).join(' · '));
      const actions=el(item,'div','actions');
      if(canPreview) button(actions,'Преглед',()=>read(f,'preview'),'btn','search',true);
      if(f.mime) button(actions,'Към Dot',()=>read(f,'attach'),'btn','attach');
      button(actions,'Изтегли',()=>read(f,'download'),'btn','save',true);
      button(actions,'Изтрий',()=>{
        const confirm=el(item,'div','confirm');
        actions.hidden=true;
        el(confirm,'span','question','Да изтрия ли файла завинаги?');
        button(confirm,'Отказ',()=>{confirm.remove();actions.hidden=false;}).focus();
        button(confirm,'Изтрий',()=>remove(f),'danger');
      },'remove','remove',true);
    }
  }
  async function remove(file) {
    lock(true,'Изтривам…');
    try {
      const {error,data}=await store.remove([file.path]);
      if(error || !data?.length) throw Error();
      if(!current()) return;
      files=files.filter(f=>f!==file);
      ctx.toast('Файлът е изтрит.');
    } catch(_) {if(current()) ctx.toast('Не успях да изтрия файла. Обнови списъка.');}
    finally {lock(false);if(current()) render();}
  }
  async function valid(blob,ext) {
    const a=new Uint8Array(await blob.slice(0,512).arrayBuffer()),header=String.fromCharCode(...a);
    if(ext==='pdf') return header.startsWith('%PDF-');
    if(ext==='webp') return header.startsWith('RIFF') && header.slice(8,12)==='WEBP';
    if(ext==='png') return header.startsWith('\x89PNG\r\n\x1a\n');
    if(ext==='jpg'||ext==='jpeg') return header.startsWith('\xff\xd8\xff');
    return !a.includes(0);
  }
  async function read(file,action) {
    lock(true,'Зареждам файла…');
    try {
      const {error,data}=await store.download(file.path);
      if(error || !(data instanceof Blob) || data.size>max) throw Error();
      if(action!=='download' && !await valid(data,file.ext)) throw Error();
      if(!current()) return;
      if(action==='attach') {
        await ctx.attach(new File([data],file.name,{type:file.mime}),file.id==='inbox'?null:file.id);
      } else if(action==='download') {
        const a=el(box,'a','download');
        a.href=URL.createObjectURL(data.slice(0,data.size,'application/octet-stream'));
        a.download=file.name;a.click();a.remove();
        setTimeout(()=>URL.revokeObjectURL(a.href),30000);
      } else show(file,data);
    } catch(_) {if(current()) ctx.toast('Не успях да отворя файла. Провери формата и връзката.');}
    finally {lock(false);if(current()) render();}
  }
  function show(file,blob) {
    previewUrl=URL.createObjectURL(blob.slice(0,blob.size,file.mime));
    const top=root.scrollTop;
    controls.hidden=list.hidden=true;preview.hidden=false;
    const back=button(preview,'Към файловете',()=>{
      preview.replaceChildren();URL.revokeObjectURL(previewUrl);previewUrl='';
      preview.hidden=true;controls.hidden=list.hidden=false;
      root.scrollTop=top;
    },'btn','back');
    el(preview,'strong','heading',file.name);
    const media=el(preview,file.ext==='pdf'?'iframe':'img','media');
    media.title=file.name;media.alt=file.name;media.src=previewUrl;
    root.scrollTop=0;requestAnimationFrame(()=>back.focus({preventScroll:true}));
  }
  load();
}

/* A private view owns its composer, request, recorder and playback. */
function privateThread(root,ctx,thread,temporary) {
  const owner=ctx.userKey;
  const messages=thread.messages;
  const files=[];
  const maxText=100000, maxData=4000000;
  const maxTextError='Съобщението и текстовите файлове надвишават 100 000 знака.';
  let closed=false, turn=null, recording=null, speech=null, input=null;
  const active=()=>!closed && owner===ctx.userKey && ctx.isOwner();
  const current=t=>turn===t && active() && !t.controller.signal.aborted;
  const busy=()=>!!(turn || recording);
  const notify=text=>{if(active()) ctx.toast(text)};
  function node(parent,tag,cls,text) {
    const el=document.createElement(tag);
    if(cls) el.className=cls;
    if(text) el.textContent=text;
    parent.appendChild(el);
    return el;
  }
  function label(button,icon,text) {
    button.setAttribute('aria-label',text);
    button.title=text;
    button.innerHTML=ctx.icon(icon);
  }
  function button(parent,cls,icon,text,action) {
    const b=node(parent,'button',cls);
    b.type='button';
    label(b,icon,text);
    b.onclick=()=>{if(active()) action(b)};
    return b;
  }

  const list=node(root,'div','nda-list tg-transcript');
  list.setAttribute('role','log');
  list.setAttribute('aria-live','polite');
  const foot=node(root,'div','nda-foot');
  const tray=node(foot,'div','nda-files');
  const composer=node(foot,'div','nda-c');
  const plus=button(composer,'att','plus','Прикачи файл',()=>ctx.open('attach'));
  const box=node(composer,'textarea');
  box.rows=1;
  box.placeholder='Съобщение до '+ctx.name+'…';
  box.setAttribute('aria-label','Съобщение до '+ctx.name);
  box.autocomplete='off';
  const mic=button(composer,'mic','mic','Запиши гласово съобщение',record);
  const send=button(composer,'snd','send','Изпрати',()=>turn?stop():submit());

  function controls() {
    box.readOnly=!!recording;
    plus.disabled=busy();
    mic.disabled=!!turn;
    mic.classList.toggle('rec',!!recording);
    mic.setAttribute('aria-pressed',String(!!recording));
    label(mic,recording?'stop':'mic',recording?'Завърши записа':'Запиши гласово съобщение');
    label(send,turn?'stop':'send',turn?'Спри отговора':'Изпрати');
    send.classList.toggle('stop',!!turn);
    send.disabled=!!recording || (!turn && !box.value.trim() && !files.length);
    tray.querySelectorAll('button').forEach(b=>b.disabled=busy());
  }
  function resize() {
    box.style.height='auto';
    box.style.height=Math.min(152,box.scrollHeight+2)+'px';
    send.disabled=!!recording || (!turn && !box.value.trim() && !files.length);
  }
  function draft(text) {
    if(!active() || recording) return;
    box.value=String(text||'');
    resize();
    box.focus({preventScroll:true});
  }
  box.oninput=resize;
  box.onkeydown=e=>{
    if(e.key==='Enter' && !e.shiftKey && !e.isComposing && !busy() && prefs.enterSend!==false) {
      e.preventDefault();
      submit();
    }
  };
  box.onpaste=e=>{
    const incoming=e.clipboardData?.files;
    if(incoming?.length && !busy()) {e.preventDefault();Array.from(incoming).forEach(attach)}
  };

  function mute() {
    if(!speech) return;
    const previous=speech;
    speech=null;
    previous.button.classList.remove('on');
    previous.button.setAttribute('aria-pressed','false');
    window.speechSynthesis?.cancel();
  }
  function speak(text,b) {
    const same=speech?.button===b;
    mute();
    if(same || recording) return;
    const synth=window.speechSynthesis;
    const voice=synth?.getVoices().find(v=>v.localService && /^bg(?:-|_|$)/i.test(v.lang));
    if(!voice || !window.SpeechSynthesisUtterance) return notify('На устройството няма достъпен български глас за четене.');
    const utterance=new SpeechSynthesisUtterance(text.replace(/\*\*/g,''));
    utterance.lang=voice.lang;
    utterance.voice=voice;
    speech={button:b,utterance};
    b.classList.add('on');
    b.setAttribute('aria-pressed','true');
    utterance.onend=utterance.onerror=()=>{
      if(speech?.utterance!==utterance) return;
      speech=null;
      b.classList.remove('on');
      b.setAttribute('aria-pressed','false');
    };
    synth.speak(utterance);
  }
  async function copy(text,b) {
    try {
      await navigator.clipboard.writeText(text);
      if(!active()) return;
      label(b,'check','Копирано');
      setTimeout(()=>{if(active() && b.isConnected) label(b,'copy','Копирай')},1400);
    } catch {notify('Копирането не е разрешено в този браузър.')}
  }

  function display(message,index) {
    const user=message.role==='user';
    const bubble=node(list,'div','nda-m '+(user?'u':'a'));
    const template=document.createElement('template');
    template.innerHTML=ctx.fmt(message.text);
    // Private text must not trigger background image requests to external URLs.
    template.content.querySelectorAll('img').forEach(img=>img.remove());
    template.content.querySelectorAll('a').forEach(a=>{
      if(!a.textContent) a.remove();
      else a.rel='noopener noreferrer';
    });
    bubble.appendChild(template.content);
    const tools=node(bubble,'div','tg-msg-actions');
    button(tools,'','copy','Копирай',b=>copy(message.text,b));
    if(user) {
      button(tools,'','edit','Редактирай',()=>edit(message.text));
    } else {
      button(tools,'nda-say','speaker','Чуй отговора',b=>speak(message.text,b));
      button(tools,'','retry','Опитай отново',()=>retry(index));
    }
    return bubble;
  }
  function edit(text) {
    const clean=text.split('📎 ')[0].trim().replace(/^\(гласово съобщение\)/,'').trim();
    draft(clean);
    if(clean!==text.trim()) notify('Прикачи отново файла или записа и изпрати съобщението.');
  }
  function retry(index) {
    if(busy()) return;
    while(index>=0 && messages[index].role!=='user') index--;
    if(index<0) return notify('Липсва предходно запитване.');
    const text=messages[index].text;
    if(files.length || box.value.trim()) return notify('Изпрати или изчисти текущата чернова преди повторение.');
    if(messages[index].local)return edit(text);
    if(text.includes('📎 ') || text.startsWith('(гласово съобщение)')) return edit(text);
    draft(text);
    submit();
  }
  function tail(){list.scrollTop=list.scrollHeight}
  function show() {
    list.replaceChildren();
    if(!active()) return;
    if(!messages.length) {
      const blank=node(list,'div','tg-empty');
      blank.innerHTML=ctx.avatar();
      node(blank,'b','',ctx.name);
    } else messages.forEach(display);
    tail();
  }

  // The pending File objects live here only. No binary or attached text goes into thread.messages.
  function kind(f) {
    const mime=(f.type||'').split(';')[0].toLowerCase();
    const name=f.name||'';
    if(/^text\/(plain|csv|markdown|x-markdown)$/.test(mime) || /\.(txt|md|csv|markdown)$/i.test(name)) return 'text';
    if(/^audio\/(webm|ogg|mp4|mpeg|mp3|wav|x-wav|aac|m4a|x-m4a|3gpp|flac)$/.test(mime)) return 'audio';
    if(mime==='application/pdf' || /\.pdf$/i.test(name)) return 'pdf';
    if(/^image\//.test(mime) || /\.(jpg|jpeg|png|webp)$/i.test(name)) return 'image';
    return '';
  }
  function showFiles() {
    tray.replaceChildren();
    files.forEach((f,i)=>{
      const item=node(tray,'div','ted-file');
      node(item,'span','',f.name);
      button(item,'','x','Премахни '+f.name,()=>{
        files.splice(i,1);
        showFiles();
      });
    });
    controls();
  }
  function attach(file) {
    if(!active() || busy() || !file) return false;
    const type=kind(file);
    if(!type || !file.size) {notify('Избери снимка, PDF, текстов файл или аудио.');return false}
    if(type==='audio' && files.some(f=>kind(f)==='audio')) {notify('Допуска се само един гласов запис.');return false}
    if((type==='pdf' || type==='image') && files.filter(f=>['image','pdf'].includes(kind(f))).length>=3) {
      notify('Можеш да прикачиш до три снимки или PDF файла.');return false;
    }
    if((type==='text' && file.size>4*maxText) || (['pdf','audio'].includes(type) && file.size>maxData*.75)) {
      notify('Файлът е твърде голям за личен разговор.');return false;
    }
    files.push(file);
    showFiles();
    return true;
  }
  function pick(mode) {
    if(!active() || busy()) return;
    input=document.createElement('input');
    input.type='file';
    input.accept=mode==='files'?'image/*,application/pdf,audio/*,.txt,.csv,.md,.markdown':'image/*';
    input.multiple=mode!=='camera';
    if(mode==='camera') input.setAttribute('capture','environment');
    input.onchange=e=>{
      if(e.target!==input) return;
      Array.from(input.files).forEach(attach);
      input=null;
    };
    input.click();
  }

  function release(r) {
    clearInterval(r.timer);
    r.stream?.getTracks().forEach(track=>track.stop());
    if(recording!==r) return;
    recording=null;
    box.value=r.text;
    box.classList.remove('rec');
    resize();
    controls();
  }
  async function record() {
    if(turn) return;
    if(recording) {
      if(recording.rec?.state==='recording') recording.rec.stop();
      else release(recording);
      return;
    }
    if(files.some(f=>kind(f)==='audio')) return notify('Премахни прикачения запис, преди да започнеш нов.');
    if(!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) return notify('Този браузър не поддържа гласов запис.');
    mute();
    const r=recording={text:box.value};
    box.classList.add('rec');
    box.value='Включвам микрофона…';
    controls();
    try {
      r.stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true}});
      if(recording!==r || !active()) return release(r);
      const pieces=[];
      const rec=r.rec=new MediaRecorder(r.stream);
      rec.ondataavailable=e=>{if(recording===r && e.data.size) pieces.push(e.data)};
      rec.onerror=()=>{if(recording===r){release(r);notify('Записът спря поради грешка.')}};
      rec.onstop=()=>{
        if(recording!==r) return;
        release(r);
        if(!active()) return;
        if(!pieces.length || Date.now()-r.start<550) return notify('Записът е прекалено кратък.');
        const type=(rec.mimeType || pieces[0].type || 'audio/webm').split(';')[0];
        const ext=type==='audio/mp4'?'m4a':type.split('/')[1];
        attach(new File(pieces,'Гласово съобщение.'+ext,{type}));
      };
      rec.start(500);
      r.start=Date.now();
      box.value='● Записвам 0:00';
      r.timer=setInterval(()=>{
        if(!active()) return stop();
        const sec=Math.floor((Date.now()-r.start)/1000);
        box.value='● Записвам '+Math.floor(sec/60)+':'+String(sec%60).padStart(2,'0');
        if(sec>=120 && rec.state==='recording') rec.stop();
      },500);
    } catch {
      const wasCurrent=recording===r;
      release(r);
      if(wasCurrent) notify('Не успях да включа микрофона. Провери разрешението за запис.');
    }
  }

  function save() {
    if(temporary || !active()) return;
    const warn=()=>notify('Личният разговор не беше записан. Провери връзката.');
    try {Promise.resolve(ctx.save()).then(ok=>{if(ok===false) warn()},warn)}
    catch {warn()}
  }
  function update(t,state,text) {
    if(!temporary && active() && t.task!=null) ctx.update(t.task,state,text);
  }
  async function prepare(t,prompt) {
    const media=[];
    let text=prompt, encoded=0;
    if(text.length>maxText) throw Error(maxTextError);
    for(const f of files) {
      const type=kind(f);
      if(type==='text') {
        text+='\n\n[Прикачен файл: '+f.name+']\n'+await f.text();
        if(text.length>maxText) throw Error(maxTextError);
      } else {
        const part=await ctx.fileData(f,true);
        if(!part?.data) throw Error('Файлът не може да бъде прочетен.');
        if((encoded+=part.data.length)>maxData) throw Error('Общият размер след кодиране трябва да е до 4 MB.');
        const mime=type==='pdf'?'application/pdf':part.mime.split(';')[0];
        if(type==='image' && !/^image\/(jpeg|png|webp)$/.test(mime)) throw Error('Избери валидна снимка в JPEG, PNG или WebP.');
        media.push({mime,data:part.data});
      }
      if(!current(t)) return;
    }
    const context=[{role:'user',text,files:media}];
    let room=maxText-text.length;
    for(let i=messages.length-1;i>=0 && context.length<16;i--) {
      const m=messages[i];
      if(m.local) continue;
      if(m.text.length>room) break;
      room-=m.text.length;
      context.unshift({role:m.role,text:m.text});
    }
    while(context[0].role==='assistant') context.shift();
    return context;
  }
  async function submit() {
    const prompt=box.value.trim();
    if(!active() || busy() || (!prompt && !files.length) || !ctx.canSend()) return;
    mute();
    const t=turn={controller:new AbortController()};
    if(!temporary && !files.length && prompt.startsWith('/')){
      let out;
      try{
        out=await runDotSkill(prompt,ctx);
        if(!current(t))return;
        if(out!==null){
          if(box.value.trim()===prompt)box.value='';
          if(out.reply){
            if(!messages.length && thread.title==='Нов чат')thread.title=prompt.slice(0,72);
            messages.push({role:'user',text:prompt,at:Date.now(),local:true},
              {role:'assistant',text:out.reply,at:Date.now(),local:true});
            show();save()
          }
          resize();return
        }
      }catch{notify('Командата не завърши. Провери връзката.');return}
      finally{if(out!==null && turn===t){turn=null;controls()}}
    }
    const model=ctx.model();
    const audio=files.some(f=>kind(f)==='audio');
    const names=files.filter(f=>kind(f)!=='audio').map(f=>'📎 '+f.name);
    const visible=voice=>[voice,prompt,...names].filter(Boolean).join('\n');
    const sent=visible(audio?'(гласово съобщение)':'');
    const showError=text=>{
      if(!current(t)) return;
      update(t,'error',text);
      if(t.user) {
        save();
        t.wait?.remove();
        const error=node(list,'div','nda-m bot',text);
        const tools=node(error,'div','tg-msg-actions');
        button(tools,'','retry','Опитай отново',()=>retry(messages.indexOf(t.user)));
        tail();
      } else notify(text);
    };
    controls();
    try {
      let privateMessages;
      try {privateMessages=await prepare(t,prompt)}
      catch(e) {return showError(e.message)}
      if(!current(t)) return;
      const token=await ctx.token();
      if(!current(t)) return;
      if(!token) return showError('Влез отново в CRM.');
      const payload={action:temporary?'temporary_chat':'dot_chat',ownerId:owner,
        model:model==='n8n'?'':(model||''),privateMessages,personalization:ctx.personal()};
      if(!temporary) t.task=ctx.createTask(sent);
      const autoTitle=!messages.length && !temporary && (!thread.title || thread.title==='Нов чат');
      const firstTitle=sent.replace(/\s+/g,' ').slice(0,72);
      if(autoTitle) thread.title=firstTitle;
      t.user={role:'user',text:sent,at:Date.now()};
      thread.at=t.user.at;
      messages.push(t.user);
      update(t,'running',sent);
      save();
      if(box.value.trim()===prompt) box.value='';
      files.length=0;
      showFiles();
      resize();
      list.querySelector('.tg-empty')?.remove();
      const userBubble=display(t.user,messages.length-1);
      t.wait=node(list,'div','nda-m a wait','Обмислям');
      tail();
      const response=await fetch('/api/assistant',{
        method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},
        cache:'no-store',redirect:'error',signal:t.controller.signal,body:JSON.stringify(payload)
      });
      const result=await response.json();
      if(!current(t)) return;
      if(!response.ok || !result?.ok || result.privateChat!==true || typeof result.text!=='string' || !result.text.trim()) {
        return showError(result?.error || 'Личният разговор е временно недостъпен.');
      }
      if(audio && result.transcript?.trim()) {
        t.user.text=visible(result.transcript.trim());
        if(autoTitle && thread.title===firstTitle) thread.title=t.user.text.replace(/\s+/g,' ').slice(0,72);
        userBubble.replaceWith(display(t.user,messages.indexOf(t.user)));
      }
      const answer={role:'assistant',text:result.text,at:Date.now()};
      thread.at=answer.at;
      messages.push(answer);
      t.wait.remove();
      display(answer,messages.length-1);
      update(t,'done',answer.text);
      save();
      tail();
    } catch {
      showError('Връзката прекъсна. Опитай отново.');
    } finally {
      if(turn===t) {turn=null;controls()}
    }
  }
  function stop() {
    mute();
    if(recording) {
      const r=recording;
      release(r);
      if(r.rec?.state==='recording') r.rec.stop();
    }
    if(!turn) return;
    const t=turn;
    turn=null;
    t.controller.abort();
    t.wait?.remove();
    update(t,'stopped','Заявката е спряна.');
    if(t.user) save();
    controls();
  }
  function destroy() {
    if(closed) return;
    stop();
    closed=true;
    files.length=0;
    input=null;
    box.value='';
    list.remove();
    foot.remove();
  }
  show();
  controls();
  requestAnimationFrame(()=>{if(active()) tail()});
  return {attach,draft,stop,destroy,pick,busy,silence(){
    if(recording)stop();
    mute()
  }};
}


  function personalNotes(){
    const d=dot(), r=panel('Лична памет на Dot',true);
    node(r,'p','tg-muted','Тези бележки са само за твоя Dot. Влизат в контекста на всеки следващ отговор. Не пази пароли или ключове тук.');
    const form=node(r,'form','tg-form'), field=input(form,'Какво да помня?',d.profile.note,'note',6,1200);
    const submit=node(form,'button','tg-primary','Запази');submit.type='submit';
    form.onsubmit=async e=>{
      e.preventDefault();
      if(!principal()||!isDot()||submit.disabled)return;
      const before=d.profile.note;d.profile.note=field.value.trim();submit.disabled=true;
      if(await write('dot')){if(form.isConnected){closePanel();toast('Личната памет е обновена.')}}
      else {d.profile.note=before;submit.disabled=false}
    };
    row(r,'x','Изчисти полето',()=>{field.value='';field.focus()});
  }
  function skillsView(){
    const r=panel('Умения на Dot');r.classList.add('tg-skills');
    node(r,'p','tg-muted','Избери команда, допълни я при нужда и я изпрати. Тези действия се обработват в личния Dot.');
    for(const s of dotSkills)
      row(r,'tools',s.command+' · '+s.title,()=>{
        if(privateBusy()||!principal()||!isDot())return;
        closePanel();controller.draft(s.command+' ')
      },s.hint);
  }
  const shortcuts=[
    ['library','Хранилище','library'],['folder','Проекти','projects'],
    ['image','Изображения','images'],['clock','Рутинни задачи','routines'],
    ['tools','Умения на Dot','skills'],['branch','Приложения','apps'],
    ['activity','Активност на Dot','activity'],['search','Търсене','search'],
    ['lock','Лична памет','notes'],['user','Профил на Dot','profile'],
    ['temporary','Временен чат','temp'],['tools','Инструменти на Тед','tools'],
    ['archive','Архив','archive'],['settings','Настройки','settings'],
    ['new','Нов чат','new'],['download','Изтегли разговорите','export']
  ];
  const pins=()=>Array.from(new Set((chat()?.custom?.pins||[]).filter(key=>shortcuts.some(s=>s[2]===key)))).slice(0,2);
  function pinView(item){
    const [,title,key]=item, saved=pins(), remove=saved.includes(key);
    const r=panel(title,true);
    async function apply(v){
      if(!principal())return;
      const c=chat().custom; c.pins=v;
      if(!await write('chat')){c.pins=saved;return}
      if(r.isConnected)closePanel();changed()
    }
    if(remove)row(r,'x','Откачи от долното меню',()=>apply(saved.filter(k=>k!==key)));
    else if(saved.length<2)row(r,'pin','Закачи в долното меню',()=>apply([...saved,key]));
    else{
      node(r,'p','tg-muted','Избери кой пряк път да смениш.');
      for(const v of saved)row(r,'pin',shortcuts.find(s=>s[2]===v)[1],()=>apply(saved.map(k=>k===v?key:k)))
    }
  }
  function hold(b,item){
    let timer,x,y;
    const stop=()=>clearTimeout(timer);
    b.onpointerdown=e=>{
      if(e.button!==0)return;stop();x=e.clientX;y=e.clientY;
      timer=setTimeout(()=>{if(b.isConnected)pinView(item)},550)
    };
    b.onpointermove=e=>{if(Math.hypot(e.clientX-x,e.clientY-y)>10)stop()};
    b.onpointerup=b.onpointercancel=b.onpointerleave=stop;
    b.oncontextmenu=e=>{e.preventDefault();stop();if(b.isConnected)pinView(item)};
  }
  function drawPins(){
    if(!bottom)return;
    const keys=pins();
    if(bottom.dataset.saved===keys.join(','))return;
    bottom.dataset.saved=keys.join(',');
    bottom.querySelectorAll('.tg-shortcut').forEach(n=>n.remove());
    for(const key of keys){
      const item=shortcuts.find(s=>s[2]===key),[ic,label]=item;
      const b=btn(null,ic,label,()=>open(key),'tg-tab tg-shortcut',key);
      node(b,'span','',label);hold(b,item);
      bottom.insertBefore(b,el(bottom,'[data-view="more"]'));
    }
  }
  function moreView(){
    const r=panel('Още',true);
    win.classList.add('tg-show-more');
    btn(el(dialog,'.tg-bar'),'settings','Настройки на Тед',()=>open('settings'));
    let edit=false;
    const top=node(r,'div','tg-pinbar');
    const tip=node(top,'span','tg-muted','Задръж за закачане');
    const editButton=btn(top,'pin','Редактирай преките пътища',()=>{
      edit=!edit;grid.classList.toggle('tg-editing',edit);
      tip.textContent=edit?'Избери пряк път':'Задръж за закачане';
      editButton.setAttribute('aria-pressed',String(edit));editButton.innerHTML=icon(edit?'check':'pin')
    });
    const grid=node(r,'div','tg-grid');
    for(const item of shortcuts){
      const [ic,name,key]=item;
      const b=row(grid,ic,name,()=>edit?pinView(item):open(key),'',key);
      if(pins().includes(key))b.classList.add('tg-pinned');
      hold(b,item)
    }
    const search=node(dialog,'div','tg-filter');search.innerHTML=icon('search');
    const q=node(search,'input');q.type='search';q.placeholder='Търсене';q.setAttribute('aria-label','Търси инструменти');
    q.oninput=()=>{
      const term=q.value.toLocaleLowerCase('bg').trim();
      for(const b of grid.children)b.hidden=!b.textContent.toLocaleLowerCase('bg').includes(term);
      tip.textContent=Array.from(grid.children).some(b=>!b.hidden)?'Задръж за закачане':'Няма намерен инструмент'
    }
    q.onkeydown=e=>{if(e.key==='Enter')el(grid,'button:not([hidden])')?.click()}
  }



  let owner='',db=null,alive=true,channel='chat',controller,dialog,side,main,header,bottom,pane,cover,notice,notifyTimer;
  let privateRoot,blank,shade,activeProject='',nextTask='',attachment,firstOpen=false,viewId=0;
  let tmp,serial=0;
  const stores={};
  const principal=()=>!!owner&&alive&&window.ND?.user?.id===owner;
  const selected=k=>stores[k]?.data;
  const current=k=>selected(k)?.threads.find(t=>t.id===selected(k)?.current);
  const thread=()=>channel==='temp'?tmp:current(channel);
  const isDot=()=>channel==='dot';
  const chat=()=>selected('chat');
  const dot=()=>selected('dot');
  const nick=()=>chat()?.custom.nick||'Моят профил';
  function toast(msg){
    notice.textContent=msg;notice.hidden=false;clearTimeout(notifyTimer);notifyTimer=setTimeout(()=>notice.hidden=true,4200);
  }
  function cleanMessages(messages){return messages.map(m=>({role:m.role,text:String(m.text||''),at:m.at||Date.now(),files:(m.files||[]).filter(f=>/^data:image\/(?:jpeg|png|webp);base64,/.test(f.preview||'')).slice(0,3)}))}
  async function loadSpace(k){
    if(!principal())throw Error('auth');
    if(stores[k]?.loading)return stores[k].loading;
    if(stores[k]?.data)return selected(k);
    const store=stores[k]={version:0,chain:Promise.resolve()};
    try{
      store.loading=(async()=>{
        const {data:r,error}=await db.from('nd_ted_spaces').select('*').eq('owner_id',owner).eq('space',k).maybeSingle();
        if(!principal()||error||r&&(r.owner_id!==owner||r.space!==k))throw Error('load');
        const d=r?.payload||{};
        if(!Array.isArray(d.threads))d.threads=[];
        if(!Array.isArray(d.projects))d.projects=[];
        if(!Array.isArray(d.tasks))d.tasks=[];
        d.custom=d.custom||{};
        if(!d.threads.some(t=>t.id===d.current&&!t.archived)){
          const t=d.threads.find(t=>!t.archived)||fresh();d.current=t.id;
          if(!d.threads.includes(t))d.threads.unshift(t)
        }
        store.version=r?.version||0;store.data=d;
        if(!r&&k==='chat'&&!bridge.group&&bridge.history.length){
          const t=current(k);t.messages=cleanMessages(bridge.history);t.title='Предишен разговор';
        }
        return d;
      })();
      return await store.loading;
    } catch(e){delete stores[k];throw e}finally{store.loading=null}
  }
  function write(k){
    const s=stores[k];
    if(!principal()||!s?.data)return Promise.resolve(false);
    const snapshot=JSON.parse(JSON.stringify(s.data));
    s.chain=s.chain.then(async()=>{
      if(!principal()||s.conflict)return false;
      const v=s.version+1;
      const data={payload:snapshot,version:v},table=db.from('nd_ted_spaces');
      const q=s.version?table.update(data).eq('owner_id',owner).eq('space',k).eq('version',s.version):
        table.insert({...data,owner_id:owner,space:k});
      const result=await q.select('version').maybeSingle();
      if(!principal())return false;
      if(result.error||result.data?.version!==v){
        if(!result.error||result.error.code==='23505')s.conflict=true;
        throw Error('write')
      }
      s.version=v;return true;
    }).catch(()=>{
      if(principal()){
        win.classList.add('tg-unsaved');
        toast(s.conflict?'Друг прозорец е записал промени. Обнови преди да продължиш.':'Записът не е потвърден. Провери връзката.');
      }
      return false;
    });
    return s.chain
  }
  function saveShared(history){
    if(!chat()||!principal())return false;
    const t=current('chat');
    if(!t||bridge.group)return false;
    t.messages=cleanMessages(history);
    if(t.title==='Нов чат'&&t.messages.length)t.title=titleFrom(t.messages.find(m=>m.role==='user')?.text||'Тед');
    t.at=Date.now();write('chat');changed();return true
  }
  const titleFrom=t=>String(t||'Нов чат').replace(/\s+/g,' ').slice(0,72);
  function paintShared(s){
    if(!chat()||!principal()||!([chatSkill,n8nSkill].includes(s)))return false;
    const t=current('chat');bridge.setHistory(t.messages.slice());
    t.messages.forEach(m=>api.add(m.role==='assistant'?'a':'u',fmt(m.text)+tedImages(m)));
    changed();return true;
  }
  function resetShared(){
    const t=current('chat');if(!t||bridge.busy)return;
    bridge.setCase(null);bridge.setHistory(t.messages.slice());setSkill(homeSkill());followChat(true);
  }
  function signOut(){
    if(!alive)return;
    alive=false;owner='';controller?.destroy();controller=null;stopAll();win.hidden=true;
    win.replaceChildren();fab.hidden=true;document.documentElement.classList.remove('tg-locked');
    for(const k of Object.keys(stores))delete stores[k];
    try{sessionStorage.removeItem('nd-ash-chat');sessionStorage.removeItem('nd-ted-mode');localStorage.removeItem('nd-ted-case')}catch{}
    location.reload();
  }
  let initPromise;
  async function connect(){
    if(initPromise)return initPromise;
    initPromise=(async()=>{
      await window.ND.ready();db=window.ND.sb();
      const session=(await db.auth.getSession()).data?.session;
      if(!session?.user?.id||session.user.id!==window.ND.user?.id)throw Error('auth');
      owner=session.user.id;
      db.auth.onAuthStateChange((ev,s)=>{if(ev==='SIGNED_OUT'||s?.user?.id&&s.user.id!==owner)signOut()});
      addEventListener('storage',e=>{if(e.key==='nd-crm-auth'){
        try{if(JSON.parse(e.newValue||'null')?.user?.id!==owner)signOut()}catch{signOut()}
      }});
      addEventListener('pageshow',e=>{if(e.persisted)db.auth.getSession().then(r=>{if(r.data?.session?.user?.id!==owner)signOut()})});
      const c=await loadSpace('chat');
      if(!principal())return;
      if(!bridge.group&&!bridge.busy&&[chatSkill,n8nSkill].includes(bridge.skill)){
        if(!el(foot,'textarea')?.value&&!el(foot,'.ted-file'))resetShared();
      }
      if(!stores.chat.version&&current('chat').messages.length)write('chat');
      changed();
    })().catch(()=>{initPromise=null;if(!win.hidden)toast('Няма връзка с личното хранилище. Отвори Тед отново.');});
    return initPromise;
  }
  function dim(){
    const c=chat()?.custom||{};
    win.style.setProperty('--tg-dim',Math.max(.08,Math.min(.9,c.bgDim??.39)));
    win.classList.toggle('tg-solid',!!c.solid);win.classList.toggle('tg-big',!!c.big);
  }
  function closePanel(){
    serial++;win.classList.remove('tg-show-more');
    if(cover){cover.hidden=true;cover.replaceChildren()}
    dialog=null;drawer(false);
  }
  function panel(title,small=false){
    closePanel();
    cover.hidden=false;dialog=node(cover,'section','tg-dialog'+(small?' tg-small':''));
    dialog.setAttribute('role','dialog');dialog.setAttribute('aria-modal','true');dialog.setAttribute('aria-label',title);
    const h=node(dialog,'div','tg-bar');
    node(h,'strong','',title);
    const x=btn(h,'x','Затвори панела',closePanel);const r=node(dialog,'div','tg-scroll');
    requestAnimationFrame(()=>{if(dialog?.contains(x)&&!dialog.contains(document.activeElement))x.focus({preventScroll:true})});
    return r;
  }
  function drawer(show){
    win.classList.toggle('tg-drawer',show);
    if(show)renderSide();
  }
  function privateBusy(){
    if(controller?.busy()){toast('Първо спри или довърши текущата заявка.');return true}
    return false
  }
  function pickThread(k,id){
    const d=selected(k);if(!d||!d.threads.some(t=>t.id===id)||privateBusy()||k==='chat'&&bridge.busy)return;
    d.current=id;activeProject=current(k).projectId||'';
    switchTo(k,true);
    write(k)
  }
  function startThread(k,projectId='',data=null){
    if(k==='temp')return switchTo('temp',true);
    if(!selected(k)||privateBusy()||k==='chat'&&bridge.busy)return;
    const d=selected(k),t=fresh(projectId);
    if(data){t.messages=structuredClone(data.messages);t.title=titleFrom(data.title)}
    d.threads=d.threads.filter(x=>x.archived||x.pinned||x.messages.length||x.id!==d.current);
    d.threads.unshift(t);pickThread(k,t.id);
  }
  function switchTo(k,force=false){
    if(!principal()||k==='dot'&&!dot()?.profile||privateBusy())return;
    if(foot.querySelector('.mic.rec')){toast('Спри записа, преди да смениш разговора.');return}
    closePanel();
    if(channel===k&&!force){changed();return}
    viewId++;stopAll();
    controller?.destroy();controller=null;privateRoot.replaceChildren();
    if(k==='temp')tmp=fresh();else tmp=null;
    channel=k;nextTask='';main.hidden=k!=='chat';privateRoot.hidden=k==='chat';
    win.classList.toggle('tg-dot',isDot());
    if(k==='chat'){if(force)resetShared();followChat(true)}
    else{
      const data=thread(),profile=isDot()?dot().profile:null;
      const active=viewId;
      controller=privateThread(privateRoot,{
        ...context(),name:profile?.name||'Временен чат',avatar:()=>profile?avatar(profile):icon('temporary'),
        isOwner:()=>principal()&&active===viewId,
        token,fmt,fileData,model:()=>profile?.model||(!profile?bridge.model:''),
        personal:()=>profile?{name:profile.name,nick:profile.nick,tone:profile.tone,instructions:
          [profile.instructions,dot().projects.find(p=>p.id===data.projectId)?.instructions,profile.note].filter(Boolean).join('\n').slice(0,3650)}:{},
        canSend:()=>principal()&&!stores[k]?.conflict,
        save:()=>{data.at=Date.now();changed();return k==='dot'?write(k):Promise.resolve(true)},
        createTask:text=>{
          const t=dot().tasks.find(t=>t.id===nextTask);nextTask='';
          if(t){t.manual=true;t.thread=data.id;t.state='running';t.at=Date.now();return t.id}
          const id=uuid();dot().tasks.unshift({id,title:titleFrom(text),thread:data.id,projectId:data.projectId,at:Date.now(),state:'running',events:[{at:Date.now(),text:'Заявката е приета.'}]});return id;
        }
      },data,k==='temp');
      const empty=el(privateRoot,'.tg-empty');
      if(empty){
        node(empty,'span','tg-muted',profile?'Личен разговор · Само за теб':'Този разговор не се пази в историята.');
        if(profile)row(empty,'activity','Активност',()=>open('activity'));
      }
    }
    activeProject=thread()?.projectId||'';changed()
    const opening=viewId;
    requestAnimationFrame(()=>{
      if(!principal()||opening!==viewId)return;
      if(k==='chat'){followChat(true);return}
      const log=el(privateRoot,'.tg-transcript');
      if(log)log.scrollTop=log.scrollHeight
    })
  }
  function context(){
    const currentUser=owner;
    const isOwner=()=>principal()&&currentUser===owner;
    function update(id,state,text){
      if(!isOwner()||!dot())return false;
      const t=dot().tasks.find(x=>x.id===id);if(!t)return false;
      // A model reply is only a draft for manually assigned tasks.
      if(t.manual&&state==='done'&&t.state==='running'){
        state='pending';text='Има отговор. Провери резултата и отбележи задачата като готова, когато е изпълнена.\n'+text;
      }
      t.state=state;t.at=Date.now();t.events.push({at:t.at,text:String(text||'').slice(0,2400)});changed();return write('dot')
    }
    return {
      isOwner,userKey:currentUser,db,icon,toast,open,close:closePanel,custom:chat()?.custom||{},tasks:()=>dot()?.tasks||[],
      projects:()=>dot()?.projects||[],newProject:name=>projectForm('dot',null,name),
      remind:text=>dotRoutines(panel('Рутинни задачи'),context(),text||''),
      exportTasks:()=>{if(isDot()&&principal())exportFile(JSON.stringify({tasks:dot().tasks},null,2),'Dot-tasks.json')},
      legacy:tab=>{closePanel();bridge.legacy(tab)},
      save:()=>{dim();changed();return write('chat')},
      addTask:v=>{
        if(!isOwner())return false;
        dot().tasks.unshift({...v,id:uuid(),state:'pending',at:Date.now(),projectId:activeProject,events:[{at:Date.now(),text:'Създадена задача'}]});
        changed();return write('dot')
      },
      update,stop:id=>{if(controller?.busy()&&dot().tasks.find(t=>t.id===id)?.thread===thread()?.id)controller.stop();return update(id,'stopped','Спряна от теб.')},
      chat:(text,id)=>{if(!isOwner()||privateBusy())return;closePanel();if(!isDot())switchTo('dot');nextTask=id||'';if(text)controller?.draft(text)},
      attach:(file,projectId)=>{if(!isOwner()||!isDot()||privateBusy())return;closePanel();if(projectId&&projectId!==thread().projectId)startThread('dot',projectId);controller?.attach(file)}
    }
  }
  function input(parent,label,value,key,rows=0,max=120){
    const line=node(parent,'label','tg-field');node(line,'span','',label);
    const f=node(line,rows?'textarea':'input','tg-input');if(rows)f.rows=rows;
    f.maxLength=max;f.name=key;f.value=value||'';return f;
  }
  function setup(after){
    const profile=dot().profile;
    const root=panel(profile?'Профил на Dot':'Настрой своя Dot',true);
    const form=node(root,'form','tg-setup');
    const card=node(form,'div','tg-profile');
    let face=profile?.avatar||'';
    const logo=node(card,'div','tg-bigface');logo.innerHTML=avatar(profile);
    node(card,'p','tg-muted','Само ти виждаш своите разговори, задачи, проекти и файлове в Dot.');
    const strip=node(form,'div','tg-avatars');
    for(const a of ['',...roles]){
      const b=btn(strip,null,a?'Аватар '+a:'Аватар на Тед',()=>{
        face=a;logo.innerHTML=avatar({avatar:a});
        for(const x of strip.children)x.setAttribute('aria-pressed',String(x===b))
      });b.innerHTML=avatar({avatar:a});b.setAttribute('aria-pressed',String(face===a));
    }
    const name=input(form,'Име на твоя Dot',profile?.name||'Dot','name',0,40);name.required=true;
    const nick=input(form,'Как да се обръща към теб?',profile?.nick||'','nickname',0,60);
    const rules=input(form,'Лични инструкции',profile?.instructions||'','instructions',3,1500);
    rules.placeholder='Как да работи с теб и какво да следи…';
    const submit=node(form,'button','tg-primary',profile?'Запази промените':'Създай моя Dot');submit.type='submit';
    form.onsubmit=async e=>{
      e.preventDefault();if(!principal()||!name.value.trim()||submit.disabled)return;
      submit.disabled=true;
      dot().profile={...profile,name:name.value.trim(),avatar:face,nick:nick.value.trim(),instructions:rules.value.trim()};
      if(!await write('dot')){dot().profile=profile;submit.disabled=false;return}
      if(form.isConnected){switchTo('dot',true);if(isDot()&&typeof after==='function')after()}
    }
  }
  async function enterDot(view){
    if(privateBusy())return;
    closePanel();
    const id=serial;
    await connect();
    try{
      await loadSpace('dot');
      if(!principal()||id!==serial||win.hidden)return;
      const after=()=>{if(view){if(typeof view==='function')view();else open(view)}};
      if(!dot().profile)return setup(after);
      switchTo('dot');if(isDot())after();
    }catch{toast('Личният Dot не е зареден. Провери сесията и опитай отново.')}
  }


  function projectForm(k,p,prefill=''){
    const r=panel(p?'Редактирай проект':'Нов проект',true),form=node(r,'form','tg-form');
    const name=input(form,'Име на проекта',p?.title||prefill.slice(0,80),'title',0,80);name.required=true;
    const desc=input(form,'Инструкции за разговорите',p?.instructions,'instructions',4,900);
    const repo=input(form,'Връзка към хранилище в GitHub',p?.repo,'repo',0,200);
    repo.placeholder='https://github.com/owner/repository';
    node(form,'p','tg-muted','Връзката отваря хранилището в GitHub. Файловете в Dot остават лични.');
    const save=node(form,'button','tg-primary',p?'Запази':'Създай проект');save.type='submit';
    form.onsubmit=async e=>{
      e.preventDefault();const url=repo.value.trim().replace(/\/$/,'');
      if(!name.value.trim())return name.focus();
      if(url&&!/^https:\/\/github\.com\/[\w-]+\/[\w.-]+$/i.test(url)){toast('Постави адрес на хранилище в github.com.');return}
      const item={id:p?.id||uuid(),title:name.value.trim(),instructions:desc.value.trim(),repo:url};
      const d=selected(k);
      d.projects=p?d.projects.map(x=>x.id===p.id?item:x):[item,...d.projects];save.disabled=true;
      if(await write(k)){if(form.isConnected)project(k,item)}else save.disabled=false;
      changed();
    }
  }
  function project(k,p){
    const r=panel(p.title);
    row(r,'new','Нов чат в проекта',()=>startThread(k,p.id));
    if(k==='dot')row(r,'library','Файлове на проекта',()=>library(p.id));
    row(r,'edit','Редактирай проекта',()=>projectForm(k,p),p.instructions||'Име, инструкции и хранилище');
    if(p.repo&&/^https:\/\/github\.com\/[\w-]+\/[\w.-]+$/i.test(p.repo))row(r,'branch','Отвори в GitHub',()=>window.open(p.repo,'_blank','noopener,noreferrer'),p.repo);
    node(r,'div','tg-kicker','Разговори');
    renderThreads(r,k,selected(k).threads.filter(t=>t.projectId===p.id&&!t.archived));
  }
  function projects(k){
    const r=panel('Проекти');
    row(r,'plus','Нов проект',()=>projectForm(k));
    for(const p of selected(k).projects)row(r,'folder',p.title,()=>project(k,p),p.repo||'');
  }
  function library(id){
    if(!isDot())return enterDot('library');
    tgLibrary(panel('Лично хранилище'),context(),id||null)
  }
  function exportFile(value,name){
    const url=URL.createObjectURL(new Blob([value],{type:'text/plain;charset=utf-8'}));
    const a=node(win,'a','');a.href=url;a.download=name;a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000)
  }
  const asText=(t,k)=>[t.title,...t.messages.map(m=>(m.role==='user'?'Аз':k==='dot'?dot().profile.name:'Тед')+'\n'+m.text)].join('\n\n');
  function copy(text){navigator.clipboard?.writeText(text).then(()=>toast('Копирано')).catch(()=>toast('Браузърът не разреши копирането.'))}
  function options(k,t){
    if(!t)return;
    const r=panel(t.title,true),d=selected(k),persist=()=>{write(k);closePanel();changed()};
    row(r,'edit','Преименувай',()=>{
      const f=node(panel('Преименувай',true),'form','tg-form'),field=input(f,'Заглавие',t.title,'title');
      node(f,'button','tg-primary','Запази').type='submit';field.select();
      f.onsubmit=e=>{e.preventDefault();if(field.value.trim()){t.title=field.value.trim();persist()}}
    });
    row(r,'pin',t.pinned?'Откачи':'Закачи',()=>{t.pinned=!t.pinned;persist()});
    row(r,'folder','Премести в проект',()=>{
      const dest=panel('Премести в проект',true);
      const put=id=>{t.projectId=id;if(d.current===t.id)activeProject=id;persist()};
      row(dest,'chat','Извън проект',()=>put(''));for(const p of d.projects)row(dest,'folder',p.title,()=>put(p.id));
    });
    row(r,'branch','Разклони в нов чат',()=>startThread(k,t.projectId,t));
    row(r,'copy','Копирай разговора',()=>copy(asText(t,k)));
    row(r,'download','Изтегли разговора',()=>exportFile(asText(t,k),k==='dot'?'Dot.txt':'Ted.txt'));
    if(k==='chat'&&navigator.share)row(r,'share','Сподели…',()=>navigator.share({title:t.title,text:asText(t,k)}).catch(()=>{}));
    const remove=deleted=>{
      if(privateBusy()||bridge.busy)return;
      if(deleted)d.threads=d.threads.filter(v=>v!==t);else t.archived=!t.archived;
      if(d.current===t.id&&(deleted||t.archived)){
        let next=d.threads.find(v=>!v.archived);
        if(!next){next=fresh();d.threads.push(next)}
        pickThread(k,next.id)
      }else persist()
    };
    row(r,'archive',t.archived?'Възстанови':'Архивирай',()=>remove(false));
    row(r,'trash','Изтрий разговора',()=>{
      const confirm=panel('Изтриване на разговор',true);
      node(confirm,'p','tg-muted','Ще премахнеш „'+t.title+'“ от историята. Задачите и файловете ще останат.');
      row(confirm,'x','Отказ',closePanel);row(confirm,'trash','Изтрий окончателно',()=>remove(true)).classList.add('tg-danger')
    }).classList.add('tg-danger');
  }
  function renderThreads(r,k,threads,term=''){
    const sorted=threads.slice().sort((a,b)=>Number(!!b.pinned)-Number(!!a.pinned)||b.at-a.at);
    if(!sorted.length)node(r,'div','tg-muted','Няма разговори тук.');
    for(const t of sorted){
      const wrap=node(r,'div','tg-thread');
      if(t.id===current(k)?.id)wrap.classList.add('tg-current');
      const b=row(wrap,t.pinned?'pin':null,t.title,()=>{if(t.archived)t.archived=false;pickThread(k,t.id)},
        term?t.messages.find(m=>m.text.toLowerCase().includes(term))?.text.slice(0,90):'');
      b.oncontextmenu=e=>{e.preventDefault();options(k,t)};
      btn(wrap,'options','Опции за '+t.title,()=>options(k,t))
    }
  }
  function search(k,archive){
    const root=panel(archive?'Архивирани чатове':'Търсене'),field=node(root,'input','tg-input');
    field.type='search';field.placeholder='Търси в разговори и проекти';field.setAttribute('aria-label',field.placeholder);
    const results=node(root,'div','tg-results');
    field.oninput=()=>{
      const term=field.value.trim().toLowerCase();results.replaceChildren();
      if(!archive)selected(k).projects.filter(p=>p.title.toLowerCase().includes(term)).forEach(p=>row(results,'folder',p.title,()=>project(k,p)));
      renderThreads(results,k,selected(k).threads.filter(t=>(archive?!!t.archived:term||!t.archived)&&
        (!term||t.title.toLowerCase().includes(term)||t.messages.some(m=>String(m.text).toLowerCase().includes(term)))),term);
    };field.oninput();field.focus();
  }
  async function modelsView(){
    const r=panel('Избор на модел',true),k=channel;
    const opts=node(r,'div','tg-options');
    const currentId=isDot()?dot().profile.model||'':bridge.model;
    function set(id){
      if(bridge.busy||privateBusy())return;
      if(k==='dot'){dot().profile.model=id;write('dot')}
      else bridge.chooseModel(id);
      closePanel();changed()
    }
    const label=(id,title,sub)=>row(opts,currentId===id?'check':'tools',title,()=>set(id),sub);
    label('','Автоматично','Основният модел на Тед');
    const wait=node(opts,'p','tg-muted','Зареждам наличните модели…');
    try{
      const data=await loadModels();wait.remove();if(!r.isConnected)return;
      for(const m of (data||[]).filter(m=>m.id&&m.id!=='n8n'))label(m.id,m.name,m.note);
      if(k==='chat'){
        row(r,'more','Агенти и умения',()=>{closePanel();el(win,'.nda-skill').click()},'Избор на агент, n8n и външен ChatGPT');
        row(r,'settings','Настройки на моделите',()=>context().legacy('model'));
      }
    }catch{wait.textContent='Моделите не се заредиха.'}
  }
  function actions(){
    const r=panel('Прикачи и използвай инструменти',true);
    function pick(mode){closePanel();if(channel==='chat')foot._pick?.(mode);else controller?.pick(mode)}
    for(const [ic,label,mode] of [['image','Снимки','gallery'],['camera','Камера','camera'],['file','Файлове','files']])row(r,ic,label,()=>pick(mode));
    if(isDot()){row(r,'library','Лично хранилище',()=>library(activeProject));row(r,'tools','Умения на Dot',skillsView)}
    if(channel!=='chat')return;
    const click=sel=>()=>{closePanel();el(foot,sel)?.click()};
    if(el(foot,'[data-ted-property]'))row(r,'home','Имоти',click('[data-ted-property]'));
    if(el(foot,'[data-ted-docs]'))row(r,'file','Документи',click('[data-ted-docs]'));
    if(el(foot,'.nda-case-btn.role'))row(r,'tools','Умения и роли',click('.nda-case-btn.role'));
    row(r,'folder','Папка на имота',()=>{closePanel();const s=embedded.find(x=>x.id==='upload');if(s)s.pick(api,'folder');else toast('Отвори секцията „Имоти“, за да качиш папка.')});
    row(r,'more','Всички инструменти',()=>open('tools'))
  }
  function toolView(){
    const r=panel('Инструменти на Тед');
    function use(f){return ()=>{if(privateBusy())return;if(channel!=='chat')switchTo('chat');closePanel();f()}}
    row(r,'tools','Умения на Dot',()=>open('skills'),'Лични команди, проекти и задачи');
    for(const [id,title,ic] of [['learn','Мои правила и умения','tools'],['daily','Ежедневни проверки','clock'],['computer','Облачен компютър','more']])
      row(r,ic,title,use(()=>openTedTool(id)));
    row(r,'folder','Казуси с памет',use(()=>{if(!el(foot,'.nda-case-btn'))setSkill(homeSkill());el(foot,'.nda-case-btn')?.click()}));
    row(r,'file','Настройки на пощата',use(()=>openUi('mail')));
    for(const s of [...embedded,...skills].filter(s=>![chatSkill,n8nSkill,gptSkill].includes(s)))
      row(r,'tools',s.name,use(()=>window.NDAsh.use(s.id)),s.sub);
    node(r,'div','tg-kicker','Роля на Тед');
    for(const [id,name,sub] of [['','Автоматично',''],...MODES])
      row(r,id===bridge.mode?'check':'user',name,use(()=>{setMode(id);changed()}),sub);
  }
  function open(v){
    const k=isDot()?'dot':'chat';
    if(v==='menu'){
      if(win.classList.contains('tg-full')&&innerWidth>=900){
        win.classList.toggle('tg-collapsed');renderSide()
      }else drawer(!win.classList.contains('tg-drawer'));
      return;
    }
    if(v==='home')return switchTo('chat');
    if(v==='dot')return enterDot();
    if(v==='attach')return actions();
    if(v==='models')return modelsView();
    if(v==='tools')return toolView();
    if(!principal()||!chat()){toast('Изчаква се връзка с профила.');connect();return}
    if(['activity','routines','profile','library','images','notes','skills'].includes(v)&&!isDot())return enterDot(v);
    if(v==='skills')return skillsView();
    if(v==='notes')return personalNotes();
    if(v==='activity')return dotActivity(panel('Активност'),context());
    if(v==='routines')return dotRoutines(panel('Рутинни задачи'),context());
    if(v==='profile')return setup();
    if(v==='library')return library();
    if(v==='images'){library();el(dialog,'[data-filter="images"]')?.click();return}
    if(v==='apps')return tgSettings(panel('Настройки'),context(),'apps');
    if(v==='temp')return switchTo('temp',true);
    if(v==='new')return startThread(k,activeProject);
    if(v==='search'||v==='archive')return search(k,v==='archive');
    if(v==='projects')return projects(k);
    if(v==='settings')return tgSettings(panel('Настройки'),context(),'general');
    if(v==='export')return exportFile(selected(k).threads.map(t=>asText(t,k)).join('\n\n──────────\n\n'),'Ted-'+k+'.txt');
    if(v==='options')return channel==='temp'?switchTo('chat'):options(k,current(k));
    if(v==='more')return win.classList.contains('tg-show-more')?closePanel():moreView();
  }
  function renderSide(){
    if(!side)return;
    const y=side.scrollTop;side.replaceChildren();
    const k=isDot()?'dot':'chat',data=selected(k);
    const h=node(side,'div','tg-side-head');
    const brand=btn(h,null,'Тед',()=>open('home'),'tg-brand');brand.innerHTML=avatar()+'Тед';
    btn(h,'sidebar','Прибери менюто',()=>open('menu'));
    const tl=(ic,label,key)=>row(side,ic,label,()=>open(key),'',key);
    tl('new','Нов чат','new');tl('search','Търсене','search');tl('temporary','Временен чат','temp');
    const dbtn=tl('activity',dot()?.profile?.name||'Dot','dot');dbtn.prepend(Object.assign(document.createElement('span'),{innerHTML:avatar(dot()?.profile)}));el(dbtn,'.tg-icon').remove();
    if(isDot()){tl('task','Активност','activity');tl('tools','Умения на Dot','skills');tl('lock','Лична памет','notes');tl('clock','По график','routines');tl('library','Хранилище','library');tl('user','Профил на Dot','profile')}
    else tl('tools','Инструменти','tools');
    if(data){
      const ph=node(side,'div','tg-group');row(ph,null,'Проекти',()=>projects(k));btn(ph,'plus','Създай проект',()=>projectForm(k));
      data.projects.forEach(p=>row(side,'folder',p.title,()=>project(k,p)));
      node(side,'div','tg-kicker',isDot()?'Лични разговори':'Разговори');
      renderThreads(side,k,data.threads.filter(t=>!t.archived&&(t.messages.length||t.pinned||t.id===data.current)))
    }
    const end=node(side,'div','tg-end');row(end,'settings',nick(),()=>open('settings'),'Настройки');
    side.scrollTop=y;
  }


  function size(){
    const vv=window.visualViewport;
    if(vv&&Math.abs(vv.scale-1)>.02)return;
    const h=vv?.height||innerHeight;
    win.style.setProperty('--tg-vh',h+'px');win.style.setProperty('--tg-y',(vv?.offsetTop||0)+'px');
    win.classList.toggle('tg-typing',h<innerHeight-100);
    document.documentElement.classList.toggle('tg-locked',!win.hidden&&win.classList.contains('tg-full'));
  }
  function full(){
    drawer(false);
    const on=win.classList.toggle('tg-full');
    const b=el(header,'.tg-expand'),lab=on?'Свий прозореца':'Цял екран';
    b.setAttribute('aria-label',lab);b.title=lab;b.setAttribute('aria-pressed',String(on));
    b.innerHTML=icon(on?'shrink':'expand');size();changed();followChat()
  }
  function draft(text){
    const box=el(foot,'textarea');if(!box||bridge.busy)return;
    box.value=text;box.dispatchEvent(new Event('input',{bubbles:true}));box.focus()
  }
  function messageActions(){
    for(const m of list.querySelectorAll('.nda-m:is(.u,.a):not(.wait)')){
      if(m.querySelector('.tg-msg-actions')||!m.textContent.trim())continue;
      const controls=node(m,'div','tg-msg-actions');
      btn(controls,'copy','Копирай',()=>copy(plain(m)));
      if(m.classList.contains('u'))btn(controls,'edit','Редактирай',()=>draft(plain(m)));
      else{
        const say=el(m,'.nda-say');if(say)controls.append(say);
        let last=m.previousElementSibling;
        while(last&&!last.classList.contains('u'))last=last.previousElementSibling;
        if(last)btn(controls,'retry','Използвай заявката отново',()=>draft(plain(last)));
      }
    }
    blank.hidden=!!list.querySelector('.nda-m,.nda-emb')||!!bridge.group;
  }
  function chooseInComposer(c,id){
    if(!c||!el(c,'button.att'))return;
    let button=el(c,'.tg-pick-model');
    if(!button){
      button=btn(c,null,'Избери модел',modelsView,'tg-pick-model');
      el(c,'button.att').after(button)
    }
    button.textContent=id||'Автоматично';button.title='Избери модел · '+button.textContent;
  }
  function syncFooter(){
    const c=el(foot,'.nda-c');if(!c)return;
    const a=el(c,'.att'),b=el(c,'.snd'),ta=el(c,'textarea');
    chooseInComposer(c,bridge.model);chooseInComposer(el(privateRoot,'.nda-c'),isDot()?dot().profile.model:bridge.model);
    if(a){a.innerHTML=icon('plus');a.setAttribute('aria-label','Прикачи и използвай инструменти')}
    if(b){b.innerHTML=icon(bridge.busy?'stop':'send');b.setAttribute('aria-label',bridge.busy?'Спри':'Изпрати')}
    if(ta&&skill===chatSkill)ta.placeholder='Попитай Тед…';
  }
  let pendingFrame;
  function changed(){
    if(!alive||pendingFrame)return;
    pendingFrame=requestAnimationFrame(()=>{
      pendingFrame=null;if(!header||!alive)return;
      skill=bridge.skill;dim();syncFooter();messageActions();
      const p=dot()?.profile,t=thread();
      const h=el(header,'.tg-name');
      const name=isDot()?p.name:channel==='temp'?'Временен чат':bridge.group?.title||(
        skill&&skill!==chatSkill?skill===n8nSkill?'Тед · n8n':skill.name:'Тед');
      win.classList.toggle('tg-landing',channel==='chat'&&!bridge.group&&skill===chatSkill&&!blank.hidden);
      const sub=isDot()?'Личен Dot':channel==='temp'?'Без история':bridge.mode?MODES.find(m=>m[0]===bridge.mode)?.[1]:'';
      h.innerHTML=(isDot()?avatar(p):'')+'<span><b>'+esc(name)+'</b>'+(sub?'<small>'+esc(sub)+'</small>':'')+'</span>'+icon('down');
      h.title=isDot()?'Активност':'Избор на модел';h.setAttribute('aria-label',h.title);
      const nbtn=el(header,'[data-view="new"]');
      nbtn.hidden=isDot();el(header,'[data-view="activity"]').hidden=!isDot();
      drawPins();const badge=el(bottom,'[data-view="dot"]');
      badge.innerHTML=avatar(p)+'<span>'+esc(p?.name||'Dot')+'</span>';
      badge.setAttribute('aria-label',p?.name?'Dot · '+p.name:'Dot');
      badge.title=p?.name?'Dot · '+p.name:'Dot';
      for(const b of bottom.children)b.setAttribute('aria-current',String(isDot()?b===badge:b.dataset.view==='home'));
      const trail=el(win,'.tg-trail');trail.hidden=true;
      const proj=(isDot()?dot():chat())?.projects.find(p=>p.id===t?.projectId);
      if(proj||isDot()||channel==='temp'||bridge.group||bridge.mode||skill&&skill!==chatSkill){
        trail.hidden=false;trail.replaceChildren();
        if(proj)row(trail,'folder',proj.title,()=>project(channel,proj));
        if(isDot()){
          row(trail,'new','Нов чат',()=>open('new'));
          row(trail,'tools',p.model||'Модел',modelsView);row(trail,'library','Файлове',()=>library(activeProject));
          row(trail,'tools','Умения',skillsView);row(trail,'clock','График',()=>open('routines'));row(trail,'user','Профил',()=>open('profile'));
        }else if(channel==='temp')row(trail,'x','Изход от временния чат',()=>switchTo('chat'));
        else if(bridge.group||bridge.mode||skill!==chatSkill)row(trail,'x','Към Тед',()=>{
          if(bridge.busy)return;setMode('');bridge.chooseModel('');resetShared()
        })
      }
      renderSide()
    })
  }
  function init(){
    if(win.classList.contains('tg-app'))return;
    win.classList.add('tg-app');
    side=node(win,'aside','tg-side');side.setAttribute('aria-label','История и проекти');
    shade=btn(win,null,'Скрий менюто',()=>drawer(false),'tg-shade');
    pane=node(win,'div','tg-pane');
    header=node(pane,'div','tg-header');btn(header,'menu','Меню',()=>open('menu'),'tg-btn','menu');
    btn(header,null,'Избор на модел',()=>open(isDot()?'activity':'models'),'tg-name');
    const voice=btn(header,'voice','Запиши гласово съобщение',()=>el(foot,'.mic')?.click(),'tg-btn tg-voice');
    btn(header,'new','Нов чат',()=>open('new'),'tg-btn','new');
    btn(header,'activity','Активност',()=>open('activity'),'tg-btn','activity');
    btn(header,'options','Опции за чата',()=>open('options'),'tg-btn','options');
    btn(header,'expand','Цял екран',full,'tg-btn tg-expand');
    btn(header,'x','Затвори Тед',()=>{closePanel();bridge.close()});
    node(pane,'div','tg-trail');
    main=node(pane,'div','tg-main');
    blank=node(main,'div','tg-empty');blank.innerHTML=avatar()+'<b>С какво да помогна?</b>';
    const hour=Number(new Intl.DateTimeFormat('bg-BG',{hour:'numeric',hourCycle:'h23',timeZone:'Europe/Sofia'}).format(new Date()).match(/\d+/)?.[0]);
    const greet=node(blank,'span','tg-hello',hour<5||hour>=18?'Добър вечер 👋':hour<12?'Добро утро 👋':'Добър ден 👋');
    blank.insertBefore(greet,el(blank,'b'));
    const tips=node(blank,'div','tg-tips');
    for(const [ic,label,query] of [['home','Намери имот за клиент','Потърси имот в '],['clock','Покажи огледите за днес','Какви огледи имам днес?'],['file','Подготви документ','Подготви документ за ']])
      row(tips,ic,label,()=>draft(query));
    main.append(list,foot);privateRoot=node(pane,'div','tg-private');privateRoot.hidden=true;
    bottom=node(pane,'nav','tg-bottom');bottom.setAttribute('aria-label','Меню на Тед');
    for(const [ic,name,key] of [['home','Начало','home'],['activity','Dot','dot'],['more','Още','more']]){
      const b=btn(bottom,ic,name,()=>open(key),'tg-tab',key);node(b,'span','',name)
    }
    cover=node(win,'div','tg-overlay');cover.hidden=true;
    cover.onmousedown=e=>{if(e.target===cover)closePanel()};
    // Keep an inner menu opened by a clicked command from closing on the same document click.
    cover.onclick=e=>e.stopPropagation();
    notice=node(win,'div','tg-notice');notice.hidden=true;notice.setAttribute('role','status');
    new MutationObserver(()=>{
      size();
      if(win.hidden){
        closePanel();stopAll();
        if(channel==='temp'){controller?.stop();switchTo('chat')}
        else if(controller)controller.silence();
        return
      }
      if(!firstOpen){firstOpen=true;connect()}else if(!principal())connect();
      changed();
    }).observe(win,{attributes:true,attributeFilter:['hidden']});
    new MutationObserver(messageActions).observe(list,{childList:true,subtree:true});
    const ro=window.visualViewport;
    addEventListener('resize',size);ro?.addEventListener('resize',size);ro?.addEventListener('scroll',size);
    document.addEventListener('keydown',e=>{
      if(win.hidden||document.querySelector('dialog[open],[data-ted-modal]'))return;
      if(e.key==='Escape'&&(dialog||win.classList.contains('tg-drawer'))){e.stopImmediatePropagation();e.preventDefault();closePanel();return}
      if(dialog&&e.key==='Tab'){
        const items=Array.from(dialog.querySelectorAll('button,input,textarea,select,a[href]')).filter(n=>n.getClientRects().length&&!n.disabled);
        if(e.shiftKey&&document.activeElement===items[0]){e.preventDefault();items.at(-1)?.focus()}
        if(!e.shiftKey&&document.activeElement===items.at(-1)){e.preventDefault();items[0]?.focus()}
      }
      if(e.ctrlKey||e.metaKey){
        if(e.key.toLowerCase()==='k'){e.preventDefault();open('search')}
        if(e.shiftKey&&e.key.toLowerCase()==='o'){e.preventDefault();open('new')}
      }
    },true);
    if(!win.hidden){firstOpen=true;connect()}
    async function linked(initial){
      const hash=initial===true?bridge.initialChatLink:location.hash;
      if(!['#ted-chat','#ted-dot'].includes(hash))return;
      // A direct link must never cover the CRM sign-in screen.
      try{await window.ND.ready()}catch{return}
      if(!alive||!window.ND?.user?.id)return;
      if(win.hidden)fab.click();
      if(!win.classList.contains('tg-full'))full();
      if(hash==='#ted-dot')enterDot();else connect().then(()=>switchTo('chat'));
    }
    addEventListener('hashchange',linked);linked(true);size();changed()
  }
  function usePrivateCommand(text,attachments=false){
    if(!dotSkills.some(s=>s.command===text.trim().split(/\s/)[0].toLowerCase()))return false;
    if(attachments){toast('Отвори Dot, за да прикачиш файловете там. Личната команда не е изпратена.');return true}
    if(win.hidden)fab.click();
    enterDot(()=>{
      const f=el(foot,'textarea');
      if(f&&f.value.trim()===text.trim()){f.value='';f.style.height=''}
      controller?.draft(text);
      toast('Провери командата и я изпрати в личния Dot.');
    });
    return true
  }
  return {init,changed,toast,open,paintShared,saveShared,dotSkills,usePrivateCommand,style:()=>{
    const c=chat()?.custom||{},t=current('chat'),p=chat()?.projects.find(x=>x.id===t?.projectId);
    return {nick:c.nick,tone:c.tone,instructions:[c.instructions,p?.instructions].filter(Boolean).join('\n').slice(0,2000)};
  }};


}
