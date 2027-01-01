// The tools the model may call, and the one place where a tool runs: input check, permission check, time limit, removal of secrets, mark of outside text, taint.
import { KapkaError } from '../errors.mjs';
import { canonical, validate } from '../json.mjs';
import { wrapExternal } from '../model/transcript.mjs';
import { alwaysNeedsOwner, callClass } from '../rules/classify.mjs';
import { within } from '../rules/engine.mjs';
import { hashCanonical, redactText } from '../secrets.mjs';

/** @typedef {import('../types.mjs').ActionClass} ActionClass */
/** @typedef {import('../types.mjs').Decision} Decision */
/** @typedef {import('../types.mjs').Taint} Taint */
/** @typedef {import('../events.mjs').EventName} EventName */
/** @typedef {{type:'approval'|'answer'|'signin'|'children'|'owner'|'time', ref?:string}} Wait */

/** @typedef {Object} ToolContext
 * @property {import('../store/store.mjs').UserStore} store
 * @property {any} services                    the same lazily filled object the loop gets
 * @property {import('../types.mjs').Run} run
 * @property {import('../types.mjs').Task|null} task
 * @property {import('../types.mjs').Agent} agent
 * @property {import('../types.mjs').Settings} settings
 * @property {import('../types.mjs').Profile} profile
 * @property {string} tool_use_id
 * @property {string} idempotency_key          `${run_id}:${tool_use_id}`; every send/write adapter call carries it
 * @property {Decision} decision
 * @property {string|null} approval_id
 * @property {Resolved} resolved
 * @property {AbortSignal} signal
 * @property {(type:EventName, data:object, transient?:boolean) => Promise<unknown>} emit
 */
/** @typedef {Object} ToolResult
 * @property {boolean} ok
 * @property {string} text                     what the model gets; max 30 000 chars, truncated with a note
 * @property {unknown[]} [blocks]              extra content blocks (images as {type:'image', source:{type:'base64',…}})
 * @property {object} [data]                   structured, for the UI card (redacted before logging)
 * @property {Wait} [waiting]
 * @property {string} [sleep_until]            ISO
 * @property {string} [summary]                Bulgarian one-liner for the activity log
 * @property {'not_connected'} [error_code]    set by the registry: no working connection of an app; for the activity log and the screens
 * @property {Partial<Taint>} [taint]          a handler says here that THIS result is untrusted or private (a file from outside, a tainted note); it can only add to what the tool says
 */
/** What the server knows about a call BEFORE the rules run.
 * @typedef {Object} Resolved
 * @property {ActionClass} action_class        the real class of this call
 * @property {Decision|null} default_decision  conditional default ('to the owner' → allow …); null = no opinion
 * @property {string} [app]
 * @property {string[]} targets                every recipient / origin / path; [] only when the tool has none
 * @property {string} summary                  Bulgarian, one sentence
 * @property {object} [preview]
 * @property {unknown} [bind]                  what the approval is tied to besides the input: draft content hash, inspected element, page origin
 * @property {string} [app_tool]               app_call: `<connection_id>/<tool>`
 * @property {string[]} [urls]                 URLs the call would contact
 */
/** @typedef {Object} ToolSpec
 * @property {string} name                     snake_case, unique
 * @property {string} description              English, for the model
 * @property {object} input_schema             JSON schema
 * @property {ActionClass} action_class
 * @property {string|null} adapter             'model'|'email'|'telegram'|…|'mcp'|'google'|'cloud'|'local'|'browser'|'stt'|'push'|null
 * @property {'allow'|'ask'|'handoff'} default_decision
 * @property {boolean} parallel
 * @property {boolean} read_only_ok            may run in read_only runs
 * @property {(input:object) => boolean} [readOnlyAllowed]   narrower check on top of read_only_ok
 * @property {boolean} reviewable
 * @property {'recipient'|'origin'|'none'} always_scope    what "винаги" may cover; 'none' = no such button
 * @property {boolean} recipients              true = the targets are people/addresses
 * @property {boolean} [returns_untrusted]     default true for every tool with an adapter
 * @property {boolean} [returns_private]       the result holds the owner's private data
 * @property {(input:object, ctx:ToolContext) => Promise<Resolved>} resolve   the registry gives it 15 s and checks what comes back
 * @property {(input:object, ctx:ToolContext) => Promise<ToolResult>} handler
 * @property {number} [timeout_ms]             default 20000; browser/cloud 60000; local_* 70000
 */
