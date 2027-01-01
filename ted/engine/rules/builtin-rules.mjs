// The floors: rules that are code, not rows. hardFloor refuses, askingFloor asks or hands over. No row can switch them off.
import { writesStarter } from '../computers/changes.mjs';
import { contentOf, isAboutHealth, specialAct } from './content.mjs';
import { alwaysNeedsOwner, cleanPath, knownAppTool, siteOf, webUrl } from './classify.mjs';

/** @typedef {import('../types.mjs').ActionClass} ActionClass */
/** @typedef {import('../types.mjs').Decision} Decision */
/** @typedef {import('../types.mjs').Connection} Connection */
/** @typedef {import('../types.mjs').Computer} Computer */
/** @typedef {import('./engine.mjs').RuleInput} RuleInput */

/** What the rules screen shows (GET /v1/rules → builtin), and the sentence of each reason. @type {ReadonlyArray<{id:string, title_bg:string, effect:'allow'|Decision}>} */
export const BUILTIN_RULES = Object.freeze([
  ['paused', 'deny', 'Тед е на пауза и не върши нищо навън'],
  ['read_only_run', 'deny', 'Проактивните проверки и живите срещи само четат'],
  ['connection_read_only', 'deny', 'Връзка само за четене не променя нищо'],
  ['connection_unknown', 'deny', 'Не намирам тази връзка, затова не правя нищо през нея'],
  ['cloud_capability_off', 'deny', 'Тази възможност на облачния компютър е изключена'],
  ['outside_allowed_roots', 'deny', 'Файлът е извън разрешените папки'],
  ['secret_paths', 'deny', 'Файлове с пароли и ключове никога не се отварят'],
  ['site_blocked', 'deny', 'Забранил си този сайт'],
  ['connection_denied', 'deny', 'Забранил си това действие за тази връзка'],
  ['owner_only_signin', 'handoff', 'В сайтове влизаш само ти'],
  ['money_transfer', 'handoff', 'Парите между сметки местиш само ти'],
  ['password_change', 'handoff', 'Паролите сменяш само ти'],
  ['spend_always_asks', 'ask', 'Всяко плащане и всяка покупка искат твоето одобрение'],
  ['delete_asks', 'ask', 'Всяко изтриване иска твоето одобрение'],
  ['install_asks', 'ask', 'Инсталиране на програма или добавка иска одобрение всеки път'],
  ['access_asks', 'ask', 'Даване на достъп и промяна на защита искат одобрение всеки път'],
  ['health_data', 'ask', 'Данни за здраве излизат без въпрос само до човек, когото си посочил точно за това действие'],
  ['starts_by_itself', 'ask', 'Файл, който програмите пускат сами, иска одобрение всеки път'],
  ['own_browser', 'ask', 'В твоя браузър, с твоите входове, всяко натискане и писане иска одобрение'],
  ['task_autonomy', 'ask', 'Задачата е само за чернови, останалото иска одобрение; задача само за план нищо не променя'],
  ['changed_app_tool', 'ask', 'Този инструмент на приложението е нов или променен и още не си го видял'],
  ['tainted_egress', 'ask', 'Прочетен е външен текст, затова нови адреси и данни към приложения искат одобрение'],
  ['shared_page', 'ask', 'Страницата е споделена с връзка: промяната се вижда веднага от всеки, който я има'],
  ['tainted_memory', 'ask', 'Външен текст не може сам да създава, променя или спира задачи, графици, указания и бележки'],
  ['new_domain', 'ask', 'Нов сайт иска одобрение'],
  ['new_recipient', 'ask', 'Нов получател иска одобрение'],
  ['screen_asks', 'ask', 'Снимка на твоя екран иска одобрение'],
  ['recently_denied', 'ask', 'Отказа това през последното денонощие'],
  ['to_owner', 'allow', 'Съобщенията до теб самия не искат одобрение'],
  ['connection_permission', 'ask', 'Така е избрано за тази връзка'],
  ['tool_default', 'ask', 'Обичайното поведение на този инструмент'],
].map(([id, effect, title_bg]) => Object.freeze({ id: `builtin:${id}`, title_bg, effect })));

const TITLES = Object.fromEntries(BUILTIN_RULES.map((r) => [r.id, r.title_bg]));

/** @param {string} name without "builtin:" @param {Decision} decision @param {boolean} [floor] @returns {import('./engine.mjs').RuleOutcome} */
export function builtin(name, decision, floor = true) {
  const id = `builtin:${name}`;
  return { decision, reason: id, rule_id: floor ? id : null, floor, title_bg: TITLES[id] };
}

