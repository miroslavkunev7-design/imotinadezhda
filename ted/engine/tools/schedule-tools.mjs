// Work by the clock or by an event, and single later checks.
import { KapkaError } from '../errors.mjs';
import { describeBg, parseBulgarian, parseRRule, TRIGGER_SCHEMA } from '../recurrence.mjs';
import { localParts, nowIso } from '../time.mjs';
import { bad, choice, cut, explained, id, int, list, need, object, ownTool, resolved, str, taintNow, time, toIso, when, zone } from './owner-tools.mjs';

/** @typedef {import('./registry.mjs').ToolSpec} ToolSpec */
/** @typedef {import('./registry.mjs').ToolContext} ToolContext */

const NO_SCHEDULE = 'Няма такъв график.';
const STATUS_BG = { active: 'работи', paused: 'на пауза', ended: 'приключил' };
const LAST_BG = { done: 'успешно', failed: 'с грешка', skipped: 'прескочено', missed: 'пропуснато' };

// ---------- the trigger ----------

/** The one shape of a trigger (recurrence.mjs), with words for the model. */
const TRIGGER_WORDS = {
  '': 'When it starts. Exactly one of the four forms: phrase, time, once or event. Time and event cannot be combined; make two schedules for that.',
  'time.kind': 'Repeats by a calendar rule.',
  'time.rrule': 'RFC 5545 rule in local time, for example FREQ=WEEKLY;BYDAY=MO,TH;BYHOUR=9;BYMINUTE=0. At most once in 5 minutes.',
  'time.dtstart': 'First local day and time, YYYY-MM-DDTHH:mm, without a zone. Default: now.',
  'time.timezone': 'IANA zone. Default: the zone of the owner.',
  'once.kind': 'One single time.',
  'once.at': 'The time, ISO 8601 with a time zone.',
  'once.timezone': 'IANA zone used to show the time. Default: the zone of the owner.',
  'event.kind': 'Starts when something happens.',
  'event.any': 'One to five sources; any of them starts the work.',
  'event.any.source': 'email = a new mail to Kapka\'s own address; channel = a message in a watched Slack or Teams channel; app = an event of a connected app; watch = a web page changed.',
  'event.any.channel_id': 'Id of the channel, for source channel (required) or email.',
  'event.any.connection_id': 'Id of the connected app, for source app (required).',
  'event.any.event': 'Name of the event, for source app (required), for example mail.new for a new mail in the mailbox of the owner.',
  'event.any.filter': 'Only events that fit all of these.',
  'event.any.filter.from': 'Part of the name or address of the sender.',
  'event.any.filter.contains': 'Words in the subject or text.',
  'event.any.filter.channel': 'Name of the channel.',
  'event.any.url': 'Address of the page, for source watch (required).',
  'event.any.check_every_minutes': 'How often to look at the page. Default 60.',
  'phrase.kind': 'Bulgarian words for the time. Use this form when the owner said the time in words.',
  'phrase.text': 'Only the time, for example „всеки делничен ден в 8:30“ or „на първо число от месеца в 10“.',
};

function withWords(schema, path) {
  const out = structuredClone(schema);
  const words = TRIGGER_WORDS[path];
  if (words) out.description = words;
  if (out.items) out.items = { ...withWords(out.items, path) };
  if (out.properties) for (const [key, sub] of Object.entries(out.properties)) out.properties[key] = withWords(sub, path ? `${path}.${key}` : key);
  return out;
}

const trigger = {
  oneOf: TRIGGER_SCHEMA.oneOf.map((form) => {
    const { description: _none, ...rest } = withWords(form, form.properties.kind.const);
    return rest;
  }),
  description: TRIGGER_WORDS[''],
};

const deliver = object({
  to: choice('main = the main conversation (default); conversation = the one in conversation_id; new_task = a separate task conversation.', ['main', 'conversation', 'new_task']),
  conversation_id: id('With to "conversation"; the present one when left out.'),
  notify: choice('always (default) = tell the result each time; on_change = only when something changed; on_risk = only for a risk or a decision; never.', ['always', 'on_change', 'on_risk', 'never']),
}, ['to'], { description: 'Where the results go and when the owner is told.' });

