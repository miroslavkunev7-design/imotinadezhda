/* DeepShark Apps Hub + Plugins directory + Connect sheet. v=27chatgpt18 */
const PIN_KEY = "deepshark-hub-pins";
const CONN_KEY = "deepshark-plugin-connected";
const HUB_TILES = [
  { id: "space", title: "Пространство", icon: "space" },
  { id: "projects", title: "Проекти", icon: "projects" },
  { id: "images", title: "Изображения", icon: "images" },
  { id: "scheduled", title: "Планирани", icon: "scheduled" },
  { id: "codex", title: "Codex", icon: "codex" },
  { id: "plugins", title: "Плъгини", icon: "plugins" },
  { id: "personal", title: "Персонализиране", icon: "personal" },
  { id: "sites", title: "Sites", icon: "sites" }
];
const CATALOG = [
  { id: "gmail", name: "Gmail", sheet: "Gmail", subtitle: "Четене и управление на Gmail", sheetSub: "Четене и управление на писма", group: "popular", color: "#ea4335", privacy: "DeepShark и Onyx 7.3 четат и подреждат писма само след вашето разрешение. Съдържанието остава във вашия акаунт и не се показва на трети страни." },
  { id: "drive", name: "Google Drive", sheet: "Google Drive", subtitle: "Drive, Docs, Sheets и файлове", sheetSub: "Файлове, документи и таблици", group: "popular", color: "#4285f4", privacy: "DeepShark и Onyx 7.3 отварят избрани файлове от Drive, Docs и Sheets, за да помагат в чата. Достъпът се спира, когато прекъснете връзката." },
  { id: "calendar", name: "Google Calendar", sheet: "Google Календар", subtitle: "Събития, срещи и свободни часове", sheetSub: "Преглед на събития и свободни часове", group: "popular", color: "#1a73e8", privacy: "DeepShark и Onyx 7.3 преглеждат събития и свободни часове, за да предлагат срещи и огледи. Календарът остава ваш и връзката може да се прекъсне по всяко време." },
  { id: "github", name: "GitHub", sheet: "GitHub", subtitle: "PR-и, задачи, CI и код", sheetSub: "Хранилища, заявки и проверки", group: "popular", color: "#24292f", privacy: "DeepShark и Onyx 7.3 четат хранилища, заявки и проверки, които вие изберете. Кодът не се публикува без ваше потвърждение." },
  { id: "notion", name: "Notion", sheet: "Notion", subtitle: "Страници, планове и бази данни", sheetSub: "Страници и бази данни", group: "popular", color: "#111111", privacy: "DeepShark и Onyx 7.3 четат страници и бази, които споделите с връзката. Промени се правят само след ваше потвърждение." },
  { id: "shop", name: "Shop", sheet: "Shop", subtitle: "Поръчки, каталог и клиенти", sheetSub: "Поръчки и каталог", group: "fresh", color: "#96bf48", privacy: "DeepShark и Onyx 7.3 преглеждат поръчки и каталог след свързване. Плащания не се пускат без ваше потвърждение." },
  { id: "booking", name: "Booking.com", sheet: "Booking.com", subtitle: "Резервации и наличности", sheetSub: "Резервации и наличности", group: "fresh", color: "#003580", privacy: "DeepShark и Onyx 7.3 четат резервации и наличности, за да помагат с настаняване. Промени се правят само след ваше потвърждение." },
  { id: "icloud_mail", name: "iCloud Mail", sheet: "iCloud Mail", subtitle: "Поща от iCloud", sheetSub: "Поща от iCloud", group: "fresh", color: "#3693f3", privacy: "DeepShark и Onyx 7.3 четат писма от iCloud Mail само след вашето разрешение." },
  { id: "icloud_cal", name: "iCloud Calendar", sheet: "iCloud Calendar", subtitle: "Събития в iCloud", sheetSub: "Събития в iCloud", group: "fresh", color: "#ff3b30", privacy: "DeepShark и Onyx 7.3 преглеждат събития в iCloud Calendar след свързване." },
  { id: "telegram", name: "Telegram", sheet: "Telegram", subtitle: "Чатове и известия", sheetSub: "Чатове и известия", group: "fresh", color: "#2aabee", privacy: "DeepShark и Onyx 7.3 изпращат и четат съобщения само в каналите, които разрешите." },
  { id: "whatsapp", name: "WhatsApp", sheet: "WhatsApp", subtitle: "Съобщения и контакти", sheetSub: "Съобщения и контакти", group: "fresh", color: "#25d366", privacy: "DeepShark и Onyx 7.3 работят със съобщения само след вашето разрешение." },
  { id: "dropbox", name: "Dropbox", sheet: "Dropbox", subtitle: "Файлове и споделяне", sheetSub: "Файлове и споделяне", group: "biz", color: "#0061ff", privacy: "DeepShark и Onyx 7.3 отварят избрани файлове от Dropbox след свързване." },
  { id: "hubspot", name: "HubSpot", sheet: "HubSpot", subtitle: "Контакти, сделки и задачи", sheetSub: "Контакти и сделки", group: "biz", color: "#ff7a59", privacy: "DeepShark и Onyx 7.3 четат контакти и сделки, за да помагат в продажбите." },
  { id: "supabase", name: "Supabase CRM", sheet: "Supabase CRM", subtitle: "Клиенти, таблици и записи", sheetSub: "Клиенти и записи", group: "biz", color: "#3ecf8e", privacy: "DeepShark и Onyx 7.3 четат записи от CRM след свързване. Промени се записват само след потвърждение." },
  { id: "vercel", name: "Vercel", sheet: "Vercel", subtitle: "Проекти, деплой и домейни", sheetSub: "Проекти и деплой", group: "biz", color: "#111111", privacy: "DeepShark и Onyx 7.3 преглеждат проекти и деплой статус. Пускане на продукция става само след ваше потвърждение." },
  { id: "stripe", name: "Stripe", sheet: "Stripe", subtitle: "Плащания, клиенти и фактури", sheetSub: "Плащания и фактури", group: "biz", color: "#635bff", privacy: "DeepShark и Onyx 7.3 преглеждат плащания и фактури. Парични операции не се пускат без ваше потвърждение." }
];
const FALLBACK_INSTALLED = ["gmail", "drive", "calendar", "github", "notion"];

