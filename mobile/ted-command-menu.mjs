const propertyGroups = [
  [
    "obiavi",
    "Обяви",
    "▤",
    [
      [
        "/Listing",
        "Пише ново заглавие, описание и характеристики по потвърдени данни, без текст и телефон на собственик."
      ],
      [
        "/Headline",
        "Дава десет заглавия до 60 знака."
      ],
      [
        "/Translate",
        "Превежда обявата естествено на поисканите езици, без да променя факти."
      ],
      [
        "/RentAd",
        "Пише обява за наем с депозит, срок и условия за домашни любимци."
      ],
      [
        "/property-review",
        "Проверява потвърдените данни, цената, медията и актуалния статус. Връща списък с липси, без да качва нищо."
      ]
    ]
  ],
  [
    "video",
    "Видеа",
    "▷",
    [
      [
        "/property-video",
        "Подготвя сценарий и ред на кадрите за имотно видео 9:16. Без изрязване или зум; посочва липсващите кадри."
      ],
      [
        "/montira-video-edit",
        "Подготвя инструкции на български за монтаж по зададен текст: кадри, надписи, преходи и финал. Не монтира и не публикува автоматично."
      ],
      [
        "/Social",
        "Пише чернова за Instagram и сценарий за 20-секундно видео."
      ],
      [
        "/property-tiktok",
        "Подготвя TikTok чернова с подходящи хаштагове и предложения за разрешена за търговска употреба музика. Непотвърдените данни се отбелязват."
      ]
    ]
  ],
  [
    "snimki",
    "Снимки",
    "▧",
    [
      [
        "/PhotoOrder",
        "Избира корица, ред и надписи; пропуска кадри, които разкриват адрес или лични данни."
      ],
      [
        "/property-photo-check",
        "Преглежда кадрите за дубликати, фасади, разпознаваеми гледки през прозорец, точен адрес и документи. Не променя оригиналите."
      ]
    ]
  ],
  [
    "tarsene",
    "Търсене и сравнение",
    "⌕",
    [
      [
        "/property-search",
        "Подбира оферти по тип, район и бюджет; за външни оферти от собственик иска потвърден телефон и подходяща оригинална снимка."
      ],
      [
        "/Compare",
        "Сравнява два имота по плюсове, минуси и критерии на клиента."
      ],
      [
        "/Yield",
        "Смята брутна и нетна доходност, посочва разходи и граници на сметката."
      ]
    ]
  ],
  [
    "ogledi",
    "Клиенти и огледи",
    "◇",
    [
      [
        "/BuyerFAQ",
        "Подготвя 15 въпроса на купувача с отговори или отбелязани неизвестни."
      ],
      [
        "/Objections",
        "Подготвя отговори на осем типични възражения при сделка."
      ],
      [
        "/Viewing",
        "Прави маршрут за оглед и подсказки за разговор в помещенията."
      ],
      [
        "/FollowUp",
        "Пише имотни чернови след оглед: ден 0, 3 и 7. Не изпраща."
      ],
      [
        "/Pitch",
        "Пише кратка чернова за представяне на услугата към собственик. Не изпраща."
      ]
    ]
  ],
  [
    "dokumenti",
    "Документи",
    "▱",
    [
      [
        "/Checklist",
        "Подготвя приемо-предавателен списък за ключове, уреди и състояние."
      ]
    ]
  ],
  [
    "vizualizatsii",
    "Визуални концепции",
    "◈",
    [
      [
        "/RoomRedesign",
        "Виртуална концепция за обзавеждане със запазени стени, отвори и под."
      ],
      [
        "/NightShot",
        "Показва концептуално същата стая вечер с топло осветление."
      ],
      [
        "/ListingPhoto",
        "Подготвя светла и изправена концептуална снимка; не променя истински кадър за обява."
      ],
      [
        "/FloorPlan3D",
        "Прави обзаведена визуализация отгоре по 2D план, не технически чертеж."
      ],
      [
        "/Declutter",
        "Премахва визуалния безпорядък в концептуално копие, като запазва мебелите."
      ],
      [
        "/EmptyRoom",
        "Показва как би изглеждала стаята без мебели."
      ],
      [
        "/StyleSwap",
        "Предлага три концепции: скандинавска, модерна и класическа."
      ],
      [
        "/Daylight",
        "Симулира естествена дневна светлина без смяна на основните цветове."
      ],
      [
        "/Reuse",
        "Показва как помещението би изглеждало с друго предназначение."
      ],
      [
        "/arqtech-visualization",
        "Подготвя поредица от промптове за архитектурна концепция: скица, обем, рендер, материали, светлина и детайли. Не замества технически проект."
      ],
      [
        "/Renovate",
        "Създава визуализация след ремонт, обозначена като концепция."
      ]
    ]
  ]
];
import {dotSkills} from './ted-skills.mjs?v=26owners1';
import {matchesPlugin} from './ted-plugin-commands.mjs';

