/* Тед · ChatGPT Pro 2026 обвивка + плъгини през /api/assistant (ключът на Onyx остава на сървъра). */
import { mountAppsHub, showPluginsDirectory, renderPluginsDirectory, openConnectModal as hubConnectModal } from "/mobile/ted-hub.mjs?v=27chatgpt27-lg43";
import { mountDot3D, mountDotList, colorFilter as driveColorFilter, avatarSrc as driveAvatarSrc } from "/mobile/crm/dot-3d-avatar.mjs?v=27chatgpt27-lg43";
import { workspaceTabsHtml, bindWorkspaceTabs, showWorkspaceTab, loadDotHistory, refreshHubActivityBadge, showHubActivity, dotApiId, dotApi } from "/mobile/ted-dot-workspace.mjs?v=27chatgpt27-lg53";
import { bindDotTaskHistory, refreshDotTaskHistory } from "/mobile/ted-dot-timeline.mjs?v=27chatgpt27-lg53";
const DEFAULT_PLUGINS = [
  { id: "gmail", name: "Gmail", subtitle: "Писма и чернови от вашата поща", fields: [{ id: "email", label: "Имейл", type: "email" }, { id: "password", label: "Парола за приложение", type: "password" }] },
  { id: "drive", name: "Google Drive", subtitle: "Файлове и папки", fields: [{ id: "email", label: "Имейл", type: "email" }, { id: "password", label: "Парола или токен", type: "password" }] },
  { id: "calendar", name: "Google Calendar", subtitle: "Огледи и срещи", fields: [{ id: "email", label: "Имейл", type: "email" }, { id: "password", label: "Парола или токен", type: "password" }] },
  { id: "notion", name: "Notion", subtitle: "Страници и бази", fields: [{ id: "token", label: "Вътрешен ключ", type: "password" }] },
  { id: "github", name: "GitHub", subtitle: "Хранилища и заявки", fields: [{ id: "username", label: "Потребител", type: "text" }, { id: "token", label: "Личен токен", type: "password" }] },
  { id: "slack", name: "Slack", subtitle: "Канали на екипа", fields: [{ id: "token", label: "Токен на бот", type: "password" }] },
  { id: "outlook", name: "Outlook", subtitle: "Поща на Microsoft", fields: [{ id: "email", label: "Имейл", type: "email" }, { id: "password", label: "Парола за приложение", type: "password" }] },
  { id: "custom_site", name: "Собствен сайт", subtitle: "Вход в избран сайт", fields: [{ id: "url", label: "Адрес на сайта", type: "url" }, { id: "username", label: "Потребител", type: "text" }, { id: "password", label: "Парола", type: "password" }] },
  { id: "crm", name: "CRM Имоти Надежда", subtitle: "Клиенти, имоти, календар", fields: [{ id: "email", label: "Служебен имейл", type: "email" }, { id: "password", label: "Парола", type: "password" }] },
  { id: "computer", name: "Облачен компютър", subtitle: "Браузър на Onyx VPS", fields: [{ id: "username", label: "Профил", type: "text" }, { id: "password", label: "Парола", type: "password" }] },
  { id: "web", name: "Търсене в интернет", subtitle: "Публични страници и обяви", fields: [{ id: "token", label: "Ключ по избор", type: "password" }] },
  { id: "files", name: "Файлове", subtitle: "Качване и сваляне", fields: [{ id: "token", label: "Ключ по избор", type: "password" }] }
];
const PERMS = [["ask", "Попитай всеки път"], ["allow_low_risk", "Разреши нискорискови"], ["allow_all", "Разреши всички"], ["blocked", "Блокирани"]];

function api(token, body) {
  return token().then((tk) => { if (!tk) throw new Error("Влезте в CRM."); return tk; }).then((tk) => fetch("/api/assistant", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + (tk || "") },
    body: JSON.stringify(body)
  })).then((r) => r.json().catch(() => ({ ok: false })));
}

function apiGet(token, action) {
  return token().then((tk) => { if (!tk) throw new Error("Влезте в CRM."); return tk; }).then((tk) => fetch("/api/assistant?action=" + encodeURIComponent(action), {
    method: "GET",
    headers: { Authorization: "Bearer " + (tk || "") }
  })).then((r) => r.json().catch(() => ({ ok: false })));
}

export function defaultPlugins() { return DEFAULT_PLUGINS.map((p) => Object.assign({ connected: false, permission: "ask" }, p)); }

function pluginRows(j) {
  const rows = (j && (j.plugins || j.items || j.data)) || [];
  if (j && j.ok !== false && Array.isArray(rows) && rows.length) {
    return rows.map((p) => Object.assign({}, DEFAULT_PLUGINS.find((d) => d.id === (p.id || p.plugin_id)) || {}, p, { id: p.id || p.plugin_id, name: p.name || p.title, subtitle: p.subtitle || p.description || "", connected: p.connected === true }));
  }
  return null;
}

export async function loadPlugins(token) {
  try {
    const live = pluginRows(await apiGet(token, "plugins_list")) || pluginRows(await api(token, { action: "plugins_list" })) || pluginRows(await api(token, { action: "site_chat_plugins" }));
    if (live) return live;
  } catch (e) {}
  return [];
}

export function openConnectModal(win, plugin, token, onDone) {
  if (hubConnectModal) { hubConnectModal(win, plugin, token, onDone); return; }
}

function maskUser(v) {
  const s = String(v || "");
  if (!s) return "••••";
  if (s.includes("@")) return s[0] + "•••@" + s.split("@")[1];
  return s.slice(0, 1) + "•••";
}
function escapeHtml(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

export function renderPluginsPage(root, token, win) {
  if (win) { renderPluginsDirectory(root, token, win); return; }
  root.innerHTML = '<div class="nda-setbody" style="width:100%"><div style="display:flex;align-items:center;gap:8px"><h2 style="flex:1;margin:0">Плъгини</h2><button type="button" class="nda-addpill" data-add>Добави</button></div>' +
    '<input class="nda-plug-search" type="search" placeholder="Търси плъгини" aria-label="Търси плъгини">' +
    '<div class="nda-tabs2"><button type="button" class="on" data-tab="plugins">Плъгини</button><button type="button" data-tab="skills">Умения</button></div>' +
    '<label>Подразбиращи се права <select data-defperm>' + PERMS.map((p) => '<option value="' + p[0] + '">' + p[1] + "</option>").join("") + "</select></label>" +
    '<div data-list></div></div>';
  const list = root.querySelector("[data-list]"), q = root.querySelector(".nda-plug-search");
  let plugins = defaultPlugins(), tab = "plugins";
  function paint() {
    const term = (q.value || "").toLowerCase();
    const rows = plugins.filter((p) => !term || (p.name + " " + p.subtitle).toLowerCase().includes(term));
    list.innerHTML = rows.map((p) => '<div class="nda-plug-row" data-id="' + escapeHtml(p.id) + '"><span class="nda-plug-ico">🔌</span><div class="nda-plug-meta"><b>' + escapeHtml(p.name) + "</b><small>" + escapeHtml(p.subtitle || "") + '</small></div><span class="nda-badge">' +
      (p.connected ? "Свързан · " + escapeHtml(p.saved_username_masked || "••••") : escapeHtml((PERMS.find((x) => x[0] === p.permission) || PERMS[0])[1])) +
      '</span><button type="button" class="nda-ico" data-act="' + (p.connected ? "more" : "plus") + '">' + (p.connected ? "…" : "+") + "</button></div>").join("") || "<p>Няма съвпадения.</p>";
  }
  q.oninput = paint;
  root.querySelector("[data-add]").onclick = () => openConnectModal(win, plugins.find((p) => p.id === "custom_site") || DEFAULT_PLUGINS[7], token, paint);
  root.querySelectorAll("[data-tab]").forEach((b) => { b.onclick = () => { tab = b.getAttribute("data-tab"); root.querySelectorAll("[data-tab]").forEach((x) => x.classList.toggle("on", x === b)); paint(); }; });
  list.onclick = (e) => {
    const row = e.target.closest("[data-id]"); if (!row) return;
    const p = plugins.find((x) => x.id === row.getAttribute("data-id")); if (!p) return;
    openConnectModal(win, p, token, paint);
  };
  loadPlugins(token).then((rows) => { plugins = rows; paint(); });
  paint();
}

function isNarrow() { return innerWidth < 900; }

const DESK_COLLAPSE_KEY = "deepshark-desktop-collapsed";
function readDeskCollapsed() {
  try { return localStorage.getItem(DESK_COLLAPSE_KEY) === "1"; } catch (e) { return false; }
}
function writeDeskCollapsed(on) {
  try { localStorage.setItem(DESK_COLLAPSE_KEY, on ? "1" : "0"); } catch (e) {}
}
function syncDesktopSidebar(win) {
  if (!win) return;
  if (isNarrow()) {
    win.classList.remove("nda-collapsed");
    return;
  }
  win.classList.remove("nda-drawer");
  win.classList.toggle("nda-collapsed", readDeskCollapsed());
}
function bindDesktopSidebar(win) {
  if (!win || win._deskSideBound) return;
  win._deskSideBound = true;
  syncDesktopSidebar(win);
  window.addEventListener("resize", () => syncDesktopSidebar(win));
}

function bindKeyboardViewport(win) {
  if (!win || win._kbBound) return;
  win._kbBound = true;
  // The keyboard moves the visual viewport, never the CRM document behind the overlay.
  const sync = () => {
    if (win.hidden || !win.isConnected) return;
    const vv = window.visualViewport;
    if (vv && Math.abs(vv.scale - 1) > 0.02) return;
    const height = Math.round(vv ? vv.height : window.innerHeight);
    const top = Math.round(vv ? vv.offsetTop : 0);
    win.style.setProperty("--vvh", height + "px");
    win.style.setProperty("--vv-top", top + "px");
    const active = document.activeElement;
    const focused = !!(active && win.contains(active) && /^(INPUT|TEXTAREA)$/.test(active.tagName));
    if (focused) win._kbHoldUntil = Date.now() + 560;
    const shrunk = height < window.innerHeight * 0.8;
    win.classList.toggle("nda-viewport-shrunk", shrunk);
    const mobile = window.innerWidth < 900;
    const hold = Date.now() < (win._kbHoldUntil || 0);
    win.classList.toggle("nda-keyboard-open", mobile && (shrunk || focused || hold));
  };
  win._kbSync = sync;
  window.addEventListener("resize", sync);
  if (window.visualViewport) {
    visualViewport.addEventListener("resize", sync);
    visualViewport.addEventListener("scroll", sync);
  }
  win.addEventListener("focusin", sync);
  win.addEventListener("focusout", () => setTimeout(sync, 580));
  sync();
}

function ensureViewportFit() {
  let meta = document.querySelector('meta[name="viewport"]');
  if (!meta) {
    meta = document.createElement("meta");
    meta.setAttribute("name", "viewport");
    document.head.appendChild(meta);
  }
  const cur = meta.getAttribute("content") || "";
  if (!/viewport-fit\s*=\s*cover/i.test(cur)) {
    meta.setAttribute("content", (cur ? cur.replace(/[,\s]+$/, "") + ", " : "width=device-width, initial-scale=1, ") + "viewport-fit=cover");
  }
  const standalone = window.navigator.standalone === true || (typeof matchMedia === "function" && matchMedia("(display-mode: standalone)").matches);
  document.documentElement.classList.toggle("nda-ios-standalone", !!standalone);
}

function pageHost(win) {
  return win.querySelector(".nda-main") || win;
}

function ensurePage(win) {
  const host = pageHost(win);
  let page = win.querySelector(".nda-page");
  const foot = host.querySelector && host.querySelector(".nda-foot");
  if (!page) {
    page = document.createElement("div");
    page.className = "nda-page nda-lux-sheet";
    if (foot) host.insertBefore(page, foot);
    else host.appendChild(page);
  } else if (page.parentElement !== host || (foot && page.nextElementSibling !== foot)) {
    if (foot) host.insertBefore(page, foot);
    else host.appendChild(page);
  }
  page.classList.add("nda-lux-sheet");
  return page;
}

function syncSubpage(win) {
  if (!win) return;
  const page = win.querySelector(".nda-page");
  const open = !!(page && !page.hidden);
  win.classList.toggle("nda-subpage", open);
  win.classList.toggle("nda-dot-open", !!(page && !page.hidden && page.classList.contains("nda-dot-sapphire-page")));
  const list = win.querySelector(".nda-list");
  const home = win.querySelector(".nda-home");
  const foot = win.querySelector(".nda-foot");
  const cases = win.querySelector(".nda-case");
  const dotOpen = !!(page && !page.hidden && page.classList.contains("nda-dot-sapphire-page"));
  if (open) {
    if (list) list.hidden = true;
    if (home) home.hidden = true;
    if (foot) {
      if (dotOpen) { foot.hidden = false; foot.style.removeProperty("display"); }
      else { foot.hidden = true; foot.style.setProperty("display", "none", "important"); }
    }
    if (cases) cases.hidden = true;
  } else if (foot) {
    foot.hidden = false;
    foot.style.removeProperty("display");
    if (cases) cases.hidden = false;
  }
}

function backBtnHtml() {
  return '<button type="button" class="nda-nav nda-back" data-back>← Назад към чата</button>';
}

export function unifyShell(win) {
  if (!win || win._unifying) return;
  win._unifying = true;
  try {
  win.classList.add("nda-gpt", "nda-gpt-ready");
  const main = win.querySelector(".nda-main");
  const list = win.querySelector(".nda-list");
  const foot = win.querySelector(".nda-foot");
  const home = win.querySelector(".nda-home");
  const page = win.querySelector(".nda-page");
  if (main && list && list.parentElement !== main) {
    if (home && home.parentElement === main) home.after(list);
    else main.appendChild(list);
  }
  if (main && foot && foot.parentElement !== main) main.appendChild(foot);
  if (main && page) {
    if (foot && foot.parentElement === main) main.insertBefore(page, foot);
    else if (page.parentElement !== main) main.appendChild(page);
  }
  syncSubpage(win);
  win.querySelectorAll(":scope > .tg-side, :scope > .tg-shade, :scope > .tg-pane").forEach((el) => {
    el.setAttribute("data-legacy-shell", "1");
    el.hidden = true;
    el.setAttribute("aria-hidden", "true");
  });
  win.querySelectorAll(".tg-empty, .tg-header, .tg-bottom").forEach((el) => { el.hidden = true; });
  const homes = [...win.querySelectorAll(".nda-home")];
  homes.slice(1).forEach((el) => el.remove());
  const greetings = [...win.querySelectorAll(".nda-greet")];
  greetings.slice(1).forEach((el) => el.remove());
  if (foot && !foot.querySelector(".nda-disclaimer")) {
    const note = document.createElement("p");
    note.className = "nda-disclaimer";
    note.textContent = "DeepShark може да греши. Проверявайте важното.";
    foot.appendChild(note);
  }
  // CSS owns the scroll lock. Leave the host page's inline overflow settings intact.
  document.documentElement.classList.toggle("nda-gpt-open", !win.hidden);
  if (win.hidden) {
    win._kbHoldUntil = 0;
    win.classList.remove("nda-keyboard-open", "nda-viewport-shrunk");
  } else {
    win._kbSync?.();
  }
  bindDotEscape(win);
  } finally { win._unifying = false; }
}

function visibleDotModals(win) {
  const sels = [
    ".nda-modal:not([hidden])",
    ".nda-newdot-modal:not([hidden])",
    ".nda-dot-modal:not([hidden])",
    ".nda-dot-handoff-sheet:not([hidden])",
    ".nda-dot-plus-menu:not([hidden])",
    ".nda-site-login:not([hidden])",
    "[data-hub-activity]:not([hidden])"
  ];
  const found = [];
  sels.forEach((sel) => {
    win.querySelectorAll(sel).forEach((el) => {
      if (!el.hidden) found.push(el);
    });
  });
  found.sort((a, b) => (Number(getComputedStyle(b).zIndex) || 0) - (Number(getComputedStyle(a).zIndex) || 0));
  return found;
}
function closeTopDotModal(win) {
  const box = visibleDotModals(win)[0];
  if (!box) return false;
  const closer = box.querySelector("[data-close], .nda-newdot-close");
  if (closer) closer.click();
  else box.hidden = true;
  return true;
}
function bindDotEscape(win) {
  if (!win || win._dotEsc) return;
  win._dotEsc = true;
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || win.hidden) return;
    if (!closeTopDotModal(win)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }, true);
}

function ensureLuxuryFonts() {
  if (document.querySelector("link[data-gpt-serif]")) return;
  const pre1 = document.createElement("link");
  pre1.rel = "preconnect"; pre1.href = "https://fonts.googleapis.com";
  const pre2 = document.createElement("link");
  pre2.rel = "preconnect"; pre2.href = "https://fonts.gstatic.com"; pre2.crossOrigin = "anonymous";
  const font = document.createElement("link");
  font.rel = "stylesheet";
  font.setAttribute("data-gpt-serif", "1");
  font.href = "https://fonts.googleapis.com/css2?family=Inter:wght@500;600;700;800&family=Playfair+Display:wght@700;800&display=swap";
  document.head.append(pre1, pre2, font);
}

function showSideSearch(win, ctx) {
  const box = win.querySelector("[data-side-search]");
  if (!box) return;
  box.hidden = !box.hidden;
  const input = box.querySelector("input");
  const hits = box.querySelector("[data-side-search-hits]");
  if (box.hidden || !input || !hits) return;
  const paint = () => {
    const term = (input.value || "").toLowerCase().trim();
    const projects = (win._projects || []).filter((p) => !term || String(p.title || "").toLowerCase().includes(term));
    const chats = [...win.querySelectorAll(".nda-side [data-ted-thread]")].map((el) => ({ el, label: (el.textContent || "").trim() })).filter((c) => !term || c.label.toLowerCase().includes(term));
    hits.innerHTML = projects.map((p) => '<button type="button" class="nda-nav" data-search-project="' + escapeHtml(p.id) + '"><span>' + escapeHtml(p.title) + "</span></button>").join("") +
      chats.map((c, i) => '<button type="button" class="nda-nav" data-search-chat="' + i + '"><span>' + escapeHtml(c.label) + "</span></button>").join("") ||
      "<p>Няма съвпадения.</p>";
    hits.querySelectorAll("[data-search-project]").forEach((b) => {
      b.onclick = () => openUserProject(win, win._gptToken, (win._projects || []).find((p) => p.id === b.getAttribute("data-search-project")));
    });
    hits.querySelectorAll("[data-search-chat]").forEach((b) => {
      b.onclick = () => { const hit = chats[Number(b.getAttribute("data-search-chat"))]; if (hit && hit.el) hit.el.click(); };
    });
  };
  input.oninput = paint;
  paint();
  input.focus();
  if (ctx && ctx.historyAction && !(win._projects || []).length && !win.querySelector("[data-ted-thread]")) ctx.historyAction("search");
}

function challengeOf(payload) {
  if (!payload || typeof payload !== "object") return null;
  if (payload.site_login_required) return payload.site_login_required;
  if (payload.type === "site_login_required" || payload.challenge_id) return payload;
  if (Array.isArray(payload.events)) return payload.events.find((e) => e && (e.type === "site_login_required" || e.challenge_id)) || null;
  return null;
}

