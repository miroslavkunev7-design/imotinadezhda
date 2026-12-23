/* Тед · ChatGPT Pro 2026 обвивка + плъгини през /api/assistant (ключът на Onyx остава на сървъра). */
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
  return token().then((tk) => fetch("/api/assistant", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + (tk || "") },
    body: JSON.stringify(body)
  })).then((r) => r.json().catch(() => ({ ok: false })));
}

function apiGet(token, action) {
  return token().then((tk) => fetch("/api/assistant?action=" + encodeURIComponent(action), {
    method: "GET",
    headers: { Authorization: "Bearer " + (tk || "") }
  })).then((r) => r.json().catch(() => ({ ok: false })));
}

export function defaultPlugins() { return DEFAULT_PLUGINS.map((p) => Object.assign({ connected: false, permission: "ask" }, p)); }

function pluginRows(j) {
  const rows = (j && (j.plugins || j.items || j.data)) || [];
  if (j && j.ok !== false && Array.isArray(rows) && rows.length) {
    return rows.map((p) => Object.assign({}, DEFAULT_PLUGINS.find((d) => d.id === (p.id || p.plugin_id)) || {}, p, { id: p.id || p.plugin_id, name: p.name || p.title, subtitle: p.subtitle || p.description || "" }));
  }
  return null;
}

export async function loadPlugins(token) {
  try {
    const live = pluginRows(await apiGet(token, "plugins_list")) || pluginRows(await api(token, { action: "plugins_list" })) || pluginRows(await api(token, { action: "site_chat_plugins" }));
    if (live) return live;
  } catch (e) {}
  return defaultPlugins();
}

