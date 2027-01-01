// The store contract: the 37 collections, their columns, and everything the implementations must do in exactly the same way
// (filled columns, checked values, query conditions, order, cursors, search words).
import { KapkaError } from '../errors.mjs';
import { EVENTS } from '../events.mjs';
import { newId } from '../ids.mjs';
import { canonical } from '../json.mjs';
import { addMs, nowIso } from '../time.mjs';

/** @template T @typedef {import('../types.mjs').ResultPage<T>} ResultPage */
/** @typedef {import('../types.mjs').Job} Job */
/** @typedef {import('../types.mjs').UsageDay} UsageDay */
/** @typedef {import('../types.mjs').AuthToken} AuthToken */
/** @typedef {import('../types.mjs').PageShare} PageShare */
/** @typedef {import('../types.mjs').Channel} Channel */
/** @typedef {import('../types.mjs').ChannelIdentity} ChannelIdentity */
/** @typedef {import('../types.mjs').ChannelKind} ChannelKind */
/** @typedef {import('../types.mjs').Connection} Connection */
/** @typedef {import('../types.mjs').Computer} Computer */
/** @typedef {import('../events.mjs').EventName} EventName */
/** @typedef {import('../events.mjs').KapkaEvent} KapkaEvent */

/**
 * @typedef {Object} Query
 * @property {Object<string, unknown>} [where]   equality; a value of `{in:[...]}`, `{lt:x}`, `{lte:x}`, `{gt:x}`, `{gte:x}`, `{neq:x}`, `{isNull:true}`, `{like:'%x%'}` is an operator.
 *   Operators can be combined (`{gte:a, lt:b}`). `null` means "is empty"; `neq` also returns the rows where the column is empty; `like` does not look at upper or lower case.
 * @property {Array<[string, 'asc'|'desc']>} [order]   empty values always come last. Without it: oldest first
 * @property {number} [limit]  default 100, max 1000 (more is cut to 1000)
 * @property {string} [cursor] opaque; from a previous result with the same order
 */
/** @typedef {{kind:Job['kind'], ref_id?:string, payload?:object, run_at?:string, dedupe_key?:string, max_attempts?:number}} JobInput */
/** @typedef {{op:'insert', collection:string, row:object}|{op:'update', collection:string, id:string, patch:object, expect?:object}|{op:'remove', collection:string, id:string}|{op:'enqueue', job:JobInput}} BatchOp */

/** Every method filters by userId. Another user's id behaves exactly like a missing id (get → null, update → not_found, updateIf → null, remove → false).
 * @typedef {Object} UserStore
 * @property {string} userId
 * @property {<T>(collection:string, id:string) => Promise<T|null>} get
 * @property {<T>(collection:string, query?:Query) => Promise<ResultPage<T>>} list
 * @property {<T>(collection:string, query?:Query) => Promise<T|null>} findOne
 * @property {<T>(collection:string, row:Partial<T> & {id?:string}) => Promise<T>} insert        sets id (newId by collection prefix), user_id, created_at (kept when given), updated_at (not for NO_UPDATED_AT); `conflict` on a unique index
 * @property {<T>(collection:string, id:string, patch:Partial<T>) => Promise<T>} update            not_found if missing; sets updated_at
 * @property {<T>(collection:string, id:string, patch:Partial<T>, expect:Partial<T>) => Promise<T|null>} updateIf  compare-and-set on `expect` (operators allowed); null when it did not match
 * @property {(collection:string, id:string) => Promise<boolean>} remove
 * @property {(collection:string, query:Query) => Promise<number>} removeWhere   only `where` is allowed; `{}` removes everything of this user
 * @property {(collection:string, query?:Query) => Promise<number>} count   only `where` counts
 * @property {(ops:BatchOp[]) => Promise<{ok:boolean, rows:Array<object|null>}>} batch   all or nothing; ok:false and nothing written when an `expect` does not match (or its row is missing);
 *   an update without `expect` on a missing row → not_found, a unique index → conflict, nothing written. rows: the row of insert and update, the Job (or null when the dedupe key is queued) of enqueue, null of remove
 * @property {(collection:string, text:string, opts?:{limit?:number, where?:object}) => Promise<Array<{id:string, score:number}>>} search   rows with at least one of the words (also as the beginning of a word), best first
 * @property {(conversationId:string) => Promise<number>} nextSeq      atomic per-conversation counter (conversations.last_seq)
 * @property {(day:string, delta:Partial<UsageDay>) => Promise<UsageDay>} bumpUsage
 * @property {(job:JobInput) => Promise<Job|null>} enqueue     null when the same dedupe_key is already 'queued' (a 'leased' one does not block); calls kick() after it when run_at is not in the future
 * @property {(type:EventName, data:object, transient?:boolean) => Promise<KapkaEvent>} emit   appends to events; transient defaults to the TRANSIENT list
 * @property {(afterSeq:number, limit?:number) => Promise<KapkaEvent[]>} eventsAfter   limit default 500
 * @property {() => Promise<{oldest:number|null, newest:number}>} eventRange   of the kept events; newest is 0 when there are none
 * @property {(fileId:string, bytes:Uint8Array, mime:string) => Promise<void>} putBlob     the storage key is always `<user_id>/<file id>`, computed here and never read from a row
 * @property {(fileId:string) => Promise<Uint8Array|null>} getBlob
 * @property {(fileId:string) => Promise<void>} deleteBlob
 */

/** The ONLY cross-user reads. Each returns the user id plus the one row, and nothing else. An empty key, or a key that fits rows of more than one owner, gives null.
 * @typedef {Object} SystemStore
 * @property {(tokenHash:string) => Promise<{user_id:string, row:AuthToken}|null>} findToken
 * @property {(tokenHash:string) => Promise<{user_id:string, row:PageShare}|null>} findShare
 * @property {(channelId:string) => Promise<{user_id:string, row:Channel}|null>} findChannel              telegram, viber, phone hooks
 * @property {(stateHash:string) => Promise<{user_id:string, row:Channel}|null>} findChannelByState       Slack install callback
 * @property {(kind:ChannelKind, externalId:string, tenant?:string) => Promise<{user_id:string, row:ChannelIdentity}|null>} findOwnerIdentity   sms, slack (tenant = team id), teams (tenant = tenant id)
 * @property {(kind:ChannelKind, address:string) => Promise<{user_id:string, row:Channel}|null>} findChannelByAddress    email: Kapka's own inbox address (upper/lower case does not matter)
 * @property {(stateHash:string) => Promise<{user_id:string, row:Connection}|null>} findConnectionByState
 * @property {(codeHash:string) => Promise<{user_id:string, row:Computer}|null>} findPairing
 * @property {(nowIso:string) => Promise<string[]>} listDueUsers   users with a due schedule, active event schedule, due follow-up, approval/sign-in to expire, proactive check due, retention day, cloud computer running, or a run that needs recovery;
 *   also users with a connected calendar and meeting reminders on, and users with a daily digest, so those periodic jobs are not forgotten
 */

