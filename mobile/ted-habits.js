// Personal Ted controls – kept outside the chat transcript and model calls.
const sheet = new CSSStyleSheet();
sheet.replaceSync(`
:host{all:initial}
*{box-sizing:border-box}
[hidden]{display:none!important}
dialog{
  --photo:url("/mobile/crm/assets/agreements/translation-2.webp");
  --ink:#fff5e7;--gold:#ffda90;--muted:#edd5c6;--rim:#ecc58973;
  color-scheme:dark;accent-color:var(--gold);color:var(--ink);
  font:400 15px/1.4 "ND Lux",TedText,"Segoe UI",Arial,sans-serif;
  max-width:none;padding:0;overscroll-behavior:contain;
  border:1px solid #e8ba74;border-radius:24px;
  background:linear-gradient(148deg,#7f1232b8,#300617eb 67%,#500a22e8),var(--photo) 72% center/cover no-repeat,#480b20;
  box-shadow:inset 0 1px 3px #fff3cf61,0 0 0 3px #450819c9,0 22px 70px #10000899;
  scrollbar-color:#f6cb87a1 transparent;scrollbar-width:thin
}
dialog::backdrop{background:#1b0310a8;-webkit-backdrop-filter:blur(5px);backdrop-filter:blur(5px)}
header{
  display:flex;align-items:center;gap:12px;padding:18px;min-height:96px;
  background:linear-gradient(90deg,#4b0618fa,#7d0f2bbf 47%,#510e240a 87%),
    linear-gradient(0deg,#390313be,transparent 58%),var(--photo) 75% center/cover no-repeat,#650e25;
  border-bottom:1px solid #e5ba75;box-shadow:0 6px 16px #2504104d
}
h2,h3,p{margin:0}
h2{font:700 22px/1.12 Georgia,serif;color:#ffe9ba;text-shadow:0 2px 6px #28010d;flex:1}
h3{font-size:17px;color:var(--gold)}
p,small,output{overflow-wrap:anywhere;white-space:pre-wrap;margin:0;color:var(--muted)}
small,output{display:block;font-size:14px;line-height:1.4}
output{color:#c3ffe0;font-weight:600}
output:empty{display:none}
output.err,output.bad{color:#ffc7ca}
label{display:grid;gap:5px;font-weight:650;font-size:14px;color:#ffe3b5}
button,input,textarea,select{min-width:0;margin:0;min-height:44px;border:1px solid var(--rim);border-radius:12px;padding:10px 12px;color:var(--ink)}
input,textarea,select{
  width:100%;font:400 16px/1.4 "ND Lux",TedText,"Segoe UI",Arial,sans-serif;
  background:linear-gradient(135deg,#270617cf,#4e11259e);
  box-shadow:inset 0 2px 7px #16000859,0 1px 1px #ffedc213;
  caret-color:var(--gold)
}
input::placeholder,textarea::placeholder{color:#dec1b8;opacity:1}
input:-webkit-autofill{-webkit-text-fill-color:var(--ink);box-shadow:inset 0 0 0 1000px #3b0a1a}
textarea{resize:vertical;min-height:64px}
option{background:#430b1a;color:var(--ink)}
button{
  font:700 14px/1.28 "ND Lux",TedText,"Segoe UI",Arial,sans-serif;cursor:pointer;touch-action:manipulation;
  color:#ffe7bb;border-color:#efc384ad;
  background:radial-gradient(ellipse at 42% 0%,#d95d744a,transparent 69%),linear-gradient(150deg,#8a1131ed,#400619e8);
  box-shadow:inset 0 1px 1px #fff3d647,0 3px 8px #17020845
}
button.primary{color:#490e1b;background:linear-gradient(115deg,#fbd58b,#ffe6b4 44%,#eab15e);border-color:#ffdf9a;box-shadow:inset 0 1px 2px #fff4cfba,0 3px 14px #23030c66}
button:disabled{opacity:.55;cursor:default}
button:hover:enabled{filter:brightness(1.13);border-color:#ffebb7}
button:active:enabled{filter:brightness(.94)}
:focus-visible{outline:2px solid #ffdc90;outline-offset:3px}
input:focus,textarea:focus,select:focus{border-color:var(--gold);outline:0;box-shadow:0 0 0 3px #f4c57835}
header button{border-radius:50%;min-height:37px;width:37px;flex:none;padding:0;font-size:18px;background:#44061bd9;border:1px solid #ffd993cf;color:#ffedc8}
article,form{
  border-radius:17px;border:1px solid #ebc1867a;padding:15px;
  background:linear-gradient(132deg,#7c19335c,#31061299);
  box-shadow:inset 0 1px 2px #ffedd126,0 6px 20px #1f010b38;
  -webkit-backdrop-filter:blur(12px);backdrop-filter:blur(12px)
}

dialog.crm-desk{--ink:#f8fbff;--gold:#bee3ff;--rim:#dfeeff32;--muted:#bad0e6;background:#0d192bf7;border:1px solid var(--rim);box-shadow:0 12px 64px #01081180;font-family:system-ui,sans-serif}
.crm-desk::backdrop{background:#03081875;backdrop-filter:blur(16px)}
.crm-desk :is(header,button,form,article,input,textarea,select,option){font-family:inherit;background:#182639;color:var(--ink);border-color:var(--rim);box-shadow:none}
.crm-desk :is(button,input,textarea,select,option){background:#23354c}
.crm-desk :is(button.primary,button:hover){background:#c9e8ff;color:#0b152d}
.crm-desk :is(small,p,label,h2){color:inherit;text-shadow:none}
.crm-desk summary{cursor:pointer;padding:12px 0;font-weight:600}
.crm-desk details>div{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(150px,100%),1fr));gap:7px}
.crm-desk details button{text-align:left;overflow-wrap:anywhere}
dialog{width:min(510px,94vw);max-height:88vh;max-height:88dvh;overflow:auto}
header{position:sticky;top:0;z-index:2}
main,form,article,section{display:grid;gap:12px;min-width:0;grid-template-columns:minmax(0,1fr)}
main{padding:16px}
section{gap:9px}
nav,footer{display:flex;gap:7px;flex-wrap:wrap}
nav button{flex:1}
footer button{flex:auto}
strong{font-size:15px;overflow-wrap:anywhere;white-space:pre-wrap}
.label{color:var(--gold);font-size:12px;letter-spacing:.04em;text-transform:uppercase;font-weight:bold}
@media(max-width:420px){nav button{padding-inline:6px}}
@media(max-width:500px){
  header{min-height:83px;padding:14px;gap:9px}h2{font-size:19px}
  article,form{padding:13px}main{padding:13px;gap:11px}
}
`);
function el(tag, text, cls) {
  const node=document.createElement(tag);
  if(text!=null) node.textContent=text;
  if(cls) node.className=cls;
  return node;
}
function btn(label,fn,cls) {
  const b=el('button',label,cls);
  b.type='button'; b.onclick=fn;
  return b;
}
function field(name,input) {
  const label=el('label',name);
  input.autocomplete='off';input.spellcheck=false;input.setAttribute('data-nodictate','');
  label.append(input);
  return label;
}
function heading(kind) {return kind==='rule'?'Правило':'Умение';}
let pending=false;
export async function openHabits({token,mode='learn',url='',goal='',task='',desk}={}) {
  if(pending||document.querySelector('[data-ted-modal],#ted-computer')) return;
  if(mode==='computer'){
    pending=true;
    try{return (await import('/mobile/ted-computer.js?v=learn1')).openComputer({token,url,task});}
    finally{pending=false;}
  }
  const daily=mode==='daily';
  const host=el('div'); host.setAttribute('data-ted-modal',mode);
  const shadow=host.attachShadow({mode:'open'}); shadow.adoptedStyleSheets=[sheet];
  const d=el('dialog'), head=el('header'), title=el('h2',daily?'Всекидневни проверки':'Правила и умения');
  title.id='tedTitle';d.setAttribute('aria-labelledby',title.id);
  const close=btn('✕',()=>d.close());close.setAttribute('aria-label','Затвори');
  head.append(title,close);
  const body=el('main'),nav=el('nav'),status=el('output'),list=el('section'),form=el('form');
  status.setAttribute('role','status');
  const controls=el('footer'), submit=btn(daily?'Включи проверката':'Запази',null,'primary');submit.type='submit';
  controls.append(submit);
  function openNext(mode,url=''){
    d.close();host.remove();
    openHabits({mode,token,url,desk}).catch(()=>window.alert('Панелът не се зареди. Обнови страницата.'));
  }
  nav.append(btn(daily?'Правила и умения':'Всекидневни проверки',()=>openNext(daily?'learn':'daily')),
    btn('Вход в сайт',()=>openNext('computer')));
  body.append(nav);
  if(desk){
    d.classList.add('crm-desk');
    if(!daily){
      const builtins=el('details'), cap=el('summary','Умения на Dot'), choices=el('div');
      builtins.append(cap,el('p','Командите се изпълняват в твоя личен Dot след изпращане.'),choices);
      body.append(builtins);
      function showSkills(){
        const api=desk();
        choices.replaceChildren();
        if(!api?.dotSkills?.length){
          choices.append(el('p','Отвори Тед, за да заредиш командите.'));return;
        }
        cap.textContent='Умения на Dot · '+api.dotSkills.length;
        for(const s of api.dotSkills){
          const b=btn(s.command+' · '+s.title,()=>{
            d.close();host.remove();api.usePrivateCommand(s.command+' ')
          });
          b.title=s.hint;choices.append(b);
        }
      }
      builtins.ontoggle=showSkills;showSkills();
    }
  }
  body.append(form,status,list); d.append(head,body); shadow.append(d);document.body.append(host);
  d.addEventListener('keydown',e=>e.stopPropagation());
  d.onclose=()=>host.remove();
  let busy=false;
  async function api(action,fields={}){
    const t=await token();
    if(!t) throw Error('Влез в служебния си профил и опитай отново.');
    const res=await fetch('/api/assistant',{method:'POST',cache:'no-store',redirect:'error',
      headers:{'Content-Type':'application/json',Authorization:'Bearer '+t},body:JSON.stringify({action,...fields})});
    const result=await res.json().catch(()=>({}));
    if(!res.ok||!result.ok)throw Error(result.error||'Няма потвърждение от Тед. Обнови списъка.');
    return result;
  }
  const info=(text,error=false)=>{status.textContent=text;status.className=error?'err':'';};
  async function run(work,waiting='Зареждам…'){
    if(busy||!d.open)return;
    busy=true;info(waiting);body.querySelectorAll('button,select,input,textarea').forEach(x=>x.disabled=true);
    try{const message=await work();info(message||'');}
    catch(e){info(e instanceof TypeError?'Няма връзка. Опитай отново.':e.message,true);}
    finally{busy=false;body.querySelectorAll('button,select,input,textarea').forEach(x=>x.disabled=false);}
  }
  function render(rows){
    if(!daily)body.querySelector('form output').textContent='';
    list.replaceChildren();
    const bar=el('footer');
    bar.append(btn('Обнови списъка',()=>run(refresh)));
    list.append(bar);
    if(!rows.length)list.append(el('p',daily?'Още няма включени проверки.':desk?.()?.dotSkills?.length?'Още няма добавени лични правила. Вградените команди са в „Умения на Dot“.':'Няма запазени правила или умения.'));
    for(const row of rows){
      const card=el('article'),foot=el('footer');
      if(daily){
        card.append(el('div',row.active?'Активна':'На пауза','label'),el('strong',row.url),
          el('small',row.goal?'Търся „'+row.goal+'“':'Следя за промяна в текста'),
          el('p',row.summary));
        if(row.lastAt)card.append(el('small',new Date(row.lastAt).toLocaleString('bg-BG',{timeZone:'Europe/Sofia'})+' · София'+(row.restored?' · Използвана запазена сесия':'')));
        const act=op=>run(async()=>{
          const data=await api('daily_'+op,{id:row.id});render(data.items);
          return op==='run'?data.items.find(x=>x.id===row.id)?.summary:'';
        },op==='run'?'Проверявам страницата…':'Обновявам…');
        if(row.lastStatus==='login')foot.append(btn('Влез в сайта',()=>openNext('computer',row.url),'primary'));
        if(row.active)foot.append(btn('Провери сега',()=>act('run')));
        foot.append(btn(row.active?'Пауза':'Възобнови',()=>act(row.active?'pause':'resume')),
          btn('Изтрий',()=>{if(confirm('Да изтрия тази проверка?'))act('delete');}));
      }else{
        card.append(el('div',heading(row.kind),'label'),el('strong',row.text));
        foot.append(btn('Забрави',()=>{if(confirm('Да премахна тази инструкция?'))run(async()=>{
          const reply=await api('learn_manage',{message:'Забрави '+(row.kind==='rule'?'правилото':'умението')+' #'+row.id});
          await refresh();return reply.text;
        });}));
      }
      card.append(foot);list.append(card);
    }
  }
  async function refresh(){render((await api(daily?'daily_list':'learn_list')).items);}
  if(daily){
    const address=el('input'),phrase=el('input');
    address.inputMode='url';address.placeholder='https://…';address.required=true;address.value=url;address.maxLength=1500;address.autocapitalize='off';
    phrase.placeholder='По избор';phrase.maxLength=140;phrase.value=goal.slice(0,140);
    form.append(el('h3','Добави страница'),el('p','Тед проверява до 5 страници веднъж дневно около 07 ч. през зимата и 08 ч. през лятото по българско време.'),
      field('Адрес на страницата',address),field('Търсена фраза',phrase),
      el('small','Остави фразата празна, за да следиш промените във видимия текст. Тед чете страницата със запазената сесия за сайта, ако има такава. Резултатът се показва тук.'),controls);
    form.onsubmit=e=>{e.preventDefault();run(async()=>{
      const u=address.value.trim();
      const data=await api('daily_create',{url:/^https?:/i.test(u)?u:'https://'+u,goal:phrase.value.trim()});
      render(data.items);address.value=phrase.value='';return 'Проверката е включена. За първи резултат веднага натисни „Провери сега“.';
    });};
  }else{
    const kind=el('select'),input=el('textarea');
    for(const [v,t] of [['skill','Умение за сходни задачи'],['rule','Постоянно правило']]){
      const opt=el('option',t);opt.value=v;kind.append(opt);
    }
    input.rows=3;input.required=true;input.maxLength=2400;
    input.placeholder='При превод на фактури запази таблиците и върни PDF.';
    form.append(el('h3','Как да работи Тед'),el('p','Можеш и направо в чата да кажеш „Запази това като умение“. Тед ще използва последното ти указание при сходни задачи. Правилата важат за всяка задача в чата.'),
      field('Вид',kind),field('Указание',input),el('small','Опиши стъпките без лични данни, пароли или програмен код.'),controls);
    form.onsubmit=e=>{e.preventDefault();run(async()=>{
      const message=(kind.value==='rule'?'Запази като постоянно правило ':'Запази като умение ')+input.value.trim();
      const reply=await api('learn_manage',{message});
      if(reply.learning==='save')input.value='';
      await refresh();return reply.text;
    });};
    const check=el('form'),query=el('input'),result=el('output'),test=btn('Провери избора',null);
    query.placeholder='Преведи тези фактури';query.required=true;query.maxLength=1000;test.type='submit';
    check.append(field('Кои инструкции ще избере Тед?',query),test,result);
    check.onsubmit=e=>{e.preventDefault();run(async()=>{
      result.textContent='';
      const data=await api('learn_match',{message:query.value.trim()});
      result.textContent=data.matched.length ? data.matched.map(x=>heading(x.kind)+' · '+x.title).join('\n'):'Няма съвпадащи инструкции.';
    });};
    list.before(check);
  }
  d.showModal();run(refresh);return d;
}
