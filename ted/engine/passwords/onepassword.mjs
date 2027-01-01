// 1Password through the owner's own 1Password Connect server. Only items saved for exactly the asked site are ever shown or opened.
import { KapkaError } from '../errors.mjs';
import { maskUsername, sameSite } from './base.mjs';

const TIMEOUT_MS = 10000;
const MAX_ITEMS = 20;
const PART = /^[a-z0-9]{20,40}$/i;

/** The answer of the server never goes into an error: it holds passwords. */
function failure(status) {
  if (status === 401 || status === 403) return new KapkaError('needs_key', `1Password Connect refused the token (${status})`, { userMessage: '1Password не приема ключа OP_CONNECT_TOKEN.' });
  if (status === 404) return new KapkaError('not_found', '1Password Connect: no such item', { userMessage: 'Записът вече го няма в 1Password.' });
  return new KapkaError('upstream', `1Password Connect answered ${status}`, { userMessage: '1Password върна грешка. Опитай пак след малко.' });
}

/** Passwords travel on this road: https, or http only to this computer or to a neighbour service with a one-word name (docker). */
function base(host) {
  const url = URL.canParse(host ?? '') ? new URL(host) : null;
  const near = url && (/^(?:localhost|127\.0\.0\.1|\[::1\])$/.test(url.hostname) || /^[a-z0-9_-]+$/i.test(url.hostname));
  if (!url || !(url.protocol === 'https:' || (url.protocol === 'http:' && near)) || url.username || url.password) {
    throw new KapkaError('needs_key', 'OP_CONNECT_HOST must be an https address', { userMessage: 'Адресът OP_CONNECT_HOST не е правилен. Нужен е https.' });
  }
  return `${url.origin}${url.pathname.replace(/\/+$/, '').replace(/\/v1$/, '')}/v1`;
}

/** @param {{host?:string, token?:string, trusted?:boolean, fetch?:typeof fetch}} opts `trusted`: the owner connected it from the screen, the address is already checked and a refused key is a sign-in that has ended
 * @returns {import('./base.mjs').PasswordAdapter} */
export function createOnePassword({ host, token, trusted = false, fetch: doFetch = globalThis.fetch } = {}) {
  const ready = Boolean(host && token);
  const refused = (status) => (!trusted ? failure(status)
    : status === 401 ? new KapkaError('unauthorized', '1Password Connect refused the token (401)', { userMessage: '1Password не приема ключа. Свържи го отново с нов ключ.' })
      : status === 403 ? new KapkaError('forbidden', '1Password Connect refused the action (403)', { userMessage: 'Този ключ на 1Password няма право на това.' }) : failure(status));

  async function get(path, body) {
    if (!ready) throw new KapkaError('needs_key', 'OP_CONNECT_HOST and OP_CONNECT_TOKEN are not set', { userMessage: 'За 1Password са нужни OP_CONNECT_HOST и OP_CONNECT_TOKEN.' });
    const address = (trusted ? `${host.replace(/\/+$/, '').replace(/\/v1$/, '')}/v1` : base(host)) + path;
    try {
      const res = await doFetch(address, {
        headers: { authorization: `Bearer ${token}`, accept: 'application/json', ...(body && { 'content-type': 'application/json' }) }, ...(body && { method: 'POST', body: JSON.stringify(body) }),
        redirect: 'error', signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!res.ok) {
        await res.body?.cancel().catch(() => {});
        throw refused(res.status);
      }
      return await res.json();
    } catch (e) {
      if (e instanceof KapkaError) throw e; // of safeFetch too: its texts hold neither the address nor the body
      throw new KapkaError('upstream', '1Password Connect cannot be reached', { userMessage: 'Няма връзка с 1Password. Опитай пак след малко.' });
    }
  }

  const listOf = (value) => {
    if (!Array.isArray(value)) throw new KapkaError('upstream', '1Password Connect: unknown answer', { userMessage: '1Password върна неразбираем отговор.' });
    return value;
  };
  const isFor = (item, origin) => (item.urls ?? []).some((u) => sameSite(u?.href, origin));
  const field = (item, purpose) => (item.fields ?? []).find((f) => f?.purpose === purpose)?.value ?? '';

  const vaults = async () => listOf(await get('/vaults')).filter((v) => PART.test(v?.id ?? '')).map((v) => ({ id: v.id, name: String(v.name ?? '').replace(/[\p{Cc}\p{Cf}]/gu, ' ').trim().slice(0, 100) || 'без име' }));

  return Object.freeze({
    vaults,

    /** A new item of kind "login" in the first vault that takes it. One that is there already, for the same site and name, is left as it is. */
    async save({ origin, username, password }) {
      if (!username || !password) throw new KapkaError('bad_request', 'a login needs a name and a password', { userMessage: 'За запазване трябват име и парола.' });
      const all = await vaults();
      for (const vault of all) {
        for (const short of listOf(await get(`/vaults/${vault.id}/items`))) {
          if (!PART.test(short?.id ?? '') || !isFor(short, origin)) continue;
          if (field(await get(`/vaults/${vault.id}/items/${short.id}`), 'USERNAME') === username) return 'exists';
        }
      }
      let last = new KapkaError('forbidden', 'no vault takes new items', { userMessage: 'Този ключ на 1Password не може да записва.' });
      for (const vault of all) {
        try {
          await get(`/vaults/${vault.id}/items`, {
            vault: { id: vault.id }, category: 'LOGIN', title: new URL(origin).host, urls: [{ primary: true, href: origin }],
            fields: [
              { id: 'username', type: 'STRING', purpose: 'USERNAME', label: 'username', value: username },
              { id: 'password', type: 'CONCEALED', purpose: 'PASSWORD', label: 'password', value: password },
            ],
          });
          return 'saved';
        } catch (e) {
          if (!['forbidden', 'needs_key'].includes(e?.code)) throw e;
          last = e; // a key that only reads this vault may write in another one
        }
      }
      throw last;
    },

    status: () => ({ status: ready ? 'работи' : 'нужен е ключ', name: '1Password', kind: 'passwords', env: ['OP_CONNECT_HOST', 'OP_CONNECT_TOKEN'] }),

    async find(origin) {
      const found = [];
      for (const vault of listOf(await get('/vaults'))) {
        if (!PART.test(vault?.id ?? '')) continue;
        // the list holds no passwords; the item is opened only to show whose name it is
        for (const short of listOf(await get(`/vaults/${vault.id}/items`))) {
          if (!PART.test(short?.id ?? '') || !isFor(short, origin) || found.length >= MAX_ITEMS) continue;
          const item = await get(`/vaults/${vault.id}/items/${short.id}`);
          if (field(item, 'PASSWORD')) found.push({ vault_ref: `${vault.id}/${short.id}`, title: String(short.title ?? '').slice(0, 200), username_hint: maskUsername(field(item, 'USERNAME')) });
        }
      }
      return found;
    },

    async reveal(ref, origin) {
      const [vault, id, more] = String(ref ?? '').split('/');
      if (!PART.test(vault ?? '') || !PART.test(id ?? '') || more !== undefined) throw new KapkaError('bad_request', 'not a reference of 1Password', { userMessage: 'Записът не е верен.' });
      const item = await get(`/vaults/${vault}/items/${id}`);
      if (!isFor(item, origin)) throw new KapkaError('not_found', 'the item is for another site', { userMessage: 'Няма такъв запис за точно този сайт.' });
      const code = (item.fields ?? []).find((f) => f?.type === 'OTP')?.totp;
      return { username: field(item, 'USERNAME'), password: field(item, 'PASSWORD'), ...(code && { code: String(code) }) };
    },
  });
}
