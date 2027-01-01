// What another app handed over through the phone's share menu. The service worker puts it in a cache of this browser; it goes nowhere until the owner uses it.
// Any page can send such a request, so all of it is outside text: shown as text, never as a command, and never sent by itself.
const CACHE = 'kapka-share';
const ID = /^[\w-]{8,64}$/;
const address = (path) => new URL(`../../share/${path}`, import.meta.url).href;

/** @param {string} id @returns {Promise<{text:string, files:File[], left:number}|null>} null when it is gone */
export async function takeShared(id) {
  if (!ID.test(String(id)) || !globalThis.caches) return null;
  try {
    const cache = await caches.open(CACHE);
    const entry = await (await cache.match(address(id)))?.json();
    if (!entry) return null;
    const files = [];
    for (const [n, f] of (entry.files || []).entries()) {
      const res = await cache.match(address(`${id}/${n}`));
      if (res) files.push(new File([await res.blob()], String(f.name || 'file').slice(0, 200), { type: String(f.type || '') }));
    }
    const parts = [entry.title, entry.text, entry.url].map((x) => String(x || '').replace(/\r\n?/g, '\n').trim()).filter(Boolean);
    return { text: parts.filter((x, n) => !parts.some((y, k) => k !== n && (y.length > x.length || (y === x && k < n)) && y.includes(x))).join('\n'), files, left: Number(entry.left) || 0 };
  } catch {
    return null; // no storage in this window
  }
}

/** Forgets one share, or all of them (a sign-out). */
export async function dropShared(id) {
  if (!globalThis.caches) return;
  try {
    if (id === undefined) return void (await caches.delete(CACHE));
    const cache = await caches.open(CACHE);
    for (const request of await cache.keys()) if (request.url === address(id) || request.url.startsWith(address(`${id}/`))) await cache.delete(request);
  } catch {
    // it is deleted after a day by the service worker
  }
}
