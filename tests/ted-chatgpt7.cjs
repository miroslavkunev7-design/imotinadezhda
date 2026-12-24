// CHROMIUM_PATH=/path/to/chrome node tests/ted-chatgpt7.cjs
// 390×844 and 1280×800: + menu espresso titles, cream MK monogram, DeepShark labels, villa/sidebar intact.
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
    isMobile: size[0] < 1024, hasTouch: size[0] < 1024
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

function rgb(value) {
  const m = String(value || "").match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}
function luminance(value) {
  const c = rgb(value);
  if (!c) return 0;
  const lin = c.map((n) => {
    const x = n / 255;
    return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}
function contrast(a, b) {
  const l1 = luminance(a), l2 = luminance(b);
  const hi = Math.max(l1, l2), lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}
function nearRgb(value, expected, tol) {
  const c = rgb(value);
  if (!c) return false;
  return Math.abs(c[0] - expected[0]) <= tol && Math.abs(c[1] - expected[1]) <= tol && Math.abs(c[2] - expected[2]) <= tol;
}

async function runSize(browser, size) {
  const { ctx, page } = await openPage(browser, size);
  try {
    await page.locator(".nda-fab:visible, #ndside .sb-ted:visible").first().click();
    await page.waitForSelector(".nda-win:not([hidden])");
    await page.waitForSelector("[data-gpt-menu]");
    await page.waitForSelector(".nda-c .att");
    await page.waitForSelector(".nda-user i");
    await page.waitForTimeout(400);

    const home = await page.evaluate(() => {
      const win = document.querySelector(".nda-win");
      const side = document.querySelector(".nda-side");
      const mk = document.querySelector(".nda-user i");
      const cs = (el) => el && getComputedStyle(el);
      return {
        winBg: cs(win) && cs(win).backgroundImage,
        sideBg: cs(side) && cs(side).backgroundImage,
        mkText: mk && mk.textContent,
        mkColor: mk && cs(mk).color,
        mkFill: mk && cs(mk).webkitTextFillColor,
        mkBg: mk && cs(mk).backgroundColor,
        mkWeight: mk && cs(mk).fontWeight,
        mkBorder: mk && cs(mk).borderTopColor,
        hidden: (win && win.textContent) || ""
      };
    });
    assert.match(String(home.winBg), /ted-house-v1\.webp/, "villa backdrop missing");
    assert.match(String(home.sideBg), /co-interior\.jpg|faf3e4|250,\s*243,\s*228/i, "ivory sidebar missing: " + home.sideBg);
    assert.equal(home.mkText, "MK");
    assert.ok(nearRgb(home.mkColor, [255, 253, 248], 2), size.join("x") + " MK color " + home.mkColor);
    assert.ok(nearRgb(home.mkFill, [255, 253, 248], 2), size.join("x") + " MK fill " + home.mkFill);
    assert.ok(nearRgb(home.mkBg, [94, 11, 34], 2), size.join("x") + " MK circle " + home.mkBg);
    assert.ok(Number(home.mkWeight) >= 800, "MK weight " + home.mkWeight);
    assert.ok(nearRgb(home.mkBorder, [212, 176, 114], 2), size.join("x") + " MK gold border " + home.mkBorder);
    const mkContrast = contrast(home.mkFill || home.mkColor, home.mkBg);
    assert.ok(mkContrast >= 10, "MK contrast " + mkContrast);
    assert.doesNotMatch(home.hidden, /Компютърът на Тед|Меню на Тед|DeepShark · Тед/);

    await page.locator(".nda-c .att").click();
    await page.waitForSelector(".nda-plus", { state: "attached" });
    await page.waitForFunction(() => document.querySelectorAll(".nda-plus button").length >= 6);
    const plus = await page.evaluate(() => {
      const menus = [...document.querySelectorAll(".nda-plus")];
      const menu = menus[menus.length - 1];
      const titles = [...menu.querySelectorAll("button")].map((btn) => {
        const span = btn.querySelector("span") || btn;
        const small = btn.querySelector("small");
        const s = getComputedStyle(span);
        const b = getComputedStyle(btn);
        const sm = small && getComputedStyle(small);
        return {
          t: (span.childNodes[0] && span.childNodes[0].textContent || span.textContent || "").trim().slice(0, 48),
          color: s.color,
          fill: s.webkitTextFillColor,
          weight: s.fontWeight,
          btnColor: b.color,
          btnFill: b.webkitTextFillColor,
          smallColor: sm && sm.color,
          smallFill: sm && sm.webkitTextFillColor
        };
      });
      const kicker = menu.querySelector(".nda-kicker");
      const ks = kicker && getComputedStyle(kicker);
      const ms = getComputedStyle(menu);
      return {
        titles,
        kickerColor: ks && ks.color,
        kickerFill: ks && ks.webkitTextFillColor,
        menuBg: ms.backgroundColor,
        menuImage: ms.backgroundImage
      };
    });
    assert.ok(plus.titles.length >= 6, "plus menu titles missing");
    plus.titles.forEach((it) => {
      assert.ok(nearRgb(it.color, [38, 22, 18], 2), size.join("x") + " title color " + it.t + " " + it.color);
      assert.ok(nearRgb(it.fill, [38, 22, 18], 2), size.join("x") + " title fill " + it.t + " " + it.fill);
      assert.ok(nearRgb(it.btnColor, [38, 22, 18], 2), size.join("x") + " button color " + it.t + " " + it.btnColor);
      assert.ok(Number(it.weight) >= 700, size.join("x") + " title weight " + it.t + " " + it.weight);
      const ratio = contrast(it.fill || it.color, "rgb(255, 253, 248)");
      assert.ok(ratio > 10, size.join("x") + " title contrast " + it.t + " " + ratio);
      if (it.smallColor) {
        assert.ok(nearRgb(it.smallColor, [90, 68, 56], 2), size.join("x") + " subtitle " + it.t + " " + it.smallColor);
        assert.ok(nearRgb(it.smallFill, [90, 68, 56], 2), size.join("x") + " subtitle fill " + it.t + " " + it.smallFill);
      }
    });
    if (plus.kickerColor) {
      assert.ok(nearRgb(plus.kickerColor, [107, 13, 40], 2), size.join("x") + " kicker " + plus.kickerColor);
      assert.ok(nearRgb(plus.kickerFill, [107, 13, 40], 2), size.join("x") + " kicker fill " + plus.kickerFill);
    }

    const first = page.locator(".nda-plus button").first();
    await first.hover();
    const hover = await first.evaluate((btn) => {
      const span = btn.querySelector("span") || btn;
      const s = getComputedStyle(span);
      const b = getComputedStyle(btn);
      return { color: s.color, fill: s.webkitTextFillColor, bg: b.backgroundColor };
    });
    assert.ok(nearRgb(hover.color, [38, 22, 18], 2), size.join("x") + " hover title " + hover.color);
    assert.ok(nearRgb(hover.fill, [38, 22, 18], 2), size.join("x") + " hover fill " + hover.fill);

    if (process.env.TED_SHOTS) {
      fs.mkdirSync(process.env.TED_SHOTS, { recursive: true });
      await page.screenshot({ path: path.join(process.env.TED_SHOTS, "ted-chatgpt7-" + size[0] + ".png") });
    }
  } finally {
    await ctx.close();
  }
}

(async () => {
  const srcComputer = fs.readFileSync(path.join(root, "mobile/ted-computer.js"), "utf8");
  const srcDesk = fs.readFileSync(path.join(root, "mobile/ted-desk.mjs"), "utf8");
  assert.match(srcComputer, /Компютърът на DeepShark/);
  assert.doesNotMatch(srcComputer, /Компютърът на Тед/);
  assert.match(srcDesk, /Компютърът на DeepShark/);
  assert.match(srcDesk, /Меню на DeepShark/);
  assert.doesNotMatch(srcDesk, /Компютърът на Тед|Меню на Тед|DeepShark · Тед/);

  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || "/usr/bin/google-chrome",
    args: ["--no-sandbox", "--disable-dev-shm-usage"]
  });
  try {
    await runSize(browser, [390, 844]);
    await runSize(browser, [1280, 800]);
    console.log("DeepShark chatgpt7 + menu espresso titles, cream MK monogram, DeepShark labels OK");
  } finally {
    await browser.close();
  }
})().catch((err) => { console.error(err && err.stack || err); process.exitCode = 1; });
