// The real model: Claude through the official SDK. The SDK is loaded on the first call, so everything else works without it.
import { KapkaError } from '../errors.mjs';
import { redactText } from '../secrets.mjs';
import { DEFAULT_MODEL, abortedError } from './model.mjs';

/** @typedef {import('./model.mjs').ModelClient} ModelClient */
/** @typedef {import('./model.mjs').ModelRequest} ModelRequest */
/** @typedef {import('./model.mjs').ModelResponse} ModelResponse */
/** @typedef {import('./model.mjs').ModelStreamEvent} ModelStreamEvent */

const BETAS = Object.freeze(['server-side-fallback-2026-07-01']);

const RETENTION_BG = 'Този модел иска 30-дневно пазене на данните при Anthropic. Включи го в настройките на акаунта си там.';

/** An error that arrives in the middle of a stream has a type but no HTTP status. */
const STATUS_BY_TYPE = Object.freeze({
  invalid_request_error: 400,
  authentication_error: 401,
  billing_error: 402,
  permission_error: 403,
  not_found_error: 404,
  request_too_large: 413,
  rate_limit_error: 429,
  api_error: 500,
  timeout_error: 504,
  overloaded_error: 529,
});

/** @param {any} err an Anthropic.APIError @returns {KapkaError} */
function fromApiError(err) {
  const type = typeof err.type === 'string' ? err.type : null;
  const status = err.status ?? STATUS_BY_TYPE[type] ?? null;
  const message = `Claude API: ${redactText(err.message).slice(0, 500)}`;
  // no status and no known type: the connection failed or timed out, so the same request may work the next time
  const details = { status, type, retryable: status === null || status >= 500 };

  if (status === 401 || status === 403) {
    return new KapkaError('needs_key', message, { userMessage: 'Anthropic не приема ключа. Провери ANTHROPIC_API_KEY.', details });
  }
  if (status === 429) {
    return new KapkaError('rate_limited', message, { userMessage: 'Моделът получава прекалено много заявки в момента. Опитай пак след малко.', details });
  }
  if (status === 400) {
    // the API has no separate type for this case
    const retention = (type === null || type === 'invalid_request_error') && /retention/i.test(err.message);
    if (retention) return new KapkaError('upstream', message, { userMessage: RETENTION_BG, details: { ...details, reason: 'data_retention' } });
    return new KapkaError('upstream', message, { details: { ...details, reason: 'bad_request' } });
  }
  if (status === 402) return new KapkaError('upstream', message, { userMessage: 'Няма достатъчно средства в акаунта ти в Anthropic.', details });
  if (status === 404) return new KapkaError('upstream', message, { userMessage: 'Anthropic не намира този модел. Провери KAPKA_MODEL и KAPKA_MODEL_CHECKS.', details });
  return new KapkaError('upstream', message, { details });
}

/** SDK event → our event; null for what nobody needs (thinking, signatures, citations, usage). @returns {ModelStreamEvent|null} */
function toEvent(event) {
  switch (event.type) {
    case 'content_block_start':
      return { type: 'block_start', index: event.index, block: structuredClone(event.content_block) };
    case 'content_block_delta':
      if (event.delta.type === 'text_delta') return { type: 'text_delta', text: event.delta.text };
      if (event.delta.type === 'input_json_delta') return { type: 'input_json_delta', index: event.index, partial_json: event.delta.partial_json };
      return null;
    case 'content_block_stop':
      return event.incomplete ? { type: 'block_stop', index: event.index, incomplete: true } : { type: 'block_stop', index: event.index };
    case 'message_stop':
      return { type: 'message_stop' };
    default:
      return null;
  }
}

/** @returns {ModelResponse} */
function toResponse(message) {
  const usage = message.usage ?? {};
  return {
    // the SDK keeps hidden helper fields on its blocks; only plain JSON may be stored and sent back
    content: JSON.parse(JSON.stringify(message.content ?? [])),
    // a full context window is the same case for the loop: the answer was cut off
    stop_reason: message.stop_reason === 'model_context_window_exceeded' ? 'max_tokens' : message.stop_reason,
    stop_details: message.stop_details ? JSON.parse(JSON.stringify(message.stop_details)) : null,
    usage: {
      input_tokens: usage.input_tokens ?? 0,
      output_tokens: usage.output_tokens ?? 0,
      cache_read_input_tokens: usage.cache_read_input_tokens ?? 0,
      cache_creation_input_tokens: usage.cache_creation_input_tokens ?? 0,
    },
    model: message.model,
    container_id: message.container?.id ?? null,
  };
}

