import {RoomAudio} from './room-audio';
import Lots from './lot-plan';
import {levels} from './building.json';
import {Walker} from './motion';
import {ModelView,planLabels} from './orbit';
import {views,hallFloor,readUnit,readScene,linksFor,linkTitle,floorOf,groupOf,toUnit,roomStart} from './scenes';
import {clamp,radians,delta} from './lens';
import {planeZ} from './paths';
import {readPosition,writePosition} from './bookmark';
import {pick,pinsFor,mainAction,backAction,exterior,terrace,hallAt,floorLabel} from './pick';
import {Panels} from './panels';
import {Still} from './still';
import {startModels} from './assets';

const $=id=>document.getElementById(id);
const look=$('look');
const viewer=$('viewer');
const params=new URLSearchParams(location.search);
const embedded=parent!==window && params.get('embedded')==='1';
const post=(type,obj={})=>{if(embedded)parent.postMessage({type,...obj},location.origin)};
const media=matchMedia('(prefers-reduced-motion: reduce)');
const mobile=matchMedia('(max-width: 660px)');
const icon=key=>'<svg aria-hidden="true"><use href="#i-'+key+'"/></svg>';
const floorPad=$('floorPad'),padButtons=Array.from(floorPad.querySelectorAll('button[data-floor]'));
const hideHint=()=>{$('instructions').hidden=true};
const number=(p,lo,hi,def)=>p===null||p===''||!Number.isFinite(+p)?def:clamp(+p,lo,hi);
const start=readScene(params.get('scene'));
const startUnit=readUnit(params.get('u'));
const initialMode=params.get('mode')==='furnished';
const here=()=>new URL('../../nc-shumen.html',document.baseURI);
const keyboard=new Set(),pointers=new Map();
let width=1,height=1,renderer=null,lite=false,focused=false,dead=false,ready=false,loading=false;
let noticeTimer,frameRequest=0,lastDraw=0,currentPins=[],prev,main,uiKey='',inspecting=false;
let requestToken=0,modeToken=0,zoomGoal=1,starting=true,oldStill='',softFallback=false;
const audio=new RoomAudio();
let doorHint=false;
let changed=true;
let model=null;
const selectedUnit=()=>model?.level>0?toUnit(model.level,model.selectedLot):w.unit;
const selectedParcel=()=>model?.level===0?Lots.parcels[model.selectedZone-1]:null;
function chooseLot(side){
  if(!model||model.level===null||!side)return;
  if(model.level===0)model.selectedZone=side;
  else model.selectedLot=side;
  uiKey='';hideHint();requestDraw();
}
function modelMode(enabled,fromUrl=false){
  if(enabled){
    if(w.locked){notice('Изчакайте асансьорът да спре.');return}
    w.stop();
    const cut=fromUrl&&/^[0-3]$/.test(params.get('cut'))?Number(params.get('cut')):null;
    model=new ModelView({
      yaw:fromUrl?number(params.get('yaw'),-360,360,35):35,
      pitch:fromUrl?number(params.get('pitch'),-89,-8,cut===null?-22:-67):-22,
      zoom:fromUrl?number(params.get('zoom'),.68,2.25,1):1,level:cut,selectedLot:groupOf(w.unit),
      selectedZone:cut===0?1+Lots.parcels.findIndex(g=>g.k===params.get('zone')):0
    });
  }else model=null;
  viewer.classList.toggle('model',!!model);
  $('clearView').hidden=!!model||lite;
  look.setAttribute('aria-label',model?'3D модел. Плъзнете за завъртане и изберете етаж за разрез.':
    'Разходка 360°. Натиснете на пода или използвайте W, A, S, D. Огледайте със стрелките или с плъзгане.');
  uiKey='';requestDraw();
}
function selectCut(n){
  if(!model)return;
  model.select(n,media.matches);
  hideHint();uiKey='';requestDraw();
}

function notice(message,duration=3300){
  const el=$('notice');
  clearTimeout(noticeTimer);
  el.textContent=message;
  el.hidden=!message;
  if(message){
    hideHint();
    noticeTimer=setTimeout(()=>{el.hidden=true},duration);
  }
}
function loadingState(label){
  loading=!!label;
  $('loader').hidden=!label;
  $('progress').hidden=true;
  $('loader').querySelector('span').textContent=label||'';
  look.setAttribute('aria-busy',String(loading));
  for(const id of ['bds','furn','next','browse','in','out','reset'])$(id).disabled=loading;
  if(loading)hideHint();
}
function toggleSound(){
  if(audio.enabled){audio.mute();return}
  audio.start().then(()=>audio.room(w)).catch(()=>{
    audio.mute();
    notice('Звукът не е достъпен в този браузър.');
    const button=document.querySelector('[data-cmd="sound"]');
    if(button){
      button.setAttribute('aria-pressed','false');
      button.textContent='Включи звук';
    }
  });
}
function signal(kind,data,code){
  if(kind==='sound'){audio.room(w);audio.play(data,w,code);return}
  if(kind==='obstacle'){
    notice(data==='held'?'Затворете входната врата, за да стигнете до килера.':
      'Отворете вратата с клик или погледнете към нея и натиснете E.',2900);
    return;
  }
  if(kind==='end'&&data)notice('Обиколката завърши. Продължете самостоятелно.');
  if(kind==='landing'&&!viewer.classList.contains('clear'))notice(floorLabel(data),1300);
  uiKey='';
  requestDraw();
}
const w=new Walker({unit:startUnit,scene:start,furnished:initialMode,reduced:media.matches,signal,notice});
// Give the roofline enough breathing room below the finish selector on
// wide and short screens. An explicit shared camera always takes priority.
function startView(id){
  const view=views[id];
  if(id!=='ext_street')return {yaw:view.yaw,pitch:view.pitch,zoom:1};
  const aspect=look.clientWidth/Math.max(1,look.clientHeight);
  if(aspect<1.10)return {yaw:52,pitch:16,zoom:1};
  const short=look.clientHeight<510;
  return {yaw:51,pitch:short?20:18,zoom:clamp(.955/Math.sqrt(aspect)/(short?.80:.75),.78,1)};
}
function readView(){
  Object.assign(w.state,startView(start));
  readPosition(params,w,start,lite);
  zoomGoal=w.state.zoom;
}
const menu=new Panels({walker:w,dispatch,isStill:()=>lite,sound:()=>audio.enabled});
const panel=menu.panel;
function currentScene(){
  if(lite&&renderer?.scene)return renderer.scene.id;
  return views[w.location]?w.location:hallAt(w.level);
}

