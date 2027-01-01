// A report about a problem: what was asked, what came out, which error. The owner reads and changes it, and it becomes a page of theirs. Nothing is sent anywhere.
import { T } from '../texts/chat.js';
import { T as C } from '../texts/common.js';
import { button, field, h, sheet } from './components.js';
import { saveFile } from './files.js';
import { dateTime, dayKey } from './time.js';

const W = T.chat.report;
const MOST = 6000;
/** Day, month and year: the report is read later, when "today" is another day. */
const fullDate = (at, tz) => dateTime(at, { tz, now: new Date(0) });
/** A quotation, so that a heading or a list inside it does not become a part of the report. */
const quote = (text) => String(text).slice(0, MOST).split('\n').map((line) => `> ${line}`).join('\n');

/** @param {{request?:string, result?:string, error?:string, steps?:string[], at?:string, tz?:string}} o @returns {string} Markdown */
export function reportText({ request, result, error, steps = [], at = new Date().toISOString(), tz }) {
  const part = (title, body) => (body ? `## ${title}\n\n${body}` : '');
  return [
    `${W.when}: ${fullDate(at, tz)}`,
    part(W.wrong, W.wrongHint),
    part(W.request, request && quote(request)), part(W.result, result && quote(result)), part(W.error, error && quote(error)),
    part(W.steps, steps.map((s) => `- ${String(s).replace(/\s+/g, ' ').slice(0, 300)}`).join('\n')),
  ].filter(Boolean).join('\n\n');
}

/** Opens the report for reading. @param {{ctx:object, request?:string, result?:string, error?:string, steps?:string[]}} o */
export function reportSheet({ ctx, ...facts }) {
  const title = field({ label: W.name, value: W.nameValue(fullDate(new Date().toISOString(), ctx.state.get('profile')?.timezone)), maxlength: 300 });
  const body = field({ label: W.body, value: reportText({ ...facts, tz: ctx.state.get('profile')?.timezone }), multiline: true, rows: 12, maxlength: 60_000 });
  const el = sheet({
    title: W.title, text: W.text, wide: true, locked: true,
    content: [title, body, h('div', { class: 'btns' },
      button({ label: W.copy, icon: 'copy', onClick: async () => {
        try {
          await navigator.clipboard.writeText(body.input.value);
          ctx.toast(T.chat.menu.copied);
        } catch {
          ctx.toast(T.chat.menu.copyFailed, 'error');
        }
      } }),
      button({ label: W.download, icon: 'down', onClick: () => saveFile(new Blob([body.input.value], { type: 'text/markdown;charset=utf-8' }), `${W.fileName}-${dayKey(new Date().toISOString())}.md`) }))],
    actions: [{ label: C.common.actions.cancel }, { label: W.save, kind: 'primary', keep: true, onClick: async () => {
      const name = title.input.value.trim();
      title.setError(name ? '' : C.common.form.required);
      if (!name) return;
      // the quoted answer may hold words from outside, and a page of the owner would otherwise count as the owner's own words
      const { page } = await ctx.api.pages.create({ title: name, content_md: body.input.value, kind: 'report', untrusted: true });
      el.close();
      ctx.toast(W.saved);
      ctx.navigate(`#/pages/${encodeURIComponent(page.id)}`);
    } }],
  });
  return el;
}
