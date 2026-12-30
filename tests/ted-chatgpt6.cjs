// CHROMIUM_PATH=/path/to/chrome node tests/ted-chatgpt6.cjs
// 390×844 and 1280×800: open twilight villa, cream-pearl composer, ivory sidebar, DeepShark ChatGPT Pro shell.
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
function px(value) { return parseFloat(String(value || "0")) || 0; }

async function runSize(browser, size) {
  const { ctx, page } = await openPage(browser, size);
  try {
    const crmBtn = await page.evaluate(() => {
      const btn = document.querySelector("#ndside .sb-ted");
      if (!btn) return null;
      const style = getComputedStyle(btn);
      const visible = style.display !== "none" && style.visibility !== "hidden" && btn.getBoundingClientRect().width > 2;
      return { visible, text: (btn.textContent || "").trim(), title: btn.getAttribute("title") || "", html: btn.innerHTML };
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
    await page.waitForSelector(".nda-greet.nda-glass-text");
    await page.waitForSelector(".nda-disclaimer");
    await page.waitForTimeout(400);

    const home = await page.evaluate(() => {
      const win = document.querySelector(".nda-win");
      const side = document.querySelector(".nda-side");
      const head = document.querySelector(".nda-h");
      const composer = document.querySelector(".nda-c");
      const greet = document.querySelector(".nda-greet");
      const hello = document.querySelector(".nda-hello");
      const tip = document.querySelector(".nda-tip");
      const lv = document.querySelector(".nda-c .nda-lv");
      const att = document.querySelector(".nda-c .att");
      const mic = document.querySelector(".nda-c .mic");
      const voice = document.querySelector(".nda-c .dotcall");
      const menuBtn = document.querySelector("[data-gpt-menu]");
      const moreBtn = document.querySelector("[data-gpt-more-btn]");
      const closeBtn = document.querySelector(".nda-h .nda-x");
      const word = document.querySelector(".nda-side .nda-word");
      const nav = document.querySelector(".nda-nav");
      const kicker = document.querySelector(".nda-kicker");
      const disclaimer = document.querySelector(".nda-disclaimer");
      const cs = (el) => el && getComputedStyle(el);
      const box = (el) => el && el.getBoundingClientRect();
      const winS = cs(win), sideS = cs(side), headS = cs(head), compS = cs(composer), greetS = cs(greet);
      const tipS = cs(tip), lvS = cs(lv), attS = cs(att), voiceS = cs(voice), menuS = cs(menuBtn), navS = cs(nav), wordS = cs(word);
      return {
        winBg: winS && winS.backgroundImage,
        headBg: headS && (headS.backgroundColor + " " + headS.backgroundImage),
        headBorder: headS && headS.borderBottomWidth,
        menuW: box(menuBtn) && box(menuBtn).width,
        menuH: box(menuBtn) && box(menuBtn).height,
        menuBg: menuS && menuS.backgroundColor,
        menuBlur: menuS && (menuS.backdropFilter || menuS.webkitBackdropFilter),
        moreW: box(moreBtn) && box(moreBtn).width,
        closeW: box(closeBtn) && box(closeBtn).width,
        greetFont: greetS && greetS.fontFamily,
        greetWeight: greetS && greetS.fontWeight,
        greetSize: greetS && greetS.fontSize,
        greetClip: greetS && (greetS.backgroundClip || greetS.webkitBackgroundClip),
        hello: hello && hello.textContent,
        composerBg: composer && (compS.backgroundImage + " " + compS.backgroundColor),
        composerRadius: compS && compS.borderRadius,
        composerColor: cs(composer.querySelector("textarea")) && cs(composer.querySelector("textarea")).color,
        placeholder: composer && composer.querySelector("textarea") && composer.querySelector("textarea").placeholder,
        attBg: attS && attS.backgroundColor,
        voiceBg: voiceS && voiceS.backgroundImage,
        micColor: mic && cs(mic).color,
        lvText: lv && (lv.innerText || lv.textContent || "").replace(/\s+/g, " ").trim(),
        lvColor: lvS && lvS.color,
        lvBg: lvS && (lvS.backgroundColor + " " + lvS.backgroundImage),
        tipBlur: tipS && (tipS.backdropFilter || tipS.webkitBackdropFilter),
        sideBg: sideS && sideS.backgroundImage,
        sideColor: navS && navS.color,
        sideWeight: navS && navS.fontWeight,
        wordColor: wordS && wordS.color,
        kickerColor: kicker && cs(kicker).color,
        disclaimer: disclaimer && disclaimer.textContent,
        overflow: document.documentElement.scrollWidth <= innerWidth + 1,
        winText: (win && win.innerText) || "",
        sideW: box(side) && box(side).width
      };
    });

    assert.match(String(home.winBg), /twilight-villa-(?:pool(?:-desktop)?|sidebar)\.webp/, "villa backdrop missing");
    assert.doesNotMatch(String(home.winBg), /rgba\(94, 11, 34, 0\.38\)/, "heavy burgundy villa tint still present");
    assert.match(String(home.headBg), /rgba\(0, 0, 0, 0\)|transparent/, "header is not transparent: " + home.headBg);
    assert.ok(px(home.headBorder) === 0, "header still has a bar border");
    assert.ok(home.menuW >= 42 && home.menuH >= 42, "menu button size " + home.menuW + "x" + home.menuH);
    assert.match(String(home.menuBlur), /blur\(/, "header glass blur missing");
    assert.ok(home.moreW >= 42 && home.closeW >= 42, "top-right glass buttons too small");
    assert.match(String(home.greetFont), /Playfair Display|Georgia|Times New Roman/i, "greeting is not luxury serif: " + home.greetFont);
    assert.ok(Number(home.greetWeight) >= 700, "greeting weight " + home.greetWeight);
    assert.ok(px(home.greetSize) >= 31, "greeting size " + home.greetSize);
    assert.match(String(home.greetClip), /text/);
    assert.match(String(home.hello), /Здравей отново, Тестов/);
    assert.match(String(home.composerBg), /rgba\(18,\s*28,\s*58|rgba\(255,\s*255,\s*255/i, "frosted composer missing: " + home.composerBg);
    assert.match(String(home.voiceBg), /225,\s*29,\s*72|#e11d48|159,\s*18,\s*57|#9f1239|255,\s*107,\s*122/i, "voice button missing: " + home.voiceBg);
    assert.ok(px(home.composerRadius) >= 28, "composer radius " + home.composerRadius);
    assert.equal(home.placeholder, size[0] < 430 ? "Напишете…" : "Попитайте DeepShark...");
    assert.match(String(home.lvText), /Light/);
    assert.match(String(await page.locator(".nda-h").innerText()), /Onyx 7\.3/);
    const lvContrast = contrast(home.lvColor, "rgb(18, 28, 58)");
    assert.ok(lvContrast >= 7, "Onyx pill contrast " + lvContrast + " color " + home.lvColor);
    assert.match(String(home.tipBlur), /blur\(/, "chip glass missing");
    assert.match(String(home.sideBg), /twilight-villa-(?:pool(?:-desktop)?|sidebar)\.webp/, "villa sidebar missing: " + home.sideBg);
    const navRgb = rgb(home.sideColor);
    assert.ok(navRgb && navRgb[0] > 220 && navRgb[1] > 220 && navRgb[2] > 220, "sidebar text not light: " + home.sideColor);
    assert.ok(Number(home.sideWeight) >= 700, "sidebar nav weight " + home.sideWeight);
    const wordRgb = rgb(home.wordColor);
    if (wordRgb) assert.ok(wordRgb[0] > 50, "DeepShark brand color " + home.wordColor);
    assert.match(String(await page.locator(".nda-h").innerText()), /DeepShark/);
    assert.match(String(home.disclaimer), /DeepShark може да греши/);
    assert.ok(home.overflow, "horizontal overflow on home");
    assert.doesNotMatch(home.winText, /Тед/);
    if (size[0] <= 768) assert.ok(home.sideW >= 300, "mobile drawer too narrow: " + home.sideW);

    const composerFit = await page.evaluate(() => {
      const c = document.querySelector(".nda-c");
      const att = document.querySelector(".nda-c .att");
      const lv = document.querySelector(".nda-c .nda-lv");
      const cr = c.getBoundingClientRect();
      const ar = att.getBoundingClientRect();
      const lr = lv.getBoundingClientRect();
      const overlap = !(ar.right <= lr.left + 0.5 || lr.right <= ar.left + 0.5 || ar.bottom <= lr.top + 0.5 || lr.bottom <= ar.top + 0.5);
      return { cw: cr.width, overlap, lvRight: lr.right, vw: innerWidth };
    });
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
      return { items, menu: { x: mr.x, y: mr.y, r: mr.right, b: mr.bottom }, blur: ms.backdropFilter || ms.webkitBackdropFilter, color: ms.color, vw: innerWidth, vh: innerHeight };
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
    await page.waitForTimeout(400);
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => !document.querySelector(".nda-plus"));

    await page.click("[data-gpt-more-btn]");
    await page.waitForSelector("[data-gpt-more-menu]");
    const more = await page.evaluate(() => {
      const menu = document.querySelector("[data-gpt-more-menu]");
      const mr = menu.getBoundingClientRect();
      const items = [...menu.querySelectorAll("button")].map((el) => {
        const r = el.getBoundingClientRect();
        return { t: (el.textContent || "").trim(), x: r.x, y: r.y, r: r.right, b: r.bottom };
      });
      return { items, menu: { x: mr.x, y: mr.y, r: mr.right, b: mr.bottom }, vw: innerWidth, vh: innerHeight };
    });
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
      const drawer = await page.evaluate(() => {
        const side = document.querySelector(".nda-side");
        const nav = document.querySelector(".nda-nav");
        const r = side.getBoundingClientRect();
        return { w: r.width, color: getComputedStyle(nav).color, text: side.innerText };
      });
      assert.ok(drawer.w >= 300, "open drawer width " + drawer.w);
      const dRgb = rgb(drawer.color);
      assert.ok(dRgb && dRgb[0] > 220, "drawer text contrast " + drawer.color);
      assert.doesNotMatch(drawer.text, /Тед/);
    }

    await page.click('[data-act="agents"]');
    await page.waitForSelector(".nda-dot-hub");
    await page.waitForFunction(() => document.querySelectorAll(".nda-dot-list .nda-dot-row").length >= 5);
    const hub = await page.evaluate(() => {
      const rows = [...document.querySelectorAll(".nda-dot-list .nda-dot-row")].map((r) => {
        const wrap = r.querySelector(".nda-mascot-wrap");
        const ws = wrap && getComputedStyle(wrap);
        return { anim: ws && ws.animationName, perspective: ws && ws.perspective };
      });
      return {
        wraps: document.querySelectorAll(".nda-dot-list .nda-mascot-wrap").length,
        rows,
        overflow: document.documentElement.scrollWidth <= innerWidth + 1,
        text: document.querySelector(".nda-win").innerText
      };
    });
    assert.equal(hub.wraps, 5);
    hub.rows.forEach((r) => {
      assert.match(String(r.perspective), /700px/);
      assert.match(String(r.anim), /ndaAvatar3DFloat/);
    });
    assert.ok(hub.overflow, "horizontal overflow on Dot hub");
    assert.doesNotMatch(hub.text, /Тед/);

    if (process.env.TED_SHOTS) {
      fs.mkdirSync(process.env.TED_SHOTS, { recursive: true });
      await page.screenshot({ path: path.join(process.env.TED_SHOTS, "ted-chatgpt6-" + size[0] + ".png") });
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
    console.log("DeepShark chatgpt6 twilight villa, cream composer, ivory sidebar, menus, and 3D avatars OK");
  } finally {
    await browser.close();
  }
})().catch((err) => { console.error(err && err.stack || err); process.exitCode = 1; });