/** The time in words, before anything is stored. An unclear phrase is refused here already, so nobody approves something that cannot be read. */
function timeWords(given, ctx) {
  const tz = zone(ctx);
  const now = nowIso();
  let complete = given;
  if (given.kind === 'phrase') {
    complete = parseBulgarian(given.text, tz, now);
    if (!complete) throw bad('phrase not understood', `Не разбирам „${cut(given.text, 100)}“. Опитай например „всеки делничен ден в 8:30“, или попитай собственика кога точно.`);
  }
  if (complete.kind !== 'time') return describeBg(complete.kind === 'once' ? { ...complete, at: toIso(complete.at) } : complete, tz);
  const rule = parseRRule(complete.rrule.trim().toUpperCase().replace(/^RRULE:/, ''));
  if (!rule.ok) throw bad(`bad rrule: ${complete.rrule}`, `${rule.error} Използвай формата phrase или поправи rrule.`);
  const local = localParts(now, tz);
  return describeBg({ timezone: tz, ...complete, rrule: complete.rrule.trim().toUpperCase().replace(/^RRULE:/, ''), dtstart: complete.dtstart ?? `${local.date}T${local.time}` }, tz);
}

const deliverTo = (given, ctx) => (given?.to === 'conversation' && !given.conversation_id ? { ...given, conversation_id: ctx.run.conversation_id } : given);

async function checkSkill(name, ctx) {
  if (name === undefined) return;
  try {
    const skill = await ctx.services.skills.get(name);
    if (skill && skill.enabled !== false) return;
  } catch (e) {
    if (e?.code !== 'not_found') throw e;
  }
  throw new KapkaError('not_found', 'no such skill', { userMessage: `Няма включен навик „${cut(name, 60)}“.` });
}

const line = (row, ctx) => `- [${row.id}] „${cut(row.title, 120)}“: ${STATUS_BG[row.status]}, ${describeBg(row.trigger, zone(ctx))}`
  + `${row.next_run_at ? `, следващо ${when(row.next_run_at, ctx)}` : ''}${row.last_run_at ? `, последно ${when(row.last_run_at, ctx)}${row.last_run_status ? ` ${LAST_BG[row.last_run_status]}` : ''}` : ''}`
  + `${row.status === 'paused' && row.state?.paused_reason?.text ? `. Причина за паузата: ${cut(row.state.paused_reason.text, 200)}` : ''}\n  какво прави: ${cut(row.instructions, 200)}`;

const shortSchedule = ({ id: scheduleId, title, status, next_run_at }) => ({ id: scheduleId, title, status, next_run_at });

// ---------- schedules ----------

const scheduleCreate = ownTool({
  name: 'schedule_create',
  description: 'Set up work that starts by itself: repeating ("всяка сутрин в 8"), once at a time, or when something happens (a mail to Kapka, a message in a watched channel, an event of a connected app, a change of a web page). '
    + 'Use it for what the owner wants regularly or at a certain hour. For one later check that belongs to your present work use followup_create; for lasting work without fixed hours use task_create with kind "responsibility". '
    + 'Look at schedule_list first so you do not make a second one for the same thing. When the owner said the time in words, use the form "phrase". An unclear phrase is refused with an example, never guessed: then ask the owner. '
    + 'Each start is a new run that sees only `instructions`. After outside text was read the owner is asked first. Returns the id, the time in words and the next start; tell the owner that time.',
  input_schema: object({
    title: str('Short name in Bulgarian.', 120),
    instructions: str('What to do each time, clear without this conversation: what to look at, what matters, what to write to the owner.', 4000),
    trigger,
    deliver,
    missed_policy: choice('When a start was missed because Kapka was off: run_once = once afterwards (default); skip = never; run_all = every missed one, at most 3.', ['run_once', 'skip', 'run_all']),
    ends_at: time('No starts after this time.'),
    max_runs: int('End after this many starts.', 1, 100000),
    skill: str('Name of a skill whose steps are followed each time, from the list of skills.', 60),
  }, ['title', 'instructions', 'trigger']),
  async resolve(input, ctx) {
    return resolved(`Нов график „${cut(input.title, 120)}“, ${timeWords(input.trigger, ctx)}: ${cut(input.instructions, 200)}`);
  },
  async handler(input, ctx) {
    await checkSkill(input.skill, ctx);
    timeWords(input.trigger, ctx);
    const row = await explained(ctx.services.scheduler.create({
      ...input, deliver: deliverTo(input.deliver ?? { to: 'main' }, ctx), created_by: 'agent', taint: await taintNow(ctx),
      // so its runs have the autonomy and the rules of the task that made it
      ...(ctx.run.task_id ? { task_id: ctx.run.task_id } : {}),
    }));
    return {
      ok: true, text: `Графикът е създаден (${row.id}): ${describeBg(row.trigger, zone(ctx))}.${row.next_run_at ? ` Първо изпълнение: ${when(row.next_run_at, ctx)}.` : ' Ще започне при първото такова събитие.'}`,
      data: { schedule: shortSchedule(row) }, summary: `Създаде график „${cut(row.title, 120)}“, ${describeBg(row.trigger, zone(ctx))}`,
    };
  },
});

