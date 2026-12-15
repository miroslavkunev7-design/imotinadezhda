import {views,hallFloor,toUnit,groupOf,floorOf,linksFor,linkTitle} from './scenes';
import {projectStairs,stepPosition,planeZ,heightLevel,distance,inBox,along,side} from './paths';
import model from './building.json';

const lift=model.elevator;
const validFloor = n=>Number.isInteger(n)&&n>=0&&n<=3;
const tops = model.levels;
export const floorLabel = n=>n?'Етаж '+n:'Партер';
export const hallAt = n=>n?'f'+n+'_hall':'lobby_entry';
export const unitAt = (w,level=w.level)=>toUnit(level,groupOf(w.unit));
export const targetApt = n=>n%2?'a3_entry':'a4_entry';
export const exterior = id=>id.startsWith('ext_');
export const terrace = id=>/_balcony$|_loggia$/.test(id);

export function floorButton(hit,state) {
  const button=lift.buttons.indexOf(hit.node);
  if(button!==-1)return button;
  // Accept taps on a number or the rim as well as on its moving face.
  const [x,y,z]=hit.p;
  if(Math.abs(x-10.643)>.04)return -1;
  // Divide the steel panel into four separate touch targets. A finger
  // on the corner of a cell must never trigger the adjacent floor.
  for(let n=0;n<4;n++){
    const dy=(n%2?8.749:8.881)-y;
    const dz=(n>=2?1.137:1.005)+state.lift.height-z;
    if(Math.abs(dy)<.065&&Math.abs(dz)<.065)return n;
  }
  return -1;
}

// Ray hits already respect occlusion by walls. Never walk onto a table through
// a window. A tap on glass opens only the actual moving balcony or lobby leaf.
export function pick(w,ray) {
  const hit=ray.hits[0];
  if(!hit)return null;
  const {p,norm,node}=hit;
  const [x,y,z]=p;
  const point=[x,y];
  if(w.locked)return null;
  if(w.isInLift||w.onLiftSill){
    const floor=floorButton(hit,w.state);
    if(floor!==-1)return ['level',floor];
    if(lift.cabin.some(s=>s.node===node)||lift.landings[w.level].some(s=>s.node===node))return ['summon'];
  }
  const door=node&&w.doorList.find(d=>(d.node===node||d.handle?.node===node)&&
    (hit.part!=='interior'||hit.level===w.level));
  if(door){
    return ['door',door.code];
  }
  if(w.inHall&&!w.stairs&&
       (node===lift.calls[w.level]||lift.landings[w.level].some(s=>s.node===node)||
        (Math.abs(x-10.911)<.13&&Math.abs(y-7.972)<.11&&Math.abs(z-tops[w.level]-1.079)<.16))){
    return ['summon'];
  }
  if(w.outdoors&&hit.part==='shell'&&z>=3.33&&z<12.5&&x>=-.6&&x<14.8&&y>=-2.27&&y<12.3){
    return ['level',z<6.26?1:z<9.16?2:3];
  }
  if(w.outdoors&&!w.state.doors.entry&&inBox(point,[13.96,14.22,6.43,7.88])&&z<2.8&&z>.38)return ['door','entry'];
  // Approaching from below, the 45° chamfer under a tread's front lip
  // can be the first surface hit. Treat that small bevel like its riser,
  // while still ignoring the sloped soffit and the underside of a flight.
  const treadEdge=Math.abs(norm[2]+Math.SQRT1_2)<.005;
  if((w.stairs||w.inHall)&&hit.part==='core'&&inBox(point,[11.32,13.89,7.85,11.50])&&
      (norm[2]>-.25||treadEdge)){
    const d=projectStairs(point);
    let floor=w.stairs?.floor;
    if(floor===undefined){
      let best=Infinity;
      for(const f of [w.level-1,w.level]){
        if(f<0||f>2)continue;
        const dz=Math.abs(stepPosition(f,d).z-z);
        if(dz<best){best=dz;floor=f}
      }
    }
    if(floor!==undefined&&Math.abs(z-stepPosition(floor,d).z)<.36)return ['steps',floor,d];
  }
  if(hit.glass||norm[2]<.58||hit.distance>35)return null;
  const level=w.stairs?heightLevel(z):w.level;
  if(!validFloor(level)||Math.abs(z-planeZ(level,point))>.235)return null;
  if(w.stairs&&level!==w.endLevel())return ['landing',level,point];
  if(w.outdoors&&!w.field.nearest(point,.4))return null;
  return ['point',point];
}

