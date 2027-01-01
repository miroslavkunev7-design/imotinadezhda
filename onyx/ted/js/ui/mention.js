// The list that opens after "@" in a text field: Kapka, people, pages and chats. Arrows and Enter choose, Escape closes; the typing never stops.
import { h } from './components.js';
import { icon } from './icons.js';

/** "@" at the beginning of a word, and what is typed after it up to the caret; a name may hold spaces. */
const OPEN = /(?:^|[\s(])@([\p{L}\p{N}][\p{L}\p{N} ._-]{0,40})?$/u;
const EACH = 5;
let count = 0;

/** The line the caret is in, when it is a request: "@name do this". @param {string} text @param {number} at @param {string[]} names @returns {{quote:string, start:number, end:number, text:string}|null} */
export function requestAt(text, at, names) {
  const from = text.lastIndexOf('\n', at - 1) + 1;
  const next = text.indexOf('\n', at);
  const end = next < 0 ? text.length : next;
  const line = text.slice(from, end);
  const lead = /^\s*(?:(?:[-*+•]|\d{1,3}[.)])\s+)?/.exec(line)[0].length;
  const quote = line.slice(lead).trimEnd();
  const words = asks(quote, names, true);
  return words && quote.length <= 2000 ? { quote, start: from + lead, end: from + lead + quote.length, text: words } : null;
}

/** What stands after "@name", or null. `first`: only at the very beginning. @returns {string|null} */
export function asks(text, names, first = false) {
  const low = text.toLowerCase();
  for (const name of names) {
    const mark = `@${name.toLowerCase()}`;
    for (let at = low.indexOf(mark); at >= 0; at = low.indexOf(mark, at + 1)) {
      if (first && at > 0) break;
      const before = text[at - 1];
      const after = text[at + mark.length];
      if ((before === undefined || /[\s(,.;:!?„"]/.test(before)) && (after === undefined || !/[\p{L}\p{N}_]/u.test(after))) {
        const rest = text.slice(at + mark.length).replace(/^[\s,:.–-]+/, '').trim();
        if (rest || !first) return rest;
      }
    }
  }
  return null;
}

/**
 * @param {{input:HTMLTextAreaElement, label:string, sections:()=>Promise<Array<{title:string, icon:string, items:Array<{label:string, insert:string}>}>>}} o
 *   sections is asked once for each opening; what it cannot get is simply not in the list
 * @returns {{el:HTMLElement, open:boolean, close:()=>void}} el goes right under the field
 */
export function mentionMenu({ input, label, sections }) {
  const id = `mention-${(count += 1)}`;
  const el = h('div', { class: 'grp', id, role: 'listbox', 'aria-label': label, hidden: true, style: { margin: '6px 0 10px', maxHeight: '260px', overflowY: 'auto' }, onPointerdown: (e) => e.preventDefault() });
  let loaded = null;
  let rows = [];
  let active = 0;
  let turn = 0;

  function close() {
    turn += 1;
    loaded = null;
    rows = [];
    el.hidden = true;
    input.removeAttribute('aria-activedescendant');
    input.removeAttribute('aria-controls');
  }
  const typed = () => {
    if (input.selectionStart !== input.selectionEnd) return null;
    const found = OPEN.exec(input.value.slice(0, input.selectionStart));
    return found ? (found[1] ?? '') : null;
  };
  function mark(n) {
    active = (n + rows.length) % rows.length;
    rows.forEach((row, i) => row.el.setAttribute('aria-selected', String(i === active)));
    rows.forEach((row, i) => { row.el.style.background = i === active ? '#ffffff26' : ''; });
    input.setAttribute('aria-activedescendant', rows[active].el.id);
    rows[active].el.scrollIntoView?.({ block: 'nearest' });
  }
  function choose(row) {
    const words = typed();
    if (words === null) return close();
    const end = input.selectionStart;
    const start = end - words.length - 1;
    input.value = `${input.value.slice(0, start)}${row.insert}${input.value.slice(end)}`;
    const at = start + row.insert.length;
    close();
    input.focus();
    input.setSelectionRange?.(at, at);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    return undefined;
  }
  async function look() {
    const words = typed();
    if (words === null) return void (el.hidden || close());
    const mine = (turn += 1);
    loaded ??= sections();
    const all = await loaded;
    if (mine !== turn) return undefined;
    const q = words.trim().toLowerCase();
    rows = [];
    const parts = all.map((part) => {
      const fits = part.items.filter((item) => item.label.toLowerCase().includes(q)).slice(0, EACH);
      if (!fits.length) return null;
      return h('div', { role: 'group', 'aria-label': part.title }, h('p', { class: 'sec', style: { margin: '6px 10px 2px' } }, part.title), fits.map((item) => {
        const row = { insert: item.insert, el: h('button', { class: 'row s', type: 'button', role: 'option', tabindex: '-1', id: `${id}-${rows.length}`, onClick: () => choose(row) }, icon(part.icon), h('span', null, item.label)) };
        rows.push(row);
        return row.el;
      }));
    }).filter(Boolean);
    if (!rows.length) {
      el.hidden = true;
      input.removeAttribute('aria-activedescendant');
      return undefined;
    }
    el.replaceChildren(...parts);
    if (el.hidden) {
      el.hidden = false;
      el.scrollIntoView?.({ block: 'nearest' }); // the field may fill a small screen
    }
    input.setAttribute('aria-controls', id);
    mark(0);
    return undefined;
  }
  input.addEventListener('input', () => { void look(); });
  input.addEventListener('blur', close);
  input.addEventListener('keydown', (e) => {
    if (el.hidden || e.isComposing) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') mark(active + (e.key === 'ArrowDown' ? 1 : -1));
    else if (e.key === 'Enter' || e.key === 'Tab') choose(rows[active]);
    else if (e.key === 'Escape') close();
    else return;
    e.preventDefault(); // whoever listens after this sees that the key is taken
  });
  return { el, close, get open() { return !el.hidden; } };
}
