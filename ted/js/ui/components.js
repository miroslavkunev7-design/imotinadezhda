// Shared building blocks. Every function takes one options object and returns an element. Text always goes in as text, never as HTML.
// Handlers may return a promise: a button is busy until it settles. A rejected promise with `user_message` is shown by app.js as a toast.
import { T } from '../texts/common.js';
import { icon } from './icons.js';
import { Av, hero, lookOf } from '../avatar.js';

const A = T.common.actions;
let counter = 0;
const uid = (name) => `${name}-${(counter += 1)}`;
const join = (...names) => names.filter(Boolean).join(' ');
const asIcon = (i) => (typeof i === 'string' ? icon(i) : i);

/** An address that would run code is dropped. */
const safeHref = (value) => {
  const text = String(value).replace(/[\u0000-\u0020]/g, '');
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(text);
  return !scheme || ['http', 'https', 'mailto', 'tel', 'blob'].includes(scheme[1].toLowerCase()) ? String(value) : '#';
};

/**
 * h('button', {class:'b', onClick:fn, 'aria-label':'…', dataset:{id}, style:{'--s':'80px'}}, 'text', child, [more])
 * null, undefined and false children are skipped. `value`, `checked`, `disabled`, `hidden`… are set as properties, the rest as attributes.
 * @param {string} tag @param {object|null} [attrs] @param {...any} children @returns {HTMLElement}
 */
export function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  let late;
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value === undefined || value === null) continue;
    if (/^on[A-Z]/.test(key)) el.addEventListener(key.slice(2).toLowerCase(), value);
    else if (key.toLowerCase() === 'innerhtml' || key.toLowerCase() === 'srcdoc' || /^on/i.test(key)) throw new TypeError(`h: ${key} is not allowed`);
    else if (key === 'style') {
      for (const [name, v] of Object.entries(value)) {
        if (name.startsWith('--')) el.style.setProperty(name, v);
        else el.style[name] = v;
      }
    } else if (key === 'dataset') Object.assign(el.dataset, value);
    else if (key === 'href') el.setAttribute('href', safeHref(value));
    else if (key === 'value') late = value; // a select needs its options first
    else if (['checked', 'disabled', 'hidden', 'selected', 'multiple', 'required', 'readOnly', 'open', 'inert'].includes(key)) el[key] = Boolean(value);
    else if (value !== false) el.setAttribute(key === 'className' ? 'class' : key, value === true ? '' : String(value));
    else if (key.startsWith('aria-')) el.setAttribute(key, 'false');
  }
  const add = (child) => {
    if (Array.isArray(child)) child.forEach(add);
    else if (child !== null && child !== undefined && child !== false && child !== true) el.append(typeof child === 'object' ? child : String(child));
  };
  children.forEach(add);
  if (late !== undefined) el.value = late;
  return el;
}

/** Runs a handler and keeps the control busy while its promise is open. */
function busyWhile(el, fn) {
  return (event) => {
    if (el.getAttribute('aria-busy') === 'true') return;
    const result = fn?.(event);
    if (!result || typeof result.then !== 'function') return;
    el.setAttribute('aria-busy', 'true');
    // finally() passes a rejection on, so app.js still sees it and tells the owner
    void Promise.resolve(result).finally(() => el.removeAttribute('aria-busy'));
  };
}

/**
 * @param {{label:string, icon?:string|Element, kind?:'plain'|'primary'|'light'|'danger'|'quiet', onClick?:(e:Event)=>any, disabled?:boolean,
 *   type?:'button'|'submit', href?:string, title?:string, class?:string}} o  primary = lime, for the one main action
 */
export function button({ label, icon: i, kind = 'plain', onClick, disabled = false, type = 'button', href, title, class: cls }) {
  const look = join('b', { primary: 'l', light: 'w', danger: 'r', quiet: 'q0' }[kind], cls);
  if (href !== undefined) return h('a', { class: look, href, title, onClick }, i && asIcon(i), label);
  const el = h('button', { class: look, type, disabled, title }, i && asIcon(i), h('span', null, label));
  if (onClick) el.addEventListener('click', busyWhile(el, onClick));
  return el;
}

