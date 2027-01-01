// The only place that converts stored messages to ModelRequest.messages, and the readers of content blocks.
import { randomToken } from '../ids.mjs';
import { sha256Hex } from '../secrets.mjs';

/** @typedef {import('../types.mjs').Message} Message */
/** @typedef {import('../types.mjs').Conversation} Conversation */
/** @typedef {import('../types.mjs').File} File */
/** @typedef {import('./model.mjs').ModelResponse} ModelResponse */

const SKIPPED = new Set(['queued', 'streaming', 'error', 'refused']);
const THINKING = new Set(['thinking', 'redacted_thinking']);
const IMAGES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);
/** The API takes 10 MB of base64 per image = 7.5 MB of bytes. One bigger image would make every later request of the conversation fail. */
const MAX_IMAGE_BYTES = 7_500_000;

const FILE_GONE = '[файлът вече не е наличен]';
const INTERRUPTED = 'Действието беше прекъснато';
const START = '[начало на разговора]';

const textBlock = (text) => ({ type: 'text', text });
const isServerUse = (b) => b.type === 'server_tool_use';
/** web_search_tool_result, code_execution_tool_result …: everything that answers a server tool. */
const isServerResult = (b) => b.type !== 'tool_result' && typeof b.tool_use_id === 'string';
const blocksOf = (content) => (Array.isArray(content) ? content.filter((b) => b !== null && typeof b === 'object') : []);

/** The ids of server tool calls in `content` that have no result in `results`. */
function openServerIds(content, results = content) {
  const answered = new Set(results.filter(isServerResult).map((b) => b.tool_use_id));
  return new Set(content.filter((b) => isServerUse(b) && !answered.has(b.id)).map((b) => b.id));
}

/** Drops the given server calls and everything that was called from inside them. */
function dropServerCalls(content, ids) {
  if (ids.size === 0) return content;
  const gone = new Set(ids);
  for (let before = -1; before !== gone.size;) {
    before = gone.size;
    for (const b of content) if (isServerUse(b) && gone.has(b.caller?.tool_id)) gone.add(b.id);
  }
  return content.filter((b) => !(isServerUse(b) && gone.has(b.id)) && !(isServerResult(b) && gone.has(b.tool_use_id)));
}

// ---------- files ----------

/** btoa works on binary strings; pieces of a multiple of 3 bytes can be joined. */
function toBase64(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 0x6000) out += btoa(String.fromCharCode(...bytes.subarray(i, i + 0x6000)));
  return out;
}

/** One kapka_file block → one block for the model. */
async function expandFile(block, deps) {
  const file = await deps.files(block.file_id);
  if (!file || file.deleted_at) return textBlock(FILE_GONE);
  const mime = String(file.mime ?? '').split(';')[0].trim().toLowerCase();
  const name = String(file.name ?? block.name ?? '').replace(/\s+/g, ' ').slice(0, 200);

  if (IMAGES.has(mime) || mime === 'application/pdf') {
    const bytes = await deps.getBlob(file.id);
    if (!bytes || bytes.length === 0) return textBlock(FILE_GONE);
    if (mime === 'application/pdf') {
      return { type: 'document', source: { type: 'base64', media_type: mime, data: toBase64(bytes) }, title: `${name || 'PDF'} [id ${file.id}]` }; // без номера моделът не може да каже на инструмент кой файл е пратен
    }
    if (bytes.length > MAX_IMAGE_BYTES) return textBlock('[изображението е твърде голямо, за да бъде показано на модела]');
    return { type: 'image', source: { type: 'base64', media_type: mime, data: toBase64(bytes) }, title: `${name} [id ${file.id}]` };
  }

  const body = file.text_extract?.trim() ? file.text_extract : '[съдържанието на файла не може да се прочете като текст]';
  const text = `Файл: ${name} (${mime}) [id ${file.id}]\n${body}`;
  if (!file.untrusted) return textBlock(text);
  // The mark must be the same on every request, so it comes from the file id, which the author of the file does not know.
  return textBlock(wrapWith((await sha256Hex(`external:${file.id}`)).slice(0, 16), 'file', text));
}

