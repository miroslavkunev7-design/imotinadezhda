// Conversations, messages and the search over everything.
import { KapkaError } from '../../errors.mjs';
import { EVENTS } from '../../events.mjs';
import { searchTerms } from '../../store/store.mjs';
import { nowIso } from '../../time.mjs';
import { answerAgain, findConversation, findMessage, fork, removeConversation } from '../conversations.mjs';
import { EFFORT, EMPTY, bool, closed, id, ids, oneOf, readPage, readQuery, text, wordsOf } from '../input.mjs';
import { takeOldShared } from '../../rules/addresses.mjs';
import { ok } from '../router.mjs';
import { shape, shapePage } from '../shapes.mjs';

const MAX_TEXT = 20000;
const FOUND = 400;

/** The words around the first match. @param {string} body @param {string[]} terms */
function snippet(body, terms) {
  const flat = body.replace(/\s+/g, ' ').trim();
  const low = flat.toLowerCase();
  const at = Math.max(0, Math.min(...terms.map((t) => low.indexOf(t)).filter((n) => n >= 0), flat.length) - 60);
  const start = at >= flat.length - 60 ? 0 : at;
  return `${start ? '…' : ''}${flat.slice(start, start + 200).toWellFormed()}${flat.length > start + 200 ? '…' : ''}`;
}

/** Conversations in which these words stand, best first. @param {any} store @param {string} q @param {(conversation:any) => boolean} fits @param {number} limit */
async function searchConversations(store, q, fits, limit) {
  const terms = searchTerms(q);
  if (!terms.length) return [];
  const seen = new Set();
  const out = [];
  for (const { id: messageId } of await store.search('messages', q, { limit: FOUND, where: { hidden: false } })) {
    if (out.length >= limit) break;
    const message = await store.get('messages', messageId);
    if (!message || seen.has(message.conversation_id)) continue;
    seen.add(message.conversation_id);
    const conversation = await store.get('conversations', message.conversation_id);
    if (conversation && fits(conversation)) out.push({ conversation: shape.conversation(conversation), snippet: snippet(message.text, terms) });
  }
  return out;
}