export function openConnectModal(win, plugin, token, onDone) {
  let box = win.querySelector(".nda-modal");
  if (!box) {
    box = document.createElement("div");
    box.className = "nda-modal";
    box.setAttribute("data-ted-modal", "1");
    win.appendChild(box);
  }
  const fields = Array.isArray(plugin.fields) && plugin.fields.length ? plugin.fields : DEFAULT_PLUGINS.find((p) => p.id === plugin.id)?.fields || [{ id: "username", label: "Потребител", type: "text" }, { id: "password", label: "Парола", type: "password" }];
  let saveMode = "vault", perm = plugin.permission || "ask";
  box.hidden = false;
  box.innerHTML = '<form class="nda-card" autocomplete="off">' +
    '<div style="display:flex;gap:8px;align-items:center"><span aria-hidden="true">🔒</span><span class="nda-plug-ico">' + (plugin.icon || "🔌") + "</span></div>" +
    "<h3>Вписване и свързване с " + escapeHtml(plugin.name || plugin.id) + "</h3>" +
    "<p>Данните се криптират с Fernet AES на Onyx VPS и никога не се показват в чата.</p>" +
    fields.map((f) => {
      const type = f.type === "password" ? "password" : f.type === "email" ? "email" : f.type === "url" ? "url" : "text";
      return "<label>" + escapeHtml(f.label || f.id) + '</label><div style="position:relative"><input name="' + escapeHtml(f.id) + '" type="' + type + '" autocomplete="' + (type === "password" ? "new-password" : "username") + '">' +
        (type === "password" ? '<button type="button" data-eye style="position:absolute;right:8px;top:8px;border:0;background:none;cursor:pointer">Покажи</button>' : "") + "</div>";
    }).join("") +
    '<div class="nda-save"><button type="button" class="on" data-save="vault">Запази паролата в сейфа</button><button type="button" data-save="once">Използвай само веднъж</button></div>' +
    "<label>Права</label><select name=\"permission\">" + PERMS.filter((p) => p[0] !== "blocked").map((p) => '<option value="' + p[0] + '"' + (p[0] === perm ? " selected" : "") + ">" + p[1] + "</option>").join("") + "</select>" +
    '<p class="nda-st" role="status"></p>' +
    '<button type="submit" class="go">Свържи</button>' +
    '<button type="button" class="go" data-close style="background:#efefef;color:#0d0d0d;margin-top:8px">Затвори</button></form>';
  const form = box.querySelector("form"), st = box.querySelector(".nda-st");
  box.onclick = (e) => { if (e.target === box) box.hidden = true; };
  box.querySelector("[data-close]").onclick = () => { box.hidden = true; };
  box.querySelectorAll("[data-save]").forEach((b) => {
    b.onclick = () => { saveMode = b.getAttribute("data-save"); box.querySelectorAll("[data-save]").forEach((x) => x.classList.toggle("on", x === b)); };
  });
  box.querySelectorAll("[data-eye]").forEach((b) => {
    b.onclick = () => { const i = b.previousElementSibling; i.type = i.type === "password" ? "text" : "password"; b.textContent = i.type === "password" ? "Покажи" : "Скрий"; };
  });
  form.onsubmit = async (e) => {
    e.preventDefault();
    const payload = {};
    fields.forEach((f) => { payload[f.id] = form.elements[f.id] ? form.elements[f.id].value : ""; });
    perm = form.elements.permission.value;
    st.textContent = "Свързване…";
    const j = await api(token, { action: "site_chat_plugins_connect", plugin_id: plugin.id, save_mode: saveMode, permission: perm, fields: payload });
    fields.forEach((f) => { if (form.elements[f.id]) form.elements[f.id].value = ""; });
    if (!j || j.ok === false) {
      if (j && j.fallback) {
        plugin.connected = true;
        plugin.saved_username_masked = maskUser(payload.email || payload.username || "");
        st.innerHTML = '<span class="nda-ok">✓ Свързан · ' + escapeHtml(plugin.saved_username_masked || "запазено") + "</span>";
      } else {
        st.textContent = (j && j.error) || "Свързването не успя.";
        return;
      }
    } else {
      plugin.connected = true;
      plugin.saved_username_masked = j.saved_username_masked || j.username_masked || maskUser(payload.email || payload.username || "");
      st.innerHTML = '<span class="nda-ok">✓ Свързан · ' + escapeHtml(plugin.saved_username_masked) + "</span>";
    }
    const disc = document.createElement("button");
    disc.type = "button"; disc.className = "go"; disc.style.marginTop = "8px"; disc.textContent = "Прекъсни връзката";
    disc.onclick = async () => {
      await api(token, { action: "site_chat_plugins_disconnect", plugin_id: plugin.id });
      plugin.connected = false; box.hidden = true; if (onDone) onDone(plugin);
    };
    form.appendChild(disc);
    form.elements.permission.onchange = () => api(token, { action: "site_chat_plugins_permission", plugin_id: plugin.id, permission: form.elements.permission.value });
    if (onDone) onDone(plugin);
  };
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

export function unifyShell(win) {
  if (!win || win._unifying) return;
  win._unifying = true;
  try {
  win.classList.add("nda-gpt", "nda-gpt-ready");
  const main = win.querySelector(".nda-main");
  const list = win.querySelector(".nda-list");
  const foot = win.querySelector(".nda-foot");
  const home = win.querySelector(".nda-home");
  if (main && list && list.parentElement !== main) {
    if (home && home.parentElement === main) home.after(list);
    else main.appendChild(list);
  }
  if (main && foot && foot.parentElement !== main) main.appendChild(foot);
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
  document.documentElement.classList.toggle("nda-gpt-open", !win.hidden);
  document.documentElement.style.overflow = win.hidden ? "" : "hidden";
  document.documentElement.style.overflowX = "hidden";
  if (document.body) {
    document.body.style.overflow = win.hidden ? "" : "hidden";
    document.body.style.overflowX = "hidden";
  }
  } finally { win._unifying = false; }
}

export function mountShell(ctx) {
  const { win, token, prefs, savePrefs, closeChat, openDotCall, pickChat, openTedTool, draft } = ctx;
  if (!win) return;
  win._gptCtx = ctx;
  if (win.classList.contains("nda-gpt-ready") && win.querySelector(".nda-side")) { unifyShell(win); return; }
  win.classList.add("nda-gpt", "nda-gpt-ready");
  if (prefs && prefs.theme === "dark") { win.classList.add("nda-gpt-dark"); document.documentElement.classList.add("nda-gpt-dark"); }
  if (!win.querySelector(".nda-side")) {
    const side = document.createElement("aside");
    side.className = "nda-side";
    side.innerHTML = '<div class="nda-side-h"><b class="nda-word">DeepShark · Тед</b><button type="button" class="nda-ico" data-act="search" aria-label="Търсене">⌕</button><button type="button" class="nda-ico" data-act="collapse" aria-label="Прибери менюто">⇤</button></div>' +
      '<div class="nda-side-scroll"><button type="button" class="nda-nav" data-act="new"><span>Нов чат</span></button>' +
      '<button type="button" class="nda-nav" data-act="dot"><span>Dot</span></button>' +
      '<button type="button" class="nda-nav" data-act="agents"><span>Агенти</span></button>' +
      '<button type="button" class="nda-nav" data-act="plugins"><span>Плъгини</span></button>' +
      '<button type="button" class="nda-nav" data-act="computer"><span>Компютър</span></button>' +
      '<button type="button" class="nda-nav" data-act="cards"><span>Карти / Планове</span></button>' +
      '<button type="button" class="nda-nav" data-act="learn"><span>Научено</span></button>' +
      '<div class="nda-kicker">Закачени</div><div class="nda-kicker">Проекти</div><div class="nda-kicker">Скорошни</div></div>' +
      '<div class="nda-side-f"><button type="button" class="nda-user"><i>MK</i><span>Miroslav Kunev<br><small>Onyx 7.3</small></span></button><button type="button" class="nda-ico" data-act="settings" aria-label="Настройки">⚙</button></div>';
    win.insertBefore(side, win.firstChild);
    const shade = document.createElement("button");
    shade.type = "button"; shade.className = "nda-shade"; shade.setAttribute("aria-label", "Скрий менюто");
    shade.onclick = () => win.classList.remove("nda-drawer");
    win.appendChild(shade);
    side.addEventListener("click", (e) => {
      const b = e.target.closest("[data-act]"); if (!b) return;
      const a = b.getAttribute("data-act");
      if (a === "collapse") { if (innerWidth <= 768) win.classList.toggle("nda-drawer"); else win.classList.toggle("nda-collapsed"); }
      if (a === "new") { const list = win.querySelector(".nda-list"); if (list) list.innerHTML = ""; paintHome(win); hidePage(win); }
      if (a === "plugins") showPage(win, "plugins", token);
      if (a === "settings") showPage(win, "settings", token, prefs, savePrefs);
      if (a === "dot" || a === "agents") showDotHub(win, token, ctx);
      if (a === "computer" && openTedTool) openTedTool("computer");
      if (a === "learn" && openTedTool) openTedTool("learn");
      if (a === "cards" && draft) draft("/graphic-card ");
      if (innerWidth <= 768 && a !== "collapse") win.classList.remove("nda-drawer");
    });
  }
  const header = win.querySelector(".nda-h");
  if (header && !header.querySelector("[data-gpt-menu]")) {
    const menu = document.createElement("button");
    menu.type = "button"; menu.className = "nda-ico"; menu.setAttribute("data-gpt-menu", "1"); menu.setAttribute("aria-label", "Меню"); menu.textContent = "☰";
    menu.onclick = (e) => { e.preventDefault(); e.stopPropagation(); if (innerWidth <= 768) win.classList.toggle("nda-drawer"); else win.classList.toggle("nda-collapsed"); };
    header.insertBefore(menu, header.firstChild);
    const close = header.querySelector(".nda-x");
    if (close) { close.setAttribute("aria-label", "Към CRM"); close.title = "Към CRM"; }
  }
  paintHome(win);
  setTimeout(() => { paintHome(win); unifyShell(win); }, 50);
  setTimeout(() => { paintHome(win); unifyShell(win); }, 400);
  wireComposer(win, { openDotCall, pickChat, token });
  wireMentions(win, token);
  const list = win.querySelector(".nda-list");
  if (list) new MutationObserver(() => paintHome(win)).observe(list, { childList: true });
  new MutationObserver(() => unifyShell(win)).observe(win, { childList: true, attributes: true, attributeFilter: ["hidden"] });
  unifyShell(win);
}

function paintHome(win) {
  unifyShell(win);
  const list = win.querySelector(".nda-list");
  let home = win.querySelector(".nda-home");
  const empty = list && !list.querySelector(".nda-m, .nda-emb");
  if (!home) {
    home = document.createElement("div");
    home.className = "nda-home";
    home.innerHTML = '<h1 class="nda-greet">Откъде да започнем?</h1><div class="nda-tips"></div>';
    const tips = home.querySelector(".nda-tips");
    [["Интерактивна план-карта", "/graphic-card Направи план за оглед"], ["Облачен компютър", "Отвори облачния компютър"], ["Правна проверка на имот", "Направи правна проверка на имот"]].forEach(([label, q]) => {
      const b = document.createElement("button");
      b.type = "button"; b.className = "nda-tip"; b.innerHTML = "<span>" + label + '</span><span class="x" aria-label="Скрий">×</span>';
      b.onclick = (e) => { if (e.target.classList.contains("x")) { b.remove(); return; } const ta = win.querySelector(".nda-c textarea"); if (ta) { ta.value = q; ta.dispatchEvent(new Event("input")); ta.focus(); } };
      tips.appendChild(b);
    });
    const main = win.querySelector(".nda-main") || win;
    const foot = win.querySelector(".nda-foot");
    if (foot) main.insertBefore(home, list || foot); else main.appendChild(home);
  }
  const onlyIntro = list && ![...list.querySelectorAll(".nda-m.u")].length && [...list.querySelectorAll(".nda-m.a")].every((m) => /С какво да помогна|Здравейте! Аз съм/.test(m.textContent || ""));
  const showHome = empty || onlyIntro;
  home.hidden = !showHome;
  if (list) list.hidden = !!showHome;
}

function wireComposer(win, ctx) {
  const foot = win.querySelector(".nda-foot");
  if (!foot) return;
  const sync = () => {
    const c = foot.querySelector(".nda-c"); if (!c) return;
    const ta = c.querySelector("textarea"), snd = c.querySelector(".snd"), orb = c.querySelector(".dotcall");
    if (ta) ta.placeholder = "Попитай Onyx 7.3...";
    const has = !!(ta && ta.value.trim());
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
  if (page) page.hidden = true;
}

function showPage(win, kind, token, prefs, savePrefs) {
  let page = win.querySelector(".nda-page");
  if (!page) { page = document.createElement("div"); page.className = "nda-page"; win.appendChild(page); }
  page.hidden = false;
  if (kind === "plugins") {
    page.innerHTML = '<div class="nda-setnav"><button type="button" class="nda-nav" data-back>← Назад към чата</button></div><div data-plug style="flex:1;overflow:auto"></div>';
    page.querySelector("[data-back]").onclick = () => { page.hidden = true; };
    renderPluginsPage(page.querySelector("[data-plug]"), token, win);
    return;
  }
  const sections = [["profile", "Профил"], ["general", "Общи"], ["look", "Външен вид"], ["voice", "Глас"], ["personal", "Персонализация"], ["plugins", "Плъгини"], ["vault", "Пароли (Сейф)"], ["computer", "Облачен компютър"]];
  page.innerHTML = '<nav class="nda-setnav"><button type="button" class="nda-nav" data-back>← Назад към чата</button><input class="nda-plug-search" placeholder="Търси">' +
    sections.map((s) => '<button type="button" class="nda-nav" data-sec="' + s[0] + '"><span>' + s[1] + "</span></button>").join("") +
    '</nav><div class="nda-setbody" data-body></div>';
  page.querySelector("[data-back]").onclick = () => { page.hidden = true; };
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
    body.innerHTML = "<h2>" + (sections.find((s) => s[0] === id) || ["", "Настройки"])[1] + "</h2><p>Настройките на Тед остават свързани със същия чат, глас и модели.</p>";
  }
  page.querySelectorAll("[data-sec]").forEach((b) => { b.onclick = () => show(b.getAttribute("data-sec")); });
  show("general");
}

export function attachPlusMenu(win, token, pickChat) {
  const foot = win.querySelector(".nda-foot");
  if (!foot) return;
  foot.addEventListener("click", async (e) => {
    const att = e.target.closest(".att");
    if (!att) return;
    e.preventDefault(); e.stopPropagation();
    let menu = win.querySelector(".nda-plus");
    if (menu) { menu.remove(); return; }
    menu = document.createElement("div");
    menu.className = "nda-plus";
    const plugins = await loadPlugins(token);
    menu.innerHTML = '<input type="search" placeholder="Търси плъгини...">' +
      '<button type="button" class="on" data-tool="files"><span>Качи снимки и файлове<small>Снимка, PDF, аудио</small></span><kbd>Ctrl+U</kbd></button>' +
      '<button type="button" data-tool="image"><span>Създай изображение<small>Картина по описание</small></span></button>' +
      '<button type="button" data-tool="web"><span>Търсене в интернет<small>Публични страници</small></span></button>' +
      '<button type="button" data-tool="computer"><span>Облачен компютър<small>Браузър на Onyx</small></span></button>' +
      '<button type="button" data-tool="card"><span>Интерактивна план-карта<small>Етапи и прогрес</small></span></button>' +
      '<button type="button" data-tool="research"><span>Дълбоко проучване<small>Повече проверка</small></span></button>' +
      '<div class="nda-kicker">Плъгини</div>' +
      plugins.map((p) => '<button type="button" data-plug="' + p.id + '"><span>' + escapeHtml(p.name) + "<small>" + escapeHtml(p.connected ? "Свързан · " + (p.saved_username_masked || "") : p.subtitle) + "</small></span></button>").join("");
    const c = foot.querySelector(".nda-c");
    (c || foot).appendChild(menu);
    menu.onclick = (ev) => {
      const tool = ev.target.closest("[data-tool]"), plug = ev.target.closest("[data-plug]");
      if (tool) {
        const k = tool.getAttribute("data-tool");
        menu.remove();
        if (k === "files" && pickChat) pickChat();
        const ta = win.querySelector(".nda-c textarea");
        if (k === "card" && ta) { ta.value = "/graphic-card "; ta.focus(); }
        if (k === "web" && ta) { ta.value = "Търси в интернет: "; ta.focus(); }
        if (k === "research" && ta) { ta.value = "Направи дълбоко проучване: "; ta.focus(); }
        if (k === "image" && ta) { ta.value = "Създай изображение: "; ta.focus(); }
      }
      if (plug) {
        const p = plugins.find((x) => x.id === plug.getAttribute("data-plug"));
        menu.remove();
        if (p) openConnectModal(win, p, token);
      }
    };
  }, true);
}

const SEED_AGENTS = [
  { id: "dot", name: "Dot", description: "Личният агент на екипа", last_message: "Готов съм да поема задача.", avatar_color: "yellow", updated_at: Date.now() - 60000, hidden: false, notifications: true, linked_ids: ["ted", "onyx"] },
  { id: "ted", name: "Тед", description: "CRM асистент на Имоти Надежда", last_message: "Мога да търся клиенти, имоти и огледи.", avatar_color: "orange", updated_at: Date.now() - 180000, hidden: false, notifications: true, linked_ids: ["dot", "onyx"] },
  { id: "onyx", name: "Onyx 7.3", description: "Нашият модел на нашия сървър", last_message: "Basic · Pro · Ultra · UltraCode", avatar_color: "purple", updated_at: Date.now() - 420000, hidden: false, notifications: true, linked_ids: ["dot", "ted"] },
  { id: "n8n-groq", name: "n8n Groq", description: "Агент в n8n", last_message: "Чакам задача от друг агент.", avatar_color: "green", updated_at: Date.now() - 86400000, hidden: true, notifications: false, linked_ids: ["ted"] },
  { id: "n8n-claude", name: "n8n Claude", description: "Агент в n8n", last_message: "Скрит чат.", avatar_color: "pink", updated_at: Date.now() - 172800000, hidden: true, notifications: false, linked_ids: ["dot"] }
];
const BLOB_COLORS = { yellow: "#F5C542", orange: "#F08A24", pink: "#F472B6", purple: "#A78BFA", green: "#34D399" };

function blobSvg(color, size) {
  const fill = BLOB_COLORS[color] || BLOB_COLORS.yellow;
  const s = size || 44;
  return '<svg class="nda-blob" viewBox="0 0 64 64" width="' + s + '" height="' + s + '" aria-hidden="true"><path d="M12 34c0-14 9-24 22-24 12 0 20 8 20 20 0 13-8 22-21 22S12 46 12 34Z" fill="' + fill + '"/><ellipse cx="24" cy="30" rx="3.1" ry="4.2" fill="#1a1a1a"/><ellipse cx="40" cy="30" rx="3.1" ry="4.2" fill="#1a1a1a"/></svg>';
}

function stamp(at) {
  const d = new Date(at || Date.now()), now = new Date();
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString("bg-BG", { hour: "2-digit", minute: "2-digit" });
  return d.toLocaleDateString("bg-BG", { day: "numeric", month: "short" });
}

function normalizeAgent(a) {
  const color = a.avatar_color || a.color || "yellow";
  return {
    id: String(a.id || a.agent_id || ""),
    name: a.name || a.title || "Агент",
    description: a.description || a.subtitle || "",
    last_message: a.last_message || a.preview || a.last || "",
    avatar_color: BLOB_COLORS[color] ? color : "yellow",
    updated_at: a.updated_at || a.at || Date.now(),
    hidden: !!a.hidden,
    notifications: a.notifications !== false,
    system_prompt: a.system_prompt || a.prompt || "",
    linked_ids: Array.isArray(a.linked_ids) ? a.linked_ids : [],
    link_all: a.link_all !== false
  };
}

export async function loadAgents(token) {
  try {
    const j = await apiGet(token, "agents_list").catch(() => null) || await api(token, { action: "agents_list" });
    const rows = (j && (j.agents || j.items || j.data)) || [];
    if (j && j.ok !== false && Array.isArray(rows) && rows.length) return rows.map(normalizeAgent).filter((a) => a.id);
  } catch (e) {}
  return SEED_AGENTS.map(normalizeAgent);
}

function pageRoot(win) {
  let page = win.querySelector(".nda-page");
  if (!page) { page = document.createElement("div"); page.className = "nda-page"; win.appendChild(page); }
  page.hidden = false;
  page.classList.add("nda-dot-page");
  return page;
}

function showDotHub(win, token, ctx) {
  const page = pageRoot(win);
  page.innerHTML = '<div class="nda-dot-hub"><header class="nda-dot-top"><span class="nda-dot-me">MK</span><h1>Dot Агенти</h1><button type="button" class="nda-dot-plus" data-new aria-label="Създай нов агент">+</button></header>' +
    '<div class="nda-dot-list" data-list></div>' +
    '<button type="button" class="nda-dot-hidden" data-hidden>Скрити чатове &gt; <b>0</b></button>' +
    '<div class="nda-dot-hidden-list" data-hidden-list hidden></div>' +
    '<label class="nda-dot-search"><input type="search" placeholder="Търси агенти..." aria-label="Търси агенти"></label></div>';
  const list = page.querySelector("[data-list]"), hiddenBtn = page.querySelector("[data-hidden]"), hiddenList = page.querySelector("[data-hidden-list]"), q = page.querySelector("input");
  let agents = SEED_AGENTS.map(normalizeAgent), showHidden = false;
  function paint() {
    const term = (q.value || "").toLowerCase();
    const vis = agents.filter((a) => !a.hidden && (!term || (a.name + " " + a.last_message).toLowerCase().includes(term)));
    const hid = agents.filter((a) => a.hidden && (!term || (a.name + " " + a.last_message).toLowerCase().includes(term)));
    hiddenBtn.querySelector("b").textContent = String(hid.length);
    const row = (a) => '<button type="button" class="nda-dot-row" data-id="' + escapeHtml(a.id) + '">' + blobSvg(a.avatar_color, 48) +
      '<span class="nda-dot-meta"><b>' + escapeHtml(a.name) + "</b><small>" + escapeHtml(a.last_message || a.description || "") + "</small></span>" +
      '<time>' + escapeHtml(stamp(a.updated_at)) + "</time>" +
      '<span class="nda-dot-info" data-info="' + escapeHtml(a.id) + '" title="Профил">i</span></button>';
    list.innerHTML = vis.map(row).join("") || "<p class=\"nda-dot-empty\">Няма агенти.</p>";
    hiddenList.innerHTML = hid.map(row).join("");
    hiddenList.hidden = !showHidden;
  }
  q.oninput = paint;
  hiddenBtn.onclick = () => { showHidden = !showHidden; hiddenBtn.classList.toggle("on", showHidden); paint(); };
  page.querySelector("[data-new]").onclick = () => openCreateAgent(win, token, () => loadAgents(token).then((rows) => { agents = rows; paint(); }));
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
  loadAgents(token).then((rows) => { agents = rows; paint(); });
  paint();
}

function openCreateAgent(win, token, onDone) {
  let box = win.querySelector(".nda-modal");
  if (!box) { box = document.createElement("div"); box.className = "nda-modal"; box.setAttribute("data-ted-modal", "1"); win.appendChild(box); }
  box.hidden = false;
  box.innerHTML = '<form class="nda-card"><h3>Създай нов агент</h3><label>Име</label><input name="name" maxlength="80" required>' +
    '<label>Описание</label><input name="description" maxlength="400"><label>Цвят</label><select name="avatar_color"><option>yellow</option><option>orange</option><option>pink</option><option>purple</option><option>green</option></select>' +
    '<label>Системен промпт</label><textarea name="system_prompt" rows="3"></textarea><p class="nda-st"></p>' +
    '<button type="submit" class="go">Създай</button><button type="button" class="go" data-close style="background:#efefef;color:#0d0d0d;margin-top:8px">Затвори</button></form>';
  box.querySelector("[data-close]").onclick = () => { box.hidden = true; };
  box.onclick = (e) => { if (e.target === box) box.hidden = true; };
  box.querySelector("form").onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target, st = f.querySelector(".nda-st");
    st.textContent = "Създаване…";
    const body = { action: "agents_create", name: f.name.value, description: f.description.value, avatar_color: f.avatar_color.value, system_prompt: f.system_prompt.value };
    const j = await api(token, body);
    if (!j || (j.ok === false && !j.fallback)) { st.textContent = (j && j.error) || "Неуспешно създаване."; return; }
    box.hidden = true; if (onDone) onDone(j.agent || body);
  };
}

