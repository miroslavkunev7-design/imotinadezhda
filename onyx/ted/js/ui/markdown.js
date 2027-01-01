// Safe Markdown: text → plain tree → DOM nodes. Nothing from the text ever becomes HTML, so a tag stays visible as text.
// Pictures from other sites are shown as links: opening a message must not send anything out.
import { T } from '../texts/common.js';
import { icon } from './icons.js';

const W = T.common.markdown;
const MAX_DEPTH = 8;
const LIST = /^(\s*)(?:([-*+•])|(\d{1,9})[.)])\s+(.*)$/;
const FENCE = /^\s*(```+|~~~+)\s*([\w+#.-]*)/;
const RULE = /^\s*(?:(?:-\s*){3,}|(?:\*\s*){3,}|(?:_\s*){3,})$/;
const HEAD = /^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/;
const OWN_FILE = /^(?:\/v1\/files\/)([\w-]+)$/;
/** A page or a chat of the owner: a place inside the app, never an address. */
const OWN_PLACE = /^#\/(?:pages|chat)\/[\w-]{1,80}$/;
const isTableRow = (line) => /^\s*\|.*\|\s*$/.test(line);
const isTableRule = (line) => /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(line) && line.includes('-') && line.includes('|');

/** Only http(s) and mailto addresses may become links. @returns {string|null} */
export function safeUrl(raw) {
  // browsers ignore tabs and new lines inside a scheme, so an address holding any is refused
  if (typeof raw !== 'string' || /[\u0000-\u0020\u007f]/.test(raw.trim())) return null;
  try {
    const url = new URL(raw.trim());
    return ['http:', 'https:', 'mailto:'].includes(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

/** Pairs every bracket with its closing one in a single pass, so a text full of open brackets stays quick. @returns {Map<number, number>} */
function brackets(text) {
  const pairs = new Map();
  const square = [];
  let round = [];
  const close = (stack, i) => {
    const from = stack.pop();
    if (from !== undefined && i - from <= 4000) pairs.set(from, i);
  };
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (c === '\\') i += 1;
    else if (c === '\n') round = []; // an address never goes over a line
    else if (c === '[') square.push(i);
    else if (c === '(') round.push(i);
    else if (c === ']') close(square, i);
    else if (c === ')') close(round, i);
  }
  return pairs;
}

const wordChar = (c) => c !== undefined && /[\p{L}\p{N}_]/u.test(c);

/** @returns {Array<object>} inline nodes: {t:'text'|'br'|'code'|'b'|'i'|'s'|'a'|'img', …} */
function inline(text, depth = 0) {
  const out = [];
  let buffer = '';
  const flush = () => {
    if (buffer) out.push({ t: 'text', v: buffer });
    buffer = '';
  };
  const add = (node) => {
    flush();
    out.push(node);
  };
  let pairs = null;
  const missing = new Set(); // marks with no closing partner further on: do not search again
  for (let i = 0; i < text.length;) {
    const c = text[i];
    if (c === '\\' && /[\\`*_~[\]()#+\-.!|>]/.test(text[i + 1] || '')) {
      buffer += text[i + 1];
      i += 2;
      continue;
    }
    if (c === '\n') {
      add({ t: 'br' });
      i += 1;
      continue;
    }
    if (c === '`') {
      const ticks = /^`+/.exec(text.slice(i, i + 20))[0];
      const end = missing.has(ticks) ? -1 : text.indexOf(ticks, i + ticks.length);
      if (end > 0) {
        add({ t: 'code', v: text.slice(i + ticks.length, end).trim() });
        i = end + ticks.length;
      } else {
        missing.add(ticks);
        buffer += ticks;
        i += ticks.length;
      }
      continue;
    }
    if (depth < MAX_DEPTH && (c === '[' || (c === '!' && text[i + 1] === '['))) {
      const start = c === '!' ? i + 1 : i;
      pairs ??= brackets(text);
      const mid = pairs.get(start) ?? -1;
      const end = mid > 0 && text[mid + 1] === '(' ? pairs.get(mid + 1) ?? -1 : -1;
      if (end > 0) {
        const label = text.slice(start + 1, mid);
        const target = text.slice(mid + 2, end).trim().replace(/\s+["'][^"']*["']$/, '').replace(/^<(.*)>$/, '$1');
        const own = OWN_FILE.exec(target);
        const url = safeUrl(target);
        if (c === '!') {
          if (own) add({ t: 'img', file: own[1], alt: label });
          else if (url) add({ t: 'a', href: url, c: [{ t: 'text', v: label || W.image }], image: true });
          else add({ t: 'text', v: label });
        } else if (own) add({ t: 'a', href: target, c: inline(label, depth + 1) });
        else if (OWN_PLACE.test(target)) add({ t: 'place', href: target, c: inline(label, depth + 1) });
        else if (url) add({ t: 'a', href: url, c: inline(label, depth + 1) });
        else {
          flush();
          out.push(...inline(label, depth + 1)); // a refused address leaves only its words
        }
        i = end + 1;
        continue;
      }
    }
    if (depth < MAX_DEPTH && (c === '*' || c === '_' || c === '~')) {
      const mark = text[i + 1] === c ? c + c : c;
      const t = mark === '~~' ? 's' : mark.length === 2 ? 'b' : c === '~' ? null : 'i';
      const opens = t && !missing.has(mark) && /\S/.test(text[i + mark.length] || ' ') && !(c === '_' && wordChar(text[i - 1]));
      if (opens) {
        let end = i + mark.length;
        for (;;) {
          end = text.indexOf(mark, end + 1);
          if (end < 0) break;
          if (mark.length === 1 && text[end + 1] === c) {
            end += 1; // part of a double mark
            continue;
          }
          if (/\S/.test(text[end - 1]) && !(c === '_' && wordChar(text[end + mark.length]))) break;
        }
        if (end > 0) {
          add({ t, c: inline(text.slice(i + mark.length, end), depth + 1) });
          i = end + mark.length;
          continue;
        }
        missing.add(mark);
      }
      buffer += mark;
      i += mark.length;
      continue;
    }
    if (c === 'h' && !wordChar(text[i - 1]) && /^https?:\/\//.test(text.slice(i, i + 8))) {
      const found = /^[^\s<>"'`|„“”«»]+/.exec(text.slice(i, i + 2000))[0].replace(/[.,;:!?*_~…]+$/, '');
      const bare = found.includes('(') ? found : found.replace(/[)\]]+$/, '');
      const url = safeUrl(bare);
      if (url) {
        add({ t: 'a', href: url, c: [{ t: 'text', v: bare }] });
        i += bare.length;
        continue;
      }
    }
    buffer += c;
    i += 1;
  }
  flush();
  return out;
}