/** A round button with a picture only; the label is its name for screen readers and its tooltip. @param {{icon:string|Element, label:string, onClick?:(e:Event)=>any, pressed?:boolean, badge?:number, disabled?:boolean, class?:string}} o el.setBadge(n) changes the number */
export function iconButton({ icon: i, label, onClick, pressed, badge: count, disabled = false, class: cls }) {
  const mark = h('i', { class: 'nb', hidden: true, 'aria-hidden': 'true' });
  const el = h('button', { class: join('rb', cls), type: 'button', 'aria-label': label, title: label, disabled, 'aria-pressed': pressed === undefined ? null : String(pressed) }, asIcon(i), mark);
  if (onClick) el.addEventListener('click', busyWhile(el, onClick));
  el.setBadge = (n, name) => {
    mark.hidden = !n;
    mark.textContent = n > 99 ? '99+' : String(n || '');
    el.setAttribute('aria-label', n && name ? `${label}: ${name}` : label);
  };
  el.setBadge(count);
  return el;
}

/** @param {{text:string, kind?:'plain'|'run'|'need'|'done'|'err'|'warn'}} o need = lime, "waiting for you" */
export const badge = ({ text, kind }) => h('span', { class: join('pill', kind !== 'plain' && kind) }, text);

/** @param {{label:string, icon?:string|Element, onClick?:(e:Event)=>any, pressed?:boolean, onRemove?:()=>void, disabled?:boolean}} o */
export function chip({ label, icon: i, onClick, pressed, onRemove, disabled = false }) {
  if (onRemove) return h('span', { class: 'chip' }, i && asIcon(i), h('span', null, label), h('button', { type: 'button', class: 'cx', 'aria-label': `${A.remove}: ${label}`, onClick: onRemove }, icon('x')));
  if (!onClick) return h('span', { class: 'chip' }, i && asIcon(i), h('span', null, label));
  const el = h('button', { type: 'button', class: 'chip', disabled, 'aria-pressed': pressed === undefined ? null : String(pressed) }, i && asIcon(i), h('span', null, label));
  el.addEventListener('click', busyWhile(el, onClick));
  return el;
}

/**
 * A glass card. With `onClick` or `href` its head is one big button or link; `actions` stay separate.
 * @param {{title?:string, subtitle?:string, icon?:string|Element, badge?:Element, content?:any, actions?:any[], onClick?:(e:Event)=>any, href?:string, tag?:string, class?:string}} o
 */
export function card({ title, subtitle, icon: i, badge: mark, content, actions, onClick, href, tag = 'article', class: cls }) {
  const inside = [i && h('span', { class: 'ic' }, asIcon(i)), h('span', null, title && h('b', null, title), subtitle && h('small', null, subtitle)), mark];
  const head = !(title || subtitle || i || mark) ? null
    : href !== undefined ? h('a', { class: 'kt', href }, inside, icon('go'))
      : onClick ? h('button', { class: 'kt', type: 'button' }, inside, icon('go'))
        : h('div', { class: 'kt' }, inside);
  if (onClick && href === undefined && head) head.addEventListener('click', busyWhile(head, onClick));
  return h(tag, { class: join('card', cls) }, head, content && h('div', { class: 'cc' }, content), actions?.length ? h('div', { class: 'btns' }, actions) : null);
}

/** @param {{items:any[], render?:(item:any, index:number)=>Element, empty?:Element, label?:string, class?:string}} o */
export function list({ items, render = (x) => x, empty, label, class: cls }) {
  if (!items.length && empty) return empty;
  return h('ul', { class: join('ls', cls), 'aria-label': label }, items.map((item, n) => h('li', null, render(item, n))));
}

/**
 * A labelled text field. el.input is the real control, el.setError(text) shows or clears an error.
 * @param {{label:string, name?:string, type?:string, value?:string, placeholder?:string, hint?:string, error?:string, multiline?:boolean, rows?:number, required?:boolean,
 *   maxlength?:number, autocomplete?:string, inputmode?:string, min?:string|number, max?:string|number, step?:string|number, disabled?:boolean, onInput?:(value:string, e:Event)=>void, onChange?:(value:string, e:Event)=>void}} o
 */
export function field({ label, hint, error, multiline = false, type = 'text', rows = 4, onInput, onChange, value = '', ...rest }) {
  const id = uid('f');
  const input = h(multiline ? 'textarea' : 'input', { id, class: 'fld', type: multiline ? null : type, rows: multiline ? rows : null, value, ...rest });
  if (onInput) input.addEventListener('input', (e) => onInput(input.value, e));
  if (onChange) input.addEventListener('change', (e) => onChange(input.value, e));
  return described(h('div', { class: 'fw' }, h('label', { for: id }, label), input), input, id, hint, error);
}

