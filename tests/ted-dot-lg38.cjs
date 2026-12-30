// CHROMIUM_PATH=/path/to/chrome node tests/ted-dot-lg38.cjs
// Mobile Моите DOT, Нов DOT modal, isolated chat, and inter-Dot handoff.
"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");
const sharp = require("sharp");
const root = path.resolve(__dirname, "..");
const host = "https://crm.test";
const uid = "11111111-2222-4333-8444-555555555551";
const OUT = process.env.LG38_SHOTS || "/opt/cursor/artifacts/lg38-verify";
const REF_LIST = "/cursor/stores/bot/dot-page-zip/dots-page/DOT_My_DOT_Assets/01_reference/My-DOT-approved-screen.png";
const REF_MODAL = "/cursor/stores/bot/dot-page-zip/dots-panel-card/DOT_New_DOT_Panel_Assets/01_exact_panel/full-open-modal.webp";
const LIVE_AGENTS = [
  { id: "my-server", name: "My Server", last_message: "Супер — включвам и бе…", avatar_shape: "robot", avatar_color: "#0C48FF", updated_at: Date.now() - 60000, hidden: false },
  { id: "ani-site", name: "Ани Сайт", last_message: "SUB-04 — Контакти и Б…", avatar_shape: "star", avatar_color: "#FF9309", updated_at: Date.now() - 86400000 * 2, hidden: false },
  { id: "ted-master", name: "Ted Master Dot", last_message: "На компютъра ти (MiroK…", avatar_shape: "orb", avatar_color: "#F700C8", updated_at: Date.parse("2026-12-21"), hidden: false },
  { id: "prevodi", name: "Преводи Ирдж…", last_message: "В момента си на активен…", avatar_shape: "droplet", avatar_color: "#7336EE", updated_at: Date.parse("2026-12-18"), hidden: false },
  { id: "higgs", name: "Higgsfield 3d W…", last_message: "Прав си, отпред трябва…", avatar_shape: "crystal", avatar_color: "#08D543", updated_at: Date.parse("2026-12-06"), hidden: false },
  { id: "hidden-1", name: "Скрит DOT", last_message: "Архив", avatar_shape: "cloud", avatar_color: "#00E2F3", hidden: true }
];

function crm(id) {
  const session = { user: { id }, access_token: "test-token" };
  const client = {
    auth: {
      getSession: async () => ({ data: { session }, error: null }),
      getUser: async () => ({ data: { user: session.user }, error: null }),
      onAuthStateChange() { return { data: { subscription: { unsubscribe() {} } } }; }
    },
    rpc: async () => ({ data: { total: 0 }, error: null }),
    storage: { from: () => ({ list: async () => ({ data: [], error: null }) }) },
    from() {
      const q = { then(ok) { return Promise.resolve({ data: [], error: null }).then(ok); } };
      q.select = () => q; q.eq = () => q; q.order = () => q; q.limit = () => q;
      q.insert = () => q; q.update = () => q;
      q.maybeSingle = async () => ({ data: null, error: null }); q.single = q.maybeSingle;
      return q;
    }
  };
  window.ND = {
    user: session.user, broker: { name: "Тестов брокер" }, sb: () => client, ready: async () => session,
    token: async () => session.access_token, load: async () => [], pref: async (k, v) => v, setPref: async () => {},
    say() {}, busy() {}, newId: () => crypto.randomUUID()
  };
}