/** Everything a decision needs, read once by the engine.
 * @typedef {Object} Facts
 * @property {ActionClass} actionClass
 * @property {Connection|null} connection
 * @property {boolean} usesConnection
 * @property {Computer|null} computer
 * @property {string[]} targets
 * @property {string[]} urls             every web address of the call
 * @property {string[]} contactUrls      the full addresses the call itself gives
 * @property {boolean} urlsKnown         false: something in the call should be an address and cannot be read
 * @property {boolean} active            the agent is active, also by its stored row
 * @property {{untrusted:boolean, private:boolean}} taint
 * @property {'plan'|'draft'|'act'} autonomy   the strictest of the task and its parents
 * @property {string[]} secretDirs
 * @property {() => Promise<import('../types.mjs').SitePermission[]>} sites
 * @property {() => Promise<boolean>} everyUrlAllowed      from the owner, a search or few links of read pages, or named by an allow row
 * @property {() => Promise<boolean>} clickFits            the owner allowed the site, or few links of it were pressed in this run
 * @property {() => Promise<boolean>} appLearnsNothing     every value of an app call comes from that app or from the present request of the owner
 * @property {() => boolean} isOwnTask                     task_update of the task this run works on
 * @property {() => Promise<boolean>} isOwnChild           a background agent that this work has started
 * @property {() => Promise<boolean>} standingShare        the refresh of a shared page that the owner has set up, without outside text
 * @property {() => Promise<boolean>} recipientsKnown      all are known identities, or one allow row names them all
 * @property {() => Promise<boolean>} originsNamed         an allow row of the owner names every site exactly
 * @property {() => Promise<boolean>} sensitiveAllowed    an allow row names exactly this tool and these people, or it is the owner
 * @property {() => Promise<boolean>} toolNamed            an allow row of the owner names this tool
 * @property {() => Promise<boolean>} siteFits             the owner asked for this site
 */

const READS = new Set(['internal', 'read']);
const isBrowser = (tool) => tool.name.startsWith('browser_');

// ---------- files ----------

const SECRET_PART = [
  /^\.env/, /^\.kapka-local$/, /^\.ssh$/, /^\.aws$/, /^\.gnupg$/, /^\.netrc$/, /^\.git-credentials$/, /^id_(?:rsa|dsa|ecdsa|ed25519)/, /\.(?:pem|key)$/,
];
/** The folders where browsers keep passwords and sessions. */
const BROWSER_PROFILE = [
  /\/(?:google\/chrome(?: beta| sxs| dev)?|chromium|microsoft\/edge(?: beta| dev)?|bravesoftware\/brave-browser|vivaldi)\/user data(?:\/|$)/,
  /\/opera software(?:\/|$)/, /\/mozilla\/firefox(?:\/|$)/, /\/\.mozilla(?:\/|$)/, /\/firefox\/profiles(?:\/|$)/,
  /\/\.config\/(?:google-chrome|chromium|microsoft-edge|bravesoftware|vivaldi|opera)[^/]*(?:\/|$)/,
  /\/library\/application support\/(?:google\/chrome|chromium|microsoft edge|bravesoftware|vivaldi|firefox|com\.operasoftware)[^/]*(?:\/|$)/,
  /\/library\/(?:safari|cookies)(?:\/|$)/,
];

const under = (path, root) => path === root || path.startsWith(root.endsWith('/') ? root : `${root}/`);

/** @param {string} path @param {string[]} [secretDirs] @returns {boolean} */
export function isSecretPath(path, secretDirs = []) {
  const clean = cleanPath(path).path.toLowerCase();
  // "file.pem:stream" and "file.pem." open the same file on Windows
  const parts = clean.replace(/^[a-z]:/, '').split('/').map((p) => p.split(':')[0].replace(/[. ]+$/, ''));
  if (parts.some((part) => SECRET_PART.some((re) => re.test(part)))) return true;
  if (BROWSER_PROFILE.some((re) => re.test(`/${clean}`))) return true;
  return secretDirs.some((dir) => under(clean, cleanPath(dir).path.toLowerCase()));
}

