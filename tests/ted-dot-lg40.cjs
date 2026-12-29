// CHROMIUM_PATH=/path/to/chrome node tests/ted-dot-lg40.cjs
// lg40: Stage 2–4 Dot workspace, live non-hidden Dots, sidebar chat dedupe.
"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");
const STAGE = require("../api/_dot-stage-http.js");
const root = path.resolve(__dirname, "..");
const host = "https://crm.test";
const uid = "11111111-2222-4333-8444-555555555551";
const OUT = process.env.LG40_SHOTS || "/opt/cursor/artifacts/lg40-verify";
const DOT_A = "aaaaaaaa-bbbb-4ccc-8ddd-000000000001";
const DOT_B = "aaaaaaaa-bbbb-4ccc-8ddd-000000000002";
const DOT_H = "aaaaaaaa-bbbb-4ccc-8ddd-000000000099";
const LIVE_AGENTS = [
  { id: DOT_A, uuid: DOT_A, name: "Onyx 7.3", last_message: "На линия", avatar_shape: "robot", avatar_color: "#0C48FF", hidden: false, updated_at: Date.now() - 1000 },
  { id: DOT_B, uuid: DOT_B, name: "Имоти Надежда", last_message: "CRM е готов.", avatar_shape: "star", avatar_color: "#FF9309", hidden: false, updated_at: Date.now() - 2000 },
  { id: DOT_H, uuid: DOT_H, name: "Скрит DOT", last_message: "Архив", avatar_shape: "cloud", avatar_color: "#00E2F3", hidden: true, updated_at: Date.now() - 3000 }
];

function crm(id) {
  const session = { user: { id }, access_token: "test-token" };
  const now = Date.now();
  const spaces = {
    chat: {
      current: "sess-home",
      threads: [
        { id: "sess-home", title: "Дизайни за начална страница", pinned: false, archived: false, at: now - 1000, messages: [{ role: "user", text: "здравей" }] },
        { id: "sess-home", title: "Дизайни за начална страница", pinned: false, archived: false, at: now - 1000, messages: [{ role: "user", text: "здравей" }] },
        { id: "sess-dup", title: "Оглед Варна", pinned: false, archived: false, at: now - 2000, messages: [{ role: "user", text: "оглед" }] },
        { id: "sess-dup", title: "Оглед Варна", pinned: false, archived: false, at: now - 2000, messages: [{ role: "user", text: "оглед" }] },
        { id: "sess-pin", title: "Закачен чат", pinned: true, archived: false, at: now - 3000, messages: [{ role: "user", text: "пин" }] }
      ],
      projects: [],
      tasks: [],
      custom: {}
    }
  };
  const client = {
    auth: {
      getSession: async () => ({ data: { session }, error: null }),
      getUser: async () => ({ data: { user: session.user }, error: null }),
      onAuthStateChange() { return { data: { subscription: { unsubscribe() {} } } }; }
    },
    rpc: async () => ({ data: { total: 0 }, error: null }),
    storage: { from: () => ({ list: async () => ({ data: [], error: null }) }) },
    from(table) {
      const q = { table, _write: null, then(ok) { return Promise.resolve({ data: [], error: null }).then(ok); } };
      q.select = () => q; q.eq = () => q; q.order = () => q; q.limit = () => q;
      q.insert = (row) => { q._write = row; return q; };
      q.update = (row) => { q._write = row; return q; };
      q.maybeSingle = async () => {
        if (table === "nd_ted_spaces") {
          if (q._write) {
            spaces.chat = q._write.payload || spaces.chat;
            return { data: { owner_id: id, space: "chat", version: q._write.version, payload: spaces.chat }, error: null };
          }
          return { data: { owner_id: id, space: "chat", version: 1, payload: spaces.chat }, error: null };
        }
        return { data: null, error: null };
      };
      q.single = q.maybeSingle;
      return q;
    }
  };
  window.ND = {
    user: session.user, broker: { name: "Тестов брокер" }, sb: () => client, ready: async () => session,
    token: async () => session.access_token, load: async () => [], pref: async (k, v) => v, setPref: async () => {},
    say() {}, busy() {}, newId: () => crypto.randomUUID()
  };
}

