// Meetings: the sound comes in pieces, the notes are written while people talk.
import { KapkaError } from '../../errors.mjs';
import { addMs, nowIso } from '../../time.mjs';
import { EMPTY, closed, id, line, mine, oneOf, readPage, readQuery, text } from '../input.mjs';
import { ok } from '../router.mjs';
import { shape, shapePage } from '../shapes.mjs';

const MAX_AUDIO = 25 * 1024 * 1024;
/** Whoever presses the reminder a little late must still find the meeting. */
const LATE_MS = 30 * 60000;
const NO_MEETING = 'Тази среща вече я няма.';

/** A header holds only Latin letters, so the words come URL-encoded. */
function readSimText(value) {
  if (!value) return undefined;
  let words;
  try {
    words = decodeURIComponent(value);
  } catch {
    throw new KapkaError('bad_request', 'X-Kapka-Sim-Text must be URL-encoded');
  }
  if (words.includes('\0') || !words.isWellFormed()) throw new KapkaError('bad_request', 'X-Kapka-Sim-Text cannot be stored');
  return words;
}

/** @param {ReturnType<typeof import('../router.mjs').createRouter>} router */
export function register(router) {
  const { add } = router;
  const known = ({ services: { store }, params }) => mine(store, 'meetings', params.id, NO_MEETING);

  add('GET', '/v1/meetings', async ({ services: { meetings }, url }) => ok(shapePage(await meetings.list(readPage(url)), shape.meeting)));
  add('GET', '/v1/meetings/upcoming', async ({ services: { meetings } }) => ok({ items: await meetings.upcoming(addMs(nowIso(), -LATE_MS)) }));

  add('POST', '/v1/meetings', async ({ services: { meetings }, body }) => {
    const { meeting, page } = await meetings.start(await body());
    return ok({ meeting: shape.meeting(meeting), page: shape.page(page) }, 201);
    // the service says in plain words what is missing when nobody has confirmed
  }, { body: closed(['title', 'source'], { title: text(200), source: oneOf('mic', 'mic_system', 'upload'), consent_confirmed: { type: 'boolean' }, calendar_ref: { type: ['object', 'null'] } }) });

  add('POST', '/v1/meetings/prepare', async ({ services: { meetings, store }, body }) => {
    const input = await body();
    if (input.connection_id) await mine(store, 'connections', input.connection_id, 'Няма такова свързано приложение.');
    return ok({ run: shape.run(await meetings.prepare(input)) });
  }, { body: closed([], { event_id: line(500), connection_id: id, title: text(200), attendees: { type: 'array', maxItems: 200, items: { type: ['string', 'object'] } } }) });

  add('POST', '/v1/meetings/:id/audio', async (ctx) => {
    await known(ctx);
    const { req, rawBody, services: { meetings } } = ctx;
    const offset = req.headers.get('x-kapka-offset-ms') ?? '';
    if (!/^\d{1,9}$/.test(offset)) throw new KapkaError('bad_request', 'X-Kapka-Offset-Ms must be a whole number of ms');
    const segments = await meetings.pushAudio(ctx.params.id, {
      audio: await rawBody(), mime: req.headers.get('content-type') ?? '', t_offset_ms: Number(offset), sim_text: readSimText(req.headers.get('x-kapka-sim-text')),
    });
    return ok({ segments: segments.map(shape.segment) });
  }, { max_bytes: MAX_AUDIO });

  add('POST', '/v1/meetings/:id/ask', async (ctx) => {
    await known(ctx);
    return ok({ run: shape.run(await ctx.services.meetings.ask(ctx.params.id, (await ctx.body()).text)) });
  }, { body: closed(['text'], { text: text(8000, 1) }) });

  for (const name of ['stop', 'cancel']) {
    add('POST', `/v1/meetings/:id/${name}`, async (ctx) => {
      await known(ctx);
      return ok({ meeting: shape.meeting(await ctx.services.meetings[name](ctx.params.id)) });
    }, { body: EMPTY });
  }

  add('GET', '/v1/meetings/:id', async (ctx) => {
    await known(ctx);
    const { meeting, segments, page, conversation } = await ctx.services.meetings.detail(ctx.params.id);
    return ok({ meeting: shape.meeting(meeting), segments: segments.map(shape.segment), page: shape.page(page), conversation: shape.conversation(conversation) });
  });

  add('PATCH', '/v1/meetings/:id', async (ctx) => {
    await known(ctx);
    return ok({ meeting: shape.meeting(await ctx.services.meetings.update(ctx.params.id, await ctx.body())) });
  }, { body: closed([], { title: text(200), action_items: { type: 'array', maxItems: 200, items: { type: 'object' } } }) });

  add('DELETE', '/v1/meetings/:id', async (ctx) => {
    await known(ctx);
    const { part = ['all'] } = readQuery(ctx.url, { part: ['audio', 'transcript', 'all'] });
    if (part.length > 1) throw new KapkaError('bad_request', 'one part at a time');
    await ctx.services.meetings.remove(ctx.params.id, part[0]);
    return ok({ ok: true });
  });
}
