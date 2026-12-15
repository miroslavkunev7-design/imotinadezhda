import Lots from './lot-plan';
import { nodes, doors } from './coordinates.json';

// Метричната система и направленията са тези на камерите в Blender.
// Един тип интериор се използва на трите етажа. Номерата на вратите са различни.
export const views = Object.create(null);
export const groups = [
  { title: 'Сграда', caption: 'Вход и общи части', start: 'ext_street' },
  { title: 'Тип А', caption: '72,51 м²', start: 'a3_living' },
  { title: 'Тип Б', caption: '64,05 м²', start: 'a4_living' },
];

function view(id,title,yaw,pitch,room) {
  const group = id.startsWith('a3_') ? 1 : id.startsWith('a4_') ? 2 : 0;
  views[id]={id,title,yaw,pitch,room,group,position:nodes[id],links:[]};
}
view('ext_street','Пред сградата',55,15);
view('ext_front','Фасада',0,14);
view('ext_yard','Двор',-103,-2);
view('ext_rear','Задна фасада',131,12);
view('ext_shop','Магазин',92,0);
view('ext_cafe','Ул. „Дедеагач“',-115,0);
view('ext_side','Алея към входа',-14,4);
view('ext_entry','Вход на сградата',-92,-2);
view('lobby_entry','Входно фоайе',-38,-6);
view('lobby_mid','Асансьор',-24,-6);
view('stair_g','Стълбище',10,3);
view('stair_l1','Към първия етаж',153,4);
view('f1_hall','Първи етаж',-110,-7);
view('stair_l2','Към втория етаж',153,4);
view('f2_hall','Втори етаж',-110,-7);
view('stair_l3','Към третия етаж',153,4);
view('f3_hall','Трети етаж',-110,-7);
view('a3_entry','Входно антре',-84,-8,0);
view('a3_corridor','Коридор',78,-8,0);
view('a3_kitchen','Кухня',-109,-15,6);
view('a3_dining','Трапезария',156,-14,6);
view('a3_living','Дневна',-16,-11,6);
view('a3_balcony','Балкон',-122,-10,7);
view('a3_bed5','Родителска спалня',-45,-12,4);
view('a3_bed5b','Към прозореца',-101,-17,4);
view('a3_bed4','Детска стая',-55,-16,3);
view('a3_bed4b','До лоджията',68,-13,3);
view('a3_loggia','Лоджия',37,-12,2);
view('a3_bath','Баня',13,-24,5);
view('a3_util','Помощно помещение',0,-21,1);
view('a4_entry','Входно антре',266,-7,0);
view('a4_hall','Коридор',81,-10,0);
view('a4_kitchen','Кухня и трапезария',178,-13,2);
view('a4_living','Дневна',-143,-13,2);
view('a4_bed1','Родителска спалня',150,-14,4);
view('a4_balcony','Балкон',116,-14,3);
view('a4_bed2','Детска стая',129,-15,5);
view('a4_bath','Баня',169,-25,6);
view('a4_utility','Помощно помещение',269,-23,1);

