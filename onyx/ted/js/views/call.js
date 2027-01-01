// Voice call: the browser listens and reads aloud; every utterance is an ordinary message (via 'voice') in the main conversation.
// The answer is read sentence by sentence while it is still being written, and can be interrupted at any moment.
// The call lives outside its screen: it goes on while the owner looks elsewhere, and ends with "end call", at sign-out or with the page.
import { T } from '../texts/chat.js';
import { T as C } from '../texts/common.js';
import { Live, hero, lookOf } from '../avatar.js';
import { h } from '../ui/components.js';
import { icon } from '../ui/icons.js';
import { canDictate, canSpeak, createDictation, createSpeaker } from '../ui/voice.js';
import { now as ready } from '../caps.js';
import { outboxOf } from './chat.js';

const W = T.chat.callView;
const OVER = ['done', 'failed', 'stopped'];
/** The one call of this window. @type {{root:HTMLElement, state:object, end:()=>void}|null} */
let talk = null;

/** How much of the text can be read now: whole sentences, never half a code block. @returns {number} end position */
export function readyToSay(text, from) {
  let end = from;
  for (const m of text.slice(from).matchAll(/[.!?…]+(?=\s)|\n+/g)) {
    const at = from + m.index + m[0].length;
    if ((text.slice(from, at).match(/```/g) || []).length % 2 === 0) end = at;
  }
  return end;
}

export async function mount(el, params, ctx) {
  if (talk && talk.state !== ctx.state) talk.end();
  const fresh = !talk;
  talk ??= startCall(ctx);
  el.append(talk.root);
  if (fresh) await talk.begin();
  else Live.redraw();
}

/** Leaving the screen only hides the call. */
export function unmount() {
  talk?.root.remove();
}

function startCall(ctx) {
  const { api, state, bus } = ctx;
  const id = state.get('agent')?.main_conversation_id;
  const outbox = outboxOf(ctx);
  const name = state.get('agent')?.name || C.common.app;
  let dead = false;
  let wantMic = canDictate();
  let typing = !canDictate();
  let resting = false; // we stopped the microphone ourselves
  let asked = false; // only what answers this call is read aloud
  let current = null; // {id, text, said}
  const muted = new Set();
  const queue = [];
  let talking = false;
  const runs = new Set();
  const off = [];

  const face = hero({ look: lookOf(state.get('agent')), class: 'hh', label: name });
  const stage = h('div', { class: 'ps' }, face);
  const title = h('h2', { role: 'status' });
  const mineLine = h('p');
  const answer = h('p', { 'aria-live': 'polite' });
  const captions = h('div', { class: 'ct', tabindex: '0' }, mineLine, answer);
  const notice = h('p', { class: 'note', role: 'status', hidden: true });
  const input = h('textarea', { class: 'q', rows: 1, 'aria-label': W.write, placeholder: W.say, maxlength: 20000, enterkeyhint: 'send' });
  const send = h('button', { class: 'ib go', type: 'submit', 'aria-label': T.chat.send }, icon('send'));
  const form = h('form', { class: 'cmp', onSubmit: (e) => { e.preventDefault(); typed(); } }, h('div', { class: 'box' }, input, send));
  const round = (name_, label, cls, onClick) => h('button', { type: 'button', class: cls, 'aria-label': label, title: label, onClick }, icon(name_));
  const mic = round('mic', W.mic, '', () => { if (talking) hush(); wantMic = !wantMic; hear(); });
  const pen = round('pen', W.write, '', () => { typing = !typing; draw(); if (typing) input.focus(); });
  const hushButton = round('stop', W.interrupt, '', hush);
  const hide = round('back', W.hide, '', () => ctx.navigate('#/chat'));
  const close = round('x', W.close, 'x', () => { end(); ctx.navigate('#/chat'); });
  const root = h('div', { class: 'cw' }, title, stage, captions, notice, form, h('div', { class: 'cb' }, hide, mic, hushButton, pen, close));
  stage.addEventListener('click', () => { if (talking) hush(); });
  input.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
    e.preventDefault();
    typed();
  });

  const say = (text, link) => {
    notice.replaceChildren(...[text, link].filter(Boolean));
    notice.hidden = !text;
  };
  const speaker = createSpeaker();
  const dictation = createDictation({
    continuous: true,
    onInterim: (text) => { if (text) mineLine.textContent = text; },
    onFinal: (text) => utter(text),
    onState: (on) => {
      state.set('listening', on);
      if (!on && !resting && !talking) wantMic = false; // the browser gave up by itself
      resting = false;
      draw();
    },
    onError: (text) => { wantMic = false; typing = true; say(text); draw(); },
  });

  /** The microphone rests while Kapka speaks, or she would answer herself. */
  function hear() {
    if (dead) return;
    const on = wantMic && !talking;
    if (on && !dictation.on) {
      resting = false;
      dictation.start();
    }
    if (!on && dictation.on) {
      resting = true;
      dictation.stop();
    }
    draw();
  }
  function draw() {
    if (dead) return;
    const mood = talking ? 'talk' : runs.size || waitingForServer() ? 'think' : dictation.on ? 'hear' : 'idle';
    title.textContent = mood === 'idle' && typing ? W.typing : W[mood];
    face.setState({ talk: 'talk', think: 'work', hear: 'hear', idle: 'idle' }[mood]);
    stage.classList.toggle('hear', mood === 'hear');
    mic.hidden = !canDictate();
    mic.classList.toggle('on', wantMic);
    mic.setAttribute('aria-pressed', String(wantMic));
    mic.setAttribute('aria-label', wantMic ? W.micOff : W.mic);
    hushButton.hidden = !talking;
    pen.classList.toggle('on', typing);
    pen.setAttribute('aria-pressed', String(typing));
    form.hidden = !typing;
  }
  const waitingForServer = () => outbox.of(id).some((x) => x.state !== 'failed');

  function typed() {
    const text = input.value.trim();
    if (!text) return;
    input.value = '';
    utter(text);
  }
  function utter(text) {
    hush();
    asked = true;
    say('');
    mineLine.textContent = `${W.you}: ${text}`;
    answer.textContent = '';
    outbox.add({ conversation_id: id, text, via: 'voice' });
    draw();
  }
  /** Stops the reading, not the work. */
  function hush() {
    if (current) muted.add(current.id);
    queue.length = 0;
    speaker.stop();
  }
  async function pump() {
    if (talking || !queue.length) return;
    talking = true;
    hear();
    while (queue.length && !dead) {
      const ok = await speaker.speak(queue.shift());
      if (!ok && queue.length === 0) break;
    }
    talking = false;
    hear();
  }
  function read(all) {
    const end = all ? current.text.length : readyToSay(current.text, current.said);
    const part = current.text.slice(current.said, end).trim();
    current.said = end;
    if (!part || muted.has(current.id) || !canSpeak()) return;
    queue.push(part);
    void pump();
  }
  const take = (messageId) => {
    if (current?.id !== messageId) current = { id: messageId, text: '', said: 0 };
    return current;
  };
  const mine = (d) => d?.conversation_id === id && asked;
  const show = () => {
    answer.textContent = current.text;
    captions.scrollTop = captions.scrollHeight;
  };
  const on = (type, fn) => off.push(bus.on(type, fn));
  on('message.delta', (d) => {
    if (!mine(d) || typeof d.text !== 'string') return;
    take(d.message_id).text += d.text;
    show();
    read(false);
  });
  on('message.done', (d) => {
    const msg = d.message;
    if (!mine({ conversation_id: d.conversation_id || msg?.conversation_id }) || msg?.role !== 'assistant' || msg.hidden || !msg.text) return;
    const known = take(msg.id);
    // pieces can be lost with the connection: the final text is the true one
    if (!msg.text.startsWith(known.text.slice(0, known.said))) known.said = msg.text.length;
    known.text = msg.text;
    show();
    read(true);
  });
  on('run.started', (d) => { if (d.conversation_id === id) { runs.add(d.run_id); draw(); } });
  const ended = (d) => {
    if (!runs.has(d.run_id)) return;
    if (OVER.includes(d.status) || d.status?.startsWith('waiting_')) runs.delete(d.run_id);
    if (d.status === 'failed' && asked) say(W.failed);
    draw();
  };
  on('run.status', (d) => { if (d.status === 'running' && d.conversation_id === id) runs.add(d.run_id); ended(d); });
  on('run.done', ended);
  const needsYou = (d) => {
    if ((d.approval || d.request)?.conversation_id === id) say(W.waiting, h('a', { href: '#/chat' }, ` ${W.toChat}`));
  };
  on('approval.created', needsYou);
  on('signin.requested', needsYou);
  off.push(outbox.listen((item, result) => {
    if (item.conversation_id !== id) return;
    if (item.over) {
      if (result?.run) runs.add(result.run.id);
    } else if (item.state === 'waiting') say(W.lost);
    else if (item.state === 'failed' && item.via === 'voice') {
      // the words come back into the box; nothing said is lost
      typing = true;
      input.value = [item.text, input.value].filter(Boolean).join('\n');
      say(`${W.sendFailed} ${item.error}`);
      queueMicrotask(() => outbox.drop(item));
    }
    draw();
  }));
  off.push(state.subscribe('connection', (s) => {
    if (s === 'offline') say(W.lost);
    else if (s === 'online' && notice.textContent === W.lost) say('');
  }));

  function end() {
    if (dead) return;
    dead = true;
    if (talk?.root === root) talk = null;
    root.remove();
    state.set('call', null);
    off.forEach((fn) => fn());
    queue.length = 0;
    speaker.stop();
    dictation.stop();
    state.set('listening', false);
  }
  off.push(bus.on('signed.out', end));

  const hasVoice = () => Boolean(ready('tts')) || canSpeak() && speechSynthesis.getVoices().some((v) => /^bg/i.test(v.lang));
  if (!canDictate()) say(C.common.voice.unsupported);
  else if (!canSpeak()) say(W.noVoice);
  else if (!hasVoice()) {
    const check = () => { if (!dead && speechSynthesis.getVoices().length && !hasVoice() && notice.hidden) say(W.noVoice); };
    globalThis.speechSynthesis?.addEventListener?.('voiceschanged', check, { once: true });
    check();
  }
  state.set('call', { end }); // the shell shows that the call goes on, with a button to end it
  return {
    root, state, end,
    async begin() {
      draw();
      Live.redraw();
      // the greeting is ready at once: nobody is asked for it, neither the server nor the model
      const hello = W.hello(state.get('profile')?.display_name?.trim() || '');
      answer.textContent = hello;
      if (canSpeak()) {
        queue.push(hello);
        void pump();
      } else hear();
      const phone = (await api.channels.list().catch(() => ({ items: [] }))).items.find((c) => c.kind === 'phone' && c.status === 'active' && c.address);
      if (phone && !dead) stage.after(h('p', { class: 'note' }, W.phone(phone.address)));
    },
  };
}