function buttonText(el,action){
  const label=action?.[0]||'Назад';
  el.setAttribute('aria-label',label);
  el.title=label;
  el.disabled=!action||action[1]==='locked'||loading;
  const span=el.querySelector('span');
  if(span){
    span.textContent=label;
    el.querySelector('use').setAttribute('href','#i-'+(action[1]==='stop'?'pause':action[1]==='stride'?'up':action[1]==='locked'?(action[0]==='Асансьор'?'lift':'door'):'right'));
  }
  if(el.id==='prev')el.querySelector('use').setAttribute('href',action?.[1]==='stride'?'#i-down':'#i-left');
}
function actionStill(id){
  const scene=views[id],links=linksFor(scene,w.unit);
  const primary={ext_street:'ext_front',ext_front:'ext_side',ext_side:'ext_entry',ext_entry:'lobby_entry',
    lobby_entry:'lobby_mid',lobby_mid:'lift',stair_g:'stair_l1',a3_entry:'a3_corridor',a3_corridor:'a3_kitchen',
    a3_kitchen:'a3_dining',a3_dining:'a3_living',a3_living:'a3_balcony',a4_entry:'a4_hall',
    a4_hall:'a4_kitchen',a4_kitchen:'a4_living',a4_living:'a4_balcony'};
  const dest=hallFloor(id)?(groupOf(w.unit)===1?'a3_entry':'a4_entry'):primary[id];
  const next=links.find(l=>l.to===dest)||links.find(l=>l.to!==oldStill)||links[0];
  return [linkTitle(scene,next,w.unit),next.to==='lift'?'levels':'scene',next.to];
}
function updateLabels(){
  const id=currentScene(),scene=views[id],lift=w.state.lift;
  const inLift=!lite&&w.isInLift;
  const level=inLift?lift.display:lite?hallFloor(id)||Number(scene.group&&floorOf(w.unit)):w.level;
  const state=[model?.selectedZone,model?.selectedLot,model?String(model.level):"walk",id,w.unit,w.busy,w.locked,w.auto,lite,w.furnished,level,lift.target,w.liftHere,inLift,w.onLiftSill,loading,oldStill,w.stairs?.floor,w.openThreshold?.code].join('_');
  if(uiKey===state)return;
  uiKey=state;
  const mode=lite?'photos':model?'model':'walk';
  if(viewer.dataset.engine!==mode){
    viewer.dataset.engine=mode;
    $('info').querySelector(':scope > span').firstChild.nodeValue=lite?'360° панорами ':model?'3D модел ':'360° визуализация ';
    look.setAttribute('aria-label',lite?
      'Панорами на сградата. Плъзнете за оглед и изберете маркер за друга гледна точка.':
      model?'Триизмерен модел. Плъзнете за завъртане и изберете етаж за разрез.':
      'Разходка 360°. Натиснете пода за ходене или вратата за отваряне. С W, A, S, D вървите. Със стрелките или с плъзгане се оглеждате. Интервал спира движението.');
  }
  const home=scene.group;
  if(model){
    const unit=selectedUnit(),hasLot=model.level>0,parcel=selectedParcel();
    $('title').textContent=model.level===null?'Цялата сграда':hasLot?'Апартамент '+unit:parcel?.name||floorLabel(model.level);
    $('place').textContent=model.level===null?'3D модел':hasLot?
      floorLabel(model.level)+' · '+(unit%2?'72,51':'64,05')+' м²':parcel?
        'Партер · '+parcel.area.toFixed(2).replace('.',',')+' м²':'Хоризонтален разрез';
    $('bds').setAttribute('aria-pressed',String(!w.furnished));
    $('furn').setAttribute('aria-pressed',String(w.furnished));
    main=hasLot?['Започни от ап. '+unit,'visitUnit']:['Разходка 360°','leaveModel'];
    prev=model.level!=null?['Цялата сграда','whole']:null;
    buttonText($('next'),main);buttonText($('prev'),prev);
    floorPad.hidden=loading;
    floorPad.setAttribute('aria-label','Разрез по етажи');
    floorPad.classList.remove('lift');
    floorPad.querySelector('span').textContent='Разрез';
    $('stairs').hidden=true;
    for(const b of padButtons){
      const n=Number(b.dataset.floor);
      b.disabled=loading;
      b.classList.remove('selected');
      b.title='Разрез · '+floorLabel(n);
      b.setAttribute('aria-label',b.title);
      b.setAttribute('aria-current',String(model.level===n));
    }
    $('credit').hidden=true;
    renderPins(hasLot?[1,2].map(n=>{
      const i=toUnit(model.level,n);
      return {style:'apartment',label:'Апартамент '+i,action:['lot',n],unit:i,
        active:unit===i,at:[...(n===1?[4.22,8.9]:[9.82,2.7]),levels[model.level]+1.36]};
    }):model.level===0?Lots.parcels.map((zone,i)=>({
      style:'parcel',label:zone.name,caption:i?'Г'+i:'Магазин',action:['lot',i+1],
      active:parcel===zone,at:[...zone.mark,1.58],
    })):[]);
    if(!loading)post('nd-tour-state',{unit,furnished:w.furnished,scene:id,cut:model.level,zone:parcel?.k});
    return;
  }
  floorPad.querySelector('span').textContent=inLift||lite?'Етаж':'План';
  floorPad.setAttribute('aria-label',inLift?'Изберете етаж с асансьора':lite?'Изберете етаж':'План по етажи');
  $('title').textContent=inLift?'Асансьор':scene.title;
  $('place').textContent=inLift?floorLabel(level)+(lift.target!==null?'  →  '+floorLabel(lift.target):''):
    home?floorLabel(floorOf(w.unit))+' · Апартамент '+w.unit:
    exterior(id)?'Шумен · ул. „Дедеагач“':'Общи части';
  $('bds').setAttribute('aria-pressed',String(!w.furnished));
  $('furn').setAttribute('aria-pressed',String(w.furnished));
  $('clearView').hidden=lite;
  main=lite?actionStill(id):mainAction(w);
  prev=lite?(oldStill?['Назад','scene',oldStill]:null):backAction(w);
  buttonText($('next'),main);
  buttonText($('prev'),prev);
  const showPad=inLift||w.inHall||w.stairs||exterior(id)||lite&&hallFloor(id);
  floorPad.hidden=loading||!showPad||(!lite&&exterior(id)&&!w.busy&&['ext_street','ext_front'].includes(id));
  floorPad.classList.toggle('lift',inLift);
  $('stairs').hidden=inLift||lite;
  $('stairs').disabled=w.locked;
  for(const b of padButtons){
    const n=Number(b.dataset.floor);
    const current=level===n&&!exterior(id)&&!w.stairs;
    const label=(inLift?'Асансьор до ':lite?'Покажи ':'План на ')+floorLabel(n).toLowerCase();
    b.setAttribute('aria-label',label);
    b.title=label;
    b.setAttribute('aria-current',String(current));
    b.classList.toggle('selected',lift.target===n&&inLift);
    b.disabled=w.locked||loading;
  }
  $('credit').hidden=!(exterior(id)||home);
  const pins=loading?[]:lite?renderer.pins():pinsFor(w);
  renderPins(pins);
  if(!loading)post('nd-tour-state',{unit:w.unit,furnished:w.furnished,scene:id});
}
function renderPins(pins){
  const fragment=document.createDocumentFragment();
  currentPins=pins.map(pin=>{
    const button=document.createElement('button');
    button.type='button';
    button.setAttribute('aria-label',pin.label);
    button.className='spot '+pin.style;
    if(pin.style==='apartment'||pin.style==='parcel'){
      button.textContent=pin.caption||'Ап. '+pin.unit;
      button.setAttribute('aria-pressed',String(pin.active));
    }else if(pin.style==='floor')button.textContent=pin.action[1];
    else{
      button.innerHTML=icon(pin.icon);
      if(pin.style==='text')button.append(pin.label);
    }
    // Real pointers are handled by the same drag surface as the scene.
    // Keyboard and assistive activation still use the native button.
    button.onclick=e=>{if(!e.detail)dispatch(...pin.action)};
    fragment.append(button);
    return {...pin,button};
  });
  $('spots').replaceChildren(fragment);
}
// Only label a door or piece of floor that can actually be seen from
// here. Looking round does not change the line of sight to a fixed point.
// Cache the answer until a walk, a hinge or the car changes the scene.
function unobstructed(pin,screen){
  if(lite||model||pin.style==='floor')return true;
  if(pin.inSight!==undefined)return pin.inSight;
  const [x,y,z]=pin.at;
  const pose=w.state;
  const distance=Math.hypot(x-pose.x,y-pose.y,z-pose.z);
  const first=renderer.raycast(screen[0],screen[1],'all').hits[0];
  const [verb,arg]=pin.action;
  if(verb==='door'&&first){
    const leaf=w.doorList.find(d=>d.code===arg);
    if(leaf&&(first.node===leaf.node||first.node===leaf.handle?.node&&leaf.handle))
      return pin.inSight=true;
  }
  const allowance=verb==='door'?.21:.12;
  return pin.inSight=!first||first.distance>=distance-allowance;
}
function showPins(){
  if(model){
    const project=(x,y,z)=>renderer.project(x,y,z);
    const positions=planLabels(currentPins,project,model.frame,width,height,model.level);
    for(const item of currentPins){
      const p=positions.get(item);
      item.button.hidden=!p;
      if(p)item.button.style.transform='translate3d('+p[0].toFixed(1)+'px,'+p[1].toFixed(1)+'px,0) translate(-50%,-50%)';
    }
    const hint=$('instructions');
    if(!hint.hidden){
      const edge=hint.getBoundingClientRect().top-5;
      if([[0,11.8],[14.2,11.8],[14.2,0],[10.98,-1.65],[4.1,-2.1],[0,-2.1]].some(
        ([x,y])=>project(x,y,-.3)?.[1]>edge))hideHint();
    }
    $('destination').hidden=true;
    return;
  }
  const occupied=[];
  const zoomBox=currentPins.length?$('zoom').getBoundingClientRect():null;
  const walking=!lite&&!model&&keyboard.size>0&&
    (keyboard.has('KeyW')||keyboard.has('KeyA')||keyboard.has('KeyS')||keyboard.has('KeyD'));
  const compact=width<661&&height>width;
  for(const pin of currentPins){
    const p=renderer.project(...pin.at);
    const b=pin.button;
    const x=p?.[0],y=p?.[1];
    const spread=pin.style==='text'?Math.max(41,pin.label.length*3.48+23):19;
    const yes=!walking&&p&&y>(compact?134:(height<620?62:98))&&y<height-(compact?160:99)&&x>spread+4&&x<width-spread-4&&
      (floorPad.hidden||x-spread>width*.02+56)&&
      (x+spread+5<zoomBox.left||y<zoomBox.top-24||y>zoomBox.bottom+24||!zoomBox.width)&&
      !occupied.some(([u,v,r])=>Math.abs(v-y)<40&&Math.abs(u-x)<spread+r+4)&&
      unobstructed(pin,p);
    b.hidden=!yes;
    if(!yes)continue;
    occupied.push([x,y,spread]);
    b.style.transform='translate3d('+x.toFixed(1)+'px,'+y.toFixed(1)+'px,0) translate(-50%,-50%)';
  }
  const dest=$('destination');
  if(!model&&!lite&&['ext_street','ext_front'].includes(w.location)&&!w.busy){
    floorPad.hidden=loading||currentPins.some(p=>p.style==='floor'&&!p.button.hidden);
  }
  const target=model?null:w.target;
  const p=target&&!lite?renderer.project(...target,planeZ(w.level,target,true)+.02):null;
  dest.hidden=!p;
  if(p){
    const top=Math.max(0,w.state.z-planeZ(w.level,target,true));
    const s=clamp(top/Math.hypot(w.state.x-target[0],w.state.y-target[1],top),.18,1);
    dest.style.transform='translate('+p[0]+'px,'+p[1]+'px) translate(-50%,-50%) scaleY('+s+')';
  }
}

