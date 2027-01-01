// One browser service for the browser_* tools, whichever computer the browser runs in: the address checks, the refusal of password and card fields, and the pictures.
import { KapkaError } from '../errors.mjs';
import { EVENTS } from '../events.mjs';
import { siteOf, webUrl } from '../rules/classify.mjs';
import { redactText } from '../secrets.mjs';
import { nowIso } from '../time.mjs';
import { checkHost, readWebUrl } from '../web.mjs';
import { isCredentialField, screenAllowed, setCurrent } from './base.mjs';

/** @typedef {import('../types.mjs').Computer} Computer */
/** @typedef {import('./base.mjs').BrowserTarget} BrowserTarget */
/** @typedef {import('./base.mjs').CallInfo & {conversation_id?:string, task_id?:string|null}} BrowserCall   who asks; optional everywhere. The picture then belongs to that conversation */
/** `payment_page`: card fields on the page, or the address of a cart, a checkout or a payment. `submit_text`: the button that sends the form of this field.
 * @typedef {import('./base.mjs').Inspected & {payment_page:boolean, submit_text?:string, matches?:number}} Seen */
/** `screenshot_file_id` is null when no picture may be kept: the owner drives, or a sign-in is being filled.
 * @typedef {{url:string, title:string, screenshot_file_id:string|null, dialog?:string, download?:boolean}} Shown */

/** @typedef {Object} BrowserService
 * @property {(computer:Computer, url:string, call?:BrowserCall) => Promise<Shown>} open
 * @property {(computer:Computer, opts?:{selector?:string, max_chars?:number}, call?:BrowserCall) => Promise<{url:string, title:string, text:string, links:Array<{text:string, href:string}>, forms:Array<{name:string, fields:string[]}>, buttons?:string[], truncated?:boolean}>} read
 * @property {(computer:Computer, target:BrowserTarget, call?:BrowserCall) => Promise<Seen>} inspect
 * @property {(computer:Computer, target:BrowserTarget, expect:import('./base.mjs').Inspected, call?:BrowserCall) => Promise<Shown>} click
 * @property {(computer:Computer, target:BrowserTarget, text:string, opts:{submit?:boolean, expect:import('./base.mjs').Inspected}, call?:BrowserCall) => Promise<{screenshot_file_id:string|null, dialog?:string, download?:boolean}>} type
 * @property {(computer:Computer, call?:BrowserCall) => Promise<{file_id:string, width:number, height:number}>} screenshot
 * @property {(computer:Computer, call?:BrowserCall) => Promise<{login_detected:boolean, origin:string, provider_hint?:string}>} detectLogin
 * @property {(computer:Computer, call?:BrowserCall) => Promise<{url:string, origin:string, title:string, payment_page:boolean}>} place   where the browser stands; throws when no page is open
 * @property {(computer:Computer, origin?:string) => Promise<void>} clear
 */

// ---------- payment pages and card numbers ----------

const PAY_WORD = 'cart|basket|checkout|pay|payment|payments|billing|order|donate|subscribe|purchase|buy|kolichka|koli4ka|koshnica|koshnitsa|plashtane|plashtania|plati|poruchka|porachka|количка|кошница|плащане|плати|поръчка|каса';
const PAY_PATH = new RegExp(`(?:^|[/._?&=#!-])(?:${PAY_WORD})(?:$|[/._?&=#-])`, 'iu');
const PAY_HOST = /(?:^|[.-])(?:pay|payment|payments|checkout|secure-?pay|epay|cart|3ds|acs)(?:[.-])/i;
const CARD_FIELD = /card.?(?:num|no\b|holder|exp)|cardnumber|cvv|cvc|(?:номер|валидност|притежател).{0,12}карта|карта.{0,12}(?:номер|валидност)/iu;

/** The address of a cart, a checkout or a payment. @param {string} address */
export function isPaymentAddress(address) {
  const url = webUrl(address);
  if (!url) return false;
  let rest = `${url.pathname}${url.search}${url.hash}`;
  try {
    rest = decodeURIComponent(rest);
  } catch {
    // stays as it is
  }
  return PAY_HOST.test(`${url.hostname}.`) || PAY_PATH.test(rest);
}

const MONEY = /(?:\d[\d\s.,]*\s*(?:лв|лева|bgn|eur|евро|usd|gbp|€|\$|£)|(?:€|\$|£|bgn|eur|usd|gbp)\s*\d[\d\s.,]*)/giu;
/** The sums in a text. The driver finds them with the same words (a test compares them). @param {string} [text] @returns {string[]} */
export const sumsIn = (text) => (String(text ?? '').replace(/\s+/g, ' ').match(MONEY) ?? []).map((s) => s.trim());

