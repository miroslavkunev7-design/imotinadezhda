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

export function defaultPlugins() { return DEFAULT_PLUGINS.map((p) => Object.assign({ connected: false, permission: "ask" }, p)); }

export async function loadPlugins(token) {
  try {
    const j = await api(token, { action: "site_chat_plugins" });
    const rows = (j && (j.plugins || j.items || j.data)) || [];
    if (j && j.ok !== false && Array.isArray(rows) && rows.length) {
      return rows.map((p) => Object.assign({}, DEFAULT_PLUGINS.find((d) => d.id === (p.id || p.plugin_id)) || {}, p, { id: p.id || p.plugin_id, name: p.name || p.title, subtitle: p.subtitle || p.description || "" }));
    }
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

export function mountShell(ctx) {
  const { win, token, prefs, savePrefs, closeChat, openDotCall, pickChat, openTedTool, draft } = ctx;
  if (!win || win.classList.contains("nda-gpt-ready")) return;
  win.classList.add("nda-gpt", "nda-gpt-ready");
  if (prefs && prefs.theme === "dark") { win.classList.add("nda-gpt-dark"); document.documentElement.classList.add("nda-gpt-dark"); }
  if (!win.querySelector(".nda-side")) {
    const side = document.createElement("aside");
    side.className = "nda-side";
    side.innerHTML = '<div class="nda-side-h"><b class="nda-word">DeepShark · Тед</b><button type="button" class="nda-ico" data-act="search" aria-label="Търсене">⌕</button><button type="button" class="nda-ico" data-act="collapse" aria-label="Прибери менюто">⇤</button></div>' +
      '<div class="nda-side-scroll"><button type="button" class="nda-nav" data-act="new"><span>Нов чат</span></button>' +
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
      if (a === "new") { const list = win.querySelector(".nda-list"); if (list) list.innerHTML = ""; paintHome(win); }
      if (a === "plugins") showPage(win, "plugins", token);
      if (a === "settings") showPage(win, "settings", token, prefs, savePrefs);
      if (a === "computer" && openTedTool) openTedTool("computer");
      if (a === "learn" && openTedTool) openTedTool("learn");
      if (a === "cards" && draft) draft("/graphic-card ");
      if (innerWidth <= 768) win.classList.remove("nda-drawer");
    });
  }
  const header = win.querySelector(".nda-h");
  if (header && !header.querySelector("[data-gpt-menu]")) {
    const menu = document.createElement("button");
    menu.type = "button"; menu.className = "nda-ico"; menu.setAttribute("data-gpt-menu", "1"); menu.setAttribute("aria-label", "Меню"); menu.textContent = "☰";
    menu.onclick = () => { if (innerWidth <= 768) win.classList.toggle("nda-drawer"); else win.classList.toggle("nda-collapsed"); };
    header.insertBefore(menu, header.firstChild);
    const close = header.querySelector(".nda-x");
    if (close) { close.setAttribute("aria-label", "Към CRM"); close.title = "Към CRM"; }
  }
  paintHome(win);
  setTimeout(() => paintHome(win), 50);
  setTimeout(() => paintHome(win), 400);
  wireComposer(win, { openDotCall, pickChat, token });
  const list = win.querySelector(".nda-list");
  if (list) new MutationObserver(() => paintHome(win)).observe(list, { childList: true });
}

function paintHome(win) {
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