/** Hint and error under a control, tied to it for screen readers. */
function described(el, input, id, hint, error) {
  const problem = h('small', { class: 'er0', id: `${id}-e`, role: 'alert' });
  if (hint) el.append(h('small', { id: `${id}-h` }, hint));
  el.append(problem);
  el.input = input;
  el.setError = (text) => {
    problem.textContent = text || '';
    problem.hidden = !text;
    if (text) input.setAttribute('aria-invalid', 'true');
    else input.removeAttribute('aria-invalid');
    const ids = join(hint && `${id}-h`, text && `${id}-e`);
    if (ids) input.setAttribute('aria-describedby', ids);
    else input.removeAttribute('aria-describedby');
  };
  el.setError(error);
  return el;
}

/** @param {{label:string, options:Array<{value:string, label:string, disabled?:boolean}>, value?:string, name?:string, hint?:string, error?:string, disabled?:boolean, onChange?:(value:string, e:Event)=>any}} o el.input is the <select> */
export function select({ label, options, value, name, hint, error, disabled = false, onChange }) {
  const id = uid('s');
  const input = h('select', { id, class: 'fld', name, disabled, value }, options.map((o) => h('option', { value: o.value, disabled: o.disabled }, o.label)));
  if (onChange) input.addEventListener('change', (e) => onChange(input.value, e));
  return described(h('div', { class: 'fw' }, h('label', { for: id }, label), input), input, id, hint, error);
}

/**
 * A switch with its text. When onChange returns a promise that fails, the switch goes back. el.checked reads it, el.set(bool) changes it silently.
 * @param {{label:string, hint?:string, checked?:boolean, disabled?:boolean, onChange?:(checked:boolean)=>any}} o
 */
export function toggle({ label, hint, checked = false, disabled = false, onChange }) {
  const id = uid('t');
  let on = Boolean(checked);
  const sw = h('span', { class: 'sw' });
  const el = h('button', { class: 'row tg', type: 'button', role: 'switch', disabled, 'aria-checked': String(on), 'aria-labelledby': id, 'aria-describedby': hint ? `${id}-h` : null },
    h('span', null, h('b', { id }, label), hint && h('small', { id: `${id}-h` }, hint)), sw);
  el.set = (value) => {
    on = Boolean(value);
    el.setAttribute('aria-checked', String(on));
  };
  Object.defineProperty(el, 'checked', { get: () => on });
  el.addEventListener('click', busyWhile(el, () => {
    const next = !on;
    el.set(next);
    const result = onChange?.(next);
    if (result && typeof result.then === 'function') {
      return result.catch((e) => {
        el.set(!next);
        throw e;
      });
    }
    return undefined;
  }));
  return el;
}

/** @param {{items:Array<{id:string, label:string, badge?:number}>, active?:string, label?:string, onChange:(id:string)=>void}} o arrow keys move between them; el.select(id) changes it silently, el.setBadge(id, n) */
export function tabs({ items, active = items[0]?.id, label, onChange }) {
  const buttons = new Map();
  const el = h('div', { class: 'seg', role: 'tablist', 'aria-label': label });
  el.select = (id) => {
    for (const [key, b] of buttons) {
      b.setAttribute('aria-selected', String(key === id));
      b.setAttribute('tabindex', key === id ? '0' : '-1');
    }
  };
  el.setBadge = (id, n) => {
    const mark = buttons.get(id)?.lastElementChild;
    if (!mark) return;
    mark.hidden = !n;
    mark.textContent = String(n || '');
  };
  const pick = (id, focus) => {
    el.select(id);
    if (focus) buttons.get(id).focus();
    onChange(id);
  };
  for (const item of items) {
    const b = h('button', { type: 'button', role: 'tab', onClick: () => pick(item.id) }, h('span', null, item.label), h('i', { class: 'nb', hidden: !item.badge }, item.badge));
    b.addEventListener('keydown', (e) => {
      const n = items.findIndex((x) => x.id === item.id);
      const to = { ArrowRight: n + 1, ArrowLeft: n - 1, Home: 0, End: items.length - 1 }[e.key];
      if (to === undefined) return;
      e.preventDefault();
      pick(items[(to + items.length) % items.length].id, true);
    });
    buttons.set(item.id, b);
    el.append(b);
  }
  el.select(active);
  return el;
}