const sections = {
  imoti:['Имоти','⌂'], video:['Видеа','▷'], snimki:['Снимки и визуализации','▧'],
  dokumenti:['Документи и преводи','▤'], crm:['CRM и задачи','✓'], prilozheniya:['Приложения','◇']
};
const labels={working:'Работеща команда',template:'Шаблон за копиране',disabled:'Ненастроена'};
const propertyCategory={video:'video',snimki:'snimki',vizualizatsii:'snimki',dokumenti:'dokumenti'};
const propertyInput={
  video:['Данни за имота и списък с налични кадри.','Апартамент 92 м², широк кадър на дневната и две спални.','Сценарий, ред на кадрите и липсващи материали.'],
  snimki:['Кадри от имота и цел на прегледа.','Прикачени снимки, за да избереш корица и ред.','Препоръки за кадрите, без промяна на оригиналите.'],
  vizualizatsii:['Референтна снимка или скица и желан стил.','Снимка на дневната, естествено осветление, модерен стил.','Концепция или промпт за визуализация, не снимка за обява.'],
  dokumenti:['Опис на помещенията и оборудването.','Апартамент с 3 ключа, климатик и 2 електромера.','Контролен списък за приемане и предаване.'],
  ogledi:['Потвърдени данни за имота и критерии на клиента.','Купувач търси светла дневна и две спални.','Подготовка за оглед или чернова за разговор.'],
  tarsene:['Тип, район, бюджет; при сравнение добави офертите.','Тристаен в Шумен, до 130 000 евро.','Сравнение или насоки за подбор според данните.'],
  obiavi:['Вид, квартал, площ, етаж, действителна цена и особености.','Тристаен, Шумен, 92 м², ет. 3, 125 000 евро.','Чернова за обява или искания текст по потвърдените данни.']
};
const withArgs={'/задача':'Подготви оферта','/проект':'Нови имоти','/напомни':'Потвърди оглед','/работи':'Подготви списък с предстоящи огледи'};
const dotSection={ '/olx':'imoti','/собственици':'imoti','/файлове':'dokumenti',
  '/github':'prilozheniya','/приложения':'prilozheniya','/компютър':'prilozheniya' };
const make = (command,title,description,section,status,input,example,result,draft) =>
  ({command,title,description,section,status,input,example,result,draft});
const addExamples=propertyGroups.flatMap(([group,, ,entries])=>entries
  .filter(([command])=>!['/property-review','/montira-video-edit','/arqtech-visualization'].includes(command))
  .map(([command,description])=>{
    const [input,example,result]=propertyInput[group];
    return make(command,command.slice(1),description,propertyCategory[group]||'imoti','template',input,command+' '+example,result,command+' ');
  }));
const local=dotSkills.map(({command,title,hint})=>{
  const arg=withArgs[command];
  return make(command,title,hint,dotSection[command]||'crm','working',
    arg?'Добави текст след командата.':'Не е нужен допълнителен текст.',
    arg?command+' '+arg:command,hint,arg?command+' ':command+' --изпълни');
});
const pluginSamples={Drive:'търси договор',Docs:'търси договор',Sheets:'търси имоти',Slides:'търси презентация',
  Calendar:'днес',Contacts:'търси Мария',Gmail:'from:agency@example.com',Notion:'търси план',
  GitHub:'покажи проекта',Slack:'търси оферта',Teams:'търси оферта',Outlook:'търси договор',
  Linear:'търси задачи',Vercel:'покажи проектите',Supabase:'покажи проектите',
  Figma:'покажи файловете',Stripe:'покажи отчет',Sentry:'покажи грешки',PagerDuty:'покажи инциденти'};
const integrations=Object.entries(pluginSamples).filter(([name])=>matchesPlugin('@'+name)).map(([name,sample])=>
  make('@'+name,name,'Отваря заявка към '+name+' през личния Dot. Нужна е активна връзка.','prilozheniya','working',
    'Добави заявка или избери приложение в /плъгини.','@'+name+' '+sample,
    'Резултат от приложението, ако връзката и действието са налични.','@'+name+' '));
