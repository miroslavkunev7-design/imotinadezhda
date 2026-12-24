// CHROMIUM_PATH=/path/to/chrome node tests/ted-chatgpt4.cjs
// 390×844 and 1280×800: large type, emoji nav, glass-mirror headings, 3D Dot avatars.
"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");
const root = path.resolve(__dirname, "..");
const host = "https://crm.test";
const uid = "11111111-2222-4333-8444-555555555551";
const LIVE_AGENTS = [
  { id: "onyx-7-3", name: "Onyx 7.3", last_message: "На линия", avatar_color: "#8b5cf6", hidden: false },
  { id: "imoti-nadezhda", name: "Имоти Надежда", last_message: "CRM е готов.", avatar_color: "#f97316", hidden: false },
  { id: "legal-auto", name: "Правен и Авто Експерт", last_message: "Правни въпроси.", avatar_color: "#10b981", hidden: false },
  { id: "translator", name: "Преводач", last_message: "Превод на документи.", avatar_color: "#ec4899", hidden: false },
  { id: "code-sites", name: "Код и Сайтове", last_message: "Сайтове и код.", avatar_color: "#3b82f6", hidden: false }
];
const EXPECTED_MASCOTS = [
  "dot-03-panther.webp",
  "dot-10-lion.webp",
  "dot-02-owl.webp",
  "dot-08-chameleon.webp",
  "dot-04-wolf.webp"
];
const NAV = ["✨ Нов чат", "🐾 Dot", "🤖 Агенти", "🌐 Сайт", "💻 Кодекс", "📁 Проекти", "🔌 Плъгини", "🖥️ Компютър", "📊 Карти / Планове", "🧠 Научено"];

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