/** @typedef {Object} Store
 * @property {(userId:string) => UserStore} forUser
 * @property {SystemStore} system
 * @property {(workerId:string, limit:number, leaseSeconds:number) => Promise<Job[]>} claimJobs  cross-user; atomic lease; an expired lease makes the job claimable again
 * @property {(jobId:string, workerId:string, seconds:number) => Promise<boolean>} extendLease   false when this worker no longer holds it
 * @property {(jobId:string, workerId:string, patch:Partial<Job>) => Promise<boolean>} finishJob  only when leased_by = workerId; false otherwise. Status defaults to 'done'; the lease is cleared.
 *   Back to 'queued' while a twin with the same dedupe_key is already queued: the twin does the work and this one becomes 'done'
 * @property {(sql:string, params?:unknown[]) => Promise<unknown[]>} [rawQuery]  PGlite tests only
 * @property {() => Promise<{ok:boolean, kind:'memory'|'file'|'supabase', detail?:string}>} health
 * @property {() => Promise<void>} close
 */

// ---------- Columns ----------

/** @typedef {'text'|'int'|'bigint'|'bool'|'time'|'date'|'json'|'texts'} ColumnType   texts = text[], json = jsonb, time = timestamptz */
/** `required`: no default, must be given on insert. A column whose default is null may be null; every other column may not.
 * @typedef {{type:ColumnType, required:boolean, nullable:boolean, default?:unknown|((ctx:{now:string, id:string|null, userId:string}) => unknown), values?:readonly string[]}} Column */

const column = (type) => (...given) => ({ type, required: given.length === 0, nullable: given.length > 0 && given[0] === null, default: given[0] });
const text = column('text');
const int = column('int');
const bigint = column('bigint');
const bool = column('bool');
const time = column('time');
const date = column('date');
const json = column('json');
const texts = column('texts');
/** Words separated by spaces, then the default (none = required). */
const oneOf = (values, ...given) => ({ ...text(...given), values: Object.freeze(values.split(' ')) });
const later = (ms) => time(({ now }) => addMs(now, ms));
const atNow = () => time(({ now }) => now);

const TAINT = { untrusted: false, private: false };
const CHANNEL_KINDS = 'web push email telegram viber sms slack teams phone';
const ACTION_CLASSES = 'internal read write send spend delete';
const EFFORTS = 'low medium high xhigh max';
const SIGNIN_METHODS = 'owner_typed password_manager takeover';
const WEB_PUSH = ['web', 'push'];
const MINUTE = 60000;
const DAY = 86400000;

const id = text;
const ref = () => text(null);

