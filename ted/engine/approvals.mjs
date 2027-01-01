// The owner's decisions: one row per action that waits. An approval is good for one run of exactly the action the owner saw.
import { mayApproveFrom } from './approval-text.mjs';
import { writesStarter } from './computers/changes.mjs';
import { KapkaError } from './errors.mjs';
import { EVENTS } from './events.mjs';
import { newId } from './ids.mjs';
import { checkRequest, readAsked, readReview } from './model/model.mjs';
import { alwaysNeedsOwner, callClass, webUrl } from './rules/classify.mjs';
import { listAll, ownerMessages, recipientsAre, within } from './rules/engine.mjs';
import { hashCanonical, redact, redactText } from './secrets.mjs';
import { nowIso } from './time.mjs';

/** @typedef {import('./types.mjs').Approval} Approval */
/** @typedef {import('./types.mjs').Run} Run */
/** @typedef {import('./types.mjs').ChannelKind} ChannelKind */
/** @typedef {import('./tools/registry.mjs').ToolSpec} ToolSpec */
/** @typedef {import('./tools/registry.mjs').Resolved} Resolved */
/** @typedef {import('./rules/engine.mjs').RuleInput} RuleInput */
/** @typedef {import('./store/store.mjs').UserStore} UserStore */
/** @typedef {import('./model/model.mjs').ModelClient} ModelClient */
/** @template T @typedef {import('./types.mjs').ResultPage<T>} ResultPage */

const CHECK_TIMEOUT_MS = 15000;
/** Where a payment or a removal may be approved: a button bound to the id, or the app. Text answers never reach decide() for them (parseOwnerReply). */
const BUTTONS = new Set(['web', 'push', 'telegram', 'viber', 'slack', 'teams']);
/** What "винаги" and "за тази задача" may not cover: the target says too little about what will be done. */
const ONCE_ONLY = new Set(['local_input', 'cloud_input']);
/** Tools whose class depends on the call: a "yes" for a harmless click is not a "yes" for a button that sends. */
const CLASS_VARIES = new Set(['browser_click', 'browser_type', 'calendar_create', 'app_call', 'drive_write', 'drive_edit', 'crm_do', 'crm_save']);

const CHANGED = 'Условията се промениха, поискай ново одобрение.';

/** Never leaves the server. @param {object} row @returns {Approval} */
function shown(row) {
  const { input_enc: _secret, ...rest } = row;
  return /** @type {Approval} */ (rest);
}

/** The short code of a card, for answers by text: the last 5 characters of its id. @param {{id:string}} approval */
export const shortCode = (approval) => approval.id.slice(-5);

/** SHA-256 of {input, bind}: what the approval is tied to. @param {object} input @param {Resolved} resolved */
export const approvalHash = (input, resolved) => hashCanonical({ input, bind: resolved.bind });

/** @typedef {Object} Approvals
 * @property {(input:{run:Run, tool:ToolSpec, tool_use_id:string, input:object, resolved:Resolved, reason:string, kind:'approve'|'handoff'|'question', announce?:boolean}) => Promise<Approval>} create   a second call for the same waiting call returns the same row
 * @property {(id:string) => Promise<void>} announce   emits APPROVAL_CREATED and the ONE notification kind 'decision'
 * @property {(id:string, decision:{status:'approved'|'denied'|'handed_off'|'answered', scope?:'once'|'task'|'always', answer?:{option_index?:number, text?:string}, via:ChannelKind|'system', note?:string}) => Promise<Approval>} decide
 * @property {(id:string) => Promise<Approval>} cancel   also takes back a "yes" that has not been used
 * @property {(query?:{status?:Approval['status'], limit?:number, cursor?:string}) => Promise<ResultPage<Approval>>} list   newest first
 * @property {(nowIso:string) => Promise<number>} expireDue
 * @property {(approval:Approval, run:Run) => Promise<{outcome:'approve'|'ask_owner'|'block', reason:string}>} review   stores the answer in the row; then: approve → decide(id, {status:'approved', via:'system'}), else announce(id)
 * @property {(text:string, pending:Approval[]) => {approval_id:string, status:'approved'|'denied'|'answered', answer?:Approval['answer']}|null} parseOwnerReply
 * @property {(use:{approval_id:string, run:Run, tool:ToolSpec, tool_use_id:string, input:object, resolved:Resolved}) => Promise<{ok:true, approval:Approval}|{ok:false, text:string}>} consume
 *   Right before the action, with a FRESH resolve(): checks everything, then marks the approval as used. An approval whose action has changed is used up too, so it cannot fit again later.
 * @property {() => Promise<number>} applyDecided   after a pause: carries out the approvals that were given meanwhile
 */

