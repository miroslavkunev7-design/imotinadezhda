/* Тед в CRM · вграден и разгънат режим. Частният Dot никога не използва
   общия контролер за изпращане, кеш, споделена памет или външни агенти. */
import { dotSkills, runDotSkill, ownerCommand } from './ted-skills.mjs?v=26owners1';
import {mountPlugins,pluginMenu} from './ted-plugins.mjs?v=lg43';
import {pluginIcon} from './ted-plugin-icons.mjs';
import {matchesPlugin,runPlugin} from './ted-plugin-commands.mjs';
export function mount(bridge) {
  const {win,foot,list,menu,fab,token,fmt,esc,plain,fileData,tedImages,api,BOT,prefs,VOICES,STYLES,
    inCrmPath,savePrefs,previewVoice,loadModels,curModel,n8nModelName,chatSkill,n8nSkill,
    homeSkill,setSkill,openTedTool,setMode,MODES,openUi,embedded,skills,stopAll,followChat}=bridge;
  let skill=bridge.skill;
  /* В чата се избират само нашият Onyx и агентите от n8n; n8n работи само в общия чат. */
  const ONYX={id:'onyx-7.3',name:'Onyx 7.3',note:'нашият модел на нашия сървър · клиенти, имоти, календар, документи'};
  const OLD_MODEL='Избраният преди модел вече не се предлага – отговори '+ONYX.name+'.';
  const modelName=()=>channel==='chat'&&skill===n8nSkill?'n8n · '+n8nModelName():ONYX.name;
  const paths={
    computer:'M3 4H21V17H3ZM12 17V21M8 21H16', queue:'M5 5h14M5 12h8M5 19h6M16 10l6 5-6 5z',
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
  // Bottom navigation has its own artwork. Profile images still belong to the chat.
  const dockArt={
    dot:`<defs>
      <radialGradient id="tg-cloud-pearl" cx="39%" cy="20%" r="83%">
        <stop stop-color="#fff"/><stop offset=".52" stop-color="#f8fcff"/><stop offset=".8" stop-color="#cee3fb"/><stop offset="1" stop-color="#94add9"/>
      </radialGradient></defs>
      <path d="M10 26.4a7.3 7.3 0 0 1-1.6-14.5A10 10 0 0 1 27.8 13a6.8 6.8 0 0 1-.7 13.5c-1.7 0-3-.4-4.1-1.1a9.5 9.5 0 0 1-11.3.6Z" fill="url(#tg-cloud-pearl)" stroke="#7793c0" stroke-width="1"/>
      <path d="M11 12.5c.9-3.1 3.6-5.3 7.2-5.3M5.2 18.6c.4-2.1 2.2-3.6 4.4-3.8" fill="none" stroke="#fff" stroke-width="2.1" stroke-linecap="round"/>
      <g fill="#382737"><rect x="13" y="15.3" width="2.7" height="5.3" rx="1.35"/><rect x="20.1" y="15.3" width="2.7" height="5.3" rx="1.35"/></g>`,
    home:`<defs><linearGradient id="tg-roof" x2=".3" y2="1"><stop stop-color="#ffabb0"/><stop offset=".42" stop-color="#c53955"/><stop offset="1" stop-color="#741730"/></linearGradient>
      <linearGradient id="tg-stone" x2=".4" y2="1"><stop stop-color="#f3c48f"/><stop offset=".44" stop-color="#fffdf7"/><stop offset="1" stop-color="#e4bc96"/></linearGradient></defs>
      <path fill="url(#tg-stone)" stroke="#98654a" d="M6 15 18 5l12 10v12a2.3 2.3 0 0 1-2.3 2.3H8A2 2 0 0 1 6 27Z"/>
      <path fill="url(#tg-roof)" stroke="#7d1533" d="M2.8 15.6 16 3.8a3.1 3.1 0 0 1 4 0l13.2 11.8c1.7 1.8-.6 4.3-2.6 3.1L18 8.3 5.4 18.7c-2 1.3-4.3-1.2-2.6-3.1Z"/>
      <path d="M14 29v-8a4 4 0 0 1 8 0v8" fill="#79243a"/><circle cx="20" cy="24" r=".9" fill="#ffe4ae"/>`,
    more:`<defs><radialGradient id="tg-garnet" cx="32%" cy="19%" r="82%"><stop stop-color="#ffbdc9"/><stop offset=".5" stop-color="#be3358"/><stop offset="1" stop-color="#710e30"/></radialGradient>
      <radialGradient id="tg-gold" cx="32%" cy="19%" r="82%"><stop stop-color="#fffbe4"/><stop offset=".5" stop-color="#f6ca7f"/><stop offset="1" stop-color="#a4632b"/></radialGradient></defs>
      <g stroke="#fff4e4" stroke-width=".8" fill="url(#tg-garnet)"><circle cx="10.5" cy="8.5" r="6.8"/><circle cx="25.5" cy="8.5" r="6.8" fill="url(#tg-gold)"/><circle cx="10.5" cy="23.5" r="6.8"/><circle cx="25.5" cy="23.5" r="6.8"/></g>`
  };
  const dockIcon=key=>'<svg class="tg-icon tg-figure" viewBox="0 0 36 32" aria-hidden="true">'+dockArt[key]+'</svg>';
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
    const destinations = [
      ['Google Диск','https://drive.google.com/'],['Google Календар','https://calendar.google.com/'],
      ['Gmail','https://mail.google.com/'],['GitHub','https://github.com/'],['Notion','https://www.notion.so/']
    ];
    const personal = node('div','connections');
    const box = node('div','results');
    const status = node('p','hint');
    status.setAttribute('role','status');
    box.setAttribute('aria-live','polite');
    let busy=false;
    const active=()=>root.isConnected && root.contains(personal) && ctx.isOwner();
    const jump=fn=>()=>{ if (active() && !busy) fn(); };
    pane.append(node('h4','section','Плъгини'),node('p','hint','Избери приложение за личния Dot. В чата пробвай „@Drive договор“ или „@Calendar помощ“.'),box);
    const refreshCore=mountPlugins(box,{active,token,chat:ctx.pluginChat});
    pane.append(node('h4','section','Други връзки'));
    row('Компютърът на Dot','Влизаш в сайта отделно. Входът през браузъра не свързва API.',button('Отвори',jump(()=>ctx.open('computer'))));
    const links=node('div','links');
    for (const [label,url] of destinations) {
      const shortcut=button(label,jump(()=>ctx.computer(url)));
      if(label==='Google Диск'){
        shortcut.prepend(pluginIcon('drive'));
        shortcut.title='Отвори Google Drive в компютъра на Dot';
      }
      links.append(shortcut);
    }
    pane.append(links);
    row('Моята поща','Настройки за изпращане от CRM.',button('Настройки',jump(()=>ctx.open('mail'))));
    pane.lastElementChild.prepend(pluginIcon('mail'));
    pane.append(node('h4','section','Лични връзки'),status,personal);
    pane.append(button('Обнови списъка',jump(refresh)));
    // Само сървърът избира профила от сесията. Не изпращаме идентификатор на собственик.
    async function connector(action,fields={}) {
      if (!active()) throw Error('auth');
      const t=await token();
      if (!t || !active()) throw Error('auth');
      const res=await fetch('/api/voice?fn=connectors',{
        method:'POST',cache:'no-store',mode:'same-origin',redirect:'error',
        headers:{Authorization:'Bearer '+t,'Content-Type':'application/json'},
        body:JSON.stringify({action,...fields})
      });
      if (res.status===401 || res.status===403 || !active()) throw Error('auth');
      const result=await res.json();
      if (!res.ok || result?.ok!==true) {
        // Отговорите на външни услуги може да включват адрес или ключ.
        if (action==='tg.find_chat' && /webhook/.test(result?.error)) throw Error('webhook');
        if (action==='tg.find_chat' && /няма съобщение/i.test(result?.error)) throw Error('empty');
        if (action==='meta.connect' && /нито една Facebook страница/.test(result?.error)) throw Error('pages');
        if (res.status===400) throw Error('invalid');
        throw Error('request');
      }
      return result;
    }
    const messages={
      auth:'Влез със служебния си профил, за да управляваш връзките.',
      invalid:'Провери въведените данни. За адрес използвай публичен HTTPS адрес без потребител и парола.',
      pages:'Meta не върна страници. Провери достъпа на ключа до Facebook страницата.',
      empty:'Първо отвори бота в Telegram и натисни Start, после опитай отново.',
      webhook:'Ботът използва webhook. Telegram не позволява търсене на чат в този режим.',
      remove:'Връзката още присъства в списъка. Опитай да я премахнеш отново.',
      verify:'Промяната не е потвърдена. Обнови списъка, преди да опиташ пак.'
    };
    function report(message,error=false) {
      status.textContent=message;
      status.classList.toggle('tgs-error',error);
    }
    async function refreshPersonal() {
      if (!active() || busy) return;
      busy=true;
      report('Зареждане на личните връзки…');
      try {
        const list=await connector('list');
        if (!active()) return;
        renderPersonal(list);
        report('');
      } catch (e) {
        if (active()) {
          personal.replaceChildren(button('Опитай отново',refreshPersonal));
          report(messages[e.message] || 'Личните връзки не се заредиха.',true);
        }
      } finally {busy=false;}
    }
    function refresh() {
      if (!active() || busy) return;
      refreshPersonal();
      refreshCore();
    }
    async function change(action,fields,question,verify,success) {
      if (busy || !active() || !window.confirm(question)) return;
      busy=true;
      personal.inert=true;
      report('Изчаквам потвърждение от сървъра…');
      let changed=false;
      try {
        const result=await connector(action,fields);
        changed=true;
        const list=await connector('list');
        if (!active()) return;
        if (!verify(list,result)) throw Error(action.endsWith('.remove') || action.endsWith('.disconnect')?'remove':'verify');
        renderPersonal(list);
        report(action==='meta.connect' && list.meta?.status==='choose'?'Избери Facebook страницата, която искаш да свържеш.':success);
      } catch (e) {
        if (!active()) return;
        const fallback=changed?messages.verify:action.endsWith('.connect')?'Връзката не беше потвърдена. Провери ключа и разрешенията.':
          action==='mcp.add'?'MCP сървърът не потвърди връзката. Провери адреса и достъпа.':'Неуспешна заявка. Обнови списъка и опитай отново.';
        report(messages[e.message] || fallback,true);
      } finally {
        busy=false;
        personal.inert=false;
        if (active()) status.scrollIntoView({block:'nearest'});
      }
    }
    function renderPersonal(list) {
      const providers={meta:'Facebook и Instagram',telegram:'Telegram бот',hooks:'n8n и webhooks',mcp:'MCP сървъри'};
      personal.replaceChildren();
      for (const [id,label] of Object.entries(providers)) {
        const info=list[id];
        const card=node('div','service');
        const line=node('div','actions');
        const title=node('strong','service-name',label);
        line.append(pluginIcon(id),title);
        card.append(line);
        personal.append(card);
        if (!info?.status) {card.append(node('p','hint','Няма данни за връзката.'));continue;}
        const many=id==='hooks'||id==='mcp';
        const connected=info.status==='connected', pending=info.status==='choose', broken=info.status==='error';
        if (connected) title.classList.add('tgs-linked');
        if (broken) card.append(node('p','hint','Запазената връзка не може да се прочете.'));
        if (!pending && !(broken && many)) line.append(button(many?'Добави':connected||broken?'Замени':'Свържи',jump(()=>editor(card,id,connected||broken))));
        if (pending && id==='meta') {
          card.append(node('p','hint','Избери Facebook страница.'));
          for (const page of info.choose || []) {
            const label=page.name+(page.instagram?' · @'+page.instagram:'')+(page.canPost===false?' · без публикуване':'');
            card.append(button(label,()=>change('meta.select',{page_id:page.id},'Да запазя ли избраната Facebook страница за този профил?',l=>l.meta?.page?.id===page.id,'Страницата е свързана.')));
          }
        }
        if (!many && (connected||broken||pending)) {
          const actions=node('div','links');
          if (connected) {
            const desc=[info.account, info.page?.instagram?.username?'@'+info.page.instagram.username:'', info.chat?.title].filter(Boolean).join(' · ');
            card.append(node('p','hint',desc || 'Има запазена връзка.'));
            actions.append(button('Провери',()=>change('check',{id},'Да проверя ли достъпа чрез '+label+'?',()=>true,'Услугата потвърди достъпа.')));
            if (id==='telegram') actions.append(button('Намери чата',()=>change('tg.find_chat',{},
              'DeepShark ще прочете последните обновления на бота и ще запази чата с последната команда /start или последното съобщение. Да продължа ли?',
              l=>!!l.telegram?.chat,'Чатът е запазен. Провери името му.')));
          }
          actions.append(button('Премахни',()=>change(id==='meta'?'meta.disconnect':'tg.disconnect',{},
            'Да премахна ли връзката с '+label+' от твоя профил в CRM?',l=>l[id]?.status==='off','Връзката е премахната.'),'danger'));
          card.append(actions);
        }
        if (many) for (const item of info.items || []) {
          const sub=node('div','connection');
          sub.append(node('span','copy',item.name));
          if (id==='mcp') sub.append(node('span','hint','Инструменти · '+(item.tools?.length || 0)));
          if(id==='mcp')sub.append(button('Провери',()=>change('mcp.refresh',{id:item.id},'Да проверя ли инструментите на '+item.name+'?',(l,r)=>r.server?.id===item.id,'Връзката е проверена.')));
          sub.append(button('Премахни',()=>change(id+'.remove',{id:item.id},
            'Да премахна ли „'+item.name+'“ от твоя профил в CRM?',l=>Array.isArray(l[id]?.items)&&!l[id].items.some(x=>x.id===item.id),'Връзката е премахната.'),'danger'));
          card.append(sub);
        }
        if(id==='mcp' && !broken){
          const catalog=node('details','scopes');
          catalog.append(node('summary','hint','Допълнителни приложения чрез MCP'),
            node('p','hint','Нужен е адрес на съвместим MCP сървър с вече разрешен достъп. DeepShark ще провери наличните инструменти. Не въвеждай парола или главен ключ.'));
          for(const [key,name] of Object.entries({canva:'Canva',tiktok:'TikTok',metricool:'Metricool',higgsfield:'Higgsfield',replit:'Replit',onepassword:'1Password',composio:'Composio',pipedream:'Pipedream'})){
            const row=node('div','actions');
            const saved=info.items?.find(i=>i.name?.toLowerCase()===name.toLowerCase());
            row.append(pluginIcon(key),node('span','copy',name),saved?button('Провери',()=>change('mcp.refresh',{id:saved.id},'Да проверя ли '+name+'?',(l,r)=>r.server?.id===saved.id,'MCP връзката е проверена.')):button('Чрез MCP',jump(()=>editor(card,'mcp',false,name))));
            catalog.append(row);
          }
          card.append(catalog);
        }
      }
    }
    function editor(card,id,replace,preset='') {
      for (const old of personal.querySelectorAll('.tgs-setup')) {
        const selected=old.parentElement===card;
        old.reset();old.remove();
        if (selected) return;
      }
      const mcp=id==='mcp',hook=id==='hooks',meta=id==='meta';
      const form=node('form','setup');
      form.autocomplete='off';
      const fields={};
      function add(key,label,secret=false,limit=60) {
        const holder=node('label','field',label),input=node('input','input');
        input.type=secret?'password':'text';
        input.autocomplete=secret?'new-password':'off';
        input.maxLength=limit;input.required=true;
        input.spellcheck=false;input.autocapitalize='off';
        holder.append(input);form.append(holder);fields[key]=input;
      }
      const consent=hook?'Адресът се записва в CRM, без да се задейства автоматизацията.':
        mcp?'DeepShark ще се свърже със сървъра, ще прочете списъка с инструменти и ще запази настройките.':
        'DeepShark ще провери ключа чрез '+(meta?'Meta':'Telegram')+' и ще го запази за твоя профил в CRM.';
      form.append(node('p','hint',consent));
      if (mcp || hook) {
        add('name','Име на връзката');if(preset)fields.name.value=preset;
        add('url',mcp?'HTTPS адрес на MCP сървъра':'HTTPS адрес на webhook',true,2048);
      }
      if (mcp) {
        const auth=node('label','field','Удостоверяване');
        const mode=choices([['none','Без ключ'],['bearer','Bearer token'],['header','Собствена HTTP заглавка']],'none',select);
        auth.append(mode);form.append(auth);
        function select(value) {
          for (const k of ['token','header_name','header_value']) {
            if (fields[k]) {fields[k].value='';fields[k].parentElement.remove();delete fields[k];}
          }
          if (value==='bearer') add('token','Ключ без префикс Bearer',true,4000);
          if (value==='header') {add('header_name','Име на заглавката',false,40);add('header_value','Стойност на заглавката',true,2000);}
          form.append(controls);
        }
      } else if (!hook) add('token',meta?'Ключ за достъп от Meta':'Ключ на бота от @BotFather',true,meta?1200:200);
      const controls=node('div','links');
      const submit=button(hook?'Запази':'Провери и запази',null,'primary');
      submit.type='submit';
      controls.append(submit,button('Отказ',()=>{form.reset();form.remove();}));
      form.append(controls);
      form.onsubmit=e=>{
        e.preventDefault();
        if (busy || !active()) return;
        const payload={};
        for (const [k,input] of Object.entries(fields)) {
          payload[k]=input.value.trim();
          if (input.type==='password') input.value='';
        }
        if (payload.url) {
          let valid=false;
          try {const u=new URL(payload.url);valid=u.protocol==='https:' && !u.username && !u.password;} catch (_) {}
          if (!valid) {report('Въведи HTTPS адрес без потребител и парола.',true);status.scrollIntoView({block:'nearest'});return;}
        }
        const action=meta?'meta.connect':id==='telegram'?'tg.connect':id+'.add';
        change(action,payload,consent+(replace?' Текущата връзка ще бъде заменена.':'')+' Да продължа ли?',(l,r)=>{
          if (meta) return l.meta?.status==='choose'||l.meta?.status==='connected';
          if (id==='telegram') return !!r.bot?.id && l.telegram?.bot?.id===r.bot.id;
          const added=mcp?r.server:r.hook;
          return !!added?.id && l[id]?.items?.some(item=>item.id===added.id);
        },'Връзката е запазена.');
      };
      card.append(form);
      (preset?fields.url:form.querySelector('input'))?.focus();
    }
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
    tdaButton(bar,'Фонова работа',()=>ctx.open('queue'));
    tdaButton(bar,'Ежедневни задачи',()=>ctx.open('daily'));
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
          tdaButton(buttons,'Подготви на заден план',()=>ctx.open('queue',text));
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

  // Ежедневният график е достъпен с личната CRM сесия преди настройката на Dot.
  function dotDailyView(root,source) {
    const ctx=tdaPrivateView(root,source);
    if(!ctx) return;
    const owner=ctx.userKey;
    const fields='id,owner_id,title,prompt,at_time,starts_on,ends_on,enabled,ready,details,latest_at,latest_text,latest_date,cadence,second_time,kind,last_status,checked_at,rules';
    const calendar=new Intl.DateTimeFormat('sv-SE',{
      timeZone:'Europe/Sofia',year:'numeric',month:'2-digit',day:'2-digit'
    });
    const page=tdaNode(root,'div','page');
    page.classList.add('tdd-panel');
    const {box,row}=tdaSection(page,'Моят график');
    const refresh=tdaButton(row,'Обнови',()=>load());
    const notice=tdaMessage(box,'Зареждане…');
    const common=tdaNode(box,'details','daily-rules');
    common.hidden=true;
    tdaNode(common,'summary','summary','Общи правила за изпълнение');
    const rules=tdaNode(common,'div','text');
    const list=tdaNode(box,'div','stack');
    list.classList.add('tdd-list');
    const states={
      active:'Активна',paused:'На пауза',ended:'Приключила',blocked:'Нужна връзка'
    };
    const flexible=new Set(['campaign','audit','matches','shops']);
    const outcomes={
      done:'Изпълнено',partial:'Частично изпълнено',running:'В ход',
      waiting:'Изчаква',blocked:'Блокирано',failed:'Неуспешно'
    };
    let records=[],busy=false;
    function current() {
      if(!root.contains(page)) return false;
      if(ctx.isOwner()) return true;
      records=[];
      page.remove();
      return false;
    }
    function day(value) {
      return value?value.split('-').reverse().join('.'):'';
    }
    function status(item) {
      if(item.ends_on && item.ends_on<calendar.format(Date.now())) return 'ended';
      if(item.ready!==true) return 'blocked';
      return item.enabled?'active':'paused';
    }
    function allowed(item) {
      return item.ready===true && status(item)!=='ended';
    }
    function info(text,bad=false) {
      notice.className=bad?'tda-alert':'tda-muted';
      notice.textContent=text;
    }
    function lock(value) {
      busy=value;
      refresh.disabled=value;
      list.setAttribute('aria-busy',String(value));
      tdaBusy(list,value);
    }
    async function readOrToggle(item) {
      if(!ctx.db?.from) throw new Error('unavailable');
      const table=ctx.db.from('nd_dot_daily');
      const query=item
        ?table.update({enabled:!item.enabled}).eq('id',item.id).eq('owner_id',owner).select(fields)
        :table.select(fields).eq('owner_id',owner).order('at_time',{ascending:true});
      const {data,error}=await query;
      if(!current()) return;
      if(error || !Array.isArray(data)) {
        throw new Error(['42501','PGRST301'].includes(error?.code)?'forbidden':'unavailable');
      }
      if(data.some(r=>!r?.id || r.owner_id!==owner)) throw new Error('forbidden');
      if(item && (data.length!==1 || data[0].id!==item.id || data[0].enabled!==!item.enabled)) {
        throw new Error('unconfirmed');
      }
      return data;
    }
    async function load(item) {
      if(busy || !current()) return;
      if(item && (!records.includes(item) || !allowed(item))) {render();return;}
      lock(true);
      info(item?'Записване…':'Зареждане…');
      try {
        const data=await readOrToggle(item);
        if(!current()) return;
        records=item?records.map(r=>r.id===item.id?data[0]:r):data;
        render(item?.id);
      } catch(e) {
        if(!current()) return;
        if(e.message==='forbidden') {
          records=[];render();
          info('Нямаш достъп до този график. Провери профила си.',true);
        } else if(item) {
          info('Промяната не е потвърдена. Обнови списъка и провери статуса.',true);
        } else {
          info(records.length?'Обновяването не успя. Виждаш последните заредени данни.':'Не успях да заредя ежедневните задачи. Опитай пак с „Обнови“.',true);
        }
      } finally {
        if(current()) lock(false);
      }
    }
    async function reply(item) {
      if(busy || !current() || !records.includes(item)) return;
      lock(true);
      try {
        await ctx.dailyReply(item);
      } catch {
        if(current()) info('Личният разговор не се отвори. Опитай отново.',true);
      } finally {
        if(current()) lock(false);
      }
    }
    function schedule(head,item) {
      const first=item.at_time?.slice(0,5);
      const second=item.second_time?.slice(0,5);
      const hourly=item.cadence==='hourly';
      const twice=item.cadence==='twice';
      let label=first;
      if(hourly) label='Всеки час';
      else if(twice && second) label=first+' и '+second;
      else if(flexible.has(item.kind)) label='Около '+first;
      const clock=tdaNode(head,hourly||twice?'span':'time','daily-time',label);
      if(!hourly && !twice) clock.dateTime=item.at_time;
      if(!item.cadence) tdaNode(clock,'span','muted','София');
      if(twice && !second) tdaNode(clock,'span','alert','Липсва вторият час');
    }
    function outcome(card,item) {
      if(item.last_status===undefined && !item.checked_at) return;
      const status=Object.hasOwn(outcomes,item.last_status)?item.last_status:'unknown';
      const section=tdaNode(card,'div','daily-outcome');
      section.dataset.lastStatus=status;
      const heading=tdaNode(section,'div','row');
      tdaNode(heading,'strong','daily-label',item.latest_at?'Последно изпълнение':'Проверка');
      const value=tdaNode(heading,'span','daily-state');
      // Само изрично потвърденото изпълнение получава зелена отметка.
      if(status==='done') tdaNode(value,'span','daily-check','✓').setAttribute('aria-hidden','true');
      tdaNode(value,'span','daily-status',outcomes[status]||'Няма отчетен статус');
      const stamp=tdaTime(item.checked_at);
      if(stamp) tdaNode(section,'span','muted','Проверка · '+stamp);
    }
    function result(card,item) {
      if(!item.latest_text?.trim()) return;
      const panel=tdaNode(card,'div','daily-result');
      tdaNode(panel,'strong','daily-label','Последен резултат');
      const stamp=tdaTime(item.latest_at) || day(item.latest_date);
      if(stamp && (!item.checked_at || item.latest_at!==item.checked_at)) tdaNode(panel,'span','muted',stamp);
      const content=tdaNode(panel,'div','text',item.latest_text);
      if(item.latest_text.length>240 || item.latest_text.split('\n').length>5) {
        content.classList.add('tdd-preview');
        const expand=tdaButton(panel,'Покажи целия резултат',()=>{
          const short=content.classList.toggle('tdd-preview');
          expand.setAttribute('aria-expanded',String(!short));
          expand.textContent=short?'Покажи целия резултат':'Свий резултата';
        },'daily-expand');
        expand.setAttribute('aria-expanded','false');
      }
      tdaButton(panel,'Продължи в личен разговор',()=>reply(item),'primary');
    }
    function clientSelection(card) {
      const section=tdaNode(card,'details','daily-clients');
      tdaNode(section,'summary','summary','Потвърди клиенти за подбор');
      const body=tdaNode(section,'div','stack');
      const modes={ask:'За уточнение',yes:'Потвърден подбор',no:'Изключен'};
      let version=0,watch;
      function visible() {
        return current() && section.isConnected && section.open;
      }
      function clear() {
        ++version;
        clearInterval(watch);
        body.replaceChildren();
      }
      function number(value) {
        const match=String(value??'').trim().match(/^(?:[КK]\s*[-–—]?\s*)?(\d+)$/iu);
        return match?.[1]||'';
      }
      function addRow(group,client) {
        const row=tdaNode(group,'div','client-row');
        const label=tdaNode(row,'label','client-label');
        tdaNode(label,'span','client-number',client.num?'К-'+client.num:'без номер');
        const select=tdaNode(label,'select','input');
        for(const [key,text] of Object.entries(modes)) {
          tdaNode(select,'option','option',text).value=key;
        }
        let saved=client.mode;
        select.value=saved;
        const save=tdaButton(row,'Потвърди',confirmMode,'primary');
        save.disabled=true;
        const status=tdaMessage(row,'');
        status.hidden=true;
        select.onchange=()=>{
          if(!visible()) return;
          save.disabled=select.value===saved;
          status.hidden=true;
        };
        async function confirmMode() {
          const selected=select.value;
          if(busy || !visible() || !body.contains(row) || selected===saved || !Object.hasOwn(modes,selected)) return;
          const before=version;
          lock(true);
          status.textContent='Записване…';
          status.hidden=false;
          let confirmed=false;
          try {
            const {data,error}=await ctx.db.rpc('nd_agenda_client',{
              p_id:client.id,p_mode:selected,p_expected:saved
            });
            confirmed=!error && data===true;
          } catch { /* Проверяваме състоянието от сървъра, без да повтаряме записа. */ }
          finally {if(current()) lock(false);}
          if(!visible()) return;
          if(!confirmed || before!==version) return refreshClients(!confirmed);
          saved=selected;
          save.disabled=true;
          status.textContent='Записано';
          select.focus({preventScroll:true});
        }
      }
      async function refreshClients(conflict=false) {
        if(!visible()) return;
        const request=++version;
        body.replaceChildren();
        tdaNode(body,'div','muted','Изборът важи само за личния ти подбор и не променя данните в CRM. Потвърди само активни клиенти на етап подбор, които не са на етап кредит. При съмнение остави „За уточнение“.');
        if(conflict) tdaMessage(body,'Промяната не е потвърдена. Провери актуалния избор в списъка.',true);
        const progress=tdaMessage(body,'Зареждане на клиентите…');
        try {
          const {data,error}=await ctx.db.rpc('nd_agenda_clients');
          if(!visible() || request!==version) return;
          if(error || !Array.isArray(data)) throw new Error();
          const clients=data.map(c=>{
            if(typeof c?.id!=='string' || !c.id.trim() || typeof c.rent!=='boolean' || !Object.hasOwn(modes,c.mode)) throw new Error();
            return {id:c.id,num:number(c.num),rent:c.rent,mode:c.mode};
          });
          clients.sort((a,b)=>Number(a.rent)-Number(b.rent) || Number(!a.num)-Number(!b.num) ||
            a.num.localeCompare(b.num,'bg',{numeric:true}));
          if(!clients.length) {progress.textContent='Няма клиенти за уточнение.';return;}
          progress.remove();
          for(const rent of [false,true]) {
            const rows=clients.filter(c=>c.rent===rent);
            if(!rows.length) continue;
            const group=tdaNode(body,'div','client-group');
            tdaNode(group,'h5','daily-label',(rent?'Наематели':'Купувачи')+' · '+rows.length);
            for(const client of rows) addRow(group,client);
          }
        } catch {
          if(!visible() || request!==version) return;
          progress.remove();
          tdaMessage(body,'Не успях да заредя клиентите за подбор.',true);
          tdaButton(body,'Зареди отново',()=>refreshClients());
        }
      }
      section.addEventListener('toggle',()=>{
        clear();
        if(!visible()) return;
        // Личните номера се пазят само в отворения панел на текущия брокер.
        watch=setInterval(()=>{if(!visible()) clear();},750);
        refreshClients();
      });
    }
    function render(focusId) {
      const open=new Set();
      const expanded=new Set();
      for(const entry of list.children) {
        if(entry.querySelector('details.tda-details[open]')) open.add(entry.dataset.id);
        if(entry.querySelector('[aria-expanded="true"]')) expanded.add(entry.dataset.id);
      }
      list.replaceChildren();
      // Получаваме правилата с всяко задание, но ги показваме само веднъж.
      const uniqueRules=new Set(records.map(r=>r.rules?.trim()).filter(Boolean));
      rules.textContent=[...uniqueRules].join('\n\n');
      common.hidden=!rules.textContent;
      if(common.hidden) common.open=false;
      if(!records.length) {info('Нямаш ежедневни задачи.');return;}
      const total=records.filter(r=>status(r)==='active').length;
      const zone=records.some(r=>r.cadence)?' · Всеки ден по софийско време':'';
      info('Активни · '+total+' от '+records.length+zone);
      for(const item of records) {
        const card=tdaNode(list,'article','item');
        card.dataset.id=item.id;
        if(item.kind) card.dataset.kind=item.kind;
        const head=tdaNode(card,'div','row');
        schedule(head,item);
        const state=status(item);
        const badge=tdaNode(head,'span','badge',states[state]);
        badge.dataset.state=state;
        tdaNode(card,'h4','title',item.title);
        const dates=[];
        if(item.starts_on) dates.push('От '+day(item.starts_on));
        if(item.ends_on) dates.push((dates.length?'до ':'До ')+day(item.ends_on)+' включително');
        if(dates.length) tdaNode(card,'div','muted',dates.join(' '));
        outcome(card,item);
        if(item.details?.trim()) {
          const summary=item.details.length>280;
          const notes=tdaNode(card,summary?'details':'div','daily-notes');
          tdaNode(notes,summary?'summary':'strong',summary?'summary':'daily-label',summary?'Виж отчета от проверката':'Данни и проверки');
          tdaNode(notes,'div','text',item.details);
        }
        const detail=tdaNode(card,'details','details');
        detail.open=open.has(item.id);
        tdaNode(detail,'summary','summary','Пълно задание');
        tdaNode(detail,'div','text',item.prompt);
        if(item.kind==='matches') clientSelection(card);
        if(item.kind==='messenger' && item.last_status==='blocked' && typeof ctx.open==='function') tdaButton(card,'Лични връзки с приложения',()=>ctx.open('apps'));
        result(card,item);
        if(expanded.has(item.id)) card.querySelector('.tda-daily-expand')?.click();
        if(allowed(item)) {
          const controls=tdaNode(card,'div','buttons');
          const toggle=tdaButton(controls,item.enabled?'Пауза':'Възобнови',()=>load(item));
          if(focusId===item.id) toggle.focus({preventScroll:true});
        }
      }
    }
    load();
  }

  // Обръщаме софийския час към UTC независимо от часовата зона на устройството.
  // В деня на смяна на часа локалната минута може да липсва или да се среща два пъти.
  function tdqTimeTools() {
    const clock=new Intl.DateTimeFormat('sv-SE',{
      timeZone:'Europe/Sofia',year:'numeric',month:'2-digit',day:'2-digit',
      hour:'2-digit',minute:'2-digit',hourCycle:'h23'
    });
    function local(ms) {
      const parts=Object.fromEntries(clock.formatToParts(ms).map(p=>[p.type,p.value]));
      return parts.year+'-'+parts.month+'-'+parts.day+'T'+parts.hour+':'+parts.minute;
    }
    function instants(day,hour) {
      const stamp=day+'T'+hour;
      const wall=Date.parse(stamp+':00Z');
      if(!Number.isFinite(wall)) return [];
      const offsets=new Set();
      for(const check of [wall-86400000,wall+86400000]) {
        offsets.add(Date.parse(local(check)+':00Z')-check);
      }
      return [...offsets].map(offset=>wall-offset).filter(at=>local(at)===stamp).sort((a,b)=>a-b);
    }
    return {local,instants};
  }
  function dotQueue(root,source,prefill='') {
    const ctx=tdaPrivateView(root,source);
    if(!ctx) return;
    const owner=ctx.userKey;
    const page=tdaNode(root,'div','page');
    page.classList.add('tdq-panel');
    const {box,row}=tdaSection(page,'Моите чернови');
    const editor=tdaEditor(box,row,'Нова задача','Стартирай');
    const {form,fields,title,toggle}=editor;
    const submit=form.querySelector('button[type="submit"]');
    const intro=tdaNode(box,'p','muted','Dot подготвя чернова във фонов режим с избрания модел и личните ти инструкции. Можеш да затвориш този панел. Dot не изпраща съобщения и не променя записи в CRM.');
    box.insertBefore(intro,form);
    const clock=tdqTimeTools();
    const frequencies={once:'Еднократно',daily:'Всеки ден',weekdays:'От понеделник до петък',weekly:'Всяка седмица'};
    const states={queued:'На опашка',running:'В процес на подготовка',done:'Готова',paused:'На пауза',error:'Грешка'};
    const projects=ctx.projects().filter(p=>p?.id && p.title);
    const projectNames=new Map(projects.map(p=>[p.id,p.title]));
    const bar=tdaNode(box,'div','row');
    const status=tdaMessage(bar,'Зареждане…');
    const refresh=tdaButton(bar,'Обнови',()=>load(false));
    const list=tdaNode(box,'div','stack');
    let jobs=[], loaded=false, saving=false, generation=0, timer;
    function valid() {
      if(!page.isConnected || !root.contains(page)) return false;
      if(ctx.isOwner()) return true;
      clearTimeout(timer);
      page.remove();
      return false;
    }
    function notice(text,bad=false) {
      status.className=bad?'tda-alert':'tda-muted';
      if(status.textContent!==text) status.textContent=text;
    }
    function field(parent,name,label,kind='input') {
      const f=tdaLabel(parent,label,kind);
      f.name=name;
      return f;
    }
    function options(select,map) {
      for(const [key,value] of Object.entries(map)) tdaNode(select,'option','option',value).value=key;
    }
    title.name='title';
    title.placeholder='Например „Обзор на седмицата“';
    const prompt=field(fields,'prompt','Какво да подготви Dot?','textarea');
    prompt.placeholder='Опиши какво да съдържа черновата и за кого е предназначена.';
    prompt.maxLength=6000;prompt.rows=4;
    const project=field(fields,'project_id','Проект','select');
    project.required=false;
    tdaNode(project,'option','option','Без проект').value='';
    for(const p of projects) tdaNode(project,'option','option',p.title).value=p.id;
    project.parentElement.hidden=!projects.length;
    const projectHint=tdaNode(fields,'span','muted','Към заявката ще се добавят инструкциите на проекта.');
    const opt=tdaNode(fields,'label','queue-opt');
    const include=tdaNode(opt,'input','queue-check');
    include.type='checkbox';include.name='include_tasks';
    const optText=tdaNode(opt,'span','text');
    const start=field(fields,'start','Начало','select');
    options(start,{now:'Възможно най-скоро',later:'На избрана дата и час'});
    const when=tdaNode(fields,'div','queue-when');
    const date=field(when,'date','Дата');date.type='date';
    const time=field(when,'time','Час в София');time.type='time';time.step='60';
    const cadence=field(fields,'cadence','Повторение','select');
    options(cadence,frequencies);
    const hint=tdaMessage(fields,'');
    const issue=tdaMessage(fields,'',true);
    issue.hidden=true;
    function explain() {
      const now=Date.now();
      const scheduled=start.value==='later';
      const floor=clock.local(now).slice(0,10);
      date.min=floor;
      when.hidden=!scheduled;
      date.required=time.required=scheduled;
      date.disabled=time.disabled=!scheduled;
      projectHint.hidden=!project.value;
      optText.textContent='Включи в заявката към модела заглавията, статуса и сроковете на до 100 '+(project.value?'задачи от проекта.':'лични задачи.');
      submit.textContent=scheduled?'Планирай':'Стартирай';
      const times=scheduled?clock.instants(date.value,time.value):[now];
      const at=times[times.length-1];
      let error='';
      if(scheduled && date.value && time.value) {
        if(!times.length) error='Този час не съществува в София при смяната на времето. Избери друг час.';
        else if(at<=now) error='Избери бъдеща дата и час за София.';
      }
      time.setCustomValidity(error);
      prompt.setCustomValidity(!prompt.value.trim()?'Опиши задачата.':prompt.value.length>6000?'Съкрати заявката до 6000 знака.':'');
      const repeat=cadence.value!=='once';
      const lines=[scheduled?'Началото е по софийско време.':'Задачата ще влезе в опашката веднага. Проверява се всяка минута.'];
      if(cadence.value==='weekdays' && Number.isFinite(at) && [0,6].includes(new Date(clock.local(at).slice(0,10)+'T12:00Z').getUTCDay())) {
        lines.push('Първото изпълнение е през уикенда. Само повторенията ще са от понеделник до петък.');
      }
      if(times.length>1) lines.push('Избраният час се повтаря. Ще използваме втория, след смяната на времето.');
      if(repeat) lines.push('Повторенията следват часа в София. Ще виждаш последната готова чернова.');
      hint.textContent=error || lines.join(' ');
      hint.className=error?'tda-alert':'tda-muted';
      issue.hidden=true;
      return at;
    }
    function defaults() {
      const next=clock.local(Math.ceil((Date.now()+3600000)/60000)*60000);
      [date.value,time.value]=next.split('T');
      include.checked=false;
      explain();
    }
    defaults();
    form.addEventListener('reset',()=>queueMicrotask(defaults));
    // Смяната на проекта променя обхвата на споделените задачи.
    project.addEventListener('change',()=>{include.checked=false;explain();});
    form.addEventListener('input',explain);
    toggle.disabled=true;
    function showEditor(text) {
      if(!valid()) return;
      editor.show(true);
      prompt.value=text;
      title.value=text.trim().split(/\r?\n/)[0].slice(0,title.maxLength);
      explain();
    }
    const columns='id,owner_id,title,prompt,project_id,include_tasks,cadence,next_at,enabled,status,result,last_error,created_at,updated_at';
    async function request(op,values) {
      if(!valid()) throw new Error('auth');
      if(!ctx.db?.from) throw new Error('offline');
      const table=ctx.db.from('nd_dot_work');
      let query;
      const read=op==='list' || op==='check';
      if(read) {
        const select=op==='check'?'id,owner_id,enabled,status,next_at,updated_at':columns;
        query=table.select(select).eq('owner_id',owner).order('created_at',{ascending:false});
      }
      else if(op==='create') query=table.insert({...values,owner_id:owner}).select(columns);
      else {
        const remove=op==='delete';
        query=(remove?table.delete():table.update({enabled:values.enabled}))
          .eq('id',values.id).eq('owner_id',owner).select(remove?'id,owner_id':columns);
      }
      const {data,error}=await query;
      if(!valid()) throw new Error('auth');
      if(error || !Array.isArray(data)) throw new Error(error?.code==='42501'?'denied':'offline');
      if(data.some(r=>!r?.id || r.owner_id!==owner)) throw new Error('denied');
      if(!read && (data.length!==1 || (op!=='create' && data[0].id!==values.id) ||
        (op==='toggle' && data[0].enabled!==values.enabled))) throw new Error('unconfirmed');
      return data;
    }
    function active(r) {
      return r.status==='running' || r.enabled && r.status==='queued';
    }
    function schedule() {
      clearTimeout(timer);
      if(!valid() || saving || !jobs.some(active)) return;
      timer=setTimeout(()=>{
        if(!valid()) return;
        if(document.hidden || !page.getClientRects().length) schedule();
        else load(true);
      },8000);
    }
    function problem(e,write) {
      if(e.message==='denied' || e.message==='auth') {
        loaded=false;jobs=[];list.replaceChildren();cards.clear();
        form.hidden=true;toggle.setAttribute('aria-expanded','false');
        notice('Нямаш достъп до тези задачи. Провери профила си.',true);
      } else if(write) {
        notice('Промяната не е потвърдена. Обнови списъка, преди да опиташ пак.',true);
        if(!form.hidden) {
          issue.textContent=status.textContent;
          issue.hidden=false;
        }
      } else {
        notice(loaded?'Обновяването не успя. Виждаш последните заредени данни.':'Фоновата работа временно не е достъпна. Опитай пак с „Обнови“.',true);
      }
    }
    async function load(quiet) {
      if(saving || !valid()) return;
      clearTimeout(timer);
      const ticket=++generation;
      refresh.disabled=true;
      if(!quiet) notice('Зареждане…');
      try {
        // Не изтегляме всички лични чернови при всяка проверка на статуса.
        if(quiet) {
          const states=await request('check');
          if(ticket!==generation || !valid()) return;
          const same=states.length===jobs.length && states.every((row,i)=>
            ['id','status','enabled','next_at','updated_at'].every(key=>row[key]===jobs[i][key]));
          if(same) {showCount();return;}
        }
        const records=await request('list');
        if(ticket!==generation || !valid()) return;
        loaded=true;sync(records);
        if(prefill) {showEditor(String(prefill));prefill='';}
      } catch(e) {
        if(ticket===generation && valid()) problem(e,false);
      } finally {
        if(ticket===generation && valid()) {
          refresh.disabled=false;toggle.disabled=!loaded;
          schedule();
        }
      }
    }
    async function mutate(op,values) {
      if(saving || !loaded || !valid()) return;
      // Игнорираме стар отговор от автоматичното опресняване по време на запис.
      generation++;clearTimeout(timer);
      saving=true;tdaBusy(page,true);notice('Записване…');
      try {
        const [record]=await request(op,values);
        if(!valid()) return;
        if(op==='create') {
          editor.show(false);
          sync([record,...jobs]);
          ctx.toast('Задачата е добавена в опашката.');
        } else {
          sync(op==='delete'?jobs.filter(r=>r.id!==record.id):jobs.map(r=>r.id===record.id?record:r));
          ctx.toast(op==='delete'?'Задачата е изтрита.':record.enabled?'Задачата е възобновена.':'Задачата е на пауза.');
        }
      } catch(e) {
        if(valid()) problem(e,true);
      } finally {
        saving=false;
        if(valid()) {
          tdaBusy(page,false);refresh.disabled=false;toggle.disabled=!loaded;
          if(!form.hidden && loaded) submit.disabled=false;
          if(!loaded) {form.hidden=true;toggle.setAttribute('aria-expanded','false');}
          schedule();
        }
      }
    }
    form.onsubmit=e=>{
      e.preventDefault();
      const next=explain();
      if(!form.reportValidity() || !Number.isFinite(next) || !valid()) return;
      const values={
        title:title.value.trim(),prompt:prompt.value.trim(),cadence:cadence.value,
        next_at:new Date(next).toISOString(),project_id:project.value||null
      };
      if(include.checked) values.include_tasks=true;
      mutate('create',values);
    };
    function draft(card,r) {
      const text=r.result;
      const group=tdaNode(card,'div','queue-draft');
      tdaNode(group,'strong','queue-label',r.status==='done'?'Готова чернова':'Последна готова чернова');
      const preview=tdaNode(group,'div','text',text);
      const long=text.length>280 || text.split('\n').length>5;
      if(long) {
        preview.classList.add('tdq-preview');
        const expand=tdaButton(group,'Покажи цялата чернова',()=>{
          const collapsed=preview.classList.toggle('tdq-preview');
          expand.textContent=collapsed?'Покажи цялата чернова':'Свий черновата';
          expand.setAttribute('aria-expanded',String(!collapsed));
        },'queue-link');
        expand.setAttribute('aria-expanded','false');
      }
      const buttons=tdaNode(group,'div','buttons');
      tdaButton(buttons,'Отвори в чата',()=>{if(valid())ctx.chat(text);},'primary');
      tdaButton(buttons,'Копирай',async()=>{
        if(!valid()) return;
        try {
          await navigator.clipboard.writeText(text);
          if(valid()) ctx.toast('Черновата е копирана.');
        } catch {if(valid()) ctx.toast('Копирането е недостъпно. Избери текста ръчно.');}
      });
      tdaButton(buttons,'Изтегли',()=>{
        if(!valid()) return;
        try {
          const filename=r.title.replace(/[^\p{L}\p{N} _-]/gu,'').trim().slice(0,80)||'Dot';
          exportFile(text,filename+'.txt');
        } catch {ctx.toast('Браузърът не успя да изтегли файла.');}
      });
    }
    function render(r) {
      const card=tdaNode(list,'article','item');
      card.classList.add('tdq-job');
      const head=tdaNode(card,'div','row');
      const state=r.status==='queued' && !r.enabled?'paused':r.status;
      const badge=tdaNode(head,'span','badge',states[state]||'Няма статус');
      badge.dataset.state=state;
      tdaNode(head,'span','muted',frequencies[r.cadence]);
      tdaNode(card,'strong','title',r.title);
      const scheduled=['queued','paused'].includes(state);
      const label=scheduled?(state==='paused'?'Планирано':'Следващо изпълнение'):'Обновено';
      tdaNode(card,'div','muted',label+' · '+tdaTime(scheduled?r.next_at:r.updated_at||r.created_at)+' · София');
      if(state==='running') tdaNode(card,'div','muted','Заявката вече е подадена. При пауза Dot няма да запази отговора от това изпълнение.');
      const detail=tdaNode(card,'details','details');
      tdaNode(detail,'summary','summary','Указания и контекст');
      const body=tdaNode(detail,'div','stack');
      tdaNode(body,'div','text',r.prompt);
      if(r.project_id) tdaNode(body,'div','muted','Проект · '+(projectNames.get(r.project_id)||'Недостъпен'));
      tdaNode(body,'div','muted',r.include_tasks?'Включени са личните задачи и срокове.':'Без лични задачи и срокове.');
      if(r.last_error) tdaNode(card,'div','alert',String(r.last_error).slice(0,500));
      if(r.result) draft(card,r);
      const actions=tdaNode(card,'div','buttons');
      if(scheduled || state==='running' || state==='error') {
        const label=state==='error' && !r.enabled?'Опитай отново':!r.enabled?'Възобнови':'Пауза';
        tdaButton(actions,label,()=>mutate('toggle',{id:r.id,enabled:!r.enabled}));
      }
      if(state!=='running') {
        tdaButton(actions,'Изтрий',()=>{
          if(valid() && window.confirm('Да изтрия ли „'+r.title+'“ заедно със запазената чернова? Действието е необратимо.')) {
            mutate('delete',{id:r.id});
          }
        },'danger');
      }
      return card;
    }
    // Запазваме разгънатите чернови, фокуса и избрания текст при опресняване.
    const cards=new Map();
    function sync(records) {
      jobs=records;
      const ids=new Set(jobs.map(r=>r.id));
      for(const [id,entry] of cards) {
        if(!ids.has(id)) {entry.node.remove();cards.delete(id);}
      }
      list.querySelector('.tdq-empty')?.remove();
      jobs.forEach((r,index)=>{
        const previous=cards.get(r.id);
        const snapshot=JSON.stringify(r);
        let node=previous?.node;
        if(previous?.snapshot!==snapshot) {
          const old=node;
          node=render(r);
          if(old) {
            if(old.querySelector('details').open) node.querySelector('details').open=true;
            if(old.querySelector('[aria-expanded="true"]')) node.querySelector('[aria-expanded="false"]')?.click();
            old.remove();
          }
          cards.set(r.id,{node,snapshot});
        }
        if(list.children[index]!==node) list.insertBefore(node,list.children[index]||null);
      });
      if(!jobs.length) {
        const empty=tdaNode(list,'div','item');
        empty.classList.add('tdq-empty');
        tdaNode(empty,'strong','title','Още нямаш фонови задачи');
        tdaNode(empty,'div','muted','Създай задача за чернова на оферта, писмо или седмичен обзор.');
      }
      showCount();
    }
    function showCount() {
      const count=jobs.filter(active).length;
      notice('Общо · '+jobs.length+(count?'  /  Активни · '+count:''));
    }
    load(false);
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

/* Отваря се само от бутона за публичното хранилище в личен проект на Dot. */
function dotRepository(root,ctx,p) {
  const box=document.createElement('section');
  box.className='tgr-repo';root.replaceChildren(box);
  const uid=ctx.userKey,id=p?.id,uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
  const repo=/^https:\/\/github\.com\/([a-z0-9_-]{1,39})\/([a-z0-9_.-]{1,100})\/?$/i.exec(p?.repo||'');
  const name=repo?.[2].replace(/\.git$/i,'');
  const alive=()=>box.isConnected && ctx.userKey===uid && ctx.isOwner();
  const el=(parent,tag,kind,text)=>{
    const node=document.createElement(tag);node.className='tgr-'+kind;
    if(text!=null) node.textContent=text;
    parent.append(node);return node;
  };
  if(!alive() || !uuid.test(uid) || !uuid.test(id) || !name || /^\.+$/.test(name)) {
    el(box,'p','message','Провери профила и адреса на хранилището в проекта.');return;
  }
  const slug=repo[1]+'/'+name,api='https://api.github.com/repos/'+slug;
  const max=20*1024*1024,sha=/^[a-f0-9]{40}$/i;
  const errors={
    404:'Хранилището липсва или е частно. Оттук се виждат само публични хранилища.',
    409:'Хранилището е празно.',
    429:'Достигнат е лимитът за заявки към GitHub. Опитай по-късно.',
    403:'GitHub отказа достъп. Опитай по-късно.',
    file:'Не успях да прочета файла от GitHub.',
    save:'Не успях да запазя файла. Провери връзката с личното хранилище.'
  };
  let busy=false,request,recursive=true,cache,folder='',entries=[],count=60;
  const folders=new Map(),saved=new Set();
  const observer=new MutationObserver(()=>{
    if(!alive()) {observer.disconnect();request?.abort();cache=null;box.replaceChildren();}
  });
  for(let parent=root;parent;parent=parent.parentNode) observer.observe(parent,{childList:true});
  function button(parent,label,run,kind='button') {
    const b=el(parent,'button',kind,label);b.type='button';
    b.onclick=()=>{if(alive()&&!busy)run();};
    return b;
  }
  const top=el(box,'div','tools');
  el(top,'strong','title',slug);
  button(top,'Обнови',load);
  button(top,'Лични файлове',()=>ctx.open('library'));
  const detail=el(box,'p','hint','Публично хранилище · Само за четене');
  const status=el(box,'div','message');status.setAttribute('role','status');
  const browser=el(box,'div','browser'),viewer=el(box,'div','viewer');
  browser.hidden=viewer.hidden=true;
  const search=el(browser,'input','search');
  search.type='search';search.setAttribute('aria-label','Търси файлове и папки');
  search.oninput=()=>{count=60;render();};
  const nav=el(browser,'div','crumbs'),rows=el(browser,'div','rows');

  // Никога не следваме URL от отговора. Към GitHub отиват само публични имена и Git SHA.
  async function get(suffix,raw=false) {
    if(!alive())throw Error();
    request=new AbortController();
    const timer=setTimeout(()=>request.abort(),25000);
    try {
      const response=await fetch(api+suffix,{method:'GET',mode:'cors',credentials:'omit',
        redirect:'error',referrerPolicy:'no-referrer',cache:'no-store',signal:request.signal,
        headers:{Accept:raw?'application/vnd.github.raw+json':'application/vnd.github+json'}});
      if(!response.ok) throw Error(String(response.status));
      if(!raw) return await response.json();
      if(Number(response.headers.get('content-length'))>max) throw Error('file');
      return await response.arrayBuffer();
    } finally {clearTimeout(timer);}
  }
  async function work(label,fn) {
    if(!alive()||busy)return;
    busy=true;box.setAttribute('aria-busy','true');status.textContent=label;
    box.querySelectorAll('button:not(:disabled),input').forEach(b=>{b.dataset.wait='';b.disabled=true;});
    try {
      const message=await fn();
      if(alive())status.textContent=message||'';
    } catch(e) {
      if(alive())status.textContent=errors[e.message]||'Връзката с GitHub не е налична. Опитай отново.';
    } finally {
      box.querySelectorAll('[data-wait]').forEach(b=>{delete b.dataset.wait;b.disabled=false;});
      busy=false;box.setAttribute('aria-busy','false');
    }
  }
  function parse(tree,prefix='') {
    if(!Array.isArray(tree.tree))throw Error();
    return tree.tree.filter(item=>item&&sha.test(item.sha)&&
      typeof item.path==='string' && item.path.length<=4096 &&
      !/[\\\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(item.path) &&
      item.path.split('/').every(part=>part&&part!=='.'&&part!=='..') &&
      (item.type==='tree'||(item.type==='blob'&&item.mode!=='120000'&&Number.isSafeInteger(item.size)&&item.size>=0))
    ).map(item=>{
      const path=prefix+item.path;
      const dir=item.type==='tree';
      if(dir)folders.set(path+'/',item.sha);
      return {path,dir,sha:item.sha,size:item.size,name:item.path.split('/').pop()};
    }).sort((a,b)=>Number(b.dir)-Number(a.dir)||a.path.localeCompare(b.path));
  }
  function load() {
    work('Зареждам от GitHub…',async()=>{
      const meta=await get('');
      if(meta.private!==false||meta.full_name?.toLowerCase()!==slug.toLowerCase())throw Error('404');
      const branch=meta.default_branch;
      if(typeof branch!=='string'||!branch||/^\.+$/.test(branch))throw Error();
      const path='/git/trees/'+encodeURIComponent(branch);
      let result=await get(path+'?recursive=1');
      const large=!!result.truncated;
      if(large)result=await get(path);
      if(!alive())return;
      recursive=!large;folders.clear();folders.set('',sha.test(result.sha)?result.sha:encodeURIComponent(branch));
      entries=parse(result);folder='';search.value='';count=60;cache=null;
      detail.textContent=branch+' · Само за четене'+(large?' · Голямо хранилище, търси в отворената папка.':'');
      search.placeholder=large?'Търси в тази папка':'Търси във всички папки';
      browser.hidden=false;viewer.hidden=true;viewer.replaceChildren();
      render();
    });
  }
  function navigate(next) {
    if(!folders.has(next))return;
    if(recursive)return openFolder();
    work('Зареждам папката…',async()=>{
      const tree=await get('/git/trees/'+folders.get(next));
      if(!alive())return;
      entries=parse(tree,next);openFolder();
      if(tree.truncated) return 'GitHub върна само част от съдържанието на папката.';
    });
    function openFolder() {
      folder=next;search.value='';count=60;render();root.scrollTop=0;
    }
  }
  function render() {
    nav.replaceChildren();rows.replaceChildren();
    button(nav,'Начало',()=>navigate(''),'link');
    let prefix='';
    for(const part of folder.split('/').filter(Boolean)) {
      prefix+=part+'/';const next=prefix;
      el(nav,'span','hint','/');button(nav,part,()=>navigate(next),'link');
    }
    const query=search.value.trim().toLowerCase();
    const matches=entries.filter(item=>query?item.path.toLowerCase().includes(query):
      item.path.startsWith(folder)&&!item.path.slice(folder.length).includes('/'));
    if(!matches.length)el(rows,'p','hint',query?'Няма съвпадения.':'Папката е празна.');
    for(const item of matches.slice(0,count)) {
      const row=el(rows,'div','row'),label=query?item.path:item.name;
      if(item.dir) {
        button(row,label,()=>navigate(item.path+'/'),'folder');
        el(row,'span','hint','Папка ›');
      } else {
        const tooBig=item.size>max;
        const text=el(row,'div','info');
        if(tooBig)el(text,'span','name',label);
        else button(text,label,()=>preview(item),'name');
        el(text,'span','hint',tooBig?'Над 20 МБ':size(item.size));
        if(!tooBig)saveButton(row,item);
      }
    }
    if(matches.length>count)button(rows,'Още файлове',()=>{count+=60;render();});
  }
  function size(bytes) {
    return bytes<1024?bytes+' Б':bytes<1048576?Math.ceil(bytes/1024)+' КБ':(bytes/1048576).toFixed(1)+' МБ';
  }
  async function bytes(item) {
    if(cache?.sha===item.sha)return cache.data;
    const data=await get('/git/blobs/'+item.sha,true);
    if(!alive()||data.byteLength!==item.size||data.byteLength>max)throw Error('file');
    cache={data,sha:item.sha};return data;
  }
  function saveButton(row,item) {
    if(saved.has(item.sha+':'+item.path))return el(row,'span','saved','Запазен');
    const btn=button(row,'Запази',()=>save(item,btn),'save');
    btn.title='Запази в личните файлове на проекта';
    btn.setAttribute('aria-label','Запази '+item.name+' в проекта');
  }
  function save(item,btn) {
    work('Запазвам в проекта…',async()=>{
      const data=await bytes(item);
      if(!alive())return;
      const name=item.name;
      const ext=name.match(/\.([a-z0-9]{1,12})$/i)?.[1].toLowerCase()||'bin';
      const code=btoa(String.fromCharCode(...new TextEncoder().encode(name)))
        .replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
      if(!code||code.length>840)throw Error('save');
      const path=uid+'/'+id+'/'+crypto.randomUUID()+'.'+code+'.'+ext;
      const file=new File([data],name,{type:'application/octet-stream'});
      const {error}=await ctx.db.storage.from('nd-dot-files').upload(path,file,
        {upsert:false,cacheControl:'0',metadata:{name}});
      if(error)throw Error('save');
      if(!alive())return;
      saved.add(item.sha+':'+item.path);
      const parent=btn.parentNode;
      btn.remove();saveButton(parent,item);
      ctx.toast('Файлът е запазен в личните файлове на проекта.');
    });
  }
  function preview(item) {
    work('Зареждам файла…',async()=>{
      const data=await bytes(item);
      if(!alive())return;
      const top=root.scrollTop;
      browser.hidden=true;viewer.hidden=false;viewer.replaceChildren();
      const tools=el(viewer,'div','tools');
      button(tools,'Към файловете',()=>{
        viewer.replaceChildren();viewer.hidden=true;browser.hidden=false;render();root.scrollTop=top;
      });
      saveButton(tools,item);
      el(viewer,'strong','title',item.path);
      const part=new Uint8Array(data,0,Math.min(128*1024,data.byteLength));
      let text;
      try {
        if(!part.includes(0))text=new TextDecoder('utf-8',{fatal:true}).decode(part,{stream:part.length<data.byteLength});
      } catch(_) {}
      if(text===undefined)el(viewer,'p','hint','Прегледът е наличен само за текстови файлове в UTF-8.');
      else {
        if(part.length<data.byteLength)el(viewer,'p','hint','Показани са първите 128 КБ. При запазване се копира целият файл.');
        if(!text)el(viewer,'p','hint','Файлът е празен.');
        else el(viewer,'pre','code',text);
      }
      root.scrollTop=0;
    });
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
  const hidePlugins=temporary?()=>{}:pluginMenu(foot,box,draft,()=>ctx.open('apps'));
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
    hidePlugins();
    const property=ownerCommand(prompt);
    const plugin=!property&&matchesPlugin(prompt);
    if((plugin||property) && (temporary||files.length)){
      turn=null;controls();notify('Използвай плъгините в личния Dot без прикачени файлове.');return;
    }
    if(!temporary && !files.length && (plugin||property||prompt.startsWith('/'))){
      let out;
      try{
        if(plugin){
          controls();
          t.wait=node(list,'div','nda-m a wait','Проверявам приложението…');tail();
          out=await runPlugin(prompt,ctx,t.controller.signal);
        }else out=await runDotSkill(prompt,ctx);
        if(!current(t))return;
        if(out!==null){
          if(box.value.trim()===prompt)box.value='';
          if(out.reply){
            const displayPrompt=plugin && out.prompt || prompt;
            if(!messages.length && thread.title==='Нов чат')thread.title=displayPrompt.slice(0,72);
            messages.push({role:'user',text:displayPrompt,at:Date.now(),local:true},
              {role:'assistant',text:out.reply,at:Date.now(),local:true});
            show();save()
          }
          resize();return
        }
      }catch{notify('Командата не завърши. Провери връзката.');return}
      finally{t.wait?.remove();if(out!==null && turn===t){turn=null;controls()}}
    }
    const model=ctx.model();
    const audio=files.some(f=>kind(f)==='audio');
    const names=files.filter(f=>kind(f)!=='audio').map(f=>'📎 '+f.name);
    const visible=voice=>[voice,prompt,...names].filter(Boolean).join('\n');
    const sent=visible(audio?'(гласово съобщение)':'');
    const showError=(text,code='')=>{
      if(!current(t)) return;
      update(t,'error',text);
      if(t.user) {
        save();
        t.wait?.remove();
        const error=node(list,'div','nda-m bot',text);
        if(/^onyx_/.test(code)&&ctx.agents) {
          const other=node(node(error,'div','nda-rt'),'button','','Избери агент n8n в общия чат');
          other.type='button';other.dataset.n8n='';
          other.onmousedown=e=>e.preventDefault(); // полето остава на фокус, за да не се размести списъкът под пръста
          other.onclick=()=>{if(active()) ctx.agents()};
        }
        const tools=node(error,'div','tg-msg-actions');
        if(!/^onyx_(?:not_configured|auth|too_long)$/.test(code))button(tools,'','retry','Опитай отново',()=>retry(messages.indexOf(t.user)));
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
        model,effort:ctx.effort?.(),privateMessages,personalization:ctx.personal()};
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
      t.wait=node(list,'div','nda-m a wait','Обмислям');ctx.waitNote?.(t.wait);
      tail();
      const response=await fetch('/api/assistant',{
        method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},
        cache:'no-store',redirect:'error',signal:t.controller.signal,body:JSON.stringify(payload)
      });
      const result=await response.json();
      if(!current(t)) return;
      if(!response.ok || !result?.ok || result.privateChat!==true || typeof result.text!=='string' || !result.text.trim()) {
        return showError(result?.error || 'Личният разговор е временно недостъпен.',result?.code);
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
      const said=display(answer,messages.length-1);
      const about=[ctx.oldModel?.()?OLD_MODEL:'',result.fallback||''].filter(Boolean).join(' ');
      if(about) node(said,'div','nda-fb',about);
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
  // A broker can explicitly reuse one saved instruction without moving chat
  // history, enabling automatic cross-space retrieval or installing code.
  async function personalSkills(){
    if(!principal()||!isDot()||privateBusy())return;
    const user=owner,view=controller;
    const r=panel('Моите умения от DeepShark');
    const active=()=>r.isConnected&&!win.hidden&&principal()&&user===owner&&isDot()&&view===controller;
    row(r,'tools','Към командите на Dot',skillsView);
    const status=node(r,'p','tg-muted','Зареждам личните ти умения…');
    status.setAttribute('role','status');
    try{
      const session=(await db.auth.getSession()).data?.session;
      if(!active())return;
      if(session?.user?.id!==user||!session.access_token)throw Error('session');
      const res=await fetch('/api/assistant',{method:'POST',cache:'no-store',redirect:'error',
        headers:{'Content-Type':'application/json',Authorization:'Bearer '+session.access_token},
        body:JSON.stringify({action:'learn_list',project_id:window.NDDeepSharkProject&&window.NDDeepSharkProject.id||undefined}),signal:AbortSignal.timeout(18000)});
      if(!active())return;
      if(!res.ok)throw Error('list');
      const data=await res.json();
      if(!active())return;
      if(!data.ok||!Array.isArray(data.items))throw Error('list');
      const all=data.items.filter(x=>['rule','skill'].includes(x?.kind)&&typeof x.text==='string'&&x.text.trim()&&x.text.length<=2400);
      status.textContent=all.length?'Избери инструкция, за да я прегледаш. Само избраният текст ще се добави към черновата.':'Още нямаш лични умения и правила в DeepShark. За да добавиш умение, в чата с Тед напиши „Запази като умение“ и опиши стъпките.';
      for(const [kind,title] of [['skill','Умения'],['rule','Правила']]){
        const items=all.filter(x=>x.kind===kind);
        if(!items.length)continue;
        node(r,'div','tg-kicker',title+' · '+items.length);
        for(const item of items)row(r,'file',item.title||item.text.slice(0,78),()=>{
          if(!active()||privateBusy())return;
          const detail=panel(kind==='skill'?'Използвай умение':'Използвай правило');
          const valid=()=>detail.isConnected&&!win.hidden&&principal()&&user===owner&&isDot()&&view===controller;
          row(detail,'tools','Моите умения от DeepShark',personalSkills);
          const f=input(detail,'Инструкция за задачата',item.text,'instruction',7,6000);
          node(detail,'p','tg-muted','Можеш да редактираш копието. Оригиналът в DeepShark остава същият. Прегледай задачата преди да я изпратиш или планираш.');
          const apply=background=>{
            if(!valid()||privateBusy())return;
            const value=f.value.trim();
            if(!value){f.focus();toast('Въведи инструкция.');return}
            if(background)return open('queue',value);
            const before=el(privateRoot,'.nda-c textarea')?.value?.trim()||'';
            if(before.startsWith('/')){toast('Първо довърши командата в полето за съобщение.');return}
            const text=(before?before+'\n\n':'')+'Инструкция за задачата\n'+value+'\n\n';
            closePanel();view.draft(text);
          };
          row(detail,'new','Добави в личния чат',()=>apply(false),'Преглед и изпращане от теб');
          row(detail,'queue','Използвай за фонова работа',()=>apply(true),'Подготвя формата за изпълнение');
        });
      }
    }catch{
      if(!active())return;
      status.textContent='Уменията на Тед не се заредиха. Провери своята CRM сесия.';
      row(r,'tools','Опитай отново',personalSkills);
    }
  }
  function skillsView(){
    const r=panel('Умения на Dot');r.classList.add('tg-skills');
    node(r,'p','tg-muted','Избери команда, допълни я при нужда и я изпрати. Тези действия се обработват в личния Dot.');
    row(r,'user','Моите умения от DeepShark',personalSkills,'Избери лично правило или запазена инструкция');
    node(r,'div','tg-kicker','Вградени команди · '+dotSkills.length);
    for(const s of dotSkills)
      row(r,'tools',s.command+' · '+s.title,()=>{
        if(privateBusy()||!principal()||!isDot())return;
        closePanel();controller.draft(s.command+' ')
      },s.hint);
  }
  const shortcuts=[
    ['library','Хранилище','library'],['folder','Проекти','projects'],
    ['image','Изображения','images'],['clock','Ежедневни задачи','daily'],
    ['clock','Рутинни задачи','routines'],
    ['computer','Компютър на Dot','computer'],['queue','Фонова работа','queue'],
    ['tools','Умения на Dot','skills'],['branch','Плъгини','apps'],['folder','GitHub','repository'],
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
  function cleanMessages(messages){return messages.map(m=>({role:m.role,text:String(m.text||''),at:m.at||Date.now(),ui_blocks:m.ui_blocks,files:(m.files||[]).filter(f=>/^data:image\/(?:jpeg|png|webp);base64,/.test(f.preview||'')).slice(0,3)}))}
  function threadPreview(t){const last=(t&&t.messages||[]).slice(-1)[0];return String(last&&last.text||'')}
  function sameThreadEntry(a,b){
    if(!a||!b)return false;
    if(String(a.id)===String(b.id))return true;
    return String(a.title||'')===String(b.title||'')&&threadPreview(a)===threadPreview(b)&&Number(a.at||0)===Number(b.at||0);
  }
  function dedupeThreads(threads){
    const seen=new Set(), out=[];
    for(const t of Array.isArray(threads)?threads:[]){
      if(!t||!t.id||seen.has(String(t.id)))continue;
      const prev=out[out.length-1];
      if(prev&&sameThreadEntry(prev,t))continue;
      seen.add(String(t.id)); out.push(t);
    }
    return out;
  }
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
        d.threads=dedupeThreads(d.threads);
        if(!Array.isArray(d.projects))d.projects=[];
        if(!Array.isArray(d.tasks))d.tasks=[];
        d.custom=d.custom||{};
        if(!d.threads.some(t=>t.id===d.current&&!t.archived)){
          const t=d.threads.find(t=>!t.archived)||fresh();d.current=t.id;
          if(!d.threads.includes(t))d.threads.unshift(t)
        }
        store.version=r?.version||0;store.data=d;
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
  function sharedReady(){
    if(channel!=='chat'||!principal()||!current('chat')){
      toast('Изчакай връзка с историята на разговорите.');
      if(alive&&!win.hidden&&!chat())connect();
      return false;
    }
    if(stores.chat.conflict){toast('Друг прозорец е записал промени. Обнови преди да продължиш.');return false}
    return true
  }
  function canSwitchChat(){
    if(!sharedReady())return false;
    if(bridge.busy||el(foot,'.mic.rec')||el(foot,'textarea')?.value||el(foot,'.ted-file')){
      toast('Довърши текущата заявка или запази черновата преди смяна на разговора.');
      return false;
    }
    return true
  }
  function fileScope(){
    const t=current('chat');
    if(channel!=='chat'||!principal()||!t?.id||stores.chat.conflict)return null;
    return JSON.stringify([owner,'chat',t.projectId||'',t.id,bridge.group?.id||''])
  }
  function saveShared(history){
    if(!chat()||!principal())return false;
    const t=current('chat');
    if(!t||bridge.group)return false;
    t.messages=cleanMessages(history);
    if(t.title==='Нов чат'&&t.messages.length)t.title=titleFrom(t.messages.find(m=>m.role==='user')?.text||'DeepShark');
    t.at=Date.now();write('chat');changed();return true
  }
  const titleFrom=t=>String(t||'Нов чат').replace(/\s+/g,' ').slice(0,72);
  function paintShared(s){
    if(!chat()||!principal()||!([chatSkill,n8nSkill].includes(s)))return false;
    const t=current('chat');activeProject=t.projectId||'';bridge.setHistory(t.messages.slice());
    t.messages.forEach(m=>api.add(m.role==='assistant'?'a':'u',(bridge.paintMsg?bridge.paintMsg(m):fmt(m.text)+tedImages(m))));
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
    try{for(const key of Object.keys(sessionStorage))if(key.startsWith('nd-onyx:'))sessionStorage.removeItem(key);sessionStorage.removeItem('nd-ash-chat');sessionStorage.removeItem('nd-ted-mode');localStorage.removeItem('nd-ted-case')}catch{}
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
        if(!el(foot,'textarea')?.value&&!el(foot,'.ted-file')&&!el(foot,'.mic.rec'))resetShared();
        else {list.replaceChildren();paintShared(bridge.skill);followChat(true)}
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
    el(main,'.tg-live-chat')?.remove();
    d.current=id;activeProject=current(k).projectId||'';
    switchTo(k,true);
    if(k==='chat'&&channel==='chat')win.dispatchEvent(new Event('ted-thread-open'));
    write(k)
  }
  function startThread(k,projectId='',data=null){
    if(k==='temp')return switchTo('temp',true);
    if(k==='chat'&&!canSwitchChat())return;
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
    el(main,'.tg-live-chat')?.remove();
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
        token,fmt,fileData,model:()=>ONYX.id,effort:bridge.level,waitNote:bridge.waitNote,agents:toAgents,
        // Стар избран модел в профила: отпада след първия отговор, с една бележка.
        oldModel:()=>{const old=profile?.model;if(!old||old===ONYX.id||bridge.isOnyx?.(old))return false;profile.model=ONYX.id;return true},
        personal:()=>profile?{name:profile.name,nick:profile.nick,tone:profile.tone,instructions:
          [data.dailyInstructions,profile.instructions,dot().projects.find(p=>p.id===data.projectId)?.instructions,profile.note].filter(Boolean).join('\n').slice(0,9600)}:{},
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
      computer:url=>{if(isOwner())dotComputer(url)},
      dailyReply:async entry=>{
        if(!isOwner()||privateBusy()||entry.owner_id!==currentUser||!entry.latest_text)return;
        // Enter the personal conversation only after its owner has finished setup.
        await enterDot(()=>{
          if(!isOwner()||!isDot()||privateBusy())return;
          const key=entry.kind==='evening'?entry.id:entry.id+'@'+entry.latest_date;
          let t=dot().threads.find(item=>item.dailyKey===key);
          if(!t){
            t=fresh();
            t.dailyKey=key;
            t.title=titleFrom(entry.kind==='evening'?entry.title:entry.title+' · '+entry.latest_date.split('-').reverse().join('.'));
            dot().threads.unshift(t)
          }
          t.dailyInstructions=[entry.rules,entry.prompt].filter(Boolean).join('\n\n');
          const delivery=entry.latest_at||entry.latest_date;
          if(t.dailyLatest!==delivery){
            t.messages.push({role:'assistant',text:entry.latest_text,at:Date.parse(entry.latest_at)||Date.now()});
            t.dailyLatest=delivery;
            t.at=Date.now();
          }
          t.archived=false;
          pickThread('dot',t.id);
        })
      },
      legacy:tab=>{closePanel();bridge.legacy(tab)},
      save:()=>{dim();changed();return write('chat')},
      addTask:v=>{
        if(!isOwner())return false;
        dot().tasks.unshift({...v,id:uuid(),state:'pending',at:Date.now(),projectId:activeProject,events:[{at:Date.now(),text:'Създадена задача'}]});
        changed();return write('dot')
      },
      update,stop:id=>{if(controller?.busy()&&dot().tasks.find(t=>t.id===id)?.thread===thread()?.id)controller.stop();return update(id,'stopped','Спряна от теб.')},
      pluginChat:text=>{
        if(!isOwner()||privateBusy())return;
        if(!isDot())return enterDot(()=>{if(isOwner())controller?.draft(text)});
        closePanel();controller?.draft(text);
      },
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
    if(!profile)row(form,'clock','Моите ежедневни задачи',()=>open('daily'),'Провери личния си график');
    if(!profile)row(form,'computer','Отвори личния браузър',()=>dotComputer('',form),'Можеш да влезеш в своите сайтове и преди да запазиш настройките.');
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
    if(k==='dot' && p.repo)row(r,'branch','Преглед на файловете в GitHub',
      ()=>dotRepository(panel('Хранилище в GitHub'),context(),p),'Само за публични хранилища');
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
      if(k==='chat'&&!canSwitchChat())return;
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
      const b=row(wrap,t.pinned?'pin':null,t.title,()=>{if(k==='chat'&&!canSwitchChat())return;if(t.archived)t.archived=false;pickThread(k,t.id)},
        term?t.messages.find(m=>m.text.toLowerCase().includes(term))?.text.slice(0,90):'');
      b.oncontextmenu=e=>{e.preventDefault();options(k,t)};
      btn(wrap,'options','Опции за '+t.title,()=>options(k,t))
    }
  }
  // Saved replies can mention files. Neither the text nor a media ID grants access.
  function fileMentions(payload,id,projectId){
    if(payload?.current!==id||!Array.isArray(payload.threads)||!Array.isArray(payload.projects))return null;
    const matches=payload.threads.filter(t=>t?.id===id),t=matches[0];
    if(matches.length!==1||t.archived||t.projectId!==projectId||!Array.isArray(t.messages))return null;
    if(projectId&&payload.projects.filter(p=>p?.id===projectId).length!==1)return null;
    const found=new Map();
    const references=/(?:^|\s)(?:\[([\p{L}\p{N} _.,()+-]{1,120})\]\()?(?:https:\/\/imotinadezhda\.bg)?\/sm\/([\w-]{16,80})\.(pdf|docx?|xlsx?|pptx?|csv|txt|md|png|jpe?g|webp|gif)(\))?(?=$|\s|[.,!;:](?:\s|$))/giu;
    for(const m of t.messages){
      if(m?.role!=='assistant'||typeof m.text!=='string')continue;
      for(const [,caption,key,extension,close] of m.text.matchAll(references)){
        if(!!caption!==!!close)continue;
        const type=extension.toUpperCase(),ref=key+'.'+type;
        const name=caption?.trim();
        if(!found.has(ref))found.set(ref,name&&!/[\w-]{16,}/.test(name)?name+' · '+type:type);
      }
    }
    return [...found.values()]
  }
  async function showChatFiles(){
    const store=stores.chat,scope=fileScope(),t=current('chat');
    if(!scope||bridge.group||bridge.busy||t.archived||typeof t.id!=='string'||typeof t.projectId!=='string')return;
    const {id,projectId}=t,chain=store.chain;
    const root=panel('Файлове в текущия разговор'),ticket=serial;
    if(dialog)dialog.classList.add('tg-chat-files');
    const status=node(root,'p','tg-muted','Проверявам запазения разговор…');
    const valid=()=>ticket===serial&&!win.hidden&&!bridge.group&&!bridge.busy&&scope===fileScope()&&
      stores.chat===store&&chain===store.chain&&current('chat')===t&&t.projectId===projectId&&!t.archived;
    const unavailable='Историята не е потвърдена. Отвори разговора отново.';
    try{
      if(await chain===false||!valid())throw Error();
      const version=store.version,identity=owner;
      if(!Number.isSafeInteger(version)||version<1)throw Error();
      const sessionOK=async()=>{
        const result=await db.auth.getSession();
        return valid()&&!result.error&&result.data?.session?.user?.id===identity&&version===store.version
      };
      if(!await sessionOK())throw Error();
      const {data:r,error}=await db.from('nd_ted_spaces').select('owner_id,space,version,payload')
        .eq('owner_id',identity).eq('space','chat').eq('version',version).maybeSingle();
      if(error||r?.owner_id!==identity||r.space!=='chat'||r.version!==version||!await sessionOK())throw Error();
      const items=fileMentions(r.payload,id,projectId);
      if(!items||!valid())throw Error();
      status.textContent=items.length?'Препратки от запазени отговори. Наличността и правата за сваляне не са проверени.':
        'В запазените отговори няма разпознати препратки към файлове.';
      if(items.length){
        const list=node(root,'ol','');
        for(const label of items)node(list,'li','',label)
      }
    }catch{status.textContent=unavailable}
  }
  function search(k,archive){
    const root=panel(archive?'Архивирани чатове':'Търсене'),field=node(root,'input','tg-input');
    if(k==='chat'&&!archive&&!bridge.group&&!bridge.busy&&fileScope()){
      const ticket=serial,scope=fileScope();
      btn(el(dialog,'.tg-bar'),'library','Файлове в текущия разговор',()=>{
        if(ticket===serial&&scope===fileScope())return showChatFiles()
      })
    }
    field.type='search';field.placeholder='Търси в разговори и проекти';field.setAttribute('aria-label',field.placeholder);
    const results=node(root,'div','tg-results');
    field.oninput=()=>{
      const term=field.value.trim().toLowerCase();results.replaceChildren();
      if(!archive)selected(k).projects.filter(p=>p.title.toLowerCase().includes(term)).forEach(p=>row(results,'folder',p.title,()=>project(k,p)));
      renderThreads(results,k,selected(k).threads.filter(t=>(archive?!!t.archived:!t.archived||(k==='dot'&&term))&&
        (!term||t.title.toLowerCase().includes(term)||t.messages.some(m=>String(m.text).toLowerCase().includes(term)))),term);
    };field.oninput();field.focus();
  }
  async function modelsView(){
    const r=panel('Избор на модел',true),k=channel;
    const opts=node(r,'div','tg-options tg-models');
    const n8nOn=k==='chat'&&skill===n8nSkill;
    const choose=f=>()=>{if(bridge.busy||privateBusy())return;closePanel();f();changed()};
    const own=row(opts,!n8nOn?'check':'tools',ONYX.name,choose(()=>{if(k==='chat')bridge.chooseModel(ONYX.id)}),ONYX.note);
    own.setAttribute('aria-pressed',String(!n8nOn));
    if(k!=='chat')row(opts,'more','Агенти n8n',()=>toAgents(),'Работят в общия чат на Тед');
    else{
      if(bridge.N8N_MODELS&&bridge.chooseN8n){
        node(r,'div','tg-kicker','Агенти n8n');
        const agents=node(r,'div','tg-options tg-models tg-n8n');
        for(const [id,name,note] of bridge.N8N_MODELS){
          const on=n8nOn&&bridge.n8nModelId()===id;
          row(agents,on?'check':'tools',name,choose(()=>bridge.chooseN8n(id)),note).setAttribute('aria-pressed',String(on));
        }
      }
      const more=node(r,'div','tg-options tg-models tg-more');
      row(more,'more',bridge.chooseN8n?'Лимит и умения':'Агенти n8n и умения',()=>{closePanel();el(win,'.nda-skill').click()},'Изразходвани отговори на агентите n8n, AI видео на имот');
      row(more,'settings','Настройки на моделите',()=>context().legacy('model'));
    }
    try{await loadModels()}catch{}
    const off=bridge.onyxOff?.();
    if(off&&r.isConnected){const note=el(own,'small');if(note)note.textContent=off}
  }
  // От личен или временен разговор: агентите n8n са в общия чат. Личният текст не се прехвърля.
  function toAgents(){
    if(privateBusy())return;
    if(channel!=='chat')switchTo('chat');
    if(channel==='chat')modelsView();
  }
  function actions(){
    const r=panel('Прикачи и използвай инструменти',true);
    function pick(mode){closePanel();if(channel==='chat')foot._pick?.(mode);else controller?.pick(mode)}
    for(const [ic,label,mode] of [['image','Снимки','gallery'],['camera','Камера','camera'],['file','Файлове','files']])row(r,ic,label,()=>pick(mode));
    if(channel!=='temp')row(r,'branch','Плъгини',()=>open('apps'),'Google Drive, Notion и други');
    if(isDot()){row(r,'queue','Работи на заден план',()=>open('queue',el(privateRoot,'textarea')?.value||''));
      row(r,'computer','Компютър на Dot',()=>open('computer'));row(r,'library','Лично хранилище',()=>library(activeProject));row(r,'tools','Умения на Dot',skillsView)}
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
    row(r,'home','Апартаменти от собственик',()=>open('owners'),'Личен браузър на Тед · Шумен и Бургас');
    row(r,'tools','Умения на Dot',()=>open('skills'),'Лични команди, проекти и задачи');
    for(const [id,title,ic] of [['learn','Мои правила и умения','tools'],['daily','Ежедневни проверки','clock'],['computer','Облачен компютър','more']])
      row(r,ic,title,use(()=>openTedTool(id)));
    row(r,'folder','Казуси с памет',use(()=>{if(!el(foot,'.nda-case-btn'))setSkill(homeSkill());el(foot,'.nda-case-btn')?.click()}));
    row(r,'file','Настройки на пощата',use(()=>openUi('mail')));
    for(const s of [...embedded,...skills].filter(s=>![chatSkill,n8nSkill].includes(s)))
      row(r,'tools',s.name,use(()=>window.NDAsh.use(s.id)),s.sub);
    node(r,'div','tg-kicker','Роля на Тед');
    for(const [id,name,sub] of [['','Автоматично',''],...MODES])
      row(r,id===bridge.mode?'check':'user',name,use(()=>{setMode(id);changed()}),sub);
  }
  async function dotComputer(url='',setupForm=null){
    if(!principal())return;
    if(!isDot()&&!setupForm)return enterDot(()=>dotComputer(url));
    const own=owner;
    if(!setupForm)closePanel();
    try{
      const pc=await import('/mobile/ted-computer.js?v=26b1');
      if(!principal()||owner!==own||win.hidden||(setupForm?!setupForm.isConnected:!isDot()))return;
      pc.openComputer({token,dot:true,url,task:''})
    }catch{toast('Не успях да заредя компютъра на Dot.')}
  }
  async function propertyView(source){
    const ctx=context(),r=panel('Тед · Апартаменти от собственик');
    const note=node(r,'p','tg-muted','Отварям личния браузър на Тед…');
    try{
      const ui=await import('/mobile/ted-property-search.mjs?v=26live3');
      if(!r.isConnected||!ctx.isOwner())return;
      note.remove();
      ui.propertySearch(r,{...ctx,token,present:()=>{
        if(!ctx.isOwner()||!r.isConnected||channel!=='chat'||bridge.group)return;
        // The live surface sits beside the transcript. It must never enter
        // serialized messages, exports, shared rooms or the model context.
        const old=el(main,'.tg-live-chat');
        if(old&&old!==r)old.remove();
        if(!r.classList.contains('tg-live-chat')){
          r.className='tg-live-chat';
          main.insertBefore(r,foot);
          closePanel();
        }
        r.scrollTop=0;
      },computer:async (url,handoff)=>{
        const pc=await import('/mobile/ted-computer.js?v=27chatgpt20');
        if(ctx.isOwner()&&r.isConnected)return pc.openComputer({token,url,task:'',dot:false,handoff});
      }},source||'all');
    }catch{if(r.isConnected)node(r,'p','tg-muted','Не успях да отворя задачата. Обнови CRM и опитай отново.')}
  }
  function open(v,prefill=''){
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
    if(['activity','routines','profile','library','images','notes','skills','computer','queue','repository'].includes(v)&&!isDot())return enterDot(v);
    if(v==='owners')return propertyView(prefill);
    if(v==='daily')return dotDailyView(panel('Ежедневни задачи'),context());
    if(v==='queue')return dotQueue(panel('Фонова работа'),context(),prefill);
    if(v==='computer')return dotComputer();
    if(v==='tedpc'){closePanel();openTedTool('computer');return}
    if(v==='repository')return projects('dot');
    if(v==='mail'){
      if(privateBusy()||bridge.busy)return;
      closePanel();if(channel!=='chat')switchTo('chat');
      if(channel==='chat')openUi('mail');return;
    }
    if(v==='skills')return skillsView();
    if(v==='notes')return personalNotes();
    if(v==='activity')return dotActivity(panel('Активност'),context());
    if(v==='routines')return dotRoutines(panel('Рутинни задачи'),context());
    if(v==='profile')return setup();
    if(v==='library')return library();
    if(v==='images'){library();el(dialog,'[data-filter="images"]')?.click();return}
    if(v==='apps')return pluginsPage();
    if(v==='temp')return switchTo('temp',true);
    if(v==='new')return channel==='temp'?startThread('temp'):startThread(k,activeProject);
    if(v==='search'||v==='archive')return search(k,v==='archive');
    if(v==='projects')return projects(k);
    if(v==='settings')return settingsPage();
    if(v==='export')return exportFile(selected(k).threads.map(t=>asText(t,k)).join('\n\n──────────\n\n'),'Ted-'+k+'.txt');
    if(v==='options')return channel==='temp'?switchTo('chat'):options(k,current(k));
    if(v==='more')return win.classList.contains('tg-show-more')?closePanel():moreView();
  }
  async function pluginsPage(){
    closePanel();
    let page=el(win,'.nda-page');
    if(!page){page=node(win,'div','nda-page');}
    page.hidden=false;
    page.innerHTML='<div class="nda-setnav"><button type="button" class="tg-row" data-back>← Назад към чата</button></div><div data-plug style="flex:1;overflow:auto"></div>';
    el(page,'[data-back]').onclick=()=>{page.hidden=true;};
    try{const gpt=await import('/mobile/ted-chatgpt.mjs?v=27chatgpt27-lg50');gpt.renderPluginsPage(el(page,'[data-plug]'),token,win);}
    catch{toast('Плъгините не се заредиха.');}
  }
  async function settingsPage(){
    closePanel();
    let page=el(win,'.nda-page');
    if(!page){page=node(win,'div','nda-page');}
    page.hidden=false;
    try{
      const gpt=await import('/mobile/ted-chatgpt.mjs?v=27chatgpt27-lg50');
      gpt.mountShell({win,token,prefs,savePrefs,closeChat:bridge.close,openTedTool,draft});
      const side=el(win,'.nda-side [data-act="settings"]');
      if(side)side.click();
      else tgSettings(panel('Настройки'),context(),'general');
    }catch{tgSettings(panel('Настройки'),context(),'general');}
  }
  function renderChatHistory(){
    const rail=el(win,'.nda-side-scroll');
    if(!rail)return;
    for(const b of rail.querySelectorAll('[data-ted-thread]'))b.remove();
    if(channel!=='chat'||!principal()||!chat())return;
    const rows=dedupeThreads(chat().threads.filter(t=>!t.archived&&(t.pinned||t.messages.length||t.id===chat().current))).sort((a,b)=>a.at-b.at);
    const tidy=[];
    for(const t of rows){if(!tidy.length||!sameThreadEntry(tidy[tidy.length-1],t))tidy.push(t)}
    for(const t of tidy){
      const anchor=el(rail,t.pinned?'[data-thread-group="pinned"]':'[data-thread-group="recent"]');
      if(!anchor)continue;
      const project=chat().projects.find(p=>p.id===t.projectId);
      const label=project?project.title+' · '+t.title:t.title;
      const b=btn(null,null,label,()=>{
        if(canSwitchChat()&&chat().threads.includes(t)&&!t.archived)pickThread('chat',t.id)
      },'nda-nav nda-side-item');
      b.dataset.tedThread='';
      if(t.id===chat().current){b.classList.add('on');b.setAttribute('aria-current','true')}
      if(t.pinned){const ic=node(b,'span','nda-side-ico','📌');ic.setAttribute('aria-hidden','true')}
      node(b,'span','',label).style.cssText='white-space:nowrap;overflow:hidden;text-overflow:ellipsis';
      anchor.after(b)
    }
  }
  function renderSide(){
    if(!side)return;
    renderChatHistory();
    const y=side.scrollTop;side.replaceChildren();
    const k=isDot()?'dot':'chat',data=selected(k);
    const h=node(side,'div','tg-side-head');
    const brand=btn(h,null,'DeepShark',()=>open('home'),'tg-brand');brand.innerHTML='<span>DeepShark</span>';
    btn(h,'search','Търсене',()=>open('search'));
    btn(h,'sidebar','Прибери менюто',()=>open('menu'));
    const tl=(ic,label,key)=>row(side,ic,label,()=>open(key),'',key);
    tl('new','Нов чат','new');tl('branch','Плъгини','apps');tl('computer','Компютър','tedpc');tl('library','Карти / Планове','library');tl('tools','Научено','skills');
    tl('search','Търсене','search');tl('temporary','Временен чат','temp');
    const dbtn=tl('activity',dot()?.profile?.name||'Dot','dot');dbtn.prepend(Object.assign(document.createElement('span'),{innerHTML:avatar(dot()?.profile)}));el(dbtn,'.tg-icon').remove();
    tl('clock','Ежедневни задачи','daily');
    if(isDot()){tl('task','Активност','activity');tl('queue','Фонова работа','queue');tl('computer','Моят компютър','computer');tl('branch','Плъгини','apps');tl('tools','Умения на Dot','skills');tl('lock','Лична памет','notes');tl('clock','По график','routines');tl('library','Хранилище','library');tl('user','Профил на Dot','profile')}
    else {tl('computer','Компютърът на DeepShark','tedpc');tl('home','От собственик','owners');tl('tools','Инструменти','tools');tl('branch','Плъгини','apps')}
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
    document.documentElement.classList.toggle('tg-locked',!win.hidden&&win.classList.contains('tg-full'));
    if(win.hidden)return;
    const vv=window.visualViewport;
    if(vv&&Math.abs(vv.scale-1)>.02)return;
    const h=vv?.height||innerHeight;
    win.style.setProperty('--tg-vh',h+'px');win.style.setProperty('--tg-y',(vv?.offsetTop||0)+'px');
    win.classList.toggle('tg-typing',h<innerHeight-100);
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
  function chooseInComposer(c){
    if(!c||!el(c,'button.att'))return;
    let button=el(c,'.tg-pick-model');
    if(!button){
      button=btn(c,null,'Избери модел',modelsView,'tg-pick-model');
      el(c,'button.att').after(button)
    }
    button.textContent=modelName();button.title='Избери модел · '+button.textContent;
    bridge.levelButton?.(c,!(channel==='chat'&&skill===n8nSkill));
  }
  function syncFooter(){
    const c=el(foot,'.nda-c');if(!c)return;
    const a=el(c,'.att'),b=el(c,'.snd'),ta=el(c,'textarea');
    chooseInComposer(c);chooseInComposer(el(privateRoot,'.nda-c'));
    if(a&&!a.querySelector('svg.tg-icon')){a.innerHTML=icon('plus');a.setAttribute('aria-label','Прикачи и използвай инструменти')}
    if(b){b.innerHTML=icon(bridge.busy?'stop':'send');b.setAttribute('aria-label',bridge.busy?'Спри':'Изпрати')}
    if(ta&&skill===chatSkill)ta.placeholder='Попитайте DeepShark...';
    const has=!!(ta&&ta.value.trim());
    const orb=el(c,'.dotcall'); if(b)b.hidden=!has&&!bridge.busy; if(orb)orb.hidden=has||bridge.busy;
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
      badge.querySelector('span').textContent=p?.name||'Dot';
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
          row(trail,'tools',ONYX.name,modelsView);row(trail,'library','Файлове',()=>library(activeProject));
          row(trail,'branch','Плъгини',()=>open('apps'));row(trail,'queue','Фонова работа',()=>open('queue'));row(trail,'computer','Компютър',()=>open('computer'));row(trail,'tools','Умения',skillsView);row(trail,'clock','График',()=>open('routines'));row(trail,'user','Профил',()=>open('profile'));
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
    win.classList.add('tg-app','tg-full','nda-gpt');
    if(!document.querySelector('link[href*="ted-chatgpt.css"]')){const gpt=document.createElement('link');gpt.rel='stylesheet';gpt.href='/mobile/ted-chatgpt.css?v=27chatgpt27-lg50';document.head.append(gpt);}
    side=node(win,'aside','tg-side');side.setAttribute('aria-label','История и проекти');
    shade=btn(win,null,'Скрий менюто',()=>drawer(false),'tg-shade');
    pane=node(win,'div','tg-pane');
    header=node(pane,'div','tg-header');btn(header,'menu','Меню',()=>open('menu'),'tg-btn','menu');
    btn(header,null,'Избор на модел',()=>open(isDot()?'activity':'models'),'tg-name');
    const label=node(header,'span','tg-landing-name');
    node(label,'b','','Тед');node(label,'small','','Имоти Надежда');
    const voice=btn(header,'voice','Запиши гласово съобщение',()=>el(foot,'.mic')?.click(),'tg-btn tg-voice');
    btn(header,'new','Нов чат',()=>open('new'),'tg-btn','new');
    btn(header,'activity','Активност',()=>open('activity'),'tg-btn','activity');
    btn(header,'options','Опции за чата',()=>open('options'),'tg-btn','options');
    btn(header,'expand','Цял екран',full,'tg-btn tg-expand');
    btn(header,'x','Към CRM',()=>{closePanel();bridge.close()});
    node(pane,'div','tg-trail');
    main=node(pane,'div','tg-main');
    blank=node(main,'div','tg-empty');blank.innerHTML='<b>Откъде да започнем?</b>';
    const tips=node(blank,'div','tg-tips');
    for(const [ic,label,query] of [['library','Интерактивна план-карта','/graphic-card '],['computer','Облачен компютър','Отвори облачния компютър'],['file','Правна проверка на имот','Направи правна проверка на имот']])
      row(tips,ic,label,()=>draft(query));
    main.append(list,foot);privateRoot=node(pane,'div','tg-private');privateRoot.hidden=true;
    bottom=node(pane,'nav','tg-bottom');bottom.setAttribute('aria-label','Меню на DeepShark');
    for(const [key,name] of [['home','Начало'],['dot','Dot'],['more','Още']]){
      const b=btn(bottom,null,name,()=>open(key),'tg-tab',key);
      b.innerHTML=dockIcon(key);
      node(b,'span','',name)
    }
    cover=node(win,'div','tg-overlay');cover.hidden=true;
    cover.onmousedown=e=>{if(e.target===cover)closePanel()};
    // Keep an inner menu opened by a clicked command from closing on the same document click.
    cover.onclick=e=>e.stopPropagation();
    notice=node(win,'div','tg-notice');notice.hidden=true;notice.setAttribute('role','status');
    foot.addEventListener('input',()=>syncFooter());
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
      if(win.hidden||document.querySelector('dialog[open],[data-ted-modal]:not([hidden]),.nda-newdot-modal:not([hidden]),.nda-modal:not([hidden]),.nda-dot-modal:not([hidden])'))return;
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
      if(!['#ted-chat','#ted-dot','#ted-dots','#ted-agenda','#ted-owners','#ted-plugins','#ted-plugins-return','#ted-plugins-cancel'].includes(hash))return;
      // A direct link must never cover the CRM sign-in screen.
      try{await window.ND.ready()}catch{return}
      if(!alive||!window.ND?.user?.id)return;
      if(win.hidden)fab.click();
      if(!win.classList.contains('tg-full'))full();
      if(hash.startsWith('#ted-plugins')){
        await connect();
        if(principal()&&!win.hidden)open('apps');
      }else if(hash==='#ted-owners'){
        await connect();if(principal()&&!win.hidden)open('owners');
      }else if(hash==='#ted-agenda'){
        const id=serial;await connect();
        if(id===serial&&principal()&&!win.hidden)open('daily');
      }else if(hash==='#ted-dots'){
        await connect();
        if(principal()&&!win.hidden)win._hubCtx?.showDot?.();
      }else if(hash==='#ted-dot')enterDot();else connect().then(()=>switchTo('chat'));
    }
    addEventListener('hashchange',linked);linked(true);size();changed();
    import('/mobile/ted-chatgpt.mjs?v=27chatgpt27-lg50').then(function(gpt){ if(gpt.unifyShell) gpt.unifyShell(win); }).catch(function(){});
  }
  function usePrivateCommand(text,attachments=false){
    const property=ownerCommand(text);
    if(property){
      if(attachments){toast('Отвори търсенето без прикачени файлове.');return true}
      if(win.hidden)fab.click();
      const f=el(foot,'textarea');if(f&&f.value.trim()===text.trim()){f.value='';f.style.height=''}
      connect().then(()=>{if(principal()&&!win.hidden)open('owners',property)});
      return true;
    }
    if(!matchesPlugin(text)&&!dotSkills.some(s=>s.command===text.trim().split(/\s/)[0].toLowerCase()))return false;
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
  return {init,changed,toast,open,paintShared,saveShared,sharedReady,fileScope,dotSkills,usePrivateCommand,style:()=>{
    const c=chat()?.custom||{},t=current('chat'),p=chat()?.projects.find(x=>x.id===t?.projectId);
    return {nick:c.nick,tone:c.tone,instructions:[c.instructions,p?.instructions].filter(Boolean).join('\n').slice(0,2000)};
  }};


}
