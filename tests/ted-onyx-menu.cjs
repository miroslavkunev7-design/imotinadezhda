// CHROMIUM_PATH=/path/to/chrome node tests/ted-onyx-menu.cjs
// TED_SHOTS=/папка записва снимки на менюто. Без външни услуги: сървърът, CRM и n8n са заместени.
// Изборът на модел в чата на CRM: само „Onyx 7.3“ и петте агента в n8n; старите избрани модели, грешките на Onyx и отпадането на n8n.
"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");
const root = path.resolve(__dirname, "..");
const host = "https://crm.test";
const uid = "11111111-2222-4333-8444-555555555551";
const ONYX = "Onyx 7.3";
/* името преди 22.12.2026 г. – само за проверката, че старият запазен избор отваря същия модел */
const EARLIER = "Onyx 7.3 (лично наш)";
const LEVELS = [["basic", "Basic", "бързи отговори"], ["pro", "Pro", "за всеки ден"], ["ultra", "Ultra", "дълбок анализ и проверка"], ["ultracode", "UltraCode", "код, проверен преди да го видиш"]];
const AGENTS = ["groq-llama", "groq", "gemini", "gpt", "claude"];
/* имената и текстовете, които вече не бива да се виждат никъде в избора */
const GONE = /Real ChatGPT|Real GPT|Real Claude|външен ChatGPT|chatgpt\.com|Безплатн|безплатен агент|Flash Lite|OpenRouter|Ollama|Gateway|xAI|Автоматично – Основният|Основният модел на Тед/i;

function crm(id) {
  const session = { user: { id }, access_token: "test-token" };
  const uses = window.__uses = [];
  const stats = { free: { used: 3, limit: 500 }, chatgpt: { used: 0, limit: 0 }, n8n: { used: 12, limit: 2500 } };
  const client = {
    auth: {
      getSession: async () => ({ data: { session }, error: null }), getUser: async () => ({ data: { user: session.user }, error: null }),
      onAuthStateChange() { return { data: { subscription: { unsubscribe() {} } } }; }
    },
    rpc: async (name, args) => { if (name === "nd_agent_use") uses.push(args.p_agent); return { data: /^nd_agent_/.test(name) ? stats : { total: 0 }, error: null }; },
    storage: { from: () => ({ list: async () => ({ data: [], error: null }) }) },
    from(table) {
      const q = { table, op: "read", filters: {} }, run = () => window.__tedQuery(q);
      return { select() { return this; }, eq(k, v) { q.filters[k] = v; return this; }, order() { return this; }, limit() { return this; },
        insert(row) { q.op = "insert"; q.row = row; return this; }, update(row) { q.op = "update"; q.row = row; return this; },
        maybeSingle: run, single: run, then(ok, err) { return run().then(ok, err); } };
    }
  };
  window.ND = { user: session.user, broker: { name: "Тестов брокер" }, sb: () => client, ready: async () => session, token: async () => session.access_token,
    load: async () => [], pref: async (k, v) => v, setPref: async () => {}, say() {}, busy() {}, newId: () => crypto.randomUUID() };
}

