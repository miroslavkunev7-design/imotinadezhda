// Meetings: the next ones, listening with consent, the notes on the go, and the past ones. Screen 14 of UI.md.
// The recording lives outside the screen: it goes on while the owner looks elsewhere, and a piece of sound that was not sent waits until it is.
import { T as C } from '../texts/common.js';
import { T } from '../texts/work.js';
import { hero, lookOf } from '../avatar.js';
import { badge, button, card, dialog, emptyState, field, h, list, select, sheet, spinner, toast, toggle } from '../ui/components.js';
import { icon } from '../ui/icons.js';
import { renderMarkdown } from '../ui/markdown.js';
import { meetingOptions } from '../ui/meeting-options.js';
import { canRecord, canShareAudio, createRecorder } from '../ui/recorder.js';
import { sounds } from '../ui/sound-store.js';
import { clock, dateTime, dayLabel, timer } from '../ui/time.js';
import { keptField, ownFiles } from '../shared.js';
import { shareSheet } from './pages.js';

const W = T.work.meetings;
const A = C.common.actions;
const STATUS_KIND = { listening: 'run', processing: 'run', done: 'done', failed: 'warn' };
const CHUNK_MS = 15_000;
const MAX_FILE = 25 * 1024 * 1024;
const TYPES = { webm: 'audio/webm', ogg: 'audio/ogg', oga: 'audio/ogg', wav: 'audio/wav', m4a: 'audio/mp4', mp4: 'audio/mp4', mp3: 'audio/mpeg' };
const own = (table, key) => (typeof key === 'string' && Object.hasOwn(table, key) ? table[key] : undefined);
const errorText = (e) => e?.user_message || C.common.errors.internal;
const isLost = (e) => ['offline', 'timeout', 'bad_response'].includes(e?.code) || e?.status === 429 || e?.status === 401 || e?.status >= 500;

let current = null;
/** The one recording of this window. @type {ReturnType<typeof createLive>|null} */
let live = null;

/** One second of silence: in the simulation the words are typed, but the server still takes them as a piece of sound. */
function silence() {
  const rate = 8000;
  const wav = new DataView(new ArrayBuffer(44 + rate));
  const put = (at, s) => { for (let i = 0; i < s.length; i += 1) wav.setUint8(at + i, s.charCodeAt(i)); };
  put(0, 'RIFF'); wav.setUint32(4, 36 + rate, true); put(8, 'WAVEfmt '); wav.setUint32(16, 16, true); wav.setUint16(20, 1, true); wav.setUint16(22, 1, true);
  wav.setUint32(24, rate, true); wav.setUint32(28, rate, true); wav.setUint16(32, 1, true); wav.setUint16(34, 8, true); put(36, 'data'); wav.setUint32(40, rate, true);
  for (let i = 0; i < rate; i += 1) wav.setUint8(44 + i, 128);
  return new Blob([wav.buffer], { type: 'audio/wav' });
}

function sound(ctx, up) {
  if (ctx.state.get('settings')?.features?.meeting_sounds === false) return;
  try {
    const audio = new AudioContext();
    const tone = audio.createOscillator();
    const loud = audio.createGain();
    tone.frequency.setValueAtTime(up ? 520 : 660, audio.currentTime);
    tone.frequency.linearRampToValueAtTime(up ? 780 : 440, audio.currentTime + 0.18);
    loud.gain.setValueAtTime(0.08, audio.currentTime);
    loud.gain.linearRampToValueAtTime(0, audio.currentTime + 0.25);
    tone.connect(loud).connect(audio.destination);
    tone.start();
    tone.stop(audio.currentTime + 0.26);
    tone.onended = () => { audio.close().catch(() => {}); };
  } catch {
    // no sound in this browser: the screen says the same
  }
}

/**
 * The recording of one meeting with its line of pieces to send. A piece leaves the line only when the server has it, or refuses it for good.
 * The offset says when the piece was heard, so sending the same one again is safe.
 * Until then a copy of a recorded piece is also kept in this browser (sound-store.js), for a page that closes by accident.
 */
