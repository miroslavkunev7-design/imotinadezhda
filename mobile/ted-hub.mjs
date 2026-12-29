/* DeepShark Apps Hub + Plugins directory + Connect sheet. v=27chatgpt27-lg43 */
const PIN_KEY = "deepshark-hub-pins";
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
  { id: "docs", name: "Google Docs", sheet: "Google Docs", subtitle: "Документи и чернови", sheetSub: "Документи и чернови", group: "popular", color: "#4285f4", privacy: "DeepShark и Onyx 7.3 отварят избрани Google Docs след свързване с Google. Промени се правят само след ваше потвърждение." },
  { id: "sheets", name: "Google Sheets", sheet: "Google Sheets", subtitle: "Таблици и справки", sheetSub: "Таблици и справки", group: "popular", color: "#0f9d58", privacy: "DeepShark и Onyx 7.3 четат избрани Google Sheets след свързване с Google. Промени се правят само след ваше потвърждение." },
  { id: "slides", name: "Google Slides", sheet: "Google Slides", subtitle: "Презентации", sheetSub: "Презентации", group: "popular", color: "#f4b400", privacy: "DeepShark и Onyx 7.3 отварят избрани Google Slides след свързване с Google. Промени се правят само след ваше потвърждение." },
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
  { id: "stripe", name: "Stripe", sheet: "Stripe", subtitle: "Плащания, клиенти и фактури", sheetSub: "Плащания и фактури", group: "biz", color: "#635bff", privacy: "DeepShark и Onyx 7.3 преглеждат плащания и фактури. Парични операции не се пускат без ваше потвърждение." },
  { id: "imot_bg", name: "imot.bg", sheet: "imot.bg", subtitle: "Обяви и вход в imot.bg", sheetSub: "Вход с потребител и парола", group: "fresh", color: "#e11d48", privacy: "DeepShark пази входа в защитения сейф на Onyx 7.3. Паролата не се показва в чата." },
  { id: "alo_bg", name: "alo.bg", sheet: "alo.bg", subtitle: "Обяви и вход в alo.bg", sheetSub: "Вход с потребител и парола", group: "fresh", color: "#f97316", privacy: "DeepShark пази входа в защитения сейф на Onyx 7.3. Паролата не се показва в чата." },
  { id: "olx_bg", name: "OLX", sheet: "OLX", subtitle: "Обяви и вход в OLX", sheetSub: "Вход с потребител и парола", group: "fresh", color: "#002f34", privacy: "DeepShark пази входа в защитения сейф на Onyx 7.3. Паролата не се показва в чата." },
  { id: "facebook", name: "Facebook", sheet: "Facebook", subtitle: "Страници и съобщения", sheetSub: "Вход с потребител и парола", group: "fresh", color: "#1877f2", privacy: "DeepShark работи с Facebook само след вашето разрешение. Паролата не се показва в чата." }
];
const FALLBACK_INSTALLED = ["gmail", "drive", "calendar", "github", "notion"];
const GRID_ORDER = ["drive", "gmail", "calendar", "docs", "sheets", "slides", "notion", "github"];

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
const PERM_OPTS = [["always_allow", "Позволено"], ["ask", "Питай"], ["blocked", "Блокирано"]];
const ALIAS = { google_drive: "drive", google_calendar: "calendar", google_mail: "gmail", drive: "drive", calendar: "calendar", gmail: "gmail" };
function pluginKey(id) { return ALIAS[id] || id; }
function fieldsFor(plugin) {
  if (plugin && plugin.auth_type === "api_key") return [{ id: "token", label: "Ключ или токен", type: "password" }];
  if (plugin && (plugin.id === "github" || plugin.provider === "github")) return [{ id: "username", label: "Потребител", type: "text" }, { id: "token", label: "Личен токен", type: "password" }];
  if (plugin && (plugin.id === "notion" || plugin.provider === "notion")) return [{ id: "token", label: "Вътрешен ключ", type: "password" }];
  return [{ id: "username", label: "Потребител или имейл", type: "text" }, { id: "password", label: "Парола", type: "password" }];
}
function fieldErrors(j) {
  if (!j) return "Свързването не успя.";
  if (j.fields && typeof j.fields === "object") {
    return Object.keys(j.fields).map((k) => j.fields[k]).filter(Boolean).join(" ") || j.error || j.detail || "Проверете въведените данни.";
  }
  return j.error || j.detail || "Свързването не успя.";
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
  if (id === "gmail") return svg('<path d="M6 16.5 24 28.2 42 16.5V36a4 4 0 0 1-4 4H10a4 4 0 0 1-4-4V16.5z" fill="#ea4335"/><path d="M6 16.5 24 29.4 42 16.5" fill="none" stroke="#fbbc04" stroke-width="2.2"/><path d="M6 16.5V36h8.2V24.2L6 16.5zm36 0V36h-8.2V24.2L42 16.5z" fill="#34a853"/><path d="M14.2 24.2 24 31.4l9.8-7.2V40H14.2V24.2z" fill="#4285f4"/><path d="M6 16.5 24 8l18 8.5L24 28.2 6 16.5z" fill="#c5221f"/>');
  if (id === "drive") return svg('<path d="M18.2 8h11.6L42 30.2H30.4L18.2 8z" fill="#4285f4"/><path d="M6 34.4 16.2 16.8h12.2L18.2 34.4H6z" fill="#0f9d58"/><path d="M29.6 34.4H42l-6.2-10.8-8.4 10.8h2.2z" fill="#f4b400"/><path d="M18.2 34.4h11.4L24 24.2 18.2 34.4z" fill="#0066da"/>');
  if (id === "calendar") return svg('<rect x="8" y="10" width="32" height="30" rx="6" fill="#1a73e8"/><rect x="8" y="10" width="32" height="9" rx="6" fill="#ea4335"/><rect x="8" y="15" width="32" height="4" fill="#ea4335"/><text x="24" y="34.5" text-anchor="middle" font-size="13" font-weight="800" fill="#fff">31</text>');
  if (id === "docs") return svg('<path d="M14 6h14l10 10v24a4 4 0 0 1-4 4H14a4 4 0 0 1-4-4V10a4 4 0 0 1 4-4z" fill="#4285f4"/><path d="M28 6v8a2 2 0 0 0 2 2h8" fill="#8ab4f8"/><path d="M16 24h16M16 29h16M16 34h11" stroke="#fff" stroke-width="2.2" stroke-linecap="round"/>');
  if (id === "sheets") return svg('<path d="M14 6h14l10 10v24a4 4 0 0 1-4 4H14a4 4 0 0 1-4-4V10a4 4 0 0 1 4-4z" fill="#0f9d58"/><path d="M28 6v8a2 2 0 0 0 2 2h8" fill="#81c995"/><path d="M16 22h16v16H16z" fill="#fff"/><path d="M16 27.3h16M16 32.6h16M21.3 22v16M26.6 22v16" stroke="#0f9d58" stroke-width="1.5"/>');
  if (id === "slides") return svg('<path d="M14 6h14l10 10v24a4 4 0 0 1-4 4H14a4 4 0 0 1-4-4V10a4 4 0 0 1 4-4z" fill="#f4b400"/><path d="M28 6v8a2 2 0 0 0 2 2h8" fill="#fdd663"/><rect x="16" y="22" width="16" height="12" rx="1.5" fill="#fff"/>');
  if (id === "github") return svg('<circle cx="24" cy="24" r="18" fill="#fff"/><path d="M24 10.5a13.5 13.5 0 0 0-4.3 26.3c.7.1.9-.3.9-.7v-2.4c-3.7.8-4.5-1.6-4.5-1.6-.6-1.5-1.4-1.9-1.4-1.9-1.2-.8.1-.8.1-.8 1.3.1 2 1.4 2 1.4 1.2 2 3.1 1.4 3.9.1.1-.9.5-1.4.8-1.8-2.9-.3-6-1.5-6-6.6 0-1.4.5-2.6 1.4-3.6-.1-.4-.6-1.8.1-3.6 0 0 1.1-.4 3.7 1.4a12.6 12.6 0 0 1 6.8 0c2.6-1.8 3.7-1.4 3.7-1.4.7 1.8.2 3.2.1 3.6.9 1 1.4 2.2 1.4 3.6 0 5.1-3.1 6.2-6 6.6.5.4.9 1.2.9 2.4v3.5c0 .4.2.8.9.7A13.5 13.5 0 0 0 24 10.5z" fill="#111"/>');
  if (id === "notion") return svg('<path d="M12.5 10.8 30.8 8.4l7.4 5.4v22.6L19.6 39.6 11.2 34.4V14.2z" fill="#111"/><path d="M17.4 16.2h14.2v16.8H17.4z" fill="#fff"/><path d="M20.2 19.4v10.8l3.1-6.4 3.2 6.4V19.4" fill="none" stroke="#111" stroke-width="2.1" stroke-linejoin="round"/>');
  return svg('<rect width="48" height="48" rx="14" fill="' + p.color + '"/><text x="24" y="30" text-anchor="middle" font-size="18" font-weight="800" fill="#fff">' + letter + "</text>");
}
function sharkMark() {
  return svg('<path d="M24 4.5 40.5 14v20L24 43.5 7.5 34V14L24 4.5z" fill="#3b82f6"/><path d="M24 8.2 37.2 15.6v16.8L24 39.8 10.8 32.4V15.6L24 8.2z" fill="#1d4ed8"/><ellipse cx="24" cy="25" rx="9.2" ry="7.4" fill="#dbeafe"/><circle cx="20.6" cy="23.6" r="1.5" fill="#0f172a"/><circle cx="27.4" cy="23.6" r="1.5" fill="#0f172a"/><path d="M20.8 28.2c1.4 1.5 5 1.5 6.4 0" fill="none" stroke="#0f172a" stroke-width="1.4" stroke-linecap="round"/>');
}
function orderedCatalog() {
  const featured = GRID_ORDER.map((id) => CATALOG.find((p) => p.id === id)).filter(Boolean);
  return featured.concat(CATALOG.filter((p) => GRID_ORDER.indexOf(p.id) < 0));
}
function dockIcon(kind) {
  if (kind === "home") return '<img class="nda-tabdock-ico" src="/mobile/assets/dot/dock-home-icon.png" alt="" width="26" height="26">';
  if (kind === "dot") return '<img class="nda-tabdock-robot" src="/mobile/assets/dot/robot-head-128-alpha.webp" alt="" width="46" height="46">';
  return '<img class="nda-tabdock-ico" src="/mobile/assets/dot/dock-more-icon.png" alt="" width="26" height="26">';
}