async function open(browser, size, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: size[0], height: size[1] }, offline: true, serviceWorkers: "block",
    isMobile: size[0] < 1024, hasTouch: size[0] < 1024, reducedMotion: "reduce" });
  const state = { calls: [], errors: [], spaces: new Map(), reply: opts.reply, configured: opts.configured !== false };
  if (opts.dot) state.spaces.set("dot", { owner_id: uid, space: "dot", version: 1, payload: opts.dot });
  await ctx.exposeFunction("__tedQuery", ({ table, op, filters, row }) => {
    if (table !== "nd_ted_spaces") return { data: [], error: null };
    const space = (op === "insert" ? row : filters).space, prev = state.spaces.get(space);
    if (op === "read") return { data: prev || null, error: null };
    const next = { ...prev, ...row, space }; state.spaces.set(space, next);
    return { data: { version: next.version }, error: null };
  });
  await ctx.addInitScript((prefs) => { if (prefs && !sessionStorage.getItem("__seeded")) { sessionStorage.setItem("__seeded", "1"); localStorage.setItem("nd-ted-prefs", JSON.stringify(prefs)); } }, opts.prefs || null);
  await ctx.route("**/*", (route) => {
    const req = route.request(), url = new URL(req.url());
    if (url.origin !== host) return route.abort();
    if (url.pathname === "/api/assistant" && req.method() === "POST") {
      const body = req.postDataJSON();
      const fixed = { public_config: { runtime: { available: false } }, chat_history: { messages: [] }, n8n_inbox: { items: [] }, approvals_list: { approvals: [] }, learn_list: { items: [] },
        models: state.configured ? { models: [{ id: "onyx-7.3", name: ONYX, note: "нашият модел", provider: "onyx", vision: true, pdf: true }], onyx: { configured: true } }
          : { models: [], onyx: { configured: false, message: "Onyx 7.3 още не е настроен на сървъра – изберете агент от групата „Агенти n8n“." } } };
      if (Object.hasOwn(fixed, body.action)) return route.fulfill({ json: { ok: true, ...fixed[body.action] } });
      if (body.action === "onyx_job_cancel") return route.fulfill({ json: { ok: true } });
      state.calls.push(body);
      const r = state.reply ? state.reply(body, state.calls.length) : null;
      if (r === "drop") return route.abort("connectionreset");
      const ok = body.action === "n8n_chat" ? { ok: true, output: "Отговор от n8n", model: "n8n" } : { ok: true, text: "Отговор от Onyx", actions: [], staff: true, model: "onyx-7.3", model_name: ONYX, ...(body.action === "dot_chat" ? { privateChat: true } : {}) };
      return route.fulfill({ status: (r && r.status) || 200, json: (r && r.json) || ok });
    }
    const p = path.resolve(root, "." + url.pathname);
    if (req.method() !== "GET" || !p.startsWith(path.join(root, "mobile") + path.sep)) return route.abort();
    if (p.endsWith("/crm-data.js")) return route.fulfill({ contentType: "application/javascript", body: "(" + crm.toString() + ")(" + JSON.stringify(uid) + ")" });
    if (/\/crm-(?:push|me|video|inquiries|chatheads|dictate|collect)\.js$/.test(p)) return route.fulfill({ contentType: "application/javascript", body: "" });
    if (fs.existsSync(p) && fs.statSync(p).isFile()) return route.fulfill({ path: p });
    return route.fulfill({ status: 404 });
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(9000);
  page.on("pageerror", (e) => state.errors.push(e.message));
  await page.goto(host + "/mobile/crm/crm-nachalo.html");
  await page.waitForFunction(() => window.NDAsh?.open);
  await page.evaluate(() => window.NDAsh.open());
  const win = page.locator(".nda-win.tg-app");
  await win.waitFor({ state: "visible" });
  await page.waitForFunction(() => [...document.styleSheets].some((s) => s.href?.includes("/ted-desk.css") && s.cssRules.length));
  await page.evaluate(() => document.fonts.ready);
  const main = win.locator(".tg-main");
  return { ctx, page, win, main, state, prefs: () => page.evaluate(() => JSON.parse(localStorage.getItem("nd-ted-prefs") || "{}")),
    send: async (text) => { await main.locator(".nda-c textarea").fill(text); await main.locator(".nda-c .snd").click(); },
    close: async () => { assert.deepEqual(state.errors, [], "грешки в страницата"); await ctx.close(); } };
}
const shot = async (t, name) => { if (process.env.TED_SHOTS) { fs.mkdirSync(process.env.TED_SHOTS, { recursive: true }); await t.page.screenshot({ path: path.join(process.env.TED_SHOTS, name + "-" + t.page.viewportSize().width + ".png"), animations: "disabled" }); } };
const texts = (loc) => loc.evaluateAll((l) => l.map((x) => x.innerText));
/* бутонът за модела в полето: видим, с целия текст, без отрязване */
async function pickButton(t, scope = t.main) {
  await scope.locator(".nda-c textarea").click();
  const b = scope.locator(".nda-c .tg-pick-model"); await b.waitFor({ state: "visible" });
  assert.ok(await b.evaluate((e) => e.scrollWidth <= e.clientWidth && e.scrollHeight <= e.clientHeight + 4), "името на модела е отрязано");
  return b;
}
/* бутонът за нивото: видим без докосване на полето, цял, поне 44×44 px и в екрана */
async function levelButton(scope, name) {
  const b = scope.locator(".nda-c .nda-lv"); await b.waitFor({ state: "visible" });
  assert.match((await b.innerText()).trim(), new RegExp(name + "$"));
  const r = await b.evaluate((e) => { const q = e.getBoundingClientRect(), t = e.querySelector("b"), at = document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2); return { w: q.width, h: q.height, in: q.left >= 0 && q.right <= innerWidth && q.bottom <= innerHeight, whole: t.scrollWidth <= t.clientWidth + 1 || getComputedStyle(t).display === "inline", hit: e.contains(at) }; });
  assert.ok(r.w >= 44 && r.h >= 44, "бутонът за нивото е " + r.w + "×" + r.h); assert.ok(r.in && r.whole && r.hit, JSON.stringify(r));
  return b;
}
/* едно докосване отваря, едно избира */
async function chooseLevel(t, scope, name) {
  await scope.locator(".nda-c .nda-lv").click();
  const l = scope.locator(".nda-lvs"); await l.waitFor({ state: "visible" });
  await l.locator("button", { has: t.page.locator(".t", { hasText: new RegExp("^" + name + "(?![A-Za-z])") }) }).click();
  assert.equal(await scope.locator(".nda-lvs").count(), 0, "списъкът се затваря след избора");
}
async function legacyMenu(t) { await t.win.locator(".nda-skill").evaluate((e) => e.click()); const m = t.win.locator(".nda-menu"); await m.waitFor({ state: "visible" }); await m.locator("[data-fm]").waitFor(); return m; }

