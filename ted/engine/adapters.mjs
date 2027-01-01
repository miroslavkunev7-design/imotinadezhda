// Everything that talks to the outside, chosen by the keys that are set. Built once per process, for all users.
// A missing key never stops the start: the simulated twin takes the place and says so, or the adapter itself answers 'нужен е ключ'.
import { createEmailChannel } from './channels/email.mjs';
import { createPhoneChannel } from './channels/phone.mjs';
import { createPushChannel } from './channels/push-channel.mjs';
import { createSimChannel } from './channels/sim.mjs';
import { createSlackChannel } from './channels/slack.mjs';
import { createSmsChannel } from './channels/sms.mjs';
import { createTeamsChannel } from './channels/teams.mjs';
import { createTelegramChannel } from './channels/telegram.mjs';
import { createViberChannel } from './channels/viber.mjs';
import { createWebChannel } from './channels/web.mjs';
import { createSimCloud } from './computers/cloud-sim.mjs';
import { createVercelCloud } from './computers/cloud-vercel.mjs';
import { createLocalComputer } from './computers/local.mjs';
import { PROVIDERS } from './connectors/base.mjs';
import { createGoogleConnectors } from './connectors/google.mjs';
import { createHomeConnector } from './connectors/home.mjs';
import { createMcpConnector } from './connectors/mcp-client.mjs';
import { createMicrosoftConnectors } from './connectors/microsoft.mjs';
import { createOnePasswordConnector } from './connectors/onepassword.mjs';
import { createSimConnector } from './connectors/sim.mjs';
import { createClaudeModel } from './model/claude-model.mjs';
import { createDemoModel } from './model/demo-model.mjs';
import { createOnePassword } from './passwords/onepassword.mjs';
import { createSimPasswords } from './passwords/sim.mjs';
import { createPush } from './push.mjs';
import { createCipher } from './secrets.mjs';
import { createHttpStt } from './stt/http-stt.mjs';
import { createSimStt } from './stt/sim.mjs';
import { createSafeFetch, createSimWeb, createWebAdapter } from './web.mjs';

/** @typedef {import('./types.mjs').ChannelKind} ChannelKind */
/** @typedef {import('./types.mjs').AdapterStatus} AdapterStatus */
/** @typedef {import('./channels/base.mjs').ChannelAdapter} ChannelAdapter */
/** @typedef {import('./connectors/base.mjs').Connector} Connector */
/** @typedef {import('./computers/base.mjs').ComputerAdapter} ComputerAdapter */
/** @typedef {{encrypt(plain:string, aad?:string):Promise<string>, decrypt(enc:string, aad?:string):Promise<string>}} Cipher */
/** @typedef {{model:import('./model/model.mjs').ModelClient, channels:Record<ChannelKind, ChannelAdapter>, connectors:Record<string, Connector>, cloud:ComputerAdapter, local:ComputerAdapter,
 *   stt:import('./stt/base.mjs').SttAdapter, push:import('./push.mjs').PushAdapter, passwords:import('./passwords/base.mjs').PasswordAdapter, web:import('./web.mjs').WebAdapter, statuses:() => AdapterStatus[]}} Adapters */

/** Reads the environment: blanks around a value do not count, and a line without a value is the same as no line. @param {Record<string, string|undefined>} env */
export const reader = (env) => (name) => env?.[name]?.trim() || undefined;

/**
 * Without a good key nothing secret can be stored, but Kapka still starts: only what needs the key is refused, with the name of the setting.
 * @param {Record<string, string|undefined>} env @returns {Cipher}
 */
export function cipherFrom(env) {
  try {
    return createCipher(reader(env)('KAPKA_SECRET_KEY'));
  } catch (error) {
    const refuse = async () => { throw error; };
    return { encrypt: refuse, decrypt: refuse };
  }
}

/**
 * The folder with the data and the keys, which no tool may open. Only a full path can be recognised in a command or on another computer:
 * the host gives KAPKA_DATA_DIR as one.
 * @param {Record<string, string|undefined>} env @returns {string[]}
 */
export function secretDirsFrom(env) {
  const dir = reader(env)('KAPKA_DATA_DIR');
  return dir && /^(?:[a-z]:[\\/]|[\\/])/i.test(dir) ? [dir] : [];
}

