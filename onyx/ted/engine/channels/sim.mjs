// The twin of any outside channel without a key. Nothing leaves this computer, and every text says so.
import { newId } from '../ids.mjs';
import { CHANNEL_NAMES, CHAT_KINDS, checkCode, cleanId } from './base.mjs';

/** @typedef {import('./base.mjs').ChannelAdapter} ChannelAdapter */
/** @typedef {import('../types.mjs').ChannelKind} ChannelKind */

const ENV = {
  email: ['AGENTMAIL_API_KEY', 'AGENTMAIL_WEBHOOK_SECRET'], telegram: ['TELEGRAM_BOT_TOKEN'], viber: ['VIBER_BOT_TOKEN'], sms: ['SMS_ACCOUNT_SID', 'SMS_AUTH_TOKEN', 'SMS_FROM'],
  slack: ['SLACK_CLIENT_ID', 'SLACK_CLIENT_SECRET', 'SLACK_SIGNING_SECRET'], teams: ['TEAMS_APP_ID', 'TEAMS_APP_PASSWORD'], phone: ['PHONE_API_KEY', 'PHONE_FROM'],
};
const LENGTH = { email: 200000, telegram: 4096, viber: 7000, sms: 1500, slack: 40000, teams: 28000, phone: 1000 };
const DOMAIN = 'simulation.invalid';
const BUTTONS = new Set(['telegram', 'viber', 'slack', 'teams']);

/**
 * The router writes the row in channel_messages before it calls send, for this adapter as for the real ones, so nothing is written here.
 * @param {ChannelKind} kind @param {{store?:object}} [_deps] @returns {ChannelAdapter}
 */
export function createSimChannel(kind, _deps) {
  const name = CHANNEL_NAMES[kind];
  const env = ENV[kind] ?? [];
  const how = (code) => {
    if (kind === 'sms' || kind === 'phone') return `Нищо не е изпратено на телефона. Кодът е ${code}. Въведи го тук.`;
    if (kind === 'email') return 'Това не е истински адрес: писмата остават в „Симулирани канали“.';
    return `Напиши „/start ${code}“ в „Симулирани канали“, за да се свържеш.`;
  };

  return Object.freeze({
    kind,
    simulated: true,
    supportsButtons: BUTTONS.has(kind),
    maxTextLength: LENGTH[kind] ?? 4000,
    status: () => ({ status: 'симулация', name, kind, env, ...(kind === 'email' && { domain: DOMAIN }), detail: `Нищо не се изпраща наистина.${env.length ? ` За истинска връзка задай ${env.join(', ')}.` : ''}` }),

    async setup(channel, _secret, { pairing_code: code, input }) {
      const handle = String(input?.handle ?? '').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 40) || 'kapka';
      const address = { email: `${handle}@${DOMAIN}`, sms: '+000000000', phone: '+000000000' }[kind] ?? `kapka-${kind}-simulation`;
      return { channel_patch: { address: channel.address ?? address }, instructions_bg: `Симулация. ${how(code)}` };
    },

    async verify(channel, input) {
      if (!await checkCode(channel, input.code)) return { ok: false };
      const externalId = cleanId(kind, input.from_id ?? channel.verify.target);
      return externalId ? { ok: true, identity: { external_id: externalId, display_name: input.display_name ?? null } } : { ok: false };
    },

    parseWebhook: async () => ({ ok: false, messages: [], actions: [], reject_reason: 'simulation' }),

    async send(_channel, _secret, msg) {
      const id = newId('sim');
      return { external_id: id, status: 'sent', thread_key: msg.thread_key ?? (CHAT_KINDS.includes(kind) ? msg.to_id : `sim-${id}`) };
    },

    listChannels: async () => (kind === 'slack' || kind === 'teams' ? [{ id: 'sim-general', name: 'общ (симулация)' }, { id: 'sim-sales', name: 'продажби (симулация)' }] : []),
    ...(kind === 'email' && { setActive: async () => {}, rename: async () => {}, deleteMessage: async () => {} }),
    ...(kind === 'slack' && { fetchThread: async () => ({ messages: [], complete: true }) }),
    teardown: async () => {},
  });
}