export function showSiteLogin(win, challenge, token) {
  if (!win || !challenge || !challenge.challenge_id) return;
  let box = win.querySelector(".nda-site-login");
  if (!box) {
    box = document.createElement("div");
    box.className = "nda-site-login";
    win.appendChild(box);
  }
  const otp = challenge.challenge_type === "otp_2fa";
  const domain = challenge.domain || "";
  box.hidden = false;
  box.innerHTML = '<form class="nda-site-login-card" autocomplete="off" data-site-login="1">' +
    "<h3>" + escapeHtml(challenge.title || ("Вход в " + (domain || "сайта"))) + "</h3>" +
    (domain ? '<p class="nda-site-login-domain">' + escapeHtml(domain) + (challenge.url ? " · " + escapeHtml(challenge.url) : "") + "</p>" : "") +
    (otp
      ? '<label>Код за потвърждение</label><input name="code" type="password" inputmode="numeric" autocomplete="one-time-code">'
      : '<label>Потребител</label><input name="username" type="text" autocomplete="username"><label>Парола</label><input name="password" type="password" autocomplete="new-password">') +
    (otp ? "" : '<label class="nda-site-login-save"><input type="checkbox" name="save_to_vault"> Запази в защитения сейф</label>') +
    '<p class="nda-st" role="status"></p>' +
    (challenge.has_saved_login ? '<button type="button" class="nda-site-login-saved" data-saved>Използвай запазен вход</button>' : "") +
    '<button type="submit" class="nda-site-login-go">Продължи</button>' +
    '<button type="button" class="nda-site-login-take" data-take>Поемете контрола (Облачен компютър)</button>' +
    '<button type="button" class="nda-site-login-cancel" data-cancel>Отказ</button></form>';
  const form = box.querySelector("form"), st = box.querySelector(".nda-st");
  const wipe = () => { form.querySelectorAll("input").forEach((i) => { if (i.type !== "checkbox") i.value = ""; }); };
  const close = () => { wipe(); box.hidden = true; };
  const post = (body) => api(token || win._gptToken, body);
  box.querySelector("[data-cancel]").onclick = async () => {
    await post({ action: "site_login_cancel", challenge_id: challenge.challenge_id });
    close();
  };
  const take = box.querySelector("[data-take]");
  if (take) take.onclick = async () => {
    await post({ action: "computer_take_control", session_id: challenge.session_id });
    const ctx = win._gptCtx;
    if (ctx && ctx.openTedTool) ctx.openTedTool("computer");
  };
  const saved = box.querySelector("[data-saved]");
  if (saved) saved.onclick = async () => {
    st.textContent = "Потвърждаване…";
    const j = await post({ action: "site_login_submit", challenge_id: challenge.challenge_id, use_saved_login: true, confirm_saved_login: true });
    wipe();
    if (j && j.status === "otp_required" && j.site_login_required) { showSiteLogin(win, j.site_login_required, token); return; }
    if (!j || j.ok === false) { st.textContent = (j && (j.error || j.detail)) || "Входът не успя."; return; }
    close();
  };
  form.onsubmit = async (e) => {
    e.preventDefault();
    const body = { action: "site_login_submit", challenge_id: challenge.challenge_id };
    if (otp) body.code = form.elements.code ? form.elements.code.value : "";
    else {
      body.username = form.elements.username ? form.elements.username.value : "";
      body.password = form.elements.password ? form.elements.password.value : "";
      body.save_to_vault = !!(form.elements.save_to_vault && form.elements.save_to_vault.checked);
    }
    st.textContent = "Изпращане…";
    const j = await post(body);
    wipe();
    if (j && (j.status === "otp_required" || (j.site_login_required && j.site_login_required.challenge_type === "otp_2fa"))) {
      showSiteLogin(win, j.site_login_required || Object.assign({}, challenge, { challenge_type: "otp_2fa", challenge_id: (j.site_login_required && j.site_login_required.challenge_id) || challenge.challenge_id }), token);
      return;
    }
    if (!j || j.ok === false) { st.textContent = (j && (j.error || j.detail)) || "Входът не успя."; return; }
    close();
  };
}

function bindSiteLogin(win, token) {
  if (!win || win._siteLoginBound) return;
  win._siteLoginBound = true;
  window.addEventListener("deepshark-site-login", (e) => {
    const challenge = challengeOf(e.detail) || e.detail;
    if (challenge) showSiteLogin(win, challenge, token);
  });
}

export function mountShell(ctx) {
  const { win, token, prefs, savePrefs, closeChat, openDotCall, pickChat, openTedTool, draft } = ctx;
  if (!win) return;
  win._gptCtx = ctx;
  win._gptToken = token;
  ensureLuxuryFonts();
  ensureViewportFit();
  if (win.classList.contains("nda-gpt-ready") && win.querySelector(".nda-side")) { unifyShell(win); wireMessageChrome(win); hideLegacyPills(); mountHubFromShell(win, ctx); refreshProjects(win, token); paintProjectBar(win); bindDesktopSidebar(win); bindSiteLogin(win, token); bindKeyboardViewport(win); return; }
  win.classList.add("nda-gpt", "nda-gpt-ready");
  if (prefs && prefs.theme === "dark") { win.classList.add("nda-gpt-dark"); document.documentElement.classList.add("nda-gpt-dark"); }
  if (!win.querySelector(".nda-side")) {
    const side = document.createElement("aside");
    side.className = "nda-side";
    side.innerHTML = '<div class="nda-side-h"><button type="button" class="nda-ico nda-side-close" data-act="collapse" aria-label="Прибери менюто">' + (isNarrow() ? "✕" : "⇤") + "</button></div>" +
      '<div class="nda-side-scroll">' +
      '<nav class="nda-side-primary" aria-label="Основно меню">' +
      '<button type="button" class="nda-nav nda-side-primary-item" data-act="new"><span class="nda-side-ico" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 11.2 12 4.5l8 6.7V20H14.2v-5.2H9.8V20H4z"/></svg></span><span>Начало</span></button>' +
      '<button type="button" class="nda-nav nda-side-primary-item" data-act="dot"><span class="nda-side-ico" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 2.6v2.3"/><circle cx="12" cy="2.35" r="0.85"/><rect x="4.3" y="5.5" width="15.4" height="14.1" rx="6.3"/><circle cx="3.55" cy="12.4" r="1.65"/><circle cx="20.45" cy="12.4" r="1.65"/><rect x="6.7" y="9.05" width="10.6" height="6.5" rx="3.15"/><path d="M9.25 12.85c.9.9 4.6.9 5.5 0"/></svg></span><span data-dot-label>Моите DOT</span></button>' +
      '<button type="button" class="nda-nav nda-side-primary-item" data-act="hub"><span class="nda-side-ico" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="7" cy="7" r="2.3"/><circle cx="17" cy="7" r="2.3"/><circle cx="7" cy="17" r="2.3"/><circle cx="17" cy="17" r="2.3"/></svg></span><span>Повече</span></button>' +
      "</nav>" +
      '<h2 class="nda-sec-title">Закачено</h2>' +
      '<div class="nda-kicker" data-thread-group="pinned" hidden>Закачено</div>' +
      '<div class="nda-proj-list" data-proj-list></div>' +
      '<button type="button" class="nda-nav nda-side-item nda-see-all" data-act="see-all"><span class="nda-side-ico" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M6.2 9.2 12 15l5.8-5.8"/></svg></span><span>Вижте всички</span></button>' +
      '<div class="nda-see-all-panel" hidden>' +
      '<button type="button" class="nda-nav" data-act="projects"><span>📁 Проекти</span></button>' +
      '<button type="button" class="nda-nav" data-act="agents"><span>🤖 Агенти</span></button>' +
      '<button type="button" class="nda-nav" data-act="site"><span>🌐 Сайт</span></button>' +
      '<button type="button" class="nda-nav" data-act="code"><span>💻 Кодекс</span></button>' +
      '<button type="button" class="nda-nav" data-act="plugins"><span>🔌 Плъгини</span></button>' +
      '<button type="button" class="nda-nav" data-act="computer"><span>🖥️ Компютър</span></button>' +
      '<button type="button" class="nda-nav" data-act="cards"><span>📊 Карти / Планове</span></button>' +
      '<button type="button" class="nda-nav" data-act="learn"><span>🧠 Научено</span></button>' +
      "</div>" +
      '<h2 class="nda-sec-title">Чатове</h2>' +
      '<div class="nda-kicker" data-thread-group="recent" hidden>Чатове</div>' +
      '<div class="nda-side-search" data-side-search hidden><input type="search" placeholder="Търсене в чатове и проекти" aria-label="Търсене в чатове и проекти"><div data-side-search-hits></div></div>' +
      "</div>" +
      '<div class="nda-side-f nda-side-dock">' +
      '<button type="button" class="nda-glass-pill nda-new-sapphire" data-act="new"><span aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 20h4l10-10-4-4L4 16v4z"/></svg></span> Нов</button>' +
      '<div class="nda-side-dock-r">' +
      '<div class="nda-glass-pill nda-glass-split"><button type="button" data-act="search" aria-label="Търсене"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="11" cy="11" r="6"/><path d="M16 16l4 4"/></svg></button><span class="nda-glass-div" aria-hidden="true"></span><button type="button" data-act="settings" aria-label="Настройки"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9c.3.6.9 1 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg></button></div>' +
      "</div></div>";
    win.insertBefore(side, win.firstChild);
    const shade = document.createElement("button");
    shade.type = "button"; shade.className = "nda-shade"; shade.setAttribute("aria-label", "Скрий менюто");
    bindPress(shade, () => {
      win.classList.remove("nda-drawer");
    });
    win.appendChild(shade);
    win.addEventListener("ted-thread-open", () => {
      win.classList.remove("nda-drawer");
      hidePage(win);
    });
    side.addEventListener("click", (e) => {
      const b = e.target.closest("[data-act]"); if (!b) return;
      const a = b.getAttribute("data-act");
      if (a === "new" && ctx.historyAction) {
        clearActiveProject(win); hidePage(win);
        win.classList.remove("nda-drawer");
        ctx.historyAction("new");
        return;
      }
      if (a === "collapse") toggleDrawer(win);
      if (a === "new") { const list = win.querySelector(".nda-list"); if (list) list.innerHTML = ""; paintHome(win); hidePage(win); }
      if (a === "hub") {
        if (typeof win._hubCtx === "object") {
          import("/mobile/ted-hub.mjs?v=27chatgpt27-lg43").then((hub) => hub.showHub(win, win._hubCtx)).catch(() => showPluginsDirectory(win, token, win._hubCtx));
        } else showPluginsDirectory(win, token, win._hubCtx);
      }
      if (a === "plugins") showPluginsDirectory(win, token, win._hubCtx);
      if (a === "settings") showPage(win, "settings", token, prefs, savePrefs);
      if (a === "dot") showDotHub(win, token, ctx);
      if (a === "agents") showAgentsPage(win, token, ctx);
      if (a === "site") openSiteMode(win, draft);
      if (a === "code") showCodePage(win, draft);
      if (a === "projects") showProjectsPage(win, draft, token);
      if (a === "computer" && openTedTool) openTedTool("computer");
      if (a === "learn" && openTedTool) openTedTool("learn");
      if (a === "cards" && draft) draft("/graphic-card ");
      if (a === "search") { showSideSearch(win, ctx); return; }
      if (a === "see-all") {
        win._projAll = !win._projAll;
        const panel = side.querySelector(".nda-see-all-panel");
        if (panel) panel.hidden = true;
        refreshProjects(win, token);
        const lab = side.querySelector(".nda-see-all span:last-child");
        if (lab) lab.textContent = win._projAll ? "Покажи по-малко" : "Вижте всички";
        return;
      }
      if (a === "new-project") { createUserProject(win, token); return; }
      if (a === "new") clearActiveProject(win);
      if (isNarrow() && a !== "collapse" && a !== "see-all" && a !== "search") win.classList.remove("nda-drawer");
    });
  }
  const header = win.querySelector(".nda-h");
  if (header && !header.querySelector("[data-gpt-menu]")) {
    const menu = document.createElement("button");
    menu.type = "button"; menu.className = "nda-ico"; menu.setAttribute("data-gpt-menu", "1"); menu.setAttribute("aria-label", "Меню"); menu.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 7h14M5 12h14M5 17h14"/></svg>';
    bindPress(menu, () => toggleDrawer(win));
    header.insertBefore(menu, header.firstChild);
    const close = header.querySelector(".nda-x");
    if (close) { close.setAttribute("aria-label", "Към CRM"); close.title = "Към CRM"; }
    const title = header.querySelector(".nda-t b");
    if (title) {
      title.classList.add("nda-glass-text");
      if (!title.textContent || title.textContent === "Нов чат") title.textContent = "DeepShark";
      const wrap = title.parentElement;
      if (wrap && !wrap.querySelector(".nda-model-sub")) {
        const sub = document.createElement("small");
        sub.className = "nda-model-sub";
        sub.textContent = "Onyx 7.3";
        wrap.appendChild(sub);
      }
    }
  }
  mountMoreMenu(win);
  mountHeaderTools(win, openDotCall);
  wireDesktopAlerts(win);
  paintHome(win);
  setTimeout(() => { paintHome(win); unifyShell(win); }, 50);
  setTimeout(() => { paintHome(win); unifyShell(win); }, 400);
  wireComposer(win, { openDotCall, pickChat, token });
  bindUnifiedDotComposer(win, token);
  wireMentions(win, token);
  const list = win.querySelector(".nda-list");
  if (list) new MutationObserver(() => paintHome(win)).observe(list, { childList: true });
  new MutationObserver(() => unifyShell(win)).observe(win, { childList: true, attributes: true, attributeFilter: ["hidden"] });
  unifyShell(win);
  wireMessageChrome(win);
  hideLegacyPills();
  mountHubFromShell(win, ctx);
  refreshProjects(win, token);
  paintProjectBar(win);
  mountJumpDown(win);
  bindDesktopSidebar(win);
  bindSiteLogin(win, token);
  bindKeyboardViewport(win);
}

function mountJumpDown(win) {
  const main = win.querySelector(".nda-main");
  const list = win.querySelector(".nda-list");
  if (!main || !list || main.querySelector(".nda-jump")) return;
  const jump = document.createElement("button");
  jump.type = "button";
  jump.className = "nda-jump";
  jump.setAttribute("aria-label", "Към последните съобщения");
  jump.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 9l6 6 6-6"/></svg>';
  jump.addEventListener("click", () => { list.scrollTop = list.scrollHeight; });
  main.appendChild(jump);
  const sync = () => {
    const gap = list.scrollHeight - list.scrollTop - list.clientHeight;
    jump.hidden = gap < 50 || list.hidden || !list.querySelector(".nda-m");
  };
  if (window.ResizeObserver) new ResizeObserver(sync).observe(list);
  list.addEventListener("scroll", sync, { passive: true });
  new MutationObserver(sync).observe(list, { childList: true, subtree: true });
  sync();
}

function mountHubFromShell(win, ctx) {
  const token = ctx && ctx.token;
  mountAppsHub(win, {
    token,
    draft: ctx && ctx.draft,
    openTedTool: ctx && ctx.openTedTool,
    hidePage,
    showDot: () => showDotHub(win, token, ctx),
    showProjects: () => showProjectsPage(win, ctx && ctx.draft, token),
    showCode: () => showCodePage(win, ctx && ctx.draft),
    showSettings: () => showPage(win, "settings", token, ctx && ctx.prefs, ctx && ctx.savePrefs),
    showSite: () => openSiteMode(win, ctx && ctx.draft)
  });
}

function notifyPref() {
  try { return localStorage.getItem("deepshark-desktop-notify") === "1"; } catch (e) { return false; }
}
function setNotifyPref(on) {
  try { localStorage.setItem("deepshark-desktop-notify", on ? "1" : "0"); } catch (e) {}
}
function bubbleBadge(n) {
  const fab = document.querySelector(".nda-fab");
  if (!fab) return;
  let b = fab.querySelector(".n");
  if (!n) { if (b) b.remove(); return; }
  if (!b) { b = document.createElement("span"); b.className = "n"; fab.appendChild(b); }
  b.textContent = n > 99 ? "99+" : String(n);
}
function fireDeepSharkNotice(body) {
  bubbleBadge((Number(document.querySelector(".nda-fab .n") && document.querySelector(".nda-fab .n").textContent) || 0) + 1);
  if (!notifyPref() || typeof Notification === "undefined" || Notification.permission !== "granted") return;
  if (!document.hidden && !window._deepSharkBubble) return;
  try {
    const note = new Notification("DeepShark · Onyx 7.3", { body: String(body || "Нов отговор").slice(0, 140), icon: "/mobile/crm/assets/ted-avatar-v1.webp" });
    note.onclick = () => { try { window.focus(); } catch (e) {} note.close(); };
  } catch (e) {}
}
function wireDesktopAlerts(win) {
  const list = win.querySelector(".nda-list");
  if (!list || list._gptNotify) return;
  list._gptNotify = true;
  new MutationObserver((records) => {
    records.forEach((rec) => {
      rec.addedNodes.forEach((node) => {
        if (!node.classList || !node.classList.contains("nda-m") || !node.classList.contains("a") || node.classList.contains("wait")) return;
        const text = (node.innerText || "").replace(/\s+/g, " ").trim();
        if (!text || /С какво да помогна|Здравейте! Аз съм/.test(text)) return;
        fireDeepSharkNotice(text);
      });
    });
  }).observe(list, { childList: true });
}
async function ensureNotifyPermission() {
  if (typeof Notification === "undefined") return "unsupported";
  if (Notification.permission === "granted") return "granted";
  try { return await Notification.requestPermission(); } catch (e) { return Notification.permission; }
}
async function launchDesktopBubble(win) {
  await ensureNotifyPermission();
  setNotifyPref(true);
  window._deepSharkBubble = true;
  const restore = () => {
    window._deepSharkBubble = false;
    if (win && win.parentElement !== document.body) document.body.appendChild(win);
    win.hidden = false;
    win.classList.remove("nda-gpt-compact");
  };
  if (window.documentPictureInPicture && window.documentPictureInPicture.requestWindow) {
    try {
      const pip = await window.documentPictureInPicture.requestWindow({ width: 420, height: 640 });
      [...document.styleSheets].forEach((sheet) => {
        try {
          if (sheet.href) {
            const link = pip.document.createElement("link");
            link.rel = "stylesheet";
            link.href = sheet.href;
            pip.document.head.appendChild(link);
          }
        } catch (e) {}
      });
      pip.document.body.style.margin = "0";
      pip.document.body.style.background = "#1E0B13";
      pip.document.body.appendChild(win);
      win.hidden = false;
      pip.addEventListener("pagehide", restore);
      return;
    } catch (e) {}
  }
  try { window.open(location.href, "DeepSharkBubble", "popup=yes,width=420,height=660"); } catch (e) {}
  win.hidden = true;
  const fab = document.querySelector(".nda-fab");
  if (fab) fab.hidden = false;
  win._bubbleRestore = restore;
}
function mountHeaderTools(win, openDotCall) {
  const header = win.querySelector(".nda-h");
  if (!header || header.querySelector(".nda-h-tools")) return;
  const tools = document.createElement("div");
  tools.className = "nda-h-tools";
  const wave = document.createElement("button");
  wave.type = "button";
  wave.className = "nda-ico nda-h-wave";
  wave.setAttribute("aria-label", "Гласов разговор с DeepShark");
  wave.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 10v4M8 7v10M12 4v16M16 8v8M20 11v2"/></svg>';
  wave.addEventListener("click", () => { if (typeof openDotCall === "function") openDotCall(); });
  const more = header.querySelector("[data-gpt-more-btn]");
  const close = header.querySelector(".nda-x");
  header.appendChild(tools);
  tools.appendChild(wave);
  if (more) tools.appendChild(more);
  if (close) tools.appendChild(close);
}

function mountMoreMenu(win) {
  const header = win.querySelector(".nda-h");
  if (!header || header.querySelector("[data-gpt-more-btn]")) return;
  const more = document.createElement("button");
  more.type = "button";
  more.className = "nda-ico";
  more.setAttribute("data-gpt-more-btn", "1");
  more.setAttribute("aria-label", "Още");
  more.innerHTML = '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="6" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="18" cy="12" r="1.7"/></svg>';
  const close = header.querySelector(".nda-x");
  if (close) header.insertBefore(more, close);
  else header.appendChild(more);
  more.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    let menu = win.querySelector("[data-gpt-more-menu]");
    if (menu) { menu.remove(); return; }
    menu = document.createElement("div");
    menu.setAttribute("data-gpt-more-menu", "1");
    menu.className = "nda-more nda-lux-sheet";
    const on = notifyPref() && typeof Notification !== "undefined" && Notification.permission === "granted";
    menu.innerHTML =
      '<button type="button" data-more="bubble"><span><i class="nda-emo" aria-hidden="true">🫧</i> Балонче на десктопа</span><small>Плаващ прозорец над всички приложения</small></button>' +
      '<button type="button" data-more="notify"><span><i class="nda-emo" aria-hidden="true">🔔</i> Десктоп известия</span><small data-notify-state>' + (on ? "ВКЛ" : "ИЗКЛ") + "</small></button>" +
      '<button type="button" data-more="screen"><span><i class="nda-emo" aria-hidden="true">⛶</i> Цял екран / Компактен</span><small>' + (win.classList.contains("nda-gpt-compact") ? "Компактен" : "Цял екран") + "</small></button>";
    header.appendChild(menu);
    menu.addEventListener("click", async (ev) => {
      const btn = ev.target.closest("[data-more]");
      if (!btn) return;
      const kind = btn.getAttribute("data-more");
      if (kind === "bubble") { menu.remove(); await launchDesktopBubble(win); }
      if (kind === "notify") {
        const perm = await ensureNotifyPermission();
        const next = !(notifyPref() && perm === "granted");
        setNotifyPref(next && perm === "granted");
        const state = menu.querySelector("[data-notify-state]");
        if (state) state.textContent = notifyPref() ? "ВКЛ" : "ИЗКЛ";
      }
      if (kind === "screen") {
        win.classList.toggle("nda-gpt-compact");
        menu.remove();
      }
    });
  });
  document.addEventListener("click", (e) => {
    const menu = win.querySelector("[data-gpt-more-menu]");
    if (!menu) return;
    if (e.target.closest("[data-gpt-more-btn]") || e.target.closest("[data-gpt-more-menu]")) return;
    menu.remove();
  });
}

