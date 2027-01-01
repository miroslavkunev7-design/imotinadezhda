// Sound that the server does not have yet, kept in this browser so that a crash or a closed page does not lose it.
// It is private: only recorded pieces of a meeting with a given consent come here, each one goes away the moment it is sent or refused,
// all of a meeting when it is stopped or cancelled, everything at sign-out, and nothing is ever older than 24 hours. The time is not a setting.
const DB = 'kapka-sound';
const STORE = 'pieces';
export const KEEP_MS = 24 * 60 * 60 * 1000;

/**
 * Every method answers also where the browser keeps nothing (a private window, no space): then there is simply no copy.
 * @param {{idb?:()=>IDBFactory|undefined, now?:()=>number}} [o]
 * @typedef {{id:string, meeting_id:string, title:string, offset_ms:number, blob:Blob, at:number}} KeptPiece
 */
export function createSoundStore({ idb = () => globalThis.indexedDB, now = () => Date.now() } = {}) {
  let opening = null;
  const open = () => {
    opening ??= new Promise((resolve, reject) => {
      const request = idb().open(DB, 1);
      request.onupgradeneeded = () => { request.result.createObjectStore(STORE, { keyPath: 'id' }); };
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => { db.close(); opening = null; };
        resolve(db);
      };
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(new Error('blocked'));
    });
    return opening;
  };
  /** One transaction; it is done only when the browser has written it. */
  async function within(mode, work, otherwise) {
    try {
      const db = await open();
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE, mode);
        let answer;
        work(tx.objectStore(STORE), (value) => { answer = value; });
        tx.oncomplete = () => resolve(answer);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      });
    } catch {
      opening = null;
      return otherwise;
    }
  }
  const isOld = (row) => !(row.at > now() - KEEP_MS);
  const idOf = (meetingId, offset) => `${meetingId}:${offset}`;
  return {
    idOf,
    /** @returns {Promise<boolean>} is there a copy now */
    put: ({ meeting_id, title, offset_ms, blob }) => within('readwrite', (store, done) => {
      store.put({ id: idOf(meeting_id, offset_ms), meeting_id, title: title || '', offset_ms, blob, at: now() });
      done(true);
    }, false),
    remove: (id) => within('readwrite', (store) => { store.delete(id); }),
    /** All of one meeting. */
    forget: (meetingId) => within('readwrite', (store) => {
      const keys = store.getAllKeys();
      keys.onsuccess = () => { for (const key of keys.result) if (key.startsWith(`${meetingId}:`)) store.delete(key); };
    }),
    /** @returns {Promise<KeptPiece[]>} in the order they were heard; what is over 24 hours is deleted here, never returned */
    list: () => within('readwrite', (store, done) => {
      const all = store.getAll();
      all.onsuccess = () => {
        for (const row of all.result) if (isOld(row)) store.delete(row.id);
        done(all.result.filter((row) => !isOld(row)).sort((a, b) => a.offset_ms - b.offset_ms));
      };
    }, []),
    clear: () => within('readwrite', (store) => { store.clear(); }),
  };
}

/** The one of this browser. */
export const sounds = createSoundStore();