/**
 * Errors: 401/403 'needs_key' · 429 'rate_limited' · other API errors 'upstream' with details {status, type, retryable, reason?} where reason is
 * 'data_retention' or 'bad_request' on a 400 · a broken stream or unreadable tool JSON 'upstream' {retryable:true} · req.signal 'timeout' {reason:'aborted'} ·
 * no key 'needs_key' · no SDK 'adapter_unavailable'. Whatever onEvent throws comes out unchanged.
 * @param {{apiKey?:string, model?:string, checkModel?:string, maxRetries?:number, importSdk?:() => Promise<any>}} [opts]  importSdk is for tests;
 *   checkModel answers the requests with part:'check'; without it the main model does
 * @returns {ModelClient}
 */
export function createClaudeModel(opts = {}) {
  const { apiKey, maxRetries = 2, importSdk = () => import('@anthropic-ai/sdk') } = opts;
  const model = opts.model || DEFAULT_MODEL;
  const checkModel = opts.checkModel || model;
  let connecting = null;
  let sdkMissing = false;

  async function connect() {
    let sdk;
    try {
      sdk = await importSdk();
    } catch (e) {
      sdkMissing = true;
      connecting = null;
      throw new KapkaError('adapter_unavailable', `@anthropic-ai/sdk cannot be loaded: ${redactText(e?.message).slice(0, 200)}`, {
        userMessage: 'Липсва пакетът за връзка с Claude. Пусни npm install и стартирай Тед отново.',
      });
    }
    sdkMissing = false;
    const Anthropic = sdk.default;
    // logLevel off: the SDK would print parts of the conversation when a stream breaks
    return { Anthropic, client: new Anthropic({ apiKey, maxRetries, logLevel: 'off' }) };
  }

  return {
    name: 'claude',

    status() {
      const row = { name: 'Claude', kind: 'model', detail: checkModel === model ? model : `${model}, малки проверки: ${checkModel}` };
      if (!apiKey) return { ...row, status: 'нужен е ключ', env: ['ANTHROPIC_API_KEY'] };
      if (sdkMissing) return { ...row, status: 'изключено', detail: 'Липсва пакетът @anthropic-ai/sdk' };
      return { ...row, status: 'работи' };
    },

    async stream(req, onEvent) {
      if (!apiKey) {
        throw new KapkaError('needs_key', 'ANTHROPIC_API_KEY is not set', { userMessage: 'Нужен е ключ от Anthropic (ANTHROPIC_API_KEY).' });
      }
      const { Anthropic, client } = await (connecting ??= connect());
      if (req.signal?.aborted) throw abortedError();

      const chosen = req.part === 'check' ? checkModel : model;
      const body = {
        model: chosen,
        max_tokens: req.max_tokens,
        thinking: { type: 'adaptive' },
        output_config: { effort: req.effort },
        // Haiku has no fallback on the server's side; a refused check is read as "ask the owner"
        ...(!chosen.startsWith('claude-haiku') && { betas: [...BETAS], fallbacks: 'default' }),
        system: req.system,
        messages: req.messages,
        tools: req.tools,
      };
      if (req.container_id) body.container = req.container_id;

      let listenerError = null;
      try {
        const stream = client.beta.messages.stream(body, { signal: req.signal });
        for await (const event of stream) {
          const ours = toEvent(event);
          if (!ours) continue;
          try {
            onEvent(ours);
          } catch (e) {
            listenerError = { e };
            throw e; // leaving the loop stops the request
          }
        }
        return toResponse(await stream.finalMessage());
      } catch (err) {
        if (listenerError) throw listenerError.e;
        if (req.signal?.aborted) throw abortedError();
        if (err instanceof Anthropic.APIError) throw fromApiError(err);
        // Tool JSON that cannot be read, or a dropped connection. The SDK message may hold the tool input, so it is not repeated here.
        throw new KapkaError('upstream', `the answer stream of Claude broke off (${err?.name ?? 'error'})`, { details: { retryable: true } });
      }
    },
  };
}