/** Expands our own blocks, also inside a tool_result. The API refuses empty text, so it is left out. */
async function expand(blocks, deps) {
  const out = [];
  for (const block of blocks) {
    if (block.type === 'kapka_file') out.push(await expandFile(block, deps));
    else if (block.type === 'tool_result' && Array.isArray(block.content)) out.push({ ...block, content: await expand(blocksOf(block.content), deps) });
    else if (block.type !== 'text' || block.text) out.push(block);
  }
  return out;
}

// ---------- rows → messages ----------

/** Rules 1–5 for one row. @returns {Promise<{role:string, content:object[]}|null>} */
async function convertRow(row, deps) {
  let content = blocksOf(row.content);
  if (row.role !== 'assistant') {
    content = await expand(content, deps);
    if (row.role === 'system') content = content.filter((b) => b.type === 'text');
    content = content.filter((b) => b.type !== 'text' || b.text.trim());
    return content.length ? { role: row.role, content } : null;
  }
  if (row.status === 'stopped' || row.status === 'truncated') {
    // citations point into search results that are no longer sent
    content = content.filter((b) => b.type === 'text' && b.text?.trim()).map((b) => textBlock(b.text));
  }
  if ((row.seq ?? 0) < (deps.conversation.thinking_valid_from_seq ?? 0)) content = content.filter((b) => !THINKING.has(b.type));
  if (row.model === 'demo') content = content.filter((b) => !isServerUse(b) && !isServerResult(b));
  content = await expand(content, deps);
  return content.length ? { role: 'assistant', content } : null;
}

/** [assistant…][user or system…][assistant…] … */
function groupTurns(items) {
  const groups = [];
  for (const item of items) {
    const assistant = item.role === 'assistant';
    if (groups.at(-1)?.assistant !== assistant) groups.push({ assistant, items: [] });
    groups.at(-1).items.push(item);
  }
  return groups;
}

const allBlocks = (group) => (group ? group.items.flatMap((i) => i.content) : []);

/** Server tool calls that can never get their result any more, and results without a call. */
function repairServerTools(groups, repaired) {
  let earlier = new Set();
  groups.forEach((group, i) => {
    if (!group.assistant) return;
    const blocks = allBlocks(group);
    const known = new Set([...earlier, ...blocks.filter(isServerUse).map((b) => b.id)]);
    const orphans = new Set(blocks.filter((b) => isServerResult(b) && !known.has(b.tool_use_id)).map((b) => b.tool_use_id));
    // A call may stay open while its turn is the last one, or while only our tool results stand after it.
    const answer = groups[i + 1];
    const waiting = !answer || (!groups[i + 2] && blocks.some((b) => b.type === 'tool_use'));
    const open = waiting ? new Set() : openServerIds(blocks, [...blocks, ...allBlocks(groups[i + 2])]);
    for (const id of orphans) repaired('server_result_without_call', id);
    for (const id of open) repaired('server_call_without_result', id);
    if (orphans.size || open.size) {
      for (const item of group.items) {
        item.content = dropServerCalls(item.content, open).filter((b) => !(isServerResult(b) && orphans.has(b.tool_use_id)));
      }
      group.items = group.items.filter((item) => item.content.length);
    }
    earlier = openServerIds(allBlocks(group));
  });
  return groups.filter((g) => g.items.length);
}

/** Rules 6–8 for the rows between two assistant turns. @returns {{messages:object[], later:object[]}} */
function answerTurn(items, calls, mustBeAlone, carried, repaired) {
  const results = new Map();
  const wanted = new Set(calls.map((c) => c.id));
  for (const block of items.flatMap((i) => i.content)) {
    if (block.type !== 'tool_result') continue;
    if (!wanted.has(block.tool_use_id)) repaired('result_without_call', block.tool_use_id);
    else if (results.has(block.tool_use_id)) repaired('second_result', block.tool_use_id);
    else results.set(block.tool_use_id, block);
  }
  const first = calls.map((call) => {
    if (results.has(call.id)) return results.get(call.id);
    repaired('call_without_result', call.id, call.name);
    return { type: 'tool_result', tool_use_id: call.id, content: INTERRUPTED, is_error: true };
  });

  const rest = items.map((i) => ({ role: i.role, content: i.content.filter((b) => b.type !== 'tool_result') }));
  if (mustBeAlone) {
    // An open server tool allows nothing but the results: other text goes with the next user message.
    const later = rest.flatMap((i) => i.content);
    if (later.length) repaired('text_moved_after_results', null);
    return { messages: [{ role: 'user', content: first }], later: [...carried, ...later] };
  }
  const last = rest.at(-1);
  const beforeLast = rest.at(-2);
  const asSystem = last?.role === 'system' && (beforeLast ? beforeLast.role === 'user' : first.length > 0);
  const user = [...first, ...carried, ...(asSystem ? rest.slice(0, -1) : rest).flatMap((i) => i.content)];
  const messages = user.length ? [{ role: 'user', content: user }] : [];
  if (asSystem) messages.push({ role: user.length ? 'system' : 'user', content: last.content });
  return { messages, later: [] };
}

