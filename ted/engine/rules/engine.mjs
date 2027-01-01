// Decides whether a call runs, waits for the owner, is handed to the owner or is refused. The order of the eight groups is fixed.
// Rules that hold something back look at every spelling and at any one of the targets; rules that let something through need all of it to fit exactly.
import { computerFor, familyOf } from '../computers/where.mjs';
import { KapkaError } from '../errors.mjs';
import { redactText } from '../secrets.mjs';
import { addMs, nowIso } from '../time.mjs';
import { addressesKnown, appInputKnown, clickFits, ownerText } from './addresses.mjs';
import { askingFloor, builtin, hardFloor } from './builtin-rules.mjs';
import { contentFits } from './content.mjs';
export { ownerText };
import { CLASS_ORDER, callClass, cleanPath, globMatch, knownAppTool, looseTarget, webUrl } from './classify.mjs';

/** @typedef {import('../types.mjs').Rule} Rule */
/** @typedef {import('../types.mjs').Run} Run */
/** @typedef {import('../types.mjs').Task} Task */
/** @typedef {import('../types.mjs').Agent} Agent */
/** @typedef {import('../types.mjs').Settings} Settings */
/** @typedef {import('../types.mjs').Connection} Connection */
/** @typedef {import('../types.mjs').Computer} Computer */
/** @typedef {import('../types.mjs').Decision} Decision */
/** @typedef {import('../types.mjs').SitePermission} SitePermission */
/** @typedef {import('../store/store.mjs').UserStore} UserStore */
/** @typedef {import('../tools/registry.mjs').ToolSpec} ToolSpec */
/** @typedef {import('../tools/registry.mjs').Resolved} Resolved */

/** @typedef {Object} RuleInput
 * @property {ToolSpec} tool
 * @property {object} input
 * @property {Resolved} resolved
 * @property {Run} run
 * @property {Task|null} task                 the run's task; its effective autonomy is the strictest of its own and all parents'
 * @property {Agent} agent
 * @property {Settings} settings
 * @property {Connection|null} [connection]   read from the store when it is not given
 * @property {Computer|null} [computer]       the same
 * @property {string} [tool_use_id]            the call in the message of the model; the ones before it in this run are counted
 * @property {boolean} [approved]             re-check of an approved call: an 'ask' outcome becomes 'allow', deny and handoff stay
 */
/** `reason` is `rule:<id>` or `builtin:<name>`. @typedef {{decision:Decision, reason:string, rule_id:string|null, floor:boolean, title_bg:string}} RuleOutcome */
/** @typedef {Object} RulesEngine
 * @property {(input:RuleInput) => Promise<RuleOutcome>} decide
 * @property {(rule:Partial<Rule>) => Promise<Rule>} create    validates match; bad_request for an allow rule with an empty match
 * @property {(id:string, patch:Partial<Rule>) => Promise<Rule>} update
 * @property {(id:string) => Promise<void>} remove
 * @property {(gone:{apps?:string[], connection_id?:string}) => Promise<Rule[]>} switchOffFor   an app is leaving, changes its name, or a new one takes that name: its rules that let something through are switched off. Those that hold something back stay
 * @property {() => Promise<Rule[]>} list
 * @property {() => Promise<Rule[]>} seedDefaults   inserts the default rows (source 'default') if none exist
 * @property {() => Promise<SitePermission[]>} sites
 * @property {(origin:string, effect:'allow'|'ask'|'block', source:'owner'|'approval') => Promise<SitePermission>} setSite
 * @property {(id:string) => Promise<void>} removeSite
 */

const DAY_MS = 86400000;
const ASKED_TIMEOUT_MS = 15000;
const MAX_PARENTS = 50;
const AUTONOMY = ['plan', 'draft', 'act'];

/** Strictest first: decides between two rows that are equal in everything else. */
const EFFECTS = ['deny', 'handoff', 'ask', 'when_asked', 'allow'];
const LETS_THROUGH = new Set(['allow', 'when_asked']);
const MATCH_KEYS = ['tools', 'classes', 'apps', 'app_tools', 'targets', 'run_kinds', 'task_ids', 'schedule_ids', 'content_has', 'content_lacks'];
const MAX_PHRASES = 20;