/** What each table holds besides id, user_id, created_at and updated_at. @type {Record<string, Record<string, Column>>} */
const OWN_COLUMNS = {
  profiles: { email: text(null), display_name: text(''), locale: text('bg'), timezone: text('Europe/Sofia'), presence: json(null), second_step: json(null), sessions_ended_at: time(null) },
  agents: {
    name: text('Тед'), handle: text(), look: json({ kind: 'ice' }), color: oneOf('ice sky azure blue violet pink coral orange green', 'ice'),
    custom_instructions: text(''), custom_instructions_prev: text(null), approval_mode: oneOf('ask_me review_for_me', 'ask_me'),
    state: oneOf('setup active paused', 'setup'), state_reason: oneOf('owner safety', null), state_changed_at: atNow(),
    first_responsibility: text(null), setup_done_at: time(null), main_conversation_id: ref(), selected_computer_id: ref(),
  },
  settings: {
    notifications: json({
      routes: { decision: WEB_PUSH, result: WEB_PUSH, update: WEB_PUSH, reminder: WEB_PUSH, risk: WEB_PUSH, system: WEB_PUSH },
      quiet_hours: { enabled: true, from: '22:00', to: '07:30' }, on_complete: true, on_question: true, on_approval: true, digest: 'off',
    }),
    retention: json({
      conversations_days: null, activity_days: 365, events_days: 7, transient_events_minutes: 60, meeting_audio_hours: 0,
      meeting_transcript_days: null, files_days: null, cloud_snapshot_days: 30, deleted_grace_days: 30,
    }),
    limits: json({
      runs_per_day: 200, model_tokens_per_day: 3000000, max_iterations_per_run: 40, tool_calls_per_run: 120, max_parallel_agents: 3, cloud_minutes_per_day: 120,
      emails_per_day: 30, messages_per_day: 100, max_denials_per_run: 3, web_searches_per_day: 200, chat_reserve_tokens: 500000,
    }),
    features: json({
      proactive: true, proactive_interval_minutes: 180, meetings: true, meeting_sounds: true, meeting_reminders: true, meeting_reminder_minutes: 10, meeting_autostart: false,
      web_search: true, voice: true, open_in_chat: true,
    }),
    model: json({ effort_chat: 'medium', effort_task: 'high', effort_proactive: 'low' }),
    cloud: json({ browser: true, network: true, computer_use: true, password_manager: false, site_access: 'ask' }),
  },
  auth_tokens: {
    kind: oneOf('session device api signin embed notice supabase'), token_hash: text(), label: text(''), scopes: texts([]), used_at: time(null), presence: json(null), client: text(null),
    computer_id: ref(), expires_at: time(null), last_used_at: time(null), revoked_at: time(null),
  },
  conversations: {
    kind: oneOf('main chat task channel meeting page proactive'), title: text(''), channel_id: ref(), channel_thread: text(null), task_id: ref(), meeting_id: ref(), page_id: ref(),
    summary: text(null), context_from_seq: int(0), last_context_hash: text(null), prefix_hash: text(null), thinking_valid_from_seq: int(0), taint: json(TAINT),
    last_seq: int(0), last_message_at: time(null), active_run_id: ref(), archived: bool(false), pinned: bool(false), temporary: bool(false), read_only: bool(false),
  },
  messages: {
    conversation_id: id(), seq: int(null), role: oneOf('user assistant system'), origin: oneOf('owner agent context tool_results note channel_in other_person'),
    content: json([]), text: text(''), hidden: bool(false), display_only: bool(false), run_id: ref(),
    via: oneOf('web voice email telegram viber sms slack teams phone system', 'system'),
    status: oneOf('queued streaming complete stopped truncated refused error', 'complete'), sources: json([]), file_ids: texts([]), feedback: json(null),
    model: text(null), usage: json(null),
  },
  runs: {
    kind: oneOf('chat task schedule followup proactive channel meeting page'),
    status: oneOf('queued running waiting_approval waiting_owner waiting_signin waiting_children sleeping paused done failed stopped', 'queued'),
    conversation_id: id(), task_id: ref(), schedule_id: ref(), trigger: json(), input: json(null), occurrence_key: text(null), read_only: bool(false), web_search: bool(false),
    skill: text(null), taint: json(TAINT), effort: oneOf(EFFORTS, 'medium'), iterations: int(0), pause_resumes: int(0), denials: int(0), pending: json(null),
    lock_owner: text(null), lock_until: time(null), model_retries: int(0), recoveries: int(0), container_id: text(null),
    usage: json({ input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, model_calls: 0, tool_calls: 0 }),
    error: json(null), stop_requested: bool(false), stop_reason: oneOf('owner system', null), wake_at: time(null), started_at: time(null), finished_at: time(null),
  },
  jobs: {
    kind: oneOf('run_step approval_execute reconcile schedule_fire followup_fire proactive_check inbound_message notify_deliver notify_digest calendar_tick meeting_finalize computer_maintain retention_sweep memory_digest alarm_ring'),
    ref_id: ref(), payload: json({}), status: oneOf('queued leased done failed', 'queued'), run_at: atNow(), attempts: int(0), max_attempts: int(5),
    leased_by: text(null), lease_until: time(null), dedupe_key: text(null), last_error: text(null),
  },
  events: { type: text(), data: json({}), transient: bool(false) },
  tasks: {
    kind: oneOf('responsibility task agent'), title: text(), brief: json(),
    status: oneOf('draft queued running waiting_owner waiting_approval sleeping paused done failed stopped', 'draft'),
    parent_id: ref(), parent_run_id: ref(), root_id: text((ctx) => ctx.id), paused_by: oneOf('owner agent_pause', null), fail_count: int(0), taint: json(TAINT),
    conversation_id: id(), created_by: oneOf('owner agent schedule'), schedule_id: ref(), run_on: oneOf('none cloud local', 'none'), computer_id: ref(), priority: int(0),
    progress: json({ summary: '', steps: [], percent: null }), result: json(null), blocked_reason: text(null), needs_owner: bool(false), last_run_id: ref(),
    due_at: time(null), started_at: time(null), finished_at: time(null), archived: bool(false),
  },
  schedules: {
    title: text(), instructions: text(), trigger: json(), deliver: json(), status: oneOf('active paused ended', 'active'),
    missed_policy: oneOf('run_once skip run_all', 'run_once'), grace_minutes: int(15), next_run_at: time(null), last_run_at: time(null),
    last_run_status: oneOf('done failed skipped missed', null), run_count: int(0), max_runs: int(null), ends_at: time(null), state: json({}), page_id: ref(), keep: text(null),
    taint: json(TAINT), task_id: ref(), skill: text(null), effort: oneOf(EFFORTS, null), created_by: oneOf('owner agent'),
  },
  followups: {
    task_id: ref(), conversation_id: id(), run_id: ref(), note: text(), due_at: time(), status: oneOf('pending fired done cancelled', 'pending'),
    reason: oneOf('self owner waiting_reply meeting_action retry run_cap'), read_only: bool(false), taint: json(TAINT), created_by: oneOf('agent owner'), fired_run_id: ref(),
  },
  memories: {
    kind: oneOf('preference fact decision instruction person project note'), text: text(), tags: texts([]), source: json(), taint: json(TAINT), importance: int(3),
    pinned: bool(false), tokens: text(''), last_used_at: time(null), use_count: int(0), expires_at: time(null), created_by: oneOf('agent owner'),
  },
  skills: { name: text(), title: text(''), description: text(''), when_to_use: text(''), body_md: text(''), enabled: bool(true), builtin: bool(false) },
  rules: {
    title: text(), effect: oneOf('allow ask handoff deny when_asked'), match: json({}), priority: int(0), enabled: bool(true), source: oneOf('owner approval default'),
    note: text(null), expires_at: time(null),
  },
  approvals: {
    run_id: id(), task_id: ref(), conversation_id: id(), tool: text(), tool_use_id: text(), action_class: oneOf(ACTION_CLASSES), app: text(null), targets: texts([]),
    input: json({}), input_enc: text(''), input_hash: text(), scopes: texts([]), summary: text(), preview: json(null), reason: text(''), reviewer: json(null),
    kind: oneOf('approve handoff question', 'approve'), status: oneOf('pending approved denied handed_off answered expired cancelled', 'pending'), answer: json(null),
    detached: bool(false), consumed_at: time(null), decision_scope: oneOf('once task always', null), decided_via: oneOf(`${CHANNEL_KINDS} system`, null), decided_at: time(null),
    expires_at: later(7 * DAY), created_rule_id: ref(),
  },
  activity: {
    at: atNow(), type: oneOf('tool_call rule_decision approval message_out message_in run task schedule control signin data error'), actor: oneOf('agent owner system other'),
    tool: text(null), action_class: oneOf(ACTION_CLASSES, null), app: text(null), targets: texts([]), summary: text(''), input: json(null), result: json(null),
    decision: oneOf('allow ask handoff deny', null), rule_id: ref(), approval_id: ref(), ok: bool(true), error_code: text(null), duration_ms: int(null),
    run_id: ref(), task_id: ref(), conversation_id: ref(),
  },
  suggestions: {
    title: text(), body: text(''), why: text(''), sources: json([]), proposed: json(null), status: oneOf('new accepted dismissed snoozed', 'new'), snooze_until: time(null),
    run_id: ref(), dedupe_key: text(),
  },
  site_permissions: { origin: text(), effect: oneOf('allow ask block'), source: oneOf('owner approval') },
  connections: {
    provider: oneOf('gmail google_calendar google_drive google_docs google_contacts outlook_mail outlook_calendar onedrive home_assistant onepassword mcp sim_mail sim_calendar sim_drive sim_contacts sim_home'),
    kind: oneOf('google microsoft key mcp sim'), label: text(''), account: text(null), url: text(null),
    access: oneOf('read read_write', 'read'), enabled: bool(true), status: oneOf('connected needs_auth expired error disabled', 'needs_auth'), scopes: texts([]),
    tool_permissions: json({}), tools_cache: json([]), secret_enc: text(null), oauth_state: text(null), oauth_enc: text(null), external: json({}),
    last_used_at: time(null), last_error: text(null),
  },
  channels: {
    kind: oneOf(CHANNEL_KINDS), status: oneOf('off pending active error', 'off'), address: text(null),
    settings: json({ reply_to_others: false, watched: [], accept_from_others: false }), verify: json(null), external: json({}), secret_enc: text(null),
    install_state: text(null), last_in_at: time(null), last_out_at: time(null),
  },
  channel_identities: {
    channel_id: id(), kind: oneOf(CHANNEL_KINDS), external_id: text(), tenant: text(''), display_name: text(null), role: oneOf('owner allowed blocked'), verified_at: time(null),
  },
  channel_messages: {
    channel_id: id(), direction: oneOf('in out'), external_id: text(null), idempotency_key: text(null), thread_key: text(''), from_id: text(''), to_ids: texts([]),
    subject: text(null), text: text(''), quoted: text(null), file_ids: texts([]), auth: json({ sender_verified: 'unknown', signature_ok: false }),
    status: oneOf('received held processed ignored queued sent delivered failed unknown'), ignored_reason: oneOf('not_owner auth_failed channel_off', null),
    processed_at: time(null), run_id: ref(), task_id: ref(), conversation_id: ref(), message_id: ref(), approval_id: ref(),
  },
  files: {
    name: text(), mime: text('application/octet-stream'), size: int(), sha256: text(), storage: oneOf('local supabase', 'local'),
    storage_key: text((ctx) => `${ctx.userId}/${ctx.id}`), untrusted: bool(false), origin: oneOf('upload agent email channel meeting computer export'),
    conversation_id: ref(), task_id: ref(), text_extract: text(null), deleted_at: time(null),
  },
  pages: {
    title: text(''), content_md: text(''), version: int(1), kind: oneOf('page meeting_notes brief report slides', 'page'), task_id: ref(), meeting_id: ref(), schedule_id: ref(),
    trashed_at: time(null), created_by: oneOf('owner agent guest'), updated_by: oneOf('owner agent guest'), untrusted: bool(false),
  },
  page_versions: {
    page_id: id(), version: int(), title: text(''), content_md: text(''), by: oneOf('owner agent guest'), untrusted: bool(false),
  },
  page_comments: {
    page_id: id(), parent_id: ref(), anchor: json(null), author: oneOf('owner agent guest'), author_name: text(''), text: text(), to_agent: bool(false), run_id: ref(), resolved_at: time(null),
  },
  page_shares: {
    page_id: id(), token_hash: text(), access: oneOf('view comment edit'), label: text(''), expires_at: time(null), revoked_at: time(null), last_opened_at: time(null),
  },
  meetings: {
    title: text(''), status: oneOf('listening processing done failed cancelled', 'listening'), consent_confirmed_at: time(), source: oneOf('mic mic_system upload'),
    calendar_ref: json(null), started_at: time(null), ended_at: time(null), page_id: ref(), conversation_id: id(), notes_conversation_id: id(), summary: text(null),
    action_items: json([]), audio_file_id: ref(), audio_delete_at: time(null),
  },
  meeting_segments: { meeting_id: id(), idx: int(), t_start_ms: int(), t_end_ms: int(), speaker: text(null), text: text() },
  computers: {
    kind: oneOf('cloud local'), name: text(''), status: oneOf('off starting ready busy offline pending_owner revoked error', 'off'), control: oneOf('agent owner', 'agent'),
    provider: oneOf('vercel_sandbox sim local_agent'), provider_ref: text(null), secret_enc: text(null), pairing: json(null), config_version: int(1), snapshot_ref: text(null),
    snapshot_at: time(null), snapshot_expires_at: time(null), os: oneOf('windows macos linux', null), capabilities: texts([]), allowed_roots: texts([]), allowed_apps: texts([]),
    settings: json({ browser: true, network: true, computer_use: true, prevent_sleep: false }), current: json({}), last_screen_file_id: ref(), last_seen_at: time(null),
    access_granted_at: time(null), access_revoked_at: time(null),
  },
  computer_commands: {
    computer_id: id(), run_id: ref(), tool_use_id: text(null),
    action: oneOf('file_list file_read file_write file_move file_delete run screen input browser_open browser_read browser_click browser_type browser_screenshot browser_inspect browser_clear process app_open skills'),
    input: json({}), status: oneOf('queued sent done failed expired cancelled', 'queued'), result: json(null), error: text(null), by: oneOf('agent owner'), expires_at: later(MINUTE),
  },
  site_logins: {
    origin: text(), label: text(''), username_hint: text(null), method: oneOf(SIGNIN_METHODS), vault_ref: text(null), computer_id: id(), session_active: bool(false), last_used_at: time(null),
  },
  signin_requests: {
    run_id: id(), tool_use_id: text(), conversation_id: id(), task_id: ref(), computer_id: id(), detached: bool(false), form_token_hash: text(null), form_expires_at: time(null),
    origin: text(), url: text(), reason: text(''), status: oneOf('pending filling done skipped cancelled expired failed', 'pending'), method: oneOf(SIGNIN_METHODS, null),
    needs_code: bool(false), site_login_id: ref(), expires_at: later(30 * MINUTE),
  },
  notifications: {
    kind: oneOf('decision result update reminder risk system'), title: text(), body: text(''), link: json(), importance: oneOf('low normal high', 'normal'), channels_sent: texts([]),
    ref: json(null), dedupe_key: text(null), read_at: time(null),
  },
  push_subscriptions: { endpoint: text(), keys: json(), label: text(''), last_ok_at: time(null), failed_count: int(0), token_id: ref() },
  usage_daily: {
    day: date(), runs: bigint(0), model_calls: bigint(0), input_tokens: bigint(0), output_tokens: bigint(0), cache_read_tokens: bigint(0), cache_write_tokens: bigint(0),
    tool_calls: bigint(0), web_searches: bigint(0), emails_sent: bigint(0), messages_sent: bigint(0), cloud_seconds: bigint(0), stt_seconds: bigint(0),
  },
};

