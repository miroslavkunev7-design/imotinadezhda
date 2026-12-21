// Frames stay local to the view. Only the authenticated controller can grant control.
const phases = {
  browser:'Преглеждам страницата', clean:'Премахвам телефоните от снимките', start:'Стартирам браузъра', list:'Търся обяви от собственици', open:'Отварям обява',
  detail:'Преглеждам обява', check:'Проверявам данните за имота',
  button:'Търся бутона за телефон', reveal:'Проверявам телефона',
  photos:'Проверявам снимките', drive:'Запазвам в Google Drive', draft:'Създавам чернова в CRM',
  saved:'Обявата е запазена', duplicate:'Пропускам повторена обява', skip:'Пропускам обява',
  login:'Сайтът изисква вход', blocked:'Сайтът ограничи достъпа', done:'Проверката приключи',
  stopped:'Проверката е спряна', error:'Проверката е прекъсната'
};
const style = `
:host {
  display:block;flex:none;width:100%;min-width:0;max-width:100%;
  color-scheme:dark;container-type:inline-size;text-shadow:none;
  font:400 16px/1.35 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Arial,sans-serif;
  text-indent:0;text-transform:none;text-align:left;letter-spacing:normal;color:#fff;
}
:host([hidden]),[hidden],dialog:not([open]) {display:none!important}
*,*::before,*::after {box-sizing:border-box}
button {appearance:none;-webkit-appearance:none;margin:0;padding:0;border:0;color:inherit;background:none;font:inherit;text-align:inherit;cursor:pointer}
button:focus-visible {outline:3px solid #9ed5ff;outline-offset:-3px}
.card {
  display:block;width:100%;overflow:hidden;background:linear-gradient(112deg,#2c2d30,#222326 94%);
  border-radius:clamp(17px,5cqw,26px);box-shadow:inset 0 0 0 1px #ffffff10,0 2px 6px #130a1b1f;
  -webkit-tap-highlight-color:transparent;color:#fff;
}
.card:disabled {cursor:default;opacity:1}
.top {display:grid;grid-template-columns:auto minmax(0,1fr) auto;align-items:center;
  gap:clamp(9px,3cqw,16px);padding:clamp(14px,4.7cqw,22px) clamp(13px,4.3cqw,23px)}
.symbol {position:relative;display:grid;place-items:center;color:#e3e3e5;width:clamp(24px,7cqw,32px)}
.symbol::after {
  content:"";position:absolute;right:-1px;bottom:2px;width:32%;aspect-ratio:1;border-radius:50%;
  box-shadow:0 0 0 2px #292a2d;background:#47d592;
}
[data-state=idle] .symbol::after {background:#a2a3a6}
[data-state=attention] .symbol::after {background:#f4bf79}
svg {display:block;width:100%;fill:none;stroke:currentColor;stroke-width:1.75;stroke-linecap:round;stroke-linejoin:round}
.chevron {width:clamp(15px,4.7cqw,22px);stroke-width:2.4;color:#d0d0d3}
.copy {min-width:0}
.title,.place,.subtitle {display:block}
.title {color:white;font-weight:650;font-size:clamp(15px,4.7cqw,21px);line-height:1.23;letter-spacing:-.012em;overflow-wrap:anywhere}
.place {margin-top:1px}
.subtitle {margin-top:6px;color:#bebfc4;font-size:clamp(12px,3.8cqw,16px);line-height:1.3}
.screen {display:grid;place-items:center;position:relative;aspect-ratio:16/9;overflow:hidden;
  border-radius:clamp(12px,4cqw,22px);background:#121315;container-type:size;width:100%}
.image {display:block;position:relative;overflow:hidden;flex:none;aspect-ratio:var(--ratio);
  width:min(100cqw,calc(100cqh * var(--ratio)))}
img {display:block;width:100%;height:auto;margin:0;padding:0;user-select:none;-webkit-user-select:none;pointer-events:none}
.pointer {position:absolute;width:clamp(16px,5cqw,25px);height:auto;fill:#08090a;stroke:#fff;stroke-width:1.75;
  filter:drop-shadow(0 1px 2px #0007);pointer-events:none;transform:translate(-12.5%,-8%)}
dialog {position:fixed;inset:0;width:100vw;max-width:none;height:100vh;height:100dvh;max-height:none;overflow:hidden;
  display:flex;flex-direction:column;border:0;border-radius:0;padding:env(safe-area-inset-top,0px) 0 0;
  margin:0;color:#fafafc;background:#000;font:inherit;text-align:left;overscroll-behavior:contain}
dialog::backdrop {background:#000}
.tools {display:grid;grid-template-columns:44px minmax(0,1fr) 44px;align-items:center;gap:8px;flex-shrink:0;
  padding:13px max(16px,env(safe-area-inset-right,0px)) 18px max(16px,env(safe-area-inset-left,0px));background:#000}
.headline {text-align:center;min-width:0}
.tools strong,.state {display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tools strong {font-weight:680;font-size:clamp(16px,4.7vw,20px);line-height:1.28;letter-spacing:-.02em}
.state {margin-top:3px;font-size:clamp(13px,3.8vw,15px);line-height:1.3;color:#b1b1b7}
.tools button {display:grid;place-items:center;width:44px;height:44px;border-radius:50%;background:#27272a}
.tools svg {width:23px}
.tools .close svg {width:25px;stroke-width:2}
.tools .scale {grid-column:3}
.tools .close:focus:not(:focus-visible) {outline:0}
.stage {display:flex;flex-direction:column;flex:1;min-height:0;position:relative;overflow:hidden;
  background:#131518;border-radius:clamp(25px,8vw,40px) clamp(25px,8vw,40px) 0 0}
.stage.connecting {background:#2d3948}
.wait {flex:1;display:grid;align-content:center;justify-items:center;gap:19px;
  padding:0 12px 4vh;color:#d9e0e9;text-align:center;font-size:clamp(15px,4.3vw,19px);font-weight:500;line-height:1.35}
.robot {width:clamp(74px,min(22vw,14vh),110px);height:auto;aspect-ratio:1;border-radius:50%;
  filter:drop-shadow(0 6px 12px #111a2b38);background-size:cover;background-position:center}
.robot svg {stroke:none;fill:none}
.dots {display:flex;gap:6px;align-items:center;height:11px}
.dots i {background:#e8eef5;display:block;width:7px;aspect-ratio:1;border-radius:50%;animation:pulse 1.25s infinite ease-in-out}
.dots i:nth-child(2){animation-delay:.15s}
.dots i:nth-child(3){animation-delay:.3s}
@keyframes pulse {0%,60%,100% {opacity:.4;transform:translateY(0)} 30%{opacity:1;transform:translateY(-3px)}}
@media (prefers-reduced-motion:reduce) {.dots i {animation:none}}
.address {margin:12px auto 0;padding:9px 16px;max-width:min(760px,100% - 44px);color:#dadde3;background:#26292f;
  border-radius:20px;font-size:13px;letter-spacing:0;white-space:nowrap;text-overflow:ellipsis;overflow:hidden;flex:none}
.viewport {min-height:0;display:flex;overflow:auto;overscroll-behavior:contain;touch-action:pan-x pan-y pinch-zoom;
  container-type:size;flex:1;scrollbar-width:thin}
.viewport .image {margin:auto;cursor:zoom-in}
.viewport.zoom .image {width:max(var(--natural),min(200cqw,calc(200cqh * var(--ratio))));cursor:zoom-out}
.take {margin:12px auto max(20px,calc(env(safe-area-inset-bottom,0px) + 10px));display:flex;flex:none;
  align-items:center;justify-content:center;gap:10px;width:min(460px,100% - 40px);min-height:56px;padding:12px 15px;
  font-size:clamp(16px,4.4vw,18px);font-weight:650;letter-spacing:-.015em;border-radius:36px;background:#fff;color:#171719;
  box-shadow:0 4px 24px #0002,inset 0 0 0 1px #fff8;text-align:center}
.take:disabled {background:#fffffff0;color:#85878c;cursor:default}
.take:enabled:active {background:#dadde3}
.take svg {width:23px;flex:none}
@media (max-height:490px) {
  .tools {padding-block:5px 8px;grid-template-columns:40px minmax(0,1fr) 40px}
  .tools button {width:40px;height:40px}
  .tools strong {font-size:15px}
  .state {font-size:12px;margin-top:1px}
  .stage {border-radius:20px 20px 0 0}
  .wait {padding:0;gap:8px;font-size:14px}
  .robot {width:clamp(40px,14vh,68px)}
  .take {min-height:42px;width:min(330px,100% - 24px);margin:7px auto max(8px,env(safe-area-inset-bottom,0px));padding:6px 14px;font-size:15px}
  .address {display:none}
}
@media (hover:hover) {
  .card:enabled:hover .top,.tools button:hover {background:#ffffff0b}
  .card:enabled:hover .chevron {color:white}
}
@container(max-width:300px) {
  .top {padding:12px 10px;gap:8px}
  .subtitle {font-size:11.5px}
  .title {font-size:14px}
}
`;
const surface = `<span class="image"><img alt="Екран на браузъра на Тед" draggable="false">
  <svg class="pointer" aria-hidden="true" viewBox="0 0 24 28" hidden><path d="M3 2.24 21.3 17.1 13 17.6 17 25 12.8 26.8 8.9 19.4 3.2 25.2Z"/></svg></span>`;
