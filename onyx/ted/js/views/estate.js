// Имоти: примерният списък на агенцията и трите калкулатора. Смята на място, нищо не се праща.
import { badge, button, card, field, h, select, toggle } from '../ui/components.js';
import { calculate, eur, SAMPLE_NOTE, searchProperties } from '../../engine/estate/estate.mjs';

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
  const list = h('div', { class: 'toolcards' });
  const count = h('p', { class: 'txt', role: 'status' });
  const ask = (text) => { ctx.state.set('draftText', text); ctx.navigate('#/chat'); };
  const show = () => {
    const items = searchProperties({ text: words.input.value, rooms: Number(rooms.input.value) || undefined, max_price: toNumber(price.input.value) });
    count.textContent = items.length ? `Намерени: ${items.length}` : 'Няма имот по тези условия.';
    list.replaceChildren(...items.map((p) => h('div', { class: 'card prop' },
      h('img', { src: new URL(`../../img/${p.img}.webp`, import.meta.url).href, alt: `Примерна снимка: ${p.title}`, loading: 'lazy' }),
      h('b', null, p.title), h('p', { class: 'txt', style: { margin: '4px 0' } }, `${p.id} · ${p.city} · ${p.rooms} стаи · ${p.area} кв. м`), h('strong', null, eur(p.price)),
      h('div', { class: 'btns' }, button({ label: 'Питай Тед', icon: 'chat', onClick: () => ask(`Направи описание за обява на имот ${p.id} (${p.title}).`) }))))); 
  };
  const words = field({ label: 'Търси по име, град или номер', onInput: () => show() });
  const price = field({ label: 'Цена до, €', inputmode: 'decimal', onInput: () => show() });
  const rooms = select({ label: 'Стаи', options: [{ value: '', label: 'Всички' }, { value: '2', label: '2' }, { value: '3', label: '3' }, { value: '5', label: '5' }], value: '', onChange: () => show() });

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
  el.append(h('div', null, h('h1', { class: 'ttl' }, 'Имоти'), h('p', { class: 'txt' }, badge({ text: 'примерни', kind: 'warn' }), ` ${SAMPLE_NOTE}`),
    h('div', { class: 'card' }, words, h('div', { class: 'f2' }, price, rooms)), count, list,
    h('h2', { class: 'sec', style: { fontSize: '20px', marginTop: '24px' } }, 'Калкулатори'), h('div', { class: 'gg' }, Object.entries(CALCS).map(calc))));
  show();
}
export function unmount() {}