/** @param {{items:Array<{id?:string, title:string, subtitle?:string, icon?:string|Element, open?:boolean, content:any|(()=>any)}>}} o a function builds its content at the first opening */
export function accordion({ items }) {
  return h('div', { class: 'acc' }, items.map((item) => {
    const body = h('div', { class: 'ab' });
    let filled = false;
    const fill = () => {
      if (filled) return;
      filled = true;
      const content = typeof item.content === 'function' ? item.content() : item.content;
      body.append(...[content].flat(Infinity).filter((x) => x !== null && x !== undefined && x !== false));
    };
    const el = h('details', { class: 'grp', id: item.id, onToggle: () => { if (el.open) fill(); } },
      h('summary', { class: 'row' }, item.icon && asIcon(item.icon), h('span', null, h('b', null, item.title), item.subtitle && h('small', null, item.subtitle)), icon('chev')), body);
    if (item.open) {
      fill();
      el.open = true;
    }
    return el;
  }));
}

/** @param {{value:number|null, max?:number, label:string, text?:string, kind?:'warn'|'err'}} o value null = working, no end known; el.set(value, text) */
export function progress({ value, max = 100, label, text, kind }) {
  const bar = h('i');
  const note = h('small', null, text);
  const track = h('div', { class: join('pg', kind), role: 'progressbar', 'aria-label': label, 'aria-valuemin': '0', 'aria-valuemax': String(max) }, bar);
  const el = h('div', { class: 'pgw' }, h('div', null, h('span', null, label), note), track);
  el.set = (v, t) => {
    const known = Number.isFinite(v);
    track.classList.toggle('any', !known);
    bar.style.width = known ? `${Math.min(100, Math.max(0, max > 0 ? (v / max) * 100 : 0))}%` : '';
    if (known) track.setAttribute('aria-valuenow', String(v));
    else track.removeAttribute('aria-valuenow');
    if (t !== undefined) note.textContent = t;
  };
  el.set(value ?? NaN);
  return el;
}

/** @param {{columns:Array<{key:string, label:string, render?:(row:any)=>any, align?:'end'}>, rows:any[], caption?:string, empty?:Element}} o scrolls sideways on a phone */
export function table({ columns, rows, caption, empty }) {
  if (!rows.length && empty) return empty;
  const cls = (c) => (c.align === 'end' ? 'end' : null);
  return h('div', { class: 'tw', tabindex: '0', role: 'region', 'aria-label': caption }, h('table', { class: 'tb' },
    caption && h('caption', null, caption),
    h('thead', null, h('tr', null, columns.map((c) => h('th', { scope: 'col', class: cls(c) }, c.label)))),
    h('tbody', null, rows.map((row) => h('tr', null, columns.map((c) => h('td', { class: cls(c) }, c.render ? c.render(row) : row[c.key])))))));
}

/** @param {{title:string, text?:string, icon?:string|Element, hero?:Element, actions?:any[], role?:string}} o */
export function emptyState({ title, text, icon: i, hero: figure, actions, role }) {
  return h('div', { class: 'empty', role }, figure || (i && h('span', { class: 'ic' }, asIcon(i))), h('h2', null, title), text && h('p', null, text), actions?.length ? h('div', { class: 'btns' }, actions) : null);
}

/** Three bubbles. @param {{label?:string}} [o] */
export const spinner = ({ label = T.common.view.loading } = {}) => h('span', { class: 'think', role: 'status' }, h('span', { class: 'dots', 'aria-hidden': 'true' }, h('i'), h('i'), h('i')), h('span', null, label));

// ---- windows over the page: the browser's own <dialog> keeps the focus inside and closes on Esc ----
const open = [];
export const closeAll = () => { for (const el of [...open]) el.close(); };

/**
 * Both dialog() and sheet() open at once and return the element with: el.close(value) and el.closed (a promise of that value; null when dismissed).
 * @typedef {{title:string, text?:string, content?:any, actions?:Array<{label:string, kind?:string, icon?:string, value?:any, onClick?:(e:Event)=>any, keep?:boolean, disabled?:boolean}>, onClose?:(value:any)=>void, wide?:boolean, locked?:boolean}} WindowOptions
 *   An action closes the window with its `value` after onClick succeeds; `keep` leaves it open. `locked`: a click outside does not close it.
 */
