// CHROMIUM_PATH=/path/to/chrome node tests/ted-chatgpt3.cjs
// 390×844 and 1280×800: real pointer clicks, live Dot agents, luxury theme, no floating pills.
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

async function openPage(browser, size) {
  const ctx = await browser.newContext({
    viewport: { width: size[0], height: size[1] },
    isMobile: size[0] < 1024, hasTouch: size[0] < 1024, reducedMotion: "reduce"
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

async function runSize(browser, size) {
  const { ctx, page } = await openPage(browser, size);
  try {
    const tedBtn = page.locator(".nda-fab:visible, #ndside .sb-ted:visible").first();
    await tedBtn.click();
    await page.waitForSelector(".nda-win:not([hidden])");
    await page.waitForSelector("[data-gpt-menu]");
    await page.waitForTimeout(400);
    assert.deepEqual(await floatingPills(page), [], size.join("x") + " floating pills on Ted home");

    if (size[0] <= 768) {
      assert.equal(await page.evaluate(() => document.querySelector(".nda-win").classList.contains("nda-drawer")), false);
      await page.click("[data-gpt-menu]");
      await page.waitForFunction(() => document.querySelector(".nda-win").classList.contains("nda-drawer"));
      await page.waitForTimeout(420);
      await page.click(".nda-shade", { position: { x: 330, y: 420 } });
      await page.waitForFunction(() => !document.querySelector(".nda-win").classList.contains("nda-drawer"));
      await page.click("[data-gpt-menu]");
      await page.waitForFunction(() => document.querySelector(".nda-win").classList.contains("nda-drawer"));
    }

    await page.click('[data-act="agents"]');
    await page.waitForSelector(".nda-dot-hub");
    await page.waitForFunction(() => document.querySelectorAll(".nda-dot-list .nda-dot-row").length >= 5);
    const hub = await page.evaluate(() => {
      const rows = [...document.querySelectorAll(".nda-dot-list .nda-dot-row")].map((r) => ({
        name: (r.querySelector("b") || {}).textContent,
        src: (r.querySelector("img.nda-mascot") || {}).getAttribute?.("src") || ""
      }));
      const hidden = document.querySelector(".nda-dot-hidden b");
      return { rows, hidden: hidden ? hidden.textContent : "" };
    });
    assert.deepEqual(hub.rows.map((r) => r.name), LIVE_AGENTS.map((a) => a.name));
    assert.equal(hub.hidden, "0");
    assert.deepEqual(hub.rows.map((r) => (r.src || "").split("/").pop()), EXPECTED_MASCOTS);
    assert.ok(!hub.rows.some((r) => r.name === "Dot" || r.name === "Тед"), "fallback agents must not stay on the live main list");
    await page.click("[data-new]");
    await page.waitForSelector(".nda-mascot-grid [data-mascot]");
    assert.equal(await page.locator(".nda-mascot-grid [data-mascot]").count(), 25);
    await page.click("[data-close]");

    const theme = await page.evaluate(() => {
      const win = document.querySelector(".nda-win");
      const side = document.querySelector(".nda-side");
      const greet = document.querySelector(".nda-greet");
      const composer = document.querySelector(".nda-c");
      return {
        sideBg: side && getComputedStyle(side).backgroundColor,
        greetColor: greet && getComputedStyle(greet).color,
        composerBg: composer && getComputedStyle(composer).backgroundColor,
        overflow: document.documentElement.scrollWidth <= innerWidth + 1
      };
    });
    assert.ok(theme.overflow, "horizontal overflow");
    if (process.env.TED_SHOTS) {
      fs.mkdirSync(process.env.TED_SHOTS, { recursive: true });
      await page.screenshot({ path: path.join(process.env.TED_SHOTS, "ted-chatgpt3-" + size[0] + ".png") });
    }
    return theme;
  } finally {
    await ctx.close();
  }
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
  try {
    await runSize(browser, [390, 844]);
    await runSize(browser, [1280, 800]);
    console.log("Ted chatgpt3 drawer, live agents, theme, and zero floating pills OK");
  } finally {
    await browser.close();
  }
})().catch((err) => { console.error(err && err.stack || err); process.exitCode = 1; });
