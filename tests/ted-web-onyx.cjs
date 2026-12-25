// CHROMIUM_PATH=/path/to/chrome node tests/ted-web-onyx.cjs
// TED_SHOTS=/папка записва снимки. Без външни услуги: браузърът е офлайн, а сайтът и входът са заместени.
// Сглобеният уеб Тед (mobile/ted): в менюто са само „Onyx 7.3“ и петте агента от n8n, каквото и да върне сървърът; старият избор, грешките на Onyx и четирите допълнителни скрипта на страницата.
"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");
const root = path.resolve(__dirname, ".."), web = path.join(root, "mobile", "ted");
const site = "https://imotinadezhda.bg", base = "https://hyvwfsmjbaynozceookv.supabase.co";
const ONYX = "Onyx 7.3", OWN = { id: "onyx-7.3", name: ONYX, note: "нашият модел", provider: "onyx", vision: true, pdf: true };
const AGENTS = [["groq-llama", "Groq Qwen 3.8"], ["groq", "Groq GPT-OSS 120B"], ["gemini", "Gemini"], ["gpt", "ChatGPT"], ["claude", "Claude"]].map(([id, name]) => ({ id: "n8n:" + id, name, note: "безплатен", provider: "n8n", vision: true, pdf: true }));
const OLD = [{ id: "gemini-old", name: "Стар Gemini", provider: "gemini" }, { id: "oai:gpt-x", name: "GPT X", provider: "openai_key" }, { id: "ant:claude-x", name: "Claude X", provider: "anthropic_key" }];
const GONE = /Real GPT|Real Claude|Стар Gemini|GPT X|Claude X|По подразбиране|Вашите акаунти|Свържи/;
const uid = "11111111-2222-4333-8444-555555555551";
const part = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const jwt = part({ alg: "none" }) + "." + part({ sub: uid, email: "broker@example.test", exp: Math.floor(Date.now() / 1000) + 7200 }) + ".x";

