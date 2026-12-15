/* Картите използват иконите на оригиналната навигация и действията на CRM. */
(function () {
  'use strict';
  const paths = {
    home: '<path d="m3 10 9-7 9 7v10H4V10m5 10v-7h6v7"/>',
    building: '<path d="M4 21V5l10-2v18M14 9l6 2v10M2 21h20M7 8h1m2-1h1m-4 5h1m2-1h1m-4 5h1m2-1h1m6-1h1m-1 4h1"/>',
    key: '<circle cx="8" cy="9" r="5"/><path d="m12 13 8 8 2-2-2-2 1-1-2-2-1 1-4-4M7 8h.1"/>',
    construction: '<path d="M3 21h18M7 21V3l14 5H2l5-5m0 9 4 3-4 4m4 2V8m8 0v5m0 0c0 3-4 3-4 0"/>',
    users: '<circle cx="9" cy="8" r="3"/><path d="M2 20v-1a7 7 0 0 1 14 0v1M16 5a3 3 0 0 1 0 6m2 3a5 5 0 0 1 4 5"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M3 21a9 9 0 0 1 18 0"/>',
    company: '<rect x="3" y="7" width="18" height="14" rx="2"/><path d="M8 7V5a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2M3 12c5 4 13 4 18 0m-9 1v3"/>',
    inbox: '<path d="m3 12 3-8h12l3 8v7H3zM3 13h5l2 3h4l2-3h5"/>',
    calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18m-14 4h2m4 0h2m-8 3h2"/>',
    deal: '<path d="m2 13 4-7 4 1 3-1 4 1 5 7-3 2-5 4-3-1-7-5m6-7-3 4 2 2 4-3 6 6M2 13l3 2m4 1 3 3"/>',
    file: '<path d="M5 3h9l5 5v13H5zM14 3v6h5M8 13h8m-8 4h6"/>',
    folder: '<path d="M2 6h7l2 2h11l-2 11H3z"/>',
    bank: '<path d="M2 9l10-6 10 6zM3 21h18M5 18V11m4 7v-7m6 7v-7m4 7v-7"/>',
    mail: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="m3 7 9 7 9-7"/>',
    chat: '<path d="M4 4h16v13H9l-5 4zM8 9h8m-8 4h5"/>',
    settings: '<path d="m10 3-.8 2.4-2 .9-2.2-.6L3 9l1.5 1.8v2.4L3 15l2 3.3 2.2-.6 2 .9.8 2.4h4l.8-2.4 2-.9 2.2.6 2-3.3-1.5-1.8v-2.4L21 9l-2-3.3-2.2.6-2-.9L14 3z"/><circle cx="12" cy="12" r="3"/>',
    menu: '<path d="M3 6h18M3 12h18M3 18h18"/>',
    close: '<path d="m5 5 14 14m0-14L5 19"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/>',
    calc: '<rect x="5" y="2" width="14" height="20" rx="2"/><path d="M8 6h8m-8 5h2m4 0h2m-8 4h2m4 0h2m-8 4h2m4 0h2"/>'
  };
  function icon(key, size = 21) {
    return '<svg aria-hidden="true" focusable="false" width="'+size+'" height="'+size+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">'+paths[key]+'</svg>';
  }

  // Ключовете определят само мястото и иконата. Заглавията и действията идват от CRM.
  const groups = [
    ['Работно място', {activities:'clock', reports:'file', calculator:'calc'}],
    ['Портфолио', {naemi:'key', nc:'construction', archive:'folder'}],
    ['Контакти', {brokeri:'user', kompanii:'company', inquiries:'inbox'}],
    ['Сделки и документи', {sdelki:'deal', dogovori:'file', documents:'folder', bank:'bank'}],
    ['Кореспонденция', {poshta:'mail', chat:'chat'}],
    ['Акаунт', {profile:'user', settings:'settings'}]
  ];
  const shortcuts = { 'Начало':'home', 'Имоти':'building', 'Клиенти':'users', 'Календар':'calendar' };
  const cards = [
    '.mwin:not(.inline):not([hidden]):not(.fwin)', '#nd-fwin:not([hidden]) #ndq-docs',
    '#odpop:not([hidden])', '#odet:not(:empty):not([hidden])', '#v4-card:not([hidden]):not(:empty)',
    '.oflow.v3-open', '#nc-main .nc-pv', 'body.nd-agreements #dhost:not([hidden]) .ct-one',
    '.nd-bank:not(.inhost):not([hidden])'
  ].join(',');
  function start() {
    const root = document.documentElement;
    const source = document.getElementById('dock');
    if (!source || document.getElementById('nc-card-dock')) return;

    const nav = document.createElement('nav');
    nav.id = 'nc-card-dock';
    nav.setAttribute('aria-label','Бърза навигация');
    const sheet = document.createElement('dialog');
    sheet.id = 'nc-card-sheet';
    sheet.setAttribute('aria-labelledby','nc-menu-title');
    sheet.innerHTML = '<div class="sheet-inner"><header><span class="sheet-grip" aria-hidden="true"></span>'+
      '<h2 id="nc-menu-title">Всички раздели</h2><button autofocus type="button" aria-label="Затвори менюто">'+icon('close')+
      '</button></header><nav class="sheet-groups" aria-label="Още раздели"></nav></div>';
    const list = sheet.querySelector('.sheet-groups');
    const properties = () => window.NDUI?.propertyItems?.() || [];
    function add(parent, title, symbol, run, current) {
      const button = document.createElement('button');
      button.type = 'button';
      button.innerHTML = icon(symbol, parent === nav ? 21 : 19);
      button.append(title);
      if (current) button.setAttribute('aria-current','page');
      button.addEventListener('click',run);
      parent.append(button);
      return button;
    }

    function showMenu() {
      const items = window.NDInquiries?.menuItems?.() || [];
      const archive = properties().find(option => option.key === 'archive');
      if (archive) items.push(archive);
      const pending = new Map(items.map(item => [item.key, item]));
      const page = location.pathname.split('/').pop();
      list.replaceChildren();
      function group(title, options) {
        const section = document.createElement('section');
        const heading = document.createElement('h3');
        heading.textContent = title;
        section.append(heading);
        for (const [key, symbol] of Object.entries(options)) {
          const item = pending.get(key);
          if (!item) continue;
          pending.delete(key);
          const isHere = page === 'crm-'+key+'.html' || (key === 'archive' && page === 'crm-imoti.html' && location.hash === '#archive');
          add(section, item.title, symbol, event => {
            sheet.close();
            const current = source.querySelector('.nv.on:not([data-href])');
            if (isHere && current?.dataset.nav === item.title) current.click();
            else item.run(event);
          }, isHere);
        }
        if (section.childElementCount > 1) list.append(section);
      }
      for (const [title, options] of groups) group(title, options);
      if (pending.size) group('Още',Object.fromEntries(Array.from(pending.keys(), key => [key, 'file'])));
      sheet.showModal();
      list.scrollTop = 0;
      menu.setAttribute('aria-expanded','true');
    }

    // Запазваме съществуващата логика при връщане от карта към същия списък.
    for (const [title, symbol] of Object.entries(shortcuts)) {
      const original = source.querySelector('.nv[data-nav="'+title+'"]');
      if (!original || original.disabled || original.hidden) continue;
      add(nav, title, symbol, event => {
        if (title === 'Имоти') {
          const all = properties().find(option => option.key === 'home');
          if (all) return all.run(event);
        }
        original.click();
      }, original.matches('.on,[aria-current="page"]'));
    }
    const menu = add(nav,'Меню','menu',showMenu,!nav.querySelector('[aria-current]'));
    menu.setAttribute('aria-controls',sheet.id);
    menu.setAttribute('aria-haspopup','dialog');
    menu.setAttribute('aria-expanded','false');
    sheet.addEventListener('close',() => menu.setAttribute('aria-expanded','false'));
    sheet.addEventListener('click',event => {
      if (event.target === sheet || event.target.closest('header button')) sheet.close();
    });
    window.addEventListener('keydown',event => {
      if (sheet.open) {
        event.stopPropagation();
        if (event.key === 'Escape') {
          event.preventDefault();
          sheet.close();
        }
        return;
      }
      if (!root.classList.contains('nc-card-open') || !['Tab','Escape'].includes(event.key)) return;
      if (document.querySelector('dialog[open], #ndq.show, #nd-fwin:not(.inline):not([hidden]), .nd-bank, .pm-smenu, .ndmenu')) return;
      const bar = root.classList.contains('rail') ? document.getElementById('ndside') : nav;
      if (!bar || !bar.getClientRects().length) return;
      if (event.key === 'Escape') {
        const dropdown = bar.querySelector('.sb-dd[aria-expanded=true]');
        if (dropdown) {
          event.preventDefault();
          event.stopPropagation();
          dropdown.click();
          dropdown.focus();
        }
        return;
      }
      // Добавяме лентата към клавиатурния цикъл на вече отворения диалог.
      const card = document.querySelector('.mwin:not(.inline):not([hidden]):not(.fwin)');
      if (!card || (!card.contains(event.target) && !bar.contains(event.target))) return;
      const controls = panel => Array.from(panel.querySelectorAll('button:not(:disabled),a[href],input:not(:disabled),select:not(:disabled),textarea:not(:disabled)'))
        .filter(el => el.tabIndex >= 0 && el.getClientRects().length);
      const here = card.contains(event.target) ? card : bar;
      const buttons = controls(here);
      if (event.target !== buttons[event.shiftKey ? 0 : buttons.length-1]) return;
      const others = controls(here === card ? bar : card);
      if (!others.length) return;
      event.preventDefault();
      event.stopPropagation();
      others[event.shiftKey ? others.length-1 : 0].focus();
    },true);
    // Извън мащабираните платна, за да остане позицията спрямо видимия екран.
    document.body.append(nav,sheet);

    // Страничният панел съдържа клонинги без обработчика за текущата страница.
    document.addEventListener('click', event => {
      if (!root.matches('.rail.nc-card-open')) return;
      const button = event.target.closest('#ndside .nv.on:not(.sb-dd):not([data-href])');
      if (!button) return;
      const original = Array.from(source.querySelectorAll('.nv')).find(b => b.dataset.nav === button.dataset.nav);
      if (original) {
        event.preventDefault();
        event.stopPropagation();
        original.click();
      }
    },true);

    // В имот заглавната лента се движи заедно със съдържанието.
    // Само видимата ѝ част заема място над фиксираното меню.
    const scroll = document.getElementById('pscroll');
    let rail = null, frame = 0, mastHeight = 0;
    function measureRail() {
      frame = 0;
      if (!rail) return;
      if (!mastHeight) mastHeight = scroll.querySelector('.lx-hdr')?.getBoundingClientRect().height || innerHeight;
      const y = Math.max(0, Math.min(mastHeight, scroll.scrollTop)) + 'px';
      if (rail.style.getPropertyValue('--nc-scroll') !== y) rail.style.setProperty('--nc-scroll',y);
    }
    function updateRail() {
      if (rail && !frame) frame = requestAnimationFrame(measureRail);
    }
    if (scroll) {
      scroll.addEventListener('scroll',updateRail,{passive:true});
      window.addEventListener('resize',() => { mastHeight = 0; updateRail(); });
    }

    function sync() {
      const open = !!document.querySelector(cards);
      // Класовете избягват преизчисляване на цялата страница при мерене на шрифтовете.
      const mast = open && document.querySelector('#pwin:not([hidden]), #mwin:not([hidden])');
      root.classList.toggle('nc-card-open',open);
      root.classList.toggle('nc-card-mast',!!mast);
      root.classList.toggle('nc-card-full',!!mast && mast.classList.contains('full'));
      if (scroll) {
        const next = mast && root.matches('.rail:not(.nc-card-full)') ? document.getElementById('ndside') : null;
        if (next !== rail) {
          if (rail) rail.style.removeProperty('--nc-scroll');
          rail = next;
          mastHeight = 0;
          updateRail();
        }
      }
      if (sheet.open && (!open || root.classList.contains('rail'))) sheet.close();
    }
    const observer = new MutationObserver(records => {
      if (records.some(r => r.type === 'childList' || r.attributeName === 'hidden' ||
          r.target === root || r.target.matches('.oflow,.mwin,.nd-bank'))) sync();
    });
    observer.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['hidden','class']});
    observer.observe(root,{attributes:true,attributeFilter:['class']});
    sync();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded',start);
  else start();
})();
