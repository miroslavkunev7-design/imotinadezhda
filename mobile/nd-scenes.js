/* Decorative photography only. Never substitute a scene for a listing photo. */
(function(w) {
  'use strict';
  if(w.NDScenes)return;
  const sets={
    home:['client','city','forest','sea',13,17,15,28,30,4,19],
    search:['city',8,3,14,4,20,'forest',25,22,17,30],
    contract:[10,9,29,1,7,2,12,24,27,6,21],
    people:[18,16,21,5,9,10,1,7,29,14],
    work:[29,3,12,2,27,24,9,5,10,7,1],
    finance:[6,27,2,1,9,24,12,7,10,29],
    interior:[20,14,5,11,3,15,8,1,19,10,25],
    outside:['forest',30,28,17,'sea',19,8,13,'city',15,'client'],
    view:[8,28,19,'sea',10,3,15,20,13,29,'forest'],
    plans:[25,6,22,4,11,23,12,2,27,24],
    files:[24,26,2,12,7,27,23,22,25,6]
  };
  const path=n=>typeof n==='number' ? '/mobile/crm/assets/agreements/'+
    (n>27?'translation-'+(n-28):String(n).padStart(2,'0'))+'.webp' : '/mobile/nd-visual/'+n+'-house.webp';
  const key='nd-scene-history';
  let recent=[];
  try {
    const list=JSON.parse(sessionStorage.getItem(key));
    if(Array.isArray(list))recent=list.slice(0,20);
  }catch{}
  let pending=false;
  function persist(){
    pending=false;
    try{sessionStorage.setItem(key,JSON.stringify(recent))}catch{}
  }
  function next(topic) {
    const pool=Object.prototype.hasOwnProperty.call(sets,topic)?sets[topic]:sets.home;
    const id=pool.find(n=>!recent.includes(n))??[...recent].reverse().find(n=>pool.includes(n));
    recent=[id,...recent.filter(item=>item!==id)].slice(0,20);
    if(!pending){pending=true;queueMicrotask(persist)}
    return 'url("'+path(id)+'")';
  }
  function set(el,topic,variable='--nd-picture'){
    if(el)el.style.setProperty(variable,next(topic));
  }
  function decor(root=document,force=false) {
    root.querySelectorAll('[data-nd-picture]').forEach(el=>{
      if(force||!el.style.getPropertyValue('--nd-picture'))set(el,el.dataset.ndPicture);
    });
  }
  w.NDScenes=Object.freeze({next,set,decor});
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',()=>decor(),{once:true});
  else decor();
})(window);
