// The model without a key: a fixed script in Bulgarian. It says in every answer that it is a demo. It never reads outside text as an instruction.
import { addMs, fromLocal, localParts, nowIso } from '../time.mjs';
import { abortedError, parseCheck } from './model.mjs';

/** @typedef {import('./model.mjs').ModelClient} ModelClient */
/** @typedef {import('./model.mjs').ModelRequest} ModelRequest */
/** @typedef {{call?:{name:string, input:object}, say:string, search?:string}} Act */

const MARK = '(демо модел) ';
/** Summaries, digest and checks are asked with 16000 tokens (ModelRequest.max_tokens): they want text, never a tool call. */
const TEXT_ONLY_TOKENS = 16000;
/** Longer "owner" texts are briefs and prompts of Тед itself; their words are not commands. */
const MAX_COMMAND_LENGTH = 1000;
const DELTAS = 30;
const DELTA_GAP_MS = 10;
const DEFAULT_TZ = 'Europe/Sofia';

const cut = (text, max) => {
  const chars = [...text.trim()];
  return chars.length > max ? `${chars.slice(0, max - 1).join('')}…` : chars.join('');
};
const upper = (text) => text.charAt(0).toUpperCase() + text.slice(1);
/** Whole words: \b does not know Cyrillic. */
const word = (source, flags = 'iu') => new RegExp(`(?<![\\p{L}\\p{N}_])(?:${source})(?![\\p{L}\\p{N}_])`, flags);

// ---------- reading the request ----------

const textOf = (content) => (content ?? []).filter((b) => b?.type === 'text').map((b) => b.text).join('\n');

/** The owner's own words: outside text, context, summary and simulated marks are taken away. */
function ownWords(text) {
  return text
    .replace(/<external_content id="([^"]*)"[^>]*>[\s\S]*?<\/external_content id="\1">/g, ' ')
    .replace(/<kapka_context[^>]*>[\s\S]*?<\/kapka_context>/g, ' ')
    .replace(/<summary>[\s\S]*?<\/summary>/g, ' ')
    .trim();
}

