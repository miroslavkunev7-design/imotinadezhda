// The store in RAM. createEngine is the whole behaviour, synchronous inside; file-store.mjs adds a journal to the same engine.
import { KapkaError } from '../errors.mjs';
import { TRANSIENT } from '../events.mjs';
import { addMs, nowIso } from '../time.mjs';
import {
  COLLECTIONS, COLUMNS, SEARCH_COLUMN, UNIQUE, assertCollection, assertFileId, assertRowCollection, assertSearchable, assertUpdatable, assertUserId,
  checkEvent, checkLease, checkLimit, checkUsage, compareValues, conditionsOf, emptyUsage, isDue, isKey, isPlainObject, keyColumn, makeCursor, matcher, normalizeRow,
  ownerColumn, planQuery, planRemoval, prepareFinish, prepareInsert, prepareJob, preparePatch, safeKick, searchScore, searchTerms, tieDirection, toEvent,
} from './store.mjs';

const EVENT_BLOCK = 1000;
const DAY = 86400000;
const missing = (collection, id) => new KapkaError('not_found', `no row ${String(id)} in ${collection}`);

/** Thrown inside a batch when an `expect` does not match; never leaves this file. */
const MISMATCH = Symbol('mismatch');

/**
 * One change of the data, always absolute, so applying it twice gives the same result:
 * ['p', collection, key, n, row] put · ['d', collection, key] delete · ['e', row] event · ['x', userId, seqs] events deleted · ['r', number] event numbers reserved up to here.
 * @typedef {unknown[]} Change
 */

/**
 * @param {{kind:'memory'|'file', kick?:() => void, blobs:{put:Function, get:Function, remove:Function},
 *   persist?:(changes:Change[]) => void, settled?:() => Promise<void>|undefined, health?:() => object, close?:() => Promise<void>}} opts
 *   `persist` gets the changes of one finished operation; `settled` resolves when everything handed over so far is on disk. No result leaves before that.
 * @returns {{store:import('./store.mjs').Store, load:{apply:(c:Change) => void, finish:() => void}, snapshot:(collection:string) => string, reserved:() => number}}
 */