const markup=`<style>${style}</style>
<button class="card" type="button" disabled>
  <span class="top">
    <span class="symbol" aria-hidden="true"><svg viewBox="0 0 28 28">
      <rect x="2" y="4.5" width="24" height="16.5" rx="3.4"/>
      <path d="M14 21v3.5M9.5 24.5h9M10 16.3a2.8 2.8 0 0 1-.7-5.5 4 4 0 0 1 7.7.3 2.65 2.65 0 1 1 .8 5.2Z"/>
    </svg></span>
    <span class="copy"><span class="title" role="status" aria-atomic="true"><span class="action"></span><span class="place"></span></span>
      <span class="subtitle">Използване на браузъра на Тед</span>
    </span>
    <svg class="chevron" aria-hidden="true" viewBox="0 0 24 24" hidden><path d="m9 5 7 7-7 7"/></svg>
  </span>
  <span class="screen" hidden>${surface}</span>
</button>
<dialog lang="bg" aria-label="Екран на браузъра на Тед">
  <div class="tools">
    <button type="button" class="close" aria-label="Затвори" autofocus><svg viewBox="0 0 24 24"><path d="m5 5 14 14m0-14L5 19"/></svg></button>
    <div class="headline"><strong></strong><span class="state" role="status" aria-live="polite"></span></div>
    <button type="button" class="scale" aria-label="Увеличи" aria-pressed="false" hidden><svg viewBox="0 0 24 24"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6M7 10h6"/><path class="plus" d="M10 7v6"/></svg></button>
  </div>
  <div class="stage connecting">
    <div class="wait">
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
    </div>
    <div class="address" dir="ltr" hidden></div>
    <div class="viewport" hidden>${surface}</div>
    <button type="button" class="take" disabled hidden>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 3l7 18 2.5-8.5L21 10Z M14 14l6 6"/></svg>
      Поемете контрола
    </button>
  </div>
</dialog>`;

