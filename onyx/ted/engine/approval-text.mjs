// What an approval will do, in full and as plain text, for the channels. A "yes" from a channel is good only when the whole of it was in the message.
import { KapkaError } from './errors.mjs';

/** @typedef {import('./types.mjs').Approval} Approval */

/** The most letters for the details in one message. Above this the owner decides in the app. */
const MAX = Object.freeze({ telegram: 3000, viber: 3000, slack: 2400, teams: 8000, email: 40000, sms: 500, push: 500 });
const HEAD = 700;
/** The names of the usual fields. Any other field keeps its own name, so nothing is guessed. */
export const NAMES = Object.freeze({
  to: 'До', to_id: 'До', cc: 'Копие', bcc: 'Скрито копие', subject: 'Тема', body_md: 'Текст', body_excerpt: 'Текст', text: 'Текст', content: 'Съдържание', before_md: 'Текстът досега', content_md: 'Текст на страницата', files: 'Прикачени файлове',
  channel: 'Канал', computer: 'Компютър', command: 'Команда', cwd: 'Папка', path: 'Път', op: 'Действие', size: 'Размер в байтове', title: 'Заглавие', new_title: 'Ново заглавие', start: 'Начало', end: 'Край', attendees: 'Участници',
  location: 'Място', description: 'Описание', origin: 'Сайт', label: 'Име', access: 'Достъп', expires_at: 'Важи до', shares: 'Връзки', provider: 'Приложение', tool: 'Инструмент', summary: 'Какво прави', before: 'Сега', after: 'Става', url: 'Адрес',
});
/** Fields of the preview that are not words for the owner. */
const SILENT = new Set(['kind', 'screenshot_file_id']);
/** Letters that cannot be seen, or that turn the text around. */
const UNSEEN = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u00ad\u061c\u200b\u200e\u200f\u2028-\u202e\u2060-\u206f\ufeff]|[\u{e0000}-\u{e007f}]/gu;
const visible = (text) => text.replace(/\r\n?/g, '\n').replace(UNSEEN, (c) => `‹U+${c.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}›`);

const simple = (value) => value === null || typeof value !== 'object';
const say = (value) => (value === '' || value === null ? '(празно)' : typeof value === 'boolean' ? (value ? 'да' : 'не') : String(value));

/** Every value with its path. @returns {Array<[string, string]>} */
function leaves(value, path = []) {
  if (value === undefined) return [];
  const name = path.map((key) => (Object.hasOwn(NAMES, key) ? NAMES[key] : key)).join('.');
  if (simple(value)) return [[name, visible(say(value))]];
  const items = Array.isArray(value) ? value.map((v, i) => [String(i + 1), v]) : Object.entries(value);
  if (!items.length) return [[name, '(празно)']];
  if (Array.isArray(value) && value.every(simple)) return [[name, visible(value.map(say).join(', '))]];
  return items.flatMap(([key, v]) => leaves(v, [...path, key]));
}

/** @param {Pick<Approval, 'preview'|'input'|'tool'|'targets'>} approval @returns {Array<[string, string]>} name and value: first what the card shows, then every field of the call that is not there yet */
export function approvalFacts({ preview, input, tool, targets }) {
  const shown = Object.entries(preview ?? {}).filter(([key]) => !SILENT.has(key)).flatMap(([key, value]) => leaves(value, [key]));
  const { input: inner, ...outer } = input ?? {};
  const given = tool === 'app_call' ? [...leaves(outer), ...(inner === undefined ? [] : leaves(inner))] : leaves(input ?? {});
  // the same field, or the same long text under another name, is not said twice
  for (const [name, value] of given) if (name && !shown.some(([n, v]) => (v === value && n === name) || (value.length > 200 && v.includes(value)))) shown.push([name, value]);
  for (const target of targets ?? []) {
    const value = visible(String(target));
    if (!shown.some(([, v]) => v.includes(value))) shown.push(['Засяга', value]);
  }
  return shown;
}

/**
 * @param {Approval} approval @param {string} channel
 * @returns {{text:string, complete:boolean}} text for the message (Markdown); complete = everything is in it
 */
export function approvalText(approval, channel) {
  const summary = visible(String(approval.summary ?? ''));
  if (approval.kind === 'question') return { text: summary, complete: true };
  // our name starts a line, and the lines inside a value are moved in: a text cannot look like another field
  const details = approvalFacts(approval).map(([name, value]) => `${visible(name).replace(/\s+/g, ' ')}: ${value.replace(/\n/g, '\n  ')}`).join('\n');
  // a file whose content we could not read is not "everything"
  const unknown = approval.preview?.kind === 'file' && approval.preview.op === 'write' && approval.preview.content === undefined && approval.input?.content === undefined;
  const fits = summary.length <= HEAD && details.length <= (MAX[channel] ?? 0) && !/```/.test(`${summary}${details}`) && !unknown;
  if (fits) return { text: details ? `${summary}\n\n\`\`\`\n${details}\n\`\`\`` : summary, complete: true };
  const head = summary.length > HEAD ? `${summary.slice(0, HEAD).toWellFormed()}…` : summary;
  return { text: `${head}\n\nЦялото не се побира в това съобщение (${details.length} знака). Виж го и реши в приложението.`, complete: false };
}

/** Whether a "yes" may come from this channel. The app itself always shows everything. @param {Approval} approval @param {string} via */
export const mayApproveFrom = (approval, via) => !Object.hasOwn(MAX, via) || approvalText(approval, via).complete;

/**
 * The widget lives inside another site: only one time, and never money or removal. "No" is always possible.
 * @param {Approval} approval @param {{status:string, scope?:string}} decision
 */
export function checkEmbed(approval, { status, scope = 'once' }) {
  if (!['approved', 'handed_off'].includes(status)) return;
  if (['spend', 'delete'].includes(approval.action_class)) throw new KapkaError('forbidden', `${approval.action_class} cannot be decided in the widget`, { userMessage: 'Плащане и триене се разрешават само в целия Тед. Отвори го в нов прозорец.' });
  if (status === 'approved' && scope !== 'once') throw new KapkaError('forbidden', 'the widget may approve only once', { userMessage: 'Оттук може да се разреши само този път. За повече отвори целия Тед.' });
}