/**
 * Pure and deterministic: the same rows give the same bytes. Rules, in order:
 *  1. Rows with status queued, streaming, error, refused and display_only rows are skipped; a stopped or truncated assistant row keeps only its text.
 *  2. Rows before conversation.context_from_seq are not sent; conversation.summary comes first as `<summary>…</summary>`.
 *  3. Thinking is dropped from rows with seq < conversation.thinking_valid_from_seq.
 *  4. Server tool blocks of rows with model 'demo' are dropped.
 *  5. kapka_file blocks become image, document or text blocks.
 *  6. Consecutive user rows are merged; tool_result blocks come first.
 *  7. A system row keeps its role when it directly follows a user row and is last or followed by an assistant row; elsewhere it is user text.
 *  8. Every client tool_use is answered in the next user message and every tool_result has its tool_use; a gap is repaired and reported.
 * A conversation that would start with an assistant row gets a short fixed user line first: the API wants a user message there.
 * @param {Message[]} messages ordered by seq
 * @param {{conversation:Conversation, files:(id:string)=>Promise<File|null>, getBlob:(id:string)=>Promise<Uint8Array|null>, onRepair?:(info:{code:'transcript_repaired', problem:string, tool_use_id:string|null, name?:string})=>void}} deps
 * @returns {Promise<Array<{role:string, content:unknown[]}>>}
 */
export async function toModelMessages(messages, deps) {
  const { conversation } = deps;
  const repaired = (problem, id, name) => deps.onRepair?.({ code: 'transcript_repaired', problem, tool_use_id: id, ...(name ? { name } : {}) });

  const items = [];
  if (conversation.summary) items.push({ role: 'user', content: [textBlock(`<summary>${escapeTags(conversation.summary)}</summary>`)] });
  for (const row of messages) {
    if (SKIPPED.has(row.status) || row.display_only || (row.seq ?? 0) < (conversation.context_from_seq ?? 0)) continue;
    const item = await convertRow(row, deps);
    if (item) items.push(item);
  }

  const groups = repairServerTools(groupTurns(items), repaired);
  const out = [];
  let calls = [];
  let mustBeAlone = false;
  let carried = [];
  for (const group of groups) {
    if (group.assistant) {
      if (out.length === 0) out.push({ role: 'user', content: [textBlock(START)] });
      out.push(...group.items);
      const blocks = allBlocks(group);
      calls = blocks.filter((b) => b.type === 'tool_use');
      mustBeAlone = calls.length > 0 && openServerIds(blocks).size > 0;
      continue;
    }
    const turn = answerTurn(group.items, calls, mustBeAlone, carried, repaired);
    out.push(...turn.messages);
    carried = turn.later;
    calls = [];
  }
  if (calls.length) {
    const turn = answerTurn([], calls, mustBeAlone, carried, repaired);
    out.push(...turn.messages);
    carried = turn.later;
  }
  if (carried.length && out.at(-1)?.role === 'assistant') out.push({ role: 'user', content: carried });
  return out;
}

/**
 * Copy of the messages with cache_control on the last block that can carry it. toModelMessages does not set it, because the mark moves
 * with every request and its output must stay the same.
 * @template {{role:string, content:unknown[]}} T @param {T[]} messages @returns {T[]}
 */
