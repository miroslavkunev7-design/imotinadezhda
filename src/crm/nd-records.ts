/* CRM record presentation. The host owns the original form elements and persists their values. */
(function(w:any) {
const R=w.React,DOM=w.ReactDOM;
if (!R || !DOM) return;
const h=R.createElement;
type Pair={label:string,value:string,sub?:string,icon?:string,hero?:boolean};
type Snapshot={heading?:string,title:string,subtitle:string,rows:Pair[][],extra:Pair[]};
function Glyph({name}:any){
 if(!name)return null;
 return h('svg',{className:'i','aria-hidden':true},h('use',{href:'#'+name}));
}
function Columns({cells}:any){
 return h('div',{className:'nr-line'},cells.map((c:Pair,i:number)=>h('div',{className:'nr-cell'+(c.hero?' nr-price':''),key:i},
  c.label&&h('span',null,h(Glyph,{name:c.icon}),c.label),
  h('b',null,!c.label&&h(Glyph,{name:c.icon}),c.value||'—'),
  c.sub&&h('small',null,c.sub))));
}
function RecordView({data,edit,saved}:any){
 const v:Snapshot=data;
 return h('article',{className:'nr-summary'},
  h('header',null,h('strong',null,v.heading||'Данни за договора'),h('small',null,saved?'Записан':'Преглед преди запис')),
  h('div',{className:'nr-lead'},h('h2',null,v.title),h('button',{type:'button',onClick:edit},h(Glyph,{name:'pencil'}),'Редактирай')),
  v.subtitle&&h('div',{className:'nr-subtitle'},v.subtitle),
  ...v.rows.filter(row=>row.length>0).map((cells,i)=>h(Columns,{key:i,cells})),
  v.extra.length>0&&h('details',null,h('summary',null,'Други условия и срокове'),v.extra.map((c,i)=>h(Columns,{key:i,cells:[c]}))));
}
function Bar({items,onSelect,active}:any){
 return h('nav',{className:'nr-tabs','aria-label':'Раздели на формата'},items.map((s:string,i:number)=>
  h('button',{type:'button',key:i,'aria-pressed':active===i,onClick:()=>onSelect(i)},s)));
}
function mount(x:any, mode:string, snapshot?:()=>Snapshot, last=0){
 const parent:HTMLElement=x.body, client=mode==='client';
 const groups=Array.from<HTMLElement>(parent.querySelectorAll(client?'.ndg':'.ct-sec'));
 if(!groups.length)return;
 const box=document.createElement('div');
 box.className='nr-host';
 const labels=client?['Основни данни','Търсене','Бележки']:['Основни данни','Страни','Условия'];
 if(client){
  box.classList.add('nr-client');
  groups[0].before(box);
  groups.forEach((g,i)=>g.dataset.nrGroup=String([0,1,1,2][i]??0));
 }else{
  groups[0].before(box);
  groups.forEach(g=>g.dataset.nrGroup=String(g.dataset.section==='Страни'?1:['Имот','Договор'].includes(g.dataset.section||'')?0:2));
 }
 const root=DOM.createRoot(box);
 let active=last;
 function show(page:number,data?:Snapshot,saved=false){
  if(!box.isConnected)return;
  active=page;
  const host=box.closest('.ct-one');
  host?.classList.toggle('nr-reading',!!data);
  if(host)host.setAttribute('data-nr-active',String(page));
  groups.forEach(g=>g.classList.toggle('nr-away',!!data||Number(g.dataset.nrGroup)!==page));
  const select=(i:number)=>{show(i);if(!client)x.onSelect?.(i)};
  root.render(h(R.Fragment,null,
   client&&h('div',{className:'nr-caption'},'Данни за клиента'),
   h(Bar,{items:labels,active:page,onSelect:select}),
   !client&&snapshot&&(data?h(RecordView,{data,edit:()=>select(active),saved}):
    h('div',{className:'nr-header'},h('strong',null,/^deposit(?:-rent)?$/.test(host?.dataset.kind||'')?'Данни за разписката':'Данни за договора'),h('button',{type:'button',onClick:()=>{show(active,snapshot());box.scrollIntoView({block:'nearest'})}},h(Glyph,{name:'eye'}),'Преглед на данните')))));
  requestAnimationFrame(()=>{if(box.isConnected)x.refit?.()});
 }
 show(active);
 if(client){
  const form=parent.closest('form');
  const validate=()=>{if(!box.isConnected){form?.removeEventListener('submit',validate,true);return}
   const missing=['k-name','k-phone'].some(id=>!x.q(id)?.value.trim());
   if(missing||!x.q('k-mail')?.validity.valid)show(0);
   else if(Number(x.q('k-budget')?.value)<0)show(1)};
  form?.addEventListener('submit',validate,true);
 }
 return {dispose:()=>root.unmount(),saved:(data:Snapshot)=>{show(0,data,true);box.scrollIntoView({block:'start'})}};
}

// Reuse the same renderer for existing records. Editors remain owned by the CRM.
const readers=new WeakMap<HTMLElement,any>();
function summary(host:HTMLElement,heading:string,lead:string,subtitle:string,fields:Pair[],onEdit:()=>void){
 if(!host)return;
 let root=readers.get(host);
 if(!root){root=DOM.createRoot(host);readers.set(host,root)}
 const edit=()=>{root.render(null);requestAnimationFrame(onEdit)};
 if(!heading){DOM.flushSync(()=>root.render(null));return}
 const rows:Pair[][]=[];
 for(let i=0;i<fields.length;i+=2)rows.push(fields.slice(i,i+2));
 const data={heading,title:lead,subtitle,rows,extra:[]};
 DOM.flushSync(()=>root.render(h(RecordView,{data,edit,saved:true})));
}
w.NDRecords={mount,summary};
})(window);
