/* Договори · един текст за образеца, редактора, Тед, печата и регистъра. */
(function (w) {
  'use strict';
  const paths = {
    plus:'M12 5v14M5 12h14', close:'M6 6l12 12M6 18 18 6', send:'M4 12h16M13 5l7 7-7 7',
    doc:'M5 2h10l4 4v16H5ZM14 2v5h5M8 11h8m-8 4h8m-8 4h5',
    save:'M4 3h13l4 4v14H3V3Zm3 0v7h10V3M7 21v-7h10v7',
    mic:'M9 5a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0ZM5 10v1a7 7 0 0 0 14 0v-1M12 18v4M9 22h6',
    stop:'M5 5h14v14H5Z', undo:'M9 5 3 11l6 6M4 11h10a6 6 0 0 1 6 6v2',
    redo:'M15 5l6 6-6 6M20 11H10a6 6 0 0 0-6 6v2',
    head:'M3 3h18v18H3zM3 10h18M7 15h10m-10 3h6',
    print:'M6 8V3h12v5M6 17H2V8h20v9h-4M6 13h12v8H6zM17 11h1',
    folder:'M2 5h8l2 3h10v12H2z', picture:'M3 3h18v18H3zM3 17l6-6 4 4 3-3 5 5M16 7h.1',
    camera:'M2 6h5l2-3h6l2 3h5v15H2zM16 13a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
    pen:'M3 21l5-1L21 7l-4-4L4 16ZM14 6l4 4M3 21l5-1-4-4',
    expand:'M4 10V4h6M14 4h6v6M20 14v6h-6M10 20H4v-6',
    chat:'M3 4h18v13H9l-6 4ZM7 9h10M7 12h6'
  };
  const icon = key => `<svg aria-hidden="true" viewBox="0 0 24 24"><path d="${paths[key]}"/></svg>`;
  const b = (id,name,key='',cls='') => `<button type="button" class="${cls}" data-b="${id}" aria-label="${name}" title="${name}">${key?icon(key):''}<span>${name}</span></button>`;
  const sample = 'Вмъкни образец';
  const skeleton=()=>`
  <header class="td-top">
    <strong>${icon('doc')} Нов договор</strong>
    ${b('library','Запазени','folder','td-compact')}
    ${b('save','Запази','save','td-save')}
    ${b('exit','Затвори','close','td-icon')}
  </header>
  <div class="td-body">
    <aside class="td-aside">
      <nav aria-label="Режим на работа">${b('chat','Маршал','chat')}${b('sample',sample,'doc')}</nav>
      <section class="td-chat">
        <div class="td-hero"><strong>Маршал</strong><span>Асистент за договори</span></div>
        <div class="td-log" role="log" aria-label="Разговор с Маршал" aria-live="polite"></div>
        <div class="td-compose">
          <div class="td-files"></div>
          <textarea data-nodictate class="td-prompt" rows="3" aria-label="Указание към Маршал" placeholder="Напиши подточка или поискай промяна…"></textarea>
          <div class="td-buttons">
            ${b('attach','Прикачи документи','plus','td-icon')}
            ${b('mic','Диктувай','mic','td-icon')}
            ${b('send','Изпрати','send','td-send')}
          </div>
          <small>При изпращане Маршал получава текущия текст и избраните файлове.</small>
        </div>
      </section>
      <section class="td-sample" hidden>
        <div class="td-hero"><strong>Образец</strong><span>Без преработка на текста</span></div>
        <textarea data-nodictate class="td-copy" aria-label="Текст на образеца" spellcheck="false" placeholder="Постави текста тук. Ще го виждаш и в документа."></textarea>
        <small>Промените се виждат веднага. Натисни „Запази“ и се върни при Маршал.</small>
      </section>
    </aside>
    <section class="td-main" aria-label="Редактор на договора">
      <div class="td-tools">
        ${b('header','Добави шапка','head')}
        ${b('form','От формата','doc','td-compact')}
        <div class="td-gap"></div>
        ${b('undo','Отмени','undo','td-icon')}${b('redo','Повтори','redo','td-icon')}
        ${b('print','Печат / PDF','print','td-icon')}${b('expand','Цял екран','expand','td-icon')}
      </div>
      <div class="td-title">
        <input data-nodictate aria-label="Име на договора" placeholder="Име на договора" maxlength="512">
        <span class="td-count"></span>
      </div>
      <div class="td-scroll">
        <div class="td-paper"><img alt="Шапка на договора" hidden>
          <textarea data-nodictate aria-label="Редактор на документа" spellcheck="false" class="td-text" placeholder="Пиши директно тук, използвай формата или вмъкни образец."></textarea>
        </div>
      </div>
    </section>
  </div>
  <footer class="td-foot"><span role="status" aria-live="polite"></span><b></b></footer>
  <dialog class="td-modal" aria-labelledby="td-modal-name">
    <div class="td-hero"><strong id="td-modal-name"></strong>${b('cancel','Затвори прозореца','close','td-icon')}</div>
  <input hidden data-file="docs" type="file" multiple accept=".txt,.docx,.pdf,.md,.csv,image/jpeg,image/png,image/webp,image/heic,image/heif">
  <input hidden data-file="photo" type="file" accept="image/*">
  <input hidden data-file="camera" type="file" capture="environment" accept="image/*">
  <input hidden data-file="file" type="file" accept=".pdf,.docx,image/*">
    <div class="td-options"></div><div class="td-alert" role="status"></div>
  </dialog>`;

  let opening=false;
  async function open(host,opts={}){
    if(opening||document.getElementById('ted-draft')) return;
    opening=true;
    try {
      await w.ND.ready();
      if(opts.active&&!opts.active())return;
      if(!w.TedStore || !w.TedFiles) throw Error('Презареди страницата, за да се зареди целият редактор.');
      workspace(host,opts);
    } catch(e){w.ND.say(e.message || 'Редакторът не се зареди.');}
    finally{opening=false;}
  }
  function workspace(host,opts){
    const receipt=opts.section==='receipts', defaultName=receipt?'Нова разписка':'Нов договор';
    const initial=opts.initial;
    let lastSaved=null;
    const d=document.createElement('dialog');
    d.id='ted-draft'; d.setAttribute('aria-label','Нов договор');
    const inline=!!opts.inline;
    d.innerHTML=skeleton();
    d.classList.toggle('td-inline',inline);
    (inline?opts.inline:document.body).appendChild(d);
    const $=s=>d.querySelector(s), get=id=>$('[data-b="'+id+'"]'), field=id=>$('[data-file="'+id+'"]');
    const doc=$('.td-text'),copy=$('.td-copy'),prompt=$('.td-prompt'),name=$('.td-title input'),pic=$('.td-paper img');
    const modal=$('.td-modal'),options=$('.td-options'),warn=$('.td-alert'),log=$('.td-log'),chips=$('.td-files');
    const before=[],after=[],attachments=[];
    const caption=inline?'Документи':initial?.parentId?(receipt?'Разписка':'Договор'):defaultName;
    d.setAttribute('aria-label',caption);
    $('.td-top strong').lastChild.textContent=' '+caption;
    if(receipt){
      name.setAttribute('aria-label','Име на разписката');name.placeholder='Име на разписката';
      $('.td-main').setAttribute('aria-label','Редактор на разписката');
      $('.td-chat .td-hero span').textContent='Асистент за разписки';
    }
    const fromForm=!!host?.contractSnapshot;
    if(!fromForm){
      const f=get('form'); f.title='Избери клиент';f.setAttribute('aria-label','Избери клиент');
      f.querySelector('span').textContent='Клиент';
      doc.placeholder=receipt?'Въведи текста на разписката…':'Пиши тук или постави готов текст…';
    }
    let header='',meta={kind:receipt?'receipt':'custom'},parentId='',clean,revision=0,job='',turn=0,rec=null,stream=null,stopTimer,pending=null;
    let deed=null,preOther=null;
    let sheet=null,panel=null,ro=null,wide=false,closed=false;
    const snapshot=()=>({text:doc.value,title:name.value,header,meta,parentId,sheet,deed,preOther});
    const pendingChanges=()=>!!(dirty()&&!panel?.pristine()||prompt.value.trim()||attachments.length||panel?.attached()||job);
    function dirty(){return !!clean&&(clean.text!==doc.value||clean.title!==name.value||clean.header!==header||clean.meta!==meta||clean.deed!==deed);}
    function status(text,error=false){
      const el=$('.td-foot span');el.textContent=text;el.classList.toggle('td-error',error);
    }
    function refresh(){
      if(panel){
        panel.refresh(!!job);
        get('identity').disabled=!!job;
        for(const button of d.querySelectorAll('[data-destination]'))button.disabled=!!job;
      }
      get('undo').disabled=!before.length||!!job;
      get('redo').disabled=!after.length||!!job;
      get('save').disabled=!!job||!doc.value.trim()||!dirty();
      for(const id of ['sample','chat','attach','form','header','library','mic','send','print']){
        if(!get(id))continue;
        get(id).disabled=!!job&&!(id==='mic'&&job==='record');
      }
      get('print').disabled=!!job||!doc.value.trim()||!!panel?.invalidDeposit();
      get('send').disabled=!!job||!prompt.value.trim();
      doc.readOnly=copy.readOnly=name.readOnly=['save','load','identity','template'].includes(job);
      prompt.readOnly=job==='send';
      get('header').querySelector('span').textContent=header?'Шапка':'Добави шапка';
      $('.td-foot b').textContent=dirty()?'Незаписани промени':parentId?'Запазено':'Чернова';
      $('.td-count').textContent=doc.value.length.toLocaleString('bg-BG')+' знака';
      const link=meta.client||meta.seller||meta.prop_code;
      if(link) $('.td-count').textContent=link+' · '+$('.td-count').textContent;
    }
    function setJob(key,msg){job=key;refresh();if(msg)status(msg);}
    function size(){
      if(!d.isConnected||doc.hidden)return;
      const sc=$('.td-scroll'), pos=sc.scrollTop;
      doc.style.height='1px';doc.style.height=Math.max(210,doc.scrollHeight+3)+'px';
      sc.scrollTop=pos;
    }
    function resize(){w.requestAnimationFrame(size);}
    function paint(state,scroll=true){
      doc.value=copy.value=state.text;name.value=state.title;header=state.header;meta=state.meta;
      sheet=state.sheet&&w.DocForms?.text(state.sheet)===state.text?state.sheet:null;
      deed=meta.kind==='pre'?state.deed||null:null;
      preOther=sheet?.kind==='pre'?state.preOther||null:null;
      parentId=state.parentId||'';
      if(panel)panel.draw();
      pic.hidden=!header;
      if(header) pic.src=header;else pic.removeAttribute('src');
      revision++;refresh();size();
      if(scroll) $('.td-scroll').scrollTop=0;
    }
    function remember(s){
      before.push(s);if(before.length>35)before.shift();after.length=0;
    }
    function commit(changes,notice,scroll=true){
      const prev=snapshot();remember(prev);paint({...prev,...changes},scroll);status(notice);
    }
    let previous=null;
    for(const input of [doc,copy,name]){
      input.addEventListener('beforeinput',()=>{previous=snapshot();});
      input.addEventListener('input',()=>{
        if(previous)remember(previous);previous=null;
        if(sheet&&input!==name){sheet=null;panel?.draw();}
        if(input===copy)doc.value=copy.value;
        if(input===doc)copy.value=doc.value;
        revision++;refresh();size();
        if(input===copy){
          const sc=$('.td-scroll');
          sc.scrollTop=(sc.scrollHeight-sc.clientHeight)*(copy.scrollTop/Math.max(1,copy.scrollHeight-copy.clientHeight));
        }
        status(job==='send'?'Текстът се промени. Отговорът няма да го замени.':'');
      });
      input.addEventListener('keydown',e=>{
        if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='z'){
          e.preventDefault();get(e.shiftKey?'redo':'undo').click();
        }
      });
    }
    function historyStep(reverse){
      const source=reverse?after:before,dest=reverse?before:after;
      if(!source.length||job)return;
      dest.push(snapshot());paint(source.pop(),false);status(reverse?'Промяната е повторена.':'Последната промяна е отменена.');
    }
    function bubble(text,mine=false){
      const p=document.createElement('p');p.className=mine?'td-user':'td-answer';p.textContent=text;
      log.appendChild(p);log.scrollTop=log.scrollHeight;
    }
    function switchMode(asSample){
      const identity=asSample==='identity'&&!!panel;
      $('.td-chat').hidden=!!asSample;$('.td-sample').hidden=asSample!==true;
      get('sample').setAttribute('aria-pressed',String(asSample===true));get('chat').setAttribute('aria-pressed',String(!asSample));
      if(panel){
        panel.card.hidden=!identity;
        panel.closeMenus();
        get('identity').setAttribute('aria-pressed',String(identity));
        if(identity&&d.classList.contains('td-expanded'))actions.expand();
      }
      if(asSample===true){copy.value=doc.value;copy.focus({preventScroll:true});if(sheet)copy.setSelectionRange(0,0);else copy.select();}
      resize();
    }
    function popup(title,body,kind){
      modal.dataset.panel=kind;$('#td-modal-name').textContent=title;options.innerHTML=body;
      warn.textContent='';if(!modal.open)modal.showModal();
    }
    let destination='';
    function close(next){
      destination=typeof next==='string'?next:'';
      if(job==='save'){status('Изчакай потвърждение за записа.');return;}
      if(pendingChanges()){
        popup('Затваряне','<p>Ако затвориш, ще загубиш незаписаните промени и прикачените файлове.</p>'+b('continue','Продължи редакцията','pen')+b('discard','Затвори без запис','close'),'discard');
      }else destroy();
    }
    function beforeLeave(e){if(pendingChanges()){e.preventDefault();e.returnValue='';}}
    function destroy(){
      if(closed)return;
      closed=true;turn++;if(pending)pending.abort();stopRecording();
      ro?.disconnect();panel?.destroy();
      w.removeEventListener('beforeunload',beforeLeave);w.removeEventListener('resize',adjust);
      if(w.visualViewport)w.visualViewport.removeEventListener('resize',adjust);
      if(modal.open)modal.close();d.close();d.remove();
      document.documentElement.classList.remove('td-lock');
      opts.onClose?.(lastSaved,destination);
    }
    async function save(){
      if(job||!dirty()||!doc.value.trim())return;
      if(panel?.invalidDeposit()){status('Провери сумата на депозита преди запис.',true);return;}
      setJob('save','Записвам в регистъра…');
      try{
        const data=snapshot();data.title=data.title.trim()||defaultName;
        const row=await w.TedStore.save(data);
        deed=row.fields?.deed||null;preOther=null;
        parentId=row.id;name.value=data.title;clean=snapshot();lastSaved=row;opts.onSaved?.(row);
        status(row.warning||'Записано в „'+(w.TedStore.section(row)==='receipts'?'Разписки':'Договори')+'“.',!!row.warning);
      }catch(e){status(e.message||'Записът не е потвърден. Текстът остава отворен.',true);}
      finally{setJob('');}
    }
    function print(){
      if(panel?.invalidDeposit())throw Error('Провери сумата на депозита преди печат.');
      const html=w.TedStore.html(snapshot()),page=w.open('','_blank');
      if(!page)throw Error('Разреши изскачащите прозорци за печат.');
      page.opener=null;page.document.open();page.document.write(html);page.document.close();
      Promise.all(Array.from(page.document.images,i=>i.decode().catch(()=>{}))).then(()=>{page.focus();page.print();});
    }
    async function library(){
      popup('Запазени версии','<p>Зареждам…</p>','library');
      const rows=await w.TedStore.list(receipt?'receipts':'contracts');
      if(!modal.open||modal.dataset.panel!=='library') return;
      options.textContent=rows.length?'':'Няма запазени документи в този раздел.';
      for(const r of rows){
        const el=document.createElement('button');el.type='button';
        const heading=document.createElement('b'),date=document.createElement('small');
        heading.textContent=r.title;date.textContent=new Date(r.at).toLocaleString('bg-BG');
        el.append(heading,date);
        el.onclick=async()=>{
          if(job)return;
          if(dirty()||attachments.length||prompt.value.trim()){
            warn.textContent='Запази промените и изчисти приложенията и указанието, преди да отвориш друга версия.';return;
          }
          setJob('load','Зареждам договора…');
          const ticket=++turn;
          try{
            const restored=await w.TedStore.load(r);
            if(!d.isConnected||!modal.open||turn!==ticket||modal.dataset.panel!=='library')return;
            before.length=after.length=0;parentId=restored.parentId;paint(restored);
            clean=snapshot();log.textContent='';bubble('Версията е отворена. Какво да променя?');
            modal.close();switchMode(restored.sheet?.kind==='pre'?'identity':false);status('При запис предишната версия се запазва.');
          }catch(e){warn.textContent=e.message;status('Документът не е сменен.',true);}
          finally{setJob('');}
        };options.appendChild(el);
      }
    }
    async function importForm(){
      if(!fromForm){
        popup('Свържи с клиент','<p>Зареждане…</p>','client');
        const clients=await w.ND.load('clients');
        if(!modal.open||modal.dataset.panel!=='client')return;
        const select=document.createElement('select');select.setAttribute('aria-label','Клиент');
        select.add(new Option('Без връзка с клиент',''));
        clients.sort((a,b)=>String(a.name).localeCompare(String(b.name),'bg')).forEach(c=>{
          select.add(new Option((c.num?'К#'+c.num+' · ':'')+(c.name||'Без име'),c.id));
        });
        select.value=meta.client_id||'';
        options.innerHTML='<p>При запис новата версия ще се добави и в документите на избрания клиент.</p>'+b('apply-client','Приложи','save');
        options.querySelector('p').after(select);
        get('apply-client').onclick=()=>{
          const c=clients.find(x=>x.id===select.value);
          const change={...meta,client_id:c?.id||'',client:c?.name||''};
          if(!c)change.seller_id='';
          commit({meta:change},c?'Избран клиент • '+c.name:'Без прикачване към клиент.',false);
          modal.close();
        };return;
      }
      if(!host.contractSnapshot)throw Error('Формата още се зарежда. Опитай пак след малко.');
      const item=host.contractSnapshot();
      popup('От формата','<p></p><small>Полетата от страницата ще станат редактируем текст. Можеш да отмениш промяната.</small>'+b('use','Използвай текста','doc'),'form');
      options.querySelector('p').textContent=[item.title,item.meta.client,item.meta.prop_code].filter(Boolean).join(' · ');
      get('use').onclick=()=>{
        commit({...item,deed:null,preOther:null},'Текстът е зареден. Провери попълнените полета преди запис.');
        modal.close();
      };
    }
    // Приложенията остават само в редактора до изрично изпращане.
    function showFiles(){
      chips.textContent='';
      for(const file of attachments){
        const el=document.createElement('button');
        el.type='button';el.textContent=file.name+' ×';
        el.setAttribute('aria-label','Премахни '+file.name);
        el.onclick=()=>{
          if(job)return;
          const i=attachments.indexOf(file);
          if(i!==-1)attachments.splice(i,1);
          showFiles();refresh();status('');
        };
        chips.appendChild(el);
      }
    }
    function clearFiles(){attachments.length=0;showFiles();}
    function asBase64(blob){
      return new Promise((resolve,reject)=>{
        const reader=new FileReader();
        reader.onload=()=>resolve(String(reader.result).split(',')[1]);
        reader.onerror=reader.onabort=()=>reject(Error('Не мога да прочета файла.'));
        reader.readAsDataURL(blob);
      });
    }
    async function attach(files){
      if(job||!files.length)return;
      const ticket=++turn,list=attachments.slice();
      setJob('attach','Подготвям приложенията…');
      try{
        for(const file of files){
          if(!file.size||file.size>20*1024*1024)throw Error('Избери непразен файл до 20 MB.');
          const name=file.name;
          if(file.type==='application/pdf'||/\.pdf$/i.test(name)){
            const used=list.reduce((n,f)=>n+(f.data||'').length,0);
            if(used+4*Math.ceil(file.size/3)<=3600000&&list.filter(f=>f.data).length<3){
              list.push({name,mime:'application/pdf',data:await asBase64(file)});
            }else list.push({name:name+' (само текст)',text:await w.TedFiles.read(file)});
          }else if(/^image\//.test(file.type)||/\.(jpe?g|png|webp|heic|heif)$/i.test(name)){
            const jpeg=await w.TedFiles.header(file,{percent:100});
            list.push({name,mime:'image/jpeg',data:jpeg.split(',')[1]});
          }else list.push({name,text:await w.TedFiles.read(file)});
          if(turn!==ticket||!d.isConnected)return;
          if(list.filter(f=>f.data).length>3||list.reduce((n,f)=>n+(f.data||'').length,0)>3600000)
            throw Error('Избери до 3 снимки или PDF с общ размер до 2,7 MB.');
          if(list.filter(f=>f.text).length>20||list.reduce((n,f)=>n+(f.text||'').length,0)>60000)
            throw Error('Избери до 20 текстови документа с общо до 60 000 знака.');
        }
        attachments.splice(0,attachments.length,...list);showFiles();
        status('Приложенията ще бъдат изпратени само с указанието.');
      }catch(e){if(turn===ticket)status(e.message||'Файлът не беше добавен.',true);}
      finally{if(turn===ticket)setJob('');}
    }
    async function request(url,body,ticket){
      if(ticket!==turn||!d.isConnected)throw Error('Заявката е прекратена.');
      const abort=new AbortController();pending=abort;
      const timer=setTimeout(()=>abort.abort(),body.action==='contract_identity'?52000:90000);
      try{
        const token=await w.ND.token();
        if(ticket!==turn||!d.isConnected||abort.signal.aborted)throw Error('Заявката е прекратена.');
        if(!token)throw Error('Влез отново в CRM.');
        const response=await fetch(url,{method:'POST',signal:abort.signal,headers:{
          'Content-Type':'application/json',Authorization:'Bearer '+token
        },body:JSON.stringify(body)}).catch(e=>{
          if(!abort.signal.aborted&&e instanceof TypeError)
            throw Object.assign(Error('Връзката прекъсна. Опитай отново.'),{status:0});
          throw e;
        });
        const result=await response.json().catch(()=>null);
        if(!response.ok||!result||!result.ok)
          throw Object.assign(Error(response.status===401?'Влез отново в CRM.':result&&result.error||'Услугата не отговори. Опитай отново.'),{status:response.status});
        return result;
      }catch(e){
        if(abort.signal.aborted)throw Object.assign(Error('Времето за отговор изтече. Опитай отново.'),{status:408});
        throw e;
      }finally{clearTimeout(timer);if(pending===abort)pending=null;}
    }
    function stopRecording(){
      clearTimeout(stopTimer);
      if(rec){
        rec.onstop=rec.ondataavailable=rec.onerror=null;
        if(rec.state==='recording')try{rec.stop();}catch(_){}
      }
      if(stream)stream.getTracks().forEach(t=>t.stop());
      stream=rec=null;
      const key=get('mic');key.setAttribute('aria-pressed','false');
      key.title='Диктувай';key.setAttribute('aria-label',key.title);
      key.innerHTML=icon('mic')+'<span>Диктувай</span>';
    }
    async function mic(){
      if(job==='record'&&rec){
        if(rec.state==='recording')rec.stop();
        return;
      }
      if(job)return;
      if(!navigator.mediaDevices||!navigator.mediaDevices.getUserMedia||!w.MediaRecorder){
        status('В този браузър използвай диктовката на клавиатурата.',true);return;
      }
      const ticket=++turn;
      setJob('permission','Разреши достъпа до микрофона…');
      try{
        const audio=await navigator.mediaDevices.getUserMedia({audio:true});
        if(ticket!==turn||!d.isConnected){audio.getTracks().forEach(t=>t.stop());return;}
        stream=audio;
        const type=['audio/webm;codecs=opus','audio/mp4','audio/webm'].find(t=>w.MediaRecorder.isTypeSupported&&w.MediaRecorder.isTypeSupported(t));
        const recorder=rec=new w.MediaRecorder(stream,{...(type?{mimeType:type}:{}),audioBitsPerSecond:64000});
        const chunks=[];
        recorder.ondataavailable=e=>{if(e.data&&e.data.size)chunks.push(e.data);};
        recorder.onerror=()=>{if(ticket===turn){stopRecording();setJob('');status('Записът беше прекъснат.',true);}};
        recorder.onstop=async()=>{
          if(ticket!==turn)return;
          stopRecording();setJob('transcribe','Разпознавам диктовката…');
          try{
            const mime=(recorder.mimeType||type||chunks[0]?.type||'audio/webm').split(';')[0];
            const blob=new Blob(chunks,{type:mime});
            if(!blob.size||blob.size>3000000)throw Error('Няма четим запис или е прекалено голям. Опитай с кратко съобщение.');
            const result=await request('/api/transcribe',{mime,data:await asBase64(blob)},ticket);
            if(ticket!==turn||!d.isConnected)return;
            if(typeof result.text!=='string'||!result.text.trim())throw Error('Не чух ясно. Опитай отново.');
            const at=prompt.selectionEnd??prompt.value.length;
            prompt.setRangeText((at&&!/\s/.test(prompt.value[at-1])?' ':'')+result.text,at,at,'end');
            status('Провери разпознатия текст и натисни „Изпрати“.');
          }catch(e){if(ticket===turn)status(e.message||'Диктовката не беше разпозната.',true);}
          finally{if(ticket===turn)setJob('');}
        };
        recorder.start();setJob('record','Записвам. Натисни отново за разпознаване на гласа.');
        const key=get('mic');key.setAttribute('aria-pressed','true');
        key.title='Спри и разпознай';key.setAttribute('aria-label',key.title);
        key.innerHTML=icon('stop')+'<span>Спри</span>';
        stopTimer=setTimeout(()=>{if(turn===ticket&&recorder.state==='recording')recorder.stop();},90000);
      }catch(e){if(ticket===turn){stopRecording();setJob('');status('Провери разрешението за микрофона или използвай диктовката на клавиатурата.',true);}}
    }
    function literalPoint(text){
      const point=/^[ \t]*(?:\d+(?:\.\d+)*[.)]|[•●▪*–—-])[ \t]+/;
      return point.test(text)&&!text.trim().endsWith('?')&&
        !/^(?:моля|добави|вмъкни|напиши|промени|смени|замени|махни|изтрий|премахни|поправи|коригирай|пренапиши|редактирай|направи|провери|допълни|анализирай|прочети|обясни)(?:[,\s]|$)/im.test(text.replace(/^[ \t]*(?:\d+(?:\.\d+)*[.)]|[•●▪*–—-])[ \t]+/gm,''));
    }
    function insertPoint(source,point){
      const signature=/^[ \t]*(?:подписи?(?:[ \t]+на[ \t]+страните)?|за[ \t]+страните|продавач[и]?|купувач[и]?|наемател[и]?|наемодател[и]?|възложител|изпълнител|посредник|доверител)[ \t]*(?::[ \t]*)?(?:[._…]{2,}|$)/gim;
      const matches=Array.from(source.matchAll(signature));
      const block=matches.find(m=>/^\s*подпис/i.test(m[0]))||matches.find(m=>m.index>0&&/[:._…]/.test(m[0]))||matches.find(m=>m.index>source.length*.5);
      const at=block?block.index:source.length;
      const left=source.slice(0,at), right=source.slice(at);
      return left+(left&&!left.endsWith('\n')?'\n':'')+point+(right&&!point.endsWith('\n')?'\n':'')+right;
    }
    function applyPatches(source,patches){
      const invalid=()=>{throw Error('Няма еднозначна промяна. Маркирай точното място и опитай отново.');};
      if(!Array.isArray(patches)||patches.length>150||
          (patches.length>20&&patches.some(p=>!Number.isInteger(p?.start))))invalid();
      const edits=patches.map(p=>{
        if(!p||!['append','replace','before','after'].includes(p.op)||typeof p.anchor!=='string'||typeof p.text!=='string')invalid();
        const {op,anchor,text}=p;
        if(op==='append'?anchor!=='':!anchor.trim())invalid();
        const indexed=p.start!==undefined;
        if(indexed&&(op!=='replace'||!Number.isInteger(p.start)||p.start<0||!source.startsWith(anchor,p.start)))invalid();
        const start=op==='append'?source.length:indexed?p.start:source.indexOf(anchor),end=start+anchor.length;
        if(start<0||(anchor&&!indexed&&source.lastIndexOf(anchor)!==start))invalid();
        const at=op==='after'?end:start;
        return {start,end,at,until:op==='replace'?end:at,text};
      }).sort((a,b)=>b.at-a.at);
      let value=source;
      for(let i=0;i<edits.length;i++){
        const e=edits[i];
        if(i&&(e.at===edits[i-1].at||e.end>edits[i-1].start))invalid();
        value=value.slice(0,e.at)+e.text+value.slice(e.until);
      }
      return value;
    }
    async function send(){
      if(job||!prompt.value.trim())return;
      const instruction=prompt.value,source=doc.value,version=revision,ticket=++turn;
      const selectionStart=doc.selectionStart,selection=source.slice(selectionStart,doc.selectionEnd);
      const literal=!attachments.length&&literalPoint(instruction);
      setJob('send',literal?'Вмъквам подточката…':'Маршал чете текущата версия…');
      try{
        let text,message,retainSources=false,updated=null;
        if(literal){
          text=insertPoint(source,instruction);
          message='Подточката е вмъкната дословно.';
        }else{
          if(source.length>100000||instruction.length>8000)throw Error('Избери текст до 100 000 знака и указание до 8 000 знака.');
          const files=attachments.filter(f=>f.data).map(({mime,data})=>({mime,data}));
          const references=attachments.filter(f=>f.text).map(({name,text})=>({name,text}));
          const result=await request('/api/assistant',{action:'contract_edit',editVersion:2,document:source,instruction,selection,selectionStart,files,references},ticket);
          if(ticket!==turn||!d.isConnected)return;
          if(version!==revision||source!==doc.value)throw Error('Документът беше променен. Изпрати указанието за новата версия.');
          text=applyPatches(source,result.patches);
          if(result.formatted!==undefined){
            if(typeof result.formatted!=='string'||result.formatted.replace(/\s/g,'')!==text.replace(/\s/g,'')){
              throw Error('Текстът след оформяне се различава. Черновата е запазена без промяна.');
            }
            text=result.formatted;
          }
          updated=w.DocForms?.applied(sheet,result.patches,text)||null;
          message=result.message;
          retainSources=!!result.retainSources;
        }
        if(text.length>100000&&!literal)throw Error('Промяната надхвърля 100 000 знака.');
        if(text===source){bubble(message||'Уточни какво да променя.');status('Документът е непроменен.');return;}
        commit({text,sheet:updated},'Провери промяната преди запис. Можеш да я отмениш.',false);
        bubble(instruction,true);bubble(message||'Промяната е нанесена.');prompt.value='';if(!retainSources)clearFiles();
        let pos=0;while(pos<source.length&&source[pos]===text[pos])pos++;
        const sc=$('.td-scroll');
        sc.scrollTop=Math.max(0,doc.offsetTop-$('.td-paper').offsetTop+doc.scrollHeight*pos/Math.max(1,text.length)-sc.clientHeight/3);
      }catch(e){if(ticket===turn)status(e.message||'Маршал не отговори. Изпрати указанието отново.',true);}
      finally{if(ticket===turn)setJob('');}
    }
    prompt.addEventListener('input',refresh);
    prompt.addEventListener('keydown',e=>{
      if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing&&e.keyCode!==229){
        e.preventDefault();if(!e.repeat)send();
      }
    });

    const choices=[
      ['photo','От галерията','Снимка от устройството'],
      ['camera','Снимай сега','Използвай камерата'],
      ['file','От файлове','PDF, DOCX или изображение']
    ];
    function picker(isHeader){
      const ids=isHeader?['25','26','27']:['22','23','24'];
      let choice='file';
      popup(isHeader?(header?'Шапка на договора':'Добави шапка'):'Прикачи към Маршал',
        '<div class="td-choices" role="group" aria-label="Източник">'+choices.map(([id,note,desc],i)=>
          `<button type="button" data-choice="${id}" aria-pressed="${choice===id}"><img alt="" src="assets/agreements/${ids[i]}.webp"><span>${note}<small>${!isHeader&&id==='file'?'Документи, текст и снимки':desc}</small></span><i></i></button>`).join('')+
        '</div>'+b('next','Продължи','send')+(isHeader&&header?b('clear','Премахни шапката','close'):''),isHeader?'header':'attach');
      const list=options.querySelectorAll('[data-choice]');
      list.forEach(el=>{el.onclick=()=>{
        choice=el.dataset.choice;list.forEach(x=>x.setAttribute('aria-pressed',String(x===el)));
      };});
      get('next').onclick=()=>{
        const input=field(!isHeader&&choice==='file'?'docs':choice);
        input.dataset.kind=isHeader?'header':'docs';input.multiple=!isHeader&&choice!=='camera';
        input.value='';input.click();
      };
      if(get('clear'))get('clear').onclick=()=>{commit({header:''},'Шапката е премахната.');modal.close();};
    }
    function preview(file){
      let seq=0,src='';
      const pdf=/\.pdf$/i.test(file.name)||file.type==='application/pdf';
      popup('Преглед на шапката',
        '<div class="td-crop"><img alt="Преглед на шапката" hidden><label>Част от горния край <output></output><input type="range" min="1" max="100" step="1" value="'+(pdf?20:100)+'"></label></div>'+
        b('insert','Постави шапката','head')+b('back','Назад','undo'),'crop');
      const range=options.querySelector('input'),out=options.querySelector('output'),image=options.querySelector('img'),ok=get('insert');
      let timer;
      function update(wait){
        const index=++seq,pct=Number(range.value);out.textContent=pct+'%';
        clearTimeout(timer);ok.disabled=true;warn.textContent='Подготвям прегледа…';
        timer=setTimeout(async()=>{
          try{
            const data=await w.TedFiles.header(file,{percent:pct});
            if(!ok.isConnected||index!==seq||!modal.open)return;
            src=data;image.src=data;image.hidden=false;ok.disabled=false;warn.textContent='';
          }catch(e){if(index===seq&&ok.isConnected)warn.textContent=e.message||'Файлът не се отвори.';}
        },wait);
      }
      range.oninput=()=>update(160);get('back').onclick=()=>picker(true);
      ok.onclick=()=>{if(src){modal.close();commit({header:src},'Шапката е поставена над текста.');}};
      update(0);
    }
    for(const id of ['photo','camera','file','docs']){
      const f=field(id);
      f.addEventListener('change',()=>{
        const files=Array.from(f.files||[]);f.value='';if(!files.length)return;
        if(f.dataset.kind==='header')preview(files[0]);
        else{if(modal.open)modal.close();attach(files);}
      });
    }
    function adjust(){
      if(inline&&!wide&&d.isConnected){
        const zoom=opts.inline.getBoundingClientRect().width/Math.max(1,opts.inline.offsetWidth);
        if(zoom>0.1&&zoom<4)d.style.zoom=String(1/zoom);
        const stage=document.getElementById('stage');
        const top=d.getBoundingClientRect().top+(stage?.scrollTop||0);
        const dock=document.getElementById('dock')?.getBoundingClientRect();
        const bottom=dock&&dock.width>innerWidth*.58&&dock.height&&dock.top>0?Math.min(innerHeight,dock.top):innerHeight;
        d.style.setProperty('--td-available',Math.max(innerWidth<680?590:525,bottom-top-8)+'px');
      }
      const viewport=w.visualViewport;
      if(viewport&&viewport.scale===1){
        d.style.setProperty('--td-height',viewport.height+'px');
        d.style.setProperty('--td-top',viewport.offsetTop+'px');
      }
      resize();
    }
    const actions={
      identity:()=>switchMode('identity'),chat:()=>switchMode(false),sample:()=>switchMode(true), save, library, print, form:importForm, mic, send,
      undo:()=>historyStep(false),redo:()=>historyStep(true),exit:close,cancel:()=>modal.close(),
      header:()=>picker(true),attach:()=>picker(false),discard:destroy,continue:()=>modal.close(),
      expand:()=>{const show=d.classList.toggle('td-expanded');const label=show?'Към двата панела':inline?'Скрий страничния панел':'Цял екран';
        get('expand').setAttribute('aria-pressed',String(show));get('expand').setAttribute('aria-label',label);
        get('expand').title=label;resize();}
    };
    d.addEventListener('click',async e=>{
      const key=e.target.closest('[data-b]')?.dataset.b;
      if(!Object.prototype.hasOwnProperty.call(actions,key))return;
      try{await actions[key]();}catch(ex){
        const err=ex.message||'Операцията е прекъсната. Опитай пак.';
        if(modal.open){warn.textContent=err;options.querySelector('p')?.remove();}else status(err,true);
      }
    });
    d.addEventListener('cancel',e=>{if(e.target===d){e.preventDefault();close();}});
    modal.addEventListener('close',()=>{if(!modal.open)options.textContent='';});
    d.addEventListener('keydown',e=>{
      if(!modal.open&&!d.querySelector('dialog[open]')&&(e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='s'){
        e.preventDefault();get('save').click();
      }
    });
    w.addEventListener('resize',adjust);
    d.addEventListener('cancel',e=>{
      if(e.target===d&&wide){e.preventDefault();e.stopImmediatePropagation();get('screen').click();}
    },true);
    w.addEventListener('beforeunload',beforeLeave);
    if(w.visualViewport)w.visualViewport.addEventListener('resize',adjust);
    if(w.ContractPanel&&w.DocForms){
      d.classList.add('td-has-forms');
      $('.td-aside nav').insertAdjacentHTML('afterbegin',b('identity','Лична карта','doc'));
      get('sample').querySelector('span').textContent='Текст';
      get('sample').setAttribute('aria-label','Редактирай текста или постави образец');
      $('.td-sample .td-hero strong').textContent='Свободен текст';
      $('.td-sample .td-hero span').textContent='Постави образец или редактирай';
      $('.td-sample small').textContent='При ръчна промяна на основния текст листът преминава към свободна редакция. Избери „Отмени“, за да върнеш полетата.';
      panel=w.ContractPanel.attach(d,{
        snapshot,commit,status,print,undo:historyStep,current:()=>sheet,scanning:()=>job==='identity',
        valid:ticket=>ticket===turn&&d.isConnected,request:(body,ticket)=>request('/api/assistant',body,ticket),
        identity:()=>switchMode('identity'),
        edit(updated,record){
          if(record)remember(snapshot());
          sheet=updated;doc.value=copy.value=w.DocForms.text(sheet);revision++;refresh();status('');
        },
        async run(key,title,fn,error){
          if(job)return;
          const id=++turn;
          setJob(key,title);
          try{await fn(id);}catch(e){
            if(id!==turn||!d.isConnected)return;
            const msg=e.name==='TypeError'?'Провери връзката и опитай отново. Текстът е запазен.':e.message||'Неуспешна операция.';
            error(msg);status(msg,true);
          }finally{if(id===turn)setJob('');}
        }
      });
    }
    if(inline){
      const top=$('.td-top');
      get('library').remove();
      get('exit').remove();
      get('expand').title='Скрий страничния панел';
      get('expand').setAttribute('aria-label','Скрий страничния панел');
      get('expand').querySelector('svg path').setAttribute('d','M3 4H21V20H3ZM9 4V20');

      top.querySelector('strong').remove();
      top.insertAdjacentHTML('afterbegin',[
        ['archive','Архив','folder'],['generator','От CRM','form'],['translations','Превод','doc']
      ].map(([to,title,key])=>b(to,title,key==='form'?'doc':key,'td-switch').replace('data-b=','data-destination=')).join('')+'<div class="td-gap"></div>');
      top.querySelectorAll('[data-destination]').forEach(btn=>{btn.onclick=()=>close(btn.dataset.destination);});
      top.insertAdjacentHTML('beforeend',b('screen','Цял екран','expand','td-icon'));
      get('screen').onclick=()=>{
        wide=!wide;d.close();
        d.classList.toggle('td-inline',!wide);
        document.documentElement.classList.toggle('td-lock',wide);
        get('screen').setAttribute('aria-pressed',String(wide));
        const title=wide?'Към страницата':'Цял екран';
        get('screen').title=title;get('screen').setAttribute('aria-label',title);
        if(wide){d.style.zoom='';document.body.appendChild(d);d.showModal();}
        else{opts.inline.appendChild(d);d.open=true;}
        adjust();
      };
      if(w.ResizeObserver){ro=new ResizeObserver(()=>adjust());ro.observe(opts.inline);
        for(const target of [document.querySelector('.top'),document.getElementById('dock'),document.getElementById('stage')])if(target)ro.observe(target);
        requestAnimationFrame(adjust);}
      d.open=true;
    }else{
      document.documentElement.classList.add('td-lock');
      d.showModal();
    }
    pic.onload=resize;clean=snapshot();switchMode(panel&&(inline||initial?.sheet||opts.writing&&!initial)?'identity':false);refresh();adjust();
    bubble('Вмъкни образец или зареди попълнената форма. Изпрати номерирана подточка за дословно добавяне или ми кажи какво да редактирам.');
    if(initial){
      parentId=initial.parentId||'';
      paint({...snapshot(),...initial,header:initial.header||''});
      if(!opts.unsaved)clean=snapshot();
      refresh();
    }
    if(opts.writing&&!inline&&!(panel&&(!initial||initial.sheet))){
      actions.expand();
      get('expand').title='Покажи Маршал и образците';get('expand').setAttribute('aria-label','Покажи Маршал и образците');
      doc.focus({preventScroll:true});
    }
    if(!fromForm)log.lastElementChild.textContent='Вмъкни образец или напиши какъв текст да подготвя. Можеш да прикачиш файл или да диктуваш.';
    status(inline?'Избери „Създай“ или пиши директно върху листа.':initial&&opts.unsaved?'„Запази“ създава отделна текстова версия. Оригиналът се запазва.':initial?'Промените се записват като нова версия.':receipt?'Прегледай разписката преди запис.':'Прегледай договора преди запис.');
  }
  w.TedDraft=Object.freeze({open});
})(window);
