// Връзката на Тед с CRM на „Имоти Надежда“. Ползва входа, с който собственикът вече е влязъл в CRM в същия браузър: правата са неговите, паролата не минава оттук.
import { createCrm } from '../engine/crm/crm.mjs';
import { KapkaError } from '../engine/errors.mjs';
import { abortedError } from '../engine/model/model.mjs';

const BASE = 'https://bxtxygakafwusstpptkg.supabase.co';
const LIBRARY = '/mobile/crm/assets/vendor/supabase.js';
const SESSION = 'nd-crm-auth';
const TRASH = 'ted-crm-trash';
const BUCKET = 'nd-files';
export const CRM_PAGE = '/mobile/crm/crm-nachalo.html';

const SIGN_IN = 'Не си влязъл в CRM в този браузър. Отвори CRM, влез и Тед продължава сам.';
const LOST = 'Няма връзка с CRM. Опитай пак след малко.';
const OLD_TOKEN = /jwt expired|token is expired|invalid claims|PGRST30[13]|InvalidJWT|"exp" claim|Invalid or expired token/i;
const fail = (code, message, userMessage, retryable = false) => new KapkaError(code, message, { userMessage, details: { retryable } });

/** 'unknown' докато не е гледано · 'ready' · 'signin' · 'denied' (вход без права за CRM) · 'lost' (няма връзка) */
let state = 'unknown';
let user = null;
const watchers = new Set();
const set = (next) => { if (state !== next) { state = next; watchers.forEach((fn) => fn(next)); } };
export const crmState = () => state;
export const crmUser = () => user;
export const watchCrm = (fn) => { watchers.add(fn); return () => watchers.delete(fn); };

const scripts = new Map();
const script = (src) => {
  if (!scripts.has(src)) scripts.set(src, new Promise((ok, no) => {
    const el = Object.assign(document.createElement('script'), { src, onload: ok, onerror: () => { scripts.delete(src); el.remove(); no(fail('upstream', `crm: ${src}`, LOST, true)); } });
    document.head.append(el);
  }));
  return scripts.get(src);
};

let sbP = null;
/** Ключът е публичният ключ на страницата: стои в crm-data.js, откъдето го взима и самият CRM. */
function client() {
  sbP ??= (async () => {
    await script(LIBRARY);
    const res = await fetch('/mobile/crm/crm-data.js', { cache: 'no-cache' }).catch(() => null);
    const key = res?.ok ? /KEY\s*=\s*["']([^"']{20,})["']/.exec(await res.text())?.[1] : null;
    if (!key) throw fail('upstream', 'crm: no public key', LOST, true);
    const sb = globalThis.supabase.createClient(BASE, key, { auth: { persistSession: true, autoRefreshToken: true, storageKey: SESSION, detectSessionInUrl: false } });
    sb.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT') { user = null; set('signin'); }
      if (event === 'SIGNED_IN' && session && state !== 'ready') setTimeout(() => void checkCrm(), 0);
    });
    return sb;
  })().catch((e) => { sbP = null; throw e; });
  return sbP;
}

const serverNow = () => Date.now() + (Number(localStorage.getItem('nd-clock-skew')) || 0);
let refreshing = null;
function refresh(sb) {
  refreshing ??= sb.auth.refreshSession().then(({ data, error }) => {
    if (error && /fetch|network|timeout/i.test(error.message)) throw fail('upstream', 'crm: refresh', LOST, true);
    return data?.session ?? null;
  }).finally(() => { refreshing = null; });
  return refreshing;
}
async function session() {
  const sb = await client();
  const { data } = await sb.auth.getSession();
  let s = data?.session ?? null;
  if (s && s.expires_at * 1000 - serverNow() < 120_000) s = (await refresh(sb)) ?? (s.expires_at * 1000 > serverNow() ? s : null);
  if (!s) {
    user = null;
    set('signin');
    throw fail('needs_key', 'crm: not signed in', SIGN_IN);
  }
  return { sb, s };
}

/** Гледа дали собственикът е влязъл и има ли права. @returns {Promise<string>} */
export async function checkCrm() {
  try {
    if (!localStorage.getItem(SESSION)) { user = null; set('signin'); return state; }
    const { sb, s } = await session();
    const { data, error } = await sb.rpc('nd_is_staff');
    if (error) throw error;
    user = { id: s.user.id, email: s.user.email ?? '' };
    set(data ? 'ready' : 'denied');
  } catch (e) {
    if (e?.code !== 'needs_key') set('lost');
  }
  return state;
}