export const groupOf = unit => unit%2 ? 1 : 2;
export const floorOf = unit => Math.ceil(unit/2);
export const hallOf = unit => 'f'+floorOf(unit)+'_hall';
export const toUnit = (floor,group) => 2*(floor-1)+group;
export const hallFloor = id => Number(/^f([123])_hall$/.exec(id)?.[1]) || 0;
export const readUnit = input => /^[1-6]$/.test(String(input)) ? Number(input) : 3;
// The indoor stills illustrate the recurring apartment type. At the
// railings each floor has a distinct view rendered from its actual height.
export function panoramaId(id,unit){
  const group=views[id]?.group;
  if(!group||!/(?:_balcony|_loggia)$/.test(id))return id;
  return 'a'+toUnit(floorOf(readUnit(unit)),group)+id.slice(2);
}
export const readScene = input => Object.prototype.hasOwnProperty.call(views,input) ? input : 'ext_street';
export function roomStart(unit,room) {
  const type=groupOf(unit)===1?'A':'B';
  return (type==='A'?'a3_':'a4_')+(Lots.roomViews[type][room]||'entry');
}
export function azimuth(origin,point) {
  return Math.atan2(point[0]-origin[0],point[1]-origin[1])*180/Math.PI;
}
function link(from,to,point,angle=-12,pitchBack=-12,reversePoint) {
  const via=typeof point==='string'?doors[point]:point;
  const target=reversePoint||via;
  views[from].links.push({to,yaw:azimuth(nodes[from],via||nodes[to]),pitch:angle,via});
  views[to].links.push({to:from,yaw:azimuth(nodes[to],target||nodes[from]),pitch:pitchBack,via:target});
}
link('ext_street','ext_front',null,-7,-9);
link('ext_front','ext_side',null,-7,-9);
link('ext_entry','ext_yard',null,-7,-10);
link('ext_yard','ext_rear',null,-7,-10);
link('ext_rear','ext_shop',null,-7,-10);
link('ext_shop','ext_cafe',null,-7,-10);
link('ext_cafe','ext_street',null,-7,-10);
link('ext_side','ext_entry',null,-9,-11);
link('ext_entry','lobby_entry','entrance',-10,-11);
link('lobby_entry','lobby_mid',null,-14,-14);
link('lobby_entry','stair_g',[11.95,8.05],-13,-15,[13.7,7.19]);
link('lobby_mid','stair_g',[11.95,8.05],-10,-13);
link('stair_g','stair_l1',[11.95,10.35],9,-27,[11.95,8.1]);
for (let floor=1;floor<=3;floor++) {
  const hall='f'+floor+'_hall', landing='stair_l'+floor;
  link(landing,hall,[13.23,9.95],8,-25,[13.23,9.95]);
  if(floor<3)link(hall,'stair_l'+(floor+1),[11.95,8.55],4,-25,[11.95,8.55]);
  link(hall,'a3_entry','a3_entry',-12,-11);
  link(hall,'a4_entry','a4_entry',-13,-12);
}
link('a3_entry','a3_corridor',null,-10,-10);
link('a3_entry','a3_util','a3_util',-9,-14);
link('a3_entry','a3_bed4','a3_bed4',-13,-10);
link('a3_corridor','a3_bed5','a3_bed5',-11,-9);
link('a3_corridor','a3_bath','a3_bath',-12,-10);
link('a3_corridor','a3_kitchen','a3_kitchen',-12,-13);
link('a3_corridor','a3_bed4','a3_bed4',-10,-10);
link('a3_bed4','a3_bed4b',null,-14,-15);
link('a3_bed4b','a3_loggia','a3_loggia',-10,-14);
link('a3_bed5','a3_bed5b',null,-14,-14);
link('a3_kitchen','a3_dining',null,-18,-10);
link('a3_dining','a3_living',null,-15,-10);
link('a3_living','a3_balcony','a3_balcony',-16,-12);
link('a4_entry','a4_hall',null,-13,-14);
link('a4_entry','a4_bath','a4_bath',-13,-10);
link('a4_entry','a4_bed2','a4_bed2',-12,-10);
link('a4_hall','a4_bed1','a4_bed1',-12,-14);
link('a4_hall','a4_kitchen','a4_living',-17,-14);
link('a4_hall','a4_utility','a4_utility',-5,-10);
link('a4_kitchen','a4_living',null,-11,-10);
link('a4_bed1','a4_balcony','a4_balcony',-13,-12);
link('a4_living','a4_balcony','a4_living_balcony',-12,-12);

export function linksFor(scene,unit) {
  const links=scene.links.filter(l=>!scene.group || !hallFloor(l.to) || hallOf(unit)===l.to);
  if(scene.id==='lobby_mid'||hallFloor(scene.id)){
    links.push({to:'lift',yaw:azimuth(scene.position,doors.elevator),pitch:-7,via:doors.elevator});
  }
  return links;
}

export function linkTitle(scene,link,unit) {
  if(link.to==='lift')return 'Избери етаж';
  const next=views[link.to];
  if(!scene.group && next.group) return 'Ап. '+toUnit(hallFloor(scene.id),next.group)+' · '+groups[next.group].title;
  if(scene.group && !next.group) return 'Етаж '+floorOf(unit);
  if(link.to.startsWith('stair_l')) {
    const floor=Number(link.to.at(-1));
    return hallFloor(scene.id)===floor ? (floor===1?'Към партера':'Към етаж '+(floor-1)) : 'Към етаж '+floor;
  }
  return next.title;
}

// Основен маршрут през свързани пространства, с връщане през същата врата.
const common=['ext_street','ext_front','ext_side','ext_entry','lobby_entry','lobby_mid','stair_g','stair_l1','f1_hall','stair_l2','f2_hall'];
const walkA=['a3_entry','a3_corridor','a3_kitchen','a3_dining','a3_living','a3_balcony','a3_living','a3_dining','a3_kitchen','a3_corridor',
  'a3_bed5','a3_bed5b','a3_bed5','a3_corridor','a3_bath','a3_corridor','a3_bed4','a3_bed4b','a3_loggia','a3_bed4b','a3_bed4','a3_entry','a3_util','a3_entry'];
const walkB=['a4_entry','a4_hall','a4_kitchen','a4_living','a4_kitchen','a4_hall','a4_utility','a4_hall','a4_bed1','a4_balcony','a4_bed1','a4_hall','a4_entry','a4_bed2','a4_entry','a4_bath','a4_entry'];
export function itinerary(unit) {
  const floor=hallOf(unit);
  const approach=[...common,'stair_l3','f3_hall'];
  const approachEnd=approach.indexOf(floor);
  const rest=approach.slice(approachEnd+1);
  return [...approach.slice(0,approachEnd+1),...walkA,floor,...walkB,floor,...rest];
}
export function nextStep(id,unit,index) {
  const route=itinerary(unit);
  let i=route[index]===id?index:route.indexOf(id);
  if(i>=route.length-1) return null;
  const to=route[i+1];
  return {to,index:i+1};
}