export const COLLECTIONS = Object.freeze(Object.keys(OWN_COLUMNS));

/** settings, usage_daily and events have no text id. */
export const PREFIX_BY_COLLECTION = Object.freeze({
  profiles: 'usr', agents: 'agt', auth_tokens: 'tok', conversations: 'cnv', messages: 'msg', runs: 'run', jobs: 'job', tasks: 'tsk', schedules: 'sch', followups: 'fup',
  memories: 'mem', skills: 'skl', rules: 'rul', approvals: 'apr', activity: 'act', suggestions: 'sug', site_permissions: 'stp', connections: 'con', channels: 'chn',
  channel_identities: 'cid', channel_messages: 'chm', files: 'fil', pages: 'pag', page_versions: 'pgv', page_comments: 'pgc', page_shares: 'pgs', meetings: 'mtg',
  meeting_segments: 'seg', computers: 'cmp', computer_commands: 'cmd', site_logins: 'slg', signin_requests: 'sir', notifications: 'ntf', push_subscriptions: 'psh',
});

/** Tables without updated_at: events, page_versions, meeting_segments, activity. */
export const NO_UPDATED_AT = new Set(['events', 'page_versions', 'meeting_segments', 'activity']);

/** Every column of every table, in order. The SQL schema (m03) must give the same names, types, enums, defaults and nulls. @type {Readonly<Record<string, Readonly<Record<string, Column>>>>} */
export const COLUMNS = Object.freeze(Object.fromEntries(COLLECTIONS.map((name) => {
  const columns = {};
  if (name === 'events') columns.seq = { ...bigint(), required: false };
  else if (PREFIX_BY_COLLECTION[name]) columns.id = id();
  if (name !== 'profiles') columns.user_id = text();
  Object.assign(columns, OWN_COLUMNS[name]);
  if (name !== 'usage_daily') columns.created_at = atNow(); // usage_daily: BUILD-NOTES
  if (!NO_UPDATED_AT.has(name)) columns.updated_at = atNow();
  return [name, Object.freeze(columns)];
})));

