import"./d-COCAYBI2.js";var driverSource=`// The browser inside the cloud computer: a small HTTP server around one Chromium. It runs as its own user; whoever has no token gets 401.
// One file on purpose: it is copied alone into the sandbox. Page text and field values never go to a log or an error.
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { readFile, rm } from 'node:fs/promises';
import http from 'node:http';
import net from 'node:net';
import { pathToFileURL } from 'node:url';

const MAX_BODY = 1024 * 1024;
const VIEW = Object.freeze({ width: 1280, height: 800 });
const PORTS = new Set([80, 443, 8080, 8443]);

/** \`code\` is for the server, \`reason\` for its log. Neither ever holds text from the page or from the request. */
export class DriverError extends Error {
  constructor(code, reason, more = {}) {
    super(reason);
    Object.assign(this, { code, reason, more });
  }
}
const fail = (code, reason, more) => { throw new DriverError(code, reason, more); };

// ---------- which addresses are public (the same answers as web.mjs; a test compares them) ----------

const v4 = (text) => {
  const parts = /^(\\d{1,3})\\.(\\d{1,3})\\.(\\d{1,3})\\.(\\d{1,3})$/.exec(text)?.slice(1).map(Number);
  return parts?.every((n) => n < 256) ? parts : null;
};
const INNER_V4 = new net.BlockList();
for (const [base, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24],
  ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
]) INNER_V4.addSubnet(base, bits, 'ipv4');
const INNER_V6 = new net.BlockList();
for (const [base, bits] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20]]) INNER_V6.addSubnet(base, bits, 'ipv6');
const GLOBAL_V6 = new net.BlockList();
GLOBAL_V6.addSubnet('2000::', 3, 'ipv6');

/** @param {string} address */
export function isPublic(address) {
  if (v4(address)) return !INNER_V4.check(address, 'ipv4');
  return net.isIPv6(address) && GLOBAL_V6.check(address, 'ipv6') && !INNER_V6.check(address, 'ipv6');
}

const systemResolve = async (host) => (await lookup(host, { all: true })).map((a) => a.address);

/** @returns {Promise<string[]|null>} the checked addresses, null for an allowed host of a test */
async function checkedAddresses(hostname, port, { resolve, allowHosts }) {
  const host = hostname.replace(/^\\[|\\]$/g, '').replace(/\\.$/, '').toLowerCase();
  if (allowHosts.includes(\`\${host}:\${port}\`)) return null;
  if (!PORTS.has(port)) fail('forbidden', 'port');
  let addresses;
  if (net.isIP(host)) addresses = [host];
  else {
    try {
      addresses = await resolve(host);
    } catch {
      fail('upstream', 'dns');
    }
  }
  if (!addresses?.length) fail('upstream', 'dns');
  if (!addresses.every(isPublic)) fail('forbidden', 'private_address');
  return addresses;
}

const portOf = (url) => Number(url.port || (url.protocol === 'https:' ? 443 : 80));

/** @param {unknown} text @returns {URL} */
function webAddress(text) {
  const url = typeof text === 'string' && text.length <= 4096 && URL.canParse(text) ? new URL(text) : null;
  if (!url || !['http:', 'https:'].includes(url.protocol)) fail('bad_request', 'only_http');
  if (url.username || url.password) fail('bad_request', 'login_in_address');
  return url;
}

// ---------- the gate: every connection of the browser goes through it ----------

/**
 * A local proxy. Chromium looks nothing up by itself: here each name is resolved, checked and connected to exactly the checked address,
 * so redirects, pictures, scripts and sockets cannot reach the inner network either.
 */
export async function createGate({ resolve = systemResolve, allowHosts = [] } = {}) {
  const sockets = new Set();
  const gate = { refused: 0, url: '', close: async () => {} };
  const check = async (host, port) => {
    try {
      return await checkedAddresses(host, port, { resolve, allowHosts });
    } catch (e) {
      if (e.code === 'forbidden') gate.refused++;
      throw e;
    }
  };
  const server = http.createServer(async (req, res) => {
    const no = (status) => { res.writeHead(status, { 'content-type': 'text/plain', connection: 'close' }); res.end('kapka: this address is not opened'); };
    try {
      const url = webAddress(req.url);
      if (url.protocol !== 'http:') return no(400);
      const addresses = await check(url.hostname, portOf(url));
      const headers = { ...req.headers };
      for (const name of Object.keys(headers)) if (name.startsWith('proxy-')) delete headers[name];
      const out = http.request({ host: addresses?.[0] ?? url.hostname.replace(/^\\[|\\]$/g, ''), port: portOf(url), method: req.method, path: \`\${url.pathname}\${url.search}\`, headers, setHost: false, agent: false }, (answer) => {
        res.writeHead(answer.statusCode, answer.rawHeaders);
        answer.pipe(res);
        answer.on('error', () => res.destroy());
      });
      out.on('error', () => (res.headersSent ? res.destroy() : no(502)));
      res.on('close', () => out.destroy());
      req.pipe(out);
      return undefined;
    } catch (e) {
      return no(e.code === 'forbidden' ? 403 : 502);
    }
  });
  server.on('connect', async (req, client, head) => {
    client.on('error', () => {});
    try {
      const url = new URL(\`https://\${req.url}\`);
      const port = Number(/:(\\d+)$/.exec(req.url)?.[1] ?? 443);
      const addresses = await check(url.hostname, port);
      const upstream = net.connect({ host: addresses?.[0] ?? url.hostname.replace(/^\\[|\\]$/g, ''), port });
      sockets.add(upstream);
      upstream.on('close', () => { sockets.delete(upstream); client.destroy(); });
      client.on('close', () => upstream.destroy());
      upstream.on('error', () => client.destroy());
      upstream.on('connect', () => {
        client.write('HTTP/1.1 200 OK\\r\\n\\r\\n');
        if (head.length) upstream.write(head);
        upstream.pipe(client);
        client.pipe(upstream);
      });
    } catch (e) {
      client.end(\`HTTP/1.1 \${e.code === 'forbidden' ? '403 Forbidden' : '502 Bad Gateway'}\\r\\nconnection: close\\r\\n\\r\\n\`);
    }
  });
  server.on('connection', (s) => { sockets.add(s); s.on('close', () => sockets.delete(s)); });
  await new Promise((done, bad) => { server.once('error', bad); server.listen(0, '127.0.0.1', done); });
  gate.url = \`http://127.0.0.1:\${server.address().port}\`;
  gate.close = () => new Promise((done) => { for (const s of sockets) s.destroy(); server.close(() => done(undefined)); });
  return gate;
}

// ---------- what runs in the page ----------

/** Words for the page script. The first is the one of isCredentialField in base.mjs; a test compares them. */
export const WORDS = Object.freeze({
  credential: 'парол|passw|passcode|pwd|otp|код за|еднократ|cvv|cvc|card|карта|(?<!\\\\p{L})(?:pin|пин)(?!\\\\p{L})',
  code: 'otp|one.?time|verif|2fa|mfa|two.?factor|passcode|sms|еднократ|(?<!\\\\p{L})(?:код|code|token)(?!\\\\p{L})',
  notCode: 'postal|post.?code|zip|promo|coupon|voucher|country|пощенск|промо|ваучер|отстъпк|държав',
  card: 'card.?(?:num|no\\\\b|holder|exp)|cardnumber|cvv|cvc|(?:номер|валидност|притежател).{0,12}карта',
  user: 'user|login|e.?mail|потреб|имейл|телефон|phone',
  enter: 'вход|влез|напред|продълж|потвър|log ?in|sign ?in|next|continue|verify|submit',
  money: '(?:\\\\d[\\\\d\\\\s.,]*\\\\s*(?:лв|лева|bgn|eur|евро|usd|gbp|€|\\\\$|£)|(?:€|\\\\$|£|bgn|eur|usd|gbp)\\\\s*\\\\d[\\\\d\\\\s.,]*)',
});

/**
 * Runs inside the page, in a separate JavaScript world where the scripts of the page cannot change what it sees. It must not use anything from outside itself.
 * @param {{op:string, words:typeof WORDS, target?:object, expect?:object, text?:string, submit?:boolean, selector?:string, max?:number, origin?:string, credentials?:object}} a
 */
export async function pageScript(a) {
  const has = Object.fromEntries(Object.entries(a.words).map(([k, v]) => [k, new RegExp(v, 'iu')]));
  const memory = (globalThis.__kapka ??= { ids: new WeakMap(), count: 0, doc: Math.random().toString(36).slice(2, 8), guard: null, listening: false, masked: [] });
  const norm = (s) => String(s ?? '').replace(/\\s+/g, ' ').trim();
  const cut = (s, n) => norm(s).slice(0, n).toWellFormed();
  const fold = (s) => norm(s).toLowerCase();
  const up = (el) => el.parentElement ?? el.getRootNode?.()?.host ?? null;
  const CONTROL = 'a[href],area[href],button,input,select,textarea,summary,iframe,[contenteditable=""],[contenteditable="true"],[role="button"],[role="link"],[role="menuitem"],[role="tab"],[role="checkbox"],[role="radio"],[role="switch"],[role="option"],[role="textbox"],[role="combobox"],[onclick]';
  const BUTTON_TYPES = ['submit', 'button', 'reset', 'image'];

  function roots() {
    const found = [document];
    for (const root of found) for (const el of root.querySelectorAll('*')) if (el.shadowRoot) found.push(el.shadowRoot);
    return found;
  }
  const all = (selector) => roots().flatMap((r) => [...r.querySelectorAll(selector)]);
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden' && el.checkVisibility?.() !== false;
  };
  const isField = (el) => (el.localName === 'input' ? !BUTTON_TYPES.includes(el.type) : ['textarea', 'select'].includes(el.localName) || el.isContentEditable === true);
  const pressed = (el) => el.localName === 'input' && ['checkbox', 'radio'].includes(el.type);

  function labelOf(el) {
    const by = (el.getAttribute('aria-labelledby') ?? '').split(/\\s+/).filter(Boolean).map((id) => el.getRootNode().getElementById?.(id)?.textContent);
    const own = [...(el.labels ?? [])].map((l) => l.innerText);
    return cut([...own, ...by, el.getAttribute('aria-label')].map(norm).find(Boolean) ?? el.getAttribute('placeholder') ?? el.getAttribute('title') ?? '', 200);
  }
  function textOf(el) {
    if (isField(el)) return labelOf(el);
    const inner = el.localName === 'input' ? norm(el.type === 'image' ? el.alt : el.value) : norm(el.innerText);
    const said = norm(el.getAttribute('aria-label') ?? el.getAttribute('title') ?? '') || norm(el.querySelector?.('img[alt],svg title')?.getAttribute?.('alt') ?? el.querySelector?.('svg title')?.textContent);
    // what is seen and what is said may differ: the classifier must read both
    return cut(!inner ? said : said && !fold(inner).includes(fold(said)) ? \`\${inner} [\${said}]\` : inner, 300);
  }
  const namesOf = (el) => [el.getAttribute('name'), el.id, labelOf(el), el.getAttribute('placeholder')].map((s) => s ?? '');
  const oneDigit = (el) => el.localName === 'input' && el.maxLength === 1 && all('input').filter((i) => i.maxLength === 1 && i.form === el.form).length >= 4;
  const isCode = (el) => isField(el) && !pressed(el) && el.type !== 'password'
    && (/one-time-code/i.test(el.getAttribute('autocomplete') ?? '') || oneDigit(el) || (namesOf(el).some((n) => has.code.test(n)) && !namesOf(el).some((n) => has.notCode.test(n))));
  const isCredential = (el) => isField(el) && !pressed(el) && (el.type === 'password' || /(?:^|\\s)(?:cc-[a-z-]+|one-time-code|current-password|new-password)(?:\\s|$)/i.test(el.getAttribute('autocomplete') ?? '')
    || namesOf(el).some((n) => has.credential.test(n)) || isCode(el));
  const isCard = (el) => isField(el) && (/(?:^|\\s)cc-/i.test(el.getAttribute('autocomplete') ?? '') || namesOf(el).some((n) => has.card.test(n)));
  const fields = () => all('input,textarea,select,[contenteditable=""],[contenteditable="true"]').filter((el) => isField(el) && el.type !== 'hidden');
  const valueOf = (el) => String(el.localName === 'input' || el.localName === 'textarea' || el.localName === 'select' ? el.value : el.innerText ?? '');

  // a field called "action" must not hide the real action of its form
  const formAction = (form) => Object.getOwnPropertyDescriptor(HTMLFormElement.prototype, 'action').get.call(form);
  const formOf = (el) => el.form ?? el.closest?.('form') ?? null;
  const submitterOf = (form) => all('button,input').find((b) => b.form === form && ['submit', 'image'].includes(b.type) && !b.disabled) ?? null;

  /** From what was hit to what will react: the nearest control around it. */
  function control(el) {
    for (let at = el; at; at = up(at)) {
      if (at.localName === 'label' && at.control) return at.control;
      if (at.matches(CONTROL) || at.isContentEditable) return at;
    }
    return el;
  }
  function hit(x, y) {
    let el = document.elementFromPoint(x, y);
    while (el?.shadowRoot) {
      const inner = el.shadowRoot.elementFromPoint(x, y);
      if (!inner || inner === el) break;
      el = inner;
    }
    return el;
  }

  function nearText(el, form) {
    const own = norm(el.innerText);
    let best = '';
    for (let at = up(el), i = 0; at && i < 6 && at !== document.documentElement; at = up(at), i++) {
      const text = norm(at.innerText);
      if (text.length > 400 + own.length) break;
      if (text !== own) best = text;
      if (has.money.test(text)) break;
    }
    if (!has.money.test(best) && form) {
      const sum = has.money.exec(norm(form.innerText));
      if (sum) best = \`\${best.slice(0, 200)} … \${sum[0]}\`;
    }
    return cut(best, 400);
  }

  function describe(el) {
    if (!memory.ids.has(el)) memory.ids.set(el, \`el_\${memory.doc}_\${++memory.count}\`);
    const tag = el.localName;
    const said = fold(el.getAttribute('role'));
    const field = isField(el);
    const link = field ? null : el.closest('a[href],area[href]');
    const role = field ? { select: 'combobox', textarea: 'textbox' }[tag] ?? (pressed(el) ? el.type : 'textbox')
      : tag === 'button' || tag === 'input' ? 'button' : link === el ? 'link' : tag === 'iframe' ? 'iframe'
        // a "checkbox" that is really a painted box can do anything when it is pressed
        : ['link', 'tab', 'menuitem'].includes(said) ? said : said || el.matches(CONTROL) ? 'button' : 'generic';
    const form = formOf(el);
    const submits = Boolean(form) && ((tag === 'button' && el.type === 'submit') || (tag === 'input' && ['submit', 'image'].includes(el.type)));
    const out = { element_id: memory.ids.get(el), text: tag === 'iframe' ? cut(el.title || el.name, 200) : textOf(el), role, is_submit: submits, page_url: location.href, origin: location.origin === 'null' ? '' : location.origin, near_text: nearText(el, form) };
    if (link) out.href = String(link.href?.baseVal ?? link.href);
    if (tag === 'iframe') out.form_action = el.src;
    else if (form) out.form_action = submits && el.hasAttribute('formaction') ? el.formAction : formAction(form);
    if (field) {
      out.input_type = tag === 'input' ? el.type : tag;
      out.autocomplete = el.getAttribute('autocomplete') ?? '';
      out.name = cut(el.getAttribute('name') ?? el.id, 200);
      if (form) out.submit_text = submitterOf(form) ? textOf(submitterOf(form)) : '';
    }
    return out;
  }

  const SAME = ['element_id', 'text', 'role', 'href', 'form_action', 'is_submit', 'page_url', 'origin'];
  const sums = (s) => (norm(s).match(new RegExp(a.words.money, 'giu')) ?? []).map((m) => m.replace(/\\s/g, '').toLowerCase()).join('|');
  const differs = (el, expect) => {
    if (!expect) return false;
    const now = describe(el);
    return SAME.some((k) => (now[k] ?? '') !== (expect[k] ?? '')) || (expect.near_text !== undefined && sums(now.near_text) !== sums(expect.near_text))
      || (expect.submit_text !== undefined && now.submit_text !== expect.submit_text);
  };

  /** @returns {{el?:Element, matches:number}} one element, or how many there are */
  function find(target = {}) {
    if (typeof target.x === 'number' && typeof target.y === 'number') {
      const el = hit(target.x, target.y);
      return el ? { el: control(el), matches: 1 } : { matches: 0 };
    }
    let list;
    if (target.selector) {
      try {
        list = [...new Set(all(target.selector).filter(visible).map(control))];
      } catch {
        return { matches: 0, bad: true };
      }
    } else {
      const wanted = fold(target.text ?? target.label);
      if (!wanted) return { matches: 0 };
      const pool = (target.text === undefined ? fields() : all(CONTROL)).filter(visible);
      const named = (el) => [textOf(el), isField(el) ? el.getAttribute('name') : ''].map(fold);
      list = pool.filter((el) => named(el).includes(wanted));
      if (!list.length) list = pool.filter((el) => named(el).some((n) => n.includes(wanted)));
      if (!list.length && target.text !== undefined) list = all('body *').filter((el) => !el.children.length && visible(el) && fold(el.innerText) === wanted).map(control);
      list = [...new Set(list)];
      list = list.filter((el) => !list.some((other) => other !== el && el.contains(other)));
    }
    return list.length === 1 ? { el: list[0], matches: 1 } : { matches: list.length };
  }

  function setValue(el, text) {
    el.focus();
    if (el.localName === 'select') {
      const option = [...el.options].find((o) => fold(o.text) === fold(text) || o.value === text) ?? [...el.options].find((o) => fold(o.text).includes(fold(text)));
      if (!option || !text) return false;
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(el, option.value);
    } else if (el.localName === 'input' || el.localName === 'textarea') {
      const proto = el.localName === 'input' ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype;
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, text);
    } else {
      getSelection().selectAllChildren(el);
      return document.execCommand(text ? 'insertText' : 'delete', false, text);
    }
    el.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, inputType: 'insertText' }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  }
  const submit = (form) => { setTimeout(() => HTMLFormElement.prototype.requestSubmit.call(form, submitterOf(form)), 0); };

  const secretValues = () => fields().filter(isCredential).map((el) => norm(valueOf(el))).filter((v) => v.length >= 4);
  /** A page may show the typed card number once more next to the field. */
  const holdsSecret = (text, secrets) => {
    const plain = text.replace(/[\\s-]/g, '');
    return secrets.some((v) => text.includes(v) || plain.includes(v.replace(/[\\s-]/g, '')));
  };

  // the guard stands in front of the page: if the thing under the mouse is no longer what was asked about, the press goes nowhere
  function guard(event) {
    const g = memory.guard;
    if (!g || g.clicked || !event.isTrusted) return;
    const path = event.composedPath();
    const right = path.includes(g.el) || (path[0]?.nodeType === 1 && control(path[0]) === g.el);
    if (g.blocked || !right || differs(g.el, g.expect)) {
      g.blocked = true;
      event.preventDefault();
      event.stopImmediatePropagation();
    } else if (event.type === 'click' || event.type === 'contextmenu') g.clicked = true;
  }

  const ops = {
    inspect() {
      const { el, matches, bad } = find(a.target);
      if (!el) return { found: false, matches, bad, element_id: '', text: '', role: '', is_submit: false, page_url: location.href, origin: location.origin === 'null' ? '' : location.origin };
      return { found: true, ...describe(el), credential: isCredential(el) };
    },
    card: () => fields().some((el) => isCard(el) && visible(el)),
    arm() {
      const { el } = find(a.target);
      if (!el) return { error: 'gone' };
      if (differs(el, a.expect)) return { error: 'changed' };
      let point = a.target;
      if (typeof point.x !== 'number') {
        el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
        const r = el.getBoundingClientRect();
        point = { x: (Math.max(r.left, 0) + Math.min(r.right, innerWidth)) / 2, y: (Math.max(r.top, 0) + Math.min(r.bottom, innerHeight)) / 2 };
        const on = hit(point.x, point.y);
        if (!on || !(el.contains(on) || control(on) === el)) return { error: 'covered' };
      }
      memory.guard = { el, expect: a.expect, blocked: false, clicked: false };
      if (!memory.listening) {
        for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click', 'contextmenu']) addEventListener(type, guard, { capture: true });
        memory.listening = true;
      }
      return { x: point.x, y: point.y, frame: el.localName === 'iframe' };
    },
    disarm() {
      const g = memory.guard;
      memory.guard = null;
      return g ? { blocked: g.blocked, clicked: g.clicked } : { gone: true };
    },
    async type() {
      const { el } = find(a.target);
      if (!el) return { error: 'gone' };
      if (isCredential(el)) return { error: 'credential', origin: location.origin };
      if (!isField(el) || pressed(el) || el.type === 'file') return { error: 'not_field' };
      if (differs(el, a.expect)) return { error: 'changed' };
      if (el.disabled || el.readOnly) return { error: 'read_only' };
      if (!setValue(el, a.text)) return { error: 'no_option' };
      if (!a.submit) return { typed: true };
      await new Promise((done) => { setTimeout(done, 80); });
      if (!el.isConnected || isCredential(el) || differs(el, a.expect)) return { typed: true, error: 'changed' };
      const form = formOf(el);
      if (form) submit(form);
      return { typed: true, submitted: Boolean(form) };
    },
    read() {
      const only = a.selector ? (() => { try { return document.querySelector(a.selector); } catch { return null; } })() : document.body;
      const secrets = secretValues();
      const clean = (s) => (secrets.length ? String(s).split('\\n').map((line) => (holdsSecret(line, secrets) ? '[скрито]' : line)).join('\\n') : String(s));
      const text = clean((only && isField(only) ? labelOf(only) : only?.innerText) ?? '').replace(/[ \\t\\u00a0]+/g, ' ').replace(/\\n{3,}/g, '\\n\\n').trim();
      const inside = (el) => only && (only === document.body || only.contains(el));
      const groups = new Map();
      for (const el of fields().filter((f) => visible(f) && inside(f))) {
        const form = formOf(el);
        if (!groups.has(form)) groups.set(form, []);
        groups.get(form).push(labelOf(el) || cut(el.getAttribute('name') ?? el.id, 100) || '(поле без име)');
      }
      return {
        url: location.href, title: clean(cut(document.title, 300)), text: text.slice(0, a.max).toWellFormed(), truncated: text.length > a.max,
        links: all('a[href]').filter((l) => /^https?:$/.test(l.protocol) && visible(l) && inside(l)).slice(0, 200).map((l) => ({ text: clean(textOf(l)).slice(0, 200), href: l.href })),
        forms: [...groups].slice(0, 50).map(([form, names]) => ({ name: cut(form?.getAttribute('aria-label') ?? form?.getAttribute('name') ?? form?.id ?? '', 100), fields: names.slice(0, 100) })),
        buttons: [...new Set(all('button,input,[role="button"]').filter((b) => !isField(b) && b.type !== 'hidden' && visible(b) && inside(b)).map((b) => clean(textOf(b))).filter(Boolean))].slice(0, 100),
      };
    },
    state() {
      const seen = fields().filter(visible);
      const password = seen.some((el) => el.type === 'password');
      const code = seen.some(isCode);
      const user = seen.some((el) => /(?:^|\\s)username(?:\\s|$)/i.test(el.getAttribute('autocomplete') ?? '')) && /log.?in|sign.?in|auth|vhod|вход/i.test(\`\${location.href} \${document.title}\`);
      return { url: location.href, title: cut(document.title, 300), origin: location.origin === 'null' ? '' : location.origin, login_detected: password || user, needs_code: code && !password };
    },
    blank() {
      for (const el of fields().filter(isCredential)) if (valueOf(el)) setValue(el, '');
      document.activeElement?.blur?.();
      return fields().filter(isCredential).every((el) => el.localName === 'select' || !valueOf(el));
    },
    mask() {
      ops.unmask(); // a second try must not take the hidden look for the real one
      const secrets = secretValues();
      const hide = fields().filter((el) => isCredential(el) && valueOf(el));
      if (secrets.length) hide.push(...all('body *').filter((el) => !el.children.length && !isField(el) && holdsSecret(el.textContent ?? '', secrets)));
      memory.masked = hide.map((el) => [el, el.getAttribute('style')]);
      for (const el of hide) for (const [k, v] of [['color', 'transparent'], ['-webkit-text-fill-color', 'transparent'], ['text-shadow', 'none'], ['-webkit-text-security', 'disc'], ['transition', 'none']]) el.style.setProperty(k, v, 'important');
      return true;
    },
    unmask() {
      for (const [el, style] of memory.masked) if (style === null) el.removeAttribute('style'); else el.setAttribute('style', style);
      memory.masked = [];
      return true;
    },
    focus() {
      let el = document.activeElement;
      while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
      return { credential: Boolean(el && el !== document.body && isCredential(el)) };
    },
    signin() {
      if (location.origin !== a.origin) return { error: 'origin' };
      const c = a.credentials;
      const seen = fields().filter((el) => visible(el) && !el.disabled && !el.readOnly);
      const passwords = seen.filter((el) => el.type === 'password');
      const password = passwords.find((el) => !/new-password/i.test(el.getAttribute('autocomplete') ?? ''));
      const codes = seen.filter(isCode);
      const texts = seen.filter((el) => ['text', 'email', 'tel'].includes(el.type) && !isCredential(el));
      const user = texts.find((el) => /(?:^|\\s)(?:username|email)(?:\\s|$)/i.test(el.getAttribute('autocomplete') ?? '')) ?? texts.find((el) => namesOf(el).some((n) => has.user.test(n)) || el.type === 'email')
        ?? (password ? texts.filter((el) => el.form === password.form && el.compareDocumentPosition(password) & Node.DOCUMENT_POSITION_FOLLOWING).at(-1) : undefined);
      const used = { username: false, password: false, code: false };
      let last = null;
      if (user && c.username) { setValue(user, c.username); used.username = true; last = user; }
      if (password && c.password) { setValue(password, c.password); used.password = true; last = password; }
      if (codes.length && c.code) {
        const digits = [...c.code.replace(/\\s/g, '')];
        if (codes.length >= 4 && codes.every((el) => el.maxLength === 1)) codes.slice(0, digits.length).forEach((el, i) => setValue(el, digits[i]));
        else setValue(codes[0], c.code);
        used.code = true;
        last = codes[0];
      }
      if (!last) return { used };
      const form = formOf(last);
      const button = form ? null : all('button,[role="button"],input[type="button"],input[type="submit"]').find((b) => visible(b) && has.enter.test(textOf(b)));
      if (form) submit(form);
      else if (button) setTimeout(() => button.click(), 0);
      return { used, sent: Boolean(form || button) };
    },
  };
  return ops[a.op]();
}

// ---------- the operations ----------

const wait = (ms) => new Promise((done) => { setTimeout(done, ms); });
const KEYS = { ctrl: 'Control', control: 'Control', shift: 'Shift', alt: 'Alt', esc: 'Escape', escape: 'Escape', enter: 'Enter', return: 'Enter', tab: 'Tab', space: 'Space', backspace: 'Backspace', del: 'Delete', delete: 'Delete', up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', arrowup: 'ArrowUp', arrowdown: 'ArrowDown', arrowleft: 'ArrowLeft', arrowright: 'ArrowRight', home: 'Home', end: 'End', pageup: 'PageUp', pagedown: 'PageDown', insert: 'Insert' };

/** "Ctrl+s" → "Control+s"; anything unknown is refused. */
function readKey(text) {
  const raw = String(text ?? '').trim();
  const parts = raw === '+' ? ['+'] : raw.split('+').map((p) => p.trim());
  return parts.map((p) => KEYS[p.toLowerCase()] ?? (/^F(?:[1-9]|1[0-2])$/i.test(p) ? p.toUpperCase() : [...p].length === 1 ? p : fail('bad_request', 'unknown_key'))).join('+');
}

const PAGE_ERRORS = { gone: 'conflict', changed: 'conflict', covered: 'conflict', not_field: 'bad_request', read_only: 'bad_request', no_option: 'bad_request', origin: 'conflict' };

/**
 * @param {{token:string, launch:(opts:{proxy:string, viewport:{width:number, height:number}}) => Promise<{context:any, reset?:() => Promise<void>}>, resolve?:(host:string)=>Promise<string[]>, allowHosts?:string[], settleMs?:number}} deps
 *   \`launch\` starts the browser; \`allowHosts\` ("127.0.0.1:4000") is only for tests
 */
export function createDriver({ token, launch, resolve = systemResolve, allowHosts = [], settleMs = 500 }) {
  if (typeof token !== 'string' || token.length < 32) throw new Error('the driver needs a long token');
  const digest = (s) => createHash('sha256').update(String(s ?? '')).digest();
  const secret = digest(token);
  const sessions = new WeakMap();
  const watched = new WeakSet();
  let browser = null;
  let gate = null;
  let current = null;
  let notes = {};
  let queue = Promise.resolve();

  // ---------- browser and page ----------

  function watch(page) {
    if (watched.has(page)) return;
    watched.add(page);
    page.on('dialog', (d) => {
      // leaving a page is fine; every other question of a page is answered with "no"
      if (d.type() === 'beforeunload') return void d.accept().catch(() => {});
      notes.dialog = String(d.message()).slice(0, 300).toWellFormed();
      return void d.dismiss().catch(() => {});
    });
    page.on('download', (d) => { notes.download = true; void d.cancel?.().catch?.(() => {}); });
    page.on('close', () => { if (current === page) current = null; });
  }

  async function page() {
    if (!browser) {
      gate ??= await createGate({ resolve, allowHosts });
      browser = await launch({ proxy: gate.url, viewport: VIEW });
      const mine = browser;
      mine.context.on('page', (p) => { watch(p); current = p; });
      mine.context.on('close', () => { if (browser === mine) { browser = null; current = null; } });
      mine.context.pages().forEach(watch);
    }
    if (!current || current.isClosed()) current = browser.context.pages().at(-1) ?? await browser.context.newPage();
    watch(current);
    return current;
  }

  /** The main frame through its own JavaScript world. An error of the page is never repeated: it could hold what was typed. */
  async function inMain(p, args) {
    const full = { words: WORDS, ...args };
    if (typeof browser.context.newCDPSession !== 'function') return p.evaluate(pageScript, full);
    if (!sessions.has(p)) sessions.set(p, await browser.context.newCDPSession(p));
    const cdp = sessions.get(p);
    const { frameTree } = await cdp.send('Page.getFrameTree');
    const { executionContextId: contextId } = await cdp.send('Page.createIsolatedWorld', { frameId: frameTree.frame.id, worldName: 'kapka' });
    const { result, exceptionDetails } = await cdp.send('Runtime.evaluate', { expression: \`(\${pageScript})(\${JSON.stringify(full)})\`, contextId, returnByValue: true, awaitPromise: true });
    if (exceptionDetails) throw new Error('page script');
    return result.value;
  }

  /** @param {boolean} [again] only for what changes nothing: the page may be changing under it */
  async function evaluate(p, args, again = false) {
    for (let tries = again ? 3 : 1; ; tries--) {
      try {
        return await inMain(p, args);
      } catch {
        if (tries <= 1) fail('page_failed', args.op);
        await wait(250);
      }
    }
  }

  const innerFrames = (p) => p.frames().filter((f) => f !== p.mainFrame() && !f.isDetached());
  const inFrames = (p, args) => Promise.all(innerFrames(p).map((f) => f.evaluate(pageScript, { words: WORDS, ...args }).catch(() => (f.isDetached() ? undefined : null))));

  /** After every step: the page may stand only on a public address. */
  async function checkPlace(p) {
    const address = p.url();
    if (/^(?:about:blank|chrome-error:)/.test(address)) return;
    try {
      const url = webAddress(address.replace(/^blob:/, ''));
      await checkedAddresses(url.hostname, portOf(url), { resolve, allowHosts });
    } catch (e) {
      if (e.code === 'upstream') return; // the name is gone, the page is only a message about it
      await p.goto('about:blank').catch(() => {});
      fail('forbidden', 'private_address');
    }
  }

  async function settle(p) {
    await wait(Math.min(settleMs, 200));
    await p.waitForLoadState('domcontentloaded', { timeout: 15000 }).catch(() => {});
    await p.waitForLoadState('load', { timeout: 4000 }).catch(() => {});
    await wait(settleMs);
  }

  async function picture(p) {
    try {
      if (!(await evaluate(p, { op: 'mask' }, true)) || (await inFrames(p, { op: 'mask' })).includes(null)) fail('page_failed', 'mask');
      const png = await p.screenshot({ type: 'png', timeout: 15000 });
      return { png: Buffer.from(png).toString('base64'), width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
    } catch {
      return fail('page_failed', 'screenshot');
    } finally {
      await evaluate(p, { op: 'unmask' }).catch(() => {});
      await inFrames(p, { op: 'unmask' });
    }
  }

  /** What was done stays done, also when no picture can be made of it. */
  async function after(p) {
    await settle(p);
    const now = current && !current.isClosed() ? current : await page();
    await checkPlace(now);
    const shot = await picture(now).catch(() => null);
    return { url: now.url(), title: String(await now.title().catch(() => '')).slice(0, 300).toWellFormed(), png: shot?.png ?? null, ...notes };
  }

  const pageError = (r) => {
    if (r.error === 'credential') fail('needs_signin', 'credential_field', { origin: r.origin });
    if (r.error) fail(PAGE_ERRORS[r.error] ?? 'conflict', r.error, r.typed ? { typed: true } : {});
    return r;
  };

  /** Compares and presses. The comparison is made once more by the guard in the page, in the very event of the press. */
  async function press(p, { target, expect }, button = 'left', count = 1) {
    const at = pageError(await evaluate(p, { op: 'arm', target, expect }));
    await p.mouse.click(at.x, at.y, { button, clickCount: count });
    const done = await evaluate(p, { op: 'disarm' }, true).catch(() => ({ gone: true }));
    if (done.blocked) fail('conflict', 'changed');
    if (!done.gone && !done.clicked && !at.frame) fail('conflict', 'not_pressed');
  }

  const OPS = {
    async open({ url }) {
      const address = webAddress(url);
      await checkedAddresses(address.hostname, portOf(address), { resolve, allowHosts });
      const p = await page();
      const before = gate.refused;
      try {
        await p.goto(address.href, { waitUntil: 'domcontentloaded', timeout: 30000 });
      } catch (e) {
        if (notes.download || /download/i.test(e?.message ?? '')) fail('forbidden', 'download');
        if (gate.refused > before) {
          await p.goto('about:blank').catch(() => {});
          fail('forbidden', 'private_address');
        }
        fail(/timeout/i.test(\`\${e?.name} \${e?.message}\`) ? 'timeout' : 'upstream', 'not_opened');
      }
      return after(p);
    },
    async read({ selector, max_chars: max = 20000 }) {
      const p = await page();
      await checkPlace(p);
      return evaluate(p, { op: 'read', selector, max }, true);
    },
    async inspect({ target }) {
      const p = await page();
      await checkPlace(p);
      const found = await evaluate(p, { op: 'inspect', target }, true);
      if (found.bad) fail('bad_request', 'selector');
      return { ...found, payment_page: (await evaluate(p, { op: 'card' }, true)) || (await inFrames(p, { op: 'card' })).includes(true) };
    },
    async click({ target, expect }) {
      if (!expect) fail('bad_request', 'expect_missing');
      const p = await page();
      await checkPlace(p);
      await press(p, { target, expect });
      return after(p);
    },
    async type({ target, text, submit, expect, origin, credentials }) {
      const p = await page();
      await checkPlace(p);
      if (credentials) return signin(p, origin, credentials);
      if (!expect) fail('bad_request', 'expect_missing');
      const done = pageError(await evaluate(p, { op: 'type', target, text: String(text ?? ''), submit: submit === true, expect }));
      if (submit && !done.submitted) await p.keyboard.press('Enter');
      return after(p);
    },
    async screenshot() {
      const p = await page();
      await checkPlace(p);
      return picture(p);
    },
    async state({ blank }) {
      const p = await page();
      if (blank && (!(await evaluate(p, { op: 'blank' }, true)) || (await inFrames(p, { op: 'blank' })).some((r) => r === null || r === false))) fail('page_failed', 'blank');
      return evaluate(p, { op: 'state' }, true);
    },
    async clear({ origin }) {
      const p = await page();
      if (!origin) {
        if (browser.reset) {
          await browser.reset();
          browser = null;
          current = null;
          return {};
        }
        await browser.context.clearCookies();
        await p.goto('about:blank');
        return {};
      }
      const { hostname, origin: site } = webAddress(origin);
      if (p.url().startsWith(\`\${site}/\`)) await p.goto('about:blank');
      for (const cookie of await browser.context.cookies()) {
        const domain = cookie.domain.replace(/^\\./, '');
        if (hostname === domain || hostname.endsWith(\`.\${domain}\`)) await browser.context.clearCookies({ name: cookie.name, domain: cookie.domain, path: cookie.path });
      }
      if (browser.context.newCDPSession) {
        const cdp = await browser.context.newCDPSession(p);
        await cdp.send('Storage.clearDataForOrigin', { origin: site, storageTypes: 'all' });
        await cdp.detach?.();
      }
      return {};
    },
    async input({ action, by, expect }) {
      const p = await page();
      await checkPlace(p);
      const { type, x, y } = action ?? {};
      const button = type === 'right_click' ? 'right' : 'left';
      if (['click', 'double_click', 'right_click'].includes(type)) {
        if (typeof x !== 'number' || typeof y !== 'number') fail('bad_request', 'point');
        const count = type === 'double_click' ? 2 : 1;
        if (expect) await press(p, { target: { x, y }, expect }, button, count);
        else if (by === 'owner') await p.mouse.click(x, y, { button, clickCount: count });
        else fail('bad_request', 'expect_missing');
      } else if (type === 'move') await p.mouse.move(x, y);
      else if (type === 'scroll') {
        await p.mouse.move(typeof x === 'number' ? x : VIEW.width / 2, typeof y === 'number' ? y : VIEW.height / 2);
        await p.mouse.wheel(action.dx ?? 0, action.dy ?? 0);
      } else if (type === 'type' || type === 'key') {
        const key = type === 'key' ? readKey(action.key) : null;
        if (by !== 'owner' && !/^(?:Shift\\+)?Tab$|^Escape$/.test(key ?? '')) {
          const focus = [await evaluate(p, { op: 'focus' }, true), ...await inFrames(p, { op: 'focus' })];
          if (focus.some((f) => f === null || f?.credential)) fail('needs_signin', 'credential_field', { origin: URL.canParse(p.url()) ? new URL(p.url()).origin : '' });
        }
        if (key) await p.keyboard.press(key);
        else await p.keyboard.insertText(String(action.text ?? ''));
      } else fail('bad_request', 'action');
      await settle(p);
      await checkPlace(current ?? p);
      return { ...notes };
    },
  };

  /** Name, password and code go straight into the page, only while it is on the asked site; the comparison is in the same step as the typing. */
  async function signin(p, origin, credentials) {
    const left = Object.fromEntries(['username', 'password', 'code'].filter((k) => typeof credentials[k] === 'string' && credentials[k]).map((k) => [k, credentials[k]]));
    const given = { ...left };
    for (let step = 0; step < 3; step++) {
      const done = await evaluate(p, { op: 'signin', origin, credentials: left });
      if (done.error) {
        if (step === 0) fail('conflict', 'origin');
        break;
      }
      const used = Object.keys(done.used).filter((k) => done.used[k]);
      if (!used.length) break;
      for (const k of used) delete left[k];
      if (!done.sent) await p.keyboard.press('Enter');
      await settle(p);
      await checkPlace(p);
      const now = await evaluate(p, { op: 'state' }, true);
      if (!now.login_detected && !now.needs_code) return { result: 'done' };
      if (now.needs_code && !left.code) return { result: given.code ? 'failed' : 'needs_code' };
      if (now.login_detected && used.includes('password')) return { result: 'failed' };
    }
    const now = await evaluate(p, { op: 'state' }, true);
    return { result: now.needs_code && !given.code ? 'needs_code' : 'failed' };
  }

  /** One thing at a time. */
  function handle(op, input) {
    if (!Object.hasOwn(OPS, op)) return Promise.reject(new DriverError('not_found', 'operation'));
    const next = queue.then(async () => {
      notes = {};
      try {
        return await OPS[op](input ?? {});
      } catch (e) {
        if (e instanceof DriverError) throw e;
        throw new DriverError(e?.code === 'ERR_MODULE_NOT_FOUND' || e?.installing ? 'installing' : 'page_failed', op);
      }
    });
    queue = next.catch(() => {});
    return next;
  }

  // ---------- HTTP ----------

  const STATUS = { bad_request: 400, needs_signin: 409, conflict: 409, forbidden: 403, not_found: 404, timeout: 504, upstream: 502, installing: 503, page_failed: 500, too_large: 413 };

  async function body(req) {
    const parts = [];
    let size = 0;
    for await (const part of req) {
      size += part.length;
      if (size > MAX_BODY) fail('too_large', 'body');
      parts.push(part);
    }
    try {
      const value = JSON.parse(Buffer.concat(parts).toString('utf8') || '{}');
      if (value && typeof value === 'object' && !Array.isArray(value)) return value;
    } catch {
      // the same answer as for a wrong shape
    }
    return fail('bad_request', 'json');
  }

  const server = http.createServer(async (req, res) => {
    const send = (status, value) => {
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...(status === 401 || status === 413 ? { connection: 'close' } : {}) });
      res.end(JSON.stringify(value));
    };
    if (!timingSafeEqual(digest(req.headers['x-kapka-token']), secret)) {
      // the server asks first whether this is really the driver, and shows its token only after the proof:
      // another program of the computer could sit on the port while the driver is down
      const challenge = String(req.headers['x-kapka-challenge'] ?? '');
      if (/^[\\w-]{16,128}$/.test(challenge)) res.setHeader('x-kapka-proof', createHmac('sha256', token).update(\`driver \${challenge}\`).digest('hex'));
      return send(401, { error: { code: 'unauthorized' } });
    }
    try {
      const path = String(req.url).split('?')[0];
      if (req.method === 'GET' && path === '/health') return send(200, { ok: true });
      const op = /^\\/browser\\/([a-z]+)$/.exec(path)?.[1];
      if (req.method !== 'POST' || !op) return send(404, { error: { code: 'not_found' } });
      return send(200, await handle(op, await body(req)));
    } catch (e) {
      const known = e instanceof DriverError ? e : new DriverError('page_failed', 'unknown');
      return send(STATUS[known.code] ?? 500, { error: { code: known.code, reason: known.reason, ...known.more } });
    }
  });

  return {
    server,
    handle,
    async close() {
      server.closeAllConnections?.();
      await new Promise((done) => { server.close(() => done(undefined)); });
      await browser?.context.close().catch(() => {});
      await gate?.close();
      browser = null;
      gate = null;
    },
  };
}

// ---------- inside the sandbox ----------

/** The real browser. Its profile stays on the disk of the computer, so a signed-in site is still signed in next time. */
export function chromiumLauncher({ profile, playwright = () => import('playwright') }) {
  return async ({ proxy, viewport }) => {
    const { chromium } = await playwright();
    const options = {
      headless: true, viewport, locale: 'bg-BG', acceptDownloads: false, serviceWorkers: 'block',
      // without "<-loopback>" Chromium would go to 127.0.0.1 past the gate
      proxy: { server: proxy, bypass: '<-loopback>' },
      args: ['--force-webrtc-ip-handling-policy=disable_non_proxied_udp', '--disable-features=WebRtcHideLocalIpsWithMdns'],
    };
    let context;
    try {
      context = await chromium.launchPersistentContext(profile, { ...options, chromiumSandbox: true });
    } catch (e) {
      if (/Executable doesn't exist/i.test(e?.message ?? '')) throw Object.assign(new Error('no browser yet'), { installing: true });
      // some kernels do not let an ordinary user make namespaces; the user without rights and the machine itself still stand around the browser
      context = await chromium.launchPersistentContext(profile, { ...options, chromiumSandbox: false });
    }
    return {
      context,
      reset: async () => {
        await context.close();
        await rm(profile, { recursive: true, force: true });
      },
    };
  };
}

async function main() {
  const file = process.env.KAPKA_TOKEN_FILE;
  const token = (await readFile(file, 'utf8')).trim();
  await rm(file, { force: true });
  const driver = createDriver({ token, launch: chromiumLauncher({ profile: process.env.KAPKA_PROFILE ?? \`\${process.env.HOME}/profile\` }) });
  const stop = () => { void driver.close().finally(() => process.exit(0)); };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
  driver.server.listen(Number(process.env.KAPKA_PORT), '0.0.0.0');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
`;export{driverSource};
