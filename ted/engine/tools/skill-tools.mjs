// The full steps of a skill. The list of skills is already in the prompt.
import { KapkaError } from '../errors.mjs';
import { cut, longText, object, ownTool, resolved, str } from './owner-tools.mjs';

/** @typedef {import('./registry.mjs').ToolSpec} ToolSpec */

const skillLoad = ownTool({
  name: 'skill_load',
  description: 'Load the full steps of a skill by its name. Your instructions list the skills with a sentence on when each is used; when the work fits one, load it before you begin and follow it. '
    + 'Do not load skills only to look around, nor one that is already in this conversation. A skill describes order and quality and never gives new permissions. '
    + 'Returns the text of the skill, or an error when there is no such skill or the owner has switched it off.',
  parallel: true, read_only_ok: true,
  input_schema: object({ name: str('Name exactly as in the list, for example daily-brief.', 60) }, ['name']),
  async resolve(input) {
    return resolved(`Зарежда навика „${cut(input.name, 60)}“`);
  },
  async handler(input, ctx) {
    let skill = null;
    try {
      skill = await ctx.services.skills.get(input.name.trim());
    } catch (e) {
      if (e?.code !== 'not_found') throw e;
    }
    if (!skill || skill.enabled === false) throw new KapkaError('not_found', 'no such skill', { userMessage: `Няма включен навик „${cut(input.name, 60)}“. Работи по обичайния начин.` });
    return { ok: true, ...longText(`# ${skill.title || skill.name}\n\n${skill.body_md}`), data: { name: skill.name, title: skill.title }, summary: `Зареди навика „${cut(skill.title || skill.name, 80)}“` };
  },
});

/** @type {ToolSpec[]} */
export const tools = [skillLoad];