function stagePayload(body) {
  const p = String((body && body.path) || "");
  if (p === "/api/dot/activity/all") {
    return { ok: true, unread: 1, activity: [{ id: "ev1", text: "Нова задача е готова", read: false, dot_name: "Onyx 7.3" }] };
  }
  if (p.endsWith("/history")) {
    return { ok: true, messages: [{ id: "m1", role: "assistant", text: "История от Onyx 7.3", created_at: new Date().toISOString() }], has_more: false };
  }
  if (p.endsWith("/memory/search")) return { ok: true, results: [{ id: "f1", fact: "Клиентът търси двустаен във Варна" }] };
  if (p.endsWith("/memory")) {
    return { ok: true, total_messages: 12, total_facts: 1, total_summaries: 2, facts: [{ id: "f1", fact: "Работим с Варна", category: "crm", pinned: true }] };
  }
  if (/\/tasks\/[^/]+\/runs$/.test(p)) return { ok: true, runs: [{ status: "ok", criteria_met: {met:true}, result_text:"Готово" }] };
  if (/\/tasks\/[^/]+\/run$/.test(p)) return { ok: true, run: {status:"succeeded", criteria_met: {met:true}, result_text: "Три оферти"} };
  if (p.endsWith("/tasks")) {
    return { ok: true, tasks: [{ id: "task1", title: "Сутрешен отчет", criteria: "Има 3 оферти", schedule_type: "daily", schedule_expr:"08:30", enabled: true, latest_run: { status: "ok" } }] };
  }
  if (/\/lists\/[^/]+\/items$/.test(p)) return { ok: true, items: [{ id: "it1", title: "Обади се на Мария", checked: false, priority: 2 }] };
  if (p.endsWith("/lists")) return { ok: true, lists: [{ id: "list1", title: "Огледи", items: [{ id: "it1", title: "Обади се на Мария", checked: false, priority: 2 }] }] };
  if (p.endsWith("/instructions")) return { ok: true, instructions_text: "Говори кратко и ясно." };
  if (p.endsWith("/rules")) return { ok: true, rules: [{ id: "r1", rule_type: "always", rule_text: "Питай преди обаждане", enabled: true, priority: 1 }] };
  if (p.endsWith("/activity/mark-read")) return { ok: true };
  if (p.endsWith("/activity")) return { ok: true, unread: 1, activity: [{ id: "ev1", text: "Задачата е изпълнена", read: false }] };
  if (p.endsWith("/proactivity/check")) return { ok: true, summary: "Няма спешни сигнали." };
  if (p.endsWith("/proactivity")) return { ok: true, prefs:{proactivity_level: "high", quiet_hours_start:"21:30",quiet_hours_end:"08:00",allow_handoff_alerts:false, daily_cap: 7} };
  return { ok: true };
}

