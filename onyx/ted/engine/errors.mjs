// The one error type of the whole package, and the HTTP status of every code.

/**
 * The one error type. `code` is stable and machine-readable; `message` is for logs (English);
 * `userMessage` is Bulgarian and safe to show the owner.
 * @typedef {'bad_request'|'unauthorized'|'forbidden'|'not_found'|'conflict'|'rate_limited'|'limit_reached'|
 *   'paused'|'denied_by_rule'|'needs_approval'|'needs_signin'|'not_connected'|'adapter_unavailable'|'needs_key'|
 *   'upstream'|'timeout'|'invalid_state'|'payload_too_large'|'internal'} ErrorCode
 */

/** Status table used by toJSON and the HTTP layer. @type {Readonly<Record<ErrorCode, number>>} */
export const STATUS_BY_CODE = Object.freeze({
  bad_request: 400,
  unauthorized: 401,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
  rate_limited: 429,
  limit_reached: 429,
  paused: 409,
  denied_by_rule: 403,
  needs_approval: 409,
  needs_signin: 409,
  not_connected: 409,
  adapter_unavailable: 503,
  needs_key: 503,
  upstream: 502,
  timeout: 504,
  invalid_state: 409,
  payload_too_large: 413,
  internal: 500,
});

/** What the owner reads when the thrower gave no sentence of its own. @type {Readonly<Record<ErrorCode, string>>} */
const DEFAULT_USER_MESSAGE = Object.freeze({
  bad_request: 'Нещо в заявката не е наред. Провери какво си въвел.',
  unauthorized: 'Трябва да влезеш отново.',
  forbidden: 'Нямаш достъп до това.',
  not_found: 'Няма такова нещо. Може вече да е изтрито.',
  conflict: 'Междувременно това се е променило. Презареди и опитай пак.',
  rate_limited: 'Прекалено много заявки. Опитай пак след малко.',
  limit_reached: 'Дневният лимит е достигнат.',
  paused: 'Тед е на пауза.',
  denied_by_rule: 'Твое правило забранява това.',
  needs_approval: 'За това трябва твоето разрешение.',
  needs_signin: 'Първо трябва да влезеш в този сайт.',
  not_connected: 'За това няма свързано приложение, което работи.',
  adapter_unavailable: 'Тази връзка не е достъпна в момента.',
  needs_key: 'За това е нужен ключ, който още не е зададен.',
  upstream: 'Външната услуга върна грешка. Опитай пак след малко.',
  timeout: 'Отне твърде много време и беше прекъснато.',
  invalid_state: 'Това не може да стане в момента.',
  payload_too_large: 'Файлът или текстът е твърде голям.',
  internal: 'Нещо се обърка. Опитай пак.',
});

export class KapkaError extends Error {
  /** @type {ErrorCode} */ code;
  /** @type {number} HTTP status, derived from code when not given */ status;
  /** @type {string} */ userMessage;
  /** @type {object|undefined} */ details;

  /**
   * @param {ErrorCode} code
   * @param {string} message English, for logs
   * @param {{status?:number, userMessage?:string, details?:object, cause?:unknown}} [opts]
   */
  constructor(code, message, opts = {}) {
    if (!Object.hasOwn(STATUS_BY_CODE, code)) throw new TypeError(`unknown error code: ${String(code)}`);
    super(message, opts.cause === undefined ? undefined : { cause: opts.cause });
    this.name = 'KapkaError';
    this.code = code;
    this.status = opts.status ?? STATUS_BY_CODE[code];
    this.userMessage = opts.userMessage ?? DEFAULT_USER_MESSAGE[code];
    this.details = opts.details;
  }

  /** The cause is never included. @returns {{error:{code:ErrorCode, message:string, user_message:string, details?:object}}} */
  toJSON() {
    const error = { code: this.code, message: this.message, user_message: this.userMessage };
    if (this.details !== undefined) error.details = this.details;
    return { error };
  }

  /**
   * Wraps anything. A KapkaError comes back unchanged; a TimeoutError (AbortSignal.timeout) becomes 'timeout'; the rest 'internal'.
   * @param {unknown} e @returns {KapkaError}
   */
  static from(e) {
    if (e instanceof KapkaError) return e;
    let message = 'unknown error';
    if (typeof e === 'string') message = e;
    else if (e && typeof e === 'object' && typeof e.message === 'string') message = e.message;
    const isTimeout = Boolean(e) && typeof e === 'object' && e.name === 'TimeoutError';
    return new KapkaError(isTimeout ? 'timeout' : 'internal', message, { cause: e });
  }
}