const scheduleUpdate = ownTool({
  name: 'schedule_update',
  description: 'Change an existing schedule: its name, instructions, time or event, where results go, or its end. Use it when the owner wants the same work at another time or done differently; do not make a second schedule for that. '
    + 'Put only what changes in `patch`; a new `trigger` or `deliver` replaces the old one completely. To pause, resume or end it use schedule_pause. After outside text was read the owner is asked first. '
    + 'Returns the schedule after the change with its next start.',
  input_schema: object({
    schedule_id: id('Id of the schedule, for example sch_….'),
    patch: object({
      title: str('New name.', 120), instructions: str('The whole new instructions.', 4000), trigger, deliver,
      ends_at: { ...time('No starts after this time; null removes the end.'), type: ['string', 'null'] }, max_runs: { ...int('End after this many starts altogether; null removes the limit.', 1, 100000), type: ['integer', 'null'] },
    }, [], { description: 'At least one field.' }),
  }, ['schedule_id', 'patch']),
  async resolve(input, ctx) {
    const row = await need(ctx, 'schedules', input.schedule_id, NO_SCHEDULE);
    const { patch } = input;
    const what = [
      patch.trigger && `ще е ${timeWords(patch.trigger, ctx)}`, patch.instructions && `ще прави: ${cut(patch.instructions, 200)}`, patch.title && `ще се казва „${cut(patch.title, 120)}“`,
      patch.deliver && 'друго място или известяване за резултатите', (patch.ends_at !== undefined || patch.max_runs !== undefined) && 'друг край',
    ].filter(Boolean);
    return resolved(`Променя графика „${cut(row.title, 120)}“${what.length ? `: ${what.join('; ')}` : ''}`);
  },
  async handler(input, ctx) {
    const row = await need(ctx, 'schedules', input.schedule_id, NO_SCHEDULE);
    const patch = Object.fromEntries(Object.entries(input.patch).filter(([, v]) => v !== undefined));
    if (!Object.keys(patch).length) throw bad('nothing to change', 'Не е казано какво да се промени.');
    if (patch.trigger) timeWords(patch.trigger, ctx);
    if (patch.deliver) patch.deliver = deliverTo(patch.deliver, ctx);
    const now = await taintNow(ctx);
    // what is written after outside text was read marks the next runs too
    patch.taint = { untrusted: Boolean(row.taint?.untrusted || now.untrusted), private: Boolean(row.taint?.private || now.private) };
    const saved = await explained(ctx.services.scheduler.update(row.id, patch, { by: 'agent' }));
    return { ok: true, text: `Графикът е променен.\n${line(saved, ctx)}`, data: { schedule: shortSchedule(saved) }, summary: `Промени графика „${cut(saved.title, 120)}“`, taint: { untrusted: Boolean(row.taint?.untrusted) } };
  },
});