export function mainAction(w){
  if(w.locked)return ['Асансьор','locked'];
  if(w.busy){
    if(w.action||w.queue.length)return ['Спри','stop'];
    return [Object.values(w.tweens)[0]?.end?'Отваряне':'Затваряне','locked'];
  }
  if(w.clearanceTarget)return ['Отстъпи','point',w.clearanceTarget];
  const door=w.openThreshold;
  if(door){
    const entering=side(w.p,door)>0;
    const label=door.kind==='entry'?(entering?'Влез в сградата':'Излез навън'):
      door.kind==='unit'?(entering?'Влез в ап. '+door.role:'На площадката'):'През прага';
    return [label,'through',door.code];
  }
  if(w.onLiftSill)return ['Влез докрай','call',true];
  if(w.isInLift)return ['Излез','exit'];
  if(w.stairs)return ['Нагоре','climb',true];
  if(w.outdoors)return w.location==='ext_entry'?(w.state.doors.entry?['Влез в сградата','through','entry']:['Отвори входа','door','entry']):['Към входа','scene','ext_entry'];
  if(w.inHall){
    if(w.level){
      const n=unitAt(w);
      return w.state.doors['u'+n]?['Влез в ап. '+n,'through','u'+n]:['Отвори ап. '+n,'door','u'+n];
    }
    return w.liftHere?['Влез в асансьора','call',true]:['Извикай асансьора','summon'];
  }
  if(terrace(w.location))return ['Вътре','scene',w.unit%2?(w.location==='a3_loggia'?'a3_bed4':'a3_living'):'a4_living'];
  if(['a3_living','a3_dining','a3_kitchen','a4_living','a4_kitchen','a4_bed1'].includes(w.location))
    return ['Към балкона','scene',w.unit%2?'a3_balcony':'a4_balcony'];
  if(w.location==='a3_bed4')return ['Към лоджията','scene','a3_loggia'];
  return ['Към дневната','scene',w.unit%2?'a3_living':'a4_living'];
}
export function backAction(w) {
  if(w.locked||w.busy||w.isInLift||w.location==='ext_street')return null;
  if(w.onLiftSill)return ['На площадката','point',[w.state.x,7.22]];
  if(w.stairs)return ['Надолу','climb',false];
  if(w.inApt)return ['Към площадката','scene',hallAt(w.level)];
  if(w.inHall)return w.level?['Към асансьора','call',w.liftHere]:w.state.doors.entry?['Излез навън','through','entry']:['Отвори входа','door','entry'];
  return ['Към фасадата','scene','ext_street'];
}

function pin(label,at,action,style='dot',icon='walk'){
  return {label,at,action,style,icon};
}
export function pinsFor(w){
  if(w.locked||w.busy||w.isInLift||w.onLiftSill)return [];
  const pins=[];
  const base=tops[w.level];
  const id=w.location;
  if(w.outdoors){
    if(id==='ext_street'||id==='ext_front'){
      const x=id==='ext_street'?4.44:5.7;
      for(let f=3;f>0;f--)pins.push(pin('Етаж '+f,[x,-1.69,tops[f]+1.2],['level',f],'floor'));
      pins.push(pin('Към входа',[14.93,-1.68,1.31],['scene','ext_entry'],'dot','walk'));
    }else if(['ext_side','ext_yard','ext_entry'].includes(id)){
      const near=distance(w.p,model.entry.center)<4.4;
      if(!w.state.doors.entry)pins.push(pin(near?'Вход':'Към входа',[near?14.12:15.81,6.94,near?1.54:.52],near?['door','entry']:['scene','ext_entry'],'dot',near?'door':'walk'));
    }
    return pins;
  }
  if(w.stairs)return pins;
  if(w.inHall){
    const f=w.level;
    const ifLift=w.liftHere;
    pins.push(pin(ifLift?'Влез в асансьора':'Извикай асансьора',ifLift?[10.13,8.13,base+1.23]:[10.911,7.974,base+1.079],ifLift?['call',true]:['summon'],'dot','lift'));
    if(f===0&&!w.state.doors.entry)pins.push(pin('Изход',[14.02,6.89,base+1.24],['door','entry'],'dot','door'));
    if(f>0)for(const n of [2*f-1,2*f]){
      if(w.state.doors['u'+n])continue;
      const d=model.units[n];
      pins.push(pin('Ап. '+n,[...d.center,base+1.34],['door','u'+n],'text','door'));
    }
    if(f<3)pins.push(pin('Към етаж '+(f+1),[11.97,8.67,base+.72],['climb',true],'dot','up'));
    if(f>0)pins.push(pin(f===1?'Към партера':'Към етаж '+(f-1),[13.23,8.28,base+.13],['climb',false],'dot','down'));
    return pins;
  }
  const a=groupOf(w.unit);
  const links=views[id]&&linksFor(views[id],w.unit);
  if(!links)return pins;
  for(const link of links){
    const next=views[link.to];
    if(!next||next.group&&next.group!==a)continue;
    const p=link.via||next.position;
    if(distance(w.p,p)<.48)continue;
    const d=w.doorList.find(k=>distance(p,k.center)<.08);
    // Don't place navigation through opaque partitions or around a corner.
    const dest=d?along(d,Math.sign(side(w.p,d))*.33):p;
    const last=w.field.nearest(dest,.48);
    if(!last||!w.field.clear(w.p,last))continue;
    const label=linkTitle(views[id],link,w.unit);
    if(d&&w.state.doors[d.code])continue;
    const action=d?['door',d.code]:['point',p];
    const height=d?1.18:.21;
    pins.push(pin(label,[p[0],p[1],base+height],action,terrace(link.to)?'text':'dot',d?'door':'walk'));
  }
  return pins;
}
