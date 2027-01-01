// Signing in to a site is always done by the owner. The agent only asks and waits; it never sees a password or a code.
import { webUrl } from '../rules/classify.mjs';
import { bad, cut, id, need, object, ownTool, resolved, str } from './owner-tools.mjs';

/** @typedef {import('./registry.mjs').ToolSpec} ToolSpec */

const address = (description) => ({ type: 'string', format: 'uri', pattern: '^[hH][tT][tT][pP][sS]?://', maxLength: 2000, description });

/** The owner decides by the name of the site, so the page must be of that same site. */
function readSite(input) {
  const [site, page] = [webUrl(input.origin), webUrl(input.url)];
  if (!site || !page || site.username || page.username || site.password || page.password) throw bad('not a web address', 'Адресът на сайта не е правилен.');
  if (site.origin !== page.origin) throw bad('origin and url are different sites', 'origin и url са на различни сайтове. Дай страницата за вход и точно нейния сайт.');
  return { origin: site.origin, url: page.href };
}

const siteSigninRequest = ownTool({
  name: 'site_signin_request',
  description: 'Ask the owner to sign in to a site for you, and wait until they have done it. Use it when a page wants a user name, password, code or another proof of who they are. The owner types it themselves or uses their password manager; you never see it. '
    + 'Never ask for a password in the chat, never type one, never look for saved ones. Do not use it for a site that is already signed in, for a new registration or for a payment. Open the page first, so you are sure that it is the real sign-in page. '
    + 'Call it alone, as the last thing of the step. Returns whether the owner signed in, refused, or did not answer in time; after that read the page again with browser_read.',
  adapter: 'browser', default_decision: 'handoff',
  input_schema: object({
    origin: address('The site, for example https://portal.example.bg.'), url: address('The sign-in page, on the same site.'),
    reason: str('In Bulgarian: what you will do there after the sign-in.', 500), computer_id: id('The computer whose browser needs the sign-in. Default: Kapka\'s cloud computer.'),
  }, ['origin', 'url', 'reason']),
  async resolve(input, ctx) {
    const { origin, url } = readSite(input);
    if (input.computer_id) await need(ctx, 'computers', input.computer_id, 'Няма такъв компютър.');
    // urls: a site that the owner has blocked is refused by the rules
    return resolved(`Моли те да влезеш в ${origin}: ${cut(input.reason, 300)}`, { urls: [url] });
  },
  async handler(input, ctx) {
    const { origin, url } = readSite(input);
    if (input.computer_id) await need(ctx, 'computers', input.computer_id, 'Няма такъв компютър.');
    const request = await ctx.services.signin.request(ctx.run, { origin, url, reason: input.reason, ...(input.computer_id ? { computer_id: input.computer_id } : {}) }, ctx.tool_use_id);
    return { ok: true, text: `Чакам собственика да влезе в ${origin}.`, waiting: { type: 'signin', ref: request.id }, summary: `Помоли собственика да влезе в ${origin}` };
  },
});

/** @type {ToolSpec[]} */
export const tools = [siteSigninRequest];
