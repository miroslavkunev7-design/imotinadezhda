// Влизане в Onyx 7.3. Паролата я пише само собственикът; тя отива направо до неговия Onyx и не се пази тук.
import { button, field, h, sheet } from './components.js';
import { signIn } from '../onyx.js';

/** @returns {Promise<boolean>} true when the owner is in */
export function askSignIn() {
  return new Promise((resolve) => {
    let inside = false;
    const password = field({ label: 'Парола', name: 'password', type: 'password', autocomplete: 'current-password', required: true });
    const go = button({ label: 'Влез', kind: 'primary', onClick: () => form.requestSubmit() });
    const form = h('form', { class: 'f', onSubmit: async (e) => {
      e.preventDefault();
      if (!password.input.value || go.disabled) return;
      go.disabled = true;
      const wrong = await signIn(password.input.value);
      go.disabled = false;
      password.input.value = '';
      password.setError(wrong || '');
      if (wrong) return void password.input.focus();
      inside = true;
      el.close();
    } }, h('p', { class: 'txt' }, 'Тед мисли с твоя модел Onyx 7.3. Влез с паролата, с която отваряш Onyx Studio.'), password, h('div', { class: 'btns' }, go));
    const el = sheet({ title: 'Вход в Onyx 7.3', content: form });
    el.closed.then(() => resolve(inside));
    password.input.focus();
  });
}