const cells = (line) => line.trim().replace(/^\|/, '').replace(/\|$/, '').split(/(?<!\\)\|/).map((c) => inline(c.trim().replace(/\\\|/g, '|')));

function blocks(lines, depth = 0) {
  const out = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i += 1;
      continue;
    }
    const fence = FENCE.exec(line);
    if (fence) {
      const body = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith(fence[1])) body.push(lines[i++]);
      i += 1;
      out.push({ t: 'pre', lang: fence[2].slice(0, 20), v: body.join('\n') });
      continue;
    }
    const head = HEAD.exec(line);
    if (head) {
      out.push({ t: 'h', level: head[1].length, c: inline(head[2]) });
      i += 1;
      continue;
    }
    if (RULE.test(line)) {
      out.push({ t: 'hr' });
      i += 1;
      continue;
    }
    if (/^\s*>/.test(line) && depth < MAX_DEPTH) {
      const body = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) body.push(lines[i++].replace(/^\s*>\s?/, ''));
      out.push({ t: 'quote', c: blocks(body, depth + 1) });
      continue;
    }
    if (isTableRow(line) && i + 1 < lines.length && isTableRule(lines[i + 1])) {
      const headRow = cells(line);
      i += 2;
      const rows = [];
      while (i < lines.length && isTableRow(lines[i])) rows.push(cells(lines[i++]));
      out.push({ t: 'table', head: headRow, rows });
      continue;
    }
    const first = LIST.exec(line);
    if (first && depth < MAX_DEPTH) {
      const ordered = first[3] !== undefined;
      const indent = first[1].length;
      const items = [];
      while (i < lines.length) {
        const m = LIST.exec(lines[i]);
        if (m && m[1].length <= indent + 1) {
          if ((m[3] !== undefined) !== ordered || (m[1].length < indent && items.length)) break;
          items.push([m[4]]);
          i += 1;
        } else if (!lines[i].trim()) {
          const next = lines[i + 1];
          if (next === undefined || !(/^\s{2,}\S/.test(next) || (LIST.exec(next) && (LIST.exec(next)[3] !== undefined) === ordered))) break;
          items.at(-1).push('');
          i += 1;
        } else if (/^\s/.test(lines[i])) {
          items.at(-1).push(lines[i].replace(new RegExp(`^\\s{1,${indent + 2}}`), ''));
          i += 1;
        } else break;
      }
      out.push({
        t: 'list', ordered, start: ordered ? Number(first[3]) : 1,
        items: items.map((body) => {
          const task = /^\[( |x|X)\]\s+/.exec(body[0]);
          if (task) body[0] = body[0].slice(task[0].length);
          return { done: task ? task[1] !== ' ' : null, c: blocks(body, depth + 1) };
        }),
      });
      continue;
    }
    const body = [line.trim()];
    i += 1;
    while (i < lines.length && lines[i].trim() && !FENCE.test(lines[i]) && !HEAD.test(lines[i]) && !/^\s*>/.test(lines[i]) && !LIST.test(lines[i]) && !RULE.test(lines[i])
      && !(isTableRow(lines[i]) && i + 1 < lines.length && isTableRule(lines[i + 1]))) body.push(lines[i++].trim());
    out.push({ t: 'p', c: inline(body.join('\n')) });
  }
  return out;
}

