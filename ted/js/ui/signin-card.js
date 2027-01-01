// The card for a website sign-in. The password never passes through here: the owner types it in a separate private form,
// picks an item of the password manager, or drives the computer. This card only starts one of the three and says when it is done.
import { T } from '../texts/chat.js';
import { button, field, h } from './components.js';
import { icon } from './icons.js';
import { dateTime } from './time.js';
import { own } from './approval-card.js';

const W = T.chat.signinCard;
const OPEN = ['pending', 'filling', 'failed'];
const STATUS_KIND = { pending: 'need', filling: 'need', done: 'done', failed: 'err', expired: 'warn' };

/** Only a web address may be opened. */
function webAddress(value) {
  try {
    const url = new URL(String(value), globalThis.location?.href);
    return ['http:', 'https:'].includes(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

/**
 * @param {{request:object, api:import('../api.js').Api, agentName:string, tz?:string, computerHref?:string, compact?:boolean, onChange?:(request:object)=>void}} o
 * @returns {HTMLElement} el.update(request) takes news from signin.updated
 */
export function signinCard({ request, api, agentName, tz, computerHref = '#/computer/cloud', compact = false, onChange }) {
  let r = { ...request };
  let step = null; // the answer of /start
  let notice = '';
  let page = null; // the answer of /preview, only until something begins
  const el = h('article', { class: 'card sg', 'aria-label': W.title(agentName) });
  const remember = h('input', { type: 'checkbox', checked: true });

  /** Every call goes through here: the text of a failure stays on the card. */
  const doing = (fn) => async () => {
    notice = '';
    try {
      await fn();
    } catch (e) {
      if (e?.status === 401) throw e;
      if (e?.code === 'invalid_state' || e?.code === 'not_found') {
        const fresh = await api.signin.list().then((x) => x.items.find((i) => i.id === r.id), () => null);
        if (fresh) r = { ...r, ...fresh };
      }
      notice = e?.user_message || String(e?.message || e);
    }
    draw();
  };
  const look = doing(async () => { page = await api.signin.preview(r.id); });
  function pageView() {
    const png = typeof page.png_base64 === 'string' && /^[A-Za-z0-9+/=]+$/.test(page.png_base64) ? page.png_base64 : null;
    return [h('p', { class: 'txt', role: 'status' }, page.on_site ? W.previewOn : W.previewOff), page.url ? h('p', { class: 'cc', style: { overflowWrap: 'anywhere' } }, String(page.url)) : null,
      png ? h('img', { class: 'big', alt: W.previewAlt(String(r.origin || '')), src: `data:image/png;base64,${png}` }) : h('p', { class: 'txt' }, W.previewNone)].filter(Boolean);
  }
  const start = (method) => doing(async () => {
    page = null;
    step = { method, ...(await api.signin.start(r.id, method)) };
    r = { ...r, ...step.request };
    const address = step.form_url && webAddress(step.form_url);
    if (address) globalThis.open?.(address, '_blank', 'noopener,noreferrer');
    onChange?.(r);
  });
  const fill = (values) => doing(async () => {
    const { result } = await api.signin.fill(r.id, values);
    step = { ...step, result };
    if (result === 'failed') notice = W.failed;
  });
  const done = doing(async () => {
    const answer = await api.signin.done(r.id, { save_reference: remember.checked });
    r = { ...r, ...answer.request };
    onChange?.(r);
  });
  const skip = doing(async () => {
    r = { ...r, ...(await api.signin.skip(r.id)).request };
    onChange?.(r);
  });

  function stage() {
    if (!step) return [];
    if (step.method === 'owner_typed') {
      const address = step.form_url && webAddress(step.form_url);
      return address ? [h('p', { class: 'txt' }, W.formOpened), h('a', { class: 'b', href: address, target: '_blank', rel: 'noopener noreferrer' }, icon('out'), W.openForm)] : [h('p', { class: 'txt' }, W.formLocal)];
    }
    if (step.method === 'takeover') {
      const viewer = step.viewer?.url && webAddress(step.viewer.url);
      return [h('p', { class: 'txt' }, W.takeoverText), viewer ? h('a', { class: 'b', href: viewer, target: '_blank', rel: 'noopener noreferrer' }, icon('pc'), W.openComputer) : h('a', { class: 'b', href: computerHref }, icon('pc'), W.openComputer)];
    }
    if (step.result === 'needs_code') {
      const code = field({ label: W.code, autocomplete: 'one-time-code', inputmode: 'numeric', maxlength: 12 });
      return [h('p', { class: 'txt' }, W.codeNeeded), code, button({ label: W.codeSend, onClick: () => { const value = code.input.value.trim(); code.input.value = ''; return value ? fill({ code: value })() : undefined; } })];
    }
    if (step.result === 'done') return [h('p', { class: 'txt' }, W.filled)];
    const items = Array.isArray(step.items) ? step.items : [];
    if (!items.length) return [h('p', { class: 'txt' }, W.noItems)];
    return [h('p', { class: 'sec' }, W.items), ...items.map((item) => h('button', { class: 'row', type: 'button', onClick: fill({ vault_ref: item.vault_ref }) }, h('span', { class: 'ic' }, icon('key')), h('span', null, h('b', null, item.title), h('small', null, item.username_hint))))];
  }

  function draw() {
    const open = OPEN.includes(r.status);
    const head = h('div', { class: 'kt' }, h('span', { class: 'ic' }, icon('key')), h('span', null, h('small', null, W.title(agentName)), h('b', { style: { fontSize: '20px' } }, String(r.origin || ''))),
      h('span', { class: `pill ${own(STATUS_KIND, r.status) || ''}`.trim(), role: 'status' }, own(W.status, r.status) || ''));
    el.classList.toggle('need', open);
    if (!open && compact) return el.replaceChildren(head);
    const other = (method, kind) => (step?.method === method ? null : button({ label: W[method], kind, onClick: start(method) }));
    return el.replaceChildren(...[
      head,
      r.reason ? h('p', { class: 'cc' }, String(r.reason)) : null,
      open ? h('p', { class: 'txt' }, W.safe) : null,
      ...(open ? stage() : []),
      ...(page && !step && r.status === 'pending' ? pageView() : []),
      notice ? h('p', { class: 'txt', role: 'alert' }, notice) : null,
      open && step ? h('label', { class: 'row s' }, remember, h('span', null, W.remember)) : null,
      open ? h('div', { class: 'btns' }, step ? button({ label: W.done, kind: 'primary', onClick: done }) : null, other('owner_typed', step ? 'plain' : 'primary'), other('password_manager'), other('takeover'), !step && r.status === 'pending' ? button({ label: W.preview, icon: 'eye', onClick: look }) : null, button({ label: W.skip, kind: 'quiet', onClick: skip })) : null,
      open && r.expires_at ? h('p', { class: 'note' }, W.expires(dateTime(r.expires_at, { tz }))) : null,
    ].filter(Boolean));
  }

  el.update = (next) => {
    const before = r.status;
    r = { ...r, ...next, id: r.id };
    if (r.status !== before) draw();
  };
  Object.defineProperty(el, 'request', { get: () => r });
  draw();
  return el;
}