function hideLegacyPills() {
  document.querySelectorAll("#ted-cloud-computer-open, #ted-subagents-fab, [data-testid='mobile-bridge-open'], [data-testid='mobile-cloud-open']").forEach((el) => {
    el.hidden = true;
    el.setAttribute("aria-hidden", "true");
    el.style.setProperty("display", "none", "important");
  });
}

function toggleDrawer(win) {
  if (isNarrow()) {
    win.classList.toggle("nda-drawer");
  } else {
    win.classList.toggle("nda-collapsed");
    writeDeskCollapsed(win.classList.contains("nda-collapsed"));
  }
}

function bindPress(el, fn) {
  if (!el || el._gptPress) return;
  el._gptPress = true;
  el.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    fn(e);
  });
}

function paintHome(win) {
  unifyShell(win);
  const list = win.querySelector(".nda-list");
  let home = win.querySelector(".nda-home");
  const empty = list && !list.querySelector(".nda-m, .nda-emb");
  if (!home) {
    home = document.createElement("div");
    home.className = "nda-home";
    home.innerHTML = '<p class="nda-hello">Здравей отново ✨</p><h1 class="nda-greet nda-glass-text">Откъде да започнем?</h1><div class="nda-tips"></div>';
    const tips = home.querySelector(".nda-tips");
    [["📊 Интерактивна план-карта", "/graphic-card Направи план за оглед"], ["🖥️ Облачен компютър", "Отвори облачния компютър"], ["⚖️ Правна проверка на имот", "Направи правна проверка на имот"], ["🌐 Сайт и обяви", "Отвори imotinadezhda.bg и помогни със сайта и обявите"], ["💻 Кодекс", "Отвори режим Кодекс: Basic · Pro · Ultra · UltraCode"]].forEach(([label, q]) => {
      const b = document.createElement("button");
      b.type = "button"; b.className = "nda-tip"; b.innerHTML = "<span>" + label + '</span><span class="x" aria-label="Скрий">×</span>';
      b.onclick = (e) => { if (e.target.classList.contains("x")) { b.remove(); return; } const ta = win.querySelector(".nda-c textarea"); if (ta) { ta.value = q; ta.dispatchEvent(new Event("input")); ta.focus(); } };
      tips.appendChild(b);
    });
    const main = win.querySelector(".nda-main") || win;
    const foot = win.querySelector(".nda-foot");
    if (foot) main.insertBefore(home, list || foot); else main.appendChild(home);
  }
  const meta = window.ND?.user?.user_metadata;
  const firstName = String(window.ND?.broker?.name || meta?.first_name || meta?.full_name || "").trim().split(/\s+/)[0];
  const hello = home.querySelector(".nda-hello");
  const welcome = "Здравей отново" + (firstName && firstName.length <= 30 && !firstName.includes("@") ? ", " + firstName : "") + " ✨";
  if (hello && hello.textContent !== welcome) hello.textContent = welcome;
  const onlyIntro = list && ![...list.querySelectorAll(".nda-m.u")].length && [...list.querySelectorAll(".nda-m.a")].every((m) => /С какво да помогна|Здравейте! Аз съм/.test(m.textContent || ""));
  const page = win.querySelector(".nda-page");
  const pageOpen = !!(page && !page.hidden);
  const showHome = (empty || onlyIntro) && !pageOpen;
  home.hidden = !showHome;
  if (list) list.hidden = pageOpen || !!showHome;
  if (document.body.classList.contains("nda-standalone") && !win.querySelector(".nda-c textarea") && window.NDAsh && typeof window.NDAsh.show === "function") window.NDAsh.show();
  syncSubpage(win);
}

function wireComposer(win, ctx) {
  const foot = win.querySelector(".nda-foot");
  if (!foot) return;
  const sync = () => {
    const c = foot.querySelector(".nda-c"); if (!c) return;
    const ta = c.querySelector("textarea"), snd = c.querySelector(".snd"), orb = c.querySelector(".dotcall");
    const agent = win._activeDot;
    if (ta) {
      if (agent) {
        ta.placeholder = "Съобщение до " + (agent.name || "DOT") + "…";
        ta.setAttribute("aria-label", "Съобщение до " + (agent.name || "DOT"));
      } else {
        ta.placeholder = window.innerWidth < 430 ? "Напишете…" : "Попитайте DeepShark...";
        ta.setAttribute("aria-label", "Съобщение до DeepShark");
      }
    }
    const files = win.querySelector("[data-dot-files]");
    const has = !!(ta && ta.value.trim()) || !!(files && files.files && files.files.length);
    if (snd) snd.hidden = !has;
    if (orb) orb.hidden = has;
    const lv = c.querySelector(".nda-lv b");
    if (lv && !/Onyx/.test(c.querySelector(".nda-lv").textContent)) {
      /* чипът остава нивото; етикетът се допълва в paintLevel */
    }
  };
  foot.addEventListener("input", sync);
  new MutationObserver(sync).observe(foot, { childList: true, subtree: true });
  sync();
  if (!foot.querySelector(".nda-disclaimer")) {
    const note = document.createElement("p");
    note.className = "nda-disclaimer";
    note.textContent = "DeepShark може да греши. Проверявайте важното.";
    foot.appendChild(note);
  }
  const att = foot.querySelector(".att");
  if (att && !att._gpt) {
    att._gpt = true;
    att.addEventListener("click", (e) => {
      if (innerWidth < 1) return;
    }, true);
  }
}

function hidePage(win) {
  const page = win.querySelector(".nda-page");
  if (page) {
    page.hidden = true;
    page.classList.remove("nda-dot-sapphire-page", "nda-dot-page");
  }
  win.classList.remove("nda-hub-open", "nda-dot-open");
  win._activeDot = null;
  restoreHomeChrome(win);
  [".nda-newdot-modal", ".nda-dot-handoff-sheet", ".nda-dot-plus-menu", "[data-hub-activity]", "[data-task-modal]"].forEach((sel) => {
    const box = win.querySelector(sel);
    if (box) box.hidden = true;
  });
  syncSubpage(win);
  paintHome(win);
  if (win._hubCtx) mountAppsHub(win, win._hubCtx);
}

function fillDraft(win, draft, text) {
  hidePage(win);
  if (draft) { draft(text); return; }
  const ta = win.querySelector(".nda-c textarea");
  if (ta) { ta.value = text; ta.dispatchEvent(new Event("input")); ta.focus(); }
}

function openSiteMode(win, draft) {
  fillDraft(win, draft, "Отвори imotinadezhda.bg и помогни със сайта, CRM и обявите.");
}

function showCodePage(win, draft) {
  const page = pageRoot(win);
  page.classList.remove("nda-dot-page", "nda-dot-sapphire-page");
  const presets = [
    ["Basic", "Бърз код и кратки поправки"],
    ["Pro", "По-дълбока проверка и структура"],
    ["Ultra", "Пълен преглед на модул и тестове"],
    ["UltraCode", "Максимален coding режим за сайтове и CRM"]
  ];
  page.classList.add("nda-sub-ivory");
  page.innerHTML = '<div class="nda-code-page"><header class="nda-sub-top">' + backBtnHtml() + '</header><h2>💻 Кодекс</h2><p>Избери coding preset: Basic · Pro · Ultra · UltraCode</p><div class="nda-code-grid">' +
    presets.map((p) => '<button type="button" data-preset="' + p[0] + '"><span>' + p[0] + "</span><small>" + p[1] + "</small></button>").join("") +
    "</div></div>";
  page.querySelector("[data-back]").onclick = () => { hidePage(win); };
  page.querySelectorAll("[data-preset]").forEach((b) => {
    b.onclick = () => fillDraft(win, draft, "Кодекс · " + b.getAttribute("data-preset") + ": ");
  });
}

function activeProject() {
  const p = window.NDDeepSharkProject;
  return p && p.id ? p : null;
}
function setActiveProject(win, project) {
  window.NDDeepSharkProject = project && project.id ? { id: project.id, name: project.title || project.name || "Проект" } : null;
  paintProjectBar(win);
}
function clearActiveProject(win) {
  setActiveProject(win, null);
}
function paintProjectBar(win) {
  if (!win) return;
  const main = win.querySelector(".nda-main") || win;
  let bar = win.querySelector(".nda-project-bar");
  const project = activeProject();
  if (!project) { if (bar) bar.remove(); return; }
  if (!bar) {
    bar = document.createElement("div");
    bar.className = "nda-project-bar";
    const header = main.querySelector(".nda-h");
    if (header) header.after(bar); else main.insertBefore(bar, main.firstChild);
  }
  bar.innerHTML = '<span>📁 ' + escapeHtml(project.name) + '</span><span class="nda-project-bar-actions"><button type="button" data-project-del aria-label="Изтрий проекта">🗑</button><button type="button" data-project-exit aria-label="Излез от проекта">✕</button></span>';
  bar.querySelector("[data-project-exit]").onclick = () => clearActiveProject(win);
  bar.querySelector("[data-project-del]").onclick = () => deleteUserProject(win, win._gptToken, project.id, project.name);
}
async function refreshProjects(win, token) {
  const list = win && win.querySelector("[data-proj-list]");
  if (!list) return;
  if (!window.ND?.user?.id) {
    if (!win._waitingForUser && window.ND?.ready) {
      win._waitingForUser=true;
      window.ND.ready().then(()=>{if(window.ND?.user?.id)refreshProjects(win,token);}).catch(()=>{});
    }
    return;
  }
  let items = [];
  try {
    const j = await api(token, { action: "projects_list" });
    items = (j && j.ok && Array.isArray(j.items)) ? j.items : [];
  } catch (e) { items = []; }
  win._projects = items;
  const shown = win._projAll ? items : items.slice(0, 3);
  list.innerHTML = shown.map((p) => {
    const builtin = !!(p && (p.builtin || p.preset || /^preset[-_]/i.test(p.id || "")));
    return '<div class="nda-proj-item"><button type="button" class="nda-nav nda-side-item" data-project-id="' + escapeHtml(p.id) + '"><span class="nda-side-ico" aria-hidden="true"><svg viewBox="0 0 24 24"><path fill="rgba(255,255,255,0.94)" d="M4.1 6.6A2.3 2.3 0 0 1 6.4 4.3h3.05c.5 0 .97.2 1.32.55L12.2 6.3h5.4A2.3 2.3 0 0 1 19.9 8.6v8.7a2.3 2.3 0 0 1-2.3 2.3H6.4A2.3 2.3 0 0 1 4.1 17.3z"/></svg></span><span>' + escapeHtml(p.title) + "</span></button>" +
      (builtin ? "" : '<button type="button" class="nda-proj-del" data-project-del="' + escapeHtml(p.id) + '" aria-label="Изтрий проекта">🗑</button>') +
      "</div>";
  }).join("");
  list.querySelectorAll("[data-project-id]").forEach((b) => {
    b.onclick = () => openUserProject(win, token, items.find((p) => p.id === b.getAttribute("data-project-id")));
  });
  list.querySelectorAll("[data-project-del]").forEach((b) => {
    b.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      const id = b.getAttribute("data-project-del");
      const project = items.find((p) => p.id === id);
      deleteUserProject(win, token, id, project && project.title);
    };
  });
}
async function createUserProject(win, token) {
  const title = (typeof prompt === "function" ? prompt("Име на новия проект", "Нов проект") : "") || "";
  if (!title.trim()) return;
  const j = await api(token, { action: "projects_create", title: title.trim() });
  if (!j || j.ok === false || !j.item) { alert((j && j.error) || "Проектът не се създаде."); return; }
  await refreshProjects(win, token);
  openUserProject(win, token, j.item);
}
function openUserProject(win, token, project) {
  if (!project) return;
  setActiveProject(win, project);
  hidePage(win);
  const list = win.querySelector(".nda-list");
  if (list) list.innerHTML = "";
  paintHome(win);
  if (isNarrow()) win.classList.remove("nda-drawer");
}
async function deleteUserProject(win, token, id, title) {
  if (!id) return;
  const name = title || (activeProject() && activeProject().id === id ? activeProject().name : "този проект");
  if (typeof confirm === "function" && !confirm("Да изтрия ли проекта „" + name + "“ и правилата му?")) return;
  const j = await api(token, { action: "projects_delete", project_id: id });
  if (!j || j.ok === false) { alert((j && j.error) || "Проектът не се изтри."); return; }
  if (activeProject() && activeProject().id === id) clearActiveProject(win);
  await refreshProjects(win, token);
}

function showProjectsPage(win, draft, token) {
  const page = pageRoot(win);
  page.classList.remove("nda-dot-page", "nda-dot-sapphire-page");
  page.classList.add("nda-sub-ivory");
  page.innerHTML = '<div class="nda-proj-page"><header class="nda-sub-top">' + backBtnHtml() + '</header><h2>📁 Проекти</h2><p>Всеки проект пази отделна памет и правила.</p><button type="button" class="nda-nav" data-new-proj><span>📁 Нов проект...</span></button><div class="nda-proj-grid" data-proj-page-list><p>Зареждане…</p></div></div>';
  page.querySelector("[data-back]").onclick = () => { hidePage(win); };
  page.querySelector("[data-new-proj]").onclick = () => createUserProject(win, token).then(() => showProjectsPage(win, draft, token));
  api(token, { action: "projects_list" }).then((j) => {
    const box = page.querySelector("[data-proj-page-list]");
    const items = (j && j.ok && Array.isArray(j.items)) ? j.items : [];
    if (!items.length) { box.innerHTML = "<p>Няма създадени проекти.</p>"; return; }
    box.innerHTML = items.map((p) => '<div class="nda-proj-row"><button type="button" data-open="' + escapeHtml(p.id) + '"><span>📁 ' + escapeHtml(p.title) + '</span><small>Изолирана памет</small></button><button type="button" data-del="' + escapeHtml(p.id) + '" aria-label="Изтрий проекта">Изтрий</button></div>').join("");
    box.querySelectorAll("[data-open]").forEach((b) => { b.onclick = () => openUserProject(win, token, items.find((p) => p.id === b.getAttribute("data-open"))); });
    box.querySelectorAll("[data-del]").forEach((b) => { b.onclick = () => deleteUserProject(win, token, b.getAttribute("data-del"), (items.find((p) => p.id === b.getAttribute("data-del")) || {}).title).then(() => showProjectsPage(win, draft, token)); });
  });
}

function showPage(win, kind, token, prefs, savePrefs) {
  const page = ensurePage(win);
  page.hidden = false;
  page.classList.remove("nda-dot-page", "nda-dot-sapphire-page");
  page.classList.add("nda-sub-ivory");
  win.classList.remove("nda-dot-open");
  if (kind === "plugins") {
    showPluginsDirectory(win, token, win._hubCtx);
    return;
  }
  const sections = [["profile", "Профил"], ["general", "Общи"], ["look", "Външен вид"], ["voice", "Глас"], ["personal", "Персонализация"], ["plugins", "Плъгини"], ["vault", "Пароли (Сейф)"], ["computer", "Облачен компютър"]];
  page.innerHTML = '<nav class="nda-setnav"><header class="nda-sub-top">' + backBtnHtml() + '</header><input class="nda-plug-search" placeholder="Търси">' +
    sections.map((s) => '<button type="button" class="nda-nav" data-sec="' + s[0] + '"><span>' + s[1] + "</span></button>").join("") +
    '</nav><div class="nda-setbody" data-body></div>';
  page.querySelector("[data-back]").onclick = () => { hidePage(win); };
  const body = page.querySelector("[data-body]");
  function show(id) {
    page.classList.add("nda-set-open");
    if (id === "plugins" || id === "vault") { renderPluginsPage(body, token, win); return; }
    if (id === "look") {
      body.innerHTML = "<h2>Външен вид</h2><p>Светла тема по подразбиране.</p><button type=\"button\" class=\"nda-nav\" data-theme=\"light\">Светъл</button><button type=\"button\" class=\"nda-nav\" data-theme=\"dark\">Тъмен</button>";
      body.querySelectorAll("[data-theme]").forEach((b) => {
        b.onclick = () => {
          const dark = b.getAttribute("data-theme") === "dark";
          win.classList.toggle("nda-gpt-dark", dark);
          document.documentElement.classList.toggle("nda-gpt-dark", dark);
          if (prefs) { prefs.theme = dark ? "dark" : "light"; if (savePrefs) savePrefs(); }
        };
      });
      return;
    }
    body.innerHTML = "<h2>" + (sections.find((s) => s[0] === id) || ["", "Настройки"])[1] + "</h2><p>Настройките на DeepShark остават свързани със същия чат, глас и модели.</p>";
  }
  page.querySelectorAll("[data-sec]").forEach((b) => { b.onclick = () => show(b.getAttribute("data-sec")); });
  show("general");
  syncSubpage(win);
}

export function attachPlusMenu(win, token, pickChat) {
  const foot = win.querySelector(".nda-foot");
  if (!foot) return;
  const openPlus = async (e) => {
    if (!e.target.closest?.(".att")) return;
    e.preventDefault(); e.stopPropagation();
    let menu = win.querySelector(".nda-plus");
    if (menu) { menu.remove(); return; }
    menu = document.createElement("div");
    menu.className = "nda-plus nda-lux-sheet";
    (win.querySelector(".nda-main") || win).appendChild(menu);
    menu.innerHTML = '<input type="search" placeholder="Търси плъгини..." aria-label="Търси плъгини">';
    const plugins = await loadPlugins(token);
    menu.innerHTML = '<input type="search" placeholder="Търси плъгини...">' +
      '<button type="button" class="on" data-tool="files"><span><span class="nda-opt-title"><i class="nda-emo" aria-hidden="true">📎</i> Качи снимки и файлове</span><small>Снимка, PDF, аудио</small></span><kbd>Ctrl+U</kbd></button>' +
      '<button type="button" data-tool="image"><span><span class="nda-opt-title"><i class="nda-emo" aria-hidden="true">🖼️</i> Създай изображение</span><small>Картина по описание</small></span></button>' +
      '<button type="button" data-tool="web"><span><span class="nda-opt-title"><i class="nda-emo" aria-hidden="true">🔍</i> Търсене в интернет</span><small>Публични страници</small></span></button>' +
      '<button type="button" data-tool="computer"><span><span class="nda-opt-title"><i class="nda-emo" aria-hidden="true">🖥️</i> Облачен компютър</span><small>Браузър на Onyx</small></span></button>' +
      '<button type="button" data-tool="card"><span><span class="nda-opt-title"><i class="nda-emo" aria-hidden="true">📊</i> Интерактивна план-карта</span><small>Етапи и прогрес</small></span></button>' +
      '<button type="button" data-tool="research"><span><span class="nda-opt-title"><i class="nda-emo" aria-hidden="true">🧠</i> Дълбоко проучване</span><small>Повече проверка</small></span></button>' +
      '<button type="button" data-tool="plugins"><span><span class="nda-opt-title"><i class="nda-emo" aria-hidden="true">🔌</i> Плъгини</span><small>Каталог и свързване</small></span></button>' +
      '<div class="nda-kicker"><i class="nda-emo" aria-hidden="true">🔌</i> Плъгини</div>' +
      plugins.map((p) => '<button type="button" data-plug="' + p.id + '"><span><span class="nda-opt-title"><i class="nda-emo" aria-hidden="true">🔌</i> ' + escapeHtml(p.name) + "</span><small>" + escapeHtml(p.connected ? "Свързан · " + (p.saved_username_masked || "") : p.subtitle) + "</small></span></button>").join("");
    menu.onclick = (ev) => {
      const tool = ev.target.closest("[data-tool]"), plug = ev.target.closest("[data-plug]");
      if (tool) {
        const k = tool.getAttribute("data-tool");
        menu.remove();
        if (k === "files" && pickChat) pickChat();
        const ta = win.querySelector(".nda-c textarea");
        if (k === "computer" && ta) { ta.value = "Отвори в облачния компютър: "; ta.focus(); }
        if (k === "card" && ta) { ta.value = "/graphic-card "; ta.focus(); }
        if (k === "web" && ta) { ta.value = "Търси в интернет: "; ta.focus(); }
        if (k === "research" && ta) { ta.value = "Направи дълбоко проучване: "; ta.focus(); }
        if (k === "image" && ta) { ta.value = "Създай изображение: "; ta.focus(); }
        if (ta && ta.value) ta.dispatchEvent(new Event("input", { bubbles:true }));
        if (k === "plugins") showPluginsDirectory(win, token, win._hubCtx);
      }
      if (plug) {
        const p = plugins.find((x) => x.id === plug.getAttribute("data-plug"));
        menu.remove();
        if (p && (p.oauth_url || p.auth_type === "oauth2" || p.connected)) showPluginsDirectory(win, token, win._hubCtx);
        else if (p) openConnectModal(win, p, token);
      }
    };
  };
  // The composer is replaced when switching tools. Delegate a single native activation.
  foot.addEventListener("click", openPlus, true);
}