function createLive(ctx) {
  const { api, bus, state } = ctx;
  const line = [];
  const watchers = new Set();
  let recorder = null;
  let pumping = null;
  let wake = null;
  let base = 0; // time of the meeting before this recorder began
  const me = {
    meeting: null, status: 'starting', lost: 0, stuck: false, ended: false, segments: new Map(),
    get waiting() { return line.length; },
    get listening() { return recorder?.state === 'recording'; },
    get paused() { return recorder?.state === 'paused'; },
    get elapsed() { return base + (recorder?.elapsed_ms ?? 0); },
    watch(fn) { watchers.add(fn); return () => watchers.delete(fn); },
    /** Asks for the microphone first, so a refusal leaves no empty meeting behind. */
    async listen(source, from = 0) {
      const mine = createRecorder({
        source, chunkMs: CHUNK_MS,
        onChunk: ({ blob, offset_ms }) => { add(blob, from + offset_ms, undefined, true); },
        onState: () => { if (recorder === mine) tell(); },
        onError: (e) => { toast({ text: errorText(e), kind: 'error' }); },
      });
      await mine.start();
      base = from;
      recorder = mine;
      me.status = 'live';
      tell();
    },
    silent(from = 0) { base = from; me.status = 'live'; tell(); },
    add,
    begin(meeting) {
      me.meeting = meeting;
      line.forEach(keep);
      tell();
      void pump();
      void leftovers();
    },
    pause() { recorder?.pause(); tell(); },
    resume() { recorder?.resume(); tell(); },
    async hush() { await recorder?.stop(); },
    retry() { wake?.(); void pump(); },
    /** Stops listening, sends what is left, then tells the server. */
    async finish() {
      me.status = 'stopping';
      tell();
      await recorder?.stop();
      while (line.length && !me.ended) await pump();
      if (me.ended) return null;
      try {
        const { meeting } = await api.meetings.stop(me.meeting.id);
        end();
        return meeting;
      } catch (e) {
        me.status = 'live';
        tell();
        throw e;
      }
    },
    /** Gives up the pieces that were not sent. */
    drop() { line.length = 0; void sounds.forget(me.meeting.id); wake?.(); tell(); },
    async cancel() {
      await recorder?.stop();
      line.length = 0;
      const { meeting } = await api.meetings.cancel(me.meeting.id);
      end();
      return meeting;
    },
    async close() { if (me.ended) return; end(); await recorder?.stop(); },
    /** The meeting was stopped somewhere else. While the server still writes the notes, it takes what is left here. */
    async stopped(status) {
      if (me.ended || me.status === 'stopping') return;
      if (status !== 'processing') return void (await me.close());
      me.status = 'stopping';
      await recorder?.stop();
      while (line.length && !me.ended) await pump();
      if (!me.ended) end();
    },
  };
  /** @param {boolean} [recorded] comes from the microphone: only that is kept (an uploaded file is the owner's own, typed words are no sound) */
  function add(blob, offset, sim_text, recorded = false) {
    if (me.ended) return;
    const piece = { blob, offset_ms: Math.round(offset), sim_text, recorded };
    line.push(piece);
    keep(piece);
    tell();
    void pump();
  }
  function keep(piece) {
    if (piece.recorded && me.meeting) void sounds.put({ meeting_id: me.meeting.id, title: me.meeting.title, offset_ms: piece.offset_ms, blob: piece.blob });
  }
  /** Listening again after a closed page: what was not sent then goes with the rest. */
  async function leftovers() {
    const id = me.meeting.id;
    const old = (await sounds.list()).filter((p) => p.meeting_id === id && !line.some((x) => x.offset_ms === p.offset_ms));
    if (me.ended || !old.length) return;
    line.push(...old.map((p) => ({ blob: p.blob, offset_ms: p.offset_ms, recorded: true })));
    tell();
    void pump();
  }
  function done(piece) {
    if (line[0] === piece) line.shift();
    if (piece.recorded) void sounds.remove(sounds.idOf(me.meeting.id, piece.offset_ms));
  }
  function end() {
    me.ended = true;
    line.length = 0;
    if (me.meeting) void sounds.forget(me.meeting.id);
    wake?.();
    if (live === me) live = null;
    globalThis.removeEventListener('beforeunload', leaving);
    off.forEach((fn) => fn());
    tell();
  }
  function tell() {
    state.set('listening', Boolean(!me.ended && me.listening));
    for (const fn of [...watchers]) fn();
  }
  function pump() {
    pumping ??= send().finally(() => { pumping = null; });
    return pumping;
  }
  async function send() {
    let tries = 0;
    while (line.length && me.meeting && !me.ended) {
      const piece = line[0];
      try {
        const { segments } = await api.meetings.audio(me.meeting.id, piece.blob, { offset_ms: piece.offset_ms, ...(piece.sim_text ? { sim_text: piece.sim_text } : {}) });
        for (const s of segments || []) me.segments.set(s.id, s);
        tries = 0;
        me.stuck = false;
        done(piece);
      } catch (e) {
        if (me.ended) return;
        if (isLost(e)) {
          tries += 1;
          me.stuck = true;
          tell();
          await new Promise((resolve) => { // until the connection is back, or a little later
            const t = setTimeout(resolve, Math.min(30_000, 2000 * 2 ** tries));
            wake = () => { clearTimeout(t); resolve(); };
          });
          wake = null;
          continue;
        }
        done(piece);
        me.lost += 1;
        toast({ text: errorText(e), kind: 'error' });
      }
      tell();
    }
  }
  const leaving = (e) => {
    e.preventDefault();
    e.returnValue = true;
  };
  globalThis.addEventListener('beforeunload', leaving);
  const off = [
    bus.on('meeting.updated', (e) => { if (e.meeting && e.meeting.id === me.meeting?.id && e.meeting.status !== 'listening') void me.stopped(e.meeting.status); }),
    state.subscribe('connection', (now) => { if (now === 'online') me.retry(); }),
    bus.on('signed.out', () => { void me.close(); }), // the microphone does not outlive the sign-in
  ];
  return me;
}

