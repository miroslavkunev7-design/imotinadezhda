// Тестови конектори (§24.2) за мок моста: същите отговори като api/_connectors.js, но с измислени и ясно маркирани
// данни („Тестов бот“, „Тестова страница“, адреси в example.test). Нищо не излиза в мрежата. Пази състояние в паметта.
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clone = (o) => JSON.parse(JSON.stringify(o));
const ACTIONS = ["list", "check", "email.providers", "email.get", "email.set", "email.test", "email.delete", "meta.connect", "meta.select", "meta.posts", "meta.publish", "meta.disconnect",
  "tg.connect", "tg.find_chat", "tg.send", "tg.disconnect", "hooks.add", "hooks.remove", "hooks.test", "hooks.run", "mcp.add", "mcp.remove", "mcp.refresh", "mcp.call", "oai.connect", "oai.disconnect", "ant.connect", "ant.disconnect", "sites.list", "sites.forget",
  "marketplace", "skills", "connector_connect", "connector_health", "connector_uninstall", "mcp_register", "skill_install",
  "rules", "rules_save", "rules_delete", "vault", "vault_list", "vault_put", "vault_get", "vault_delete", "audit", "draft_message", "draft_send", "classify", "guard", "approval_decide",
  "core_connectors", "core_connectors_register", "connector_exec", "oauth_revoke", "oauth_start"];
const PROVIDERS = [
  { id: "gmail", name: "Gmail", hint: "Нужна е „Парола за приложение“ (Google акаунт → Сигурност → Потвърждаване в 2 стъпки → Пароли за приложения). Обикновената парола не работи." },
  { id: "abv", name: "ABV.bg", hint: "Паролата на пощата. Ако имате двустепенна защита – парола за приложения от настройките на ABV." },
  { id: "mailbg", name: "Mail.bg", hint: "Паролата на пощата в Mail.bg." },
  { id: "outlook", name: "Outlook / Hotmail", hint: "Парола за приложение от Microsoft акаунта." },
  { id: "yahoo", name: "Yahoo", hint: "Парола за приложение от Yahoo." },
  { id: "icloud", name: "iCloud", hint: "App-specific password от appleid.apple.com." },
  { id: "domain", name: "Поща на домейна (@imotinadezhda.bg)", hint: "API ключ от resend.com (тест)." },
  { id: "custom", name: "Друг (ръчно)", hint: "Данните за SMTP от вашия доставчик." },
];
const maskEmail = (e) => { const m = /^([^@]*)@(.+)$/.exec(String(e || "")); return m ? m[1].slice(0, 2) + "•••@" + m[2] : ""; };
const maskUrl = (u) => { try { const x = new URL(u); const p = x.pathname.length > 18 ? x.pathname.slice(0, 9) + "…" + x.pathname.slice(-4) : x.pathname; return x.hostname + (p === "/" ? "" : p); } catch { return ""; } };
const TOOLS = [
  { name: "search_listings", title: "Търси обяви (тест)", description: "Тестов инструмент: търси измислени обяви по град.", schema: { type: "object", properties: { city: { type: "string" } } }, readOnly: true, destructive: false },
  { name: "create_lead", title: "Ново запитване (тест)", description: "Тестов инструмент: създава измислено запитване.", schema: { type: "object", properties: { name: { type: "string" }, phone: { type: "string" } } }, readOnly: false, destructive: false },
];

