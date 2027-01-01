// Тед без сървър: рутерът, задачите и правилата на Капка работят вътре в страницата. Екраните питат /v1/… както преди, но отговаря този файл.
import { buildAdapters, cipherFrom } from '../engine/adapters.mjs';
import { createAuth, ensureOwner } from '../engine/auth.mjs';
import { registerHookRoutes } from '../engine/http/handlers/hooks.mjs';
import { registerPublicRoutes } from '../engine/http/handlers/public.mjs';
import { createRouter } from '../engine/http/router.mjs';
import { registerRoutes } from '../engine/http/routes.mjs';
import { createJobRunner } from '../engine/jobs.mjs';
import { createServices } from '../engine/services.mjs';
import { openDb, openStore, metaOf } from './ted-store.js';
import { createOnyxModel, createOnyxStt, createOnyxTranslate, createOnyxWeb, onyxShell } from './onyx.js';
import { crm } from './crm.js';
import { createSimCloud } from '../engine/computers/cloud-sim.mjs';

const OWNER = 'usr_local';
const TICK_MS = 60_000;

const b64 = (n) => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(n))));

const CLAIMS = 'ted-claims';
const CLAIM_MS = 2 * 60_000; // само колкото изпълнението да се запише като започнато
const DONE_MS = 7 * 86_400_000;
/** Името на раздела остава същото след презареждане. Копие на раздел взима и него, затова всеки държи името си заключено, докато е отворен. */
const TAB = (async () => {
  const fresh = crypto.randomUUID();
  let id = fresh;
  try { id = sessionStorage.getItem('ted-tab') ?? fresh; } catch { /* без памет за раздела */ }
  const hold = (name) => new Promise((done) => {
    void navigator.locks.request(`ted-tab-${name}`, { ifAvailable: true }, (lock) => { done(Boolean(lock)); return lock ? new Promise(() => {}) : undefined; }).catch(() => done(true));
  });
  if (navigator.locks && !(await hold(id))) { id = fresh; await hold(id); }
  try { sessionStorage.setItem('ted-tab', id); } catch { /* същото */ }
  return id;
})();
/**
 * Кой раздел взима това изпълнение на графика. След прекъсване друг може да го довърши, когато минат две минути. Започнатото не се започва втори път.
 * @param {string} key @param {boolean} [started] изпълнението вече е записано @param {number} [keep] колко дълго да се помни @returns {Promise<'mine'|'busy'|'done'>}
 */
export async function claim(key, started = false, keep = DONE_MS) {
  const tab = await TAB;
  const take = () => {
    try {
      const now = Date.now();
      const all = Object.fromEntries(Object.entries(JSON.parse(localStorage.getItem(CLAIMS)) ?? {}).filter(([, v]) => (v.done ? now < (v.until ?? v.at + DONE_MS) : now - v.at < CLAIM_MS)).slice(-3000));
      if (!started && all[key]?.done) return 'done';
      if (!started && all[key] && all[key].tab !== tab) return 'busy';
      delete all[key]; // най-новите стоят накрая
      all[key] = { tab, at: now, ...(started && { done: true, until: now + keep }) };
      localStorage.setItem(CLAIMS, JSON.stringify(all));
    } catch { /* без памет в браузъра няма и втори раздел със същите данни */ }
    return 'mine';
  };
  return navigator.locks ? navigator.locks.request('ted-claims', take) : take();
}

/** @param {{dbName?:string}} [o] */
export async function startHost({ dbName } = {}) {
  let db = null;
  try {
    db = await openDb(dbName);
  } catch (e) {
    console.warn('IndexedDB', e);
  }
  let pump = () => {};
  const store = await openStore({ db, kick: () => pump() });
  const origin = location.origin && location.origin !== 'null' ? location.origin : 'https://ted.local';
  const env = { KAPKA_SECRET_KEY: await metaOf(db, 'secret_key', () => b64(32)), KAPKA_OFFLINE: '1', KAPKA_PUBLIC_URL: origin };
  // самата страница не говори с никой друг: моделът, страниците, командите и речта минават през Onyx 7.3
  const noNet = async () => { throw new TypeError('no network in this page'); };
  let touched = false;
  for (const type of ['pointerdown', 'keydown']) addEventListener(type, () => { touched = true; pump(); }, { capture: true, once: true });
  const web = createOnyxWeb();
  const adapters = buildAdapters({
    env, store, cipher: cipherFrom(env), fetch: noNet, resolve: async () => [],
    overrides: { model: createOnyxModel({ mayAsk: () => touched }), web, stt: createOnyxStt(), translate: createOnyxTranslate(), crm, claim, cloud: createSimCloud({ store, web, shell: onyxShell }) },
  });
  const auth = createAuth({ store, mode: 'local', fetch: noNet, cipher: cipherFrom(env) });
  await ensureOwner(store.forUser(OWNER));
  const log = (line) => console.error(line);
  const servicesFor = (userId, more = {}) => createServices({ store, userId, env, adapters, ...more });
  const runner = createJobRunner({ store, services: (userId, opts = {}) => servicesFor(userId, { signal: opts.signal }), log });

  const working = new Set();
  let asked = false;
  pump = () => {
    if (asked || !touched) return; // чакащата работа тръгва с първото докосване: тогава е ясно, че има кой да я гледа
    asked = true;
    setTimeout(() => {
      asked = false;
      if (working.size >= 3) return;
      const work = runner.runOnce('page', { limit: 1 }).catch(log).finally(() => { working.delete(work); });
      working.add(work);
    }, 0);
  };
  const tick = () => runner.enqueueDue(new Date().toISOString()).catch(log);
  setInterval(pump, 1000);
  setInterval(tick, TICK_MS);

  const router = createRouter();
  registerRoutes(router);
  registerPublicRoutes(router);
  registerHookRoutes(router);

  let token = null;
  const getToken = async () => (token ??= (await auth.issue(OWNER, 'session', { label: 'Тед в Onyx' })).token);
  const native = globalThis.fetch.bind(globalThis);
  globalThis.fetch = async (input, init) => {
    const url = new URL(typeof input === 'string' ? input : input.url ?? String(input), document.baseURI);
    if (!url.pathname.startsWith('/v1/')) return native(input, init);
    const { credentials: _c, cache: _k, referrerPolicy: _r, keepalive: _a, ...rest } = init ?? {};
    const res = await router.handle(new Request(new URL(url.pathname + url.search, origin), rest), { store, adapters, auth, servicesFor, env, ip: '127.0.0.1', log });
    if (res.status === 401) token = null;
    return res;
  };
  void tick();
  pump();
  /** Кое вече е пренесено, пазено в същата база. */
  const marks = async (key) => {
    const done = new Set(await metaOf(db, key, () => []));
    return { done, async mark(one) {
      done.add(one);
      await new Promise((ok, no) => {
        const tx = db.transaction('meta', 'readwrite');
        tx.objectStore('meta').put([...done], key);
        tx.oncomplete = ok;
        tx.onabort = tx.onerror = () => no(tx.error);
      });
    } };
  };
  return { getToken, store, owner: store.forUser(OWNER), marks, adapters, auth, saved: Boolean(db), db };
}
