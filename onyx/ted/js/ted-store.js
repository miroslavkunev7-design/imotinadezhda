// Паметта на Тед в браузъра: същият двигател като в сървъра, а всяка промяна отива в IndexedDB, преди отговорът да излезе.
import { createEngine } from '../engine/store/memory-store.mjs';

const wrap = (req) => new Promise((ok, no) => { req.onsuccess = () => ok(req.result); req.onerror = () => no(req.error); });
const doneOf = (tx) => new Promise((ok, no) => { tx.oncomplete = () => ok(); tx.onerror = () => no(tx.error); tx.onabort = () => no(tx.error || new Error('aborted')); });

export async function openDb(name = 'ted-kapka') {
  const req = indexedDB.open(name, 1);
  req.onupgradeneeded = () => {
    for (const s of ['rows', 'events', 'blobs', 'meta']) if (!req.result.objectStoreNames.contains(s)) req.result.createObjectStore(s);
  };
  return wrap(req);
}

async function readAll(db, name) {
  const s = db.transaction(name).objectStore(name);
  const [keys, values] = await Promise.all([wrap(s.getAllKeys()), wrap(s.getAll())]);
  return keys.map((k, i) => [k, values[i]]);
}

/** @param {{db:IDBDatabase|null, kick?:() => void, onChange?:() => void}} o  without a database everything lives until the page is closed */
export async function openStore({ db, kick, onChange }) {
  let next = null;
  let writing = null;
  let broken = null;
  const ram = new Map();
  const apply = (tx, [what, a, b, c, d]) => {
    if (what === 'p') tx.objectStore('rows').put([c, d], [a, b]);
    else if (what === 'd') tx.objectStore('rows').delete([a, b]);
    else if (what === 'e') tx.objectStore('events').put(a, a.seq);
    else if (what === 'x') for (const seq of b) tx.objectStore('events').delete(seq);
    else if (what === 'r') tx.objectStore('meta').put(a, 'reserved');
  };
  async function run() {
    await null; // промените от един и същи миг отиват заедно
    while (next && !broken) {
      const batch = writing = next;
      next = null;
      try {
        const tx = db.transaction(['rows', 'events', 'meta'], 'readwrite');
        const finished = doneOf(tx);
        for (const change of batch.changes) apply(tx, change);
        await finished;
        batch.resolve();
        onChange?.();
      } catch (e) {
        broken = e;
        batch.reject(e);
        next?.reject(e);
      } finally {
        writing = null;
      }
    }
    pump = null;
  }
  let pump = null;
  const engine = createEngine({
    kind: db ? 'file' : 'memory', kick,
    persist(changes) {
      if (!db) return;
      if (broken) throw broken;
      if (!next) {
        next = { changes: [], ...Promise.withResolvers() };
        next.promise.catch(() => {});
      }
      next.changes.push(...structuredClone(changes));
      pump ??= run();
    },
    settled: () => next?.promise ?? writing?.promise,
    health: () => ({ ok: !broken }),
    close: async () => { await (next?.promise ?? writing?.promise); },
    blobs: {
      put: async (key, bytes) => {
        const k = key.join('/');
        if (!db) return void ram.set(k, bytes.slice());
        const tx = db.transaction('blobs', 'readwrite');
        tx.objectStore('blobs').put(bytes.slice(), k);
        await doneOf(tx);
        onChange?.();
      },
      get: async (key) => (db ? (await wrap(db.transaction('blobs').objectStore('blobs').get(key.join('/')))) ?? null : ram.get(key.join('/'))?.slice() ?? null),
      remove: async (key) => {
        if (!db) return void ram.delete(key.join('/'));
        const tx = db.transaction('blobs', 'readwrite');
        tx.objectStore('blobs').delete(key.join('/'));
        await doneOf(tx);
      },
    },
  });
  if (db) {
    for (const [[collection, key], [n, row]] of await readAll(db, 'rows')) engine.load.apply(['p', collection, key, n, row]);
    for (const [, row] of await readAll(db, 'events')) engine.load.apply(['e', row]);
    const reserved = await wrap(db.transaction('meta').objectStore('meta').get('reserved'));
    if (reserved) engine.load.apply(['r', reserved]);
  }
  engine.load.finish();
  return engine.store;
}

export async function metaOf(db, key, make) {
  if (!db) return make();
  const old = await wrap(db.transaction('meta').objectStore('meta').get(key));
  if (old !== undefined) return old;
  const value = await make();
  const tx = db.transaction('meta', 'readwrite');
  tx.objectStore('meta').put(value, key);
  await doneOf(tx);
  return value;
}
