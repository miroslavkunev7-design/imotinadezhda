// Kapka looks around on its own, only by reading, and proposes. Nothing it proposes happens before the owner accepts.
import { KapkaError } from './errors.mjs';
import { EVENTS } from './events.mjs';
import { canonical, validate } from './json.mjs';
import { describeBg, parseBulgarian, parseRRule, TRIGGER_SCHEMA } from './recurrence.mjs';
import { hashCanonical } from './secrets.mjs';
import { addMs, formatBg, fromLocal, localParts, nowIso } from './time.mjs';

/** @typedef {import('./types.mjs').Suggestion} Suggestion */
/** @typedef {import('./types.mjs').Run} Run */
/** @template T @typedef {import('./types.mjs').ResultPage<T>} ResultPage */
/** @typedef {Object} Proactive
 * @property {(nowIso:string) => Promise<Run|null>} maybeRun   null = not now
 * @property {(run:Run, s:{title:string, body:string, why:string, sources?:Suggestion['sources'], proposed?:Suggestion['proposed']}) => Promise<Suggestion|null>} suggest   null = already proposed, or five today
 * @property {(id:string, action:'accept'|'dismiss'|'snooze', opts?:{until?:string, confirm?:boolean}) => Promise<{suggestion:Suggestion, created?:object}>} act
 * @property {(query?:{status?:string[], cursor?:string, limit?:number}) => Promise<ResultPage<Suggestion>>} list
 */

const MINUTE = 60000;
const DAY = 86400000;
const MAX_PER_DAY = 5;
const DEFAULT_INTERVAL = 180;

// ---------- What was refused ----------

const SMALL = new Set('да ли се си е са и на за в във с със от до по ти ми го я а че'.split(' '));
const ALIKE = 0.7;
const clean = (value) => String(value ?? '').normalize('NFKC').replace(/[\p{Cf}\p{Mn}]/gu, '');
/** Words, addresses and numbers; without signs and small words. */
const wordsIn = (value) => (clean(value).toLowerCase().match(/[\p{L}\p{N}](?:[\p{L}\p{N}@._:/+-]*[\p{L}\p{N}])?/gu) ?? []).filter((w) => !SMALL.has(w));
const ENDING = /^(?:а|я|и|ът|ят|та|то|те|ите)?$/u;
/** One word with or without an article or a plural ending. */
function sameWord(v, w) {
  if (v === w) return true;
  let n = 0;
  while (n < v.length && v[n] === w[n]) n += 1;
  return n >= 4 && ENDING.test(v.slice(n)) && ENDING.test(w.slice(n));
}
/** What makes two alike texts speak of different things: numbers, addresses, a "no". */
const marksIn = (words) => words.filter((w) => /[\p{N}@/]|\.\p{L}/u.test(w) || ['не', 'без', 'недей', 'никога'].includes(w)).sort().join(' ');
const namesIn = (value) => new Set((clean(value).match(/(?<=\S\s+)\p{Lu}[\p{L}-]+/gu) ?? []).map((w) => w.toLowerCase()));
const TIMES = /^(?:януари|февруари|март|април|май$|юни|юли|август|септември|октомври|ноември|декември|понеделник|вторник|сряда|четвъртък|петък|събот|недел|днес|утре|вчера|вдругиден|сутрин|обед|следобед|вечер|ежеднев|дневе?н|седмич|месеч|тримесеч|годиш|първ|втор|трет|четвърт)/;
const timesIn = (words) => new Set(words.map((w) => TIMES.exec(w)?.[0]).filter(Boolean));
const clash = (p, q) => p.difference(q).size > 0 && q.difference(p).size > 0;
/** Alike words, but another number, address, person or time: different work. */
const apart = (a, b) => marksIn(wordsIn(a)) !== marksIn(wordsIn(b)) || clash(namesIn(a), namesIn(b)) || clash(timesIn(wordsIn(a)), timesIn(wordsIn(b)));

/** 'different', 'same' or 'unclear' for two texts. They are only compared as data: nothing here is shown to a model or followed. @param {string} a @param {string} b */
export function compareTexts(a, b) {
  const [x, y] = [wordsIn(a), wordsIn(b)];
  if (!x.length || !y.length) return 'different';
  if (x.join(' ') === y.join(' ')) return 'same';
  if (apart(a, b)) return 'different';
  if (x.length === y.length && x.every((w, i) => sameWord(w, y[i]))) return 'same';
  const [s, t] = [[...new Set(x)], [...new Set(y)]];
  if (Math.min(s.length, t.length) < 3) return 'different';
  const common = Math.min(s.filter((v) => t.some((w) => sameWord(v, w))).length, t.filter((v) => s.some((w) => sameWord(v, w))).length);
  return common / (s.length + t.length - common) >= ALIKE ? 'unclear' : 'different';
}