/** @typedef {Object} ToolRegistry
 * @property {(specs:ToolSpec[]) => void} register   throws conflict on a duplicate name
 * @property {(name:string) => ToolSpec|undefined} get
 * @property {() => ToolSpec[]} all                sorted by name
 * @property {(opts:{web_search:boolean}) => object[]} definitions   model-facing list, byte-stable
 * @property {(name:string, input:object, ctx:ToolContext) => Promise<ToolResult>} execute   never throws
 */

const MAX_TEXT = 30000;
const RESOLVE_TIMEOUT_MS = 15000;
const CUT_NOTE = '\n[текстът е съкратен]';
const WEB_SEARCH = Object.freeze({ type: 'web_search_20260318', name: 'web_search' });

/** The client tools of TOOLS.md. @type {readonly string[]} */
export const TOOL_NAMES = Object.freeze([
  'message_owner ask_owner notify_owner suggest rules_list instructions_update approval_list activity_summary notification_settings alarm_set alarm_list alarm_cancel',
  'memory_save memory_search memory_forget conversation_search conversation_read',
  'task_create task_update task_list task_delegate task_instruct task_wait task_stop',
  'schedule_create schedule_update schedule_pause schedule_run_now schedule_list followup_create followup_cancel followup_list',
  'web_fetch browser_open browser_read browser_click browser_type browser_screenshot',
  'cloud_run cloud_process cloud_screen cloud_input cloud_file_list cloud_file_read cloud_file_write cloud_file_delete',
  'local_file_list local_file_read local_file_write local_file_move local_file_delete local_run local_process local_app_open local_screen local_input file_from_computer file_to_computer',
  'app_call app_list_tools mail_search mail_read mail_draft mail_send calendar_list calendar_create drive_search drive_read drive_write drive_edit contact_search home_list home_control',
  'email_send email_reply email_delete email_setup channel_send channel_threads channel_read channel_watch',
  'page_create page_update page_share page_list page_read file_list file_read file_totals file_create file_translate file_change file_convert file_extract file_compare file_pdf file_form file_hide file_table file_edit file_template file_photo file_password',
  'estate_search estate_calc crm_find crm_read crm_help crm_save crm_delete crm_do crm_send crm_file_get crm_file_put',
  'meeting_note meeting_search meeting_read site_signin_request skill_load',
].flatMap((line) => line.split(' ')).sort());

/** The fields of agent/tools/<name>.json. */
const JSON_FIELDS = [
  'name', 'description', 'input_schema', 'action_class', 'adapter', 'default_decision', 'parallel', 'read_only_ok', 'reviewable',
  'always_scope', 'recipients', 'returns_untrusted', 'returns_private', 'timeout_ms',
];

const byName = (a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);

function defaultTimeout(name) {
  if (name.startsWith('local_')) return 70000;
  return /^(?:browser_|cloud_)/.test(name) ? 60000 : 20000;
}

const isTextList = (v) => Array.isArray(v) && v.every((x) => typeof x === 'string' && x !== '');

/** A result of resolve() that the rules could misread is refused here. */
function checkResolved(spec, input, resolved) {
  const bad = (what, userMessage) => new KapkaError('bad_request', `${spec.name}: ${what}`, { userMessage });
  if (!resolved || typeof resolved !== 'object' || !isTextList(resolved.targets) || (resolved.urls !== undefined && !isTextList(resolved.urls))) {
    throw bad('resolve() gave no readable targets', 'Не е ясно до кого или до какво е това действие.');
  }
  const outward = !['internal', 'read', 'write'].includes(callClass(spec, input, resolved));
  if (spec.recipients && outward && !resolved.targets.length) throw bad('no recipients', 'Няма получател.');
  return resolved;
}

