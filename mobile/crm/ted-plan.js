/* React. Client-only overrides are scoped to the current user and review version. */
(function () {
'use strict';
const {createElement:h,useState}=window.React;
const root=window.ReactDOM.createRoot(document.getElementById('road'));
const all=items=>items.flatMap(c=>c.items);
const pair=n=>String(n).padStart(2,'0');
function Plan({data,uid}){
 const {version,chapters,proof}=data,key='nd-plan-'+uid+'-'+version;
 const [over,setOver]=useState(()=>{try{return JSON.parse(localStorage.getItem(key)||'{}')||{}}catch{return {}}});
 const [warn,setWarn]=useState(false),[pending,setPending]=useState(false),[expanded,expand]=useState({[chapters.length-1]:true});
 const checked=x=>typeof over[x.id]==='boolean'?over[x.id]:x.ok;
 function apply(next){setOver(next);try{localStorage.setItem(key,JSON.stringify(next));setWarn(false)}catch{setWarn(true)}}
 const change=(x,v)=>{const next={...over,[x.id]:v};if(x.ok===v)delete next[x.id];apply(next)};
 function stats(items){
  const done=items.filter(checked).length,n=items.length,label=done+' / '+n+' · '+Math.round(done*100/n)+'%';
  return {label,bar:h('progress',{max:n,value:done,'aria-label':label})}
 }
 const metric=(name,items)=>{const m=stats(items);return h('div',null,h('span',null,name),h('b',null,m.label),m.bar)};
 const button=(title,onClick,on)=>h('button',{type:'button',onClick,'aria-pressed':on},title);
 return h(window.React.Fragment,null,
  h('header',null,h('a',{href:'crm-klienti.html'},'← Клиенти'),h('h1',null,'Сделка с Маршал'),h('p',null,'План за изпълнение и проверки · 14.12.2026'),h('p',null,'Отворете глава, за да видите подзадачите и как са проверени.')),
  h('section',{className:'summary','aria-live':'polite'},metric('Общо по плана',all(chapters)),metric('Функционални проверки',all(chapters.slice(6,9)))),
  h('nav',null,button('Всички',()=>setPending(false),!pending),button('Оставащи',()=>{setPending(true);expand(Object.fromEntries(chapters.map((c,i)=>[i,true])))},pending),button('Разгъни',()=>expand(Object.fromEntries(chapters.map((c,i)=>[i,true])))),button('Прибери',()=>expand({}))),
  chapters.map((c,i)=>{
   const m=stats(c.items),items=c.items.filter(x=>!pending||!checked(x));
   if(!items.length)return null;
   return h('details',{key:i,open:!!expanded[i]},
    h('summary',{onClick:e=>{e.preventDefault();expand({...expanded,[i]:!expanded[i]})}},h('span',{className:'seq'},pair(i+1)),h('span',null,c.name,m.bar),h('b',null,m.label)),
    items.map(x=>h('label',{key:x.id},h('input',{type:'checkbox',checked:checked(x),onChange:e=>change(x,e.target.checked)}),
     h('span',null,h('b',null,x.number+'　'+x.label),proof[x.id]&&h('small',null,proof[x.id])))))
  }),
  pending&&all(chapters).every(checked)&&h('p',{className:'loading'},'Няма останали подзадачи в това копие.'),
  h('footer',null,h('p',null,'Отчетът включва проверки на живо и автоматизирани тестове с примерни данни. Процентите показват дела на отметнатите задачи.'),
   h('p',null,warn?'Промените важат до затваряне на страницата.':'Вашите отметки се пазят само в този браузър. Те не променят клиентските данни.'),
   Object.keys(over).length>0&&button('Възстанови отчета',()=>apply({})),
   h('a',{href:'crm-dogovori.html'},'Договори'),h('a',{href:'crm-sdelki.html'},'Сделки')))
}
async function start(){
 try{
  await window.ND.ready();const token=await window.ND.token();
  const res=await fetch('/api/assistant',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({action:'ted_workspace_report'}),cache:'no-store'});
  if(!res.ok)throw Error();
  const data=await res.json();
  if(!Array.isArray(data.chapters))throw Error();
  root.render(h(Plan,{data,uid:window.ND.user.id}))
 }catch{root.render(h('div',{className:'loading'},'Неуспешно зареждане. Проверете входа и връзката си. ',h('button',{onClick:()=>location.reload()},'Повтори')))}
}
start();
})();