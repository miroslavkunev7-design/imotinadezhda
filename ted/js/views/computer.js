// The computers: Kapka's own one in the cloud and the owner's devices. Screens 12 and 13 of UI.md.
import { T as C } from '../texts/common.js';
import { T } from '../texts/work.js';
import { badge, button, emptyState, field, h, list, progress, select, sheet, spinner, tabs, toggle } from '../ui/components.js';
import { icon } from '../ui/icons.js';
import { annotate } from '../ui/annotate.js';
import { screenViewer } from '../ui/screen-viewer.js';
import { signinCard } from '../ui/signin-card.js';
import { clock, dateTime, relative } from '../ui/time.js';
import { keptField } from '../shared.js';

const W = T.work.computer;
const A = C.common.actions;
const RUNNING = ['starting', 'ready', 'busy'];
const STATUS_KIND = { ready: 'done', busy: 'run', starting: 'run', pending_owner: 'need', error: 'err', revoked: 'err' };
const COMMAND_KIND = { sent: 'run', done: 'done', failed: 'err', expired: 'warn' };
const CAPS = ['files', 'commands', 'browser', 'screen', 'input'];
const own = (table, key) => (typeof key === 'string' && Object.hasOwn(table, key) ? table[key] : undefined);
const sizeText = (n) => (!Number.isFinite(n) ? '' : n < 1024 ? W.size.b(n) : n < 1048576 ? W.size.kb(Math.round(n / 1024)) : W.size.mb(Math.round(n / 104857.6) / 10));
const statusText = (c) => (c.kind === 'local' && own(W.status, c.status)) || own(C.common.computerStatus, c.status) || '';
const section = (title, ...content) => h('section', null, h('h2', { class: 'sec' }, title), content);

let current = null;

/** What the computer was asked to do: one line that a person can read. The owner's own actions have no text, only their kind. */
function commandWords(cmd) {
  const i = cmd.input || {};
  const what = [i.command && [i.command, ...(Array.isArray(i.args) ? i.args : [])].join(' '), i.path, i.from && i.to && `${i.from} → ${i.to}`, i.url, i.origin, i.app].find((x) => typeof x === 'string' && x);
  return (what || '').slice(0, 300);
}

function commandList(commands, tz) {
  return list({
    items: (commands || []).slice(0, 10), label: W.now, empty: h('p', { class: 'txt' }, W.nowNothing),
    render: (c) => h('div', { class: 'row s' }, h('span', null, h('b', null, own(W.command, c.action) || c.action, c.by === 'owner' ? ` · ${W.by.owner}` : ''),
      h('small', { style: { overflowWrap: 'anywhere', whiteSpace: 'normal' } }, commandWords(c)), h('small', { style: { overflowWrap: 'anywhere', whiteSpace: 'normal' } }, relative(c.created_at, { tz }), c.status === 'failed' && c.error ? ` · ${c.error}` : '')), badge({ text: own(W.commandStatus, c.status) || '', kind: own(COMMAND_KIND, c.status) })),
  });
}

