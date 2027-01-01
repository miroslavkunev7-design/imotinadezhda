// The offline twin of a password manager: two invented items for sites that do not exist. It says so, and it holds nobody's password.
import { KapkaError } from '../errors.mjs';
import { maskUsername, sameSite } from './base.mjs';

/** The hosts end in .example, which nobody can own. */
const ITEMS = Object.freeze([
  { vault_ref: 'sim-1', title: 'Примерен портал (симулация)', url: 'https://portal.example', username: 'primer@portal.example', password: 'simulation-only' },
  { vault_ref: 'sim-2', title: 'Примерен магазин (симулация)', url: 'https://shop.example', username: 'primer@shop.example', password: 'simulation-only', code: '000000' },
]);

/** @param {{items?:Array<{vault_ref:string, title:string, url:string, username:string, password:string, code?:string}>}} [opts] `items` is for tests @returns {import('./base.mjs').PasswordAdapter} */
export function createSimPasswords({ items = ITEMS } = {}) {
  return Object.freeze({
    status: () => ({
      status: /** @type {'симулация'} */ ('симулация'), name: 'Мениджър на пароли', kind: 'passwords', env: ['OP_CONNECT_HOST', 'OP_CONNECT_TOKEN'],
      detail: 'Измислени записи за измислени сайтове. За истинския 1Password са нужни OP_CONNECT_HOST и OP_CONNECT_TOKEN.',
    }),
    find: async (origin) => items.filter((i) => sameSite(i.url, origin)).map((i) => ({ vault_ref: i.vault_ref, title: i.title, username_hint: maskUsername(i.username) })),
    async reveal(ref, origin) {
      const item = items.find((i) => i.vault_ref === ref && sameSite(i.url, origin));
      if (!item) throw new KapkaError('not_found', 'no such item for this site', { userMessage: 'Няма такъв запис за точно този сайт.' });
      return { username: item.username, password: item.password, ...(item.code && { code: item.code }) };
    },
  });
}
