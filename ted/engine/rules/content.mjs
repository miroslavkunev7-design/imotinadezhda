// What a call says and what it is about: the text it carries, health data in it, and the few acts that are never routine (installing, giving access, moving money, changing a password).
// Pure functions. They only ever make a decision stricter: words that are not recognised leave the other rules as they are.

/** Without invisible characters, one kind of space, small letters. @param {unknown} s */
const flat = (s) => String(s ?? '').normalize('NFKC').replace(/[\p{Cf}\u034f\u115f\u1160\u3164]/gu, '').replace(/\s+/g, ' ').trim().toLowerCase();

/** Fields that say to whom or where, not what. */
const NOT_CONTENT = /^(?:to|cc|bcc|attendees|kind|channel|.*_ids?|id|timezone|start|end)$/i;

function leaves(value, found, depth = 0) {
  if (typeof value === 'string') found.push(value);
  else if (value !== null && typeof value === 'object' && depth < 12) {
    for (const [key, inside] of Object.entries(value)) if (Array.isArray(value) || !NOT_CONTENT.test(key)) leaves(inside, found, depth + 1);
  }
  return found;
}

/** Everything the call would say to the other side, as one text. @param {object} input @param {object} [resolved] */
export function contentOf(input, resolved) {
  const { kind: _kind, to: _to, cc: _cc, ...shown } = resolved?.preview ?? {};
  return flat([...leaves(input ?? {}, []), ...leaves(shown, [])].join('\n'));
}

/** Something goes along that a phrase cannot describe. @param {object} input */
const carriesFiles = (input) => ['file_ids', 'files', 'attachments'].some((key) => (Array.isArray(input?.[key]) ? input[key].length > 0 : Boolean(input?.[key])));

/**
 * The content conditions of a rule. One that lets through needs every phrase of `content_has`, none of `content_lacks`, and no attached file.
 * One that holds back is touched by any phrase.
 * @param {{content_has?:string[], content_lacks?:string[]}} match @param {{input:object, resolved:object}} call @param {boolean} open
 */
export function contentFits(match, { input, resolved }, open) {
  const has = match.content_has ?? [];
  const lacks = match.content_lacks ?? [];
  if (!has.length && !lacks.length) return true;
  const text = contentOf(input, resolved);
  const holds = (phrase) => text.includes(flat(phrase));
  if (!open) return has.some(holds);
  return text !== '' && !carriesFiles(input) && has.every(holds) && !lacks.some(holds);
}

// ---------- health ----------

const HEALTH = new RegExp([
  '(?<!\\p{L})(?:диагноз|епикриз|хоспитализ|заболяван|болнич(?:ен|ни|ния)|медицинск|лабораторн\\p{L}* резултат|кръвн\\p{L}* (?:картин|изследван|захар|наляган|проб)|бременн|антидепресант|инсулин|диабет|онколог|химиотерап',
  '|психиат|психотерап|психолог|лекарств|алерги|инвалид|туморн|хипертон|здравн\\p{L}* (?:досие|карт|данн|състояни|статус|проблем)|рак на |хив(?!\\p{L})|спин(?!\\p{L})|лечени|рецепта за лек|телк(?!\\p{L}))',
  '|(?<!\\p{L})(?:diagnos|prescription|medical (?:record|histor|condition|report)|blood (?:test|pressure|sugar)|pregnan|antidepressant|insulin|diabet|oncolog|chemotherap|psychiatr|psychotherap|hiv(?!\\p{L})|cancer|tumou?r|health (?:record|data|condition)|disabilit)',
].join(''), 'u');

/** Whether the text speaks about somebody's health. A wide net: a false alarm costs one question. @param {string} text */
export const isAboutHealth = (text) => HEALTH.test(flat(text));

// ---------- acts that are never routine ----------