/** Fills the defaults, freezes the spec and puts the time limit and the check around resolve(). */
function prepare(spec) {
  if (!/^[a-z][a-z0-9_]{1,63}$/.test(spec?.name ?? '')) throw new KapkaError('internal', `bad tool name: ${String(spec?.name)}`);
  if (typeof spec.handler !== 'function' || typeof spec.resolve !== 'function') throw new KapkaError('internal', `${spec.name}: resolve and handler are needed`);
  validate(spec.input_schema, {}); // a schema with an unknown keyword is found when the server starts, not in the middle of a run
  return Object.freeze({
    ...spec,
    returns_untrusted: spec.returns_untrusted ?? Boolean(spec.adapter),
    returns_private: spec.returns_private ?? false,
    timeout_ms: spec.timeout_ms ?? defaultTimeout(spec.name),
    resolve: async (input, ctx) => checkResolved(spec, input, await within(RESOLVE_TIMEOUT_MS, (signal) => spec.resolve(input, { ...ctx, signal }), ctx?.signal)),
  });
}

/** What the model reads about an error. The message of the error itself may hold outside text or addresses, so it is not repeated. */
function failure(error, spec, stoppedByUs) {
  const changes = spec && !['internal', 'read'].includes(spec.action_class);
  if (stoppedByUs) {
    return changes
      ? 'Отне твърде много време и беше прекъснато. Не е сигурно дали действието е изпълнено. Провери, преди да опиташ пак.'
      : 'Отне твърде много време и беше прекъснато.';
  }
  const known = KapkaError.from(error);
  return `Грешка (${known.code}): ${redactText(known.userMessage)}`;
}

const refuse = (text) => ({ ok: false, text });

/** The connection of an app call: whether it only reads depends on what the owner accepted there. */
async function connectionOf(spec, input, ctx) {
  if (spec.name !== 'app_call' || typeof input.connection_id !== 'string') return null;
  return ctx.store.get('connections', input.connection_id);
}

/**
 * The last door before a tool runs. The loop has asked the rules already; here only its answer is checked, so a mistake there cannot pay, delete or send by itself.
 * @returns {Promise<string|null>} why not, or null
 */
async function whyNot(spec, input, ctx) {
  const { decision, resolved } = ctx;
  const approvalId = ctx.approval_id ?? null;
  const allowed = decision === 'allow' || (decision === 'ask' && approvalId !== null) || (decision === 'handoff' && spec.default_decision === 'handoff');
  if (!allowed) return 'Това действие не е разрешено и не е изпълнено.';
  const needsOwner = alwaysNeedsOwner(callClass(spec, input, resolved, await connectionOf(spec, input, ctx)), spec, resolved);
  if (approvalId === null) return needsOwner ? 'Това действие винаги иска одобрение от собственика. Не е изпълнено.' : null;

  const row = await ctx.store.get('approvals', approvalId);
  const fits = row && row.kind === 'approve' && row.status === 'approved' && row.consumed_at !== null && row.tool === spec.name
    && row.run_id === ctx.run.id && row.tool_use_id === ctx.tool_use_id && !(needsOwner && row.decided_via === 'system')
    && row.input_hash === (await hashCanonical({ input, bind: resolved.bind }));
  return fits ? null : 'Условията се промениха, поискай ново одобрение. Не е изпълнено.';
}

/** Adds the marks to one row; they never disappear. Two calls that finish together must not lose each other's mark. */
async function addTaint(store, collection, id, add) {
  for (let tries = 0; tries < 20; tries++) {
    const row = await store.get(collection, id);
    if (!row) return null;
    const next = { untrusted: Boolean(row.taint?.untrusted || add.untrusted), private: Boolean(row.taint?.private || add.private) };
    if (canonical(next) === canonical(row.taint)) return next;
    if (await store.updateIf(collection, id, { taint: next }, { taint: row.taint })) return next;
  }
  throw new KapkaError('conflict', `the taint of ${collection} could not be saved`);
}

function shorten(text) {
  const clean = redactText(text);
  return clean.length <= MAX_TEXT ? clean : clean.slice(0, MAX_TEXT - CUT_NOTE.length).toWellFormed() + CUT_NOTE;
}

