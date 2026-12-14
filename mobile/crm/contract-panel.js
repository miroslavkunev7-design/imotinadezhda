/* Document workbench. Card images stay in this instance until an explicit
   Fill request. They never enter chat history, autosaves or the document. */
(function(w){
'use strict';
const F=w.DocForms;
const cardIcon='M2 5h20v14H2zM13 10h6m-6 4h4M5 16v-1a3 3 0 0 1 6 0v1M6.5 10a1.5 1.5 0 1 0 3 0 1.5 1.5 0 1 0-3 0';
const arrow='m6 9 6 6 6-6';
const glyph=path=>' <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true"><path d="'+path+'"/></svg>';
const photo=(side,label,caption)=>`<div class="dc-photo" data-photo="${side}">
   <button type="button" class="dc-pick" aria-label="Прикачи ${caption}"><span class="dc-thumb">${glyph(side==='front'?cardIcon:'M2 5h20v14H2zM5 9h10M5 12h6M5 16h14M18 9h1v3h-1z')}</span>
    <strong>${label}</strong><small>Прикачи</small></button>
   <button class="dc-remove" type="button" aria-label="Премахни ${caption}" title="Премахни" hidden>×</button>
   <input type="file" accept="image/jpeg,image/png,image/webp,image/avif,image/heic,image/heif,.heic,.heif" aria-label="Снимка на ${caption}" hidden>
  </div>`;
const menu=()=>`<div class="dc-create">
  <button type="button" class="dc-start" aria-expanded="false" aria-controls="dc-list" aria-haspopup="menu">${glyph('M5 2h10l4 4v16H5ZM14 2v5h5M9 14h6m-3-3v6')}<span>Създай</span>${glyph(arrow)}</button>
  <div id="dc-list" role="menu" aria-label="Създай документ" hidden>${Object.entries(F.kinds).map(([id,name])=>`<button type="button" data-kind="${id}" role="menuitem">${name}</button>`).join('')}</div>
  </div>`;
const body=()=>`<section class="td-idcard" hidden aria-label="Попълване по лична карта">
   <div class="td-hero"><strong>Лична карта</strong><span>Прикачи лице и гръб</span></div>
   <div class="dc-card-main">
    <div class="dc-images">${photo('front','Лице','лицето на картата')}${photo('back','Гръб','гърба на картата')}</div>
    <div class="dc-role">
     <label for="dc-person">Човекът на документа в случая е</label>
     <div class="dc-combo">${glyph('M8 7a4 4 0 1 1 8 0 4 4 0 1 1-8 0M4 21v-2a8 6 0 0 1 16 0v2Z')}
      <input id="dc-person" type="text" role="combobox" aria-controls="dc-roles" aria-expanded="false" aria-autocomplete="list" aria-haspopup="listbox" placeholder="Избери роля" spellcheck="false" autocomplete="off" data-nodictate>
      <button type="button" aria-label="Покажи ролите" tabindex="-1">${glyph(arrow)}</button>
     </div>
     <div id="dc-roles" role="listbox" aria-label="Роли" hidden>${Object.entries(F.roles).map(([id,title])=>`<button type="button" role="option" tabindex="-1" id="dc-${id}" data-role="${id}">${title}</button>`).join('')}</div>
    </div>
    <p class="dc-hint" role="status"></p>
    <button class="dc-fill" type="button">${glyph('m4 12 5 5L20 6')}<span>Попълни</span></button>
    <small class="dc-privacy"></small>
   </div>
  </section>`;

function attach(dialog,ctx){
  const $=s=>dialog.querySelector(s);
  $('.td-tools').insertAdjacentHTML('afterbegin',menu());
  $('.td-aside nav').insertAdjacentHTML('afterend',body());
  $('.td-paper').insertAdjacentHTML('beforeend','<section class="dc-layout" hidden aria-label="Полета на документа"></section>');
  const card=$('.td-idcard'), page=$('.dc-layout'), start=$('.dc-start'), choices=$('#dc-list');
  const role=$('#dc-person'), roles=$('#dc-roles'), fill=$('.dc-fill'), hint=$('.dc-hint');
  const sides=[...dialog.querySelectorAll('.dc-photo')], images=new Map();
  // An archived receipt may be reopened without fetching its template.
  let deviceReceipt=true;
  let active=-1,notice='',issue=false,lock=false,blankText='',defaultKind='',lastEdited=null;
  const signal=new AbortController();
  for(const node of dialog.querySelectorAll('.td-hero,.td-title')){
    w.NDScenes?.set(node,node.closest('.td-chat')?'people':node.closest('.td-idcard')?'files':'contract','--td-photo');
  }
  for(const entry of choices.children)w.NDScenes?.set(entry,'contract');
  // The face and back are generic illustrations. Never use an uploaded card as decoration.
  for(const [selector,topic] of [
    ['.td-idcard','work'],['.td-log','interior'],['.td-compose','work'],['.td-sample','files'],['.td-scroll','view'],['.td-modal','plans']
  ])w.NDScenes?.set($(selector),topic);
  const rotateTitle=()=>w.NDScenes?.set($('.td-title'),'home','--td-photo');
  rotateTitle();
  const roleKey=()=>Object.keys(F.roles).find(k=>F.roles[k].toLowerCase()===role.value.trim().toLowerCase());
  function advice(message='',bad=false){
    notice=message;issue=bad;
    refresh();
  }
  function refresh(busy=lock){
    lock=busy;
    const sheet=ctx.current(),selected=roleKey(),validRole=F.supports(sheet,selected);
    const privacy=$('.dc-privacy');
    const info=!sheet?'Снимките се разчитат само при натискане на „Попълни“.':sheet.kind==='deposit'&&deviceReceipt
      ? 'Снимките се разчитат на това устройство. В разписката се записват само попълнените данни.'
      : '„Попълни“ изпраща снимките до Gemini. При прекъсване устройството опитва да ги разчете. Снимките не се записват в договора.';
    if(privacy.textContent!==info)privacy.textContent=info;
    const wrong=sheet&&role.value.trim()&&!validRole;
    const ready=!!sheet&&images.size>0&&validRole;
    const allowed=sheet&&F.faceRoles(sheet).map(k=>F.roles[k]).join(' или ');
    hint.textContent=notice||(wrong?'За този документ избери '+allowed+'.':!sheet?'Избери образец от „Създай“.':
      (sheet.kind==='rent-mgmt'?'Текущият образец е договор за наем с такса за управление. ':
      !role.value?'Роля за този образец — '+allowed+'.':!images.size?'Добави снимки на личната карта.':
      images.size===1?'При една снимка ще се попълнят само видимите данни.':'Провери дали лицето и гърбът са от една карта.'));
    hint.classList.toggle('dc-warn',!!wrong||issue);
    for(const node of card.querySelectorAll('button,input'))node.disabled=busy;
    fill.disabled=busy||!ready;
    fill.querySelector('span').textContent=ctx.scanning()?'Разчитам…':'Попълни';
    start.disabled=busy;
    for(const node of page.querySelectorAll('[data-slot]')){
      if(node.isContentEditable===!busy)continue;
      node.setAttribute('contenteditable',busy?'false':'plaintext-only');
    }
  }
  function toggleMenu(on){
    choices.hidden=!on;
    start.setAttribute('aria-expanded',String(on));
    if(on){
      showRoles(false);
      choices.querySelector('button').focus({preventScroll:true});
    }
  }
  start.onclick=()=>toggleMenu(choices.hidden);
  start.onkeydown=e=>{
    if(e.key==='ArrowDown'){e.preventDefault();toggleMenu(true);}
  };
  choices.onkeydown=e=>{
    if(!['ArrowDown','ArrowUp','Home','End'].includes(e.key))return;
    e.preventDefault();
    const items=[...choices.children],i=items.indexOf(e.target),n=items.length;
    items[e.key==='Home'?0:e.key==='End'?n-1:(i+(e.key==='ArrowUp'?-1:1)+n)%n].focus();
  };
  choices.onclick=e=>{
    const btn=e.target.closest('[data-kind]');
    if(btn){toggleMenu(false);start.focus({preventScroll:true});choose(btn.dataset.kind);}
  };
  function choose(kind){
    if(lock||!Object.hasOwn(F.kinds,kind))return;
    const s=ctx.snapshot();
    if(s.text.trim()&&(s.text!==blankText||s.parentId)&&!w.confirm('Да заменя текущия текст с празен образец? Можеш да отмениш промяната.'))return;
    ctx.run('template','Зареждам образеца…',async ticket=>{
      const template=kind==='deposit'?await ctx.request({action:'contract_template',kind},ticket):null;
      if(!ctx.valid(ticket))return;
      const sheet=template?F.receipt(template.text):F.fromCRM(kind,w.NDContracts);
      if(template)deviceReceipt=template.readOnDevice===true;
      blankText=F.text(sheet);
      defaultKind=kind;
      if(s.sheet)clear();
      const names=F.faceRoles(sheet);
      role.value=names.length===1?F.roles[names[0]]:'';
      rotateTitle();
      ctx.commit({text:blankText,title:F.kinds[kind],sheet,header:s.header,meta:{kind},parentId:''},'Натисни празно поле или попълни по лична карта.');
      ctx.identity();
      advice();
    },m=>advice(m,true));
  }

  const visibleRoles=()=>[...roles.children].filter(x=>!x.hidden);
  function showRoles(open,filter=''){
    const key=roleKey(),q=filter.toLowerCase().trim();
    [...roles.children].forEach(x=>{
      x.hidden=!!q&&!x.textContent.toLowerCase().includes(q);
      x.setAttribute('aria-selected',String(x.dataset.role===key));
      x.classList.remove('dc-mark');
    });
    roles.hidden=!open||!visibleRoles().length;
    active=-1;
    role.removeAttribute('aria-activedescendant');
    role.setAttribute('aria-expanded',String(!roles.hidden));
    if(!roles.hidden)requestAnimationFrame(()=>{
      if(roles.hidden)return;
      const area=card.getBoundingClientRect(),r=roles.getBoundingClientRect();
      if(r.bottom>area.bottom)card.scrollTop+=r.bottom-area.bottom+8;
    });
  }
  function select(button){
    if(!button||lock)return;
    role.value=F.roles[button.dataset.role];
    showRoles(false);advice();
    role.focus({preventScroll:true});
  }
  role.onclick=()=>{role.select();showRoles(true);};
  role.oninput=()=>{showRoles(true,role.value);advice();};
  $('.dc-combo button').onclick=()=>{role.focus({preventScroll:true});showRoles(roles.hidden);};
  role.onkeydown=e=>{
    if(e.key==='Tab'){showRoles(false);return;}
    if(e.key==='Enter'){
      e.preventDefault();
      select(visibleRoles()[active]||visibleRoles().find(b=>b.dataset.role===roleKey())||(visibleRoles().length===1?visibleRoles()[0]:null));
      return;
    }
    if(!['ArrowDown','ArrowUp'].includes(e.key))return;
    if(roles.hidden)showRoles(true);
    e.preventDefault();
    const items=visibleRoles();
    active=active===-1?(e.key==='ArrowDown'?0:items.length-1):(active+(e.key==='ArrowDown'?1:-1)+items.length)%items.length;
    items.forEach((b,i)=>b.classList.toggle('dc-mark',i===active));
    role.setAttribute('aria-activedescendant',items[active].id);
    items[active].scrollIntoView({block:'nearest'});
  };
  roles.onmousedown=e=>e.preventDefault();
  roles.onclick=e=>select(e.target.closest('[data-role]'));
  function outside(e){
    if(!e.target.closest?.('.dc-role'))showRoles(false);
    if(!e.target.closest?.('.dc-create'))toggleMenu(false);
  }
  for(const name of ['pointerdown','focusin'])document.addEventListener(name,outside,{signal:signal.signal});
  dialog.addEventListener('keydown',e=>{
    if(e.key!=='Escape')return;
    if(!choices.hidden){e.preventDefault();e.stopPropagation();toggleMenu(false);start.focus();}
    if(!roles.hidden){e.preventDefault();e.stopPropagation();showRoles(false);role.focus();}
  },true);
  function setPhoto(node,data){
    const id=node.dataset.photo;
    if(data)images.set(id,data);else images.delete(id);
    node.classList.toggle('dc-present',!!data);
    node.querySelector('.dc-remove').hidden=!data;
    node.querySelector('small').textContent=data?'Смени':'Прикачи';
    const thumb=node.querySelector('.dc-thumb');
    thumb.querySelector('svg').hidden=!!data;
    thumb.querySelector('img')?.remove();
    if(data){
      const im=new Image();im.alt=id==='front'?'Избрано лице':'Избран гръб';im.src='data:image/jpeg;base64,'+data;
      thumb.appendChild(im);
    }
    node.querySelector('input').value='';
  }
  function clear(){
    for(const node of sides)setPhoto(node,null);
    images.clear();
    showRoles(false);
    notice='';issue=false;
  }
  for(const node of sides) {
    const input=node.querySelector('input');
    const attach=file=>{
      if(!file||lock)return;
      ctx.run('photo','Подготвям снимката…',async ticket=>{
        if(!/^image\/(?:jpeg|png|webp|avif|heic|heif)$/i.test(file.type)&&!/\.(jpe?g|heic|heif|avif|webp|png)$/i.test(file.name))
          throw Error('Избери снимка на картата в JPG, PNG или WebP.');
        const jpeg=await w.TedFiles.header(file,{percent:100,card:true});
        if(!ctx.valid(ticket))return;
        const data=jpeg.split(',')[1];
        const other=images.get(node.dataset.photo==='front'?'back':'front');
        if(data===other)throw Error('Тази снимка вече е добавена за другата страна.');
        setPhoto(node,data);
        ctx.status('Снимките ще бъдат разчетени само при „Попълни“.');
        advice();
      },message=>advice(message,true));
    };
    node.querySelector('.dc-pick').onclick=()=>input.click();
    node.querySelector('.dc-remove').onclick=()=>{setPhoto(node,null);advice();ctx.status('Снимката е премахната.');};
    input.onchange=()=>{const file=input.files[0];input.value='';attach(file);};
    node.ondragover=e=>{e.preventDefault();node.classList.add('dc-over');};
    node.ondragleave=()=>node.classList.remove('dc-over');
    node.ondrop=e=>{e.preventDefault();node.ondragleave();attach(e.dataTransfer?.files[0]);};
  }
  fill.onclick=()=>{
    const sheet=ctx.current(),selected=roleKey();
    if(lock||!F.supports(sheet,selected)||!images.size)return;
    showRoles(false);
    ctx.run('identity','Разчитам личната карта…',async ticket=>{
      const files=['front','back'].filter(k=>images.has(k)).map(side=>({side,data:images.get(side)}));
      let response,local=sheet.kind==='deposit'&&deviceReceipt;
      if(!local){
        try{
          response=await ctx.request({action:'contract_identity',kind:sheet.kind,images:files},ticket);
        }catch(error){
          // No fallback after an auth error, a rejected image or a mismatch.
          if(!ctx.valid(ticket)||signal.signal.aborted)return;
          if(![0,408,429,500,502,503,504].includes(error.status))throw error;
          local=true;
        }
      }
      if(local){
        if(!w.Worker||!w.WebAssembly||!w.createImageBitmap)
          throw Error('Този браузър не поддържа разчитане на устройството. Използвай актуален браузър или попълни полетата ръчно.');
        ctx.status('Разчитам на устройството…');
        const scan=new AbortController();
        const abort=()=>scan.abort();
        signal.signal.addEventListener('abort',abort,{once:true});
        const timer=setTimeout(abort,45000);
        const stopped=new Promise((_,reject)=>scan.signal.addEventListener('abort',()=>reject(Error('Времето за разчитане изтече.')),{once:true}));
        let rows,reader;
        try{
          reader=await Promise.race([import('./contract-local.js?v=20261214r3'),stopped]);
          rows=await Promise.race([reader.readLines(files,scan.signal),stopped]);
        }catch{
          throw Error(scan.signal.aborted?'Времето за разчитане изтече. Опитай пак.':'Разчитането на устройството не се зареди. Провери връзката и опитай пак.');
        }
        finally{clearTimeout(timer);signal.signal.removeEventListener('abort',abort)}
        if(!ctx.valid(ticket)||signal.signal.aborted)return;
        response={fields:reader.pick(rows,sheet.kind==='deposit'?()=>w.confirm(
          'Не се чете общ номер на двете снимки. Потвърди, че лицето и гърбът са от една и съща лична карта, за да попълниш разписката.'
        ):null)};
      }
      if(!ctx.valid(ticket)||sheet!==ctx.current()||selected!==roleKey())return;
      const {sheet:updated,filled,kept,missing}=F.fill(sheet,selected,response.fields||{});
      if(!filled)throw Error(kept?'Въведените данни са запазени. Не са разчетени нови полета.':'Снимката не съдържа четими данни за този образец.');
      const msg=(local?'Разчетено на устройството. Свери данните. ':'')+F.roles[selected]+' · '+filled+' '+(filled===1?'попълнено поле':'попълнени полета')+'. '+(missing.length?'Допиши ръчно '+missing.join(', ')+'.':local?'':'Свери с личната карта.');
      ctx.commit({text:F.text(updated),sheet:updated},msg,false);
      clear();
      const others=F.faceRoles(updated).filter(k=>k!==selected);
      if(others.length)role.value='';
      advice(msg);
      const slot=updated.parts.findIndex(p=>p.key?.startsWith(selected+'.')&&p.value);
      const field=page.querySelector('[data-slot="'+slot+'"]');
      if(field){
        const sc=$('.td-scroll');
        const offset=field.getBoundingClientRect().top-sc.getBoundingClientRect().top+sc.scrollTop;
        sc.scrollTop=offset+field.offsetHeight<=sc.clientHeight-12?0:Math.max(0,offset-sc.clientHeight*.22);
      }
    },message=>advice(message,true));
  };

  function draw(){
    const sheet=ctx.current();
    lastEdited=null;
    notice='';issue=false;
    page.hidden=!sheet;
    $('.td-text').hidden=!!sheet;
    page.innerHTML=sheet?F.markup(sheet,true):'';
    if(sheet){
      if(defaultKind!==sheet.kind){
        const names=F.faceRoles(sheet);
        role.value=names.length===1?F.roles[names[0]]:'';
        if(defaultKind)clear();
        defaultKind=sheet.kind;
      }
    }else if(defaultKind){
      defaultKind='';role.value='';clear();
    }
    refresh();
  }
  page.addEventListener('keydown',e=>{
    const slot=e.target.closest('[data-slot]');
    if(!slot)return;
    const c=e.key.toLowerCase();
    if((e.ctrlKey||e.metaKey)&&(c==='z'||c==='y')){
      e.preventDefault();ctx.undo(c==='y'||e.shiftKey);return;
    }
    if(e.key==='Enter'&&!e.isComposing){
      e.preventDefault();
      const cells=[...page.querySelectorAll('[data-slot]')];
      const next=cells[cells.indexOf(slot)+(e.shiftKey?-1:1)];
      if(next)next.focus();else slot.blur();
    }
  });
  page.addEventListener('beforeinput',e=>{
    if(lock||['insertLineBreak','insertParagraph','insertFromDrop'].includes(e.inputType))e.preventDefault();
  });
  page.addEventListener('drop',e=>e.preventDefault());
  page.addEventListener('paste',e=>{
    const slot=e.target.closest('[data-slot]');
    if(!slot)return;
    e.preventDefault();
    const s=(e.clipboardData?.getData('text/plain')||'').replace(/\s+/g,' ').trim();
    if(!s||lock)return;
    const selection=w.getSelection();
    if(!selection.rangeCount)return;
    const range=selection.getRangeAt(0);
    if(!slot.contains(range.commonAncestorContainer))return;
    range.deleteContents();
    const node=document.createTextNode(s);
    range.insertNode(node);selection.collapse(node,s.length);
    slot.dispatchEvent(new Event('input',{bubbles:true}));
  });
  page.addEventListener('focusin',()=>{lastEdited=null;});
  page.addEventListener('input',e=>{
    const slot=e.target.closest('[data-slot]');
    if(!slot||lock)return;
    const sheet=ctx.current(),p=sheet.parts[Number(slot.dataset.slot)];
    if(!p?.key)return;
    const value=slot.textContent.trim()?slot.textContent.replace(/[\n\r\t\u00a0]/g,' '):'';
    const updated=F.set(sheet,p.key,value,w.NDContracts.words);
    if(F.text(updated).length>100000){
      slot.textContent=p.value;ctx.status('Максималната дължина е 100 000 знака.',true);return;
    }
    for(const node of page.querySelectorAll('[data-slot]')){
      const index=Number(node.dataset.slot),f=updated.parts[index];
      if(f===sheet.parts[index])continue;
      if(slot!==node)node.textContent=f.value;
      node.classList.toggle('dc-empty',!f.value.trim());
    }
    if(!value)slot.replaceChildren();
    ctx.edit(updated,lastEdited!==slot);
    lastEdited=slot;
  });
  function closeMenus(){toggleMenu(false);showRoles(false);}
  function destroy(){signal.abort();clear();page.replaceChildren();}
  return {refresh,draw,card,choose,closeMenus,destroy,attached:()=>!!images.size,
    reset:()=>{clear();role.value='';},pristine:()=>!!blankText&&ctx.snapshot().text===blankText};
}
w.ContractPanel={attach};
})(window);
