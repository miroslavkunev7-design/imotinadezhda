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
import { createSimCloud } from '../engine/computers/cloud-sim.mjs';

const OWNER = 'usr_local';
const TICK_MS = 60_000;

const b64 = (n) => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(n))));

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
    overrides: { model: createOnyxModel({ mayAsk: () => touched }), web, stt: createOnyxStt(), translate: createOnyxTranslate(), cloud: createSimCloud({ store, web, shell: onyxShell }) },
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
