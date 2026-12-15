import Lots from './lot-plan';
import {groups,views,floorOf,groupOf,toUnit,roomStart} from './scenes';
import {floorLabel,hallAt} from './pick';
import {asset} from './assets.js';
const all=Object.values(views);
const floorNos=[0,1,2,3];
const $=id=>document.getElementById(id);
const pressed=bool=>' aria-pressed="'+!!bool+'"';
const levelButtons=(sel,action)=>'<div class="row">'+floorNos.map(n=>'<button data-cmd="'+action+'" data-val="'+n+'"'+pressed(n===sel)+'>'+floorLabel(n)+'</button>').join('')+'</div>';
const routeList=(w,via)=>'<div class="sub"><b>До кой етаж?</b></div>'+levelButtons(w.level,via);
const xy=Lots.position;
export class Panels{
  constructor({walker,dispatch,isStill,sound}){
    this.walker=walker;this.dispatch=dispatch;this.isStill=isStill;this.sound=sound;
    const panel=this.panel=$('panel');
    this.content=$('contents');
    $('hide').onclick=()=>panel.close();
    panel.onclick=e=>{
      if(e.target===panel){
        const {left,right,top,bottom}=panel.getBoundingClientRect();
        if(e.clientX<left||e.clientX>right||e.clientY<top||e.clientY>bottom)panel.close();
        return;
      }
      const button=e.target.closest('button[data-cmd],.lot[data-cmd]');
      if(!button)return;
      const {cmd,val,no}=button.dataset;
      if(cmd==='plan'){
        this.floor=Number(val);
        this.unit=toUnit(Math.max(1,this.floor),groupOf(this.unit));
        this.list();
        this.content.querySelector('[data-cmd="plan"][data-val="'+val+'"]').focus({preventScroll:true});
      }else if(cmd==='apt'){
        this.unit=Number(val);
        this.list();
        this.content.querySelector('[data-cmd="apt"][data-val="'+val+'"]').focus({preventScroll:true});
      }else if(cmd==='sound'){
        this.dispatch('sound');
        button.setAttribute('aria-pressed',String(this.sound()));
        button.textContent=this.sound()?'Изключи звука':'Включи звука на стъпките, вратите и асансьора';
      }else{
        this.panel.close();
        if(cmd==='scene')this.dispatch(cmd,val,Number(no)||this.unit);
        else if(cmd==='level')this.dispatch(cmd,Number(val));
        else this.dispatch(cmd);
      }
    };
  }
  show(heading,html){
    $('heading').textContent=heading;
    this.content.innerHTML=html;
    if(!this.panel.open)this.panel.showModal();
    this.panel.scrollTop=0;
  }
  share(url){
    this.show('Сподели изгледа','<p>Копирайте връзката към тази част от сградата.</p><input type="text" aria-label="Връзка към изгледа" readonly>');
    const input=this.content.querySelector('input');
    input.value=url;input.select();input.focus();
  }
  info(model=false){
    const lite=this.isStill();
    this.show('Как да разгледате сградата',
      (lite?'<p>Използвате панорамния режим. Плъзнете за оглед и следвайте маркерите между гледните точки. В „План и стаи“ изберете етаж, жилище или стая.</p>':
      '<ul><li>Натиснете свободно място на пода. Стигате дотам и спирате. Ново натискане променя целта. При задържане спирате веднага щом отпуснете. Плъзнете за оглед.</li>'+
      '<li>Натиснете вратата или дръжката, за да отворите. Натиснете пода отвъд прага, за да минете. Натиснете отворената врата, за да я затворите.</li>'+
      '<li>С бутона с око или H скривате управлението. Натиснете бутона горе вдясно, за да го върнете. E задейства обекта в центъра на погледа.</li>'+
      '<li>Изберете стъпало или повикайте асансьора. В кабината натиснете бутон на панела. „П“ е партерът.</li>'+
      '<li>Номерата на фасадата отварят плана за съответния етаж. От плана можете да изберете нова начална точка.</li>'+
      '<li>С W, A, S, D вървите. С интервал спирате, а със стрелките се оглеждате.</li></ul>'+
      '<button class="big" data-cmd="sound"'+pressed(this.sound())+'>'+(this.sound()?'Изключи звука':'Включи звука на стъпките, вратите и асансьора')+'</button>')+
      (lite?'':'<button class="big" data-cmd="model">'+(model?'Върни се в разходката':'3D модел и разрез по етажи')+'</button>')+
      (lite||model||this.walker.locked?'':'<button class="big" data-cmd="tour">Пусни автоматична обиколка до ап. '+this.walker.unit+'</button>')+
      '<button class="big" data-cmd="engine">'+(lite?'Опитай свободно ходене в 3D':'Панорами с висока резолюция')+'</button>'+
      '<h3>Шумен · кв. Тракия</h3><p>Ул. „Дедеагач“, срещу „Булмаг“ и кафе „Хавана“.</p>'+
      '<p class="note">Архитектурна визуализация по проектните чертежи. Околността, гледките, цветовете, материалите и обзавеждането са илюстративни. По БДС показваме жилището с мазилка и замазка. Обзаведеният вариант използва същите стени и отвори.</p>'+
      (lite?'<p class="note">За всеки тип жилище панорамите показват примерен апартамент на втория етаж. Използвайте свободното ходене за гледката от избрания етаж.</p>':'')+
      '<p class="note">Картографски данни © <a target="_blank" rel="noopener" href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a> · <a target="_blank" rel="noopener" href="https://opendatacommons.org/licenses/odbl/1-0/">ODbL</a>. Материали и модели от <a target="_blank" rel="noopener" href="https://polyhaven.com/">Poly Haven</a>, CC0. <a target="_blank" rel="noopener" href="credits.txt">Източници и лицензи</a></p>');
  }
  stairs(){
    const w=this.walker;
    this.show('Стълбище','<p>Натиснете стъпалото, до което искате да стигнете. За следващото стъпало натиснете отново. На завоя плъзнете за оглед.</p>'+
      '<div class="sub"><b>План по етажи</b></div>'+levelButtons(w.level,'level'));
  }
  levels(){
    this.show('Асансьор',routeList(this.walker,'level'));
  }
  browse(selected,level){
    const w=this.walker;
    this.orbit=!!selected;
    this.unit=w.inApt?w.unit:toUnit(w.level||floorOf(w.unit),groupOf(w.unit));
    this.floor=w.inHall||w.isInLift?w.level:floorOf(this.unit);
    if(selected){this.unit=selected;this.floor=level??floorOf(selected)}
    else if(level!=null){this.floor=level;if(level)this.unit=toUnit(level,groupOf(this.unit))}
    this.list();
  }
  list(){
    const w=this.walker;
    const {unit,floor}=this;
    const group=groupOf(unit);
    const current=id=>id===w.location&&(!views[id].group||unit===w.unit)?' aria-current="true"':'';
    const action=s=>' data-cmd="scene" data-no="'+unit+'" data-val="'+s.id+'"'+current(s.id);
    let html=levelButtons(floor,'plan');
    const still=this.isStill();
    const hint=still?'':'<p class="note start-hint">Изберете откъде да започнете разходката.</p>';
    const items=floor ? all.filter(s=>s.group===group) : all.filter(s=>!s.group&&!/^f\d|^stair_l/.test(s.id));
    if(floor){
      html+='<div class="row">'+[1,2].map(g=>{
        const n=toUnit(floor,g);
        return '<button data-cmd="apt" data-val="'+n+'"'+pressed(n===unit)+'>Ап. '+n+' · '+groups[g].title+'</button>';
      }).join('')+'</div>';
      html+=hint+'<div class="plan"><img width="1526" height="1496" style="height:auto" src="'+asset('plan-'+(w.furnished?'furnished':'bds')+'.webp')+'" alt="План на жилищния етаж">';
      html+=Lots.overlay(unit,{viewer:true});
      const type=group===1?'A':'B';
      const anchors=Lots.spots[type];
      const main=anchors.map((_,i)=>views[roomStart(unit,i)]);
      const extra=items.filter(s=>!main.includes(s));
      // Do not display a simulated position in the cut model or on a floor
      // other than the one the visitor is currently walking on.
      const here=!this.orbit&&floor===w.level&&!w.outdoors&&(!w.inApt||w.unit===unit);
      const heading=(w.state.yaw%360).toFixed(2);
      let under=false;
      main.forEach((s,i)=>{
        const [x,y]=anchors[i];
        const near=here&&Math.hypot(w.state.x-x,w.state.y-y)<.92;
        if(near)under=true;
        const compass=near?' class="here"':'';
        const anchor=near?xy(w.state.x,w.state.y):xy(x,y);
        html+='<button '+action(s)+compass+' style="'+anchor+';--bearing:'+heading+'deg" aria-label="'+
          (i+1)+'. '+s.title+'" title="'+s.title+'">'+(i+1)+'</button>';
      });
      if(here&&!under)html+='<i class="here" style="'+xy(w.state.x,w.state.y)+';--bearing:'+heading+'deg" aria-hidden="true"></i>';
      html+='</div>';
      if(here)html+='<div class="where"><span aria-hidden="true"></span>Тук сте · '+
        (w.stairs?'Стълбище':w.isInLift?'Асансьор':w.inHall?'Площадка':views[w.location]?.title||floorLabel(floor))+'</div>';
      html+='<div class="sub"><b>Апартамент '+unit+' · '+groups[group].caption+'</b><span>'+floorLabel(floor)+'</span></div>';
      const list=parts=>'<div class="list">'+parts.map(s=>'<button'+action(s)+'><span>'+(s.room+1)+'</span>'+s.title+'</button>').join('')+'</div>';
      html+=list(main);
      if(extra.length)html+='<details class="other"'+(extra.some(s=>current(s.id))?' open':'')+
          '><summary>Още гледни точки</summary>'+list(extra)+'</details>';
    }else{
      html+=hint+'<div class="sub"><b>Около сградата и входа</b></div>';
      html+='<div class="list">'+items.map((s,i)=>'<button'+action(s)+'><span>'+(i+1)+'</span>'+s.title+'</button>').join('')+'</div>';
    }
    html+='<div class="row"><button class="big primary" data-cmd="scene" data-val="'+hallAt(floor)+'">'+
      (still?'Виж ':'Започни от ')+(floor?'площадката на етаж '+floor:'фоайето')+'</button></div>';
    if(floor)html+='<button data-cmd="scene" data-val="ext_street" class="big">'+(still?'Обратно към фасадата':'Започни от фасадата')+'</button>';
    this.show('План и стаи',html);
  }
}
