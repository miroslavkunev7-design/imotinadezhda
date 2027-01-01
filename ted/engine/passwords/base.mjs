// What every password manager adapter follows, and the two small rules they share: the exact site, and a name nobody can use.

/** @typedef {{vault_ref:string, title:string, username_hint:string}} VaultItem */
/** @typedef {Object} PasswordAdapter
 * @property {() => import('../types.mjs').AdapterStatus} status
 * @property {(origin:string) => Promise<VaultItem[]>} find   exact host match
 * @property {(vault_ref:string, origin:string) => Promise<{username:string, password:string, code?:string}>} reveal   called only from signin.fill, after the owner picked the item; checks the site again
 * @property {() => Promise<Array<{id:string, name:string}>>} [vaults]   what the key opens; also the proof that the manager answers
 * @property {(login:{origin:string, username:string, password:string}) => Promise<'saved'|'exists'>} [save]   only when the owner has ticked it in the private form
 */

/**
 * The manager the owner has connected from the screen goes before the one from the settings of the server.
 * @param {{connections:() => {withPasswords:Function}, fallback:PasswordAdapter}} deps `connections` is asked late: the services know each other only when all are made
 */
export function createOwnerPasswords({ connections, fallback }) {
  const run = async (work) => {
    const own = await connections()?.withPasswords?.(work);
    return own ? own.value : work(fallback);
  };
  return Object.freeze({
    status: () => fallback.status(),
    find: (origin) => run((p) => p.find(origin)),
    reveal: (ref, origin) => run((p) => p.reveal(ref, origin)),
    /** Whether a new login can be kept there. A simulation keeps nothing. @returns {Promise<boolean>} */
    canSave: () => run(async (p) => Boolean(p.save) && p.status().status === 'работи').catch(() => false),
    save: (login) => run((p) => p.save(login)),
  });
}

/** Whether an address saved in an item is exactly the site of `origin`: the same host and port. "login.bank.bg" and "bank.bg" are two sites; a saved http address stands for the same host.
 * @param {unknown} saved @param {string} origin https @returns {boolean} */
export function sameSite(saved, origin) {
  if (typeof saved !== 'string' || !URL.canParse(origin)) return false;
  const text = saved.trim();
  const full = /^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`;
  if (!text || !URL.canParse(full)) return false;
  const [a, b] = [new URL(full), new URL(origin)];
  return ['http:', 'https:'].includes(a.protocol) && b.protocol === 'https:' && a.hostname !== '' && a.hostname === b.hostname && a.port === b.port;
}

/** "mira@gmail.com" → "m•••@gmail.com". Anything else keeps only its first character. @param {unknown} name @returns {string} */
export function maskUsername(name) {
  const text = String(name ?? '').trim();
  if (!text) return '';
  const domain = /^[^\s@]+(@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,24})$/i.exec(text)?.[1] ?? '';
  return `${[...text][0]}•••${domain}`;
}