/**
 * @param {{store:UserStore, services:any, model:ModelClient, cipher:{encrypt(plain:string, aad?:string):Promise<string>, decrypt(enc:string, aad?:string):Promise<string>}, emit:Function}} deps
 * @returns {Approvals}
 */
export function createApprovals({ store, services, model, cipher, emit }) {
  const connectionOf = (tool, input) => (tool.name === 'app_call' && typeof input?.connection_id === 'string' ? store.get('connections', input.connection_id) : null);
  const classOf = async (tool, input, resolved) => callClass(tool, input, resolved, await connectionOf(tool, input));

  /** The log must not stop a decision of the owner. */
  const log = (entry) => services.activity.append(entry).catch(() => null);
  const logApproval = (row, summary, extra) => log({
    type: 'approval', actor: 'owner', tool: row.tool, action_class: row.action_class, app: row.app, targets: row.targets, summary, approval_id: row.id,
    run_id: row.run_id, task_id: row.task_id, conversation_id: row.conversation_id, ...extra,
  });

  async function find(id) {
    const row = await store.get('approvals', id);
    if (!row) throw new KapkaError('not_found', 'no such approval');
    return row;
  }

  function scopesFor({ run, tool, resolved, kind, actionClass, targetsHidden }) {
    const scopes = ['once'];
    const vague = ONCE_ONLY.has(tool.name)
      // one site, but every button on it that sends something
      || (/^browser_(?:click|type)$/.test(tool.name) && actionClass !== 'write' && actionClass !== 'read')
      // the owner's own browser
      || resolved.bind?.own === true
      // действието само казва, че всяко „да“ е за точно това
      || resolved.bind?.once === true
      // a shared page: the yes is for this text
      || tool.name === 'page_update' || tool.name === 'page_share'
      // the whole text of a document that others see, or may see
      || (tool.name !== 'drive_edit' && resolved.bind?.shared !== undefined && resolved.bind.shared !== false)
      // a file that programs start by themselves is asked about every time
      || writesStarter(tool.name, resolved)
      // an app call that sends and does not show to whom
      || (tool.name === 'app_call' && actionClass === 'send' && resolved.targets.some((t) => t === resolved.app_tool));
    if (kind !== 'approve' || !resolved.targets.length || targetsHidden || vague || actionClass === 'spend' || actionClass === 'delete') return scopes;
    if (run.task_id || run.schedule_id) scopes.push('task');
    if (tool.always_scope !== 'none') scopes.push('always');
    return scopes;
  }

  async function announce(id) {
    const row = await find(id);
    if (row.status !== 'pending') return;
    await emit(EVENTS.APPROVAL_CREATED, { approval: shown(row) });
    const title = { approve: 'Тед чака решение', handoff: 'Тед чака ти да направиш нещо', question: 'Тед има въпрос' }[row.kind];
    try {
      await services.notifications.create({
        kind: 'decision', importance: 'high', title, body: row.summary, link: { panel: 'approvals', id }, ref: { type: 'approval', id }, dedupe_key: `approval:${id}`,
      });
    } catch (e) {
      // the card is in the app already; the action still waits
      await log({ type: 'error', actor: 'system', summary: 'Известието за чакащо решение не беше изпратено', ok: false, error_code: KapkaError.from(e).code, approval_id: id, run_id: row.run_id });
    }
  }

  /** Tells the work that waited. The text is what the model gets as the result of its call. */
  async function pass(row, note) {
    // "the computer is off": the server carries out the choice itself
    if (await services.places?.answered(row)) return undefined;
    const said = note ? `: ${redactText(note)}` : '';
    const results = {
      denied: ['denied', false, `Отказано от собственика${said}`],
      handed_off: ['handed_off', true, 'Собственикът го направи сам'],
      expired: ['expired', false, 'Няма отговор, не е изпълнено'],
      answered: ['done', true, `Собственикът отговори: ${row.answer?.text ?? ''}`],
    };
    if (row.status === 'approved') {
      if (row.detached) await store.enqueue({ kind: 'approval_execute', ref_id: row.id, dedupe_key: `approval_execute:${row.id}` });
      else await services.loop.resolvePending(row.run_id, row.tool_use_id, { status: 'approved' });
      return;
    }
    const [status, ok, text] = results[row.status];
    if (!row.detached) return services.loop.resolvePending(row.run_id, row.tool_use_id, { status, result: { ok, text } });
    return services.loop.continueWithNote({
      conversation_id: row.conversation_id, note: `${row.summary} (${row.id}). ${text}`, trigger: { type: 'approval', ref: row.id }, ...(row.task_id && { task_id: row.task_id }),
    });
  }

  /** The row that "за тази задача" or "винаги" leaves behind. @returns {Promise<string|null>} rule id */
  async function remember(row, scope) {
    const match = { tools: [row.tool], targets: row.targets, target_match: 'exact' };
    if (CLASS_VARIES.has(row.tool)) match.classes = [row.action_class];
    if (row.tool === 'app_call') match.app_tools = [`${row.input.connection_id}/${row.input.tool}`];
    const whom = row.targets.join(', ').slice(0, 200).toWellFormed();
    if (scope === 'always') {
      if (row.tool.startsWith('browser_')) {
        for (const origin of new Set(row.targets.map((t) => webUrl(t)?.origin).filter(Boolean))) await services.rules.setSite(origin, 'allow', 'approval');
      }
      return (await services.rules.create({ title: `Винаги разрешено: ${row.tool} → ${whom}`, effect: 'allow', match, source: 'approval' })).id;
    }
    if (row.task_id) match.task_ids = [(await store.get('tasks', row.task_id))?.root_id ?? row.task_id];
    else {
      const run = await store.get('runs', row.run_id);
      if (!run?.schedule_id) throw new KapkaError('invalid_state', 'the task of this approval is gone');
      match.schedule_ids = [run.schedule_id];
    }
    return (await services.rules.create({ title: `Разрешено за една задача: ${row.tool} → ${whom}`, effect: 'allow', match, source: 'approval' })).id;
  }

  /** Whether this decision may be taken at all. Throws. */
  function checkDecision(row, decision) {
    const { status, via } = decision;
    const no = (message, userMessage) => { throw new KapkaError('bad_request', message, { userMessage }); };
    const possible = { question: ['answered'], handoff: ['handed_off', 'denied'], approve: ['approved', 'denied', 'handed_off'] }[row.kind];
    if (!possible.includes(status)) no(`an approval of kind ${row.kind} cannot be ${status}`, 'Този отговор не е възможен тук.');
    const scope = decision.scope ?? 'once';
    if (status === 'approved' && !row.scopes.includes(scope)) no(`scope ${scope} is not offered`, 'Това може да се разреши само веднъж.');
    const risky = row.action_class === 'spend' || row.action_class === 'delete';
    if (via === 'system') {
      // the automatic reviewer: only its own stored "approve", once, never money or removal
      if (status !== 'approved' || scope !== 'once' || row.reviewer?.outcome !== 'approve' || !['write', 'send'].includes(row.action_class)) {
        throw new KapkaError('forbidden', 'only the owner can take this decision');
      }
    } else if (status === 'approved') {
      const inApp = { userMessage: 'Това се одобрява само в приложението.' };
      if (risky && !BUTTONS.has(via)) throw new KapkaError('forbidden', `${row.action_class} cannot be approved by ${via}`, inApp);
      // the owner can agree only to what was in the message
      if (!mayApproveFrom(row, via)) throw new KapkaError('forbidden', `the message in ${via} did not show everything`, inApp);
      // the sender of an SMS can be faked
      if (via === 'sms' && !['internal', 'read'].includes(row.action_class)) throw new KapkaError('forbidden', 'cannot be approved by sms', inApp);
    }
    return scope;
  }

  function checkAnswer(row, answer) {
    const options = Array.isArray(row.preview?.options) ? row.preview.options : [];
    const index = answer?.option_index;
    if (index !== undefined && !(Number.isInteger(index) && index >= 0 && index < options.length)) {
      throw new KapkaError('bad_request', 'no such option', { userMessage: 'Няма такъв отговор.' });
    }
    const text = redactText(answer?.text?.trim() || (index !== undefined ? String(options[index]) : ''));
    if (!text) throw new KapkaError('bad_request', 'an empty answer', { userMessage: 'Отговорът е празен.' });
    return { ...(index !== undefined && { option_index: index }), text };
  }

  /** Whether the automatic reviewer may look at this at all. Everything is read again from the store. */
  async function reviewable(row, run) {
    const [agent, storedRun] = await Promise.all([store.findOne('agents', {}), store.get('runs', row.run_id)]);
    const task = row.task_id ? await store.get('tasks', row.task_id) : null;
    const tool = services.tools.get(row.tool);
    if (agent?.approval_mode !== 'review_for_me' || tool?.reviewable !== true || row.kind !== 'approve' || row.status !== 'pending') return null;
    // a floor is never the reviewer's business; only rows and plain defaults are
    if (!/^(?:rule:|builtin:(?:tool_default|connection_permission)$)/.test(row.reason)) return null;
    if (!storedRun || run?.id !== row.run_id || run.taint?.untrusted || storedRun.taint?.untrusted || (row.task_id && (!task || task.taint?.untrusted))) return null;
    let input;
    try {
      input = JSON.parse(await cipher.decrypt(row.input_enc, row.id));
    } catch {
      return null;
    }
    // it must judge the exact input; when a part has to stay hidden from the model, the owner looks instead
    if (JSON.stringify(redact(input)) !== JSON.stringify(input)) return null;
    if (row.action_class === 'send') {
      if (!tool.recipients || !(await recipientsAre(store, { tool, input, resolved: /** @type {any} */ (row) }, ['owner']))) return null;
    } else if (row.action_class !== 'write') return null;
    return { agent, task, input };
  }

  return {
    async create({ run, tool, tool_use_id: toolUseId, input, resolved, reason, kind, announce: tell = true }) {
      const hash = await approvalHash(input, resolved);
      const waiting = await store.findOne('approvals', { where: { run_id: run.id, tool_use_id: toolUseId, status: 'pending' } });
      if (waiting) {
        if (waiting.input_hash !== hash || waiting.tool !== tool.name) throw new KapkaError('conflict', 'another action waits under the same call');
        if (tell) await announce(waiting.id);
        return shown(waiting);
      }
      const actionClass = await classOf(tool, input, resolved);
      const targets = resolved.targets.map((t) => redactText(t));
      const targetsHidden = targets.some((t, i) => t !== resolved.targets[i]);
      const preview = kind === 'question' ? { kind: 'question', question: input.question ?? resolved.summary, options: input.options ?? [], ...resolved.preview } : resolved.preview;
      const id = newId('apr');
      const row = await store.insert('approvals', {
        id, run_id: run.id, task_id: run.task_id ?? null, conversation_id: run.conversation_id, tool: tool.name, tool_use_id: toolUseId, action_class: actionClass,
        app: resolved.app ?? null, targets, input: redact(input), input_enc: await cipher.encrypt(JSON.stringify(input), id), input_hash: hash,
        scopes: scopesFor({ run, tool, resolved, kind, actionClass, targetsHidden }), summary: redactText(resolved.summary), preview: preview ? redact(preview) : null, reason, kind,
      });
      if (tell) await announce(id);
      return shown(row);
    },

    announce,

    async decide(id, decision) {
      for (let tries = 0; tries < 3; tries++) {
        const row = await find(id);
        if (row.status !== 'pending') throw new KapkaError('invalid_state', `the approval is already ${row.status}`, { userMessage: 'Това вече е решено.' });
        const now = nowIso();
        if (row.expires_at <= now) throw new KapkaError('invalid_state', 'the approval has expired', { userMessage: 'Срокът за този отговор е минал.' });
        const scope = checkDecision(row, decision);
        const approved = decision.status === 'approved';
        const patch = {
          status: decision.status, decided_at: now, decided_via: decision.via, decision_scope: approved ? scope : null,
          answer: decision.status === 'answered' ? checkAnswer(row, decision.answer) : null,
          // needed again only when the server carries out the stored action itself
          ...(!(approved && row.detached) && { input_enc: '' }),
        };
        // the conversation may move on (detached) between the read and the write
        let done = await store.updateIf('approvals', id, patch, { status: 'pending', detached: row.detached, input_hash: row.input_hash });
        if (!done) continue;

        if (approved && scope !== 'once') {
          try {
            done = await store.update('approvals', id, { created_rule_id: await remember(done, scope) });
          } catch (e) {
            await logApproval(done, 'Одобрено е само този път: правилото не можа да се запише', { type: 'error', actor: 'system', ok: false, error_code: KapkaError.from(e).code });
          }
        }
        const words = { approved: 'Одобрено', denied: 'Отказано', handed_off: 'Направено от собственика', answered: 'Отговорено' }[done.status];
        await logApproval(done, `${words}: ${done.summary}`, { actor: decision.via === 'system' ? 'system' : 'owner', rule_id: done.created_rule_id });
        await emit(EVENTS.APPROVAL_DECIDED, { approval_id: id, status: done.status, decision_scope: done.decision_scope, answer: done.answer });
        const paused = approved && (await store.findOne('agents', {}))?.state === 'paused';
        if (!paused) await pass(done, decision.note); // while paused a "yes" waits for applyDecided
        return shown(done);
      }
      throw new KapkaError('conflict', 'the approval keeps changing');
    },

    async cancel(id) {
      const row = await find(id);
      const patch = { status: 'cancelled', input_enc: '' };
      const done = (await store.updateIf('approvals', id, patch, { status: 'pending' })) ?? (await store.updateIf('approvals', id, patch, { status: 'approved', consumed_at: null }));
      if (!done) return shown((await store.get('approvals', id)) ?? row);
      await emit(EVENTS.APPROVAL_DECIDED, { approval_id: id, status: 'cancelled', decision_scope: done.decision_scope, answer: null });
      return shown(done);
    },

    async list(query = {}) {
      const page = await store.list('approvals', {
        ...(query.status && { where: { status: query.status } }), order: [['created_at', 'desc']], limit: query.limit ?? 50, ...(query.cursor && { cursor: query.cursor }),
      });
      return { ...page, items: page.items.map(shown) };
    },

    async expireDue(now) {
      let count = 0;
      for (const { id } of await listAll(store, 'approvals', { where: { status: 'pending', expires_at: { lte: now } } })) {
        const done = await store.updateIf('approvals', id, { status: 'expired', input_enc: '' }, { status: 'pending' });
        if (!done) continue;
        count++;
        await logApproval(done, `Без отговор навреме: ${done.summary}`, { actor: 'system', ok: false });
        await emit(EVENTS.APPROVAL_DECIDED, { approval_id: id, status: 'expired', decision_scope: null, answer: null });
        await pass(done);
      }
      // a "yes" that was never used keeps no input after its time
      for (const { id } of await listAll(store, 'approvals', { where: { status: 'approved', consumed_at: null, expires_at: { lte: now }, input_enc: { neq: '' } } })) {
        await store.updateIf('approvals', id, { input_enc: '' }, { status: 'approved', consumed_at: null });
      }
      return count;
    },

    async review(approval, run) {
      const askOwner = (reason) => ({ outcome: /** @type {const} */ ('ask_owner'), reason });
      const row = await find(approval.id);
      const allowed = await reviewable(row, run);
      if (!allowed) return askOwner('Това го решава само собственикът.');
      let answer;
      try {
        const data = {
          owner_messages: await ownerMessages(store, row.conversation_id, { proven: true }), tool: row.tool, targets: row.targets, summary: row.summary, action_class: row.action_class, input: allowed.input,
          ...(allowed.task && { task_brief: JSON.stringify(allowed.task.brief) }), instructions: allowed.agent.custom_instructions,
        };
        answer = readReview(await within(CHECK_TIMEOUT_MS, (signal) => model.stream(checkRequest('reviewer', services.prompts.reviewer, redact(data), { signal }), () => {})));
      } catch {
        answer = askOwner('Прегледът не отговори.');
      }
      answer.reason = redactText(answer.reason);
      const saved = await store.updateIf('approvals', row.id, { reviewer: answer }, { status: 'pending', input_hash: row.input_hash });
      return saved ? answer : askOwner('Междувременно това се промени.');
    },

    parseOwnerReply,

    async consume({ approval_id: id, run, tool, tool_use_id: toolUseId, input, resolved }) {
      const no = (text) => ({ ok: /** @type {const} */ (false), text });
      const row = await store.get('approvals', id);
      if (!row || row.kind !== 'approve' || row.run_id !== run.id || row.tool_use_id !== toolUseId || row.tool !== tool.name) return no(CHANGED);
      if (row.status !== 'approved') return no('Собственикът не е одобрил това.');
      if (row.consumed_at !== null) return no('Това одобрение вече е използвано. Поискай ново.');
      if (row.expires_at <= nowIso()) return no('Срокът на одобрението е минал. Поискай ново.');
      const actionClass = await classOf(tool, input, resolved);
      const same = row.input_hash === (await approvalHash(input, resolved)) && row.action_class === actionClass
        && JSON.stringify(row.targets) === JSON.stringify(resolved.targets.map((t) => redactText(t)));
      if (row.decided_via === 'system' && alwaysNeedsOwner(actionClass, tool, resolved)) return no('Това го одобрява само собственикът.');
      const used = await store.updateIf('approvals', id, { consumed_at: nowIso(), input_enc: '' }, { status: 'approved', consumed_at: null, input_hash: row.input_hash });
      if (!used) return no('Това одобрение вече е използвано. Поискай ново.');
      return same ? { ok: true, approval: shown(used) } : no(CHANGED);
    },

    async applyDecided() {
      const rows = await listAll(store, 'approvals', { where: { status: 'approved', consumed_at: null, expires_at: { gt: nowIso() } } });
      for (const row of rows) await pass(row);
      return rows.length;
    },
  };
}