// OpenAI · ChatGPT Pro кредити (тест): ключ „sk-proj-…“; в ключа „BAD“ → невалиден, „EMPTY“ → кредитите свършиха,
// „NOCREDIT“ → няма заявени кредити, „COUNTRY“ → неподдържана държава. Моделите са тези от api/_openai.js (бележките – тест).
const OAI_MODELS = [
  { id: "gpt-6.2-sol", name: "GPT-6.2 Sol", note: "тест · като „Latest“ в ChatGPT" },
  { id: "gpt-6.2-astra", name: "GPT-6.2 Astra", note: "тест · най-силният" },
  { id: "gpt-6.1-terra", name: "GPT-6.1 Terra", note: "тест · бърз и евтин" },
  { id: "gpt-6-luna", name: "GPT-6 Luna", note: "тест · най-евтин" },
];
const OAI_NOTE = { empty: "Кредитите за месеца свършиха (OpenAI: credit_balance_exhausted) – тест.", none: "В организацията на ключа няма кредити (OpenAI: insufficient_quota) – заявете ги от ChatGPT → Settings → Billing (тест)." };
// Real Claude (тест): ключ „sk-ant-api…“; „sk-ant-oat…“ (абонамент) и „sk-ant-admin…“ се отказват, „BAD“ → невалиден,
// „EMPTY“ → няма кредити. Моделите са измислени (живият списък идва от api.anthropic.com на сървъра).
const ANT_MODELS = [
  { id: "claude-test-opus", name: "Тест Claude Opus", note: "тест · най-силният" },
  { id: "claude-test-sonnet", name: "Тест Claude Sonnet", note: "тест · баланс" },
  { id: "claude-test-haiku", name: "Тест Claude Haiku", note: "тест · бърз" },
];
const maskAnt = (k) => "sk-ant-••••" + String(k || "").slice(-4);
const maskKey = (k) => { const m = /^sk-(proj|svcacct)-/.exec(String(k || "")); return (m ? m[0] : "sk-") + "••••" + String(k || "").slice(-4); };

