/* The cloud tab is isolated from Ted's chat and history. Login data is sent
   only by explicit submission to the scoped browser endpoint. No local cache. */
const css = `
:host{all:initial}
dialog{--ink:#35181f;--wine:#760823;--rim:#dfc7a6;--muted:#73575a;box-sizing:border-box;width:min(458px,calc(100vw - 20px));max-width:none;max-height:94vh;max-height:94dvh;padding:0;border:1px solid #e6ca94;border-radius:20px;box-shadow:0 20px 70px #24000e60;background:#fffaf6;color:var(--ink);font:500 15px/1.35 "Roboto Condensed",Arial,sans-serif;overflow:hidden}
dialog[open]{display:flex;flex-direction:column}
dialog.wide{width:min(850px,calc(100vw - 20px))}
dialog::backdrop{background:#26050fc2;backdrop-filter:blur(3px)}
*{box-sizing:border-box}
[hidden]{display:none!important}
header,.row,.tools,.saved,.top{display:flex;gap:8px;align-items:center}
header{flex:none;padding:12px 16px;gap:12px;background:linear-gradient(122deg,#4c061a,#8e0b29 70%,#68061e);color:#fff7e8;border-bottom:2px solid #ddb462}
h2{font:700 20px/1.16 Georgia,serif;margin:0;color:#ffefcd;flex:1}
h3{margin:0;font-size:18px;color:var(--wine)}
b,strong{font-weight:700}
svg{display:block;flex:none;width:21px;height:21px;fill:none;stroke:currentColor;stroke-width:1.75;stroke-linecap:round;stroke-linejoin:round}
header>svg{width:26px;height:26px;color:#ffe1a0}
main{overflow:auto;overscroll-behavior:contain;min-height:0;padding:16px;display:flex;flex-direction:column;gap:13px}
main>*{flex:none;min-width:0}
form,section,.stack{display:grid;grid-template-columns:minmax(0,1fr);gap:10px}
input,textarea,button{font:inherit;margin:0;min-width:0;color:inherit;border:1px solid #d5b894;border-radius:10px;background:white;padding:10px 11px;min-height:43px}
input,textarea{width:100%;font-size:16px;box-shadow:inset 0 1px 3px #4619230a}
label{display:grid;gap:5px;font-weight:650;font-size:14px;color:var(--wine)}
label input,label textarea{font-weight:400;color:var(--ink)}
textarea{resize:vertical;min-height:64px}
button{color:var(--wine);font-weight:700;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:6px;touch-action:manipulation}
button:hover:enabled{border-color:var(--wine);background:#fff2e4}
button:disabled{opacity:.52;cursor:default}
.primary{color:#fff;background:linear-gradient(130deg,#8d0b2d,#66041e);border-color:#780926}
.primary:hover:enabled{background:#520315}
button:focus-visible,input:focus,textarea:focus,summary:focus-visible{outline:2px solid #b67729;outline-offset:2px}
#close{background:#fff1;border:1px solid #fff9;border-radius:50%;min-height:36px;width:36px;color:white;padding:0}
#close:hover{background:#fff3}
p,small,output{margin:0;overflow-wrap:anywhere;white-space:pre-wrap}
small,output,summary{display:block;color:var(--muted);font-size:14px;line-height:1.35}
summary{display:list-item;cursor:pointer;color:var(--wine);font-weight:700}
output.bad{color:#9e1132}
output:empty{display:none}
#profiles{display:grid;gap:7px;margin-top:8px}
.saved button:first-child{justify-content:flex-start;overflow-wrap:anywhere;text-align:left;flex:1}
.saved button:last-child{padding:10px}
.top{justify-content:space-between}
#origin{display:flex;align-items:center;gap:6px;color:#205a46;font-weight:700;font-size:15px;overflow-wrap:anywhere}
#origin span{direction:ltr;unicode-bidi:isolate}
#change{min-height:36px;flex:none;padding:6px 9px}
#choice,#login{background:white;border:1px solid var(--rim);border-radius:14px;padding:14px}
#choice button{flex:1}
#screen{position:relative;display:grid;grid-template-columns:minmax(0,1fr);gap:6px}
#capture{max-width:100%;display:block;max-height:50vh;max-height:50dvh;overflow:auto;background:#ede2d7;border:1px solid var(--rim);border-radius:11px}
#capture img{display:block;width:100%;cursor:pointer;touch-action:manipulation}
#capture.zoom img{width:var(--remote-width);min-width:100%}
.tools{justify-content:space-between;gap:5px}
.tools button{flex:1;padding:6px 8px;min-height:39px}
#result,#steps ol{color:var(--ink);font-weight:500;max-height:32dvh;overflow:auto}
#steps ol{margin:8px 0;padding-left:23px;font-size:14px;overflow-wrap:anywhere}
details form{margin-top:10px}
@media(max-width:500px){main{padding:13px;gap:11px}header{padding:10px 12px}h2{font-size:18px}#login,#choice{padding:12px}}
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
export function openComputer({token,url='',task=''}={}){
  if(opened?.open){opened.focus();return opened;}
  const host=document.createElement('div'),root=host.attachShadow({mode:'open'});
  host.setAttribute('data-ted-modal','computer');
  root.innerHTML=markup;
  if('adoptedStyleSheets' in root&&window.CSSStyleSheet?.prototype.replaceSync){
    const sheet=new CSSStyleSheet();sheet.replaceSync(css);
    root.adoptedStyleSheets=[sheet];
  }else{
    const style=document.createElement('style');style.textContent=css;root.prepend(style);
  }
  const $=s=>root.querySelector(s),dialog=$('dialog'),main=$('main'),status=$('output');
  const login=$('#login'),choice=$('#choice'),fields=$('#fields'),shot=$('img'),screen=$('#screen');
  const goal=$('#goal'),tasks=$('#tasks'),result=$('#result');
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
    const tk=await token();
    if(!tk||closed&&!reset)throw Error('Влез отново в CRM.');
    const res=await fetch('/api/voice?fn=browser',{method:'POST',cache:'no-store',redirect:'error',
      headers:{'Content-Type':'application/json',Authorization:'Bearer '+tk},
      body:JSON.stringify(payload),signal:reset?undefined:lifetime.signal,keepalive:reset});
    const body=await res.json().catch(()=>null);
    if(!res.ok||!body||body.error||body.ok===false){
      if(payload.action==='signin')throw Error('Неуспешен вход. Провери адреса и данните. При нужда обнови екрана.');
      throw Error(typeof body?.error==='string'?body.error.slice(0,280):'Неуспешна връзка с облачния браузър.');
    }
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
    $('#look').hidden=choice.hidden=tasks.hidden=result.hidden=$('.top').hidden=true;
    result.textContent=$('#origin span').textContent='';steps([]);dialog.classList.remove('wide');
    if(prev&&previous)return send({action:'reset',profile:true,origin:prev,device,session:previous},true).catch(()=>{});
  }
  function close(){
    if(closed)return;
    closed=true;opened=null;lifetime.abort();reset();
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
    $('.top').hidden=false;$('#home').hidden=true;
    renderLogin(data.login);
    choice.hidden=!login.hidden||data.status==='login'||!data.canSave||action==='profile_skip'||action==='profile_save';
    $('#save').toggleAttribute('data-unavailable',data.persist===false);
    tasks.hidden=!login.hidden||!choice.hidden||data.status==='login'||(data.status==='ask'&&!data.shot);
    dialog.classList.toggle('wide',login.hidden&&choice.hidden&&!!frame&&device==='desktop');
    const info=action==='profile_save'?'Входът е запазен за този сайт.':
      action==='profile_skip'?'Този вход няма да се запази.':
      data.status==='ask'&&!data.shot&&data.answer?data.answer:
      data.persist===false?'Запазването на вход не е достъпно в момента.':
      action==='goto'&&data.restored?'Използвам запазената сесия. Провери дали входът е още активен.':
      action==='signin'&&!login.hidden?'Сайтът изисква още една стъпка. Провери полетата.':
      data.status==='login'&&!data.login?'Отвори страницата за вход в самия сайт.':
      action!=='agent'&&!data.login&&data.answer?data.answer:'';
    notice(info);
    if(action==='agent'){
      history=history.concat((data.steps||[]).map(s=>({action:s.action,i:s.i,say:s.say}))).slice(-20);
      steps(history);
      const note=data.status==='confirm'?'Тед изчаква. Ако одобряваш, натисни съответния бутон върху екрана лично.':'';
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
    notice(action==='agent'?'Тед работи по задачата…':action==='signin'?'Изпращам данните към сайта…':'Зареждам…');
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
          if(window.confirm('Да премахна ли запазения вход за '+uri.origin+'? Тед ще поиска нов вход при следваща задача.'))profiles(uri.origin);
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
  opened=dialog;
  dialog.showModal();
  if(url)openSite(url);
  else profiles();
  return dialog;
}
