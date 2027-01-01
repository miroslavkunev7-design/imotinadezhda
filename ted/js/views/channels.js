// Channels: where the owner can write to Kapka from, and how each one proves that it is the owner.
// The pairing code gives the same rights as the owner, so it is drawn here as a picture and never leaves the page; a simulated channel never gets a real link.
import { saveBlob } from '../caps.js';
import { T } from '../texts/control.js';
import { T as C } from '../texts/common.js';
import { badge, button, card, field, h, select, sheet, spinner, toggle } from '../ui/components.js';
import { icon } from '../ui/icons.js';
import { clock, dateTime, relative } from '../ui/time.js';
import { own } from '../ui/approval-card.js';
import { qrCode } from '../ui/qr.js';

const W = T.control.channels;
const NAMES = T.control.channelNames;
const S = T.control.adapterStatus;
const A = C.common.actions;
const KINDS = ['email', 'telegram', 'viber', 'push', 'sms', 'phone', 'slack', 'teams'];
const ICONS = { email: 'mail', telegram: 'send', viber: 'chat', push: 'bell', sms: 'chat', phone: 'phone', slack: 'people', teams: 'people' };
const STATUS = { off: 'plain', pending: 'need', active: 'done', error: 'err' };
const MESSAGE = { held: 'need', failed: 'err', unknown: 'warn', ignored: 'warn' };
const HANDLE = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/;
const SENDER = /^[^<>",;:@\p{C}]{0,60}$/u;
const PHONE = /^\+[1-9]\d{7,14}$/;
let current = null;

/** Ten characters are easier to read and type as xxxxx-xxxxx. */
export const showCode = (code) => (/^[a-z0-9]{10}$/i.test(code) ? `${code.slice(0, 5)}-${code.slice(5)}` : String(code));
/**
 * The link that opens the bot with the code, only when the address is a real one. For Viber the address may be only the display name of the bot:
 * a link made from a name could carry the code to somebody else's bot, so there it is made from `uri` alone.
 * @returns {string|null}
 */
export function pairingLink(kind, address, code, uri) {
  const name = String(address || '').replace(/^@/, '');
  if (kind === 'telegram' && /^[A-Za-z]\w{3,31}$/.test(name)) return `https://t.me/${name}?start=${encodeURIComponent(code)}`;
  if (kind === 'viber' && typeof uri === 'string' && /^[\w.-]{1,64}$/.test(uri)) return `viber://pa?chatURI=${encodeURIComponent(uri)}&text=${encodeURIComponent(`/start ${showCode(code)}`)}`;
  return null;
}
const weakPin = (pin) => /^(\d)\1+$/.test(pin) || '01234567890'.includes(pin) || '09876543210'.includes(pin);
const deviceLabel = () => {
  const ua = navigator.userAgent || '';
  const pick = (all) => all.find(([mark]) => ua.includes(mark))?.[1];
  return [pick([['Edg', 'Edge'], ['Firefox', 'Firefox'], ['Chrome', 'Chrome'], ['Safari', 'Safari']]), pick([['Android', 'Android'], ['iPhone', 'iPhone'], ['iPad', 'iPad'], ['Windows', 'Windows'], ['Mac', 'Mac'], ['Linux', 'Linux']])].filter(Boolean).join(', ') || NAMES.push;
};
const keyBytes = (text) => Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));