// These identifiers only describe visibility for profiles confirmed by the server.
const BUILTIN_DOT_IDS = new Set(["onyx-7-3","imoti-nadezhda","legal-auto","translator","code-sites"]);
const BUILTIN_DOT_NAMES = new Set(["Onyx 7.3","Имоти Надежда","Правен и Авто Експерт","Преводач","Код и Сайтове"]);
const BLOB_COLORS = { yellow: "#FACC15", orange: "#F97316", pink: "#EC4899", purple: "#8B5CF6", green: "#10B981", blue: "#3B82F6", magenta: "#F43F5E" };
const BLOB_SHAPES = ["star", "cloud", "pill", "drop", "flower", "gem"];
const SHAPE_BY_COLOR = { yellow: "star", orange: "cloud", pink: "pill", purple: "drop", magenta: "flower", green: "gem", blue: "gem" };
const BLOB_PATHS = {
  star: "M32 6c3 0 5 6 7 11 5-2 12-4 14-1s-2 9-6 13c5 3 10 8 8 12s-10 2-15 0c-1 6-3 13-8 13s-7-7-8-13c-5 2-13 3-15 0s3-9 8-12c-4-4-8-10-6-13s9-1 14 1c2-5 4-11 7-11Z",
  cloud: "M18 40c-6 0-10-4-10-9 0-5 4-8 8-8 1-7 7-12 14-12 6 0 11 3 13 8 6 0 11 4 11 10 0 6-5 11-12 11H18Z",
  pill: "M18 40c-6-6-6-16 0-22l16-12c6-6 16-6 22 0s6 16 0 22L40 40c-6 6-16 6-22 0Z",
  drop: "M32 6c10 14 18 22 18 32 0 10-8 18-18 18S14 48 14 38C14 28 22 20 32 6Z",
  flower: "M32 10c4 0 7 4 8 8 4-3 9-4 12-1s1 8-2 12c5 1 9 4 9 8s-4 7-9 8c3 4 4 9 1 12s-8 1-12-2c-1 4-4 8-8 8s-7-4-8-8c-4 3-9 4-12 1s-1-8 2-12c-5-1-9-4-9-8s4-7 9-8c-3-4-4-9-1-12s8-1 12 2c1-4 4-8 8-8Z",
  gem: "M20 12h24c6 0 10 4 10 10v20c0 6-4 10-10 10H20c-6 0-10-4-10-10V22c0-6 4-10 10-10Z"
};

function resolveColor(raw) {
  const v = String(raw || "").trim();
  if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(v)) {
    if (v.length === 4) return ("#" + v[1] + v[1] + v[2] + v[2] + v[3] + v[3]).toUpperCase();
    return v.toUpperCase();
  }
  const key = v.toLowerCase();
  if (!key) return "#0C48FF";
  return BLOB_COLORS[key] || "#0C48FF";
}
function resolveShape(raw, color) {
  const s = String(raw || "").toLowerCase();
  if (BLOB_SHAPES.includes(s)) return s;
  const named = String(color || "").toLowerCase();
  if (SHAPE_BY_COLOR[named]) return SHAPE_BY_COLOR[named];
  const hex = resolveColor(color).toUpperCase();
  const hit = Object.keys(BLOB_COLORS).find((k) => BLOB_COLORS[k] === hex);
  return (hit && SHAPE_BY_COLOR[hit]) || "star";
}
function isHiddenFlag(v) {
  return v === true || v === 1 || v === "1" || String(v).toLowerCase() === "true";
}
function isBuiltinDot(a) {
  if (!a) return false;
  const id = String(a.id || a.agent_id || "");
  const name = String(a.name || a.title || "").trim();
  if (BUILTIN_DOT_IDS.has(id) || BUILTIN_DOT_NAMES.has(name)) return true;
  return /^onyx(\s*7(\.3)?)?$/i.test(name) || /onyx-7/i.test(id);
}
function resolvedHidden(live, local) {
  if (local && local.hiddenLocal === true) return isHiddenFlag(local.hidden);
  if (isBuiltinDot(live) || isBuiltinDot(local)) return false;
  if (live && live.hiddenSet) return isHiddenFlag(live.hidden);
  return false;
}
function findDotMatch(map, row) {
  if (!row) return null;
  if (row.id && map.has(row.id)) return map.get(row.id);
  const name = String(row.name || "").trim().toLowerCase();
  if (!name) return null;
  for (const item of map.values()) {
    if (String(item.name || "").trim().toLowerCase() === name) return item;
  }
  return null;
}

function blobSvg(color, size, shape) {
  const fill = resolveColor(color);
  const kind = resolveShape(shape, color);
  const s = size || 44;
  return '<svg class="nda-blob" data-shape="' + kind + '" viewBox="0 0 64 64" width="' + s + '" height="' + s + '" aria-hidden="true"><path d="' + BLOB_PATHS[kind] + '" fill="' + fill + '"/><ellipse cx="24" cy="28" rx="2.4" ry="1.3" fill="#fff" opacity=".55"/><ellipse cx="25" cy="30" rx="3.1" ry="4.2" fill="#1a1a1a" transform="rotate(-12 25 30)"/><ellipse cx="40" cy="30" rx="3.1" ry="4.2" fill="#1a1a1a" transform="rotate(10 40 30)"/></svg>';
}

const MASCOTS = [
  "dot-01-fox.webp", "dot-02-owl.webp", "dot-03-panther.webp", "dot-04-wolf.webp", "dot-05-dragon.webp",
  "dot-06-bear.webp", "dot-07-eagle.webp", "dot-08-chameleon.webp", "dot-09-otter.webp", "dot-10-lion.webp",
  "dot-11-hedgehog.webp", "dot-12-octopus.webp", "dot-13-rabbit.webp", "dot-14-penguin.webp", "dot-15-deer.webp",
  "dot-16-jelly.webp", "dot-17-squirrel.webp", "dot-18-elephant.webp", "dot-19-husky.webp", "dot-20-turtle.webp",
  "dot-21-cat.webp", "dot-22-red-panda.webp", "dot-23-koala.webp", "dot-24-whale.webp", "dot-25-lynx.webp"
];
const MASCOT_DEFAULTS = {
  "onyx-7-3": "dot-03-panther.webp", onyx: "dot-03-panther.webp", "onyx 7.3": "dot-03-panther.webp",
  "imoti-nadezhda": "dot-10-lion.webp", imoti: "dot-10-lion.webp", "имоти надежда": "dot-10-lion.webp",
  "legal-auto": "dot-02-owl.webp", legal: "dot-02-owl.webp", "правен и авто експерт": "dot-02-owl.webp",
  translator: "dot-08-chameleon.webp", translate: "dot-08-chameleon.webp", "преводач": "dot-08-chameleon.webp",
  "code-sites": "dot-04-wolf.webp", code: "dot-04-wolf.webp", "код и сайтове": "dot-04-wolf.webp"
};
const MASCOT_CYCLE = MASCOTS.filter((f) => !["dot-03-panther.webp", "dot-10-lion.webp", "dot-02-owl.webp", "dot-08-chameleon.webp", "dot-04-wolf.webp"].includes(f));

function mascotSrc(file) {
  return "/mobile/avatars/dot/" + file + "?v=ice3d";
}
function mascotFile(agent) {
  const raw = String((agent && (agent.avatar_icon || agent.avatar || agent.avatar_url)) || "").trim();
  const file = raw.split("/").pop().split("?")[0];
  if (MASCOTS.includes(file)) return file;
  const slug = file.replace(/^dot-/, "").replace(/\.webp$/i, "");
  const bySlug = MASCOTS.find((f) => f === "dot-" + slug + ".webp" || f.includes(slug));
  if (raw && bySlug) return bySlug;
  const id = String((agent && agent.id) || "").toLowerCase();
  const name = String((agent && agent.name) || "").toLowerCase();
  if (MASCOT_DEFAULTS[id]) return MASCOT_DEFAULTS[id];
  if (MASCOT_DEFAULTS[name]) return MASCOT_DEFAULTS[name];
  let n = 0;
  for (let i = 0; i < id.length; i++) n = (n + id.charCodeAt(i) * (i + 1)) % MASCOT_CYCLE.length;
  return MASCOT_CYCLE[n] || MASCOTS[0];
}
function mascotHtml(agent, size, index) {
  const file = mascotFile(agent);
  const s = size || 60;
  const i = Number(index) || 0;
  const alt = (agent && agent.name) || "Dot";
  return '<span class="nda-mascot-wrap nda-ice-stage" style="--nda-i:' + i + ";width:" + s + "px;height:" + s + 'px"><span class="nda-mascot-frame nda-ice-pedestal"><img class="nda-mascot" src="' + mascotSrc(file) + '" alt="' + escapeHtml(alt) + '" width="' + s + '" height="' + s + '"></span></span>';
}
function mascotPicker(selected) {
  const cur = mascotFile({ avatar_icon: selected });
  return '<input type="hidden" name="avatar_icon" value="' + escapeHtml(cur) + '"><div class="nda-mascot-grid" role="listbox" aria-label="Избери аватар">' +
    MASCOTS.map((file, i) => '<button type="button" class="nda-mascot-pick nda-mascot-wrap nda-ice-stage' + (file === cur ? " on" : "") + '" data-mascot="' + file + '" aria-label="' + file + '" style="--nda-i:' + i + '"><span class="nda-mascot-frame nda-ice-pedestal"><img class="nda-mascot" src="' + mascotSrc(file) + '" alt=""></span></button>').join("") +
    "</div>";
}
function mascotGallery() {
  return '<section class="nda-dot-gallery" aria-label="Галерия с 25 ледени фигурки"><h2>Ледени фигурки</h2><div class="nda-mascot-grid">' +
    MASCOTS.map((file, i) => '<span class="nda-mascot-pick nda-mascot-wrap nda-ice-stage" style="--nda-i:' + i + '"><span class="nda-mascot-frame nda-ice-pedestal"><img class="nda-mascot" src="' + mascotSrc(file) + '" alt="' + file + '"></span></span>').join("") +
    "</div></section>";
}
function bindMascotTilt(root) {
  if (!root) return;
  const reduce = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  root.querySelectorAll(".nda-mascot-wrap").forEach((wrap) => {
    if (wrap._tilt) return;
    wrap._tilt = true;
    if (reduce) return;
    wrap.addEventListener("mousemove", (e) => {
      const r = wrap.getBoundingClientRect();
      if (!r.width || !r.height) return;
      const x = (e.clientX - r.left) / r.width - 0.5;
      const y = (e.clientY - r.top) / r.height - 0.5;
      wrap.style.setProperty("--ry", (x * 18).toFixed(2) + "deg");
      wrap.style.setProperty("--rx", (-y * 14).toFixed(2) + "deg");
    });
    wrap.addEventListener("mouseleave", () => {
      wrap.style.setProperty("--ry", "0deg");
      wrap.style.setProperty("--rx", "0deg");
    });
  });
}
function bindMascotPicker(form) {
  const hidden = form.querySelector("[name=avatar_icon]");
  form.querySelectorAll("[data-mascot]").forEach((b) => {
    b.onclick = () => {
      hidden.value = b.getAttribute("data-mascot");
      form.querySelectorAll("[data-mascot]").forEach((x) => x.classList.toggle("on", x === b));
    };
  });
  bindMascotTilt(form);
}

function stamp(at) {
  const d = new Date(at || Date.now()), now = new Date();
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString("bg-BG", { hour: "2-digit", minute: "2-digit" });
  return d.toLocaleDateString("bg-BG", { day: "numeric", month: "short" });
}

const DOT_SHAPES = ["robot", "star", "orb", "droplet", "crystal", "cloud"];
const DOT_PALETTE = [
  { id: "blue", hex: "#0C48FF", orb: "/mobile/assets/dot/panel/color-blue-selected.webp" },
  { id: "cyan", hex: "#00E2F3", orb: "/mobile/assets/dot/panel/color-cyan.webp" },
  { id: "green", hex: "#08D543", orb: "/mobile/assets/dot/panel/color-green.webp" },
  { id: "orange", hex: "#FF9309", orb: "/mobile/assets/dot/panel/color-orange.webp" },
  { id: "magenta", hex: "#F700C8", orb: "/mobile/assets/dot/panel/color-magenta.webp" },
  { id: "violet", hex: "#7336EE", orb: "/mobile/assets/dot/panel/color-violet.webp" },
  { id: "pearl", hex: "#E7F1FF", orb: "/mobile/assets/dot/panel/color-pearl-white.webp" }
];
const DOT_SHAPE_CYCLE = ["robot", "star", "orb", "droplet", "crystal", "cloud"];
const LOCAL_DOTS_KEY = "deepshark-local-dots";
const DOT_THREADS_KEY = "deepshark-dot-threads";
const DOT_HANDOFF_KEY = "deepshark-dot-handoff";

function resolveDotShape(raw, index) {
  const s = String(raw || "").toLowerCase();
  if (s === "drop") return "droplet";
  if (s === "capsule" || s === "pill") return "orb";
  if (s === "gem") return "crystal";
  if (DOT_SHAPES.includes(s)) return s;
  return DOT_SHAPE_CYCLE[Math.abs(Number(index) || 0) % DOT_SHAPE_CYCLE.length];
}
function hexHue(hex) {
  const h = resolveColor(hex).replace("#", "");
  const r = parseInt(h.slice(0, 2), 16) / 255, g = parseInt(h.slice(2, 4), 16) / 255, b = parseInt(h.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  if (!d) return 0;
  let hue = 0;
  if (max === r) hue = ((g - b) / d) % 6;
  else if (max === g) hue = (b - r) / d + 2;
  else hue = (r - g) / d + 4;
  return (hue * 60 + 360) % 360;
}
function colorFilter(hex) {
  const color = resolveColor(hex);
  if (color === "#E7F1FF") return "saturate(0.18) brightness(1.42) contrast(1.05)";
  const delta = hexHue(color) - hexHue("#0C48FF");
  return "hue-rotate(" + delta.toFixed(1) + "deg) saturate(1.12)";
}
function driveFilter(hex) {
  return typeof driveColorFilter === "function" ? driveColorFilter(hex) : colorFilter(hex);
}
function namedListAvatar(shape, color) {
  const hex = resolveColor(color);
  if (shape === "robot" && hex === "#0C48FF") return "/mobile/assets/dot/trim/avatar-blue-rounded-robot.webp";
  if (shape === "star" && (hex === "#FF9309" || hex === "#F97316")) return "/mobile/assets/dot/trim/avatar-orange-star.webp";
  if ((shape === "orb" || shape === "cloud") && (hex === "#F700C8" || hex === "#EC4899")) return "/mobile/assets/dot/trim/avatar-magenta-capsule.webp";
  if (shape === "droplet" && (hex === "#7336EE" || hex === "#8B5CF6")) return "/mobile/assets/dot/trim/avatar-violet-droplet.webp";
  if (shape === "crystal" && (hex === "#08D543" || hex === "#10B981")) return "/mobile/assets/dot/trim/avatar-emerald-crystal.webp";
  return "";
}
function dotShapeSrc(shape, size) {
  const kind = resolveDotShape(shape, 0);
  return "/mobile/assets/dot/trim/" + kind + ".webp";
}
function readJson(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key) || "null") || fallback; } catch (e) { return fallback; }
}
function writeJson(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) {}
}
function readLocalDots() { return (readJson(LOCAL_DOTS_KEY + ":" + (window.ND?.user?.id || "guest"), []) || []).map(normalizeAgent).filter((a) => a.id); }
function sectionsKey() { return "nd-dot-sections:" + (window.ND?.user?.id || "guest"); }
function readSections() { return (readJson(sectionsKey(), []) || []).filter((s) => s && s.id && s.name); }
function writeSections(rows) { writeJson(sectionsKey(), rows); }
function writeLocalDots(rows) { writeJson(LOCAL_DOTS_KEY + ":" + (window.ND?.user?.id || "guest"), rows); }
// Do not lose the visible answer or its context when storage is disabled/full.
const unsavedThreads = new Map();
const threadKey = () => DOT_THREADS_KEY + ":" + (window.ND?.user?.id || "guest");
function readThreads() {
  const key = threadKey();
  return unsavedThreads.get(key) || readJson(key, {}) || {};
}
function writeThreads(map) {
  const key = threadKey();
  try {
    localStorage.setItem(key, JSON.stringify(map));
    unsavedThreads.delete(key);
  } catch {
    unsavedThreads.set(key, map);
  }
}
function threadOf(id) { return (readThreads()[id] || []).slice(); }
function saveThread(id, rows) {
  const map = readThreads();
  map[id] = rows.slice(-400);
  writeThreads(map);
}
function readHandoffs() { return readJson(DOT_HANDOFF_KEY + ":" + (window.ND?.user?.id || "guest"), {}) || {}; }
function writeHandoffs(map) { writeJson(DOT_HANDOFF_KEY + ":" + (window.ND?.user?.id || "guest"), map); }

function normalizeAgent(a, index) {
  const color = a.custom_color || a.avatar_color || a.color || "#0C48FF";
  const uuid = String(a.uuid || a.dot_uuid || a.dot_id || "");
  return {
    id: String(a.id || a.agent_id || uuid || ""),
    uuid: uuid || ( /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(a.id || a.agent_id || "")) ? String(a.id || a.agent_id) : ""),
    name: a.name || a.title || "Агент",
    description: a.description || a.subtitle || "",
    last_message: a.last_message || a.preview || a.last || "",
    avatar_color: resolveColor(color),
    custom_color: resolveColor(a.custom_color || color),
    avatar_shape: resolveDotShape(a.avatar_shape || a.shape || a.dot_shape, index),
    avatar_icon: mascotFile(a),
    avatar: mascotFile(a),
    updated_at: a.updated_at || a.at || null,
    hidden: isHiddenFlag(a.hidden) || isHiddenFlag(a.is_hidden),
    hiddenSet: Object.prototype.hasOwnProperty.call(a, "hidden") || Object.prototype.hasOwnProperty.call(a, "is_hidden"),
    hiddenLocal: a.hiddenLocal === true,
    notifications: a.notifications !== false,
    system_prompt: a.system_prompt || a.prompt || "",
    linked_ids: Array.isArray(a.linked_ids) ? a.linked_ids : Array.isArray(a.teammate_ids) ? a.teammate_ids : [],
    teammate_ids: Array.isArray(a.teammate_ids) ? a.teammate_ids : Array.isArray(a.linked_ids) ? a.linked_ids : [],
    link_all: a.link_all === true,
    section: a.section || a.graph || ""
  };
}

function agentRows(j) {
  const rows = j && (j.agents || j.items || j.data);
  if (j && j.ok !== false && Array.isArray(rows)) return rows.map((a, i) => normalizeAgent(a, i)).filter((a) => a.id);
  return null;
}

function agentsRest(token, method, path, body) {
  return token().then((tk) => { if (!tk) throw new Error("Влезте в CRM."); return tk; }).then((tk) => fetch(path, {
    method,
    headers: Object.assign({ Authorization: "Bearer " + (tk || "") }, body ? { "Content-Type": "application/json" } : {}),
    body: body ? JSON.stringify(body) : undefined
  })).then(async r => {
    const data = await r.json().catch(() => null);
    return r.ok && data ? data : {ok:false, error:data?.error};
  });
}

function mergeDots(live, local) {
  const map = new Map();
  (live || []).forEach((a) => map.set(a.id, Object.assign({}, a, {
    hidden: resolvedHidden(a, null),
    hiddenSet: !!a.hiddenSet
  })));
  (local || []).forEach((a) => {
    const prev = findDotMatch(map, a);
    if (prev) {
      map.set(prev.id, Object.assign({}, prev, {
        name: a.name || prev.name,
        avatar_shape: a.avatar_shape || prev.avatar_shape,
        avatar_color: a.avatar_color || prev.avatar_color,
        custom_color: a.custom_color || prev.custom_color || a.avatar_color || prev.avatar_color,
        last_message: a.last_message || prev.last_message,
        uuid: prev.uuid || a.uuid,
        hidden: resolvedHidden(prev, a),
        hiddenSet: !!prev.hiddenSet,
        hiddenLocal: a.hiddenLocal === true,
        updated_at: Math.max(Number(prev.updated_at) || 0, Number(a.updated_at) || 0) || prev.updated_at
      }));
      return;
    }
    map.set(a.id, Object.assign({}, a, { hidden: resolvedHidden(null, a) }));
  });
  return [...map.values()];
}

export async function loadAgents(token) {
  const owner = window.ND?.user?.id;
  if (!owner) return [];
  const live = agentRows(await agentsRest(token, "GET", "/api/agents").catch(() => null));
  if (owner !== window.ND?.user?.id) return [];
  if (!live) return null;
  const saved = new Map(readLocalDots().map(a=>[a.id,a]));
  for (const agent of live) {
    const local=saved.get(agent.id);
    agent.hidden=resolvedHidden(agent,local);
    agent.hiddenLocal=local?.hiddenLocal===true;
  }
  writeLocalDots(live);
  return live;
}

