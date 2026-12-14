/* Universal interactive cards. Shared by React, Ted and the offline export. */
(function(host){
'use strict';
const kinds='card section group category dropdown task amount calculator table chart calendar timeline month year counter deadline document photo video link note rule select button'.split(' ');
const statuses=['Очаква се','Получен','За проверка','Непълен','Проверен','Необходима е актуализация','Одобрен от съответната институция'];
const fail=m=>{throw new Error(m)};
const ok=(v,m='Невалидни данни')=>v||fail(m);
const plain=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const str=(v,n=240)=>{ok(typeof v==='string'&&v.trim().length<=n,'Проверете текста');return v.trim()};
const uid=()=>crypto.randomUUID();
const num=v=>{ok((typeof v==='number'||typeof v==='string'&&/^-?\d{1,12}([,.]\d{1,6})?$/.test(v.trim()))&&Number.isFinite(Number(String(v).replace(',','.')))&&Math.abs(Number(String(v).replace(',','.')))<1e12,'Невалидна сума');return Number(String(v).replace(',','.'))};
const validDate=v=>typeof v==='string'&&/^\d{4}-\d\d-\d\d$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const day=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Sofia'}).format(new Date());
const period=(start,i,year=false)=>{ok(year?/^\d{4}$/.test(start):/^\d{4}-(0[1-9]|1[0-2])$/.test(start),'Невалиден период');return year?String(Number(start)+i):new Date(Date.UTC(+start.slice(0,4),+start.slice(5)-1+i,1)).toISOString().slice(0,7)};
const bg=p=>p.length===4?p:new Date(p+'-01T12:00Z').toLocaleDateString('bg-BG',{month:'long',year:'numeric',timeZone:'UTC'});
const walk=ns=>(ns||[]).flatMap(n=>[n,...walk(n.children)]);
function progress(n){
 const eligible=walk(Array.isArray(n)?n:[n]).filter(x=>x.type==='task'&&x.counted!==false&&!x.children?.length);
 const total=eligible.length, done=eligible.filter(x=>x.done).length;
 return {total,done,left:total-done,percent:total?Math.round(done*100/total):0};
}
function finance(values,op='sum'){
 ok(Array.isArray(values)&&values.length>0&&values.length<=1000);
 const v=values.map(num), c=v.map(n=>Math.round(n*100)),sum=c.reduce((a,b)=>a+b,0);
 ok(Number.isSafeInteger(sum),'Сумата е извън допустимия диапазон');
 if(op==='sum')return sum/100;
 if(op==='difference')return (c[0]*2-sum)/100;
 if(op==='percent')return Math.round(c[0]*num(v[1])/100)/100;
 if(op==='product')return num(Math.round(v.reduce((a,b)=>a*b,1)*100)/100);
 if(op==='average')return Math.round(sum/v.length)/100;
 fail('Неизвестна операция');
}
const keys='type label value done counted period due time remind status docKind sides unit op options columns rows url children state sourceId'.split(' ');
function props(v){
 ok(plain(v));const r={};
 for(const [k,x] of Object.entries(v)){
  ok(keys.includes(k),'Непознато поле '+k);
  if(k==='children') continue;
  if(['done','counted','remind'].includes(k)){ok(typeof x==='boolean');r[k]=x}
  else if(['columns','options','rows'].includes(k)){
   ok(Array.isArray(x)&&x.length<=(k==='rows'?300:40));r[k]=x.map(val=>{
    if(k!=='rows')return str(val,150);
    ok(Array.isArray(val)&&val.length<=40);return val.map(y=>str(String(y),512))
   })
  }else if(k==='value'&&typeof x==='number')r[k]=num(x);
  else {r[k]=str(x,k==='value'?6000:k==='url'?2048:300)}
 }
 if('type'in r)ok(kinds.includes(r.type),'Неподдържан компонент');
 if('label'in r)ok(r.label,'Въведете заглавие');
 if(r.url)ok(/^https?:\/\/[^\s]+$/i.test(r.url),'Само http и https адреси');
 if(r.period)ok(/^\d{4}(-(0[1-9]|1[0-2]))?$/.test(r.period));
 if(r.due)ok(validDate(r.due),'Невалидна дата');
 if(r.time)ok(/^([01]\d|2[0-3]):[0-5]\d$/.test(r.time));
 if(r.status)ok(statuses.includes(r.status));
 if(r.state)ok(['waiting','working','upcoming','done'].includes(r.state));
 if(r.sides)ok(['both','front','back'].includes(r.sides));
 if(r.op)ok(['sum','difference','product','average','percent'].includes(r.op));
 return r;
}
function make(raw,depth=0){
 ok(depth<=10&&plain(raw)&&Array.isArray(raw.children??[])&&(!raw.children||raw.children.length<=400),'Прекалено много вложени графи');
 const n={id:uid(),...props(raw),children:(raw.children||[]).map(c=>make(c,depth+1))};ok(n.type&&n.label);
 if(['amount','counter'].includes(n.type))n.value=num(n.value||0);
 if(n.type==='task'){ok(!n.children.length,'Задачата трябва да е последен елемент');n.done=!!n.done}
 return n
}
function locate(ns,id,parent=null){
 for(const n of ns){if(n.id===id)return {n,list:ns,parent};const v=locate(n.children||[],id,n);if(v)return v}
}
function check(ns){
 const ids=new Set();
 function visit(n,d){
   ok(d<=10&&ids.size<1200&&!ids.has(n.id)&&n.label&&kinds.includes(n.type),'Невалидна структура на картата');
   ids.add(n.id);if(!d)ok(n.type==='card');if(n.type==='task')ok(!n.children.length);
   if(n.type==='amount'||n.type==='counter')num(n.value);
   if(n.remind)ok(validDate(n.due));n.children.forEach(c=>visit(c,d+1))
 }
 ns.forEach(n=>visit(n,0));return true
}
function checklist(start,count,year=false,kind=''){
 ok(Number.isInteger(count)&&count>0&&count<=240,'Допустими са от 1 до 240 периода');
 return Array.from({length:count},(_,i)=>{const p=period(start,i,year);return make({type:'task',label:bg(p),period:p,docKind:kind})})
}
function cloneTemplate(n){
 const data=Object.fromEntries(keys.filter(k=>k in n&&!['children','done','due','remind','status','state','sourceId'].includes(k)).map(k=>[k,n[k]]));
 if(n.type==='amount'||n.type==='counter')data.value=0;
 else if(data.value!==undefined)data.value='';
 if(data.rows)data.rows=[];
 delete data.url;
 data.children=n.children.map(cloneTemplate);return data
}
function changes(state,op,a){
 const cards=state.cards,pick=id=>locate(cards,id)||fail('Изберете съществуваща карта или графа'),target=()=>pick(a.id).n;
 let n,from,to;
 switch(op){
 case 'create_interactive_card':n=make({...a.node,type:'card'});cards.push(n);break;
 case 'add_card_section':case 'add_subsection':case 'add_card_component':
  n=make(op==='add_card_component'?a.node:{...a.node,type:'section'});ok(n.type!=='card'||a.node.type==='card');pick(a.parent).n.children.push(n);break;
 case 'add_card_note':n=make({type:'note',label:a.label||'Бележка',value:a.text});pick(a.parent).n.children.push(n);break;
 case 'update_card_component':
  n=target();ok(plain(a.patch)&&!('type'in a.patch||'children'in a.patch||'done'in a.patch));Object.assign(n,props(a.patch));if(n.type==='amount'||n.type==='counter')n.value=num(n.value);break;
 case 'move_card_component':
  from=pick(a.id);n=from.n;ok(!walk([n]).some(t=>t.id===a.parent),'Графата не може да съдържа себе си');
  to=a.parent?pick(a.parent).n.children:cards;ok(Number.isInteger(a.index)&&a.index>=0&&a.index<=to.length);from.list.splice(from.list.indexOf(n),1);to.splice(a.index,0,n);break;
 case 'remove_card_component':from=pick(a.id);n=from.n;from.list.splice(from.list.indexOf(n),1);break;
 case 'create_monthly_checklist':case 'create_yearly_checklist':
  n=target();const more=checklist(a.start,a.count,op==='create_yearly_checklist',a.docKind||n.docKind||'');
  n.children.push(...more.filter(x=>!n.children.some(y=>y.period===x.period)));break;
 case 'set_checkbox_status':n=target();ok(n.type==='task'&&typeof a.done==='boolean');n.autoChecked=false;n.done=a.done;n.state=a.done?'done':'upcoming';break;
 case 'set_task_status':n=target();ok(n.type==='task'&&a.state);n.autoChecked=false;n.state=props({state:a.state}).state;n.done=n.state==='done';break;
 case 'set_deadline':case 'create_reminder':
  n=target();ok(validDate(a.due));Object.assign(n,props({due:a.due,time:a.time||'10:00',remind:op==='create_reminder'||a.remind===true}));if(!n.done)n.state='waiting';break;
 case 'save_card_template':n=target();ok(n.type==='card');state.templates.push({id:uid(),label:a.label?str(a.label):n.label,node:cloneTemplate(n)});break;
 case 'duplicate_card_structure':
  const t=state.templates.find(t=>t.id===a.id);n=make(t?t.node:cloneTemplate(target()));if(a.label)n.label=str(a.label);cards.push(n);break;
 case 'undo_card_change':case 'redo_card_change':{
   const undo=op==='undo_card_change',stack=undo?state.undo:state.redo,other=undo?state.redo:state.undo;
   ok(stack.length,'Няма промяна за връщане');other.push({cards:state.cards,templates:state.templates});Object.assign(state,stack.pop());break;
 }
 default:fail('Няма такава операция')
 }
 check(state.cards);return n?.id||''
}
function track(state,before,action,ids=[],edit=true){
 if(edit){state.undo.push(before);state.undo=state.undo.slice(-30);state.redo=[]}
 state.history.push({at:new Date().toISOString(),action,ids});state.history=state.history.slice(-1000)
}
const core={fail,ok,str,uid,num,validDate,day,period,bg,walk,progress,finance,props,make,locate,check,checklist,changes,track,cloneTemplate,kinds,statuses};
if(typeof module!=='undefined'&&module.exports)module.exports=core;else host.NDCardCore=core;
})(globalThis);
