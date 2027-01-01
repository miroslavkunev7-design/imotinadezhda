// Инструментите на агенцията: търсене в имотите и сметки. Нищо не излиза навън.
import { calculate } from '../estate/estate.mjs';
import { bad, choice, flag, object, ownTool, resolved, str } from './owner-tools.mjs';

const number = (description) => ({ type: 'number', description });
const search = ownTool({
  name: 'estate_search',
  description: 'Look in the real properties of the agency by words, town, rooms, price and area. For other conditions, other records and changes use crm_find and crm_save.',
  parallel: true, read_only_ok: true, action_class: 'read', adapter: 'crm', returns_untrusted: false, returns_private: true, timeout_ms: 60_000,
  input_schema: object({ text: str('Words from the title, or the code of the property.', 200), city: str('Town.', 80), rooms: number('Exact number of rooms: a two-room flat (двустаен) is 2, a three-room flat (тристаен) is 3.'), max_price: number('Highest price in euro.'), min_area: number('Smallest area in square metres.') }, []),
  async resolve() { return resolved('Търси в имотите', { action_class: 'read', app: 'crm' }); },
  async handler(input, ctx) {
    const { crm } = ctx.services.adapters;
    if (!crm) throw bad('no crm here', 'Тук няма връзка с CRM.');
    await crm.ready(ctx.signal);
    const where = [input.city && `city ~ ${input.city}`, input.rooms && `rooms = ${input.rooms}`, input.max_price && `price <= ${input.max_price}`, input.min_area && `area >= ${input.min_area}`].filter(Boolean);
    const got = await crm.find({ kind: 'property', ...(input.text && { text: input.text }), ...(where.length && { where }), limit: 10 });
    return { ok: true, text: got.text, taint: { untrusted: false, private: true } };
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
