// The owner's own form for signing in to a site on Kapka's computer. What is typed goes straight to that site:
// nothing is kept in the browser, nothing is written to the console, and the key of the form leaves the address at once.
import { T as C } from './texts/common.js';
import { T } from './texts/work.js';
import { createApi } from './api.js';
import { button, emptyState, field, h, spinner } from './ui/components.js';
import { icon } from './ui/icons.js';
import { clock } from './ui/time.js';

const W = T.work.signin;
const errorText = (e) => e?.user_message || C.common.errors.internal;
const GONE = [400, 401, 403, 404, 409, 410];
const USED = [401, 403, 404, 410];

/** Reads the key after '#' and takes it out of the address and the history. A key anywhere else is not accepted. @returns {string|null} */
export function takeToken(place = location, past = history) {
  const token = /^#([\w-]{16,200})$/.exec(place.hash || '')?.[1] ?? null;
  if (place.hash) past.replaceState(null, '', place.pathname);
  return token;
}

/** @param {{root:HTMLElement, token:string|null, api:object, framed?:boolean}} o */
export async function openPrivateSignin({ root, token, api, framed = false }) {
  const say = (title, text, name = 'lock', role = 'alert') => root.replaceChildren(emptyState({ icon: name, title, text, role }));
  // inside another site the address of that site would be shown, and this form could be covered with something else
  if (framed) return say(W.title, W.framed);
  if (!token) return say(W.gone, W.goneText);
  root.replaceChildren(spinner());
  let form;
  try {
    form = await api.privateSignin.get(token);
  } catch (e) {
    if (GONE.includes(e?.status)) return say(W.gone, W.goneText);
    return root.replaceChildren(emptyState({ icon: 'warn', title: W.title, text: errorText(e), role: 'alert', actions: [button({ label: T.work.shared.retry, kind: 'primary', onClick: () => openPrivateSignin({ root, token, api, framed }) })] }));
  }
  return draw(form.needs_code === true);

  function draw(codeOnly, problem = '') {
    const make = (o) => {
      const f = field(o);
      f.input.setAttribute('autocapitalize', 'none');
      f.input.setAttribute('autocorrect', 'off');
      f.input.setAttribute('spellcheck', 'false');
      return f;
    };
    // the usual names, so the password manager of the browser knows the fields
    const fields = codeOnly
      ? { code: make({ label: W.code, name: 'code', autocomplete: 'one-time-code', maxlength: 100 }) }
      : { username: make({ label: W.username, name: 'username', autocomplete: 'username', maxlength: 500 }), password: make({ label: W.password, name: 'password', type: 'password', autocomplete: 'current-password', maxlength: 1000 }) };
    if (codeOnly) fields.code.input.setAttribute('inputmode', 'text');
    // only when the owner has connected a password manager, and never ticked in advance
    const save = !codeOnly && form.can_save === true ? h('input', { type: 'checkbox', name: 'save' }) : null;
    const wrong = h('p', { class: 'txt', role: 'alert' }, problem);
    const go = h('button', { class: 'b l', type: 'submit' }, icon('lock'), W.send);
    let sending = false;
    const submit = async (event) => {
      event.preventDefault();
      if (sending) return;
      const body = {};
      for (const [key, f] of Object.entries(fields)) if (f.input.value) body[key] = f.input.value;
      if (!Object.keys(body).length) {
        wrong.textContent = codeOnly ? W.codeEmpty : W.empty;
        Object.values(fields)[0].input.focus();
        return;
      }
      if (save?.checked && body.username && body.password) body.save = true;
      sending = true;
      go.disabled = true;
      go.setAttribute('aria-busy', 'true');
      wrong.textContent = W.sending;
      const request = api.privateSignin.send(token, body);
      // from here the only copy is on its way to the site
      for (const f of Object.values(fields)) f.input.value = '';
      let answer;
      try {
        answer = await request;
      } catch (e) {
        if (USED.includes(e?.status)) say(W.gone, W.goneText);
        else draw(codeOnly, `${errorText(e)} ${W.again}`);
        return;
      }
      const kept = Object.hasOwn(W.saved, answer.saved ?? '') ? W.saved[answer.saved] : '';
      if (answer.result === 'done') say(W.done, [W.doneText, kept].filter(Boolean).join(' '), 'ok', 'status');
      else if (answer.result === 'needs_code') draw(true, kept);
      else draw(codeOnly, W.failed);
    };
    root.replaceChildren(h('form', { class: 'card', method: 'post', style: { width: 'min(100%, 440px)', textAlign: 'start' }, onSubmit: submit },
      h('h1', { class: 'sec', style: { margin: '0 0 6px' } }, W.title),
      h('p', { class: 'txt', style: { margin: '0' } }, W.into),
      h('p', { style: { margin: '2px 0 6px', fontSize: 'clamp(21px, 6vw, 28px)', fontWeight: '700', lineHeight: '1.2', overflowWrap: 'anywhere' } }, form.origin),
      h('p', { class: 'txt' }, codeOnly ? W.codeText : W.check),
      Object.values(fields), save ? h('label', { class: 'row s' }, save, h('span', null, W.save)) : null, wrong, h('div', { class: 'btns' }, go),
      h('p', { class: 'txt', style: { marginBottom: '0' } }, W.safe, form.expires_at ? ` ${W.until(clock(form.expires_at))}` : '')));
    Object.values(fields)[0].input.focus();
  }
}

const place = typeof document !== 'undefined' ? document.getElementById('private-signin') : null;
if (place) {
  const api = createApi({ base: globalThis.KAPKA_CONFIG?.apiBase || '', onEvent() {}, onReset() {}, onStatus() {} });
  const start = () => openPrivateSignin({ root: place, token: takeToken(), api, framed: window.top !== window.self });
  void start();
  globalThis.addEventListener('hashchange', () => { if (location.hash) void start(); });
}
