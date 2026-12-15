// Публичната начална страница за телефон. Старите CRM адреси се поемат от crm-router.js.
(function(){
  function go(){
    var h=location.hash||'';
    if(!window.matchMedia('(max-width: 768px)').matches)return;
    if((location.pathname==='/'||location.pathname==='/index.html')&&(h===''||h==='#'||h==='#/')&&!/[?&]desktop=1/.test(location.search))location.replace('/mobile/home.html');
  }
  window.addEventListener('hashchange',go);
  go();
})();