const schedulePause = ownTool({
  name: 'schedule_pause',
  description: 'Pause, resume or end a schedule. pause = no starts until it is resumed; resume = goes on from now, missed starts are not made up; end = finished, it stays only in the list and starts again only with resume. '
    + 'Use it when the owner says so or when the work of the schedule has no more sense. Do not resume something the owner paused unless they ask for it. To change the time or the work use schedule_update. Returns the state and the next start.',
  parallel: true,
  input_schema: object({ schedule_id: id('Id of the schedule.'), action: choice('What to do.', ['pause', 'resume', 'end']) }, ['schedule_id', 'action']),
  async resolve(input, ctx) {
    const row = await need(ctx, 'schedules', input.schedule_id, NO_SCHEDULE);
    return resolved(`${{ pause: 'Слага на пауза', resume: 'Пуска отново', end: 'Прекратява' }[input.action]} графика „${cut(row.title, 120)}“`);
  },
  async handler(input, ctx) {
    await need(ctx, 'schedules', input.schedule_id, NO_SCHEDULE);
    const row = await ctx.services.scheduler[input.action](input.schedule_id);
    return {
      ok: true, text: `Графикът ${row.id} сега е: ${STATUS_BG[row.status]}${row.status === 'active' && row.next_run_at ? `, следващо изпълнение ${when(row.next_run_at, ctx)}` : ''}.`, data: { schedule: shortSchedule(row) },
      summary: `График „${cut(row.title, 120)}“: ${STATUS_BG[row.status]}`,
    };
  },
});

const scheduleRunNow = ownTool({
  name: 'schedule_run_now',
  description: 'Start the work of a schedule once, right now, besides its normal times. Use it when the owner asks to see it now, or to try a new schedule. Do not use it from a run of the same schedule, and not to make up for a missed start: that happens by itself. '
    + 'The work goes on separately and its result goes where the schedule sends it, not to you. Returns the id of the started run.',
  input_schema: object({ schedule_id: id('Id of the schedule.') }, ['schedule_id']),
  async resolve(input, ctx) {
    const row = await need(ctx, 'schedules', input.schedule_id, NO_SCHEDULE);
    return resolved(`Пуска сега графика „${cut(row.title, 120)}“`);
  },
  async handler(input, ctx) {
    const row = await need(ctx, 'schedules', input.schedule_id, NO_SCHEDULE);
    if (ctx.run.schedule_id === row.id) throw bad('a schedule cannot start itself', 'Това е графикът, който се изпълнява в момента. Свърши работата тук.');
    const run = await ctx.services.scheduler.runNow(row.id);
    return { ok: true, text: `Пуснато е изпълнение ${run?.id ?? ''} на „${cut(row.title, 120)}“. Резултатът ще отиде там, където графикът го праща.`, data: { run_id: run?.id ?? null }, summary: `Пусна сега графика „${cut(row.title, 120)}“`, taint: { untrusted: Boolean(row.taint?.untrusted) } };
  },
});

const scheduleList = ownTool({
  name: 'schedule_list',
  description: 'List schedules with their time in words, next start, last result and, for paused ones, the reason. Use it before creating or changing a schedule and in overviews of the day. '
    + 'Without filters it shows active and paused ones. It does not show single later checks (followup_list), tasks (task_list) or meetings in the calendar of the owner (calendar_list). Returns one entry for each with its id.',
  parallel: true, read_only_ok: true,
  input_schema: object({ status: list('Only these states.', { type: 'string', enum: ['active', 'paused', 'ended'], description: 'State of a schedule.' }, 3), limit: int('How many. Default 30.', 1, 50) }),
  async resolve() {
    return resolved('Преглежда графиците');
  },
  async handler(input, ctx) {
    const { items, next_cursor: more } = await ctx.services.scheduler.list({ status: input.status ?? ['active', 'paused'], limit: input.limit ?? 30 });
    if (!items.length) return { ok: true, text: 'Няма такива графици.', data: { items: [] } };
    return { ok: true, text: items.map((row) => line(row, ctx)).join('\n') + (more ? '\n(има и още)' : ''), data: { items: items.map(shortSchedule) }, taint: { untrusted: items.some((row) => row.taint?.untrusted) } };
  },
});

// ---------- follow-ups ----------

