// Паролата на PDF файл: пише я само собственикът в този прозорец. Тя не влиза в разговора, не стига до модела и не се пази.
import { button, field, h, sheet } from './components.js';

const SHORTEST = 6;

/** @param {{action:'lock'|'unlock', name:string}} about @returns {Promise<string|null>} */
export function askFilePassword({ action, name }, signal) {
  const lock = action === 'lock';
  return new Promise((resolve) => {
    let typed = null;
    const own = (label, more) => field({ label, type: 'password', required: true, autocomplete: lock ? 'new-password' : 'off', ...more });
    const first = own('Парола', { name: 'file-password' });
    const again = lock ? own('Същата парола още веднъж', { name: 'file-password-again' }) : null;
    const form = h('form', { class: 'f', onSubmit: (e) => {
      e.preventDefault();
      const value = first.input.value;
      const short = lock && value.length < SHORTEST;
      first.setError(!value ? 'Напиши паролата.' : short ? `Поне ${SHORTEST} знака.` : '');
      again?.setError(again.input.value === value ? '' : 'Двете пароли са различни.');
      if (!value || short || (again && again.input.value !== value)) return;
      typed = value;
      window_.close();
    } }, h('p', { class: 'txt' }, lock ? `С нея ще се отваря „${name}“. Запомни я: ако я забравиш, файлът не може да се отвори.` : `Напиши паролата, с която е заключен „${name}“.`),
    first, again, h('div', { class: 'btns' }, button({ label: lock ? 'Заключи' : 'Отключи', kind: 'primary', onClick: () => form.requestSubmit() })));
    const window_ = sheet({ title: lock ? 'Парола за файла' : 'Отключване на файла', content: form });
    const stop = () => window_.close();
    signal?.addEventListener('abort', stop, { once: true });
    window_.closed.then(() => {
      signal?.removeEventListener('abort', stop);
      first.input.value = '';
      if (again) again.input.value = '';
      resolve(typed);
    });
    first.input.focus();
  });
}
