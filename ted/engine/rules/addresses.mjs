// Which addresses and which words may leave after outside text was read. A page can ask for "https://zlo.example/?d=<what you know>",
// so an address is known only when the owner, a search or a page gave it as it is, and never because it stands somewhere in a text.
import { wordsKnown } from './known-words.mjs';
import { siteOf, webUrl } from './classify.mjs';

/** @typedef {import('../store/store.mjs').UserStore} UserStore */
/** @typedef {import('../types.mjs').Run} Run */

/** Links of pages that may be opened without asking. Which link is opened tells its site something, so the number is small. */
export const MAX_LINKS_PER_SITE = 10;
export const MAX_LINKS_PER_RUN = 40;
const MAX_PARENTS = 20;

/** Outside text that stands inside an owner row (a forwarded mail, a quoted part) is not the owner speaking. An unclosed wrapper hides the rest. */
const OUTSIDE = /<external_content\b[^>]*>[\s\S]*?(?:<\/external_content\b[^>]*>|$)/gi;

/** How the app marked a shared text before it had a field of its own; a page that is still open, or an old message, may hold it. */
const OLD_SHARED = /^Споделено от друго приложение:[ \t]*\n((?:>[^\n]*(?:\n|$))+)\n?/gm;

/** Takes such a text out of the words of the owner. @param {string} words @returns {{text:string, shared:string}} */
export function takeOldShared(words) {
  const found = [];
  const text = words.replace(OLD_SHARED, (_, lines) => { found.push(lines.trimEnd().replace(/^> ?/gm, '')); return ''; });
  return { text: found.length ? text.trim() : words, shared: found.join('\n\n') };
}

/** @param {object} row a message @returns {string} */
export function ownerText(row) {
  const blocks = Array.isArray(row.content) ? row.content.filter((b) => b?.type === 'text' && typeof b.text === 'string').map((b) => b.text) : [];
  return (blocks.length ? blocks.join('\n') : row.text ?? '').replace(OUTSIDE, ' ').replace(OLD_SHARED, ' ').trim();
}

// ---------- one site ----------

const SECOND_LEVEL = new Set(['co', 'com', 'org', 'net', 'gov', 'edu', 'ac', 'or', 'ne', 'go', 'gob', 'mil', 'nom']);

/** The name that somebody has bought: a.zlo.example and b.zlo.example belong to one person and are counted together. @param {URL} url @returns {string} */
export function ownerOfSite(url) {
  const host = siteOf(url);
  if (host.includes(':') || /^[\d.]+$/.test(host)) return host;
  const parts = host.split('.');
  const size = parts.length > 2 && parts.at(-1).length === 2 && SECOND_LEVEL.has(parts.at(-2)) ? 3 : 2;
  return parts.slice(-size).join('.');
}

// ---------- an address in the words of the owner ----------

/** What may stand right after an address in a sentence and is not a part of it. */
const END_OF_URL = /^[.,;:!?)\]»“”*_]*$/;