const mainText = ({ kind, payload: p }) => (kind === 'task' ? p.brief?.goal : kind === 'schedule' ? p.instructions : p.text) ?? '';

/** A new proposal against one that the owner refused. @param {{title:string, proposed?:Suggestion['proposed']}} next @param {{title:string, proposed?:Suggestion['proposed']}} refused @returns {'different'|'same'|'unclear'} */
export function compareProposals(next, refused) {
  const title = compareTexts(next.title, refused.title);
  if (title === 'same') return 'same';
  const [a, b] = [next.proposed, refused.proposed];
  if (!a || !b) return title;
  if (a.kind !== b.kind) return 'different';
  if (canonical(a.payload) === canonical(b.payload)) return 'same';
  // a rule is exact: other conditions are another rule; another time or another recipient is other work
  if (a.kind === 'rule' || a.payload.to !== b.payload.to || canonical(a.payload.trigger ?? null) !== canonical(b.payload.trigger ?? null)) return 'different';
  if (apart(next.title, refused.title)) return 'different';
  const main = compareTexts(mainText(a), mainText(b));
  return main === 'different' && a.kind === 'memory' ? 'different' : main === 'different' ? title : 'unclear';
}

// ---------- What may be proposed ----------

const text = (maxLength, minLength = 1) => ({ type: 'string', minLength, maxLength });
const line = (maxLength) => ({ ...text(maxLength), pattern: '^[^\\n\\r]*$' });
const list = (items, maxItems = 50) => ({ type: 'array', minItems: 1, maxItems, items });
const closed = (required, properties) => ({ type: 'object', additionalProperties: false, required, properties });
const time = { type: 'string', format: 'date-time' };

const MATCH = closed([], {
  tools: list(text(100)), classes: list({ enum: ['internal', 'read', 'write', 'send', 'spend', 'delete'] }), apps: list(text(100)), app_tools: list(text(200)),
  targets: list(line(500)), target_match: { enum: ['exact', 'glob'] }, run_kinds: list(text(20)), task_ids: list(text(40)), schedule_ids: list(text(40)),
  content_has: list(line(300), 20),
});

/** One closed schema per kind, the same bodies as in the API. */
const PAYLOADS = {
  task: closed(['kind', 'title', 'brief'], {
    kind: { enum: ['responsibility', 'task'] }, title: line(120), start: { type: 'boolean' }, due_at: time, run_on: { enum: ['none', 'cloud', 'local'] }, computer_id: text(40),
    brief: closed(['goal'], {
      goal: text(4000), sources: { type: 'array', maxItems: 50, items: text(500) }, done_when: text(1000, 0), constraints: text(2000, 0), autonomy: { enum: ['plan', 'draft', 'act'] },
      notify_when: text(1000, 0), stop_when: text(1000, 0), check_every_hours: { type: 'integer', minimum: 1, maximum: 168 },
    }),
  }),
  schedule: closed(['title', 'instructions', 'trigger'], {
    title: line(200), instructions: text(4000), trigger: TRIGGER_SCHEMA, missed_policy: { enum: ['run_once', 'skip', 'run_all'] }, ends_at: time,
    max_runs: { type: 'integer', minimum: 1 }, skill: text(40), effort: { enum: ['low', 'medium', 'high', 'xhigh', 'max'] },
    deliver: closed(['to'], { to: { enum: ['main', 'conversation', 'new_task'] }, conversation_id: text(40), notify: { enum: ['always', 'on_change', 'on_risk', 'never'] } }),
  }),
  message: closed(['kind', 'to', 'text'], { kind: { enum: ['email', 'telegram', 'viber', 'sms', 'slack', 'teams'] }, to: line(300), text: text(8000) }),
  memory: closed(['kind', 'text'], { kind: { enum: ['preference', 'fact', 'decision', 'instruction', 'person', 'project', 'note'] }, text: text(2000) }),
  instructions: closed(['text'], { text: text(4000) }),
  rule: {
    oneOf: [
      closed(['effect', 'match'], { effect: { enum: ['ask', 'deny'] }, match: MATCH }),
      closed(['effect', 'match'], {
        effect: { const: 'allow' }, expires_at: time,
        match: closed(['tools', 'targets'], {
          tools: list(text(100), 1), targets: list(line(500), 1), target_match: { const: 'exact' }, schedule_ids: list(text(40), 1), task_ids: list(text(40), 1), content_has: list(line(300), 20), content_lacks: list(line(300), 20),
        }),
      }),
    ],
  },
};

