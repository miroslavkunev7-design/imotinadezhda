// What leaves the server. Every row and every event goes through here: only what the owner's screens need, never a secret and never the inner state of the work.
import { publicChannel } from '../channels/base.mjs';
import { publicComputer, publicSignin } from '../computers/base.mjs';
import { publicConnection } from '../connectors/connections.mjs';
import { EVENTS } from '../events.mjs';
import { redact } from '../secrets.mjs';

const without = (...names) => (row) => {
  if (!row) return row;
  const out = { ...row };
  for (const name of names) delete out[name];
  return out;
};

/** Blocks of a message that a screen can show. Thinking, its signatures and raw search results stay here. */
const BLOCKS = {
  text: ({ type, text }) => ({ type, text }),
  kapka_file: ({ type, file_id, name, mime }) => ({ type, file_id, name, mime }),
  tool_use: ({ type, id, name, input }) => ({ type, id, name, input: redact(input ?? {}) }),
  server_tool_use: ({ type, id, name, input }) => ({ type, id, name, input: redact(input ?? {}) }),
  tool_result: ({ type, tool_use_id, content, is_error }) => ({
    type, tool_use_id, content: (Array.isArray(content) ? content : []).filter((b) => b?.type === 'text').map(({ text }) => ({ type: 'text', text })), ...(is_error && { is_error }),
  }),
};
const blocks = (content) => (Array.isArray(content) ? content : []).flatMap((b) => (Object.hasOwn(BLOCKS, b?.type ?? '') ? [BLOCKS[b.type](b)] : []));

const runShape = without('user_id', 'input', 'pending', 'lock_owner', 'lock_until', 'container_id', 'model_retries', 'recoveries', 'pause_resumes', 'occurrence_key');
/** What the run waits for, the same as in the events. */
function waitOf(row) {
  const wait = row.pending?.calls?.find((call) => call.status === 'waiting')?.wait;
  return wait ? { type: wait.type, id: wait.ref ?? null } : null;
}

const connection = without('user_id', 'external');
const channel = without('user_id');
const computer = without('user_id', 'provider_ref', 'snapshot_ref');

export const shape = Object.freeze({
  profile: without('presence', 'second_step', 'sessions_ended_at'),
  agent: without('user_id'),
  settings: without('user_id'),
  token: without('user_id', 'token_hash', 'presence'),
  conversation: without('user_id', 'summary', 'context_from_seq', 'last_context_hash', 'prefix_hash', 'thinking_valid_from_seq'),
  message: (row) => row && { ...without('user_id')(row), content: blocks(row.content) },
  run: (row) => row && { ...runShape(row), waiting_on: waitOf(row) },
  task: without('user_id'),
  /** Of `state` only the words why it was paused leave the server. */
  schedule: (row) => row && { ...without('user_id', 'state')(row), ...(row.status === 'paused' && row.state?.paused_reason?.text && { paused_reason: row.state.paused_reason.text }) },
  followup: without('user_id'),
  memory: without('user_id', 'tokens'),
  rule: without('user_id'),
  site: without('user_id'),
  approval: without('user_id', 'input_enc', 'input_hash'),
  activity: without('user_id'),
  suggestion: without('user_id', 'dedupe_key'),
  connection: (row) => row && connection(publicConnection(row)),
  /** The address of the pairing link needs `external.uri` and `external.bot_name`; the rest of `external` belongs to the provider. */
  channel: (row) => {
    if (!row) return row;
    // a row that is public already has no code_hash any more, and its `verify` must stay as it is
    const shown = row.verify && !row.verify.code_hash && row.secret_enc === undefined ? row : publicChannel(row);
    const { uri, bot_name } = row.external ?? {};
    return { ...channel(shown), external: { ...(uri !== undefined && { uri }), ...(bot_name !== undefined && { bot_name }) } };
  },
  identity: without('user_id'),
  channelMessage: without('user_id', 'idempotency_key'),
  push: without('user_id', 'keys', 'failed_count', 'token_id'),
  file: without('user_id', 'sha256', 'storage', 'storage_key', 'text_extract'),
  page: without('user_id'),
  version: without('user_id'),
  comment: without('user_id'),
  share: without('user_id', 'token_hash'),
  meeting: without('user_id'),
  segment: without('user_id'),
  computer: (row) => row && computer(publicComputer(row)),
  /** For the owner's list: what was asked and how it ended, not what a file or a page said. */
  command: (row) => row && { ...without('user_id', 'result', 'tool_use_id')(row), input: redact(row.input) },
  /** For the program on the owner's computer: only what it needs to do the work. */
  order: ({ id, computer_id, action, input, expires_at }) => ({ id, computer_id, action, input, expires_at }),
  signin: (row) => row && without('user_id')(publicSignin(row)),
  siteLogin: without('user_id', 'vault_ref'),
  notification: without('user_id', 'dedupe_key'),
  usage: without('user_id'),
});

const INSIDE = {
  message: shape.message, conversation: shape.conversation, approval: shape.approval, task: shape.task, schedule: shape.schedule, followup: shape.followup, memory: shape.memory,
  suggestion: shape.suggestion, notification: shape.notification, entry: shape.activity, computer: shape.computer, meeting: shape.meeting, segment: shape.segment, comment: shape.comment,
  connection: shape.connection, channel: shape.channel, settings: shape.settings, usage: shape.usage,
};

/** Services put whole rows into the events. @param {string} type @param {any} data @returns {object|null} null = not for a screen */
export function shapeEvent(type, data) {
  if ((type === EVENTS.MESSAGE_DONE || type === EVENTS.MESSAGE_QUEUED) && data.message?.hidden) return null;
  const out = { ...data };
  for (const [key, fn] of Object.entries(INSIDE)) if (out[key] && typeof out[key] === 'object') out[key] = fn(out[key]);
  if ((type === EVENTS.SIGNIN_REQUESTED || type === EVENTS.SIGNIN_UPDATED) && out.request) out.request = shape.signin(out.request);
  return out;
}

/** @param {{items:object[], next_cursor:string|null}} page @param {(row:any) => any} fn */
export const shapePage = (page, fn) => ({ items: page.items.map(fn), next_cursor: page.next_cursor ?? null });
