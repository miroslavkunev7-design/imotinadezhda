// Personal Ted controls – kept outside the chat transcript and model calls.
const sheet = new CSSStyleSheet();
sheet.replaceSync('\
:host{color-scheme:light}*{box-sizing:border-box}dialog{border:none;padding:0;width:min(510px,94vw);max-width:96vw;max-height:88dvh;overflow:auto;overscroll-behavior:contain;color:#281e23;background:#fbf8f6;box-shadow:0 12px 52px #16051144;border-radius:20px;font:15px/1.43 system-ui,sans-serif;}dialog::backdrop{background:#1b0c16a8}\
header{position:sticky;top:0;background:#fff;z-index:2;display:flex;align-items:center;justify-content:space-between;padding:15px 18px;border-bottom:1px solid #e7deda}h2,h3,p{margin:0}h2{font-size:19px}h3{font-size:15px}main,form,article,section{display:grid;gap:12px;min-width:0}main{padding:16px}article,form{padding:14px;border:1px solid #ebdfdb;border-radius:14px;background:white}\
p,small,output{color:#665b5e;overflow-wrap:anywhere;white-space:pre-wrap}small,output{font-size:13px}label{display:grid;gap:6px;color:#403038;font-size:14px;font-weight:650}input,textarea,select{background:#fff;border:1px solid #d5cacc;min-width:0;width:100%;padding:10px 12px;font:16px/1.4 system-ui;border-radius:9px;color:#252027}textarea{resize:vertical}\
button{min-height:41px;border:1px solid #e4d7d9;border-radius:10px;color:#71132b;background:#fff;padding:7px 12px;font:600 14px/1.28 system-ui;cursor:pointer}button:disabled{opacity:.5;cursor:wait}.primary{border-color:#75122c;background:#75122c;color:white}button:hover:not(:disabled){filter:brightness(.95)}:focus-visible{outline:2px solid #ab1841;outline-offset:2px}\
nav,footer{display:flex;gap:7px;flex-wrap:wrap}nav button{flex:1}footer button{flex:auto}strong{font-size:15px;overflow-wrap:anywhere;white-space:pre-wrap}output{color:#14634c;font-weight:600}output:empty{display:none}output.err{color:#841436}section{gap:9px}.label{color:#71132b;font-size:12px;letter-spacing:.04em;text-transform:uppercase;font-weight:bold}\
@media(max-width:420px){main{padding:11px}form,article{padding:12px}nav button{padding-inline:7px}h2{font-size:17px}}');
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
export async function openHabits({token,mode='learn',url='',goal='',task=''}={}) {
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
    openHabits({mode,token,url}).catch(()=>window.alert('Панелът не се зареди. Обнови страницата.'));
  }
  nav.append(btn(daily?'Правила и умения':'Всекидневни проверки',()=>openNext(daily?'learn':'daily')),
    btn('Вход в сайт',()=>openNext('computer')));
  body.append(nav,form,status,list); d.append(head,body); shadow.append(d);document.body.append(host);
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
    if(!rows.length)list.append(el('p',daily?'Още няма включени проверки.':'Няма запазени правила или умения.'));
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
