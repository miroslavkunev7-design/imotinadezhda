// Имоти: истинските имоти от CRM и трите калкулатора. Смята на място.
import { badge, button, card, field, h, select, toggle } from '../ui/components.js';
import { crmNotice } from '../ui/crm-door.js';
import { crm, crmState } from '../crm.js';
import { calculate, eur } from '../../engine/estate/estate.mjs';
import { search } from '../../engine/crm/logic.mjs';

let current = null;

const CALCS = {
  mortgage: ['Ипотека', [['principal', 'Сума на кредита, €'], ['annual_rate_percent', 'Годишна лихва, %'], ['years', 'Срок, години']]],
  commission: ['Комисионна', [['price', 'Цена на имота, €'], ['percent', 'Процент, %']]],
  yield: ['Доходност от наем', [['price', 'Цена на имота, €'], ['monthly_rent', 'Наем на месец, €'], ['annual_costs', 'Разходи на година, € (по желание)']]],
};
/** „118 000,50“ → 118000.5; празно или неясно → undefined, никога нула */
export function toNumber(text) {
  const clean = String(text ?? '').replace(/[\s\u00a0\u202f€%]/g, '').replace(',', '.');
  return /^-?\d+(\.\d+)?$/.test(clean) ? Number(clean) : undefined;
}

export function mount(el, params, ctx) {
  const here = { off: [], pictures: [] };
  current = here;
  const list = h('div', { class: 'toolcards' });
  const count = h('p', { class: 'txt', role: 'status' });
  const ask = (text) => { ctx.state.set('draftText', text); ctx.navigate('#/chat'); };
  let all = null;
  let run = 0;

  /** Снимките са в затворена папка: свалят се с входа на собственика, когато картата се види. */
  const seen = new IntersectionObserver((entries) => {
    for (const { isIntersecting, target } of entries) if (isIntersecting) {
      seen.unobserve(target);
      crm.photoOf(target.dataset.path).then((bytes) => {
        if (current !== here) return;
        const url = URL.createObjectURL(new Blob([bytes]));
        here.pictures.push(url);
        target.src = url;
      }).catch(() => target.classList.add('none'));
    }
  }, { rootMargin: '200px' });
  here.off.push(() => seen.disconnect());
  const picture = (p) => {
    const path = (p.pics ?? [])[0];
    const img = h('img', { alt: path ? `Снимка: ${p.title}` : 'Няма снимка', src: new URL('../../img/ph_facade.webp', import.meta.url).href, loading: 'lazy', ...(path ? {} : { class: 'none' }) });
    if (path) { img.dataset.path = path; seen.observe(img); }
    return img;
  };
  const facts = (p) => [p.code, p.city, p.hood, p.rooms && `${p.rooms} стаи`, p.area && `${p.area} кв. м`].filter(Boolean).join(' · ');
  const show = () => {
    if (!all) return;
    const where = [rooms.input.value && `rooms = ${rooms.input.value}`, toNumber(price.input.value) !== undefined && `price <= ${toNumber(price.input.value)}`].filter(Boolean);
    const { rows, total } = search('property', all, { text: words.input.value, where });
    count.textContent = total ? `Намерени: ${total}${total > 60 ? '. Показани са първите 60, стесни търсенето.' : ''}` : 'Няма имот по тези условия.';
    list.replaceChildren(...rows.slice(0, 60).map((p) => h('div', { class: 'card prop' }, picture(p), h('b', null, p.title || 'Без заглавие'), h('p', { class: 'txt', style: { margin: '4px 0' } }, facts(p)),
      h('p', { style: { margin: '4px 0' } }, h('strong', null, p.price ? eur(Number(p.price)) : 'без цена'), ' ', badge({ text: p.stage || p.status || 'Чернова', kind: p.status === 'Публикуван' ? 'done' : 'plain' })),
      h('div', { class: 'btns' }, button({ label: 'Питай Тед', icon: 'chat', onClick: () => ask(`Имот ${p.code || p.id} (${p.title}): `) })))));
  };
  async function load() {
    const mine = ++run;
    if (crmState() !== 'ready') {
      all = null;
      count.textContent = '';
      list.replaceChildren(crmNotice(crmState()));
      return;
    }
    if (!all) { count.textContent = 'Зареждам имотите…'; list.replaceChildren(); }
    try {
      const rows = await crm.all('property');
      if (current !== here || mine !== run) return;
      all = rows;
      show();
    } catch (e) {
      if (current !== here || mine !== run) return;
      count.textContent = '';
      list.replaceChildren(h('div', { class: 'card', role: 'alert' }, h('p', { class: 'txt' }, e.userMessage || 'Имотите не се заредиха.'), h('div', { class: 'btns' }, button({ label: 'Опитай пак', onClick: () => void load() }))));
    }
  }
  here.off.push(ctx.state.subscribe('crm', () => void load()));
  const words = field({ label: 'Търси по име, град, код или собственик', onInput: () => show() });
  const price = field({ label: 'Цена до, €', inputmode: 'decimal', onInput: () => show() });
  const rooms = select({ label: 'Стаи', options: [{ value: '', label: 'Всички' }, ...[1, 2, 3, 4, 5].map((n) => ({ value: String(n), label: String(n) }))], value: '', onChange: () => show() });

  const calc = ([kind, [title, fields]]) => {
    const inputs = fields.map(([name, label]) => [name, field({ label, inputmode: 'decimal' })]);
    let vat = true;
    const out = h('div', { role: 'status' });
    const count_ = () => {
      try {
        const given = Object.fromEntries(inputs.map(([name, f]) => [name, toNumber(f.input.value)]).filter(([, v]) => v !== undefined));
        const { rows, formula } = calculate({ kind, with_vat: vat, ...given });
        out.replaceChildren(h('dl', { class: 'kv' }, rows.flatMap(([a, b]) => [h('dt', null, a), h('dd', null, h('b', null, b))])), h('p', { class: 'txt', style: { margin: '10px 0 0' } }, formula));
      } catch (e) {
        out.replaceChildren(h('p', { class: 'txt', role: 'alert' }, e.userMessage || 'Провери числата.'));
      }
    };
    return card({ title, icon: 'list', content: [h('form', { class: 'f', onSubmit: (e) => { e.preventDefault(); count_(); } }, inputs.map(([, f]) => f),
      kind === 'commission' ? toggle({ label: 'С ДДС 20 %', checked: true, onChange: (on) => { vat = on; } }) : null, button({ label: 'Сметни', kind: 'primary', type: 'submit' })), out] });
  };
  el.append(h('div', null, h('h1', { class: 'ttl' }, 'Имоти'), h('p', { class: 'txt' }, 'Направо от CRM. За промяна кажи на Тед.'),
    h('div', { class: 'card' }, words, h('div', { class: 'f2' }, price, rooms)), count, list,
    h('h2', { class: 'sec', style: { fontSize: '20px', marginTop: '24px' } }, 'Калкулатори'), h('div', { class: 'gg' }, Object.entries(CALCS).map(calc))));
  void load();
}
export function unmount() {
  const old = current;
  current = null;
  old?.off.forEach((fn) => fn());
  old?.pictures.forEach((url) => URL.revokeObjectURL(url));
}
