// Connected apps: what Kapka may reach with the owner's own rights. A new connection starts with reading only; a simulation always says so.
import { T } from '../texts/control.js';
import { T as C } from '../texts/common.js';
import { badge, button, card, emptyState, field, h, select, sheet, spinner, toggle } from '../ui/components.js';
import { icon } from '../ui/icons.js';
import { crmState } from '../crm.js';
import { crmActions, CRM_WORDS } from '../ui/crm-door.js';
import { relative } from '../ui/time.js';
import { own } from '../ui/approval-card.js';

const W = T.control.apps;
const A = C.common.actions;
const STATUS = { connected: 'done', expired: 'warn', needs_auth: 'need', error: 'err', disabled: 'plain' };
const ICONS = { gmail: 'mail', sim_mail: 'mail', google_calendar: 'cal', sim_calendar: 'cal', google_drive: 'fold', sim_drive: 'fold', mcp: 'plug', google_docs: 'file', google_contacts: 'people', sim_contacts: 'people', outlook_mail: 'mail', outlook_calendar: 'cal', onedrive: 'fold', home_assistant: 'bolt', sim_home: 'bolt', onepassword: 'key' };
/** What the server writes in AdapterStatus.status → the key of its words here. */
const READY = 'ok';
const SIM_OP = { sim_mail: 'add_mail', sim_calendar: 'add_event', sim_drive: 'add_file', sim_contacts: 'add_contact', sim_home: 'add_device' };
const KEYED = ['home_assistant', 'onepassword'];
const ONLY_READ = ['google_contacts', 'onepassword', 'sim_contacts'];
/** Apps with a sign-in page, where a wider right has to be given there too. */
const signsIn = (c) => ['google', 'microsoft'].includes(c.kind);
const START = ['gmail', 'google_calendar', 'google_drive', 'outlook_mail', 'outlook_calendar'];
/** Official servers of known apps, with the addresses their makers publish (checked on 31 December 2026). Everything else goes by an address the owner writes. */
export const KNOWN_SERVERS = Object.freeze([
  { name: 'Notion', url: 'https://mcp.notion.com/mcp' },
  { name: 'Linear', url: 'https://mcp.linear.app/mcp' },
  { name: 'Todoist', url: 'https://ai.todoist.net/mcp' },
]);
let current = null;

const adapterKey = (status) => Object.keys(T.control.adapterStatus).find((k) => T.control.adapterStatus[k] === status?.status);
const isSim = (c) => c.kind === 'sim' || String(c.provider).startsWith('sim_');
/** Only a real https address may be opened for signing in. */
const loginUrl = (url) => {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(u.hostname) ? u.href : null;
  } catch {
    return null;
  }
};

