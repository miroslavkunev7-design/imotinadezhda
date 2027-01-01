// Files and pages. A file is never shown as a page of ours: a picture or a PDF opens, everything else is only saved.
import { KapkaError } from '../../errors.mjs';
import { EMPTY, bool, closed, id, line, mine, oneOf, orNull, readPage, readQuery, text, time, whole, wordsOf } from '../input.mjs';
import { ok } from '../router.mjs';
import { shape, shapePage } from '../shapes.mjs';

const MB = 1024 * 1024;
const MAX_FILE = 25 * MB;
/** The form around the file. */
const MAX_FORM = MAX_FILE + MB;
const MAX_PAGE = 1000000;
const PAGE_BODY = 4 * MB;

const starts = (bytes, ...codes) => codes.every((c, i) => bytes[i] === c);
/** What may open in the browser, when the first bytes say the same. */
const INLINE = {
  'image/png': (b) => starts(b, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a),
  'image/jpeg': (b) => starts(b, 0xff, 0xd8, 0xff),
  'image/gif': (b) => starts(b, 0x47, 0x49, 0x46, 0x38),
  'image/webp': (b) => starts(b, 0x52, 0x49, 0x46, 0x46) && starts(b.subarray(8), 0x57, 0x45, 0x42, 0x50),
  'application/pdf': (b) => starts(b, 0x25, 0x50, 0x44, 0x46, 0x2d),
};