export function createEngine(opts) {
  /** n = place in the order of insertion. @type {Map<string, {rows:Map<string, {n:number, row:object}>, unique:Array<{def:object, keys:Map<string,string>}>}>} */
  const tables = new Map();
  for (const name of COLLECTIONS) {
    if (name !== 'events') tables.set(name, { rows: new Map(), unique: (UNIQUE[name] ?? []).map((def) => ({ def, keys: new Map() })) });
  }
  /** Events of each user, oldest first. @type {Map<string, object[]>} */
  const events = new Map();
  let nextN = 1;
  let lastSeq = 0;
  let reservedSeq = 0;
  /** @type {{changes:Change[], undo:Array<() => void>}|null} */
  let tx = null;

  // ----- changes -----

  function uniqueKey(def, row) {
    if (def.when && row[def.when[0]] !== def.when[1]) return null;
    const values = def.columns.map((c) => row[c]);
    return values.includes(null) ? null : JSON.stringify(values);
  }

  function putRow(collection, key, n, row) {
    const table = tables.get(collection);
    const before = table.rows.get(key);
    const moves = table.unique.map(({ def, keys }) => ({ keys, def, from: before ? uniqueKey(def, before.row) : null, to: uniqueKey(def, row) }));
    for (const { def, keys, to } of moves) {
      if (to !== null && keys.has(to) && keys.get(to) !== key) {
        throw new KapkaError('conflict', `duplicate in ${collection} (${def.columns.join(', ')})`, { details: { collection, columns: def.columns } });
      }
    }
    const rec = { n, row };
    table.rows.set(key, rec);
    for (const { keys, from, to } of moves) {
      if (from !== null) keys.delete(from);
      if (to !== null) keys.set(to, key);
    }
    tx.undo.push(() => {
      if (before) table.rows.set(key, before);
      else table.rows.delete(key);
      for (const { keys, to } of moves) if (to !== null) keys.delete(to);
      for (const { keys, from } of moves) if (from !== null) keys.set(from, key);
    });
    tx.changes.push(['p', collection, key, n, row]);
  }

  function deleteRow(collection, key) {
    const table = tables.get(collection);
    const before = table.rows.get(key);
    table.rows.delete(key);
    const freed = table.unique.map(({ def, keys }) => ({ keys, from: uniqueKey(def, before.row) })).filter((m) => m.from !== null);
    for (const { keys, from } of freed) keys.delete(from);
    tx.undo.push(() => {
      table.rows.set(key, before);
      for (const { keys, from } of freed) keys.set(from, key);
    });
    tx.changes.push(['d', collection, key]);
  }

  /** Runs `fn` completely or not at all. */
  function transaction(fn) {
    tx = { changes: [], undo: [] };
    const { changes, undo } = tx;
    try {
      const out = fn();
      tx = null;
      if (changes.length) opts.persist?.(changes);
      return out;
    } catch (e) {
      for (const back of undo.reverse()) back();
      tx = null;
      throw e;
    }
  }

  /** The one way out: the answer (also "no" and errors) leaves only when all it was based on is on disk. */
  async function answer(fn) {
    let out;
    let error;
    try {
      out = transaction(fn);
    } catch (e) {
      error = e;
    }
    await opts.settled?.();
    if (error) throw error;
    return out;
  }

  // ----- reading -----

  const keyOf = (collection, userId, id) => (collection === 'usage_daily' ? `${userId}/${id}` : id);

  /** @returns {{n:number, row:object}|null} only a row of this user */
  function own(collection, userId, id) {
    if (!isKey(id)) return null;
    const rec = tables.get(collection).rows.get(id);
    return rec && rec.row[ownerColumn(collection)] === userId ? rec : null;
  }

  function* recordsOf(collection, userId) {
    if (collection === 'events') {
      for (const row of events.get(userId) ?? []) yield { n: row.seq, row };
      return;
    }
    const owner = ownerColumn(collection);
    for (const rec of tables.get(collection).rows.values()) if (rec.row[owner] === userId) yield rec;
  }

  function select(collection, userId, conditions) {
    const test = matcher(conditions);
    return [...recordsOf(collection, userId)].filter((rec) => test(rec.row));
  }

  function page(collection, userId, query) {
    const { conditions, order, limit, after } = planQuery(collection, query);
    const direction = tieDirection(order);
    const valuesOf = (rec) => order.map(([c]) => rec.row[c]);
    let found = select(collection, userId, conditions).map((rec) => ({ rec, values: valuesOf(rec) }));
    const compare = (a, b) => compareValues(order, a.values, b.values) || (a.rec.n - b.rec.n) * direction;
    if (after) {
      if (typeof after.tie !== 'number') throw new KapkaError('bad_request', 'the cursor does not belong to this store');
      const last = { values: after.values, rec: { n: after.tie } };
      found = found.filter((x) => compare(x, last) > 0);
    }
    found.sort(compare);
    const rows = found.slice(0, limit).map((x) => x.rec);
    return {
      items: rows.map((rec) => structuredClone(rec.row)),
      next_cursor: found.length > limit ? makeCursor(order, rows.at(-1).row, rows.at(-1).n) : null,
    };
  }

  // ----- writing (inside a transaction) -----

  function insert(collection, userId, input) {
    const row = prepareInsert(collection, input, userId, collection === 'files' ? { storage: 'local' } : {});
    const key = row[keyColumn(collection)];
    if (tables.get(collection).rows.has(key)) throw new KapkaError('conflict', `${collection}: this id exists already`, { details: { collection, columns: [keyColumn(collection)] } });
    putRow(collection, key, nextN++, row);
    return row;
  }

  /** @returns {object|null} null = no such row, or `expect` does not match */
  function update(collection, userId, id, patch, expect) {
    const clean = preparePatch(collection, patch, userId, id);
    const conditions = expect === undefined ? [] : conditionsOf(collection, expect);
    const rec = own(collection, userId, id);
    if (!rec || !matcher(conditions)(rec.row)) return null;
    const row = { ...rec.row, ...clean };
    putRow(collection, id, rec.n, row);
    return row;
  }

  function remove(collection, userId, id) {
    assertRowCollection(collection);
    if (!own(collection, userId, id)) return false;
    deleteRow(collection, id);
    return true;
  }

  function enqueue(userId, job) {
    const row = prepareJob(job, userId);
    const queued = tables.get('jobs').unique[0];
    const key = uniqueKey(queued.def, row);
    if (key !== null && queued.keys.has(key)) return null;
    putRow('jobs', row.id, nextN++, row);
    return row;
  }

  function runOp(userId, op) {
    switch (op?.op) {
      case 'insert':
        return insert(op.collection, userId, op.row);
      case 'update': {
        const row = update(op.collection, userId, op.id, op.patch, op.expect);
        if (row) return row;
        if (op.expect === undefined) throw missing(op.collection, op.id);
        throw MISMATCH;
      }
      case 'remove':
        remove(op.collection, userId, op.id);
        return null;
      case 'enqueue':
        return enqueue(userId, op.job);
      default:
        throw new KapkaError('bad_request', `unknown batch operation: ${String(op?.op)}`);
    }
  }

  function emit(userId, type, data, transient) {
    const row = { seq: 0, user_id: userId, type, data: checkEvent(type, data), transient: transient ?? TRANSIENT.has(type), created_at: nowIso() };
    if (typeof row.transient !== 'boolean') throw new KapkaError('bad_request', 'transient must be true or false');
    row.seq = ++lastSeq; // a number is never given back, also when the operation fails later
    if (lastSeq > reservedSeq) {
      reservedSeq = lastSeq + EVENT_BLOCK - 1;
      tx.changes.push(['r', reservedSeq]);
    }
    let list = events.get(userId);
    if (!list) events.set(userId, list = []);
    list.push(row);
    tx.changes.push(['e', row]);
    return row;
  }

  function removeEvents(userId, conditions) {
    const test = matcher(conditions);
    const before = events.get(userId) ?? [];
    const gone = before.filter(test);
    if (gone.length) {
      const dead = new Set(gone);
      events.set(userId, before.filter((row) => !dead.has(row)));
      tx.changes.push(['x', userId, gone.map((row) => row.seq)]);
    }
    return gone.length;
  }

  // ----- one user -----

  /** @param {string} userId @returns {import('./store.mjs').UserStore} */
  function forUser(userId) {
    assertUserId(userId);
    const blobKey = (fileId) => {
      assertFileId(fileId);
      return [userId, fileId];
    };
    return Object.freeze({
      userId,
      get: (collection, id) => answer(() => {
        assertRowCollection(collection);
        return structuredClone(own(collection, userId, id)?.row ?? null);
      }),
      list: (collection, query) => answer(() => page(collection, userId, query)),
      findOne: (collection, query) => answer(() => page(collection, userId, { ...query, limit: 1 }).items[0] ?? null),
      insert: (collection, row) => answer(() => structuredClone(insert(collection, userId, row))),
      update: (collection, id, patch) => answer(() => {
        const row = update(collection, userId, id, patch);
        if (!row) throw missing(collection, id);
        return structuredClone(row);
      }),
      updateIf: (collection, id, patch, expect) => answer(() => {
        if (!isPlainObject(expect)) throw new KapkaError('bad_request', 'updateIf needs expect');
        return structuredClone(update(collection, userId, id, patch, expect));
      }),
      remove: (collection, id) => answer(() => remove(collection, userId, id)),
      removeWhere: (collection, query) => answer(() => {
        const conditions = planRemoval(collection, query);
        if (collection === 'events') return removeEvents(userId, conditions);
        const found = select(collection, userId, conditions);
        for (const { row } of found) deleteRow(collection, keyOf(collection, userId, row[keyColumn(collection)]));
        return found.length;
      }),
      count: (collection, query) => answer(() => {
        assertCollection(collection);
        return select(collection, userId, conditionsOf(collection, query?.where)).length;
      }),
      async batch(ops) {
        const result = await answer(() => {
          if (!Array.isArray(ops)) throw new KapkaError('bad_request', 'a batch is a list of operations');
          try {
            return transactionInside(() => ({ ok: true, rows: ops.map((op) => structuredClone(runOp(userId, op))) }));
          } catch (e) {
            if (e === MISMATCH) return { ok: false, rows: [] };
            throw e;
          }
        });
        if (result.ok && ops.some((op, i) => op.op === 'enqueue' && isDue(result.rows[i]))) safeKick(opts.kick);
        return result;
      },
      search: (collection, text, { limit, where } = {}) => answer(() => {
        assertSearchable(collection);
        const terms = searchTerms(text);
        const max = checkLimit(limit, 20);
        const conditions = conditionsOf(collection, where);
        if (!terms.length) return [];
        return select(collection, userId, conditions)
          .map(({ n, row }) => ({ n, id: row.id, at: row.created_at, score: searchScore(terms, row[SEARCH_COLUMN[collection]] ?? '') }))
          .filter((x) => x.score > 0)
          .sort((a, b) => b.score - a.score || (a.at < b.at ? 1 : a.at > b.at ? -1 : b.n - a.n))
          .slice(0, max)
          .map(({ id, score }) => ({ id, score }));
      }),
      nextSeq: (conversationId) => answer(() => {
        const rec = own('conversations', userId, conversationId);
        if (!rec) throw missing('conversations', conversationId);
        const row = { ...rec.row, last_seq: rec.row.last_seq + 1, updated_at: nowIso() };
        putRow('conversations', conversationId, rec.n, row);
        return row.last_seq;
      }),
      bumpUsage: (day, delta) => answer(() => {
        const add = checkUsage(day, delta);
        const key = keyOf('usage_daily', userId, day);
        const rec = tables.get('usage_daily').rows.get(key);
        const row = rec ? { ...rec.row, updated_at: nowIso() } : emptyUsage(userId, day);
        for (const [name, v] of Object.entries(add)) row[name] += v;
        putRow('usage_daily', key, rec?.n ?? nextN++, row);
        return structuredClone(row);
      }),
      async enqueue(job) {
        const row = await answer(() => structuredClone(enqueue(userId, job)));
        if (isDue(row)) safeKick(opts.kick);
        return row;
      },
      emit: (type, data, transient) => answer(() => structuredClone(toEvent(emit(userId, type, data, transient)))),
      eventsAfter: (afterSeq, limit) => answer(() => {
        if (!Number.isFinite(afterSeq)) throw new KapkaError('bad_request', 'afterSeq must be a number');
        const list = events.get(userId) ?? [];
        let low = 0;
        for (let high = list.length; low < high;) {
          const middle = (low + high) >> 1;
          if (list[middle].seq > afterSeq) high = middle;
          else low = middle + 1;
        }
        return list.slice(low, low + checkLimit(limit, 500)).map((row) => structuredClone(toEvent(row)));
      }),
      eventRange: () => answer(() => {
        const list = events.get(userId) ?? [];
        return { oldest: list[0]?.seq ?? null, newest: list.at(-1)?.seq ?? 0 };
      }),
      async putBlob(fileId, bytes, mime) {
        const key = blobKey(fileId);
        if (!(bytes instanceof Uint8Array)) throw new KapkaError('bad_request', 'a blob must be a Uint8Array');
        await opts.settled?.();
        await opts.blobs.put(key, bytes, mime);
      },
      async getBlob(fileId) {
        const key = blobKey(fileId);
        await opts.settled?.();
        return opts.blobs.get(key);
      },
      async deleteBlob(fileId) {
        const key = blobKey(fileId);
        await opts.settled?.();
        await opts.blobs.remove(key);
      },
    });
  }

  /** A part of the running operation that can be undone alone (a batch whose expect fails still answers normally). */
  function transactionInside(fn) {
    const changes = tx.changes.length;
    const undo = tx.undo.length;
    try {
      return fn();
    } catch (e) {
      for (const back of tx.undo.splice(undo).reverse()) back();
      tx.changes.length = changes;
      throw e;
    }
  }

  // ----- all users -----

  /** The one row that fits; none when it is not clear whose it is. */
  function lookup(collection, test) {
    const found = [];
    for (const { row } of tables.get(collection).rows.values()) if (test(row)) found.push(row);
    return found.length === 1 ? { user_id: found[0].user_id, row: structuredClone(found[0]) } : null;
  }
  const lookupBy = (collection, key, test) => answer(() => (isKey(key) ? lookup(collection, test) : null));

  /** @type {import('./store.mjs').SystemStore} */
  const system = Object.freeze({
    findToken: (hash) => lookupBy('auth_tokens', hash, (row) => row.token_hash === hash),
    findShare: (hash) => lookupBy('page_shares', hash, (row) => row.token_hash === hash),
    findChannel: (id) => lookupBy('channels', id, (row) => row.id === id),
    findChannelByState: (hash) => lookupBy('channels', hash, (row) => row.install_state === hash),
    findOwnerIdentity: (kind, externalId, tenant = '') => lookupBy('channel_identities', externalId,
      (row) => row.role === 'owner' && row.kind === kind && row.external_id === externalId && row.tenant === tenant),
    findChannelByAddress: (kind, address) => lookupBy('channels', address, (row) => row.kind === kind && row.address?.toLowerCase() === address.toLowerCase()),
    findConnectionByState: (hash) => lookupBy('connections', hash, (row) => row.oauth_state === hash),
    findPairing: (hash) => lookupBy('computers', hash, (row) => row.pairing?.code_hash === hash),
    listDueUsers: (now) => answer(() => {
      const at = checkTime(now);
      return dueUsers(at);
    }),
  });

  function checkTime(iso) {
    if (typeof iso !== 'string' || Number.isNaN(Date.parse(iso))) throw new KapkaError('bad_request', 'a time is needed');
    return new Date(iso).toISOString();
  }

  /** Asking for one user too many costs nothing, one too few loses work. */
  function dueUsers(now) {
    const due = new Set();
    const rows = (name) => Array.from(tables.get(name).rows.values(), (rec) => rec.row);
    const past = (t) => t !== null && t <= now;
    const mark = (name, test) => { for (const row of rows(name)) if (!due.has(row.user_id) && test(row)) due.add(row.user_id); };

    mark('schedules', (s) => s.status === 'active' && (past(s.next_run_at) || s.trigger?.kind === 'event'));
    mark('followups', (f) => f.status === 'pending' && past(f.due_at));
    mark('approvals', (a) => a.status === 'pending' && past(a.expires_at));
    mark('signin_requests', (r) => ['pending', 'filling'].includes(r.status) && past(r.expires_at));
    mark('computers', (c) => c.kind === 'cloud' && ['starting', 'ready', 'busy'].includes(c.status));

    const covered = new Set();
    const lastJob = new Map(); // `<user>/<kind>` → time
    const newest = (key, t) => { if (!(lastJob.get(key) > t)) lastJob.set(key, t); };
    for (const job of rows('jobs')) {
      if (job.kind === 'run_step' && (job.status === 'queued' || job.status === 'leased')) covered.add(job.ref_id);
      newest(`${job.user_id}/${job.kind}`, job.created_at);
    }
    for (const run of rows('runs')) if (run.kind === 'proactive') newest(`${run.user_id}/proactive_check`, run.created_at);
    mark('runs', (r) => !covered.has(r.id) && (r.status === 'running' || (r.status === 'sleeping' && past(r.wake_at))
      || (r.status === 'queued' && tables.get('conversations').rows.get(r.conversation_id)?.row.active_run_id === r.id)));

    const calendars = new Set(rows('connections')
      .filter((c) => c.enabled && c.status === 'connected' && ['google_calendar', 'outlook_calendar', 'sim_calendar', 'mcp'].includes(c.provider)).map((c) => c.user_id));
    const older = (key, ms) => !lastJob.has(key) || lastJob.get(key) <= addMs(now, -ms);
    mark('agents', (agent) => {
      const own = tables.get('settings').rows.get(agent.user_id)?.row;
      const features = { ...COLUMNS.settings.features.default, ...own?.features };
      return older(`${agent.user_id}/retention_sweep`, DAY)
        || (agent.state === 'active' && features.proactive && older(`${agent.user_id}/proactive_check`, features.proactive_interval_minutes * 60000))
        || (features.meeting_reminders && calendars.has(agent.user_id))
        || own?.notifications.digest === 'daily';
    });
    return [...due].sort();
  }

  /** @returns {{n:number, row:Job}|null} the job while this worker holds it */
  function held(jobId, workerId) {
    const rec = tables.get('jobs').rows.get(jobId);
    return rec && rec.row.status === 'leased' && rec.row.leased_by === workerId ? rec : null;
  }

  /** @type {import('./store.mjs').Store} */
  const store = Object.freeze({
    forUser,
    system,
    claimJobs: (workerId, limit, leaseSeconds) => answer(() => {
      checkLease(workerId, leaseSeconds);
      const max = checkLimit(limit, 1, 100);
      const now = nowIso();
      const free = [...tables.get('jobs').rows.values()]
        .filter(({ row }) => (row.status === 'queued' && row.run_at <= now) || (row.status === 'leased' && row.lease_until <= now))
        .sort((a, b) => (a.row.run_at < b.row.run_at ? -1 : a.row.run_at > b.row.run_at ? 1 : a.n - b.n));
      return free.slice(0, max).map(({ n, row }) => {
        const mine = { ...row, status: 'leased', leased_by: workerId, lease_until: addMs(now, leaseSeconds * 1000), updated_at: now };
        putRow('jobs', row.id, n, mine);
        return structuredClone(mine);
      });
    }),
    extendLease: (jobId, workerId, seconds) => answer(() => {
      checkLease(workerId, seconds);
      const rec = held(jobId, workerId);
      if (!rec) return false;
      const now = nowIso();
      putRow('jobs', jobId, rec.n, { ...rec.row, lease_until: addMs(now, seconds * 1000), updated_at: now });
      return true;
    }),
    finishJob: (jobId, workerId, patch) => answer(() => {
      checkLease(workerId, 1);
      const clean = prepareFinish(patch, jobId);
      const rec = held(jobId, workerId);
      if (!rec) return false;
      const row = { ...rec.row, ...clean };
      const queued = tables.get('jobs').unique[0];
      const key = uniqueKey(queued.def, row);
      if (key !== null && queued.keys.has(key)) row.status = 'done'; // its twin is waiting already
      putRow('jobs', jobId, rec.n, row);
      return true;
    }),
    health: async () => ({ ok: true, kind: opts.kind, ...opts.health?.() }),
    close: async () => { await opts.close?.(); },
  });

  // ----- for the file store -----

  /** While loading, events sit here by number, so that a change that is read twice counts once. */
  const loading = new Map();
  const load = {
    apply(change) {
      const [what, a, b, c, d] = change;
      if (what === 'p') tables.get(a)?.rows.set(b, { n: c, row: normalizeRow(a, d) });
      else if (what === 'd') tables.get(a)?.rows.delete(b);
      else if (what === 'e') loading.set(a.seq, normalizeRow('events', a));
      else if (what === 'x') for (const seq of b) loading.delete(seq);
      else if (what === 'r') reservedSeq = Math.max(reservedSeq, a);
      else throw new KapkaError('internal', `unknown change in the journal: ${String(what)}`);
    },
    /** Puts the events in order and builds the unique indexes. */
    finish() {
      for (const row of [...loading.values()].sort((a, b) => a.seq - b.seq)) {
        if (!events.has(row.user_id)) events.set(row.user_id, []);
        events.get(row.user_id).push(row);
        lastSeq = row.seq;
      }
      loading.clear();
      lastSeq = reservedSeq = Math.max(lastSeq, reservedSeq); // everything that was reserved counts as used
      for (const { rows, unique } of tables.values()) {
        for (const [key, { n, row }] of rows) {
          nextN = Math.max(nextN, n + 1);
          for (const { def, keys } of unique) {
            const u = uniqueKey(def, row);
            if (u !== null) keys.set(u, key);
          }
        }
      }
    },
  };

  /** One change per line, the same form as in the journal. @param {string} collection */
  function snapshot(collection) {
    const lines = [];
    if (collection === 'events') for (const list of events.values()) for (const row of list) lines.push(JSON.stringify(['e', row]));
    else for (const [key, { n, row }] of tables.get(collection).rows) lines.push(JSON.stringify(['p', collection, key, n, row]));
    return lines.length ? `${lines.join('\n')}\n` : '';
  }

  return { store, load, snapshot, reserved: () => reservedSeq };
}

// memory-store.mjs — in-RAM, for tests and the demo. Deterministic ordering (insertion, then order[]).
/** @param {{kick?:() => void}} [opts] @returns {import('./store.mjs').Store} */
export function createMemoryStore(opts = {}) {
  /** @type {Map<string, Uint8Array>} */
  const blobs = new Map();
  const name = (key) => key.join('/');
  return createEngine({
    kind: 'memory',
    kick: opts.kick,
    blobs: {
      put: async (key, bytes) => { blobs.set(name(key), bytes.slice()); },
      get: async (key) => blobs.get(name(key))?.slice() ?? null,
      remove: async (key) => { blobs.delete(name(key)); },
    },
  }).store;
}
