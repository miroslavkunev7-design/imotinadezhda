/* Страниците се проверяват в мрежата. Файловете с точна версия се четат от текущото издание.
   Тук се съхранява статичният интерфейс, без данни от досиетата. */
const CACHE = "nd-crm-v147";
const PAGES = ["crm-brokeri.html","crm-chat.html","crm-dogovori.html","crm-imoti.html","crm-kalendar.html","crm-klienti.html","crm-kompanii.html","crm-nachalo.html","crm-naemi.html","crm-nc.html","crm-poshta.html","crm-sdelki.html","index.html","bank.html","ted-plan.html"];
const ART = ["../nd-menu.js","assets/vendor/supabase.js","assets/lux/noto-sans-cyrillic-standard-normal.woff2","assets/lux/noto-sans-latin-standard-normal.woff2","assets/lux/hdr-photo.webp","assets/logo-v2.png","assets/app-icon3-round-192.png","assets/fonts/pt-serif-cyrillic-400-normal.woff2","assets/fonts/pt-serif-cyrillic-700-normal.woff2","assets/fonts/roboto-condensed-cyrillic-400-normal.woff2","assets/fonts/roboto-condensed-cyrillic-700-normal.woff2","assets/nd-card/mast-avatar.webp","assets/nd-card/mast-bell.svg","assets/nd-card/mast-satin-phone.webp","assets/nd-card/mast-satin-wide.webp","assets/nd-card/mast-search.svg","assets/nd-card/mast-settings.svg"];
const entry = path => new URL(path, self.location.href).href;
const pages = new Set(PAGES.map(entry));
const code = url => url.origin === self.location.origin && /^\/mobile\/.*\.(m?js|css)$/.test(url.pathname);

async function installShell() {
  const cache = await caches.open(CACHE);
  // Ограничаваме паралелните заявки, за да остане пропускателна способност за отворената страница.
  async function precache(urls) {
    for (let i=0; i<urls.length; i+=4) {
      await cache.addAll(urls.slice(i,i+4).map(url => new Request(url, {cache:"no-cache",priority:"low"})));
    }
  }
  await precache(Array.from(pages));
  // Следваме точните адреси от страниците, заедно с версиите им.
  const files = new Set();
  for (const page of pages) {
    const html = await (await cache.match(page)).text();
    const tags = /<(?:script|link)\b[^>]*?\s(?:src|href)=["']([^"']+)["']/gi;
    let match;
    while ((match = tags.exec(html))) {
      const url = new URL(match[1],page);
      if (code(url)) files.add(url.href);
    }
  }
  // Непълно обновяване не заменя работещия интерфейс.
  await precache(Array.from(files));
  for (let i=0; i<ART.length; i+=4) {
    await Promise.all(ART.slice(i,i+4).map(p=>cache.add(new Request(entry(p), {priority:"low"})).catch(()=>{})));
  }
  return self.skipWaiting();
}
self.addEventListener("install", e => e.waitUntil(installShell()));
self.addEventListener("activate", e => e.waitUntil((async () => {
  const old = (await caches.keys()).filter(k => /^nd-crm-v\d+$/.test(k) && k !== CACHE);
  await Promise.all(old.map(k => caches.delete(k)));
  await self.clients.claim();
})()));

self.addEventListener("fetch", e => {
  const req = e.request, u = new URL(req.url);
  if (req.method !== "GET" || u.origin !== self.location.origin ||
      req.headers.has("authorization") || req.headers.has("range")) return;
  const canonical = entry(u.pathname);
  const page = pages.has(canonical);
  const asset = /^\/mobile\/crm\/assets\/.*\.(?:webp|svg|jpe?g|png|woff2?)$/i.test(u.pathname);
  if (!page && !code(u) && !asset) return;
  const key = page ? canonical : req;
  // Само статичен код с точен адрес и версия. Без чувствителни данни, HTML и заявки за обновяване.
  const versioned = code(u) && u.searchParams.has("v") && req.cache === "default" &&
    !req.referrer.includes("/crm-chat.html") && !/\/mobile\/(ted\/|ash\.)/.test(u.pathname);
  const local = versioned ? caches.open(CACHE).then(c=>c.match(req)).catch(()=>null) : null;
  let hit = false;
  const result = Promise.resolve(local).then(cached=>{
    if (cached) {hit = true; return cached;}
    return fetch(req,asset ? {} : {cache:"no-cache"});
  });
  e.waitUntil(result.then(res => {
    if (hit || !res.ok || res.type !== "basic" || res.redirected || res.status !== 200 ||
        /no-store|private/i.test(res.headers.get("cache-control") || "")) return;
    const copy = res.clone();
    return caches.open(CACHE).then(c => c.put(key,copy));
  }).catch(() => {}));
  e.respondWith(result.catch(async () => {
    const c = await caches.open(CACHE);
    return (await c.match(key)) || Response.error();
  }));
});

/* ---- известия на телефона (Web Push): показват се и на заключен екран; бутон „Потвърждавам“ спира ескалацията към екипа ---- */
self.addEventListener("push", function (e) {
  var d = {}; try { d = e.data ? e.data.json() : {}; } catch (x) { d = { title: "Имоти Надежда", body: e.data ? e.data.text() : "" }; }
  var opts = {
    body: d.body || "", icon: "/mobile/crm/assets/app-icon3-192.png", badge: "/mobile/crm/assets/app-icon3-192.png", lang: "bg",
    tag: d.tag || ("nd-" + Date.now()), renotify: true, requireInteraction: !!d.ack, vibrate: [120, 60, 120],
    data: { url: d.url || "/mobile/crm/crm-poshta.html", ack: d.ack || null, rid: d.rid || null },
    actions: d.actions || (d.ack ? [{ action: "ack", title: "Потвърждавам" }, { action: "open", title: "Отвори" }] : [])
  };
  e.waitUntil(self.registration.showNotification(d.title || "Имоти Надежда", opts));
});
self.addEventListener("notificationclick", function (e) {
  var n = e.notification, data = n.data || {}; n.close();
  var ackP = data.ack ? fetch("/api/push?action=ack&t=" + encodeURIComponent(data.ack), { cache: "no-store" }).catch(function () {}) : Promise.resolve();
  if (e.action === "ack") { e.waitUntil(ackP); return; }
  e.waitUntil(ackP.then(function () { return clients.matchAll({ type: "window", includeUncontrolled: true }); }).then(function (list) {
    var url = new URL(data.url || "/mobile/crm/crm-poshta.html", self.location.origin).href;
    for (var i = 0; i < list.length; i++) { if (list[i].url.indexOf("/mobile/crm/") >= 0 && "focus" in list[i]) { list[i].navigate(url); return list[i].focus(); } }
    return clients.openWindow(url);
  }));
});