function overlay({ title, text, content, actions = [], onClose, wide = false, locked = false }, cls) {
  const id = uid('d');
  const before = document.activeElement;
  let finish;
  let done = false;
  const box = h('div', { class: 'win0' },
    h('div', { class: 'wh' }, h('h2', { id }, title), iconButton({ icon: 'x', label: A.close, onClick: () => { el.close(null); } })),
    h('div', { class: 'wc' }, text && h('p', { id: `${id}-t` }, text), content),
    actions.length ? h('div', { class: 'btns' }, actions.map((a) => {
      const b = button({ ...a, onClick: (e) => {
        const result = a.onClick?.(e);
        if (a.keep) return result;
        if (result && typeof result.then === 'function') return result.then(() => { el.close(a.value ?? null); });
        el.close(a.value ?? null);
        return undefined;
      } });
      a.ref?.(b);
      return b;
    })) : null);
  const el = h('dialog', { class: join('ov', cls, wide && 'wide'), 'aria-labelledby': id, 'aria-describedby': text ? `${id}-t` : null }, box);
  const native = typeof el.close === 'function' ? el.close.bind(el) : null;
  el.closed = new Promise((resolve) => { finish = resolve; });
  el.close = (value = null) => {
    if (done) return;
    done = true;
    open.splice(open.indexOf(el), 1);
    if (native && el.open) native();
    el.remove();
    if (before?.isConnected) before.focus?.();
    onClose?.(value);
    finish(value);
  };
  el.addEventListener('cancel', (e) => {
    e.preventDefault?.();
    el.close(null);
  });
  el.addEventListener('close', () => el.close(null)); // the browser may close it by itself
  let pressed = false; // text selected inside and released outside is not a click outside
  el.addEventListener('pointerdown', (e) => { pressed = e.target === el; });
  el.addEventListener('click', (e) => { if (!locked && pressed && e.target === el) el.close(null); });
  open.push(el);
  document.body.append(el);
  if (typeof el.showModal === 'function') el.showModal();
  // start at the first field, else at the first answer (for a dangerous question that is Cancel)
  el.querySelector?.('.wc input, .wc textarea, .wc select, .win0 > .btns .b')?.focus?.();
  return el;
}
/** A window in the middle: a question or a short form. @param {WindowOptions} o */
export const dialog = (o) => overlay(o, 'dlg');
/** A sheet: from below on a phone, in the middle on a wide screen. @param {WindowOptions} o */
export const sheet = (o) => overlay(o, 'sht');

/** @param {{title:string, text:string, ok:string, danger?:boolean, type_to_confirm?:string}} o @returns {Promise<boolean>} */
export async function confirmDialog({ title, text, ok, danger = false, type_to_confirm: word }) {
  let go;
  const typed = word && field({ label: T.common.confirm.type(word), autocomplete: 'off', onInput: (v) => { go.disabled = v.trim() !== word; } });
  const el = dialog({
    title, text, content: typed, locked: danger,
    actions: [{ label: A.cancel, value: false }, { label: ok, kind: danger ? 'danger' : 'primary', value: true, disabled: Boolean(word), ref: (b) => { go = b; } }],
  });
  return (await el.closed) === true;
}

/** A short note at the bottom; errors stay longer. @param {{text:string, kind?:'ok'|'error'}} o */
export function toast({ text, kind = 'ok' }) {
  const host = open.at(-1) || document.body; // a modal window hides everything outside it from screen readers
  for (const old of document.querySelectorAll('.toast')) old.remove();
  const el = h('div', { class: join('toast', kind === 'error' && 'err'), role: kind === 'error' ? 'alert' : 'status' }, icon(kind === 'error' ? 'warn' : 'ok'), h('span', null, text));
  host.append(el);
  const timer = setTimeout(() => el.remove(), kind === 'error' ? 7000 : 3500);
  timer.unref?.();
  el.addEventListener('click', () => el.remove());
  return el;
}

/**
 * The hero editor of setup, settings and "change the look": 26 ice heroes, a figure made of parts, pets, nine colours, a live preview.
 * @param {{look?:object, color?:string, preview?:boolean, onChange?:(v:{look:object, color:string})=>void}} o el.value = {look, color}, ready for the API
 */
