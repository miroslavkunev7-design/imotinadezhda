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
const OUT = process.env.LG50_SHOTS || "/opt/cursor/artifacts/lg50-standalone";
let PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
try {
  const villa = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="640" height="420"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1b4f9c"/><stop offset="1" stop-color="#f0a15a"/></linearGradient></defs><rect width="640" height="420" fill="url(#g)"/><polygon points="160,170 320,60 480,170" fill="#8b3a2a"/><rect x="180" y="160" width="280" height="180" fill="#f4efe6"/><rect x="292" y="230" width="56" height="110" fill="#6b3f2a"/></svg>');
  PNG = require("sharp")(villa).png().toBuffer();
} catch (e) {}
let PNG_B64 = "";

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

async function open(browser, size, opts = {}) {
  const ctx = await browser.newContext({
    viewport: { width: size[0], height: size[1] },
    serviceWorkers: "block",
    isMobile: size[0] < 1024,
    hasTouch: size[0] < 1024
  });
  const errors = [];
  const missing = [];
  const jobs = new Map();
  if (!opts.guest) {
    await ctx.addInitScript((id) => {
      const session = { access_token: "staff-token", refresh_token: "refresh", expires_at: Math.floor(Date.now() / 1000) + 7200, user: { id, email: "broker@example.test" } };
      localStorage.setItem("nd-crm-auth", JSON.stringify(session));
    }, uid);
  }
  await ctx.route("**/*", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const json = (o, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(o), headers: { "access-control-allow-origin": "*" } });
    if (url.origin === cloud) {
      if (opts.guest) return json({ error: "no session" }, 401);
      if (url.pathname === "/auth/v1/user") return json({ id: uid, email: "broker@example.test" });
      if (url.pathname.endsWith("/nd_is_staff")) return json(true);
      if (url.pathname.includes("/auth/v1/")) return json({ access_token: "staff-token", refresh_token: "refresh", expires_in: 7200, user: { id: uid, email: "broker@example.test" } });
      return json([]);
    }
    if (url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com") return route.continue();
    if (url.origin !== site) return route.abort();
    if (url.pathname === "/api/assistant") {
      const body = req.postDataJSON() || {};
      if (body.action === "public_config") return json({ ok: true, supabaseUrl: cloud, supabaseAnonKey: "public-anon" });
      if (body.action === "models") return json({ ok: true, models: [{ id: "onyx-7.3", name: "Onyx 7.3", provider: "onyx", vision: true, pdf: true }], modes: [], n8n_models: [], keys: { openai: "off", anthropic: "off" } });
      if (body.action === "onyx_job_start") {
        const last = Array.isArray(body.messages) ? body.messages[body.messages.length - 1] : {};
        jobs.set("job-1", String((last && last.text) || ""));
        return json({ ok: true, jobId: "job-1", turn: "t1", status: "running" });
      }
      if (body.action === "onyx_job_status") {
        await new Promise((ok) => setTimeout(ok, 2200));
        const q = jobs.get(body.jobId) || "";
        if (/създай изображение|направи изображение|редактирай/i.test(q)) {
          return json({ ok: true, status: "done", text: "Готово изображение.", images: [{ mime: "image/png", name: "gen.png", data: PNG_B64 }], actions: [], staff: true });
        }
        if (/направи pdf|превед|docx|xlsx|pptx/i.test(q)) {
          return json({ ok: true, status: "done", text: "Готов файл.", files: [{ mime: "application/pdf", name: "prevod.pdf", url: "https://imotinadezhda.bg/prevod.pdf" }], actions: [], staff: true });
        }
        return json({ ok: true, status: "done", text: "Готово.", actions: ["reports.summary", "documents.translate"], staff: true, model: "onyx-7.3", model_name: "Onyx 7.3" });
      }
      if (body.action) return json({ ok: true, items: [], messages: [], agents: [] });
      return json({ ok: true, text: "Готово.", actions: [], staff: true, model: "onyx-7.3", model_name: "Onyx 7.3" });
    }
    if (url.pathname === "/api/agents") return json({ ok: true, agents: [{ id: "dot-1", name: "Преводач", avatar_shape: "droplet", avatar_color: "#0C48FF", link_all: false, teammate_ids: [], hidden: false }] });
    if (url.pathname.startsWith("/api/")) return json({ ok: true, items: [], tools: [] });
    if (url.pathname === "/prevod.pdf") return route.fulfill({ status: 200, contentType: "application/pdf", body: "%PDF-1.4 mock" });
    const rel = url.pathname.endsWith("/") ? url.pathname + "index.html" : url.pathname;
    const file = path.resolve(root, "." + rel);
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      missing.push(url.pathname);
      return route.fulfill({ status: 404, body: "missing" });
    }
    return route.fulfill({ status: 200, contentType: mime(file), body: fs.readFileSync(file) });
  });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (msg) => {
    const text = msg.text();
    if (/Content Security Policy|CSP/i.test(text)) errors.push(text);
  });
  await page.goto(site + "/mobile/ted/");
  if (opts.guest) await page.locator(".nd-auth img").waitFor({ timeout: 15000 });
  else await page.locator(".nda-win").waitFor({ timeout: 15000 });
  return { page, ctx, errors, missing };
}