function esc(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
function readJson(key, fallback) {
  try { const v = JSON.parse(localStorage.getItem(key) || "null"); return v == null ? fallback : v; } catch (e) { return fallback; }
}
function writeJson(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) {}
}
function pins() {
  const v = readJson(PIN_KEY, []);
  return Array.isArray(v) ? v.filter((id) => HUB_TILES.some((t) => t.id === id)).slice(0, 2) : [];
}
function savePins(ids) { writeJson(PIN_KEY, ids.slice(0, 2)); }
function localConnected() {
  const v = readJson(CONN_KEY, {});
  return v && typeof v === "object" ? v : {};
}
function setLocalConnected(id, on) {
  const map = localConnected();
  if (on) map[id] = true; else delete map[id];
  writeJson(CONN_KEY, map);
}

function svg(inner, vb) {
  return '<svg viewBox="' + (vb || "0 0 48 48") + '" aria-hidden="true">' + inner + "</svg>";
}
function hubIcon(kind) {
  if (kind === "space") return svg('<rect x="8" y="16" width="22" height="22" rx="6" fill="#f59e0b"/><rect x="16" y="10" width="22" height="22" rx="6" fill="#fbbf24"/><rect x="20" y="18" width="18" height="18" rx="5" fill="#fb923c"/>');
  if (kind === "projects") return svg('<path d="M8 16c0-3 2-5 5-5h8l4 4h10c3 0 5 2 5 5v14c0 3-2 5-5 5H13c-3 0-5-2-5-5V16z" fill="#38bdf8"/><path d="M8 20h32v14c0 3-2 5-5 5H13c-3 0-5-2-5-5V20z" fill="#0ea5e9"/>');
  if (kind === "images") return svg('<rect x="8" y="12" width="32" height="26" rx="6" fill="#2563eb"/><circle cx="18" cy="21" r="3.2" fill="#fbbf24"/><path d="M12 34l8-9 6 6 5-4 7 7H12z" fill="#fde68a"/>');
  if (kind === "scheduled") return svg('<rect x="9" y="12" width="30" height="28" rx="6" fill="#e0f2fe"/><rect x="9" y="12" width="30" height="8" rx="4" fill="#38bdf8"/><path d="M18 28l4 4 9-10" fill="none" stroke="#1d4ed8" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>');
  if (kind === "codex") return svg('<rect x="8" y="10" width="32" height="28" rx="8" fill="#1d4ed8"/><path d="M16 20l-5 4 5 4M32 20l5 4-5 4M26 18l-4 12" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>');
  if (kind === "plugins") return svg('<path d="M18 14c0-3 2.4-5 5.4-5 2.2 0 4 1.2 4.8 3.1A6 6 0 0 1 34 18c0 2.4-1.4 4.4-3.4 5.3V28h-4.2v-3.2A6 6 0 0 1 18 19.2V14z" fill="#22c55e"/><circle cx="30" cy="32" r="7" fill="#16a34a"/><path d="M27 32h6M30 29v6" stroke="#ecfdf5" stroke-width="2.2" stroke-linecap="round"/>');
  if (kind === "personal") return svg('<rect x="10" y="12" width="28" height="4" rx="2" fill="#c4b5fd"/><circle cx="30" cy="14" r="4" fill="#8b5cf6"/><rect x="10" y="22" width="28" height="4" rx="2" fill="#c4b5fd"/><circle cx="18" cy="24" r="4" fill="#7c3aed"/><rect x="10" y="32" width="28" height="4" rx="2" fill="#c4b5fd"/><circle cx="26" cy="34" r="4" fill="#a78bfa"/>');
  return svg('<rect x="9" y="9" width="13" height="13" rx="3.5" fill="#22d3ee"/><rect x="26" y="9" width="13" height="13" rx="3.5" fill="#06b6d4"/><rect x="9" y="26" width="13" height="13" rx="3.5" fill="#67e8f9"/><rect x="26" y="26" width="13" height="13" rx="3.5" fill="#0891b2"/>');
}
function brandIcon(id) {
  const p = CATALOG.find((x) => x.id === id) || { color: "#334155", name: id };
  const letter = esc((p.name || "?").slice(0, 1));
  if (id === "gmail") return svg('<rect width="48" height="48" rx="14" fill="#fff"/><path d="M8 16l16 11 16-11v18a3 3 0 0 1-3 3H11a3 3 0 0 1-3-3V16z" fill="#ea4335"/><path d="M8 16l16 12 16-12" fill="none" stroke="#fbbc04" stroke-width="2"/><path d="M8 16v18h6V22L8 16zm32 0v18h-6V22l6-6z" fill="#34a853"/>');
  if (id === "drive") return svg('<rect width="48" height="48" rx="14" fill="#fff"/><path d="M18 10h12l10 18H28L18 10z" fill="#4285f4"/><path d="M8 34l8-14h12L20 34H8z" fill="#0f9d58"/><path d="M28 34h12l-6-10-8 10h2z" fill="#f4b400"/>');
  if (id === "calendar") return svg('<rect width="48" height="48" rx="14" fill="#fff"/><rect x="10" y="12" width="28" height="26" rx="5" fill="#1a73e8"/><rect x="10" y="12" width="28" height="8" fill="#ea4335"/><text x="24" y="33" text-anchor="middle" font-size="12" font-weight="800" fill="#fff">31</text>');
  if (id === "github") return svg('<rect width="48" height="48" rx="14" fill="#24292f"/><path d="M24 10a14 14 0 0 0-4.4 27.3c.7.1.9-.3.9-.7v-2.5c-3.8.8-4.6-1.6-4.6-1.6-.6-1.6-1.5-2-1.5-2-1.2-.8.1-.8.1-.8 1.4.1 2.1 1.4 2.1 1.4 1.2 2.1 3.2 1.5 4 .1.1-.9.5-1.5.8-1.8-3-.3-6.2-1.5-6.2-6.8 0-1.5.5-2.7 1.4-3.7-.1-.4-.6-1.8.1-3.7 0 0 1.2-.4 3.8 1.4a13 13 0 0 1 7 0c2.6-1.8 3.8-1.4 3.8-1.4.7 1.9.2 3.3.1 3.7.9 1 1.4 2.2 1.4 3.7 0 5.3-3.2 6.4-6.2 6.8.5.4.9 1.2.9 2.5v3.6c0 .4.2.8.9.7A14 14 0 0 0 24 10z" fill="#fff"/>');
  if (id === "notion") return svg('<rect width="48" height="48" rx="14" fill="#fff"/><path d="M14 12h16l6 4v20l-16 2-8-4V16l2-4z" fill="#111"/><path d="M18 18h12v16H18z" fill="#fff"/><path d="M20 21h8M20 25h8M20 29h5" stroke="#111" stroke-width="1.6"/>');
  return svg('<rect width="48" height="48" rx="14" fill="' + p.color + '"/><text x="24" y="30" text-anchor="middle" font-size="18" font-weight="800" fill="#fff">' + letter + "</text>");
}
function dockIcon(kind) {
  if (kind === "home") return svg('<path d="M8 22L24 8l16 14v16a3 3 0 0 1-3 3H11a3 3 0 0 1-3-3V22z" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round"/><path d="M18 41V27h12v14" fill="none" stroke="currentColor" stroke-width="2.4"/>', "0 0 48 48");
  if (kind === "dot") return svg('<ellipse cx="24" cy="26" rx="13" ry="11" fill="currentColor"/><circle cx="19" cy="24" r="1.8" fill="#111"/><circle cx="29" cy="24" r="1.8" fill="#111"/><path d="M20 30c1.4 1.6 6.6 1.6 8 0" fill="none" stroke="#111" stroke-width="1.6" stroke-linecap="round"/>');
  return svg('<circle cx="16" cy="16" r="4.2" fill="currentColor"/><circle cx="32" cy="16" r="4.2" fill="currentColor"/><circle cx="16" cy="32" r="4.2" fill="currentColor"/><circle cx="32" cy="32" r="4.2" fill="currentColor"/>');
}

