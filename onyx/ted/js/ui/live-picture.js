// The small live picture of the browser Kapka works in, shown in the conversation while it works. A press opens it large.
// While the owner drives, or a sign-in is being filled, the server sends no pictures, and the old one is hidden here too.
import { T } from '../texts/chat.js';
import { button, h, sheet } from './components.js';
import { icon } from './icons.js';
import { clock } from './time.js';

const W = T.chat.livePicture;
const hostOf = (url) => {
  try {
    const u = new URL(url);
    return /^https?:$/.test(u.protocol) ? u.host : '';
  } catch {
    return '';
  }
};

/**
 * @param {{api:object, agentName:string, tz?:string, onShow?:()=>void}} o
 * @returns {HTMLElement} el.show({computer_id, file_id, url, title, at}), el.setLive(bool), el.setPrivate(bool), el.destroy(); el.computer
 */
export function livePicture({ api, agentName, tz, onShow }) {
  const img = h('img', { alt: '', style: { display: 'block', width: '100%', borderRadius: '12px', aspectRatio: '16 / 10', objectFit: 'cover', objectPosition: 'top', background: '#2f0811' } });
  const title = h('b');
  const sub = h('small', { style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', display: 'block' } });
  const pill = h('span', { class: 'pill run' }, W.live);
  const big = h('img', { alt: '', style: { display: 'block', width: '100%', borderRadius: '12px' } });
  let now = null;
  let address = null;
  let turn = 0;
  let dead = false;
  let window_ = null;
  let hidden = false;
  const open = () => {
    if (!now || hidden) return;
    const more = button({ label: W.open, icon: 'pc', kind: 'primary', href: `#/computer/${encodeURIComponent(now.computer_id)}`, onClick: () => window_?.close() });
    window_ = sheet({ title: W.title(agentName), wide: true, content: [big, h('div', { class: 'btns' }, more)], onClose: () => { window_ = null; } });
  };
  const picture = h('button', { type: 'button', 'aria-label': W.enlarge, title: W.enlarge, style: { display: 'block', width: '100%', padding: '0' }, onClick: open }, img);
  const cover = h('p', { class: 'txt', hidden: true, style: { margin: '6px 0 0' } }, W.private);
  const el = h('article', { class: 'lv0', style: { maxWidth: '330px' }, 'aria-label': W.title(agentName) }, picture, cover, h('div', { class: 'kt', style: { marginTop: '9px' } }, icon('pc'), h('span', { style: { minWidth: '0' } }, title, sub), pill));
  function words() {
    title.textContent = now?.title ? String(now.title).slice(0, 120) : W.title(agentName);
    sub.textContent = [hostOf(now?.url), now?.at && clock(now.at, tz)].filter(Boolean).join(', ');
    img.setAttribute('alt', W.alt(title.textContent));
    big.setAttribute('alt', W.alt(title.textContent));
  }
  Object.defineProperty(el, 'computer', { get: () => now?.computer_id });
  el.show = async (shot) => {
    const mine = (turn += 1);
    let blob;
    try {
      blob = await api.files.blob(shot.file_id);
    } catch {
      return; // a newer picture has already replaced it, or there is no connection: the next one comes with the next step
    }
    if (dead || mine !== turn) return;
    const old = address;
    address = URL.createObjectURL(blob);
    img.setAttribute('src', address);
    big.setAttribute('src', address);
    if (old) URL.revokeObjectURL(old);
    now = { ...now, ...Object.fromEntries(Object.entries(shot).filter(([, v]) => v !== undefined && v !== null)) };
    words();
    onShow?.();
  };
  el.setLive = (on) => {
    pill.className = on ? 'pill run' : 'pill';
    pill.textContent = on ? W.live : W.last;
  };
  el.setPrivate = (on) => {
    hidden = on;
    picture.hidden = on;
    cover.hidden = !on;
    if (on) {
      turn += 1; // a picture that is on its way is not shown any more
      window_?.close();
    }
  };
  el.destroy = () => { dead = true; if (address) URL.revokeObjectURL(address); };
  words();
  return el;
}