async function sideBySide(leftPath, rightPath, outPath, width, height) {
  const left = await sharp(leftPath).resize(width, height, { fit: "cover" }).png().toBuffer();
  const right = await sharp(rightPath).resize(width, height, { fit: "cover" }).png().toBuffer();
  await sharp({
    create: { width: width * 2 + 16, height, channels: 3, background: "#071748" }
  }).composite([
    { input: left, left: 0, top: 0 },
    { input: right, left: width + 16, top: 0 }
  ]).png().toFile(outPath);
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const agents = LIVE_AGENTS.map((a) => Object.assign({}, a));
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || "/usr/local/bin/google-chrome",
    args: ["--no-sandbox", "--disable-dev-shm-usage"]
  });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await ctx.route("**/*", (route) => {
    const req = route.request(), url = new URL(req.url());
    if (url.origin !== host) return route.abort();
    if (url.pathname === "/api/agents" || url.pathname.startsWith("/api/agents/")) {
      if (req.method() === "GET") return route.fulfill({ json: { ok: true, agents } });
      let body = {};
      try { body = req.postDataJSON() || {}; } catch (e) {}
      if (url.pathname.endsWith("/message") || url.searchParams.get("op") === "message") {
        return route.fulfill({ json: { ok: true, reply: "Приех контекста от другия DOT.", text: "Приех контекста от другия DOT." } });
      }
      const created = {
        id: body.id || ("dot-" + Date.now()),
        name: body.name || "DOT",
        avatar_shape: body.avatar_shape || body.shape || "robot",
        avatar_color: body.avatar_color || body.color || "#0C48FF",
        last_message: "Нов DOT",
        hidden: !!body.hidden,
        updated_at: Date.now()
      };
      if (body.action === "update" && body.id) {
        const hit = agents.find((a) => a.id === body.id);
        if (hit) Object.assign(hit, body);
        return route.fulfill({ json: { ok: true, agent: hit || created } });
      }
      agents.unshift(created);
      return route.fulfill({ json: { ok: true, agent: created } });
    }
    if (url.pathname === "/api/assistant") {
      let body = {};
      try { body = req.postDataJSON() || {}; } catch (e) {}
      const action = body.action || url.searchParams.get("action") || "";
      if (action === "agents_list") return route.fulfill({ json: { ok: true, agents } });
      if (action === "agents_create") {
        const created = { id: "created-" + Date.now(), name: body.name, avatar_shape: body.avatar_shape, avatar_color: body.avatar_color, last_message: "Нов DOT", hidden: false };
        agents.unshift(created);
        return route.fulfill({ json: { ok: true, agent: created } });
      }
      if (action === "agents_message") return route.fulfill({ json: { ok: true, reply: "Приех контекста от другия DOT." } });
      if (action === "agents_update") return route.fulfill({ json: { ok: true } });
      if (action === "plugins_list" || action === "site_chat_plugins") return route.fulfill({ json: { ok: true, plugins: [] } });
      if (body.messages) return route.fulfill({ json: { ok: true, text: "Onyx 7.3: разбрах " + ((body.dot_name || "DOT")) + "." } });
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
  await page.waitForSelector(".nda-tabdock [data-tab='dot']");
  await page.locator(".nda-tabdock [data-tab='dot']").click();
  await page.waitForSelector(".nda-mydots h1");
  const list = await page.evaluate(() => ({
    title: document.querySelector(".nda-mydots h1") && document.querySelector(".nda-mydots h1").textContent,
    mk: document.querySelector("[data-profile]") && document.querySelector("[data-profile]").textContent.trim(),
    rows: [...document.querySelectorAll(".nda-mydots-card [data-id]")].map((el) => el.innerText.replace(/\s+/g, " ").trim()),
    hidden: document.querySelector("[data-hidden]") && document.querySelector("[data-hidden]").innerText.replace(/\s+/g, " ").trim(),
    search: document.querySelector("[data-dots-search]") && document.querySelector("[data-dots-search]").getAttribute("placeholder"),
    dock: !!document.querySelector(".nda-tabdock [data-tab='dot']"),
    status: !!document.querySelector(".nda-status, [data-status-bar]")
  }));
  assert.equal(list.title, "Моите DOT");
  assert.equal(list.mk, "MK");
  assert.ok(list.rows.length >= 5, "list rows " + list.rows.join(" | "));
  assert.match(list.hidden, /Скрити чатове/);
  assert.equal(list.search, "Търсене в моите DOT...");
  assert.ok(list.dock, "dock missing");
  assert.equal(list.status, false, "fake status bar present");
  const listLayout = await page.evaluate(() => {
    const card = document.querySelector(".nda-mydots-card").getBoundingClientRect();
    const hidden = document.querySelector("[data-hidden]").getBoundingClientRect();
    const title = document.querySelector(".nda-mydots h1");
    const rows = [...document.querySelectorAll(".nda-mydots-card .nda-mydots-row")].map((el) => {
      const r = el.getBoundingClientRect();
      const av = el.querySelector(".nda-mydot-avatar").getBoundingClientRect();
      return { h: r.height, bottom: r.bottom, av: av.width };
    });
    return {
      titleSize: parseFloat(getComputedStyle(title).fontSize),
      cardBottom: card.bottom,
      hiddenTop: hidden.top,
      hiddenBottom: hidden.bottom,
      rows
    };
  });
  assert.ok(listLayout.titleSize >= 26 && listLayout.titleSize <= 28, "heading size " + listLayout.titleSize);
  assert.equal(listLayout.rows.length, 5, "five visible Dot rows");
  listLayout.rows.forEach((row, i) => {
    assert.ok(row.h >= 62 && row.h <= 64, "row " + (i + 1) + " height " + row.h);
    assert.ok(row.av >= 46 && row.av <= 48, "row " + (i + 1) + " avatar " + row.av);
    assert.ok(row.bottom <= listLayout.cardBottom + 0.5, "row " + (i + 1) + " clipped by card");
  });
  assert.ok(listLayout.hiddenTop >= listLayout.cardBottom - 1, "hidden chats overlap card");
  assert.ok(listLayout.hiddenBottom < 520, "hidden chats sit on the villa roof: " + listLayout.hiddenBottom);
  await page.screenshot({ path: path.join(OUT, "mobile-my-dots.png") });
  await sideBySide(REF_LIST, path.join(OUT, "mobile-my-dots.png"), path.join(OUT, "compare-my-dots-side-by-side.png"), 390, 844);

  await page.locator("[data-dots-search]").fill("Higgs");
  await page.waitForTimeout(150);
  const filtered = await page.locator(".nda-mydots-card [data-id]").count();
  assert.equal(filtered, 1, "search did not filter");
  await page.locator("[data-dots-search]").fill("");
  await page.locator("[data-hidden]").click();
  await page.waitForSelector("[data-hidden-list]:not([hidden])");
  assert.ok(await page.locator("[data-hidden-list] [data-id]").count() >= 1, "hidden chats not shown");
  await page.locator("[data-hidden]").click();

  await page.locator("[data-new]").click();
  await page.waitForSelector(".nda-newdot-card");
  const modal = await page.evaluate(() => ({
    title: document.querySelector(".nda-newdot-head h2") && document.querySelector(".nda-newdot-head h2").textContent,
    shapes: document.querySelectorAll(".nda-newdot-shape").length,
    colors: document.querySelectorAll(".nda-newdot-swatch").length,
    preview: document.querySelector("[data-preview]") && (document.querySelector("[data-preview]").getAttribute("data-shape") || document.querySelector("[data-preview]").getAttribute("src")),
    create: document.querySelector(".nda-newdot-create") && document.querySelector(".nda-newdot-create").textContent.trim()
  }));
  assert.equal(modal.title, "Нов DOT");
  assert.equal(modal.shapes, 6);
  assert.equal(modal.colors, 7);
  assert.match(String(modal.preview), /robot|trim\/robot\.webp/);
  assert.equal(modal.create, "Създай DOT");
  const modalLayout = await page.evaluate(() => {
    const preview = document.querySelector("[data-preview], [data-preview-host]").getBoundingClientRect();
    const label = document.querySelector(".nda-newdot-label").getBoundingClientRect();
    const tile = document.querySelector(".nda-newdot-shape").getBoundingClientRect();
    const icon = document.querySelector(".nda-newdot-shape img").getBoundingClientRect();
    const card = document.querySelector(".nda-newdot-card").getBoundingClientRect();
    return {
      preview: preview.width,
      gap: label.top - preview.bottom,
      tileRatio: tile.width / tile.height,
      iconFill: icon.width / tile.width,
      cardH: card.height
    };
  });
  assert.ok(modalLayout.preview >= 112 && modalLayout.preview <= 120, "preview size " + modalLayout.preview);
  assert.ok(modalLayout.gap >= 0 && modalLayout.gap <= 10, "preview-to-name gap " + modalLayout.gap);
  assert.ok(modalLayout.tileRatio >= 1.18 && modalLayout.tileRatio <= 1.32, "shape tile ratio " + modalLayout.tileRatio);
  assert.ok(modalLayout.iconFill >= 0.86, "shape icon fill " + modalLayout.iconFill);
  assert.ok(modalLayout.cardH <= 680, "modal card too tall " + modalLayout.cardH);
  await page.screenshot({ path: path.join(OUT, "mobile-new-dot-modal.png") });
  await page.locator(".nda-newdot-card").screenshot({ path: path.join(OUT, "mobile-new-dot-modal-card.png") });
  const refModal = await sharp(REF_MODAL).resize(360, 640, { fit: "contain", background: "#071748" }).png().toBuffer();
  const liveModal = await sharp(path.join(OUT, "mobile-new-dot-modal-card.png")).resize(360, 640, { fit: "contain", background: "#071748" }).png().toBuffer();
  await sharp({ create: { width: 736, height: 640, channels: 3, background: "#071748" } }).composite([
    { input: refModal, left: 0, top: 0 },
    { input: liveModal, left: 376, top: 0 }
  ]).png().toFile(path.join(OUT, "compare-new-dot-modal-side-by-side.png"));

  await page.locator('.nda-newdot-shape[data-shape="star"]').click();
  await page.locator('.nda-newdot-swatch[data-color="#FF9309"]').click();
  const preview = await page.evaluate(() => ({
    src: document.querySelector("[data-preview]").getAttribute("data-shape") || document.querySelector("[data-preview]").getAttribute("src"),
    color: document.querySelector("[data-preview]").getAttribute("data-color") || document.querySelector("[data-preview]").style.filter
  }));
  assert.match(String(preview.src), /star|trim\/star\.webp/);
  assert.match(String(preview.color), /#FF9309|hue-rotate/i);
  await page.screenshot({ path: path.join(OUT, "mobile-new-dot-star-orange.png") });

  await page.locator(".nda-newdot-name").fill("Нова Звезда");
  await page.locator(".nda-newdot-create").click();
  await page.waitForSelector(".nda-dot-namepill");
  const created = await page.evaluate(() => ({
    pill: document.querySelector(".nda-dot-namepill") && document.querySelector(".nda-dot-namepill").textContent,
    hero: document.querySelector("[data-dot-hero]") && (document.querySelector("[data-dot-hero]").getAttribute("data-shape") || document.querySelector("[data-dot-hero]").getAttribute("src")),
    back: !!document.querySelector("[data-dot-back]")
  }));
  assert.equal(created.pill, "Нова Звезда");
  assert.ok(created.hero, "created chat avatar missing");
  assert.ok(created.back, "back to Моите DOT missing");
  await page.screenshot({ path: path.join(OUT, "mobile-created-dot-chat.png") });

  await page.locator("[data-dot-back]").click();
  await page.waitForSelector(".nda-mydots h1");
  assert.ok(await page.locator('.nda-mydots-card [data-id]').filter({ hasText: "Нова Звезда" }).count(), "created Dot missing from list");

  await page.locator('.nda-mydots-card [data-id="my-server"]').click();
  await page.waitForSelector(".nda-dot-title, .nda-dot-namepill");
  const chat = await page.evaluate(() => ({
    pill: (document.querySelector(".nda-dot-title strong, .nda-dot-namepill") || {}).textContent,
    placeholder: (document.querySelector(".nda-c textarea") || document.querySelector("[data-dot-input]")).getAttribute("placeholder")
  }));
  assert.equal(chat.pill, "My Server");
  assert.equal(chat.placeholder, "Съобщение до My Server…");
  await page.locator(".nda-c textarea").fill("Предай справката за басейна");
  await page.locator(".nda-c .snd").click();
  await page.waitForTimeout(300);
  await page.locator(".nda-c .att").click();
  await page.locator("[data-handoff]").click();
  await page.waitForSelector(".nda-dot-handoff-card");
  await page.locator('.nda-dot-handoff-list [data-id="ani-site"]').click();
  await page.waitForTimeout(300);
  const sent = await page.evaluate(() => document.querySelector("[data-dot-panel]").innerText);
  assert.match(sent, /Предадено на Ани Сайт/);
  await page.screenshot({ path: path.join(OUT, "mobile-handoff-sent.png") });
  await page.locator("[data-dot-back]").click();
  await page.waitForSelector(".nda-mydots h1");
  await page.locator('.nda-mydots-card [data-id="ani-site"]').click();
  await page.waitForSelector(".nda-dot-namepill");
  const received = await page.evaluate(() => document.querySelector("[data-dot-panel]").innerText);
  assert.match(received, /Получено от My Server/);
  await page.screenshot({ path: path.join(OUT, "mobile-handoff-received.png") });

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.locator("[data-dot-back]").click();
  await page.locator('.nda-side [data-act="new"]:not(.nda-glass-pill)').first().click({ force: true });
  await page.waitForTimeout(250);
  const desktop = await page.evaluate(() => ({
    dock: getComputedStyle(document.querySelector(".nda-tabdock")).display,
    side: getComputedStyle(document.querySelector(".nda-side")).display,
    home: !!document.querySelector(".nda-home")
  }));
  assert.equal(desktop.dock, "none", "desktop dock should stay hidden");
  assert.notEqual(desktop.side, "none", "desktop sidebar missing");
  await page.screenshot({ path: path.join(OUT, "desktop-dot-untouched.png") });

  await browser.close();
  console.log("ted-dot-lg38 ok", OUT);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