const NO_RIGHTS = 'Записът е променен междувременно от друг или нямаш права за него. Прочети го пак и опитай отново.';
function dbError(error, writes) {
  const text = [error.code, error.message, error.details].filter(Boolean).join(' ');
  if (/fetch|network|load failed/i.test(text)) return fail('upstream', `crm: ${text}`, writes ? 'Връзката с CRM прекъсна. Не е сигурно дали записът е станал: провери, преди да повториш.' : LOST, !writes);
  if (error.code === 'PGRST116') return fail('conflict', 'crm: no row', NO_RIGHTS);
  if (error.code === '42501' || /row-level security/i.test(text)) return fail('forbidden', `crm: ${text}`, 'Нямаш права за това в CRM.');
  if (error.code === '23505') return fail('conflict', `crm: ${text}`, 'Такъв запис вече има.');
  return fail('upstream', `crm: ${text}`, `CRM отказа: ${String(error.message ?? 'неизвестна грешка').slice(0, 200)}`);
}

/** Една заявка към базата; при изтекъл вход се подновява веднъж и се повтаря. */
async function query(build, { writes = false } = {}) {
  for (let round = 0; ; round += 1) {
    const { sb } = await session();
    const r = await build(sb);
    if (!r.error) return r;
    if (round === 0 && OLD_TOKEN.test([r.error.code, r.error.message, r.error.error].join(' '))) {
      await refresh(sb);
      continue;
    }
    throw dbError(r.error, writes);
  }
}