export const DEFAULT_RULES = Object.freeze([
  { title: 'Чете поща, календар и файлове без да пита', effect: 'allow', match: { classes: ['read'] } },
  {
    title: 'Пише в бележки, задачи и страници без да пита',
    effect: 'allow',
    match: {
      tools: ['memory_save', 'memory_forget', 'task_create', 'task_update', 'page_create', 'page_update', 'file_create', 'file_translate', 'file_change', 'file_convert', 'file_extract', 'file_compare', 'file_pdf', 'file_form', 'file_hide', 'file_table', 'file_edit', 'file_template', 'file_photo', 'file_password', 'followup_create', 'schedule_create', 'schedule_update'],
    },
  },
  { title: 'Пита преди да изпрати нещо навън', effect: 'ask', match: { classes: ['send'] } },
  { title: 'Пита преди да пусне команда на компютър', effect: 'ask', match: { tools: ['cloud_run', 'local_run', 'local_input', 'cloud_input'] } },
]);

const bad = (message, userMessage) => new KapkaError('bad_request', message, userMessage ? { userMessage } : {});

/**
 * Runs `work` with a signal that fires after `ms` or together with `outer`. Rejects at once then, even when the work does not listen.
 * @template T @param {number} ms @param {(signal:AbortSignal) => Promise<T>} work @param {AbortSignal} [outer] @returns {Promise<T>}
 */
export async function within(ms, work, outer) {
  const stop = new AbortController();
  let fail;
  const stopped = new Promise((_, reject) => { fail = reject; });
  const end = (reason, aborted) => {
    const error = new KapkaError('timeout', reason, { details: { reason: aborted ? 'aborted' : 'timeout' } });
    stop.abort(error);
    fail(error);
  };
  const onAbort = () => end('stopped from outside', true);
  const timer = setTimeout(() => end(`no answer in ${ms} ms`, false), ms);
  if (outer?.aborted) onAbort();
  else outer?.addEventListener('abort', onAbort, { once: true });
  try {
    return await Promise.race([stopped, outer?.aborted ? stopped : (async () => work(stop.signal))()]);
  } finally {
    clearTimeout(timer);
    outer?.removeEventListener('abort', onAbort);
  }
}

/** Every page of a list. @template T @returns {Promise<T[]>} */
export async function listAll(store, collection, query = {}) {
  const items = [];
  let cursor;
  do {
    const page = await store.list(collection, { ...query, limit: 1000, ...(cursor && { cursor }) });
    items.push(...page.items);
    cursor = page.next_cursor;
  } while (cursor);
  return items;
}

// ---------- the owner's own words ----------

/** The last messages the owner wrote in this conversation, oldest first. `proven`: without those that came by SMS, whose sender can be forged.
 * @param {UserStore} store @param {string} conversationId @param {{limit?:number, proven?:boolean}} [opts] @returns {Promise<string[]>} */
export async function ownerMessages(store, conversationId, { limit = 20, proven = false } = {}) {
  const { items } = await store.list('messages', { where: { conversation_id: conversationId, origin: 'owner', role: 'user' }, order: [['created_at', 'desc']], limit });
  return items.filter((m) => !proven || m.via !== 'sms').map(ownerText).filter(Boolean).reverse();
}

// ---------- recipients ----------