/** Sends what a closed page left behind. @returns {Promise<number>} how many pieces the server refused for good; throws when there is no connection, and then keeps the rest */
async function sendLeft(api, pieces) {
  let refused = 0;
  for (const p of pieces) {
    try {
      await api.meetings.audio(p.meeting_id, p.blob, { offset_ms: p.offset_ms });
    } catch (e) {
      if (isLost(e)) throw e;
      refused += 1;
    }
    await sounds.remove(p.id);
  }
  return refused;
}
const leftOf = async (meetingId) => (await sounds.list()).filter((p) => p.meeting_id === meetingId);

/** Opens the meeting itself. The new page gets no hold of this one. @returns {boolean} false when the browser did not allow a window */
function openMeeting(url) {
  const page = window.open(url, '_blank');
  if (page) page.opener = null;
  return Boolean(page);
}
const linkOf = (event) => (/^https:\/\//i.test(event?.join_url || '') ? event.join_url : null);
const joinLink = (url, label) => h('a', { class: 'b', href: url, target: '_blank', rel: 'noopener noreferrer' }, icon('out'), label);

/** The time of the meeting at this moment: a second recorder must not repeat offsets of the first one, the server would take its pieces for old ones. */
const offsetNow = (meeting, segments) => Math.max(Date.now() - Date.parse(meeting.started_at || meeting.created_at) || 0, ...segments.map((s) => (s.t_end_ms || 0) + 1000), 0);

/** Is speech to text only simulated here? Then the owner types what is said, and the screen says so. */
async function isSim(ctx) {
  try {
    const all = ctx.state.get('adapters') ?? (await ctx.api.meta.adapters()).adapters;
    return (all || []).some((a) => a.kind === 'stt' && a.status === W.simStatus);
  } catch {
    return false;
  }
}

/** The question before listening. Without the tick nothing starts. */
function consentDialog({ ctx, event, here }) {
  const { api } = ctx;
  if (live && !live.ended) {
    ctx.toast(W.busy, 'error');
    return;
  }
  const name = field({ label: W.name, value: event?.title || '', placeholder: W.nameValue, maxlength: 300 });
  const sources = [...(canRecord() ? ['mic'] : []), ...(canShareAudio() ? ['mic_system'] : []), 'upload'];
  let source = event && canShareAudio() && event.join_url ? 'mic_system' : sources[0];
  const file = h('input', { type: 'file', class: 'fld', 'aria-label': W.file, accept: Object.keys(TYPES).map((x) => `.${x}`).join(',') });
  const fileBox = h('div', { class: 'fw' }, h('label', null, W.file, file));
  const hint = h('p', { class: 'txt' });
  const url = linkOf(event);
  const show = () => { hint.textContent = (url && source === 'mic_system' && W.joinHint) || W.sourceHint[source] || ''; fileBox.hidden = source !== 'upload'; };
  const pick = select({ label: W.source, value: source, options: sources.map((value) => ({ value, label: W.sources[value] })), onChange: (v) => { source = v; show(); } });
  let go;
  const tick = h('input', { type: 'checkbox', onChange: () => { go.disabled = !tick.checked; } });
  const wrong = h('p', { class: 'txt', role: 'alert' });
  show();
  void isSim(ctx).then((sim) => {
    if (!sim || sources.includes('mic')) return;
    pick.input.prepend(h('option', { value: 'mic' }, W.sources.mic));
    sources.unshift('mic');
    source = 'mic';
    pick.input.value = 'mic';
    show();
  });
  const start = async () => {
    wrong.textContent = '';
    if (!tick.checked) return;
    let sent = null;
    if (source === 'upload') {
      const f = file.files?.[0];
      const type = f && own(TYPES, /\.(\w+)$/.exec(f.name)?.[1]?.toLowerCase());
      wrong.textContent = !f ? W.fileNeeded : f.size > MAX_FILE ? W.fileBig : !type ? W.fileType : '';
      if (wrong.textContent) return;
      sent = new Blob([f], { type });
    }
    const mine = createLive(ctx);
    live = mine;
    try {
      if (source === 'upload') mine.silent();
      else {
        try {
          await mine.listen(source);
        } catch (e) {
          if (!(await isSim(ctx))) throw e;
          mine.silent(); // the simulation hears nothing anyway: what is said gets typed, and the screen says so
        }
      }
      const { meeting } = await api.meetings.start({
        title: name.input.value.trim() || W.nameValue, source, consent_confirmed: true,
        ...(event ? { calendar_ref: { connection_id: event.connection_id, event_id: event.event_id, starts_at: event.starts_at, attendees: event.attendees || [] } } : {}),
      });
      mine.join_url = url;
      mine.begin(meeting);
    } catch (e) {
      await mine.close();
      wrong.textContent = errorText(e);
      return;
    }
    win.close();
    if (sent) {
      mine.add(sent, 0);
      ctx.toast(W.fileUploading);
      void mine.finish().then((m) => { if (m) toast({ text: W.stopped }); }, (e) => toast({ text: errorText(e), kind: 'error' }));
    } else {
      sound(ctx, true);
      // only now, with the consent given and the listening begun
      if (url && !openMeeting(url)) ctx.toast(W.joinBlocked, 'error');
    }
    ctx.navigate(`#/meetings/${encodeURIComponent(mine.meeting.id)}`);
  };
  const win = dialog({
    title: W.consentTitle, text: W.consentText, locked: true, content: [name, pick, hint, fileBox, h('label', { class: 'row s' }, tick, h('span', { style: { whiteSpace: 'normal' } }, W.consent)), h('p', { class: 'txt' }, W.keptHere), wrong],
    actions: [{ label: A.cancel }, ...(url ? [{ label: W.joinOnly, icon: 'out', onClick: () => { if (!openMeeting(url)) ctx.toast(W.joinBlocked, 'error'); } }] : []), { label: url ? W.joinNotes : W.start, icon: 'mic', kind: 'primary', disabled: true, keep: true, onClick: start, ref: (b) => { go = b; } }],
  });
  here.windows.push(win);
}

export async function mount(el, params, ctx) {
  // '#/meetings/event/<id>' is where a reminder leads: the list with the question for consent already open; nothing starts by itself
  let wanted = params.id === 'event' ? params.rest?.[0] || null : null;
  const here = { id: params.id === 'event' ? null : params.id || null, off: [], destroy: [], windows: [] };
  current = here;
  const { api, bus, state } = ctx;
  const tz = state.get('profile')?.timezone;
  const alive = () => current === here;
  const onReconnect = (fn) => {
    let lost = false;
    here.off.push(state.subscribe('connection', (now) => { if (now !== 'online') lost = true; else if (lost) { lost = false; void Promise.resolve(fn()).catch(() => {}); } }));
    here.off.push(bus.on('reset', () => { void Promise.resolve(fn()).catch(() => {}); }));
  };
  if (here.id) await oneMeeting(here.id);
  else await overview();

  // ---- the first screen ----
  async function overview() {
    const upcoming = h('div', null, spinner());
    const past = h('div', null, spinner());
    const chips = h('div', { class: 'grp' });
    const off = h('div');
    const kept = h('div', { 'aria-live': 'polite' });
    let rows = [];
    let cursor = null;
    const listen = (event) => consentDialog({ ctx, event, here });
    el.append(h('div', null, h('div', { class: 'kt' }, h('span', null, h('h1', { class: 'ttl' }, W.title)), button({ label: W.listenNow, icon: 'mic', kind: 'primary', onClick: () => listen(null) })), off, kept,
      h('div', { class: 'cols' }, h('div', null, h('h2', { class: 'sec' }, W.upcoming), upcoming, h('h2', { class: 'sec' }, W.past), past), chips)));

    /** Sound that was recorded here but never arrived, because the page closed. */
    async function drawKept() {
      const all = (await sounds.list()).filter((p) => p.meeting_id !== live?.meeting?.id);
      if (!alive()) return;
      const groups = [...new Set(all.map((p) => p.meeting_id))].map((id) => all.filter((p) => p.meeting_id === id));
      kept.replaceChildren(...groups.map((pieces) => h('div', { class: 'ban warn', style: { margin: '0 0 12px', flexWrap: 'wrap' } }, icon('mic'), h('span', { style: { flex: '1 1 220px' } }, W.left(pieces.length, pieces[0].title || W.nameValue)),
        button({ label: W.leftSend, icon: 'send', kind: 'primary', onClick: async () => {
          try {
            const refused = await sendLeft(api, pieces);
            ctx.toast(refused ? W.leftRefused(refused) : W.leftSent, refused ? 'error' : 'ok');
          } catch (e) {
            ctx.toast(errorText(e), 'error');
          }
          await drawKept();
        } }), button({ label: W.leftRemove, icon: 'bin', kind: 'danger', onClick: async () => { await sounds.forget(pieces[0].meeting_id); await drawKept(); } }))));
    }
    async function loadUpcoming() {
      let items;
      try {
        ({ items } = await api.meetings.upcoming());
      } catch (e) {
        if (alive()) upcoming.replaceChildren(h('p', { class: 'txt', role: 'alert' }, `${W.upcomingFailed} ${errorText(e)}`), button({ label: T.work.shared.retry, onClick: loadUpcoming }));
        return;
      }
      if (!alive()) return;
      if (wanted) {
        const event = items.find((m) => m.event_id === wanted);
        wanted = null;
        history.replaceState(null, '', '#/meetings'); // a reload must not ask again
        if (event) listen(event);
        else ctx.toast(W.eventGone, 'error');
      }
      upcoming.replaceChildren(...(items.length ? items.map((m) => card({
        icon: 'cal', title: m.title, subtitle: [`${dayLabel(m.starts_at, { tz })}, ${clock(m.starts_at, tz)}`, m.attendees?.length && W.people(m.attendees.length)].filter(Boolean).join(' · '),
        content: m.attendees?.length ? h('p', { class: 'txt', style: { margin: '0', overflowWrap: 'anywhere' } }, m.attendees.slice(0, 6).join(', '), m.attendees.length > 6 ? '…' : '') : null,
        actions: [
          button({ label: linkOf(m) ? W.joinNotes : W.listen, icon: 'mic', kind: 'primary', onClick: () => listen(m) }),
          linkOf(m) ? joinLink(linkOf(m), W.joinOnly) : null,
          button({ label: W.prepare, icon: 'list', onClick: async () => {
            const { run } = await api.meetings.prepare({ event_id: m.event_id, connection_id: m.connection_id, title: m.title, attendees: m.attendees });
            ctx.toast(W.preparing);
            if (run?.task_id) ctx.navigate(`#/tasks/${encodeURIComponent(run.task_id)}`);
          } }),
        ].filter(Boolean),
      })) : [h('p', { class: 'txt' }, W.upcomingNone), h('div', { class: 'btns', style: { marginBottom: '14px' } }, button({ label: W.toApps, icon: 'plug', href: '#/apps' }))]));
    }
    function draw() {
      if (!rows.length) {
        past.replaceChildren(emptyState({ hero: hero({ look: lookOf(state.get('agent')), class: 'hh' }), title: W.empty, text: W.emptyText }));
        return;
      }
      past.replaceChildren(h('div', { class: 'grp' }, rows.map((m) => h('a', { class: 'row', href: `#/meetings/${encodeURIComponent(m.id)}` }, h('span', { class: 'ic' }, icon('mic')),
        h('span', null, h('b', { style: { overflowWrap: 'anywhere', whiteSpace: 'normal' } }, m.title), h('small', null, dateTime(m.started_at || m.created_at, { tz }))), badge({ text: own(W.status, m.status) || '', kind: own(STATUS_KIND, m.status) })))),
      cursor ? h('div', { class: 'btns' }, button({ label: W.more, onClick: () => load(true) })) : '');
    }
    async function load(next = false) {
      const answer = await api.meetings.list({ limit: 50, ...(next && cursor ? { cursor } : {}) });
      if (!alive()) return;
      rows = next ? [...rows, ...answer.items] : answer.items;
      cursor = answer.next_cursor || null;
      draw();
    }
    function drawChips() {
      const features = state.get('settings')?.features || {};
      const change = async (patch) => {
        const { settings } = await api.settings.update({ features: patch });
        if (settings) state.set('settings', settings);
        ctx.toast(W.settingsSaved);
      };
      const save = (key) => (on) => change({ [key]: on });
      chips.replaceChildren(toggle({ label: W.sounds, checked: features.meeting_sounds !== false, onChange: save('meeting_sounds') }), ...meetingOptions({ features, save: change }));
      off.replaceChildren(features.meetings === false ? h('div', { class: 'ban warn', style: { marginBottom: '12px' } }, icon('warn'), h('span', null, W.disabled), button({ label: W.enable, kind: 'primary', onClick: () => save('meetings')(true) })) : '');
    }
    drawChips();
    here.off.push(state.subscribe('settings', drawChips), bus.on('meeting.updated', ({ meeting: m }) => {
      const at = rows.findIndex((x) => x.id === m.id);
      if (at < 0) rows = [m, ...rows];
      else rows[at] = { ...rows[at], ...m };
      draw();
    }));
    onReconnect(() => Promise.allSettled([load(), loadUpcoming()]));
    void loadUpcoming();
    void drawKept();
    await load();
  }

  // ---- one meeting: live, or afterwards ----
  async function oneMeeting(id) {
    el.append(spinner());
    let data;
    try {
      data = await api.meetings.get(id);
    } catch (e) {
      if (e?.status !== 404) throw e;
      if (alive()) el.replaceChildren(emptyState({ icon: 'mic', title: W.gone, text: W.goneText, actions: [button({ label: W.toList, href: '#/meetings' })] }));
      return;
    }
    if (!alive()) return;
    let m = data.meeting;
    let page = data.page || null;
    const segments = new Map((data.segments || []).map((s) => [s.id, s]));
    const files = ownFiles((fid) => api.files.blob(fid));
    here.destroy.push(files.free);
    const mine = () => (live && live.meeting?.id === id ? live : null);
    const sorted = () => {
      for (const s of mine()?.segments.values() || []) if (!segments.has(s.id)) segments.set(s.id, s);
      return [...segments.values()].sort((a, b) => a.t_start_ms - b.t_start_ms || (a.idx ?? 0) - (b.idx ?? 0));
    };
    const line = (s) => h('p', { style: { margin: '0 0 8px', overflowWrap: 'anywhere' } }, h('small', { style: { color: 'var(--mist)', marginInlineEnd: '8px' } }, timer(s.t_start_ms)), s.speaker ? h('b', null, `${s.speaker}: `) : null, s.text);
    const notes = h('div', { class: 'res', onClick: files.onClick });
    const drawNotes = () => notes.replaceChildren(page?.content_md?.trim() ? renderMarkdown(page.content_md, { fileUrl: files.url }) : h('p', { class: 'txt', style: { margin: '0' } }, W.notesEmpty));
    const openPage = () => (page && !page.trashed_at ? button({ label: W.openPage, icon: 'file', href: `#/pages/${encodeURIComponent(page.id)}` }) : null);
    let redraw = () => {};
    let screen = '';
    const back = () => h('p', null, h('a', { class: 'b q0', href: '#/meetings' }, icon('back'), W.toList));
    drawNotes();
    draw();

    function take(next) {
      m = { ...m, ...next };
      if (m.status !== 'listening') void mine()?.stopped(m.status);
      draw();
    }
    function draw() {
      if (!alive()) return;
      const next = m.status === 'listening' ? 'live' : 'past';
      if (next === 'live' && screen === 'live') return void redraw();
      screen = next;
      el.replaceChildren(next === 'live' ? liveScreen() : pastScreen());
      return undefined;
    }
    let pageTurn = 0;
    const loadPage = async () => {
      const turn = (pageTurn += 1);
      const answer = await api.pages.get(m.page_id);
      if (!alive() || turn !== pageTurn) return;
      page = answer.page;
      drawNotes();
    };
    const reload = async () => {
      const fresh = await api.meetings.get(id);
      if (!alive()) return;
      page = fresh.page || page;
      for (const s of fresh.segments || []) segments.set(s.id, s);
      drawNotes();
      take(fresh.meeting);
      redraw();
    };
    here.off.push(
      bus.on('meeting.updated', (e) => { if (e.meeting?.id === id) { const was = m.status; take(e.meeting); if (was !== m.status) void reload().catch(() => {}); } }),
      bus.on('meeting.segment', (e) => { if (e.meeting_id === id) { segments.set(e.segment.id, e.segment); redraw(); } }),
      bus.on('page.updated', (e) => { if (e.page_id === m.page_id) void loadPage().catch(() => {}); }));
    onReconnect(reload);

    // -- while it goes on --
    function liveScreen() {
      const face = hero({ look: lookOf(state.get('agent')), class: 'hh', state: 'hear' });
      const stage = h('div', { class: 'ps' }, face);
      const time = h('b', { style: { fontSize: '34px', fontVariantNumeric: 'tabular-nums' }, role: 'timer' });
      const mood = h('p', { class: 'st', role: 'status', style: { margin: '2px auto 0', textAlign: 'center' } });
      const buttons = h('div', { class: 'btns', style: { justifyContent: 'center' } });
      const alarm = h('div', { 'aria-live': 'polite' });
      const said = h('div', { class: 'card', role: 'log', tabindex: '0', 'aria-label': W.transcript, style: { maxHeight: '46vh', overflowY: 'auto' } });
      const simBox = h('div');
      let shown = -1;
      let key = '';
      const cancel = async () => {
        if (!(await ctx.confirm({ title: W.cancelTitle, text: W.cancelText, ok: W.cancel, danger: true }))) return;
        const l = mine();
        take(l ? await l.cancel() : (await api.meetings.cancel(id)).meeting);
        await sounds.forget(id);
        ctx.toast(W.cancelled);
      };
      const stop = async () => {
        const l = mine();
        if (!l) await sendLeft(api, await leftOf(id)); // what a closed page left behind belongs to the notes too
        const meeting = l ? await l.finish() : (await api.meetings.stop(id)).meeting;
        if (!meeting) return;
        sound(ctx, false);
        ctx.toast(W.stopped);
        take(meeting);
      };
      /** Listening again after a break, or in another window: the consent was given for this same meeting. */
      const listenHere = async () => {
        if (live && !mine()) return ctx.toast(W.busy, 'error');
        const l = live ?? createLive(ctx);
        const from = Math.round(offsetNow(m, sorted()));
        const source = ['mic', 'mic_system'].includes(m.source) ? m.source : 'mic';
        const fresh = l !== live;
        live = l;
        if (fresh) here.off.push(l.watch(() => redraw()));
        try {
          await l.listen(source, from);
        } catch (e) {
          if (fresh) await l.close();
          throw e;
        }
        if (fresh) l.begin(m);
        return undefined;
      };
      redraw = () => {
        if (!alive() || screen !== 'live') return;
        const l = mine();
        const now = !l ? 'away' : l.status === 'stopping' ? 'stopping' : l.paused ? 'paused' : l.listening ? 'live' : typed ? 'typed' : 'broken';
        mood.textContent = { away: W.notHere, stopping: l?.waiting ? W.finishing(l.waiting) : W.stopping, paused: W.paused, live: W.live, typed: W.live, broken: W.interrupted }[now];
        stage.classList.toggle('hear', now === 'live');
        face.setState(now === 'live' || now === 'typed' ? 'hear' : 'idle');
        if (key !== now) {
          key = now;
          buttons.replaceChildren(...[
            now === 'live' ? button({ label: W.pause, icon: 'pause', onClick: () => l.pause() }) : null,
            now === 'paused' ? button({ label: W.resume, icon: 'play', kind: 'primary', onClick: () => l.resume() }) : null,
            now === 'broken' ? button({ label: W.listenAgain, icon: 'mic', kind: 'primary', onClick: listenHere }) : null,
            now === 'away' && canRecord() ? button({ label: W.listenHere, icon: 'mic', kind: 'primary', onClick: listenHere }) : null,
            now === 'stopping' ? button({ label: W.leaveUnsent, kind: 'danger', onClick: async () => { if (await ctx.confirm({ title: W.leaveUnsent, text: W.leaveUnsentText(l.waiting), ok: W.leaveUnsent, danger: true })) l.drop(); } })
              : button({ label: W.stop, icon: 'stop', kind: now === 'live' || now === 'typed' ? 'primary' : 'plain', onClick: stop }),
            now !== 'stopping' && l?.join_url ? joinLink(l.join_url, W.join) : null,
            now === 'stopping' ? null : button({ label: W.cancel, kind: 'quiet', onClick: cancel }),
          ].filter(Boolean));
        }
        const waiting = l && (l.waiting > 1 || (l.waiting && (l.stuck || state.get('connection') !== 'online'))) ? W.waiting(l.waiting) : '';
        const words = [waiting, l?.lost ? W.lost(l.lost) : ''].filter(Boolean).join(' ');
        if (alarm.dataset.words !== words) {
          alarm.dataset.words = words;
          alarm.replaceChildren(words ? h('div', { class: 'ban warn', style: { margin: '0 0 12px' } }, icon('warn'), h('span', null, words)) : '');
        }
        const all = sorted();
        if (all.length !== shown) {
          const atEnd = said.scrollHeight - said.scrollTop - said.clientHeight < 60;
          shown = all.length;
          said.replaceChildren(...(all.length ? all.map(line) : [h('p', { class: 'txt', style: { margin: '0' } }, W.transcriptEmpty)]));
          if (atEnd) said.scrollTop = said.scrollHeight;
        }
      };
      let typed = false;
      void isSim(ctx).then((sim) => {
        if (!sim || !alive() || screen !== 'live') return;
        typed = true;
        const text = keptField(`sim:${id}`, { label: W.simText, multiline: true, rows: 2, maxlength: 2000 });
        simBox.replaceChildren(h('div', { class: 'card' }, h('p', { class: 'note', style: { marginTop: '0' } }, W.sim), text, button({ label: W.simSend, icon: 'plus', onClick: () => {
          const words = text.input.value.trim();
          const l = mine();
          if (!words || !l) return;
          l.add(silence(), Math.round(Math.max(l.elapsed, offsetNow(m, sorted()))), words);
          text.sent();
        } })));
        simBox.hidden = !mine();
        redraw();
      });
      const tick = setInterval(() => { time.textContent = timer(mine()?.elapsed || Date.now() - Date.parse(m.started_at || m.created_at)); }, 500);
      tick?.unref?.();
      here.destroy.push(() => clearInterval(tick));
      time.textContent = timer(mine()?.elapsed || Date.now() - Date.parse(m.started_at || m.created_at));
      const l = mine();
      if (l) here.off.push(l.watch(() => redraw()));
      const out = h('div', null, back(), h('h1', { class: 'ttl', style: { textAlign: 'center', marginBottom: '4px' } }, m.title),
        h('div', { style: { textAlign: 'center' } }, stage, time, mood, buttons), h('div', { style: { height: '16px' } }), alarm,
        h('div', { class: 'cols' }, h('div', null, h('h2', { class: 'sec' }, W.transcript), said, simBox, askBox()),
          h('div', null, h('div', { class: 'kt', style: { marginBottom: '8px' } }, h('span', null, h('h2', { class: 'sec', style: { margin: '0 10px' } }, W.notes)), openPage()), notes)));
      redraw();
      return out;
    }

    /** Private questions during the meeting: the answers come in the meeting's own side conversation. */
    function askBox() {
      const cid = m.conversation_id;
      const talk = h('div', { role: 'log', 'aria-live': 'polite', 'aria-label': W.ask });
      const thinking = h('div');
      const question = keptField(`ask:${id}`, { label: W.ask, hint: W.askHint, placeholder: W.askPlaceholder, multiline: true, rows: 2, maxlength: 4000 });
      let messages = [];
      const wordsOf = (x) => x.text || (Array.isArray(x.content) ? x.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n') : '');
      const put = (x) => {
        if (!['user', 'assistant'].includes(x.role) || !wordsOf(x)) return;
        messages = [...messages.filter((y) => y.id !== x.id), x].sort((a, b) => (a.seq ?? 1e9) - (b.seq ?? 1e9));
        talk.replaceChildren(...messages.slice(-20).map((y) => h('div', { class: y.role === 'user' ? 'quote0' : 'res', style: { margin: '0 0 8px' } }, y.role === 'user' ? wordsOf(y) : renderMarkdown(wordsOf(y), { fileUrl: files.url }))));
      };
      const load = async () => { for (const x of (await api.conversations.messages(cid, { limit: 30 })).items) put(x); };
      if (cid) {
        void load().catch(() => {});
        here.off.push(bus.on('message.done', (e) => {
          if (e.conversation_id !== cid) return;
          put(e.message);
          if (e.message?.role === 'assistant') thinking.replaceChildren();
        }),
          bus.on('run.started', (e) => { if (e.conversation_id === cid) thinking.replaceChildren(spinner({ label: W.thinking })); }),
          bus.on('run.done', () => { thinking.replaceChildren(); void load().catch(() => {}); }));
      }
      const ask = async () => {
        const text = question.input.value.trim();
        question.setError(text ? '' : C.common.form.required);
        if (!text) return;
        thinking.replaceChildren(spinner({ label: W.thinking })); // before sending: the answer may come ahead of the reply to the request
        try {
          await api.meetings.ask(id, text);
        } catch (e) {
          thinking.replaceChildren();
          question.setError(errorText(e)); // the question stays
          return;
        }
        question.sent();
        void load().catch(() => {});
      };
      question.input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); void ask(); } });
      return h('div', null, talk, thinking, h('div', { class: 'card' }, question, h('div', { class: 'btns', style: { marginTop: '0' } }, button({ label: W.send, icon: 'send', kind: 'primary', onClick: ask }), cid ? button({ label: W.openTalk, kind: 'quiet', href: `#/chat/${encodeURIComponent(cid)}` }) : null)));
    }

    // -- afterwards --
    function pastScreen() {
      redraw = () => {};
      const all = sorted();
      const items = m.action_items || [];
      const busy = m.status === 'processing';
      const remove = (part, title, text, label) => async () => {
        if (!(await ctx.confirm({ title, text, ok: label, danger: true }))) return;
        await api.meetings.remove(id, part);
        if (part !== 'transcript') await sounds.forget(id);
        ctx.toast(W.removed);
        if (part === 'all') { ctx.navigate('#/meetings'); return; }
        if (part === 'transcript') segments.clear();
        if (part === 'audio') m = { ...m, audio_file_id: null, audio_delete_at: null };
        draw();
      };
      const rename = () => {
        const name = field({ label: W.name, value: m.title, maxlength: 300 });
        here.windows.push(sheet({ title: W.rename, content: name, actions: [{ label: A.cancel }, { label: A.save, kind: 'primary', onClick: async () => { const { meeting } = await api.meetings.update(id, { title: name.input.value.trim() || m.title }); take(meeting); } }] }));
      };
      return h('div', null, back(), h('div', { class: 'kt', style: { flexWrap: 'wrap' } }, h('span', null, h('h1', { class: 'ttl', style: { marginBottom: '0', overflowWrap: 'anywhere' } }, m.title), h('small', null, [dateTime(m.started_at || m.created_at, { tz }), m.ended_at && m.started_at && timer(Date.parse(m.ended_at) - Date.parse(m.started_at))].filter(Boolean).join(' · '))), badge({ text: own(W.status, m.status) || '', kind: own(STATUS_KIND, m.status) })),
        h('div', { class: 'btns', style: { margin: '10px 0 14px' } }, openPage(),
          page && !page.trashed_at ? button({ label: W.share, icon: 'share', onClick: async () => { const answer = await api.pages.get(page.id); if (alive()) here.windows.push(shareSheet({ ctx, page: answer.page, shares: answer.shares })); } }) : null, button({ label: W.rename, icon: 'pen', kind: 'quiet', onClick: rename })),
        busy ? h('p', { class: 'txt' }, spinner({ label: W.stopped })) : null, m.status === 'failed' ? h('div', { class: 'ban warn', style: { marginBottom: '12px' } }, icon('warn'), h('span', null, W.failedText)) : null,
        h('div', { class: 'cols' }, h('div', null,
          h('h2', { class: 'sec' }, W.summary), h('div', { class: 'res', onClick: files.onClick }, m.summary ? renderMarkdown(m.summary, { fileUrl: files.url }) : h('p', { class: 'txt', style: { margin: '0' } }, W.noSummary)),
          h('h2', { class: 'sec' }, W.actions), items.length ? h('div', { class: 'grp', style: { marginBottom: '14px' } }, items.map((a) => h('div', { class: 'row s', style: { flexWrap: 'wrap' } }, icon('check'), h('span', { style: { flex: '1 1 190px', whiteSpace: 'normal' } }, h('b', { style: { overflowWrap: 'anywhere', whiteSpace: 'normal' } }, a.text), h('small', null, [a.owner, a.due && W.due(/^\d{4}-\d\d-\d\d/.test(a.due) ? dayLabel(a.due, { tz }) : a.due)].filter(Boolean).join(' · '))),
            a.task_id ? button({ label: W.toTask, kind: 'quiet', href: `#/tasks/${encodeURIComponent(a.task_id)}` }) : a.followup_id ? button({ label: W.hasReminder, icon: 'bell', kind: 'quiet', href: '#/schedule' }) : null))) : h('p', { class: 'txt' }, W.noActions),
          h('details', { class: 'grp', style: { marginBottom: '14px' } }, h('summary', { class: 'row' }, icon('list'), h('span', null, h('b', null, W.transcriptPast)), icon('chev')), h('div', { class: 'ab' }, all.length ? all.map(line) : h('p', { class: 'txt' }, W.transcriptNone)))),
        h('div', null, h('h2', { class: 'sec' }, W.notes), notes, m.audio_file_id && m.audio_delete_at ? h('p', { class: 'txt' }, W.audioUntil(dateTime(m.audio_delete_at, { tz }))) : null,
          busy ? null : h('div', { class: 'btns' }, m.audio_file_id ? button({ label: W.removeAudio, kind: 'danger', onClick: remove('audio', W.removeAudioTitle, W.removeAudioText, W.removeAudio) }) : null,
            all.length ? button({ label: W.removeTranscript, kind: 'danger', onClick: remove('transcript', W.removeTranscriptTitle, W.removeTranscriptText, W.removeTranscript) }) : null,
            button({ label: W.removeAll, icon: 'bin', kind: 'danger', onClick: remove('all', W.removeAllTitle, W.removeAllText, W.removeAll) })))));
    }
  }
}

export function unmount() {
  const old = current;
  current = null;
  old?.off.forEach((fn) => fn());
  old?.windows.forEach((w) => w.close());
  old?.destroy.forEach((fn) => fn());
  if (old?.id && live && live.meeting?.id === old.id && live.listening) toast({ text: W.goesOn });
}
