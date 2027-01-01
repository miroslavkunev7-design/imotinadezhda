// The app itself as a channel: a message to the owner becomes a row in a conversation.
import { KapkaError } from '../errors.mjs';
import { EVENTS } from '../events.mjs';

/** @typedef {import('./base.mjs').ChannelAdapter} ChannelAdapter */

/**
 * `store` is the store of all users (adapters are built once per process) or of one user.
 * @param {{store:any, emit?:Function}} deps @returns {ChannelAdapter}
 */
export function createWebChannel({ store, emit }) {
  const forUser = (userId) => (typeof store.forUser === 'function' ? store.forUser(userId) : store);

  async function target(mine, id) {
    const wanted = id ? await mine.get('conversations', id) : null;
    if (wanted) return wanted;
    const agent = await mine.findOne('agents', {});
    const main = (agent?.main_conversation_id && await mine.get('conversations', agent.main_conversation_id))
      || await mine.findOne('conversations', { where: { kind: 'main' } });
    if (!main) throw new KapkaError('invalid_state', 'there is no main conversation yet', { userMessage: 'Тед още не е настроен.' });
    return main;
  }

  return Object.freeze({
    kind: 'web',
    supportsButtons: true,
    maxTextLength: 100000,
    status: () => ({ status: 'работи', name: 'Приложението', kind: 'web' }),
    setup: async () => ({ channel_patch: { status: 'active' }, instructions_bg: 'Приложението е готово. Пиши направо тук.' }),
    verify: async () => ({ ok: false }),
    parseWebhook: async () => ({ ok: false, messages: [], actions: [], reject_reason: 'not_a_webhook' }),

    /** thread_key = the conversation; without it, or when it is gone, the main one. */
    async send(channel, _secret, msg) {
      const mine = forUser(channel.user_id);
      const tell = typeof store.forUser === 'function' ? mine.emit : emit ?? mine.emit;
      const conversation = await target(mine, msg.thread_key);
      const files = (msg.files ?? []).map((f, i) => ({ type: 'kapka_file', file_id: msg.file_ids[i], name: f.name, mime: f.mime }));
      const message = await mine.insert('messages', {
        conversation_id: conversation.id, seq: await mine.nextSeq(conversation.id), role: 'assistant', origin: 'agent', via: 'web', text: msg.text, file_ids: msg.file_ids ?? [],
        // a row in the middle of a running step would stand between a tool call and its result
        display_only: Boolean(msg.display_only || conversation.active_run_id), content: [{ type: 'text', text: msg.text }, ...files],
      });
      const updated = await mine.update('conversations', conversation.id, { last_message_at: message.created_at });
      await tell(EVENTS.MESSAGE_DONE, { conversation_id: conversation.id, message });
      await tell(EVENTS.CONVERSATION_UPDATED, { conversation: updated });
      return { external_id: message.id, status: 'sent', thread_key: conversation.id };
    },

    teardown: async () => {},
  });
}