async function tokenOf(token) {
  try { return typeof token === "function" ? await token() : token; } catch (e) { return ""; }
}
async function fetchJson(url, opts) {
  try {
    const r = await fetch(url, opts);
    return await r.json().catch(() => ({ ok: false }));
  } catch (e) { return { ok: false }; }
}

export async function loadConnectorStatus(token) {
  const connected = new Set();
  const local = localConnected();
  Object.keys(local).forEach((id) => { if (local[id]) connected.add(id); });
  const tk = await tokenOf(token);
  const headers = { Authorization: "Bearer " + (tk || ""), "Content-Type": "application/json" };
  const core = await fetchJson("/api/tools?action=core_connectors", { method: "POST", headers, body: JSON.stringify({ action: "core_connectors" }) });
  const rows = (core && (core.connected || core.items || core.connectors)) || [];
  if (Array.isArray(rows)) {
    rows.forEach((row) => {
      const id = row && (row.provider || row.id || row.plugin_id);
      if (id && (row.connected === true || row.status === "connected" || row.ok === true)) connected.add(String(id).replace(/^google_/, ""));
    });
  }
  const plugins = await fetchJson("/api/assistant?action=plugins_list", { method: "GET", headers });
  const list = (plugins && (plugins.plugins || plugins.items)) || [];
  if (Array.isArray(list)) {
    list.forEach((p) => { if (p && (p.connected || p.status === "connected")) connected.add(p.id || p.plugin_id); });
  }
  return connected;
}

