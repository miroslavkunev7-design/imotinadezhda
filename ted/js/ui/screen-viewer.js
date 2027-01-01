// The screen of a computer: the picture Kapka works on, who drives it, and the owner's own mouse and keyboard while the owner drives.
// Two ways to drive: the live window of the cloud (when it gives an address), or a picture that takes clicks and text.
// What the owner types is held only until it is sent; it never reaches the console, the address or the storage of the browser.
import { T } from '../texts/work.js';
import { button, h, iconButton, spinner, toast } from './components.js';
import { icon } from './icons.js';
import { dateTime } from './time.js';

const W = T.work.viewer;
const ON = ['ready', 'busy'];
const NAMED = { ' ': 'Space' };
const SPECIAL = /^(Enter|Backspace|Delete|Escape|Home|End|PageUp|PageDown|Arrow(Up|Down|Left|Right)|F([1-9]|1[0-2]))$/;

/** The live window opens only over https, or from this same computer. @returns {string|null} */
export function viewerAddress(url) {
  try {
    const u = new URL(String(url));
    return u.protocol === 'https:' || (u.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname)) ? u.href : null;
  } catch {
    return null;
  }
}

/**
 * @param {{api:import('../api.js').Api, bus:{on:(type:string, fn:Function)=>()=>void}, computer:object, viewer?:{url:string|null}, lastScreen?:object|null, agentName:string, tz?:string,
 *   onComputer?:(computer:object)=>void, onAnnotate?:(file:object)=>any}} o onAnnotate gets the kept picture that the owner wants to mark; onComputer hears about every change of control made here
 * @returns {{el:HTMLElement, update:(computer:object, viewer?:{url:string|null})=>void, destroy:()=>void}}
 */