export async function mount(el, params, ctx) {
  const here = { off: [] };
  current = here;
  const { api, bus, state } = ctx;
  const tz = state.get('profile')?.timezone;
  const pairing = new Map(); // kind → {code, text, url}: shown once, kept only while this screen is open
  let channels = [];
  let identities = [];
  let statuses = [];
  let held = [];
  let mail = null; // {notice, ai_line_required}: the line above letters to other people
  let push = null; // null while unknown, else {supported, on}
  const failed = (e) => { if (e?.status !== 401) ctx.toast(e?.user_message || C.common.errors.internal, 'error'); };
  const letters = h('div');
  const saveCard = async () => {
    const { name, vcard } = await api.channels.card();
    if (!vcard) return ctx.toast(W.cardNone, 'error');
    await saveBlob(new Blob([vcard], { type: 'text/plain;charset=utf-8' }), `${name}.txt`);
    return undefined;
  };
  const tools = h('div', { class: 'btns' });
  const body = h('div', null, spinner());
  const inbox = h('div');
  el.append(h('div', null, h('h1', { class: 'ttl' }, W.title), h('p', { class: 'txt' }, W.note), tools, letters, body, inbox));

  const channelOf = (kind) => channels.find((c) => c.kind === kind) || { kind, status: 'off', settings: {} };
  const adapterOf = (kind) => statuses.find((s) => s.kind === kind);
  const isSim = (kind) => adapterOf(kind)?.status === S.sim;
  function take(channel) {
    if (!channel?.kind) return;
    const before = channelOf(channel.kind);
    channels = channels.some((c) => c.kind === channel.kind) ? channels.map((c) => (c.kind === channel.kind ? { ...c, ...channel } : c)) : [...channels, channel];
    if (channel.status !== 'pending') pairing.delete(channel.kind);
    if (before.status === 'pending' && channel.status === 'active') {
      ctx.toast(W.verified);
      load().catch(() => {}); // the new owner identity comes with the list
    }
    draw();
  }
  async function copy(text) {
    try {
      await navigator.clipboard.writeText(text);
      ctx.toast(W.copied);
    } catch {
      ctx.toast(W.copyFailed, 'error');
    }
  }
  const save = async (kind, settings) => { take((await api.channels.update(kind, { settings })).channel); };

  // ---- connecting ----
  async function start(kind, input = {}) {
    const { channel, instructions_bg: text, pairing_code: code, auth_url: url } = await api.channels.setup(kind, input);
    if (current !== here) return;
    pairing.set(kind, { text, code, url });
    take(channel);
    if (channel.status === 'active') ctx.toast(text || W.verified);
  }
  function askThenStart(kind) {
    if (kind === 'email') {
      if (channelOf(kind).address) return start(kind); // the kept address comes back
      const whole = h('p', { class: 'note', 'aria-live': 'polite' });
      const valueOf = () => handle.input.value.trim().toLowerCase();
      const show = () => { whole.textContent = HANDLE.test(valueOf()) ? W.email.willBe(`${valueOf()}@${adapterOf(kind)?.domain || '…'}`) : ''; };
      const handle = field({ label: W.email.handle, hint: W.email.handleHint, required: true, maxlength: 40, value: state.get('agent')?.handle || '', autocapitalize: 'none', spellcheck: 'false', autocomplete: 'off', onInput: () => show() });
      show();
      return ask(kind, [handle, whole], () => {
        const good = HANDLE.test(valueOf());
        handle.setError(good ? '' : W.email.handleBad);
        return good ? { handle: valueOf() } : null;
      }, W.connect);
    }
    if (kind === 'sms' || kind === 'phone') {
      const phone = field({ label: W.phone, hint: W.phoneHint, type: 'tel', inputmode: 'tel', autocomplete: 'tel', required: true, maxlength: 20, placeholder: '+359' });
      const pin = kind === 'phone' ? field({ label: W.pin, hint: W.pinHint, type: 'password', inputmode: 'numeric', autocomplete: 'off', required: true, maxlength: 8 }) : null;
      return ask(kind, [phone, pin], () => {
        const number = phone.input.value.replace(/[\s()-]/g, '');
        const secret = pin?.input.value.trim();
        phone.setError(PHONE.test(number) ? '' : W.phoneBad);
        pin?.setError(!/^\d{6,8}$/.test(secret) ? W.pinBad : weakPin(secret) ? W.pinWeak : '');
        if (!PHONE.test(number) || (pin && (!/^\d{6,8}$/.test(secret) || weakPin(secret)))) return null;
        return { phone: number, ...(pin && { pin: secret }) };
      }, W.sendCode);
    }
    return start(kind);
  }
  function ask(kind, fields, read, label) {
    const s = sheet({ title: `${W.connect}: ${NAMES[kind]}`, text: isSim(kind) ? W.simNote : W.about[kind], locked: true, content: [...fields, kind === 'sms' ? h('p', { class: 'note' }, W.smsWarn) : null, kind === 'phone' ? h('p', { class: 'note' }, W.phoneWarn) : null],
      actions: [{ label: A.cancel }, { label, kind: 'primary', keep: true, onClick: async () => {
        const input = read();
        if (!input) return;
        await start(kind, input);
        s.close();
      } }] });
  }
  /** What the owner does while a channel waits for its code. */
  function waiting(c) {
    const known = pairing.get(c.kind);
    const until = c.verify?.expires_at ? h('p', { class: 'txt' }, W.codeUntil(clock(c.verify.expires_at, tz))) : null;
    const text = known?.text ? h('p', { style: { margin: '0 0 10px' } }, known.text) : null;
    if (c.kind === 'sms' || c.kind === 'phone') {
      const code = field({ label: W.smsCode, hint: W.smsCodeHint, inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: 7 });
      return [text, code, until, h('div', { class: 'btns' }, button({ label: W.verify, kind: 'primary', onClick: async () => {
        const value = code.input.value.replace(/\s/g, '');
        code.setError(/^\d{6}$/.test(value) ? '' : W.smsCodeBad);
        if (!/^\d{6}$/.test(value)) return void code.input.focus();
        const { channel } = await api.channels.verify(c.kind, value);
        take(channel);
        return undefined;
      } }))];
    }
    if (known?.url) {
      let safe = null;
      try {
        const u = new URL(known.url);
        if (u.protocol === 'https:') safe = u.href;
      } catch {
        // not an address: nothing to open
      }
      if (!safe) return [text, h('p', { class: 'txt', role: 'alert' }, C.common.errors.bad_response)];
      const go = button({ label: W.slackAdd, icon: 'out', kind: 'primary', href: safe });
      go.setAttribute('target', '_blank');
      go.setAttribute('rel', 'noopener noreferrer');
      return [text, h('p', { class: 'txt' }, W.slackWait), h('div', { class: 'btns' }, go)];
    }
    if (!known?.code) return [text, h('p', { class: 'txt' }, W.codeLost)];
    const code = showCode(known.code);
    const link = isSim(c.kind) ? null : pairingLink(c.kind, c.address, known.code, c.external?.uri);
    const open = link ? button({ label: W.open(NAMES[c.kind]), icon: 'out', kind: 'primary', href: '#' }) : null;
    open?.setAttribute('href', link); // made above from checked parts; h() does not know the address of Viber
    open?.setAttribute('target', '_blank');
    open?.setAttribute('rel', 'noopener noreferrer');
    let picture = null;
    if (link) {
      try {
        picture = qrCode(link, { label: W.qr(NAMES[c.kind]) });
      } catch {
        // too long for a picture: the code is enough
      }
    }
    return [text, h('p', { class: 'sec', style: { margin: '0 0 4px' } }, W.code), h('p', { class: 'pcode', style: { font: '600 28px/1.2 var(--head)', letterSpacing: '.06em', margin: '0 0 8px', userSelect: 'all' } }, code), h('p', { class: 'txt', style: { margin: '0 0 10px' } }, W.codeText), until,
      picture ? h('div', { class: 'qr' }, picture, h('p', { class: 'txt', style: { margin: '6px 0 0' } }, W.qrHint)) : null,
      h('div', { class: 'btns' }, open, button({ label: `${W.copy} /start ${code}`, icon: 'copy', onClick: () => copy(`/start ${code}`) }))];
  }

  // ---- letters ----
  /** What the state means and what to do about it. */
  function explained(m) {
    if (m.direction !== 'out') return [];
    const X = W.explain;
    const news = m.auth?.delivery;
    const main = m.status === 'failed' && news ? X.returned((news.failed || []).join(', ') || (m.to_ids || []).join(', ')) : own(X, m.status);
    return [typeof main === 'string' ? main : '', news?.complained?.length ? X.complained(news.complained.join(', ')) : '', m.status === 'failed' && news?.reason ? X.reason(news.reason) : ''].filter(Boolean).map((text) => h('p', { class: 'txt' }, text));
  }
  function letterButtons(m, row) {
    const X = W.letter;
    const remove = button({ label: X.remove, icon: 'x', kind: 'quiet', onClick: async () => {
      if (!(await ctx.confirm({ title: X.removeTitle, text: X.removeText, ok: X.remove, danger: true }))) return;
      try {
        const { unsure } = await api.channels.removeMessage(m.id);
        ctx.toast(unsure ? X.unsure : X.removed);
      } catch (e) {
        if (e?.code !== 'not_found') {
          remove.querySelector('span').textContent = X.again; // nothing is lost: the letter is still here and at the provider
          throw e;
        }
      }
      row().remove();
      held = held.filter((x) => x.id !== m.id);
      drawHeld();
    } });
    const stranger = m.direction === 'in' && m.from_id && !identities.some((i) => i.kind === 'email' && i.external_id === m.from_id && i.role !== 'allowed');
    const block = stranger ? button({ label: X.block, kind: 'quiet', onClick: async () => {
      if (!(await ctx.confirm({ title: X.blockTitle(m.from_id), text: X.blockText, ok: X.block, danger: true }))) return;
      const { identity } = await api.channels.addIdentity('email', { external_id: m.from_id, role: 'blocked' });
      identities = [...identities.filter((i) => i.id !== identity.id), identity];
      block.remove();
      ctx.toast(X.blocked);
      draw();
    } }) : null;
    return h('div', { class: 'btns' }, block, remove);
  }
  const letterRow = (m, kind) => {
    const who = m.direction === 'out' ? W.to((m.to_ids || []).join(', ')) : W.from(m.from_id);
    const why = m.status === 'ignored' ? own(W.ignored, m.ignored_reason) : '';
    const row = h('details', { class: 'grp', style: { marginBottom: '8px' } }, h('summary', { class: 'row' }, icon(m.direction === 'out' ? 'send' : 'mail'),
      h('span', null, h('b', null, m.subject || (m.text || '').slice(0, 80) || W.noSubject), h('small', null, `${who} · ${relative(m.created_at, { tz })}`)),
      badge({ text: own(W.messageStatus, m.status) || m.status, kind: own(MESSAGE, m.status) || 'plain' })),
    h('div', { class: 'ab' }, why ? h('p', { class: 'txt' }, why) : null, kind === 'email' ? explained(m) : null, m.auth?.cc?.length ? h('p', { class: 'txt' }, W.copy2(m.auth.cc.join(', '))) : null, m.auth?.notice ? h('p', { class: 'txt' }, m.auth.notice) : null,
      h('div', { class: 'quote0' }, m.text), m.quoted ? [h('p', { class: 'sec' }, W.quoted), h('div', { class: 'quote0' }, m.quoted)] : null, kind === 'email' ? letterButtons(m, () => row) : null));
    return row;
  };
  async function showLetters(kind) {
    const list = h('div', null, spinner());
    let cursor = null;
    const more = async () => {
      const answer = await api.channels.messages(kind, { limit: 30, ...(cursor && { cursor }) });
      if (!cursor) list.replaceChildren();
      list.querySelector('.more')?.remove();
      cursor = answer.next_cursor || null;
      list.append(...answer.items.map((m) => letterRow(m, kind)), ...(cursor ? [button({ label: T.control.activity.more, class: 'more', onClick: more })] : []));
      if (!list.childNodes.length) list.append(h('p', { class: 'txt' }, W.noLetters));
    };
    const s = sheet({ title: `${kind === 'email' ? W.letters : W.recent}: ${NAMES[kind]}`, text: isSim(kind) ? W.simNote : undefined, wide: true, content: list, actions: [{ label: A.close }] });
    try {
      await more();
    } catch (e) {
      s.close();
      throw e;
    }
  }
  const decide = async (m, mine) => {
    try {
      await api.channels.confirmMessage(m.id, mine);
      ctx.toast(mine ? W.held.yesDone : W.held.noDone);
    } catch (e) {
      if (e?.code !== 'invalid_state') throw e;
      ctx.toast(e.user_message, 'error'); // answered on another device
    }
    held = held.filter((x) => x.id !== m.id);
    drawHeld();
  };
  function drawHeld() {
    letters.replaceChildren(...held.map((m) => h('article', { class: 'card need' },
      h('div', { class: 'kt' }, h('span', { class: 'ic' }, icon('mail')), h('span', null, h('b', null, W.held.title), h('small', null, `${W.from(m.from_id)} · ${dateTime(m.created_at, { tz })}`)), badge({ text: W.messageStatus.held, kind: 'need' })),
      h('p', { class: 'cc' }, W.held.text), h('p', { style: { fontWeight: '600', margin: '0' } }, m.subject || W.noSubject), h('div', { class: 'quote0', style: { maxHeight: '220px', overflowY: 'auto' } }, m.text),
      h('div', { class: 'btns' }, button({ label: W.held.yes, icon: 'ok', onClick: () => decide(m, true) }), button({ label: W.held.no, icon: 'x', onClick: () => decide(m, false) })))));
  }
  async function loadHeld() {
    if (channelOf('email').status === 'off') held = [];
    else held = (await api.channels.messages('email', { limit: 100 })).items.filter((m) => m.status === 'held' && m.direction !== 'out');
    if (current === here) drawHeld();
  }

  // ---- people ----
  function people(kind) {
    const rows = identities.filter((i) => i.kind === kind);
    const add = () => {
      const X = W.identity;
      const address = field({ label: X.address, required: true, maxlength: 320, autocapitalize: 'none', spellcheck: 'false' });
      const name = field({ label: X.name, maxlength: 120 });
      const role = select({ label: X.role, value: 'blocked', options: ['blocked', 'allowed'].map((value) => ({ value, label: W.roles[value] })) });
      const s = sheet({ title: `${X.add}: ${NAMES[kind]}`, text: W.identitiesText, locked: true, content: [address, name, role], actions: [{ label: A.cancel }, { label: X.add, kind: 'primary', keep: true, onClick: async () => {
        const value = address.input.value.trim();
        address.setError(value ? '' : X.empty);
        if (!value) return void address.input.focus();
        const { identity } = await api.channels.addIdentity(kind, { external_id: value, role: role.input.value, ...(name.input.value.trim() && { display_name: name.input.value.trim() }) });
        identities = [...identities.filter((i) => i.id !== identity.id), identity];
        s.close();
        ctx.toast(X.added);
        draw();
        return undefined;
      } }] });
    };
    const drop = async (i) => {
      const who = i.display_name || i.external_id;
      if (!(await ctx.confirm({ title: W.identity.removeTitle, text: i.role === 'blocked' ? W.identity.removeBlocked(who) : W.identity.removeAllowed(who), ok: A.remove, danger: true }))) return;
      await api.channels.removeIdentity(i.id);
      identities = identities.filter((x) => x.id !== i.id);
      draw();
    };
    return h('details', { class: 'grp', 'data-key': 'people' }, h('summary', { class: 'row s' }, icon('people'), h('span', null, `${W.identities} (${rows.length})`), icon('chev')),
      h('div', { class: 'ab' }, h('p', { class: 'txt' }, W.identitiesText),
        rows.map((i) => h('div', { class: 'row' }, h('span', null, h('b', null, i.display_name || i.external_id), i.display_name ? h('small', null, i.external_id) : null), badge({ text: own(W.roles, i.role) || i.role, kind: { owner: 'done', blocked: 'err' }[i.role] || 'plain' }),
          i.role === 'owner' ? null : button({ label: A.remove, kind: 'quiet', onClick: () => drop(i) }))),
        h('div', { class: 'btns' }, button({ label: W.identity.add, icon: 'plus', onClick: add }))));
  }
  function watched(c) {
    const box = h('div');
    const now = new Set(c.settings?.watched || []);
    const show = async () => {
      const { items } = await api.channels.available(c.kind);
      const all = [...items, ...[...now].filter((id) => !items.some((x) => x.id === id)).map((id) => ({ id, name: id }))];
      box.replaceChildren(...(all.length ? all.map((x) => h('label', { class: 'row s' }, h('input', { type: 'checkbox', checked: now.has(x.id), onChange: async (e) => {
        const on = e.target.checked;
        if (on) now.add(x.id); else now.delete(x.id);
        try {
          take((await api.channels.update(c.kind, { settings: { watched: [...now] } })).channel);
        } catch (err) {
          e.target.checked = !on;
          if (on) now.delete(x.id); else now.add(x.id);
          throw err;
        }
      } }), h('span', null, x.name || x.id))) : [h('p', { class: 'txt' }, W.watchedEmpty)]));
    };
    const byId = () => {
      const id = field({ label: W.watchedId, maxlength: 200, autocapitalize: 'none', spellcheck: 'false' });
      return [id, h('div', { class: 'btns' }, button({ label: W.watchedAdd, icon: 'plus', onClick: async () => {
        const value = id.input.value.trim();
        id.setError(value ? '' : W.identity.empty);
        if (value && !now.has(value)) await save(c.kind, { watched: [...now, value] });
      } }))];
    };
    return h('details', { class: 'grp', 'data-key': 'watched', onToggle: (e) => { if (e.target.open && !box.childNodes.length) show().catch(failed); } }, h('summary', { class: 'row s' }, icon('eye'), h('span', null, `${W.watched} (${now.size})`), icon('chev')), h('div', { class: 'ab' }, h('p', { class: 'txt' }, W.watchedHint), h('p', { class: 'txt' }, c.kind === 'teams' ? W.watchedTeams : W.watchedSlack), box, c.kind === 'teams' ? byId() : null));
  }
  // ---- how letters look to other people ----
  function mailSettings(c) {
    const X = W.email;
    const line = mail?.notice ? h('div', { class: 'quote0' }, mail.notice) : null;
    const name = field({ label: X.sender, hint: X.senderHint(state.get('agent')?.name || C.common.app), maxlength: 60, value: c.settings?.sender_name || '', autocomplete: 'off' });
    const keep = button({ label: X.senderSave, onClick: async () => {
      const value = name.input.value.trim();
      name.setError(SENDER.test(value) ? '' : X.senderBad);
      if (!SENDER.test(value)) return;
      await save('email', { sender_name: value || null });
      ctx.toast(X.saved);
    } });
    return [toggle({ label: X.copyOwner, hint: X.copyOwnerHint, checked: c.settings?.copy_owner !== false, onChange: (v) => save('email', { copy_owner: v }) }),
      mail?.ai_line_required ? h('p', { class: 'txt', style: { margin: '10px 0 4px' } }, X.aiLineEU) : mail ? toggle({ label: X.aiLine, hint: X.aiLineHint, checked: c.settings?.ai_line !== false, onChange: async (v) => { await save('email', { ai_line: v }); await load(); } }) : null, line,
      h('details', { class: 'grp', 'data-key': 'sender' }, h('summary', { class: 'row s' }, icon('mail'), h('span', null, X.sender), icon('chev')), h('div', { class: 'ab' }, name, h('div', { class: 'btns' }, keep)))];
  }

  // ---- this browser ----
  const pushParts = () => 'serviceWorker' in navigator && typeof window.PushManager === 'function' && typeof window.Notification === 'function';
  async function readPush() {
    let on = false;
    const supported = pushParts();
    if (supported) on = Boolean(await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription());
    push = { supported, on };
    draw();
  }
  async function pushOn() {
    if ((await window.Notification.requestPermission()) !== 'granted') return ctx.toast(W.push.denied, 'error');
    const registration = await navigator.serviceWorker.getRegistration();
    if (!registration) return ctx.toast(W.push.failed, 'error');
    const { publicKey } = await api.push.vapid();
    let made;
    try {
      made = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) });
    } catch {
      return ctx.toast(W.push.failed, 'error');
    }
    try {
      await api.push.subscribe({ ...made.toJSON(), label: deviceLabel() });
    } catch (e) {
      await made.unsubscribe().catch(() => {}); // the server does not know it: nothing would ever come
      throw e;
    }
    push = { supported: true, on: true };
    ctx.toast(W.push.done);
    return draw();
  }
  async function pushOff() {
    const made = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();
    if (made) {
      await api.push.unsubscribe(made.endpoint);
      await made.unsubscribe();
    }
    push = { supported: true, on: false };
    ctx.toast(W.push.offDone);
    draw();
  }
  function pushCard() {
    const on = push?.on;
    return card({ class: 'k-push', title: NAMES.push, subtitle: W.about.push, icon: ICONS.push, badge: badge({ text: on ? W.status.active : W.status.off, kind: on ? 'done' : 'plain' }),
      content: h('p', { class: 'txt', style: { margin: '0' } }, push && !push.supported ? W.push.unsupported : W.push.content),
      actions: !push?.supported ? [] : [on ? button({ label: W.push.off, onClick: pushOff }) : button({ label: W.push.on, icon: 'bell', kind: 'primary', onClick: pushOn })] });
  }

  // ---- the cards ----
  function view(kind) {
    if (kind === 'push') return pushCard();
    const c = channelOf(kind);
    const adapter = adapterOf(kind);
    const sim = isSim(kind);
    const blocked = adapter && [S.needs_key, S.off].includes(adapter.status);
    const active = c.status === 'active';
    const kept = kind === 'email' && c.status === 'off' && Boolean(c.address);
    const real = (active || kept) && c.address ? h('div', { class: 'quote0', style: { display: 'flex', alignItems: 'center', gap: '8px' } }, h('span', { style: { flex: '1' } }, c.address), kind === 'email' ? button({ label: W.copy, icon: 'copy', kind: 'quiet', onClick: () => copy(c.address) }) : null) : null;
    const facts = active ? [[W.lastIn, c.last_in_at], [W.lastOut, c.last_out_at]].filter(([, at]) => at) : [];
    const warn = active || c.status === 'pending' ? { sms: W.smsWarn, phone: W.phoneWarn, email: W.emailWarn }[kind] : null;
    return card({
      class: `k-${kind}`, title: NAMES[kind], subtitle: W.about[kind], icon: ICONS[kind],
      badge: h('span', { style: { display: 'flex', flexDirection: 'column', gap: '4px', alignItems: 'flex-end', flex: 'none' } }, sim ? badge({ text: T.control.simulated, kind: 'warn' }) : blocked ? badge({ text: adapter.status, kind: 'plain' }) : null, badge({ text: own(W.status, c.status) || c.status, kind: own(STATUS, c.status) })),
      content: [sim ? h('p', { class: 'note', style: { textAlign: 'left', margin: '6px 0' } }, W.simNote) : null, blocked && c.status === 'off' ? h('p', { class: 'txt', style: { margin: '0' } }, [W.needsKey, adapter.env?.length ? W.keyWhere(adapter.env.join(', ')) : ''].filter(Boolean).join(' ')) : null, real,
        facts.length ? h('dl', { class: 'kv', style: { marginBottom: '10px' } }, facts.map(([name, at]) => [h('dt', null, name), h('dd', null, relative(at, { tz }))])) : null,
        kept ? h('p', { class: 'txt', style: { margin: '0 0 10px' } }, W.kept) : null,
        kind === 'sms' && active && c.settings?.muted ? h('div', { class: 'note' }, h('p', null, W.muted), h('p', null, W.unmuteHint), button({ label: W.unmute, icon: 'chat', onClick: () => save(kind, { muted: false }) })) : null,
        c.status === 'pending' ? waiting(c) : null, warn ? h('p', { class: 'txt', style: { margin: '0 0 10px' } }, warn) : null,
        active && kind === 'email' ? toggle({ label: W.acceptOthers, hint: W.acceptOthersHint, checked: c.settings?.accept_from_others === true, onChange: (v) => save(kind, { accept_from_others: v }) }) : null,
        active && kind === 'email' ? mailSettings(c) : null,
        active && (kind === 'slack' || kind === 'teams') ? [toggle({ label: W.replyOthers, hint: W.replyOthersHint, checked: c.settings?.reply_to_others === true, onChange: (v) => save(kind, { reply_to_others: v }) }), watched(c)] : null,
        active ? people(kind) : null],
      actions: [
        c.status === 'off' || c.status === 'error' ? button({ label: kept ? W.onAgain : sim ? W.connectSim : W.connect, icon: 'plug', kind: 'primary', disabled: Boolean(blocked), onClick: () => askThenStart(kind) }) : null,
        active && kind === 'phone' && !sim ? button({ label: W.newPin, icon: 're', onClick: () => askThenStart(kind) }) : null,
        c.status === 'pending' ? button({ label: W.again, icon: 're', onClick: () => askThenStart(kind) }) : null,
        kept ? button({ label: W.forget, icon: 'x', kind: 'danger', onClick: async () => {
          if (!(await ctx.confirm({ title: W.forgetTitle(c.address), text: W.forgetText, ok: W.forget, danger: true }))) return;
          await api.channels.remove(kind, { forget: true });
          take({ kind, status: 'off', address: null });
          identities = identities.filter((i) => i.kind !== kind);
          ctx.toast(W.forgetDone);
          draw();
        } }) : null,
        active || kept ? button({ label: kind === 'email' ? W.letters : W.recent, icon: 'list', kind: 'quiet', onClick: () => showLetters(kind) }) : null,
        c.status !== 'off' ? button({ label: W.off, icon: 'x', kind: 'danger', onClick: async () => {
          if (!(await ctx.confirm({ title: W.offTitle(NAMES[kind]), text: kind === 'email' ? W.offEmail : W.offText, ok: W.off, danger: true }))) return;
          await api.channels.remove(kind);
          pairing.delete(kind);
          take({ kind, status: 'off', verify: null, ...(kind !== 'email' && { address: null }) });
          if (kind !== 'email') identities = identities.filter((i) => i.kind !== kind); // the address and the people of the mail stay
          if (kind === 'email') { held = []; drawHeld(); }
          ctx.toast(W.offDone);
          draw();
        } }) : null,
      ].filter(Boolean),
    });
  }
  const drawn = new Map(); // kind → {key, node}: a card with nothing new keeps what the owner is typing or has open
  function draw() {
    if (current !== here) return;
    const nodes = KINDS.map((kind) => {
      const key = JSON.stringify([channelOf(kind), adapterOf(kind), identities.filter((i) => i.kind === kind), pairing.get(kind), kind === 'push' && push, kind === 'email' && mail]);
      const old = drawn.get(kind);
      if (old?.key === key) return old.node;
      const node = view(kind);
      for (const box of old?.node.querySelectorAll('details[data-key]') || []) if (box.open) { const same = node.querySelector(`details[data-key=${box.getAttribute('data-key')}]`); if (same) same.open = true; }
      drawn.set(kind, { key, node });
      return node;
    });
    if (!body.querySelector('.gg')) body.replaceChildren(h('div', { class: 'gg' }));
    const grid = body.querySelector('.gg');
    nodes.forEach((node, n) => { if (grid.children[n] !== node) { if (grid.children[n]) grid.children[n].replaceWith(node); else grid.append(node); } });
    const real = channels.some((c) => c.status === 'active' && c.address && ['email', 'telegram', 'sms', 'phone'].includes(c.kind) && !isSim(c.kind));
    if (Boolean(tools.firstChild) !== real) tools.replaceChildren(...(real ? [button({ label: W.card, icon: 'down', onClick: saveCard })] : []));
    drawInbox();
  }

  // ---- the simulated inbox ----
  let sim = null; // {key, refresh}
  function drawInbox() {
    const kinds = KINDS.filter((k) => isSim(k) && channelOf(k).status !== 'off');
    const any = KINDS.some(isSim);
    const me = (kind) => identities.find((i) => i.kind === kind && i.role === 'owner')?.external_id || (kind === 'email' ? state.get('profile')?.email : kind === 'sms' || kind === 'phone' ? channelOf(kind).verify?.target : 'me-simulation') || '';
    const key = JSON.stringify([any, kinds.map((k) => [k, me(k), pairing.get(k)?.code])]);
    if (sim?.key === key) return;
    sim = { key };
    if (!any) return void inbox.replaceChildren();
    const X = W.sim;
    const head = [h('h2', { class: 'sec' }, X.title), h('p', { class: 'txt' }, X.text)];
    if (!kinds.length) return void inbox.replaceChildren(...head, h('p', { class: 'txt' }, X.none));
    const talk = h('div', { 'aria-live': 'polite' });
    const result = h('p', { class: 'note', role: 'status', hidden: true });
    const which = select({ label: X.channel, value: kinds.find((k) => pairing.get(k)?.code) || kinds[0], options: kinds.map((value) => ({ value, label: NAMES[value] })), onChange: () => { fill(); return refresh(); } });
    const from = field({ label: X.from, hint: X.fromHint, maxlength: 320, autocapitalize: 'none', spellcheck: 'false' });
    const subject = field({ label: X.subject, maxlength: 300 });
    const text = field({ label: X.message, multiline: true, rows: 3, maxlength: 10000 });
    function fill() {
      const kind = which.input.value;
      const code = pairing.get(kind)?.code;
      from.input.value = me(kind);
      subject.hidden = kind !== 'email';
      text.input.value = code ? `/start ${showCode(code)}` : '';
      result.hidden = true;
    }
    async function refresh() {
      const kind = which.input.value;
      const { items } = await api.channels.messages(kind, { limit: 20 });
      if (current !== here || which.input.value !== kind) return;
      talk.replaceChildren(...(items.length ? [h('p', { class: 'sec' }, X.talk), ...items.map((m) => letterRow(m, kind))] : []));
    }
    const send = button({ label: X.send, icon: 'send', kind: 'primary', onClick: async () => {
      const kind = which.input.value;
      from.setError(from.input.value.trim() ? '' : X.fromEmpty);
      text.setError(text.input.value.trim() ? '' : X.textEmpty);
      if (!from.input.value.trim()) return void from.input.focus();
      if (!text.input.value.trim()) return void text.input.focus();
      const { result: r } = await api.channels.simInbound(kind, { from: from.input.value.trim(), text: text.input.value.trim(), ...(kind === 'email' && subject.input.value.trim() ? { subject: subject.input.value.trim() } : {}) });
      if (current !== here) return undefined;
      text.input.value = '';
      result.textContent = [r?.reason === 'stored' ? '' : own(X.results, r?.action) || '', own(X.reasons, r?.reason) || ''].filter(Boolean).join(' ');
      result.hidden = !result.textContent;
      await refresh();
      await loadHeld();
      return undefined;
    } });
    fill();
    sim.refresh = refresh;
    inbox.replaceChildren(...head, h('div', { class: 'card' }, h('div', { class: 'kt' }, h('span', { class: 'ic' }, icon('chat')), h('span', null, h('b', null, X.title), h('small', null, W.simNote)), badge({ text: T.control.simulated, kind: 'warn' })),
      h('div', { class: 'cc' }, which, h('div', { class: 'f2' }, from, subject), text, result, h('div', { class: 'btns' }, send)), talk));
    refresh().catch(() => {});
    return undefined;
  }

  async function load() {
    const answer = await api.channels.list();
    if (current !== here) return;
    channels = answer.items;
    identities = answer.identities || [];
    statuses = answer.statuses || [];
    mail = answer.mail || null;
    for (const c of channels) if (c.status !== 'pending') pairing.delete(c.kind);
    draw();
    await loadHeld();
  }
  let timer = null;
  const soon = () => { clearTimeout(timer); timer = setTimeout(() => { sim?.refresh?.().catch(() => {}); loadHeld().catch(() => {}); }, 300); };
  here.off.push(() => clearTimeout(timer), bus.on('channel.updated', ({ channel }) => { take(channel); soon(); }), bus.on('notification.created', soon),
    bus.on('activity.appended', ({ entry }) => { if (['message_in', 'message_out'].includes(entry?.type)) soon(); }));
  let online = true;
  here.off.push(state.subscribe('connection', (s) => { if (s === 'online' && !online) load().catch(() => {}); online = s === 'online'; }));
  readPush().catch(() => { push = { supported: false, on: false }; draw(); });
  await load();
  if (current === here && KINDS.includes(params.id)) body.querySelector(`.k-${params.id}`)?.scrollIntoView?.({ block: 'start' });
  if (current !== here) return;
  const back = params.query || {}; // the way back from Slack
  if (KINDS.includes(back.connected)) {
    if (channelOf(back.connected)?.status === 'active') ctx.toast(T.control.apps.connected(NAMES[back.connected]));
  } else if (back.error) {
    ctx.toast(own(T.control.apps.errors, back.error) || own(C.common.errors, back.error) || T.control.apps.failed, 'error');
  }
}

export function unmount() {
  const old = current;
  current = null;
  old?.off.forEach((fn) => fn());
}