// Only hold a decoded preview while the view is mounted. A new host or sign-in barrier
// invalidates even a frame whose image decoder hasn't finished yet.
export function liveView(parent,{takeover}={}) {
  const element=document.createElement('div');
  element.className='ted-live-view';
  element.lang='bg';
  const shadow=element.attachShadow({mode:'open'});
  shadow.innerHTML=markup;
  parent.append(element);
  const $=selector=>shadow.querySelector(selector);
  const card=$('.card'),screen=$('.screen'),dialog=$('dialog'),viewport=$('.viewport');
  const preview=screen.querySelector('img'),full=viewport.querySelector('img');
  let generation=0,dead=false,domain='',place='',phase='',ratio=1,pending=null;
  const take=$('.take'),state=$('.state'),address=$('.address');
  const interactive=typeof takeover==='function';
  let canTake=false,transferring=false,failed=false,requestedAvatar=false,siteVersion=0;
  function refresh() {
    const active=card.dataset.state==='active';
    const connecting=screen.hidden&&active;
    card.disabled=screen.hidden&&!(interactive&&active);
    $('.chevron').toggleAttribute('hidden',card.disabled);
    $('.stage').classList.toggle('connecting',connecting);
    $('.wait').hidden=!connecting;
    viewport.hidden=$('.scale').hidden=screen.hidden;
    $('.tools strong').textContent=domain||'Браузърът на Тед';
    const status=transferring?'Предавам контрола…':failed?'Неуспешно предаване на контрола':
      !active?phases[phase]:connecting?'Свързване…':'Тед управлява';
    if(state.textContent!==status)state.textContent=status;
    take.hidden=!interactive||(!active&&!transferring);
    take.disabled=!interactive||!canTake||transferring||screen.hidden||!active;
    if(screen.hidden&&!active&&!transferring)close();
  }
  function showAddress(raw) {
    let value='';
    if(typeof raw==='string'&&raw.length<=2048&&domain) {
      try {
        const u=new URL(raw);
        if(u.origin==='https://'+domain&&!u.username&&!u.password) value=u.origin+u.pathname;
      } catch {}
    }
    address.textContent=value;
    address.hidden=!value;
  }
  function avatar() {
    if(requestedAvatar) return;
    requestedAvatar=true;
    const image=new Image();
    image.onload=()=>{
      if(dead) return;
      const bot=$('.robot');
      bot.style.backgroundImage='url("/mobile/crm/assets/ted-avatar-v1.webp")';
      bot.replaceChildren();
    };
    image.src='/mobile/crm/assets/ted-avatar-v1.webp';
  }
  function zoom(enabled) {
    viewport.classList.toggle('zoom',enabled);
    $('.plus').toggleAttribute('hidden',enabled);
    $('.scale').setAttribute('aria-pressed',String(enabled));
    $('.scale').setAttribute('aria-label',enabled?'Намали':'Увеличи');
    const marker=viewport.querySelector('.pointer');
    const x=marker.hasAttribute('hidden') ? .5 : parseFloat(marker.style.left)/100;
    const y=marker.hasAttribute('hidden') ? .5 : parseFloat(marker.style.top)/100;
    viewport.scrollLeft=x*viewport.scrollWidth-viewport.clientWidth/2;
    viewport.scrollTop=y*viewport.scrollHeight-viewport.clientHeight/2;
  }
  function close() {
    if(dead) return;
    if(dialog.open) dialog.close();
    element.removeAttribute('data-ted-modal');
    full.removeAttribute('src');
    zoom(false);
  }
  function pointerAt(pointer) {
    const valid=pointer&&[pointer.x,pointer.y].every(n=>Number.isFinite(n)&&n>=0&&n<=1);
    for(const node of shadow.querySelectorAll('.pointer')) {
      node.toggleAttribute('hidden',!valid);
      if(valid) {
        node.style.left=pointer.x*100+'%';
        node.style.top=pointer.y*100+'%';
      } else node.removeAttribute('style');
    }
  }
  function clear() {
    generation++;
    pending?.removeAttribute('src');pending=null;
    canTake=failed=false;siteVersion++;
    pointerAt(null);showAddress('');
    preview.removeAttribute('src');full.removeAttribute('src');
    zoom(false);screen.hidden=true;
  }
  function displayFrame(frame,pointer,url) {
    if(typeof frame!=='string'||frame.length>8000000||!frame.startsWith('/9j/')||/[^a-zA-Z0-9+/=]/.test(frame)) return;
    const turn=++generation;
    pending?.removeAttribute('src');
    const img=pending=new Image();
    img.src='data:image/jpeg;base64,'+frame;
    img.decode().then(()=>{
      if(dead||generation!==turn||!element.isConnected||!img.naturalWidth||!img.naturalHeight) return;
      pending=null;
      ratio=img.naturalWidth/img.naturalHeight;
      for(const surface of [screen,viewport]) {
        surface.style.setProperty('--ratio',ratio);
        surface.style.setProperty('--natural',img.naturalWidth+'px');
      }
      preview.src=img.src;
      if(dialog.open) full.src=img.src;
      pointerAt(pointer);
      screen.hidden=false;
      showAddress(url);
      refresh();
    }).catch(()=>{if(generation===turn) pending=null});
  }
  function update(data={}) {
    if(dead) return;
    const next=typeof data.site==='string'?data.site.trim().toLowerCase():'';
    if(next&&domain!==next) {
      clear();domain=/^[a-z0-9.-]{1,100}$/.test(next)?next:'';
      place='';
    }
    const city=typeof data.city==='string'&&/^[\p{L} -]{1,40}$/u.test(data.city)?data.city:'';
    if(next||city) place=[domain.replace(/^www\./,'').replace(/^olx\./,'OLX.'),city].filter(Boolean).join(' · ');
    phase=typeof data.phase==='string'&&Object.hasOwn(phases,data.phase)?data.phase:'start';
    const blocked=phase==='login'||phase==='blocked';
    const n=Number.isSafeInteger(data.index)&&data.index>0&&['detail','open'].includes(phase)?' №'+data.index:'';
    const action=phases[phase]+n;
    $('.action').textContent=action;
    $('.place').textContent=place;
    card.dataset.state=blocked||phase==='error'?'attention':phase==='done'||phase==='stopped'?'idle':'active';
    if(card.dataset.state!=='active') canTake=failed=false;
    else if(typeof data.canTake==='boolean') {
      canTake=data.canTake&&!transferring;
      if(canTake)failed=false;
    }
    if(blocked) {clear();close()}
    else if(data.frame) displayFrame(data.frame,data.pointer,data.address);
    else if(data.pointer&&!screen.hidden) pointerAt(data.pointer);
    refresh();
  }
  function stop() {
    if(!dead&&!['done','error','stopped','login','blocked'].includes(phase)) update({phase:'stopped'});
  }
  function destroy() {
    if(dead) return;
    clear();close();dead=true;
    shadow.replaceChildren();element.remove();
    domain=place=phase='';
  }
  card.onclick=e=>{
    e.stopPropagation();
    if(dead||card.disabled||dialog.open||!element.isConnected) return;
    element.setAttribute('data-ted-modal','preview');
    if(!screen.hidden) full.src=preview.src;
    if(interactive)avatar();
    dialog.showModal();
  };
  take.onclick=async()=>{
    if(dead||take.disabled||!dialog.open||!element.isConnected||!interactive||!canTake||transferring) return;
    const version=siteVersion;
    canTake=false;transferring=true;failed=false;refresh();
    let granted=false;
    try {granted=(await takeover())===true} catch {}
    if(dead) return;
    transferring=false;
    if(version===siteVersion) {
      failed=!granted;
      if(granted)close();
    }
    refresh();
  };
  dialog.onclick=e=>e.stopPropagation();
  dialog.oncancel=e=>{e.preventDefault();close()};
  dialog.onclose=()=>{if(!dialog.open&&element.hasAttribute('data-ted-modal'))close()};
  $('.scale').onclick=viewport.querySelector('.image').onclick=()=>zoom(!viewport.classList.contains('zoom'));
  $('.close').onclick=close;
  update();
  return {element,update,stop,close,destroy};
}