function pageRoot(win) {
  const page = ensurePage(win);
  page.hidden = false;
  page.classList.remove("nda-dot-sapphire-page");
  page.classList.add("nda-dot-page", "nda-sub-ivory");
  win.classList.remove("nda-dot-open");
  const home = win.querySelector(".nda-home");
  if (home) home.hidden = true;
  syncSubpage(win);
  return page;
}

const DOT_AVATAR_KEY = "deepshark-dot-avatar";
const DOT_NAME_KEY = "deepshark-dot-name";
const DOT_SAPPHIRE = "sapphire-robot";
const DOT_DEFAULT_NAME = "Miro’s bot";

function readDotPref(key, fallback) {
  try { return localStorage.getItem(key) || fallback; } catch (e) { return fallback; }
}
function writeDotPref(key, value) {
  try { localStorage.setItem(key, value); } catch (e) {}
}
function dotHeroSrc(avatar) {
  if (!avatar || avatar === DOT_SAPPHIRE) return "/mobile/assets/dot/robot-head-640-alpha.webp";
  return mascotSrc(avatar);
}
function stampDot(at) {
  const d = new Date(at || Date.now()), now = new Date();
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString("bg-BG", { hour: "2-digit", minute: "2-digit" });
  const days = (now.setHours(0, 0, 0, 0) - new Date(d).setHours(0, 0, 0, 0)) / 86400000;
  if (days > 0 && days < 7) {
    const day = d.toLocaleDateString("bg-BG", { weekday: "long" });
    return day.charAt(0).toUpperCase() + day.slice(1);
  }
  const months = ["яну.", "фев.", "март", "апр.", "май", "юни", "юли", "авг.", "сеп.", "окт.", "ное.", "дек."];
  return d.getDate() + " " + months[d.getMonth()];
}
function dotAvatarHtml(agent, size) {
  const shape = resolveDotShape(agent && agent.avatar_shape, 0);
  const color = resolveColor((agent && (agent.custom_color || agent.avatar_color)) || "#0C48FF");
  const src = (typeof driveAvatarSrc === "function" ? driveAvatarSrc(shape, color, size || 256) : namedListAvatar(shape, color) || dotShapeSrc(shape, size));
  const named = namedListAvatar(shape, color);
  return '<img class="nda-mydot-avatar" data-dot-thumb data-shape="' + escapeHtml(shape) + '" data-color="' + escapeHtml(color) + '" src="' + src + '" alt="" aria-hidden="true" style="--dot-accent:' + escapeHtml(color) + ";filter:" + (named ? "drop-shadow(0 0 10px " + color + "88)" : driveFilter(color)) + '">';
}
function mountHeroDot(win, agent) {
  const btn = win.querySelector("[data-dot-avatar]");
  if (!btn) return;
  if (win._dotHero3d && win._dotHero3d.destroy) win._dotHero3d.destroy();
  const color = resolveColor((agent && (agent.custom_color || agent.avatar_color)) || "#0C48FF");
  win._dotHero3d = mountDot3D(btn, { shape: resolveDotShape(agent && agent.avatar_shape, 0), color, hero: true, className: "nda-dot-3d nda-dot-hero-canvas" });
  const chat = win.querySelector(".nda-dot-chat");
  if (chat) chat.style.setProperty("--dot-accent", color);
}
function paintDotPanel(win) {
  const panel = win.querySelector("[data-dot-panel]");
  const agent = win._activeDot;
  if (!panel) return;
  const rows = agent ? threadOf(agent.id) : [];
  const thinking = !!win._dotPending?.has(agent?.id);
  win.querySelector("[data-dot-input]")?.dispatchEvent(new Event("input"));
  if (!rows.length && !thinking) {
    panel.innerHTML = '<p class="nda-dot-welcome">Напишете съобщение до ' + escapeHtml((agent && agent.name) || "Dot") + ".</p>";
    return;
  }
  const more = win._dotHistory?.has_more && win._dotHistory.next_cursor && rows.length < 400
    ? '<button type="button" class="nda-dot-more" data-dot-more>Зареди по-стари съобщения</button>'
    : "";
  const html = rows.map((m) => {
    const mine = m.role === "u";
    const badge = m.badge ? '<span class="nda-dot-handoff">' + escapeHtml(m.badge) + "</span>" : "";
    const media = mine && window.NDAsh && window.NDAsh.sentMediaHtml ? window.NDAsh.sentMediaHtml(m.files) : "";
    return '<div class="nda-dot-turn ' + (mine ? "u" : "a") + '"><div class="nda-m ' + (mine ? "u" : "a") + " nda-dot-bubble nda-dot-msg" + (mine ? " u" : "") + '">' + badge + (mine || m.failed ? escapeHtml(m.text) + media : window.NDAsh.paintMsg(m)) + "</div></div>";
  }).join("");
  const gen = thinking && win._dotGenKind && window.NDAsh && window.NDAsh.genWaitHtml ? window.NDAsh.genWaitHtml(win._dotGenKind) : "";
  const think = thinking
    ? (gen ? '<div class="nda-m a nda-dot-turn a nda-dot-thinking" data-dot-thinking>' + gen + "</div>" : '<div class="nda-m a nda-dot-turn a nda-dot-thinking" data-dot-thinking><div class="nda-dot-think-pill"><span class="nda-dot-think-dots" aria-hidden="true"><i></i><i></i><i></i></span><span>' + escapeHtml((agent && agent.name) || "Dot") + " мисли...</span></div></div>")
    : "";
  panel.innerHTML = more + html + think;
  if (unsavedThreads.has(threadKey())) {
    const status = document.createElement("p");
    status.className = "nda-dot-welcome";
    status.setAttribute("role", "status");
    status.textContent = "Неуспешен запис на устройството. Новите съобщения може да не се виждат след презареждане.";
    panel.appendChild(status);
  }
  window.NDAsh.hydrateRich?.(panel);
  const latest = rows.at(-1);
  if (!thinking && latest?.choices?.options) {
    for (const option of latest.choices.options) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "nda-dot-work-btn";
      button.textContent = option.label;
      button.onclick = () => {
        const input = win.querySelector("[data-dot-input]");
        input.value = option.message;
        input.dispatchEvent(new Event("input"));
        input.focus();
      };
      panel.appendChild(button);
    }
  }
  const older = panel.querySelector("[data-dot-more]");
  if (older) older.onclick = () => loadOlderDotHistory(win, win._dotToken, agent);
  panel.scrollTop = panel.scrollHeight;
}
async function hydrateDotHistory(win, token, agent) {
  const owner = window.ND?.user?.id;
  const panel = win.querySelector("[data-dot-panel]");
  const got = await loadDotHistory(token, agent);
  if (!panel?.isConnected || win._activeDot?.id !== agent.id || owner !== window.ND?.user?.id) return;
  if (!got || !got.ok || !got.messages.length) {
    win._dotHistory = { has_more: false, next_cursor: "" };
    return;
  }
  const local = threadOf(agent.id);
  const known = new Set(local.filter(m=>m.id).map(m=>m.id));
  const merged = local.concat(got.messages.filter(m=>!m.id || !known.has(m.id))).sort((a,b)=>a.at-b.at);
  saveThread(agent.id, merged);
  win._dotHistory = { has_more: got.has_more, next_cursor: got.next_cursor };
  if (win._activeDot && win._activeDot.id === agent.id) paintDotPanel(win);
  const more = win.querySelector("[data-dot-more]");
  if (more) more.onclick = () => loadOlderDotHistory(win, token, agent);
}
async function loadOlderDotHistory(win, token, agent) {
  const cursor = win._dotHistory && win._dotHistory.next_cursor;
  if (!cursor || win._dotHistory.loading) return;
  const state = win._dotHistory;
  state.loading = true;
  const owner = window.ND?.user?.id;
  const panel = win.querySelector("[data-dot-panel]");
  const moreButton = panel?.querySelector("[data-dot-more]");
  if (moreButton) moreButton.disabled = true;
  const got = await loadDotHistory(token, agent, cursor).catch(() => null);
  state.loading = false;
  if (!panel?.isConnected || win._dotHistory !== state || win._activeDot?.id !== agent.id || owner !== window.ND?.user?.id) return;
  if (!got?.ok) {
    const retry = panel.querySelector("[data-dot-more]");
    if (retry) { retry.disabled = false; retry.textContent = "По-старите съобщения не се заредиха. Опитай пак"; }
    return;
  }
  const oldHeight = panel.scrollHeight, oldTop = panel.scrollTop;
  if (!got || !got.messages.length) {
    win._dotHistory = { has_more: false, next_cursor: "" };
    paintDotPanel(win);
    return;
  }
  const local = threadOf(agent.id);
  const merged = got.messages.filter(m=>!local.some(x=>x.id && x.id===m.id)).concat(local);
  saveThread(agent.id, merged);
  win._dotHistory = { has_more: got.has_more && merged.length < 400, next_cursor: got.next_cursor };
  paintDotPanel(win);
  if (panel) panel.scrollTop = Math.max(0, panel.scrollHeight - oldHeight + oldTop);
  const more = win.querySelector("[data-dot-more]");
  if (more) more.onclick = () => loadOlderDotHistory(win, token, agent);
}
function appendThread(agent, row) {
  const rows = threadOf(agent.id);
  rows.push(Object.assign({ at: Date.now() }, row));
  saveThread(agent.id, rows);
  agent.last_message = row.text;
  agent.updated_at = Date.now();
  const local = readLocalDots();
  const hit = local.find((a) => a.id === agent.id);
  if (hit) { hit.last_message = agent.last_message; hit.updated_at = agent.updated_at; writeLocalDots(local); }
}
function dotScope(agent) {
  return JSON.stringify([window.ND?.user?.id || "", "dot", agent.id]);
}
function dotNotice(win, message) {
  const panel = win.querySelector("[data-dot-panel]");
  if (!panel) return;
  const note = document.createElement("p");
  note.className = "nda-dot-welcome";
  note.setAttribute("role","alert");
  note.textContent = message;
  panel.appendChild(note);
  panel.scrollTop = panel.scrollHeight;
}
async function sendDotComposer(win, token, resume) {
  const input = win.querySelector("[data-dot-input]");
  const agent = win._activeDot;
  if (!input || !agent || win._dotPending?.has(agent.id)) return;
  const homeTa = win.querySelector(".nda-c textarea");
  const text = resume ? resume.text : (input.value.trim() || (homeTa && homeTa.value.trim()) || "");
  const files = resume ? [] : Array.from(input.form.querySelector("[data-dot-files]").files);
  if (!text && !files.length) return;
  const owner = window.ND?.user?.id;
  const current = () => win._activeDot?.id === agent.id && window.ND?.user?.id === owner;
  const pending = win._dotPending ||= new Map();
  const controller = new AbortController();
  pending.set(agent.id, controller);
  input.dispatchEvent(new Event("input"));
  let sent = !!resume, translations = [];
  try {
    const target = !resume && text.startsWith("@") && (win._dotAgents || []).filter(a=>a.id !== agent.id && !a.hidden)
      .sort((a,b)=>b.name.length-a.name.length).find(a=>text.toLowerCase().startsWith("@"+a.name.toLowerCase()+" "));
    if (target) {
      if (files.length) return dotNotice(win, "Предаването към друг DOT е само за текст.");
      if (await handoffDot(win, token, agent, target, text.slice(target.name.length+2))) input.value = "";
      return;
    }
    const parts = await Promise.all(files.map(f=>window.NDAsh.fileData(f,true,1600,/\.docx$/i.test(f.name))));
    if (controller.signal.aborted || window.ND?.user?.id !== owner) return;
    if (parts.some(f=>!f?.data) || parts.reduce((n,f)=>n+f.data.length,0)>3500000) {
      return dotNotice(win, "Проверете файловете. Общият размер след кодиране трябва да е до 3,5 MB.");
    }
    const question = text || "Анализирай прикачените файлове.";
    const hand = readHandoffs()[agent.id];
    const history = threadOf(agent.id).filter(m=>!m.failed && !m.badge).slice(-14)
      .map(m=>({role:m.role==="u"?"user":"assistant",text:m.text}));
    // Build the request before adding the visible bubble. Never send the latest question twice.
    if (!resume) {
      const stored = await Promise.all(files.map((f) => new Promise((resolve) => {
        if (!/^image\//.test(f.type || "")) return resolve({ name: f.name, mime: f.type, size: f.size });
        const img = new Image(), url = URL.createObjectURL(f);
        img.onload = () => { const k = Math.min(1, 480 / Math.max(img.width, img.height)), c = document.createElement("canvas"); c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k)); c.getContext("2d").drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url); resolve({ name: f.name, mime: f.type, size: f.size, preview: c.toDataURL("image/jpeg", 0.65) }); };
        img.onerror = () => { URL.revokeObjectURL(url); resolve({ name: f.name, mime: f.type, size: f.size }); };
        img.src = url;
      })));
      appendThread(agent, {role:"u", text: text || "", files: stored});
      win._dotGenKind = window.NDAsh && window.NDAsh.genKindOf ? window.NDAsh.genKindOf(text, files) : "";
      input.value = "";
      if (homeTa) homeTa.value = "";
      input.form.querySelector("[data-dot-files]").value = "";
      paintHomeDotFiles(win);
      sent = true;
    }
    if (current()) paintDotPanel(win);
    const result = await window.NDAsh.askOnyx(history.concat({role:"user", text:question, files:parts}), {
      signal:controller.signal, scope:dotScope(agent), dot:dotApiId(agent), resume, question,
      dotName:agent.name, dotDescription:agent.system_prompt, handoff:hand?.text
    });
    if (window.ND?.user?.id !== owner) return;
    if (!result?.ok) throw Error(controller.signal.aborted ? "Заявката е спряна." : result?.error || "DOT не върна отговор.");
    const reply = result.text || result.reply || "";
    translations = Array.isArray(result.jobs) ? result.jobs.slice() : [];
    appendThread(agent,{role:"a",text:reply, ui_blocks:result.ui_blocks, images:result.images, files:result.files, choices:result.choices});
    if (hand) {
      const map = readHandoffs();
      if (map[agent.id]?.at === hand.at) { delete map[agent.id]; writeHandoffs(map); }
    }
    if (result.actions?.length) window.dispatchEvent(new CustomEvent("nd-data-changed"));
    if (current() && result.site_login_required) window.dispatchEvent(new CustomEvent("deepshark-site-login",{detail:result.site_login_required}));
  } catch (e) {
    if (window.ND?.user?.id !== owner) return;
    const message = /[а-я]/i.test(e.message) ? e.message : "Няма потвърден отговор. Проверете в CRM преди нов опит.";
    if (sent) {
      const rows = threadOf(agent.id);
      if (rows.at(-1)?.role === "u") rows.at(-1).failed = true;
      saveThread(agent.id, rows);
      appendThread(agent,{role:"a", text:message, failed:true});
    }
    if (current() && !input.value) input.value = text;
    if (!sent) dotNotice(win,message);
  } finally {
    pending.delete(agent.id);
    win._dotGenKind = "";
    if (current()) {
      if (sent) paintDotPanel(win);
      const bubble = win.querySelector("[data-dot-panel] .nda-dot-turn.a:last-of-type .nda-dot-bubble");
      const next = () => {
        if (!translations.length || !bubble || window.ND?.user?.id !== owner) return;
        window.NDAsh.trJob(bubble, translations.shift(), next, {user: owner, onFiles: files => {
          if (window.ND?.user?.id !== owner) return;
          const links = files.filter(f=>f.download_url).map(f=>"["+f.name+"]("+f.download_url+")").join("\n");
          if (links) appendThread(agent, {role:"a",text:links});
          if (current() && !bubble.isConnected) paintDotPanel(win);
        }});
      };
      next();
      win.querySelector("[data-dot-input]")?.dispatchEvent(new Event("input"));
    }
    refreshDotTaskHistory(win);
  }
}
async function handoffDot(win, token, from, to, text) {
  const payload = { from_id: from.id, to_id: to.id, text, message: text, from_agent_id: from.id, to_agent_id: to.id, from_dot: from.name };
  let j = await agentsRest(token, "POST", "/api/agents/" + encodeURIComponent(to.id) + "/message", payload).catch(() => null);
  if (!j || j.ok === false || j.fallback) {
    dotNotice(win, j?.error || "Предаването към другия DOT не е потвърдено.");
    return false;
  }
  const reply = (j && (j.reply || j.text || (j.message && j.message.text))) || "";
  appendThread(from, { role: "u", text, badge: "Предадено на " + to.name });
  appendThread(to, { role: "a", text: text, badge: "Получено от " + from.name });
  if (reply) appendThread(to, { role: "a", text: reply });
  const map = readHandoffs();
  map[to.id] = { from: from.name, from_id: from.id, text, at: Date.now() };
  writeHandoffs(map);
  to.last_message = text;
  to.updated_at = Date.now();
  if (win._activeDot && win._activeDot.id === from.id) paintDotPanel(win);
  return true;
}
function openHandoffPicker(win, token, from) {
  let box = win.querySelector(".nda-dot-handoff-sheet");
  if (!box) {
    box = document.createElement("div");
    box.className = "nda-dot-handoff-sheet";
    win.appendChild(box);
  }
  const others = (win._dotAgents || []).filter((a) => a.id !== from.id && !a.hidden);
  box.hidden = false;
  box.innerHTML = '<div class="nda-dot-handoff-card" role="dialog" aria-modal="true" aria-label="Предай на друг DOT">' +
    "<header><b>Предай на друг DOT</b><button type=\"button\" data-close aria-label=\"Затвори\">×</button></header>" +
    '<div class="nda-dot-handoff-list">' + (others.map((a) =>
      '<button type="button" data-id="' + escapeHtml(a.id) + '">' + dotAvatarHtml(a, 48) + "<span>" + escapeHtml(a.name) + "</span></button>"
    ).join("") || "<p>Няма друг DOT.</p>") + "</div></div>";
  const close = () => { box.hidden = true; };
  box.onclick = (e) => { if (e.target === box) close(); };
  box.querySelector("[data-close]").onclick = close;
  box.querySelectorAll("[data-id]").forEach((b) => {
    b.onclick = async () => {
      const to = others.find((a) => a.id === b.getAttribute("data-id"));
      const input = win.querySelector("[data-dot-input]");
      const last = threadOf(from.id).slice().reverse().find((m) => m.text);
      const text = (input && input.value.trim()) || (last && last.text) || ("Контекст от " + from.name);
      close();
      if (to) await handoffDot(win, token, from, to, text);
    };
  });
}
function openDotPlusMenu(win, token, agent) {
  let box = win.querySelector(".nda-dot-plus-menu");
  if (!box) {
    box = document.createElement("div");
    box.className = "nda-dot-plus-menu";
    win.appendChild(box);
  }
  box.hidden = false;
  box.innerHTML = '<div class="nda-dot-plus-card">' +
    '<button type="button" data-attach>Прикачи</button>' +
    '<button type="button" data-handoff>Предай на друг DOT</button>' +
    '<button type="button" data-close>Затвори</button></div>';
  const close = () => { box.hidden = true; };
  box.onclick = (e) => { if (e.target === box) close(); };
  box.querySelector("[data-close]").onclick = close;
  box.querySelector("[data-attach]").onclick = () => {
    close();
    win.querySelector("[data-dot-files]")?.click();
  };
  box.querySelector("[data-handoff]").onclick = () => { close(); openHandoffPicker(win, token, agent); };
}
function bindDotMentions(win, input) {
  let pop = null;
  const close = () => { if (pop) { pop.remove(); pop = null; } };
  input.addEventListener("input", () => {
    const m = /(?:^|\s)@([^\s@]*)$/.exec(input.value);
    if (!m) { close(); return; }
    const term = m[1].toLowerCase();
    const hits = (win._dotAgents || []).filter((a) => a.id !== (win._activeDot && win._activeDot.id) && (!term || a.name.toLowerCase().includes(term))).slice(0, 6);
    if (!hits.length) { close(); return; }
    if (!pop) { pop = document.createElement("div"); pop.className = "nda-dot-mention"; input.parentElement.appendChild(pop); }
    pop.innerHTML = hits.map((a) => '<button type="button" data-id="' + escapeHtml(a.id) + '">' + escapeHtml(a.name) + "</button>").join("");
    pop.onclick = (ev) => {
      const b = ev.target.closest("[data-id]"); if (!b) return;
      const agent = hits.find((x) => x.id === b.getAttribute("data-id"));
      input.value = input.value.replace(/@([^\s@]*)$/, "@" + (agent ? agent.name : "") + " ");
      input.focus(); close();
    };
  });
}
function openDotAvatarPicker(win) {
  let box = win.querySelector(".nda-dot-picker");
  if (!box) {
    box = document.createElement("div");
    box.className = "nda-dot-picker";
    win.appendChild(box);
  }
  const cur = readDotPref(DOT_AVATAR_KEY, DOT_SAPPHIRE);
  box.hidden = false;
  box.innerHTML = '<div class="nda-dot-picker-card" role="dialog" aria-modal="true" aria-label="Избери аватар на Dot">' +
    '<header><b>Аватар на Dot</b><button type="button" data-close aria-label="Затвори">×</button></header>' +
    '<div class="nda-dot-picker-grid">' +
    '<button type="button" class="nda-dot-pick' + (cur === DOT_SAPPHIRE ? " on" : "") + '" data-avatar="' + DOT_SAPPHIRE + '"><img src="/mobile/assets/dot/robot-head-256-alpha.webp" alt="Сапфирен робот"><span>Сапфир</span></button>' +
    MASCOTS.map((file) => '<button type="button" class="nda-dot-pick' + (cur === file ? " on" : "") + '" data-avatar="' + file + '"><img class="nda-mascot" src="' + mascotSrc(file) + '" alt=""><span>' + file.replace(/^dot-\d+-/, "").replace(/\.webp$/, "") + "</span></button>").join("") +
    "</div></div>";
  const close = () => { box.hidden = true; };
  box.onclick = (e) => { if (e.target === box) close(); };
  box.querySelector("[data-close]").onclick = close;
  box.querySelectorAll("[data-avatar]").forEach((b) => {
    b.onclick = () => {
      writeDotPref(DOT_AVATAR_KEY, b.getAttribute("data-avatar"));
      const img = win.querySelector("[data-dot-hero]");
      if (img && img.tagName === "IMG") img.src = dotHeroSrc(b.getAttribute("data-avatar"));
      close();
    };
  });
}

