/* The cloud tab is isolated from Ted's chat and history. Login data is sent
   only by explicit submission to the scoped browser endpoint. No local cache. */
const css = `
:host{all:initial}
*{box-sizing:border-box}
[hidden]{display:none!important}
dialog{
  --photo:url("/mobile/crm/assets/agreements/translation-1.webp");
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
#choice,#login,#home,#tasks{
  border-radius:17px;border:1px solid #ebc1867a;padding:15px;
  background:linear-gradient(132deg,#7c19335c,#31061299);
  box-shadow:inset 0 1px 2px #ffedd126,0 6px 20px #1f010b38;
  -webkit-backdrop-filter:blur(12px);backdrop-filter:blur(12px)
}

dialog{width:min(458px,calc(100vw - 22px));max-height:94vh;max-height:94dvh;overflow:hidden}
dialog[open]{display:flex;flex-direction:column}
dialog.wide{width:min(850px,calc(100vw - 22px))}
header{flex:none}
.row,.tools,.saved,.top{display:flex;gap:8px;align-items:center}
svg{display:block;flex:none;width:21px;height:21px;fill:none;stroke:currentColor;stroke-width:1.75;stroke-linecap:round;stroke-linejoin:round}
header>svg{width:26px;height:26px;color:var(--gold)}
main{overflow:auto;overscroll-behavior:contain;min-height:0;padding:16px;display:flex;flex-direction:column;gap:13px}
main>*{flex:none;min-width:0}
form,section,.stack{display:grid;grid-template-columns:minmax(0,1fr);gap:10px}
button{display:flex;align-items:center;justify-content:center;gap:6px}
summary{display:list-item;cursor:pointer;color:var(--gold);font-size:15px;font-weight:700}
#address button{flex:none;padding-inline:16px}
#profiles{display:grid;gap:7px;margin-top:8px}
.saved button:first-child{justify-content:flex-start;overflow-wrap:anywhere;text-align:left;flex:1}
.saved button:last-child{padding:10px}
.top{justify-content:space-between}
#origin{display:flex;align-items:center;gap:6px;color:#c9ffe1;font-weight:700;font-size:15px;overflow-wrap:anywhere}
#origin span{direction:ltr;unicode-bidi:isolate}
#change{min-height:38px;flex:none;padding:6px 9px}
#choice button{flex:1}
#screen{position:relative;display:grid;grid-template-columns:minmax(0,1fr);gap:7px}
#capture{max-width:100%;display:block;max-height:48vh;max-height:48dvh;overflow:auto;background:#280616;border:1px solid var(--rim);border-radius:11px}
#capture img{display:block;width:100%;cursor:pointer;touch-action:manipulation}
#capture.zoom img{width:var(--remote-width);min-width:100%}
.tools{justify-content:space-between;gap:5px}
.tools button{flex:1;padding:6px 8px;min-height:41px}
#result,#steps ol{color:var(--ink);font-weight:500;max-height:32dvh;overflow:auto}
#steps ol{margin:8px 0;padding-left:23px;font-size:14px;overflow-wrap:anywhere}
details form{margin-top:10px}
@media(max-width:500px){
  header{min-height:83px;padding:14px;gap:9px}h2{font-size:19px}
  #choice,#login,#home,#tasks{padding:13px}main{padding:13px;gap:11px}
}
dialog.dot{
 --ink:#f7fbff;--gold:#d4ecff;--muted:#c6d3e6;--rim:#dcecff35;
 font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Arial,sans-serif;
 background:linear-gradient(165deg,#17263bef,#0d1523f9),url('/mobile/crm/assets/ted-house-v1.webp') center/cover;
 border:1px solid var(--rim);box-shadow:0 18px 68px #02081899,inset 0 1px 0 #ffffff17;
 scrollbar-color:#afc7e277 transparent
}
dialog.dot::backdrop{background:#04091677;backdrop-filter:blur(7px);-webkit-backdrop-filter:blur(7px)}
.dot header{min-height:64px;gap:8px;padding:12px 14px;background:transparent;border-color:var(--rim);box-shadow:none}
.dot h2{color:var(--ink);font:inherit;font-weight:650;font-size:17px;line-height:1.26;text-shadow:none}
.dot h3,.dot label,.dot summary{color:var(--ink);font-weight:600}
.dot :is(#home,#login,#tasks,#choice){background:#cedfff0a;border-color:var(--rim);box-shadow:none}
.dot :is(button,input,textarea,select){font-family:inherit;background:#d1e4ff10;color:var(--ink);border-color:var(--rim);box-shadow:none}
.dot :is(input,textarea)::placeholder{color:#bac9dc}
.dot input:-webkit-autofill{box-shadow:inset 0 0 0 1000px #23344b}
.dot option,.dot #capture{background:#101928}
.dot .primary{background:linear-gradient(155deg,#307bfa,#1356c2);border-color:#90bfff9c;box-shadow:inset 0 1px 0 #e0f6ff33,0 2px 12px #166fff36}
.dot :is(input,textarea,select):focus{border-color:#91ccff;box-shadow:0 0 0 3px #389afa42}
.dot :focus-visible{outline-color:#a9d8ff}
.dot header button{width:38px;min-height:38px;border:0;background:transparent}
.dot header button:hover{background:#d1e4ff18}
dialog.dot.expanded{width:100%;height:100vh;height:100dvh;max-height:none;inset:0;margin:0;border:0;border-radius:0;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)}
.dot.expanded main{width:100%;max-width:1230px;margin:0 auto}
.dot.expanded #home{margin:0 auto;width:min(100%,550px)}
.dot.expanded #capture{max-height:calc(100dvh - 255px);min-height:100px}
@media(max-width:375px){.dot header>svg{display:none}.dot h2{font-size:16px}.dot header{padding:9px 10px}}
`;
const icon=d=>'<svg aria-hidden="true" viewBox="0 0 24 24"><path d="'+d+'"/></svg>';
const markup=`<dialog aria-labelledby="heading" lang="bg">
<header>${icon('M2 4h20v13H2zM12 17v4M7 21h10')}<h2 id="heading">Компютърът на Тед</h2>
<button id="close" type="button" aria-label="Затвори компютъра">${icon('M6 6l12 12M6 18 18 6')}</button></header>
<main>
<section id="home">
<form id="address" autocomplete="off">
<label for="site">Адрес на сайта</label>
<div class="row"><input id="site" type="text" inputmode="url" required placeholder="https://…" autocapitalize="off" spellcheck="false" data-nodictate>
<button class="primary">Отвори</button></div>
<small>Използвай прекия HTTPS адрес на сайта. Ако имаш запазен вход за него, Тед ще го използва.</small>
</form>
<details id="accounts" open><summary>Запазени входове</summary><div id="profiles"></div></details>
</section>
<div class="top" hidden><div id="origin">${icon('M5 10h14v11H5zM8 10V7a4 4 0 1 1 8 0v3M12 14v3')}<span></span></div>
<button id="change" type="button">Смени сайт</button></div>
<output role="status" aria-live="polite"></output>
<form id="login" hidden autocomplete="off">
<h3>Вход в сайта</h3>
<small>Провери адреса отгоре. Тед подава данните към сайта през облачния браузър. Паролата и кодовете не се добавят в чата.</small>
<div class="stack" id="fields"></div>
<button class="primary">Влез</button>
</form>
<section id="choice" hidden>
<h3>Да запазя ли входа?</h3>
<small>Провери дали си в правилния профил. Тед ще използва шифрованата сесия за бъдещите ти задачи в този сайт, докато е валидна. Не пази паролата.</small>
<div class="row"><button id="skip" type="button">Не сега</button><button id="save" class="primary" type="button">Запази</button></div>
</section>
<p id="result" hidden></p>
<details id="steps" hidden><summary>Стъпки на Тед</summary><ol></ol></details>
<button id="look" type="button" hidden>Обнови екрана</button>
<section id="screen" hidden>
<div id="capture"><img alt="Екран на облачния браузър" draggable="false"></div>
<div class="tools">
<button id="back" title="Назад" aria-label="Назад">${icon('M20 12H4m7-7-7 7 7 7')}</button>
<button id="refresh" title="Обнови екрана" aria-label="Обнови екрана">${icon('M20 4v6h-6M20 10a8 8 0 1 0-2 8')}</button>
<button id="up" title="Нагоре" aria-label="Нагоре">${icon('M12 20V4m-7 7 7-7 7 7')}</button>
<button id="down" title="Надолу" aria-label="Надолу">${icon('M12 4v16m7-7-7 7-7-7')}</button>
<button id="zoom" title="Увеличи" aria-label="Увеличи" aria-pressed="false">${icon('M17 17l5 5M3 10a7 7 0 1 0 14 0 7 7 0 1 0-14 0M7 10h6m-3-3v6')}</button>
</div></section>
<details id="tasks" hidden><summary>Задай задача на Тед</summary>
<form id="agent" autocomplete="off">
<label>Задача в отворения сайт<textarea id="goal" maxlength="2000" required rows="2" placeholder="Например намери новите обяви" data-nodictate></textarea></label>
<small>При стартиране външният модел на Тед получава задачата, текста и снимка на страницата. Не включвай пароли или кодове.</small>
<button class="primary">Стартирай задачата</button>
</form></details>
</main></dialog>`;

