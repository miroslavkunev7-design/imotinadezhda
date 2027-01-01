// The two frozen blocks at the front of every request. Nothing changing may enter them: one different byte costs the cache and the model's earlier thinking.
import { builtinSkills, systemPromptText } from './content.mjs';

const oneLine = (text) => text.replace(/\s+/g, ' ').trim();

const index = [
  'Вградени умения. Когато работата прилича на някое от тях, първо извикай skill_load с името му и следвай стъпките му. Умения на собственика и изключени умения са описани в <kapka_context>.',
  'Документен модул. Всяка работа с файл е едно от тези умения, по име: какво прави.',
  ...builtinSkills.filter((s) => s.module === 'documents').map((s) => `- ${s.name}: ${oneLine(s.title).toLowerCase()}`),
  'Друга работа:',
  ...builtinSkills.filter((s) => s.module !== 'documents')
    .sort((a, b) => (a.name < b.name ? -1 : 1))
    .map((s) => `- ${s.name}: ${oneLine(s.description)} Кога: ${oneLine(s.when_to_use)}`),
].join('\n');

/** Returns systemPromptText unchanged. @returns {string} */
export function systemPrompt() {
  return systemPromptText;
}

/** Name, description and when_to_use of the built-in skills, sorted by name. The same for one version of the package. @returns {string} */
export function skillIndex() {
  return index;
}