/** Unique indexes besides the primary key. A row counts only when none of the columns is null and, if given, `when` holds.
 * @type {Readonly<Record<string, ReadonlyArray<{columns:string[], when?:[string, string]}>>>} */
export const UNIQUE = Object.freeze({
  agents: [{ columns: ['user_id'] }, { columns: ['handle'] }],
  auth_tokens: [{ columns: ['token_hash'] }],
  conversations: [{ columns: ['user_id', 'channel_id', 'channel_thread'] }],
  messages: [{ columns: ['conversation_id', 'seq'] }],
  runs: [{ columns: ['user_id', 'occurrence_key'] }],
  jobs: [{ columns: ['user_id', 'dedupe_key'], when: ['status', 'queued'] }],
  skills: [{ columns: ['user_id', 'name'] }],
  suggestions: [{ columns: ['user_id', 'dedupe_key'] }],
  site_permissions: [{ columns: ['user_id', 'origin'] }],
  connections: [{ columns: ['oauth_state'] }],
  channels: [{ columns: ['user_id', 'kind'] }],
  channel_identities: [{ columns: ['channel_id', 'external_id'] }, { columns: ['kind', 'tenant', 'external_id'], when: ['role', 'owner'] }],
  channel_messages: [{ columns: ['channel_id', 'direction', 'external_id'] }, { columns: ['user_id', 'idempotency_key'] }],
  page_versions: [{ columns: ['page_id', 'version'] }],
  page_shares: [{ columns: ['token_hash'] }],
  meeting_segments: [{ columns: ['meeting_id', 'idx'] }],
  computers: [{ columns: ['user_id'], when: ['kind', 'cloud'] }],
  site_logins: [{ columns: ['user_id', 'origin', 'computer_id'] }],
  notifications: [{ columns: ['user_id', 'dedupe_key'] }],
  push_subscriptions: [{ columns: ['endpoint'] }],
});

/** The one text column that `search` looks into. */
export const SEARCH_COLUMN = Object.freeze({ messages: 'text', memories: 'tokens', pages: 'content_md', files: 'text_extract', meeting_segments: 'text' });

const bad = (message) => new KapkaError('bad_request', message);

/** Throws bad_request for an unknown collection. */
export function assertCollection(/** @type {string} */ name) {
  if (typeof name !== 'string' || !Object.hasOwn(COLUMNS, name)) throw bad(`unknown collection: ${String(name)}`);
}

/** events and usage_daily have their own ways to be written. @param {string} name */
export function assertRowCollection(name) {
  assertCollection(name);
  if (name === 'events') throw bad('events are written only with emit');
  if (name === 'usage_daily') throw bad('usage_daily is written only with bumpUsage');
}

/** `activity` is an append-only log. @param {string} name */
export function assertUpdatable(name) {
  assertRowCollection(name);
  if (name === 'activity') throw bad('activity is append-only');
}

/** The column that holds the owner. @param {string} name */
export const ownerColumn = (name) => (name === 'profiles' ? 'id' : 'user_id');
/** The column that the `id` argument means. @param {string} name */
export const keyColumn = (name) => (name === 'settings' ? 'user_id' : name === 'events' ? 'seq' : name === 'usage_daily' ? 'day' : 'id');

/** User ids and file ids become folder names and storage paths, so nothing else than these characters gets through. */
const SAFE_KEY = /^[A-Za-z0-9_-]{1,100}$/;

/** @param {string} userId @returns {string} */
export function assertUserId(userId) {
  if (typeof userId !== 'string' || !SAFE_KEY.test(userId)) throw bad('bad user id');
  return userId;
}