/**
 * @param {{env:Record<string, string|undefined>, store:import('./store/store.mjs').Store, cipher:Cipher, fetch?:typeof fetch, resolve:(host:string) => Promise<string[]>, overrides?:Partial<Adapters>}} opts
 *   In Node `fetch` must be the built-in one: then a page is read from the very address that was checked. `overrides` are for tests
 * @returns {Adapters}
 */
export function buildAdapters({ env, store, cipher, fetch: doFetch = globalThis.fetch, resolve, overrides = {} }) {
  const read = reader(env);
  /** The names that are not set. */
  const missing = (...names) => names.filter((name) => !read(name));
  const has = (...names) => !missing(...names).length;
  const safeFetch = createSafeFetch({ fetch: doFetch, resolve });
  /** Buttons in other apps, and the sender's address for push services, take only a real https address. */
  const appUrl = /^https:\/\//i.test(read('KAPKA_PUBLIC_URL') ?? '') ? read('KAPKA_PUBLIC_URL') : undefined;

  /** Neighbours in the home network that the person who runs this server allows for the smart home and for 1Password, and for nothing else. */
  const lanHosts = (read('KAPKA_LAN_HOSTS') ?? '').split(/[\s,]+/).filter((host) => /^[\w.[\]:-]{1,200}$/.test(host)).map((host) => host.toLowerCase());
  const near = { safeFetch: createSafeFetch({ fetch: doFetch, resolve, allowHosts: lanHosts }), lanHosts };

  const web = overrides.web ?? (read('KAPKA_OFFLINE') === '1' ? createSimWeb() : createWebAdapter({ safeFetch }));
  const push = overrides.push ?? createPush({ publicKey: read('VAPID_PUBLIC_KEY'), privateKey: read('VAPID_PRIVATE_KEY'), subject: read('VAPID_SUBJECT') ?? appUrl, fetch: doFetch });

  /** kind → the keys it cannot do without, and the real one. */
  const real = {
    email: [['AGENTMAIL_API_KEY', 'AGENTMAIL_WEBHOOK_SECRET'], () => createEmailChannel({ apiKey: read('AGENTMAIL_API_KEY'), webhookSecret: read('AGENTMAIL_WEBHOOK_SECRET'), domain: read('KAPKA_MAIL_DOMAIN'), fetch: doFetch })],
    telegram: [['TELEGRAM_BOT_TOKEN'], () => createTelegramChannel({ botToken: read('TELEGRAM_BOT_TOKEN'), appUrl, fetch: doFetch })],
    viber: [['VIBER_BOT_TOKEN'], () => createViberChannel({ botToken: read('VIBER_BOT_TOKEN'), appUrl, fetch: doFetch })],
    sms: [['SMS_ACCOUNT_SID', 'SMS_AUTH_TOKEN', 'SMS_FROM'], () => createSmsChannel({ accountSid: read('SMS_ACCOUNT_SID'), authToken: read('SMS_AUTH_TOKEN'), from: read('SMS_FROM'), fetch: doFetch })],
    slack: [['SLACK_CLIENT_ID', 'SLACK_CLIENT_SECRET', 'SLACK_SIGNING_SECRET'], () => createSlackChannel({
      clientId: read('SLACK_CLIENT_ID'), clientSecret: read('SLACK_CLIENT_SECRET'), signingSecret: read('SLACK_SIGNING_SECRET'), appUrl, fetch: doFetch,
    })],
    teams: [['TEAMS_APP_ID', 'TEAMS_APP_PASSWORD'], () => createTeamsChannel({ appId: read('TEAMS_APP_ID'), appPassword: read('TEAMS_APP_PASSWORD'), tenantId: read('TEAMS_TENANT_ID'), appUrl, fetch: doFetch })],
    phone: [['PHONE_API_KEY', 'PHONE_FROM'], () => createPhoneChannel({ apiKey: read('PHONE_API_KEY'), from: read('PHONE_FROM'), publicKey: read('PHONE_PUBLIC_KEY'), fetch: doFetch })],
  };
  /** What a half-filled setting still lacks: the row then says why it is only a simulation. @type {Map<string, string[]>} */
  const half = new Map();
  const noteHalf = (kind, keys) => {
    const lacks = missing(...keys);
    if (lacks.length && lacks.length < keys.length) half.set(kind, lacks);
  };
  const channels = { web: createWebChannel({ store }), push: createPushChannel({ push, store }) };
  for (const [kind, [keys, make]] of Object.entries(real)) {
    noteHalf(kind, keys);
    channels[kind] = has(...keys) ? make() : createSimChannel(/** @type {ChannelKind} */ (kind), { store });
  }

  const VERCEL = ['VERCEL_TOKEN', 'VERCEL_TEAM_ID', 'VERCEL_PROJECT_ID'];
  const STT = ['STT_URL', 'STT_API_KEY'];
  const PASSWORDS = ['OP_CONNECT_HOST', 'OP_CONNECT_TOKEN'];
  noteHalf('cloud', VERCEL);
  noteHalf('stt', STT);
  noteHalf('passwords', PASSWORDS);

  const built = {
    model: overrides.model ?? (has('ANTHROPIC_API_KEY') ? createClaudeModel({ apiKey: read('ANTHROPIC_API_KEY'), model: read('KAPKA_MODEL'), checkModel: read('KAPKA_MODEL_CHECKS') }) : createDemoModel({ realtime: true })),
    channels: { ...channels, ...overrides.channels },
    connectors: {
      ...createGoogleConnectors({ clientId: read('GOOGLE_CLIENT_ID'), clientSecret: read('GOOGLE_CLIENT_SECRET'), fetch: doFetch }),
      ...createMicrosoftConnectors({ clientId: read('MICROSOFT_CLIENT_ID'), clientSecret: read('MICROSOFT_CLIENT_SECRET'), tenant: read('MICROSOFT_TENANT'), fetch: doFetch }),
      home_assistant: createHomeConnector(near),
      onepassword: createOnePasswordConnector(near),
      mcp: createMcpConnector({ safeFetch }),
      ...Object.fromEntries(['sim_mail', 'sim_calendar', 'sim_drive', 'sim_contacts', 'sim_home'].map((provider) => [provider, createSimConnector(provider, { store })])),
      ...overrides.connectors,
    },
    cloud: overrides.cloud ?? (has(...VERCEL)
      ? createVercelCloud({ token: read('VERCEL_TOKEN'), teamId: read('VERCEL_TEAM_ID'), projectId: read('VERCEL_PROJECT_ID'), fetch: doFetch, cipher })
      : createSimCloud({ store, web })),
    local: overrides.local ?? createLocalComputer({ store, secretDirs: secretDirsFrom(env) }),
    stt: overrides.stt ?? (has(...STT) ? createHttpStt({ url: read('STT_URL'), apiKey: read('STT_API_KEY'), model: read('STT_MODEL'), fetch: doFetch }) : createSimStt()),
    translate: overrides.translate ?? null,
    crm: overrides.crm ?? null,
    claim: overrides.claim ?? null,
    push,
    passwords: overrides.passwords ?? (has(...PASSWORDS) ? createOnePassword({ host: read('OP_CONNECT_HOST'), token: read('OP_CONNECT_TOKEN'), fetch: doFetch }) : createSimPasswords()),
    web,
  };

  /** One row for each adapter, for the owner's screen. Names of settings only, never their values. @returns {AdapterStatus[]} */
  function statuses() {
    const { push: _asPush, ...others } = built.channels; // the push adapter has its own row
    const list = [built.model, ...Object.values(others), built.push, // an app with the owner's own address and key has no setting of the server; whether it works is said by its connection
      ...Object.entries(built.connectors).filter(([provider]) => PROVIDERS[provider]?.kind !== 'key').map(([, connector]) => connector), built.cloud, built.local, built.stt, built.passwords, built.web];
    const rows = list.map((adapter) => {
      const row = adapter.status();
      const lacks = row.status === 'симулация' ? half.get(row.kind) : null;
      return lacks ? { ...row, detail: `${row.detail ?? ''} Зададена е само част от ключовете. Липсва: ${lacks.join(', ')}.`.trim() } : row;
    });
    if (!canEncrypt(env)) {
      rows.push({
        name: 'Шифроване', kind: 'secrets', status: 'нужен е ключ', env: ['KAPKA_SECRET_KEY'],
        detail: 'Без правилен ключ Тед не може да пази одобрения и връзки с приложения.',
      });
    }
    return rows;
  }

  return Object.freeze({ ...built, channels: Object.freeze(built.channels), connectors: Object.freeze(built.connectors), statuses });
}

function canEncrypt(env) {
  try {
    createCipher(reader(env)('KAPKA_SECRET_KEY'));
    return true;
  } catch {
    return false;
  }
}