function requestDraw(){
  changed=true;
  if(!frameRequest&&!dead&&!document.hidden)frameRequest=requestAnimationFrame(draw);
}
function input(dt){
  const down=code=>Number(keyboard.has(code));
  const x=down('KeyD')-down('KeyA'),y=down('KeyW')-down('KeyS');
  const yaw=down('ArrowRight')-down('ArrowLeft'),pitch=down('ArrowUp')-down('ArrowDown');
  if(model){
    if(x||y||yaw||pitch)model.look((x+yaw)*dt*70,(y+pitch)*dt*52);
    return !!(x||y||yaw||pitch);
  }
  if(x||y){
    const len=Math.hypot(x,y);
    if(!lite)w.manual(x/len,y/len,dt);
  }
  if(yaw||pitch)w.look(w.state.yaw+yaw*dt*78/w.state.zoom,w.state.pitch+pitch*dt*67/w.state.zoom);
  return !!(x||y||yaw||pitch);
}
function modelFrame(){
  const rect=id=>$(id).getBoundingClientRect();
  const pad=rect('floorPad'),zoom=rect('zoom'),middle=pad.width>pad.height;
  const top=Math.max(rect('sections').bottom,rect('head').bottom,middle?pad.bottom:0);
  const bottom=rect('bottom').top;
  return {
    top:Math.min(.44,(top+10)/height),
    bottom:Math.max(.57,Math.min(.93,(bottom+(width>=height*1.58?34:-10))/height)),
    side:Math.min(.18,(middle?12:Math.max(pad.right,zoom.width?width-zoom.left:0)+8)/width)
  };
}
function draw(time){
  frameRequest=0;
  if(dead||document.hidden||!ready||!renderer||panel.open){
    if(audio.enabled)audio.stopDrive();
    return;
  }
  // Idle time is never walking time. The first frame after a pause,
  // focus change or inspection starts a normal stride at the same spot.
  const elapsed=lastDraw>0?time-lastDraw:1000/60;
  const dt=clamp(elapsed/1000,.001,.085);
  lastDraw=time;
  const wasMoving=w.busy;
  const movingKeys=input(dt);
  const moving=model?model.advance(dt,media.matches):!lite&&w.tick(dt);
  if(audio.enabled){
    if(model||lite)audio.pause();
    else{audio.room(w);audio.follow(w.state.lift)}
  }
  if(!model&&w.state.zoom!==zoomGoal){
    w.state.zoom+=(zoomGoal-w.state.zoom)*(media.matches?1:1-Math.exp(-dt*12));
    if(Math.abs(w.state.zoom-zoomGoal)<.001)w.state.zoom=zoomGoal;
    changed=true;
  }
  if(moving||movingKeys||wasMoving||changed){
    changed=false;
    hideAim();
    try{
      renderer.adapt?.(elapsed,!!(movingKeys||pointers.size||(model?moving:w.busy||w.state.zoom!==zoomGoal)));
      if(model&&!model.frame){
        updateLabels();
        model.frame=modelFrame();
      }
      renderer.draw(model?model.pose(w.state,width/height,model.frame):w.state);
      const veil=$('approach');
      if(veil&&!veil.classList.contains('ready')){
        veil.classList.add('ready');
        setTimeout(()=>veil.remove(),media.matches?0:450);
      }
      updateLabels();
      showPins();
    }catch(error){
      if(!lite){failover();return}
      console.warn('360°',error);
      failure();return;
    }
  }
  if((model?moving:w.animating||w.state.zoom!==zoomGoal)||movingKeys)requestDraw();
  else if(!pointers.size)lastDraw=0;
}
function resize(){
  width=look.clientWidth;height=look.clientHeight;
  if(model)model.frame=null;
  renderer?.resize();
  uiKey='';
  requestDraw();
}
function failure(){
  loadingState(null);
  ready=false;
  $('unavailable').hidden=false;
  $('spots').replaceChildren();
  $('floorPad').hidden=true;
}
function clearView(enabled){
  const button=$('clearView');
  if(enabled&&(lite||model||loading||!ready))return;
  hideHint();
  viewer.classList.toggle('clear',enabled);
  const title=enabled?'Покажи управлението':'Скрий управлението';
  button.title=title+' (H)';
  button.setAttribute('aria-label',title);
  button.setAttribute('aria-pressed',String(enabled));
  button.querySelector('use').setAttribute('href',enabled?'#i-controls':'#i-eye');
  if(enabled)$('notice').hidden=true;
  requestDraw();
}
$('clearView').onclick=()=>clearView(!viewer.classList.contains('clear'));
function failover(){
  if(viewer.classList.contains('clear'))clearView(false);
  if(!dead&&!lite){
    softFallback=true;
    openEngine(true,'Свободното ходене изисква WebGL 2. Отваряме панорамите.');
  }
}
function initialHint(){
  $('instructions').querySelector('span').textContent=model?(model.level>0?'Изберете жилище · Завъртете с плъзгане':'Завъртете с плъзгане · Изберете етаж за разрез'):lite?
     'Плъзнете за оглед · Следвайте маркерите':
     'Посочете докъде да стигнете · Плъзнете за оглед';
  $('instructions').hidden=false;
  setTimeout(hideHint,6700);
}
let lastRecovery=-Infinity;
function restoreWalk(){
  if(dead||lite)return;
  // Mobile Safari can evict an otherwise healthy canvas when returning from
  // the background. Recreate it once with smaller render targets, keeping the
  // exact position, heading, open leaves and lift state. Never restart a tour.
  const now=performance.now();
  if(now-lastRecovery<30000){failover();return}
  lastRecovery=now;
  openEngine(false,null,true);
}
async function openEngine(preferStill=false,message,recover=false){
  const token=++requestToken;
  ++modeToken;
  const id=starting?start:currentScene(),unit=w.unit;
  if(model&&!recover)modelMode(false);
  oldStill='';
  releaseInput();
  audio.pause();
  ready=false;
  w.stop();
  renderer?.dispose();
  renderer=null;look.replaceChildren();
  lite=preferStill;
  $('unavailable').hidden=true;
  $('spots').replaceChildren();
  floorPad.hidden=true;
  loadingState(lite?'Зареждане на панорамата…':recover?'Възстановяване на изгледа…':'Зареждане на сградата…');
  const control=lite?null:new AbortController();
  try{
    if(!lite){
      const parts=['shell','site','core',w.furnished?'interior':'bds'];
      const engine=import('./world');
      startModels(parts,control.signal);
      const {World}=await engine;
      if(token!==requestToken||dead){control.abort();return}
      renderer=new World(look,requestDraw,restoreWalk,recover,control);
      renderer.state=w.state;
      const progress=$('progress');
      progress.max=5;progress.value=0;progress.hidden=false;
      await Promise.all(parts.map(async n=>{
        await renderer.load(n);
        if(token===requestToken&&!dead)progress.value++;
      }));
      if(dead||token!==requestToken)return;
      renderer.setMode(w.furnished);
      if(!starting&&!recover)w.reset(id);
    }else{
      renderer=new Still(look,()=>{
        if(softFallback){failure();return}
        softFallback=true;
        openEngine(true);
      },softFallback);
      await renderer.load(id,unit,w.furnished);
      if(dead||token!==requestToken)return;
      w.reset(id);
    }
    if(starting){
      readView();
      if(!lite&&params.get('orbit')==='1')modelMode(true,true);
    }
    if(!lite){
      const progress=$('progress');
      $('loader').querySelector('span').textContent='Подготвяме изгледа…';
      await renderer.prepare(model?model.pose(w.state,width/height):w.state,n=>{
        if(token===requestToken&&!dead)progress.value=4+n;
      });
      if(dead||token!==requestToken)return;
    }
    zoomGoal=w.state.zoom;
    starting=false;
    ready=true;
    uiKey='';
    loadingState(null);
    resize();
    if(!recover)initialHint();
    if(message)notice(message,5100);
    post('nd-tour-ready');
  }catch(error){
    control?.abort();
    if(dead||token!==requestToken)return;
    console.warn('360°',error);
    if(!lite){failover();return}
    failure();
  }
}
async function goStill(id,unit=w.unit,furnished=w.furnished){
  const token=++modeToken;
  const here=currentScene();
  loadingState('Зареждане на панорамата…');
  try{
    await renderer.load(id,unit,furnished);
    if(dead||token!==modeToken)return;
    if(id!==here)oldStill=here;
    const {yaw,pitch,zoom}=w.state;
    w.furnished=furnished;
    w.unit=renderer.unit;
    w.reset(id);
    if(id===here)Object.assign(w.state,{yaw,pitch,zoom});
    zoomGoal=w.state.zoom;
    ready=true;
  }catch{
    if(token===modeToken)notice('Тази гледна точка не се зареди. Опитайте отново.');
  }finally{
    if(token===modeToken){loadingState(null);uiKey='';requestDraw()}
  }
}
async function setMode(furnished){
  if(loading||w.furnished===furnished||!ready)return;
  if(lite)return goStill(currentScene(),w.unit,furnished);
  if(w.locked){notice('Изчакайте асансьорът да спре.');return}
  w.stop();
  const token=++modeToken;
  loadingState(furnished?'Зареждане на обзавеждането…':'Зареждане по БДС…');
  try{
    await renderer.load(furnished?'interior':'bds');
    if(dead||token!==modeToken)return;
    if(w.setFurnished(furnished)){
      renderer.setMode(furnished);
      if(model?.level===null)selectCut(floorOf(w.unit));
      if(!model&&(w.outdoors||w.inHall))notice(furnished?'Обзаведените жилища са на етажи 1, 2 и 3.':'Жилищата са с мазилка и замазка.');
    }else notice('На това място има мебел или врата. Направете крачка встрани и опитайте отново.');
  }catch{
    if(token===modeToken)notice('Изгледът не се зареди. Опитайте отново.');
  }finally{
    if(token===modeToken){loadingState(null);uiKey='';requestDraw()}
  }
}

