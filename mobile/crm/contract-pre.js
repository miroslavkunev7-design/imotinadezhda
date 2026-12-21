/* Preliminary contracts. Only the six named slots of the selected party
   are editable here. Scans are local to the dialog and never part of a save. */
(function(w){
'use strict';
const F=w.DocForms, parties=['buyer','seller'];
const fields={name:'Три имена',egn:'ЕГН',idNo:'№ на личната карта',idDate:'Дата на издаване',idIssuer:'Издадена от',address:'Постоянен адрес'};
const paper='M6 2h8l5 5v15H5V2h1m8 0v6h5M9 13h6m-6 4h6';
const person='M4 20v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0';
const byKey=(sheet,key)=>sheet&&F.fields(sheet).find(f=>f.key===key)?.value||'';
const completed=(sheet,role)=>Object.keys(fields).filter(key=>byKey(sheet,role+'.'+key).trim()).length;
const duplicate=(sheet,role,values)=>['egn','idNo'].some(key=>{
  const other=byKey(sheet,(role==='buyer'?'seller':'buyer')+'.'+key);
  const norm=s=>s.toUpperCase().replace(/\s/g,'');
  return other.trim()&&values[key]&&norm(other)===norm(values[key]);
});
function review({sheet,deed}){
  const messages=parties.map(role=>F.roles[role]+' '+completed(sheet,role)+'/6');
  if(duplicate(sheet,'buyer',{egn:byKey(sheet,'buyer.egn'),idNo:byKey(sheet,'buyer.idNo')}))messages.push('Провери съвпадащите номера на двете страни');
  if(F.preMode(sheet)==='cadastre')messages.push(byKey(sheet,'cadastre').trim()?'Въведен идентификатор':'Липсва идентификатор на имота');
  else messages.push(deed?'Актът е отделно приложение':'Без прикачен акт');
  return messages.join(' · ')+'. Провери празните полета, данните и условията преди печат.';
}
function attach(dialog,card,ctx,ui){
  const {glyph,photo}=ui,main=card.querySelector('.dc-card-main');
  const nav=dialog.querySelector('[data-b="identity"]');
  const hero=card.querySelector('.td-hero');
  const button=role=>`<button type="button" class="pc-person" data-party="${role}" aria-label="Данни за ${F.roles[role].toLowerCase()}" aria-haspopup="dialog">
    ${glyph(person)}<span><strong>${F.roles[role]}</strong><small>Добави данни</small></span><i>${glyph('m9 6 6 6-6 6')}</i>
    </button>`;
  main.insertAdjacentHTML('afterend',`<div class="pc" hidden>
    <div class="pc-parties">${parties.map(button).join('')}</div>
    <div class="pc-estate">
      <div class="pc-act">
        <input type="file" hidden accept=".pdf,.jpeg,.jpg,.png,.heic,.heif,.webp,.avif" aria-label="Файл на нотариалния акт">
        <button type="button" class="pc-add">${glyph(paper)}<span>Прикачи нотариален акт</span>${glyph('M12 5v14M5 12h14')}</button>
        <div class="pc-file" hidden>
          <strong></strong><button type="button" class="pc-download">Изтегли</button><button type="button" class="pc-delete" aria-label="Премахни нотариалния акт">×</button>
        </div>
        <small class="pc-tip">PDF или снимка до 25 MB</small>
        <label class="pc-field pc-caption" hidden>Данни за акта в договора<input type="text" data-pkey="deed" data-nodictate autocomplete="off" placeholder="Нотариален акт № …, том …, дело …"></label>
      </div>
      <label class="pc-id" hidden>Кадастрален идентификатор на имота<input data-pkey="cadastre" data-nodictate autocomplete="off" type="text" inputmode="text" maxlength="64" spellcheck="false" placeholder="Например 83510.123.456.1.2"></label>
      <label class="pc-no"><input type="checkbox"> Не разполагам с НА</label>
      <small class="pc-message" role="status" hidden></small>
    </div>
    <button type="button" class="pc-review">${glyph('M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Zm13 0a3 3 0 1 1-6 0 3 3 0 1 1 6 0')}Преглед на договора</button>
  </div>`);
  const root=card.querySelector('.pc'),$=s=>root.querySelector(s);
  const file=$('.pc-act input[type=file]'),toggle=$('.pc-no input'),message=$('.pc-message');
  const input=([key,label])=>key==='address'?
    `<label class="pc-field pc-address">${label}<textarea rows="2" data-part="address" autocomplete="off" data-nodictate spellcheck="false"></textarea></label>`:`<label class="pc-field pc-${key}">${label}<input type="text" data-part="${key}" autocomplete="off" data-nodictate spellcheck="false" ${key==='egn'?'inputmode="numeric" maxlength="10"':key==='idDate'?'placeholder="дд.мм.гггг"':''}></label>`;
  dialog.insertAdjacentHTML('beforeend',`<dialog class="pc-person-modal" aria-labelledby="pc-title">
    <div class="pc-bar"><strong id="pc-title"></strong><button type="button" class="pc-done" autofocus>Готово</button></div>
    <div class="pc-scroll">
      <div class="dc-images">${photo('front','Лице','лицето на картата','data-pre-side')}${photo('back','Гръб','гърба на картата','data-pre-side')}</div>
      <button type="button" class="pc-scan">Попълни от лична карта</button>
      <p class="pc-note" role="status"></p>
      <div class="pc-grid">${Object.entries(fields).map(input).join('')}</div>
    </div>
  </dialog>`);
  const modal=dialog.querySelector('.pc-person-modal'),q=s=>modal.querySelector(s);
  const rows=[...root.querySelectorAll('.pc-person')],slots=[...modal.querySelectorAll('[data-part]')];
  const scan=q('.pc-scan'),note=q('.pc-note'),photos=new Map();
  let active='',busy=false,visible=false;
  function explain(text,bad=false){
    message.hidden=!text;message.textContent=text;message.classList.toggle('pc-bad',bad);
  }
  function guide(text,bad=false){
    note.textContent=text;note.classList.toggle('pc-bad',bad);
  }
  const help='Снимките се разчитат само на това устройство. Можеш да попълниш и ръчно.';
  function showPhoto(node,data){
    const side=node.dataset.preSide;
    if(data)photos.set(side,data);else photos.delete(side);
    node.classList.toggle('dc-present',!!data);
    node.querySelector('.dc-remove').hidden=!data;
    node.querySelector('small').textContent=data?'Смени':'Прикачи';
    const thumb=node.querySelector('.dc-thumb');
    thumb.querySelector('img')?.remove();
    if(data){
      const img=new Image();
      img.src=data;img.alt=side==='front'?'Избрано лице':'Избран гръб';
      thumb.appendChild(img);
    }
    scan.disabled=busy||photos.size!==2;
  }
  const sides=[...modal.querySelectorAll('[data-pre-side]')];
  const resetPhotos=()=>sides.forEach(n=>showPhoto(n,null));
  const redraw=()=>sync(ctx.current(),busy);
  function close(){
    resetPhotos();active='';slots.forEach(node=>{node.value='';});
    if(modal.open)modal.close();
  }
  modal.addEventListener('cancel',e=>{e.preventDefault();if(!busy)close();});
  q('.pc-done').onclick=close;
  for(const row of rows)row.onclick=()=>{
    if(busy||ctx.current()?.kind!=='pre')return;
    active=row.dataset.party;
    q('#pc-title').textContent='Данни за '+F.roles[active].toLowerCase();
    scan.textContent='Попълни от лична карта';
    resetPhotos();guide(help);redraw();modal.showModal();q('.pc-scroll').scrollTop=0;
  };
  for(const node of [...slots,...root.querySelectorAll('[data-pkey]')]){
    node.onfocus=ui.startEdit;
    node.oninput=()=>{
      if(busy)return;
      const key=node.dataset.pkey||active+'.'+node.dataset.part;
      if(!node.dataset.pkey&&active)guide('Промените се нанасят директно в договора.');
      else explain('');
      ui.edit(node,key,node.value.replace(/[\n\t\r]+/g,' '));
    };
    node.onkeydown=e=>{
      const key=e.key.toLowerCase();
      if((e.ctrlKey||e.metaKey)&&(key==='z'||key==='y')){
        e.preventDefault();ctx.undo(key==='y'||e.shiftKey);
      }else if(key==='enter'){e.preventDefault();node.blur();}
    };
  }
  for(const node of sides){
    const pick=node.querySelector('input'),side=node.dataset.preSide;
    node.querySelector('.dc-pick').onclick=()=>pick.click();
    node.querySelector('.dc-remove').onclick=()=>{showPhoto(node,null);guide(help);};
    pick.onchange=()=>{
      const f=pick.files[0];pick.value='';
      if(!f||busy||!active)return;
      ctx.run('photo','Подготвям снимката…',async ticket=>{
        if(!/\.(jpe?g|png|heic|heif|webp|avif)$/i.test(f.name)||f.size>25*1024*1024)throw Error('Избери снимка до 25 MB.');
        const data=await w.TedFiles.header(f,{percent:100});
        if(!ctx.valid(ticket)||!active)return;
        if(data===photos.get(side==='front'?'back':'front'))throw Error('Избери другата страна на картата.');
        showPhoto(node,data);guide(photos.size===2?'Провери дали снимките са на една и съща карта.':'Добави и другата страна на картата.');
      },msg=>guide(msg,true));
    };
  }
  scan.onclick=()=>{
    const sheet=ctx.current(),role=active;
    if(busy||!role||sheet?.kind!=='pre'||photos.size!==2)return;
    const files=['front','back'].map(side=>({side,data:photos.get(side).split(',')[1]}));
    ctx.run('identity','Разчитам двете страни на устройството…',async ticket=>{
      if(!w.Worker||!w.WebAssembly||!w.createImageBitmap)throw Error('Попълни ръчно. Устройството не поддържа разчитане.');
      const control=new AbortController(),stop=()=>control.abort();
      ui.signal.addEventListener('abort',stop,{once:true});
      const timer=setTimeout(stop,60000);
      const timeout=new Promise((_,reject)=>control.signal.addEventListener('abort',()=>reject(Error('Разчитането отне твърде дълго. Въведи данните ръчно.')),{once:true}));
      try{
        guide('Разчитам лицето и гърба на картата…');
        const reader=await Promise.race([import('./contract-local.js?v=20261220pre1'),timeout]);
        const values=await Promise.race([reader.readParty(files,control.signal),timeout]);
        if(!ctx.valid(ticket)||active!==role||ctx.current()!==sheet)return;
        if(duplicate(sheet,role,values))throw Error('Картата съвпада с другата страна по договора. Провери купувача и продавача.');
        const result=F.fill(sheet,role,values);
        if(!result.filled)throw Error('Няма нови разчетени полета. Провери въведените данни.');
        const text=F.text(result.sheet);
        if(text.length>100000)throw Error('Договорът надхвърля 100 000 знака.');
        const msg='Попълнени полета за '+F.roles[role].toLowerCase()+' — '+result.filled+'. Свери данните с картата.'+(result.missing.length?' Допиши ръчно '+result.missing.join(', ').toLowerCase()+'.':'');
        ctx.commit({text,sheet:result.sheet},msg,false);
        resetPhotos();guide(msg);
      } finally{clearTimeout(timer);ui.signal.removeEventListener('abort',stop);}
    },msg=>guide(msg,true));
  };
  $('.pc-review').onclick=ui.review;
  $('.pc-add').onclick=()=>file.click();
  file.onchange=()=>{
    const chosen=file.files[0];file.value='';
    if(!chosen||busy||F.preMode(ctx.current())!=='deed')return;
    explain('');
    ctx.run('photo','Проверявам файла…',async ticket=>{
      const deed=await w.TedStore.validateDeed(chosen);
      if(!ctx.valid(ticket)||F.preMode(ctx.current())!=='deed')return;
      ctx.commit({deed},'Актът ще се качи при запис на договора.',false);
    },msg=>explain(msg,true));
  };
  $('.pc-delete').onclick=()=>{
    if(!busy)ctx.commit({deed:null},'Файлът е премахнат от черновата. Можеш да отмениш промяната.',false);
  };
  $('.pc-download').onclick=()=>{
    const {deed}=ctx.snapshot();
    if(!deed||busy)return;
    ctx.run('load','Подготвям файла…',async ticket=>{
      const blob=deed instanceof File?deed:await w.TedStore.original(deed);
      const f=await w.TedStore.validateDeed(deed instanceof File?deed:new File([blob],deed.name,{type:deed.mime}));
      if(!ctx.valid(ticket))return;
      const link=document.createElement('a');
      link.href=URL.createObjectURL(f);link.download=f.name;
      root.appendChild(link);link.click();link.remove();
      setTimeout(()=>URL.revokeObjectURL(link.href),30000);
    },msg=>explain(msg,true));
  };
  toggle.onchange=()=>{
    const {sheet,deed,preOther}=ctx.snapshot(),mode=F.preMode(sheet);
    if(!mode||busy)return;
    const next=toggle.checked?'cadastre':'deed';
    if(next===mode)return;
    const swapped=F.switchDeed(sheet,next,preOther?.value||'');
    const text=F.text(swapped);
    if(text.length>100000){toggle.checked=!toggle.checked;explain('Договорът надхвърля 100 000 знака.',true);return;}
    const inactive={deed,value:byKey(sheet,mode)};
    ctx.commit({text,sheet:swapped,deed:next==='deed'?preOther?.deed||null:null,preOther:inactive},
      next==='cadastre'?'Попълни идентификатора на имота.':'Можеш да прикачиш нотариалния акт.',false);
    if(next==='cadastre')$('.pc-id input').focus({preventScroll:true});
  };
  let previousFile,previousSheet,previousOther;
  function sync(sheet,locked){
    busy=locked;
    const {deed,preOther}=ctx.snapshot(),isPre=sheet?.kind==='pre';
    const enable=isPre||!!deed;
    if(!visible&&!enable)return;
    if(visible!==enable){
      visible=enable;main.hidden=enable;root.hidden=!enable;hero.hidden=enable;
      const label=enable?'Данни':'Лична карта';
      nav.querySelector('span').textContent=label;nav.title=label;nav.setAttribute('aria-label',label);
      card.setAttribute('aria-label',enable?'Данни за предварителния договор':'Попълване по лична карта');
      card.scrollTop=0;explain('');
      if(!enable)close();
    }
    if(previousSheet!==sheet||previousFile!==deed||previousOther!==preOther)explain('');
    previousSheet=sheet;previousFile=deed;previousOther=preOther;
    if(!visible){
      $('.pc-file strong').textContent='';
      for(const field of root.querySelectorAll('[data-pkey]'))field.value='';
      for(const row of rows)row.querySelector('small').textContent='Добави данни';
      return;
    }
    if(!isPre&&active)close();
    $('.pc-parties').hidden=$('.pc-review').hidden=!isPre;
    for(const row of rows){
      const role=row.dataset.party,n=completed(sheet,role);
      row.querySelector('small').textContent=n?(byKey(sheet,role+'.name')||'Попълнени полета')+' · '+n+'/6':'Добави данни';
      row.classList.toggle('pc-complete',n===6);
    }
    for(const el of modal.querySelectorAll('input,textarea,button'))el.disabled=busy;
    scan.disabled=busy||photos.size!==2;
    scan.textContent=ctx.scanning()?'Разчитам…':'Попълни от лична карта';
    if(active)for(const slot of slots){
      const value=byKey(sheet,active+'.'+slot.dataset.part);
      if(slot.value!==value)slot.value=value;
    }
    const mode=F.preMode(sheet),cad=mode==='cadastre';
    toggle.checked=cad;
    $('.pc-no').hidden=!mode;
    $('.pc-id').hidden=!cad;
    $('.pc-act').hidden=cad;
    $('.pc-file').hidden=!deed;
    $('.pc-add').hidden=!!deed||!mode;
    $('.pc-file strong').textContent=deed?.name||'';
    $('.pc-tip').textContent=deed?(deed instanceof File?'Приложението ще се качи при „Запази“.':'Приложение към запазения договор.'):'PDF или снимка до 25 MB';
    $('.pc-caption').hidden=mode!=='deed'||!deed&&!byKey(sheet,'deed');
    for(const el of root.querySelectorAll('[data-pkey]')){
      const text=byKey(sheet,el.dataset.pkey);
      if(el.value!==text)el.value=text;
    }
    if(isPre&&!mode)explain('Липсва полето за имота в стария образец. Отвори нов предварителен договор.',true);
    else if(cad&&byKey(sheet,'cadastre')&&!/^\d+(?:\.\d+){2,4}$/.test(byKey(sheet,'cadastre').trim()))
      explain('Провери идентификатора. Отделяй числата с точки.',true);
    else if(preOther?.deed||preOther?.value)
      explain(cad?'Без акт в записа. Махни отметката, за да го върнеш.':'Включи отметката, за да върнеш идентификатора.');
  }
  return {sync,review,destroy:close};
}
w.PreContract=Object.freeze({attach});
})(window);