function showAgentProfile(win, token, agent, agents, ctx) {
  if (!agent) return;
  const page = pageRoot(win);
  const others = (agents || []).filter((a) => a.id !== agent.id);
  page.innerHTML = '<div class="nda-bot"><header class="nda-bot-top"><button type="button" class="nda-ico" data-back aria-label="Назад">‹</button><button type="button" class="nda-ico" data-share aria-label="Сподели">↗</button><button type="button" class="nda-ico" data-more aria-label="Още">…</button></header>' +
    '<div class="nda-bot-hero">' + blobSvg(agent.avatar_color, 88) + "<h2>" + escapeHtml(agent.name) + '</h2><button type="button" class="nda-editpill" data-edit>Редактирай</button></div>' +
    '<section class="nda-bot-card"><button type="button" data-row="coding"><span>Coding</span><small>0 working &gt;</small></button><button type="button" data-row="library"><span>Library</span><small>&gt;</small></button><button type="button" data-row="computer"><span>Computer</span><small>Active &gt;</small></button></section>' +
    '<section class="nda-bot-card"><h3>Свързани агенти</h3><label class="nda-bot-toggle"><span>Всички агенти са свързани</span><input type="checkbox" data-linkall ' + (agent.link_all ? "checked" : "") + "></label>" +
    '<div class="nda-bot-chips">' + others.map((a) => '<button type="button" class="nda-chip" data-peer="' + escapeHtml(a.id) + '">' + blobSvg(a.avatar_color, 22) + escapeHtml(a.name) + "</button>").join("") + "</div>" +
    '<button type="button" class="nda-sendpeer" data-sendpeer>Изпрати задача към друг агент</button></section>' +
    '<section class="nda-bot-card"><h3>Настройки на бота</h3><button type="button" data-row="channels"><span>Канали / Slack</span><small>&gt;</small></button><button type="button" data-row="routines"><span>Рутини</span><small>0 on &gt;</small></button><button type="button" data-row="skills"><span>Умения (Skills)</span><small>&gt;</small></button>' +
    '<label class="nda-bot-toggle"><span>Известия</span><input type="checkbox" data-notify ' + (agent.notifications ? "checked" : "") + "></label></section></div>";
  page.querySelector("[data-back]").onclick = () => showDotHub(win, token, ctx);
  page.querySelector("[data-share]").onclick = () => { try { navigator.clipboard.writeText(agent.name); } catch (e) {} };
  page.querySelector("[data-edit]").onclick = () => openEditAgent(win, token, agent, () => showAgentProfile(win, token, agent, agents, ctx));
  page.querySelector("[data-row=computer]").onclick = () => { hidePage(win); if (ctx && ctx.openTedTool) ctx.openTedTool("computer"); };
  page.querySelector("[data-notify]").onchange = async (e) => {
    agent.notifications = !!e.target.checked;
    await api(token, { action: "agents_update", id: agent.id, notifications: agent.notifications });
  };
  page.querySelector("[data-linkall]").onchange = async (e) => {
    agent.link_all = !!e.target.checked;
    agent.linked_ids = agent.link_all ? others.map((a) => a.id) : [];
    await api(token, { action: "agents_update", id: agent.id, link_all: agent.link_all, linked_ids: agent.linked_ids });
  };
  page.querySelector("[data-sendpeer]").onclick = () => openAgentMessage(win, token, agent, others);
  page.querySelectorAll("[data-peer]").forEach((b) => { b.onclick = () => openAgentMessage(win, token, agent, others, b.getAttribute("data-peer")); });
}