async function attachAndSend(page, file, text) {
  await page.locator(".nda-c .att").click();
  const upload = page.getByRole("button", { name: /Качи снимки и файлове/ });
  await upload.waitFor({ timeout: 8000 });
  const chooserWait = page.waitForEvent("filechooser");
  await upload.click();
  const chooser = await chooserWait;
  await chooser.setFiles(file);
  await page.locator(".nda-c textarea").fill(text);
  await page.locator(".nda-c .snd").click();
}

(async () => {
  PNG = await Promise.resolve(PNG);
  PNG_B64 = PNG.toString("base64");
  const html = fs.readFileSync(path.join(root, "mobile/ted/index.html"), "utf8");
  const sub = fs.readFileSync(path.join(root, "mobile/ted/subagents.js"), "utf8");
  assert.match(html, /DeepShark/);
  assert.doesNotMatch(html, /Тед/);
  assert.match(html, /ash\.js\?v=27chatgpt27-lg52/);
  const gptSrc = fs.readFileSync(path.join(root, "mobile/ted-chatgpt.mjs"), "utf8");
  assert.match(gptSrc, /data-act="dot"[\s\S]{0,420}rect x="4.3" y="5.5" width="15.4" height="14.1" rx="6.3"/);
  assert.doesNotMatch(gptSrc, /data-act="dot"[\s\S]{0,280}circle cx="12" cy="12" r="8"/);
  assert.match(html, /robot-head-128-alpha\.webp/);
  assert.match(html, /robot-head-256-alpha\.webp/);
  assert.doesNotMatch(html, /assets\/dot\/sapphire\/robot-head/);
  assert.match(html, /fonts\.googleapis\.com/);
  assert.match(html, /fonts\.gstatic\.com/);
  assert.ok(fs.existsSync(path.join(root, "mobile/ted/assets/logo-v2.png")));
  assert.ok(fs.existsSync(path.join(root, "mobile/assets/dot/robot-head-128-alpha.webp")));
  assert.ok(fs.existsSync(path.join(root, "mobile/assets/dot/robot-head-256-alpha.webp")));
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
    await t.page.locator(".nda-c textarea").waitFor({ timeout: 8000 });
    assert.equal(await t.page.locator(".nda-c .att").count(), 1, "composer attach button missing at " + size.join("x"));
    assert.equal(await t.page.locator(".nda-c .snd, .nda-c .mic").count() > 0, true, "composer send/voice missing at " + size.join("x"));
    const composerBox = await t.page.locator(".nda-c").boundingBox();
    assert.ok(composerBox && composerBox.height >= 36 && composerBox.y + composerBox.height <= size[1] + 2, "composer is not visible at " + size.join("x"));
    await t.page.locator("[data-act='new']").first().click({ force: true }).catch(() => {});
    await t.page.locator(".nda-c textarea").waitFor({ timeout: 8000 });
    await t.page.locator(".nda-tip").first().click();
    assert.ok((await t.page.locator(".nda-c textarea").inputValue()).length > 0, "suggestion chip did not fill composer");
    await t.page.locator(".nda-c textarea").fill("");
    await t.page.locator(".nda-c .att").click();
    const uploadPreview = t.page.getByRole("button", { name: /Качи снимки и файлове/ });
    await uploadPreview.waitFor({ timeout: 8000 });
    const previewChooserWait = t.page.waitForEvent("filechooser");
    await uploadPreview.click();
    const previewChooser = await previewChooserWait;
    await previewChooser.setFiles({ name: "test-doc-en.png", mimeType: "image/png", buffer: PNG });
    const previewImg = t.page.locator(".nda-files .ted-file img");
    await previewImg.waitFor({ timeout: 8000 });
    const previewBox = await previewImg.boundingBox();
    assert.ok(previewBox && previewBox.width <= 72 && previewBox.height <= 72, "pre-send preview is oversized at " + size.join("x") + ": " + JSON.stringify(previewBox));
    assert.equal(await t.page.locator(".nda-files .ted-file-x").count(), 1, "pre-send remove button missing");
    await t.page.locator(".nda-files .ted-file-x").click();
    await attachAndSend(t.page, { name: "villa.png", mimeType: "image/png", buffer: PNG }, "Какво има на снимката?");
    await t.page.locator(".nda-m.u .nda-user-thumb").waitFor({ timeout: 8000 });
    assert.equal(await t.page.locator(".nda-gen").count(), 0, "photo analysis should not show generating shimmer");
    assert.doesNotMatch(await t.page.locator(".nda-m.u").last().innerText(), /📎/);
    await t.page.locator(".nda-m.u .nda-user-pic").click();
    await t.page.locator(".ted-image-view img").waitFor({ timeout: 4000 });
    await t.page.locator(".ted-image-view .nda-x").click();
    await t.page.locator(".nda-m.wait").waitFor({ state: "detached", timeout: 10000 });
    const replyText = await t.page.locator(".nda-m.a").last().innerText();
    assert.doesNotMatch(replyText, /reports\.summary|documents\.translate|crm\./);
    assert.match(replyText, /Обобщена справка|Превод на документ|Готово/);
    await attachAndSend(t.page, { name: "oferta.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 test") }, "Прегледай файла");
    await t.page.locator(".nda-m.u .nda-user-file").waitFor({ timeout: 8000 });
    assert.match(await t.page.locator(".nda-m.u .nda-user-file").last().innerText(), /oferta\.pdf/);
    assert.match(await t.page.locator(".nda-m.u .nda-user-file").last().innerText(), /PDF/);
    await t.page.locator(".nda-m.wait").waitFor({ state: "detached", timeout: 10000 });
    await t.page.locator(".nda-c textarea").fill("Създай изображение на вила");
    const imageGen = t.page.locator(".nda-gen-image").waitFor({ timeout: 8000 });
    await t.page.locator(".nda-c .snd").click();
    await imageGen;
    assert.match(await t.page.locator(".nda-gen-image").innerText(), /Изготвяне на изображение/);
    await t.page.locator(".nda-m.a .nda-pic, .nda-m.a img.nda-img, .nda-m.a .ted-chat-img").first().waitFor({ timeout: 10000 });
    await t.page.locator(".nda-c textarea").fill("Направи PDF от документа");
    const fileGen = t.page.locator(".nda-gen-file").waitFor({ timeout: 8000 });
    await t.page.locator(".nda-c .snd").click();
    await fileGen;
    assert.match(await t.page.locator(".nda-gen-file").innerText(), /Изготвяне на файл/);
    await t.page.locator(".nda-m.a .nda-file, .nda-m.a a[href*='prevod.pdf']").first().waitFor({ timeout: 10000 });
    assert.equal(t.missing.filter((p) => /logo-v2|robot-head|sapphire/.test(p)).length, 0, t.missing.join(", "));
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
    assert.equal(await t.page.locator(".nda-h").first().isVisible(), true, "DOT hub hid the shared header");
    assert.equal(await t.page.locator(".nda-c textarea").first().isVisible(), true, "DOT hub hid the shared composer");
    assert.match(await t.page.locator(".nda-h .nda-t b").innerText(), /DeepShark/);
    await t.page.screenshot({ path: path.join(OUT, "dots-" + size[0] + ".png"), fullPage: true });
    await t.page.locator(".nda-mydots-row").first().click();
    await t.page.locator(".nda-c textarea").waitFor({ timeout: 8000 });
    assert.equal(await t.page.locator(".nda-h").first().isVisible(), true, "DOT chat hid the shared header");
    assert.equal(await t.page.locator(".nda-c .att").first().isVisible(), true, "DOT chat hid the shared attach button");
    assert.equal(await t.page.locator(".nda-c .nda-lv").count() > 0, true, "DOT chat missing Thinking Effort picker");
    await t.page.waitForFunction(() => {
      const header = document.querySelector(".nda-h")?.getBoundingClientRect();
      const composer = document.querySelector(".nda-c")?.getBoundingClientRect();
      const page = document.querySelector(".nda-page")?.getBoundingClientRect();
      return !!(header && composer && page && composer.top > header.bottom + 40 && page.bottom <= composer.top + 4);
    }, null, { timeout: 8000 });
    const chrome = await t.page.evaluate(() => {
      const header = document.querySelector(".nda-h").getBoundingClientRect();
      const composer = document.querySelector(".nda-c").getBoundingClientRect();
      const page = document.querySelector(".nda-page").getBoundingClientRect();
      return { headerBottom: header.bottom, composerTop: composer.top, pageTop: page.top, pageBottom: page.bottom, placeholder: document.querySelector(".nda-c textarea").placeholder };
    });
    assert.ok(chrome.composerTop > chrome.headerBottom + 40, "DOT composer is not at the bottom: " + JSON.stringify(chrome));
    assert.ok(chrome.pageTop >= chrome.headerBottom - 2, "DOT page overlaps header: " + JSON.stringify(chrome));
    assert.ok(chrome.pageBottom <= chrome.composerTop + 2, "DOT page overlaps composer: " + JSON.stringify(chrome));
    assert.match(chrome.placeholder, /Съобщение до/);
    await t.page.screenshot({ path: path.join(OUT, "dot-chat-" + size[0] + ".png"), fullPage: true });
    await t.page.locator("[data-dot-files]").setInputFiles({ name: "dot.png", mimeType: "image/png", buffer: PNG });
    await t.page.locator(".nda-c textarea").fill("Какво има на снимката?");
    await t.page.locator(".nda-c .snd").click();
    await t.page.locator(".nda-dot-bubble.u .nda-user-thumb").waitFor({ timeout: 8000 });
    await t.page.locator("[data-dot-settings]").click();
    await t.page.getByRole("button", { name: "Изтрий DOT" }).waitFor();
    await t.page.locator("[data-peer-link], .nda-dot-set-card").first().waitFor();
    await t.page.screenshot({ path: path.join(OUT, "dot-settings-" + size[0] + ".png"), fullPage: true });
    assert.deepEqual(t.errors, [], t.errors.join("\n"));
    await t.ctx.close();
  }
  const guest = await open(browser, [390, 844], { guest: true });
  const logo = guest.page.locator(".nd-auth img");
  await logo.waitFor({ timeout: 8000 });
  assert.equal(await logo.getAttribute("src"), "/mobile/ted/assets/logo-v2.png");
  assert.equal(await logo.evaluate((img) => img.naturalWidth > 0), true, "login logo failed to load");
  assert.equal(guest.missing.filter((p) => /logo-v2|robot-head|sapphire/.test(p)).length, 0, guest.missing.join(", "));
  assert.deepEqual(guest.errors, [], guest.errors.join("\n"));
  await guest.page.screenshot({ path: path.join(OUT, "login-390.png"), fullPage: true });
  await guest.ctx.close();
  await browser.close();
  console.log("live-chat-standalone ok");
})().catch((e) => { console.error(e); process.exit(1); });
