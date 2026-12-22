// The page itself always comes from the server; the stored copy is only for when there is no network.
// Files under /assets/ carry a content hash in their name, so a stored one can never be an old version.
const CACHE = "onyx-studio-v2";
const SHELL = "/";

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.add(new Request(SHELL, { cache: "reload" })))
      .catch(() => undefined),
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

async function page(request) {
  try {
    const response = await fetch(request, { cache: "no-cache" });
    if (response.ok && (response.headers.get("content-type") || "").includes("text/html")) {
      const cache = await caches.open(CACHE);
      await cache.put(SHELL, response.clone());
    }
    return response;
  } catch (error) {
    const stored = await caches.match(SHELL);
    if (stored) return stored;
    throw error;
  }
}

async function asset(request) {
  const cache = await caches.open(CACHE);
  const stored = await cache.match(request);
  if (stored) return stored;
  const response = await fetch(request);
  // After a deploy the server answers a missing file with index.html; storing that would break the app.
  if (response.ok && !(response.headers.get("content-type") || "").includes("text/html")) {
    await cache.put(request, response.clone());
    await dropOldAssets(cache, request);
  }
  return response;
}

async function dropOldAssets(cache, latest) {
  const keys = (await cache.keys()).filter((key) => new URL(key.url).pathname.startsWith("/assets/"));
  const extra = keys.filter((key) => key.url !== latest.url).slice(0, Math.max(0, keys.length - 12));
  await Promise.all(extra.map((key) => cache.delete(key)));
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/livekit/")) return;
  if (request.mode === "navigate") event.respondWith(page(request));
  else if (url.pathname.startsWith("/assets/")) event.respondWith(asset(request));
});