export function withCacheMark(messages) {
  const canCarry = (b) => b && !THINKING.has(b.type) && b.type !== 'fallback' && (b.type !== 'text' || Boolean(b.text));
  for (let i = messages.length - 1; i >= 0; i--) {
    const at = messages[i].content.findLastIndex(canCarry);
    if (at < 0) continue;
    const content = messages[i].content.with(at, { ...messages[i].content[at], cache_control: { type: 'ephemeral' } });
    return messages.with(i, { ...messages[i], content });
  }
  return messages;
}

// ---------- content blocks ----------

const lastFallback = (content) => content.findLastIndex((b) => b.type === 'fallback');

/**
 * Applied to every response BEFORE it is stored. Before the LAST fallback block only text, finished server tools and earlier fallback blocks stay.
 * Unless the model stopped to call tools (or paused), every client tool_use and every unfinished server call is dropped: it must never run or stay unanswered.
 * @param {unknown[]} content @param {ModelResponse['stop_reason']} stopReason @returns {unknown[]}
 */
export function normalizeAssistant(content, stopReason) {
  let blocks = blocksOf(content);
  const at = lastFallback(blocks);
  if (at >= 0) {
    const before = blocks.slice(0, at);
    const kept = dropServerCalls(before, openServerIds(before, blocks))
      .filter((b) => b.type === 'text' || b.type === 'fallback' || isServerUse(b) || isServerResult(b));
    blocks = [...kept, ...blocks.slice(at)];
  }
  if (stopReason !== 'tool_use' && stopReason !== 'pause_turn') {
    blocks = dropServerCalls(blocks.filter((b) => b.type !== 'tool_use'), openServerIds(blocks));
  }
  return blocks;
}

/** @param {unknown[]} content @returns {boolean} true when a server_tool_use has no result yet: the reply may then hold ONLY tool_result blocks */
export function hasOpenServerTool(content) {
  return openServerIds(blocksOf(content)).size > 0;
}

/** Neighbouring text blocks are pieces of one text (citations split it); a tool call between them starts a new paragraph.
 * @param {unknown[]} content @returns {string} plain text of all text blocks, for messages.text */
export function plainText(content) {
  let out = '';
  let apart = false;
  for (const block of blocksOf(content)) {
    if (block.type !== 'text') apart = true;
    else if (block.text) {
      if (apart && out && !/\n\s*$/.test(out)) out += '\n\n';
      out += block.text;
      apart = false;
    }
  }
  return out;
}

/** @param {unknown[]} content @returns {Array<{title:string,url:string}>} from web_search_tool_result blocks, each address once */
export function extractSources(content) {
  const found = new Map();
  for (const block of blocksOf(content)) {
    if (block.type !== 'web_search_tool_result') continue;
    for (const item of blocksOf(block.content)) {
      const url = typeof item.url === 'string' ? item.url : '';
      if (/^https?:\/\//i.test(url) && !found.has(url)) found.set(url, { title: item.title || url, url });
    }
  }
  return [...found.values()];
}

/** @param {unknown[]} content @returns {Array<{id:string, name:string, input:object}>} client tool_use blocks after the last fallback block */
export function toolUses(content) {
  const blocks = blocksOf(content);
  return blocks.slice(lastFallback(blocks) + 1)
    .filter((b) => b.type === 'tool_use')
    .map((b) => ({ id: b.id, name: b.name, input: b.input ?? {} }));
}

// ---------- outside text ----------

const OUR_TAGS = /<(?=[\s\u200b-\u200d\u2060\ufeff]*\/?[\s\u200b-\u200d\u2060\ufeff]*(?:external_content|kapka_context|kapka_check|summary))/gi;
const escapeTags = (text) => String(text ?? '').replace(OUR_TAGS, '&lt;');

function wrapWith(id, source, text) {
  const from = String(source ?? '').replace(/[\s"<>&]+/g, ' ').trim().slice(0, 200);
  return `<external_content id="${id}" source="${from}">${escapeTags(text)}</external_content id="${id}">`;
}

/** The one wrapper for outside text. Our own tags inside the text are escaped.
 * @param {string} source @param {string} text @returns {string} */
export function wrapExternal(source, text) {
  return wrapWith(randomToken().slice(0, 16), source, text);
}