export const registry=Object.freeze([
  ...local,...integrations,...addExamples,
  make('/плъгини','Свързани приложения','Отваря панела с приложения на личния Dot.','prilozheniya','working',
    'Не са нужни параметри.','/плъгини','Панел за избор на приложение.','/плъгини --изпълни'),
  make('/translate-for-bank','Превод на документ','Подава приложен документ към инструмента за превод за банка.','dokumenti','working',
    'Прикачи документ и посочи език.','/translate-for-bank Преведи на български.','Превод, ако документът и моделът се поддържат.','/translate-for-bank '),
  make('/analyze-company-finances','Фирмени финанси','Анализира приложени фирмени отчети.','dokumenti','working',
    'Прикачи отчет и посочи период.','/analyze-company-finances Отчет за 2025 г.','Обобщение на показателите и липсите.','/analyze-company-finances '),
  make('/montira-video-edit','Монтаж с думи','Подготвя промпт за монтаж във външен редактор.','video','template',
    'Опиши кадъра, секундите и желаната редакция.','/montira-video-edit 00:02–00:06 смени цвета на чашата.',
    'Инструкции за монтаж, не готово видео.','/montira-video-edit '),
  make('/arqtech-visualization','Архитектурен рендер','Подготвя стъпки и промптове за архитектурна концепция.','snimki','template',
    'Добави скица или референция и материали.','/arqtech-visualization Къща от скица с дървена фасада.',
    'Промптове от скица до рендер.','/arqtech-visualization ')
]);
const byName=new Map(registry.map(item=>[item.command.toLowerCase(),item]));
const aliases={obiavi:'imoti',ogledi:'imoti',tarsene:'imoti',vizualizatsii:'snimki',videa:'video',videos:'video',photos:'snimki',documents:'dokumenti',integrations:'prilozheniya',tasks:'crm'};
export function route(text){
  const key=text.trim().toLowerCase();
  const match=/^\/?command-(?:menu|cheat)(?:-([a-z0-9]+(?:-[a-z0-9]+)*))?$/.exec(key);
  if(match){
    const raw=match[1]?.replace(/^imoti-/,''); const section=aliases[raw]||raw;
    return section&&!Object.hasOwn(sections,section)?{missing:section}:{section};
  }
  const item=byName.get(key)||byName.get('/'+key);
  return item?{item}:null;
}
export function invocation(text){
  const match=/^(\S+)\s+([\s\S]+)$/.exec(text);
  if(!match)return null;
  const item=byName.get(match[1].toLowerCase());
  if(!item)return null;
  if(match[2]==='--изпълни' && item.draft===item.command+' --изпълни')return {text:item.command};
  if(item.status!=='template')return null;
  return {text:'Подготви само искания резултат. Не публикувай, не качвай, не изпращай и не променяй записи. Използвай само потвърдени данни и отбележи липсите.\nЗадача: '+item.description+'\nДанни и допълнителни указания: '+match[2]};
}
const stylesheet=new URL('./ted-command-menu.css?v=1',import.meta.url).href;
let pendingStyle;
function loadStyle(){
  if(!pendingStyle)pendingStyle=new Promise((resolve,reject)=>{
    const sheet=document.createElement('link');
    sheet.rel='stylesheet';sheet.href=stylesheet;
    sheet.onload=resolve;
    sheet.onerror=()=>{sheet.remove();pendingStyle=null;reject(new Error('style'))};
    document.head.append(sheet);
  });
  return pendingStyle;
}
export async function openCatalog(initial,{onDraft,focusTarget,isCurrent}){
  await loadStyle();
  if(!isCurrent()||document.querySelector('.ted-menu-card[open]'))return false;
  const elem=(tag,cls='',text='')=>{
    const e=document.createElement(tag);e.className=cls;e.textContent=text;return e;
  };
  const button=(text,action,cls='')=>{
    const e=elem('button',cls,text);e.type='button';e.addEventListener('click',action);return e;
  };
  const dialog=elem('dialog','ted-menu-card');
  dialog.setAttribute('aria-labelledby','ted-catalog-title');
  const top=elem('header','ted-menu-cover');
  const title=elem('h2','','Команди на Маршал');title.id='ted-catalog-title';title.tabIndex=-1;
  const close=button('×',()=>dialog.close(),'ted-menu-close');
  close.setAttribute('aria-label','Затвори менюто');
  top.append(elem('p','ted-menu-brand','ИМОТИ НАДЕЖДА · МАРШАЛ'),title,close);
  const area=elem('div','ted-menu-contents');
  const search=elem('input','ted-menu-search');search.type='search';search.placeholder='Търси команда или действие';
  search.setAttribute('aria-label','Търси в командите');
  const body=elem('div','ted-menu-body');
  area.append(search,body);dialog.append(top,area);
  let page=initial;
  function show(next){
    page=next;search.value='';draw();
    area.scrollTop=0;title.focus({preventScroll:true});
  }
  function draftFor(item){
    if(item.status==='template')return item.command+' '+item.description+'\nДанни: [добави конкретните данни или използвай прикачените материали].';
    if(item.draft.endsWith(' --изпълни'))return item.draft;
    return item.draft+'['+item.input.replace(/\.$/,'')+']';
  }
  function explain(item){
    const card=elem('article','ted-menu-entry');
    card.append(elem('code','',item.command),elem('span','ted-menu-tag',labels[item.status]),elem('p','',item.description));
    const data=elem('dl');
    for(const [label,value] of [['Какво да въведеш',item.input],['Пример',item.example],['Резултат',item.result]]){
      data.append(elem('dt','',label),elem('dd','',value));
    }
    const actions=elem('div','ted-menu-actions'), status=elem('p','ted-menu-status');
    status.setAttribute('role','status');
    actions.append(button('Копирай',async()=>{
      try{await navigator.clipboard.writeText(draftFor(item));status.textContent='Копирано ✓'}
      catch{status.textContent='Натисни „Зареди команда + промпт“ и копирай текста от чата.'}
    }));
    if(item.status!=='disabled')actions.append(button('Зареди команда + промпт',()=>{
      if(!isCurrent())return dialog.close();
      dialog.close();onDraft(draftFor(item));
    },'ted-menu-use'));
    card.append(data,actions,status);return card;
  }
  function draw(){
    const {item,section,missing}=page;
    body.replaceChildren();
    title.textContent=item?item.title:sections[section]?.[0]||'Команди на Маршал';
    search.hidden=!!item;
    if(item||section||missing)body.append(button('‹ Всички раздели',()=>show({}),'ted-menu-back'));
    if(item){body.append(explain(item));return;}
    if(missing)body.append(elem('p','','Няма такъв раздел. Избери от наличните по-долу.'));
    const query=search.value.trim().toLocaleLowerCase('bg');
    if(!section&&!query){
      const grid=elem('div','ted-menu-grid');
      for(const [id,[label,icon]] of Object.entries(sections)){
        const count=registry.filter(x=>x.section===id).length;
        if(!count)continue;
        const tile=button('',()=>show({section:id}),'ted-menu-tile');
        tile.append(elem('span','ted-menu-symbol',icon),elem('strong','',label),elem('small','',count+' команди'));
        grid.append(tile);
      }
      body.append(grid);return;
    }
    const matches=registry.filter(x=>(!section||section===x.section)&&
      (!query||[x.command,x.title,x.description,x.result].join(' ').toLocaleLowerCase('bg').includes(query)));
    if(!matches.length)body.append(elem('p','','Няма съвпадения.'));
    for(const entry of matches){
      const dropdown=elem('details','ted-menu-dropdown');
      const row=elem('summary','ted-menu-row');
      row.append(elem('strong','',entry.title),elem('code','',entry.command),elem('small','',labels[entry.status]));
      dropdown.append(row,explain(entry));
      dropdown.addEventListener('toggle',()=>{
        if(dropdown.open)for(const other of body.querySelectorAll('details[open]'))if(other!==dropdown)other.open=false;
      });
      body.append(dropdown);
    }
  }
  search.addEventListener('input',draw);
  let backdrop=false;
  dialog.addEventListener('pointerdown',e=>{backdrop=e.target===dialog;});
  dialog.addEventListener('click',e=>{if(backdrop&&e.target===dialog)dialog.close();backdrop=false;});
  const win=focusTarget.closest('.nda-win,.nda-w,[role="dialog"]');
  const watch=win?new MutationObserver(()=>{if(!isCurrent()&&dialog.open)dialog.close();}):null;
  if(watch)watch.observe(win,{attributes:true,attributeFilter:['hidden']});
  dialog.addEventListener('close',()=>{
    watch?.disconnect();dialog.remove();
    if(isCurrent())focusTarget.focus({preventScroll:true});
  },{once:true});
  draw();document.body.append(dialog);
  try{dialog.showModal();}catch(e){watch?.disconnect();dialog.remove();throw e;}
  title.focus({preventScroll:true});return true;
}
