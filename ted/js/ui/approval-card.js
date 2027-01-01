// The card for one decision of the owner: a permission, a step the owner does alone, or a question. Used by the chat, tasks and the approvals inbox.
// It shows exactly what will happen: every recipient, the whole command, and only the choices the server offers in approval.scopes.
import { T } from '../texts/chat.js';
import { T as C } from '../texts/common.js';
import { button, chip, field, h } from './components.js';
import { changesOf } from './diff.js';
import { icon } from './icons.js';
import { dateTime } from './time.js';

const W = T.chat.approval;
const B = C.common.actions;
/** Reads a table by a name that came from outside: 'constructor' and the like give nothing. */
export const own = (table, key) => (typeof key === 'string' && Object.hasOwn(table, key) ? table[key] : undefined);
/** Letters that cannot be seen, or that turn the text around, are written out: an address must not look like another one. */
const UNSEEN = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u00ad\u061c\u200b\u200e\u200f\u2028-\u202e\u2060-\u206f\ufeff]|[\u{e0000}-\u{e007f}]/gu;
const visible = (text) => text.replace(UNSEEN, (c) => `‹U+${c.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}›`);
const words = (value) => (value === null || value === undefined ? '' : visible(typeof value === 'string' ? value : JSON.stringify(value, null, 2)));
const many = (value) => (Array.isArray(value) ? value : value ? [value] : []).map(words).filter(Boolean);
const KIND_ICON = { email: 'mail', message: 'chat', command: 'term', file: 'file', event: 'cal', web_action: 'web', page_share: 'share', page_write: 'pen', question: 'chat', app: 'plug', instructions: 'pen' };
const STATUS_KIND = { pending: 'need', approved: 'done', denied: 'err', handed_off: 'done', answered: 'done' };

const LONG = 2000;
const START = 600;
const block = (text, mono) => h('div', { class: mono ? 'code' : 'quote0' }, mono ? h('pre', { tabindex: '0' }, h('code', null, text)) : text);
/** Keeps its lines. A long value shows its beginning and, behind a count, the whole; nothing is left out. */
const quote = (text, mono) => (text.length <= LONG ? block(text, mono)
  : h('div', null, block(`${text.slice(0, START).toWellFormed()}…`, mono), h('details', { class: 'long' }, h('summary', null, W.begins, ' ', W.whole(text.length)), block(text, mono))));
/** One line per address, so "and 3 more" never hides anybody. */
const each = (values) => h('ul', { class: 'ls' }, values.map((v) => h('li', null, v)));
const facts = (rows) => {
  const shown = rows.filter(([, v]) => v !== null && v !== undefined && v !== '');
  return shown.length ? h('dl', { class: 'kv' }, shown.map(([name, value]) => [h('dt', null, name), h('dd', null, value)])) : null;
};

