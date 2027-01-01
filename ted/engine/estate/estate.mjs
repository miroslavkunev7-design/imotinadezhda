// Точните сметки за имоти: кредит, комисионна, доходност.
import { KapkaError } from '../errors.mjs';

export const eur = (n) => `${new Intl.NumberFormat('bg-BG', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 }).format(n)} €`;
export const pct = (n) => `${String(Math.round(n * 100) / 100).replace('.', ',')} %`;
const r2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

/** Липсващото не е нула: казва се кое липсва. @returns {{title:string, rows:string[][], formula:string, result:object}} */
export function calculate(i) {
  const need = (names) => {
    const miss = Object.entries(names).filter(([key]) => typeof i[key] !== 'number' || !Number.isFinite(i[key])).map(([, word]) => word);
    const text = miss.length ? `Липсва: ${miss.join(', ')}.` : Object.keys(names).some((key) => i[key] < 0) ? 'Сумите, процентите и срокът не могат да са отрицателни.' : '';
    if (text) throw new KapkaError('bad_request', 'estate_calc: bad numbers', { userMessage: text });
  };
  const above = (key, word) => { if (!(i[key] > 0)) throw new KapkaError('bad_request', `estate_calc: ${key}`, { userMessage: `${word} трябва да е над нула.` }); };
  if (i.kind === 'mortgage') {
    need({ principal: 'сума на кредита', annual_rate_percent: 'годишна лихва', years: 'срок в години' });
    above('principal', 'Сумата');
    const n = Math.round(i.years * 12);
    if (n < 1) above('zero', 'Срокът');
    const r = i.annual_rate_percent / 100 / 12;
    const m = r === 0 ? i.principal / n : (i.principal * r) / (1 - (1 + r) ** -n);
    const result = { monthly_payment: r2(m), total_paid: r2(m * n), total_interest: r2(m * n - i.principal), payments: n };
    return { title: 'Ипотечен кредит с равни вноски', result, formula: 'вноска = P · r / (1 − (1 + r)^−n), r = годишна лихва / 12, n = брой вноски',
      rows: [['Сума', eur(i.principal)], ['Срок', `${n} вноски`], ['Годишна лихва', pct(i.annual_rate_percent)], ['Месечна вноска', eur(result.monthly_payment)], ['Общо платено', eur(result.total_paid)], ['Общо лихви', eur(result.total_interest)]] };
  }
  if (i.kind === 'commission') {
    need({ price: 'цена', percent: 'процент' });
    const net = r2((i.price * i.percent) / 100);
    const vat = i.with_vat === false ? 0 : r2(net * 0.2);
    return { title: 'Комисионна', result: { commission: net, vat, total: r2(net + vat) }, formula: `комисионна = цена × процент${vat ? '; ДДС = комисионна × 20 %' : ''}`,
      rows: [['Цена на имота', eur(i.price)], ['Процент', pct(i.percent)], ['Комисионна без ДДС', eur(net)], ['ДДС 20 %', i.with_vat === false ? 'не е включен' : eur(vat)], ['Общо', eur(r2(net + vat))]] };
  }
  need({ price: 'цена', monthly_rent: 'месечен наем' });
  above('price', 'Цената');
  const costs = typeof i.annual_costs === 'number' ? i.annual_costs : null;
  const gross = r2(((i.monthly_rent * 12) / i.price) * 100);
  const net = costs === null ? null : r2(((i.monthly_rent * 12 - costs) / i.price) * 100);
  return { title: 'Доходност от наем', result: { gross_percent: gross, net_percent: net, costs_given: costs !== null }, formula: 'брутна = наем × 12 / цена; нетна = (наем × 12 − разходи) / цена',
    rows: [['Цена', eur(i.price)], ['Наем на месец', eur(i.monthly_rent)], ['Годишни разходи', costs === null ? 'не са дадени' : eur(costs)], ['Брутна доходност', pct(gross)], ['Нетна доходност', net === null ? 'иска годишните разходи' : pct(net)]] };
}
