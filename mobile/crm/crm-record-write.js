/* Explicit acknowledgement for a single record. Keep the form and the last
   confirmed version intact if a write fails or the network drops. */
(function () {
  'use strict';
  function message(error, removing) {
    if (error && error.code === 'PGRST116')
      return 'Записът е променен, премахнат или недостъпен. Проверете актуалните данни.';
    if (error && error.code === '42501')
      return 'Нямате право да променяте този запис.';
    return (removing ? 'Изтриването' : 'Запазването') + ' не е потвърдено. Проверете връзката и опитайте отново.';
  }
  window.NDRecordWrite = function (panel, prefix) {
    var save = document.getElementById(prefix + '-save');
    var del = document.getElementById(prefix + '-del');
    var label = del.querySelector('span') || del.lastChild;
    var status = document.getElementById(prefix + '-err');
    var timer, target, pending = false;
    function reset() {
      clearTimeout(timer);
      target = null;
      label.textContent = 'Изтрий';
    }
    function confirm(id) {
      if (!id || pending) return false;
      if (target === id) { reset(); return true; }
      reset();
      target = id;
      label.textContent = 'Потвърди';
      timer = setTimeout(reset, 2500);
      return false;
    }
    async function run(write, removing) {
      if (pending) return false;
      reset();
      pending = true;
      save.disabled = del.disabled = true;
      panel.setAttribute('aria-busy', 'true');
      panel.inert = true;
      status.textContent = removing ? 'Изтриване…' : 'Запазване…';
      try {
        await write();
        status.textContent = '';
        return true;
      } catch (error) {
        status.textContent = message(error, removing);
        status.scrollIntoView({block:'nearest'});
        return false;
      } finally {
        pending = false;
        save.disabled = del.disabled = false;
        panel.inert = false;
        panel.removeAttribute('aria-busy');
      }
    }
    return {run: run, reset: reset, confirm: confirm, busy: function () { return pending; }};
  };
})();