function openEditAgent(win, token, agent, onDone) {
  let box = win.querySelector(".nda-modal");
  if (!box) { box = document.createElement("div"); box.className = "nda-modal"; box.setAttribute("data-ted-modal", "1"); win.appendChild(box); }
  box.hidden = false;
  box.innerHTML = '<form class="nda-card"><h3>Редактирай агент</h3><label>Име</label><input name="name" maxlength="80" value="' + escapeHtml(agent.name) + '">' +
    '<label>Описание</label><input name="description" maxlength="400" value="' + escapeHtml(agent.description || "") + '">' +
    '<label>Цвят</label><select name="avatar_color">' + Object.keys(BLOB_COLORS).map((c) => '<option' + (c === agent.avatar_color ? " selected" : "") + ">" + c + "</option>").join("") + "</select>" +
    '<label>Системен промпт</label><textarea name="system_prompt" rows="4">' + escapeHtml(agent.system_prompt || "") + "</textarea><p class=\"nda-st\"></p>" +
    '<button type="submit" class="go">Запази</button><button type="button" class="go" data-close style="background:#efefef;color:#0d0d0d;margin-top:8px">Затвори</button></form>';
  box.querySelector("[data-close]").onclick = () => { box.hidden = true; };
  box.querySelector("form").onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target;
    agent.name = f.name.value; agent.description = f.description.value; agent.avatar_color = f.avatar_color.value; agent.system_prompt = f.system_prompt.value;
    await api(token, { action: "agents_update", id: agent.id, name: agent.name, description: agent.description, avatar_color: agent.avatar_color, system_prompt: agent.system_prompt });
    box.hidden = true; if (onDone) onDone();
  };
}