/** The same places inside a command line. Quotes and carets are taken out first: .e"n"v is .env for a shell. */
function commandTouchesSecrets(command, secretDirs) {
  const text = String(command).replace(/["'^`]/g, '').replaceAll('\\', '/');
  const pieces = text.split(/[\s=<>|&;,()@]+/).filter(Boolean);
  const whole = text.toLowerCase().replace(/\/+/g, '/');
  return pieces.some((piece) => isSecretPath(piece.replace(/^file:\/\//i, ''), secretDirs))
    || BROWSER_PROFILE.some((re) => re.test(whole))
    || secretDirs.some((dir) => whole.includes(cleanPath(dir).path.toLowerCase()));
}

const PATH_TOOL = /^(?:cloud_file_|local_file_|file_from_computer$|file_to_computer$)/;
const COMMAND_TOOL = /^(?:cloud|local)_run$/;

function pathsOf({ tool, input, resolved }) {
  const given = [input?.path, input?.from, input?.to].filter((p) => typeof p === 'string');
  if (PATH_TOOL.test(tool.name)) return [...new Set([...given, ...(resolved.targets ?? [])])];
  return COMMAND_TOOL.test(tool.name) && typeof input?.cwd === 'string' ? [input.cwd] : [];
}

/** @param {string} path @param {string[]} roots @returns {boolean} */
export function insideRoots(path, roots) {
  const { path: clean, absolute, windows } = cleanPath(path);
  // a stream ("a.txt:b") and a short name ("PROGRA~1") can be another file than the one that is written
  const rest = windows ? clean.slice(2) : clean;
  if (!absolute || (windows && (rest.includes(':') || /~\d/.test(rest)))) return false;
  const fold = (p) => (windows ? p.toLowerCase() : p);
  return roots.some((root) => {
    const r = cleanPath(root);
    return r.absolute && r.windows === windows && under(fold(clean), fold(r.path));
  });
}

// ---------- 1. refuse ----------

/** @param {RuleInput} input @param {Facts} facts @returns {Promise<import('./engine.mjs').RuleOutcome|null>} */
export async function hardFloor(input, facts) {
  const { tool, run, settings } = input;
  const { actionClass, connection, computer } = facts;
  const deny = (name) => builtin(name, 'deny');

  if (!facts.active && actionClass !== 'internal') return deny('paused');
  if (run.read_only && (!READS.has(actionClass) || tool.read_only_ok !== true || (tool.readOnlyAllowed && tool.readOnlyAllowed(input.input) !== true))) return deny('read_only_run');
  if (facts.usesConnection && !connection) return deny('connection_unknown');
  if (connection && connection.access !== 'read_write' && !READS.has(actionClass)) return deny('connection_read_only');

  const cloud = settings?.cloud ?? {};
  const onCloud = computer?.kind !== 'local';
  if (isBrowser(tool) && onCloud && (cloud.browser === false || cloud.network === false)) return deny('cloud_capability_off');
  if (/^cloud_(?:screen|input)$/.test(tool.name) && cloud.computer_use === false) return deny('cloud_capability_off');

  const paths = pathsOf(input);
  const local = tool.name.startsWith('local_') || (PATH_TOOL.test(tool.name) && !tool.name.startsWith('cloud_') && onCloud === false);
  // a copy to or from a computer that cannot be found is checked as if it were the owner's own computer
  const unknownComputer = /^file_(?:from|to)_computer$/.test(tool.name) && !computer;
  if ((local || unknownComputer) && paths.some((p) => !insideRoots(p, computer?.allowed_roots ?? []))) return deny('outside_allowed_roots');
  if (paths.some((p) => isSecretPath(p, facts.secretDirs))) return deny('secret_paths');
  if (COMMAND_TOOL.test(tool.name)) {
    const line = [input.input?.command, ...(Array.isArray(input.input?.args) ? input.input.args : [])].join(' ');
    if ([line, ...facts.targets].some((c) => commandTouchesSecrets(c, facts.secretDirs))) return deny('secret_paths');
  }

  if (facts.urls.length) {
    const blocked = (await facts.sites()).filter((s) => s.effect === 'block').map((s) => webUrl(s.origin)).filter(Boolean).map(siteOf);
    const hit = facts.urls.map((u) => siteOf(webUrl(u))).some((host) => blocked.some((b) => host === b || host.endsWith(`.${b}`)));
    if (hit) return deny('site_blocked');
  }
  return null;
}

// ---------- 3. ask, hand over ----------

/** Tools that make lasting work. The last two change what an existing schedule or task will do, which is the same thing under another name. */
function makesLastingWork(tool, input) {
  if (['schedule_create', 'task_create', 'instructions_update', 'schedule_update', 'notification_settings', 'alarm_set'].includes(tool.name)) return true;
  return tool.name === 'task_update' && (input?.brief !== undefined || input?.title !== undefined);
}

/** What outside text could want gone: a note, a schedule, a check, an alarm, a task. The work may still finish its own task and stop the agents it has started. */
async function undoesWork(tool, input, facts) {
  if (['memory_forget', 'schedule_pause', 'schedule_run_now', 'followup_cancel', 'alarm_cancel'].includes(tool.name)) return true;
  if (tool.name === 'task_stop') return !(await facts.isOwnChild());
  return tool.name === 'task_update' && input?.status !== undefined && !facts.isOwnTask();
}

/** Tools whose words reach another person. */
const CARRIES_WORDS = (tool) => tool.recipients || tool.name === 'browser_type' || tool.name === 'app_call';

/** What a draft task may do by itself: drafts, pages and files. Sharing a page is not a draft. */
const DRAFT_TOOLS = /^(?:mail_draft|page_\w+|file_create|file_translate|file_change|file_convert|file_extract|file_compare|file_pdf|file_form|file_hide|file_table|file_edit|file_template|file_photo|cloud_file_write)$/;

/** @param {RuleInput} input @param {Facts} facts @returns {Promise<import('./engine.mjs').RuleOutcome|null>} */
export async function askingFloor(input, facts) {
  const { tool, resolved, settings } = input;
  const { actionClass, taint } = facts;
  const ask = (name) => builtin(name, 'ask');

  if (tool.name === 'site_signin_request') return builtin('owner_only_signin', 'handoff');
  // A plan stays a plan, also for a payment: refusing is stricter than asking.
  if (facts.autonomy === 'plan' && !READS.has(actionClass)) return { ...builtin('task_autonomy', 'deny'), title_bg: 'Задачата е само за план' };
  const act = specialAct(tool, input.input, resolved, actionClass);
  if (act === 'transfer') return builtin('money_transfer', 'handoff');
  if (act === 'password') return builtin('password_change', 'handoff');
  if (actionClass === 'spend') return ask('spend_always_asks');
  if (alwaysNeedsOwner(actionClass, tool, resolved)) return ask('delete_asks');
  if (act === 'install') return ask('install_asks');
  if (act === 'access') return ask('access_asks');
  // such a file runs later without any question, so neither a broad rule nor the reviewer may answer for it
  if (writesStarter(tool.name, resolved)) return ask('starts_by_itself');
  // there the owner is signed in, so a rule given for Kapka's own window says nothing
  if (input.input?.own_browser === true && (tool.name === 'browser_click' || tool.name === 'browser_type')) return ask('own_browser');
  if (facts.autonomy === 'draft' && !READS.has(actionClass) && !(actionClass === 'write' && DRAFT_TOOLS.test(tool.name))) return ask('task_autonomy');
  if (tool.name === 'app_call' && !knownAppTool(facts.connection, input.input?.tool)) return ask('changed_app_tool');

  if (actionClass === 'send' && CARRIES_WORDS(tool) && isAboutHealth(contentOf(input.input, resolved)) && !(await facts.sensitiveAllowed())) return ask('health_data');

  // what a page with a live link shows is sent to everybody who has the link
  if (tool.name === 'page_update' && (actionClass === 'send' || resolved.bind?.shares?.length) && !(await facts.standingShare())) return ask('shared_page');

  if (taint.untrusted && taint.private) {
    if (tool.name === 'browser_type' || (tool.name === 'browser_click' && actionClass !== 'write')) return ask('tainted_egress');
    if (tool.name === 'browser_click' && !(await facts.clickFits())) return ask('tainted_egress');
    if ((tool.name === 'web_fetch' || tool.name === 'browser_open') && !(await facts.everyUrlAllowed())) return ask('tainted_egress');
    // адрес във входа на действие в CRM: сървърът го отваря, заедно с всичко след ?
    if (tool.name === 'crm_do' && facts.contactUrls.length && !(await facts.everyUrlAllowed())) return ask('tainted_egress');
    // our own connectors read and write the owner's own account; another app belongs to somebody else
    if (tool.name === 'app_call' && facts.connection.kind === 'mcp' && ((facts.contactUrls.length && !(await facts.everyUrlAllowed())) || !(await facts.appLearnsNothing()))) return ask('tainted_egress');
  }
  if (taint.untrusted && (makesLastingWork(tool, input.input) || (await undoesWork(tool, input.input, facts)))) return ask('tainted_memory');

  if (['browser_open', 'browser_click', 'browser_type'].includes(tool.name) && !(await siteIsFine(input, facts))) return ask('new_domain');
  if (tool.recipients && !READS.has(actionClass) && actionClass !== 'write' && !(await facts.recipientsKnown())) return ask('new_recipient');
  if (tool.name === 'local_screen' && !(await facts.toolNamed())) return ask('screen_asks');
  return null;
}

/** An answer of the owner for exactly this site beats settings.cloud.site_access. */
async function siteIsFine(input, facts) {
  if (!facts.urls.length || !facts.urlsKnown) return false;
  const rows = await facts.sites();
  const answers = facts.urls.map((u) => rows.find((s) => webUrl(s.origin)?.origin === webUrl(u).origin)?.effect);
  if (answers.every((a) => a === 'allow')) return true;
  if (await facts.originsNamed()) return true;
  if (answers.some((a) => a !== undefined && a !== 'allow')) return false;
  const access = input.settings?.cloud?.site_access;
  if (access === 'always') return true;
  return access === 'auto' && !facts.taint.untrusted && (await facts.siteFits());
}
