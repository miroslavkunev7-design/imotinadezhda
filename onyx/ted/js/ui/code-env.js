// A saved place for work on code: which repository, which folder, how it is prepared and how it is checked. It is a skill of the owner with steps in a fixed order,
// so Kapka follows it as the owner's own words, and every command in it is still asked about.
import { T } from '../texts/work.js';
import { button, card, field, h, sheet } from './components.js';

const W = T.work.codeEnv;
const PREFIX = 'code-';
const NAME = /^[a-z0-9-]{3,35}$/;
const lines = (text) => text.split('\n').map((x) => x.trim()).filter(Boolean);
// a command stands between back quotes, so it may not hold one, nor start a new line
const code = (text) => `\`${text}\``;

export const isCodeEnv = (skill) => !skill.builtin && skill.name.startsWith(PREFIX);

/** Only a public repository over https, without a name or a key in the address. @returns {string|null} */
export function publicRepo(text) {
  if (!URL.canParse(text)) return null;
  const url = new URL(text);
  return url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash && url.hostname.includes('.') && !/[`\s]/.test(text) ? url.href : null;
}

/** @param {{title:string, repo:string, folder:string, setup:string[], check:string[]}} o the steps that Kapka follows */
export function envSteps({ repo, folder, setup, check }) {
  const list = [
    repo ? W.steps.clone(code(repo), code(folder)) : W.steps.folder(code(folder)),
    ...(setup.length ? [`${W.steps.setup}\n${setup.map((x) => `   - ${code(x)}`).join('\n')}`] : []),
    W.steps.work,
    check.length ? `${W.steps.check}\n${check.map((x) => `   - ${code(x)}`).join('\n')}` : W.steps.noCheck,
    W.steps.tell,
  ];
  return list.map((x, n) => `${n + 1}. ${x}`).join('\n');
}

/** @param {{ctx:any, onSaved:()=>any}} o */
export function newCodeEnv({ ctx, onSaved }) {
  const name = field({ label: W.name, hint: W.nameHint, maxlength: 35, required: true, autocapitalize: 'none', spellcheck: 'false', autocomplete: 'off' });
  const title = field({ label: W.title, maxlength: 100, required: true });
  const repo = field({ label: W.repo, hint: W.repoHint, maxlength: 500, autocapitalize: 'none', spellcheck: 'false', autocomplete: 'off' });
  const folder = field({ label: W.folder, hint: W.folderHint, maxlength: 500, required: true, autocapitalize: 'none', spellcheck: 'false', autocomplete: 'off' });
  const setup = field({ label: W.setup, hint: W.linesHint, multiline: true, rows: 3, maxlength: 3000 });
  const check = field({ label: W.check, hint: W.linesHint, multiline: true, rows: 2, maxlength: 2000 });
  const el = sheet({ title: W.create, text: W.text, wide: true, locked: true, content: [title, name, repo, folder, setup, check], actions: [{ label: W.cancel }, { label: W.save, kind: 'primary', keep: true, onClick: async () => {
    const value = (f) => f.input.value.trim();
    const wrong = [
      [title, value(title) ? '' : W.empty], [name, NAME.test(value(name)) ? '' : W.nameBad], [repo, !value(repo) || publicRepo(value(repo)) ? '' : W.repoBad],
      [folder, value(folder) && !/[`\n]/.test(value(folder)) ? '' : W.empty], ...[setup, check].map((f) => [f, f.input.value.includes('`') ? W.quoteBad : '']),
    ];
    for (const [f, text] of wrong) f.setError(text);
    const first = wrong.find(([, text]) => text);
    if (first) return void first[0].input.focus();
    await ctx.api.skills.create({
      name: PREFIX + value(name), title: value(title), description: W.description(value(title)), when_to_use: W.when(value(title)),
      body_md: envSteps({ repo: value(repo) ? publicRepo(value(repo)) : '', folder: value(folder), setup: lines(setup.input.value), check: lines(check.input.value) }),
    });
    el.close();
    ctx.toast(W.saved);
    await onSaved();
    return undefined;
  } }] });
}

/** The files with skills on one of the owner's computers: each is read whole before it is accepted. @param {{ctx:any, computer:object, onSaved:()=>any}} o */
export async function localSkills({ ctx, computer, onSaved }) {
  const L = W.local;
  const { items, skipped } = await ctx.api.computers.skills(computer.id);
  const el = sheet({ title: L.title(computer.name), text: L.text, wide: true, actions: [{ label: W.close }], content: [
    ...(items.length ? items.map((s) => card({ title: s.name, icon: 'book', content: [h('p', { class: 'txt' }, L.state[s.state]), h('pre', { class: 'txt', tabindex: '0', style: { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', maxHeight: '260px', overflow: 'auto' } }, s.text)],
      actions: ['new', 'changed'].includes(s.state) ? [button({ label: s.state === 'new' ? L.accept : L.acceptChanged, kind: 'primary', onClick: async () => {
        await ctx.api.computers.acceptSkill(computer.id, { name: s.name, sha256: s.sha256 });
        el.close();
        ctx.toast(L.accepted);
        await onSaved();
      } })] : [] })) : [h('p', { class: 'txt' }, L.empty)]),
    skipped.length ? h('p', { class: 'txt' }, L.skipped(skipped.join(', '))) : null,
  ].filter(Boolean) });
}