function restoreHomeChrome(win) {
  const title = win.querySelector(".nda-h .nda-t b");
  const sub = win.querySelector(".nda-model-sub");
  const av = win.querySelector(".nda-av img");
  if (title) title.textContent = "DeepShark";
  if (sub) sub.textContent = "Onyx 7.3";
  if (av && win._homeAvatar) av.src = win._homeAvatar;
  const ta = win.querySelector(".nda-c textarea");
  if (ta) {
    ta.placeholder = window.innerWidth < 430 ? "Напишете…" : "Попитайте DeepShark...";
    ta.setAttribute("aria-label", "Съобщение до DeepShark");
  }
}
function paintDotChrome(win, agent) {
  restoreHomeChrome(win);
  const ta = win.querySelector(".nda-c textarea");
  if (ta && agent) {
    ta.placeholder = "Съобщение до " + (agent.name || "DOT") + "…";
    ta.setAttribute("aria-label", "Съобщение до " + (agent.name || "DOT"));
  }
  if (!agent) return;
  const title = win.querySelector(".nda-h .nda-t b");
  const sub = win.querySelector(".nda-model-sub");
  const av = win.querySelector(".nda-av img");
  if (title) title.textContent = agent.name || "DOT";
  if (sub) sub.textContent = "Onyx 7.3";
  if (av) {
    if (!win._homeAvatar) win._homeAvatar = av.getAttribute("src") || av.src;
    const shape = resolveDotShape(agent.avatar_shape, 0);
    const color = resolveColor(agent.custom_color || agent.avatar_color || "#0C48FF");
    av.src = (typeof driveAvatarSrc === "function" ? driveAvatarSrc(shape, color, 128) : "/mobile/assets/dot/robot-head-128-alpha.webp");
  }
}
function paintHomeDotFiles(win) {
  const box = win.querySelector(".nda-files");
  const input = win.querySelector("[data-dot-files]");
  if (!box) return;
  const files = input ? Array.from(input.files || []) : [];
  box.innerHTML = files.map((f, i) => {
    const image = /^image\//.test(f.type || "");
    const url = image ? URL.createObjectURL(f) : "";
    return '<span class="ted-file ' + (image ? "ted-file-image" : "ted-file-doc") + '">' +
      (image ? '<img src="' + url + '" alt="">' : "") +
      '<span class="ted-file-name">' + escapeHtml(f.name) + "</span>" +
      '<button type="button" class="ted-file-x" data-dot-file-x="' + i + '" aria-label="Премахни">×</button></span>';
  }).join("");
  box.querySelectorAll("[data-dot-file-x]").forEach((btn) => {
    btn.onclick = () => {
      if (!input) return;
      const keep = new DataTransfer();
      Array.from(input.files).forEach((f, i) => { if (String(i) !== btn.getAttribute("data-dot-file-x")) keep.items.add(f); });
      input.files = keep.files;
      input.dispatchEvent(new Event("change"));
    };
  });
  const snd = win.querySelector(".nda-c .snd");
  const orb = win.querySelector(".nda-c .dotcall");
  const ta = win.querySelector(".nda-c textarea");
  const has = !!(files.length || (ta && ta.value.trim()));
  if (snd) snd.hidden = !has;
  if (orb) orb.hidden = has;
}
function bindUnifiedDotComposer(win, token) {
  const foot = win.querySelector(".nda-foot");
  if (!foot || foot._dotUnified) return;
  foot._dotUnified = true;
  const homeTa = () => foot.querySelector("textarea");
  const syncHidden = () => {
    const ta = homeTa();
    const hidden = win.querySelector("[data-dot-input]");
    if (ta && hidden && win._activeDot) hidden.value = ta.value;
  };
  const sendUnified = () => {
    if (!win.classList.contains("nda-dot-open")) return false;
    const ta = homeTa();
    if (!win._activeDot) {
      hidePage(win);
      return false;
    }
    syncHidden();
    const job = win._dotPending?.get(win._activeDot.id);
    if (job) job.abort();
    else sendDotComposer(win, token);
    if (ta) { ta.value = ""; ta.dispatchEvent(new Event("input")); }
    return true;
  };
  foot.addEventListener("input", (e) => {
    if (!e.target.matches("textarea")) return;
    syncHidden();
  });
  foot.addEventListener("click", (e) => {
    if (e.target.closest(".att") && win._activeDot) {
      e.preventDefault();
      e.stopImmediatePropagation();
      openDotPlusMenu(win, token, win._activeDot);
      return;
    }
    if (!e.target.closest(".snd")) return;
    if (sendUnified()) {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  }, true);
  foot.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || e.shiftKey || e.isComposing) return;
    if (!e.target.matches("textarea") || !win._activeDot) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    sendUnified();
  }, true);
}
function prepareDotPage(win) {
  const page = ensurePage(win);
  page.hidden = false;
  page.className = "nda-page nda-dot-page nda-dot-sapphire-page";
  const home = win.querySelector(".nda-home");
  if (home) home.hidden = true;
  win.classList.add("nda-dot-open");
  win.classList.remove("nda-hub-open", "nda-drawer");
  syncSubpage(win);
  return page;
}

function showDotChat(win, token, ctx, agent) {
  win._dotToken = token;
  win._dotHistory = null;
  win._activeDot = agent;
  const lab = win.querySelector("[data-dot-label]");
  if (lab) lab.textContent = (agent && agent.name) || "Моите DOT";
  const page = prepareDotPage(win);
  win._activeDot = agent;
  win._activeAgent = agent;
  paintDotChrome(win, agent);
  page.innerHTML = '<div class="nda-dot-sapphire nda-dot-chat">' +
    '<header class="nda-dot-topbar">' +
    '<button type="button" class="nda-dot-glass-btn" data-dot-back aria-label="Към Моите DOT">‹</button>' +
    '<button type="button" class="nda-dot-hero-btn" data-dot-avatar aria-label="' + escapeHtml(agent.name) + '"></button>' +
    '<button type="button" class="nda-dot-title nda-dot-namepill" data-dot-namepill aria-label="Хронология на задачите"><strong>'+escapeHtml(agent.name)+'</strong><span>Onyx 7.3</span></button>' +
    '<button type="button" class="nda-dot-glass-btn" data-dot-settings aria-label="Настройки на DOT">⚙</button>' +
    '<button type="button" class="nda-dot-glass-btn" data-dot-call aria-label="Гласов разговор"><img src="/mobile/assets/dot/top-call-icon.png" alt=""></button>' +
    "</header>" +
    workspaceTabsHtml("chat") +
    '<section class="nda-dot-panel" data-dot-panel aria-live="polite"></section>' +
    '<div class="nda-dot-workspace" data-dot-workspace hidden></div>' +
    '<form class="nda-dot-composer" data-dot-composer>' +
    '<button type="button" class="nda-dot-plusglass" data-dot-plus aria-label="Още"><img src="/mobile/assets/dot/composer-plus-icon.png" alt=""></button>' +
    '<i class="nda-dot-composer-div" aria-hidden="true"></i>' +
    '<input type="file" data-dot-files hidden multiple accept="image/*,audio/*,video/*,.docx,.xlsx,.pptx,.pdf,.txt,.csv,.md">' +
    '<button type="button" class="nda-dot-file-chip" data-dot-chip hidden></button>' +
    '<textarea data-dot-input rows="1" maxlength="12000" placeholder="Съобщение до ' + escapeHtml(agent.name) + '…" aria-label="Съобщение до ' + escapeHtml(agent.name) + '" autocomplete="off"></textarea>' +
    '<button type="button" class="nda-dot-mic" data-dot-mic aria-label="Гласово съобщение"><img src="/mobile/assets/dot/composer-mic-icon.png" alt=""></button>' +
    '<button type="submit" class="nda-dot-send" data-dot-send aria-label="Изпрати" hidden>↑</button>' +
    "</form></div>";
  paintDotPanel(win);
  mountHeroDot(win, agent);
  bindWorkspaceTabs(win, token, agent);
  hydrateDotHistory(win, token, agent);
  page.querySelector("[data-dot-back]").onclick = () => showDotHub(win, token, ctx);
  page.querySelector("[data-dot-settings]").onclick = () => showDotSettings(win, token, ctx, agent);
  bindDotTaskHistory(win, token, ctx, agent, dotTimelineHooks(win, token, ctx, agent));
  page.querySelector("[data-dot-call]").onclick = () => {
    const openCall = (ctx && ctx.openDotCall) || (win._gptCtx && win._gptCtx.openDotCall);
    if (typeof openCall === "function") openCall();
  };
  page.querySelector("[data-dot-plus]").onclick = () => openDotPlusMenu(win, token, agent);
  const input = page.querySelector("[data-dot-input]");
  const files = page.querySelector("[data-dot-files]");
  const chip = page.querySelector("[data-dot-chip]");
  const micBtn = page.querySelector("[data-dot-mic]");
  const sendBtn = page.querySelector("[data-dot-send]");
  const syncSend = () => {
    const busy = win._dotPending?.has(agent.id);
    const has = !!input.value.trim() || files.files.length > 0;
    micBtn.hidden = busy || has;
    sendBtn.hidden = !busy && !has;
    sendBtn.textContent = busy ? "■" : "↑";
    sendBtn.setAttribute("aria-label",busy ? "Спри" : "Изпрати");
    chip.hidden = !files.files.length;
    chip.textContent = Array.from(files.files,f=>f.name).join(", ") + " ×";
    input.style.height = "auto";
    input.style.height = Math.min(input.scrollHeight,112) + "px";
  };
  files.onchange = () => { syncSend(); paintHomeDotFiles(win); };
  chip.onclick = () => { files.value = ""; syncSend(); paintHomeDotFiles(win); };
  micBtn.onclick = () => {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) { files.accept = "audio/*"; files.click(); files.accept = "image/*,audio/*,video/*,.docx,.xlsx,.pptx,.pdf,.txt,.csv,.md"; return; }
    if (micBtn.rec) { micBtn.rec.stop(); return; }
    const rec = micBtn.rec = new SR();
    rec.lang = "bg-BG";
    rec.onresult = e => { input.value = e.results[0][0].transcript; syncSend(); input.focus(); };
    rec.onend = () => { micBtn.rec = null; micBtn.classList.remove("rec"); };
    rec.onerror = () => { rec.onend(); dotNotice(win,"Не успях да разпозная гласа. Проверете микрофона."); };
    try { rec.start(); micBtn.classList.add("rec"); } catch { rec.onerror(); }
  };
  input.onkeydown = e => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      if (!win._dotPending?.has(agent.id)) input.form.requestSubmit();
    }
  };
  input.addEventListener("input", syncSend);
  syncSend();
  const pending = window.NDAsh.pendingTurn?.(dotScope(agent));
  if (pending) sendDotComposer(win, token, pending);
  bindDotMentions(win, input);
  page.querySelector("[data-dot-composer]").onsubmit = (e) => { e.preventDefault(); const job = win._dotPending?.get(agent.id); if (job) job.abort(); else sendDotComposer(win, token); };
  const more = page.querySelector("[data-dot-more]");
  if (more) more.onclick = () => loadOlderDotHistory(win, token, agent);
  if (win._hubCtx) mountAppsHub(win, win._hubCtx);
}

function openNewDotModal(win, token, ctx, onCreated) {
  let box = win.querySelector(".nda-newdot-modal");
  if (!box) {
    box = document.createElement("div");
    box.className = "nda-newdot-modal";
    box.setAttribute("data-ted-modal", "1");
    win.appendChild(box);
  }
  const state = { shape: "robot", color: "#0C48FF", custom: false };
  box.hidden = false;
  box.innerHTML = '<form class="nda-newdot-card" data-newdot-form>' +
    '<header class="nda-newdot-head"><h2>Нов DOT</h2><button type="button" class="nda-newdot-close" data-close aria-label="Затвори"><img src="/mobile/assets/dot/panel/close-glyph.png" alt=""></button></header>' +
    '<div class="nda-newdot-preview" data-preview-host></div>' +
    '<label class="nda-newdot-label">Име на DOT</label>' +
    '<input class="nda-newdot-name" name="name" maxlength="80" placeholder="Въведете име" aria-label="Име на DOT" autocomplete="off">' +
    '<p class="nda-newdot-label">Форма</p>' +
    '<div class="nda-newdot-shapes">' + DOT_SHAPES.map((shape) =>
      '<button type="button" class="nda-newdot-shape' + (shape === "robot" ? " on" : "") + '" data-shape="' + shape + '" aria-pressed="' + (shape === "robot" ? "true" : "false") + '"><img src="/mobile/assets/dot/shapes/' + shape + '-256.webp" alt="' + shape + '"></button>'
    ).join("") + "</div>" +
    '<p class="nda-newdot-label">Цвят</p>' +
    '<div class="nda-newdot-colors">' + DOT_PALETTE.map((c) =>
      '<button type="button" class="nda-newdot-swatch' + (c.hex === "#0C48FF" ? " on" : "") + '" data-color="' + c.hex + '" aria-label="' + c.id + '" aria-pressed="' + (c.hex === "#0C48FF" ? "true" : "false") + '" style="--swatch:' + c.hex + '">' +
      '<img class="nda-newdot-orb" src="' + c.orb + '" alt="">' +
      (c.hex === "#0C48FF" ? '<img class="nda-newdot-check" src="/mobile/assets/dot/panel/selected-check-glyph.png" alt="">' : "") + "</button>"
    ).join("") + "</div>" +
    '<button type="button" class="nda-newdot-custom" data-custom><img src="/mobile/assets/dot/panel/custom-color-wheel.webp" alt=""><i></i><span>Персонализиран цвят</span><b data-hex-preview>#0C48FF</b></button>' +
    '<input class="nda-newdot-picker" data-color-input type="color" value="#0C48FF" aria-label="Персонализиран цвят">' +
    '<button type="submit" class="nda-newdot-create">Създай DOT</button>' +
    '<p class="nda-newdot-status" data-status></p></form>';
  const previewHost = box.querySelector("[data-preview-host]");
  if (win._dotPreview3d && win._dotPreview3d.destroy) win._dotPreview3d.destroy();
  win._dotPreview3d = mountDot3D(previewHost, { shape: state.shape, color: state.color, preview: true, className: "nda-dot-3d nda-newdot-preview-canvas" });
  const picker = box.querySelector("[data-color-input]");
  const paintPreview = () => {
    if (win._dotPreview3d) { win._dotPreview3d.setShape(state.shape); win._dotPreview3d.setColor(state.color); }
    box.querySelectorAll(".nda-newdot-shape").forEach((b) => {
      const on = b.getAttribute("data-shape") === state.shape;
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", on ? "true" : "false");
      const img = b.querySelector("img");
      if (img) img.style.filter = driveFilter(state.color);
    });
    box.querySelectorAll(".nda-newdot-swatch").forEach((b) => {
      const on = !state.custom && b.getAttribute("data-color") === state.color;
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", on ? "true" : "false");
      const check = b.querySelector(".nda-newdot-check");
      if (on && !check) b.insertAdjacentHTML("beforeend", '<img class="nda-newdot-check" src="/mobile/assets/dot/panel/selected-check-glyph.png" alt="">');
      if (!on && check) check.remove();
    });
    const hexPreview = box.querySelector("[data-hex-preview]");
    if (hexPreview) hexPreview.textContent = state.color;
  };
  const close = () => { box.hidden = true; if (win._dotPreview3d && win._dotPreview3d.destroy) { win._dotPreview3d.destroy(); win._dotPreview3d = null; } };
  box.onclick = (e) => { if (e.target === box) close(); };
  box.querySelector("[data-close]").onclick = close;
  box.querySelectorAll(".nda-newdot-shape").forEach((b) => {
    b.onclick = () => { state.shape = b.getAttribute("data-shape"); paintPreview(); };
  });
  box.querySelectorAll(".nda-newdot-swatch").forEach((b) => {
    b.onclick = () => { state.custom = false; state.color = b.getAttribute("data-color"); picker.value = state.color; paintPreview(); };
  });
  box.querySelector("[data-custom]").onclick = () => picker.click();
  picker.oninput = () => { state.custom = true; state.color = resolveColor(picker.value); paintPreview(); };
  paintPreview();
  box.querySelector("[data-newdot-form]").onsubmit = async (e) => {
    e.preventDefault();
    const name = String(box.querySelector("[name=name]").value || "").trim();
    const st = box.querySelector("[data-status]");
    if (!name) { st.textContent = "Въведете име."; return; }
    if (st.dataset.busy) return;
    st.dataset.busy = "1";
    st.textContent = "Създаване…";
    const body = { name, avatar_shape: state.shape, avatar_color: state.color, custom_color: state.color, shape: state.shape, color: state.color, description: name };
    let created = null;
    const rest = await agentsRest(token, "POST", "/api/agents", body).catch(() => null);
    delete st.dataset.busy;
    created = rest && rest.ok !== false && (rest.agent || rest.item || (rest.id ? rest : null));
    if (!created || !(created.id || created.agent_id)) {
      st.textContent = rest?.error || "Създаването не е потвърдено. Проверете Моите DOT.";
      return;
    }
    const agent = normalizeAgent(Object.assign({
      id: created.id || created.agent_id,
      name,
      avatar_shape: state.shape,
      avatar_color: state.color,
      custom_color: state.color,
      last_message: "Нов DOT",
      updated_at: Date.now(),
      hidden: false
    }, created || {}), 0);
    const local = readLocalDots().filter((a) => a.id !== agent.id);
    local.unshift(agent);
    writeLocalDots(local);
    close();
    if (onCreated) onCreated(agent);
    showDotChat(win, token, ctx, agent);
  };
}

