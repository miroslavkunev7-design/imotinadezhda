// Puts all parts together, the same for every host. One object `services` is given to every constructor and filled afterwards:
// a constructor must not read from it, only the methods do. So the parts can need each other without importing each other.
import { createActivity } from './activity.mjs';
import { prompts } from './agent/content.mjs';
import * as agentLoop from './agent/loop.mjs';
import { createAgentControl } from './agent-control.mjs';
import { cipherFrom, reader, secretDirsFrom } from './adapters.mjs';
import { createApprovals, createAsked } from './approvals.mjs';
import { ensureOwner } from './auth.mjs';
import { createChannelRouter } from './channels/router.mjs';
import { createBrowserService } from './computers/browser.mjs';
import { createComputers } from './computers/computers.mjs';
import { createLocalSkills } from './computers/local-skills.mjs';
import { createPlaces } from './computers/where.mjs';
import { createConnections } from './connectors/connections.mjs';
import { createOwnerPasswords } from './passwords/base.mjs';
import { KapkaError } from './errors.mjs';
import { createFiles } from './files.mjs';
import { createFollowups } from './followups.mjs';
import { createLimits } from './limits.mjs';
import { createMeetings } from './meetings.mjs';
import { createMemory } from './memory.mjs';
import { createNotifications } from './notifications.mjs';
import { createPages } from './pages.mjs';
import { createProactive } from './proactive.mjs';
import { createRetention } from './retention.mjs';
import { createSafety } from './safety.mjs';
import { createRulesEngine } from './rules/engine.mjs';
import { createScheduler } from './scheduler.mjs';
import { createSignin } from './signin.mjs';
import { createSkills } from './skills.mjs';
import { createTasks } from './tasks.mjs';
import { nowIso } from './time.mjs';
import { registerBuiltinTools } from './tools/builtin.mjs';
import { createRegistry } from './tools/registry.mjs';

/** @typedef {import('./store/store.mjs').Store} Store */
/** @typedef {import('./store/store.mjs').UserStore} UserStore */
/** @typedef {import('./adapters.mjs').Adapters} Adapters */
/** @typedef {{store:UserStore, model:import('./model/model.mjs').ModelClient, tools:import('./tools/registry.mjs').ToolRegistry, prompts:Record<string,string>, rules:import('./rules/engine.mjs').RulesEngine,
 *   approvals:import('./approvals.mjs').Approvals, memory:import('./memory.mjs').MemoryService, tasks:import('./tasks.mjs').Tasks, scheduler:import('./scheduler.mjs').Scheduler, followups:import('./followups.mjs').Followups,
 *   proactive:import('./proactive.mjs').Proactive, channels:import('./channels/router.mjs').ChannelRouter, connections:import('./connectors/connections.mjs').Connections, computers:import('./computers/computers.mjs').Computers,
 *   browser:import('./computers/browser.mjs').BrowserService, signin:import('./signin.mjs').Signin, meetings:import('./meetings.mjs').Meetings, pages:import('./pages.mjs').Pages, notifications:import('./notifications.mjs').Notifications,
 *   activity:import('./activity.mjs').Activity, limits:import('./limits.mjs').Limits, files:import('./files.mjs').Files, retention:import('./retention.mjs').Retention, skills:import('./skills.mjs').Skills,
 *   agentControl:import('./agent-control.mjs').AgentControl, safety:import('./safety.mjs').Safety, adapters:Adapters, cipher:import('./adapters.mjs').Cipher,
 *   loop:Record<'step'|'startRun'|'drain'|'submitOwnerText'|'resolvePending'|'closePending'|'detachPending'|'executeDetached'|'continueWithNote'|'stopRun'|'finishRun'|'recoverRuns', Function>, emit:Function}} Services
 *   the loop functions are already bound to their LoopDeps */

const LOOP_FUNCTIONS = /** @type {const} */ ([
  'step', 'startRun', 'drain', 'submitOwnerText', 'resolvePending', 'closePending', 'detachPending', 'executeDetached', 'continueWithNote', 'stopRun', 'finishRun', 'recoverRuns',
]);
const WRITES = ['insert', 'update', 'updateIf', 'remove', 'removeWhere', 'batch', 'nextSeq', 'bumpUsage', 'enqueue', 'emit', 'putBlob', 'deleteBlob'];
/** A step on the owner's machine may take ten minutes; an edge function is ended after 150 seconds. */
const LOCAL_BUDGET_MS = 600000;
const EDGE_BUDGET_MS = 130000;