function openAgentMessage(win, token, from, others, preset) {
  let box = win.querySelector(".nda-modal");
  if (!box) { box = document.createElement("div"); box.className = "nda-modal"; box.setAttribute("data-ted-modal", "1"); win.appendChild(box); }
  box.hidden = false;
  box.innerHTML = '<form class="nda-card nda-agent-msg"><h3>Изпрати задача към друг агент</h3><label>Към агент</label><select name="to">' +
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
    const j = await api(token, { action: "agents_message", from_id: from.id, to_id: to.id, text });
    const reply = (j && (j.reply || j.text || (j.message && j.message.text))) || (j && j.fallback ? to.name + " получи задачата локално (Onyx офлайн)." : "");
    if (!reply && j && j.ok === false) { st.textContent = j.error || "Съобщението не мина."; return; }
    paintAgentExchange(win, from, to, text, reply || "Готово.");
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
  let pop = null, agents = SEED_AGENTS.map(normalizeAgent);
  loadAgents(token).then((rows) => { agents = rows; });
  const close = () => { if (pop) { pop.remove(); pop = null; } };
  foot.addEventListener("input", (e) => {
    const ta = e.target.closest("textarea"); if (!ta) return;
    const m = /(?:^|\s)@([^\s@]*)$/.exec(ta.value);
    if (!m) { close(); return; }
    const term = m[1].toLowerCase();
    const hits = agents.filter((a) => !term || a.name.toLowerCase().includes(term) || a.id.toLowerCase().includes(term)).slice(0, 6);
    if (!hits.length) { close(); return; }
    if (!pop) { pop = document.createElement("div"); pop.className = "nda-mention"; (ta.closest(".nda-c") || foot).appendChild(pop); }
    pop.innerHTML = hits.map((a) => '<button type="button" data-id="' + escapeHtml(a.id) + '">' + blobSvg(a.avatar_color, 22) + escapeHtml(a.name) + "</button>").join("");
    pop.onclick = (ev) => {
      const b = ev.target.closest("[data-id]"); if (!b) return;
      const agent = agents.find((x) => x.id === b.getAttribute("data-id"));
      ta.value = ta.value.replace(/@([^\s@]*)$/, "@" + (agent ? agent.name : "") + " ");
      ta.focus(); close();
    };
  });
  foot.addEventListener("click", async (e) => {
    const snd = e.target.closest(".snd"); if (!snd) return;
    const ta = foot.querySelector("textarea"); if (!ta) return;
    const m = /^@([^\s]+)\s+([\s\S]+)$/.exec(ta.value.trim());
    if (!m) return;
    const to = agents.find((a) => a.name.toLowerCase() === m[1].toLowerCase() || a.id.toLowerCase() === m[1].toLowerCase());
    if (!to) return;
    e.preventDefault(); e.stopPropagation();
    const from = win._activeAgent || agents.find((a) => a.id === "ted") || { id: "ted", name: "Тед" };
    const j = await api(token, { action: "agents_message", from_id: from.id, to_id: to.id, text: m[2] });
    const reply = (j && (j.reply || j.text)) || (j && j.fallback ? to.name + " получи задачата локално (Onyx офлайн)." : ((j && j.error) || "Няма отговор."));
    paintAgentExchange(win, from, to, m[2], reply);
    ta.value = ""; ta.dispatchEvent(new Event("input"));
  }, true);
  foot.addEventListener("keydown", (e) => {
    if (e.key === "Escape") close();
  });
}