async function post(path, body, { signal, timeout = 60_000 } = {}) {
  for (let round = 0; ; round += 1) {
    const { sb, s } = await session();
    const stop = AbortSignal.timeout(timeout);
    let res;
    try {
      res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${s.access_token}` }, body: JSON.stringify(body), signal: signal ? AbortSignal.any([signal, stop]) : stop });
    } catch (e) {
      if (signal?.aborted) throw abortedError();
      throw fail(stop.aborted ? 'timeout' : 'upstream', `crm: ${path}`, 'CRM не отговори навреме. Не е сигурно дали действието е изпълнено: провери, преди да повториш.');
    }
    const answer = await res.json().catch(() => null);
    if (res.status === 401 && round === 0) { await refresh(sb); continue; }
    if (res.status === 401) { set('signin'); throw fail('needs_key', 'crm: 401', SIGN_IN); }
    if (res.status === 429 && (!answer?.error || answer.error === 'rate_limited')) throw fail('rate_limited', 'crm: 429', `CRM иска почивка от ${answer?.retryAfter ?? 30} секунди.`, true);
    if (!answer) throw fail('upstream', `crm: ${res.status}`, 'CRM не върна ясен отговор. Не е сигурно дали действието е изпълнено: провери, преди да повториш.');
    return answer;
  }
}

const PAGE = 1000;
async function rows(table, { columns = 'id,data,created_at,updated_at', eq, order, limit = Infinity, ilike, key = 'id' } = {}) {
  const out = [];
  while (out.length < limit) {
    const from = out.length;
    const { data } = await query((sb) => {
      let q = sb.from(table).select(columns);
      if (eq) q = q.eq(eq[0], eq[1]);
      if (ilike) q = q.ilike(ilike[0], `%${ilike[1].replace(/[\\%_]/g, '\\$&')}%`);
      q = order ? q.order(order, { ascending: false, nullsFirst: false }) : q.order(key, { ascending: true });
      if (order) q = q.order(key, { ascending: true });
      return q.range(from, from + Math.min(PAGE, limit - from) - 1);
    });
    if (!data.length) break;
    out.push(...data);
    if (data.length < 200) break; // по-малко от най-малката възможна страница: това е краят
  }
  return out;
}

const guarded = (q, guard) => Object.entries(guard ?? {}).reduce((all, [column, value]) => (value === null || value === undefined ? all : all.eq(column, value)), q);

// ---------- снимки: същата проверка и същото лого като на страницата ----------

async function photoTools() {
  await session();
  globalThis.ND ??= {
    token: async () => (await session()).s.access_token, newId, say: () => {},
    fileUrls: async (paths) => { const { data } = await query((sb) => sb.storage.from(BUCKET).createSignedUrls(paths, 600)); return Object.fromEntries(data.filter((x) => x.signedUrl).map((x) => [x.path, x.signedUrl])); },
    upload: async (path, file) => { await upload(path, file, file.type); return path; },
    removeFile: (path) => removeFiles([path]),
  };
  globalThis.NDUI ??= { esc: (s) => String(s), ic: () => '' };
  await script('/mobile/crm/nd-photo-mark.js');
  await script('/mobile/crm/crm-scan.js');
  return globalThis.NDScan;
}

const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
async function upload(path, bytes, mime) {
  const body = bytes instanceof Blob ? bytes : new Blob([bytes], { type: mime });
  await query((sb) => sb.storage.from(BUCKET).upload(path, body, { upsert: false, contentType: mime || undefined, cacheControl: '31536000' }), { writes: true });
}
const removeFiles = (paths) => query((sb) => sb.storage.from(BUCKET).remove(paths), { writes: true });
const download = async (path) => {
  const { data } = await query((sb) => sb.storage.from(BUCKET).download(path));
  return new Uint8Array(await data.arrayBuffer());
};

// ---------- изтритото, което може да се върне ----------

const trash = {
  list: () => { try { return JSON.parse(localStorage.getItem(TRASH)) ?? []; } catch { return []; } },
  get: (key) => trash.list().find((x) => x.key === key) ?? null,
  put(entry) {
    const key = `${entry.kind}-${newId()}`;
    try {
      localStorage.setItem(TRASH, JSON.stringify([{ key, ...entry }, ...trash.list()].slice(0, 50)));
    } catch {
      throw fail('invalid_state', 'crm: no room for the copy', 'Браузърът няма място за копието, с което изтритото се връща. Нищо не е изтрито.');
    }
    return key;
  },
  drop: (key) => { localStorage.setItem(TRASH, JSON.stringify(trash.list().filter((x) => x.key !== key))); },
};

const gateway = {
  now: () => new Date(), newId, trash, rows, post, upload, removeFiles, download,
  state: () => state,
  user: () => user,
  async ready() {
    if (state === 'ready' && localStorage.getItem(SESSION)) return;
    const now = await checkCrm();
    if (now === 'ready') return;
    if (now === 'denied') throw fail('forbidden', 'crm: no staff', 'Този вход няма достъп до CRM.');
    if (now === 'lost') throw fail('upstream', 'crm: lost', LOST, true);
    throw fail('needs_key', 'crm: signed out', SIGN_IN);
  },
  async row(table, id, columns = 'id,data,created_at,updated_at') { return (await query((sb) => sb.from(table).select(columns).eq('id', String(id)).maybeSingle())).data; },
  async insert(table, row) { return (await query((sb) => sb.from(table).insert(row).select('id').single(), { writes: true })).data; },
  async update(table, id, guard, values) { return (await query((sb) => guarded(sb.from(table).update(values).eq('id', String(id)), guard).select('id').single(), { writes: true })).data; },
  async remove(table, id, guard) { return (await query((sb) => guarded(sb.from(table).delete().eq('id', String(id)), guard).select('id').single(), { writes: true })).data; },
  async rpc(name, args) { return (await query((sb) => sb.rpc(name, args), { writes: true })).data; },
  async photo({ bytes, name, mime }, { exclusive }) {
    const scan = await photoTools();
    const file = await scan.watermark(new File([bytes], name, { type: mime }), { windows: !exclusive });
    if (!file?.size || !file.ndWindows?.checked) throw fail('upstream', 'crm: photo check', `Снимката „${name}“ не мина проверката за телефони и прозорци и не е качена.`);
    return { bytes: new Uint8Array(await file.arrayBuffer()), name: file.name, mime: file.type };
  },
  async protectPhoto(path) { return (await photoTools()).protectSaved(path); },
};

/** Един CRM за целия Тед: инструментите и екраните го ползват заедно. */
export const crm = createCrm(gateway);

/** Гледа входа при отваряне, при връщане в раздела и щом се влезе или излезе от CRM в друг раздел. */
export function startCrm() {
  void checkCrm();
  addEventListener('storage', (e) => { if (e.key === SESSION) void checkCrm(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && state !== 'ready') void checkCrm(); });
}
