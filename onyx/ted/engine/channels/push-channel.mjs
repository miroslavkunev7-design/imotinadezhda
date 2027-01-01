// Notifications in the browser as a channel: one short text to every browser the owner has allowed.
import { KapkaError } from '../errors.mjs';
import { newId } from '../ids.mjs';
import { signInOf } from '../sign-ins.mjs';
import { nowIso } from '../time.mjs';
import { renderMarkdown, PLAIN } from './sms.mjs';

/** @typedef {import('./base.mjs').ChannelAdapter} ChannelAdapter */

const MAX_TEXT = 600;

/**
 * `store` is the store of all users (adapters are built once per process) or of one user.
 * @param {{push:import('../push.mjs').PushAdapter, store:any}} deps @returns {ChannelAdapter}
 */
export function createPushChannel({ push, store }) {
  const forUser = (userId) => (typeof store.forUser === 'function' ? store.forUser(userId) : store);

  return Object.freeze({
    kind: 'push',
    // "answer with yes 1234" makes no sense in a notification: a tap opens the card in the app
    supportsButtons: true,
    maxTextLength: MAX_TEXT,
    status: () => ({ ...push.status(), kind: 'push' }),
    setup: async () => ({ channel_patch: { status: 'active' }, instructions_bg: 'Разреши известията на всяко устройство, на което искаш да ги получаваш.' }),
    verify: async () => ({ ok: false }),
    parseWebhook: async () => ({ ok: false, messages: [], actions: [], reject_reason: 'not_a_webhook' }),

    async send(channel, _secret, msg) {
      const mine = forUser(channel.user_id);
      if (push.status().status !== 'работи') throw new KapkaError('needs_key', 'push has no keys', { userMessage: 'Известията в браузъра не са настроени.' });
      const items = [];
      for (const sub of (await mine.list('push_subscriptions', { limit: 1000 })).items) {
        const signIn = await signInOf(mine, sub);
        if (signIn === 'live') items.push(sub);
        else if (signIn === 'ended') await mine.remove('push_subscriptions', sub.id);
      }
      if (!items.length) throw new KapkaError('invalid_state', 'no browser has allowed notifications', { userMessage: 'Няма устройство с разрешени известия.' });
      const text = renderMarkdown(msg.text, PLAIN).trim();
      const ref = msg.buttons?.find((b) => b.ref)?.ref;
      const id = newId('psh');
      const payload = {
        title: msg.subject?.slice(0, 120).toWellFormed() || 'Тед', body: text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT - 1).toWellFormed()}…` : text,
        url: ref ? `./#/approvals/${encodeURIComponent(ref)}` : './#/chat', tag: id,
      };
      const results = await Promise.all(items.map(async (sub) => {
        const answer = await push.send(sub, payload).catch(() => ({ ok: false, gone: false }));
        if (answer.gone) await mine.remove('push_subscriptions', sub.id);
        else if (answer.ok) await mine.updateIf('push_subscriptions', sub.id, { last_ok_at: nowIso(), failed_count: 0 }, {});
        return answer.ok;
      }));
      if (!results.includes(true)) throw new KapkaError('upstream', 'no push service took the message', { userMessage: 'Нито едно устройство не прие известието.', details: { retryable: true } });
      return { external_id: id, status: 'sent' };
    },

    teardown: async () => {},
  });
}
