// "Where to work": Kapka's computer in the cloud, one of the owner's computers by name, or no certain place. For new tasks and for moving one.
import { T } from '../texts/chat.js';
import { select } from './components.js';

const W = T.chat.tasks;
/** id → name, as last heard; the cards of tasks show the name without asking again. */
const names = new Map();

/** The owner's computers that Kapka may use. @param {any} api @returns {Promise<Array<object>>} */
export async function ownComputers(api) {
  const { items } = await api.computers.list();
  const mine = (items || []).filter((c) => c.kind === 'local' && c.access_granted_at && c.status !== 'revoked');
  for (const c of mine) names.set(c.id, c.name);
  return mine;
}

/** Where a task works, in words; '' when it has no certain place. @param {{run_on?:string, computer_id?:string|null}} task */
export function placeWords(task) {
  if (task.run_on === 'cloud') return W.runOn.cloud;
  if (task.run_on === 'local') return names.get(task.computer_id) || W.runOn.local;
  return '';
}

/** A select that fills itself. `read()` gives the fields of the API. @param {{api:any, task?:object}} opts */
export function whereField({ api, task }) {
  const value = !task || task.run_on === 'none' ? 'none' : task.run_on === 'cloud' ? 'cloud' : task.computer_id;
  const el = select({ label: W.form.runOn, value: value === 'none' || value === 'cloud' ? value : 'none', options: ['none', 'cloud'].map((id) => ({ value: id, label: W.runOn[id] })) });
  el.append(Object.assign(document.createElement('p'), { className: 'txt', textContent: W.runOnHint }));
  el.ready = ownComputers(api).then((mine) => {
    for (const c of mine) {
      const option = document.createElement('option');
      option.value = c.id;
      option.textContent = c.status === 'offline' ? W.runOnOff(c.name) : c.name;
      el.input.append(option);
    }
    if (mine.some((c) => c.id === value)) el.input.value = value;
  }).catch(() => {});
  el.read = () => {
    const chosen = el.input.value;
    return chosen === 'none' ? { run_on: 'none' } : chosen === 'cloud' ? { run_on: 'cloud' } : { run_on: 'local', computer_id: chosen };
  };
  return el;
}