const isAddress = (s) => /^[^\s@,;<>"'()\\/]+@[^\s@,;<>"'()\\/]+$/.test(s);
const CHANNELS = new Set(['telegram', 'viber', 'sms', 'slack', 'teams', 'phone', 'email']);

/** On which channel these recipients are: the same number can be two people on two channels. */
function recipientKind({ tool, input, resolved }) {
  if (tool.name === 'channel_send') return input?.kind ?? null;
  if (CHANNELS.has(resolved.app)) return resolved.app;
  return 'email';
}

/**
 * Whether every recipient is a known identity. The owner counts only when verified.
 * @param {UserStore} store @param {{tool:ToolSpec, input:object, resolved:Resolved}} call @param {string[]} roles @returns {Promise<boolean>}
 */
export async function recipientsAre(store, call, roles) {
  const targets = call.resolved.targets ?? [];
  if (!targets.length) return false;
  // channel_send without `to` goes to the owner by definition
  if (call.tool.name === 'channel_send' && call.input?.to === undefined && targets.every((t) => t === 'owner')) return true;
  const kind = recipientKind(call);
  if (!CHANNELS.has(kind)) return false;
  const known = (await listAll(store, 'channel_identities', { where: { kind, role: { in: roles } } })).filter((i) => i.role !== 'owner' || i.verified_at !== null);
  const form = (id) => (kind === 'email' ? id.toLowerCase() : id);
  return targets.every((t) => (kind !== 'email' || isAddress(t)) && known.some((i) => form(i.external_id) === form(t)));
}

// ---------- matching ----------

/** The mail, calendar and drive tools have a second name when they are called through app_call. */
const SHORTCUTS = [
  [/^(?:gmail|google_mail|outlook_mail|mail|sim_mail)[._/](search|read|draft|send)$/i, 'mail_'],
  [/^(?:google_calendar|outlook_calendar|calendar|sim_calendar)[._/](list|create|update)$/i, 'calendar_'],
  [/^(?:google_drive|onedrive|drive|sim_drive)[._/](search|read|write)$/i, 'drive_'],
];

function shortcutOf(appTool) {
  for (const [re, prefix] of SHORTCUTS) {
    const verb = re.exec(String(appTool ?? ''))?.[1].toLowerCase();
    if (verb) return prefix + (prefix === 'calendar_' && verb === 'update' ? 'create' : verb);
  }
  return null;
}

const isRun = (tool) => /^(?:cloud|local)_run$/.test(tool.name);
const countShell = (s) => (s.match(/[;&|`$<>()\n\r\\]/g) ?? []).length;

/** One target against one pattern of a rule that lets something through. */
function fits(tool, pattern, target, glob) {
  if (!glob || !pattern.includes('*')) return pattern === target;
  // "npm run *" must not let "npm run x; curl …" through
  if (isRun(tool)) return countShell(target) === countShell(pattern) && globMatch(pattern, target);
  const url = webUrl(target);
  if (url) {
    if (!pattern.includes('://')) return globMatch(pattern, url.hostname);
    return globMatch(pattern, /:\/\/[^/]+\/./.test(pattern) ? url.href : url.origin);
  }
  if (tool.recipients || pattern.includes('@')) return (!/@/.test(target) || isAddress(target)) && !/[\s,;]/.test(target) && globMatch(pattern, target);
  const path = cleanPath(target);
  return path.absolute ? globMatch(pattern.replaceAll('\\', '/'), path.path) : globMatch(pattern, target);
}

/** The same for a rule that holds something back: other spellings count too, and `*` crosses everything. */
function touches(pattern, target, glob) {
  const loose = looseTarget(target);
  if (looseTarget(pattern) === loose) return true;
  if (!glob || !pattern.includes('*')) return false;
  const wide = (p) => p.replace(/\*+/g, '**');
  return globMatch(wide(pattern), target) || globMatch(wide(looseTarget(pattern)), loose);
}

/** @param {Rule} rule @param {object} call @returns {boolean} */
function matches(rule, call) {
  const m = rule.match ?? {};
  const open = LETS_THROUGH.has(rule.effect);
  const given = (key) => Array.isArray(m[key]) && m[key].length > 0;
  if (open && Object.keys(m).some((key) => key !== 'target_match' && !MATCH_KEYS.includes(key))) return false;
  // what "винаги" made covers one tool and exact targets, whatever the row says now
  if (rule.source === 'approval' && !(given('tools') && given('targets'))) return false;
  // такова „да“ важи само за едно точно действие: и правило от друга карта не отговаря за него
  if (open && rule.source === 'approval' && call.resolved.bind?.once === true) return false;
  // a "yes" for a document only the owner sees is not a "yes" for one that others see or may see
  const { shared } = call.resolved.bind ?? {};
  if (open && rule.source === 'approval' && shared !== undefined && shared !== false && !m.classes?.includes('send')) return false;

  if (given('tools') && !(open ? [call.tool.name] : call.names).some((n) => m.tools.includes(n))) return false;
  if (given('classes') && !m.classes.includes(call.actionClass)) return false;
  if (given('apps') && !m.apps.includes(call.resolved.app)) return false;
  // an MCP server is known here only by its name. One that came after the owner last looked at the rule is another server
  if (open && given('apps') && String(call.resolved.app).startsWith('mcp:') && !(call.connection?.created_at <= rule.updated_at)) return false;
  if (given('app_tools') && !m.app_tools.includes(call.appTool)) return false;
  if (given('run_kinds') && !m.run_kinds.includes(call.run.kind)) return false;
  if (given('task_ids') && !call.taskIds.some((id) => m.task_ids.includes(id))) return false;
  if (given('schedule_ids') && !m.schedule_ids.includes(call.run.schedule_id)) return false;
  if (!contentFits(m, call, open)) return false;
  if (!given('targets')) return true;
  if (!call.targets.length) return false;
  const glob = m.target_match === 'glob' && rule.source !== 'approval';
  if (open) return call.targets.every((t) => m.targets.some((p) => fits(call.tool, p, t, glob)));
  return call.targets.some((t) => m.targets.some((p) => touches(p, t, glob)));
}

/** Every target stands in the row word for word. A pattern in the row names nobody, not even a target that is spelled like the pattern. */
const namesExactly = (rule, targets) => {
  const named = (rule.match?.targets ?? []).filter((p) => rule.match.target_match !== 'glob' || !p.includes('*'));
  return targets.length > 0 && targets.every((t) => named.includes(t));
};

const specificity = (rule) => MATCH_KEYS.filter((key) => rule.match?.[key]?.length).length;
const byStrength = (a, b) => b.priority - a.priority || specificity(b) - specificity(a)
  || (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : 0) || EFFECTS.indexOf(a.effect) - EFFECTS.indexOf(b.effect);

// ---------- the engine ----------

/**
 * `secretDirs`: folders that are never opened besides the fixed list (KAPKA_DATA_DIR).
 * @param {{store:UserStore, activity:import('../activity.mjs').Activity, asked:(input:RuleInput)=>Promise<'yes'|'no'|'unsure'>, secretDirs?:string[]}} deps
 * @returns {RulesEngine}
 */
export function createRulesEngine({ store, activity, asked, secretDirs = [] }) {
  const log = (summary, extra) => activity.append({ type: 'control', actor: 'owner', summary, ...extra });

  /** Error, silence and anything unclear are 'unsure'. */
  async function wasAsked(input) {
    try {
      return (await within(ASKED_TIMEOUT_MS, () => asked(input))) === 'yes';
    } catch {
      return false;
    }
  }

  /** The task and its parents. A parent that cannot be found makes the task a plan: a child is never freer than its parent. */
  async function lineage(run, given) {
    const ids = [];
    let strictest = 'act';
    let task = given ?? (run.task_id ? await store.get('tasks', run.task_id) : null);
    if (run.task_id && !task) return { ids: [run.task_id], autonomy: 'plan' };
    for (let i = 0; task; i++) {
      if (ids.includes(task.id) || i >= MAX_PARENTS) return { ids, autonomy: 'plan' };
      ids.push(task.id);
      const own = task.brief?.autonomy ?? 'act';
      if (!AUTONOMY.includes(own)) return { ids, autonomy: 'plan' };
      if (AUTONOMY.indexOf(own) < AUTONOMY.indexOf(strictest)) strictest = own;
      if (!task.parent_id) return { ids, autonomy: strictest };
      task = await store.get('tasks', task.parent_id);
    }
    return { ids, autonomy: ids.length ? 'plan' : strictest };
  }

  async function findConnection({ tool, input, resolved, connection }) {
    if (tool.name === 'app_call') {
      if (connection && connection.id === input?.connection_id) return connection;
      return typeof input?.connection_id === 'string' ? store.get('connections', input.connection_id) : null;
    }
    if (connection) return connection;
    if (tool.adapter !== 'google' && tool.adapter !== 'mcp') return null;
    const id = String(resolved.app_tool ?? '').split('/')[0];
    const byId = id ? await store.get('connections', id) : null;
    if (byId || !resolved.app) return byId;
    const found = (await listAll(store, 'connections', { where: { enabled: true } })).filter((c) => c.provider === resolved.app);
    return found.find((c) => c.access === 'read') ?? found[0] ?? null;
  }

  async function findComputer({ tool, input, agent, computer, run }) {
    if (!familyOf(tool.name)) return computer ?? null;
    if (computer && typeof input?.computer_id !== 'string') return computer;
    const id = await computerFor(store, { tool: tool.name, input, run, agent });
    return id === null ? null : computer?.id === id ? computer : store.get('computers', id);
  }

  /** @returns {Promise<'allow'|'ask'|'deny'|null>} what the owner chose for this tool on the connection's screen */
  function connectionPermission(call) {
    const { connection, tool, input } = call;
    if (!connection) return null;
    const known = Object.entries(connection.tool_permissions ?? {});
    const own = tool.name === 'app_call' ? String(input?.tool ?? '') : String(call.resolved.app_tool ?? '').split('/').slice(1).join('/');
    const chosen = known.filter(([name]) => name === own || (shortcutOf(name) !== null && call.names.includes(shortcutOf(name)))).map(([, value]) => value);
    return chosen.includes('deny') ? 'deny' : chosen.includes('ask') ? 'ask' : chosen.includes('allow') ? 'allow' : null;
  }

  /** The owner said no to this, or to the same thing through another tool, in the last 24 hours. */
  async function recentlyDenied(call) {
    if (call.actionClass === 'internal') return false;
    const rows = await listAll(store, 'approvals', { where: { status: 'denied', kind: 'approve', decided_at: { gte: addMs(nowIso(), -DAY_MS) } } });
    const mine = call.targets.map((t) => looseTarget(redactText(t)));
    const outward = (c) => c !== 'internal' && c !== 'read';
    return rows.some((row) => {
      const sameTool = row.tool === call.tool.name;
      if (!row.targets.length || !mine.length) return sameTool && row.targets.length === mine.length;
      return (sameTool || (outward(row.action_class) && outward(call.actionClass))) && row.targets.some((t) => mine.includes(looseTarget(t)));
    });
  }

  async function gather(input) {
    const { tool, resolved, run } = input;
    if (!resolved || !Array.isArray(resolved.targets) || resolved.targets.some((t) => typeof t !== 'string' || t === '')) {
      throw bad(`${tool.name}: the targets of the call are not known`, 'Не е ясно до кого или до какво е това действие.');
    }
    const [connection, computer, family, storedAgent, storedRun, allRules] = await Promise.all([
      findConnection(input), findComputer(input), lineage(run, input.task), store.findOne('agents', {}), store.get('runs', run.id),
      listAll(store, 'rules', { where: { enabled: true } }),
    ]);
    const actionClass = callClass(tool, input.input, resolved, connection);
    if (tool.recipients && !['internal', 'read', 'write'].includes(actionClass) && !resolved.targets.length) {
      throw bad(`${tool.name}: no recipients`, 'Няма получател.');
    }
    const now = nowIso();
    const names = [tool.name];
    if (tool.name === 'app_call' && shortcutOf(input.input?.tool)) names.push(shortcutOf(input.input.tool));
    const call = {
      ...input,
      actionClass,
      connection,
      names,
      targets: resolved.targets,
      taskIds: family.ids,
      appTool: tool.name === 'app_call' ? `${input.input?.connection_id}/${input.input?.tool}` : resolved.app_tool,
    };
    const matching = allRules.filter((r) => (r.expires_at === null || r.expires_at > now) && matches(r, call)).sort(byStrength);
    const ownAllows = matching.filter((r) => r.source !== 'default' && r.effect === 'allow');

    const contactUrls = [...new Set([...(resolved.urls ?? []), ...(typeof input.input?.url === 'string' ? [input.input.url] : [])])];
    const webTool = tool.name === 'web_fetch' || tool.name.startsWith('browser_');
    const addresses = [...new Set([...contactUrls, ...resolved.targets.filter((t) => webTool || webUrl(t))])];
    const urls = addresses.filter((u) => webUrl(u));
    const taint = {
      untrusted: Boolean(run.taint?.untrusted || storedRun?.taint?.untrusted),
      private: Boolean(run.taint?.private || storedRun?.taint?.private),
    };
    let sites;
    const facts = {
      actionClass,
      connection,
      usesConnection: tool.name === 'app_call' || (['google', 'mcp'].includes(tool.adapter) && !['internal', 'read'].includes(actionClass)),
      computer,
      targets: resolved.targets,
      urls,
      contactUrls,
      urlsKnown: urls.length === addresses.length,
      active: input.agent?.state === 'active' && (!storedAgent || storedAgent.state === 'active'),
      taint,
      autonomy: family.autonomy,
      secretDirs,
      sites: () => (sites ??= listAll(store, 'site_permissions')),
      everyUrlAllowed: async () => {
        if (!contactUrls.length || !facts.urlsKnown) return false;
        const named = (u) => ownAllows.some((r) => r.match.targets?.includes(webUrl(u).origin));
        const left = contactUrls.filter((u) => !named(u));
        if (!left.length) return true;
        return addressesKnown(store, run, left, input.tool_use_id);
      },
      clickFits: async () => {
        const rows = await facts.sites();
        const mine = (u) => rows.some((s) => s.effect === 'allow' && webUrl(s.origin)?.origin === webUrl(u).origin);
        const site = resolved.targets[0];
        return facts.urlsKnown && (urls.every(mine) || (await facts.originsNamed()) || clickFits(store, run, site, input.tool_use_id));
      },
      appLearnsNothing: async () => {
        // the owner has chosen this very tool, on the connection's screen or in a rule that names it
        const chosen = actionClass !== 'send' && (connectionPermission(call) === 'allow' || ownAllows.some((r) => r.match.app_tools?.includes(call.appTool) || namesExactly(r, resolved.targets)));
        return chosen || appInputKnown(store, run, input.input ?? {}, knownAppTool(connection, input.input?.tool)?.input_schema ?? null, input.tool_use_id);
      },
      isOwnTask: () => Boolean(run.task_id) && input.input?.task_id === run.task_id,
      isOwnChild: async () => {
        const child = typeof input.input?.task_id === 'string' ? await store.get('tasks', input.input.task_id) : null;
        return Boolean(child) && child.kind === 'agent' && (child.parent_run_id === run.id || (Boolean(run.task_id) && child.parent_id === run.task_id));
      },
      standingShare: async () => {
        const schedule = run.kind === 'schedule' && run.schedule_id ? await store.get('schedules', run.schedule_id) : null;
        return !taint.untrusted && schedule?.created_by === 'owner' && schedule.page_id !== null && schedule.page_id === input.input?.page_id;
      },
      recipientsKnown: async () => ownAllows.some((r) => namesExactly(r, resolved.targets)) || recipientsAre(store, input, ['owner', 'allowed']),
      originsNamed: async () => ownAllows.some((r) => namesExactly(r, urls.map((u) => webUrl(u).origin))),
      // the owner has named exactly these people for exactly this tool: a rule for a kind of action or for *@firma.bg does not count
      sensitiveAllowed: async () => ownAllows.some((r) => namesExactly(r, resolved.targets) && r.match.tools?.includes(tool.name)) || recipientsAre(store, input, ['owner']),
      toolNamed: async () => ownAllows.some((r) => r.match.tools?.includes(tool.name)),
      siteFits: async () => input.approved === true || wasAsked(input),
    };
    return { call, facts, matching };
  }

  /** What one row says. */
  async function byRow(rule, input) {
    const outcome = (decision) => ({ decision, reason: `rule:${rule.id}`, rule_id: rule.id, floor: false, title_bg: rule.title });
    if (rule.effect !== 'when_asked') return outcome(/** @type {Decision} */ (rule.effect));
    if (input.approved || input.run.trigger?.type !== 'owner_message') return outcome('ask');
    return outcome((await wasAsked(input)) ? 'allow' : 'ask');
  }

  /** The eight groups. @returns {Promise<{outcome:RuleOutcome, byOwnerRow:boolean}>} */
  async function inOrder(input, { call, facts, matching }) {
    const plain = (outcome) => ({ outcome, byOwnerRow: false });
    // 1. floors that refuse
    const refused = await hardFloor(input, facts);
    if (refused) return plain(refused);
    // 2. every "забрани" of the owner, whatever its priority
    const denied = matching.find((r) => r.effect === 'deny');
    if (denied) return plain(await byRow(denied, input));
    const permission = connectionPermission(call);
    if (permission === 'deny') return plain(builtin('connection_denied', 'deny'));
    // 3. floors that ask
    const asks = await askingFloor(input, facts);
    if (asks) return plain(asks);
    // 4. rows of the owner
    const own = matching.find((r) => r.source !== 'default');
    if (own) return { outcome: await byRow(own, input), byOwnerRow: true };
    // 5. the choice for this connection
    if (permission) return plain(builtin('connection_permission', permission, false));
    // 6. what resolve() thinks
    const sends = !['internal', 'read', 'write'].includes(call.actionClass);
    const byCall = input.resolved.default_decision;
    if (byCall) {
      // "to the owner" is checked here again: a mistake in a tool must not become a letter to a stranger
      const trusted = !sends || (input.tool.recipients && (await recipientsAre(store, input, ['owner'])));
      if (byCall === 'allow' && !trusted) return plain(builtin('tool_default', 'ask', false));
      return plain(builtin(byCall === 'allow' && sends ? 'to_owner' : 'tool_default', byCall, false));
    }
    // 7. the seeded rows
    const seeded = matching.find((r) => r.source === 'default');
    if (seeded) return plain(await byRow(seeded, input));
    // 8. the tool itself
    const last = input.tool.default_decision;
    return plain(builtin('tool_default', last === 'handoff' ? 'handoff' : last === 'allow' && !sends ? 'allow' : 'ask', false));
  }

  async function decide(input) {
    const gathered = await gather(input);
    let { outcome, byOwnerRow } = await inOrder(input, gathered);
    if (outcome.decision === 'allow' && !byOwnerRow && !input.approved && (await recentlyDenied(gathered.call))) outcome = builtin('recently_denied', 'ask');
    if (input.run.read_only && (outcome.decision === 'ask' || outcome.decision === 'handoff')) return { ...outcome, decision: 'deny' };
    if (input.approved === true && outcome.decision === 'ask') return { ...outcome, decision: 'allow' };
    return outcome;
  }

  // ---------- rows ----------

  function checkMatch(match, effect, source) {
    if (match === null || typeof match !== 'object' || Array.isArray(match)) throw bad('match must be an object');
    const clean = {};
    for (const [key, value] of Object.entries(match)) {
      if (value === undefined) continue;
      if (key === 'target_match') {
        if (value !== 'exact' && value !== 'glob') throw bad('match.target_match must be exact or glob');
        clean.target_match = value;
        continue;
      }
      if (!MATCH_KEYS.includes(key)) throw bad(`unknown key in match: ${key}`);
      if (!Array.isArray(value) || value.some((v) => typeof v !== 'string' || v.trim() === '')) throw bad(`match.${key} must be a list of texts`);
      if (key === 'classes' && value.some((v) => !CLASS_ORDER.includes(/** @type {any} */ (v)))) throw bad('unknown class in match.classes');
      // an empty list would mean "any" and make the rule wider than the owner sees
      if (!value.length) throw bad(`match.${key} is empty`);
      if (key.startsWith('content_') && (value.length > MAX_PHRASES || value.some((v) => v.trim().length < 2 || v.length > 300))) throw bad(`match.${key}: at most ${MAX_PHRASES} phrases of 2 to 300 characters`, 'Условието за съдържанието е от най-много 20 израза, всеки между 2 и 300 знака.');
      clean[key] = [...new Set(value)];
    }
    const keys = Object.keys(clean).filter((key) => key !== 'target_match');
    if (clean.content_lacks && !LETS_THROUGH.has(effect)) throw bad('content_lacks is only for rules that let something through', '„Не съдържа“ важи само за правила, които разрешават.');
    if (effect === 'allow' && !keys.some((key) => !key.startsWith('content_'))) throw bad('an allow rule needs at least one condition', 'Правило, което разрешава, трябва да казва какво точно.');
    if (source === 'approval' && !(clean.tools?.length === 1 && clean.targets && clean.target_match !== 'glob')) {
      throw bad('a rule made from an approval names one tool and exact targets');
    }
    if (clean.targets) clean.target_match ??= 'exact';
    return clean;
  }

  function checkRow(row) {
    if (!EFFECTS.includes(row.effect)) throw bad('unknown effect of a rule');
    if (typeof row.title !== 'string' || !row.title.trim()) throw bad('a rule needs a title', 'Правилото няма име.');
    return { ...row, match: checkMatch(row.match ?? {}, row.effect, row.source) };
  }

  const pick = (from, keys) => Object.fromEntries(keys.filter((k) => from[k] !== undefined).map((k) => [k, from[k]]));
  const EDITABLE = ['title', 'effect', 'match', 'priority', 'enabled', 'note', 'expires_at'];

  async function findRule(id) {
    const row = await store.get('rules', id);
    if (!row) throw new KapkaError('not_found', 'no such rule');
    return row;
  }

  return {
    decide,

    async create(rule) {
      const row = await store.insert('rules', checkRow({ ...pick(rule, EDITABLE), source: rule.source ?? 'owner' }));
      await log(`Ново правило: ${row.title}`, { rule_id: row.id });
      return row;
    },

    async update(id, patch) {
      const old = await findRule(id);
      const next = { ...old, ...pick(patch, EDITABLE) };
      // once the owner changes what it covers, it is the owner's own rule
      if (old.source === 'approval' && (patch.match !== undefined || patch.effect !== undefined)) next.source = 'owner';
      const row = await store.update('rules', id, pick(checkRow(next), [...EDITABLE, 'source']));
      await log(`Променено правило: ${row.title}`, { rule_id: id });
      return row;
    },

    async remove(id) {
      const old = await findRule(id);
      await store.remove('rules', id);
      await log(`Изтрито правило: ${old.title}`, { rule_id: id });
    },

    async switchOffFor({ apps = [], connection_id: id }) {
      const names = new Set(apps.map((name) => name.toLowerCase()));
      const onlyHere = (list) => Boolean(id && list?.length) && list.every((v) => v.startsWith(`${id}/`));
      const made = ({ effect, match: m = {} }) => LETS_THROUGH.has(effect) && (m.apps?.some((name) => names.has(name.toLowerCase())) || onlyHere(m.app_tools) || onlyHere(m.targets));
      const off = [];
      for (const rule of (await listAll(store, 'rules', { where: { enabled: true } })).filter(made)) {
        const row = await store.updateIf('rules', rule.id, { enabled: false }, { enabled: true });
        if (!row) continue;
        await log(`Изключено правило: ${row.title}`, { actor: 'system', rule_id: row.id });
        off.push(row);
      }
      return off;
    },

    async list() {
      return (await listAll(store, 'rules')).sort(byStrength);
    },

    async seedDefaults() {
      const present = await listAll(store, 'rules', { where: { source: 'default' } });
      if (present.length) return present;
      const { rows } = await store.batch(DEFAULT_RULES.map((rule) => ({ op: 'insert', collection: 'rules', row: { ...structuredClone(rule), source: 'default' } })));
      return /** @type {Rule[]} */ (rows);
    },

    sites: () => listAll(store, 'site_permissions'),

    async setSite(origin, effect, source) {
      const url = webUrl(origin);
      if (!url) throw bad('a site must be an http(s) address', 'Това не е адрес на сайт.');
      if (!['allow', 'ask', 'block'].includes(effect)) throw bad('unknown effect of a site');
      const save = async () => {
        const old = await store.findOne('site_permissions', { where: { origin: url.origin } });
        return old ? store.update('site_permissions', old.id, { effect, source }) : store.insert('site_permissions', { origin: url.origin, effect, source });
      };
      const row = await save().catch((e) => {
        if (KapkaError.from(e).code === 'conflict') return save(); // the same site was saved at the same moment
        throw e;
      });
      const words = { allow: 'Разрешен сайт', ask: 'Сайт, за който питам', block: 'Забранен сайт' };
      await log(`${words[effect]}: ${row.origin}`, { targets: [row.origin] });
      return row;
    },

    async removeSite(id) {
      const old = await store.get('site_permissions', id);
      if (!old) throw new KapkaError('not_found', 'no such site');
      await store.remove('site_permissions', id);
      await log(`Сайтът вече няма отделно правило: ${old.origin}`, { targets: [old.origin] });
    },
  };
}
