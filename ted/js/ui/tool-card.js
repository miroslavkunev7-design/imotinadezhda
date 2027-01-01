// One step of the work: what Kapka does with a tool, its state, and on opening the entry of the activity log.
// The words come from texts/chat.js by the tool's name; anything the tool brought is shown as plain text only.
import { T } from '../texts/chat.js';
import { h, spinner } from './components.js';
import { icon } from './icons.js';
import { clock, duration } from './time.js';
import { own } from './approval-card.js';

const W = T.chat.tool;
const MAX_TEXT = 6000;
const PILL = { running: 'run', waiting: 'need', ok: 'done', failed: 'err', denied: 'err', stopped: 'warn' };
const oneLine = (value) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, 160) : '');
const pretty = (value) => {
  const text = typeof value === 'string' ? value : JSON.stringify(value, null, 2);
  return text.length > MAX_TEXT ? text.slice(0, MAX_TEXT) + W.cut : text;
};

/** The one thing worth seeing on the closed card: the question, the address, the file. */
export function toolDetail(input) {
  if (!input || typeof input !== 'object') return '';
  const action = input.target && typeof input.target === 'object' ? input.target.text || input.target.label : '';
  const to = Array.isArray(input.to) ? input.to.join(', ') : input.to;
  for (const value of [input.query, input.url, input.origin, input.command, input.path, input.from && input.to ? `${input.from} → ${input.to}` : '', action, input.title, to, input.subject, input.question, input.name, input.tool, input.note, input.text]) {
    if (oneLine(value)) return oneLine(value);
  }
  return '';
}

/** What an activity entry says about its step. */
export function stateOfEntry(entry) {
  if (entry.decision === 'deny' || entry.error_code === 'denied_by_rule') return 'denied';
  return entry.ok === false ? 'failed' : 'ok';
}

/**
 * @param {{block:{id?:string, name:string, input?:object}, state?:'running'|'waiting'|'ok'|'failed'|'denied'|'stopped'|'past', entry?:object, loadEntry?:()=>Promise<object|null>, tz?:string}} o
 *   'past' = it is over and nothing more is known; loadEntry: asked once, when the card is opened without an entry
 * @returns {HTMLElement} el.setState(state), el.setEntry(entry), el.setInput(input); el.state, el.name
 */
/** Действия, от които излиза файл: докато работят, на мястото му блести празна карта. */
const MAKES = /^(?:file_(?:create|translate|change|convert|pdf|form|hide|edit|template|photo|password|table)|image_\w+)$/;

export function toolCard({ block, state = 'running', entry = null, loadEntry, tz }) {
  const name = String(block.name || '');
  const [label, picture] = own(W.names, name) || [W.other, 'spark'];
  const detail = h('small', { hidden: true });
  const pill = h('span', { class: 'pill' });
  const body = h('div', { class: 'ab' });
  const title = h('b', null, label);
  let now = '';
  let row = null;
  let asked = false;

  function drawEntry(problem) {
    if (!row) {
      body.replaceChildren(h('p', { class: 'txt' }, problem || W.none));
      return;
    }
    const targets = Array.isArray(row.targets) ? row.targets.filter(Boolean).map(String) : [];
    const facts = [[W.at, clock(row.at, tz)], [W.took, duration(row.duration_ms)], [W.targets, targets.join(', ')], [W.rule, row.decision === 'deny' ? row.rule_id : '']].filter(([, v]) => v);
    const part = (heading, value) => (value === null || value === undefined ? [] : [h('p', { class: 'sec' }, heading), h('div', { class: 'code' }, h('pre', { tabindex: '0' }, h('code', null, pretty(value))))]);
    body.replaceChildren(...[
      row.summary ? h('p', { class: 'txt' }, String(row.summary)) : null,
      facts.length ? h('dl', { class: 'kv' }, facts.map(([k, v]) => [h('dt', null, k), h('dd', null, v)])) : null,
      ...part(W.input, row.input), ...part(W.result, row.result),
    ].filter(Boolean));
  }

  const el = h('details', { class: 'grp tc', style: { width: 'min(100%, 460px)', margin: '0' } }, h('summary', { class: 'row s' }, MAKES.test(name) ? h('span', { class: 'gen', 'aria-hidden': 'true' }, h('i'), h('i'), h('i')) : null, icon(picture), h('span', null, title, detail), pill), body);
  el.addEventListener('toggle', async () => {
    if (!el.open || row || asked) return;
    if (!loadEntry) return drawEntry();
    asked = true;
    body.replaceChildren(spinner({ label: W.loading }));
    try {
      const found = await loadEntry();
      if (found) el.setEntry(found);
      else if (!row) drawEntry();
    } catch {
      if (!row) drawEntry(W.loadFailed);
    }
    asked = false;
    return undefined;
  });

  el.setState = (next) => {
    if (next === now) return;
    now = next;
    el.dataset.state = next;
    pill.className = `pill ${PILL[next] || ''}`.trim();
    pill.textContent = next === 'past' ? '' : W[next] || '';
    pill.hidden = next === 'past';
    title.textContent = next === 'running' ? `${label}…` : label;
  };
  el.setInput = (input) => {
    const text = toolDetail(input);
    if (!text) return;
    detail.textContent = text;
    detail.hidden = false;
  };
  el.setEntry = (next) => {
    row = next;
    el.setState(stateOfEntry(next));
    drawEntry();
  };
  Object.defineProperties(el, { state: { get: () => now }, entry: { get: () => row }, tool: { get: () => name } });
  el.setInput(block.input);
  el.setState(state);
  if (entry) el.setEntry(entry);
  return el;
}
