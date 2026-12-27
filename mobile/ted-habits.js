// Personal Ted controls – kept outside the chat transcript and model calls.
const sheet = new CSSStyleSheet();
sheet.replaceSync(`
:host{all:initial}
*{box-sizing:border-box}
[hidden]{display:none!important}
dialog{
  --wine:#740e2d;--deep:#52091e;--ink:#2b191f;--muted:#624952;--rim:#ead5dc;--rose:#fff3f6;
  color-scheme:light;accent-color:var(--wine);color:var(--ink);
  font:400 15px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Arial,sans-serif;
  max-width:none;padding:0;overscroll-behavior:contain;
  border:1px solid rgba(206,170,108,.55);border-radius:22px;background-color:#fdf7ec;
  background-image:linear-gradient(180deg,rgba(253,247,236,.12) 0%,rgba(253,247,236,.34) 34%,rgba(253,247,236,.78) 58%,rgba(253,247,236,.96) 76%,#fdf7ec 100%),linear-gradient(90deg,rgba(253,247,236,.84) 0%,rgba(253,247,236,.38) 42%,rgba(253,247,236,.08) 100%),url("/mobile/luxury-interior-hd.webp?v=hd1");
  background-position:center,center,right top;background-size:100% 100%,100% 100%,115% auto;background-repeat:no-repeat;filter:none;
  box-shadow:0 18px 48px rgba(42,18,12,.26);
  scrollbar-color:#ca9ead transparent;scrollbar-width:thin
}
dialog::backdrop{background:#300a194f;-webkit-backdrop-filter:blur(5px);backdrop-filter:blur(5px)}
header{
  display:flex;align-items:center;gap:10px;padding:13px 17px;min-height:68px;
  color:#261612;background:transparent;
  border-bottom:1px solid rgba(188,152,96,.32);
  box-shadow:none
}
h2,h3,p{margin:0}
h2{font-size:20px;line-height:1.2;font-weight:700;color:#261612;flex:1;min-width:0;overflow-wrap:anywhere}
h3{font-size:17px;color:var(--deep)}
p,small,output{overflow-wrap:anywhere;white-space:pre-wrap;margin:0;color:var(--muted)}
small,output{display:block;font-size:14px;line-height:1.45}
output{color:var(--wine);font-weight:600}
output:empty{display:none}
output.err,output.bad{color:#a41432}
label{display:grid;gap:6px;font-weight:650;font-size:14px;color:var(--ink)}
button,input,textarea,select{min-width:0;margin:0;min-height:44px;border:1px solid var(--rim);border-radius:11px;padding:10px 12px;color:var(--ink);font-family:inherit}
input,textarea,select{
  width:100%;font-size:16px;line-height:1.4;font-weight:400;
  background:#fff;border-color:#cbaeb8;caret-color:var(--wine)
}
input::placeholder,textarea::placeholder{color:#785f67;opacity:1}
input:-webkit-autofill{-webkit-text-fill-color:var(--ink);box-shadow:inset 0 0 0 1000px white}
textarea{resize:vertical;min-height:64px}
option{background:#fff;color:var(--ink)}
button{
  font-size:14px;line-height:1.28;font-weight:650;cursor:pointer;touch-action:manipulation;
  color:var(--wine);background:var(--rose)
}
button.primary{color:#fff;background:var(--wine);border-color:var(--wine);box-shadow:0 2px 6px #740e2d21}
button:disabled{opacity:.55;cursor:default}
button:hover:enabled{background:#f9e3ea;border-color:#cca1af}
button.primary:hover:enabled{background:var(--deep);border-color:var(--deep)}
button:active:enabled{filter:brightness(.95)}
:focus-visible{outline:2px solid var(--wine);outline-offset:3px}
input:focus,textarea:focus,select:focus{border-color:var(--wine);outline:0;box-shadow:0 0 0 3px #740e2d1f}
header button{border-radius:11px;min-height:39px;width:39px;flex:none;padding:0;font-size:18px;background:rgba(255,253,248,.78);border:1px solid rgba(206,170,108,.55);color:#261612}
header button:hover:enabled{background:rgba(122,16,46,.08);border-color:rgba(206,170,108,.7)}
header button:focus-visible{outline-color:#6b0d28}
@media(max-width:500px){
  header{min-height:62px;padding:11px 13px;gap:8px}h2{font-size:18px}
}
article,form{
  border-radius:15px;border:1px solid var(--rim);padding:15px;
  background:#fff;box-shadow:0 3px 12px #52091e0b
}
.crm-desk summary{cursor:pointer;color:var(--wine);padding:8px 0;font-weight:650}
.crm-desk details p{margin-bottom:10px}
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
.label{color:var(--wine);font-size:12px;letter-spacing:.04em;text-transform:uppercase;font-weight:bold}
@media(max-width:420px){nav button{padding-inline:6px}}
@media(max-width:500px){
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
    try{return (await import('/mobile/ted-computer.js?v=27chatgpt20')).openComputer({token,url,task});}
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
          choices.append(el('p','Отвори DeepShark, за да заредиш командите.'));return;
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
      headers:{'Content-Type':'application/json',Authorization:'Bearer '+t},body:JSON.stringify({action,project_id:window.NDDeepSharkProject&&window.NDDeepSharkProject.id||undefined,...fields})});
    const result=await res.json().catch(()=>({}));
    if(!res.ok||!result.ok)throw Error(result.error||'Няма потвърждение от DeepShark. Обнови списъка.');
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
    form.append(el('h3','Добави страница'),el('p','DeepShark проверява до 5 страници веднъж дневно около 07 ч. през зимата и 08 ч. през лятото по българско време.'),
      field('Адрес на страницата',address),field('Търсена фраза',phrase),
      el('small','Остави фразата празна, за да следиш промените във видимия текст. DeepShark чете страницата със запазената сесия за сайта, ако има такава. Резултатът се показва тук.'),controls);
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
    form.append(el('h3','Как да работи DeepShark'),el('p','Можеш и направо в чата да кажеш „Запази това като умение“. DeepShark ще използва последното ти указание при сходни задачи. Правилата важат за всяка задача в чата.'),
      field('Вид',kind),field('Указание',input),el('small','Опиши стъпките без лични данни, пароли или програмен код.'),controls);
    form.onsubmit=e=>{e.preventDefault();run(async()=>{
      const message=(kind.value==='rule'?'Запази като постоянно правило ':'Запази като умение ')+input.value.trim();
      const reply=await api('learn_manage',{message});
      if(reply.learning==='save')input.value='';
      await refresh();return reply.text;
    });};
    const check=el('form'),query=el('input'),result=el('output'),test=btn('Провери избора',null);
    query.placeholder='Преведи тези фактури';query.required=true;query.maxLength=1000;test.type='submit';
    check.append(field('Кои инструкции ще избере DeepShark?',query),test,result);
    check.onsubmit=e=>{e.preventDefault();run(async()=>{
      result.textContent='';
      const data=await api('learn_match',{message:query.value.trim()});
      result.textContent=data.matched.length ? data.matched.map(x=>heading(x.kind)+' · '+x.title).join('\n'):'Няма съвпадащи инструкции.';
    });};
    list.before(check);
  }
  d.showModal();run(refresh);return d;
}