function siteAddress(raw){
  const value=String(raw||'').trim();
  if(!value||/[\s\\]/.test(value))return null;
  try{
    const u=new URL(/^https:\/\//i.test(value)?value:'https://'+value);
    if([...u.searchParams.keys()].some(k=>/(?:^|[_-])(?:token|secret|key|password|passwd|pass|auth|credential|assertion|session|code|otp|signature|jwt|ticket|samlresponse)(?:$|[_-])/i.test(k)))return null;
    if(u.protocol!=='https:'||u.port||u.username||u.password||!u.hostname.includes('.')||
      /(?:token|secret|key|password|passwd|auth|session|code|signature)=/i.test(u.hash)||/^\d+(?:\.\d+){3}$|(?:^|\.)(?:local|internal|localhost|home|lan|arpa|onion)$/i.test(u.hostname))return null;
    return u;
  }catch{return null;}
}

let opened;
export function openComputer({token,url='',task='',dot=false}={}){
  const ownerId=dot?window.ND?.user?.id:null;
  const bound=()=>!dot||!!ownerId&&window.ND?.user?.id===ownerId;
  if(opened?.dialog.open){
    if(opened.dot===dot&&opened.ownerId===ownerId&&bound()){
      opened.dialog.focus();return opened.dialog;
    }
    opened.close();
  }
  if(!bound())throw Error('Влез в CRM, за да отвориш личния си браузър.');
  const host=document.createElement('div'),root=host.attachShadow({mode:'open'});
  host.setAttribute('data-ted-modal','computer');
  root.innerHTML=dot?markup.replaceAll('Тед','Dot'):markup;
  if('adoptedStyleSheets' in root&&window.CSSStyleSheet?.prototype.replaceSync){
    const sheet=new CSSStyleSheet();sheet.replaceSync(css);
    root.adoptedStyleSheets=[sheet];
  }else{
    const style=document.createElement('style');style.textContent=css;root.prepend(style);
  }
  const $=s=>root.querySelector(s),dialog=$('dialog'),main=$('main'),status=$('output');
  const login=$('#login'),choice=$('#choice'),fields=$('#fields'),shot=$('img'),screen=$('#screen');
  const goal=$('#goal'),tasks=$('#tasks'),result=$('#result');
  let logout,subscription,revoked=false;
  if(dot){
    dialog.classList.add('dot');
    $('#heading').textContent='Личният браузър на Dot';
    const expand=document.createElement('button');
    expand.type='button';expand.id='expand';
    const size=full=>{
      dialog.classList.toggle('expanded',full);
      expand.setAttribute('aria-pressed',String(full));
      expand.title=full?'Свий браузъра':'Браузър на цял екран';
      expand.setAttribute('aria-label',expand.title);
      expand.innerHTML=icon(full?'M9 4v5H4m11-5v5h5M4 15h5v5m6 0v-5h5':'M4 9V4h5m6 0h5v5M4 15v5h5m6 0h5v-5');
    };
    expand.onclick=()=>size(!dialog.classList.contains('expanded'));
    size(false);$('#close').before(expand);
    $('#address small').textContent='Отвори HTTPS сайт. Тук се използват само входовете, запазени за твоя Dot.';
    $('#accounts summary').textContent='Моите входове в Dot';
    logout=document.createElement('button');
    logout.type='button';logout.id='logout';logout.hidden=true;
    logout.textContent='Изход от сайта в Dot';
    $('.top').after(logout);
  }
  const lifetime=new AbortController();
  const device=innerWidth<700?'phone':'desktop';
  let origin='',session='',signIn=null,history=[],busy=false,closed=false,frame=null;
  goal.value=String(task||'').slice(0,2000);
  tasks.open=!!goal.value;
  function notice(msg,bad=false){status.textContent=msg;status.classList.toggle('bad',bad);}
  function lock(flag){
    busy=flag;main.setAttribute('aria-busy',String(flag));
    for(const node of main.querySelectorAll('button,input,textarea'))node.disabled=flag||node.hasAttribute('data-unavailable');
  }
  async function send(payload,reset=false){
    if(!bound()||revoked)throw Error('CRM профилът е променен.');
    const tk=await token();
    if(!tk||closed&&!reset||!bound()||revoked)throw Error('Влез отново в CRM.');
    const request=dot?{...payload,action:'dot_browser',operation:payload.action,ownerId,dot:true,profile:true}:payload;
    const res=await fetch('/api/voice?fn=browser',{method:'POST',cache:'no-store',redirect:'error',
      headers:{'Content-Type':'application/json',Authorization:'Bearer '+tk},
      body:JSON.stringify(request),signal:reset?undefined:lifetime.signal,keepalive:reset});
    const body=await res.json().catch(()=>null);
    if(dot&&(!bound()||revoked||res.status===401||res.status===403)){
      revoked=true;close();throw Error('Влез отново в CRM.');
    }
    if(!res.ok||!body||body.error||body.ok===false){
      if(payload.action==='signin')throw Error('Неуспешен вход. Провери адреса и данните. При нужда обнови екрана.');
      throw Error(typeof body?.error==='string'?body.error.slice(0,280):'Неуспешна връзка с облачния браузър.');
    }
    if(dot&&(body.dot!==true||body.ownerId!==ownerId))
      throw Error('Личният браузър не потвърди профила. Обнови страницата.');
    return body;
  }
  function cleanFields(){
    for(const input of fields.querySelectorAll('input'))input.value='';
    fields.replaceChildren();login.hidden=true;signIn=null;
  }
  function clearScreen(){
    shot.removeAttribute('src');frame=null;screen.hidden=true;
    $('#capture').classList.remove('zoom');$('#zoom').setAttribute('aria-pressed','false');
  }
  function reset(){
    const prev=origin,previous=session;
    origin=session='';history=[];clearScreen();cleanFields();
    if(logout)logout.hidden=true;
    $('#look').hidden=choice.hidden=tasks.hidden=result.hidden=$('.top').hidden=true;
    result.textContent=$('#origin span').textContent='';steps([]);dialog.classList.remove('wide');
    if(prev&&previous)return send({action:'reset',profile:true,origin:prev,device,session:previous},true).catch(()=>{});
  }
  function close(){
    if(closed)return;
    closed=true;opened=null;lifetime.abort();reset();
    subscription?.unsubscribe?.();
    goal.value=$('#site').value='';$('#profiles').replaceChildren();
    if(dialog.open)dialog.close();
    host.remove();
  }
  $('#close').onclick=close;
  dialog.oncancel=e=>{e.preventDefault();close();};
  dialog.onclose=close;
  for(const name of ['keydown','keyup','keypress','input','change','paste','submit','click'])dialog.addEventListener(name,e=>e.stopPropagation());
  window.addEventListener('keydown',e=>{
    if(dialog.open&&e.key==='Escape'){
      e.preventDefault();e.stopImmediatePropagation();close();
    }
  },{capture:true,signal:lifetime.signal});
  window.addEventListener('pagehide',close,{signal:lifetime.signal});
  if(dot){
    const revoke=()=>{revoked=true;close();};
    subscription=window.ND.sb?.()?.auth?.onAuthStateChange?.((event,s)=>{
      if(event==='SIGNED_OUT'||s?.user?.id&&s.user.id!==ownerId)queueMicrotask(revoke);
    })?.data?.subscription;
    window.addEventListener('focus',()=>{if(!bound())revoke();},{signal:lifetime.signal});
  }
  function message(text){
    result.hidden=!text;result.textContent=text;
  }
  function steps(items){
    const list=$('#steps ol');
    list.replaceChildren();
    for(const item of items){
      if(!item.say)continue;
      const li=document.createElement('li');
      li.textContent=item.say;list.appendChild(li);
    }
    $('#steps').hidden=!list.childElementCount;
  }
  function renderLogin(data){
    cleanFields();
    if(!data)return;
    if(data.origin!==origin||!data.challenge||!Array.isArray(data.fields)||!data.fields.length||data.fields.length>6||
       data.fields.some(f=>!Number.isInteger(f.i)))throw Error('Входът не е потвърден за този адрес. Отвори сайта отново.');
    for(const f of data.fields){
      const label=document.createElement('label'),input=document.createElement('input');
      label.textContent=String(f.label||'Поле').slice(0,52);
      input.type=f.secret?'password':'text';input.autocomplete='off';input.autocapitalize='off';input.spellcheck=false;
      input.setAttribute('data-nodictate','');input.setAttribute('autocorrect','off');input.required=true;
      if(/имейл|email/i.test(label.textContent))input.inputMode='email';
      if(/код|otp/i.test(label.textContent))input.inputMode='numeric';
      label.appendChild(input);fields.appendChild(label);
    }
    signIn=data;login.hidden=false;
  }
  function render(data,action){
    if(typeof data.session==='string')session=data.session;
    if(data.session===null)session='';
    if(data.url&&siteAddress(data.url)?.origin!==origin){
      reset();$('#home').hidden=false;
      throw Error('Сайтът смени адреса. Отвори прекия HTTPS адрес на точния домейн.');
    }
    if(typeof data.shot==='string'){
      if(data.shot.startsWith('data:image/jpeg;base64,')&&data.w>0&&data.h>0){
        shot.src=data.shot;frame={w:data.w,h:data.h};screen.hidden=false;
        $('#capture').style.setProperty('--remote-width',frame.w+'px');
      }else clearScreen();
    }
    $('#look').hidden=!!frame;
    $('#origin span').textContent=origin;
    if(logout)logout.hidden=!session;
    $('.top').hidden=false;$('#home').hidden=true;
    renderLogin(data.login);
    choice.hidden=!login.hidden||data.status==='login'||!data.canSave||action==='profile_skip'||action==='profile_save';
    $('#save').toggleAttribute('data-unavailable',data.persist===false);
    const manual=dot&&data.agentAvailable===false;
    tasks.hidden=manual||!login.hidden||!choice.hidden||data.status==='login'||(data.status==='ask'&&!data.shot);
    dialog.classList.toggle('wide',login.hidden&&choice.hidden&&!!frame&&device==='desktop');
    const info=action==='profile_save'?'Входът е запазен за този сайт.':
      action==='profile_skip'?'Този вход няма да се запази.':
      data.status==='ask'&&!data.shot&&data.answer?data.answer:
      data.persist===false?'Запазването на вход не е достъпно в момента.':
      action==='goto'&&data.restored&&data.status==='login'?'Сайтът поиска нов вход. Провери адреса преди попълване.':
      action==='goto'&&data.restored?'Използвам запазената сесия. Провери дали входът е още активен.':
      action==='signin'&&!login.hidden?'Сайтът изисква още една стъпка. Провери полетата.':
      data.status==='login'&&!data.login?'Отвори страницата за вход в самия сайт.':
      action!=='agent'&&!data.login&&data.answer?data.answer:'';
    notice([info,manual&&login.hidden&&choice.hidden?'Ръчно управление. Не е настроен модел за задачи в браузъра.':''].filter(Boolean).join('\n'));
    if(action==='agent'){
      history=history.concat((data.steps||[]).map(s=>({action:s.action,i:s.i,say:s.say}))).slice(-20);
      steps(history);
      const note=data.status==='confirm'?(dot?'Dot':'Тед')+' изчаква. Ако одобряваш, натисни съответния бутон върху екрана лично.':'';
      message([data.answer||history.at(-1)?.say,note].filter(Boolean).join('\n'));
      const again=['running','login','confirm','ask'].includes(data.status);
      $('#agent button').textContent=again?'Продължи задачата':'Стартирай задачата';
      if(!again)history=[];
    }
    main.scrollTop=0;
  }

  async function act(action,extra={}){
    if(closed||busy||!origin)return;
    lock(true);
    main.scrollTop=0;
    notice(action==='agent'?(dot?'Dot':'Тед')+' работи по задачата…':action==='signin'?'Изпращам данните към сайта…':'Зареждам…');
    try{
      const data=await send({action,...extra,origin,device,profile:true,session:session||undefined});
      if(!closed)render(data,action);
    }catch(error){
      if(closed)return;
      if(action==='goto'){reset();$('#home').hidden=false;}
      notice(error.message,true);
      main.scrollTop=0;
    }finally{
      if(!closed)lock(false);
    }
  }
  function openSite(address){
    if(busy||closed||origin)return;
    const url=siteAddress(address);
    if(!url){
      notice('Въведи пряк HTTPS адрес на публичен сайт без парола или код в адреса.',true);
      return;
    }
    origin=url.origin;
    $('#site').value='';
    act('goto',{url:url.href,restore:true});
  }
  async function profiles(remove){
    if(busy||closed||origin)return;
    const list=$('#profiles');
    notice('');lock(true);
    try{
      if(remove)await send({action:'profile_forget',origin:remove});
      const data=await send({action:'profile_list'});
      if(closed)return;
      list.replaceChildren();
      for(const saved of data.profiles||[]){
        const uri=siteAddress(saved.origin);
        if(!uri||uri.origin!==saved.origin)continue;
        const row=document.createElement('div'),load=document.createElement('button'),forget=document.createElement('button');
        row.className='saved';
        load.textContent=uri.hostname;
        load.title='Отвори '+uri.origin;
        load.onclick=()=>openSite(uri.href);
        forget.textContent='Премахни';
        forget.setAttribute('aria-label','Премахни запазения вход за '+uri.hostname);
        forget.onclick=()=>{
          if(window.confirm('Да премахна ли запазения вход за '+uri.origin+'? '+(dot?'Dot':'Тед')+' ще поиска нов вход при следваща задача.'))profiles(uri.origin);
        };
        row.append(load,forget);list.appendChild(row);
      }
      if(!list.children.length){
        const note=document.createElement('small');
        note.textContent=data.available===false?'Запазването на вход не е достъпно в момента.':'Още няма запазени входове.';
        list.appendChild(note);
      }
    }catch(error){if(!closed)notice(error.message,true);}
    finally{if(!closed)lock(false);}
  }
  $('#address').onsubmit=e=>{e.preventDefault();openSite($('#site').value);};
  if(logout)logout.onclick=async()=>{
    if(busy||closed||!session||!origin)return;
    if(!window.confirm('Да затворя сайта и да премахна запазения вход за '+origin+' само в Dot? Входовете ти в други браузъри ще останат активни.'))return;
    lock(true);
    try {
      await send({action:'profile_logout',origin,device,session});
      if(closed)return;
      session='';reset();goal.value='';tasks.open=false;
      $('#home').hidden=false;$('#profiles').replaceChildren();lock(false);
      await profiles();
      if(!closed&&!status.textContent)notice('Сайтът е затворен. Dot вече не пази този вход.');
    }catch(error){if(!closed)notice(error.message,true);}
    finally{if(!closed)lock(false);}
  };
  $('#change').onclick=async()=>{
    if(busy||closed)return;
    lock(true);
    goal.value='';tasks.open=false;
    $('#agent button').textContent='Стартирай задачата';
    $('#home').hidden=false;
    await reset();
    if(closed)return;
    lock(false);profiles();
  };
  login.onsubmit=e=>{
    e.preventDefault();
    if(busy||closed||!signIn||signIn.origin!==origin)return;
    const inputs=[...fields.querySelectorAll('input')];
    const values=inputs.map((input,i)=>({i:signIn.fields[i].i,value:input.value}));
    for(const input of inputs)input.value='';
    act('signin',{fields:values,submit:signIn.submit,challenge:signIn.challenge});
  };
  $('#save').onclick=()=>{if(!choice.hidden)act('profile_save',{confirmed:true});};
  $('#skip').onclick=()=>{if(!choice.hidden)act('profile_skip');};
  $('#back').onclick=()=>act('back');
  $('#look').onclick=$('#refresh').onclick=()=>act('look');
  $('#up').onclick=()=>act('scroll',{dy:-560});
  $('#down').onclick=()=>act('scroll',{dy:560});
  $('#zoom').onclick=()=>{
    const zoom=$('#capture').classList.toggle('zoom');
    $('#zoom').setAttribute('aria-pressed',String(zoom));
  };
  shot.onclick=e=>{
    if(!frame||busy||!choice.hidden||!shot.complete||!shot.naturalWidth)return;
    const rect=shot.getBoundingClientRect();
    const x=Math.floor((e.clientX-rect.left)*frame.w/rect.width);
    const y=Math.floor((e.clientY-rect.top)*frame.h/rect.height);
    if(x>=0&&y>=0&&x<frame.w&&y<frame.h)act('click',{x,y});
  };
  goal.oninput=()=>{history=[];$('#agent button').textContent='Стартирай задачата';};
  $('#agent').onsubmit=e=>{
    e.preventDefault();
    if(tasks.hidden||busy||closed||!goal.value.trim())return;
    message('');steps([]);
    act('agent',{goal:goal.value.trim(),history});
  };
  document.body.appendChild(host);
  opened={dialog,dot,ownerId,close};
  dialog.showModal();
  if(url)openSite(url);
  else profiles();
  return dialog;
}