/** Folders of the computer. Reading only: a file is given through Kapka, who asks when it has to. */
function fileBrowser({ api, computer, agentName, tz }) {
  let c = computer;
  let path = '';
  let turn = 0;
  const bar = h('div', { class: 'kt' });
  const box = h('div');
  const el = section(W.files, h('div', { class: 'card' }, bar, box, h('p', { class: 'txt', style: { marginBottom: '0' } }, W.filesHint(agentName))));
  const windows = () => c.os === 'windows';
  const join = (dir, name) => (!dir ? name : `${dir.replace(/[/\\]$/, '')}/${name}`);
  const parent = (dir) => {
    const cut = dir.replace(/[/\\]+$/, '').replace(/[/\\][^/\\]*$/, '');
    const roots = c.kind === 'local' ? c.allowed_roots || [] : [];
    const same = (a, b) => (windows() ? a.toLowerCase() === b.toLowerCase() : a === b);
    if (dir === '~' || cut === dir || roots.some((r) => same(r, dir))) return '';
    return cut || (dir.startsWith('/') && dir !== '/' && c.kind !== 'local' ? '/' : '');
  };
  async function go(next) {
    const mine = (turn += 1);
    box.replaceChildren(spinner());
    let answer;
    try {
      answer = await api.computers.files(c.id, next || undefined);
    } catch (e) {
      if (mine === turn) box.replaceChildren(h('p', { class: 'txt', role: 'alert' }, e?.user_message || C.common.errors.internal), button({ label: T.work.shared.retry, onClick: () => go(next) }), path ? button({ label: W.home, kind: 'quiet', onClick: () => go('') }) : '');
      return;
    }
    if (mine !== turn) return;
    path = answer.path || '';
    const inside = path && path !== '~';
    bar.replaceChildren(icon('fold'), h('span', { style: { overflowWrap: 'anywhere', whiteSpace: 'normal' } }, h('small', null, W.filesPath), h('b', null, path === '~' || !path ? W.home : path)), inside ? button({ label: W.up, onClick: () => go(parent(path)) }) : '');
    const items = [...(answer.items || [])].sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name, 'bg') : a.kind === 'dir' ? -1 : 1));
    box.replaceChildren(list({
      items, empty: h('p', { class: 'txt' }, c.kind === 'local' && !path ? W.filesNoRoots : W.filesEmpty),
      render: (f) => {
        const words = h('span', null, h('b', { style: { overflowWrap: 'anywhere', whiteSpace: 'normal' } }, f.name), h('small', { style: { overflowWrap: 'anywhere', whiteSpace: 'normal' } }, f.kind === 'dir' ? '' : [sizeText(f.size), f.modified && dateTime(f.modified, { tz })].filter(Boolean).join(' · ')));
        return f.kind === 'dir' ? h('button', { class: 'row s', type: 'button', onClick: () => go(join(path, f.name)) }, icon('fold'), words, icon('go')) : h('div', { class: 'row s' }, icon('file'), words);
      },
    }));
  }
  let ready = null;
  return {
    el,
    update(next) {
      const roots = JSON.stringify(next.allowed_roots);
      const changed = c.allowed_roots && JSON.stringify(c.allowed_roots) !== roots;
      c = next;
      const can = ['ready', 'busy'].includes(c.status) && (c.kind !== 'local' || (c.capabilities || []).includes('files'));
      if (can === ready && !(changed && !path)) return;
      ready = can;
      if (can) void go('');
      else {
        turn += 1;
        bar.replaceChildren();
        box.replaceChildren(h('p', { class: 'txt' }, c.kind === 'local' ? T.work.viewer.offline : W.filesOff));
      }
    },
  };
}

/** The list of allowed folders or programs with a way to add and remove. The typed name stays until it is accepted. `mark(item)`: what stands under a name. */
function allowEditor({ title, hint, none, label, placeholder, draftKey, save, mark }) {
  let items = [];
  const rows = h('div');
  const add = keptField(draftKey, { label, placeholder, maxlength: 1000, autocomplete: 'off' });
  const submit = async () => {
    const value = add.input.value.trim();
    if (!value) return add.setError(C.common.form.required);
    try {
      await save([...items, value]);
      add.setError('');
      add.sent();
    } catch (e) {
      add.setError(e?.user_message || C.common.errors.internal);
    }
    return undefined;
  };
  add.input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); void submit(); } });
  const el = h('div', { class: 'card' }, h('b', null, title), h('p', { class: 'txt', style: { margin: '2px 0 8px' } }, hint), rows, add, button({ label: A.add, icon: 'plus', onClick: submit }));
  el.set = (next) => {
    items = next || [];
    el.paint();
  };
  el.paint = () => {
    rows.replaceChildren(list({
      items, empty: h('p', { class: 'txt' }, none),
      render: (item) => h('div', { class: 'row s' }, h('span', { style: { overflowWrap: 'anywhere', whiteSpace: 'normal' } }, item, mark?.(item)), button({ label: A.remove, kind: 'quiet', onClick: () => save(items.filter((x) => x !== item)) })),
    }));
  };
  return el;
}

