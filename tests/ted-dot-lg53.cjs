// CHROMIUM_PATH=/usr/bin/google-chrome node tests/ted-dot-lg53.cjs
// lg53: DOT task history sheet + Напредък timeline, live /api/assistant wiring.
"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");
const root = path.resolve(__dirname, "..");
const host = "https://crm.test";
const uid = "11111111-2222-4333-8444-555555555551";
const OUT = process.env.LG53_SHOTS || "/opt/cursor/artifacts/lg53-task-timeline";
const DOT_A = "aaaaaaaa-bbbb-4ccc-8ddd-000000000001";
const DOT_B = "aaaaaaaa-bbbb-4ccc-8ddd-000000000002";
const LIVE_AGENTS = [
  { id: DOT_A, uuid: DOT_A, name: "Имоти Надежда", last_message: "На линия", avatar_shape: "robot", avatar_color: "#0C48FF", system_prompt: "Следи обявите.", section: "sales", teammate_ids: [DOT_B], hidden: false, updated_at: Date.now() - 500 },
  { id: DOT_B, uuid: DOT_B, name: "Правен експерт", last_message: "Готов.", avatar_shape: "star", avatar_color: "#FF9309", hidden: false, updated_at: Date.now() - 2000 }
];

function crm(id) {
  const session = { user: { id }, access_token: "test-token" };
  const now = Date.now();
  const spaces = { chat: { current: "sess-home", threads: [{ id: "sess-home", title: "Начало", pinned: false, archived: false, at: now, messages: [{ role: "user", text: "здравей" }] }], projects: [], tasks: [], custom: {} } };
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
        if (table === "nd_ted_spaces") return { data: { owner_id: id, space: "chat", version: 1, payload: spaces.chat }, error: null };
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

function stagePayload(body, calls) {
  const p = String((body && body.path) || "");
  const method = String((body && body.method) || "GET").toUpperCase();
  calls.push({ method, path: p, payload: body && body.payload });
  if (p.endsWith("/" + DOT_B + "/tasks") && method === "GET") return { ok: true, tasks: [] };
  if (p.endsWith("/" + DOT_B + "/activity")) return { ok: true, activity: [] };
  if (p.endsWith("/" + DOT_B + "/history")) return { ok: true, messages: [] };
  if (p.endsWith("/instructions") && method === "GET") return { ok: true, instructions_text: "Следи обявите всеки ден." };
  if (p.endsWith("/instructions") && method === "PUT") return { ok: true, instructions_text: body.payload && body.payload.instructions_text };
  if (/\/tasks\/task-ads\/runs$/.test(p)) {
    return { ok: true, runs: [
      { id: "r1", status: "running", created_at: "2026-12-15T19:20:00.000Z", result_text: "Старт на проверката." },
      { id: "r2", status: "failed", created_at: "2026-12-30T08:12:00.000Z", criteria_met: { met: false }, result_text: "48 продажби, 1 наем. P-1051 без видим чужд номер." }
    ] };
  }
  if (/\/tasks\/task-campaign\/runs$/.test(p)) {
    return { ok: true, runs: [{ id: "r3", status: "failed", created_at: "2026-12-30T08:54:00.000Z", result_text: "P-1173 €..." }] };
  }
  if (/\/tasks\/task-3d\/runs$/.test(p)) return { ok: true, runs: [] };
  if (/\/tasks\/[^/]+\/run$/.test(p) && method === "POST") return { ok: true, run: { status: "running", result_text: "Приета." } };
  if (p.endsWith("/tasks") && method === "POST") {
    return { ok: true, task: { id: "task-new", title: body.payload && body.payload.title, enabled: true, created_at: new Date().toISOString() } };
  }
  if (p.endsWith("/tasks")) {
    return { ok: true, tasks: [
      { id: "task-ads", title: "Ежедневна проверка на обявите · без качване", criteria: "48 продажби, 1 наем.", schedule_type: "daily", schedule_expr: "10:12", enabled: true, created_at: "2026-12-15T19:20:00.000Z", latest_run: { status: "failed", result_text: "48 продажби, 1 наем. P-1051 без видим чужд номер." } },
      { id: "task-campaign", title: "Имоти Надежда · дневна кампания", criteria: "P-1173", schedule_type: "daily", enabled: true, created_at: "2026-12-30T08:54:00.000Z", latest_run: { status: "failed", result_text: "P-1173 €..." } },
      { id: "task-3d", title: "ONE LIFE · 3D автомобили", criteria: "Само ултрареалистични кадри.", schedule_type: "weekly", enabled: true, created_at: "2026-12-29T09:00:00.000Z" }
    ] };
  }
  if (p.endsWith("/activity")) {
    return { ok: true, activity: [{ id: "ev1", title: "Yu-Gi-Oh! · Ями Юги", summary: "Планирана сесия.", created_at: "2026-12-28T18:00:00.000Z", read: true }] };
  }
  if (p.endsWith("/history")) {
    return { ok: true, messages: [{ id: "m1", role: "assistant", text: "Проверих обявите.", created_at: "2026-12-30T08:12:00.000Z" }] };
  }
  return { ok: true, items: [] };
}

async function openSurface(browser, size, pagePath) {
  const agents = LIVE_AGENTS.map((a) => Object.assign({}, a));
  const calls = [];
  const chats = [];
  const ctx = await browser.newContext({
    viewport: { width: size[0], height: size[1] },
    isMobile: size[0] < 900,
    hasTouch: size[0] < 900,
    serviceWorkers: "block"
  });
  await ctx.addInitScript((id) => {
    localStorage.setItem("nd-crm-auth", JSON.stringify({ access_token: "staff-token", refresh_token: "refresh", expires_at: Math.floor(Date.now() / 1000) + 7200, user: { id, email: "broker@example.test" } }));
    localStorage.setItem("nd-dot-sections:" + id, JSON.stringify([{ id: "sales", name: "Продажби" }, { id: "rent", name: "Наеми" }]));
  }, uid);
  await ctx.route("**/*", (route) => {
    const req = route.request(), url = new URL(req.url());
    if (url.origin !== host) return route.abort();
    if (url.pathname === "/api/agents" || url.pathname.startsWith("/api/agents/")) {
      if (req.method() === "GET") return route.fulfill({ json: { ok: true, agents } });
      let body = {};
      try { body = req.postDataJSON() || {}; } catch (e) {}
      calls.push({ method: req.method(), path: url.pathname, body });
      if (body.action === "update" && body.id) {
        const hit = agents.find((a) => a.id === body.id);
        if (hit) Object.assign(hit, body);
        return route.fulfill({ json: { ok: true, agent: hit || body } });
      }
      if (body.action === "delete") {
        const i = agents.findIndex((a) => a.id === body.id);
        if (i >= 0) agents.splice(i, 1);
        return route.fulfill({ json: { ok: true } });
      }
      return route.fulfill({ json: { ok: true, agent: body } });
    }
    if (url.pathname === "/api/assistant") {
      let body = {};
      try { body = req.postDataJSON() || {}; } catch (e) {}
      const action = body.action || "";
      if (action === "dot_api") return route.fulfill({ json: stagePayload(body, calls) });
      if (action === "agents_list") return route.fulfill({ json: { ok: true, agents } });
      if (action === "public_config") return route.fulfill({ json: { ok: true, supabaseUrl: host, supabaseAnonKey: "public-anon" } });
      if (action === "models") return route.fulfill({ json: { ok: true, models: [{ id: "onyx-7.3", name: "Onyx 7.3" }], modes: [], n8n_models: [] } });
      if (action === "onyx_job_start" || body.messages) {
        chats.push(body);
        const last = Array.isArray(body.messages) ? body.messages[body.messages.length - 1] : {};
        const q = String((last && last.text) || "");
        return route.fulfill({ json: { ok: true, text: /Контекст на задача/.test(q) ? "Проверих: без промяна по рисковите кадри." : "Onyx 7.3 прие съобщението.", staff: true } });
      }
      if (action === "plugins_list" || action === "projects_list" || action === "chat_history") return route.fulfill({ json: { ok: true, items: [], plugins: [], messages: [] } });
      return route.fulfill({ json: { ok: true, runtime: { available: false }, messages: [], items: [], models: [] } });
    }
    const rel = url.pathname.endsWith("/") ? url.pathname + "index.html" : url.pathname;
    const file = path.resolve(root, "." + rel);
    if (rel.endsWith("/crm-data.js")) return route.fulfill({ contentType: "application/javascript", body: "(" + crm.toString() + ")(" + JSON.stringify(uid) + ")" });
    if (/\/crm-(?:push|me|video|inquiries|chatheads|dictate|collect)\.js$/.test(file)) return route.fulfill({ contentType: "application/javascript", body: "" });
    if (req.method() !== "GET") return route.abort();
    if (file.startsWith(root) && fs.existsSync(file) && fs.statSync(file).isFile()) return route.fulfill({ path: file });
    return route.fulfill({ status: 404, body: "missing " + url.pathname });
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(25000);
  await page.goto(host + pagePath);
  if (pagePath.includes("/mobile/ted")) {
    await page.waitForSelector(".nda-win", { timeout: 20000 });
  } else {
    await page.waitForFunction(() => window.NDAsh);
    await page.locator(".nda-fab:visible, #ndside .sb-ted:visible").first().click();
    await page.waitForSelector(".nda-win.nda-gpt-ready");
  }
  return { ctx, page, calls, chats, agents };
}

async function openDots(page) {
  const dock = page.locator(".nda-tabdock [data-tab='dot']");
  if (await dock.count() && await dock.first().isVisible()) await dock.first().click();
  else {
    if (!(await page.locator(".nda-side").first().isVisible().catch(() => false))) {
      await page.locator("[data-gpt-menu]").click({ force: true }).catch(() => {});
    }
    await page.locator('.nda-side [data-act="dot"]').click({ force: true });
  }
  await page.waitForSelector(".nda-mydots h1");
}

async function glassOf(page, selector) {
  return page.locator(selector).first().evaluate((el) => {
    const s = getComputedStyle(el);
    return { backdrop: s.backdropFilter || s.webkitBackdropFilter, bg: s.backgroundColor, color: s.color, width: el.getBoundingClientRect().width, height: el.getBoundingClientRect().height };
  });
}

(async () => {
  const htmlChat = fs.readFileSync(path.join(root, "mobile/crm/crm-chat.html"), "utf8");
  const htmlHome = fs.readFileSync(path.join(root, "mobile/crm/crm-nachalo.html"), "utf8");
  const htmlTed = fs.readFileSync(path.join(root, "mobile/ted/index.html"), "utf8");
  for (const html of [htmlChat, htmlHome, htmlTed]) assert.match(html, /27chatgpt27-lg53/);
  assert.doesNotMatch(htmlChat, /27chatgpt27-lg52/);
  const fns = fs.readdirSync(path.join(root, "api")).filter((f) => f.endsWith(".js") && !f.startsWith("_"));
  assert.ok(fns.length <= 12, "Vercel functions " + fns.length);

  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || "/usr/bin/google-chrome",
    args: ["--no-sandbox", "--disable-dev-shm-usage"]
  });
  const surfaces = [
    ["/mobile/crm/crm-chat.html", "crm-chat"],
    ["/mobile/crm/crm-nachalo.html", "crm-home"],
    ["/mobile/ted/", "ted"]
  ];
  try {
    for (const size of [[390, 844], [1280, 800]]) {
      const tag = size[0] < 900 ? "mobile" : "desktop";
      for (const [pagePath, name] of surfaces) {
        const app = await openSurface(browser, size, pagePath);
        const page = app.page;
        await openDots(page);
        await page.locator('.nda-mydots-card [data-id="' + DOT_A + '"]').click();
        await page.waitForSelector("[data-dot-avatar]");
        const headerName = await page.locator(".nda-h .nda-t b").innerText();
        assert.equal(headerName, "Имоти Надежда", name + " header name");
        await page.locator("[data-dot-avatar]").click();
        await page.waitForSelector("[data-dot-tasksheet] [data-task-open]");
        const labels = await page.locator(".nda-dot-task-status").allInnerTexts();
        assert.ok(labels.includes("Изисква внимание"), name + " " + tag + " " + labels.join("|"));
        assert.ok(labels.includes("Планирана"), name + " planned missing");
        const titles = await page.locator(".nda-dot-task-copy b").allInnerTexts();
        assert.ok(titles.some((t) => t.includes("Ежедневна проверка")), titles.join(" | "));
        assert.ok(titles.some((t) => t.includes("Yu-Gi-Oh")), titles.join(" | "));
        assert.ok(titles.some((t) => t.includes("Проверих обявите")), titles.join(" | "));
        assert.ok(app.calls.some((c) => c.method === "GET" && c.path.endsWith("/" + DOT_A + "/activity")), name + " activity was not loaded");
        assert.ok(app.calls.some((c) => c.method === "GET" && c.path.endsWith("/" + DOT_A + "/history")), name + " history was not loaded");
        assert.ok(app.calls.some((c) => c.method === "GET" && /\/tasks\/task-ads\/runs$/.test(c.path)), name + " runs were not loaded");
        const glass = await glassOf(page, ".nda-dot-tasksheet-card");
        assert.match(String(glass.backdrop), /blur/, name + " sheet is not frosted");
        assert.ok(glass.width > (tag === "desktop" ? 300 : 300));
        if (tag === "desktop") assert.ok(glass.width < size[0] - 40, "desktop sheet should be a centered card " + glass.width);
        if (tag === "mobile") assert.ok(glass.height > size[1] * 0.7, "mobile sheet should be full height");
        await page.screenshot({ path: path.join(OUT, tag + "-" + name + "-screen1.png") });
        const taskCalls = app.calls.filter((c) => /\/tasks$/.test(c.path) && c.method === "GET");
        assert.ok(taskCalls.some((c) => c.path.includes(DOT_A)), "tasks were not loaded for this DOT");
        await page.locator("[data-task-open='task-ads']").click();
        await page.waitForSelector(".nda-dot-progress h3");
        assert.equal(await page.locator(".nda-dot-progress h3").innerText(), "Напредък");
        assert.match(await page.locator(".nda-dot-timeline").innerText(), /Задачата е стартирана/);
        assert.match(await page.locator("[data-task-reply] input").getAttribute("placeholder"), /Отговор до Имоти Надежда/);
        await page.locator("[data-tl-more]").click();
        assert.match(await page.locator(".nda-dot-timeline").innerText(), /Старт на проверката/);
        await page.locator("[data-tl-step='1']").click();
        await page.locator("[data-tl-step='1']").click();
        assert.match(await page.locator(".nda-dot-timeline").innerText(), /Старт на проверката/);
        await page.screenshot({ path: path.join(OUT, tag + "-" + name + "-screen2.png") });
        await page.locator("[data-task-reply] input").fill("Провери още веднъж обявите.");
        await page.locator("[data-task-reply]").evaluate((form) => form.requestSubmit());
        await page.locator("[data-dot-tasksheet]").getByText("Проверих: без промяна по рисковите кадри.").waitFor();
        const sent = app.chats.find((c) => Array.isArray(c.messages) && /Контекст на задача/.test(String(c.messages.at(-1).text || "")));
        assert.ok(sent, name + " reply did not reach /api/assistant");
        assert.equal(sent.dot_id, DOT_A);
        assert.equal(sent.channel, "dot");
        await page.locator("[data-sheet-back]").click();
        await page.waitForSelector("[data-task-open='task-ads']");
        await page.locator("[data-task-open^='hist-']").first().click();
        await page.waitForSelector(".nda-dot-progress h3");
        assert.match(await page.locator(".nda-dot-task-detail-head").innerText(), /Проверих обявите/);
        await page.locator("[data-sheet-back]").click();
        await page.waitForSelector("[data-task-open='task-ads']");
        const beforeRefresh = app.calls.filter((c) => c.method === "GET" && c.path.endsWith("/" + DOT_A + "/tasks")).length;
        await page.locator("[data-sheet-more]").click();
        await page.locator("[data-menu-act='refresh']").click();
        await page.waitForSelector("[data-task-open='task-ads']");
        assert.ok(app.calls.filter((c) => c.method === "GET" && c.path.endsWith("/" + DOT_A + "/tasks")).length > beforeRefresh, name + " refresh did not reload tasks");
        await page.locator("[data-sheet-more]").click();
        await page.locator("[data-menu-act='edit']").click();
        await page.waitForSelector("[data-dot-edit]");
        await page.locator("[data-dot-back]").click();
        await page.waitForSelector("[data-dot-avatar]");
        await page.locator("[data-dot-avatar]").click();
        await page.waitForSelector("[data-task-open='task-ads']");
        await page.locator("[data-sheet-edit]").click();
        await page.waitForSelector("[data-dot-edit]");
        await page.locator("[data-dot-edit] [name=name]").fill("Имоти Надежда · обновено");
        await page.locator("[data-dot-edit] [name=instructions]").fill("Пиши кратко на български.");
        await page.locator("[data-dot-edit]").evaluate((form) => form.requestSubmit());
        await page.locator("[data-edit-status]").filter({ hasText: "Записано." }).waitFor();
        await page.locator("select[data-section]").selectOption("rent");
        await page.locator("[data-peer-link='" + DOT_B + "']").uncheck();
        assert.ok(app.calls.some((c) => c.body && c.body.action === "update" && c.body.name === "Имоти Надежда · обновено"));
        assert.ok(app.calls.some((c) => c.method === "PUT" && /\/instructions$/.test(c.path)));
        assert.ok(app.calls.some((c) => c.body && c.body.action === "update" && c.body.section === "rent"));
        assert.ok(app.calls.some((c) => c.body && c.body.action === "update" && Array.isArray(c.body.linked_ids) && !c.body.linked_ids.includes(DOT_B)));
        await page.locator("[data-dot-back]").click();
        await page.waitForSelector("[data-dot-avatar]");
        if (name === "crm-chat" && tag === "mobile") {
          await page.locator("[data-dot-namepill]").click();
          await page.waitForSelector("[data-dot-tasksheet] [data-task-open]");
          await page.locator("[data-sheet-close]").click();
          await page.waitForSelector("[data-dot-tasksheet]", { state: "hidden" });
        }
        await app.ctx.close();
      }
    }
    const empty = await openSurface(browser, [390, 844], "/mobile/crm/crm-chat.html");
    await openDots(empty.page);
    await empty.page.locator('.nda-mydots-card [data-id="' + DOT_B + '"]').click();
    await empty.page.waitForSelector("[data-dot-namepill]");
    await empty.page.locator("[data-dot-namepill]").click();
    await empty.page.waitForSelector(".nda-dot-task-empty");
    assert.match(await empty.page.locator(".nda-dot-task-empty").innerText(), /Все още няма задачи за този DOT/);
    const answers = ["Нова проверка", "Има резултат"];
    empty.page.on("dialog", (d) => d.accept(answers.shift() || ""));
    await empty.page.locator("[data-new-task]").click();
    await empty.page.waitForTimeout(400);
    assert.ok(empty.calls.some((c) => c.method === "POST" && c.path.endsWith("/tasks") && c.payload && c.payload.title === "Нова проверка"));
    await empty.page.locator("[data-sheet-more]").click();
    await empty.page.locator("[data-menu-act='delete']").click();
    await empty.page.waitForSelector(".nda-mydots h1");
    assert.ok(empty.calls.some((c) => c.body && c.body.action === "delete" && c.body.id === DOT_B));
    await empty.ctx.close();
  } finally {
    await browser.close();
  }
  console.log("lg53 DOT task timeline OK");
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