/** A whole card number, with or without spaces. @param {string} text */
export function hasCardNumber(text) {
  return (String(text).match(/(?<!\d)[2-6](?:[ -]?\d){12,18}(?!\d)/g) ?? []).some((found) => {
    const digits = found.replace(/\D/g, '');
    const sum = [...digits].reverse().reduce((total, d, i) => total + (i % 2 ? (Number(d) * 2 > 9 ? Number(d) * 2 - 9 : Number(d) * 2) : Number(d)), 0);
    return sum % 10 === 0;
  });
}

// ---------- names to addresses ----------

/** The look-up of this host: Node or Deno, without an import. */
async function systemResolve(host) {
  const dns = 'Deno' in globalThis ? null : globalThis.process?.getBuiltinModule?.('node:dns/promises');
  if (dns) return (await dns.lookup(host, { all: true })).map((a) => a.address);
  const deno = /** @type {any} */ (globalThis).Deno;
  const found = await Promise.allSettled([deno.resolveDns(host, 'A'), deno.resolveDns(host, 'AAAA')]);
  return found.flatMap((r) => (r.status === 'fulfilled' ? r.value : []));
}

/** The simulated computer connects to nothing, so nothing is looked up for it; names that can only be inside a network are refused as in life. */
const simResolve = async (host) => [/^localhost$|\.(?:localhost|local|internal|lan|home|intranet|corp)$/i.test(host) || !host.includes('.') ? '127.0.0.1' : '1.1.1.1'];

const NO_PAGE = () => new KapkaError('invalid_state', 'no page is open', { userMessage: 'Няма отворена страница. Отвори я първо с browser_open.' });
export const credentialRefused = (origin) => new KapkaError('needs_signin', 'a field for a password, a code or a card', {
  userMessage: 'Това поле е за парола, код или карта. Попълва го само собственикът. За вход използвай site_signin_request.', details: { origin },
});
const PROVIDERS = [[/(?:^|\.)accounts\.google\.com$/, 'google'], [/(?:^|\.)(?:login\.microsoftonline|login\.live)\.com$/, 'microsoft'], [/(?:^|\.)appleid\.apple\.com$/, 'apple'], [/(?:^|\.)facebook\.com$/, 'facebook'], [/(?:^|\.)egov\.bg$/, 'egov']];
const CHECK_MS = 60000;

/**
 * `web` belongs to the contract of this constructor; the pages themselves are opened by the browser of the computer.
 * @param {{services:any, web?:import('../web.mjs').WebAdapter, resolve?:(host:string)=>Promise<string[]>}} deps   `resolve` only when another look-up than the one of the host is wanted
 * @returns {BrowserService}
 */