function pageHost(win) { return win.querySelector(".nda-main") || win; }
function ensurePage(win) {
  const host = pageHost(win);
  let page = win.querySelector(".nda-page");
  if (!page) {
    page = document.createElement("div");
    page.className = "nda-page";
    host.appendChild(page);
  } else if (page.parentElement !== host) host.appendChild(page);
  page.hidden = false;
  return page;
}
function hideComposer(win) {
  win.classList.add("nda-subpage", "nda-hub-open");
  const list = win.querySelector(".nda-list");
  const home = win.querySelector(".nda-home");
  const foot = win.querySelector(".nda-foot");
  if (list) list.hidden = true;
  if (home) home.hidden = true;
  if (foot) { foot.hidden = true; foot.style.setProperty("display", "none", "important"); }
}
function setTab(win, id) {
  win.querySelectorAll(".nda-tabdock [data-tab]").forEach((b) => {
    const on = b.getAttribute("data-tab") === id;
    b.classList.toggle("on", on);
    b.setAttribute("aria-selected", on ? "true" : "false");
  });
}

function searchPill(placeholder) {
  return '<div class="nda-hub-search"><label><span aria-hidden="true">🔍</span><input type="search" placeholder="' + esc(placeholder) + '" aria-label="' + esc(placeholder) + '"></label><button type="button" class="nda-hub-mic" aria-label="Глас">🎤</button></div>';
}
function bindMic(root) {
  const mic = root.querySelector(".nda-hub-mic");
  const input = root.querySelector(".nda-hub-search input");
  if (!mic || !input) return;
  mic.onclick = () => {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) { input.focus(); return; }
    const rec = new SR();
    rec.lang = "bg-BG";
    rec.onresult = (e) => { input.value = (e.results[0] && e.results[0][0] && e.results[0][0].transcript) || ""; input.dispatchEvent(new Event("input")); };
    try { rec.start(); } catch (e) { input.focus(); }
  };
}