/** The name in a header: letters outside ASCII travel in the second form. */
function disposition(kind, name) {
  const plain = name.replace(/[^\x20-\x7e]|["\\;%]/g, '_');
  return `${kind}; filename="${plain}"; filename*=UTF-8''${encodeURIComponent(name.toWellFormed()).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`;
}

/** @param {{name:string, mime:string}} file @param {Uint8Array} bytes */
export function fileResponse(file, bytes) {
  const shows = Object.hasOwn(INLINE, file.mime) && INLINE[file.mime](bytes);
  return new Response(bytes, {
    headers: {
      // a type that a browser could run is not even named
      'Content-Type': shows ? file.mime : 'application/octet-stream', 'Content-Length': String(bytes.length), 'Content-Disposition': disposition(shows ? 'inline' : 'attachment', file.name),
      'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "sandbox; default-src 'none'", 'Cross-Origin-Resource-Policy': 'same-site', 'Cache-Control': 'private, no-store',
    },
  });
}

/** A guest sees the files that the shared page shows, and not one whose id the guest has put there. */
async function isOnPage({ store }, share, fileId) {
  const page = await store.get('pages', share.page_id);
  if (!page || page.trashed_at || !/^fil_[0-9a-z]+$/i.test(fileId)) return false;
  const holds = (body) => new RegExp(`(?<![0-9A-Za-z_])${fileId}(?![0-9A-Za-z_])`).test(body);
  if (!holds(page.content_md)) return false;
  if (page.updated_by !== 'guest') return true;
  const { items } = await store.list('page_versions', { where: { page_id: page.id, by: { neq: 'guest' }, content_md: { like: `%${fileId.replace(/[\\%_]/g, '\\$&')}%` } }, limit: 50 });
  return items.some((version) => holds(version.content_md));
}

async function readForm(req, bytes) {
  const type = req.headers.get('content-type') ?? '';
  if (!/^multipart\/form-data\s*;/i.test(type)) throw new KapkaError('bad_request', 'the file must come as multipart/form-data', { userMessage: 'Файлът не пристигна. Опитай пак.' });
  let form;
  try {
    form = await new Response(bytes, { headers: { 'content-type': type } }).formData();
  } catch {
    throw new KapkaError('bad_request', 'the form cannot be read', { userMessage: 'Файлът пристигна повреден. Опитай пак.' });
  }
  const names = [...form.keys()];
  const extra = names.find((name) => !['file', 'conversation_id', 'task_id', 'outside'].includes(name));
  if (extra !== undefined || new Set(names).size !== names.length) throw new KapkaError('bad_request', 'an unknown or repeated field in the form');
  const file = form.get('file');
  if (!file || typeof file === 'string') throw new KapkaError('bad_request', 'there is no file in the form', { userMessage: 'Избери файл.' });
  const field = (name) => {
    const value = form.get(name);
    if (value !== null && typeof value !== 'string') throw new KapkaError('bad_request', `${name} must be text`);
    return value || undefined;
  };
  const outside = field('outside');
  if (outside !== undefined && outside !== 'true') throw new KapkaError('bad_request', 'outside may only be true');
  return { file, conversation_id: field('conversation_id'), task_id: field('task_id'), outside: outside === 'true' };
}

/** @param {ReturnType<typeof import('../router.mjs').createRouter>} router */
export function register(router) {
  const { add } = router;

  add('POST', '/v1/files', async ({ req, services: { store, files }, rawBody }) => {
    const { file, conversation_id, task_id, outside } = await readForm(req, await rawBody());
    if (conversation_id) await mine(store, 'conversations', conversation_id, 'Този разговор вече го няма.');
    if (task_id) await mine(store, 'tasks', task_id, 'Няма такава задача.');
    const saved = await files.put(new Uint8Array(await file.arrayBuffer()), { name: file.name, mime: file.type, origin: 'upload', conversation_id, task_id, ...(outside && { untrusted: true }) });
    return ok({ file: shape.file(saved) }, 201);
  }, { max_bytes: MAX_FORM });

  add('GET', '/v1/files', async ({ services: { files }, url }) => {
    const { origin, ...query } = readQuery(url, { q: 'text', task_id: 'text', conversation_id: 'text', origin: wordsOf('files', 'origin') });
    if (origin?.length > 1) throw new KapkaError('bad_request', 'one origin at a time');
    return ok(shapePage(await files.list({ ...query, ...(origin && { origin: origin[0] }), ...readPage(url) }), shape.file));
  });

  add('GET', '/v1/files/:id', async ({ services, params, principal }) => {
    const { store, files } = services;
    const missing = () => new KapkaError('not_found', 'no such file', { userMessage: 'Няма такъв файл.' });
    if (principal.kind === 'share' && !await isOnPage(services, principal.share, params.id)) throw missing();
    const file = await files.get(params.id);
    const bytes = await store.getBlob(file.id);
    if (!bytes) throw missing();
    return fileResponse(file, bytes);
  }, { auth: ['owner', 'share'] });

  // the text of a document as Kapka reads it, so that a line the owner points at is the same line for both
  add('GET', '/v1/files/:id/text', async ({ services: { files }, params }) => {
    const file = await files.get(params.id);
    if (!file.text_extract?.trim()) throw new KapkaError('not_found', 'no text in this file', { userMessage: 'В този файл няма текст, който мога да прочета.' });
    return ok({ text: file.text_extract });
  });

  add('GET', '/v1/files/:id/places', async ({ services: { files }, params }) => ok({ conversations: (await files.places(params.id)).map(shape.conversation) }));

  add('DELETE', '/v1/files/:id', async ({ services: { files }, params }) => {
    await files.get(params.id);
    await files.remove(params.id);
    return ok({ ok: true });
  });

  // ---------- pages ----------

  add('GET', '/v1/pages', async ({ services: { pages }, url }) => {
    const { kind, ...query } = readQuery(url, { q: 'text', kind: wordsOf('pages', 'kind'), task_id: 'text', trashed: 'bool' });
    if (kind?.length > 1) throw new KapkaError('bad_request', 'one kind at a time');
    return ok(shapePage(await pages.list({ ...query, ...(kind && { kind: kind[0] }), ...readPage(url) }), shape.page));
  });

  add('POST', '/v1/pages', async ({ services: { store, pages }, body }) => {
    const input = await body();
    if (input.task_id) await mine(store, 'tasks', input.task_id, 'Няма такава задача.');
    return ok({ page: shape.page(await pages.create({ ...input, by: 'owner' })) }, 201);
  }, { body: closed(['title', 'content_md'], { title: text(300), content_md: text(MAX_PAGE), kind: oneOf('page', 'brief', 'report', 'slides'), task_id: id, untrusted: { const: true } }), max_bytes: PAGE_BODY });

  add('GET', '/v1/pages/:id', async ({ services: { store, pages }, params }) => {
    const page = await pages.get(params.id);
    const [comments, shares, schedule] = await Promise.all([pages.comments(page.id), pages.shares(page.id), page.schedule_id ? store.get('schedules', page.schedule_id) : null]);
    return ok({ page: shape.page(page), comments: comments.map(shape.comment), shares: shares.map(shape.share), ...(schedule && { schedule: shape.schedule(schedule) }) });
  });

  add('PATCH', '/v1/pages/:id', async ({ services: { pages }, params, body }) => {
    const { edits, base_version: base, ...patch } = await body();
    if (edits && Object.keys(patch).length) throw new KapkaError('bad_request', 'either edits or the whole text');
    const page = edits ? await pages.edit(params.id, edits, base, 'owner') : await pages.update(params.id, { ...patch, base_version: base, by: 'owner' });
    return ok({ page: shape.page(page) });
  }, {
    body: closed(['base_version'], { title: text(300), content_md: text(MAX_PAGE), base_version: whole(1, 2147483647), edits: { type: 'array', minItems: 1, maxItems: 100, items: { type: 'object' } } }),
    max_bytes: PAGE_BODY,
  });

  add('GET', '/v1/pages/:id/versions', async ({ services: { pages }, params }) => (
    ok({ items: (await pages.versions(params.id)).map(({ version, by, created_at }) => ({ version, by, created_at })) })
  ));

  add('GET', '/v1/pages/:id/versions/:n', async ({ services: { pages }, params }) => {
    if (!/^[1-9]\d{0,8}$/.test(params.n)) throw new KapkaError('bad_request', 'the version must be a number');
    return ok({ version: shape.version(await pages.version(params.id, Number(params.n))) });
  });

  // the only way to take the mark of outside words away: the owner, and exactly the version that was shown
  add('POST', '/v1/pages/:id/own', async ({ services: { pages }, params, body }) => ok({ page: shape.page(await pages.takeAsOwn(params.id, (await body()).version)) }), {
    body: closed(['version'], { version: whole(1, 2147483647) }),
  });

  for (const name of ['trash', 'restore']) {
    add('POST', `/v1/pages/:id/${name}`, async ({ services: { pages }, params }) => ok({ page: shape.page(await pages[name](params.id)) }), { body: EMPTY });
  }

  add('POST', '/v1/pages/:id/comments', async ({ services: { store, pages }, params, body }) => {
    const comment = await pages.comment(params.id, { ...await body(), author: 'owner' });
    const run = comment.run_id ? await store.get('runs', comment.run_id) : null;
    return ok({ comment: shape.comment(comment), ...(run && { run: shape.run(run) }) }, 201);
  }, { body: closed(['text'], { text: text(10000, 1), anchor: orNull({ type: 'object' }), to_agent: bool, parent_id: id }) });

  add('POST', '/v1/pages/comments/:id/resolve', async ({ services: { pages }, params }) => ok({ comment: shape.comment(await pages.resolveComment(params.id)) }), { body: EMPTY });

  add('POST', '/v1/pages/:id/conversation', async ({ services: { pages }, params }) => ok({ conversation: shape.conversation(await pages.conversation(params.id)) }), { body: EMPTY });

  add('POST', '/v1/pages/:id/ask', async ({ services: { store, pages }, params, body }) => {
    const run = await pages.ask(params.id, await body());
    const message = await store.findOne('messages', { where: { run_id: run.id, role: 'user', hidden: false }, order: [['created_at', 'asc']] });
    return ok({ run: shape.run(run), message: message ? shape.message(message) : null, queued: !message });
  }, { body: closed(['text', 'mode'], { text: text(20000, 1), mode: oneOf('answer', 'edit'), key: { type: 'string', pattern: '^[\\w-]{8,64}$' } }) });

  add('POST', '/v1/pages/:id/shares', async ({ services: { pages }, params, body }) => {
    const { share, url } = await pages.share(params.id, await body());
    return ok({ share: shape.share(share), url }, 201);
  }, { body: closed(['access'], { access: oneOf('view', 'comment', 'edit'), label: text(200), expires_at: orNull(time) }) });

  add('DELETE', '/v1/pages/shares/:id', async ({ services: { pages }, params }) => {
    await pages.revokeShare(params.id);
    return ok({ ok: true });
  });

  add('POST', '/v1/pages/:id/auto-refresh', async ({ services: { pages }, params, body }) => ok({ schedule: shape.schedule(await pages.autoRefresh(params.id, await body())) }), {
    body: closed(['instructions', 'keep'], { phrase: line(500), rrule: line(500), dtstart: line(40), timezone: line(64), instructions: text(4000, 1), keep: text(4000) }),
  });
}