/** Name and system → code and command → "is this your computer?". */
function pairingSheet({ ctx, agentName, tz, here }) {
  const { api, bus } = ctx;
  const body = h('div');
  let computer = null;
  let timer = null;
  const win = sheet({ title: W.pairTitle, content: body, locked: true, onClose: () => { off(); clearTimeout(timer); } });
  const off = bus.on('computer.updated', ({ computer: c }) => {
    if (!computer || c?.id !== computer.id) return;
    computer = { ...computer, ...c };
    if (c.status === 'pending_owner') ask();
    else if (c.access_granted_at && c.status !== 'revoked') win.close();
  });
  here.windows.push(win);
  form();

  function form() {
    const guess = /Mac/i.test(navigator.userAgent || '') ? 'macos' : /Linux|X11/i.test(navigator.userAgent || '') && !/Android/i.test(navigator.userAgent || '') ? 'linux' : 'windows';
    const name = field({ label: W.pairName, value: W.pairNameValue, maxlength: 100 });
    const os = select({ label: W.pairOs, value: guess, options: Object.entries(W.os).map(([value, label]) => ({ value, label })) });
    const caps = CAPS.map((id) => ({ id, el: toggle({ label: W.caps[id], hint: W.capsHint[id], checked: ['files', 'commands', 'browser'].includes(id) }) }));
    const wrong = h('p', { class: 'txt', role: 'alert' });
    body.replaceChildren(name, os, h('p', { class: 'sec' }, W.pairCaps(agentName)), ...caps.map((c) => c.el), wrong, h('div', { class: 'btns' }, button({ label: W.pairGet, kind: 'primary', onClick: async () => {
      const capabilities = caps.filter((c) => c.el.checked).map((c) => c.id);
      wrong.textContent = capabilities.length ? '' : W.pairNeedCap;
      if (!capabilities.length) return;
      const answer = await api.computers.registerLocal({ name: name.input.value.trim() || W.pairNameValue, os: os.input.value, capabilities });
      computer = answer.computer;
      showCode(answer.pairing_code);
    } })));
  }
  function showCode(raw) {
    const letters = String(raw).replace(/-/g, '');
    const code = `${letters.slice(0, 5)}-${letters.slice(5)}`;
    const server = globalThis.KAPKA_CONFIG?.apiBase || location.origin;
    // it is pasted into a console: only letters, digits, spaces, dots and dashes
    const plainName = String(computer?.name ?? '').replace(/[^\p{L}\p{N} ._-]/gu, '').trim();
    const command = `node local-agent/kapka-local.mjs --server ${server} --pair ${code}${plainName ? ` --name "${plainName}"` : ''}`;
    const until = new Date(Date.now() + 10 * 60_000).toISOString();
    const state = h('p', { class: 'txt', role: 'status' }, spinner({ label: W.pairWaiting }));
    body.replaceChildren(h('p', { class: 'sec' }, W.pairCode), h('p', { style: { fontSize: '30px', fontWeight: '700', letterSpacing: '.06em', margin: '0 0 10px' } }, code),
      h('p', { class: 'txt' }, W.pairSteps), h('div', { class: 'quote0', style: { fontFamily: 'ui-monospace, Consolas, monospace', fontSize: '14px' } }, command),
      h('div', { class: 'btns' }, button({ label: W.pairCopy, icon: 'copy', kind: 'primary', onClick: async () => { await navigator.clipboard.writeText(command); ctx.toast(A.copied); } })),
      h('p', { class: 'txt' }, W.pairValid(clock(until, tz))), state);
    timer = setTimeout(() => { state.replaceChildren(W.pairOld, ' ', button({ label: W.pairNew, onClick: form })); }, 10 * 60_000);
    timer?.unref?.();
  }
  function ask() {
    clearTimeout(timer);
    body.replaceChildren(confirmBox({ ctx, computer, onDone: () => win.close() }));
  }
}