/** The tools hold no user data, so one registry serves everybody in this process. */
let registry = null;
function allTools() {
  if (!registry) {
    const made = createRegistry();
    registerBuiltinTools(made);
    registry = made;
  }
  return registry;
}

/**
 * The store of one user. With `signal`, a worker that has lost its job writes nothing more. With `kick`, the host hears about work that is due now.
 * @param {UserStore} store @param {{signal?:AbortSignal, kick?:() => void}} opts @returns {UserStore}
 */
function guarded(store, { signal, kick }) {
  if (!signal && !kick) return store;
  const own = { ...store };
  if (signal) {
    for (const name of WRITES) {
      own[name] = async (...args) => {
        if (signal.aborted) throw new KapkaError('conflict', 'another worker has taken over this job');
        return store[name](...args);
      };
    }
  }
  if (kick) {
    const isDue = (job) => !job.run_at || job.run_at <= nowIso();
    const call = () => {
      try {
        kick();
      } catch {
        // the regular tick finds the job too
      }
    };
    const { enqueue, batch } = own;
    own.enqueue = async (job) => {
      const row = await enqueue(job);
      if (row && isDue(row)) call();
      return row;
    };
    own.batch = async (ops) => {
      const result = await batch(ops);
      if (result.ok && ops.some((op, i) => op.op === 'enqueue' && result.rows[i] && isDue(result.rows[i]))) call();
      return result;
    };
  }
  return Object.freeze(own);
}

/**
 * Only for a user who has been let in, or for the owner of a job: it makes the profile and the settings when they are not there yet.
 * @param {{store:Store, userId:string, env:Record<string,string|undefined>, adapters:Adapters, kick?:() => void, stepBudgetMs?:number, signal?:AbortSignal}} opts
 *   `signal`: from the job runner; once it fires, these services write nothing more
 * @returns {Promise<Services>}
 */
export async function createServices({ store: all, userId, env, adapters, kick, stepBudgetMs, signal }) {
  const read = reader(env);
  const store = guarded(all.forUser(userId), { signal, kick });
  await ensureOwner(store);

  const { model } = adapters;
  const cipher = cipherFrom(env);
  const publicUrl = read('KAPKA_PUBLIC_URL') ?? '';
  const publicApiUrl = read('KAPKA_PUBLIC_API_URL') ?? publicUrl;
  const secretDirs = secretDirsFrom(env);
  const wanted = Number(read('KAPKA_STEP_BUDGET_MS'));
  const budget = stepBudgetMs ?? (wanted > 0 ? wanted : read('SUPABASE_URL') ? EDGE_BUDGET_MS : LOCAL_BUDGET_MS);
  const emit = (type, data, transient) => store.emit(type, data, transient);
  const tools = allTools();

  /** @type {any} */
  const services = { store, model, tools, prompts, adapters, cipher, emit };
  const base = { store, services, emit };

  services.activity = createActivity({ store, emit });
  services.limits = createLimits(base);
  services.files = createFiles({ store });
  services.skills = createSkills({ store });
  services.rules = createRulesEngine({ store, activity: services.activity, asked: createAsked({ store, model, services }), secretDirs });
  services.approvals = createApprovals({ ...base, model, cipher });
  services.memory = createMemory({ ...base, model });
  services.tasks = createTasks(base);
  services.scheduler = createScheduler({ ...base, adapters });
  services.followups = createFollowups(base);
  services.proactive = createProactive(base);
  services.notifications = createNotifications({ ...base, push: adapters.push });
  services.channels = createChannelRouter({ ...base, adapters: adapters.channels, cipher, publicUrl, publicApiUrl });
  services.connections = createConnections({ ...base, connectors: adapters.connectors, cipher, publicApiUrl });
  services.computers = createComputers({ ...base, adapters });
  services.places = createPlaces(base);
  services.localSkills = createLocalSkills({ services });
  services.browser = createBrowserService({ services });
  services.signin = createSignin({ ...base, passwords: createOwnerPasswords({ connections: () => services.connections, fallback: adapters.passwords }), publicUrl });
  services.meetings = createMeetings({ ...base, stt: adapters.stt });
  services.pages = createPages({ ...base, publicUrl });
  services.retention = createRetention({ store, services });
  services.agentControl = createAgentControl(base);
  services.safety = createSafety({ store, services });

  const deps = { store, model, tools, services, cipher, stepBudgetMs: budget, emit };
  services.loop = Object.freeze(Object.fromEntries(LOOP_FUNCTIONS.map((name) => [name, (...args) => agentLoop[name](deps, ...args)])));
  return Object.freeze(services);
}