function showDotHub(win, token, ctx) {
  const page = prepareDotPage(win);
  win._activeDot = null;
  paintDotChrome(win, null);
  const lab = win.querySelector("[data-dot-label]");
  if (lab) lab.textContent = "Моите DOT";
  page.innerHTML = '<div class="nda-mydots">' +
    '<header class="nda-mydots-top">' +
    '<button type="button" class="nda-mydots-mk" data-profile aria-label="Профил и настройки">MK</button>' +
    '<button type="button" class="nda-dot-hub-activity-btn" data-hub-activity-open>Активност <b data-dot-unread hidden>0</b></button>' +
    '<button type="button" class="nda-mydots-add" data-new aria-label="Нов DOT"><img src="/mobile/assets/dot/my/add-icon.png" alt=""></button>' +
    "</header>" +
    "<h1>Моите DOT</h1>" +
    '<div class="nda-dot-sections" data-sections></div>' +
    '<div class="nda-mydots-card" data-list></div>' +
    '<button type="button" class="nda-mydots-hidden" data-hidden>Скрити чатове <img src="/mobile/assets/dot/my/hidden-chats-chevron.png" alt=""> <b>0</b></button>' +
    '<div class="nda-mydots-hidden-list" data-hidden-list hidden></div>' +
    '<label class="nda-mydots-search"><img src="/mobile/assets/dot/my/search-icon.png" alt=""><i></i><input data-dots-search type="search" placeholder="Търсене в моите DOT..." aria-label="Търсене в моите DOT"></label>' +
    "</div>";
  const list = page.querySelector("[data-list]");
  const sectionsBox = page.querySelector("[data-sections]");
  const hiddenBtn = page.querySelector("[data-hidden]");
  const hiddenList = page.querySelector("[data-hidden-list]");
  const q = page.querySelector("[data-dots-search]");
  let agents = [];
  let showHidden = false;
  async function persistHidden(agent, hidden) {
    if (agent.saving) return;
    agent.saving=true;
    const saved=await agentsRest(token,"POST","/api/agents",{action:"update",id:dotApiId(agent),hidden}).catch(()=>null);
    delete agent.saving;
    if (!saved?.ok) { dotNotice(win, "Промяната не е записана. Опитайте отново."); return; }
    agent.hidden = hidden;
    agent.hiddenLocal = hidden;
    const local = readLocalDots();
    const hit = local.find((a) => a.id === agent.id);
    if (hit) { hit.hidden = hidden; hit.hiddenLocal = hidden; } else local.push(agent);
    writeLocalDots(local);

  }
  function rowHtml(a) {
    const latest=threadOf(a.id).filter(m=>!m.failed&&!m.badge&&m.text).at(-1);
    const preview=latest?.text || a.description || "Отвори DOT";
    return '<button type="button" class="nda-mydots-row" data-id="' + escapeHtml(a.id) + '">' +
      dotAvatarHtml(a, 64) +
      '<span class="nda-mydots-meta"><b>' + escapeHtml(a.name) + "</b><small>" + escapeHtml(preview.slice(0,120)) + "</small></span>" +
      "<time>" + escapeHtml(latest?.at ? stampDot(latest.at) : "") + "</time></button>";
  }
  function paintSections() {
    const rows = readSections();
    sectionsBox.innerHTML = '<div class="nda-dot-section-bar">' +
      '<button type="button" class="nda-dot-section-add" data-section-add>Нова графа</button>' +
      rows.map((s) => '<span class="nda-dot-section-chip"><b>' + escapeHtml(s.name) + '</b><button type="button" data-section-rename="' + escapeHtml(s.id) + '" aria-label="Преименувай графа">✎</button><button type="button" data-section-del="' + escapeHtml(s.id) + '" aria-label="Изтрий графа">×</button></span>').join("") +
      "</div>";
  }
  function paint() {
    const term = (q.value || "").toLowerCase();
    const match = (a) => !term || (a.name + " " + (a.last_message || "")).toLowerCase().includes(term);
    const vis = agents.filter((a) => !a.hidden && match(a));
    const hid = agents.filter((a) => a.hidden && match(a));
    hiddenBtn.querySelector("b").textContent = String(hid.length);
    const groups = readSections();
    const block = (title, rows) => rows.length ? '<section class="nda-dot-section"><h2>' + escapeHtml(title) + "</h2>" + rows.map(rowHtml).join("") + "</section>" : "";
    const loose = vis.filter((a) => !a.section || !groups.some((s) => s.id === a.section));
    list.innerHTML = (groups.map((s) => block(s.name, vis.filter((a) => a.section === s.id))).join("") + block(groups.length ? "Без графа" : "", loose)) || '<p class="nda-mydots-empty">Няма DOT.</p>';
    if (!list.innerHTML) list.innerHTML = '<p class="nda-mydots-empty">Няма DOT.</p>';
    hiddenList.innerHTML = hid.map(rowHtml).join("");
    hiddenList.hidden = !showHidden;
    hiddenBtn.classList.toggle("on", showHidden);
    mountDotList(list);
    mountDotList(hiddenList);
    paintSections();
  }
  async function toggleHide(id) {
    const agent = agents.find((a) => a.id === id);
    if (!agent) return;
    await persistHidden(agent, !agent.hidden);
    paint();
  }
  q.oninput = paint;
  hiddenBtn.onclick = () => { showHidden = !showHidden; paint(); };
  sectionsBox.onclick = (e) => {
    if (e.target.closest("[data-section-add]")) {
      const name = String(prompt("Име на графа") || "").trim().slice(0, 40);
      if (!name) return;
      const rows = readSections();
      rows.push({ id: "g" + Date.now().toString(36), name });
      writeSections(rows);
      paint();
      return;
    }
    const rename = e.target.closest("[data-section-rename]");
    if (rename) {
      const rows = readSections();
      const hit = rows.find((s) => s.id === rename.getAttribute("data-section-rename"));
      const name = hit && String(prompt("Ново име", hit.name) || "").trim().slice(0, 40);
      if (!hit || !name) return;
      hit.name = name;
      writeSections(rows);
      paint();
      return;
    }
    const del = e.target.closest("[data-section-del]");
    if (!del) return;
    const id = del.getAttribute("data-section-del");
    writeSections(readSections().filter((s) => s.id !== id));
    agents.forEach((a) => { if (a.section === id) a.section = ""; });
    const local = readLocalDots();
    local.forEach((a) => { if (a.section === id) a.section = ""; });
    writeLocalDots(local);
    paint();
  };
  page.querySelector("[data-profile]").onclick = () => toggleDrawer(win);
  page.querySelector("[data-new]").onclick = () => openNewDotModal(win, token, ctx, (agent) => {
    agents = mergeDots(agents, [agent]);
  });
  page.querySelector("[data-hub-activity-open]").onclick = () => showHubActivity(win, token);
  refreshHubActivityBadge(win, token);
  let held = false, holdTimer = 0;
  page.onclick = (e) => {
    if (held) { held = false; return; }
    const row = e.target.closest("[data-id]");
    if (!row) return;
    const agent = agents.find((a) => a.id === row.getAttribute("data-id"));
    if (agent) showDotChat(win, token, ctx, agent);
  };
  const surface=page.querySelector(".nda-mydots");
  surface.addEventListener("contextmenu", (e) => {
    const row=e.target.closest("[data-id]");
    if(!row)return;
    e.preventDefault(); clearTimeout(holdTimer);
    if(!held){held=true;toggleHide(row.dataset.id);}
  });
  surface.addEventListener("pointerdown", (e) => {
    clearTimeout(holdTimer);held=false;
    const row=e.target.closest("[data-id]");
    if(!row)return;
    holdTimer=setTimeout(()=>{if(surface.isConnected){held=true;toggleHide(row.dataset.id);}},650);
  });
  for (const event of ["pointerup","pointercancel","pointermove"]) surface.addEventListener(event,()=>clearTimeout(holdTimer));
  loadAgents(token).then((rows) => {
    if(!list.isConnected)return;
    if(!rows){ list.innerHTML='<p class="nda-mydots-empty">Неуспешна връзка с DOT. <button type="button">Опитайте отново</button></p>';list.querySelector("button").onclick=()=>showDotHub(win,token,ctx);return; }
    agents=rows;win._dotAgents=agents;paint();
  });
  win._dotAgents = agents;
  list.innerHTML='<p class="nda-mydots-empty">Зареждане…</p>';
  if (win._hubCtx) mountAppsHub(win, win._hubCtx);
}

function showDotAgentsHub(win, token, ctx) {
  const page = pageRoot(win);
  page.innerHTML = '<div class="nda-dot-hub"><header class="nda-sub-top">' + backBtnHtml() + '</header><header class="nda-dot-top"><span class="nda-dot-me">MK</span><h1>Dot Агенти</h1><button type="button" class="nda-dot-plus" data-new aria-label="Създай нов агент">+</button></header>' +
    '<div class="nda-dot-list" data-list></div>' +
    '<button type="button" class="nda-dot-hidden" data-hidden>Скрити чатове &gt; <b>0</b></button>' +
    '<div class="nda-dot-hidden-list" data-hidden-list hidden></div>' +
    '<label class="nda-dot-search"><input type="search" placeholder="Търси агенти..." aria-label="Търси агенти"></label>' +
    mascotGallery() + "</div>";
  page.querySelector("[data-back]").onclick = () => { hidePage(win); };
  const list = page.querySelector("[data-list]"), hiddenBtn = page.querySelector("[data-hidden]"), hiddenList = page.querySelector("[data-hidden-list]"), q = page.querySelector("input");
  let agents = [], showHidden = false;
  function paint() {
    const term = (q.value || "").toLowerCase();
    const vis = agents.filter((a) => !a.hidden && (!term || (a.name + " " + a.last_message).toLowerCase().includes(term)));
    const hid = agents.filter((a) => a.hidden && (!term || (a.name + " " + a.last_message).toLowerCase().includes(term)));
    hiddenBtn.querySelector("b").textContent = String(hid.length);
    const row = (a, i) => '<button type="button" class="nda-dot-row" data-id="' + escapeHtml(a.id) + '">' + mascotHtml(a, 60, i) +
      '<span class="nda-dot-meta"><b>' + escapeHtml(a.name) + "</b><small>" + escapeHtml(a.last_message || a.description || "") + "</small></span>" +
      '<time>' + escapeHtml(stamp(a.updated_at)) + "</time>" +
      '<span class="nda-dot-info" data-info="' + escapeHtml(a.id) + '" title="Профил">i</span></button>';
    list.innerHTML = vis.map(row).join("") || "<p class=\"nda-dot-empty\">Няма агенти.</p>";
    hiddenList.innerHTML = hid.map(row).join("");
    hiddenList.hidden = !showHidden;
    bindMascotTilt(page);
  }
  q.oninput = paint;
  hiddenBtn.onclick = () => { showHidden = !showHidden; hiddenBtn.classList.toggle("on", showHidden); paint(); };
  page.querySelector("[data-new]").onclick = () => openCreateAgent(win, token, () => loadAgents(token).then((rows) => { agents = rows || []; paint(); }));
  page.onclick = (e) => {
    const info = e.target.closest("[data-info]");
    const row = e.target.closest("[data-id]");
    if (info) { e.preventDefault(); e.stopPropagation(); showAgentProfile(win, token, agents.find((a) => a.id === info.getAttribute("data-info")), agents, ctx); return; }
    if (!row) return;
    const agent = agents.find((a) => a.id === row.getAttribute("data-id"));
    if (!agent) return;
    win._activeAgent = agent;
    hidePage(win);
    const title = win.querySelector(".nda-t b"); if (title) title.textContent = agent.name;
    const ta = win.querySelector(".nda-c textarea"); if (ta) { ta.placeholder = "Попитай " + agent.name + "..."; ta.focus(); }
  };
  loadAgents(token).then((rows) => { agents = rows || []; paint(); });
  paint();
}

function showAgentsPage(win, token, ctx) {
  const page = pageRoot(win);
  page.classList.remove("nda-dot-page", "nda-dot-sapphire-page");
  page.innerHTML = '<div class="nda-agents-page"><header class="nda-sub-top">' + backBtnHtml() + '</header><h1>Агенти</h1><p>Избери агент и виж ледената 3D фигурка.</p><div class="nda-agent-grid" data-grid></div></div>';
  page.querySelector("[data-back]").onclick = () => { hidePage(win); };
  const grid = page.querySelector("[data-grid]");
  let agents = [];
  function paint() {
    grid.innerHTML = agents.filter((a) => !a.hidden).map((a, i) =>
      '<button type="button" class="nda-agent-card" data-id="' + escapeHtml(a.id) + '">' + mascotHtml(a, 92, i) +
      "<b>" + escapeHtml(a.name) + "</b><small>" + escapeHtml(a.description || a.last_message || "") + "</small></button>"
    ).join("") || "<p>Няма агенти.</p>";
    bindMascotTilt(page);
  }
  grid.onclick = (e) => {
    const card = e.target.closest("[data-id]");
    if (!card) return;
    const agent = agents.find((a) => a.id === card.getAttribute("data-id"));
    if (agent) showAgentProfile(win, token, agent, agents, ctx);
  };
  loadAgents(token).then((rows) => { agents = rows || []; paint(); });
  paint();
}

function openCreateAgent(win, token, onDone) {
  let box = win.querySelector(".nda-modal");
  if (!box) { box = document.createElement("div"); box.className = "nda-modal"; box.setAttribute("data-ted-modal", "1"); win.appendChild(box); }
  box.hidden = false;
  box.innerHTML = '<form class="nda-card nda-lux-sheet"><h3>Създай нов агент</h3><label>Име</label><input name="name" maxlength="80" required>' +
    '<label>Описание</label><input name="description" maxlength="400"><label>Аватар</label>' + mascotPicker(MASCOT_CYCLE[0]) +
    '<label>Цвят</label><select name="avatar_color"><option>yellow</option><option>orange</option><option>pink</option><option>purple</option><option>green</option><option>blue</option><option>magenta</option></select>' +
    '<label>Системен промпт</label><textarea name="system_prompt" rows="3"></textarea><p class="nda-st"></p>' +
    '<button type="submit" class="go">Създай</button><button type="button" class="go" data-close style="background:#efefef;color:#0d0d0d;margin-top:8px">Затвори</button></form>';
  box.querySelector("[data-close]").onclick = () => { box.hidden = true; };
  box.onclick = (e) => { if (e.target === box) box.hidden = true; };
  bindMascotPicker(box.querySelector("form"));
  box.querySelector("form").onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target, st = f.querySelector(".nda-st");
    st.textContent = "Създаване…";
    const body = { action: "agents_create", name: f.name.value, description: f.description.value, avatar_color: f.avatar_color.value, avatar_icon: f.avatar_icon.value, avatar: f.avatar_icon.value, system_prompt: f.system_prompt.value };
    const j = await api(token, body);
    if (!j || (j.ok === false && !j.fallback)) { st.textContent = (j && j.error) || "Неуспешно създаване."; return; }
    box.hidden = true; if (onDone) onDone(j.agent || body);
  };
}

function persistDotLocal(agent) {
  const local = readLocalDots();
  const hit = local.find((a) => a.id === agent.id);
  if (hit) Object.assign(hit, agent);
  else local.unshift(agent);
  writeLocalDots(local);
}

async function deleteActiveDot(win, token, ctx, agent) {
  if (!agent) return;
  if (!confirm("Да изтрия ли „" + agent.name + "“?")) return;
  const gone = await agentsRest(token, "POST", "/api/agents", { action: "delete", id: dotApiId(agent) }).catch(() => null);
  if (!gone || gone.ok === false) { alert((gone && gone.error) || "Изтриването не стана."); return; }
  writeLocalDots(readLocalDots().filter((a) => a.id !== agent.id));
  showDotHub(win, token, ctx);
}

async function sendDotTaskReply(win, token, agent, text, item) {
  const owner = window.ND?.user?.id;
  const title = (item && item.title) || "задача";
  const summary = (item && (item.summary || item.title)) || "";
  const history = threadOf(agent.id).filter((m) => !m.failed && !m.badge).slice(-12)
    .map((m) => ({ role: m.role === "u" ? "user" : "assistant", text: m.text }));
  const question = "Контекст на задача „" + title + "“" + (summary ? ": " + summary : "") + "\n\n" + text;
  appendThread(agent, { role: "u", text });
  paintDotPanel(win);
  try {
    const result = await window.NDAsh.askOnyx(history.concat({ role: "user", text: question }), {
      scope: dotScope(agent), dot: dotApiId(agent), question: text,
      dotName: agent.name, dotDescription: agent.system_prompt
    });
    if (window.ND?.user?.id !== owner) return { ok: false, error: "Сесията е сменена." };
    if (!result?.ok) return { ok: false, error: result?.error || "DOT не върна отговор." };
    const reply = result.text || result.reply || "";
    appendThread(agent, { role: "a", text: reply, ui_blocks: result.ui_blocks, images: result.images, files: result.files });
    paintDotPanel(win);
    return { ok: true, text: reply };
  } catch (e) {
    const message = /[а-я]/i.test(e.message) ? e.message : "Няма потвърден отговор.";
    appendThread(agent, { role: "a", text: message, failed: true });
    paintDotPanel(win);
    return { ok: false, error: message };
  }
}

function dotTimelineHooks(win, token, ctx, agent) {
  return {
    avatarHtml: (a, size) => dotAvatarHtml(a, size),
    openSettings: () => showDotSettings(win, token, ctx, agent),
    deleteDot: () => deleteActiveDot(win, token, ctx, agent),
    sendReply: (text, item) => sendDotTaskReply(win, token, agent, text, item)
  };
}

function showDotSettings(win, token, ctx, agent) {
  if (!agent) return;
  const page = prepareDotPage(win);
  win._activeDot = agent;
  paintDotChrome(win, agent);
  const others = (win._dotAgents || readLocalDots()).filter((a) => a.id !== agent.id);
  const sections = readSections();
  const linked = agent.teammate_ids || agent.linked_ids || [];
  const shape = resolveDotShape(agent.avatar_shape, 0);
  const color = resolveColor(agent.custom_color || agent.avatar_color || "#0C48FF");
  page.innerHTML = '<div class="nda-dot-settings">' +
    '<header class="nda-dot-topbar"><button type="button" class="nda-dot-glass-btn" data-dot-back aria-label="Назад">‹</button><div class="nda-dot-title"><strong>Настройки</strong><span>' + escapeHtml(agent.name) + "</span></div></header>" +
    '<form class="nda-dot-set-card" data-dot-edit>' +
    '<label class="nda-dot-set-label">Име<input name="name" maxlength="80" value="' + escapeHtml(agent.name) + '"></label>' +
    '<p class="nda-newdot-label">Форма</p><div class="nda-newdot-shapes">' + DOT_SHAPES.map((s) =>
      '<button type="button" class="nda-newdot-shape' + (s === shape ? " on" : "") + '" data-shape="' + s + '"><img src="/mobile/assets/dot/shapes/' + s + '-256.webp" alt="' + s + '"></button>'
    ).join("") + "</div>" +
    '<p class="nda-newdot-label">Цвят</p><div class="nda-newdot-colors">' + DOT_PALETTE.map((c) =>
      '<button type="button" class="nda-newdot-swatch' + (c.hex === color ? " on" : "") + '" data-color="' + c.hex + '" style="--swatch:' + c.hex + '"><img class="nda-newdot-orb" src="' + c.orb + '" alt=""></button>'
    ).join("") + "</div>" +
    '<input type="hidden" name="avatar_shape" value="' + escapeHtml(shape) + '">' +
    '<input type="hidden" name="avatar_color" value="' + escapeHtml(color) + '">' +
    '<label class="nda-dot-set-label">Инструкции<textarea name="instructions" rows="4">' + escapeHtml(agent.system_prompt || "") + "</textarea></label>" +
    '<button type="submit" class="nda-newdot-create">Запази профила</button><p class="nda-dot-note" data-edit-status></p></form>' +
    '<label class="nda-dot-set-label">Графа<select data-section>' + '<option value="">Без графа</option>' + sections.map((s) => '<option value="' + escapeHtml(s.id) + '"' + (agent.section === s.id ? " selected" : "") + ">" + escapeHtml(s.name) + "</option>").join("") + "</select></label>" +
    '<section class="nda-dot-set-card"><h3>Свързани DOT</h3><p>Изберете само тези, с които този DOT може да говори.</p>' +
    (others.map((a) => '<label class="nda-dot-link"><input type="checkbox" data-peer-link="' + escapeHtml(a.id) + '"' + (linked.includes(a.id) ? " checked" : "") + "> " + escapeHtml(a.name) + "</label>").join("") || "<p>Няма други DOT.</p>") +
    "</section>" +
    '<button type="button" class="nda-dot-delete" data-dot-delete>Изтрий DOT</button></div>';
  page.querySelector("[data-dot-back]").onclick = () => showDotChat(win, token, ctx, agent);
  const form = page.querySelector("[data-dot-edit]");
  form.querySelectorAll("[data-shape]").forEach((b) => {
    b.onclick = () => {
      form.avatar_shape.value = b.getAttribute("data-shape");
      form.querySelectorAll("[data-shape]").forEach((x) => x.classList.toggle("on", x === b));
    };
  });
  form.querySelectorAll("[data-color]").forEach((b) => {
    b.onclick = () => {
      form.avatar_color.value = b.getAttribute("data-color");
      form.querySelectorAll("[data-color]").forEach((x) => x.classList.toggle("on", x === b));
    };
  });
  dotApi(token, "GET", "/api/dot/" + encodeURIComponent(dotApiId(agent)) + "/instructions").then((ins) => {
    const text = ins && (ins.instructions_text ?? ins.instructions ?? ins.text ?? ins.content ?? ins.prompt);
    if (typeof text === "string" && text && form.instructions && !form.instructions.dataset.touched) form.instructions.value = text;
  }).catch(() => {});
  form.instructions.addEventListener("input", () => { form.instructions.dataset.touched = "1"; });
  form.onsubmit = async (e) => {
    e.preventDefault();
    const st = form.querySelector("[data-edit-status]");
    const updates = {
      name: form.name.value.trim() || agent.name,
      avatar_shape: resolveDotShape(form.avatar_shape.value, 0),
      avatar_color: resolveColor(form.avatar_color.value),
      custom_color: resolveColor(form.avatar_color.value),
      system_prompt: form.instructions.value
    };
    st.textContent = "Запис…";
    const saved = await agentsRest(token, "POST", "/api/agents", { action: "update", id: dotApiId(agent), ...updates }).catch(() => null);
    const ins = await dotApi(token, "PUT", "/api/dot/" + encodeURIComponent(dotApiId(agent)) + "/instructions", {
      instructions_text: form.instructions.value, language: "bg", tone: ""
    });
    if (!saved?.ok) { st.textContent = saved?.error || "Промените не са записани."; return; }
    Object.assign(agent, updates);
    persistDotLocal(agent);
    st.textContent = ins && ins.ok === false ? (ins.error || "Профилът е записан, инструкциите не.") : "Записано.";
    paintDotChrome(win, agent);
  };
  page.querySelector("[data-section]").onchange = async (e) => {
    agent.section = e.target.value;
    persistDotLocal(agent);
    await agentsRest(token, "POST", "/api/agents", { action: "update", id: dotApiId(agent), section: agent.section }).catch(() => null);
  };
  page.querySelectorAll("[data-peer-link]").forEach((box) => {
    box.onchange = async () => {
      const ids = [...page.querySelectorAll("[data-peer-link]:checked")].map((el) => el.getAttribute("data-peer-link"));
      agent.link_all = false;
      agent.linked_ids = ids;
      agent.teammate_ids = ids;
      persistDotLocal(agent);
      await agentsRest(token, "POST", "/api/agents", { action: "update", id: dotApiId(agent), link_all: false, linked_ids: ids, teammate_ids: ids }).catch(() => null);
    };
  });
  page.querySelector("[data-dot-delete]").onclick = () => deleteActiveDot(win, token, ctx, agent);
}