async function openApp(browser, size) {
  const agents = LIVE_AGENTS.map((a) => Object.assign({}, a));
  const ctx = await browser.newContext({
    viewport: { width: size[0], height: size[1] },
    isMobile: size[0] < 900, hasTouch: size[0] < 900
  });
  await ctx.addInitScript((rows) => {
    localStorage.setItem("deepshark-local-dots", JSON.stringify(rows));
  }, [
    { id: DOT_A, name: "Onyx 7.3", hidden: true },
    { id: DOT_B, name: "Имоти Надежда", hidden: true }
  ]);
  await ctx.route("**/*", (route) => {
    const req = route.request(), url = new URL(req.url());
    if (url.origin !== host) return route.abort();
    if (url.pathname === "/api/agents" || url.pathname.startsWith("/api/agents/")) {
      if (req.method() === "GET") return route.fulfill({ json: { ok: true, agents } });
      let body = {};
      try { body = req.postDataJSON() || {}; } catch (e) {}
      if (body.action === "update" && body.id) {
        const hit = agents.find((a) => a.id === body.id);
        if (hit && typeof body.hidden === "boolean") hit.hidden = body.hidden;
        return route.fulfill({ json: { ok: true, agent: hit } });
      }
      return route.fulfill({ json: { ok: true, agent: body } });
    }
    if (url.pathname === "/api/assistant") {
      let body = {};
      try { body = req.postDataJSON() || {}; } catch (e) {}
      const action = body.action || url.searchParams.get("action") || "";
      if (action === "dot_api") return route.fulfill({ json: stagePayload(body) });
      if (action === "agents_list") return route.fulfill({ json: { ok: true, agents } });
      if (action === "agents_update") return route.fulfill({ json: { ok: true } });
      if (action === "plugins_list" || action === "site_chat_plugins") return route.fulfill({ json: { ok: true, plugins: [] } });
      if (action === "projects_list") return route.fulfill({ json: { ok: true, items: [] } });
      if (body.messages) return route.fulfill({ json: { ok: true, text: "Onyx 7.3 прие съобщението." } });
      return route.fulfill({ json: { ok: true, runtime: { available: false }, messages: [], items: [], models: [], approvals: [] } });
    }
    const p = path.resolve(root, "." + url.pathname);
    if (req.method() !== "GET") return route.abort();
    if (p.endsWith("/crm-data.js")) return route.fulfill({ contentType: "application/javascript", body: "(" + crm.toString() + ")(" + JSON.stringify(uid) + ")" });
    if (/\/crm-(?:push|me|video|inquiries|chatheads|dictate|collect)\.js$/.test(p)) return route.fulfill({ contentType: "application/javascript", body: "" });
    if (fs.existsSync(p) && fs.statSync(p).isFile()) return route.fulfill({ path: p });
    return route.fulfill({ status: 404 });
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(20000);
  await page.goto(host + "/mobile/crm/crm-nachalo.html");
  await page.waitForFunction(() => window.NDAsh);
  await page.locator(".nda-fab:visible, #ndside .sb-ted:visible").first().click();
  await page.waitForSelector(".nda-win.nda-gpt-ready");
  return { ctx, page, agents };
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  assert.equal(STAGE.allowed("GET", "/api/dot/" + DOT_A + "/memory"), true);
  assert.equal(STAGE.allowed("POST", "/api/dot/" + DOT_A + "/tasks/task1/run"), true);
  assert.equal(STAGE.allowed("GET", "/api/dot/activity/all"), true);
  assert.equal(STAGE.allowed("DELETE", "/api/secret"), false);
  const vercelFns = fs.readdirSync(path.join(root, "api")).filter((f) => f.endsWith(".js") && !f.startsWith("_"));
  assert.ok(vercelFns.length <= 12, "Vercel functions " + vercelFns.length);

  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || "/usr/local/bin/google-chrome",
    args: ["--no-sandbox", "--disable-dev-shm-usage"]
  });

  const mobile = await openApp(browser, [390, 844]);
  if (await mobile.page.locator(".nda-tabdock [data-tab='dot']").count()) {
    await mobile.page.locator(".nda-tabdock [data-tab='dot']").click();
  } else {
    await mobile.page.locator("[data-gpt-menu]").click({ force: true });
    await mobile.page.locator('.nda-side [data-act="dot"]').click();
  }
  await mobile.page.waitForSelector(".nda-mydots h1");
  await mobile.page.waitForSelector('.nda-mydots-card [data-id="' + DOT_A + '"]');
  const hub = await mobile.page.evaluate((ids) => ({
    visible: [...document.querySelectorAll(".nda-mydots-card [data-id]")].map((el) => el.getAttribute("data-id")),
    hiddenCount: document.querySelector("[data-hidden] b") && document.querySelector("[data-hidden] b").textContent,
    names: [...document.querySelectorAll(".nda-mydots-card [data-id] b")].map((el) => el.textContent)
  }), [DOT_A, DOT_B]);
  assert.deepEqual(hub.visible.sort(), [DOT_A, DOT_B].sort(), "non-hidden live Dots stayed in Моите DOT: " + hub.visible.join(","));
  assert.equal(hub.hiddenCount, "1", "only the explicitly hidden Dot is under Скрити чатове");
  await mobile.page.locator("[data-hidden]").click();
  await mobile.page.waitForSelector("[data-hidden-list]:not([hidden])");
  assert.equal(await mobile.page.locator('[data-hidden-list] [data-id="' + DOT_H + '"]').count(), 1);
  await mobile.page.locator("[data-hidden]").click();

  await mobile.page.locator('.nda-mydots-card [data-id="' + DOT_A + '"]').click();
  await mobile.page.waitForSelector("[data-dot-tabs]");
  await mobile.page.waitForSelector("[data-dot-panel]");
  const tabs = await mobile.page.locator("[data-dot-tab]").allTextContents();
  assert.deepEqual(tabs, ["Чат", "Памет", "Задачи", "Описи", "Правила", "Активност", "Проактивност"]);

  await mobile.page.locator('[data-dot-tab="memory"]').click();
  await mobile.page.waitForSelector("[data-mem-list] .nda-dot-card");
  await mobile.page.screenshot({ path: path.join(OUT, "dot-memory.png") });

  const writes = [];
  mobile.page.on("request", r => {
    if (r.method()!=="POST" || !r.url().endsWith("/api/assistant")) return;
    const body = r.postDataJSON();
    if (body.action==="dot_api" && body.method!=="GET") writes.push(body);
  });
  const page = mobile.page;
  await mobile.page.locator('[data-dot-tab="tasks"]').click();
  await mobile.page.waitForSelector("[data-task-id]");
  await mobile.page.screenshot({ path: path.join(OUT, "dot-tasks.png") });

  await page.locator("[data-task-id] [data-run]").click();
  await page.locator("[data-run-out] .ok").waitFor();
  assert.match(await page.locator("[data-run-out]").innerText(),/Три оферти/);
  assert.equal(await page.locator("[data-task-id] > .nda-dot-badge").innerText(),"Изпълнена");
  await page.locator("[data-task-id] [data-runs]").click();
  await page.waitForSelector("[data-run-hist] .nda-dot-run");
  assert.match(await page.locator("[data-run-hist]").innerText(),/Критериите са изпълнени/);
  await page.locator("[data-task-new]").click();
  await page.fill("[data-task-form] [name=title]","Справка");
  await page.fill("[data-task-form] [name=criteria]","Нови имоти");
  await page.selectOption("[data-task-form] [name=schedule]","weekly");
  await page.locator("[data-task-form] [type=submit]").click();
  await page.locator("[data-task-form]").waitFor({state:"hidden"});
  assert.deepEqual(writes.at(-1).payload,{title:"Справка",criteria:"Нови имоти",schedule_type:"weekly",schedule_expr:"mon 09:00",timezone:"Europe/Sofia",enabled:true});
  await mobile.page.locator('[data-dot-tab="lists"]').click();
  await mobile.page.waitForSelector("[data-list-id]");
  await mobile.page.screenshot({ path: path.join(OUT, "dot-lists.png") });

  await mobile.page.locator('[data-dot-tab="rules"]').click();
  await mobile.page.waitForSelector("[data-rule-id]");
  await mobile.page.screenshot({ path: path.join(OUT, "dot-rules.png") });

  assert.equal(await page.inputValue("[data-ins-form] textarea"),"Говори кратко и ясно.");
  await page.fill("[data-rule-add] [name=text]","Кратко");
  await page.locator("[data-rule-add] [type=submit]").click();
  await page.waitForFunction(()=>document.querySelector("[data-rule-add] [name=text]")?.value==="");
  assert.equal(writes.at(-1).payload.rule_type,"always");
  assert.equal(writes.at(-1).payload.rule_text,"Кратко");
  await mobile.page.locator('[data-dot-tab="activity"]').click();
  await mobile.page.waitForSelector("[data-feed] .nda-dot-card");
  const activityShot = path.join(OUT, "dot-activity.png");
  await mobile.page.screenshot({ path: activityShot });
  await mobile.page.locator('[data-dot-tab="proactivity"]').click();
  await mobile.page.waitForSelector("[data-pro-form]");
  const proShot = path.join(OUT, "dot-proactivity.png");
  await mobile.page.screenshot({ path: proShot });
  assert.equal(await page.inputValue("[data-pro-form] [name=level]"),"high");
  assert.equal(await page.isChecked("[data-pro-form] [name=alert_handoffs]"),false);
  await page.selectOption("[data-pro-form] [name=level]","low");
  await page.locator("[data-pro-form] [type=submit]").click();
  await page.waitForFunction(()=>document.querySelector("[data-pro-form] [name=level]")?.value==="high");
  assert.equal(writes.at(-1).payload.proactivity_level,"low");
  assert.equal(writes.at(-1).payload.quiet_hours_start,"21:30");
  assert.equal(writes.at(-1).payload.allow_handoff_alerts,false);
  const sharp = require("sharp");
  const left = await sharp(activityShot).resize(390, 844, { fit: "cover" }).png().toBuffer();
  const right = await sharp(proShot).resize(390, 844, { fit: "cover" }).png().toBuffer();
  await sharp({ create: { width: 796, height: 844, channels: 3, background: "#071748" } }).composite([
    { input: left, left: 0, top: 0 },
    { input: right, left: 406, top: 0 }
  ]).png().toFile(path.join(OUT, "dot-activity-proactivity.png"));
  await mobile.ctx.close();

  const desktop = await openApp(browser, [1440, 900]);
  await desktop.page.waitForSelector(".nda-side");
  await desktop.page.waitForSelector("[data-ted-thread]");
  const chats = await desktop.page.evaluate(() => [...document.querySelectorAll(".nda-side [data-ted-thread]")].map((el) => el.textContent.replace(/\s+/g, " ").trim()));
  const unique = new Set(chats);
  assert.equal(chats.length, unique.size, "sidebar Чатове still has duplicates: " + chats.join(" | "));
  assert.equal(chats.filter((t) => t.includes("Дизайни за начална страница")).length, 1);
  assert.equal(chats.filter((t) => t.includes("Оглед Варна")).length, 1);
  await desktop.page.screenshot({ path: path.join(OUT, "sidebar-chats-deduped.png") });

  await desktop.page.locator('.nda-side [data-act="dot"]').click();
  await desktop.page.waitForSelector(".nda-mydots h1");
  await desktop.page.waitForSelector('.nda-mydots-card [data-id="' + DOT_A + '"]');
  const deskDots = await desktop.page.locator(".nda-mydots-card [data-id]").count();
  assert.equal(deskDots, 2, "desktop main Dot list hid a live non-hidden Dot");
  await desktop.page.screenshot({ path: path.join(OUT, "desktop-my-dots.png") });
  await desktop.ctx.close();

  await browser.close();
  console.log("ted-dot-lg40 ok", OUT);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