async function openPage(browser, size, reducedMotion) {
  const ctx = await browser.newContext({
    viewport: { width: size[0], height: size[1] },
    isMobile: size[0] < 1024, hasTouch: size[0] < 1024, reducedMotion: reducedMotion || "no-preference"
  });
  await ctx.route("**/*", (route) => {
    const req = route.request(), url = new URL(req.url());
    if (url.origin !== host) return route.abort();
    if (url.pathname === "/api/assistant") {
      let body = {};
      try { body = req.postDataJSON() || {}; } catch (e) {}
      const action = body.action || url.searchParams.get("action") || "";
      if (action === "agents_list") return route.fulfill({ json: { ok: true, agents: LIVE_AGENTS } });
      if (action === "plugins_list" || action === "site_chat_plugins") return route.fulfill({ json: { ok: true, plugins: [] } });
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
  page.setDefaultTimeout(15000);
  await page.goto(host + "/mobile/crm/crm-nachalo.html");
  await page.waitForFunction(() => window.NDAsh);
  return { ctx, page };
}

async function floatingPills(page) {
  return page.evaluate(() => {
    const labels = ["Мост", "Компютър", "Агенти"];
    const nodes = [...document.querySelectorAll("button, a, [role=button]")];
    return nodes.filter((el) => {
      const text = (el.textContent || "").trim();
      if (!labels.includes(text)) return false;
      const style = getComputedStyle(el);
      if (style.display === "none" || style.visibility === "hidden" || style.pointerEvents === "none") return false;
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) return false;
      const pos = style.position;
      return pos === "fixed" || pos === "sticky" || el.id === "ted-cloud-computer-open" || el.id === "ted-subagents-fab" || el.getAttribute("data-testid") === "mobile-bridge-open";
    }).map((el) => (el.textContent || "").trim());
  });
}

function px(v) { return parseFloat(String(v || "0")); }

async function runSize(browser, size) {
  const { ctx, page } = await openPage(browser, size, "no-preference");
  try {
    const tedBtn = page.locator(".nda-fab:visible, #ndside .sb-ted:visible").first();
    await tedBtn.click();
    await page.waitForSelector(".nda-win:not([hidden])");
    await page.waitForSelector("[data-gpt-menu]");
    await page.waitForSelector(".nda-greet.nda-glass-text");
    await page.waitForTimeout(400);
    assert.deepEqual(await floatingPills(page), [], size.join("x") + " floating pills on Ted home");

    const home = await page.evaluate(() => {
      const greet = document.querySelector(".nda-greet");
      const brand = document.querySelector(".nda-word");
      const nav = document.querySelector(".nda-nav");
      const tip = document.querySelector(".nda-tip");
      const composer = document.querySelector(".nda-c textarea");
      const gs = greet && getComputedStyle(greet);
      const bs = brand && getComputedStyle(brand);
      return {
        greetSize: gs && gs.fontSize,
        greetWeight: gs && gs.fontWeight,
        greetClip: gs && (gs.backgroundClip || gs.webkitBackgroundClip),
        greetAnim: gs && gs.animationName,
        greetFill: gs && gs.webkitTextFillColor,
        brandSize: bs && bs.fontSize,
        brandWeight: bs && bs.fontWeight,
        brandClip: bs && (bs.backgroundClip || bs.webkitBackgroundClip),
        navSize: nav && getComputedStyle(nav).fontSize,
        navWeight: nav && getComputedStyle(nav).fontWeight,
        tipSize: tip && getComputedStyle(tip).fontSize,
        tipWeight: tip && getComputedStyle(tip).fontWeight,
        composerSize: composer && getComputedStyle(composer).fontSize,
        tips: [...document.querySelectorAll(".nda-tip span:first-child")].map((s) => s.textContent),
        overflow: document.documentElement.scrollWidth <= innerWidth + 1
      };
    });
    const greetMin = size[0] <= 768 ? 36 : 36;
    assert.ok(px(home.greetSize) >= greetMin, size.join("x") + " greeting too small: " + home.greetSize);
    assert.ok(Number(home.greetWeight) >= 800, "greeting weight " + home.greetWeight);
    assert.match(String(home.greetClip), /text/);
    assert.match(String(home.greetAnim), /ndaGlassSweep/);
    assert.ok(px(home.brandSize) >= 19 && px(home.brandSize) <= 20.5, "brand size " + home.brandSize);
    assert.ok(Number(home.brandWeight) >= 800, "brand weight " + home.brandWeight);
    assert.match(String(home.brandClip), /text/);
    assert.ok(px(home.tipSize) >= 15, "chip size " + home.tipSize);
    assert.ok(Number(home.tipWeight) >= 700, "chip weight " + home.tipWeight);
    assert.ok(px(home.composerSize) >= 16, "composer size " + home.composerSize);
    assert.deepEqual(home.tips, ["📊 Интерактивна план-карта", "🖥️ Облачен компютър", "⚖️ Правна проверка на имот", "🌐 Сайт и обяви", "💻 Кодекс"]);
    assert.ok(home.overflow, "horizontal overflow on home");
    const brandText = await page.evaluate(() => (document.querySelector(".nda-word") || {}).textContent || "");
    assert.equal(brandText.trim(), "DeepShark");
    assert.doesNotMatch(await page.evaluate(() => document.querySelector(".nda-win").innerText), /Тед|TED|DeepShark · Тед/);

    await page.waitForTimeout(500);
    await page.locator(".nda-c .att").click();
    await page.waitForSelector(".nda-plus", { state: "attached" });
    await page.waitForFunction(() => document.querySelectorAll(".nda-plus button").length >= 6);
    const plus = await page.evaluate(() => {
      const menus = [...document.querySelectorAll(".nda-plus")];
      const menu = menus[menus.length - 1];
      const items = [...menu.querySelectorAll("button, input, .nda-kicker")].filter((el) => {
        const s = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        return s.display !== "none" && s.visibility !== "hidden" && r.width > 1 && r.height > 1;
      }).map((el) => {
        const r = el.getBoundingClientRect();
        return { t: (el.textContent || el.getAttribute("placeholder") || el.tagName).trim().slice(0, 40), x: r.x, y: r.y, w: r.width, h: r.height, r: r.right, b: r.bottom, pos: getComputedStyle(el).position };
      }).filter((it) => {
        const mr = menu.getBoundingClientRect();
        return it.b > mr.y + 1 && it.y < mr.bottom - 1 && it.r > mr.x + 1 && it.x < mr.right - 1;
      });
      const mr = menu.getBoundingClientRect();
      return { items, menu: { x: mr.x, y: mr.y, r: mr.right, b: mr.bottom }, vw: innerWidth, vh: innerHeight };
    });
    assert.ok(plus.items.length >= 6, "plus menu items missing: " + JSON.stringify(plus));
    plus.items.forEach((it) => {
      assert.equal(it.pos, "static", "plus item not static: " + it.t);
      assert.ok(it.x >= -1 && it.y >= -1 && it.r <= plus.vw + 1 && it.b <= plus.vh + 1, "plus item clipped: " + it.t);
    });
    for (let i = 0; i < plus.items.length; i++) {
      for (let j = i + 1; j < plus.items.length; j++) {
        const a = plus.items[i], b = plus.items[j];
        const overlap = !(a.r <= b.x + 0.5 || b.r <= a.x + 0.5 || a.b <= b.y + 0.5 || b.b <= a.y + 0.5);
        assert.equal(overlap, false, "plus items overlap: " + a.t + " / " + b.t);
      }
    }
    assert.ok(plus.menu.x >= -1 && plus.menu.r <= plus.vw + 1, "plus menu clipped horizontally");
    assert.ok(plus.menu.y >= -1 && plus.menu.b <= plus.vh + 1, "plus menu clipped vertically");
    if (process.env.TED_SHOTS) {
      fs.mkdirSync(process.env.TED_SHOTS, { recursive: true });
      await page.screenshot({ path: path.join(process.env.TED_SHOTS, "ted-plus-" + size[0] + ".png") });
    }
    await page.click(".nda-c .att");
    await page.waitForFunction(() => !document.querySelector(".nda-plus"));

    await page.click("[data-gpt-more-btn]");
    await page.waitForSelector("[data-gpt-more-menu]");
    const more = await page.evaluate(() => {
      const menu = document.querySelector("[data-gpt-more-menu]");
      const mr = menu.getBoundingClientRect();
      const items = [...menu.querySelectorAll("button")].map((el) => {
        const r = el.getBoundingClientRect();
        return { t: (el.textContent || "").trim(), x: r.x, y: r.y, r: r.right, b: r.bottom, pos: getComputedStyle(el).position };
      });
      return { text: menu.innerText, items, menu: { x: mr.x, y: mr.y, r: mr.right, b: mr.bottom }, vw: innerWidth, vh: innerHeight };
    });
    assert.match(more.text, /🫧 Балонче на десктопа/);
    assert.match(more.text, /🔔 Десктоп известия/);
    assert.ok(more.menu.x >= -1 && more.menu.r <= more.vw + 1 && more.menu.y >= -1 && more.menu.b <= more.vh + 1, "more menu clipped");
    more.items.forEach((it) => {
      assert.equal(it.pos, "static", "more item not static: " + it.t);
      assert.ok(it.x >= -1 && it.y >= -1 && it.r <= more.vw + 1 && it.b <= more.vh + 1, "more item clipped: " + it.t);
    });
    for (let i = 0; i < more.items.length; i++) {
      for (let j = i + 1; j < more.items.length; j++) {
        const a = more.items[i], b = more.items[j];
        const overlap = !(a.r <= b.x + 0.5 || b.r <= a.x + 0.5 || a.b <= b.y + 0.5 || b.b <= a.y + 0.5);
        assert.equal(overlap, false, "more items overlap: " + a.t + " / " + b.t);
      }
    }
    if (process.env.TED_SHOTS) {
      fs.mkdirSync(process.env.TED_SHOTS, { recursive: true });
      await page.screenshot({ path: path.join(process.env.TED_SHOTS, "ted-more-" + size[0] + ".png") });
    }
    await page.click("[data-gpt-more-btn]");
    await page.waitForFunction(() => !document.querySelector("[data-gpt-more-menu]"));

    if (size[0] <= 768) {
      assert.equal(await page.evaluate(() => document.querySelector(".nda-win").classList.contains("nda-drawer")), false);
      await page.click("[data-gpt-menu]");
      await page.waitForFunction(() => document.querySelector(".nda-win").classList.contains("nda-drawer"));
      await page.waitForTimeout(450);
      await page.click(".nda-shade", { position: { x: 330, y: 420 } });
      await page.waitForFunction(() => !document.querySelector(".nda-win").classList.contains("nda-drawer"));
      await page.waitForTimeout(450);
      await page.click("[data-gpt-menu]");
      await page.waitForFunction(() => document.querySelector(".nda-win").classList.contains("nda-drawer"));
      await page.waitForTimeout(450);
    }

    const nav = await page.evaluate(() => [...document.querySelectorAll(".nda-side .nda-nav span")].map((s) => s.textContent.trim()));
    NAV.forEach((label) => assert.ok(nav.includes(label), "missing nav " + label + " in " + JSON.stringify(nav)));
    const kickers = await page.evaluate(() => [...document.querySelectorAll(".nda-side .nda-kicker")].map((s) => s.textContent.trim()));
    assert.ok(kickers.includes("📌 Закачени") && kickers.includes("🕒 Скорошни"));
    const navStyle = await page.evaluate(() => {
      const el = document.querySelector('.nda-side .nda-nav[data-act="site"]');
      const s = getComputedStyle(el);
      return { size: s.fontSize, weight: s.fontWeight, pad: s.padding };
    });
    assert.ok(px(navStyle.size) >= 15.5, "nav size " + navStyle.size);
    assert.ok(Number(navStyle.weight) >= 700, "nav weight " + navStyle.weight);

    await page.click('[data-act="code"]');
    await page.waitForSelector(".nda-code-page");
    const presets = await page.evaluate(() => [...document.querySelectorAll("[data-preset]")].map((b) => b.getAttribute("data-preset")));
    assert.deepEqual(presets, ["Basic", "Pro", "Ultra", "UltraCode"]);
    await page.click("[data-back]");

    if (size[0] <= 768) {
      await page.waitForTimeout(450);
      await page.click("[data-gpt-menu]");
      await page.waitForFunction(() => document.querySelector(".nda-win").classList.contains("nda-drawer"));
    }
    await page.click('[data-act="agents"]');
    await page.waitForSelector(".nda-dot-hub");
    await page.waitForFunction(() => document.querySelectorAll(".nda-dot-list .nda-dot-row").length >= 5);
    const hub = await page.evaluate(() => {
      const title = document.querySelector(".nda-dot-top h1");
      const ts = title && getComputedStyle(title);
      const rows = [...document.querySelectorAll(".nda-dot-list .nda-dot-row")].map((r) => {
        const wrap = r.querySelector(".nda-mascot-wrap");
        const img = r.querySelector("img.nda-mascot");
        const name = r.querySelector(".nda-dot-meta b");
        const preview = r.querySelector(".nda-dot-meta small");
        const wr = wrap && wrap.getBoundingClientRect();
        const ws = wrap && getComputedStyle(wrap);
        return {
          name: name && name.textContent,
          src: img && img.getAttribute("src"),
          wrapW: wr && wr.width,
          wrapH: wr && wr.height,
          perspective: ws && ws.perspective,
          anim: ws && ws.animationName,
          nameSize: name && getComputedStyle(name).fontSize,
          nameWeight: name && getComputedStyle(name).fontWeight,
          previewSize: preview && getComputedStyle(preview).fontSize,
          previewWeight: preview && getComputedStyle(preview).fontWeight
        };
      });
      const hidden = document.querySelector(".nda-dot-hidden b");
      return {
        titleSize: ts && ts.fontSize,
        titleWeight: ts && ts.fontWeight,
        titleClip: ts && (ts.backgroundClip || ts.webkitBackgroundClip),
        titleAnim: ts && ts.animationName,
        rows,
        hidden: hidden ? hidden.textContent : "",
        wraps: document.querySelectorAll(".nda-dot-list .nda-mascot-wrap").length,
        overflow: document.documentElement.scrollWidth <= innerWidth + 1
      };
    });
    assert.ok(px(hub.titleSize) >= 28, "Dot hub title " + hub.titleSize);
    assert.ok(Number(hub.titleWeight) >= 800);
    assert.match(String(hub.titleClip), /text/);
    assert.match(String(hub.titleAnim), /ndaGlassSweep/);
    assert.equal(hub.rows.length, 5);
    assert.equal(hub.wraps, 5);
    assert.deepEqual(hub.rows.map((r) => r.name), LIVE_AGENTS.map((a) => a.name));
    assert.equal(hub.hidden, "0");
    assert.deepEqual(hub.rows.map((r) => (r.src || "").split("/").pop()), EXPECTED_MASCOTS);
    const minAvatar = size[0] <= 768 ? 56 : 60;
    hub.rows.forEach((r) => {
      assert.ok(r.wrapW >= minAvatar - 1, "avatar width " + r.wrapW);
      assert.match(String(r.perspective), /700px/);
      assert.match(String(r.anim), /ndaAvatar3DFloat/);
      assert.ok(px(r.nameSize) >= 18, "agent name " + r.nameSize);
      assert.ok(Number(r.nameWeight) >= 800);
      assert.ok(px(r.previewSize) >= 14.5, "preview " + r.previewSize);
    });
    assert.ok(hub.overflow, "horizontal overflow on Dot hub");

    await page.click(".nda-dot-list .nda-dot-info");
    await page.waitForSelector(".nda-bot-hero .nda-mascot-wrap");
    const hero = await page.evaluate(() => {
      const wrap = document.querySelector(".nda-bot-hero .nda-mascot-wrap");
      const name = document.querySelector(".nda-bot-hero h2");
      const wr = wrap.getBoundingClientRect();
      const ns = getComputedStyle(name);
      return { w: wr.width, h: wr.height, clip: ns.backgroundClip || ns.webkitBackgroundClip, name: name.textContent };
    });
    assert.ok(hero.w >= 100, "configure avatar " + hero.w);
    assert.match(String(hero.clip), /text/);
    await page.click("[data-back]");
    await page.waitForSelector(".nda-dot-hub");
    await page.click("[data-new]");
    await page.waitForSelector(".nda-mascot-grid [data-mascot]");
    assert.equal(await page.locator(".nda-mascot-grid [data-mascot]").count(), 25);
    const pick = await page.evaluate(() => {
      const el = document.querySelector(".nda-mascot-grid [data-mascot]");
      const r = el.getBoundingClientRect();
      return { w: r.width, h: r.height, wrap: el.classList.contains("nda-mascot-wrap") };
    });
    assert.ok(pick.wrap);
    assert.ok(pick.w >= 52, "picker size " + pick.w);
    await page.click("[data-close]");

    if (process.env.TED_SHOTS) {
      fs.mkdirSync(process.env.TED_SHOTS, { recursive: true });
      await page.screenshot({ path: path.join(process.env.TED_SHOTS, "ted-chatgpt4-" + size[0] + ".png") });
    }
    return hub;
  } finally {
    await ctx.close();
  }
}

async function runReduced(browser) {
  const { ctx, page } = await openPage(browser, [1280, 800], "reduce");
  try {
    await page.locator(".nda-fab:visible, #ndside .sb-ted:visible").first().click();
    await page.waitForSelector(".nda-greet.nda-glass-text");
    const motion = await page.evaluate(() => {
      const greet = getComputedStyle(document.querySelector(".nda-greet"));
      return { anim: greet.animationName, clip: greet.backgroundClip || greet.webkitBackgroundClip };
    });
    assert.equal(motion.anim, "none");
    assert.match(String(motion.clip), /text/);
  } finally {
    await ctx.close();
  }
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
  try {
    await runSize(browser, [390, 844]);
    await runSize(browser, [1280, 800]);
    await runReduced(browser);
    console.log("DeepShark chatgpt4 type, glass sheen, 3D avatars, plus menu, drawer, and live agents OK");
  } finally {
    await browser.close();
  }
})().catch((err) => { console.error(err && err.stack || err); process.exitCode = 1; });