export function createMockConnectors({ onCall } = {}) {
  // ?conn=all – всичко свързано (за екранни снимки и тестове); по подразбиране: нищо не е свързано
  let all = false;
  try { all = typeof location !== "undefined" && new URLSearchParams(location.search).get("conn") === "all"; } catch { all = false; }
  const st = {
    email: all ? { provider: "gmail", email: "test.broker@example.test", at: "2026-12-01T09:00:00.000Z" } : null,
    meta: all ? { page: { id: "1000", name: "Тестова страница · Имоти", link: "https://example.test/fb/1000", instagram: { username: "test_imoti" } } } : null,
    metaPending: null,
    tg: all ? { bot: { id: 1, username: "test_imoti_bot", name: "Тестов бот" }, chat: { title: "Тестов Брокер", type: "private" } } : null,
    hooks: all ? [{ id: "h1", name: "Нов клиент → n8n (тест)", url: "https://n8n.example.test/webhook/0f9a1c2b3d4e5f60718293a4b5c6d7e8", at: Date.now(), last: null }] : [],
    mcp: all ? [{ id: "m1", name: "Тестов MCP", url: "https://mcp.example.test/mcp", auth: "Bearer ••••1234", server: { name: "test-mcp", version: "1.0.0", protocol: "2025-06-18" }, tools: clone(TOOLS), at: Date.now(), checked: Date.now() }] : [],
    sites: all ? [{ domain: "imot.bg", cookies: 6, current: true }, { domain: "olx.bg", cookies: 3, current: false }] : [],
    oai: all ? { key: "sk-proj-TESTtestTESTtest0000test1234", credits: "ok", at: Date.now() } : null,
    ant: all ? { key: "sk-ant-api03-TESTtestTESTtest0000test5678", credits: "ok", at: Date.now() } : null,
    market: [],
  };
  const pubAnt = (o) => ({ key: maskAnt(o.key), models: ANT_MODELS.map((m) => m.name), credits: o.credits, note: o.credits === "empty" ? "В организацията на ключа няма кредити (Anthropic: credit balance too low) – тест." : "", at: o.at, checked: o.at });
  const pubOai = (o) => ({ key: maskKey(o.key), models: OAI_MODELS.map((m) => m.name), image: ["gpt-image-2.6-flare"], credits: o.credits, note: OAI_NOTE[o.credits] || "", at: o.at, checked: o.at });
  const pubHook = (h) => ({ id: h.id, name: h.name, target: maskUrl(h.url), at: h.at, last: h.last });
  const pubMcp = (m) => ({ id: m.id, name: m.name, target: maskUrl(m.url), auth: m.auth, server: m.server, tools: m.tools, at: m.at, checked: m.checked });
  const no = (error, code = "rejected") => ({ ok: false, error, code });
  const list = () => ({
    ok: true,
    email: st.email ? { status: "connected", account: maskEmail(st.email.email), provider: st.email.provider, at: st.email.at, agency: true } : { status: "off", agency: true },
    meta: st.meta ? { status: "connected", page: clone(st.meta.page), account: st.meta.page.name, fb_app: false } : st.metaPending ? { status: "choose", choose: clone(st.metaPending), fb_app: false } : { status: "off", fb_app: false },
    telegram: st.tg ? { status: "connected", bot: clone(st.tg.bot), account: "@" + st.tg.bot.username, chat: st.tg.chat ? clone(st.tg.chat) : null } : { status: "off" },
    hooks: { status: st.hooks.length ? "connected" : "off", items: st.hooks.map(pubHook) },
    mcp: { status: st.mcp.length ? "connected" : "off", items: st.mcp.map(pubMcp) },
    openai: st.oai ? { status: "connected", account: maskKey(st.oai.key), ...pubOai(st.oai) } : { status: "off" },
    anthropic: st.ant ? { status: "connected", account: maskAnt(st.ant.key), ...pubAnt(st.ant) } : { status: "off" },
  });

  async function call(args) {
    const a = args && typeof args === "object" ? args : {};
    if (onCall) onCall(a.action);
    if (!ACTIONS.includes(a.action)) return no("Невалидно действие за конекторите.", "invalid");
    await sleep(80);
    const https = (u) => { try { return new URL(String(u)).protocol === "https:"; } catch { return false; } };
    switch (a.action) {
      case "list": return list();
      case "check":
        if (a.id === "meta") return st.meta ? { ok: true, page: { ...clone(st.meta.page), fans: 1234, followers: 1300 } } : no("Няма свързана Facebook страница (тест).");
        if (a.id === "telegram") return st.tg ? { ok: true, bot: clone(st.tg.bot), chat: st.tg.chat } : no("Няма свързан Telegram бот (тест).");
        if (a.id === "mcp") { const m = st.mcp.find((x) => x.id === a.item); if (!m) return no("Няма такъв MCP сървър."); m.checked = Date.now(); return { ok: true, server: pubMcp(m) }; }
        if (a.id === "openai") return st.oai ? { ok: true, openai: pubOai(st.oai) } : no("Няма свързан OpenAI ключ (тест).");
        if (a.id === "anthropic") return st.ant ? { ok: true, anthropic: pubAnt(st.ant) } : no("Няма свързан ключ на Claude (тест).");
        return no("Непознат конектор.", "invalid");
      case "email.providers": return { ok: true, providers: clone(PROVIDERS) };
      case "email.get": return { ok: true, settings: st.email ? { provider: st.email.provider, email: st.email.email, at: st.email.at } : null, agency: { provider: "domain", email: "office@example.test" }, admin: false, account_email: "test.broker@example.test" };
      case "email.set": case "email.test": {
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(a.email || ""))) return { ok: false, error: "Невалиден имейл адрес", code: "http", status: 400 };
        if (!a.password && !(st.email && st.email.email === a.email)) return { ok: false, error: "Въведете паролата (за приложения) на пощата", code: "http", status: 400 };
        if (a.password === "грешна") return no("Пощата отказа входа – проверете адреса и паролата (тест).");
        const cfg = { provider: a.provider || "custom", email: a.email, at: new Date().toISOString() };
        if (a.action === "email.set") st.email = cfg;
        return { ok: true, settings: cfg, verified: true, sent_to: a.action === "email.test" ? a.email : null };
      }
      case "email.delete": st.email = null; return { ok: true };
      case "meta.connect": {
        const t = String(a.token || "");
        if (t.length < 20) return { ok: false, error: "Поставете ключа за достъп (access token) от Meta – дълъг низ без интервали.", code: "http", status: 400 };
        if (/BAD/.test(t)) return no("Ключът за Facebook е невалиден или изтекъл – създайте нов и свържете отново (тест).");
        if (/USER/.test(t)) { st.metaPending = [{ id: "1000", name: "Тестова страница · Имоти", instagram: "test_imoti", canPost: true }, { id: "2000", name: "Втора тестова страница", instagram: null, canPost: true }]; return { ok: true, connected: false, choose: clone(st.metaPending) }; }
        st.meta = { page: { id: "1000", name: "Тестова страница · Имоти", link: "https://example.test/fb/1000", instagram: { username: "test_imoti" } } };
        return { ok: true, connected: true, page: clone(st.meta.page) };
      }
      case "meta.select": {
        const p = (st.metaPending || []).find((x) => x.id === a.page_id); if (!p) return no("Страницата не е намерена – свържете отново.");
        st.meta = { page: { id: p.id, name: p.name, link: "https://example.test/fb/" + p.id, instagram: p.instagram ? { username: p.instagram } : null } }; st.metaPending = null;
        return { ok: true, connected: true, page: clone(st.meta.page) };
      }
      case "meta.posts": if (!st.meta) return no("Няма свързана Facebook страница (тест).");
        return { ok: true, page: clone(st.meta.page), posts: [
          { id: "1000_1", text: "Тестова публикация: двустаен в Тестоград, 89 000 €.", at: "2026-12-08T10:00:00+0000", link: "https://example.test/fb/1000_1", picture: null, comments_total: 2, comments: [{ from: "Тестов Коментиращ", text: "Каква е квадратурата?", at: "2026-12-08T11:00:00+0000" }, { from: "Тестов Клиент", text: "Свободен ли е още?", at: "2026-12-08T12:00:00+0000" }] },
          { id: "1000_2", text: "Тестова публикация: къща с двор (измислена).", at: "2026-12-05T09:00:00+0000", link: "https://example.test/fb/1000_2", picture: null, comments_total: 0, comments: [] },
        ] };
      case "meta.publish": {
        if (!st.meta) return no("Няма свързана Facebook страница (тест).");
        if (!a.message && !a.photo_url) return { ok: false, error: "Напишете текст или дайте линк към снимка.", code: "http", status: 400 };
        if (a.photo_url && !https(a.photo_url)) return { ok: false, error: "Линкът към снимката трябва да е https://", code: "http", status: 400 };
        if (a.target && a.target !== "facebook" && !a.photo_url) return { ok: false, error: "Instagram изисква снимка – дайте https линк към снимка.", code: "http", status: 400 };
        const out = { ok: true, page: clone(st.meta.page) };
        if (a.target !== "instagram") out.facebook = { id: "1000_99", link: "https://example.test/fb/1000_99" };
        if (a.target === "instagram" || a.target === "both") out.instagram = { id: "ig_99", link: "https://example.test/ig/99" };
        return out;
      }
      case "meta.disconnect": st.meta = null; st.metaPending = null; return { ok: true, disconnected: true };
      case "tg.connect":
        if (!/^\d{5,15}:[A-Za-z0-9_-]{30,64}$/.test(String(a.token || ""))) return { ok: false, error: "Ключът на бота изглежда като 123456789:AA… – копирайте го от @BotFather.", code: "http", status: 400 };
        st.tg = { bot: { id: 1, username: "test_imoti_bot", name: "Тестов бот" }, chat: null };
        return { ok: true, connected: true, bot: clone(st.tg.bot), chat: null };
      case "tg.find_chat": if (!st.tg) return no("Няма свързан Telegram бот (тест).");
        st.tg.chat = { title: "Тестов Брокер", type: "private" }; return { ok: true, chat: clone(st.tg.chat), bot: clone(st.tg.bot) };
      case "tg.send": if (!st.tg) return no("Няма свързан Telegram бот (тест).");
        if (!st.tg.chat) return no("Ботът още не знае до кой чат да праща – пишете /start на бота и натиснете „Намери чата“.");
        if (!String(a.text || "").trim()) return { ok: false, error: "Напишете текст на съобщението.", code: "http", status: 400 };
        return { ok: true, sent: true, message_id: 101, chat: clone(st.tg.chat), bot: clone(st.tg.bot) };
      case "tg.disconnect": st.tg = null; return { ok: true, disconnected: true };
      case "hooks.add": {
        if (!String(a.name || "").trim()) return { ok: false, error: "Дайте име на автоматизацията.", code: "http", status: 400 };
        if (!https(a.url)) return { ok: false, error: "Адресът трябва да започва с https://", code: "http", status: 400 };
        if (/\/\/(localhost|127\.|10\.|192\.168\.)/.test(String(a.url))) return { ok: false, error: "Вътрешни адреси не са разрешени.", code: "http", status: 400 };
        const h = { id: "h" + (st.hooks.length + 1) + Date.now().toString(36), name: String(a.name).trim(), url: String(a.url), at: Date.now(), last: null };
        st.hooks.push(h); return { ok: true, hook: pubHook(h), items: st.hooks.map(pubHook) };
      }
      case "hooks.remove": st.hooks = st.hooks.filter((h) => h.id !== a.id); return { ok: true, items: st.hooks.map(pubHook) };
      case "hooks.test": case "hooks.run": {
        const h = st.hooks.find((x) => x.id === a.id); if (!h) return no("Няма такава автоматизация.");
        if (a.action === "hooks.run" && typeof a.payload === "string" && a.payload.trim()) { try { JSON.parse(a.payload); } catch { return { ok: false, error: "Данните не са валиден JSON.", code: "http", status: 400 }; } }
        h.last = { status: 200, success: true, at: Date.now(), test: a.action === "hooks.test" };
        return { ok: true, name: h.name, status: 200, success: true, ms: 312, content_type: "application/json", response: '{"message":"Workflow was started (тест)"}', truncated: false };
      }
      case "mcp.add": {
        if (!https(a.url)) return { ok: false, error: "Адресът трябва да започва с https://", code: "http", status: 400 };
        if (/fail/.test(String(a.url))) return no("MCP сървърът отказа достъпа (HTTP 401) – проверете ключа/заглавката.");
        const m = { id: "m" + Date.now().toString(36), name: String(a.name || "").trim() || "Тестов MCP", url: String(a.url), auth: a.token ? "Bearer ••••" + String(a.token).slice(-4) : a.header_name ? a.header_name + ": ••••" + String(a.header_value || "").slice(-4) : "без ключ", server: { name: "test-mcp", version: "1.0.0", protocol: "2025-06-18" }, tools: clone(TOOLS), at: Date.now(), checked: Date.now() };
        st.mcp.push(m); return { ok: true, server: pubMcp(m), items: st.mcp.map(pubMcp) };
      }
      case "mcp.remove": st.mcp = st.mcp.filter((m) => m.id !== a.id); return { ok: true, items: st.mcp.map(pubMcp) };
      case "mcp.refresh": { const m = st.mcp.find((x) => x.id === a.id); if (!m) return no("Няма такъв MCP сървър."); m.checked = Date.now(); return { ok: true, server: pubMcp(m) }; }
      case "mcp.call": {
        const m = st.mcp.find((x) => x.id === a.id); if (!m) return no("Няма такъв MCP сървър.");
        let args = a.args || {};
        if (typeof args === "string") { try { args = args.trim() ? JSON.parse(args) : {}; } catch { return { ok: false, error: "Аргументите не са валиден JSON.", code: "http", status: 400 }; } }
        return { ok: true, server: m.name, tool: a.tool, is_error: false, text: "Тестов резултат от „" + a.tool + "“ с " + JSON.stringify(args) + " (измислени данни).", truncated: false };
      }
      case "oai.connect": {
        const k = String(a.key || "").trim();
        if (/^sk-admin-/.test(k)) return { ok: false, error: "Това е административен ключ (sk-admin-…) – той не работи за модели (тест).", code: "http", status: 400 };
        if (!/^sk-[A-Za-z0-9_-]{20,300}$/.test(k)) return { ok: false, error: "Поставете API ключа от platform.openai.com → API keys – започва със sk-proj- (или sk-) и е без интервали.", code: "http", status: 400 };
        if (/BAD/.test(k)) return no("OpenAI отказа ключа – невалиден, изтрит или изтекъл (тест).");
        if (/COUNTRY/.test(k)) return no("OpenAI не приема заявки от тази държава/регион (unsupported_country_region_territory) – тест.");
        st.oai = { key: k, credits: /EMPTY/.test(k) ? "empty" : /NOCREDIT/.test(k) ? "none" : "ok", at: Date.now() };
        return { ok: true, connected: true, openai: pubOai(st.oai) };
      }
      case "oai.disconnect": st.oai = null; return { ok: true, disconnected: true };
      case "ant.connect": {
        const k = String(a.key || "").trim();
        if (/^sk-ant-(oat|ort)/.test(k)) return { ok: false, error: "Това е вход от абонамента Claude Pro/Max (sk-ant-oat…) – Anthropic не позволява да се ползва извън своите приложения. Създайте API ключ в console.anthropic.com → API keys (тест).", code: "http", status: 400 };
        if (/^sk-ant-admin/.test(k)) return { ok: false, error: "Това е административен ключ (sk-ant-admin…) – той не работи за модели (тест).", code: "http", status: 400 };
        if (!/^sk-ant-[A-Za-z0-9_-]{20,300}$/.test(k)) return { ok: false, error: "Поставете API ключа от console.anthropic.com → API keys – започва със sk-ant-api и е без интервали.", code: "http", status: 400 };
        if (/BAD/.test(k)) return no("Anthropic отказа ключа – невалиден, изтрит или изтекъл (тест).");
        st.ant = { key: k, credits: /EMPTY/.test(k) ? "empty" : "ok", at: Date.now() };
        return { ok: true, connected: true, anthropic: pubAnt(st.ant) };
      }
      case "ant.disconnect": st.ant = null; return { ok: true, disconnected: true };
      case "sites.list": return { ok: true, sites: clone(st.sites), url: st.sites[0] ? st.sites[0].domain : "" };
      case "sites.forget": st.sites = st.sites.filter((s) => s.domain !== a.domain); return { ok: true, sites: clone(st.sites), forgot: a.domain };
      case "marketplace": return { ok: true, items: [
        { id: "notion", kind: "oauth", name: "Notion", description: "OAuth 2.1 PKCE (тест)", provider: "notion", auth: "oauth" },
        { id: "mcp-custom", kind: "mcp", name: "Custom MCP", description: "MCP по HTTPS без deploy (тест)", provider: "custom" }
      ], installed: clone(st.market || []), adapters: { composio: false, pipedream: false } };
      case "skills": return { ok: true, skills: [{ id: "notion-workspace", name: "Notion workspace", description: "Четене и писане в Notion след OAuth свързване" }] };
      case "connector_connect": return { ok: true, provider: a.provider || "notion", name: "Notion", authorizeUrl: "https://api.notion.com/v1/oauth/authorize?response_type=code&code_challenge_method=S256&code_challenge=mockchallengevalue0123456789abcdef&state=mockstate0123456789abcdef&nonce=mocknonce012345", state: "mockstate0123456789abcdef", nonce: "mocknonce012345", code_challenge: "mockchallengevalue0123456789abcdef", code_challenge_method: "S256" };
      case "mcp_register": {
        st.market = st.market || [];
        const rec = { id: "m" + Date.now(), name: a.name || "MCP", status: "connected", health: { ok: true, tools: 1 } };
        st.market.push(rec); return { ok: true, server: rec };
      }
      case "connector_health": {
        const m = (st.market || []).find((x) => x.id === a.id);
        return m ? { ok: true, health: { ok: true, tools: 1, at: new Date().toISOString() } } : no("Няма такъв конектор.");
      }
      case "connector_uninstall": st.market = (st.market || []).filter((x) => x.id !== a.id); return { ok: true, id: a.id };
      case "skill_install": return { ok: true, skill: { id: a.id, name: a.name, description: a.description } };
      case "rules": return { ok: true, rules: clone(st.rules || []) };
      case "rules_save": {
        st.rules = st.rules || [];
        const rec = { id: "r" + Date.now(), pattern: a.pattern || a.text, text: a.text || a.pattern, kind: a.kind || "ask", decision: a.kind === "auto" ? "allow" : a.kind === "you" ? "block" : "ask" };
        st.rules.push(rec); return { ok: true, rule: rec };
      }
      case "rules_delete": st.rules = (st.rules || []).filter((x) => x.id !== a.id); return { ok: true, id: a.id };
      case "vault":
      case "vault_list": return { ok: true, items: clone(st.vault || []) };
      case "vault_put": {
        st.vault = st.vault || [];
        const item = { id: "v" + Date.now(), kind: a.kind || "secret", label: a.label || "тайна" };
        st.vault.push(item); return { ok: true, item };
      }
      case "vault_get": {
        const item = (st.vault || []).find((x) => x.id === a.id);
        return item ? { ok: true, item } : no("Няма такъв запис.");
      }
      case "vault_delete": st.vault = (st.vault || []).filter((x) => x.id !== a.id); return { ok: true, id: a.id };
      case "audit": return { ok: true, logs: [] };
      case "draft_message": return { ok: true, needs_approval: true, card: { type: "DraftExternalMessage", channel: a.channel || "email", recipients: a.recipients || a.to, subject: a.subject, body: a.body, approvalId: "draft-mock" } };
      case "draft_send": return a.approvalId ? { ok: true, sent: true } : no("Нужно е одобрение.", "approval_required");
      case "classify": return { ok: true, decision: "ask", tool: a.tool };
      case "guard": return { ok: false, error: "approval_required", needs_approval: true };
      case "approval_decide": return { ok: true, state: a.decision === "deny" ? "aborted" : "resumed" };
      case "core_connectors": return { ok: true, connected: [], env: {}, tools: [] };
      case "core_connectors_register": return { ok: true, installed: [] };
      case "connector_exec": return { ok: false, error: "approval_required", needs_approval: true, card: { type: "DraftApproval", kind: a.provider || "email", approvalId: "core-mock" } };
      case "oauth_revoke": return { ok: true, revoked: true, provider: a.provider };
      case "oauth_start": return { ok: true, provider: a.provider || "google", name: a.provider || "Google", authorizeUrl: "https://accounts.google.com/o/oauth2/v2/auth?response_type=code&code_challenge_method=S256&code_challenge=mockchallengevalue0123456789abcdef&state=mockstate0123456789abcdef", state: "mockstate0123456789abcdef", nonce: "mocknonce012345", code_challenge: "mockchallengevalue0123456789abcdef", code_challenge_method: "S256" };
      default: return no("Невалидно действие.", "invalid");
    }
  }
  // моделите „Вашият ChatGPT Pro (API)“ за мок моста (api.models) – само докато има тестов ключ
  const models = () => (st.oai ? OAI_MODELS.map((m) => ({ id: "oai:" + m.id, name: m.name, note: m.note, provider: "openai_key", vision: true, pdf: false, group: "Вашият ChatGPT Pro (API)" })) : [])
    .concat(st.ant ? ANT_MODELS.map((m) => ({ id: "ant:" + m.id, name: m.name, note: m.note + " · от вашия Anthropic ключ", provider: "anthropic_key", vision: true, pdf: true, group: "Real Claude" })) : []);
  // зелената точка в менюто с модели: същото като keys в /api/assistant {action:"models"}
  const keys = () => ({ openai: st.oai ? "connected" : "off", anthropic: st.ant ? "connected" : "off" });
  return { call, models, keys };
}