/** @param {string} fileId */
export function assertFileId(fileId) {
  if (typeof fileId !== 'string' || !SAFE_KEY.test(fileId)) throw bad('bad file id');
}

// ---------- Values ----------

export const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
/** Postgres can hold neither NUL nor half a surrogate pair, so no store keeps them. */
const cleanText = (s) => s.replaceAll('\u0000', '').toWellFormed();

function cleanJson(v) {
  if (typeof v === 'string') return cleanText(v);
  if (Array.isArray(v)) return v.map(cleanJson);
  if (isPlainObject(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [cleanText(k), cleanJson(x)]));
  return v;
}

function toTime(v) {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}/.test(v)) return undefined;
  const ms = Date.parse(v);
  return Number.isNaN(ms) ? undefined : new Date(ms).toISOString();
}

function toDate(v) {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return undefined;
  const ms = Date.parse(v);
  return Number.isNaN(ms) || new Date(ms).toISOString().slice(0, 10) !== v ? undefined : v;
}

/** One reader per column type: the clean value, or undefined when it does not fit. */
const READ = {
  text: (v) => (typeof v === 'string' ? cleanText(v) : undefined),
  int: (v) => (Number.isInteger(v) && Math.abs(v) <= 2147483647 ? v : undefined),
  bigint: (v) => (Number.isSafeInteger(v) ? v : undefined),
  bool: (v) => (typeof v === 'boolean' ? v : undefined),
  time: toTime,
  date: toDate,
  json: (v) => {
    const plain = JSON.stringify(v);
    return plain === undefined ? undefined : cleanJson(JSON.parse(plain));
  },
  texts: (v) => (Array.isArray(v) && v.every((x) => typeof x === 'string') ? v.map(cleanText) : undefined),
};

function columnOf(collection, name) {
  if (!Object.hasOwn(COLUMNS[collection], name)) throw bad(`unknown column ${collection}.${name}`);
  return COLUMNS[collection][name];
}

/** The message names the column, never the value: it may be private. */
function readValue(collection, name, col, v) {
  const value = READ[col.type](v);
  if (value === undefined) throw bad(`${collection}.${name}: must be ${col.type === 'texts' ? 'a list of texts' : col.type}`);
  return value;
}

function readColumn(collection, name, v) {
  const col = columnOf(collection, name);
  if (v === null) {
    if (!col.nullable) throw bad(`${collection}.${name}: must not be null`);
    return null;
  }
  const value = readValue(collection, name, col, v);
  if (col.values && !col.values.includes(value)) throw bad(`${collection}.${name}: is not one of the allowed values`);
  return value;
}

function defaultOf(col, ctx) {
  return typeof col.default === 'function' ? col.default(ctx) : structuredClone(col.default);
}

/**
 * The complete row to store: every column present, checked and cleaned.
 * @param {string} collection @param {object} input @param {string} userId @param {object} [preset] defaults of this kind of store @returns {object}
 */
export function prepareInsert(collection, input, userId, preset = {}) {
  assertRowCollection(collection);
  if (!isPlainObject(input)) throw bad(`${collection}: the row must be an object`);
  const now = nowIso();
  const given = { ...input };
  if (collection === 'profiles') given.id = userId;
  else given.user_id = userId;
  const prefix = PREFIX_BY_COLLECTION[collection];
  if (prefix) {
    given.id ??= newId(prefix);
    if (typeof given.id !== 'string' || !SAFE_KEY.test(given.id)) throw bad(`${collection}.id: bad id`);
  }
  if (collection === 'files') delete given.storage_key;
  delete given.updated_at;
  return fill(collection, { ...preset, ...withoutUndefined(given) }, { now, id: given.id ?? null, userId });
}

const withoutUndefined = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));

function fill(collection, given, ctx) {
  for (const name of Object.keys(given)) columnOf(collection, name);
  const row = {};
  for (const [name, col] of Object.entries(COLUMNS[collection])) {
    if (given[name] !== undefined) row[name] = readColumn(collection, name, given[name]);
    else if (col.required) throw bad(`${collection}.${name}: is required`);
    else row[name] = defaultOf(col, ctx);
  }
  return row;
}

/** @param {string} collection @param {object} patch @param {string} userId @param {string} rowId @returns {object} only checked columns, plus updated_at */
export function preparePatch(collection, patch, userId, rowId) {
  assertUpdatable(collection);
  if (!isPlainObject(patch)) throw bad(`${collection}: the patch must be an object`);
  const out = {};
  for (const [name, v] of Object.entries(withoutUndefined(patch))) {
    if (name === 'updated_at' || (collection === 'files' && name === 'storage_key')) continue;
    const value = readColumn(collection, name, v);
    if (name === 'user_id' || name === 'id') {
      // passing a whole row back is fine, moving it to another owner or id is not
      if (value !== (name === ownerColumn(collection) ? userId : rowId)) throw bad(`${collection}.${name}: cannot be changed`);
      continue;
    }
    out[name] = value;
  }
  if (!NO_UPDATED_AT.has(collection)) out.updated_at = nowIso();
  return out;
}

/** @param {JobInput} job @param {string} userId @returns {Job} */
export function prepareJob(job, userId) {
  if (!isPlainObject(job)) throw bad('the job must be an object');
  for (const key of Object.keys(job)) {
    if (!['kind', 'ref_id', 'payload', 'run_at', 'dedupe_key', 'max_attempts'].includes(key)) throw bad(`unknown field of a job: ${key}`);
  }
  return prepareInsert('jobs', job, userId);
}

/** What finishJob writes. @param {Partial<Job>} patch @param {string} jobId */
export function prepareFinish(patch, jobId) {
  if (!isPlainObject(patch ?? {})) throw bad('the patch must be an object');
  const { user_id: _owner, id: _id, ...rest } = patch ?? {};
  const out = preparePatch('jobs', { status: 'done', ...withoutUndefined(rest) }, '', jobId);
  if (out.status === 'leased') throw bad('a finished job cannot stay leased');
  return { ...out, leased_by: null, lease_until: null };
}

const USAGE_FIELDS = Object.keys(OWN_COLUMNS.usage_daily).filter((name) => name !== 'day');