// ---------- answers by text ----------

const YES = new Set(['да', 'давай', 'ок', 'ok', 'окей', 'одобрявам', 'разрешавам', 'yes']);
const NO = new Set(['не', 'откажи', 'отказвам', 'спри', 'no']);

const simple = (text) => String(text ?? '').normalize('NFKC').replace(/[\p{Cf}\ufe0f]/gu, '').toLowerCase().replace(/\s+/g, ' ').trim().replace(/[.!)…]+$/, '').trim();

/** @param {string} word @param {Approval} item */
function yesOrNo(word, item) {
  if (NO.has(word)) return { approval_id: item.id, status: /** @type {const} */ ('denied') };
  // money and removal need a button or the app; a handed-over step is confirmed there too
  if (!YES.has(word) || item.kind !== 'approve' || item.action_class === 'spend' || item.action_class === 'delete') return null;
  return { approval_id: item.id, status: /** @type {const} */ ('approved') };
}

/** @param {string} raw @param {Approval} item @param {boolean} anyText */
function answerTo(raw, item, anyText) {
  const options = Array.isArray(item.preview?.options) ? item.preview.options.map(String) : [];
  const said = simple(raw);
  let index = options.findIndex((o) => simple(o) === said);
  if (index < 0 && /^\d{1,2}$/.test(said) && Number(said) >= 1 && Number(said) <= options.length) index = Number(said) - 1;
  const found = (answer) => ({ approval_id: item.id, status: /** @type {const} */ ('answered'), answer });
  if (index >= 0) return found({ option_index: index, text: options[index] });
  return anyText && raw.trim() ? found({ text: raw.trim() }) : null;
}