export function createBrowserService({ services, resolve }) {
  /** host → until when its answer is good */
  const checked = new Map();

  const run = (computer, op, input, call) => services.computers.adapter(computer).browser(computer, op, input, call);

  async function checkAddress(computer, address, signal) {
    const url = readWebUrl(address);
    const key = `${computer.provider} ${url.host}`;
    if (checked.get(key) > performance.now()) return url;
    await checkHost(url, { resolve: resolve ?? (computer.provider === 'sim' ? simResolve : systemResolve), signal });
    if (checked.size > 500) checked.clear();
    checked.set(key, performance.now() + CHECK_MS);
    return url;
  }

  /** What stands in the browser may be shown only when its address is public: a redirect or a script can lead anywhere. */
  async function checkPlace(computer, address, signal) {
    if (!webUrl(address)) throw NO_PAGE();
    await checkAddress(computer, address, signal);
  }

  /** Keeps the picture, unless the owner drives or a sign-in is being filled, also when that began while the picture was on its way. */
  async function keep(computer, png, at, call = {}) {
    const { store } = services;
    if (!png || !(await screenAllowed(store, computer.id))) return null;
    const file = await services.files.put(png, { name: 'browser.png', mime: 'image/png', origin: 'computer', conversation_id: call.conversation_id, task_id: call.task_id ?? undefined, untrusted: true });
    if (!(await screenAllowed(store, computer.id))) {
      await services.files.remove(file.id);
      return null;
    }
    await store.update('computers', computer.id, { last_screen_file_id: file.id });
    await services.emit(EVENTS.COMPUTER_SCREEN, { computer_id: computer.id, conversation_id: call.conversation_id ?? null, file_id: file.id, url: at.url, title: at.title, at: nowIso() });
    return file.id;
  }

  async function show(computer, got, call) {
    await checkPlace(computer, got.url, call?.signal);
    // links for a new password carry their key in the address
    const at = { url: redactText(got.url), title: redactText(got.title ?? '').slice(0, 300).toWellFormed() };
    await setCurrent(services.store, computer.id, { ...at, run_id: call?.run_id, task_id: call?.task_id ?? undefined });
    return { url: got.url, title: got.title ?? '', screenshot_file_id: await keep(computer, got.png, at, call), ...(got.dialog && { dialog: got.dialog }), ...(got.download && { download: true }) };
  }

  /** Only the driver says by itself whether there are card fields; elsewhere the names of the fields say it. */
  async function paymentPage(computer, address, known, call) {
    if (isPaymentAddress(address) || known === true) return true;
    if (known === false) return false;
    const { forms = [] } = await run(computer, 'read', { max_chars: 1 }, call);
    return forms.some((f) => f.fields.some((name) => CARD_FIELD.test(name)));
  }

  /** For the comparison in the browser: only what the adapter itself has said. */
  const expected = (seen) => {
    if (!seen?.found) throw new KapkaError('conflict', 'nothing to compare with', { userMessage: 'Елементът не е проверен. Прочети страницата отново.' });
    const { payment_page: _page, matches: _matches, credential: _credential, ...rest } = /** @type {any} */ (seen);
    return rest;
  };
  const isCredential = (seen) => seen.credential === true || isCredentialField(seen);

  return {
    async open(computer, address, call) {
      const url = await checkAddress(computer, address, call?.signal);
      return show(computer, await run(computer, 'open', { url: url.href }, call), call);
    },

    async read(computer, { selector, max_chars: max = 20000 } = {}, call) {
      const got = await run(computer, 'read', { ...(selector && { selector }), max_chars: max }, call);
      await checkPlace(computer, got.url, call?.signal);
      return { url: got.url, title: got.title, text: got.text, links: got.links, forms: got.forms, ...(got.buttons && { buttons: got.buttons }), ...(got.truncated !== undefined && { truncated: got.truncated }) };
    },

    async inspect(computer, target, call) {
      const seen = await run(computer, 'inspect', { target }, call);
      await checkPlace(computer, seen.page_url, call?.signal);
      return { ...seen, payment_page: seen.found ? await paymentPage(computer, seen.page_url, seen.payment_page, call) : false };
    },

    async click(computer, target, expect, call) {
      return show(computer, await run(computer, 'click', { target, expect: expected(expect) }, call), call);
    },

    async type(computer, target, text, { submit = false, expect }, call) {
      const wanted = expected(expect);
      if (isCredential(expect) || hasCardNumber(text)) throw credentialRefused(expect.origin);
      const got = await run(computer, 'type', { target, text, submit, expect: wanted }, call);
      // a form that was sent may have led to another page
      const at = got.url ? got : await run(computer, 'state', {}, call);
      const { screenshot_file_id: file, dialog, download } = await show(computer, { ...got, url: at.url, title: at.title }, call);
      return { screenshot_file_id: file, ...(dialog && { dialog }), ...(download && { download }) };
    },

    async screenshot(computer, call) {
      const at = await run(computer, 'state', {}, call);
      await checkPlace(computer, at.url, call?.signal);
      const { png, width, height } = await run(computer, 'screenshot', {}, call);
      const file = await keep(computer, png, { url: redactText(at.url), title: redactText(at.title ?? '') }, call);
      if (!file) throw new KapkaError('invalid_state', 'no picture while the owner drives', { userMessage: 'В момента собственикът въвежда нещо лично. Снимка не се пази.' });
      return { file_id: file, width, height };
    },

    async detectLogin(computer, call) {
      const at = await run(computer, 'state', {}, call);
      const hint = webUrl(at.url) ? PROVIDERS.find(([host]) => host.test(siteOf(webUrl(at.url))))?.[1] : undefined;
      return { login_detected: at.login_detected === true || at.needs_code === true, origin: at.origin, ...(hint && { provider_hint: hint }) };
    },

    async place(computer, call) {
      const at = await run(computer, 'state', {}, call);
      await checkPlace(computer, at.url, call?.signal);
      return { url: at.url, origin: at.origin, title: at.title ?? '', payment_page: await paymentPage(computer, at.url, undefined, call) };
    },

    async clear(computer, origin) {
      await run(computer, 'clear', origin ? { origin } : {});
      const { current } = (await services.store.get('computers', computer.id)) ?? {};
      if (!origin || webUrl(current?.url ?? '')?.origin === origin) await setCurrent(services.store, computer.id, { url: undefined, title: undefined });
    },
  };
}