export function screenViewer({ api, bus, computer, viewer = { url: null }, lastScreen = null, agentName, tz, onComputer, onAnnotate }) {
  let c = computer;
  let live = viewerAddress(viewer?.url);
  let dead = false;
  let size = null; // of the picture as the computer sees it
  let pictureUrl = null; // an object URL to free
  let wanted = null; // the newest picture asked for
  let loading = false;
  let shownFor = '';
  let queue = Promise.resolve();
  let waiting = 0;
  let broken = 0; // grows when an action fails: what was lined up behind it is dropped
  let letters = '';
  let lettersTimer = null;
  let clickTimer = null;
  let wheel = null;
  const off = [];

  const mine = () => c.control === 'owner';
  const isLocal = () => c.kind === 'local';
  /** Clicks and text go through this window only for the cloud computer; on the owner's own one the owner simply uses it. */
  const drives = () => mine() && !isLocal() && ON.includes(c.status);

  const img = h('img', { alt: W.picture, draggable: 'false', style: { maxHeight: 'min(56vh, 560px)' } });
  const surface = h('div', { class: 'shot0', style: { display: 'grid', placeItems: 'center', width: '100%' } }, img);
  const name = h('span');
  const wait = h('span', { role: 'status', style: { flex: '0 0 auto' } });
  const wb = h('div', { class: 'wb shot' });
  const win = h('div', { class: 'win' });
  const again = iconButton({ icon: 're', label: W.refresh, onClick: () => (drives() ? look() : reload()) });
  Object.assign(again.style, { color: '#3e0a17', width: '36px', height: '36px', minWidth: '36px', minHeight: '36px' });
  const when = h('p', { class: 'note', style: { margin: '10px 0 0' } });
  const who = h('span', { role: 'status', style: { flex: '1' } });
  const strip = h('div', { class: 'ctl' });
  const say = h('p', { class: 'txt', style: { textAlign: 'center', maxWidth: '62ch', margin: '10px 0 0' } });
  const tools = h('div', { style: { width: '100%', maxWidth: '640px' } });
  const show_ = button({ label: T.work.annotate.button, icon: 'pen', onClick: () => onAnnotate({ id: lastScreen.id, mime: 'image/png' }) });
  const el = h('section', { class: 'pc', 'aria-label': W.label(c.name || '') },
    h('div', { class: 'scn' }, win), when, strip, say, h('div', { class: 'btns', style: { justifyContent: 'center' } }, show_), tools);
  win.append(h('div', { class: 'wt' }, h('i'), h('i'), h('i'), name, wait, again), wb);

  // ---- the picture ----
  function show(url) {
    if (pictureUrl) URL.revokeObjectURL(pictureUrl);
    pictureUrl = url;
    img.setAttribute('src', url);
    if (surface.parentNode !== wb) wb.replaceChildren(surface);
  }
  function message(text, busy = false) {
    wb.replaceChildren(h('p', { style: { color: '#fcf5e9', padding: '16px', textAlign: 'center' } }, busy ? spinner({ label: text }) : text));
  }
  /** One picture at a time; of several that came meanwhile only the newest is fetched. */
  async function load(get, at) {
    wanted = { get, at };
    if (loading) return;
    loading = true;
    try {
      while (wanted && !dead) {
        const job = wanted;
        wanted = null;
        let blob;
        try {
          blob = await job.get();
        } catch (e) {
          if (!wanted && !dead && !mine() && !pictureUrl) message(e?.status === 404 ? W.noPicture : W.failed);
          continue;
        }
        if (dead || wanted || mine()) continue; // a picture from before the owner took over must not cover a newer one
        size = null;
        show(URL.createObjectURL(blob));
        when.textContent = job.at ? W.at(dateTime(job.at, { tz })) : '';
      }
    } finally {
      loading = false;
    }
  }
  const reload = () => load(() => api.computers.screen(c.id), lastScreen?.created_at);

  // ---- the owner's hands ----
  function result(answer) {
    if (dead || !drives() || !answer?.screenshot_b64) return;
    size = { width: answer.width, height: answer.height };
    const bytes = Uint8Array.from(atob(answer.screenshot_b64), (ch) => ch.charCodeAt(0));
    show(URL.createObjectURL(new Blob([bytes], { type: bytes[0] === 0xff ? 'image/jpeg' : 'image/png' })));
  }
  /** Actions go one after another, in the order they were made. @returns {Promise<boolean>} */
  function send(action) {
    const turn = broken;
    waiting += 1;
    wait.textContent = W.sending;
    const job = queue.then(async () => {
      if (dead || turn !== broken || !drives()) return false;
      try {
        result(await api.computers.input(c.id, action));
        return true;
      } catch (e) {
        broken += 1;
        if (!dead) toast({ text: e?.user_message ? `${e.user_message} ${W.dropped}` : W.dropped, kind: 'error' });
        return false;
      }
    }).finally(() => {
      waiting -= 1;
      if (!waiting) wait.textContent = '';
    });
    queue = job.then(() => {}, () => {});
    return job;
  }
  const look = () => send({ type: 'move', x: Math.round((size?.width ?? 2) / 2), y: Math.round((size?.height ?? 2) / 2) });
  function flushLetters() {
    clearTimeout(lettersTimer);
    lettersTimer = null;
    const text = letters;
    letters = '';
    if (text) void send({ type: 'type', text });
  }
  function letter(text) {
    letters += text;
    clearTimeout(lettersTimer);
    lettersTimer = setTimeout(flushLetters, 350);
    if (letters.length > 2000) flushLetters();
  }
  function act(action) {
    flushLetters();
    return send(action);
  }
  /** From a place on the shown picture to a place on the computer's own screen. */
  function point(e) {
    const box = img.getBoundingClientRect();
    const full = size ?? { width: img.naturalWidth, height: img.naturalHeight };
    if (!box.width || !box.height || !full.width || !full.height) return null;
    const x = Math.round(((e.clientX - box.left) / box.width) * full.width);
    const y = Math.round(((e.clientY - box.top) / box.height) * full.height);
    return !(x >= 0 && y >= 0 && x <= full.width && y <= full.height) ? null : { x: Math.min(x, full.width - 1), y: Math.min(y, full.height - 1) };
  }
  surface.addEventListener('click', (e) => {
    const at = drives() && point(e);
    if (!at) return;
    surface.focus({ preventScroll: true });
    clearTimeout(clickTimer);
    flushLetters();
    clickTimer = setTimeout(() => { clickTimer = null; void act({ type: 'click', ...at }); }, 230); // the second half of a double click may follow
  });
  surface.addEventListener('dblclick', (e) => {
    const at = drives() && point(e);
    if (!at) return;
    clearTimeout(clickTimer);
    clickTimer = null;
    void act({ type: 'double_click', ...at });
  });
  surface.addEventListener('contextmenu', (e) => {
    const at = drives() && point(e);
    if (!at) return;
    e.preventDefault();
    void act({ type: 'right_click', ...at });
  });
  surface.addEventListener('wheel', (e) => {
    const at = drives() && point(e);
    if (!at) return;
    e.preventDefault();
    if (wheel) {
      wheel.dx += e.deltaX;
      wheel.dy += e.deltaY;
      return;
    }
    wheel = { dx: e.deltaX, dy: e.deltaY };
    setTimeout(() => { const { dx, dy } = wheel; wheel = null; void act({ type: 'scroll', ...at, dx: Math.round(dx), dy: Math.round(dy) }); }, 160);
  }, { passive: false });
  surface.addEventListener('keydown', (e) => {
    if (!drives() || e.isComposing || e.key === 'Tab') return; // Tab leaves the screen, so the keyboard is never caught in it
    const ctrl = e.ctrlKey || e.metaKey;
    if (ctrl && e.code === 'KeyV') return; // the paste event brings the text itself
    const altGr = e.getModifierState?.('AltGraph');
    if ([...e.key].length === 1 && (altGr || (!ctrl && !e.altKey))) {
      e.preventDefault();
      settleClick();
      letter(e.key);
      return;
    }
    const plain = SPECIAL.test(e.key) ? e.key : /^Key[A-Z]$/.test(e.code) ? e.code.slice(3) : /^Digit\d$/.test(e.code) ? e.code.slice(5) : NAMED[e.key];
    if (!plain) return;
    e.preventDefault();
    settleClick();
    void act({ type: 'key', key: [ctrl && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift', plain].filter(Boolean).join('+') });
  });
  surface.addEventListener('paste', (e) => {
    const text = e.clipboardData?.getData('text/plain');
    if (!drives() || !text) return;
    e.preventDefault();
    settleClick();
    void act({ type: 'type', text: text.slice(0, 5000) });
  });
  /** Typing right after a click: the click goes first. */
  function settleClick() {
    if (!clickTimer) return;
    clearTimeout(clickTimer);
    clickTimer = null;
    if (lastClick) void send({ type: 'click', ...lastClick });
  }
  let lastClick = null;
  surface.addEventListener('click', (e) => { lastClick = drives() ? point(e) : null; });

  function drawTools() {
    const text = h('input', { class: 'fld', type: 'text', 'aria-label': W.type, placeholder: W.type, autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', maxlength: 5000 });
    const submit = async () => {
      if (!text.value) return;
      const typed = text.value;
      settleClick();
      if (await act({ type: 'type', text: typed }) && text.value === typed) text.value = ''; // not arrived: it stays here
    };
    text.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); void submit(); } });
    const hide = iconButton({ icon: 'lock', label: W.hideTyped, pressed: false, onClick: () => {
      const hidden = text.type !== 'password';
      text.type = hidden ? 'password' : 'text';
      hide.setAttribute('aria-pressed', String(hidden));
    } });
    const key = (k) => button({ label: W.key[k], onClick: () => act({ type: 'key', key: k }) });
    const middle = () => ({ x: Math.round((size?.width ?? 2) / 2), y: Math.round((size?.height ?? 2) / 2) });
    return [
      h('div', { style: { display: 'flex', gap: '8px', alignItems: 'center', marginTop: '12px' } }, h('div', { style: { flex: '1', minWidth: '0' } }, text), hide, button({ label: W.send, kind: 'primary', onClick: submit })),
      h('p', { class: 'note', style: { margin: '6px 0 0' } }, W.typeHint),
      h('div', { class: 'btns', role: 'group', 'aria-label': W.keys }, Object.keys(W.key).map(key),
        button({ label: W.scrollUp, onClick: () => act({ type: 'scroll', ...middle(), dx: 0, dy: -400 }) }), button({ label: W.scrollDown, onClick: () => act({ type: 'scroll', ...middle(), dx: 0, dy: 400 }) })),
    ];
  }

  // ---- who drives ----
  async function change(take) {
    if (!take) { flushLetters(); await queue; } // what was typed arrives before the computer is given back
    const answer = await api.computers[take ? 'takeOver' : 'handBack'](c.id);
    if (dead) return;
    c = { ...c, ...answer?.computer, control: answer?.computer?.control ?? (take ? 'owner' : 'agent') };
    onComputer?.(c);
    draw();
    if (take && !isLocal()) {
      const fresh = await api.computers.get(c.id).catch(() => null); // the live window exists only while the computer runs
      if (dead) return;
      if (fresh) { c = { ...c, ...fresh.computer }; live = viewerAddress(fresh.viewer?.url); }
      draw();
    }
    toast({ text: take ? W.takenOver : W.handedBack(agentName) });
  }

  function draw() {
    if (dead) return;
    const owner = mine();
    name.textContent = (!owner && (c.current?.title || c.current?.url)) || c.name || '';
    strip.className = `ctl${owner ? ' mine' : ''}`;
    who.textContent = owner ? W.owner : W.agent(agentName);
    const can = owner || (c.status !== 'revoked' && c.status !== 'pending_owner' && (!isLocal() || c.status !== 'off'));
    strip.hidden = !can;
    const label = owner ? W.handBack : W.takeOver;
    if (strip.dataset.label !== label) {
      strip.dataset.label = label;
      strip.replaceChildren(icon(owner ? 'hand' : 'spark'), who, button({ label, class: 'ctb', onClick: () => change(!mine()) }));
    }
    say.textContent = owner ? (isLocal() ? W.privateLocal(agentName) : W.private(agentName)) : ON.includes(c.status) ? W.watching(agentName) : '';
    say.hidden = !say.textContent;

    show_.hidden = !onAnnotate || !lastScreen?.id || owner; // what is seen while the owner drives is not kept
    const picture = !isLocal() || (c.capabilities || []).includes('screen');
    const mode = !ON.includes(c.status) ? `off:${c.status}` : drives() ? (live ? `live:${live}` : 'drive') : picture ? `watch:${owner}` : 'none';
    again.hidden = !ON.includes(c.status) || mode.startsWith('live') || mode === 'none' || (owner && isLocal());
    if (mode === shownFor) return;
    shownFor = mode;
    when.textContent = '';
    wb.classList.toggle('shot', !mode.startsWith('live'));
    wb.style.padding = '0';
    // a picture has its own shape, so the window follows it; the live window keeps the full height
    win.style.height = mode.startsWith('live') ? '' : 'auto';
    wb.style.minHeight = mode.startsWith('live') ? '' : '160px';
    for (const a of ['tabindex', 'role', 'aria-label']) surface.removeAttribute(a);
    surface.style.cursor = '';
    surface.style.touchAction = '';
    tools.replaceChildren();
    if (mode.startsWith('off')) message(c.status === 'starting' ? W.starting : c.status === 'offline' ? W.offline : c.status === 'error' ? W.error : W.off, c.status === 'starting');
    else if (mode.startsWith('live')) {
      wb.replaceChildren(h('iframe', { src: live, title: W.label(c.name || ''), referrerpolicy: 'no-referrer', allow: 'clipboard-read; clipboard-write', sandbox: 'allow-scripts allow-same-origin allow-forms allow-pointer-lock' }));
    } else if (mode === 'drive') {
      surface.setAttribute('tabindex', '0');
      surface.setAttribute('role', 'application');
      surface.setAttribute('aria-label', W.drive);
      surface.style.cursor = 'crosshair';
      surface.style.touchAction = 'manipulation';
      tools.replaceChildren(...drawTools());
      if (!pictureUrl) message(W.loading, true);
      void look();
    } else if (mode === 'none') message(W.noScreen);
    else if (owner) message(W.privateLocal(agentName));
    else {
      // the last thing seen while the owner drove may be private: it leaves the page
      if (pictureUrl) URL.revokeObjectURL(pictureUrl);
      pictureUrl = null;
      size = null;
      img.removeAttribute('src');
      message(W.loading, true);
      void reload();
    }
  }

  off.push(bus.on('computer.screen', (e) => {
    if (e.computer_id !== c.id || mine()) return;
    c = { ...c, current: { ...c.current, url: e.url ?? c.current?.url, title: e.title ?? c.current?.title } };
    lastScreen = { id: e.file_id, created_at: e.at };
    draw();
    if (shownFor.startsWith('watch')) void load(() => api.files.blob(e.file_id), e.at);
  }));
  off.push(bus.on('computer.control', (e) => {
    if (e.computer_id !== c.id || c.control === e.control) return;
    c = { ...c, control: e.control };
    onComputer?.(c);
    draw();
    if (drives() && !live) void api.computers.get(c.id).then((fresh) => { live = viewerAddress(fresh.viewer?.url); if (live) draw(); }, () => {});
  }));
  draw();

  return {
    el,
    update(next, nextViewer) {
      c = next;
      if (nextViewer) live = viewerAddress(nextViewer.url);
      draw();
    },
    destroy() {
      if (dead) return;
      if (mine()) toast({ text: W.stillYours });
      dead = true;
      for (const t of [lettersTimer, clickTimer]) clearTimeout(t);
      letters = '';
      off.forEach((fn) => fn());
      if (pictureUrl) URL.revokeObjectURL(pictureUrl);
      img.removeAttribute('src');
    },
  };
}