/**
 * Reads a decision out of the owner's text. `pending` holds only what was delivered in this same thread, in the order of its numbers there.
 * One open item: a plain yes or no, or the answer to the question. More: "2 да", "да 2" or the short code. The whole text must be the answer: "да, но първо…" is not a decision.
 * @param {string} text @param {Approval[]} pending
 * @returns {{approval_id:string, status:'approved'|'denied'|'answered', answer?:Approval['answer']}|null}
 */
export function parseOwnerReply(text, pending) {
  const items = pending;
  const open = (item) => item.status === 'pending' && item.expires_at > nowIso();
  const raw = String(text ?? '');
  const said = simple(raw);
  if (!said || !items.length) return null;

  if (items.length === 1) {
    const [item] = items;
    if (!open(item)) return null;
    if (item.kind === 'question') return answerTo(raw, item, true);
    const direct = yesOrNo(said, item);
    if (direct) return direct;
  }

  const pointed = (key) => {
    const found = /^\d{1,2}$/.test(key) ? [items[Number(key) - 1]] : items.filter((i) => shortCode(i) === key);
    return found.length === 1 && found[0] && open(found[0]) ? found[0] : null;
  };
  const first = /^#?(\d{1,2}|[2-7a-z]{5})[.):,-]? (.+)$/.exec(said);
  if (first) {
    const item = pointed(first[1]);
    if (item) return item.kind === 'question' ? answerTo(raw.trim().replace(/^\S+\s+/, ''), item, true) : yesOrNo(first[2], item);
  }
  const last = /^(\p{L}+) #?(\d{1,2}|[2-7a-z]{5})$/u.exec(said);
  if (last) {
    const item = pointed(last[2]);
    if (item && item.kind !== 'question') return yesOrNo(last[1], item);
  }
  // the exact text of an option, when only one question has it and it cannot be a yes or no to something else
  if (!YES.has(said) && !NO.has(said)) {
    const answers = items.filter((i) => i.kind === 'question' && open(i)).filter((i) => (i.preview?.options ?? []).some((o) => simple(o) === said));
    if (answers.length === 1) return answerTo(raw, answers[0], false);
  }
  return null;
}

// ---------- "was it asked for" ----------

/**
 * The `asked` of createRulesEngine: one small model call that sees only the owner's own words, the tool, its targets and the summary. Errors and unclear answers are 'unsure'.
 * @param {{store:UserStore, model:ModelClient, services:any}} deps @returns {(input:RuleInput) => Promise<'yes'|'no'|'unsure'>}
 */
export function createAsked({ store, model, services }) {
  return async ({ tool, resolved, run }) => {
    // an SMS cannot approve what goes out or changes something, so it does not count as asking for it either
    const said = await ownerMessages(store, run.conversation_id, { proven: !['internal', 'read'].includes(resolved.action_class ?? tool.action_class) });
    if (!said.length) return 'unsure';
    const data = redact({ owner_messages: said, tool: tool.name, targets: resolved.targets, summary: resolved.summary });
    try {
      return readAsked(await within(CHECK_TIMEOUT_MS, (signal) => model.stream(checkRequest('asked', services.prompts.asked, data, { signal }), () => {})));
    } catch {
      return 'unsure';
    }
  };
}
