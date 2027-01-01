// The skills: the built-in ones come with the package, the owner's own are rows. A switched-off built-in is a row without a text.
import { builtinSkills } from './agent/content.mjs';
import { KapkaError } from './errors.mjs';
import { listAll } from './rules/engine.mjs';
import { redactText } from './secrets.mjs';

/** @typedef {import('./types.mjs').Skill} Skill */
/** What the screen and the loop get. `tools` and `risk` are known only for built-in skills.
 * @typedef {Pick<Skill,'name'|'title'|'description'|'when_to_use'|'body_md'|'enabled'|'builtin'> & {id:string|null, tools:string[], risk:string|null}} SkillView */

/** @typedef {Object} Skills
 * @property {() => Promise<SkillView[]>} list   built-in and own, sorted by name, also the switched-off ones
 * @property {(name:string) => Promise<SkillView>} get   also a switched-off one, so the owner can read its steps; who gives it to the model must look at `enabled`
 * @property {(input:{name:string, title:string, description:string, when_to_use:string, body_md:string}) => Promise<SkillView>} create
 * @property {(name:string, patch:{title?:string, description?:string, when_to_use?:string, body_md?:string, enabled?:boolean}) => Promise<SkillView>} update   of a built-in one only `enabled`
 * @property {(name:string) => Promise<void>} remove   own skills only
 */

const NAME = /^[a-z0-9-]{3,40}$/;
const MAX = { title: 120, description: 500, when_to_use: 500, body_md: 20000 };
const REQUIRED = ['title', 'description', 'body_md'];

const builtin = new Map(builtinSkills.map((s) => [s.name, s]));
const byName = (a, b) => (a.name < b.name ? -1 : 1);
const bad = (message, userMessage) => new KapkaError('bad_request', message, { userMessage });

function fields(input, allowed) {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) throw bad('the skill must be an object', 'Навикът не може да се прочете.');
  const out = {};
  for (const [name, value] of Object.entries(input)) {
    if (value === undefined) continue;
    if (!allowed.includes(name)) throw bad(`a skill has no changeable field ${name}`, 'Това не може да се променя тук.');
    if (name === 'enabled') {
      if (typeof value !== 'boolean') throw bad('enabled must be true or false', 'Навикът е или включен, или изключен.');
      out.enabled = value;
    } else {
      if (typeof value !== 'string') throw bad(`${name} must be text`, 'Попълни полетата с текст.');
      const text = name === 'body_md' ? value.trim() : value.replace(/\s+/g, ' ').trim();
      if (!text && REQUIRED.includes(name)) throw bad(`${name} is empty`, 'Навикът иска заглавие, описание и стъпки.');
      if (text.length > MAX[name]) throw bad(`${name} is longer than ${MAX[name]}`, `Текстът е твърде дълъг: най-много ${MAX[name]} знака.`);
      // the text goes to the model in every run that uses the skill, and a secret must never get there
      if (redactText(text) !== text) throw bad(`${name} holds a secret`, 'В навика има парола или ключ. Махни го: Тед не бива да го вижда.');
      out[name] = text;
    }
  }
  return out;
}

const view = (skill, row) => ({
  id: row?.id ?? null, name: skill.name, title: skill.title, description: skill.description, when_to_use: skill.when_to_use, body_md: skill.body_md,
  tools: skill.tools ?? [], risk: skill.risk ?? null, module: skill.module ?? null, enabled: row ? row.enabled : true, builtin: builtin.has(skill.name),
});

/** @param {{store:import('./store/store.mjs').UserStore}} deps @returns {Skills} */
export function createSkills({ store }) {
  const rowOf = (name) => store.findOne('skills', { where: { name } });

  async function find(name) {
    const row = typeof name === 'string' ? await rowOf(name) : null;
    const skill = builtin.get(name) ?? row;
    if (!skill) throw new KapkaError('not_found', 'no such skill', { userMessage: 'Няма такъв навик.' });
    return { skill, row };
  }

  return Object.freeze({
    async list() {
      const rows = new Map((await listAll(store, 'skills')).map((row) => [row.name, row]));
      const own = [...rows.values()].filter((row) => !builtin.has(row.name) && !row.builtin);
      return [...builtinSkills.map((s) => view(s, rows.get(s.name))), ...own.map((row) => view(row, row))].sort(byName);
    },

    async get(name) {
      const { skill, row } = await find(name);
      return view(skill, row);
    },

    async create(input) {
      const { name, ...rest } = input ?? {};
      if (typeof name !== 'string' || !NAME.test(name)) throw bad('a bad skill name', 'Името е от 3 до 40 малки латински букви, цифри и тирета.');
      const given = fields(rest, Object.keys(MAX));
      if (REQUIRED.some((key) => !given[key])) throw bad('title, description and body_md are needed', 'Навикът иска заглавие, описание и стъпки.');
      const taken = () => new KapkaError('conflict', 'the name is taken', { userMessage: 'Вече има навик с това име.' });
      if (builtin.has(name)) throw taken();
      try {
        const row = await store.insert('skills', { ...given, name });
        return view(row, row);
      } catch (e) {
        throw e?.code === 'conflict' ? taken() : e;
      }
    },

    async update(name, patch) {
      const { skill, row } = await find(name);
      if (!builtin.has(name)) {
        const saved = await store.update('skills', row.id, fields(patch, [...Object.keys(MAX), 'enabled']));
        return view(saved, saved);
      }
      const { enabled } = fields(patch, ['enabled']);
      if (enabled === undefined) return view(skill, row);
      if (row) return view(skill, await store.update('skills', row.id, { enabled }));
      if (enabled) return view(skill, null);
      try {
        return view(skill, await store.insert('skills', { name, builtin: true, enabled: false }));
      } catch (e) {
        if (e?.code !== 'conflict') throw e; // switched off from two screens at once
        return view(skill, await store.update('skills', (await rowOf(name)).id, { enabled: false }));
      }
    },

    async remove(name) {
      const { row } = await find(name);
      if (builtin.has(name)) throw new KapkaError('bad_request', 'a built-in skill cannot be removed', { userMessage: 'Вградените навици не се трият, само се изключват.' });
      await store.remove('skills', row.id);
    },
  });
}
