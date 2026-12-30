/* Един каталог за страниците на CRM. Досиетата, архивът и формите са
   състояния на съответната страница, не самостоятелни списъци. */
(function () {
  'use strict';
  const root = document.documentElement;
  const pages = Object.freeze({
    nachalo:'Начало', imoti:'Имоти', klienti:'Клиенти', brokeri:'Брокери',
    kalendar:'Календар', kompanii:'Компании', sdelki:'Сделки', dogovori:'Документи',
    naemi:location.pathname.endsWith('/crm-chat.html') ? 'Наеми' : 'Управление на наеми', nc:'Ново строителство', poshta:'Поща', chat:'Чат'
  });
  const has = key => Object.prototype.hasOwnProperty.call(pages,key);
  const href = key => has(key) ? 'crm-'+key+'.html' : '';
  const routes = new Map(Object.keys(pages).map(key => [new URL(href(key),location.href).pathname,key]));
  const current = routes.get(location.pathname);
  // Стари отметки от публичното приложение се заменят с адрес на CRM.
  // Не зареждаме втори интерфейс и не създаваме допълнителен запис в историята.
  function legacy() {
    const m=/^#\/?crm(?:\/([a-z-]+))?(?:\/([^/?#]+))?\/?(?:\?([^#]*))?$/i.exec(location.hash);
    if (!m) return false;
    const aliases={home:'nachalo',properties:'imoti',clients:'klienti',brokers:'brokeri',
      calendar:'kalendar',companies:'kompanii',deals:'sdelki',documents:'dogovori',
      contracts:'dogovori',rentals:'naemi',construction:'nc',mail:'poshta'};
    const name=(m[1]||'nachalo').toLowerCase();
    const key=has(name) ? name : aliases[name];
    const url=new URL('/mobile/crm/'+(href(key)||href('nachalo')),location.origin);
    const id=m[2]||new URLSearchParams(m[3]||'').get('id');
    if(id && /^[a-z0-9_-]+$/i.test(id) && has(key)) {
      if(key==='nc') url.searchParams.set('p',id);
      else url.hash=(['sdelki','kalendar'].includes(key) && id!=='new' ? 'id=' : '')+id;
    }
    location.replace(url.href);
    return true;
  }
  if (legacy()) return;
  if (!current) {
    if (/\/mobile\/crm\/(?:index\.html)?$/.test(location.pathname)) {
      location.replace(href('nachalo')+location.hash);
    } else addEventListener('hashchange',legacy);
    return;
  }
  let listAction;
  const menu = {nachalo:'house', imoti:'house', klienti:'users', brokeri:'contact-round',
    kalendar:'calendar', kompanii:'building-2', sdelki:'handshake', dogovori:'file-pen', inquiries:''};
  function railItems() {
    return Object.entries(menu).map(([key,icon]) => {
      const active = current === key || (key === 'imoti' && ['naemi','nc'].includes(current));
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'nv'+(active?' on':'')+(key==='inquiries'?' chart':'');
      b.dataset.section = key;
      b.dataset.nav = key==='dogovori' ? 'Договори' : pages[key] || 'Запитвания';
      if (active) b.setAttribute('aria-current','page');
      if (icon) {
        if (key !== current) b.dataset.href = href(key);
        b.innerHTML = '<svg class="i"><use href="#'+icon+'"/></svg><span>'+pages[key]+'</span>';
      } else {
        b.setAttribute('aria-haspopup','menu');
        b.title = 'Запитвания и кандидатури';
        b.innerHTML = '<svg class="i" viewBox="0 0 24 24"><path d="M4 7h16M4 12h16M4 17h16"/></svg><span>Запитвания</span>';
      }
      return b;
    });
  }

  function goTo(url) {
    const target = new URL(url,location.href);
    const key = target.origin === location.origin && routes.get(target.pathname);
    if (key && !target.hash && !target.search) return openSection(key);
    if (key && key===current && target.search===location.search && target.hash) {
      if (location.hash===target.hash) dispatchEvent(new Event('hashchange'));
      else location.hash=target.hash;
      return;
    }
    location.href=target.href;
  }
  function openSection(key,event) {
    if (!has(key)) return;
    if (key !== current) { location.href=href(key); return; }
    // При повторен избор ползваме проверката на самата карта за незаписани промени.
    if (key === 'imoti') {
      const all = window.NDUI?.propertyItems?.().find(o => o.key==='home');
      if (all) return all.run(event || new Event('click'));
    }
    if (key === 'naemi') return dispatchEvent(new CustomEvent('nd-rentals-list'));
    if (key === 'sdelki' && window.NDDealsAPI?.showList) return window.NDDealsAPI.showList();
    if (key === 'nc' && (location.search || location.hash)) { location.href=href(key); return; }
    if (listAction) return listAction();
    if (key === 'dogovori' && location.hash) { location.href=href(key); return; }
    scrollTo({top:0,behavior:'auto'});
  }
  function dockHeight() {
    if (root.classList.contains('rail') || root.classList.contains('mini')) return 0;
    return document.getElementById('nc-card-dock')?.offsetHeight || 62;
  }
  window.NDRoutes=Object.freeze({pages,has,href,current,open:openSection,goTo,railItems,dockHeight,
    onList(fn) { listAction = fn; }
  });
  window.goTo=goTo;
  if (!('onpagereveal' in window)) root.classList.add('no-vt');
  addEventListener('pageshow',function(e) {
    root.classList.remove('leaving');
    if (e.persisted) dispatchEvent(new Event('resize'));
  });
  const plain = e => !e.defaultPrevented && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button===0;
  document.addEventListener('click',function(e){
    const b=e.target.closest?.('#ndside .nv[data-section]:not(.sb-dd)');
    if (!b || !plain(e) || !has(b.dataset.section)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    openSection(b.dataset.section,e);
  },true);
  document.addEventListener('click',function(e){
    const link=e.target.closest?.('a[href]');
    if (!link || !plain(e) || link.hasAttribute('download') || (link.target && link.target!=='_self')) return;
    const url=new URL(link.href,location.href);
    if(url.origin!==location.origin || !routes.has(url.pathname) || link.getAttribute('href').startsWith('#'))return;
    e.preventDefault();
    goTo(url.href);
  });
})();