const PROPOSAL = closed(['title', 'body', 'why'], {
  title: line(200), body: text(4000), why: text(2000),
  sources: { type: 'array', maxItems: 20, items: closed(['label', 'ref'], { label: text(300), ref: text(2000) }) },
  proposed: { type: ['object', 'null'], additionalProperties: false, required: ['kind', 'payload'], properties: { kind: { enum: Object.keys(PAYLOADS) }, payload: { type: 'object' } } },
});

/** What gives access or changes how Kapka is reached is never permitted ahead by a card. */
const GIVES_ACCESS = new Set(['email_setup', 'channel_watch', 'site_signin_request', 'page_share']);
const EFFECT_BG = { allow: 'Разрешава без да пита', ask: 'Винаги пита', deny: 'Забранява' };
const CLASS_BG = { internal: 'вътрешни действия', read: 'четене', write: 'писане', send: 'изпращане', spend: 'плащане', delete: 'изтриване' };
const MEMORY_BG = { preference: 'предпочитание', fact: 'факт', decision: 'решение', instruction: 'указание', person: 'човек', project: 'проект', note: 'бележка' };
const AUTONOMY_BG = { plan: 'само план', draft: 'подготвя, но не изпраща', act: 'действа сам, по твоите правила' };

const bad = (message, userMessage, details) => new KapkaError('bad_request', message, { userMessage, details });

function check(schema, value, what) {
  const result = validate(schema, value);
  if (!result.ok) throw bad(`bad ${what}: ${result.errors.join('; ')}`, 'Предложението не е пълно или не е позволено.', { errors: result.errors });
}

/** @param {object} match @param {Map<string,string>} [names] titles of the tasks and schedules @returns {string} */
function matchBg(match, names = new Map()) {
  const named = (ids) => ids.map((one) => (names.has(one) ? `„${names.get(one)}“` : one)).join(', ');
  const parts = [
    match.tools && `инструменти: ${match.tools.join(', ')}`, match.classes && match.classes.map((c) => CLASS_BG[c]).join(', '), match.apps && `приложения: ${match.apps.join(', ')}`,
    match.app_tools && `действия: ${match.app_tools.join(', ')}`, match.targets && `за: ${match.targets.join(', ')}`, match.run_kinds && `при работа от вид: ${match.run_kinds.join(', ')}`,
    match.task_ids && `само по задача: ${named(match.task_ids)}`, match.schedule_ids && `само по график: ${named(match.schedule_ids)}`,
    match.content_has && `само ако съдържа: ${match.content_has.map((s) => `„${s}“`).join(', ')}`, match.content_lacks && `не и ако съдържа: ${match.content_lacks.map((s) => `„${s}“`).join(', ')}`,
  ];
  return parts.filter(Boolean).join('; ');
}