function stopWalking(){
  keyboard.clear();
  // Keep the lift's motion until the landing, discard any onward route.
  if(w.action||w.queue.length||w.auto)w.stop();
  uiKey='';requestDraw();
}
function startHere(id,unit){
  if(w.locked){notice('Изчакайте асансьорът да спре.');return}
  stopWalking();
  // A new starting point must be chosen explicitly on the plan. It
  // carries no instructions to move on, operate a door or call the lift.
  w.unit=readUnit(unit||w.unit);
  w.reset(readScene(id));
  Object.assign(w.state,startView(readScene(id)));
  zoomGoal=w.state.zoom;
  notice('');
  uiKey='';requestDraw();
}
function dispatch(verb,arg,option,offset){
  hideHint();
  if(!model&&!lite&&['info','menu','stairMenu'].includes(verb))stopWalking();
  if(verb==='info'){menu.info(!!model);return}
  if(verb==='sound'){toggleSound();return}
  if(verb==='engine'){openEngine(!lite);return}
  if(loading||!ready)return;
  if(verb==='menu'){menu.browse(model?selectedUnit():null,model?.level);return}
  if(verb==='levels'){menu.levels();return}
  if(verb==='stairMenu'){menu.stairs();return}
  if(verb==='model'){modelMode(!model);if(model)initialHint();return}
  if(model){
    if(verb==='level'){selectCut(arg===model.level?null:arg);return}
    if(verb==='whole'){selectCut(null);return}
    if(verb==='lot'){chooseLot(arg);return}
    if(verb==='visitUnit'){
      const unit=selectedUnit();
      verb='scene';arg=unit%2?'a3_entry':'a4_entry';option=unit;
    }
    if(verb==='leaveModel'){modelMode(false);initialHint();return}
    if(verb!=='scene')return;
    modelMode(false);
  }
  if(lite){
    if(verb==='level')goStill(hallAt(arg),arg?toUnit(arg,groupOf(w.unit)):w.unit);
    else if(verb==='scene')goStill(readScene(arg),option||w.unit);
    return;
  }
  // A new destination replaces *all* previous movement, including a key
  // still held down when the visitor points. Ignore key repeats until keyup.
  keyboard.clear();uiKey='';
  if(verb==='stop'){
    w.stop();requestDraw();
    return;
  }
  if(w.locked){notice('Асансьорът ще спре на избрания етаж.');return}
  if(verb==='level'&&w.onLiftSill){
    stopWalking();
    notice('Влезте докрай в кабината, преди да изберете етаж.');return;
  }
  if(verb==='level'&&!w.isInLift){
    stopWalking();
    menu.browse(null,arg);
    return;
  }
  let result=true;
  switch(verb){
    case 'scene':startHere(arg,option);return;
    case 'level':result=w.ride(arg);break;
    case 'door':result=w.door(arg);break;
    case 'through':result=w.through(arg);break;
    case 'summon':result=w.summon();break;
    case 'stride':result=w.stride(arg);break;
    case 'steps':result=w.stairsTo(arg,option,true,offset);break;
    case 'point':result=w.move(arg);break;
    case 'landing':result=w.stepOff(arg,option);break;
    case 'tour':w.tour();break;
    default:return;
  }
  if(verb==='door'&&result&&w.tweens[arg]?.end&&!doorHint&&!viewer.classList.contains('clear')){
    doorHint=true;
    notice('За да минете, натиснете пода отвъд прага.',3150);
  }
  if(result===false&&verb!=='point'&&verb!=='door'&&verb!=='through')notice('Изберете достъпна точка на текущия етаж.');
  uiKey='';
  requestDraw();
}
function pickPoint(x,y,captured){
  if(!ready||loading||panel.open||lite)return;
  if(model){
    const first=renderer.raycast(x,y,'all').hits.find(h=>h.part!=='site');
    if(first){
      const [x,y,z]=first.p;
      if(model.level!==null&&z>=levels[model.level]-.29){
        const lot=Lots.sideAt(x,y,model.level);
        if(lot)chooseLot(lot);
      }else selectCut(z<3.57?0:z<6.47?1:z<9.37?2:3);
    }
    return;
  }
  const cmd=captured===undefined?pick(w,renderer.raycast(x,y,'all')):captured;
  if(cmd)dispatch(...cmd);
  else if(w.action&&!w.locked)dispatch('stop');
  else if(!w.locked&&!viewer.classList.contains('clear'))notice(w.isInLift?'Натиснете бутон на панела или изберете етаж вляво.':
     w.busy?'Натиснете „Спри“, за да останете тук.':'Натиснете върху пода, стъпало или врата.',2350);
}
function reset(){
  if(!ready||loading)return;
  if(w.locked){notice('Изчакайте асансьорът да спре.');return}
  if(model){model=new ModelView();uiKey='';requestDraw();return}
  if(w.auto||w.busy)w.stop();
  const view=startView(currentScene());
  w.look(view.yaw,view.pitch);
  zoomGoal=view.zoom;
  requestDraw();
}
const desiredZoom=()=>model?model.distanceScale:zoomGoal;
function zoom(amount){
  if(!ready)return;
  if(model)model.distanceScale=clamp(amount,.68,2.25);
  else zoomGoal=clamp(amount,.78,2.4);
  hideHint();
  requestDraw();
}
// A mouse can preview the next step before clicking. A single local hit test
// is enough even if pointer events arrive faster than the display refreshes.
// Touch devices and a camera in motion do no work for this affordance.
const aim=$('aim');
let overX,overY,hoverFrame=0;
function hideAim(){
  if(hoverFrame)cancelAnimationFrame(hoverFrame);
  hoverFrame=0;
  if(!aim.hidden)aim.hidden=true;
  if(look.hasAttribute('data-pointable'))look.removeAttribute('data-pointable');
}
function hover(){
  hoverFrame=0;
  if(!ready||loading||dead||lite||model||w.busy||pointers.size||keyboard.size||panel.open)return hideAim();
  const ray=renderer.raycast(overX,overY,'all');
  const action=pick(w,ray);
  if(!action)return hideAim();
  const [kind,value]=action;
  if(kind==='point'&&!w.stairs&&!w.canStand(value))return hideAim();
  look.setAttribute('data-pointable','');
  if(viewer.classList.contains('clear'))return;
  let transform,label='';
  if(kind==='point'||kind==='steps'||kind==='landing'){
    // Project the paving plane into screen space, including perspective
    // towards the corners. Limit its diameter on far and very near floors.
    const {p:[x,y,z]}=ray.hits[0];
    const a=renderer.project(x+.012,y,z), b=renderer.project(x,y+.012,z);
    if(!a||!b)return hideAim();
    const dx=a[0]-overX,dy=a[1]-overY,ex=b[0]-overX,ey=b[1]-overY;
    const k=clamp(Math.hypot(dx,ex)*.78,.78,1.26)/Math.max(.0001,Math.hypot(dx,ex));
    const s=Math.max(.22,Math.abs((dx*ey-dy*ex)*k*k)/Math.max(.01,Math.hypot(dx,ex)*k));
    const skew=(dx*dy+ex*ey)*k/Math.max(.01,Math.hypot(dx,ex));
    transform='translate('+overX+'px,'+overY+'px) translate(-50%,-50%) matrix('+[Math.hypot(dx,ex)*k,skew,0,s,0,0].join(',')+')';
  }else{
    if(kind==='door')label=w.state.doors[value]>.5?'Затвори':'Отвори';
    else if(kind==='level')label=floorLabel(value);
    else if(kind==='summon'&&!w.liftHere)label='Извикай асансьора';
    if(!label){aim.hidden=true;return}
    const pad=label.length*3.65+14;
    transform='translate('+clamp(overX,pad,width-pad)+'px,'+(overY>57?overY-42:overY+27)+'px) translateX(-50%)';
  }
  if(aim.textContent!==label)aim.textContent=label;
  aim.style.transform=transform;
  aim.hidden=false;
}
look.addEventListener('pointerleave',hideAim);
// A tap sets a destination. Holding on unobstructed ground starts the
// same checked path, but releasing the pointer stops the walk immediately.
// Holding alone must not trigger a door or lift control. A stationary
// release there remains a deliberate tap, with the camera kept in place.
let pressTimer=0,heldPointer=null;
function endPress(){
  clearTimeout(pressTimer);pressTimer=0;
  // Releasing while a step is waiting for an opening door must also
  // cancel the pending step. Leave the actual hinge animation alone.
  if(heldPointer&&(w.action?.manual||w.queue[0]?.point)&&!w.locked){
    w.stop();uiKey='';requestDraw();
  }
  heldPointer=null;
}
function canHold(){
  return !w.locked&&!w.auto&&(!w.action||w.action.manual||w.queue[0]?.point);
}
function holdFloor(p){
  pressTimer=0;
  if(!ready||loading||dead||panel.open||document.hidden||model||lite||!canHold()||
     keyboard.size||pointers.size!==1||p.dragged||!pointers.has(p.id)||
     (p.level!==undefined&&p.level!==w.level))return;
  const command=p.captured===undefined?pick(w,renderer.raycast(p.sx,p.sy,'all')):p.captured;
  if(!command||!['point','steps','landing'].includes(command[0]))return;
  p.dragged=true;
  heldPointer=p;
  dispatch(...command);
}
function releaseInput(){
  endPress();
  hideAim();
  if(keyboard.size)uiKey='';
  pointers.clear();keyboard.clear();
  look.classList.remove('hold');
}
function clearFocus(){
  releaseInput();
  if(document.hidden)audio.pause();
  else{lastDraw=0;requestDraw()}
}
function ratio(a,b){return Math.hypot(a.x-b.x,a.y-b.y)}
// Pins live over the 3D view, often right under the thumb. Treat a
// swipe starting on a pin as a look gesture, and a pinch as a zoom.
// Only a deliberate tap invokes the action that was under the finger.
function beginPointer(e){
  if(e.button!==0||!ready||panel.open)return;
  hideAim();hideHint();
  if(w.auto)stopWalking();
  look.focus({preventScroll:true});
  look.setPointerCapture(e.pointerId);
  look.classList.add('hold');
  const p={id:e.pointerId,x:e.clientX,y:e.clientY,sx:e.clientX,sy:e.clientY,dragged:false};
  if(e.currentTarget!==look){
    const button=e.target.closest('.spot');
    const pin=currentPins.find(pin=>pin.button===button);
    if(!pin)return;
    p.spot=pin;
  }
  pointers.set(e.pointerId,p);
  if(pointers.size>1){
    endPress();
    for(const entry of pointers.values())entry.dragged=true;
  }else if(!p.spot&&!model&&!lite&&!loading){
    // Remember the surface that was actually pressed. An opening leaf can
    // reveal the floor before pointerup. That must never cause a step.
    if(w.animating||keyboard.size||w.state.zoom!==zoomGoal){
      p.captured=pick(w,renderer.raycast(p.sx,p.sy,'all'))||null;
      p.level=w.level;
    }
    if(canHold())pressTimer=setTimeout(()=>holdFloor(p),435);
  }
}
look.addEventListener('pointerdown',beginPointer);
$('spots').addEventListener('pointerdown',beginPointer);
look.addEventListener('pointermove',e=>{
  const p=pointers.get(e.pointerId);
  if(!ready)return;
  if(!p){
    if(e.pointerType==='mouse'&&!lite&&!model&&!w.busy){
      overX=e.clientX;overY=e.clientY;
      if(!hoverFrame)hoverFrame=requestAnimationFrame(hover);
    }
    return;
  }
  const x=e.clientX,y=e.clientY;
  if(pointers.size>=2){
    const other=Array.from(pointers.values()).find(o=>o!==p);
    const from=ratio(p,other),to=ratio({x,y},other);
    if(from>5&&to>5)zoom(desiredZoom()*to/from);
  }else{
    if(!p.dragged&&Math.hypot(x-p.sx,y-p.sy)<(e.pointerType==='mouse'?4:7))return;
    p.dragged=true;
    const rate=clamp(155/Math.min(width,height),.12,.32)/w.state.zoom;
    if(model)model.look((p.x-x)*rate*1.6,(p.y-y)*rate);
    else w.look(w.state.yaw-(x-p.x)*rate,w.state.pitch+(y-p.y)*rate);
    requestDraw();
  }
  p.x=x;p.y=y;
});
function up(e){
  const p=pointers.get(e.pointerId);
  if(!p)return;
  if(pressTimer||heldPointer===p)endPress();
  pointers.delete(e.pointerId);
  if(!pointers.size){look.classList.remove('hold');if(renderer?.scale<1)requestDraw()}
  if(e.type==='pointerup'&&!p.dragged&&Math.hypot(p.sx-e.clientX,p.sy-e.clientY)<8&&
     (p.level===undefined||w.level===p.level)){
    if(p.spot){
      if(currentPins.includes(p.spot)&&!p.spot.button.hidden)dispatch(...p.spot.action);
    }else pickPoint(p.sx,p.sy,p.captured);
  }
}
for(const type of ['pointerup','pointercancel','lostpointercapture'])look.addEventListener(type,up);
look.addEventListener('wheel',e=>{
  e.preventDefault();
  zoom(desiredZoom()*Math.exp(-clamp(e.deltaY*(e.deltaMode?17:1),-180,180)*.00155));
},{passive:false});
look.oncontextmenu=e=>e.preventDefault();

