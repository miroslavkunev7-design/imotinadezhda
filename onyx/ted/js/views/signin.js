// Sign-in: a one-time address from the terminal, or a link by mail when config.js names a Supabase project; then a code, when the second step is on.
// The token leaves the address (and the browser's history) before anything else happens with it.
import { T } from '../texts/chat.js';
import { hero, lookOf } from '../avatar.js';
import { button, field, h, spinner } from '../ui/components.js';

const W = T.chat.signin;
let turn = 0;

export async function mount(el, params, ctx) {
  const mine = ++turn;
  const token = params.query?.t;
  if (token) history.replaceState(null, '', `${location.pathname}${location.search}#/signin`);
  const body = h('div', { class: 'st' });
  const face = (state) => hero({ look: lookOf(ctx.state.get('agent')), class: 'hh', state });
  const show = (state, ...parts) => body.replaceChildren(face(state), h('h1', null, W.title), ...parts.filter(Boolean));
  el.append(body);

  /** The second step. `pass` gets the code and signs in with it. */
  function askCode(pass, problem = '') {
    const code = field({ label: W.code, name: 'code', autocomplete: 'one-time-code', required: true, hint: W.codeHint, maxLength: 24, spellcheck: 'false' });
    const go = button({ label: W.codeSend, kind: 'primary', type: 'submit' });
    show('idle', h('p', null, W.codeText), h('form', { class: 'f', novalidate: true, onSubmit: async (e) => {
      e.preventDefault();
      const typed = code.input.value.trim();
      if (!typed) {
        code.setError(W.codeEmpty);
        return code.input.focus();
      }
      go.disabled = true;
      return pass(typed);
    } }, code, go));
    if (problem) code.setError(problem);
    code.input.focus?.();
  }

  async function passStep(code) {
    try {
      await ctx.api.auth.passSecondStep(code);
    } catch (e) {
      if (mine === turn) askCode(passStep, e?.user_message || W.offline);
      return;
    }
    if (mine === turn) ctx.navigate('#/chat');
  }

  async function exchange(code) {
    show('work', spinner({ label: W.working }));
    try {
      await ctx.api.auth.exchange(token, code);
    } catch (e) {
      if (mine !== turn) return;
      if (e?.details?.second_step) {
        askCode(exchange, code ? e.user_message : '');
        return;
      }
      // the token may still be good when the server did not answer, so it stays in memory for another try
      if (['offline', 'timeout', 'bad_response'].includes(e?.code) || e?.status >= 500) {
        show('sleep', h('p', { role: 'alert' }, W.offline), button({ label: W.retry, kind: 'primary', icon: 're', onClick: () => exchange(code) }));
      } else help(e?.code === 'rate_limited' ? e.user_message : W.old);
      return;
    }
    if (mine === turn) ctx.navigate('#/chat');
  }

  function help(problem) {
    if (globalThis.KAPKA_CONFIG?.supabaseUrl) return byMail(problem);
    return show('idle', problem ? h('p', { role: 'alert' }, problem) : null, h('p', null, W.local), h('div', { class: 'code' }, h('pre', { tabindex: '0' }, h('code', null, W.command))));
  }

  function byMail(problem, last = '') {
    const email = field({ label: W.email, type: 'email', name: 'email', autocomplete: 'email', required: true, value: last });
    const send = async () => {
      const to = email.input.value.trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
        email.setError(W.emailBad);
        email.input.focus();
        return;
      }
      email.setError('');
      submit.disabled = true;
      try {
        await ctx.api.auth.sendLink(to, `${location.origin}${location.pathname}`);
        if (mine === turn) show('idle', h('p', { role: 'status' }, h('b', null, W.sent), h('br'), W.sentText(to)), button({ label: W.other, onClick: () => byMail('', to) }));
      } catch (e) {
        email.setError(e?.user_message || String(e?.message || e));
      } finally {
        submit.disabled = false;
      }
    };
    const submit = button({ label: W.emailSend, kind: 'primary', type: 'submit' });
    show('idle', problem ? h('p', { role: 'alert' }, problem) : null, h('p', null, W.emailText),
      h('form', { class: 'f', novalidate: true, onSubmit: (e) => { e.preventDefault(); return send(); } }, email, submit));
  }

  if (token) await exchange();
  else if (params.query?.code) askCode(passStep);
  else help(params.query?.error ? W.old : '');
}

export function unmount() {
  turn += 1;
}
