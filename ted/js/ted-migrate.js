// Еднократно пренасяне от предишния Тед в същия браузър. Старите записи само се четат: нито се трият, нито се променят.
const OLD_KEY = 'ted-proto-v1';
const SEED_CHATS = new Set(['Тристаен в Шумен до 120 000 €', 'Ипотека 150 000 € за 30 г.', 'PDF от 3 снимки на документи', 'Договор за наем – чернова', 'Превод на нотариален акт (EN)', 'Видео разходка P-1042']);
const SEED_TASKS = new Set(['Обновяване на банковите лихви', 'Провери новите запитвания', 'Оглед P-1042 с Пример клиент А']);
const SEED_MEMORY = new Set(['Предпочитам кратки отговори с точни суми в евро.', 'Офисът е в Шумен; огледи насрочвам след 10:00.']);
const DAYS = { неделя: 'SU', понеделник: 'MO', вторник: 'TU', сряда: 'WE', четвъртък: 'TH', петък: 'FR', събота: 'SA' };
const arr = (x) => (Array.isArray(x) ? x : []);
const iso = (ms) => new Date(Number.isFinite(Number(ms)) && Number(ms) > 0 ? Number(ms) : Date.now()).toISOString();

export function readOld(storage) {
  try {
    const old = JSON.parse((storage ?? localStorage).getItem(OLD_KEY));
    return old && typeof old === 'object' && !Array.isArray(old) ? old : null;
  } catch {
    return null;
  }
}

/** @returns {{rrule:string}|null} null = a single time or something that is not understood */
export function rruleOf(t) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(t.time ?? '');
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return null;
  const at = `BYHOUR=${Number(m[1])};BYMINUTE=${Number(m[2])}`;
  if (t.repeat === 'daily') return `FREQ=DAILY;${at}`;
  if (t.repeat === 'weekdays') return `FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR;${at}`;
  if (t.repeat === 'weekly') return `FREQ=WEEKLY;BYDAY=${DAYS[String(t.dow ?? 'понеделник').toLowerCase()] ?? 'MO'};${at}`;
  if (t.repeat === 'monthly') return `FREQ=MONTHLY;BYMONTHDAY=${Math.min(31, Math.max(1, Number(t.dom) || 1))};${at}`;
  return null;
}

/**
 * @param {{old:object, store:any, call:(method:string, path:string, body?:object)=>Promise<any>, done:Set<string>, mark:(key:string)=>Promise<void>}} o
 *   store: the store of the owner; done and mark: what has been carried over, so that a broken-off attempt goes on from there
 */
export async function carryOver({ old, store, call, done, mark }) {
  const count = { chats: 0, memory: 0, tasks: 0, cases: 0, notes: 0, failed: 0 };
  const once = async (key, kind, work) => {
    if (done.has(key)) return;
    try {
      if ((await work()) !== false) count[kind] += 1;
      await mark(key);
    } catch (e) {
      count.failed += 1;
      console.warn('пренасяне', key, e?.message ?? e);
    }
  };
  const cases = new Map(arr(old.cases).map((c) => [c.id, c]));
  for (const c of cases.values()) {
    if (['case_a', 'case_b'].includes(c.id)) continue;
    await once(`case:${c.id}`, 'cases', () => call('POST', '/v1/pages', { title: `Казус: ${c.title || 'без име'}`.slice(0, 300), content_md: [`**Клиент:** ${c.client || 'не е посочен'}`, `## Указания\n${c.instructions || 'няма'}`, arr(c.files).length ? `## Файлове в предишния Тед (само имената)\n${arr(c.files).map((f) => `- ${f.name || f}`).join('\n')}` : ''].filter(Boolean).join('\n\n') }));
  }
  for (const m of arr(old.memory)) {
    const text = String(m.text ?? '').trim().slice(0, 2000);
    if (text && !SEED_MEMORY.has(text)) await once(`memory:${m.id}`, 'memory', () => call('POST', '/v1/memories', { kind: 'fact', text }));
  }
  const notes = arr(old.notes).map((n) => (typeof n === 'string' ? n : [n.title, n.client, n.text].filter(Boolean).join('\n'))).filter((t) => t.trim());
  if (notes.length) await once('notes', 'notes', () => call('POST', '/v1/pages', { title: 'Бележки от предишния Тед', content_md: notes.map((n) => `- ${n.replace(/\n/g, ' · ')}`).join('\n') }));
  for (const t of arr(old.tasks)) {
    if (SEED_TASKS.has(t.title)) continue;
    await once(`task:${t.id}`, 'tasks', async () => {
      const title = String(t.title || 'Задача').slice(0, 200);
      const rrule = rruleOf(t);
      if (!rrule || t.status !== 'active') return call('POST', '/v1/memories', { kind: 'note', text: `Задача от предишния Тед (не е пусната в графика): ${title}, ${t.date ?? ''} ${t.time ?? ''}, ${t.status === 'active' ? 'еднократна' : 'спряна'}.`.replace(/\s+/g, ' ').slice(0, 2000) });
      return call('POST', '/v1/schedules', { title, instructions: String(t.text || t.instructions || title).slice(0, 4000), trigger: { kind: 'time', rrule } });
    });
  }
  for (const c of arr(old.chats)) {
    const messages = arr(c.messages).filter((m) => ['user', 'assistant'].includes(m.role) && String(m.text ?? '').trim());
    if (!messages.length || (SEED_CHATS.has(c.title) && messages.length <= 2)) continue;
    await once(`chat:${c.id}`, 'chats', async () => {
      const last = iso(c.updatedAt ?? messages.at(-1).time);
      const title = `${cases.has(c.caseId) ? `${cases.get(c.caseId).title}: ` : ''}${c.title || 'Разговор'}`.slice(0, 200);
      const made = await store.insert('conversations', { kind: 'chat', title, archived: Boolean(c.archived), last_message_at: last, created_at: iso(messages[0].time) });
      let seq = 0;
      for (const m of messages) {
        seq = await store.nextSeq(made.id);
        const files = arr(m.files).map((f) => f?.name).filter(Boolean);
        const text = `${m.text}${files.length ? `\n\n(Файлове в предишния Тед: ${files.join(', ')})` : ''}`.slice(0, 60_000);
        await store.insert('messages', { conversation_id: made.id, seq, role: m.role, origin: m.role === 'user' ? 'owner' : 'agent', via: 'web', status: 'complete', text, content: [{ type: 'text', text }], created_at: iso(m.time ?? c.updatedAt) });
      }
      await store.update('conversations', made.id, { last_seq: seq, last_message_at: last });
    });
  }
  return count;
}