function confirmBox({ ctx, computer, onDone }) {
  const device = computer.name || '';
  return h('div', { class: 'card need' }, h('h3', { style: { margin: '0 0 6px' } }, W.isYours), h('p', { class: 'txt' }, W.isYoursText(device, own(W.os, computer.os) || computer.os || '')),
    h('div', { class: 'btns' },
      button({ label: W.yes, kind: 'primary', icon: 'ok', onClick: async () => { const { computer: c } = await ctx.api.computers.confirm(computer.id); ctx.toast(W.confirmed); onDone?.(c); } }),
      button({ label: W.no, kind: 'danger', onClick: async () => { const answer = await ctx.api.computers.revoke(computer.id); ctx.toast(W.refused); onDone?.(answer?.computer ?? { ...computer, status: 'revoked' }); } })));
}

export async function mount(el, params, ctx) {
  const here = { off: [], windows: [], destroy: [] };
  current = here;
  const { api, bus, state } = ctx;
  const tz = state.get('profile')?.timezone;
  const agentName = state.get('agent')?.name || C.common.app;
  const id = params.id || 'cloud';
  const group = id === 'cloud' ? 'cloud' : 'local';
  const body = h('div', null, spinner());
  const alive = () => current === here;
  el.append(h('div', null, h('h1', { class: 'ttl' }, W.title), tabs({ label: W.title, active: group, items: Object.entries(W.tabs).map(([key, label]) => ({ id: key, label })), onChange: (key) => ctx.navigate(`#/computer/${key}`) }), body));
  let again = null;
  let wasLost = false;
  here.off.push(state.subscribe('connection', (now) => { if (now !== 'online') wasLost = true; else if (wasLost) { wasLost = false; void again?.(); } }));
  here.off.push(bus.on('reset', () => void again?.()));

  if (id === 'cloud') await cloudScreen();
  else if (id === 'local') await localList();
  else await deviceScreen();

  /** Sign-in requests of one computer; they come, change and go while the screen is open. */
  function signins(computerId) {
    const cards = new Map();
    const box = h('div');
    const take = (r) => {
      if (r.computer_id !== computerId) return;
      const open = ['pending', 'filling'].includes(r.status);
      if (cards.has(r.id)) cards.get(r.id).update(r);
      else if (open) cards.set(r.id, signinCard({ request: r, api, agentName, tz, computerHref: `#/computer/${id}` }));
      draw();
    };
    const draw = () => box.replaceChildren(...(cards.size ? [h('h2', { class: 'sec' }, W.signins), ...cards.values()] : []));
    here.off.push(bus.on('signin.requested', (e) => take(e.request)), bus.on('signin.updated', (e) => take(e.request)));
    const load = async () => { for (const r of (await api.signin.list({ status: 'pending' })).items) take(r); };
    void load().catch(() => {});
    return { el: box, load };
  }

  /** Browser data of one site or of all. */
  function clearBox(c) {
    const sites = select({ label: W.clearSite, value: '', options: [{ value: '', label: W.clearAll }] });
    void api.siteLogins.list().then(({ items }) => {
      for (const origin of new Set(items.filter((s) => s.computer_id === c.id).map((s) => s.origin))) sites.input.append(h('option', { value: origin }, origin));
    }, () => {});
    return h('div', { class: 'card' }, h('b', null, W.clear), h('p', { class: 'txt' }, W.clearText), sites, button({ label: W.clearDo, icon: 'bin', kind: 'danger', onClick: async () => {
      const site = sites.input.value;
      if (!(await ctx.confirm({ title: W.clearTitle, text: W.clearAsk(site || W.clearAll), ok: W.clearDo, danger: true }))) return;
      await api.computers.clearBrowser(c.id, site || undefined);
      ctx.toast(W.cleared);
    } }));
  }

  // ---- the computer in the cloud ----
  async function cloudScreen() {
    const { items } = await api.computers.list();
    const first = items.find((c) => c.kind === 'cloud');
    if (!alive()) return;
    if (!first) {
      body.replaceChildren(emptyState({ icon: 'pc', title: W.tabs.cloud, text: W.cloudText(agentName), actions: [button({ label: W.start, icon: 'play', kind: 'primary', onClick: async () => { await api.computers.startCloud(); if (alive()) await cloudScreen(); } })] }));
      return;
    }
    const data = await api.computers.get(first.id);
    if (!alive()) return;
    let c = data.computer;
    const head = h('div');
    const nowBox = h('div', null, commandList(data.recent_commands, tz));
    const snap = h('p', { class: 'txt' });
    const usage = h('div');
    const viewer = screenViewer({ api, bus, computer: c, viewer: data.viewer, lastScreen: data.last_screen, agentName, tz, onComputer: (next) => { c = next; draw(); }, onAnnotate: (file) => annotate({ ctx, file }) });
    here.destroy.push(viewer.destroy);
    const files = fileBrowser({ api, computer: c, agentName, tz });
    const wants = signins(c.id);
    const switches = h('div', { class: 'grp' });
    function draw() {
      const on = RUNNING.includes(c.status);
      head.replaceChildren(h('div', { class: 'kt', style: { flexWrap: 'wrap', marginBottom: '6px' } }, badge({ text: statusText(c), kind: own(STATUS_KIND, c.status) }), h('span'),
        on ? button({ label: W.stop, icon: 'stop', disabled: c.status === 'starting', onClick: async () => {
          if (!(await ctx.confirm({ title: W.stopTitle, text: W.stopText, ok: W.stop }))) return;
          take((await api.computers.stopCloud()).computer);
        } }) : button({ label: W.start, icon: 'play', kind: 'primary', onClick: async () => { take((await api.computers.startCloud()).computer); void refresh(); } })),
      c.provider === 'sim' ? h('p', { class: 'txt' }, W.simulated) : '');
      snap.replaceChildren(...[c.snapshot_at && W.snapshot(relative(c.snapshot_at, { tz })), c.snapshot_at && c.snapshot_expires_at && h('br'), c.snapshot_at && c.snapshot_expires_at && W.snapshotUntil(dateTime(c.snapshot_expires_at, { tz }))].filter(Boolean));
      snap.hidden = !c.snapshot_at;
    }
    function take(next, live) {
      if (!next || !alive()) return;
      c = { ...c, ...next };
      viewer.update(c, live);
      files.update(c);
      draw();
    }
    const refresh = async () => {
      const fresh = await api.computers.get(c.id);
      if (!alive()) return;
      take(fresh.computer, fresh.viewer);
      nowBox.replaceChildren(commandList(fresh.recent_commands, tz));
    };
    const loadUsage = async () => {
      const { today, limits } = await api.usage.get(1);
      const max = limits?.cloud_minutes_per_day;
      const used = Math.round((today?.cloud_seconds || 0) / 60);
      if (alive()) usage.replaceChildren(max ? progress({ value: used, max, label: W.usage, text: W.usageText(used, max), kind: used >= max ? 'err' : used > max * 0.8 ? 'warn' : undefined }) : '');
    };
    const loadSettings = async () => {
      const answer = await api.settings.get();
      const cloud = (answer.settings ?? answer).cloud || {};
      if (!alive()) return;
      switches.replaceChildren(...['browser', 'network', 'computer_use'].map((key) => toggle({ label: W[key], hint: W[`${key}Hint`], checked: cloud[key] !== false, onChange: async (on) => { await api.settings.update({ cloud: { [key]: on } }); ctx.toast(W.saved); } })));
    };
    let soon = null;
    const later = () => { clearTimeout(soon); soon = setTimeout(() => { void refresh().catch(() => {}); }, 700); };
    here.destroy.push(() => clearTimeout(soon));
    here.off.push(bus.on('computer.updated', (e) => {
      if (e.computer?.id !== c.id) return;
      const woke = c.status !== e.computer.status;
      take(e.computer);
      if (woke) { later(); void loadUsage().catch(() => {}); }
    }), bus.on('computer.screen', (e) => { if (e.computer_id === c.id) later(); }), bus.on('computer.control', (e) => { if (e.computer_id === c.id) { c = { ...c, control: e.control }; } }));
    again = async () => { await Promise.allSettled([refresh(), wants.load(), loadUsage()]); };
    draw();
    files.update(c);
    body.replaceChildren(h('p', { class: 'txt' }, W.cloudText(agentName)), head, wants.el, h('div', { class: 'cols' },
      h('div', null, viewer.el, section(W.now, nowBox)),
      h('div', null, usage, files.el, section(W.settings, switches, h('p', { class: 'txt' }, W.settingsHint)), clearBox(c), snap)));
    void loadUsage().catch(() => {});
    void loadSettings().catch((e) => { if (alive()) switches.replaceChildren(h('p', { class: 'txt', role: 'alert', style: { padding: '0 14px' } }, e?.user_message || C.common.errors.internal)); });
  }

  // ---- the owner's devices ----
  async function localList() {
    let devices = [];
    let chosen = state.get('agent')?.selected_computer_id || '';
    const box = h('div');
    const load = async () => {
      devices = (await api.computers.list()).items.filter((c) => c.kind === 'local');
      if (alive()) draw();
    };
    const put = (c) => {
      const at = devices.findIndex((d) => d.id === c.id);
      if (at < 0) devices.push(c);
      else devices[at] = { ...devices[at], ...c };
      draw();
    };
    function draw() {
      const granted = devices.filter((c) => c.access_granted_at && c.status !== 'revoked');
      box.replaceChildren(...[
        ...devices.filter((c) => c.status === 'pending_owner').map((c) => confirmBox({ ctx, computer: c, onDone: put })),
        devices.length ? section(W.devices, h('div', { class: 'grp' }, devices.map((c) => h('a', { class: 'row', href: `#/computer/${encodeURIComponent(c.id)}` }, h('span', { class: 'ic' }, icon('lap')),
          h('span', null, h('b', null, c.name), h('small', null, [own(W.os, c.os), c.status === 'offline' && W.offlineNote, c.last_seen_at && W.seen(relative(c.last_seen_at, { tz }))].filter(Boolean).join(' · '))),
          badge({ text: statusText(c), kind: own(STATUS_KIND, c.status) })))))
          : emptyState({ icon: 'lap', title: W.noDevices, text: W.noDevicesText, actions: [button({ label: W.connect, icon: 'plus', kind: 'primary', onClick: () => pairingSheet({ ctx, agentName, tz, here }) })] }),
        granted.length ? h('div', { class: 'card' }, pickField(granted), h('p', { class: 'txt' }, T.work.selectedOnlyNew)) : null,
        devices.length ? h('div', { class: 'btns' }, button({ label: W.connect, icon: 'plus', kind: 'primary', onClick: () => pairingSheet({ ctx, agentName, tz, here }) })) : null,
        smallBox(),
      ].filter(Boolean));
    }
    function pickField(granted) {
      const pick = select({
        label: W.selected, value: granted.some((c) => c.id === chosen) ? chosen : '', options: [{ value: '', label: W.selectedNone }, ...granted.map((c) => ({ value: c.id, label: c.name }))],
        onChange: async (value) => {
          const before = chosen;
          try {
            const answer = await api.agent.update({ selected_computer_id: value || null });
            chosen = value;
            state.set('agent', { ...state.get('agent'), ...answer?.agent, selected_computer_id: value || null });
            ctx.toast(W.saved);
          } catch (e) {
            pick.input.value = before;
            pick.setError(e?.user_message || C.common.errors.internal);
          }
        },
      });
      return pick;
    }
    here.off.push(bus.on('computer.updated', (e) => { if (e.computer?.kind === 'local') put(e.computer); }));
    again = load;
    await load();
    if (alive()) body.replaceChildren(h('p', { class: 'txt' }, W.localText(agentName)), box);
  }

  // ---- one device ----
  function smallBox() {
    const S = T.work.small;
    return h('div', { class: 'card' }, h('b', null, S.title), h('p', { class: 'txt' }, S.text), button({ label: S.button, icon: 'chat', onClick: () => {
      ctx.toast(S.blocked, 'error');
    } }));
  }

  async function deviceScreen() {
    let data;
    try {
      data = await api.computers.get(id);
    } catch (e) {
      if (e?.status !== 404) throw e;
      if (alive()) body.replaceChildren(emptyState({ icon: 'lap', title: W.gone, text: W.goneText, actions: [button({ label: W.toList, href: '#/computer/local' })] }));
      return;
    }
    if (!alive()) return;
    if (data.computer.kind === 'cloud') {
      ctx.navigate('#/computer/cloud');
      return;
    }
    let c = data.computer;
    const head = h('div');
    const nowBox = h('div', null, commandList(data.recent_commands, tz));
    const viewer = screenViewer({ api, bus, computer: c, viewer: data.viewer, lastScreen: data.last_screen, agentName, tz, onComputer: (next) => { c = next; }, onAnnotate: (file) => annotate({ ctx, file }) });
    here.destroy.push(viewer.destroy);
    const files = fileBrowser({ api, computer: c, agentName, tz });
    const wants = signins(c.id);
    const save = async (patch) => { const { computer } = await api.computers.update(c.id, patch); take(computer); ctx.toast(W.saved); };
    // The device has the last word: a folder is open only after a "yes" on it. The server is not told, so the folder itself is asked.
    const seen = new Map(); // folder → checking | confirmed | waiting | missing | offline | unknown
    let probed = '';
    async function probe(force = false) {
      const list_ = c.allowed_roots || [];
      const online = ['ready', 'busy'].includes(c.status);
      const key = JSON.stringify([list_, online]);
      if (!force && key === probed) return;
      probed = key;
      for (const name of [...seen.keys()]) if (!list_.includes(name)) seen.delete(name);
      for (const name of list_) if (!online) seen.set(name, 'offline'); else if (force || seen.get(name) !== 'confirmed') seen.set(name, 'checking');
      roots.paint();
      await Promise.all(list_.filter((name) => seen.get(name) === 'checking').map(async (name) => {
        let found = 'confirmed';
        try {
          await api.computers.files(c.id, name);
        } catch (e) {
          if (e?.status === 401) throw e;
          found = own({ denied_by_rule: 'waiting', not_found: 'missing', adapter_unavailable: 'offline' }, e?.code) || 'unknown';
        }
        if (seen.has(name)) seen.set(name, found);
      }));
      if (alive()) roots.paint();
    }
    const rootMark = (name) => {
      const now = seen.get(name);
      if (!now) return null;
      return h('small', { role: 'status', style: { display: 'block', whiteSpace: 'normal', ...(now === 'waiting' && { color: 'var(--el)' }) } }, W.rootState[now]);
    };
    const check = button({ label: W.rootCheck, icon: 're', kind: 'quiet', onClick: () => probe(true) });
    const waits = h('p', { class: 'txt', style: { margin: '6px 0 0' } }, W.rootWaitingHint);
    const roots = allowEditor({ mark: rootMark, title: W.roots, hint: W.rootsHint, none: W.rootsNone, label: W.root, placeholder: own(W.rootExample, c.os), draftKey: `root:${c.id}`, save: (allowed_roots) => save({ allowed_roots }) });
    const paintRoots = roots.paint;
    roots.paint = () => {
      paintRoots();
      check.hidden = !(c.allowed_roots || []).length || !['ready', 'busy'].includes(c.status);
      waits.hidden = ![...seen.values()].includes('waiting');
    };
    roots.append(waits, check);
    const appMark = (name) => {
      const said = c.current?.confirmed_apps;
      const now = !['ready', 'busy'].includes(c.status) ? 'offline' : !Array.isArray(said) ? 'unknown' : said.includes(name) ? 'confirmed' : 'waiting';
      return h('small', { role: 'status', style: { display: 'block', whiteSpace: 'normal', ...(now === 'waiting' && { color: 'var(--el)' }) } }, W.appState[now]);
    };
    const apps = allowEditor({ mark: appMark, title: W.apps, hint: W.appsHint, none: W.appsNone, label: W.app, draftKey: `app:${c.id}`, save: (allowed_apps) => save({ allowed_apps }) });
    const awake = toggle({ label: W.prevent_sleep, hint: W.prevent_sleepHint, checked: c.settings?.prevent_sleep === true, onChange: (on) => save({ settings: { prevent_sleep: on } }) });
    const work = h('div', { class: 'cols' });
    const left = h('div', null, viewer.el, section(W.recent, nowBox));
    const right = h('div', null, roots, apps, h('div', { class: 'grp' }, awake), files.el, clearBox(c));
    work.append(left, right);
    function draw() {
      const has = (cap) => (c.capabilities || []).includes(cap);
      head.replaceChildren(...[
        h('div', { class: 'kt', style: { flexWrap: 'wrap', marginBottom: '8px' } }, h('span', { class: 'ic' }, icon('lap')), h('span', null, h('b', { style: { fontSize: '20px' } }, c.name), h('small', null, [own(W.os, c.os), c.last_seen_at && W.seen(relative(c.last_seen_at, { tz }))].filter(Boolean).join(' · '))), badge({ text: statusText(c), kind: own(STATUS_KIND, c.status) })),
        c.status === 'offline' ? h('p', { class: 'txt' }, W.offlineNote) : null,
        h('p', { class: 'txt', style: { margin: '0 0 8px' } }, c.status === 'revoked' && c.access_revoked_at ? W.revokedAt(dateTime(c.access_revoked_at, { tz })) : c.access_granted_at ? W.granted(dateTime(c.access_granted_at, { tz })) : ''),
        c.status === 'pending_owner' ? confirmBox({ ctx, computer: c, onDone: take }) : null,
        ['revoked', 'pending_owner'].includes(c.status) ? null : h('div', { class: 'btns', style: { marginBottom: '14px' } }, button({ label: W.rename, icon: 'pen', onClick: rename }),
          button({ label: W.revoke, kind: 'danger', onClick: async () => {
            if (!(await ctx.confirm({ title: W.revokeTitle, text: W.revokeText(c.name), ok: W.revoke, danger: true }))) return;
            const answer = await api.computers.revoke(c.id);
            take(answer?.computer ?? { status: 'revoked' });
            ctx.toast(W.revoked);
          } })),
      ].filter(Boolean));
      work.hidden = !c.access_granted_at || c.status === 'revoked';
      apps.hidden = !has('input');
      right.lastChild.hidden = !has('browser');
      roots.hidden = !has('files') && !has('commands');
    }
    function rename() {
      const name = field({ label: W.pairName, value: c.name, maxlength: 100 });
      here.windows.push(sheet({ title: W.rename, content: name, actions: [{ label: A.cancel }, { label: A.save, kind: 'primary', onClick: () => save({ name: name.input.value.trim() || c.name }) }] }));
    }
    function take(next, live) {
      if (!next || !alive()) return;
      c = { ...c, ...next };
      viewer.update(c, live);
      files.update(c);
      roots.set(c.allowed_roots);
      apps.set(c.allowed_apps);
      awake.set(c.settings?.prevent_sleep === true);
      draw();
      if (!work.hidden && !roots.hidden) void probe().catch(() => {});
    }
    const refresh = async () => {
      const fresh = await api.computers.get(c.id);
      if (!alive()) return;
      take(fresh.computer, fresh.viewer);
      nowBox.replaceChildren(commandList(fresh.recent_commands, tz));
    };
    let soon = null;
    const later = () => { clearTimeout(soon); soon = setTimeout(() => { void refresh().catch(() => {}); }, 700); };
    here.destroy.push(() => clearTimeout(soon));
    here.off.push(bus.on('computer.updated', (e) => { if (e.computer?.id === c.id) take(e.computer); }), bus.on('computer.screen', (e) => { if (e.computer_id === c.id) later(); }),
      bus.on('computer.control', (e) => { if (e.computer_id === c.id) c = { ...c, control: e.control }; }));
    again = async () => { await Promise.allSettled([refresh(), wants.load()]); };
    take(c);
    body.replaceChildren(h('p', null, h('a', { class: 'b q0', href: '#/computer/local' }, icon('back'), W.toList)), head, wants.el, work);
  }
}

export function unmount() {
  const old = current;
  current = null;
  old?.off.forEach((fn) => fn());
  old?.destroy.forEach((fn) => fn());
  old?.windows.forEach((w) => w.close());
}