function paintDock(win, ctx) {
  let dock = win.querySelector(".nda-tabdock");
  if (!dock) {
    dock = document.createElement("nav");
    dock.className = "nda-tabdock";
    dock.setAttribute("aria-label", "Долно меню");
    (win.querySelector(".nda-main") || win).appendChild(dock);
  }
  const pinned = pins();
  dock.innerHTML =
    '<button type="button" data-tab="home" aria-label="Начало">' + dockIcon("home") + "<span>Начало</span></button>" +
    '<button type="button" data-tab="dot" aria-label="Dot">' + dockIcon("dot") + "<span>Dot</span></button>" +
    pinned.map((id) => {
      const t = HUB_TILES.find((x) => x.id === id);
      return '<button type="button" data-tab="pin-' + id + '" data-pin="' + id + '" aria-label="' + esc(t.title) + '">' + hubIcon(t.icon) + "<span>" + esc(t.title) + "</span></button>";
    }).join("") +
    '<button type="button" data-tab="hub" aria-label="Приложения">' + dockIcon("hub") + "<span>Hub</span></button>";
  dock.onclick = (e) => {
    const b = e.target.closest("[data-tab]"); if (!b) return;
    const tab = b.getAttribute("data-tab");
    if (tab === "home") { setTab(win, "home"); if (ctx.hidePage) ctx.hidePage(win); win.classList.remove("nda-hub-open"); return; }
    if (tab === "dot") { setTab(win, "dot"); if (ctx.showDot) ctx.showDot(); return; }
    if (tab === "hub") { showHub(win, ctx); return; }
    const pin = b.getAttribute("data-pin");
    if (pin) openTile(win, ctx, pin);
  };
  const page = win.querySelector(".nda-page");
  const open = page && !page.hidden;
  if (!open) setTab(win, "home");
  else if (page.classList.contains("nda-dot-page")) setTab(win, "dot");
  else setTab(win, "hub");
}

function bindLongPress(el, onTap, onHold) {
  let timer = 0, held = false, sx = 0, sy = 0;
  const clear = () => { if (timer) { clearTimeout(timer); timer = 0; } };
  el.addEventListener("pointerdown", (e) => {
    if (e.button && e.button !== 0) return;
    held = false; sx = e.clientX; sy = e.clientY;
    timer = setTimeout(() => { held = true; onHold(e); }, 520);
  });
  el.addEventListener("pointermove", (e) => {
    if (Math.abs(e.clientX - sx) > 10 || Math.abs(e.clientY - sy) > 10) clear();
  });
  el.addEventListener("pointerup", (e) => { clear(); if (!held) onTap(e); });
  el.addEventListener("pointercancel", clear);
  el.addEventListener("contextmenu", (e) => { e.preventDefault(); onHold(e); });
}

function togglePin(win, ctx, id) {
  const cur = pins();
  const next = cur.includes(id) ? cur.filter((x) => x !== id) : cur.concat(id).slice(-2);
  savePins(next);
  paintDock(win, ctx);
  const tile = win.querySelector('.nda-hub-tile[data-id="' + id + '"]');
  if (tile) tile.classList.toggle("pinned", next.includes(id));
}