export async function mount(el, params, ctx) {
  const here = { off: [] };
  current = here;
  const { api, bus, state } = ctx;
  const tz = state.get('profile')?.timezone;
  let items = [];
  let available = [];
  const body = h('div', null, spinner());
  el.append(h('div', null,
    h('div', { class: 'kt', style: { flexWrap: 'wrap', marginBottom: '10px' } }, h('span', { style: { flex: '1 1 auto' } }, h('h1', { class: 'ttl', style: { margin: '6px 0' } }, W.title)), button({ label: W.connect, icon: 'plus', kind: 'primary', onClick: () => choose() })),
    h('p', { class: 'txt' }, `${W.note} `, h('a', { href: '#/rules' }, W.noteLink), '.'), body));

  const nameOf = (c) => c.label || own(W.providers, c.provider) || c.provider;
  function take(connection) {
    if (!connection?.id) return;
    items = items.some((c) => c.id === connection.id) ? items.map((c) => (c.id === connection.id ? { ...c, ...connection } : c)) : [...items, connection];
    draw();
  }
  const change = async (c, patch) => {
    take((await api.connections.update(c.id, patch)).connection);
    ctx.toast(W.saved);
  };
  /** The sign-in opens from a link the owner presses: a window opened after waiting for the server would be blocked. */
  function login(url, name) {
    const safe = loginUrl(url);
    if (!safe) return ctx.toast(W.failed, 'error');
    const s = sheet({ title: name, text: W.waiting, content: h('p', { class: 'note' }, new URL(safe).host), actions: [{ label: A.close }] });
    const go = button({ label: W.openLogin, icon: 'out', kind: 'primary', href: safe, onClick: () => { setTimeout(() => s.close(), 0); } });
    go.setAttribute('target', '_blank');
    go.setAttribute('rel', 'noopener noreferrer');
    s.querySelector('.win0 > .btns').append(go);
    return s;
  }

  // ---- connecting ----
  function choose() {
    const list = h('div');
    const s = sheet({ title: W.add.title, text: W.add.text, wide: true, content: list, actions: [{ label: A.close }] });
    const row = ({ provider, title_bg: title, status }) => {
      const key = adapterKey(status);
      const sim = provider.startsWith('sim_');
      const blocked = !sim && (key === 'needs_key' || key === 'off');
      const env = (status?.env || []).join(', ');
      return h('button', { class: 'row', type: 'button', disabled: blocked, onClick: () => { s.close(); return provider === 'mcp' ? addMcp() : KEYED.includes(provider) ? addKey(provider) : add({ provider }); } }, h('span', { class: 'ic' }, icon(own(ICONS, provider) || 'plug')),
        h('span', null, h('b', null, title || own(W.providers, provider) || provider), sim ? h('small', null, W.add.simNote) : blocked ? h('small', null, [W.add.needsKey, env && W.add.keyWhere(env)].filter(Boolean).join(' ')) : own(W.add.about, provider) ? h('small', null, own(W.add.about, provider)) : null),
        sim ? badge({ text: T.control.simulated, kind: 'warn' }) : key && key !== READY ? badge({ text: T.control.adapterStatus[key], kind: 'plain' }) : null);
    };
    const isIn = { start: (p) => START.includes(p), sim: (p) => p.startsWith('sim_') };
    const group = (key, rows) => (rows.length ? [h('p', { class: 'sec' }, W.add.groups[key]), ...rows] : []);
    list.replaceChildren(
      ...group('start', available.filter((a) => isIn.start(a.provider)).map(row)),
      ...group('more', available.filter((a) => !isIn.start(a.provider) && !isIn.sim(a.provider) && a.provider !== 'mcp').map(row)),
      ...group('known', available.filter((a) => a.provider === 'mcp').flatMap((mcp) => [
        ...KNOWN_SERVERS.map(({ name, url }) => h('button', { class: 'row', type: 'button', onClick: () => { s.close(); return addMcp({ name, url }); } }, h('span', { class: 'ic' }, icon('plug')), h('span', null, h('b', null, name), h('small', null, W.add.knownNote(new URL(url).host))))),
        row(mcp),
      ])),
      ...group('sim', available.filter((a) => isIn.sim(a.provider)).map(row)),
    );
    return s;
  }
  /** Home Assistant and 1Password: an address and a key that the owner has made there. */
  function addKey(provider) {
    const X = W.add;
    const url = field({ label: X.keyUrl, hint: X.keyUrlHint, type: 'url', required: true, maxlength: 2000, placeholder: 'https://', autocapitalize: 'none', spellcheck: 'false' });
    const key = field({ label: X.key, hint: X.mcpBearerHint, type: 'password', required: true, maxlength: 8000, autocomplete: 'off' });
    const s = sheet({ title: own(W.providers, provider), text: own(X.keyText, provider), locked: true, content: [url, key], actions: [{ label: A.cancel }, { label: X.go, kind: 'primary', keep: true, onClick: async () => {
      const address = url.input.value.trim();
      const good = URL.canParse(address) && /^https?:$/.test(new URL(address).protocol);
      url.setError(good ? '' : X.mcpUrlBad);
      key.setError(key.input.value.trim() ? '' : X.keyEmpty);
      if (!good) return void url.input.focus();
      if (!key.input.value.trim()) return void key.input.focus();
      await add({ provider, url: address, bearer: key.input.value.trim() });
      key.input.value = '';
      s.close();
      return undefined;
    } }] });
  }
  async function add(input) {
    const { connection, auth_url: url } = await api.connections.create({ access: 'read', ...input });
    if (current !== here) return;
    take(connection);
    if (url) login(url, nameOf(connection));
    else ctx.toast(W.connected(nameOf(connection)));
  }
  function addMcp(known = null) {
    const X = W.add;
    const name = field({ label: X.mcpName, required: true, maxlength: 80 });
    const url = field({ label: X.mcpUrl, hint: X.mcpUrlHint, type: 'url', required: true, maxlength: 2000, placeholder: 'https://', autocapitalize: 'none', spellcheck: 'false' });
    const bearer = field({ label: X.mcpBearer, hint: X.mcpBearerHint, type: 'password', maxlength: 8000, autocomplete: 'off' });
    if (known) {
      name.input.value = known.name;
      url.input.value = known.url;
    }
    const s = sheet({ title: known?.name ?? own(W.providers, 'mcp'), text: X.mcpWarn, locked: true, content: [name, url, bearer], actions: [{ label: A.cancel }, { label: X.go, kind: 'primary', keep: true, onClick: async () => {
      let good = false;
      try {
        const u = new URL(url.input.value.trim());
        good = u.protocol === 'https:' && !u.hash && !u.username && !u.password;
      } catch {
        // not an address
      }
      name.setError(name.input.value.trim() ? '' : X.mcpNameEmpty);
      url.setError(good ? '' : X.mcpUrlBad);
      if (!name.input.value.trim()) return void name.input.focus();
      if (!good) return void url.input.focus();
      await add({ provider: 'mcp', label: name.input.value.trim(), url: url.input.value.trim(), ...(bearer.input.value.trim() ? { bearer: bearer.input.value.trim() } : {}) });
      bearer.input.value = '';
      s.close();
      return undefined;
    } }] });
  }

  // ---- one connection ----
  async function tools(c) {
    const { items: all } = await api.connections.tools(c.id);
    if (current !== here) return;
    let permissions = { ...c.tool_permissions };
    const row = (t) => {
      const warn = h('p', { class: 'note', style: { textAlign: 'left', margin: '6px 0' }, hidden: own(permissions, t.name) !== 'allow' }, W.allowWarn);
      const pick = select({ label: t.name, value: own(permissions, t.name) || 'default', options: Object.entries(W.permissions).map(([value, label]) => ({ value, label })), onChange: async (value) => {
        const before = permissions;
        const next = { ...permissions };
        if (value === 'default') delete next[t.name];
        else next[t.name] = value;
        permissions = next; // the server takes the whole map
        warn.hidden = value !== 'allow';
        try {
          take((await api.connections.update(c.id, { tool_permissions: next })).connection);
          ctx.toast(W.saved);
        } catch (e) {
          permissions = before;
          pick.input.value = own(before, t.name) || 'default';
          warn.hidden = own(before, t.name) !== 'allow';
          throw e;
        }
      } });
      return h('div', { class: 'res' }, h('div', { class: 'chips', style: { marginBottom: '8px' } }, badge({ text: t.read_only ? W.readOnly : W.writes, kind: t.read_only ? 'plain' : 'warn' }), t.changed ? badge({ text: W.changed, kind: 'need' }) : null),
        t.description ? h('p', { class: 'txt', style: { margin: '0 0 8px' } }, t.description) : null, pick, warn);
    };
    const changed = all.filter((t) => t.changed);
    const sorted = [...changed, ...all.filter((t) => !t.changed)];
    const accept = async () => {
      const { items: now } = await api.connections.acceptTools(c.id, all.map((t) => t.hash));
      take({ id: c.id, tools_cache: now });
      s.close();
      if (now.some((t) => t.changed)) return void tools(c); // changed again while the owner was reading
      ctx.toast(W.accepted);
      return undefined;
    };
    const s = sheet({ title: W.toolsTitle(nameOf(c)), text: W.toolsText, wide: true, content: [changed.length ? h('p', null, W.seen) : null, c.access === 'read' ? h('p', { class: 'txt' }, W.blockedByRead) : null, sorted.length ? sorted.map(row) : h('p', { class: 'txt' }, W.noTools)],
      actions: [{ label: A.close }, ...(changed.length ? [{ label: W.accept, kind: 'primary', keep: true, onClick: accept }] : [])] });
  }
  function sample(c) {
    const X = W.sim;
    const op = SIM_OP[c.provider];
    const need = (key, f) => [key, f, true];
    const rows = {
      add_mail: () => [['from', field({ label: X.mail.from, type: 'email', value: 'ivan@simulation.invalid', maxlength: 200 })], need('subject', field({ label: X.mail.subject, required: true, maxlength: 300 })), ['text', field({ label: X.mail.text, multiline: true, maxlength: 10000 })]],
      add_event: () => [need('title', field({ label: X.event.title, required: true, maxlength: 300 })), need('start', field({ label: X.event.start, type: 'datetime-local', required: true })), ['end', field({ label: X.event.end, type: 'datetime-local' })]],
      add_contact: () => [need('name', field({ label: X.contact.name, required: true, maxlength: 200 })), ['email', field({ label: X.contact.email, type: 'email', maxlength: 200 })], ['phone', field({ label: X.contact.phone, type: 'tel', maxlength: 60 })]],
      add_device: () => [need('name', field({ label: X.device.name, required: true, maxlength: 200 })), ['kind', select({ label: X.device.kind, value: 'light', options: Object.entries(X.device.kinds).map(([value, label]) => ({ value, label })) })]],
      add_file: () => [need('name', field({ label: X.file.name, required: true, maxlength: 200 })), need('text', field({ label: X.file.text, required: true, multiline: true, maxlength: 20000 }))],
    }[op]();
    const s = sheet({ title: X.title, text: X.text, locked: true, content: rows.map(([, f]) => f), actions: [{ label: A.cancel }, { label: X.add, kind: 'primary', keep: true, onClick: async () => {
      let bad = null;
      const item = {};
      for (const [key, f, required] of rows) {
        const value = f.input.value.trim();
        f.setError?.(required && !value ? X.required : '');
        if (required && !value) bad ??= f;
        else if (value) item[key] = f.input.type === 'datetime-local' ? new Date(value).toISOString() : value;
      }
      if (bad) return void bad.input.focus();
      await api.connections.sim(c.id, op, item);
      s.close();
      ctx.toast(X.added);
      return undefined;
    } }] });
  }
  function view(c) {
    const sim = isSim(c);
    const name = nameOf(c);
    const changed = (c.tools_cache || []).filter((t) => t.changed).length;
    const access = select({ label: W.access, value: c.access === 'read_write' ? 'read_write' : 'read', hint: own(W.accessHints, c.access) || W.accessHints.read, options: Object.entries(W.accesses).map(([value, label]) => ({ value, label })), onChange: async (value) => {
      const before = c.access === 'read_write' ? 'read_write' : 'read';
      if (value === 'read_write' && !(await ctx.confirm({ title: W.writeTitle, text: W.writeText(name), ok: W.writeOk }))) return void (access.input.value = before);
      try {
        await change(c, { access: value });
      } catch (e) {
        access.input.value = before;
        throw e;
      }
      if (value === 'read_write' && signsIn(c)) {
        ctx.toast(W.signinAgain);
        login((await api.connections.reconnect(c.id)).auth_url, name);
      }
      return undefined;
    } });
    const broken = ['expired', 'needs_auth', 'error'].includes(c.status);
    const facts = [[W.account, sim ? null : c.account], [W.address, c.url], [W.lastUsed, c.last_used_at ? relative(c.last_used_at, { tz }) : W.never], [W.problem, c.last_error ? own(C.common.errors, c.last_error) || c.last_error : null]].filter(([, v]) => v);
    return card({
      title: name, subtitle: [own(W.providers, c.provider) || c.provider].find((t) => t !== name), icon: own(ICONS, c.provider) || 'plug',
      badge: h('span', { style: { display: 'flex', flexDirection: 'column', gap: '4px', alignItems: 'flex-end', flex: 'none' } }, sim ? badge({ text: T.control.simulated, kind: 'warn' }) : null, badge({ text: own(W.status, c.enabled === false ? 'disabled' : c.status) || c.status, kind: c.enabled === false ? 'plain' : own(STATUS, c.status) })),
      content: [h('dl', { class: 'kv', style: { marginBottom: '12px' } }, facts.map(([k, v]) => [h('dt', null, k), h('dd', null, v)])),
        changed ? h('p', { class: 'note', style: { textAlign: 'left', margin: '6px 0' } }, `${W.changedTools(changed)}. ${W.changedNote}`) : null, broken && KEYED.includes(c.provider) ? h('p', { class: 'txt' }, W.keyAgain) : null, ONLY_READ.includes(c.provider) ? null : access,
        toggle({ label: W.enabled, hint: W.enabledHint, checked: c.enabled !== false, onChange: (enabled) => change(c, { enabled }) })],
      actions: [
        broken && !sim && !KEYED.includes(c.provider) ? button({ label: W.reconnect, icon: 're', kind: 'primary', onClick: async () => login((await api.connections.reconnect(c.id)).auth_url, name) }) : null,
        sim ? button({ label: W.sample, icon: 'plus', onClick: () => sample(c) }) : null,
        c.provider === 'onepassword' ? null : button({ label: W.tools, icon: 'list', kind: 'quiet', onClick: () => tools(c) }),
        button({ label: W.test, icon: 'ok', kind: 'quiet', onClick: async () => {
          const { ok, detail_bg: detail } = await api.connections.test(c.id);
          ctx.toast(detail || (ok ? W.testOk : W.testBad), ok ? 'ok' : 'error');
        } }),
        button({ label: W.remove, icon: 'bin', kind: 'danger', onClick: async () => {
          if (!(await ctx.confirm({ title: W.removeTitle(name), text: W.removeText, ok: W.remove, danger: true }))) return;
          await api.connections.remove(c.id);
          items = items.filter((x) => x.id !== c.id);
          ctx.toast(W.removed);
          draw();
        } }),
      ].filter(Boolean),
    });
  }
  /** CRM на агенцията: винаги първи, с входа на собственика. */
  function crmCard() {
    const s = crmState();
    const [kind, text, about] = CRM_WORDS[s];
    return card({ title: 'CRM Имоти Надежда', subtitle: 'Твоят вход, твоите права', icon: 'home', badge: badge({ text, kind }), content: [h('p', { class: 'txt' }, about)], actions: crmActions(s) });
  }
  function draw() {
    if (current !== here) return;
    body.replaceChildren(h('div', { class: 'gg', style: { marginBottom: '14px' } }, crmCard()), items.length ? h('div', { class: 'gg' }, items.map(view)) : emptyState({ icon: 'plug', title: W.empty, text: W.emptyText, actions: [button({ label: W.connect, icon: 'plus', onClick: () => choose() })] }));
  }
  async function load() {
    const answer = await api.connections.list();
    if (current !== here) return;
    items = answer.items;
    available = answer.available || [];
    draw();
  }
  here.off.push(bus.on('connection.updated', ({ connection }) => { if (connection) take(connection); }));
  here.off.push(state.subscribe('crm', draw));
  let online = true;
  here.off.push(state.subscribe('connection', (s) => { if (s === 'online' && !online) load().catch(() => {}); online = s === 'online'; }));
  await load();
  if (current !== here) return;
  const back = params.query || {};
  if (KEYED.includes(back.add) && !items.some((c) => c.provider === back.add)) addKey(back.add);
  if (back.connected) {
    const c = items.find((x) => x.id === back.connected);
    if (c?.status === 'connected') ctx.toast(W.connected(nameOf(c)));
  } else if (back.error) {
    ctx.toast(own(W.errors, back.error) || own(C.common.errors, back.error) || W.failed, 'error');
  }
}

export function unmount() {
  const old = current;
  current = null;
  old?.off.forEach((fn) => fn());
}