export function heroPicker({ look, color, preview = true, onChange }) {
  const L = T.common.look;
  const start = lookOf({ look, color });
  let value = { look: { ...start }, color: start.color };
  delete value.look.color;
  const parts = { shape: Av.SHAPES, eyes: Av.EYES, glasses: Av.GL, acc: Av.ACC };
  const nameOf = (x) => x.n || x[0];
  const defaults = { char: { ...Av.PRE[0], color: undefined }, ice: { kind: 'ted' }, pet: { kind: 'pet', petId: 'medusa' } };
  const clean = (l) => Object.fromEntries(Object.entries(l).filter(([k, v]) => k !== 'color' && v !== undefined));
  let kind = ['ice', 'char', 'pet'].includes(value.look.kind) ? value.look.kind : 'ice';
  const figure = preview && hero({ look: value.look, color: value.color, class: 'hh', label: L.preview });
  const body = h('div', { class: 'gr0' });
  const colors = h('div', { class: 'cl', role: 'group', 'aria-label': L.color });
  const el = h('div', { class: 'edt' });

  const option = (l, name, pressed, pick) => {
    const pic = hero({ look: l, color: value.color, live: false, size: '76px' });
    return h('button', { class: 'op', type: 'button', 'aria-pressed': String(pressed), 'aria-label': name, title: name, onClick: pick }, pic, h('b', null, name));
  };
  const change = (next, focusKey) => {
    value = { ...value, ...next };
    figure?.setLook(value.look, value.color);
    draw(focusKey);
    onChange?.(value);
  };
  const group = (name, entries, showName = true) => h('div', { role: 'group', 'aria-label': name }, showName && h('p', { class: 'sec' }, name), h('div', { class: 'gr' }, entries));

  function draw(focusKey) {
    const l = value.look;
    if (kind === 'ice') {
      body.replaceChildren(group(L.heroes, [option({ kind: 'ted' }, 'Тед', l.kind === 'ted', () => change({ look: { kind: 'ted' } }, 'ice:ted'))].concat(Object.entries(Av.ICE).map(([id, [name, own]]) => option({ kind: 'ice', ice: id }, name, l.kind === 'ice' && l.ice === id,
        () => change({ look: { kind: 'ice', ice: id }, color: own || value.color }, `ice:${id}`)))), false));
    } else if (kind === 'pet') {
      const mine = l.kind === 'pet' && l.pet?.rows ? l.pet : null;
      body.replaceChildren(
        group(L.kinds.pet, [
          mine && option({ kind: 'pet', pet: mine }, L.hatched, true, () => {}),
          ...Object.entries(Av.PETS).map(([id, [name]]) => option({ kind: 'pet', petId: id }, name, l.kind === 'pet' && !mine && l.petId === id, () => change({ look: { kind: 'pet', petId: id } }, `pet:${id}`))),
        ].filter(Boolean), false),
        // every press makes another one; it is kept only when the look is saved
        h('div', { class: 'btns' }, button({ label: mine ? L.hatchAgain : L.hatch, icon: 'spark', onClick: () => {
          change({ look: { kind: 'pet', pet: Av.hatch() } });
          body.querySelector('.btns button')?.focus({ preventScroll: true });
        } })));
    } else {
      const now = l.kind === 'char' ? l : clean(defaults.char);
      body.replaceChildren(...Object.entries(parts).map(([part, all]) => group(L.parts[part], Object.entries(all).map(([id, x]) => {
        const next = { ...clean(now), [part]: id };
        return option(next, nameOf(x), l.kind === 'char' && now[part] === id, () => change({ look: next }, `${part}:${id}`));
      }))));
    }
    colors.replaceChildren(...Object.entries(Av.COLORS).map(([id, [name, hex]]) => h('button', { type: 'button', 'aria-label': name, title: name, 'aria-pressed': String(value.color === id), style: { backgroundColor: hex }, onClick: () => change({ color: id }, `color:${id}`) })));
    // the buttons are new after every choice: the keyboard stays where it was
    if (!focusKey) return;
    const part = Object.keys(parts).indexOf(focusKey.split(':')[0]);
    const place = focusKey.startsWith('color:') ? colors : part >= 0 ? body.children[part] : body;
    place?.querySelector('[aria-pressed=true]')?.focus({ preventScroll: true });
  }
  const kinds = tabs({ label: L.kindsLabel, active: kind, items: Object.entries(L.kinds).map(([id, label]) => ({ id, label })), onChange: (id) => { kind = id; draw(); } });
  draw();
  el.append(...[figure && h('div', { class: 'er' }, figure), h('div', { class: 'el' }, kinds, body, colors)].filter(Boolean));
  Object.defineProperty(el, 'value', { get: () => value });
  return el;
}
