/* The cloud tab is isolated from Ted's chat and history. Login data is sent
   only by explicit submission to the scoped browser endpoint. No local cache. */
const css = `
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
header>svg{color:#6b0d28}
@media(max-width:500px){
  header{min-height:62px;padding:11px 13px;gap:8px}h2{font-size:18px}
}
#choice,#login,#home,#tasks{
  border-radius:15px;border:1px solid var(--rim);padding:15px;
  background:#fff;box-shadow:0 3px 12px #52091e0b
}
dialog{width:min(458px,calc(100vw - 22px));max-height:94vh;max-height:94dvh;overflow:hidden}
dialog[open]{display:flex;flex-direction:column}
dialog.wide{width:min(850px,calc(100vw - 22px))}
header{flex:none}
.row,.tools,.saved,.top{display:flex;gap:8px;align-items:center}
svg{display:block;flex:none;width:21px;height:21px;fill:none;stroke:currentColor;stroke-width:1.75;stroke-linecap:round;stroke-linejoin:round}
header>svg{width:25px;height:25px;color:#6b0d28}
main{overflow:auto;overscroll-behavior:contain;min-height:0;padding:16px;display:flex;flex-direction:column;gap:13px}
main>*{flex:none;min-width:0}
form,section,.stack{display:grid;grid-template-columns:minmax(0,1fr);gap:10px}
button{display:flex;align-items:center;justify-content:center;gap:6px}
summary{display:list-item;cursor:pointer;color:var(--wine);font-size:15px;font-weight:700}
#address button{flex:none;padding-inline:16px}
#accounts{border-top:1px solid var(--rim);padding-top:12px;margin-top:3px}
#profiles{display:grid;gap:7px;margin-top:8px}
.saved button:first-child{justify-content:flex-start;overflow-wrap:anywhere;text-align:left;flex:1}
.saved button:last-child{padding:10px}
.top{justify-content:space-between}
#origin{display:flex;align-items:center;gap:6px;color:var(--deep);font-weight:700;font-size:15px;overflow-wrap:anywhere}
#origin span{direction:ltr;unicode-bidi:isolate}
#change{min-height:38px;flex:none;padding:6px 9px}
#choice button{flex:1}
#screen{position:relative;display:grid;grid-template-columns:minmax(0,1fr);gap:7px}
#capture{max-width:100%;display:block;max-height:48vh;max-height:48dvh;overflow:auto;background:#fff;border:1px solid var(--rim);border-radius:11px}
#capture img{display:block;width:100%;cursor:pointer;touch-action:manipulation}
#capture.zoom img{width:var(--remote-width);min-width:100%}
.tools{justify-content:space-between;gap:5px}
.tools button{flex:1;padding:6px 8px;min-height:41px}
#result,#steps ol{color:var(--ink);font-weight:500;max-height:32dvh;overflow:auto}
#steps ol{margin:8px 0;padding-left:23px;font-size:14px;overflow-wrap:anywhere}
details form{margin-top:10px}
@media(max-width:500px){
  #choice,#login,#home,#tasks{padding:13px}main{padding:13px;gap:11px}
}
dialog.dot.expanded{width:100%;height:100vh;height:100dvh;max-height:none;inset:0;margin:0;border:0;border-radius:0;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)}
.dot.expanded main{width:100%;max-width:1230px;margin:0 auto}
.dot.expanded #home{margin:0 auto;width:min(100%,550px)}
.dot.expanded #capture{max-height:calc(100dvh - 255px);min-height:100px}
@media(max-width:375px){.dot header>svg{display:none}.dot h2{font-size:16px}.dot header{padding:9px 10px}}
`;
// The manual window shares the live preview's proportions. The Dot browser
// keeps its own layout, account scope and expansion controls.
const manualCss=`
dialog.manual {
  position:fixed;inset:0;width:100%;height:100vh;height:100dvh;max-height:none;max-width:none;
  margin:0;padding:env(safe-area-inset-top,0px) 0 0;background:#000;color:#fff;border-radius:0;
  --wine:#f5f6fa;--rose:#303238;--ink:#f4f4f5;--deep:#fff;--muted:#c0c3cc;--rim:#ffffff21
}
.manual::backdrop{background:#000}
.manual header{display:grid;grid-template-columns:44px minmax(0,1fr) 44px;background:#000;gap:8px;
  padding:13px max(16px,env(safe-area-inset-right,0px)) 18px max(16px,env(safe-area-inset-left,0px))}
.manual header>svg,.manual #heading,.manual #origin,.manual:not(.addressing) #change,
.manual:not(.addressing) #remote button,.manual:not(.addressing) #tasks:not([open]){display:none}
.manual header button{display:grid;place-items:center;background:#27272a;border:none;border-radius:50%;width:44px;height:44px}
.manual header button:enabled:hover,.manual main button:enabled:hover{background:#3d3f45}
.manual #close{grid-row:1;grid-column:1}
.manual #close svg{width:25px;height:25px;stroke-width:2}
.manual #site-title{grid-row:1;grid-column:2;min-width:0;text-align:center;outline:none}
.manual #site-title strong,.manual #site-title span{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.manual #site-title strong{font-weight:680;line-height:1.28;font-size:clamp(16px,4.7vw,20px);letter-spacing:-.02em}
.manual #site-title span{margin-top:3px;color:#b1b1b7;font-size:clamp(13px,3.8vw,15px);line-height:1.3}
.manual #menu{grid-row:1;grid-column:3}
.manual main{flex:1;position:relative;background:#131518;gap:9px;padding:12px 0 max(8px,env(safe-area-inset-bottom,0px));
  border-radius:clamp(25px,8vw,40px) clamp(25px,8vw,40px) 0 0;scrollbar-color:#71757b transparent}
.manual main> :is(.top,output,#login,#choice,#result,#steps,#look,#tasks,.ted-live-view){width:min(720px,100% - 32px);margin:0 auto}
.manual main>:is(#login,#choice,#tasks){background:#202327;border-color:#393c42;box-shadow:none}
.manual main input,.manual main textarea{background:#141519;color:#fff;border-color:#505258}
.manual main input::placeholder,.manual main textarea::placeholder{color:#aaacb2}
.manual main input:focus,.manual main textarea:focus{border-color:#b1c8de;box-shadow:0 0 0 2px #b1c8de28}
.manual main button.primary{background:#fff;color:#161719;box-shadow:none}
.manual main button.primary:enabled:hover{background:#e2e4e6}
.manual main output,.manual main #result{color:#dde3ea;font-size:14px;line-height:1.4;padding:0 8px;text-align:center}
.manual main output.bad{color:#ffbcb8}
.manual main[aria-busy=true] output:not(.bad){position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
.manual #tasks[open] summary{font-size:16px}
.manual #remote{flex:1;min-width:0;display:flex;align-items:center;gap:6px;max-width:100%}
.manual #remote input{background:#26292f;border-radius:25px;border:0;text-overflow:ellipsis;min-height:36px;padding:8px 16px}
.manual:not(.addressing) #remote input{font-size:13px;text-align:center;color:#dadde3;cursor:text}
.manual.addressing #remote input{min-height:44px;font-size:16px}
.manual #remote button{flex:none;padding:0;width:44px;border-radius:50%}
.manual #change{padding:6px 10px;min-height:44px;border-radius:22px;font-size:13px}
.manual #screen{flex:1;display:flex;flex-direction:column;min-height:180px;gap:6px}
.manual #capture{position:relative;display:flex;flex:1;min-height:120px;max-height:none;border:0;border-radius:0;
  background:#131518;container-type:size;overscroll-behavior:contain;scrollbar-width:thin}
.manual #capture img{margin:auto;flex:none;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none;
  touch-action:none;width:min(100cqw,calc(100cqh * var(--ratio)));height:auto;max-width:none}
.manual #capture.zoom img{width:max(var(--remote-width),min(200cqw,calc(200cqh * var(--ratio))));
  min-width:0;touch-action:pan-x pan-y pinch-zoom}
.manual .tools{width:min(400px,100% - 32px);margin-inline:auto;gap:4px;justify-content:space-between}
.manual .tools button{background:transparent;color:#e8e9ee;border:0;border-radius:22px;min-height:44px;max-width:60px}
.manual .tools button[aria-pressed=true],.manual #menu[aria-expanded=true]{background:#454950}
.manual #return{display:flex;flex:none;gap:10px;width:min(460px,100% - 40px);margin:0 auto 10px;min-height:56px;
  border-radius:36px;letter-spacing:-.015em;font-size:clamp(16px,4.4vw,18px);font-weight:650;
  color:#171719;background:#fff;box-shadow:0 4px 24px #0002,inset 0 0 0 1px #fff8}
.manual #return:enabled:hover{background:#eceef1}
.manual #return svg{width:23px;height:23px}
.manual .ted-live-view{margin-block:auto!important}
.manual.broadcast main> :not(.ted-live-view){display:none}
.manual.connecting main{background:#2d3948;padding:0}
.manual.connecting main> :not(#waiting){display:none}
.manual #waiting{flex:1;display:grid;align-content:center;justify-items:center;gap:19px;
  padding:0 12px 4vh;color:#d9e0e9;text-align:center;font-size:clamp(15px,4.3vw,19px);font-weight:500;line-height:1.35}
.manual .robot{width:clamp(74px,min(22vw,14vh),110px);aspect-ratio:1;border-radius:50%;
  filter:drop-shadow(0 6px 12px #111a2b38);background-size:cover;background-position:center}
.manual .robot svg{width:100%;height:auto;stroke:none;fill:none}
.manual .dots{display:flex;gap:6px;align-items:center;height:11px}
.manual .dots i{display:block;background:#e8eef5;width:7px;aspect-ratio:1;border-radius:50%;animation:pulse 1.25s infinite ease-in-out}
.manual .dots i:nth-child(2){animation-delay:.15s}
.manual .dots i:nth-child(3){animation-delay:.3s}
@keyframes pulse{0%,60%,100%{opacity:.4;transform:translateY(0)}30%{opacity:1;transform:translateY(-3px)}}
@media(prefers-reduced-motion:reduce){.manual .dots i{animation:none}}
@media(max-height:490px) {
  .manual header{grid-template-columns:40px minmax(0,1fr) 40px;padding-block:5px 8px;min-height:0}
  .manual header button{width:40px;height:40px;min-height:40px}
  .manual #site-title strong{font-size:15px}
  .manual #site-title span{font-size:12px;margin-top:1px}
  .manual main{border-radius:20px 20px 0 0;gap:4px;padding-block:4px}
  .manual #screen{min-height:126px;gap:0}
  .manual #capture{min-height:82px}
  .manual:not(.addressing) .top{display:none}
  .manual #waiting{padding:0;gap:8px;font-size:14px}
  .manual .robot{width:clamp(40px,14vh,68px)}
  .manual #return{min-height:42px;width:min(330px,100% - 24px);margin-bottom:4px;padding:6px 14px;font-size:15px}
}
`;
const icon=d=>'<svg aria-hidden="true" viewBox="0 0 24 24"><path d="'+d+'"/></svg>';
const markup=`<dialog aria-labelledby="heading" lang="bg">
<header>${icon('M2 4h20v13H2zM12 17v4M7 21h10')}<h2 id="heading">Компютърът на DeepShark</h2>
<button id="close" type="button" aria-label="Затвори компютъра">${icon('M6 6l12 12M6 18 18 6')}</button></header>
<main>
<section id="home">
<form id="address" autocomplete="off">
<label for="site">Адрес на сайта</label>
<div class="row"><input id="site" type="text" inputmode="url" required placeholder="https://…" autocapitalize="off" spellcheck="false" data-nodictate>
<button class="primary">Отвори</button></div>
<small>Това е личният облачен браузър на DeepShark. Запазените входове важат само за твоя CRM профил и за съответния сайт.</small>
</form>
<details id="accounts" open><summary>Запазени входове</summary><div id="profiles"></div></details>
</section>
<div class="top" hidden><div id="origin">${icon('M5 10h14v11H5zM8 10V7a4 4 0 1 1 8 0v3M12 14v3')}<span></span></div>
<button id="change" type="button">Смени сайт</button></div>
<output role="status" aria-live="polite"></output>
<form id="login" hidden autocomplete="off">
<h3>Вход в сайта</h3>
<small>Провери адреса отгоре. DeepShark подава данните към сайта през облачния браузър. Паролата и кодовете не се добавят в чата.</small>
<div class="stack" id="fields"></div>
<button class="primary">Влез</button>
</form>
<section id="choice" hidden>
<h3>Да запазя ли входа за този сайт?</h3>
<small>Провери дали си в правилния профил. DeepShark ще използва шифрованата сесия за бъдещите ти задачи в този сайт, докато е валидна. Не пази паролата.</small>
<div class="row"><button id="skip" type="button">Само сега</button><button id="save" class="primary" type="button">Запази входа</button></div>
</section>
<p id="result" hidden></p>
<details id="steps" hidden><summary>Стъпки на DeepShark</summary><ol></ol></details>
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
<details id="tasks" hidden><summary>Задай задача на DeepShark</summary>
<form id="agent" autocomplete="off">
<label>Задача в отворения сайт<textarea id="goal" maxlength="2000" required rows="2" placeholder="Например намери новите обяви" data-nodictate></textarea></label>
<small>При стартиране външният модел на DeepShark получава задачата, текста и снимка на страницата. Не включвай пароли или кодове.</small>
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
export function openComputer({token,url='',task='',dot=false,handoff=null}={}){
  const ownerId=window.ND?.user?.id||null;
  const bound=()=>!ownerId?!dot:window.ND?.user?.id===ownerId;
  const incoming=handoff&&siteAddress(url);
  if(handoff&&(!ownerId||dot||!incoming||typeof handoff.session!=='string'||!handoff.session||
    handoff.device!=='desktop'||typeof handoff.onReturn!=='function'))throw Error('Неуспешно поемане на браузъра на DeepShark.');
  if(opened?.dialog.open){
    if(!handoff&&opened.dot===dot&&opened.ownerId===ownerId&&bound()){
      opened.dialog.focus();return opened.dialog;
    }
    opened.close();
  }
  if(!bound())throw Error('Влез в CRM, за да отвориш личния си браузър.');
  const host=document.createElement('div'),root=host.attachShadow({mode:'open'});
  host.setAttribute('data-ted-modal','computer');
  root.innerHTML=dot?markup.replaceAll('DeepShark','Dot'):markup;
  const skin=dot?css:css+manualCss;
  if('adoptedStyleSheets' in root&&window.CSSStyleSheet?.prototype.replaceSync){
    const sheet=new CSSStyleSheet();sheet.replaceSync(skin);
    root.adoptedStyleSheets=[sheet];
  }else{
    const style=document.createElement('style');style.textContent=skin;root.prepend(style);
  }
  const $=s=>root.querySelector(s),dialog=$('dialog'),main=$('main'),status=$('output');
  const login=$('#login'),choice=$('#choice'),fields=$('#fields'),shot=$('img'),screen=$('#screen');
  const goal=$('#goal'),tasks=$('#tasks'),result=$('#result');
  let logout,subscription,revoked=false,live,paused=!!handoff,control='',transfer=null;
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
  }else{
    $('header').insertAdjacentHTML('beforeend',`
      <div id="site-title" tabindex="-1" hidden><strong dir="ltr"></strong><span role="status" aria-live="polite"></span></div>
      <button id="menu" type="button" aria-label="Адрес и инструменти" aria-expanded="false" aria-controls="remote tasks" hidden>
        <svg viewBox="0 0 24 24" aria-hidden="true" style="fill:currentColor;stroke:none">
          <circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/>
        </svg>
      </button>`);
    $('.top').insertAdjacentHTML('afterbegin',`
      <form id="remote" autocomplete="off" hidden>
        <input aria-label="Адрес на страницата" required dir="ltr" type="text" inputmode="url"
          autocapitalize="off" spellcheck="false" data-nodictate>
        <button type="submit" class="primary" aria-label="Отвори адреса">${icon('M4 12h16m-7-7 7 7-7 7')}</button>
      </form>`);
    main.insertAdjacentHTML('beforeend',`
      <button id="return" type="button" hidden>${icon('M4 10h10a6 6 0 0 1 0 12h-2M9 5l-5 5 5 5')}Върнете на DeepShark</button>
      <section id="waiting" hidden>
        <span class="robot" aria-hidden="true"><svg viewBox="0 0 100 100">
          <defs><linearGradient id="shell" x2=".22" y2="1"><stop stop-color="#fff"/><stop offset=".7" stop-color="#e8eef6"/><stop offset="1" stop-color="#a4b7ce"/></linearGradient></defs>
          <path d="M50 12v15" stroke="#d3e2ef" stroke-width="5"/><circle cx="50" cy="11" r="6" fill="#e1efff"/>
          <rect x="3" y="40" width="94" height="28" rx="10" fill="#a5bbd0"/>
          <rect x="10" y="21" width="80" height="64" rx="25" fill="url(#shell)"/>
          <rect x="18" y="32" width="64" height="41" rx="18" fill="#182634"/>
          <path d="M36 47v8m28-8v8" stroke="#a9edff" stroke-width="6"/><path d="M45 61q5 4 10 0" stroke="#c1ecff" stroke-width="2.8"/>
        </svg></span>
        <span class="dots" aria-hidden="true"><i></i><i></i><i></i></span>
        <span>Свързване с браузъра…</span>
      </section>`);
    const avatar=new Image();
    avatar.onload=()=>{
      if(closed)return;
      $('.robot').style.backgroundImage='url("/mobile/crm/assets/ted-avatar-v1.webp")';
      $('.robot svg').remove();
    };
    avatar.src='/mobile/crm/assets/ted-avatar-v1.webp';
  }
  const lifetime=new AbortController();
  const device=handoff?.device||(innerWidth<700?'phone':'desktop');
  let origin='',session='',signIn=null,history=[],busy=false,closed=false,frame=null,here='',pending='';
  let wheelTimer=0;
  goal.value=String(task||'').slice(0,2000);
  tasks.open=!!goal.value;
  function addressMode(open){
    if(dot)return;
    dialog.classList.toggle('addressing',open);
    $('#menu').setAttribute('aria-expanded',String(open));
    if(!open)$('#remote input').value=here;
  }
  function refreshWindow(){
    if(dot||closed)return;
    const site=!!origin,loading=site&&busy&&!frame&&['goto','look'].includes(pending);
    const opening=site&&!dialog.classList.contains('manual');
    dialog.classList.toggle('manual',site);
    dialog.classList.toggle('connecting',loading);
    dialog.classList.toggle('broadcast',!!live);
    dialog.setAttribute('aria-labelledby',site?'site-title':'heading');
    $('#site-title').hidden=$('#remote').hidden=!site;
    $('#site-title strong').textContent=site?new URL(origin).hostname:'';
    $('#site-title span').textContent=!site?'':loading?'Свързване…':live?'DeepShark управлява':'Вие управлявате';
    $('#waiting').hidden=!loading;
    $('#menu').hidden=!site||loading||!!live;
    $('#menu').disabled=busy;
    $('#change').hidden=paused;
    $('#return').hidden=!site||!paused||!session||!!live||!login.hidden||!choice.hidden||loading||(!handoff&&tasks.hidden);
    if(!site||busy)addressMode(false);
    if(opening)$('#site-title').focus({preventScroll:true});
  }
  function notice(msg,bad=false){status.textContent=msg;status.classList.toggle('bad',bad);}
  function lock(flag){
    busy=flag;main.setAttribute('aria-busy',String(flag));
    for(const node of main.querySelectorAll('button,input,textarea'))node.disabled=flag||node.hasAttribute('data-unavailable');
    refreshWindow();
  }
  async function send(payload,reset=false){
    if(!bound()||revoked)throw Error('CRM профилът е променен.');
    const tk=await token();
    if(!tk||closed&&!reset||!bound()||revoked)throw Error('Влез отново в CRM.');
    const request=dot?{...payload,action:'dot_browser',operation:payload.action,ownerId,dot:true,profile:true}:payload;
    const watch=payload.action==='agent'&&ownerId&&!dot&&live;
    if(watch)request.ownerId=ownerId;
    const res=await fetch('/api/voice?fn=browser',{method:'POST',cache:'no-store',redirect:'error',
      headers:{'Content-Type':'application/json',Accept:watch?'application/x-ndjson':'application/json',Authorization:'Bearer '+tk},
      body:JSON.stringify(request),signal:reset?undefined:lifetime.signal,keepalive:reset});
    const body=watch?await (await import('./ted-screen.mjs?v=26live3')).readScreen(res,
      ({control:ticket,...event})=>{
        if(!control&&typeof ticket==='string'&&ticket.length<=160000)control=ticket;
        live?.update({...event,canTake:!!control,site:new URL(origin).hostname});
      },()=>!closed&&bound()&&!revoked):await res.json().catch(()=>null);
    if(ownerId&&(!bound()||revoked||res.status===401||res.status===403)){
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
  // The POST grants permission. Only the terminal stream result transfers
  // the browser session. Keep the stream open and all input locked until both.
  async function takeover(){
    const move=transfer;
    if(!move||!control||!live||closed||!busy||!bound()||revoked)return false;
    if(!move.ack)move.ack=send({action:'owner_take',ownerId,origin,ticket:control})
      .then(reply=>reply.ok===true,()=>false);
    if(!await move.ack){
      move.ack=null;
      return false;
    }
    return move.done;
  }
  function cleanFields(){
    for(const input of fields.querySelectorAll('input'))input.value='';
    fields.replaceChildren();login.hidden=true;signIn=null;
  }
  function clearScreen(){
    shot.removeAttribute('src');frame=null;screen.hidden=true;
    $('#capture').classList.remove('zoom');$('#zoom').setAttribute('aria-pressed','false');
    if(!dot){$('#zoom').title='Увеличи';$('#zoom').setAttribute('aria-label','Увеличи');}
  }
  function reset(){
    const prev=origin,previous=session;
    clearTimeout(wheelTimer);
    origin=session=here=control='';paused=false;history=[];clearScreen();cleanFields();
    if(!dot)$('#remote input').value='';
    if(logout)logout.hidden=true;
    $('#look').hidden=choice.hidden=tasks.hidden=result.hidden=$('.top').hidden=true;
    result.textContent=$('#origin span').textContent='';steps([]);dialog.classList.remove('wide');
    refreshWindow();
    if(prev&&previous)return send({action:'reset',profile:true,origin:prev,device,session:previous},true).catch(()=>{});
  }
  function close(){
    if(closed)return;
    closed=true;live?.destroy();live=null;opened=null;lifetime.abort();
    transfer?.release(false);transfer=null;handoff=null;
    const cleanup=reset();
    subscription?.unsubscribe?.();
    goal.value=$('#site').value='';$('#profiles').replaceChildren();
    if(dialog.open)dialog.close();
    host.remove();
    return cleanup;
  }
  $('#close').onclick=close;
  dialog.oncancel=e=>{e.preventDefault();close();};
  dialog.onclose=close;
  for(const name of ['keydown','keyup','keypress','input','change','paste','submit','click'])dialog.addEventListener(name,e=>e.stopPropagation());
  window.addEventListener('keydown',e=>{
    if(dialog.open&&e.key==='Escape'){
      if(live?.element?.shadowRoot?.querySelector('dialog[open]'))return;
      e.preventDefault();e.stopImmediatePropagation();close();
    }
  },{capture:true,signal:lifetime.signal});
  window.addEventListener('pagehide',close,{signal:lifetime.signal});
  if(ownerId){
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
    if(!dot&&data.url){
      const current=siteAddress(data.url);
      here=current.origin+current.pathname;
      $('#remote input').value=here;
    }
    if(!dot&&data.login&&!data.shot)clearScreen();
    if(typeof data.shot==='string'){
      if(data.shot.startsWith('data:image/jpeg;base64,')&&data.w>0&&data.h>0){
        shot.src=data.shot;frame={w:data.w,h:data.h};screen.hidden=false;
        $('#capture').style.setProperty('--remote-width',frame.w+'px');
        if(!dot)$('#capture').style.setProperty('--ratio',frame.w/frame.h);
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
    tasks.hidden=!!handoff||manual||!login.hidden||!choice.hidden||data.status==='login'||(data.status==='ask'&&!data.shot);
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
      const taken=!dot&&data.status==='taken';
      steps(taken?[]:history);
      const note=data.status==='confirm'?(dot?'Dot':'DeepShark')+' изчаква. Ако одобряваш, натисни съответния бутон върху екрана лично.':'';
      message(taken?'':[data.answer||history.at(-1)?.say,note].filter(Boolean).join('\n'));
      const again=taken||['running','login','confirm','ask'].includes(data.status);
      if(!dot){paused=again;tasks.open=false;}
      $('#agent button').textContent=again?'Продължи задачата':'Стартирай задачата';
      if(!again)history=[];
    }
    main.scrollTop=0;
  }

  async function act(action,extra={}){
    if(closed||busy||!origin)return;
    pending=action;
    let granted=false;
    lock(true);
    main.scrollTop=0;
    notice(action==='agent'?(dot?'Dot':'DeepShark')+' работи по задачата…':action==='signin'?'Изпращам данните към сайта…':'Зареждам…');
    try{
      if(action==='agent'&&!dot&&ownerId){
        const {liveView}=await import('./ted-live-view.mjs?v=26live3');
        if(closed||!bound())return;
        control='';
        let release;
        const done=new Promise(resolve=>{release=resolve;});
        transfer={release,done,ack:null};
        live=liveView(main,{takeover});
        main.prepend(live.element);
        live.update({phase:'browser',canTake:false,site:new URL(origin).hostname,frame:shot.src.startsWith('data:image/jpeg;base64,')?shot.src.split(',')[1]:undefined});
        screen.hidden=true;
        refreshWindow();
      }
      let data=await send({action,...extra,origin,device,profile:true,session:session||undefined});
      if(action==='agent'&&!dot&&data.status==='taken'){
        if(!transfer?.ack||!await transfer.ack||closed||!bound()||!data.session)
          throw Error('Управлението не е потвърдено от DeepShark.');
        if(!data.shot&&!data.login){
          const current=await send({action:'look',origin,device,profile:true,session:data.session});
          data={...data,...current,status:'taken'};
        }
      }
      if(!closed)render(data,action);
      granted=!closed&&action==='agent'&&data.status==='taken'&&!!session;
    }catch(error){
      if(closed)return;
      if(action==='goto'&&(dot||!session)){reset();$('#home').hidden=false;}
      if(!dot&&origin&&!frame){$('#home').hidden=true;$('.top').hidden=false;$('#look').hidden=false;}
      notice(error.message,true);
      main.scrollTop=0;
    }finally{
      if(live){live.destroy();live=null;if(frame&&!closed&&login.hidden)screen.hidden=false;}
      pending=control='';
      if(!closed)lock(false);
      transfer?.release(granted);transfer=null;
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
    here=origin+url.pathname;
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
          if(window.confirm('Да премахна ли запазения вход за '+uri.origin+'? '+(dot?'Dot':'DeepShark')+' ще поиска нов вход при следваща задача.'))profiles(uri.origin);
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
    if(busy||closed||paused)return;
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
    const capture=$('#capture'),zoom=capture.classList.toggle('zoom');
    $('#zoom').setAttribute('aria-pressed',String(zoom));
    if(!dot){
      $('#zoom').title=zoom?'Намали':'Увеличи';
      $('#zoom').setAttribute('aria-label',$('#zoom').title);
      capture.scrollLeft=(capture.scrollWidth-capture.clientWidth)/2;
      capture.scrollTop=(capture.scrollHeight-capture.clientHeight)/2;
    }
  };
  let dragged=false;
  if(!dot){
    const capture=$('#capture'),remote=$('#remote input');
    const interact=()=>!!frame&&!busy&&!closed&&bound()&&!revoked&&choice.hidden&&login.hidden;
    let start=null,wheel=0;
    shot.onpointerdown=e=>{
      dragged=false;
      if(!interact()||!e.isPrimary||e.button!==0||capture.classList.contains('zoom'))return;
      start={id:e.pointerId,x:e.clientX,y:e.clientY};
      shot.setPointerCapture(e.pointerId);
    };
    shot.onpointercancel=()=>{start=null;dragged=true;};
    shot.onpointerup=e=>{
      if(!start||start.id!==e.pointerId)return;
      const dx=start.x-e.clientX,dy=start.y-e.clientY;
      start=null;
      dragged=Math.hypot(dx,dy)>9;
      if(!dragged||Math.abs(dx)>Math.abs(dy)||!interact())return;
      const delta=Math.round(dy*frame.h/shot.getBoundingClientRect().height);
      act('scroll',{dy:Math.max(-1200,Math.min(delta,1200))});
    };
    capture.addEventListener('wheel',e=>{
      if(e.ctrlKey||!e.deltaY||capture.classList.contains('zoom')||!interact())return;
      e.preventDefault();
      wheel+=e.deltaY*(e.deltaMode===1?20:e.deltaMode===2?frame.h:1);
      clearTimeout(wheelTimer);
      wheelTimer=setTimeout(()=>{
        const dy=Math.round(Math.max(-1200,Math.min(wheel,1200)));
        wheel=0;
        if(dy&&interact())act('scroll',{dy});
      },70);
    },{passive:false,signal:lifetime.signal});
    $('#menu').onclick=()=>{
      if(busy||closed)return;
      const show=!dialog.classList.contains('addressing');
      addressMode(show);
      if(show){main.scrollTop=0;remote.focus();remote.select();}
      else tasks.open=false;
    };
    remote.onfocus=()=>{if(!busy){addressMode(true);remote.select();}};
    $('#remote').onsubmit=async e=>{
      e.preventDefault();
      if(busy||closed||!origin)return;
      const next=siteAddress(remote.value);
      if(!next){notice('Въведи HTTPS адрес без парола или код.',true);return;}
      if(next.origin!==origin&&paused){
        notice('По време на задачата можеш да отваряш страници само от '+origin+'.',true);
        return;
      }
      remote.blur();addressMode(false);
      if(next.origin===origin){
        if(!choice.hidden){notice('Първо избери дали да запазиш входа.',true);return;}
        cleanFields();
        return act('goto',{url:next.href});
      }
      lock(true);goal.value='';tasks.open=false;
      await reset();
      if(closed)return;
      lock(false);openSite(next.href);
    };
    $('#return').onclick=async()=>{
      if(!paused||closed||busy||!bound()||revoked||!session||!login.hidden||!choice.hidden)return;
      if(handoff){
        const resume=handoff.onReturn;
        await close();
        if(bound()&&!revoked)await resume();
      }else if(!tasks.hidden&&goal.value.trim()){
        message('');steps([]);
        await act('agent',{goal:goal.value.trim(),history});
      }
    };
  }
  shot.onclick=e=>{
    if(!frame||busy||!choice.hidden||!shot.complete||!shot.naturalWidth||dragged||(!dot&&!login.hidden))return;
    const rect=shot.getBoundingClientRect();
    const x=Math.floor((e.clientX-rect.left)*frame.w/rect.width);
    const y=Math.floor((e.clientY-rect.top)*frame.h/rect.height);
    if(x>=0&&y>=0&&x<frame.w&&y<frame.h)act('click',{x,y});
  };
  goal.oninput=()=>{history=[];$('#agent button').textContent='Стартирай задачата';if(!dot&&!handoff){paused=false;refreshWindow();}};
  $('#agent').onsubmit=e=>{
    e.preventDefault();
    if(tasks.hidden||busy||closed||!goal.value.trim())return;
    message('');steps([]);
    act('agent',{goal:goal.value.trim(),history});
  };
  document.body.appendChild(host);
  opened={dialog,dot,ownerId,close};
  dialog.showModal();
  if(handoff){
    origin=incoming.origin;here=origin+incoming.pathname;
    session=handoff.session;
    handoff={onReturn:handoff.onReturn};
    act('look');
  }else if(url)openSite(url);
  else profiles();
  return dialog;
}