const INSTALL = new RegExp([
  '(?:^|[\\s;&|(\'"`/\\\\])(?:(?:npm|pnpm|yarn|bun)(?:\\.cmd)?\\s+(?:\\S+\\s+)*?(?:i|install|add|ci|create|dlx|exec|x)(?:\\s|$)|(?:npx|bunx|uvx|pipx)(?:\\.cmd)?\\s|(?:pip|pip3|pip\\.exe)\\s+(?:\\S+\\s+)*?install|uv\\s+(?:pip|add|tool)|conda\\s+install',
  '|(?:apt|apt-get|yum|dnf|apk|zypper|pacman|brew|snap|flatpak|port|winget|choco|scoop|gem|cargo|go|composer|dotnet\\s+tool)(?:\\.exe)?\\s+(?:\\S+\\s+)*?(?:install|add|require|get|-s\\S*|upgrade)(?:\\s|$)',
  '|dpkg\\s+-i|rpm\\s+-\\S*[iu]|msiexec|easy_install|docker\\s+(?:run|pull)|code\\s+--install-extension|install-(?:module|package|script|psresource)|add-appxpackage|start-process\\s.*\\.(?:exe|msi)|make\\s+install)',
].join(''), 'i');
/** Something is fetched and run in one breath. */
const FETCH_AND_RUN = /(?:curl|wget|iwr|irm|invoke-webrequest|invoke-restmethod|downloadstring)\b[\s\S]*(?:\|\s*(?:sudo\s+)?(?:ba|z|da|k)?sh\b|\|\s*(?:python|node|perl|ruby|iex|invoke-expression)|&&|;)|(?:iex|invoke-expression)\b|(?:ba|z)?sh\s+(?:-c\s+)?["']?(?:<\(|\$\()\s*(?:curl|wget)/i;
const INSTALL_WORDS = /(?<!\p{L})(?:инсталира\p{L}*|добави (?:в|към) (?:chrome|браузъра|firefox|edge)|install|add to (?:chrome|firefox|edge)|sideload)(?!\p{L})/u;

const ACCESS_COMMAND = /(?:^|[\s;&|("'`/\\])(?:chmod\s+(?:\S+\s+)*?(?:[0-7]?[67]77|[ao]?\+\S*[wsx])|chown|icacls|takeown|cacls|setfacl|visudo|usermod|useradd|adduser|groupadd|net\s+(?:user|localgroup|share)|netsh|ufw|iptables|nft\s|firewall-cmd|set-executionpolicy|new-localuser|add-localgroupmember|new-netfirewallrule|set-mppreference|set-acl|setx|reg(?:\.exe)?\s+(?:add|import)|ssh-copy-id|schtasks|crontab|systemctl\s+enable|launchctl|sc(?:\.exe)?\s+(?:create|config)|gh\s+auth|aws\s+iam|gcloud\s+\S*\s*add-iam)|authorized_keys|sudoers|disable-?realtimemonitoring/i;
const ACCESS_WORDS = /(?<!\p{L})(?:упълномощ\p{L}*|разреши достъп\p{L}*|дай (?:достъп|права)\p{L}*|разреши на приложени\p{L}*|направи (?:го |я )?администратор|добави (?:потребител|администратор|член)|authorize|authorise|grant(?: access)?|allow access|give access|make admin|add (?:user|admin|member|collaborator)|изключи (?:защитата|двустепенн\p{L}*)|(?:turn off|disable) (?:2fa|two-factor|protection|security))(?!\p{L})/u;
const ACCESS_VERBS = /^(?:grant|authorize|authorise|permit|elevate|promote)$/;
const ACCESS_NOUNS = /^(?:permission|permissions|access|acl|role|roles|collaborator|collaborators|member|members|admin|admins|scope|scopes|policy|policies|webhook|webhooks|apikey|token|tokens|credential|credentials)$/;
const CHANGES = /^(?:add|create|set|update|change|modify|assign|give|enable|insert|put|patch|new|generate|remove|revoke|reset|rotate|disable)$/;

const TRANSFER_WORDS = /(?<!\p{L})(?:преведи|прехвърли|превод(?:а|ът)?|нареди|нареждане|transfer|wire|remit|withdraw|изтегли|теглене|send money|прати пари|изпрати пари)(?!\p{L})/u;
const TRANSFER_TOOL = /^(?:transfer|transfers|wire|remit|withdraw|withdrawal|withdrawals|payout|payouts|topup)$/;

const PASSWORD_WORDS = /(?<!\p{L})(?:(?:смени|смяна|промени|промяна|нова|новата|задай|възстанови|повтори)\p{L}* (?:на )?(?:новата |нова )?парол\p{L}*|(?:change|new|reset|update|set|confirm|repeat|create)(?: your| a| the| new)* pass(?:word|code|phrase))/u;
const PASSWORD_COMMAND = /(?:^|[\s;&|("'`/\\])(?:passwd|chpasswd|set-localuser\s.*-password|set-adaccountpassword|net\s+user\s+\S+\s+(?!\/)\S+)(?:\s|$)/i;

const COMMANDS = /^(?:cloud|local)_run$/;
const TYPES = /^(?:cloud|local)_input$/;
const nameWords = (name) => String(name ?? '').replace(/(\p{Ll}|\d)(\p{Lu})/gu, '$1 $2').toLowerCase().split(/[^\p{L}\d]+/u).filter(Boolean);

/**
 * Which act that the owner decides about every time this call is, or null.
 * `transfer` and `password` are done by the owner in person; `install` and `access` are asked each time.
 * @param {{name:string}} tool @param {object} input @param {object} resolved @param {string} actionClass @returns {'transfer'|'password'|'install'|'access'|null}
 */
export function specialAct(tool, input, resolved, actionClass) {
  if (COMMANDS.test(tool.name) || TYPES.test(tool.name)) {
    const line = [input?.command, ...(Array.isArray(input?.args) ? input.args : []), input?.text].filter((s) => typeof s === 'string').join(' ').replace(/[\^`]/g, '');
    if (PASSWORD_COMMAND.test(line)) return 'password';
    if (INSTALL.test(line) || FETCH_AND_RUN.test(line)) return 'install';
    return ACCESS_COMMAND.test(line) ? 'access' : null;
  }
  if (tool.name === 'browser_click' || tool.name === 'browser_type') {
    const label = flat(resolved?.preview?.label);
    if (PASSWORD_WORDS.test(label)) return 'password';
    if (actionClass === 'spend' && TRANSFER_WORDS.test(label)) return 'transfer';
    if (INSTALL_WORDS.test(label)) return 'install';
    return ACCESS_WORDS.test(label) ? 'access' : null;
  }
  if (tool.name !== 'app_call') return null;
  const words = nameWords(input?.tool);
  const has = (re) => words.some((w) => re.test(w));
  if (actionClass === 'read') return null;
  if (has(/^pass(?:word|words|code|phrase)$/)) return 'password';
  if (has(TRANSFER_TOOL)) return 'transfer';
  if (has(/^(?:install|installs|sideload)$/)) return 'install';
  return has(ACCESS_VERBS) || (has(ACCESS_NOUNS) && has(CHANGES)) ? 'access' : null;
}