/** @param {string} text @returns {Array<object>} the tree; a pure function, no DOM */
export function parseMarkdown(text) {
  return blocks(String(text ?? '').replace(/\r\n?/g, '\n').replace(/\t/g, '    ').split('\n'));
}

const el = (tag, cls, children = []) => {
  const node = document.createElement(tag);
  if (cls) node.setAttribute('class', cls);
  node.append(...children);
  return node;
};

/**
 * @param {string} text
 * @param {{fileUrl?:(id:string)=>string|Promise<string>, onCopy?:(code:string)=>void, places?:boolean}} [opts]
 *   places: links to the owner's own pages and chats work; elsewhere (a guest, a letter) only their words stay.
 *   fileUrl: address of one of Kapka's own files (api.files.url, or a blob address when a token is used); without it a picture is a link.
 *   onCopy: called after the code button has copied.
 * @returns {HTMLElement} <div class="md">
 */
export function renderMarkdown(text, opts = {}) {
  const link = (node) => {
    const a = el('a', '', node.c.map(span));
    a.setAttribute('href', node.href);
    a.setAttribute('target', '_blank');
    a.setAttribute('rel', 'noopener noreferrer');
    if (node.image) a.prepend(icon('pic'));
    return a;
  };
  function span(node) {
    switch (node.t) {
      case 'br': return document.createElement('br');
      case 'code': return el('code', '', [node.v]);
      case 'b': return el('strong', '', node.c.map(span));
      case 'i': return el('em', '', node.c.map(span));
      case 's': return el('s', '', node.c.map(span));
      case 'a': return link(node);
      case 'place': {
        if (!opts.places) return el('span', '', node.c.map(span));
        const a = el('a', '', node.c.map(span));
        a.setAttribute('href', node.href);
        return a;
      }
      case 'img': {
        if (!opts.fileUrl) return link({ href: `/v1/files/${node.file}`, c: [{ t: 'text', v: node.alt || W.image }], image: true });
        const img = el('img', 'big');
        img.setAttribute('alt', node.alt || '');
        img.setAttribute('loading', 'lazy');
        Promise.resolve(opts.fileUrl(node.file)).then((url) => img.setAttribute('src', url), () => img.setAttribute('alt', node.alt || W.image));
        return img;
      }
      default: return document.createTextNode(node.v);
    }
  }
  const code = (node) => {
    const label = document.createElement('span');
    label.append(T.common.actions.copy);
    const copy = el('button', '', [icon('copy'), label]);
    copy.setAttribute('type', 'button');
    copy.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(node.v);
      } catch {
        return; // the browser refused: the button keeps its name, nothing is claimed
      }
      label.textContent = T.common.actions.copied;
      setTimeout(() => { label.textContent = T.common.actions.copy; }, 1600);
      opts.onCopy?.(node.v);
    });
    const pre = el('pre', '', [el('code', '', [node.v])]);
    pre.setAttribute('tabindex', '0');
    return el('div', 'code', [el('div', '', [el('span', '', [node.lang || W.code]), copy]), pre]);
  };
  const row = (tag, list) => el('tr', '', list.map((c) => el(tag, '', c.map(span))));
  function block(node) {
    switch (node.t) {
      case 'h': return el(`h${Math.min(6, node.level + 2)}`, '', node.c.map(span)); // a screen already has its h1 and h2
      case 'pre': return code(node);
      case 'hr': return document.createElement('hr');
      case 'quote': return el('blockquote', '', node.c.map(block));
      case 'table': {
        const wrap = el('div', 'tw', [el('table', '', [el('thead', '', [row('th', node.head)]), el('tbody', '', node.rows.map((r) => row('td', r)))])]);
        wrap.setAttribute('tabindex', '0');
        return wrap;
      }
      case 'list': {
        const list = el(node.ordered ? 'ol' : 'ul', '', node.items.map((item) => {
          // a one-paragraph item needs no <p> around it
          const inner = item.c.flatMap((b, n) => (b.t === 'p' && n === 0 ? b.c.map(span) : [block(b)]));
          if (item.done === null) return el('li', '', inner);
          const mark = el('span', `tick${item.done ? ' on' : ''}`);
          mark.setAttribute('role', 'img');
          mark.setAttribute('aria-label', item.done ? W.done : W.todo);
          return el('li', 'ck', [mark, ...inner]);
        }));
        if (node.ordered && node.start !== 1) list.setAttribute('start', String(node.start));
        return list;
      }
      default: return el('p', '', node.c.map(span));
    }
  }
  return el('div', 'md', parseMarkdown(text).map(block));
}