function close(plan=false){
  if(panel.open){panel.close();return}
  if(embedded){
    post('nd-tour-close',{unit:selectedUnit(),furnished:w.furnished,plan,scene:currentScene(),cut:model?.level,zone:selectedParcel()?.k});
  }else{
    const url=here();
    url.searchParams.set('u',String(selectedUnit()));
    if(w.furnished)url.searchParams.set('mode','furnished');
    if(selectedParcel())url.searchParams.set('zone',selectedParcel().k);
    url.hash='plan';
    location.assign(url.href);
  }
}
function shareUrl(){
  const url=here();
  const id=currentScene();
  const q=url.searchParams;
  q.set('tour','360');
  q.set('u',String(selectedUnit()));
  if(w.furnished)q.set('mode','furnished');
  if(model){
    q.set('orbit','1');
    if(model.level!==null)q.set('cut',model.level);
    if(selectedParcel())q.set('zone',selectedParcel().k);
    q.set('yaw',Math.round(model.yaw));q.set('pitch',Math.round(model.pitch));q.set('zoom',model.zoom.toFixed(2));
    return url.href;
  }
  if(lite)q.set('lite','1');
  q.set('scene',id);
  writePosition(q,w,lite);
  return url.href;
}
async function share(){
  const url=shareUrl();
  try{
    if(navigator.share&&mobile.matches){
      await navigator.share({title:'Имоти Надежда · 360° Шумен',url});
    }else{
      await navigator.clipboard.writeText(url);
      notice('Връзката към тази част от сградата е копирана.');
    }
  }catch(error){
    if(error.name!=='AbortError')menu.share(url);
  }
}
function fullLabel(){
  const active=!!document.fullscreenElement;
  const title=active?'Изход от цял екран':'На цял екран';
  const btn=$('screen');
  btn.title=title;btn.setAttribute('aria-label',title);
  btn.querySelector('use').setAttribute('href',active?'#i-fit':'#i-scale');
  resize();
}
$('screen').hidden=!document.fullscreenEnabled||!document.documentElement.requestFullscreen;
$('screen').onclick=async()=>{
  try{
    if(document.fullscreenElement)await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  }catch{notice('Целият екран е недостъпен в този браузър.')}
};
document.addEventListener('fullscreenchange',fullLabel);
$('info').onclick=()=>dispatch('info');
$('share').onclick=share;
$('close').onclick=()=>close();
$('bds').onclick=()=>setMode(false);
$('furn').onclick=()=>setMode(true);
$('in').onclick=()=>zoom(desiredZoom()*1.22);
$('out').onclick=()=>zoom(desiredZoom()/1.22);
$('reset').onclick=reset;
$('next').onclick=()=>main&&dispatch(...main.slice(1));
$('prev').onclick=()=>prev&&dispatch(...prev.slice(1));
$('browse').onclick=()=>dispatch('menu');
$('stairs').onclick=()=>dispatch('stairMenu');
$('retry').onclick=()=>openEngine(params.get('lite')==='1');
$('elsewhere').onclick=()=>close(true);
for(const button of padButtons)button.onclick=()=>dispatch('level',Number(button.dataset.floor));
panel.addEventListener('close',clearFocus);
window.addEventListener('blur',()=>{releaseInput();stopWalking()});
document.addEventListener('visibilitychange',()=>{if(document.hidden)stopWalking();clearFocus()});
window.addEventListener('resize',resize);
window.visualViewport?.addEventListener('resize',resize);
media.addEventListener?.('change',()=>{w.reduced=media.matches});
const movement=['KeyW','KeyS','KeyA','KeyD','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'];
window.addEventListener('keydown',e=>{
  if(e.ctrlKey||e.altKey||e.metaKey||e.defaultPrevented||panel.open)return;
  if(e.key==='Escape'){
    e.preventDefault();
    if(viewer.classList.contains('clear'))clearView(false);
    else if(model&&model.level!==null)selectCut(null);
    else if(w.busy&&!lite)dispatch('stop');
    else close();
    return;
  }
  if(!ready)return;
  if(e.code==='KeyH'&&!e.repeat&&!lite&&!model){
    e.preventDefault();$('clearView').click();return;
  }
  if(e.code==='KeyE'&&!e.repeat&&!lite&&!model){
    e.preventDefault();pickPoint(width/2,height/2);return;
  }
  if(e.code==='Space'&&(w.busy||e.target===look||e.target===document.body)){
    e.preventDefault();dispatch('stop');return;
  }
  if(movement.includes(e.code)){
    e.preventDefault();
    if(lite&&e.code.startsWith('Key'))return;
    if(!e.repeat){keyboard.add(e.code);hideHint();requestDraw()}
  }else if(['+','=','-','_'].includes(e.key)){
    e.preventDefault();
    zoom(desiredZoom()*(e.key==='-'||e.key==='_'?1/1.22:1.22));
  }else if(!e.repeat&&/^[0-3]$/.test(e.key)&&!floorPad.hidden){
    e.preventDefault();
    dispatch('level',Number(e.key));
  }
});
window.addEventListener('keyup',e=>{
  if(keyboard.delete(e.code)){
    // Rebuild the local door and room choices after unmarked keyboard steps.
    if(e.code.startsWith('Key'))uiKey='';
    requestDraw();
  }
});
function dispose(){
  if(dead)return;
  dead=true;ready=false;
  requestToken++;modeToken++;
  cancelAnimationFrame(frameRequest);
  clearTimeout(noticeTimer);
  renderer?.dispose();audio.close();
}
window.addEventListener('pagehide',e=>{
  if(!e.persisted)dispose();
  else releaseInput();
});
window.addEventListener('pageshow',clearFocus);
window.addEventListener('message',e=>{
  if(!embedded||e.origin!==location.origin||e.source!==parent)return;
  if(e.data?.type==='nd-tour-dispose')dispose();
});
$('reset').title='Изправи погледа';
$('reset').setAttribute('aria-label','Изправи погледа');
openEngine(params.get('lite')==='1');