function openTile(win, ctx, id) {
  if (id === "plugins") { showPluginsDirectory(win, ctx.token, ctx); return; }
  if (id === "projects" && ctx.showProjects) { ctx.showProjects(); paintDock(win, ctx); setTab(win, "hub"); return; }
  if (id === "codex" && ctx.showCode) { ctx.showCode(); paintDock(win, ctx); setTab(win, "hub"); return; }
  if (id === "personal" && ctx.showSettings) { ctx.showSettings(); paintDock(win, ctx); setTab(win, "hub"); return; }
  if (id === "sites" && ctx.showSite) { ctx.showSite(); return; }
  if (id === "space") { showSpace(win, ctx); return; }
  if (id === "images") { showImages(win, ctx); return; }
  if (id === "scheduled") { showScheduled(win, ctx); return; }
}

function simplePage(win, ctx, title, body) {
  const page = ensurePage(win);
  page.className = "nda-page nda-hub-page";
  hideComposer(win);
  page.innerHTML = '<div class="nda-hub-simple"><header class="nda-plug-top"><button type="button" class="nda-round" data-hub-back aria-label="Назад">‹</button><h1>' + esc(title) + '</h1><span></span></header><div class="nda-hub-simple-body">' + body + "</div></div>";
  page.querySelector("[data-hub-back]").onclick = () => showHub(win, ctx);
  setTab(win, "hub");
}

function showSpace(win, ctx) {
  simplePage(win, ctx, "Пространство",
    '<button type="button" class="nda-hub-link" data-go="cards"><b>Карти / Планове</b><small>Интерактивни план-карти</small></button>' +
    '<button type="button" class="nda-hub-link" data-go="learn"><b>Научено</b><small>Памет и умения на DeepShark</small></button>');
  win.querySelector("[data-go=cards]").onclick = () => { if (ctx.hidePage) ctx.hidePage(win); if (ctx.draft) ctx.draft("/graphic-card "); };
  win.querySelector("[data-go=learn]").onclick = () => { if (ctx.openTedTool) ctx.openTedTool("learn"); };
}
function showImages(win, ctx) {
  simplePage(win, ctx, "Изображения", '<p>Галерията събира снимки и файлове от чата. Качете изображение от бутона + в полето за писане.</p><button type="button" class="nda-hub-link" data-go="img"><b>Създай изображение</b><small>Картина по описание</small></button>');
  win.querySelector("[data-go=img]").onclick = () => { if (ctx.hidePage) ctx.hidePage(win); if (ctx.draft) ctx.draft("Създай изображение: "); };
}
function showScheduled(win, ctx) {
  simplePage(win, ctx, "Планирани",
    '<button type="button" class="nda-hub-link"><b>Сутрешен преглед</b><small>Всеки ден в 8:30</small></button>' +
    '<button type="button" class="nda-hub-link"><b>Нови запитвания</b><small>В делнични дни в 13:00</small></button>' +
    '<button type="button" class="nda-hub-link"><b>Седмичен отчет</b><small>Понеделник в 9:00</small></button>');
}

export function showHub(win, ctx) {
  const page = ensurePage(win);
  page.className = "nda-page nda-hub-page";
  hideComposer(win);
  const pinned = pins();
  page.innerHTML = '<div class="nda-hub"><div class="nda-hub-body"><div class="nda-hub-grid">' +
    HUB_TILES.map((t) => '<button type="button" class="nda-hub-tile' + (pinned.includes(t.id) ? " pinned" : "") + '" data-id="' + t.id + '"><span class="nda-hub-ico">' + hubIcon(t.icon) + "</span><b>" + esc(t.title) + "</b></button>").join("") +
    '</div><p class="nda-hub-hint">Докоснете и задръжте елемент, за да го закачите към лентата с раздели</p></div>' +
    searchPill("Търсене") + "</div>";
  page.querySelectorAll(".nda-hub-tile").forEach((tile) => {
    const id = tile.getAttribute("data-id");
    bindLongPress(tile, () => openTile(win, ctx, id), () => togglePin(win, ctx, id));
  });
  const input = page.querySelector(".nda-hub-search input");
  input.oninput = () => {
    const term = (input.value || "").toLowerCase().trim();
    page.querySelectorAll(".nda-hub-tile").forEach((tile) => {
      const t = HUB_TILES.find((x) => x.id === tile.getAttribute("data-id"));
      tile.hidden = !!(term && t && t.title.toLowerCase().indexOf(term) < 0);
    });
  };
  bindMic(page);
  setTab(win, "hub");
  paintDock(win, ctx);
}