/** @param {{store:import('./store/store.mjs').UserStore, services:object, emit:Function}} deps @returns {Proactive} */
export function createProactive({ store, services, emit }) {
  async function timezone() {
    return (await store.get('profiles', store.userId))?.timezone ?? 'Europe/Sofia';
  }

  // ---------- The check ----------

  async function maybeRun(at) {
    const now = new Date(Date.parse(at)).toISOString();
    const agent = await store.findOne('agents');
    const settings = await store.get('settings', store.userId);
    const features = settings?.features ?? {};
    if (agent?.state !== 'active' || features.proactive === false) return null;
    if (isQuiet(settings?.notifications?.quiet_hours ?? { enabled: true, from: '22:00', to: '07:30' }, localParts(now, await timezone()).time)) return null;
    const last = await store.findOne('runs', { where: { kind: 'proactive' }, order: [['created_at', 'desc']] });
    const interval = Math.max(1, Number(features.proactive_interval_minutes) || DEFAULT_INTERVAL) * MINUTE;
    if (last && Date.parse(now) - Date.parse(last.created_at) < interval) return null;
    const work = await store.findOne('tasks', { where: { kind: 'responsibility', archived: false, status: { in: ['queued', 'running', 'waiting_owner', 'waiting_approval', 'sleeping'] } } })
      ?? await store.findOne('connections', { where: { enabled: true, status: 'connected' } });
    if (!work) return null;

    const conversation = await store.insert('conversations', { kind: 'proactive', title: 'Проверка по собствена инициатива' });
    const run = await services.loop.startRun({
      kind: 'proactive', conversation_id: conversation.id, trigger: { type: 'proactive', ref: null }, read_only: true, text: services.prompts.proactive,
      effort: settings?.model?.effort_proactive ?? 'low',
      occurrence_key: `pro:${last?.id ?? 'first'}`, // two workers that saw the same last check start one new check
    });
    if (run.conversation_id !== conversation.id) await store.remove('conversations', conversation.id);
    return run;
  }

  // ---------- Proposals ----------

  /** The rules that a schema cannot say. @param {{kind:string, payload:object}} proposed */
  async function checkProposed({ kind, payload }) {
    check(PAYLOADS[kind], payload, `payload of '${kind}'`);
    if (kind === 'schedule') {
      const { trigger } = payload;
      if (trigger.kind === 'phrase' && !parseBulgarian(trigger.text, await timezone(), nowIso())) throw bad('phrase not understood', `Не разбирам „${trigger.text}“.`, { could_not_parse: trigger.text });
      const rule = trigger.kind === 'time' ? parseRRule(trigger.rrule) : { ok: true };
      if (!rule.ok) throw bad(`bad rrule: ${trigger.rrule}`, rule.error);
    }
    if (kind !== 'rule') return;
    for (const [key, collection, missing] of [['schedule_ids', 'schedules', 'Няма такъв график.'], ['task_ids', 'tasks', 'Няма такава задача.']]) {
      for (const one of payload.match[key] ?? []) {
        const row = await store.get(collection, one);
        if (!row) throw bad(`no such row in ${collection}: ${one}`, missing);
        if (payload.effect === 'allow' && row.taint?.untrusted) throw bad(`${one} was made from outside text`, 'Тази работа е направена по чужд текст, затова за нея не може да се предлага разрешение.');
      }
    }
    if (!Object.keys(payload.match).some((key) => key !== 'target_match')) throw bad('a rule needs at least one condition', 'Правилото няма условие, за какво се отнася.');
    if (payload.effect !== 'allow') return;
    if (payload.expires_at !== undefined && Date.parse(payload.expires_at) <= Date.parse(nowIso())) throw bad('expires_at is over', 'Срокът на разрешението вече е минал.');
    const [name] = payload.match.tools;
    const tool = services.tools.get(name);
    // app_call is refused too: what it really does is decided by the app, so it could be a payment
    if (!tool || name === 'app_call' || GIVES_ACCESS.has(name) || ['spend', 'delete'].includes(tool.action_class) || tool.always_scope === 'none' || /[*?]/.test(payload.match.targets[0])) {
      throw bad(`an allow rule for ${name} cannot be proposed`, 'Такова разрешение не може да се предлага. Ако го искаш, направи правилото сам.');
    }
  }

  /** What will happen on "Приеми", written from the payload and not from the model's words about it. */
  async function describe({ kind, payload: p }) {
    if (kind === 'task') {
      const b = p.brief;
      return [`Нова ${p.kind === 'responsibility' ? 'постоянна отговорност' : 'задача'}: „${p.title}“${p.start === false ? ' (без да започва)' : ''}.`, `Цел: ${b.goal}`,
        b.sources?.length && `Източници: ${b.sources.join(', ')}`, b.constraints && `Ограничения: ${b.constraints}`, b.autonomy && `Свобода: ${AUTONOMY_BG[b.autonomy]}`].filter(Boolean).join('\n');
    }
    if (kind === 'schedule') {
      const tz = await timezone();
      const trigger = p.trigger.kind === 'phrase' ? parseBulgarian(p.trigger.text, tz, nowIso()) : p.trigger;
      const complete = trigger.kind === 'time' ? { dtstart: `${localParts(nowIso(), tz).date}T${localParts(nowIso(), tz).time}`, timezone: tz, ...trigger } : trigger;
      return `Нов график „${p.title}“: ${describeBg(complete, tz)}.\nКакво прави: ${p.instructions}`;
    }
    if (kind === 'message') return `Съобщение (${p.kind}) до ${p.to}:\n${p.text}`;
    if (kind === 'memory') return `Нова бележка (${MEMORY_BG[p.kind]}): ${p.text}`;
    if (kind === 'instructions') return `Към постоянните указания се добавя: ${p.text}`;
    return `${await ruleTitle(p)}.${p.expires_at ? `\nВажи до ${formatBg(p.expires_at, await timezone())}.` : ''}${p.effect === 'allow' ? '\nПлащане, изтриване, нов получател и по-строгите ти правила пак питат. Спираш го по всяко време от „Правила“.' : ''}`;
  }

  async function ruleTitle({ effect, match }) {
    const rows = [...await Promise.all((match.schedule_ids ?? []).map((one) => store.get('schedules', one))), ...await Promise.all((match.task_ids ?? []).map((one) => store.get('tasks', one)))];
    return `${EFFECT_BG[effect]}: ${matchBg(match, new Map(rows.filter(Boolean).map((row) => [row.id, row.title])))}`;
  }

  /** Outside text never becomes a rule, an instruction or something that is known for sure, however many times the owner clicks. */
  function refuseOutside({ kind, payload }) {
    if (!['rule', 'instructions'].includes(kind) && !(kind === 'memory' && (!['note', 'fact'].includes(payload.kind) || payload.pinned))) return;
    throw new KapkaError('denied_by_rule', 'a run with outside content cannot propose a rule, instructions or a lasting preference', {
      userMessage: 'След четене на чужд текст не мога да предлагам правила, указания и трайни предпочитания. Ако го искаш, напиши го сам.',
    });
  }

  async function suggest(run, s) {
    const given = { title: s.title, body: s.body, why: s.why, sources: s.sources ?? [], proposed: s.proposed ?? null };
    check(PROPOSAL, given, 'suggestion');
    if (given.proposed) {
      // the row is fresher than the object: outside text may have come in during this very step
      const current = await store.get('runs', run.id);
      await checkProposed(given.proposed);
      if (run.taint?.untrusted || !current || current.taint?.untrusted) refuseOutside(given.proposed);
      given.body = `Ако приемеш:\n${await describe(given.proposed)}\n\n${given.body}`;
    }
    // what the owner has just asked for in words is not an idea of Kapka's: it may be shown again and is not counted among the five
    const wished = given.proposed?.kind === 'rule' && run.trigger?.type === 'owner_message';
    const dedupe_key = await hashCanonical(wished ? [run.id, given.proposed.payload] : given.title.trim().toLowerCase().replace(/\s+/g, ' '));
    if (await store.findOne('suggestions', { where: { dedupe_key } })) return null;
    // the same in other words as something refused, or too near to tell: it is not shown and nothing is done
    if (!wished) {
      const { items: refused } = await store.list('suggestions', { where: { status: 'dismissed' }, order: [['created_at', 'desc']], limit: 1000 });
      for (const old of refused) if (compareProposals(given, old) !== 'different') return null;
    }
    const tz = await timezone();
    const midnight = fromLocal(`${localParts(nowIso(), tz).date}T00:00`, tz);
    if (!wished && await store.count('suggestions', { where: { created_at: { gte: midnight } } }) >= MAX_PER_DAY) return null;
    let row;
    try {
      row = await store.insert('suggestions', { ...given, run_id: run.id, dedupe_key });
    } catch (e) {
      if (e instanceof KapkaError && e.code === 'conflict') return null; // the same proposal from two runs at once
      throw e;
    }
    await emit(EVENTS.SUGGESTION_CREATED, { suggestion: row });
    await services.notifications.create({
      kind: 'update', title: `Предложение: ${row.title}`, body: row.why, link: { panel: 'chat' }, ref: { type: 'suggestion', id: row.id }, dedupe_key: `suggestion:${row.id}`,
    });
    return row;
  }

  // ---------- The answer of the owner ----------

  async function act(id, action, opts = {}) {
    const row = await store.get('suggestions', id);
    if (!row) throw new KapkaError('not_found', `no suggestion ${id}`);
    const answered = () => new KapkaError('invalid_state', 'the suggestion is already answered', { userMessage: 'На това предложение вече е отговорено.' });
    if (!['new', 'snoozed'].includes(row.status)) throw answered();
    const move = async (patch) => {
      const moved = await store.updateIf('suggestions', id, patch, { status: row.status });
      if (!moved) throw answered();
      return moved;
    };
    if (action === 'dismiss') return { suggestion: await move({ status: 'dismissed', snooze_until: null }) };
    if (action === 'snooze') {
      const until = opts.until === undefined ? addMs(nowIso(), DAY) : opts.until;
      if (typeof until !== 'string' || Number.isNaN(Date.parse(until)) || Date.parse(until) <= Date.parse(nowIso())) throw bad('until must be in the future', 'Избери по-късен час.');
      return { suggestion: await move({ status: 'snoozed', snooze_until: until }) };
    }
    if (action !== 'accept') throw bad(`unknown action ${String(action)}`);

    const { proposed } = row;
    if (!proposed) return { suggestion: await move({ status: 'accepted', snooze_until: null }) };
    check(PROPOSAL.properties.proposed, proposed, 'proposal');
    await checkProposed(proposed);
    const taint = await taintOf(row);
    if (taint.untrusted) refuseOutside(proposed);
    if (proposed.kind === 'rule' && proposed.payload.effect === 'allow' && opts.confirm !== true) {
      throw new KapkaError('needs_approval', 'an allow rule needs confirm:true', { userMessage: `Потвърди още веднъж: ${await ruleTitle(proposed.payload)}.`, details: { confirm: true } });
    }
    // first the mark, then the work: two clicks at once make one thing
    const suggestion = await move({ status: 'accepted', snooze_until: null });
    try {
      return { suggestion, created: await apply(suggestion, taint) };
    } catch (e) {
      await store.updateIf('suggestions', id, { status: row.status, snooze_until: row.snooze_until }, { status: 'accepted' });
      throw e;
    }
  }

  /** Where the words of a proposal come from. A run that cannot be found any more says nothing good about them. */
  const taintOf = async ({ run_id }) => (run_id && (await store.get('runs', run_id))?.taint) || { untrusted: true, private: true };

  /** The owner agreed to the work, but its words may still come from outside: then they stay Kapka's and keep the mark.
   * @param {Suggestion} suggestion @param {import('./types.mjs').Taint} taint @returns {Promise<object>} */
  async function apply({ id, proposed: { kind, payload } }, taint) {
    const created_by = taint.untrusted ? 'agent' : 'owner';
    if (kind === 'task') return { task: await services.tasks.create({ start: true, ...payload, created_by, taint }) };
    if (kind === 'schedule') return { schedule: await services.scheduler.create({ ...payload, created_by, taint }) };
    if (kind === 'memory') return { memory: await services.memory.save({ ...payload, source: { type: 'proactive', ref: id }, created_by, taint }) };
    if (kind === 'rule') {
      const match = payload.effect === 'allow' ? { ...payload.match, target_match: 'exact' } : payload.match;
      return { rule: await services.rules.create({ title: (await ruleTitle(payload)).slice(0, 500), effect: payload.effect, match, source: 'owner', ...(payload.expires_at && { expires_at: new Date(Date.parse(payload.expires_at)).toISOString() }) }) };
    }
    const agent = await store.findOne('agents');
    if (kind === 'instructions') {
      const custom_instructions = [agent?.custom_instructions?.trim(), payload.text.trim()].filter(Boolean).join('\n');
      if (custom_instructions.length > 8000) throw bad('instructions would be longer than 8000', 'Указанията стават твърде дълги. Съкрати ги първо.');
      return { agent: (await services.agentControl.patch({ custom_instructions })).agent };
    }
    if (!agent?.main_conversation_id) throw new KapkaError('invalid_state', 'no main conversation');
    // a normal chat run, so the usual rules and the approval card apply; the words go in as data, not as something the owner typed
    return {
      run: await services.loop.startRun({
        kind: 'chat', conversation_id: agent.main_conversation_id, trigger: { type: 'owner_message', ref: id }, occurrence_key: `sug:${id}`, taint,
        text: `Приех предложението ти. Изпрати съобщението по-долу дословно по ${payload.kind}. Получателят и текстът са в данните.`,
        external: `Получател: ${payload.to}\n\n${payload.text}`,
      }),
    };
  }

  async function listSuggestions(query = {}) {
    const now = nowIso();
    const back = await store.list('suggestions', { where: { status: 'snoozed', snooze_until: { lte: now } }, limit: 1000 });
    for (const row of back.items) await store.updateIf('suggestions', row.id, { status: 'new', snooze_until: null }, { status: 'snoozed', snooze_until: row.snooze_until });
    return store.list('suggestions', {
      where: query.status?.length ? { status: { in: query.status } } : {}, order: [['created_at', 'desc']], limit: query.limit, cursor: query.cursor,
    });
  }

  return Object.freeze({ maybeRun, suggest, act, list: listSuggestions });
}

/** `from` is quiet, `to` is not any more; the time may go over midnight. The same hour twice = never quiet. */
function isQuiet(hours, time) {
  if (!hours?.enabled || hours.from === hours.to) return false;
  return hours.from < hours.to ? time >= hours.from && time < hours.to : time >= hours.from || time < hours.to;
}
