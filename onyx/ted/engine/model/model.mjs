// The contract every model client follows, and the two small checks (reviewer, "was it asked for") in one fixed request form,
// so the real model and the demo model get the same question and their answers are read the same way.
import { KapkaError } from '../errors.mjs';

/** The model the design names; KAPKA_MODEL changes it through createClaudeModel({model}). */
export const DEFAULT_MODEL = 'claude-opus-5-6';

/** @typedef {import('../types.mjs').Effort} Effort */
/** @typedef {import('../types.mjs').AdapterStatus} AdapterStatus */

/** Shapes follow the Anthropic Messages API, so the Claude adapter passes them through.
 * @typedef {Object} ModelRequest
 * @property {Array<{type:'text', text:string, cache_control?:{type:'ephemeral'}}>} system   frozen; the last block carries cache_control
 * @property {Array<{role:'user'|'assistant'|'system', content:unknown[]}>} messages   the last cacheable block carries a second cache_control (transcript.withCacheMark)
 * @property {Array<object>} tools   exactly what registry.definitions() returned
 * @property {Effort} effort
 * @property {number} max_tokens    32000 for every run kind; 64000 on the one max_tokens retry; 16000 for summaries, digest and reviewer
 * @property {string} [container_id]
 * @property {'check'} [part]   a small question beside the work (reviewer, "was it asked for", tidying of notes): it may go to the model of KAPKA_MODEL_CHECKS
 * @property {AbortSignal} [signal]
 */
/** `incomplete:true` on block_stop: the block was cut off and is not in the final content. Its tool must not be shown as called.
 * @typedef {{type:'text_delta', text:string}|{type:'block_start', index:number, block:object}|{type:'input_json_delta', index:number, partial_json:string}|{type:'block_stop', index:number, incomplete?:true}|{type:'message_stop'}} ModelStreamEvent */
/** @typedef {Object} ModelResponse
 * @property {unknown[]} content  full content blocks, plain JSON
 * @property {'end_turn'|'tool_use'|'max_tokens'|'pause_turn'|'refusal'|'schema_enforcement_failed'|'stop_sequence'} stop_reason
 * @property {{category?:string, explanation?:string}|null} stop_details
 * @property {{input_tokens:number, output_tokens:number, cache_read_input_tokens:number, cache_creation_input_tokens:number}} usage
 * @property {string} model
 * @property {string|null} container_id
 */
/** @typedef {Object} ModelClient
 * @property {string} name   'claude' | 'demo'
 * @property {(req:ModelRequest, onEvent:(e:ModelStreamEvent)=>void) => Promise<ModelResponse>} stream
 * @property {() => AdapterStatus} status
 */

/** What both clients throw when req.signal stops the call. @returns {KapkaError} */
export function abortedError() {
  return new KapkaError('timeout', 'the model call was aborted', { details: { reason: 'aborted', retryable: false } });
}

/** @typedef {Object} CheckData   only the owner's own words and structured facts; never outside text
 * @property {string[]} owner_messages
 * @property {string} tool
 * @property {string[]} targets
 * @property {string} summary
 * @property {import('../types.mjs').ActionClass} [action_class]
 * @property {object} [input]          reviewer only: the exact input
 * @property {string} [task_brief]     reviewer only
 * @property {string} [instructions]   reviewer only
 */
const ANSWER_FORM = Object.freeze({
  asked: 'Отговори само с JSON: {"answer":"yes"|"no"|"unsure"}',
  reviewer: 'Отговори само с JSON: {"outcome":"approve"|"ask_owner"|"block","reason":"едно изречение на български"}',
});

/**
 * The request of one check.
 * @param {'asked'|'reviewer'} kind @param {string} prompt the text of agent/prompts/asked.md or reviewer.md
 * @param {CheckData} data @param {{effort?:Effort, signal?:AbortSignal}} [opts] @returns {ModelRequest}
 */
export function checkRequest(kind, prompt, data, opts = {}) {
  if (!Object.hasOwn(ANSWER_FORM, kind)) throw new KapkaError('internal', `unknown model check: ${kind}`);
  // "<" is written as \u003c: nothing inside the data can close the tag
  const json = JSON.stringify(data).replaceAll('<', '\\u003c');
  const text = `<kapka_check kind="${kind}">${json}</kapka_check>\n\n${ANSWER_FORM[kind]}`;
  const req = {
    system: prompt ? [{ type: 'text', text: prompt, cache_control: { type: 'ephemeral' } }] : [],
    messages: [{ role: 'user', content: [{ type: 'text', text }] }],
    tools: [],
    effort: opts.effort ?? 'low',
    max_tokens: 16000,
    part: 'check',
  };
  if (opts.signal) req.signal = opts.signal;
  return req;
}

/** Reads the check back out of a message text (the demo model uses it). @param {string} text @returns {{kind:'asked'|'reviewer', data:CheckData}|null} */
export function parseCheck(text) {
  const m = /^<kapka_check kind="(asked|reviewer)">([^<]*)<\/kapka_check>/.exec(text);
  if (!m) return null;
  try {
    return { kind: /** @type {'asked'|'reviewer'} */ (m[1]), data: JSON.parse(m[2]) };
  } catch {
    return null;
  }
}

/** The JSON object of a finished answer; null for anything cut off, refused or unreadable. */
function answerObject(response) {
  if (response?.stop_reason !== 'end_turn') return null;
  const text = (response.content ?? []).filter((b) => b?.type === 'text').map((b) => b.text).join('');
  const from = text.indexOf('{');
  const to = text.lastIndexOf('}');
  if (from < 0 || to < from) return null;
  try {
    return JSON.parse(text.slice(from, to + 1));
  } catch {
    return null;
  }
}

/** Anything unclear is 'unsure', so the owner is asked. @param {ModelResponse} response @returns {'yes'|'no'|'unsure'} */
export function readAsked(response) {
  const answer = answerObject(response)?.answer;
  return answer === 'yes' || answer === 'no' ? answer : 'unsure';
}

/** Anything unclear is 'ask_owner'. @param {ModelResponse} response @returns {{outcome:'approve'|'ask_owner'|'block', reason:string}} */
export function readReview(response) {
  const found = answerObject(response);
  const known = found?.outcome === 'approve' || found?.outcome === 'block' || found?.outcome === 'ask_owner';
  if (!known) return { outcome: 'ask_owner', reason: 'Прегледът не даде ясен отговор.' };
  return { outcome: found.outcome, reason: typeof found.reason === 'string' ? found.reason.slice(0, 500) : '' };
}