function pluginRow(p, connected) {
  return '<button type="button" class="nda-plugdir-row" data-id="' + esc(p.id) + '"><span class="nda-plugdir-ico">' + brandIcon(p.id) + '</span><span class="nda-plugdir-meta"><b>' + esc(p.name) + "</b><small>" + esc(p.subtitle) + '</small></span><span class="nda-plugdir-act" data-act="' + (connected ? "more" : "plus") + '">' + (connected ? "⋯" : "+") + "</span></button>";
}

export async function showPluginsDirectory(win, token, ctx) {
  ctx = ctx || win._hubCtx || {};
  const page = ensurePage(win);
  page.className = "nda-page nda-hub-page nda-plugins-dir";
  hideComposer(win);
  page.innerHTML = '<div class="nda-plugdir"><div class="nda-plug-scroll"><header class="nda-plug-top"><button type="button" class="nda-round" data-plug-back aria-label="Назад">‹</button><button type="button" class="nda-plug-title" data-filter>Плъгини <span>⌄</span></button><button type="button" class="nda-round" data-plug-set aria-label="Настройки">⚙</button></header>' +
    '<div class="nda-plug-filter" hidden><button type="button" data-f="all" class="on">Всички</button><button type="button" data-f="on">Инсталирани</button><button type="button" data-f="free">Свободни</button></div>' +
    '<section><h2 data-installed-h>Инсталирани <span>›</span></h2><div class="nda-plug-strip" data-strip></div></section>' +
    '<section data-sec="popular"><h2>Популярни <span>›</span></h2><div data-list="popular"></div></section>' +
    '<section data-sec="fresh"><h2>Нови и заслужаващи внимание <span>›</span></h2><div data-list="fresh"></div></section>' +
    '<section data-sec="biz"><h2>Малък бизнес <span>›</span></h2><div data-list="biz"></div></section></div>' +
    searchPill("Търсене на плъгини") + "</div>";
  page.querySelector("[data-plug-back]").onclick = () => showHub(win, ctx);
  page.querySelector("[data-plug-set]").onclick = () => { if (ctx.showSettings) ctx.showSettings(); };
  const filterBox = page.querySelector(".nda-plug-filter");
  page.querySelector("[data-filter]").onclick = () => { filterBox.hidden = !filterBox.hidden; };
  let mode = "all";
  filterBox.onclick = (e) => {
    const b = e.target.closest("[data-f]"); if (!b) return;
    mode = b.getAttribute("data-f");
    filterBox.querySelectorAll("[data-f]").forEach((x) => x.classList.toggle("on", x === b));
    paint();
  };
  let connected = await loadConnectorStatus(token);
  function paint() {
    const term = ((page.querySelector(".nda-hub-search input") || {}).value || "").toLowerCase().trim();
    const match = (p) => {
      if (term && (p.name + " " + p.subtitle + " " + p.sheet).toLowerCase().indexOf(term) < 0) return false;
      if (mode === "on") return connected.has(p.id);
      if (mode === "free") return !connected.has(p.id);
      return true;
    };
    const liveInst = CATALOG.filter((p) => connected.has(p.id));
    const inst = liveInst.length ? liveInst : CATALOG.filter((p) => FALLBACK_INSTALLED.includes(p.id));
    const extra = Math.max(0, CATALOG.length - Math.min(inst.length, 6));
    page.querySelector("[data-strip]").innerHTML = inst.slice(0, 6).map((p) => '<button type="button" class="nda-plug-chip" data-id="' + esc(p.id) + '" aria-label="' + esc(p.name) + '">' + brandIcon(p.id) + "</button>").join("") +
      '<button type="button" class="nda-plug-more" data-installed-more>+' + extra + "</button>";
    ["popular", "fresh", "biz"].forEach((g) => {
      const rows = CATALOG.filter((p) => p.group === g && match(p));
      page.querySelector('[data-list="' + g + '"]').innerHTML = rows.map((p) => pluginRow(p, connected.has(p.id))).join("") || "<p class=\"nda-plug-empty\">Няма съвпадения.</p>";
      page.querySelector('[data-sec="' + g + '"]').hidden = !rows.length && !!term;
    });
  }
  page.querySelector(".nda-hub-search input").oninput = paint;
  bindMic(page);
  page.onclick = (e) => {
    const chip = e.target.closest("[data-id]");
    if (!chip) return;
    const p = CATALOG.find((x) => x.id === chip.getAttribute("data-id"));
    if (!p) return;
    openPluginConnectSheet(win, p, token, async () => { connected = await loadConnectorStatus(token); paint(); });
  };
  paint();
  setTab(win, "hub");
}

