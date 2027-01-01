// 1Password as something the owner connects, checks and disconnects like every other app. It has no tools: the model can neither call it nor see what is inside.
import { KapkaError } from '../errors.mjs';
import { createOnePassword } from '../passwords/onepassword.mjs';
import { PROVIDERS } from './base.mjs';
import { keyAddress } from './home.mjs';

/** @param {{safeFetch:import('../web.mjs').SafeFetch, lanHosts?:string[]}} deps @returns {import('./base.mjs').Connector & {passwords:(connection:import('../types.mjs').Connection, secret:object) => import('../passwords/base.mjs').PasswordAdapter}} */
export function createOnePasswordConnector({ safeFetch, lanHosts = [] }) {
  const passwords = (connection, secret) => createOnePassword({
    host: keyAddress(connection.url, lanHosts), token: secret.bearer, trusted: true,
    fetch: /** @type {any} */ ((url, init) => safeFetch(url, { ...init, max_redirects: 0 })),
  });
  const noSignin = async () => { throw new KapkaError('invalid_state', 'connected with a key', { userMessage: 'Тук няма страница за вход. Махни връзката и я свържи отново с нов ключ.' }); };
  return {
    provider: 'onepassword',
    own_tools: true,
    supported_events: [],
    status: () => ({ status: 'работи', name: PROVIDERS.onepassword.title_bg, kind: 'connector', detail: 'Адресът и ключът на 1Password Connect се дават при свързване.' }),
    authStart: noSignin,
    authFinish: noSignin,
    listTools: async () => [],
    /** Asks 1Password itself, so "connected" is never only a guess. */
    async check(connection, secret) {
      const vaults = await passwords(connection, secret).vaults();
      if (!vaults.length) throw new KapkaError('forbidden', 'the token opens no vault', { userMessage: '1Password отговаря, но този ключ не отваря нито един трезор.' });
      return { account: `Трезори: ${vaults.map((v) => v.name).join(', ')}` };
    },
    async callTool() {
      throw new KapkaError('not_found', 'no tools here', { userMessage: 'Това приложение няма инструменти.' });
    },
    passwords,
  };
}