const cases = {
  async "нивото на Onyx: едно докосване отваря, едно избира, помни се, тръгва с въпроса; при n8n го няма"(b, size) {
    const t = await open(b, size);
    const btn = await levelButton(t.main, "Basic"); /* по подразбиране; вижда се и когато полето е празно */
    await shot(t, "level-rest");
    await btn.click();
    const l = t.main.locator(".nda-lvs"); await l.waitFor({ state: "visible" });
    assert.deepEqual(await l.locator("button").evaluateAll((x) => x.map((e) => [e.dataset.lv, e.querySelector(".t").firstChild.textContent, e.querySelector("small").textContent])), LEVELS);
    assert.deepEqual(await l.locator("button").evaluateAll((x) => x.map((e) => e.getAttribute("aria-checked"))), ["true", "false", "false", "false"]);
    const box = await l.evaluate((e) => { const q = e.getBoundingClientRect(); return { in: q.left >= 0 && q.right <= innerWidth && q.top >= 0 && q.bottom <= innerHeight, low: Math.min(...[...e.querySelectorAll("button")].map((x) => x.getBoundingClientRect().height)), cut: [...e.querySelectorAll(".t,small")].some((x) => x.scrollWidth > x.clientWidth + 1) }; });
    assert.ok(box.in && box.low >= 44 && !box.cut, JSON.stringify(box));
    await shot(t, "level-open");
    await t.page.keyboard.press("Escape"); assert.equal(await l.count(), 0, "Escape затваря само списъка"); assert.ok(await t.win.isVisible());
    await btn.click(); await t.main.locator(".nda-list, .tg-empty").first().click({ position: { x: 5, y: 5 } }); assert.equal(await l.count(), 0, "докосване встрани затваря");
    for (const [id, name] of [LEVELS[3], LEVELS[0], LEVELS[2]]) {
      await chooseLevel(t, t.main, name); await levelButton(t.main, name);
      assert.equal((await t.prefs()).onyxEffort, id);
      await t.send("Въпрос на " + name); await t.main.locator(".nda-m.a").filter({ hasText: "Отговор от Onyx" }).nth(t.state.calls.length ? t.state.calls.length - 1 : 0).waitFor();
      assert.equal(t.state.calls.at(-1).effort, id); assert.equal(t.state.calls.at(-1).model, "onyx-7.3");
    }
    /* докато се пише, нивото остава до името на модела и двете се виждат цели */
    assert.equal(await (await pickButton(t)).innerText(), ONYX); await levelButton(t.main, "Ultra"); await shot(t, "level-typing");
    /* помни се след ново отваряне */
    await t.page.reload(); await t.page.waitForFunction(() => window.NDAsh?.open); await t.page.evaluate(() => window.NDAsh.open());
    await t.win.waitFor({ state: "visible" }); await levelButton(t.main, "Ultra");
    /* агентите в n8n нямат нива */
    await (await pickButton(t)).click(); await t.win.locator(".tg-dialog .tg-n8n .tg-row").nth(1).click();
    await pickButton(t); assert.ok(await t.main.locator(".nda-c .nda-lv").isHidden());
    await shot(t, "level-n8n");
    await t.send("Здравей"); await t.main.locator(".nda-m.a").filter({ hasText: "Отговор от n8n" }).waitFor();
    assert.equal("effort" in t.state.calls.at(-1), false);
    /* обратно на Onyx – нивото е същото */
    await (await pickButton(t)).click(); await t.win.locator(".tg-dialog .tg-models .tg-row").first().click(); await levelButton(t.main, "Ultra");
    await t.close();
  },
  async "нивото: грешна запазена стойност е Pro; настройките го сменят; чакането на Ultra се казва честно"(b, size) {
    const t = await open(b, size, { prefs: { onyx1: true, model: "", onyxEffort: "мега" } });
    await levelButton(t.main, "Basic");
    await (await pickButton(t)).click(); await t.win.locator(".tg-dialog .tg-more .tg-row").last().click(); await t.win.locator(".nda-set [data-lv]").first().waitFor();
    assert.deepEqual(await t.win.locator(".nda-set [data-lv]").evaluateAll((x) => x.map((e) => [e.dataset.lv, e.classList.contains("on")])), LEVELS.map(([id]) => [id, id === "basic"]));
    await shot(t, "level-settings");
    await t.win.locator('.nda-set [data-lv="ultra"]').click(); await t.win.locator(".nda-set [data-sx]").click();
    await levelButton(t.main, "Ultra");
    let go; const held = new Promise((r) => { go = r; });
    await t.page.route("**/api/assistant", async (route) => { const a = route.request().postDataJSON().action; if (!a || a === "onyx_job_start") await held; await route.fallback(); });
    await t.send("Направи анализ"); await t.main.locator(".nda-m.wait").filter({ hasText: "Мисля на ниво Ultra – може да отнеме до 8 минути" }).waitFor();
    await shot(t, "level-wait"); go();
    await t.main.locator(".nda-m.a").filter({ hasText: "Отговор от Onyx" }).waitFor(); assert.equal(t.state.calls[0].effort, "ultra");
    await t.close();
  },
  async "избор, запазен под предишното име, отваря същия модел без бележка"(b, size) {
    const t = await open(b, size, { prefs: { free1: true, model: EARLIER, crmEngine: "site" }, dot: { profile: { name: "Луна", nick: "", tone: "", instructions: "", model: EARLIER }, threads: [], tasks: [], projects: [] } });
    assert.equal(await (await pickButton(t)).innerText(), ONYX);
    await t.send("Здравей"); await t.main.locator(".nda-m.a").filter({ hasText: "Отговор от Onyx" }).waitFor();
    assert.equal(await t.main.locator(".nda-fb").count(), 0); assert.equal(t.state.calls[0].model, "onyx-7.3");
    await t.win.locator('.tg-bottom [data-view="dot"]').click();
    const box = t.win.locator(".tg-private"); await box.locator(".nda-c textarea").fill("Личен въпрос"); await box.locator(".nda-c .snd").click();
    await box.locator(".nda-m.a").filter({ hasText: "Отговор от Onyx" }).waitFor(); assert.equal(await box.locator(".nda-fb").count(), 0);
    assert.doesNotMatch(await t.page.evaluate(() => document.body.innerText), /лично наш/);
    await t.close();
  },
  async "Dot и временният чат: същото ниво, същият списък"(b, size) {
    const t = await open(b, size, { prefs: { onyx1: true, model: "", onyxEffort: "basic" }, dot: { profile: { name: "Луна", nick: "", tone: "", instructions: "", model: "onyx-7.3" }, threads: [], tasks: [], projects: [] } });
    await t.win.locator('.tg-bottom [data-view="dot"]').click();
    const box = t.win.locator(".tg-private"); await levelButton(box, "Basic");
    await box.locator(".nda-c .nda-lv").click(); await box.locator(".nda-lvs button").nth(3).waitFor(); await shot(t, "level-dot-open"); await t.page.keyboard.press("Escape");
    await chooseLevel(t, box, "UltraCode"); await levelButton(box, "UltraCode"); assert.equal(await t.main.locator(".nda-c .nda-lv b").textContent(), "UltraCode", "едно ниво за всички разговори");
    await box.locator(".nda-c textarea").fill("Личен въпрос"); await levelButton(box, "UltraCode"); await shot(t, "level-dot-typing"); await box.locator(".nda-c .snd").click();
    await box.locator(".nda-m.a").filter({ hasText: "Отговор от Onyx" }).waitFor();
    assert.deepEqual(t.state.calls.map((c) => [c.action, c.effort]), [["dot_chat", "ultracode"]]);
    await t.close();
  },
  async "изборът: само Onyx и петте агента в n8n, пълното име на бутона"(b, size) {
    const t = await open(b, size);
    const pick = await pickButton(t);
    assert.equal(await pick.innerText(), ONYX);
    await shot(t, "composer");
    await pick.click();
    const dlg = t.win.locator(".tg-dialog"); await dlg.locator(".tg-n8n").waitFor();
    assert.deepEqual((await texts(dlg.locator(".tg-options:not(.tg-n8n,.tg-more) .tg-row-text > span"))), [ONYX]);
    assert.equal(await dlg.locator(".tg-n8n .tg-row").count(), 5, "агентите в n8n");
    assert.doesNotMatch(await dlg.innerText(), GONE);
    await shot(t, "models");
    await dlg.locator('[aria-label="Затвори панела"]').click();
    const m = await legacyMenu(t);
    assert.deepEqual(await m.locator("[data-fm]").evaluateAll((l) => l.map((x) => [x.dataset.fm, x.querySelector(".t").firstChild.textContent])), [["onyx-7.3", ONYX]]);
    assert.deepEqual(await m.locator("[data-nm]").evaluateAll((l) => l.map((x) => x.dataset.nm)), AGENTS);
    assert.equal(await m.locator("[data-fm] .nda-frac").count(), 0, "Onyx няма брояч");
    await m.locator('[data-ag="n8n"] .nda-frac').filter({ hasText: "12" }).waitFor();
    assert.doesNotMatch(await m.innerText(), GONE);
    assert.ok(await m.evaluate((e) => e.scrollWidth <= e.clientWidth + 1), "менюто е по-широко от екрана");
    await shot(t, "menu");
    await t.page.keyboard.press("Escape");
    await t.page.evaluate(() => document.querySelector(".nda-gear").click());
    const set = t.win.locator(".nda-set"); await set.waitFor({ state: "attached" });
    await t.page.evaluate(() => { const b = document.querySelector('.nda-set [data-st="model"], .nda-set [data-tab="model"]'); if (b) b.click(); });
    const panel = await set.innerText();
    if (/Агенти n8n/.test(panel)) { assert.match(panel, /Onyx 7\.3/); assert.doesNotMatch(panel, GONE); await shot(t, "settings"); }
    await t.close();
  },
  async "отговорът идва от Onyx и не се брои към никой лимит"(b, size) {
    const t = await open(b, size);
    await t.send("Колко обяви имаме?");
    await t.main.locator(".nda-m.a").filter({ hasText: "Отговор от Onyx" }).waitFor();
    assert.equal(t.state.calls.length, 1); assert.equal(t.state.calls[0].model, "onyx-7.3"); assert.equal(t.state.calls[0].action, "onyx_job_start");
    assert.deepEqual(await t.page.evaluate(() => window.__uses), []);
    assert.equal(await t.main.locator(".nda-fb").count(), 0, "без излишна бележка");
    await t.close();
  },
  async "стар избран модел: започва с Onyx, една бележка само първия път"(b, size) {
    const t = await open(b, size, { prefs: { free1: true, model: "gemini-2.5-pro", crmEngine: "site" } });
    assert.equal(await (await pickButton(t)).innerText(), ONYX);
    await t.send("Здравей"); await t.main.locator(".nda-fb").filter({ hasText: "Избраният преди модел вече не се предлага – отговори " + ONYX }).waitFor();
    await shot(t, "old-model");
    await t.send("Още нещо"); await t.main.locator(".nda-m.a").filter({ hasText: "Отговор от Onyx" }).nth(1).waitFor();
    assert.equal(await t.main.locator(".nda-fb").count(), 1);
    assert.deepEqual(t.state.calls.map((c) => c.model), ["onyx-7.3", "onyx-7.3"]);
    const p = await t.prefs(); assert.equal(p.onyx1, true); assert.equal(p.oldModel, undefined);
    await t.close();
    const c = await open(b, size, { prefs: { free1: true, model: "", crmEngine: "chatgpt" } });
    assert.equal(await (await pickButton(c)).innerText(), ONYX, "„Real ChatGPT“ → Onyx");
    assert.equal((await c.prefs()).crmEngine, "site");
    await c.close();
  },
  async "избраният агент в n8n се запазва"(b, size) {
    for (const prefs of [{ free1: true, model: "", crmEngine: "n8n", n8nModel: "claude" }, { free1: true, model: "n8n", n8nModel: "claude" }]) {
      const t = await open(b, size, { prefs });
      assert.match(await (await pickButton(t)).innerText(), /^n8n · .*Claude/);
      await t.send("Здравей"); await t.main.locator(".nda-m.a").filter({ hasText: "Отговор от n8n" }).waitFor();
      assert.equal(t.state.calls[0].action, "n8n_chat"); assert.equal(t.state.calls[0].model, "claude");
      assert.deepEqual(await t.page.evaluate(() => window.__uses), ["n8n"]);
      assert.equal(await t.main.locator(".nda-fb").count(), 0);
      await t.close();
    }
  },
  async "всяка грешка на Onyx: ясен текст и бутон към агентите в n8n; нищо не се изпраща само"(b, size) {
    const list = [["onyx_offline", 503, true], ["onyx_busy", 503, true], ["onyx_timeout", 504, true], ["onyx_too_long", 503, false], ["onyx_not_configured", 503, false], ["onyx_auth", 503, false]];
    const t = await open(b, size);
    for (const [code, status, again] of list) {
      t.state.reply = () => ({ status, json: { ok: false, code, error: "Съобщение " + code, actions: [] } });
      const before = t.state.calls.length;
      await t.send("Въпрос " + code);
      const m = t.main.locator(".nda-m.a").filter({ hasText: "Съобщение " + code }); await m.locator("[data-n8n]").waitFor();
      assert.equal(await m.locator("[data-retry]").count(), again ? 1 : 0, code);
      assert.equal(t.state.calls.length, before + 1, "без автоматично повторение: " + code);
    }
    /* сървърът не е сигурен дали е записал: казва го и няма бутон, който повтаря */
    t.state.reply = () => ({ status: 503, json: { ok: false, code: "onyx_offline", error: "Onyx 7.3 в момента не е достъпен. Не е ясно дали е изпълнено: създаване (клиент). Проверете в CRM, преди да опитате отново.", actions: [] } });
    await t.send("Запиши друг клиент");
    const unsure = t.main.locator(".nda-m.a").filter({ hasText: "Не е ясно дали е изпълнено" }); await unsure.waitFor();
    assert.equal(await unsure.locator("[data-retry]").count(), 0); assert.equal(await unsure.locator("[data-n8n]").count(), 1);
    /* вече изпълнено действие: показва се и няма бутон, който го повтаря */
    t.state.reply = () => ({ status: 504, json: { ok: false, code: "onyx_timeout", error: "Onyx 7.3 не отговори навреме.", actions: ["create_client: Иван"] } });
    await t.send("Запиши клиент");
    const done = t.main.locator(".nda-m.a").filter({ hasText: "create_client: Иван" }); await done.waitFor();
    assert.equal(await done.locator("[data-retry]").count(), 0);
    await shot(t, "error");
    const calls = t.state.calls.length;
    await done.locator("[data-n8n]").click();
    const menu = t.win.locator(".nda-menu"); await menu.waitFor({ state: "visible" });
    assert.equal(await menu.locator("[data-nm]").count(), 5);
    await shot(t, "error-n8n");
    await menu.locator('[data-nm="gpt"]').click();
    assert.equal(await t.main.locator(".nda-c textarea").inputValue(), "Запиши клиент", "въпросът се връща в полето");
    assert.equal(t.state.calls.length, calls, "изпраща го служителят");
    t.state.reply = null;
    await t.main.locator(".nda-c .snd").click(); await t.main.locator(".nda-m.a").filter({ hasText: "Отговор от n8n" }).waitFor();
    assert.equal(t.state.calls.at(-1).model, "gpt");
    await t.close();
  },
  async "Onyx не е настроен: пише се в менюто, n8n работи"(b, size) {
    const t = await open(b, size, { configured: false });
    const m = await legacyMenu(t);
    await m.locator("[data-fm] small").filter({ hasText: "още не е настроен" }).waitFor();
    assert.equal(await m.locator("[data-fm]").count(), 1);
    await shot(t, "not-configured");
    await m.locator('[data-nm="groq"]').click();
    await t.send("Здравей"); await t.main.locator(".nda-m.a").filter({ hasText: "Отговор от n8n" }).waitFor();
    await t.close();
  },
  async "n8n не приема задачата → Onyx отговаря и го казва; при изтекло време и прекъсване нищо не се повтаря"(b, size) {
    const t = await open(b, size, { prefs: { free1: true, onyx1: true, model: "", crmEngine: "n8n", n8nModel: "groq" } });
    t.state.reply = (body) => body.action === "n8n_chat" ? { status: 502, json: { ok: false, error: "n8n върна HTTP 500", n8nDown: true } } : null;
    await t.send("Здравей");
    await t.main.locator(".nda-fb").filter({ hasText: "Агентът в n8n не отговори – отговори " + ONYX }).waitFor();
    assert.deepEqual(t.state.calls.map((c) => c.action || c.model), ["n8n_chat", "onyx_job_start"]);
    assert.deepEqual(await t.page.evaluate(() => window.__uses), [], "отговорът от Onyx не се брои към n8n");
    await shot(t, "n8n-down");
    /* и двете не отговарят */
    t.state.reply = (body) => body.action === "n8n_chat" ? { status: 502, json: { ok: false, error: "x", n8nDown: true } } : { status: 503, json: { ok: false, code: "onyx_offline", error: "Onyx 7.3 в момента не е достъпен.", actions: [] } };
    await t.send("Втори"); await t.main.locator(".nda-m.a").filter({ hasText: "Агентът в n8n не отговори. Onyx 7.3 в момента не е достъпен." }).waitFor();
    for (const [name, r] of [["изтекло време", { status: 504, json: { ok: false, error: "Агентът в n8n не отговори навреме. Ако вече е започнал действие, то може да е изпълнено – проверете в CRM.", n8nDown: false } }], ["прекъсване", "drop"]]) {
      const n = t.state.calls.length; t.state.reply = () => r;
      await t.send("Запиши оглед " + name);
      const m = t.main.locator(".nda-m").last(); await m.filter({ hasText: "проверете в CRM" }).waitFor();
      assert.equal((await m.innerText()).match(/в CRM/g).length, 1, "предупреждението е веднъж");
      assert.equal(t.state.calls.length, n + 1, name + ": не се повтаря");
    }
    await t.close();
  },
  async "Dot: стар модел в профила, бележка, грешка и пътят към n8n"(b, size) {
    const t = await open(b, size, { dot: { profile: { name: "Луна", nick: "", tone: "", instructions: "", model: "gpt-5" }, threads: [], tasks: [], projects: [] } });
    await t.win.locator('.tg-bottom [data-view="dot"]').click();
    const box = t.win.locator(".tg-private"); await box.locator(".nda-c textarea").waitFor({ state: "visible" });
    const send = async (x) => { await box.locator(".nda-c textarea").fill(x); await box.locator(".nda-c .snd").click(); };
    assert.equal(await (await pickButton(t, box)).innerText(), ONYX);
    await send("Личен въпрос"); await box.locator(".nda-fb").filter({ hasText: "Избраният преди модел" }).waitFor();
    await send("Втори личен въпрос"); await box.locator(".nda-m.a").filter({ hasText: "Отговор от Onyx" }).nth(1).waitFor();
    assert.equal(await box.locator(".nda-fb").count(), 1);
    assert.deepEqual(t.state.calls.map((c) => [c.action, c.model]), [["dot_chat", "onyx-7.3"], ["dot_chat", "onyx-7.3"]]);
    t.state.reply = () => ({ status: 503, json: { ok: false, code: "onyx_offline", error: "Onyx 7.3 в момента не е достъпен." } });
    await send("Трети личен въпрос"); const m = box.locator(".nda-m.bot").filter({ hasText: "не е достъпен" }); await m.waitFor();
    await shot(t, "dot-error");
    await m.locator("[data-n8n]").click();
    const dlg = t.win.locator(".tg-dialog"); await dlg.locator(".tg-n8n .tg-row").nth(4).waitFor();
    assert.equal(await t.main.locator(".nda-c textarea").inputValue(), "", "личният текст не отива в общия чат");
    await dlg.locator(".tg-n8n .tg-row").nth(3).click();
    assert.match(await (await pickButton(t)).innerText(), /^n8n · /);
    assert.equal(t.state.calls.length, 3);
    await t.close();
  }
};

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
  let bad = 0;
  const only = process.env.ONLY || "";
  for (const size of [[390, 844], [1440, 900]]) for (const [name, run] of Object.entries(cases)) {
    if (only && !name.includes(only)) continue;
    try { await run(browser, size); console.log("ok   " + size.join("×") + " " + name); }
    catch (e) { bad++; console.log("FAIL " + size.join("×") + " " + name + "\n" + String(e.stack || e).slice(0, 1500)); }
  }
  await browser.close();
  if (bad) { console.log(bad + " неуспешни"); process.exit(1); }
})();
