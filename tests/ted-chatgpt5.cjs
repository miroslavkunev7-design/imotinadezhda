// CHROMIUM_PATH=/path/to/chrome node tests/ted-chatgpt5.cjs
// 390×844 and 1280×800: Red Satin Bordeaux liquid glass, Onyx pill contrast, no O... artifact, CRM DeepShark label.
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

async function runSize(browser, size) {
  const { ctx, page } = await openPage(browser, size);
  try {
    const crmBtn = await page.evaluate(() => {
      const btn = document.querySelector("#ndside .sb-ted");
      if (!btn) return null;
      const style = getComputedStyle(btn);
      const visible = style.display !== "none" && style.visibility !== "hidden" && btn.getBoundingClientRect().width > 2;
      return {
        visible,
        text: (btn.textContent || "").trim(),
        title: btn.getAttribute("title") || "",
        html: btn.innerHTML
      };
    });
    if (size[0] >= 1024) {
      assert.ok(crmBtn && crmBtn.visible, size.join("x") + " CRM sidebar DeepShark button missing");
      assert.equal(crmBtn.text, "DeepShark");
      assert.equal(crmBtn.title, "DeepShark");
      assert.doesNotMatch(crmBtn.html, /Тед/);
    }

    await page.locator(".nda-fab:visible, #ndside .sb-ted:visible").first().click();
    await page.waitForSelector(".nda-win:not([hidden])");
    await page.waitForSelector("[data-gpt-menu]");
    await page.waitForSelector(".nda-c .nda-lv");
    await page.waitForTimeout(400);

    const glass = await page.evaluate(() => {
      const win = document.querySelector(".nda-win");
      const side = document.querySelector(".nda-side");
      const head = document.querySelector(".nda-h");
      const composer = document.querySelector(".nda-c");
      const tip = document.querySelector(".nda-tip");
      const lv = document.querySelector(".nda-c .nda-lv");
      const lvText = lv && (lv.innerText || lv.textContent || "").replace(/\s+/g, " ").trim();
      const lvBox = lv && lv.getBoundingClientRect();
      const att = document.querySelector(".nda-c .att");
      const attBox = att && att.getBoundingClientRect();
      const cs = (el) => el && getComputedStyle(el);
      const sideS = cs(side), headS = cs(head), compS = cs(composer), tipS = cs(tip), lvS = cs(lv), winS = cs(win);
      return {
        winBg: winS && winS.backgroundImage,
        sideBg: sideS && sideS.backgroundImage,
        sideBlur: sideS && (sideS.backdropFilter || sideS.webkitBackdropFilter),
        sideBorder: sideS && sideS.borderRightColor,
        headBg: headS && (headS.backgroundColor + " " + headS.backgroundImage),
        headBlur: headS && (headS.backdropFilter || headS.webkitBackdropFilter),
        menuBlur: (() => { const m = document.querySelector("[data-gpt-menu]"); const s = m && getComputedStyle(m); return s && (s.backdropFilter || s.webkitBackdropFilter); })(),
        composerBg: composer && (compS.backgroundColor + " " + compS.backgroundImage),
        composerBlur: compS && (compS.backdropFilter || compS.webkitBackdropFilter),
        composerBorder: compS && compS.borderTopColor,
        tipBg: tipS && tipS.backgroundColor,
        tipBlur: tipS && (tipS.backdropFilter || tipS.webkitBackdropFilter),
        lvText,
        lvColor: lvS && lvS.color,
        lvFill: lvS && lvS.webkitTextFillColor,
        lvBg: lvS && (lvS.backgroundImage + " " + lvS.backgroundColor),
        lvWeight: lvS && lvS.fontWeight,
        lvW: lvBox && lvBox.width,
        lvH: lvBox && lvBox.height,
        lvScroll: lv && lv.scrollWidth,
        lvClient: lv && lv.clientWidth,
        attRight: attBox && attBox.right,
        lvLeft: lvBox && lvBox.left,
        overflow: document.documentElement.scrollWidth <= innerWidth + 1,
        composerText: (composer && composer.innerText) || "",
        winText: (win && win.innerText) || ""
      };
    });

    assert.match(String(glass.winBg), /twilight-villa-(?:pool(?:-desktop)?|sidebar)\.webp|gradient/i, "twilight background missing");
    assert.match(String(glass.sideBg), /twilight-villa-(?:pool(?:-desktop)?|sidebar)\.webp|gradient/i, "sidebar twilight background missing");
    assert.match(String(glass.sideBlur || "none"), /blur\(|none/, "sidebar backdrop-filter unexpected: " + glass.sideBlur);
    assert.match(String(glass.headBg), /rgba\(0, 0, 0, 0\)|transparent|gradient/i, "header glass missing: " + glass.headBg);
    assert.match(String(glass.menuBlur || glass.headBlur), /blur\(/, "header backdrop-filter missing: " + glass.headBlur);
    assert.match(String(glass.composerBlur), /blur\(/, "composer backdrop-filter missing: " + glass.composerBlur);
    assert.match(String(glass.tipBlur), /blur\(/, "chip backdrop-filter missing: " + glass.tipBlur);
    assert.match(String(glass.lvText), /Light/);
    assert.match(String((await page.locator(".nda-lv").getAttribute("aria-label")) || ""), /Onyx 7\.3/);
    assert.doesNotMatch(String(glass.lvText), /^O\.\.\./);
    assert.doesNotMatch(glass.composerText, /O\.\.\./);
    assert.ok(glass.lvW >= 64, size.join("x") + " effort pill too narrow: " + glass.lvW);
    assert.match(String(glass.lvText), /Light/, "effort pill text clipped: " + glass.lvText);
    assert.ok(Number(glass.lvWeight) >= 700, "Onyx pill weight " + glass.lvWeight);
    const lvContrast = contrast(glass.lvColor, "rgb(18, 28, 58)");
    assert.ok(lvContrast >= 7, "effort pill contrast " + lvContrast + " color " + glass.lvColor);
    assert.ok(glass.overflow, "horizontal overflow on home");
    const composerFit = await page.evaluate(() => {
      const c = document.querySelector(".nda-c");
      const att = document.querySelector(".nda-c .att");
      const lv = document.querySelector(".nda-c .nda-lv");
      const cr = c.getBoundingClientRect();
      const ar = att.getBoundingClientRect();
      const lr = lv.getBoundingClientRect();
      const sameRow = Math.abs(ar.top - lr.top) < 12;
      const overlap = !(ar.right <= lr.left + 0.5 || lr.right <= ar.left + 0.5 || ar.bottom <= lr.top + 0.5 || lr.bottom <= ar.top + 0.5);
      return { cw: cr.width, sameRow, overlap, lvRight: lr.right, vw: innerWidth, mainW: document.querySelector(".nda-main").getBoundingClientRect().width };
    });
    assert.ok(composerFit.mainW >= (size[0] <= 768 ? 300 : 700), size.join("x") + " main pane too narrow: " + composerFit.mainW);
    assert.ok(composerFit.cw >= (size[0] <= 768 ? 300 : 400), size.join("x") + " composer too narrow: " + composerFit.cw);
    assert.equal(composerFit.overlap, false, "Onyx pill overlaps + button");
    assert.ok(composerFit.lvRight <= composerFit.vw + 1, "Onyx pill clipped offscreen");

    await page.locator(".nda-c .att").click();
    await page.waitForSelector(".nda-plus", { state: "attached" });
    await page.waitForFunction(() => document.querySelectorAll(".nda-plus button").length >= 6);
    const plus = await page.evaluate(() => {
      const menus = [...document.querySelectorAll(".nda-plus")];
      const menu = menus[menus.length - 1];
      const ms = getComputedStyle(menu);
      const items = [...menu.querySelectorAll("button, input, .nda-kicker")].filter((el) => {
        const s = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        return s.display !== "none" && s.visibility !== "hidden" && r.width > 1 && r.height > 1;
      }).map((el) => {
        const r = el.getBoundingClientRect();
        return { t: (el.textContent || el.getAttribute("placeholder") || el.tagName).trim().slice(0, 40), x: r.x, y: r.y, r: r.right, b: r.bottom };
      }).filter((it) => {
        const mr = menu.getBoundingClientRect();
        return it.b > mr.y + 1 && it.y < mr.bottom - 1 && it.r > mr.x + 1 && it.x < mr.right - 1;
      });
      const mr = menu.getBoundingClientRect();
      return {
        items,
        menu: { x: mr.x, y: mr.y, r: mr.right, b: mr.bottom },
        blur: ms.backdropFilter || ms.webkitBackdropFilter,
        bg: ms.backgroundColor,
        vw: innerWidth,
        vh: innerHeight
      };
    });
    assert.match(String(plus.blur), /blur\(/, "plus menu backdrop-filter missing");
    plus.items.forEach((it) => {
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
    await page.waitForTimeout(500);
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => !document.querySelector(".nda-plus"));

    await page.click("[data-gpt-more-btn]");
    await page.waitForSelector("[data-gpt-more-menu]");
    const more = await page.evaluate(() => {
      const menu = document.querySelector("[data-gpt-more-menu]");
      const ms = getComputedStyle(menu);
      const mr = menu.getBoundingClientRect();
      const items = [...menu.querySelectorAll("button")].map((el) => {
        const r = el.getBoundingClientRect();
        return { t: (el.textContent || "").trim(), x: r.x, y: r.y, r: r.right, b: r.bottom };
      });
      return { items, blur: ms.backdropFilter || ms.webkitBackdropFilter, menu: { x: mr.x, y: mr.y, r: mr.right, b: mr.bottom }, vw: innerWidth, vh: innerHeight };
    });
    assert.match(String(more.blur), /blur\(/, "more menu backdrop-filter missing");
    assert.ok(more.menu.x >= -1 && more.menu.r <= more.vw + 1 && more.menu.y >= -1 && more.menu.b <= more.vh + 1, "more menu clipped");
    for (let i = 0; i < more.items.length; i++) {
      for (let j = i + 1; j < more.items.length; j++) {
        const a = more.items[i], b = more.items[j];
        const overlap = !(a.r <= b.x + 0.5 || b.r <= a.x + 0.5 || a.b <= b.y + 0.5 || b.b <= a.y + 0.5);
        assert.equal(overlap, false, "more items overlap: " + a.t + " / " + b.t);
      }
    }
    await page.click("[data-gpt-more-btn]");
    await page.waitForFunction(() => !document.querySelector("[data-gpt-more-menu]"));

    if (size[0] <= 768) {
      await page.click("[data-gpt-menu]");
      await page.waitForFunction(() => document.querySelector(".nda-win").classList.contains("nda-drawer"));
      await page.waitForTimeout(450);
    }
    await page.click('[data-act="agents"]');
    await page.waitForSelector(".nda-dot-hub");
    await page.waitForFunction(() => document.querySelectorAll(".nda-dot-list .nda-dot-row").length >= 5);
    const hub = await page.evaluate(() => {
      const hubEl = document.querySelector(".nda-dot-hub");
      const row = document.querySelector(".nda-dot-list .nda-dot-row");
      const hs = getComputedStyle(hubEl);
      const rs = getComputedStyle(row);
      return {
        hubBg: hs.backgroundImage,
        rowBg: rs.backgroundColor,
        rowBlur: rs.backdropFilter || rs.webkitBackdropFilter,
        overflow: document.documentElement.scrollWidth <= innerWidth + 1
      };
    });
    assert.match(String(hub.hubBg), /gradient/i, "Dot hub satin gradient missing");
    assert.match(String(hub.rowBlur), /blur\(/, "Dot row glass missing: " + hub.rowBlur);
    assert.ok(hub.overflow, "horizontal overflow on Dot hub");

    if (process.env.TED_SHOTS) {
      fs.mkdirSync(process.env.TED_SHOTS, { recursive: true });
      await page.screenshot({ path: path.join(process.env.TED_SHOTS, "ted-chatgpt5-" + size[0] + ".png") });
    }
  } finally {
    await ctx.close();
  }
}

(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || "/usr/bin/google-chrome",
    args: ["--no-sandbox", "--disable-dev-shm-usage"]
  });
  try {
    await runSize(browser, [390, 844]);
    await runSize(browser, [1280, 800]);
    console.log("DeepShark chatgpt5 satin Bordeaux glass, Onyx pill, composer, menus, CRM label OK");
  } finally {
    await browser.close();
  }
})().catch((err) => { console.error(err && err.stack || err); process.exitCode = 1; });