/** @param {ReturnType<typeof import('../router.mjs').createRouter>} router */
export function register(router) {
  const { add } = router;

  add('GET', '/v1/conversations', async ({ services: { store }, url }) => {
    const { kind, archived = false, q } = readQuery(url, { kind: wordsOf('conversations', 'kind'), archived: 'bool', q: 'text' });
    const page = readPage(url);
    if (q) {
      const found = await searchConversations(store, q, (c) => c.archived === archived && (!kind || kind.includes(c.kind)), page.limit);
      return ok({ items: found.map((x) => x.conversation), next_cursor: null });
    }
    return ok(shapePage(await store.list('conversations', { where: { archived, ...(kind && { kind: { in: kind } }) }, order: [['pinned', 'desc'], ['last_message_at', 'desc']], ...page }), shape.conversation));
  }, { auth: 'embed' });

  add('POST', '/v1/conversations', async ({ services: { store, emit }, body }) => {
    const { title = '', temporary = false } = await body();
    const conversation = await store.insert('conversations', { kind: 'chat', title: title.trim(), temporary, last_message_at: nowIso() });
    await emit(EVENTS.CONVERSATION_UPDATED, { conversation });
    return ok({ conversation: shape.conversation(conversation) }, 201);
  }, { body: closed([], { kind: oneOf('chat'), title: text(200), temporary: bool }) });

  add('GET', '/v1/conversations/:id', async ({ services: { store }, params }) => {
    const conversation = await findConversation(store, params.id);
    const { items } = await store.list('runs', { where: { conversation_id: params.id }, order: [['created_at', 'desc']], limit: 5 });
    return ok({ conversation: shape.conversation(conversation), runs: items.map(shape.run) });
  }, { auth: 'embed' });

  add('PATCH', '/v1/conversations/:id', async ({ services: { store, emit }, params, body }) => {
    const patch = await body();
    const before = await findConversation(store, params.id);
    if (patch.archived && before.kind === 'main') throw new KapkaError('invalid_state', 'the main conversation is not archived', { userMessage: 'Основният разговор не се архивира.' });
    if (patch.archived === false && before.read_only) throw new KapkaError('invalid_state', 'the conversation is only kept', { userMessage: 'Този разговор е запазен само за четене и остава в архива.' });
    if (patch.title !== undefined) patch.title = patch.title.trim();
    const conversation = await store.update('conversations', params.id, patch);
    await emit(EVENTS.CONVERSATION_UPDATED, { conversation });
    return ok({ conversation: shape.conversation(conversation) });
  }, { body: closed([], { title: text(200), archived: bool, pinned: bool }) });

  add('DELETE', '/v1/conversations/:id', async ({ services, params }) => {
    await removeConversation(services, params.id);
    return ok({ ok: true });
  });

  add('GET', '/v1/conversations/:id/messages', async ({ services: { store }, params, url, principal }) => {
    await findConversation(store, params.id);
    const { before_seq: asked, include_hidden: hidden = false, cursor } = readQuery(url, { before_seq: 'int', include_hidden: 'bool', cursor: 'int' });
    // the hidden rows are what the model was told: memories, results of tools
    if (hidden && principal.kind === 'embed') throw new KapkaError('forbidden', 'an embed token cannot see hidden rows');
    const { limit } = readPage(new URL(`?limit=${url.searchParams.get('limit') ?? ''}`, url), 200);
    const before = asked ?? cursor;
    const where = { conversation_id: params.id, ...(!hidden && { hidden: false }) };
    const { items } = await store.list('messages', { where: { ...where, seq: before === undefined ? { isNull: false } : { lt: before } }, order: [['seq', 'desc']], limit: limit + 1 });
    const page = items.slice(0, limit).reverse();
    // an answer that is being written and words that wait have no number yet; they are the newest
    const open = before === undefined ? (await store.list('messages', { where: { ...where, seq: { isNull: true } }, order: [['created_at', 'asc']], limit: 200 })).items : [];
    const late = [...open.filter((m) => m.status !== 'queued'), ...open.filter((m) => m.status === 'queued')];
    return ok({ items: [...page, ...late].map(shape.message), next_cursor: items.length > limit ? String(page[0].seq) : null });
  }, { auth: 'embed' });

  add('POST', '/v1/conversations/:id/messages', async ({ services, params, body }) => {
    const { text: given, shared_text: shared = '', file_ids: fileIds = [], via = 'web', effort } = await body();
    const old = takeOldShared(given);
    const external = [shared, old.shared].filter((x) => x.trim()).join('\n\n');
    for (const fileId of fileIds) await services.files.get(fileId); // a deleted one is not there any more
    const { message, run, queued } = await services.loop.submitOwnerText({ conversation_id: params.id, text: old.text, file_ids: [...new Set(fileIds)], via, effort, ...(external && { external }) });
    return ok({ message: shape.message(message), run: shape.run(run), queued });
  }, { auth: 'embed', body: closed(['text'], { text: text(MAX_TEXT), shared_text: text(MAX_TEXT), file_ids: ids(20), via: oneOf('web', 'voice'), effort: EFFORT }) });

  add('POST', '/v1/conversations/:id/stop', async ({ services: { store, loop }, params }) => {
    const { active_run_id: active } = await findConversation(store, params.id);
    return ok({ run: active ? shape.run(await loop.stopRun(active, 'owner')) : null });
  }, { auth: 'embed', body: EMPTY });

  add('POST', '/v1/conversations/:id/fork', async ({ services, params, body }) => (
    ok({ conversation: shape.conversation(await fork(services, params.id, (await body()).from_message_id)) }, 201)
  ), { body: closed(['from_message_id'], { from_message_id: id }) });

  add('POST', '/v1/messages/:id/regenerate', async ({ services, params }) => ok({ run: shape.run((await answerAgain(services, params.id)).run) }), { body: EMPTY });

  add('PATCH', '/v1/messages/:id', async ({ services, params, body }) => {
    const { text: words } = await body();
    if (!words.trim()) throw new KapkaError('bad_request', 'an empty message', { userMessage: 'Напиши нещо.' });
    const { message, run } = await answerAgain(services, params.id, { text: words });
    return ok({ message: shape.message(message), run: shape.run(run) });
  }, { body: closed(['text'], { text: text(MAX_TEXT, 1) }) });

  add('POST', '/v1/messages/:id/feedback', async ({ services: { store, proactive }, params, body }) => {
    const { value, note } = await body();
    const message = await findMessage(store, params.id);
    if (message.role !== 'assistant') throw new KapkaError('bad_request', 'only an answer can be rated', { userMessage: 'Може да оцениш само отговор на Тед.' });
    const words = note?.trim();
    const saved = await store.update('messages', params.id, { feedback: value === null ? null : { value, ...(words && { note: words }), at: nowIso() } });
    const run = value === 'down' && words && message.run_id ? await store.get('runs', message.run_id) : null;
    if (run) {
      await proactive.suggest(run, {
        title: `Да запомня: ${words.replace(/\s+/g, ' ').slice(0, 120).toWellFormed()}`, body: 'Това написа, когато отговорът ми не ти хареса.',
        why: 'За да не повтарям същата грешка и занапред.', proposed: { kind: 'memory', payload: { kind: 'preference', text: words } },
      });
    }
    return ok({ message: shape.message(saved) });
  }, { body: closed(['value'], { value: { enum: ['up', 'down', null] }, note: text(1000) }) });

  add('GET', '/v1/search', async ({ services, url }) => {
    const { store, memory, files } = services;
    const { q = '' } = readQuery(url, { q: 'text' });
    const { limit: asked } = readPage(url, 50);
    const limit = url.searchParams.get('limit') ? asked : 20;
    const terms = searchTerms(q);
    if (!terms.length) return ok({ conversations: [], memories: [], pages: [], files: [] });
    const [conversations, memories, pages, found] = await Promise.all([
      searchConversations(store, q, () => true, limit), memory.search(q, { limit }), services.pages.list({ q, limit }), files.list({ q, limit }),
    ]);
    const bodies = await Promise.all(pages.items.map((page) => store.get('pages', page.id)));
    return ok({
      conversations, memories: memories.map(shape.memory), files: found.items.map(shape.file),
      pages: bodies.filter(Boolean).map(({ content_md: body, ...page }) => ({ page: shape.page(page), snippet: snippet(body, terms) })),
    });
  });
}