const followupCreate = ownTool({
  name: 'followup_create',
  description: 'Wake yourself up once at a later time to check something or go on with work ("ще проверя в четвъртък"). Use it when you promised to look again, when you wait for an answer from somebody, or before a deadline. '
    + 'It continues in the same conversation, or in the conversation of the task you name. For repeating work use schedule_create; to stay inside the present run and wait use task_wait; to remind only the owner, wake up with it and then use notify_owner. '
    + 'At most 180 days ahead. Returns the id and the time; mention that time to the owner when you promised it.',
  parallel: true, read_only_ok: true,
  input_schema: object({
    note: str('What to check and what to do then, clear by itself.', 1000),
    due_at: time('When.'),
    task_id: id('The task it belongs to. Default: the task you work on.'),
    reason: choice('self = own check (default); waiting_reply = somebody has to answer; meeting_action = a promise from a meeting.', ['self', 'waiting_reply', 'meeting_action']),
  }, ['note', 'due_at']),
  async resolve(input, ctx) {
    if (input.task_id) await need(ctx, 'tasks', input.task_id, 'Няма такава задача.');
    return resolved(`Ще провери ${when(toIso(input.due_at), ctx)}: ${cut(input.note, 200)}`);
  },
  async handler(input, ctx) {
    const task = input.task_id && input.task_id !== ctx.run.task_id ? await need(ctx, 'tasks', input.task_id, 'Няма такава задача.') : null;
    const row = await ctx.services.followups.create({
      task_id: task?.id ?? ctx.run.task_id ?? undefined, conversation_id: task?.conversation_id ?? ctx.run.conversation_id, run_id: ctx.run.id, note: input.note, due_at: input.due_at,
      reason: input.reason ?? 'self', created_by: 'agent', read_only: ctx.run.read_only === true, taint: await taintNow(ctx),
    });
    return { ok: true, text: `Записано (${row.id}): ще проверя ${when(row.due_at, ctx)}.`, data: { followup_id: row.id, due_at: row.due_at }, summary: `Ще провери ${when(row.due_at, ctx)}: ${cut(row.note, 160)}` };
  },
});

const followupCancel = ownTool({
  name: 'followup_cancel',
  description: 'Cancel a pending follow-up that is no longer needed, for example because the answer has come. Take the id from followup_list. One that has already fired cannot be cancelled. '
    + 'To move it to another time, create the new one and cancel the old one. It does not touch schedules (schedule_pause) or tasks (task_stop). Returns a confirmation.',
  parallel: true,
  input_schema: object({ followup_id: id('Id of the follow-up, for example fup_….') }, ['followup_id']),
  async resolve(input, ctx) {
    const row = await need(ctx, 'followups', input.followup_id, 'Няма такова напомняне.');
    return resolved(`Отменя проверката „${cut(row.note, 200)}“`);
  },
  async handler(input, ctx) {
    await need(ctx, 'followups', input.followup_id, 'Няма такова напомняне.');
    const row = await ctx.services.followups.cancel(input.followup_id);
    return { ok: true, text: 'Проверката е отменена.', data: { followup_id: row.id }, summary: `Отмени проверка: ${cut(row.note, 160)}` };
  },
});

const REASON_BG = { self: 'собствена проверка', owner: 'поискана от собственика', waiting_reply: 'чака отговор', meeting_action: 'от среща', retry: 'нов опит', run_cap: 'продължение' };

const followupList = ownTool({
  name: 'followup_list',
  description: 'List your pending follow-ups, the soonest first. Use it before creating one for the same thing and in overviews of the day. Those that have fired or were cancelled are not shown. '
    + 'Repeating work is in schedule_list. Returns id, time, note, reason and task of each.',
  parallel: true, read_only_ok: true,
  input_schema: object({ task_id: id('Only those of this task.'), limit: int('How many. Default 20.', 1, 50) }),
  async resolve() {
    return resolved('Преглежда предстоящите проверки');
  },
  async handler(input, ctx) {
    if (input.task_id) await need(ctx, 'tasks', input.task_id, 'Няма такава задача.');
    const { items, next_cursor: more } = await ctx.services.followups.list({ status: ['pending'], task_id: input.task_id, limit: input.limit ?? 20 });
    if (!items.length) return { ok: true, text: 'Няма предстоящи проверки.', data: { items: [] } };
    return {
      ok: true, text: items.map((row) => `- [${row.id}] ${when(row.due_at, ctx)}, ${REASON_BG[row.reason]}${row.task_id ? `, задача ${row.task_id}` : ''}: ${cut(row.note, 300)}`).join('\n') + (more ? '\n(има и още)' : ''),
      data: { items: items.map((row) => ({ id: row.id, due_at: row.due_at })) }, taint: { untrusted: items.some((row) => row.taint?.untrusted) },
    };
  },
});

/** @type {ToolSpec[]} */
export const tools = [scheduleCreate, scheduleUpdate, schedulePause, scheduleRunNow, scheduleList, followupCreate, followupCancel, followupList];