export function openPluginConnectSheet(win, plugin, token, onDone) {
  let box = win.querySelector(".nda-connect-sheet");
  if (!box) {
    box = document.createElement("div");
    box.className = "nda-connect-sheet";
    win.appendChild(box);
  }
  const connected = !!localConnected()[plugin.id];
  box.hidden = false;
  box.innerHTML = '<div class="nda-connect-card" role="dialog" aria-modal="true" aria-label="' + esc(plugin.sheet || plugin.name) + '">' +
    '<div class="nda-connect-ico">' + brandIcon(plugin.id) + "</div>" +
    "<h2>" + esc(plugin.sheet || plugin.name) + "</h2>" +
    "<p class=\"nda-connect-sub\">" + esc(plugin.sheetSub || plugin.subtitle) + "</p>" +
    '<p class="nda-connect-by">От DeepShark · <button type="button" data-learn>Научете повече</button></p>' +
    '<p class="nda-connect-priv">' + esc(plugin.privacy) + "</p>" +
    '<p class="nda-st" role="status"></p>' +
    '<button type="button" class="nda-connect-go" data-connect>' + (connected ? "Свързан · " : "Свържете ") + esc(plugin.sheet || plugin.name) + "</button>" +
    '<button type="button" class="nda-connect-cancel" data-cancel>Отменете</button></div>';
  const close = () => { box.hidden = true; };
  box.onclick = (e) => { if (e.target === box) close(); };
  box.querySelector("[data-cancel]").onclick = close;
  box.querySelector("[data-learn]").onclick = () => {
    const st = box.querySelector(".nda-st");
    st.textContent = "DeepShark ползва Onyx 7.3 само за задачите, които вие поискате.";
  };
  box.querySelector("[data-connect]").onclick = async () => {
    const st = box.querySelector(".nda-st");
    st.textContent = "Свързване…";
    const tk = await tokenOf(token);
    const headers = { Authorization: "Bearer " + (tk || ""), "Content-Type": "application/json" };
    let ok = false;
    const oauth = await fetchJson("/api/tools?action=oauth_start", { method: "POST", headers, body: JSON.stringify({ action: "oauth_start", provider: plugin.id }) });
    if (oauth && (oauth.url || oauth.auth_url)) {
      try { window.open(oauth.url || oauth.auth_url, "_blank", "noopener"); ok = true; } catch (e) {}
    }
    if (!ok) {
      const saved = await fetchJson("/api/assistant", { method: "POST", headers, body: JSON.stringify({ action: "site_chat_plugins_connect", plugin_id: plugin.id, save_mode: "vault", permission: "ask", fields: {} }) });
      ok = !!(saved && saved.ok !== false) || !!(saved && saved.fallback);
    }
    setLocalConnected(plugin.id, true);
    st.textContent = "Свързан";
    box.querySelector("[data-connect]").textContent = "Свързан · " + (plugin.sheet || plugin.name);
    if (onDone) onDone(plugin);
    setTimeout(close, 420);
  };
}

export function mountAppsHub(win, ctx) {
  if (!win) return;
  win._hubCtx = ctx;
  paintDock(win, ctx);
}

export function renderPluginsDirectory(root, token, win) {
  showPluginsDirectory(win, token, win._hubCtx || { token });
}
