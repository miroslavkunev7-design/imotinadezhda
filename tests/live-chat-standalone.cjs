// CHROMIUM_PATH=/usr/bin/google-chrome node tests/live-chat-standalone.cjs
"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");

const root = path.resolve(__dirname, "..");
const site = "https://imotinadezhda.bg";
const cloud = "https://bxtxygakafwusstpptkg.supabase.co";
const uid = "11111111-2222-4333-8444-555555555551";
const OUT = process.env.LG49_SHOTS || "/opt/cursor/artifacts/lg49-standalone";

function mime(file) {
  if (file.endsWith(".html")) return "text/html; charset=utf-8";
  if (file.endsWith(".css")) return "text/css; charset=utf-8";
  if (file.endsWith(".js") || file.endsWith(".mjs")) return "text/javascript; charset=utf-8";
  if (file.endsWith(".json") || file.endsWith(".webmanifest")) return "application/json";
  if (file.endsWith(".webp")) return "image/webp";
  if (file.endsWith(".png")) return "image/png";
  if (file.endsWith(".svg")) return "image/svg+xml";
  return "application/octet-stream";
}

async function open(browser, size) {
  const ctx = await browser.newContext({
    viewport: { width: size[0], height: size[1] },
    serviceWorkers: "block",
    isMobile: size[0] < 1024,
    hasTouch: size[0] < 1024
  });
  const errors = [];
  await ctx.addInitScript((id) => {
    const session = { access_token: "staff-token", refresh_token: "refresh", expires_at: Math.floor(Date.now() / 1000) + 7200, user: { id, email: "broker@example.test" } };
    localStorage.setItem("nd-crm-auth", JSON.stringify(session));
  }, uid);
  await ctx.route("**/*", (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const json = (o, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(o), headers: { "access-control-allow-origin": "*" } });
    if (url.origin === cloud) {
      if (url.pathname === "/auth/v1/user") return json({ id: uid, email: "broker@example.test" });
      if (url.pathname.endsWith("/nd_is_staff")) return json(true);
      if (url.pathname.includes("/auth/v1/")) return json({ access_token: "staff-token", refresh_token: "refresh", expires_in: 7200, user: { id: uid, email: "broker@example.test" } });
      return json([]);
    }
    if (url.origin !== site) return route.abort();
    if (url.pathname === "/api/assistant") {
      const body = req.postDataJSON() || {};
      if (body.action === "public_config") return json({ ok: true, supabaseUrl: cloud, supabaseAnonKey: "public-anon" });
      if (body.action) return json({ ok: true, items: [], messages: [], agents: [] });
      return json({ ok: true, text: "Готово.", actions: [], staff: true, model: "onyx-7.3", model_name: "Onyx 7.3" });
    }
    if (url.pathname === "/api/agents") return json({ ok: true, agents: [{ id: "dot-1", name: "Преводач", avatar_shape: "droplet", avatar_color: "#0C48FF", link_all: false, teammate_ids: [], hidden: false }] });
    if (url.pathname.startsWith("/api/")) return json({ ok: true, items: [], tools: [] });
    const rel = url.pathname.endsWith("/") ? url.pathname + "index.html" : url.pathname;
    const file = path.resolve(root, "." + rel);
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return route.fulfill({ status: 404, body: "missing" });
    return route.fulfill({ status: 200, contentType: mime(file), body: fs.readFileSync(file) });
  });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(site + "/mobile/ted/");
  await page.locator(".nda-win").waitFor({ timeout: 15000 });
  return { page, ctx, errors };
}

(async () => {
  const html = fs.readFileSync(path.join(root, "mobile/ted/index.html"), "utf8");
  const sub = fs.readFileSync(path.join(root, "mobile/ted/subagents.js"), "utf8");
  assert.match(html, /DeepShark/);
  assert.doesNotMatch(html, /Тед/);
  assert.match(html, /ash\.js\?v=27chatgpt27-lg49/);
  assert.match(html, /bxtxygakafwusstpptkg\.supabase\.co/);
  assert.doesNotMatch(html, /169-58-15-6/);
  assert.doesNotMatch(sub, /#fffdf9/);
  assert.match(fs.readFileSync(path.join(root, "mobile/crm/crm-data.js"), "utf8"), /bxtxygakafwusstpptkg\.supabase\.co/);
  assert.doesNotMatch(fs.readFileSync(path.join(root, "api/_supabase-env.js"), "utf8"), /169-58-15-6/);

  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || "/usr/bin/google-chrome", args: ["--no-sandbox"] });
  fs.mkdirSync(OUT, { recursive: true });
  for (const size of [[390, 844], [1280, 800]]) {
    const t = await open(browser, size);
    const text = await t.page.locator("body").innerText();
    assert.doesNotMatch(text, /Тед/);
    assert.equal(await t.page.locator("#fffdf9").count(), 0);
    const cream = await t.page.evaluate(() => [...document.querySelectorAll("*")].some((el) => getComputedStyle(el).backgroundColor === "rgb(255, 253, 249)"));
    assert.equal(cream, false, "cream panel");
    const box = await t.page.locator(".nda-win").boundingBox();
    assert.ok(box && box.width >= size[0] - 2 && box.height >= size[1] - 2, "chat is not fullscreen at " + size.join("x"));
    await t.page.screenshot({ path: path.join(OUT, "standalone-" + size[0] + ".png"), fullPage: true });
    const dock = t.page.locator(".nda-tabdock [data-tab='dot']");
    if (await dock.count() && await dock.first().isVisible()) await dock.first().click();
    else {
      if (!(await t.page.locator(".nda-side").first().isVisible().catch(() => false))) {
        await t.page.locator("[data-gpt-menu]").click({ force: true }).catch(() => {});
      }
      await t.page.locator('.nda-side [data-act="dot"]').click({ force: true });
    }
    await t.page.waitForSelector(".nda-mydots h1", { timeout: 8000 });
    await t.page.getByRole("button", { name: "Нова графа" }).waitFor();
    await t.page.screenshot({ path: path.join(OUT, "dots-" + size[0] + ".png"), fullPage: true });
    await t.page.locator(".nda-mydots-row").first().click();
    await t.page.locator("[data-dot-settings]").click();
    await t.page.getByRole("button", { name: "Изтрий DOT" }).waitFor();
    await t.page.locator("[data-peer-link], .nda-dot-set-card").first().waitFor();
    await t.page.screenshot({ path: path.join(OUT, "dot-settings-" + size[0] + ".png"), fullPage: true });
    assert.deepEqual(t.errors, [], t.errors.join("\n"));
    await t.ctx.close();
  }
  await browser.close();
  console.log("live-chat-standalone ok");
})().catch((e) => { console.error(e); process.exit(1); });