async function tokenOf(token) {
  try { return typeof token === "function" ? await token() : token; } catch (e) { return ""; }
}
async function fetchJson(url, opts) {
  try {
    const r = await fetch(url, opts);
    const j = await r.json().catch(() => ({ ok: false }));
    if (!j || typeof j !== "object") return {ok:false, _http:r.status};
    j._http = r.status;
    if (!r.ok) j.ok = false;
    return j;
  } catch (e) { return { ok: false }; }
}
async function assistantPost(token, body) {
  const tk = await tokenOf(token);
  return fetchJson("/api/assistant", { method: "POST", headers: { Authorization: "Bearer " + (tk || ""), "Content-Type": "application/json" }, body: JSON.stringify(body) });
}

export async function loadPluginRows(token) {
  const tk = await tokenOf(token);
  const headers = { Authorization: "Bearer " + (tk || ""), "Content-Type": "application/json" };
  const plugins = await fetchJson("/api/assistant?action=plugins_list", { method: "GET", headers });
  const list = (plugins && (plugins.plugins || plugins.items)) || [];
  return plugins && plugins.ok !== false && plugins._http === 200 && Array.isArray(list) ? list.filter(p => p && (p.id || p.provider || p.plugin_id)) : [];
}

export async function loadConnectorStatus(token) {
  const connected = new Set();
  const list = await loadPluginRows(token);
  list.forEach((p) => {
    if (p && p.connected === true) {
      connected.add(pluginKey(p.id || p.provider || p.plugin_id));
      connected.add(p.provider || p.id);
    }
  });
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
  win.classList.remove("nda-dot-open");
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
    const fail = () => { input.placeholder = "Проверете достъпа до микрофона"; input.focus(); };
    if (!SR) return fail();
    const rec = new SR();
    rec.lang = "bg-BG";
    rec.onerror = fail;
    rec.onresult = (e) => { input.value = (e.results[0] && e.results[0][0] && e.results[0][0].transcript) || ""; input.dispatchEvent(new Event("input")); };
    try { rec.start(); } catch (e) { fail(); }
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
  dock.classList.add("nda-sapphire-dock");
  dock.innerHTML =
    '<button type="button" data-tab="home" aria-label="Начало"><span class="nda-tabdock-cap">' + dockIcon("home") + "</span></button>" +
    '<i class="nda-tabdock-div" aria-hidden="true"></i>' +
    '<button type="button" data-tab="dot" aria-label="Dot"><span class="nda-tabdock-cap">' + dockIcon("dot") + "</span></button>" +
    '<i class="nda-tabdock-div" aria-hidden="true"></i>' +
    '<button type="button" data-tab="hub" aria-label="Още"><span class="nda-tabdock-cap">' + dockIcon("hub") + "</span></button>";
  dock.onclick = (e) => {
    const b = e.target.closest("[data-tab]"); if (!b) return;
    const tab = b.getAttribute("data-tab");
    if (tab === "home") { setTab(win, "home"); if (ctx.hidePage) ctx.hidePage(win); win.classList.remove("nda-hub-open", "nda-dot-open"); return; }
    if (tab === "dot") { setTab(win, "dot"); if (ctx.showDot) ctx.showDot(); return; }
    if (tab === "hub") { showHub(win, ctx); return; }
  };
  const page = win.querySelector(".nda-page");
  const open = page && !page.hidden;
  if (!open) setTab(win, "home");
  else if (page.classList.contains("nda-dot-page") || page.classList.contains("nda-dot-sapphire-page")) setTab(win, "dot");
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

function pluginTile(p, row) {
  const connected = !!(row && row.connected === true);
  const perm = (row && row.permission_mode) || "ask";
  if (!row) return '<article class="nda-plug-tile" aria-disabled="true"><span class="nda-plug-tile-ico">' + brandIcon(p.id) + '</span><b>' + esc(p.name) + '</b><small>Недостъпен</small></article>';
  if (!connected) {
    return '<article class="nda-plug-tile" data-id="' + esc(p.id) + '"><span class="nda-plug-tile-ico">' + brandIcon(p.id) + '</span><b>' + esc(p.name) + '</b><button type="button" class="nda-plug-connect" data-connect="' + esc(p.id) + '">🔌 Свържи</button></article>';
  }
  return '<article class="nda-plug-tile on" data-id="' + esc(p.id) + '"><span class="nda-plug-tile-ico">' + brandIcon(p.id) + '</span><b>' + esc(p.name) + '</b><span class="nda-plug-on">✓ Свързан' + (row.account_label ? " · " + esc(row.account_label) : "") + '</span><button type="button" class="nda-plug-connect on" data-disconnect="' + esc(p.id) + '">Прекъсни</button><label class="nda-plug-perm">Права<select data-perm="' + esc(p.id) + '">' + PERM_OPTS.map((o) => '<option value="' + o[0] + '"' + (o[0] === perm ? " selected" : "") + ">" + o[1] + "</option>").join("") + "</select></label></article>";
}

export async function showPluginsDirectory(win, token, ctx) {
  ctx = ctx || win._hubCtx || {};
  const page = ensurePage(win);
  page.className = "nda-page nda-hub-page nda-plugins-dir";
  hideComposer(win);
  page.innerHTML = '<div class="nda-plugdir nda-plug-sheet"><header class="nda-plug-hero"><div class="nda-plug-brand"><span class="nda-plug-mark" aria-hidden="true">' + sharkMark() + '</span><b>DeepShark</b></div><button type="button" class="nda-plug-close" data-back data-plug-close aria-label="Затвори">×</button><h1>Плъгини</h1></header>' +
    '<label class="nda-plug-search"><span aria-hidden="true">🔍</span><input type="search" placeholder="Търсене на плъгини" aria-label="Търсене на плъгини"></label>' +
    '<div class="nda-plug-scroll"><div class="nda-plug-grid" data-grid></div></div></div>';
  const close = () => { if (ctx.hidePage) ctx.hidePage(win); else { page.hidden = true; win.classList.remove("nda-hub-open", "nda-subpage"); } };
  page.querySelector("[data-plug-close]").onclick = close;
  const grid = page.querySelector("[data-grid]");
  const current = () => grid.isConnected && !page.hidden;
  let live = await loadPluginRows(token);
  if (!current()) return;
  function rowOf(id) {
    return live.find((p) => pluginKey(p.id || p.provider || p.plugin_id) === id || p.provider === id || p.id === id) || null;
  }
  function paint() {
    if (!current()) return;
    const term = ((page.querySelector(".nda-plug-search input") || {}).value || "").toLowerCase().trim();
    const rows = orderedCatalog().filter((p) => !term || (p.name + " " + p.subtitle + " " + p.sheet).toLowerCase().indexOf(term) >= 0);
    page.querySelector("[data-grid]").innerHTML = rows.map((p) => pluginTile(p, rowOf(p.id))).join("") || '<p class="nda-plug-empty">Няма съвпадения.</p>';
  }
  async function refresh() { live = await loadPluginRows(token); paint(); }
  page.querySelector(".nda-plug-search input").oninput = paint;
  page.onchange = async (e) => {
    const sel = e.target.closest("[data-perm]");
    if (!sel) return;
    await assistantPost(token, { action: "plugins_permission", provider: sel.getAttribute("data-perm"), plugin_id: sel.getAttribute("data-perm"), permission_mode: sel.value });
    await refresh();
  };
  page.onclick = async (e) => {
    const disc = e.target.closest("[data-disconnect]");
    if (disc) {
      e.preventDefault();
      await assistantPost(token, { action: "plugins_disconnect", provider: disc.getAttribute("data-disconnect"), plugin_id: disc.getAttribute("data-disconnect") });
      await refresh();
      return;
    }
    if (e.target.closest("[data-perm]")) return;
    const btn = e.target.closest("[data-connect], .nda-plug-tile");
    if (!btn) return;
    const id = btn.getAttribute("data-connect") || btn.getAttribute("data-id");
    const p = CATALOG.find((x) => x.id === id);
    if (!p) return;
    const row = rowOf(id);
    if (!row) return;
    if (row.connected === true && !btn.hasAttribute("data-connect")) return;
    if (row.oauth_url || row.auth_type === "oauth2") {
      const started = await assistantPost(token, { action: "plugins_oauth_start", provider: row.provider || id, plugin_id: id });
      const url = started && (started.url || started.auth_url || started.oauth_url);
      if (!current()) return;
      if (started.ok !== false && /^https:\/\//i.test(url || "")) {
        const link = document.createElement("a");
        link.href = url;
        link.rel = "noopener noreferrer";
        link.target = "_blank";
        link.textContent = "Продължете към входа в " + p.name;
        link.className = "nda-dot-work-btn";
        btn.replaceWith(link);
        window.addEventListener("focus", () => { if (current()) refresh(); }, {once:true});
        link.click();
      }
      else btn.textContent = "Входът не успя. Опитайте отново.";
      return;
    }
    openConnectModal(win, Object.assign({}, p, row, { id: p.id, name: p.name }), token, refresh);
  };
  paint();
  setTab(win, "hub");
}

export function openConnectModal(win, plugin, token, onDone) {
  let box = win.querySelector(".nda-modal");
  if (!box) {
    box = document.createElement("div");
    box.className = "nda-modal";
    box.setAttribute("data-ted-modal", "1");
    win.appendChild(box);
  }
  const fields = fieldsFor(plugin);
  box.hidden = false;
  box.innerHTML = '<form class="nda-card nda-lux-sheet nda-connect-modal" autocomplete="off" data-connect-modal="1">' +
    "<h3>Свързване с " + esc(plugin.name || plugin.id) + "</h3>" +
    '<p class="nda-connect-note">Данните отиват към Onyx 7.3 и не се записват в браузъра.</p>' +
    fields.map((f) => "<label>" + esc(f.label) + '</label><input name="' + esc(f.id) + '" type="' + (f.type === "password" ? "password" : "text") + '" autocomplete="' + (f.type === "password" ? "new-password" : "username") + '">').join("") +
    '<p class="nda-st" role="status"></p>' +
    '<button type="submit" class="go">Свържи</button>' +
    '<button type="button" class="go" data-close>Затвори</button></form>';
  const form = box.querySelector("form"), st = box.querySelector(".nda-st");
  const close = () => { box.hidden = true; fields.forEach((f) => { if (form.elements[f.id]) form.elements[f.id].value = ""; }); };
  box.onclick = (e) => { if (e.target === box) close(); };
  box.querySelector("[data-close]").onclick = close;
  form.onsubmit = async (e) => {
    e.preventDefault();
    const submit = form.querySelector("[type=submit]");
    if (submit.disabled) return;
    submit.disabled = true;
    const payload = {};
    fields.forEach((f) => { payload[f.id] = form.elements[f.id] ? form.elements[f.id].value : ""; });
    st.textContent = "Свързване…";
    const j = await assistantPost(token, { action: "plugins_connect", provider: plugin.provider || plugin.id, plugin_id: plugin.id, auth_type: plugin.auth_type, fields: payload, username: payload.username, password: payload.password, token: payload.token });
    fields.forEach((f) => { if (form.elements[f.id]) form.elements[f.id].value = ""; });
    if (!form.isConnected || box.hidden) return;
    if (!j || j.ok === false || j._http >= 400) {
      submit.disabled = false;
      st.textContent = fieldErrors(j);
      return;
    }
    st.textContent = "Свързан";
    if (onDone) onDone(plugin);
    setTimeout(() => { if (form.isConnected) close(); }, 420);
  };
}

export function openPluginConnectSheet(win, plugin, token, onDone) {
  openConnectModal(win, plugin, token, onDone);
}

export function mountAppsHub(win, ctx) {
  if (!win) return;
  win._hubCtx = ctx;
  paintDock(win, ctx);
}

export function renderPluginsDirectory(root, token, win) {
  showPluginsDirectory(win, token, win._hubCtx || { token });
}
