// The ways of working that the owner keeps as files on their own computer. They are text from outside until the owner has read one and accepted exactly that text.
// Nothing is stored before that, and Kapka itself neither asks for them nor sees them. A file that changed later is offered again; the accepted text stays as it was.
import { KapkaError } from '../errors.mjs';
import { sha256Hex } from '../secrets.mjs';

/** @typedef {{name:string, title:string, description:string, when_to_use:string, body_md:string}} SkillText */
/** `text` is the whole file, for the owner to read; `state`: new, changed (an accepted skill differs), same, taken (a built-in skill has the name), unclear (no description or no steps)
 * @typedef {{name:string, text:string, sha256:string, state:'new'|'changed'|'same'|'taken'|'unclear'}} OfferedSkill */

const FIELDS = ['title', 'description', 'when_to_use'];

/** The first lines between "---" are "field: words"; the rest is the steps. @param {string} name @param {string} text @returns {SkillText} */
export function readSkillFile(name, text) {
  const clean = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const head = /^---\n([\s\S]*?)\n---(?:\n|$)/.exec(clean);
  const out = { name, title: '', description: '', when_to_use: '', body_md: (head ? clean.slice(head[0].length) : clean).trim() };
  for (const line of head?.[1].split('\n') ?? []) {
    const [, key, value] = /^([\w-]+):\s*(.*)$/.exec(line) ?? [];
    if (FIELDS.includes(key)) out[key] = value.trim().replace(/^(["'])(.*)\1$/, '$2').replace(/\s+/g, ' ');
  }
  return { ...out, title: out.title || name };
}

/** @param {{services:any}} deps */
export function createLocalSkills({ services }) {
  async function read(computerId) {
    const computer = await services.computers.get(computerId);
    if (computer.kind !== 'local') throw new KapkaError('bad_request', 'not a local computer', { userMessage: 'Навици се показват само от твой компютър.' });
    return services.computers.adapter(computer).skills(computer, { by: 'owner' });
  }

  /** @param {string} name @param {string} text @returns {Promise<OfferedSkill>} */
  async function offered(name, text) {
    const file = readSkillFile(name, text);
    const known = await services.skills.get(name).catch((e) => { if (e?.code === 'not_found') return null; throw e; });
    const state = !file.description || !file.body_md ? 'unclear' : known?.builtin ? 'taken' : !known ? 'new' : [...FIELDS, 'body_md'].every((f) => known[f] === file[f]) ? 'same' : 'changed';
    return { name, text, sha256: await sha256Hex(text), state };
  }

  return Object.freeze({
    /** @param {string} computerId @returns {Promise<{items:OfferedSkill[], skipped:string[]}>} */
    async list(computerId) {
      const { skills, skipped } = await read(computerId);
      return { items: await Promise.all(skills.map((s) => offered(s.name, s.text))), skipped };
    },
    /** The owner has read the text with this sha256. The file is read again, and another text is not accepted. @param {string} computerId @param {{name:string, sha256:string}} said */
    async accept(computerId, { name, sha256 }) {
      const found = (await read(computerId)).skills.find((s) => s.name === name);
      if (!found) throw new KapkaError('not_found', 'the file is gone', { userMessage: 'Файлът с този навик вече го няма на компютъра.' });
      const now = await offered(found.name, found.text);
      if (now.sha256 !== sha256) throw new KapkaError('conflict', 'the file has changed', { userMessage: 'Файлът се е променил, след като го прочете. Прочети го отново.' });
      const { name: _name, ...texts } = readSkillFile(found.name, found.text);
      if (now.state === 'same') return services.skills.get(name);
      const skill = now.state === 'changed' ? await services.skills.update(name, texts) : await services.skills.create({ name, ...texts });
      await services.activity.append({ type: 'control', actor: 'owner', summary: `Прие навика „${skill.title}“ от своя компютър` });
      return skill;
    },
  });
}
