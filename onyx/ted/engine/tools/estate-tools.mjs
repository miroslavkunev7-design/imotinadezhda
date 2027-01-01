// Инструментите на агенцията: търсене в имотите и сметки. Нищо не излиза навън.
import { calculate, SAMPLE_NOTE, searchProperties } from '../estate/estate.mjs';
import { choice, flag, object, ownTool, resolved, str } from './owner-tools.mjs';

const number = (description) => ({ type: 'number', description });
const search = ownTool({
  name: 'estate_search',
  description: 'Look in the properties of the agency by words, town, rooms, price and area. The list holds SAMPLE data, the real CRM is not connected: always say so when you use it.',
  parallel: true, read_only_ok: true, action_class: 'read',
  input_schema: object({ text: str('Words from the title, or the number of the property.', 200), city: str('Town.', 80), rooms: number('Exact number of rooms: a two-room flat (двустаен) is 2, a three-room flat (тристаен) is 3.'), max_price: number('Highest price in euro.'), min_area: number('Smallest area in square metres.') }, []),
  async resolve() { return resolved('Търси в имотите (примерни данни)', { action_class: 'read' }); },
  async handler(input) {
    const items = searchProperties(input);
    return { ok: true, text: `${SAMPLE_NOTE}\n${items.length ? items.map((p) => `${p.id}: ${p.title}, ${p.city}, ${p.rooms} стаи, ${p.area} кв. м, ${p.price} EUR`).join('\n') : 'Няма имот по тези условия.'}` };
  },
});
const calc = ownTool({
  name: 'estate_calc',
  description: 'Exact sums with the formula: mortgage (principal, annual_rate_percent, years), commission (price, percent, with_vat), yield (price, monthly_rent, annual_costs). Never invent a missing number: ask the owner for it.',
  parallel: true, read_only_ok: true,
  input_schema: object({ kind: choice('What to count.', ['mortgage', 'commission', 'yield']), principal: number('Sum of the loan in euro.'), annual_rate_percent: number('Yearly rate in percent.'), years: number('Years.'),
    price: number('Price in euro.'), percent: number('Commission in percent.'), with_vat: flag('Add 20 % VAT to the commission. Default true.'), monthly_rent: number('Rent a month in euro.'), annual_costs: number('Costs a year in euro.') }, ['kind']),
  async resolve() { return resolved('Смята'); },
  async handler(input) {
    const { title, rows, formula, result } = calculate(input);
    return { ok: true, text: `${title}\n${rows.map((r) => r.join(': ')).join('\n')}\nФормула: ${formula}\n${JSON.stringify(result)}` };
  },
});
export const tools = [search, calc];
