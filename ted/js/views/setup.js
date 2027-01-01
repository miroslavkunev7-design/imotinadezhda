// First-run setup: one scrolling sheet with the hero changing as the owner chooses. Nothing here asks for keys or accounts.
import { T } from '../texts/chat.js';
import { T as C } from '../texts/common.js';
import { hero, lookOf } from '../avatar.js';
import { button, chip, field, h, heroPicker, select } from '../ui/components.js';
import { connectList } from '../ui/connect-card.js';

const W = T.chat.setup;
const HANDLE = /^[a-z0-9-]{3,40}$/;
let typed = null; // what was filled in, so a lost connection or a reload of the view does not empty the sheet
let cleanup = null;

function zones(current) {
  let all = [];
  try {
    all = Intl.supportedValuesOf('timeZone');
  } catch {
    // an older browser: only its own zone
  }
  return [...new Set([current, ...all])].map((z) => ({ value: z, label: z.replaceAll('_', ' ') }));
}

export function mount(el, params, ctx) {
  const { api, state } = ctx;
  const agent = state.get('agent');
  const browserZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Sofia';
  typed ??= {
    name: agent?.name || C.common.app, handle: '', look: lookOf(agent), instructions: '', approval: 'ask_me', first: '',
    you: state.get('profile')?.display_name || '', timezone: browserZone,
  };
  const v = typed;
  let timer = null;
  let turn = 0;
  let dead = false;

  const top = hero({ look: v.look, color: v.look.color, class: 'hh' });
  const name = field({ label: W.name, value: v.name, required: true, maxlength: 40, autocomplete: 'off', onInput: (t) => { v.name = t; name.setError(''); } });
  const free = h('small', { role: 'status' });
  const take = h('div', { class: 'chips' });
  const handle = field({ label: `${W.handle} (${C.common.form.optional})`, hint: W.handleHint, value: v.handle, maxlength: 41, autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', onInput: (t) => {
    v.handle = t.trim().toLowerCase().replace(/^@/, '');
    clearTimeout(timer);
    turn += 1;
    free.textContent = '';
    take.replaceChildren();
    handle.setError('');
    if (v.handle) timer = setTimeout(check, 400);
  } });
  handle.append(free, take);
  async function check() {
    const asked = v.handle;
    const mine = ++turn;
    if (!HANDLE.test(asked)) return handle.setError(W.handleBad);
    try {
      const { available, suggestion } = await api.agent.checkHandle(asked);
      if (dead || mine !== turn) return undefined;
      if (available) free.textContent = W.handleFree(asked);
      else {
        handle.setError(W.handleTaken(asked));
        if (suggestion) take.replaceChildren(chip({ label: W.handleUse(suggestion), onClick: () => { handle.input.value = suggestion; v.handle = suggestion; return check(); } }));
      }
    } catch {
      // the server checks again when the setup is sent
    }
    if (!dead && mine === turn && !handle.input.getAttribute('aria-invalid')) take.replaceChildren();
    return undefined;
  }

  const picker = heroPicker({ look: v.look, color: v.look.color, onChange: (value) => {
    v.look = { ...value.look, color: value.color };
    top.setLook(v.look);
  } });
  /** Example chips add their sentence to the box, and take it out again. */
  const withIdeas = (box, ideas, key) => h('div', { class: 'chips' }, ideas.map((text) => chip({ label: text, onClick: () => {
    const now = box.input.value.trim();
    box.input.value = now.includes(text) ? now.replace(text, '').replace(/\s{2,}/g, ' ').trim() : [now, text].filter(Boolean).join(' ');
    v[key] = box.input.value;
    box.input.focus();
  } })));
  const how = field({ label: W.instructions, placeholder: W.instructionsPlaceholder, multiline: true, rows: 3, maxlength: 8000, value: v.instructions, onInput: (t) => { v.instructions = t; } });
  const first = field({ label: W.firstLabel, hint: W.firstHint, placeholder: W.firstPlaceholder, multiline: true, rows: 2, maxlength: 2000, value: v.first, onInput: (t) => { v.first = t; } });
  const mode = (id, label, hint) => h('label', { class: 'row' }, h('input', { type: 'radio', name: 'approval', value: id, checked: v.approval === id, onChange: () => { v.approval = id; } }), h('span', null, h('b', null, label), h('small', null, hint)));
  const you = field({ label: `${W.yourName} (${C.common.form.optional})`, value: v.you, maxlength: 80, autocomplete: 'given-name', onInput: (t) => { v.you = t; } });
  const zone = select({ label: W.timezone, options: zones(v.timezone), value: v.timezone, onChange: (z) => { v.timezone = z; } });
  const problem = h('p', { class: 'txt', role: 'alert', hidden: true });
  const start = button({ label: W.start, kind: 'primary', type: 'submit' });

  async function submit() {
    problem.hidden = true;
    const called = v.name.trim();
    const bad = !called ? name : v.handle && !HANDLE.test(v.handle) ? handle : null;
    if (bad) {
      bad.setError(bad === name ? W.nameEmpty : W.handleBad);
      bad.input.focus();
      return;
    }
    const { color, ...look } = v.look;
    const body = { name: called, look, color, timezone: v.timezone };
    if (v.handle) body.handle = v.handle;
    if (v.first.trim()) body.first_responsibility = v.first.trim();
    if (v.instructions.trim()) body.custom_instructions = v.instructions.trim();
    if (v.you.trim()) body.display_name = v.you.trim();
    start.disabled = true;
    try {
      let { agent: made } = await api.agent.setup(body);
      if (v.approval !== 'ask_me') {
        // a setting of its own: the setup call has no such field
        try {
          made = (await api.agent.update({ approval_mode: v.approval })).agent || made;
        } catch (e) {
          if (e?.status === 401) throw e;
          ctx.toast(W.modeFailed, 'error');
        }
      }
      typed = null;
      state.set('agent', made);
      if (!dead) apps();
    } catch (e) {
      if (e?.status === 401) throw e;
      if (e?.code === 'conflict' && v.handle) {
        handle.setError(e.user_message);
        handle.input.focus();
        void check();
      }
      problem.textContent = e?.user_message || String(e?.message || e);
      problem.hidden = false;
      start.disabled = false;
    }
  }

  /** After the setup: the apps, only if the owner wants. Kapka already exists, so leaving now loses nothing. */
  let listed = null;
  function apps() {
    const next = h('div', { class: 'btns', style: { justifyContent: 'center', marginBottom: '26px' } }, button({ label: W.appsSkip, kind: 'primary', href: '#/chat' }));
    listed = connectList({ api, bus: ctx.bus, areas: ['mail', 'calendar', 'drive', 'contacts'], onConnected: () => { next.replaceChildren(button({ label: W.appsDone, kind: 'primary', href: '#/chat' })); } });
    const heading = h('h1', { tabindex: '-1', style: { outline: 'none' } }, W.appsTitle);
    el.replaceChildren(h('div', { class: 'st' }, top, heading, h('p', null, W.appsText), next), h('div', { class: 'sheet0' }, h('section', null, listed.el)));
    heading.focus();
    heading.scrollIntoView?.({ block: 'nearest' });
  }

  el.append(h('div', { class: 'st' }, top, h('h1', null, W.title), h('p', null, W.text)),
    h('form', { class: 'sheet0', novalidate: true, onSubmit: (e) => { e.preventDefault(); return submit(); } },
      h('section', null, h('h2', { style: { marginBottom: '12px' } }, W.nameTitle), h('div', { class: 'f2' }, name, handle)),
      h('section', null, h('h2', { style: { marginBottom: '12px' } }, W.look), picker),
      h('section', null, h('h2', { style: { marginBottom: '12px' } }, W.how), how, withIdeas(how, W.instructionIdeas, 'instructions'),
        h('div', { role: 'radiogroup', 'aria-label': W.approval }, h('p', { class: 'sec' }, W.approval), mode('ask_me', W.approvalAsk, W.approvalAskHint), mode('review_for_me', W.approvalReview, W.approvalReviewHint))),
      h('section', null, h('h2', { style: { marginBottom: '12px' } }, W.first), first, withIdeas(first, W.firstIdeas, 'first')),
      h('section', null, h('h2', { style: { marginBottom: '12px' } }, W.you), h('div', { class: 'f2' }, you, zone)),
      h('section', null, problem, h('div', { class: 'btns' }, start))));
  cleanup = () => { dead = true; clearTimeout(timer); listed?.destroy(); };
}

export function unmount() {
  cleanup?.();
  cleanup = null;
}
