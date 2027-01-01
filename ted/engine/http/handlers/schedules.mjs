// What Kapka does by the clock or after an event.
import { KapkaError } from '../../errors.mjs';
import { validate } from '../../json.mjs';
import { TRIGGER_SCHEMA, describeBg, occurrencesBetween, parseBulgarian, parseRRule } from '../../recurrence.mjs';
import { addMs, formatBg, localParts, nowIso } from '../../time.mjs';
import { EFFORT, EMPTY, closed, id, line, mine, oneOf, orNull, readPage, readQuery, text, time, whole, wordsOf } from '../input.mjs';
import { ok } from '../router.mjs';
import { shape, shapePage } from '../shapes.mjs';

const NO_SCHEDULE = 'Няма такъв график.';
/** As far as a preview looks: something once in four years still shows. */
const AHEAD_MS = 5 * 366 * 86400000;
const MAX_PREVIEW = 50;

const DELIVER = closed([], { to: oneOf('main', 'conversation', 'new_task'), conversation_id: id, notify: oneOf('always', 'on_change', 'on_risk', 'never') });
const FIELDS = {
  title: line(200), instructions: text(8000, 1), trigger: { type: 'object' }, deliver: DELIVER, missed_policy: oneOf('run_once', 'skip', 'run_all'), ends_at: orNull(time), max_runs: orNull(whole(1, 100000)),
};
const bad = (message, userMessage, details) => new KapkaError('bad_request', message, { userMessage, ...(details && { details }) });

const zoneOf = async (store) => (await store.get('profiles', store.userId))?.timezone ?? 'Europe/Sofia';
const withTime = (tz) => (row) => ({ ...shape.schedule(row), next_run_local: row.next_run_at ? formatBg(row.next_run_at, tz) : null });

/** The same reading as when a schedule is saved, without saving. @returns {{trigger:object, occurrences:string[]}} */
function preview(input, tz, now, count) {
  const unclear = (text) => bad('phrase not understood', `Не разбрах „${String(text).slice(0, 100).toWellFormed()}“. Опитай например „всеки делничен ден в 8:30“.`, { could_not_parse: String(text).slice(0, 300).toWellFormed() });
  const checked = validate(TRIGGER_SCHEMA, input);
  if (!checked.ok) throw bad(`bad trigger: ${checked.errors.join('; ')}`.slice(0, 500), 'Не разбирам кога да се изпълнява.');
  if (input.kind === 'phrase') {
    const parsed = parseBulgarian(input.text, input.timezone ?? tz, now);
    if (!parsed) throw unclear(input.text);
    return preview(parsed, input.timezone ?? tz, now, count);
  }
  if (input.kind === 'event') return { trigger: input, occurrences: [] };
  const zone = input.timezone ?? tz;
  let local;
  try {
    local = localParts(now, zone);
  } catch {
    throw bad('unknown timezone', 'Не познавам такава часова зона.');
  }
  if (input.kind === 'once') {
    const at = new Date(Date.parse(input.at)).toISOString();
    return { trigger: { kind: 'once', at, timezone: zone }, occurrences: at > now ? [at] : [] };
  }
  const trigger = { kind: 'time', rrule: input.rrule.trim().toUpperCase().replace(/^RRULE:/, ''), dtstart: input.dtstart?.slice(0, 16) ?? `${local.date}T${local.time}`, timezone: zone };
  const rule = parseRRule(trigger.rrule);
  if (!rule.ok) throw bad(`bad rrule: ${trigger.rrule}`.slice(0, 300), rule.error, { rrule: rule.error });
  return { trigger, occurrences: occurrencesBetween(trigger, addMs(now, 1), addMs(now, AHEAD_MS), count) };
}

/** @param {ReturnType<typeof import('../router.mjs').createRouter>} router */
export function register(router) {
  const { add } = router;

  add('GET', '/v1/schedules', async ({ services, url }) => {
    const query = readQuery(url, { status: wordsOf('schedules', 'status') });
    return ok(shapePage(await services.scheduler.list({ ...query, ...readPage(url) }), withTime(await zoneOf(services.store))));
  });

  add('POST', '/v1/schedules', async ({ services, body }) => {
    const schedule = await services.scheduler.create({ ...await body(), created_by: 'owner' });
    return ok({ schedule: withTime(await zoneOf(services.store))(schedule) }, 201);
  }, { body: closed(['title', 'instructions', 'trigger'], { ...FIELDS, skill: orNull(text(40, 1)), effort: orNull({ type: 'string', ...EFFORT }) }) });

  add('POST', '/v1/schedules/preview', async ({ services: { store }, body }) => {
    const { trigger: given, count = 5 } = await body();
    const tz = await zoneOf(store);
    const { trigger, occurrences } = preview(given, tz, nowIso(), count);
    return ok({ occurrences, description_bg: describeBg(trigger, tz) });
  }, { body: closed(['trigger'], { trigger: { type: 'object' }, count: whole(1, MAX_PREVIEW) }) });

  add('GET', '/v1/schedules/:id', async ({ services: { store }, params }) => {
    const schedule = await mine(store, 'schedules', params.id, NO_SCHEDULE);
    const { items } = await store.list('runs', { where: { schedule_id: schedule.id }, order: [['created_at', 'desc']], limit: 20 });
    return ok({ schedule: withTime(await zoneOf(store))(schedule), runs: items.map(shape.run) });
  });

  add('PATCH', '/v1/schedules/:id', async ({ services, params, body }) => {
    await mine(services.store, 'schedules', params.id, NO_SCHEDULE);
    return ok({ schedule: withTime(await zoneOf(services.store))(await services.scheduler.update(params.id, await body())) });
    // `keep` and `skill`: the screen of a page and the form of a schedule change them too
  }, { body: closed([], { ...FIELDS, grace_minutes: whole(0, 1440), keep: orNull(text(4000)), skill: orNull(text(40, 1)), effort: orNull({ type: 'string', ...EFFORT }) }) });

  for (const [path, name] of [['pause', 'pause'], ['resume', 'resume'], ['end', 'end']]) {
    add('POST', `/v1/schedules/:id/${path}`, async ({ services, params }) => {
      await mine(services.store, 'schedules', params.id, NO_SCHEDULE);
      return ok({ schedule: withTime(await zoneOf(services.store))(await services.scheduler[name](params.id)) });
    }, { body: EMPTY });
  }

  add('POST', '/v1/schedules/:id/run-now', async ({ services, params }) => {
    const { store, scheduler } = services;
    await mine(store, 'schedules', params.id, NO_SCHEDULE);
    const run = await scheduler.runNow(params.id);
    return ok({ schedule: withTime(await zoneOf(store))(await store.get('schedules', params.id)), ...(run && { run: shape.run(run) }) });
  }, { body: EMPTY });
}