async function open(browser, size, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: size[0], height: size[1] }, offline: true, serviceWorkers: "block", isMobile: size[0] < 1024, hasTouch: size[0] < 1024, reducedMotion: "reduce" });
  const state = { chats: [], errors: [], loaded: new Set() };
  await ctx.addInitScript((s) => { if (s && !localStorage.getItem("ted-web:settings")) localStorage.setItem("ted-web:settings", JSON.stringify(s)); }, opts.settings || null);
  await ctx.route("**/*", (route) => {
    const req = route.request(), url = new URL(req.url()), json = (o, status = 200) => route.fulfill({ status, json: o, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" } });
    if (url.origin === base) {
      if (req.method() === "OPTIONS") return json({});
      if (url.pathname.endsWith("/nd_is_staff")) return json(true);
      if (url.pathname === "/auth/v1/user") return json({ id: uid, email: "broker@example.test", user_metadata: { full_name: "Тестов Брокер" } });
      return json([]);
    }
    if (url.origin !== site) return route.abort();
    if (url.pathname === "/api/register") return json({ ok: true, access_token: jwt, refresh_token: "test-refresh" });
    if (url.pathname === "/api/assistant" && req.method() === "POST") {
      const b = req.postDataJSON();
      if (b.action === "models") return json({ ok: true, models: (opts.off ? [] : [OWN]).concat(OLD), n8n: true, n8n_models: AGENTS, modes: [], keys: { openai: "connected", anthropic: "connected" }, ...(opts.off ? { onyx: { configured: false, message: "Onyx 7.3 още не е настроен на сървъра – изберете агент от групата „Агенти n8n“." } } : {}) });
      if (b.action === "runtime_start") return json({ ok: true, fallback: true });
      if (b.action) return json({ ok: true, items: [], messages: [], approvals: [] });
      state.chats.push(b);
      const n8n = /^n8n:/.test(b.model || "");
      if (opts.fail && !n8n) return json({ ok: false, code: opts.fail, error: "Onyx 7.3 в момента не е достъпен – опитайте след малко или изберете агент от групата „Агенти n8n“.", actions: [] }, 503);
      return json({ ok: true, text: n8n ? "Отговор от n8n" : "Отговор от Onyx", actions: [], staff: true, model: n8n ? b.model : "onyx-7.3", model_name: n8n ? "Тед (n8n) · Groq Qwen 3.8" : ONYX });
    }
    if (url.pathname.startsWith("/api/")) return json({ ok: true, tools: [], items: [], cases: [], results: [] });
    const p = path.resolve(root, "." + (url.pathname.endsWith("/") ? url.pathname + "index.html" : url.pathname));
    if (!p.startsWith(web + path.sep) || !fs.existsSync(p)) return route.fulfill({ status: 404 });
    state.loaded.add(path.basename(p));
    return route.fulfill({ path: p });
  });
  const page = await ctx.newPage(); page.setDefaultTimeout(9000);
  page.on("pageerror", (e) => state.errors.push(e.message));
  await page.goto(site + "/mobile/ted/");
  await page.fill("#lg-id", "broker@example.test"); await page.fill("#lg-pw", "test-only"); await page.click(".login-btn");
  await page.locator(".home h1").waitFor();
  const pop = page.locator(".pop.pop-lvl"), pick = page.getByTestId("model-btn");
  return { page, state, pop, pick,
    send: async (text) => { await page.fill("#composer", text); await page.keyboard.press("Enter"); },
    /* на телефона бутонът се показва, щом има текст в полето */
    menu: async (text = "Здравей") => { await page.fill("#composer", text); await pick.waitFor({ state: "visible" }); await pick.click(); await pop.waitFor(); },
    close: async () => { assert.deepEqual(state.errors, [], "грешки в страницата"); await ctx.close(); } };
}
const shot = async (t, name, size) => { if (process.env.TED_SHOTS) { fs.mkdirSync(process.env.TED_SHOTS, { recursive: true }); await t.page.waitForTimeout(400); await t.page.screenshot({ path: path.join(process.env.TED_SHOTS, "web-" + name + "-" + size[0] + ".png") }); } };
const title = (s) => s.split("\n").map((x) => x.trim()).find((x) => /[A-Za-zА-Яа-я]/.test(x));

const cases = {
  "само Onyx и петте агента; името се вижда цялото": async (browser, size) => {
    const t = await open(browser, size);
    for (const f of ["memory-panel.js", "cloud-computer.js", "subagents.js", "device-bridge.js"]) assert.ok(t.state.loaded.has(f), "липсва " + f);
    await t.menu();
    await t.pop.getByRole("menuitem", { name: /Groq Qwen/ }).waitFor();
    assert.deepEqual((await t.pop.getByRole("menuitem").allInnerTexts()).map(title), [ONYX, "Агенти n8n", ...AGENTS.map((a) => a.name)]);
    assert.doesNotMatch(await t.pop.innerText(), GONE);
    assert.ok(await t.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "страницата се плъзга настрани");
    await shot(t, "menu", size);
    await t.page.keyboard.press("Escape"); await t.pop.waitFor({ state: "detached" });
    assert.equal((await t.pick.innerText()).trim(), ONYX);
    assert.ok(await t.pick.evaluate((b) => [b, ...b.querySelectorAll("*")].every((x) => x.scrollWidth <= x.clientWidth + 1 || getComputedStyle(x).display === "inline") && b.getBoundingClientRect().right <= innerWidth), "името е отрязано");
    await shot(t, "composer", size);
    await t.send("Здравей"); await t.page.getByText("Отговор от Onyx").waitFor();
    assert.ok(!t.state.chats[0].model || t.state.chats[0].model === "onyx-7.3");
    await shot(t, "answer", size);
    await t.close();
  },
  "нивото на Onyx: едно докосване отваря, едно избира, помни се и тръгва с въпроса": async (browser, size) => {
    const t = await open(browser, size, { settings: { engine: "server", model: "Onyx 7.3 (стар надпис)", onyxEffort: "max" } });
    const btn = t.page.getByTestId("level-btn"), pop = t.page.locator(".pop.pop-levels");
    await btn.waitFor(); assert.equal((await btn.innerText()).trim(), "Pro"); // непозната стойност е Pro
    const box = await btn.boundingBox(); assert.ok(box.width >= 44 && box.height >= 44, JSON.stringify(box));
    await btn.click(); await pop.waitFor();
    assert.deepEqual((await pop.getByRole("menuitem").allInnerTexts()).map((x) => x.split("\n").map((y) => y.trim()).filter(Boolean)), [["Basic", "бързи отговори"], ["Pro", "за всеки ден"], ["Ultra", "дълбок анализ и проверка"], ["UltraCode", "код, проверен преди да го видиш"]]);
    await shot(t, "levels", size);
    await pop.getByRole("menuitem", { name: /дълбок анализ/ }).click(); await pop.waitFor({ state: "detached" });
    assert.equal((await btn.innerText()).trim(), "Ultra");
    await t.send("Здравей"); await t.page.getByText("Отговор от Onyx").waitFor();
    assert.equal(t.state.chats[0].effort, "ultra"); assert.equal(await t.page.getByText("вече не се предлага").count(), 0);
    assert.equal(await t.page.evaluate(() => JSON.parse(localStorage.getItem("ted-web:settings")).onyxEffort), "ultra");
    await t.menu(); await t.pop.getByRole("menuitem", { name: /Groq Qwen/ }).click();
    await btn.waitFor({ state: "detached" });
    await t.send("Здравей"); await t.page.getByText("Отговор от n8n").waitFor();
    assert.ok(!("effort" in t.state.chats[1]));
    await t.close();
  },
  "старият избор минава към Onyx с една бележка; агентът от n8n остава": async (browser, size) => {
    for (const settings of [{ engine: "server", model: "oai:gpt-x" }, { engine: "realgpt", model: "", rgModel: "x" }]) {
      const t = await open(browser, size, { settings });
      await t.page.getByText("Избраният преди модел вече не се предлага – отговаря " + ONYX + ".").first().waitFor();
      await t.send("Здравей"); await t.page.getByText("Отговор от Onyx").waitFor();
      assert.ok(!t.state.chats[0].model);
      const saved = await t.page.evaluate(() => JSON.parse(localStorage.getItem("ted-web:settings")));
      assert.equal(saved.engine, "server"); assert.equal(saved.model, "");
      await t.close();
    }
    const t = await open(browser, size, { settings: { engine: "server", model: "n8n:groq-llama" } });
    await t.send("Здравей"); await t.page.getByText("Отговор от n8n").waitFor();
    assert.equal(t.state.chats[0].model, "n8n:groq-llama");
    assert.equal(await t.page.getByText("вече не се предлага").count(), 0);
    await t.close();
  },
  "Onyx не отговаря: ясен текст, бутон за агент от n8n, без самоволен друг модел": async (browser, size) => {
    const t = await open(browser, size, { fail: "onyx_offline" });
    await t.send("Какво имам утре?");
    const err = t.page.getByTestId("error-banner"); await err.waitFor();
    assert.match(await err.innerText(), /Onyx 7\.3 в момента не е достъпен/);
    assert.equal(t.state.chats.length, 1);
    await shot(t, "offline", size);
    await err.getByTestId("pick-n8n").click();
    await t.pop.getByRole("menuitem", { name: /Groq Qwen/ }).click();
    await err.getByRole("button", { name: "Опитай отново" }).click();
    await t.page.getByText("Отговор от n8n").waitFor();
    assert.equal(t.state.chats.length, 2); assert.equal(t.state.chats[1].model, "n8n:groq-llama");
    await t.close();
  },
  "Onyx не е настроен: редът го казва, агентите работят": async (browser, size) => {
    const t = await open(browser, size, { off: true });
    await t.menu();
    await t.pop.getByRole("menuitem", { name: /Groq Qwen/ }).waitFor();
    assert.match(await t.pop.getByRole("menuitem", { name: /Onyx 7\.3/ }).innerText(), /още не е настроен на сървъра/);
    await shot(t, "not-configured", size);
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