function showAgentProfile(win, token, agent, agents, ctx) {
  if (!agent) return;
  const page = pageRoot(win);
  const others = (agents || []).filter((a) => a.id !== agent.id);
  page.innerHTML = '<div class="nda-bot"><header class="nda-sub-top">' + backBtnHtml() + '</header><header class="nda-bot-top"><button type="button" class="nda-ico" data-hub aria-label="Назад">‹</button><button type="button" class="nda-ico" data-share aria-label="Сподели">↗</button><button type="button" class="nda-ico" data-more aria-label="Още">…</button></header>' +
    '<div class="nda-bot-hero">' + mascotHtml(agent, 108, 0) + '<h2>' + escapeHtml(agent.name) + '</h2><button type="button" class="nda-editpill" data-edit>Редактирай</button></div>' +
    '<section class="nda-bot-card"><button type="button" data-row="coding"><span>Coding</span><small>0 working &gt;</small></button><button type="button" data-row="library"><span>Library</span><small>&gt;</small></button><button type="button" data-row="computer"><span>Computer</span><small>Active &gt;</small></button></section>' +
    '<section class="nda-bot-card"><h3>Свързани агенти</h3><p class="nda-bot-note">Връзката е само ако я включите. Новите DOT не са свързани предварително.</p>' +
    '<div class="nda-bot-chips">' + others.map((a, i) => '<label class="nda-chip"><input type="checkbox" data-peer-link="' + escapeHtml(a.id) + '"' + ((agent.teammate_ids || agent.linked_ids || []).includes(a.id) ? " checked" : "") + ">" + mascotHtml(a, 28, i) + escapeHtml(a.name) + "</label>").join("") + "</div>" +
    '<button type="button" class="nda-sendpeer" data-sendpeer>Изпрати задача към друг агент</button></section>' +
    '<section class="nda-bot-card"><h3>Настройки на бота</h3><button type="button" data-row="channels"><span>Канали / Slack</span><small>&gt;</small></button><button type="button" data-row="routines"><span>Рутини</span><small>0 on &gt;</small></button><button type="button" data-row="skills"><span>Умения (Skills)</span><small>&gt;</small></button>' +
    '<label class="nda-bot-toggle"><span>Известия</span><input type="checkbox" data-notify ' + (agent.notifications ? "checked" : "") + "></label></section></div>";
  page.querySelector("[data-back]").onclick = () => { hidePage(win); };
  page.querySelector("[data-hub]").onclick = () => showDotHub(win, token, ctx);
  page.querySelector("[data-share]").onclick = () => { try { navigator.clipboard.writeText(agent.name); } catch (e) {} };
  page.querySelector("[data-edit]").onclick = () => openEditAgent(win, token, agent, () => showAgentProfile(win, token, agent, agents, ctx));
  page.querySelector("[data-row=computer]").onclick = () => { hidePage(win); if (ctx && ctx.openTedTool) ctx.openTedTool("computer"); };
  page.querySelector("[data-notify]").onchange = async (e) => {
    agent.notifications = !!e.target.checked;
    await api(token, { action: "agents_update", id: agent.id, notifications: agent.notifications });
  };
  page.querySelectorAll("[data-peer-link]").forEach((box) => {
    box.onchange = async () => {
      const ids = [...page.querySelectorAll("[data-peer-link]:checked")].map((el) => el.getAttribute("data-peer-link"));
      agent.link_all = false;
      agent.linked_ids = ids;
      agent.teammate_ids = ids;
      await agentsRest(token, "POST", "/api/agents", { action: "update", id: agent.id, link_all: false, linked_ids: ids, teammate_ids: ids });
    };
  });
  page.querySelector("[data-sendpeer]").onclick = () => openAgentMessage(win, token, agent, others);
  page.querySelectorAll("[data-peer]").forEach((b) => { b.onclick = () => openAgentMessage(win, token, agent, others, b.getAttribute("data-peer")); });
  bindMascotTilt(page);
}

function openEditAgent(win, token, agent, onDone) {
  let box = win.querySelector(".nda-modal");
  if (!box) { box = document.createElement("div"); box.className = "nda-modal"; box.setAttribute("data-ted-modal", "1"); win.appendChild(box); }
  box.hidden = false;
  const currentColor = resolveColor(agent.custom_color || agent.avatar_color);
  box.innerHTML = '<form class="nda-card nda-lux-sheet nda-newdot-card nda-editdot-card"><h3>Редактирай агент</h3><label>Име</label><input name="name" maxlength="80" value="' + escapeHtml(agent.name) + '">' +
    '<label>Описание</label><input name="description" maxlength="400" value="' + escapeHtml(agent.description || "") + '">' +
    '<label>Форма</label><div class="nda-newdot-shapes">' + DOT_SHAPES.map((shape) =>
      '<button type="button" class="nda-newdot-shape' + (shape === resolveDotShape(agent.avatar_shape, 0) ? " on" : "") + '" data-shape="' + shape + '"><img src="/mobile/assets/dot/shapes/' + shape + '-256.webp" alt="' + shape + '"></button>'
    ).join("") + "</div>" +
    '<label>Цвят</label><div class="nda-newdot-colors">' + DOT_PALETTE.map((c) =>
      '<button type="button" class="nda-newdot-swatch' + (c.hex === currentColor ? " on" : "") + '" data-color="' + c.hex + '" style="--swatch:' + c.hex + '"><img class="nda-newdot-orb" src="' + c.orb + '" alt=""></button>'
    ).join("") + "</div>" +
    '<button type="button" class="nda-newdot-custom" data-custom><img src="/mobile/assets/dot/panel/custom-color-wheel.webp" alt=""><i></i><span>Персонализиран цвят</span><b data-hex-preview>' + escapeHtml(currentColor) + "</b></button>" +
    '<input class="nda-newdot-picker" data-color-input type="color" value="' + escapeHtml(currentColor) + '" aria-label="Персонализиран цвят">' +
    '<input type="hidden" name="avatar_color" value="' + escapeHtml(currentColor) + '">' +
    '<input type="hidden" name="avatar_shape" value="' + escapeHtml(resolveDotShape(agent.avatar_shape, 0)) + '">' +
    '<label>Системен промпт</label><textarea name="system_prompt" rows="4">' + escapeHtml(agent.system_prompt || "") + "</textarea><p class=\"nda-st\"></p>" +
    '<button type="submit" class="go nda-newdot-create">Запази</button><button type="button" class="go" data-close>Затвори</button></form>';
  const form = box.querySelector("form");
  const picker = form.querySelector("[data-color-input]");
  const paintEdit = () => {
    form.querySelectorAll(".nda-newdot-shape").forEach((b) => b.classList.toggle("on", b.getAttribute("data-shape") === form.avatar_shape.value));
    form.querySelectorAll(".nda-newdot-swatch").forEach((b) => b.classList.toggle("on", b.getAttribute("data-color") === form.avatar_color.value));
    const hexPreview = form.querySelector("[data-hex-preview]");
    if (hexPreview) hexPreview.textContent = form.avatar_color.value;
    form.querySelectorAll(".nda-newdot-shape img").forEach((img) => { img.style.filter = driveFilter(form.avatar_color.value); });
  };
  box.querySelector("[data-close]").onclick = () => { box.hidden = true; };
  form.querySelectorAll(".nda-newdot-shape").forEach((b) => { b.onclick = () => { form.avatar_shape.value = b.getAttribute("data-shape"); paintEdit(); }; });
  form.querySelectorAll(".nda-newdot-swatch").forEach((b) => { b.onclick = () => { form.avatar_color.value = b.getAttribute("data-color"); picker.value = form.avatar_color.value; paintEdit(); }; });
  form.querySelector("[data-custom]").onclick = () => picker.click();
  picker.oninput = () => { form.avatar_color.value = resolveColor(picker.value); paintEdit(); };
  paintEdit();
  form.onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target;
    const updates={name:f.name.value,description:f.description.value,avatar_color:resolveColor(f.avatar_color.value),avatar_shape:resolveDotShape(f.avatar_shape.value,0),system_prompt:f.system_prompt.value};
    updates.custom_color=updates.avatar_color;
    if(f.dataset.saving)return;
    f.dataset.saving="1";
    const saved=await agentsRest(token,"POST","/api/agents",{action:"update",id:dotApiId(agent),...updates}).catch(()=>null);
    delete f.dataset.saving;
    if(!saved?.ok){dotNotice(win,"Промените не са записани.");return;}
    Object.assign(agent,updates);
    const local = readLocalDots();
    const hit = local.find((a) => a.id === agent.id);
    if (hit) { Object.assign(hit, { name: agent.name, description: agent.description, avatar_color: agent.avatar_color, custom_color: agent.custom_color, avatar_shape: agent.avatar_shape }); writeLocalDots(local); }
    else { local.unshift(agent); writeLocalDots(local); }
    box.hidden = true; if (onDone) onDone();
  };
}

function openAgentMessage(win, token, from, others, preset) {
  let box = win.querySelector(".nda-modal");
  if (!box) { box = document.createElement("div"); box.className = "nda-modal"; box.setAttribute("data-ted-modal", "1"); win.appendChild(box); }
  box.hidden = false;
  box.innerHTML = '<form class="nda-card nda-lux-sheet nda-agent-msg"><h3>Изпрати задача към друг агент</h3><label>Към агент</label><select name="to">' +
    others.map((a) => '<option value="' + escapeHtml(a.id) + '"' + (a.id === preset ? " selected" : "") + ">" + escapeHtml(a.name) + "</option>").join("") +
    '</select><label>Задача</label><textarea name="text" rows="4" placeholder="Напиши задачата..."></textarea><p class="nda-st"></p>' +
    '<button type="submit" class="go">Изпрати</button><button type="button" class="go" data-close style="background:#efefef;color:#0d0d0d;margin-top:8px">Затвори</button></form>';
  box.querySelector("[data-close]").onclick = () => { box.hidden = true; };
  box.querySelector("form").onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target, st = f.querySelector(".nda-st");
    const to = others.find((a) => a.id === f.to.value), text = String(f.text.value || "").trim();
    if (!to || !text) { st.textContent = "Изберете агент и напишете задача."; return; }
    st.textContent = "Изпращане към " + to.name + "…";
    const j = await api(token, { action: "agents_message", from_id: from.id, to_id: to.id, text, from_agent_id: from.id, to_agent_id: to.id, message: text });
    const reply = (j && (j.reply || j.text || (j.message && j.message.text))) || (j && j.fallback ? "Предаването не е потвърдено от Onyx." : "");
    if (!reply && j && j.ok === false) { st.textContent = j.error || "Съобщението не мина."; return; }
    paintAgentExchange(win, from, to, text, reply || "Липсва потвърден отговор.");
    box.hidden = true; hidePage(win);
  };
}

function paintAgentExchange(win, from, to, text, reply) {
  const list = win.querySelector(".nda-list");
  if (!list) return;
  list.hidden = false;
  const home = win.querySelector(".nda-home"); if (home) home.hidden = true;
  const u = document.createElement("div"); u.className = "nda-m u"; u.textContent = from.name + " → " + to.name + ": " + text;
  const a = document.createElement("div"); a.className = "nda-m a"; a.innerHTML = "<b>" + escapeHtml(to.name) + "</b><p>" + escapeHtml(reply) + "</p>";
  list.appendChild(u); list.appendChild(a);
  list.scrollTop = list.scrollHeight;
}

function wireMentions(win, token) {
  const foot = win.querySelector(".nda-foot");
  if (!foot || foot._mentions) return;
  foot._mentions = true;
  let pop = null, loading = null;
  const getAgents = () => win._dotAgents || [];
  const close = () => { if (pop) { pop.remove(); pop = null; } };
  foot.addEventListener("input", (e) => {
    const ta = e.target.closest("textarea"); if (!ta) return;
    const m = /(?:^|\s)@([^\s@]*)$/.exec(ta.value);
    if (!m) { close(); return; }
    const term = m[1].toLowerCase();
    if(!win._dotAgents && window.ND?.user?.id && !loading){
      loading=loadAgents(token).then(rows=>{win._dotAgents=rows||[];ta.dispatchEvent(new Event("input",{bubbles:true}));});
    }
    const agents=getAgents();
    const hits = agents.filter((a) => !a.hidden && (!term || a.name.toLowerCase().includes(term) || a.id.toLowerCase().includes(term))).slice(0, 6);
    if (!hits.length) { close(); return; }
    if (!pop) { pop = document.createElement("div"); pop.className = "nda-mention"; (ta.closest(".nda-c") || foot).appendChild(pop); }
    pop.innerHTML = hits.map((a, i) => '<button type="button" data-id="' + escapeHtml(a.id) + '">' + mascotHtml(a, 28, i) + escapeHtml(a.name) + "</button>").join("");
    bindMascotTilt(pop);
    pop.onclick = (ev) => {
      const b = ev.target.closest("[data-id]"); if (!b) return;
      const agent = agents.find((x) => x.id === b.getAttribute("data-id"));
      ta.value = ta.value.replace(/@([^\s@]*)$/, "@" + (agent ? agent.name : "") + " ");
      ta.focus(); close();
    };
  });
  foot._sendMention = (ta,text) => {
    if(!text.startsWith("@"))return false;
    const target=getAgents().flatMap(agent=>agent.hidden?[]:[agent.name,agent.id].map(name=>({agent,name})))
      .sort((a,b)=>b.name.length-a.name.length)
      .find(({name})=>text.slice(1,1+name.length).toLowerCase()===name.toLowerCase()&&/\s/.test(text[1+name.length]||""));
    if(!target)return false;
    const question=text.slice(1+target.name.length).trim();
    if(!question||win._dotPending?.has(target.agent.id))return true;
    close();
    showDotChat(win,token,win._gptCtx,target.agent);
    const input=win.querySelector("[data-dot-input]");
    if(!input || win._dotPending?.has(target.agent.id))return true;
    input.value=question;
    ta.value="";ta.dispatchEvent(new Event("input"));
    sendDotComposer(win,token);
    return true;
  };
  foot.addEventListener("keydown", (e) => {
    if (e.key === "Escape") close();
  });
}

function wireMessageChrome(win) {
  const list = win.querySelector(".nda-list");
  if (!list || list._gptChrome) return;
  list._gptChrome = true;
  const paint = () => {
    list.querySelectorAll(".nda-m").forEach((msg) => {
      if (msg.querySelector(".nda-file-wrap, .nda-pic-card, .ted-gc")) msg.classList.add("nda-has-card");
      if (msg.classList.contains("a") && !msg.querySelector(".nda-who")) {
        const who = document.createElement("div");
        who.className = "nda-who";
        who.innerHTML = '<img src="/mobile/crm/assets/ted-avatar-v1.webp" alt=""><b>DeepShark</b>';
        const role = [...msg.querySelectorAll("p")].find((p) => /брокер|агент|консултант/i.test(p.textContent || "") && (p.textContent || "").trim().length < 40);
        if (role && !role.querySelector(".nda-role-ico")) {
          role.classList.add("nda-role");
          role.insertAdjacentHTML("afterbegin", '<svg class="nda-role-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M4 20V9l8-5 8 5v11"/><path d="M9 20v-6h6v6"/></svg>');
        }
        msg.insertBefore(who, msg.firstChild);
      }
      if (msg.classList.contains("a")) {
        const lead = [...msg.querySelectorAll(":scope > p")].find((p) => /^Подготвих(?:\s|$)/.test((p.textContent || "").trim()));
        if (lead && !lead.querySelector(".nda-ok")) {
          lead.insertAdjacentHTML("afterbegin", '<i class="nda-ok" aria-hidden="true">✓</i>');
        }
      }
      if (msg.classList.contains("u") && !msg.querySelector(".nda-stamp")) {
        const stampEl = document.createElement("div");
        stampEl.className = "nda-stamp";
        stampEl.innerHTML = "<time>" + new Date().toLocaleTimeString("bg-BG", { hour: "2-digit", minute: "2-digit" }) + "</time><span aria-label=\"Доставено\">✓✓</span>";
        msg.appendChild(stampEl);
      }
      if (msg.querySelector(".nda-file-wrap, .nda-pic-card, .ted-gc")) msg.classList.add("nda-has-card");
      if (msg.classList.contains("wait") || msg.classList.contains("nda-has-card")) {
        const old = msg.querySelector(".nda-reacts");
        if (old) old.remove();
        return;
      }
      if (msg.querySelector(".nda-reacts")) return;
      const bar = document.createElement("div");
      bar.className = "nda-reacts";
      bar.innerHTML = msg.classList.contains("u")
        ? '<button type="button" data-react="copy" aria-label="Копирай">Копирай</button>'
        : '<button type="button" data-react="copy" aria-label="Копирай"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="8" y="8" width="11" height="11" rx="2"/><path d="M5 16V6a2 2 0 0 1 2-2h10"/></svg></button><button type="button" data-react="speak" aria-label="Прочети"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 10v4h3l5 4V6L7 10H4z"/><path d="M16 9.5a4 4 0 0 1 0 5"/></svg></button><button type="button" data-react="edit" aria-label="Редактирай"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 20h4l10-10-4-4L4 16v4z"/></svg></button><button type="button" data-react="again" aria-label="Отново"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M20 12a8 8 0 1 1-2.2-5.5"/><path d="M20 5v5h-5"/></svg></button>';
      msg.appendChild(bar);
    });
  };
  paint();
  new MutationObserver(paint).observe(list, { childList: true });
  list.addEventListener("click", (e) => {
    const share = e.target.closest("[data-file-share], [data-pic-share]");
    if (share) {
      const href = share.getAttribute("data-file-share") || share.getAttribute("data-pic-share") || "";
      try { if (navigator.share) navigator.share({ url: href }); else navigator.clipboard.writeText(href); } catch (err) {}
      return;
    }
    const save = e.target.closest("[data-file-save]");
    if (save) {
      const proj = win.querySelector('[data-act="projects"]');
      if (proj) proj.click();
      return;
    }
    const expand = e.target.closest("[data-pic-expand], [data-pic-edit]");
    if (expand) {
      const img = expand.closest(".nda-pic-card") && expand.closest(".nda-pic-card").querySelector("img");
      if (img) img.click();
      return;
    }
    const moreFile = e.target.closest("[data-file-more]");
    if (moreFile) {
      const open = moreFile.closest(".nda-file") && moreFile.closest(".nda-file").querySelector(".nda-file-preview");
      if (open) open.click();
      return;
    }
    const b = e.target.closest("[data-react]"); if (!b) return;
    const msg = b.closest(".nda-m"); if (!msg) return;
    const kind = b.getAttribute("data-react");
    if (kind === "copy") {
      const text = (msg.innerText || "").replace(/\s*(Копирай|👍|👎)\s*/g, " ").trim();
      try { navigator.clipboard.writeText(text); } catch (err) {}
      b.classList.add("on");
      setTimeout(() => { b.classList.remove("on"); }, 1200);
    } else if (kind === "speak") {
      const say = msg.querySelector(".nda-say");
      if (say) say.click();
    } else if (kind === "edit") {
      const ta = win.querySelector(".nda-c textarea");
      if (ta) { ta.value = (msg.innerText || "").trim(); ta.dispatchEvent(new Event("input")); ta.focus(); }
    } else {
      b.classList.toggle("on");
    }
  });
}
