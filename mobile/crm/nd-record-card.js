/* Обща рамка на отворените досиета по образеца на картата на имот.
   Чете актуалния запис от съответния изглед. Редакцията остава в неговия контролер. */
(() => {
  'use strict';
  const page = location.pathname.match(/\/crm-([a-z]+)\.html$/)?.[1];
  const q = (root,sel) => root?.querySelector(sel) ?? null;
  const all = (root,sel) => Array.from(root?.querySelectorAll(sel) ?? []);
  const txt = el => (el?.textContent || '').replace(/\s+/g,' ').trim();
  const el = (kind,cls,value) => {
    const node = document.createElement(kind);
    node.className = cls;
    if (value != null) node.textContent = String(value);
    return node;
  };
  const shapes = {
    home:'M2 11 12 3l10 8M5 10v11h5v-6h4v6h5V10',
    user:'M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 21v-2a6 5 0 0 1 6-5h4a6 5 0 0 1 6 5v2',
    users:'M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM2 21v-2q0-5 7-5t7 5v2M17 4q6 3 0 6m1 5q4 1 4 6',
    calendar:'M4 5h16q1 0 1 1v14q0 1-1 1H4q-1 0-1-1V6q0-1 1-1M7 3v4m10-4v4M3 10h18M8 14h1m5 0h1m-7 3h1',
    phone:'M4 3h4l2 5-3 2q2 5 7 7l2-3 5 2v4q0 2-4 1C10 20 4 14 3 7Q2 3 4 3Z',
    mail:'M3 5h18v14H3zM3 6l9 7 9-7',
    money:'M2 6h20v12H2zM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0ZM5 12h.2M19 12h-.2',
    building:'M3 21h18M5 21V3h10v18m0-12h5v12M8 7h1m2 0h1m-4 4h1m2 0h1m-4 4h1m2 0h1m-2 6v-3',
    info:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM12 11v6m0-10h.01',
    pin:'M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0ZM15 10a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
    tag:'M2 3h10l10 10-9 9L2 12ZM7 7h.5',
    chart:'M4 20v-6h3v6ZM10.5 20V4h3v16ZM17 20V9h3v11Z',
    edit:'M3 21l1-5L17 3q1-1 2 0l2 2q1 1 0 2L8 20ZM15 5l4 4',
    share:'M21 5a3 3 0 1 1-6 0 3 3 0 1 1 6 0ZM9 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0Zm12 7a3 3 0 1 1-6 0 3 3 0 1 1 6 0ZM9 11l6-5m0 12-6-5',
    archive:'M3 4h18v4H3zM5 8v12h14V8m-9 4h4',
    file:'M5 2h10l5 5v15H5zM14 2v6h6M9 12h7m-7 4h5',
    photo:'M3 4h18v16H3zM3 18l6-6 4 4 3-3 5 5M15 9h.1',
    note:'M4 3h16v13l-5 5H4zM8 8h8m-8 4h5m2 9v-5h5',
    key:'M21 8a6 6 0 0 1-8 6l-7 7H3v-4l7-7A6 6 0 1 1 21 8Zm-5-1h1',
    time:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM12 6v6l4 2',
    check:'M4 12l5 5L21 5',plus:'M4 12h16M12 4v16',close:'M5 5l14 14m0-14L5 19',
    full:'M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5',restore:'M8 3v5H3m13-5v5h5M8 21v-5H3m13 5v-5h5',
    left:'M15 5l-7 7 7 7',right:'M9 5l7 7-7 7',
    star:'M12 2l3 7 7 1-5 5 1 7-6-4-6 4 1-7-5-5 7-1Z',
    search:'M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0Zm-2 6 6 6',
    folder:'M2 5h8l2 3h10v12H2Z',
    briefcase:'M2 7h20v14H2zM8 7V3h8v4M2 12q10 3 20 0m-10 0v3',
    log:'M3 5v5h5M3 10a9 9 0 1 1 1 7m8-10v5l4 2',
    bank:'M2 9l10-6 10 6ZM6 12v6m6-6v6m6-6v6M3 21h18',
    handshake:'M2 6l5-1 3 2 4-2 8 3-2 9-4 2-3 2-9-6ZM10 7l-4 5q2 2 5-1l2-1 7 7M10 15l5 5m-2-7 5 5',
    chat:'M21 10q0 8-9 8H8l-5 3V10a9 7 0 0 1 18 0ZM8 10h.2m3.8 0h.2m3.8 0h.2',
    print:'M6 8V3h12v5M6 17H2V8h20v9h-4M6 14h12v7H6zM17 11h1',
    settings:'M3 6h3m4 0h11M3 12h10m4 0h4M3 18h5m4 0h9M6 4h4v4H6zm7 6h4v4h-4zm-5 6h4v4H8z',
    link:'M10 14l4-4M9 10l-4 4q-5 7 4 7l4-4m-2-10 4-4q9-2 6 6l-4 4',
    heart:'M12 21 3 12C-2 5 7 0 12 7c5-7 14-2 9 5Z',
    globe:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM2 12h20M12 2q-9 10 0 20 9-10 0-20Z',
    layers:'M2 7l10-5 10 5-10 5ZM2 12l10 5 10-5M2 17l10 5 10-5'
  };
  function icon(key) {
    const ns='http://www.w3.org/2000/svg', svg=document.createElementNS(ns,'svg');
    const path=document.createElementNS(ns,'path');
    svg.setAttribute('viewBox','0 0 24 24');
    svg.setAttribute('aria-hidden','true');
    svg.setAttribute('class','pc-icon');
    path.setAttribute('d',shapes[key] || shapes.info);
    svg.append(path);
    return svg;
  }
  function button(cls,label,key,handler,iconOnly=false) {
    const b=el('button',cls);
    b.type='button';
    b.append(icon(key));
    if (iconOnly) {
      b.setAttribute('aria-label',label);
      b.title=label;
    } else b.append(el('span','pc-label',label));
    b.addEventListener('click',e=>{ e.stopPropagation(); handler(); });
    return b;
  }
  function activate(target) {
    if (typeof target==='function') return target();
    if (!target?.isConnected) return;
    if (target.matches('a,button,input,select,summary,label,[role="button"],[role="tab"],[onclick]')) {
      if (!target.disabled) target.click();
    } else {
      target.scrollIntoView({block:'start',behavior:'instant'});
      const scroll=target.closest('[data-pc-card]');
      if (!scroll) return;
      const nav=q(scroll,'.pc-tabs');
      for (let p=scroll; p && p!==document.body; p=p.parentElement) {
        if (p.scrollHeight>p.clientHeight && /auto|scroll/.test(getComputedStyle(p).overflowY)) {
          if (nav && target.getBoundingClientRect().top<nav.getBoundingClientRect().bottom)
            p.scrollTop-=nav.offsetHeight+6;
          break;
        }
      }
    }
  }
  function photoUrl(s) {
    if (!s || typeof s!=='string') return '';
    try {
      const url=new URL(s,location.href);
      if (url.protocol==='https:' || url.origin===location.origin || /^data:image\/(?:png|webp|jpeg|gif|avif);/i.test(s)) return url.href;
    } catch {}
    return '';
  }
  function gallery(data,state) {
    const box=el('div','pc-gallery');
    const hero=el('div','pc-hero');
    const strip=el('div','pc-strip');
    const badges=el('div','pc-badges');
    for (const [k,v] of [['type',data.type],['status',data.status],['code',data.code]]) {
      if (v) badges.append(el('span','pc-'+k,v));
    }
    const photo=el('img','pc-photo');
    photo.alt='';
    photo.setAttribute('draggable','false');
    const counter=el('span','pc-count'), sources=data.images;
    let active=Math.max(0,sources.indexOf(state.photo));
    const fallback=new URL('assets/nd-card/office.webp',location.href).href;
    function swipe(node,moveBy) {
      let start;
      node.addEventListener('touchstart',e=>{
        start=e.touches.length===1 && !node.classList.contains('pc-fit') ? e.touches[0] : null;
      },{passive:true});
      node.addEventListener('touchend',e=>{
        if (!start || e.touches.length || !e.changedTouches.length) return;
        const dx=e.changedTouches[0].clientX-start.clientX, dy=e.changedTouches[0].clientY-start.clientY;
        start=null;
        if (Math.abs(dx)>45 && Math.abs(dx)>1.5*Math.abs(dy)) moveBy(dx<0?1:-1);
      },{passive:true});
    }
    function select(i) {
      active=(i+sources.length)%sources.length;
      state.photo=sources[active];
      photo.src=state.photo;
      const sample=/\/mobile\/crm\/assets\/(card-|nd-card\/|nd\/ph)/.test(photo.src);
      photo.alt=sample ? 'Илюстрация' : data.type+' · '+(active+1);
      counter.textContent=(active+1)+' / '+sources.length;
      if (sample && sources.length===1) counter.textContent+=' · Илюстрация';
      for (const [n,b] of Array.from(strip.children).entries()) b.setAttribute('aria-pressed',String(n===active));
      const b=strip.children[active];
      if (b) strip.scrollLeft=b.offsetLeft-(strip.clientWidth-b.offsetWidth)/2;
    }
    function enlarge() {
      const modal=el('dialog','pc-lightbox');
      const view=el('img','pc-view');
      view.src=photo.src; view.alt=photo.alt || data.title || data.type;
      view.addEventListener('click',()=>modal.classList.toggle('pc-fit'));
      const fit=button('pc-tool pc-fit-button','Размер на снимката','search',()=>modal.classList.toggle('pc-fit'),true);
      modal.append(fit);
      modal.addEventListener('keydown',e=>{
        if(e.key==='Escape') { e.stopPropagation(); e.preventDefault(); modal.close(); }
      });
      const quit=button('pc-tool pc-dismiss','Затвори снимката','close',()=>modal.close(),true);
      modal.setAttribute('aria-label','Преглед на снимка');
      modal.append(view,quit);
      if (sources.length>1) {
        const move=i=>{select(active+i);view.src=photo.src;view.alt=photo.alt;};
        swipe(modal,move);
        modal.append(button('pc-tool pc-prev','Предишна снимка','left',()=>move(-1),true),
          button('pc-tool pc-next','Следваща снимка','right',()=>move(1),true));
        modal.addEventListener('keydown',e=>{
          if (e.key==='ArrowLeft') move(-1);
          if (e.key==='ArrowRight') move(1);
        });
      }
      modal.addEventListener('click',e=>{if(e.target===modal)modal.close();});
      modal.addEventListener('close',()=>modal.remove(),{once:true});
      document.body.append(modal);
      modal.showModal();
    }
    for (const [i,url] of sources.entries()) {
      const b=el('button','pc-thumb');
      b.type='button';
      b.setAttribute('aria-label','Снимка '+(i+1));
      const img=el('img','pc-thumb-img');
      img.alt='';
      img.addEventListener('error',()=>{if(img.src!==fallback)img.src=fallback;});
      img.src=url;
      b.append(img);
      b.addEventListener('click',e=>{e.stopPropagation();select(i);});
      strip.append(b);
    }
    photo.addEventListener('error',()=>{if(photo.src!==fallback){photo.alt='Илюстрация';photo.src=fallback;counter.textContent='Илюстрация';}});
    select(active);
    photo.addEventListener('click',e=>{ e.stopPropagation(); enlarge(); });
    if (sources.length>1) swipe(hero,i=>select(active+i));
    hero.append(photo,badges,counter,button('pc-tool pc-zoom','Увеличи снимката','full',enlarge,true));
    if (sources.length>1) {
      hero.append(button('pc-tool pc-prev','Предишна снимка','left',()=>select(active-1),true),
        button('pc-tool pc-next','Следваща снимка','right',()=>select(active+1),true));
    }
    box.append(hero,strip);
    return box;
  }
  // A selected section uses the same content area as the overview. Never
  // clone a record, disconnect an editor or inspect a document / mail frame.
  const panes = {
    klienti:'.m-data,.m-prefs,.m-act',
    brokeri:'.bsec,.bm-prof',
    kompanii:'.od-c,.od-d,.v3-esec',
    naemi:'.nc-readout>.nc-zone,.nd-rdocs,.nd-rpay',
    sdelki:'.nc-readout>.nc-zone,.v4-top',
    kalendar:'#nr-event,#ev-brief',
    poshta:'.od-mail,.od-c,.od-d,.mail-records',
    dogovori:':scope>.dh-caption,:scope>.dh-paper,:scope>.dh-picture,:scope>.dh-pdf,:scope>.tr-archive',
    inquiry:'#nd-f-body>.ndg'
  };
  function resetPanes(mount) {
    for (const node of all(mount,'[data-pc-selected],[data-pc-inactive]')) {
      delete node.dataset.pcSelected;
      delete node.dataset.pcInactive;
    }
  }
  function showPane(state, item) {
    const {mount}=state;
    const selector=panes[mount.dataset.pcCard];
    if (!selector || page==='chat') return;
    resetPanes(mount);
    if (!item || item===state.data.tabs[0]) return;
    const target=item[4] || item[1];
    if (!(target instanceof Element) || target.matches('button,a')) return;
    const parts=all(mount,selector);
    const active=parts.find(el=>el.contains(target));
    if (!active || active.hidden) return;
    for (const part of parts) {
      if (part===active) part.dataset.pcSelected='';
      else part.dataset.pcInactive='';
    }
  }
  function render(state) {
    const d=state.data;
    const head=el('div','pc-head');
    head.addEventListener('click',e=>e.stopPropagation());
    const top=el('div','pc-top'), sum=el('div','pc-summary'), intro=el('div','pc-intro');
    const tools=el('div','pc-controls');
    const expanded=state.host.classList.contains('full') || document.documentElement.classList.contains('nc-detail-full');
    if (d.full) {
      const resize=button('pc-tool pc-full',expanded?'Възстанови размера':'На цял екран',
        expanded?'restore':'full',()=>activate(state.data.full),true);
      resize.setAttribute('aria-pressed',String(expanded));
      tools.append(resize);
    }
    tools.append(button('pc-tool pc-close','Затвори картата','close',()=>activate(state.data.close),true));
    const heading=el('div','pc-title',d.title || d.type);
    heading.setAttribute('role','heading');
    heading.setAttribute('aria-level','2');
    intro.append(heading);
    if (d.subtitle) {
      const loc=el('div','pc-sub');
      loc.append(icon('pin'),el('span','pc-label',d.subtitle));
      intro.append(loc);
    }
    if (d.value || d.value===0) {
      intro.append(el('div','pc-value'+(String(d.value).length>15?' pc-long':''),d.value));
      if (d.caption) intro.append(el('div','pc-caption',d.caption));
    }
    sum.append(tools,intro);
    if (d.facts.length) {
      const facts=el('div','pc-facts');
      facts.style.setProperty('--pc-facts',d.facts.length);
      d.facts.forEach(([label,value,key,action],i)=>{
        const tile=el(action?'button':'div','pc-fact');
        if (action) {
          tile.type='button';
          tile.addEventListener('click',e=>{e.stopPropagation();showPane(state);activate(state.data.facts[i][3]);});
        }
        const text=el('div','pc-fact-copy');
        text.append(el('b','pc-main',value==null || value===''?'—':value),el('span','pc-small',label));
        tile.append(icon(key),text);
        facts.append(tile);
      });
      sum.append(facts);
    }
    function bar(kind) {
      const tabs=kind==='tabs';
      const box=el('div',tabs?'pc-tabs':'pc-actions');
      box.setAttribute('role','group');
      box.setAttribute('aria-label',tabs?'Раздели на картата':'Действия по записа');
      const items=d[kind];
      const marked=items.findIndex(i=>i[3]);
      const current=tabs && marked<0 ? Math.max(0,items.findIndex(t=>t[0]===state.selection)) : Math.max(0,marked);
      items.forEach(([label,target,key],i)=>{
        const b=button(tabs?'pc-tab':'pc-action',label,key,()=>{
          if (tabs) {
            state.selection=label;
            for (const child of box.children) {
              child.classList.toggle('pc-on',child===b);
              child.setAttribute('aria-current',child===b?'true':'false');
            }
            if (box.scrollWidth>box.clientWidth) box.scrollLeft=b.offsetLeft-(box.clientWidth-b.offsetWidth)/2;
          }
          const item=state.data[kind][i];
          showPane(state,tabs && item);
          activate(item[1]);
        });
        if (i===current) b.classList.add('pc-on');
        if (tabs) b.setAttribute('aria-current',i===current?'true':'false');
        if (target?.disabled) b.disabled=true;
        box.append(b);
      });
      return box;
    }
    if (d.actions.length) sum.append(bar('actions'));
    top.append(gallery(d,state),sum);
    head.append(top);
    if (d.tabs.length) head.append(bar('tabs'));
    return head;
  }
  // Existing editors and embedded readers retain the same DOM nodes, handlers and form values.
  function move(nodes,parent,before=null) {
    const active=document.activeElement, hasFocus=nodes.some(n=>n.contains(active));
    const range=hasFocus && typeof active.selectionStart==='number' ? [active.selectionStart,active.selectionEnd] : null;
    for (const node of nodes) {
      if (parent.moveBefore && node.isConnected && parent.isConnected && [1,3].includes(node.nodeType))
        parent.moveBefore(node,before);
      else parent.insertBefore(node,before);
    }
    if (hasFocus && document.activeElement!==active) {
      active.focus({preventScroll:true});
      if (range) active.setSelectionRange(...range);
    }
  }
  function register(key,selector,read) {
    if (key!==page && key!=='inquiry') return;
    // The application reader is created on demand by crm-ui.js on any CRM page.
    if (key==='inquiry' && !q(document,selector)) {
      const added=new MutationObserver(()=>{
        if (!q(document,selector)) return;
        added.disconnect();
        register(key,selector,read);
      });
      added.observe(document.body,{childList:true});
      return;
    }
    const host=q(document,selector);
    if (!host) return;
    let state,scheduled=false;
    const clear=()=>{
      if (!state) return;
      const {head,mount}=state;
      state=null;
      resetPanes(mount);
      head?.remove();
      delete mount.dataset.pcCard;
      host.classList.remove('pc-active');
      if (mount.classList.contains('pc-wrap') && mount.parentNode===host) {
        move(Array.from(mount.childNodes),host,mount);
        mount.remove();
      }
    };
    function sync() {
      scheduled=false;
      const d=!host.closest('[hidden]') && read(host);
      if (!d?.mount || !d.close) {clear();return;}
      if (state && (state.source!==d.mount || !state.mount.isConnected)) clear();
      if (state && !host.classList.contains('pc-active')) host.classList.add('pc-active');
      if (!state) {
        let mount=d.mount;
        if (d.wrap) {
          const nodes=Array.from(host.childNodes);
          mount=el('div','pc-wrap');
          host.prepend(mount);
          move(nodes,mount);
        }
        state={mount,host,source:d.mount};
      }
      d.images=[...new Set((d.images||[]).map(photoUrl).filter(Boolean))];
      if (!d.images.length) d.images.push('assets/nd-card/office.webp');
      d.facts=(d.facts||[]).filter(Boolean).slice(0,6);
      for (const kind of ['tabs','actions']) {
        d[kind]=(d[kind]||[]).filter(t=>t?.[0] && t[1] && !t[1].hidden);
      }
      state.data=d;
      const fields=kind=>d[kind].map(([label,t,k,on])=>[label,k,!!on,!!t.disabled]);
      const stamp=JSON.stringify([d.type,d.title,d.code,d.status,d.value,d.subtitle,d.caption,d.images,
        d.facts.map(([l,v,k,t])=>[l,v,k,!!t]),fields('tabs'),fields('actions'),!!d.full,
        host.classList.contains('full'),document.documentElement.classList.contains('nc-detail-full')]);
      if (stamp===state.stamp && state.head?.parentNode===state.mount) return;
      state.stamp=stamp;
      const previous=state.head, next=render(state);
      const oldTabs=q(previous,'.pc-tabs');
      const restore=previous?.contains(document.activeElement) ? all(previous,'button').indexOf(document.activeElement) : -1;
      const x=oldTabs?.scrollLeft || 0;
      if (previous?.parentNode===state.mount) previous.replaceWith(next); else state.mount.prepend(next);
      state.head=next;
      state.mount.dataset.pcCard=key;
      host.classList.add('pc-active');
      const tabs=q(next,'.pc-tabs');
      if (tabs) {
        tabs.scrollLeft=x;
        const selected=q(tabs,'.pc-on');
        if (selected && (selected.offsetLeft<tabs.scrollLeft ||
            selected.offsetLeft+selected.offsetWidth>tabs.scrollLeft+tabs.clientWidth))
          tabs.scrollLeft=selected.offsetLeft-(tabs.clientWidth-selected.offsetWidth)/2;
      }
      if (restore>=0) all(next,'button')[restore]?.focus({preventScroll:true});
    }
    const queue=()=>{
      if (scheduled) return;
      scheduled=true;
      requestAnimationFrame(()=>{
        try {sync();}
        catch(e) {clear(); console.error('CRM card',key,e);}
      });
    };
    const observer=new MutationObserver(records=>{
      if (records.some(rec=>!state?.head?.contains(rec.target))) queue();
    });
    observer.observe(host,{childList:true,subtree:true,characterData:true,attributes:true,
      attributeFilter:['class','hidden','src','aria-selected','aria-pressed','data-id','checked','disabled']});
    new MutationObserver(queue).observe(document.documentElement,{attributes:true,attributeFilter:['class']});
    host.addEventListener('change',queue);
    queue();
  }
register('klienti', '#mwin', function(host) {
  const mount=q(host,'#mcv');
  if(!mount || !host.dataset.id) return null;
  const get=selector=>q(mount,selector);
  const field=key=>get('#m-fwrap [data-fk="'+key+'"] .dvv');
  const read=key=>{const cell=field(key); return cell && !cell.classList.contains('emp') ? txt(cell) : ''};
  const info=get('#m-info'), inTab=mount.classList.contains('tab');
  const goTo=selector=>()=>{
    if(inTab) info.click();
    get(selector)?.scrollIntoView({block:'start'});
  };
  // Editing stays with the CRM field controller, including validation and saving.
  const edit=key=>()=>{
    if(inTab) info.click();
    const cell=field(key), group=cell?.closest('.dgrp');
    if(group && !group.classList.contains('open')) q(group,'.dgh')?.click();
    cell?.click();
    cell?.closest('.ditem')?.scrollIntoView({block:'center'});
  };
  const button=act=>get('.m-actions [data-act="'+act+'"]');
  const open=act=>()=>{
    button(act)?.click();
    // The existing controller normally scrolls to the old tab bar.
    requestAnimationFrame(()=>{if(mount.classList.contains('tab'))get('#m-tabhost')?.scrollIntoView({block:'start'})});
  };
  const link=(key,label,icon)=>{
    const anchor=get('#m-'+key);
    return anchor && !anchor.hidden ? [label,anchor,icon] : null;
  };
  const tabIcons={'Срещи':'calendar','Документи':'folder','Договор':'file','Банка':'bank','Собственик':'user','Сделка':'handshake'};
  const tabs=Object.entries(tabIcons).flatMap(([name,icon])=>{
    const b=button(name);
    return b&&!b.hidden?[[name==='Документи'?'Клиентско досие':name,open(name),icon,b.classList.contains('on')]]:[];
  });
  const fact=(key,label,icon)=>[label,read(key)||'—',icon,edit(key)];
  return {
    mount, title:txt(get('#m-name')), type:'Клиент', code:txt(get('#m-knum')), status:read('status'),
    subtitle:[txt(get('#m-meta')),txt(get('#m-chips'))].filter(Boolean).join(' · ') || [read('city'),read('hood')].filter(Boolean).join(' · '),
    value:read('budget')||'—',caption:'Бюджет', images:['assets/card-clients.webp'],
    facts:[fact('cat','Търси','search'),fact('type','Вид имот','home'),fact('rooms','Стаи от','layers'),
      fact('areaMin','Площ от','building'),fact('city','Град','pin'),fact('hood','Квартал','pin')],
    actions:[
      link('phone','Обади се','phone') || ['Срещи',open('Срещи'),'calendar'],
      ['Редактирай',open('Редактирай'),'edit'],
      link('wa','WhatsApp','chat') || ['Бележки',goTo('.m-notes'),'note'],
      link('vb','Viber','chat') || ['Сделка',open('Сделка'),'handshake']
    ],
    tabs:[['Основна информация',goTo('.m-data'),'home',!inTab],...tabs,
      ['Бюджет',edit('budget'),'money'],['Статус',edit('status'),'tag'],
      ['Предпочитания',goTo('.m-prefs'),'heart',false,get('.m-prefs')],
      ['Активност',goTo('.m-act'),'log',false,get('.m-act')]],
    full:q(host,'#m-full'),close:q(host,'#m-close')
  };
});

register('brokeri', '#bwin', function(host) {
  const mount=q(host,'#bmcv');
  if(!mount || !q(mount,'#bm-stats .bst')) return null;
  const get=selector=>q(mount,selector);
  const photo=get('#bm-photo')?.getAttribute('src');
  const stats=all(mount,'#bm-stats .bst').map((item,i)=>[
    txt(q(item,'span')),txt(q(item,'b')),['handshake','building','star','users'][i]
  ]);
  const go=id=>()=>{
    get('.bm-tabs [data-go="'+id+'"]')?.click();
    const section=id==='bs-stats'?get('.pc-top'):get('#'+id);
    section?.scrollIntoView({block:'start'});
  };
  const icons={'bs-info':'home','bs-roles':'key','bs-tasks':'calendar','bs-restr':'settings','bs-stats':'chart','bs-clients':'users'};
  const add=()=>{go('bs-clients')();if(get('#bm-addbox').hidden)get('#bm-add').click()};
  const edit=()=>{go('bs-info')();get('#nr-broker .nr-lead button')?.click()};
  const changePhoto=()=>get('#bm-file').click();
  const tel=get('#bm-tel'),mail=get('#bm-mail');
  return {
    mount, title:txt(get('#bm-name'))||'Брокер', type:'Брокер', status:txt(get('#bm-stat-t')),
    subtitle:txt(get('#bm-office-t')),value:txt(get('#bm-title')),caption:'Длъжност',
    images:[photo&&!photo.includes('avatar-blank')?photo:'assets/nd-card/office.webp'],
    facts:[...stats,['Права',String(all(mount,'#bm-perm input:checked').length),'key',go('bs-tasks')],
      ['Ограничения',String(all(mount,'#bm-restr input:checked').length),'settings',go('bs-restr')]],
    actions:[!tel.hidden?['Обади се',tel,'phone']:['Задачи',go('bs-tasks'),'calendar'],
      ['Редактирай',edit,'edit'],['Смени снимка',changePhoto,'photo'],
      !mail.hidden?['Имейл',mail,'mail']:!get('#bm-add').disabled?['Добави клиент',add,'plus']:['Клиенти',go('bs-clients'),'users']],
    tabs:all(mount,'.bm-tabs .bt').map(b=>[b.dataset.go==='bs-info'?'Основна информация':txt(b),go(b.dataset.go),icons[b.dataset.go],b.classList.contains('on'),
      b.dataset.go==='bs-stats'?null:get('#'+b.dataset.go)]),
    full:q(host,'#bm-full'),close:q(host,'#bm-close')
  };
});
/* Използваме адресите и стойностите, които CRM вече е заредил за този запис. */
{
  function listingImage(id, fallback) {
    const row = all(document, '#olist .ndp-card[data-id]').find(item => item.dataset.id === id);
    const photo = row && q(row, '.ndp-card-art img');
    return [photo?.getAttribute('src') || fallback];
  }
  register('kompanii', '#odet', function(host) {
    const mount = q(host, '.od-case'), header = q(host, '.od-h');
    if (!mount || !header) return;
    const contacts = q(mount,'.od-c'), desc = q(mount,'.od-d'), team = q(mount,'.v3-esec');
    const links = q(mount,'.firm-links');
    if (!contacts || !team || !links) return;
    const fields = all(contacts, ':scope > :is(a,span)').map(row => txt(q(row,'.v3-v')));
    const [sector,address,phone,mail,web] = fields;
    const meeting = q(links,'a[href*="company="]');
    const id = meeting && new URLSearchParams(new URL(meeting.href).hash.slice(1)).get('company');
    const count = all(team,'[data-emp]').length;
    return {
      mount, title:txt(q(header,'h2')), type:'Компания', subtitle:address,
      value:sector, caption:'Вид дейност',
      images:listingImage(id,'assets/nd-card/office.webp'),
      facts:[['Служители',String(count),'users',team],
        ['Телефон',phone,'phone',q(contacts,'a[href^="tel:"]')],
        ['Имейл',mail,'mail',q(contacts,'a[href^="mailto:"]')],
        ['Уебсайт',web,'globe',q(contacts,'a[target="_blank"]')]],
      actions:[['Планирай среща',meeting,'calendar'],['Редактирай',q(header,'[data-edit]'),'edit'],
        ['Файлове',q(links,'[data-fdocs]'),'folder'],['Проекти',q(links,'a[href*="crm-nc"]'),'building']],
      tabs:[['Основна информация',contacts,'home'],['Описание',desc,'note'],['Служители',team,'users']],
      full:q(header,'.ncd-toggle'), close:q(header,'[data-collapse]')
    };
  });

  register('naemi', '#odet', function(host) {
    const mount = q(host,'.od-card'), header = q(host,'.od-h');
    if (!mount || !header) return;
    const zones = all(mount,'.nc-readout > .nc-zone');
    const [home,lease,tenant,owner,fees] = zones;
    const docs = q(mount,'.nd-rdocs'), months = q(mount,'.nd-rpay'), status = q(header,'[data-toggle-status]');
    if (!home || !lease || !tenant || !owner || !fees || !docs || !months || !status) return;
    const values = zone => all(zone,'.nc-value strong').map(el => txt(el));
    const [address,kind,rooms,area] = values(home), [rent,deposit,,due] = values(lease);
    const show = section => () => {
      section.open = true;
      section.scrollIntoView({block:'start',inline:'nearest'});
    };
    const source = q(mount,'.op')?.style.backgroundImage.match(/^url\(["']?(.*?)["']?\)$/)?.[1];
    return {
      mount, title:txt(q(header,'h2')), type:'Наем', status:txt(status),
      subtitle:address === '—' ? '' : address, value:rent, caption:'Месечен наем',
      images:source ? [source] : listingImage(host.dataset.rent, 'assets/card-properties.webp'),
      facts:[['Площ',area,'home'],['Стаи',rooms,'layers'],['Вид имот',kind,'building'],
        ['Депозит',deposit,'money'],['Падеж',due,'calendar'],['Документи',String(all(docs,'.r-file').length),'file']],
      actions:[['Редактирай',q(header,'[data-edit]'),'edit'],
        [status.classList.contains('free') ? 'Отдай' : 'Освободи',status,'key'],
        ['Документи',show(docs),'folder'],['Плащания',show(months),'calendar']],
      tabs:[['Основна информация',home,'home'],['Наем и договор',lease,'file'],['Наемател',tenant,'user'],
        ['Наемодател',owner,'users'],['Разпределение',fees,'money']],
      full:q(header,'.ncd-toggle'), close:q(header,'[data-collapse]')
    };
  });
}
/* Използваме изчислените от картата стойности, включително временните
   промени по графите. Всички действия остават в оригиналния редактор. */
register('sdelki', '#v4-card', function(host) {
  const hero = q(host,'.v4-hero');
  const sections = all(host,'.nc-readout > .nc-zone');
  const control = key => q(host,'[data-act="' + key + '"]');
  const full = q(host,'.v4-ch .ncd-toggle');
  if (!hero || !sections.length || !full || !control('close')) return null;
  const read = sel => txt(q(hero,sel));
  const cover = q(hero,'.v4-hph')?.style.backgroundImage.match(/^url\(["']?(.*?)["']?\)$/);
  const title = read('.v4-hin > small');
  const caption = [read('.v4-final span'),read('.v4-k:first-child small')].filter(Boolean).join(' · ');
  const info = [read('.v4-hin h4'),read('.v4-meta')].filter(x => x && x !== '—');
  const facts = all(hero,'.v4-k').slice(1).map((cell,i) => {
    const label = txt(q(cell,'span'));
    const extra = txt(q(cell,'small'));
    return [extra ? label+' · '+extra : label,txt(q(cell,'b')),['user','bank','tag','handshake'][i]];
  });
  const metric = (key,icon) => {
    const cell = all(host,'.nc-readout .nc-value').find(c => txt(q(c,'span')) === key);
    if (cell) facts.push([key,txt(q(cell,'strong')),icon]);
  };
  metric('Капаро / депозит','money');
  metric('Остава за плащане','time');
  const names = ['Основна информация','Финанси','Комисионна','Срокове и нотариус','Обстоятелства','Графи','Етап'];
  const icons = ['home','money','handshake','calendar','note','chart','layers'];
  const tabs = sections.map((section,i) => [names[i] || txt(q(section,'h4')),section,icons[i] || 'info']);
  for (const link of all(host,'.nd-deal-nav a')) {
    const label = txt(link);
    tabs.push([label,link,label==='Имот'?'building':'user']);
  }
  if (control('ask-ted') && !document.documentElement.classList.contains('rail')) {
    tabs.push(['Тед',control('ask-ted'),'chat']);
  }
  return {
    mount:host, wrap:true, full, close:control('close'),
    title, type:txt(q(host,'.v4-kind b')) || 'Сделка', status:read('.v4-pill'),
    code:txt(q(host,'.v4-ch em')), subtitle:info.join(' · '),
    value:read('.v4-final b'), caption, images:[cover?.[1] || 'assets/card-deals.webp'],
    facts, tabs, actions:[
      ['Редактирай',control('full'),'edit'],
      ['Обобщение',control('summary'),'chart'],
      ['Документи',control('docs'),'file',!!q(host,'.v4-docs')],
      ['Преизчисли',control('calc'),'money']
    ]
  };
});
// The event editor persists between visits. Only decorate its saved React view.
register('kalendar', '#ewin', function(host) {
  const mount=q(host,'#evcv'), record=q(host,'#nr-event .nr-summary');
  if (!mount || !record || !q(host,'#ev-del:not([hidden])')) return null;
  const cells=all(record,'.nr-cell');
  const row=label=>cells.find(c=>txt(q(c,'span'))===label);
  const field=label=>txt(q(row(label),'b'));
  const links=all(host,'#ev-brief a[href]'), edit=q(record,'.nr-lead button');
  const brief=txt(q(host,'#ev-brief > :first-child small')).split(' · ');
  const type=txt(q(record,'.nr-subtitle')) || 'Събитие';
  const date=field('Дата'), time=field('Час');
  const extra=txt(q(host,'#ev-extra-l'));
  const actions=[['Редактирай',edit,'edit']];
  for (const a of links) {
    const label=txt(q(a,'small'));
    if(actions.length<4) actions.push([label,a,({'Имот':'home','Клиент':'user','Компания':'building','Брокер':'briefcase'})[label]||'link']);
  }
  return {
    mount, type, status:brief[1]||'', title:txt(q(record,'.nr-lead h2')),
    subtitle:date, value:time, caption:'Час на събитието',
    images:['assets/card-viewings.webp'],
    facts:[['Дата',date,'calendar'],['Вид',type,'tag'],['Клиент',field('Свързан клиент'),'user'],
      ['Имот',field('Свързан имот'),'home'],['Брокер',field('Брокер'),'briefcase'],
      field('Компания')?['Компания',field('Компания'),'building']:[extra||'Детайли',field(extra),'info']],
    actions, tabs:[['Основна информация',record,'home'],['Бележки',row('Описание / Бележки'),'note'],
      ['Свързани записи',links.length?q(host,'#ev-brief'):null,'link']],
    full:q(host,'#ev-full'),close:q(host,'#ev-close')
  };
});

// Keep mail in its original sandbox. Only read the surrounding CRM envelope.
register('poshta','#odet',function(host) {
  const head=q(host,'.od-h'), mail=q(host,'.od-mail'), full=q(host,'.od-h .ncd-toggle');
  if(!host.dataset.mail || !head || !mail || !full || !host.classList.contains('ncd-view'))return null;
  const envelope=q(host,'.od-c'), files=q(host,'.od-d'), records=q(host,'.mail-records');
  if(!envelope || !files)return null;
  const fields=all(envelope,':scope > a,:scope > span');
  const byIcon=id=>txt(fields.find(el=>q(el,'use[href="#'+id+'"]')));
  const from=byIcon('user-round'), to=byIcon('mail').replace(/^До:\s*/,''), stamp=byIcon('clock');
  const incoming=!!q(head,'use[href="#mail"]');
  const count=all(files,'[data-file]').length;
  const linked=all(records,'a');
  const subtitle=incoming?from:to;
  return {
    mount:host, wrap:true, title:txt(q(head,'h2')), type:'Писмо', status:incoming?'Входящо':'Изпратено',
    subtitle, value:stamp, caption:incoming?'Получено':'Изпратено',images:['assets/nd-card/office.webp'],
    facts:[['От',from.replace(/^.*<([^<>]+)>$/,'$1'),'user'],['До',to,'mail'],
      ['Копие',byIcon('users').replace(/^Копие:\s*/,''),'users'],['Файлове',String(count),'file'],
      ['Записи',String(linked.length),'link'],['Формат',q(mail,'iframe')?'HTML':'Текст','note']],
    actions:[['Отговори',q(host,'.od-acts [data-reply]'),'chat'],['Препрати',q(host,'.od-acts [data-fwd]'),'share'],
      ['Файлове',count?files:null,'file'],['Изтрий',q(head,'[data-del]'),'archive']],
    tabs:[['Писмо',mail,'mail'],['Адреси',envelope,'users'],['Прикачени файлове',files,'file'],['Свързани записи',records,'link']],
    full, close:q(head,'[data-collapse]')
  };
});
{
  // Tab changes replace the panel, not the project. Forget its photos on close.
  const covers = new WeakMap();
  register('nc', '#nc-main', function(host) {
    const mount = q(host, ':scope > .nc-pv');
    if (!mount) return null;
    const strip = q(mount, '.nc-head .nc-strip'), panel = q(mount, '#nc-panel');
    if (!strip || !panel) return null;
    const full = q(strip, '.ncd-toggle'), close = q(strip, '.nc-back');
    if (!full || !close) return null;
    const stats = all(mount, '.nc-head .nc-stat');
    const icons = ['building','layers','home','check','key','handshake'];
    const facts = stats.map((el,i) => [txt(q(el, 'span')),txt(q(el, 'b')),icons[i]]);
    const badges = all(strip, '.sub .nc-badge').map(txt);
    const reviewed = txt(q(strip, '.sub .nc-badge:is(.ok,.warn)'));
    const location = all(strip, '.sub > span:not(.nc-badge)').map(txt).join(' · ');
    const menu = q(strip, '.nc-smenu');
    const item = name => q(strip, '.nc-smenu-l [data-act="'+name+'"]');
    const team = q(strip, '[data-act="smenu"]');
    // Keep the native menu, including admin-only actions, access notices and Escape.
    // Wait until its document-level outside-click listener has finished.
    const openTeam = () => setTimeout(() => {
      if (!team.isConnected) return;
      if (team.getAttribute('aria-expanded') !== 'true') team.click();
      menu.scrollIntoView({block:'nearest'});
    }, 0);
    const tabIcons = {overview:'home',units:'building',plans:'layers',b3d:'building',tour:'globe',build:'chart',gallery:'photo',docs:'file',contacts:'phone'};
    const tabs = all(mount, '.nc-tabs > button.nc-tab').map(el => [
      txt(el), el, tabIcons[el.dataset.tab], el.getAttribute('aria-selected') === 'true'
    ]);
    const cover = q(panel, '#nc-hero-img');
    if (cover) {
      const photos = all(panel, '.nc-thumbs button').map(el => {
        const match = el.style.backgroundImage.match(/^url\(["']?(.*?)["']?\)$/);
        return match && match[1];
      }).filter(Boolean);
      covers.set(mount, photos.length ? photos : [cover.src]);
    } else if (!covers.has(mount)) {
      const photos = all(panel, '.nc-gal .nc-gi img').map(el => el.src).filter(Boolean);
      if (photos.length) covers.set(mount, photos);
    }
    const images = covers.get(mount);
    const stage = badges.find(s=>s.startsWith('Етап: '))?.slice(6) || txt(q(panel, '.nc-step[aria-current="step"] span'));
    return {
      mount, full, close, title:txt(q(strip,'h2')), type:'Проект',
      subtitle:location, status:badges[0], code:[reviewed,!images && 'Илюстрация'].filter(Boolean).join(' · '), facts,
      value:stage || (facts[3] && facts[2] ? facts[3][1]+' от '+facts[2][1] : ''),
      caption:stage ? 'Етап на строителството' : 'Свободни апартаменти',
      images:images || ['assets/nd/ph43.webp'],
      actions:[
        ['Редактирай',item('editproj'),'edit'],
        ['Добави сграда',item('addbld'),'plus'],
        ['Обнови',item('refresh'),'log'],
        ['Екип',team && openTeam,'users']
      ],tabs
    };
  });

  register('dogovori', '#doc-hub', function(host) {
    const mount = q(host, ':scope > .dh-reader');
    if (!mount) return null;
    const controls = q(mount, ':scope > .dh-controls');
    if (!controls) return null;
    const full = q(controls, '.ncd-toggle');
    const [close,...buttons] = all(controls, 'button:not(.ncd-toggle)');
    if (!full || !close) return null;
    const title = txt(q(mount, '.dh-caption h2'));
    const info = txt(q(mount, '.dh-caption p')).split(' · ');
    const dateIndex = info.findIndex(s=>/^\d{1,2}\.\d{1,2}\.\d{4}|^Без дата$/.test(s));
    const date = dateIndex < 0 ? '' : info[dateIndex];
    const kind = info.slice(0, dateIndex < 0 ? info.length : dateIndex).join(' · ');
    const subtitle = dateIndex < 0 ? '' : info.slice(dateIndex+1).join(' · ');
    const section = txt(q(host, '.dh-tabs [aria-pressed=true] > span'));
    const format = txt(buttons.find(el => /^Оригинал · /.test(txt(el)))).split(' · ')[1];
    const picture = q(mount, ':scope > img.dh-picture');
    const preview = q(mount, ':scope > :is(.dh-paper,.dh-pdf,.dh-picture,.tr-archive)');
    const actions = buttons.slice(0,4).map(el=>{
      const label = txt(el);
      const icon = /Печат/.test(label) ? 'print' : /Редактирай|редакция/.test(label) ? 'edit' :
        /Прев|прев/.test(label) ? 'globe' : /Тед/.test(label) ? 'chat' : 'file';
      return [label,el,icon];
    });
    const details = q(mount, ':scope > .dh-caption');
    const facts = [['Раздел',section,'folder'],['Вид',kind,'tag']];
    if (format) facts.push(['Формат',format,'file']);
    return {
      mount, title, type:'Документ', subtitle, full, close, facts, actions,
      value:date || kind, caption:date ? 'Дата на документа' : 'Вид на документа',
      images:[picture?.src || 'assets/card-deals.webp'],
      tabs:[['Преглед',preview || details,'file'],['Информация',details,'info']]
    };
  });
}
/* Заявката използва общия прозорец на CRM. Другите форми в него остават непроменени. */
register('inquiry', '#nd-fwin', function(host) {
  const docs = q(host,'#ndq-docs'), table = q(host,'#nd-f-body .ndq-t');
  if (!docs || !table || host.classList.contains('inline')) return null;
  const mount = q(host,'#nd-fcv'), info = table.closest('.ndg'), files = docs.closest('.ndg');
  const footer = q(mount,'.ev-acts'), client = q(mount,'.ndq-acts [data-open]');
  const row = label => all(table,'tr').find(tr => txt(tr.cells[0]) === label);
  const documents = all(docs,'.ndq-doc'), accepted = all(docs,'.ndq-doc.ok'), flagged = all(docs,'.ndq-doc.bad');
  return {
    mount, type:'Кандидатура', title:txt(q(info,'.ndg-h')), images:['assets/nd/ph13.webp'],
    value:txt(row('Статус')?.cells[1]), caption:'Статус на кандидатурата',
    facts:[['Документи',documents.length,'file',files],['Приети',accepted.length,'check',accepted[0]],
      ['За корекция',flagged.length,'info',flagged[0]]],
    actions:[client && ['Отвори клиента',client,'user'],['Към документите',files,'folder'],
      flagged.length ? ['Виж грешките',flagged[0],'search'] : null,
      footer && ['Към действията',footer,'settings']],
    tabs:[['Основна информация',info,'home'],['Обява',row('Обява'),'building'],['Вноска',row('Вноска'),'bank'],
      ['Документи',files,'file']],
    full:q(host,'#nd-f-full'), close:q(host,'#nd-f-close')
  };
});
})();