/** @returns {ToolRegistry} */
export function createRegistry() {
  /** @type {Map<string, ToolSpec>} */
  const tools = new Map();
  const all = () => [...tools.values()].sort(byName);

  /** Secrets out, outside text marked, taint saved. The result reaches nobody before its taint is stored. */
  async function finish(spec, result, ctx) {
    if (!result || typeof result !== 'object' || typeof result.ok !== 'boolean') throw new KapkaError('internal', `${spec.name}: the handler gave no result`);
    const { taint: said, ...rest } = result;
    // a call that only waits has brought nothing yet
    const brings = !result.waiting && !result.sleep_until;
    const add = { untrusted: brings && Boolean(spec.returns_untrusted || said?.untrusted), private: brings && Boolean(spec.returns_private || said?.private) };
    if (add.untrusted || add.private) {
      // the object the loop holds changes first: the next decision of this step must already see it
      ctx.run.taint = { untrusted: Boolean(ctx.run.taint?.untrusted || add.untrusted), private: Boolean(ctx.run.taint?.private || add.private) };
      await addTaint(ctx.store, 'runs', ctx.run.id, add);
      if (ctx.run.conversation_id) await addTaint(ctx.store, 'conversations', ctx.run.conversation_id, add);
    }
    const from = [spec.name, ctx.resolved.urls?.[0] ?? ctx.resolved.app].filter(Boolean).map((s) => redactText(s)).join(' ');
    const mark = (text) => (add.untrusted ? wrapExternal(from, text) : text);
    const out = { ...rest, text: result.text ? mark(shorten(result.text)) : '' };
    if (Array.isArray(result.blocks)) out.blocks = result.blocks.map((b) => (b?.type === 'text' ? { ...b, text: mark(shorten(b.text)) } : b));
    if (result.summary !== undefined) out.summary = redactText(result.summary);
    return out;
  }

  return {
    register(specs) {
      const ready = specs.map(prepare);
      const names = new Set(tools.keys());
      for (const { name } of ready) {
        if (names.has(name) || name === WEB_SEARCH.name) throw new KapkaError('conflict', `the tool ${name} is registered twice`);
        names.add(name);
      }
      for (const spec of ready) tools.set(spec.name, spec);
    },

    get: (name) => tools.get(name),
    all,

    definitions({ web_search: search }) {
      const own = all().map((t) => ({ name: t.name, description: t.description, input_schema: t.input_schema, eager_input_streaming: true }));
      return search ? [{ ...WEB_SEARCH }, ...own] : own;
    },

    async execute(name, input, ctx) {
      const spec = tools.get(name);
      if (!spec) return refuse('Няма такъв инструмент.');
      let timedOut = false;
      let ran = false;
      try {
        const checked = validate(spec.input_schema, input);
        if (!checked.ok) return refuse(redactText(`Грешни данни за ${name}: ${checked.errors.slice(0, 10).join('; ')}`).slice(0, 2000));
        checkResolved(spec, input, ctx.resolved);
        const no = await whyNot(spec, input, ctx);
        if (no) return refuse(no);
        const result = await within(spec.timeout_ms, (signal) => spec.handler(input, { ...ctx, signal }), ctx.signal).catch((e) => {
          timedOut = e instanceof KapkaError && e.code === 'timeout' && ['timeout', 'aborted'].includes(e.details?.reason);
          throw e;
        });
        ran = true;
        return await finish(spec, result, ctx);
      } catch (error) {
        if (ran) return refuse('Инструментът приключи, но резултатът не може да се прочете. Провери какво е станало, преди да опиташ пак.');
        return { ...refuse(failure(error, spec, timedOut)), ...(error?.code === 'not_connected' && { error_code: 'not_connected' }) };
      }
    },
  };
}

/** Asserts that every agent/tools/*.json equals the registered spec without its functions, and that none is missing or left over.
 * @param {ToolRegistry} registry @param {object[]} jsonSpecs */
export function assertSchemasMatch(registry, jsonSpecs) {
  const problems = [];
  const files = new Map();
  for (const json of jsonSpecs) {
    if (files.has(json.name)) problems.push(`${json.name}: two files`);
    files.set(json.name, json);
  }
  for (const spec of registry.all()) {
    const json = files.get(spec.name);
    files.delete(spec.name);
    if (!json) {
      problems.push(`${spec.name}: no JSON file`);
      continue;
    }
    for (const field of new Set([...JSON_FIELDS, ...Object.keys(json)])) {
      if (!JSON_FIELDS.includes(field)) problems.push(`${spec.name}.${field}: unknown field`);
      else if (json[field] === undefined || canonical(json[field]) !== canonical(spec[field])) problems.push(`${spec.name}.${field}: differs`);
    }
  }
  for (const name of files.keys()) problems.push(`${name}: a file without a tool`);
  if (problems.length) throw new KapkaError('internal', `the tool files do not match the code: ${problems.join('; ')}`);
}