function holds(text, address, bare) {
  for (let at = text.indexOf(address); at >= 0; at = text.indexOf(address, at + 1)) {
    if (bare && at > 0 && /[\p{L}\p{N}_.@/:=-]/u.test(text[at - 1])) continue; // a part of another address or of an email
    if (END_OF_URL.test(/^[^\s<>"'`|\\^{}]*/.exec(text.slice(at + address.length))[0])) return true;
  }
  return false;
}

/** People write "dnevnik.bg" for https://www.dnevnik.bg/. Nothing may be longer than what they wrote. */
function writtenBy(texts, given) {
  const url = webUrl(given);
  const root = url.href === `${url.origin}/`;
  const full = root ? [given, url.origin, url.href] : [given, url.href];
  const bare = full.map((u) => u.replace(/^https?:\/\//i, '')).flatMap((u) => [u.replace(/^www\./i, ''), `www.${u.replace(/^www\./i, '')}`]);
  return texts.some((text) => full.some((u) => holds(text, u, false)) || bare.some((u) => holds(text, u, true)));
}

// ---------- what was said and read ----------

const isWeb = (name) => name === 'web_fetch' || String(name).startsWith('browser_');
const textIn = (block) => (typeof block.content === 'string' ? block.content : (Array.isArray(block.content) ? block.content : []).map((b) => b?.text ?? '').join('\n'));
/** The two places where our own tools write an address of a page: where it is, and its links. */
const PAGE_ADDRESS = /^(?:Адрес: |- .*: )(https?:\/\/[^\s<]+)(?=$|<\/external_content\b)/gm;

/** This conversation, and those of the work that has delegated it. */
async function conversationsOf(store, run) {
  const ids = [run.conversation_id];
  let task = run.task_id ? await store.get('tasks', run.task_id) : null;
  for (let i = 0; task?.parent_run_id && i < MAX_PARENTS; i++) {
    const parent = await store.get('runs', task.parent_run_id);
    if (!parent || ids.includes(parent.conversation_id)) break;
    ids.push(parent.conversation_id);
    task = parent.task_id ? await store.get('tasks', parent.task_id) : null;
  }
  return ids;
}

const flat = (value) => (value && typeof value === 'object' ? Object.values(value).map(flat).join('\n') : typeof value === 'string' ? value : '');

/** The standing words behind this run. A schedule or a task whose words come from a run with outside text was shown to the owner before it was made
 * (builtin:tainted_memory, or a suggestion that says what it will do), so its addresses are known. A background agent was not: its parents' sources count. */
async function standingWords(store, run) {
  const [schedule, task, comment] = await Promise.all([
    run.schedule_id ? store.get('schedules', run.schedule_id) : null, run.task_id ? store.get('tasks', run.task_id) : null,
    run.trigger?.type === 'page_comment' && run.trigger.ref ? store.get('page_comments', run.trigger.ref) : null,
  ]);
  const words = [];
  if (schedule) words.push(schedule.title, schedule.instructions, schedule.keep ?? '', flat(schedule.trigger));
  if (task && (task.kind !== 'agent' || !task.taint?.untrusted)) words.push(task.title, flat(task.brief));
  if (comment?.author === 'owner') words.push(comment.text);
  return words.filter(Boolean);
}

/** What counts as the owner's also outside this conversation. */
async function permanentWords(store) {
  const [agent, memories] = await Promise.all([store.findOne('agents', {}), store.list('memories', { where: { kind: 'instruction' }, limit: 1000 })]);
  return [agent?.custom_instructions ?? '', ...memories.items.filter((m) => !m.taint?.untrusted).map((m) => m.text)].filter(Boolean);
}

/**
 * @param {UserStore} store @param {Run} run @param {string} [callId]  the call that is judged; those before it in this run are counted
 */
export async function readSources(store, run, callId) {
  const owner = [];
  const found = new Set();
  const linked = new Set();
  const opened = []; // addresses this run has asked for before this call
  const appAnswers = new Map(); // connection → its own earlier answers
  let present = null;
  for (const conversationId of await conversationsOf(store, run)) {
    const rows = [];
    let cursor;
    do {
      const page = await store.list('messages', { where: { conversation_id: conversationId }, limit: 1000, ...(cursor && { cursor }) });
      rows.push(...page.items);
      cursor = page.next_cursor;
    } while (cursor);
    rows.sort((a, b) => (a.seq ?? Infinity) - (b.seq ?? Infinity) || (a.created_at < b.created_at ? -1 : 1));
    const calls = new Map();
    let before = true;
    for (const row of rows) {
      const blocks = Array.isArray(row.content) ? row.content : [];
      if (row.role === 'assistant') {
        for (const b of blocks) {
          if (b?.type === 'web_search_tool_result' && Array.isArray(b.content)) b.content.forEach((r) => webUrl(r?.url) && found.add(webUrl(r.url).href));
          if (b?.type !== 'tool_use') continue;
          calls.set(b.id, b);
          if (b.id === callId) before = false;
          if (before && row.run_id === run.id) opened.push(...addressesOf(b));
        }
      } else if (row.origin === 'owner') {
        const text = ownerText(row);
        if (text) owner.push(text);
        if (text && conversationId === run.conversation_id) present = text;
      }
    }
    for (const row of rows) {
      if (row.origin !== 'tool_results' || !Array.isArray(row.content)) continue;
      for (const b of row.content) {
        const call = b?.type === 'tool_result' && b.is_error !== true ? calls.get(b.tool_use_id) : null;
        if (!call) continue;
        if (isWeb(call.name)) for (const [, url] of textIn(b).matchAll(PAGE_ADDRESS)) if (webUrl(url)) linked.add(webUrl(url).href);
        if (call.name === 'app_call') appAnswers.set(call.input?.connection_id, [...(appAnswers.get(call.input?.connection_id) ?? []), textIn(b)]);
      }
    }
  }
  const standing = await standingWords(store, run);
  owner.push(...standing, ...await permanentWords(store));
  return { owner, present: [...(present ? [present] : []), ...standing], found, linked, opened, appAnswers };
}

const URLS = /https?:\/\/[^\s"'<>\\]+/gi;
function addressesOf({ name, input }) {
  if (name === 'web_fetch' || name === 'browser_open') return typeof input?.url === 'string' ? [input.url] : [];
  return name === 'app_call' ? [...JSON.stringify(input?.input ?? {}).matchAll(URLS)].map(([u]) => u) : [];
}

/** Links and buttons of a page that were pressed in this run: their addresses are not in the call, so the site they were on is counted. */
async function clicksOf(store, run) {
  const { items } = await store.list('activity', { where: { run_id: run.id, type: 'tool_call', tool: 'browser_click' }, limit: 1000 });
  return items.flatMap((row) => row.targets.slice(0, 1));
}

/** How many more links of pages may be opened. @returns {(url:string) => boolean} counts what it lets through */
async function linkBudget(store, run, sources) {
  const free = (u) => sources.found.has(webUrl(u).href) || writtenBy(sources.owner, u);
  const used = [...sources.opened.filter((u) => webUrl(u) && !free(u)), ...await clicksOf(store, run)].map((u) => webUrl(u)).filter(Boolean).map(ownerOfSite);
  return (u) => {
    const site = ownerOfSite(webUrl(u));
    if (used.length >= MAX_LINKS_PER_RUN || used.filter((s) => s === site).length >= MAX_LINKS_PER_SITE) return false;
    used.push(site);
    return true;
  };
}

/** Whether all these addresses may be opened after outside text was read. @param {UserStore} store @param {Run} run @param {string[]} urls @param {string} [callId] */
export async function addressesKnown(store, run, urls, callId) {
  const sources = await readSources(store, run, callId);
  const left = urls.filter((u) => !sources.found.has(webUrl(u).href) && !writtenBy(sources.owner, u));
  if (!left.length) return true;
  if (!left.every((u) => sources.linked.has(webUrl(u).href))) return false;
  const fits = await linkBudget(store, run, sources);
  return left.every(fits);
}

/** The same for a link or a button that is pressed on the open page. @param {UserStore} store @param {Run} run @param {string} origin @param {string} [callId] */
export async function clickFits(store, run, origin, callId) {
  if (!webUrl(origin)) return false;
  return (await linkBudget(store, run, await readSources(store, run, callId)))(origin);
}

/**
 * Whether an app learns nothing new from this input: every value stands in its own earlier answers, in the present request of the owner or in the description of its fields.
 * @param {UserStore} store @param {Run} run @param {{connection_id?:string, input?:object}} given @param {object|null} schema @param {string} [callId]
 */
export async function appInputKnown(store, run, given, schema, callId) {
  const sources = await readSources(store, run, callId);
  return wordsKnown(given.input ?? {}, { answers: sources.appAnswers.get(given.connection_id) ?? [], said: sources.present, schema });
}