/** Only the changed lines, old and new, each with a word for those who cannot see the colours. */
function changesBox(before, after, names = [W.before, W.after]) {
  const lines = (tag, list, name) => (list.length ? h(tag, { 'aria-label': name, style: { display: 'block', textDecoration: 'none', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', padding: '6px 10px', margin: '2px 0', borderRadius: '10px', borderLeft: `3px solid ${tag === 'del' ? '#ff9a8b' : '#7fe3b0'}`, background: tag === 'del' ? '#ff6a5526' : '#3fd08a26' } }, h('b', null, `${name}: `), words(list.join('\n')) || W.emptyLine) : null);
  const all = changesOf(before, after);
  return all.length ? h('div', { class: 'diff' }, all.map((c) => h('div', { style: { margin: '0 0 10px' } }, lines('del', c.removed, names[0]), lines('ins', c.added, names[1])))) : h('p', { class: 'txt' }, W.sameText);
}

/** Two texts side by side as changed lines, only for reading. `names` = what the old and the new lines are called; without it „Сега“ and „Става“. */
export const textChanges = (before, after, names) => changesBox(words(before), words(after), names);

/** The readable part by preview.kind. @returns {{body:any[], covered:string[]}} covered = targets already on the card */
function previewOf(p, a, tz, screenshot) {
  const files = many(p?.files);
  const until = (at) => (at ? dateTime(at, { tz }) : W.noEnd);
  switch (p?.kind) {
    case 'email': {
      const to = many(p.to);
      const cc = many(p.cc);
      const bcc = many(p.bcc);
      return { covered: [...to, ...cc, ...bcc], body: [facts([[W.to, to.length ? each(to) : W.noTo], [W.cc, cc.length ? each(cc) : null], [W.bcc, bcc.length ? each(bcc) : null], [W.subject, words(p.subject) || W.emptyText], [W.files, files.length ? each(files) : null]]), quote(words(p.body_excerpt) || W.emptyText)] };
    }
    case 'message': {
      const to = many(p.to);
      return { covered: to, body: [facts([[W.channel, own(W.channels, p.channel) || words(p.channel)], [W.to, to.length ? each(to) : W.noTo], [W.files, files.length ? each(files) : null]]), quote(words(p.text) || W.emptyText)] };
    }
    case 'command': return { covered: [words(p.command)], body: [facts([[W.computer, words(p.computer)]]), quote(words(p.command) || W.emptyText, true)] };
    case 'file': {
      const paths = many(p.path);
      const content = p.content ?? a.input?.content;
      return { covered: paths, body: [facts([[W.computer, words(p.computer)], [W.op, own(W.ops, p.op) || words(p.op)], [W.path, paths.length ? each(paths) : null], [W.size, Number.isFinite(p.size) ? W.bytes(p.size) : null]]),
        ...(typeof content === 'string' ? [h('p', { class: 'sec' }, W.content), quote(words(content) || W.emptyText, true)] : p.op === 'write' ? [h('p', { class: 'txt' }, W.noContent)] : [])] };
    }
    case 'event': {
      const people = many(p.attendees);
      const start = typeof p.start === 'string' && !Number.isNaN(Date.parse(p.start)) ? dateTime(p.start, { tz }) : words(p.start);
      return { covered: people, body: [facts([[W.event, words(p.title)], [W.start, start], [W.attendees, people.length ? each(people) : null]])] };
    }
    case 'web_action': return { covered: [words(p.origin)], body: [facts([[W.site, words(p.origin)], [W.button, words(p.label)]]), screenshot] };
    case 'page_share': return {
      covered: [], body: [facts([[W.page, words(p.title)], [W.access, own(W.accesses, p.access) || words(p.access)], [W.shareLabel, words(p.label)], [W.until, until(p.expires_at)]]),
        ...(p.content_md === undefined ? [] : [h('p', { class: 'sec' }, W.content), quote(words(p.content_md) || W.emptyText)])],
    };
    case 'page_write': {
      const shares = (Array.isArray(p.shares) ? p.shares : []).map((s) => [words(s.label), own(W.accesses, s.access) || words(s.access), `${W.until}: ${until(s.expires_at)}`].filter(Boolean).join(', '));
      return { covered: [], body: [facts([[W.page, words(p.title)], [W.newTitle, words(p.new_title)], [W.seenBy, shares.length ? each(shares) : null]]), ...(p.content_md === undefined ? [] : typeof p.before_md === 'string'
        ? [h('p', { class: 'sec' }, W.changes), changesBox(p.before_md, String(p.content_md)), h('details', { class: 'long' }, h('summary', null, W.wholePage), quote(words(p.content_md) || W.emptyText))]
        : [h('p', { class: 'sec' }, W.after), quote(words(p.content_md) || W.emptyText)])] };
    }
    case 'app': return { covered: [], body: [facts([[W.app, words(p.provider)], [W.tool, words(p.tool)], [W.what, words(p.summary)]])] };
    case 'instructions': return { covered: [], body: [h('p', { class: 'sec' }, W.before), quote(words(p.before) || W.emptyText), h('p', { class: 'sec' }, W.after), quote(words(p.after) || W.emptyText)] };
    case 'question': return { covered: many(a.targets), body: [] };
    default: return { covered: [], body: [] };
  }
}

/** Връзките навън в тази страница са пробни: картата го казва, преди да се натисне „Разреши“. */
const SIMULATED = new Set(['email', 'message', 'event', 'app', 'web_action', 'file']);
const simple = (value) => value === null || typeof value !== 'object';
/** Every value of the call with its path, so nothing can hide deep inside. @returns {Array<[string, string]>} */
function argsOf(value, path = '') {
  if (value === undefined) return [];
  if (simple(value) || !Object.keys(value).length) return [[path, simple(value) ? words(value) : '']];
  if (Array.isArray(value) && value.every(simple)) return [[path, value.map(words).join('\n')]];
  return Object.entries(value).flatMap(([key, v]) => argsOf(v, path ? `${path}.${key}` : key));
}

/** All fields of the call. Open for everything that leaves, costs or removes, and when the card has nothing else to show. */
function argsBox(a, p, body) {
  const input = a.input && typeof a.input === 'object' ? a.input : {};
  const { input: inner, ...outer } = input;
  const rows = a.tool === 'app_call' && inner && typeof inner === 'object' ? [...argsOf(outer), ...argsOf(inner)] : argsOf(input);
  const args = rows.filter(([name]) => name);
  if (!args.length) return null;
  const above = Object.values(p ?? {}).filter((v) => typeof v === 'string').map(words);
  const value = (text) => (text === '' ? W.emptyText : text.length > 200 && (above.some((v) => v.includes(text)) || (p?.kind === 'file' && text === words(input.content))) ? W.shownAbove : text.length > LONG || text.includes('\n') ? quote(text) : text);
  return h('details', { class: 'args', open: !body || a.tool === 'app_call' || ['spend', 'send', 'delete'].includes(a.action_class) }, h('summary', null, `${W.input}: ${W.args(args.length)}`),
    facts(args.map(([name, text]) => [visible(a.tool === 'app_call' ? name : name.split('.').map((key) => own(W.fields, key) || key).join('.')), value(text)])));
}

/** Why the card is here, in words. A rule of the owner has only its id. */
function reasonText(reason) {
  if (typeof reason !== 'string' || !reason) return null;
  return own(W.reasons, reason) || (reason.startsWith('rule:') ? W.reasons.rule : W.reasons.other);
}

/**
 * @param {{approval:object, api:import('../api.js').Api, tz?:string, compact?:boolean, link?:any, paused?:boolean, embed?:boolean, fileUrl?:(id:string)=>Promise<string>, onChange?:(approval:object, created:{rule?:object})=>void}} o
 *   compact: a decided card is one line (chat); link: anything to show at the bottom (the task, the run); embed: the widget in another site, where only "once" is possible and never money or removal
 * @returns {HTMLElement} el.update(partOfApproval) takes news from approval.decided; el.approval is the current row
 */
export function approvalCard({ approval, api, tz, compact = false, link, paused = false, embed = false, fileUrl, onChange }) {
  let a = { ...approval };
  let sending = false;
  let asking = ''; // '' | 'deny' | 'self'
  const el = h('article', { class: 'card ap', 'aria-label': W.kinds[a.kind] || W.kinds.approve });
  const problem = h('p', { class: 'txt', role: 'alert', hidden: true });
  const say = (text) => {
    problem.textContent = text || '';
    problem.hidden = !text;
  };
  const p = a.preview && typeof a.preview === 'object' ? a.preview : null;
  const question = a.kind === 'question';

  let picture = null;
  if (p?.kind === 'web_action' && typeof p.screenshot_file_id === 'string' && (fileUrl || api?.files)) {
    picture = h('img', { class: 'big', alt: W.screenshot, hidden: true });
    let mine = null;
    const address = fileUrl ? fileUrl(p.screenshot_file_id) : api.files.blob(p.screenshot_file_id).then((b) => { mine = URL.createObjectURL(b); return mine; });
    const free = () => { if (mine) URL.revokeObjectURL(mine); };
    picture.addEventListener('load', free);
    picture.addEventListener('error', free);
    Promise.resolve(address).then((url) => { picture.setAttribute('src', url); picture.hidden = false; }, () => {}); // no picture: the words are still there
  }

  async function decide(body) {
    if (sending) return;
    sending = true;
    say('');
    lock(true);
    try {
      const { approval: saved, rule } = await api.approvals.decide(a.id, body);
      a = { ...a, ...saved };
      asking = '';
      sending = false;
      draw(true);
      onChange?.(a, { rule });
    } catch (e) {
      sending = false;
      lock(false);
      if (e?.status === 401) throw e;
      if (['invalid_state', 'offline', 'timeout'].includes(e?.code)) {
        // decided elsewhere, or the answer was lost on the way back: ask what is true before saying anything
        say(e.code === 'invalid_state' ? W.elsewhere : W.uncertain);
        try {
          const now = (await api.approvals.get(a.id)).approval;
          if (now && now.status !== 'pending') {
            a = { ...a, ...now };
            asking = '';
            draw(true);
            onChange?.(a, {});
            return;
          }
        } catch {
          // still no connection: the card stays open and says so
        }
      }
      say(e?.user_message || String(e?.message || e));
    }
  }
  const lock = (on) => {
    for (const control of el.querySelectorAll('button, textarea')) control.disabled = on;
    if (on) el.setAttribute('aria-busy', 'true');
    else el.removeAttribute('aria-busy');
  };
  const go = (to) => () => {
    asking = to;
    draw(true);
  };

  function questionBox() {
    const options = many(p?.options);
    const text = field({ label: W.answer, placeholder: W.answerPlaceholder, multiline: true, rows: 2, maxlength: 4000 });
    const send = () => {
      const value = text.input.value.trim();
      if (!value) return text.setError(W.answerEmpty);
      return decide({ status: 'answered', answer: { text: value } });
    };
    text.input.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
      e.preventDefault();
      void send();
    });
    return [
      options.length ? h('div', { class: 'chips', role: 'group', 'aria-label': W.answer }, options.map((label, n) => chip({ label, onClick: () => decide({ status: 'answered', answer: { option_index: n, text: label } }) }))) : null,
      h('div', { class: 'cc' }, text), h('div', { class: 'btns' }, button({ label: W.answerSend, kind: options.length ? 'plain' : 'primary', onClick: send })),
    ];
  }

  function choices() {
    if (question) return questionBox();
    if (asking === 'deny') {
      const why = field({ label: W.denyLabel, placeholder: W.denyPlaceholder, maxlength: 500 });
      const send = () => decide({ status: 'denied', ...(why.input.value.trim() ? { note: why.input.value.trim() } : {}) });
      why.input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); void send(); } });
      return [h('div', { class: 'cc' }, why), h('div', { class: 'btns' }, button({ label: W.denySend, kind: 'danger', onClick: send }), button({ label: B.back, kind: 'quiet', onClick: go('') }))];
    }
    const deny = button({ label: W.deny, kind: 'danger', onClick: go('deny') });
    if (embed && ['spend', 'delete'].includes(a.action_class)) {
      return [h('p', { class: 'txt' }, W.onlyFull), h('div', { class: 'btns' }, h('a', { class: 'b l', href: `/#/approvals/${encodeURIComponent(a.id)}`, target: '_blank', rel: 'noopener' }, C.common.nav.openFull), deny)];
    }
    if (a.kind === 'handoff') {
      if (asking !== 'self') return [h('div', { class: 'btns' }, button({ label: W.self, kind: 'primary', onClick: go('self') }), deny)];
      return [h('p', { class: 'txt' }, W.selfText), h('div', { class: 'btns' }, button({ label: W.selfDone, kind: 'primary', onClick: () => decide({ status: 'handed_off' }) }), deny)];
    }
    const scopes = many(a.scopes).filter((s) => !embed || s === 'once');
    const targets = many(a.targets);
    const proposal = p?.kind === 'page_write' && a.action_class === 'internal'; // a page only the owner sees: a proposal, not a permission
    const allow = (scope, label, kind) => (scopes.includes(scope) ? button({ label, kind, onClick: () => decide({ status: 'approved', scope }) }) : null);
    return [
      h('div', { class: 'btns' }, allow('once', proposal ? W.accept : W.once, 'primary'), allow('task', W.task), targets.length ? allow('always', targets.length === 1 && targets[0].length <= 60 ? W.always(targets[0]) : W.alwaysAll) : null, deny),
      !scopes.includes('always') && (['spend', 'delete'].includes(a.action_class) || p?.kind === 'command') ? h('p', { class: 'txt' }, W.noAlways) : null,
    ];
  }

  function outcome() {
    const scope = a.status === 'approved' ? own(W.scopes, a.decision_scope) : null;
    const option = a.answer?.option_index;
    const answer = a.status === 'answered' ? words(a.answer?.text) || many(p?.options)[option] || '' : '';
    return [scope && h('p', { class: 'txt' }, scope), answer && facts([[W.answered, answer]])];
  }

  function draw(keepFocus) {
    const inside = keepFocus && typeof document !== 'undefined' && el.contains(document.activeElement);
    const open = a.status === 'pending';
    const { body, covered } = previewOf(p, a, tz, picture);
    const rest = many(a.targets).filter((t) => !covered.includes(t));
    const title = question ? words(p?.question) || words(a.summary) : words(a.summary);
    const head = h('div', { class: 'kt' }, h('span', { class: 'ic' }, icon(own(KIND_ICON, p?.kind) || (question ? 'chat' : 'shield'))),
      h('span', null, h('small', null, open && p?.kind === 'page_write' && a.action_class === 'internal' ? W.proposal : open ? W.kinds[a.kind] || W.kinds.approve : own(W.preview, p?.kind) || W.kinds[a.kind]), h('b', null, title)),
      h('span', { class: `pill ${own(STATUS_KIND, a.status) || ''}`.trim(), role: 'status' }, own(W.status, a.status) || words(a.status)));
    el.classList.toggle('need', open);
    if (!open && compact) {
      el.replaceChildren(head, ...outcome().filter(Boolean));
      return;
    }
    const reviewer = own(W.reviewer, a.reviewer?.outcome);
    const args = question ? null : argsBox(a, p, body.some(Boolean));
    const secret = (JSON.stringify([p, a.input, a.summary]) ?? '').includes(W.hiddenMark);
    el.replaceChildren(...[
      head,
      h('div', { class: 'cc' }, ...body.filter(Boolean), rest.length ? facts([[W.targets, each(rest)]]) : null,
        args, secret ? h('p', { class: 'txt' }, W.hidden) : null),
      reviewer ? h('p', { class: 'txt' }, [reviewer, words(a.reviewer.reason)].filter(Boolean).join('. ')) : null,
      open && a.detached ? h('p', { class: 'txt' }, W.detached) : null,
      open && paused ? h('p', { class: 'txt' }, W.paused) : null,
      open && SIMULATED.has(p?.kind) && !String(a.tool ?? '').startsWith('crm_') ? h('p', { class: 'txt' }, 'Симулация: в тази страница нищо не излиза навън.') : null,
      problem,
      ...(open ? choices() : outcome()),
      open && !question && reasonText(a.reason) ? h('p', { class: 'note' }, `${W.why}: ${reasonText(a.reason)}`) : null,
      open && a.expires_at ? h('p', { class: 'note' }, W.expires(dateTime(a.expires_at, { tz }))) : null,
      link,
    ].flat(Infinity).filter(Boolean));
    if (inside) (el.querySelector('.cc input, .cc textarea, .btns .b') || el).focus?.();
  }

  el.update = (next) => {
    const before = a.status;
    a = { ...a, ...next, id: a.id };
    // a card that did not change its state keeps what the owner is typing in it
    if (a.status !== before && !sending) {
      asking = '';
      say('');
      draw(true);
    }
  };
  Object.defineProperty(el, 'approval', { get: () => a });
  draw();
  return el;
}