/** @param {string} day @param {Partial<UsageDay>} delta @returns {Record<string, number>} */
export function checkUsage(day, delta) {
  if (toDate(day) === undefined) throw bad('the day must be YYYY-MM-DD');
  if (!isPlainObject(delta)) throw bad('the usage delta must be an object');
  const out = withoutUndefined(delta);
  for (const [name, v] of Object.entries(out)) {
    if (!USAGE_FIELDS.includes(name)) throw bad(`unknown usage field: ${name}`);
    if (!Number.isSafeInteger(v)) throw bad(`usage_daily.${name}: must be a whole number`);
  }
  return out;
}

/** @param {string} userId @param {string} day @returns {UsageDay} */
export function emptyUsage(userId, day) {
  return fill('usage_daily', { user_id: userId, day }, { now: nowIso(), id: null, userId });
}

const EVENT_NAMES = new Set(Object.values(EVENTS));

/** @param {string} type @param {object} data @returns {object} the cleaned data */
export function checkEvent(type, data) {
  if (!EVENT_NAMES.has(type)) throw bad(`unknown event: ${String(type)}`);
  if (!isPlainObject(data)) throw bad('the event data must be an object');
  return READ.json(data);
}

/** @param {import('../types.mjs').EventRow} row @returns {KapkaEvent} */
export const toEvent = (row) => ({ seq: row.seq, type: row.type, data: row.data, at: row.created_at, transient: row.transient });

/** A row as it came from a file or from PostgREST: times in our one form, columns that were added later get their default. @returns {object} */
export function normalizeRow(collection, raw) {
  const ctx = { now: raw.updated_at ?? raw.created_at ?? nowIso(), id: raw.id ?? null, userId: raw.user_id ?? raw.id ?? '' };
  const row = {};
  for (const [name, col] of Object.entries(COLUMNS[collection])) {
    const v = raw[name];
    if (v === undefined) row[name] = col.required ? null : defaultOf(col, ctx) ?? null;
    else if (col.type === 'time' && v !== null) row[name] = toTime(v) ?? v;
    else if (col.type === 'bigint' && typeof v === 'string') row[name] = Number(v);
    else row[name] = v;
  }
  return row;
}

// ---------- Conditions ----------

/** One condition of a query. `is` compares also null and whole JSON values. @typedef {[column:string, op:'is'|'isnot'|'in'|'lt'|'lte'|'gt'|'gte'|'like', value:unknown]} Condition */

const OPERATORS = new Set(['in', 'lt', 'lte', 'gt', 'gte', 'neq', 'isNull', 'like']);
const RANGES = new Set(['lt', 'lte', 'gt', 'gte']);
const ORDERED_TYPES = new Set(['text', 'int', 'bigint', 'bool', 'time', 'date']);

const isOperator = (v) => isPlainObject(v) && Object.keys(v).length > 0 && Object.keys(v).every((k) => OPERATORS.has(k));

/** @param {string} collection @param {object} [where] @returns {Condition[]} */
export function conditionsOf(collection, where = {}) {
  assertCollection(collection);
  if (!isPlainObject(where)) throw bad('where must be an object');
  const out = [];
  for (const [name, v] of Object.entries(where)) {
    const col = columnOf(collection, name);
    // an undefined filter is nearly always a bug, and ignoring it would widen a delete
    if (v === undefined) throw bad(`where.${name} is undefined`);
    if (!isOperator(v)) out.push([name, 'is', v === null ? null : readValue(collection, name, col, v)]);
    else for (const [op, x] of Object.entries(v)) out.push(operatorCondition(collection, name, col, op, x));
  }
  return out;
}

function operatorCondition(collection, name, col, op, x) {
  const read = (v) => readValue(collection, name, col, v);
  if (op === 'isNull') {
    if (typeof x !== 'boolean') throw bad(`where.${name}.isNull must be true or false`);
    return [name, x ? 'is' : 'isnot', null];
  }
  if (op === 'neq') return [name, 'isnot', x === null ? null : read(x)];
  if (op === 'in') {
    if (!Array.isArray(x)) throw bad(`where.${name}.in must be a list`);
    if (!ORDERED_TYPES.has(col.type)) throw bad(`where.${name}: a list cannot be compared here`);
    return [name, 'in', [...new Set(x.map(read))]];
  }
  if (op === 'like') {
    if (col.type !== 'text') throw bad(`where.${name}.like works only on text`);
    // a single \ at the end means itself; Postgres refuses it, so it is written in full
    return [name, 'like', read(x).replace(/(?<!\\)(?:\\\\)*\\$/, '$&\\')];
  }
  if (!RANGES.has(op) || !ORDERED_TYPES.has(col.type)) throw bad(`where.${name}.${op} is not possible`);
  return [name, op, read(x)];
}

const escapeRegExp = (s) => s.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&');

/** SQL LIKE with `\` as the escape character, without looking at case. */
function likeToRegExp(pattern) {
  let source = '';
  const chars = [...pattern];
  for (let i = 0; i < chars.length; i++) {
    if (chars[i] === '\\' && i + 1 < chars.length) source += escapeRegExp(chars[++i]);
    else if (chars[i] === '%') source += '.*';
    else if (chars[i] === '_') source += '.';
    else source += escapeRegExp(chars[i]);
  }
  return new RegExp(`^${source}$`, 'isu');
}

/** The text as a LIKE pattern that means exactly this text. @param {string} s */
export const escapeLike = (s) => s.replace(/[\\%_]/g, '\\$&');

const same = (a, b) => a === b || (a !== null && b !== null && typeof a === 'object' && typeof b === 'object' && canonical(a) === canonical(b));

/** @param {Condition[]} conditions @returns {(row:object) => boolean} */
export function matcher(conditions) {
  const tests = conditions.map(([name, op, v]) => {
    if (op === 'is') return (row) => same(row[name], v);
    if (op === 'isnot') return (row) => !same(row[name], v);
    if (op === 'in') {
      const set = new Set(v);
      return (row) => set.has(row[name]);
    }
    if (op === 'like') {
      const re = likeToRegExp(v);
      return (row) => row[name] !== null && re.test(row[name]);
    }
    const holds = { lt: (a) => a < v, lte: (a) => a <= v, gt: (a) => a > v, gte: (a) => a >= v }[op];
    return (row) => row[name] !== null && holds(row[name]);
  });
  return (row) => tests.every((t) => t(row));
}