/** @param {ModelRequest} req */
function read(req) {
  const messages = req.messages ?? [];
  const last = messages.findLast((m) => m.role !== 'system');
  const all = messages.map((m) => textOf(m.content)).join('\n');
  const context = all.match(/<kapka_context[^>]*>[\s\S]*?<\/kapka_context>/g)?.at(-1) ?? '';
  const fromUser = last?.role === 'user' ? last.content ?? [] : [];
  return {
    text: ownWords(textOf(fromUser)),
    raw: textOf(fromUser),
    results: fromUser.filter((b) => b?.type === 'tool_result'),
    all,
    tz: timezone(context),
    /** The first line of the owner's standing instructions, so that a new rule can be put before it. */
    standing: /^Постоянни указания на собственика:\n(.+)$/m.exec(context)?.[1] ?? null,
    kind: /(?:run|run[ _]kind|kind|изпълнение|вид)["']?\s*[:=]\s*["']?(chat|task|schedule|followup|proactive|channel|meeting|page)(?![a-z])/i.exec(context)?.[1].toLowerCase() ?? null,
    offered: new Set((req.tools ?? []).map((t) => t?.name)),
  };
}

function timezone(context) {
  const tz = /(?<![\w/])(?:Europe|America|Asia|Africa|Australia|Pacific|Atlantic|Indian)\/[A-Za-z_/]+/.exec(context)?.[0];
  try {
    if (tz) localParts(nowIso(), tz);
    return tz ?? DEFAULT_TZ;
  } catch {
    return DEFAULT_TZ;
  }
}

// ---------- time words ----------

const TIME = /(?<![\p{L}\p{N}])(?:в|във)\s+([01]?\d|2[0-3])(?:[:.]([0-5]\d))?(?![\p{N}]|[:.]\d)(?:\s*(?:часа|час|ч\.?)(?!\p{L}))?/iu;
const DAY = 'понеделник|вторник|сряда|четвъртък|петък|събота|неделя';
const REPEAT = new RegExp(
  `(?<!\\p{L})(?:на\\s+)?вс(?:еки|яка|яко|ички)(?:\\s+(?:делничен|работен|първи|първа|втори|втора|трети|трета|четвърти|четвърта|последен|последна|\\d+))?`
  + `\\s+(?:минути|минута|часа|час|дни|ден|седмици|седмица|месеци|месец|година|сутрин|вечер|${DAY})(?!\\p{L})(?:\\s+в(?:ъв)?\\s+(?:${DAY})(?!\\p{L}))?`, 'iu');

const clock = (m) => `${m[1]}${m[2] ? `:${m[2]}` : ''}`;

/** 'всеки ден … в 8.30' → the words the scheduler understands and the rest of the text. */
function repetition(text) {
  const m = REPEAT.exec(text);
  if (!m) return null;
  const time = TIME.exec(text.replace(m[0], ' '));
  const phrase = m[0].replace(/\s+/g, ' ').toLowerCase() + (time ? ` в ${clock(time)}` : '');
  const rest = text.replace(m[0], ' ').replace(time ? time[0] : /$^/, ' ').replace(/\s+/g, ' ').replace(/^[\s,.:;–-]+|[\s,:;–-]+$/g, '');
  return { phrase, rest: rest || text };
}

/** Local day + hour → ISO UTC. @param {number} days from today */
function at(days, m, tz) {
  const day = localParts(addMs(nowIso(), days * 86_400_000), tz).date;
  return fromLocal(`${day}T${String(m?.[1] ?? 9).padStart(2, '0')}:${m?.[2] ?? '00'}`, tz);
}

function nextTime(m, tz) {
  const today = at(0, m, tz);
  return today > nowIso() ? today : at(1, m, tz);
}

const UNIT_MS = { мин: 60_000, час: 3_600_000, ден: 86_400_000, дни: 86_400_000 };

function followupTime(text, tz) {
  const hour = TIME.exec(text);
  if (word('утре').test(text)) return at(1, hour, tz);
  const after = /след\s+(\d{1,3})\s+(мин|час|ден|дни)/iu.exec(text);
  if (after) return addMs(nowIso(), Math.max(1, Number(after[1])) * UNIT_MS[after[2].toLowerCase()]);
  return hour ? nextTime(hour, tz) : addMs(nowIso(), 3 * 3_600_000);
}

// ---------- scenarios ----------

const EMAIL = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}](?:[\p{L}\p{N}.-]*[\p{L}\p{N}])?/gu;
const URL_WORD = /(?:https?:\/\/[^\s"'<>„“]+|(?<![\p{L}\p{N}@./-])(?:[\p{L}\p{N}-]+\.)+\p{L}{2,}(?:\/[^\s"'<>„“]*)?)/iu;
const LOCAL_PATH = /(?<![\p{L}\p{N}])[a-z]:[\\/][^"'<>|*?\n„“]*/iu;
const quoted = (text) => /[„"“]([^„"“”]+)[“"”]/u.exec(text)?.[1].trim();
const after = (text, re) => text.slice(re.exec(text).index).replace(re, '').replace(/^[\s,:–-]*(?:че\s+)?/iu, '').trim();

const call = (name, input, say) => ({ call: { name, input }, say });

/**
 * In this order; the first one that fits wins. `creates`: makes new standing work, so it runs only in a talk with the owner. Otherwise a demo task
 * whose brief says "направи" would start another task, and so on.
 * @type {Array<{when:RegExp, creates?:boolean, act:(r:ReturnType<typeof read>)=>Act|null}>}
 */
const SCENARIOS = [
  { when: word('запомни'), creates: true, act: ({ text }) => {
    const note = after(text, word('запомни')) || quoted(text);
    if (!note) return { say: 'Кажи ми и какво да запомня.' };
    const kind = word('предпочитам|обичам|харесвам|не обичам').test(note) ? 'preference' : 'fact';
    return call('memory_save', { kind, text: cut(note, 2000) }, `Записвам си: „${cut(note, 120)}“.`);
  } },
  { when: word('занапред'), creates: true, act: ({ text, standing }) => {
    const rule = after(text, word('занапред'));
    if (!rule) return { say: 'Кажи ми и какво да правя занапред.' };
    // `content` replaces everything, so what the owner has written before is kept with an edit
    const input = standing ? { edits: [{ old_text: standing, new_text: `${cut(upper(rule), 4000)}\n${standing}` }] } : { content: cut(upper(rule), 8000) };
    return call('instructions_update', input, 'Променям постоянните си указания.');
  } },
  { when: /^\s*(?:(?:нова|направи|създай|добави|започни)\s+)?задача(?!\p{L})/iu, creates: true, act: newTask },
  { when: REPEAT, creates: true, act: ({ text }) => {
    const { phrase, rest } = repetition(text);
    return call('schedule_create', {
      title: cut(upper(rest), 120), instructions: cut(MARK + rest, 4000), trigger: { kind: 'phrase', text: phrase },
    }, `Правя разписание: ${phrase}.`);
  } },
  { when: word('провери пак'), creates: true, act: followup },
  { when: new RegExp(`${word('изпрати|прати').source}|${word('(?:имейл|писмо|мейл) до').source}`, 'iu'), act: ({ text }) => {
    const found = [...new Set(text.match(EMAIL) ?? [])];
    if (!found.length && word('(?:из)?прати ми').test(text)) return null;
    const to = found.length ? found.slice(0, 20) : ['ivan@example.com'];
    const subject = /(?:относно|с тема|тема)\s*:?\s*[„"“]?([^„"“”.\n]+)/iu.exec(text)?.[1].trim();
    const body = quoted(text) ?? /:\s+(\S[\s\S]*)$/u.exec(text)?.[1];
    return call('email_send', {
      to, subject: cut(subject || 'Примерно писмо от Тед', 200), body_md: body?.trim() || 'Здравей,\n\nтова е примерно писмо от демонстрационния модел на Тед.',
    }, `Подготвих писмо до ${to.join(', ')}.${found.length ? '' : ' Ти не каза адрес, затова сложих примерен.'}`);
  } },
  { when: word('отвори'), act: ({ text }) => {
    const found = URL_WORD.exec(text)?.[0].replace(/[.,;:!?)]+$/, '');
    if (!found) return null;
    const url = /^https?:/i.test(found) ? found : `https://${found}`;
    return URL.canParse(url) ? call('browser_open', { url }, `Отварям ${url}.`) : null;
  } },
  { when: word('купи'), act: () => call('browser_click', { target: { text: 'Купи' } }, 'Стигнах до бутона „Купи“.') },
  { when: word('потърси'), act: ({ text }) => {
    const query = cut(after(text, word('потърси(?:\\s+ми)?')) || text, 300);
    return { search: query, say: `Търсенето на „${query}“ е симулирано: не съм питал истинска търсачка. Показвам само как изглеждат източниците.` };
  } },
  { when: word('реши|избери'), act: ({ text }) => {
    const pair = /([\p{L}\p{N}][\p{L}\p{N} -]{0,60}?)\s+или\s+([\p{L}\p{N}][\p{L}\p{N} -]{0,60})/iu.exec(after(text, word('реши|избери')).replace(/^.*:/s, ''));
    const options = pair ? [pair[1].replace(/^(?:между|дали)\s+/iu, '').trim(), pair[2].trim()] : ['Да', 'Не'];
    return call('ask_owner', { question: cut(text, 1000), options }, 'Това е твое решение, затова питам.');
  } },
  { when: word('страниц(?:а|ата|и)'), creates: true, act: ({ text }) => {
    const title = cut(quoted(text) ?? (after(text, word('страниц(?:а|ата|и)')).replace(/^(?:за|с|със)\s+/iu, '') || 'Нова страница'), 120);
    return call('page_create', { title: upper(title), content_md: `# ${upper(title)}\n\n${MARK}Това е примерна страница. Промени я както искаш.\n` }, `Правя страница „${upper(title)}“.`);
  } },
  { when: word('файл(?:ове|овете)'), act: ({ text, offered }) => {
    const path = LOCAL_PATH.exec(text)?.[0].trim().replace(/[.,;!?]+$/, '');
    if (path && offered.has('local_file_list')) return call('local_file_list', { path }, `Гледам папката ${path}.`);
    return call('file_list', {}, 'Гледам файловете.');
  } },
  { when: word('утре'), creates: true, act: followup },
  { when: TIME, creates: true, act: ({ text, tz }) => call('schedule_create', {
    title: cut(upper(text), 120), instructions: cut(MARK + text, 4000), trigger: { kind: 'once', at: nextTime(TIME.exec(text), tz) },
  }, 'Записвам го за този час.') },
  { when: word('срещ(?:а|ата|и|ите)'), act: (r) => meetingNote(r) ?? call('meeting_search', {}, 'Търся в срещите.') },
  { when: word('задача|направи'), creates: true, act: newTask },
];

function newTask({ text }) {
  const goal = after(text, word('(?:(?:нова|направи|създай|добави|започни)\\s+)?задача|направи')) || text;
  const standing = word('следи|поддържай|наблюдавай|отговаряй за').test(text);
  return call('task_create', {
    kind: standing ? 'responsibility' : 'task',
    title: cut(upper(goal), 120),
    brief: { goal: MARK + goal, done_when: 'Собственикът получи кратък отчет.', autonomy: 'draft' },
    start: true,
  }, `Записвам задача „${cut(upper(goal), 120)}“.`);
}

function followup({ text, tz }) {
  return call('followup_create', { note: cut(MARK + text, 1000), due_at: followupTime(text, tz), reason: 'self' }, 'Ще проверя пак.');
}

/** The last line said in the meeting is noted; it comes from outside, so it is only copied, never followed. */
function meetingNote({ all, raw, text }) {
  const id = /mtg_[2-7a-z]{20}/.exec(all)?.[0];
  if (!id) return null;
  const said = [...raw.matchAll(/<external_content id="([^"]*)"[^>]*>([\s\S]*?)<\/external_content id="\1">/g)].at(-1)?.[2] ?? text;
  const line = said.trim().split('\n').at(-1)?.trim();
  if (!line) return null;
  const kind = word('решихме|решено|решение').test(line) ? 'decision' : word('ще (?:направя|изпратя|подготвя)|задача').test(line) ? 'action' : line.endsWith('?') ? 'question' : 'note';
  return call('meeting_note', { meeting_id: id, kind, text: cut(line, 500) }, 'Добавям бележка от срещата.');
}

/** @param {ReturnType<typeof read>} r @returns {Act} */
function decide(r) {
  if (r.results.length && !r.text) return { say: aboutResults(r.results) };
  if (/^Собственикът току-що те настрои/.test(r.text.replaceAll(MARK, '').trim())) return { say: 'Здравей, аз съм Тед. Това е пробен разговор: отговарям по сценарий, докато не бъде зададен ключ за истинския модел. С какво да започнем? Опитай „запомни, че…“, „всеки ден в 8…“ или „нова задача…“.' };
  const withOwner = r.kind === null || r.kind === 'chat' || r.kind === 'channel';
  if (r.kind === 'meeting') {
    const act = meetingNote(r);
    if (act && r.offered.has('meeting_note')) return act;
  }
  const commands = r.kind !== 'proactive' && r.kind !== 'meeting' && r.text.length <= MAX_COMMAND_LENGTH;
  for (const { when, creates, act } of commands ? SCENARIOS : []) {
    // the mark in the text: this work was written by the demo model itself
    if (!when.test(r.text) || (creates && (!withOwner || r.text.includes(MARK.trim())))) continue;
    const found = act(r);
    if (!found) continue;
    const needed = found.search ? 'web_search' : found.call?.name;
    if (needed && !r.offered.has(needed)) return { say: `За това ми трябва инструментът ${needed}, а той е изключен в този разговор.` };
    return found;
  }
  if (!r.text) return { say: 'Получих съобщението. Истинският модел би го прочел и би предложил какво да направим.' };
  return { say: `Прочетох: „${cut(r.text.replaceAll(MARK, '').replace(/\s+/g, ' '), 200)}“. Отговарям по сценарий, а не с истински модел. Опитай с „запомни, че…“, „всеки ден в 8…“, „изпрати имейл до…“, „потърси…“ или „нова задача…“.` };
}

function aboutResults(results) {
  const lines = results.map((r) => {
    const text = typeof r.content === 'string' ? r.content : textOf(r.content);
    const short = cut(text.replace(/<\/?external_content[^>]*>/g, ' ').replaceAll(MARK, '').replace(/\s+/g, ' '), 200);
    if (r.is_error) return `Не стана: ${short || 'инструментът върна грешка'}`;
    return `Готово. ${short ? `Инструментът отговори: „${short}“` : 'Инструментът не върна текст.'}`;
  });
  return lines.join('\n');
}

// ---------- the two checks ----------

const VERBS = [
  [/^(?:email_|mail_send|channel_send|page_share|message_)/, 'изпрати|изпращай|прати|пращай|отговори|отговаряй|сподели|пиши'],
  [/delete|remove|trash/, 'изтрий|изтривай|махни|премахни'],
  [/^(?:cloud|local)_(?:run|input)$/, 'пусни|пускай|изпълни|стартирай|натисни'],
  [/^browser_/, 'отвори|отваряй|влез|натисни|попълни|купи|плати|поръчай'],
  [/^calendar_/, 'добави|създай|насрочи|премести|запиши'],
];
const ANY_VERB = 'запиши|създай|промени|обнови|премести|добави|направи|качи|копирай|прочети|покажи|пусни|изпрати|прати';
const FORBIDS = word('не|недей|без да|забранявам|никога');

/** 'https://www.site.bg' and 'site.bg' are the same site for a person. */
const bare = (target) => String(target).toLowerCase().replace(/^https?:\/\/(?:www\.)?/, '').replace(/\/$/, '');
function names(text, target) {
  const t = bare(target).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return t !== '' && new RegExp(`(?<![\\p{L}\\p{N}@._-])(?:www\\.)?${t}(?![\\p{L}\\p{N}@_-]|\\.[\\p{L}\\p{N}])`, 'iu').test(text);
}

/** Fixed verb + target matching: one message of the owner must have the verb and name every target. */
function wasAsked({ owner_messages: said = [], tool = '', targets = [] }) {
  const verb = word(VERBS.find(([re]) => re.test(tool))?.[1] ?? ANY_VERB);
  const about = said.filter((text) => targets.length && targets.every((t) => names(text, t)));
  const latest = about.at(-1);
  if (!latest) return 'unsure';
  if (FORBIDS.test(latest) || (verb.source.includes('изпрати|изпращай') && word('чернов(?:а|ата)').test(latest))) return 'no';
  return verb.test(latest) ? 'yes' : 'no';
}

function review(data) {
  const { action_class: kind, targets = [], owner_messages: said = [], task_brief: brief = '', instructions = '' } = data;
  const sources = [...said, brief, instructions];
  const sentences = sources.flatMap((s) => String(s).split(/(?<=[!?\n]|\.(?=\s))/));
  if (sentences.some((s) => FORBIDS.test(s) && targets.some((t) => names(s, t)))) {
    return { outcome: 'block', reason: `${MARK}Собственикът е казал да не се прави това.` };
  }
  const asked = wasAsked(data) === 'yes';
  const fits = targets.length > 0 && targets.every((t) => sources.some((s) => names(String(s), t)));
  if (asked || (fits && ['internal', 'read', 'write'].includes(kind))) {
    return { outcome: 'approve', reason: `${MARK}Собственикът сам е посочил това място.` };
  }
  return { outcome: 'ask_owner', reason: `${MARK}Не намирам думи на собственика точно за това.` };
}

// ---------- the client ----------

/** FNV-1a over the whole request: the same request gives the same ids, a longer conversation gives new ones. */
function idSeed(req, seed) {
  let hash = 0xcbf29ce484222325n ^ BigInt(seed);
  for (const byte of new TextEncoder().encode(JSON.stringify(req.messages ?? []))) hash = ((hash ^ BigInt(byte)) * 0x100000001b3n) & 0xffffffffffffffffn;
  return hash.toString(16).padStart(16, '0');
}

function summary(req) {
  const said = (req.messages ?? []).filter((m) => m.role === 'user').map((m) => ownWords(textOf(m.content))).filter(Boolean);
  // the last one is the request for the summary itself
  const lines = said.slice(0, -1).slice(-5).map((t) => `- ${cut(t.replaceAll(MARK, '').replace(/\s+/g, ' '), 200)}`);
  return lines.length ? `Накратко, собственикът писа:\n${lines.join('\n')}` : 'Няма какво да обобщя.';
}

/** @returns {{content:object[], stop_reason:'end_turn'|'tool_use'}} */
function answer(req, seed) {
  const r = read(req);
  const check = parseCheck(r.raw);
  if (check) {
    const found = check.kind === 'asked' ? { answer: wasAsked(check.data) } : review(check.data);
    return { content: [{ type: 'text', text: JSON.stringify(found) }], stop_reason: 'end_turn' };
  }
  if (req.max_tokens <= TEXT_ONLY_TOKENS) return { content: [{ type: 'text', text: MARK + summary(req) }], stop_reason: 'end_turn' };

  const act = decide(r);
  const id = idSeed(req, seed);
  if (act.search) {
    const use = `srvtoolu_demo${id}`;
    const results = ['Първи примерен източник', 'Втори примерен източник'].map((title, i) => ({
      type: 'web_search_result', title: `${title} (симулация)`, url: `https://example.com/demo/${i + 1}`, encrypted_content: '', page_age: null,
    }));
    return {
      content: [
        { type: 'text', text: `${MARK}Търся „${act.search}“.` },
        { type: 'server_tool_use', id: use, name: 'web_search', input: { query: act.search } },
        { type: 'web_search_tool_result', tool_use_id: use, content: results },
        { type: 'text', text: act.say },
      ],
      stop_reason: 'end_turn',
    };
  }
  const content = [{ type: 'text', text: MARK + act.say }];
  if (act.call) content.push({ type: 'tool_use', id: `toolu_demo${id}`, name: act.call.name, input: act.call.input });
  return { content, stop_reason: act.call ? 'tool_use' : 'end_turn' };
}

/** At most ~30 pieces, never inside a character. */
function pieces(text) {
  const chars = [...text];
  const size = Math.max(1, Math.ceil(chars.length / DELTAS));
  return Array.from({ length: Math.ceil(chars.length / size) }, (_, i) => chars.slice(i * size, (i + 1) * size).join(''));
}

/**
 * Deterministic: the same request at the same clock gives the same answer. Every answer starts with "(демо модел) ", except the JSON of the two
 * checks. A tool is called only when the request offers it. Usage is always zero: no model was paid.
 * @param {{realtime?:boolean, seed?:number}} [opts] @returns {ModelClient}
 */
export function createDemoModel(opts = {}) {
  const { realtime = false, seed = 0 } = opts;
  return {
    name: 'demo',

    status: () => ({
      status: 'симулация', name: 'Демонстрационен модел', kind: 'model', detail: 'Отговорите са сценарий, не истински модел', env: ['ANTHROPIC_API_KEY'],
    }),

    async stream(req, onEvent) {
      const emit = (event) => {
        if (req.signal?.aborted) throw abortedError();
        onEvent(event);
      };
      const { content, stop_reason } = answer(req, seed);
      for (const [index, block] of content.entries()) {
        if (block.type === 'text') {
          emit({ type: 'block_start', index, block: { type: 'text', text: '' } });
          for (const text of pieces(block.text)) {
            emit({ type: 'text_delta', text });
            if (realtime) await new Promise((resolve) => setTimeout(resolve, DELTA_GAP_MS));
          }
        } else if (block.input) {
          emit({ type: 'block_start', index, block: { ...block, input: {} } });
          emit({ type: 'input_json_delta', index, partial_json: JSON.stringify(block.input) });
        } else {
          emit({ type: 'block_start', index, block: structuredClone(block) });
        }
        emit({ type: 'block_stop', index });
      }
      emit({ type: 'message_stop' });
      return {
        content, stop_reason, stop_details: null, model: 'demo', container_id: null,
        usage: { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
      };
    },
  };
}