// ---------- Order and cursors ----------

/** @typedef {{conditions:Condition[], order:Array<[string, 'asc'|'desc']>, limit:number, after:{values:unknown[], tie:string|number}|null}} Plan */

const DEFAULT_LIMIT = 100;
const MAX_LIMIT = 1000;

/** @param {number|undefined} limit @param {number} [fallback] @param {number} [max] */
export function checkLimit(limit, fallback = DEFAULT_LIMIT, max = MAX_LIMIT) {
  if (limit === undefined || limit === null) return fallback;
  if (!Number.isInteger(limit) || limit < 1) throw bad('limit must be a whole number above 0');
  return Math.min(limit, max);
}

/** @param {string} collection @param {Query} [query] @returns {Plan} */
export function planQuery(collection, query = {}) {
  assertCollection(collection);
  if (!isPlainObject(query)) throw bad('the query must be an object');
  for (const key of Object.keys(query)) if (!['where', 'order', 'limit', 'cursor'].includes(key)) throw bad(`unknown field of a query: ${key}`);
  const conditions = conditionsOf(collection, query.where ?? {});
  let order = query.order ?? [];
  if (!Array.isArray(order)) throw bad('order must be a list');
  if (!order.length) order = [[collection === 'events' ? 'seq' : collection === 'usage_daily' ? 'day' : 'created_at', 'asc']];
  for (const entry of order) {
    if (!Array.isArray(entry) || (entry[1] !== 'asc' && entry[1] !== 'desc')) throw bad("order must hold pairs of column and 'asc' or 'desc'");
    if (!ORDERED_TYPES.has(columnOf(collection, entry[0]).type)) throw bad(`cannot order by ${entry[0]}`);
  }
  return { conditions, order, limit: checkLimit(query.limit), after: query.cursor == null ? null : readCursor(collection, order, query.cursor) };
}

/** removeWhere and count take only `where`; a limit there would be silently ignored, so removeWhere refuses it. @returns {Condition[]} */
export function planRemoval(collection, query) {
  assertCollection(collection);
  if (!isPlainObject(query)) throw bad('removeWhere needs a query');
  for (const key of Object.keys(query)) if (key !== 'where') throw bad(`removeWhere does not take ${key}`);
  return conditionsOf(collection, query.where ?? {});
}

const orderName = (order) => order.map(([c, d]) => `${c}:${d}`).join();

/** @param {Plan['order']} order @param {object} row the last row of the page @param {string|number} tie what orders rows with equal values @returns {string} */
export function makeCursor(order, row, tie) {
  const bytes = new TextEncoder().encode(JSON.stringify([orderName(order), order.map(([c]) => row[c]), tie]));
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

/** Cursors come back through the browser, so every value is checked again. */
function readCursor(collection, order, cursor) {
  try {
    const binary = atob(String(cursor).replaceAll('-', '+').replaceAll('_', '/'));
    const [name, values, tie] = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(binary, (c) => c.charCodeAt(0))));
    if (name !== orderName(order) || values.length !== order.length) throw bad('other order');
    if (typeof tie !== 'string' && !Number.isSafeInteger(tie)) throw bad('no tie');
    return { values: values.map((v, i) => (v === null ? null : readValue(collection, order[i][0], columnOf(collection, order[i][0]), v))), tie };
  } catch (cause) {
    throw new KapkaError('bad_request', 'the cursor does not belong to this query', { cause });
  }
}

/** Compares two lists of values in this order; empty ones last, whatever the direction. */
export function compareValues(order, a, b) {
  for (let i = 0; i < order.length; i++) {
    if (a[i] === b[i]) continue;
    if (a[i] === null) return 1;
    if (b[i] === null) return -1;
    return (a[i] < b[i] ? -1 : 1) * (order[i][1] === 'asc' ? 1 : -1);
  }
  return 0;
}

/** Rows with equal values follow the direction of the last column. @param {Plan['order']} order @returns {1|-1} */
export const tieDirection = (order) => (order.at(-1)[1] === 'asc' ? 1 : -1);

// ---------- Search ----------

const MAX_TERMS = 32;

/** Lowercase words of letters and digits. @param {string} s @returns {string[]} */
export function wordsOf(s) {
  return s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
}

/** The different words of a search text; single letters count only when there is nothing else. @param {string} text @returns {string[]} */
export function searchTerms(text) {
  if (typeof text !== 'string') throw bad('the search text must be text');
  const all = [...new Set(wordsOf(cleanText(text)))];
  const long = all.filter((w) => w.length > 1 || /\p{N}/u.test(w));
  return (long.length ? long : all).slice(0, MAX_TERMS);
}

/** Share of the terms that the text has: 1 for a whole word, 0.7 for the beginning of a word. @param {string[]} terms @param {string} text @returns {number} 0..1 */
export function searchScore(terms, text) {
  const words = new Set(wordsOf(text));
  let sum = 0;
  for (const term of terms) {
    if (words.has(term)) sum += 1;
    else for (const word of words) if (word.startsWith(term)) { sum += 0.7; break; }
  }
  return sum / terms.length;
}

/** @param {string} collection */
export function assertSearchable(collection) {
  assertCollection(collection);
  if (!Object.hasOwn(SEARCH_COLUMN, collection)) throw bad(`${collection} has no text search`);
}

/** Calls the waker of the job runner. A lost or failing kick is harmless: the interval finds the job. @param {(() => void)|undefined} kick */
export function safeKick(kick) {
  try {
    Promise.resolve(kick?.()).catch(() => {});
  } catch { /* see above */ }
}

/** A job is due now: worth a kick. @param {object|null} job */
export const isDue = (job) => job !== null && job.status === 'queued' && job.run_at <= nowIso();

/** @param {unknown} v @returns {boolean} a usable key for a cross-user lookup: never empty, so it can never match an empty column */
export const isKey = (v) => typeof v === 'string' && v.length > 0;

/** @param {string} workerId @param {number} seconds */
export function checkLease(workerId, seconds) {
  if (!isKey(workerId)) throw bad('the worker needs an id');
  if (!Number.isFinite(seconds) || seconds <= 0) throw bad('the lease must be longer than 0 seconds');
}

