// CHROMIUM_PATH=/path/to/chrome node tests/ted-chatgpt9.cjs
// 390×844 and 1280×800: ice3d cache-bust, composer mini-figurine, crisp subpage DeepShark title.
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
const SECTIONS = [
  ["new", "✨ Нов чат"],
  ["dot", "🐾 Dot"],
  ["agents", "🤖 Агенти"],
  ["site", "🌐 Сайт"],
  ["code", "💻 Кодекс"],
  ["projects", "📁 Проекти"],
  ["plugins", "🔌 Плъгини"],
  ["computer", "🖥️ Компютър"],
  ["cards", "📊 Карти / Планове"],
  ["learn", "🧠 Научено"]
];
const SUBPAGES = new Set(["dot", "agents", "code", "projects", "plugins"]);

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
    if (url.pathname === "/api/agents" || url.pathname.startsWith("/api/agents/")) {
      if (req.method() === "GET") return route.fulfill({ json: { ok: true, agents: LIVE_AGENTS } });
      let body = {};
      try { body = req.postDataJSON() || {}; } catch (e) {}
      if (url.pathname.endsWith("/message") || url.searchParams.get("op") === "message") {
        return route.fulfill({ json: { ok: true, reply: "Получено.", text: "Получено." } });
      }
      return route.fulfill({ json: { ok: true, agent: Object.assign({ id: body.id || "new-dot", name: body.name || "DOT", avatar_shape: body.avatar_shape, avatar_color: body.avatar_color, hidden: !!body.hidden }, body) } });
    }
    if (url.pathname === "/api/assistant") {
      let body = {};
      try { body = req.postDataJSON() || {}; } catch (e) {}
      const action = body.action || url.searchParams.get("action") || "";
      if (action === "agents_list") return route.fulfill({ json: { ok: true, agents: LIVE_AGENTS } });
      if (action === "plugins_list" || action === "site_chat_plugins") return route.fulfill({ json: { ok: true, plugins: [] } });
      if (action === "learn_list") return route.fulfill({ json: { ok: true, items: [] } });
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
  return { ctx, page };
}

function rgb(value) {
  const m = String(value || "").match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}
function nearRgb(value, expected, tol) {
  const c = rgb(value);
  if (!c) return false;
  return Math.abs(c[0] - expected[0]) <= tol && Math.abs(c[1] - expected[1]) <= tol && Math.abs(c[2] - expected[2]) <= tol;
}

async function openChat(page, size) {
  await page.locator(".nda-fab:visible, #ndside .sb-ted:visible").first().click();
  await page.waitForSelector(".nda-win:not([hidden])");
  await page.waitForSelector(".nda-win.nda-gpt-ready");
  await page.waitForSelector(".nda-c .att");
  await page.waitForTimeout(500);
  await page.waitForSelector("[data-gpt-menu]", { state: "visible" });
}

async function openSection(page, size, act) {
  if (size[0] < 900) {
    const drawer = await page.evaluate(() => document.querySelector(".nda-win").classList.contains("nda-drawer"));
    if (!drawer) await page.locator("[data-gpt-menu]").click();
    await page.waitForSelector(".nda-win.nda-drawer .nda-side");
    await page.waitForFunction(() => {
      const side = document.querySelector(".nda-win.nda-drawer .nda-side");
      if (!side) return false;
      const box = side.getBoundingClientRect();
      return box.width > 40 && box.left >= -1;
    });
  }
  const sel = act === "new" ? '.nda-side [data-act="new"]:not(.nda-glass-pill)' : '.nda-side [data-act="' + act + '"]';
  const target = page.locator(sel).first();
  if (!(await target.isVisible().catch(() => false))) {
    await page.evaluate(() => {
      const panel = document.querySelector(".nda-see-all-panel");
      if (panel) panel.hidden = false;
    });
    await page.waitForTimeout(150);
  }
  await target.evaluate((el) => el.scrollIntoView({ block: "center", inline: "nearest" }));
  await target.click({ force: true });
  await page.waitForTimeout(350);
}

async function visibleTed(page) {
  return page.evaluate(() => {
    const hits = [];
    const walk = (root) => {
      const text = (root.innerText || root.textContent || "");
      if (/Тед|\bTED\b/.test(text)) hits.push(text.slice(0, 180));
      root.querySelectorAll("*").forEach((el) => { if (el.shadowRoot) walk(el.shadowRoot); });
    };
    walk(document);
    return hits;
  });
}

async function auditSubpage(page, size, act) {
  const info = await page.evaluate(() => {
    const win = document.querySelector(".nda-win");
    const pageEl = win.querySelector(".nda-page");
    const side = win.querySelector(".nda-side");
    const foot = win.querySelector(".nda-foot");
    const list = win.querySelector(".nda-list");
    const back = pageEl && pageEl.querySelector("[data-back]");
    const cs = (el) => el && getComputedStyle(el);
    const imgs = [...(pageEl ? pageEl.querySelectorAll("img.nda-mascot") : [])];
    return {
      pageHidden: !pageEl || pageEl.hidden,
      pageBg: cs(pageEl) && cs(pageEl).backgroundColor,
      pageParent: pageEl && pageEl.parentElement && pageEl.parentElement.className,
      footDisplay: cs(foot) && cs(foot).display,
      listDisplay: cs(list) && cs(list).display,
      listHidden: list && list.hidden,
      sideDisplay: cs(side) && cs(side).display,
      sideBg: cs(side) && cs(side).backgroundImage,
      navColor: cs(side && side.querySelector(".nda-nav")) && cs(side.querySelector(".nda-nav")).color,
      backColor: back && cs(back).color,
      backBg: back && cs(back).backgroundColor,
      backWeight: back && cs(back).fontWeight,
      titleColor: cs(win.querySelector(".nda-h .nda-t b")) && cs(win.querySelector(".nda-h .nda-t b")).color,
      titleFill: cs(win.querySelector(".nda-h .nda-t b")) && cs(win.querySelector(".nda-h .nda-t b")).webkitTextFillColor,
      titleOpacity: cs(win.querySelector(".nda-h .nda-t b")) && cs(win.querySelector(".nda-h .nda-t b")).opacity,
      titleShadow: cs(win.querySelector(".nda-h .nda-t b")) && cs(win.querySelector(".nda-h .nda-t b")).textShadow,
      overflow: document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1 && win.scrollWidth <= win.clientWidth + 1,
      imgs: imgs.map((img) => ({
        src: img.getAttribute("src"),
        naturalWidth: img.naturalWidth,
        fit: getComputedStyle(img).objectFit,
        radius: getComputedStyle(img).borderRadius,
        w: img.getBoundingClientRect().width,
        h: img.getBoundingClientRect().height
      }))
    };
  });
  assert.equal(info.pageHidden, false, size.join("x") + " " + act + " page hidden");
  assert.match(String(info.pageParent), /nda-main/, size.join("x") + " " + act + " page not in main: " + info.pageParent);
  if (act === "dot") {
    const dot = await page.evaluate(() => {
      const pageEl = document.querySelector(".nda-page");
      const title = pageEl && pageEl.querySelector(".nda-mydots h1");
      const list = pageEl && pageEl.querySelector("[data-list]");
      const search = pageEl && pageEl.querySelector("[data-dots-search]");
      const plus = pageEl && pageEl.querySelector("[data-new] img");
      return {
        title: title && title.textContent,
        list: !!list,
        search: search && search.getAttribute("placeholder"),
        plus: plus && plus.getAttribute("src"),
        sapphire: pageEl && pageEl.classList.contains("nda-dot-sapphire-page")
      };
    });
    assert.ok(dot.sapphire, size.join("x") + " dot sapphire page missing");
    assert.equal(dot.title, "Моите DOT", size.join("x") + " Моите DOT title missing");
    assert.ok(dot.list, size.join("x") + " Моите DOT list missing");
    assert.ok(dot.search, size.join("x") + " Моите DOT search missing");
    assert.match(String(dot.plus), /add-icon\.png/, size.join("x") + " plus button missing");
  } else if (act === "plugins") {
    assert.ok(info.backColor && nearRgb(info.backColor, [255, 255, 255], 20), size.join("x") + " plugins close color " + info.backColor);
  } else {
    assert.ok(nearRgb(info.pageBg, [251, 246, 236], 8), size.join("x") + " " + act + " opaque ivory " + info.pageBg);
    assert.ok(info.backColor && nearRgb(info.backColor, [38, 22, 18], 8), size.join("x") + " " + act + " back color " + info.backColor);
    assert.ok(Number(info.backWeight) >= 700, size.join("x") + " " + act + " back weight " + info.backWeight);
    assert.ok(nearRgb(info.titleColor, [38, 22, 18], 8) || nearRgb(info.titleFill, [38, 22, 18], 8), size.join("x") + " " + act + " DeepShark title " + info.titleColor + " / " + info.titleFill);
    assert.equal(String(info.titleOpacity), "1", size.join("x") + " " + act + " title opacity " + info.titleOpacity);
    assert.ok(!info.titleShadow || info.titleShadow === "none", size.join("x") + " " + act + " title shadow " + info.titleShadow);
  }
  assert.equal(info.footDisplay, "none", size.join("x") + " " + act + " composer still visible");
  assert.ok(info.listHidden || info.listDisplay === "none", size.join("x") + " " + act + " chat list bleed");
  assert.ok(info.overflow, size.join("x") + " " + act + " horizontal overflow");
  if (size[0] >= 900) {
    assert.notEqual(info.sideDisplay, "none", size.join("x") + " " + act + " sidebar missing");
    assert.match(String(info.sideBg), /twilight-villa-(?:pool(?:-desktop)?|sidebar)\.webp/, size.join("x") + " " + act + " ivory sidebar " + info.sideBg);
    assert.ok(nearRgb(info.navColor, [255, 255, 255], 20) || nearRgb(info.navColor, [38, 22, 18], 8) || nearRgb(info.navColor, [107, 13, 40], 12), size.join("x") + " " + act + " nav color " + info.navColor);
  }
  if (act === "agents") {
    assert.ok(info.imgs.length >= 5, size.join("x") + " " + act + " avatars missing");
    info.imgs.forEach((img) => {
      assert.ok(img.naturalWidth > 0, size.join("x") + " avatar failed " + img.src);
      assert.match(String(img.src), /\?v=ice3d$/, size.join("x") + " avatar cache " + img.src);
      assert.equal(img.fit, "contain", size.join("x") + " avatar cropped " + img.src + " " + img.fit);
      assert.ok(img.w > 20 && img.h > 20, size.join("x") + " avatar too small " + img.src);
    });
  }
}

async function runSize(browser, size) {
  const { ctx, page } = await openPage(browser, size);
  try {
    await openChat(page, size);
    const home = await page.evaluate(() => {
      const win = document.querySelector(".nda-win");
      const side = document.querySelector(".nda-side");
      const cs = (el) => el && getComputedStyle(el);
      return {
        winBg: cs(win) && cs(win).backgroundImage,
        sideBg: cs(side) && cs(side).backgroundImage,
        viewport: document.querySelector('meta[name="viewport"]') && document.querySelector('meta[name="viewport"]').content,
        overflow: document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1
      };
    });
    assert.match(String(home.winBg), /twilight-villa-(?:pool(?:-desktop)?|sidebar)\.webp/, "villa backdrop missing");
    assert.match(String(home.sideBg), /twilight-villa-(?:pool(?:-desktop)?|sidebar)\.webp/, "ivory sidebar missing: " + home.sideBg);
    assert.match(String(home.viewport), /viewport-fit=cover/);
    assert.ok(home.overflow, size.join("x") + " home overflow");

    const composer = await page.evaluate(() => {
      const pill = document.querySelector(".nda-c .nda-lv");
      const img = pill && pill.querySelector("img.nda-lv-face, img.nda-mascot");
      const wrap = pill && pill.querySelector(".nda-mascot-wrap, .nda-ice-stage, .nda-mascot-frame, .nda-ice-pedestal");
      const extras = [...document.querySelectorAll(".nda-c > .nda-mascot-wrap, .nda-c > .nda-lv-face, .nda-c > img.nda-mascot")];
      const box = img && img.getBoundingClientRect();
      const pillBox = pill && pill.getBoundingClientRect();
      const cs = img && getComputedStyle(img);
      return {
        src: img && img.getAttribute("src"),
        w: box && box.width,
        h: box && box.height,
        fit: cs && cs.objectFit,
        bg: cs && cs.backgroundColor,
        border: cs && cs.borderTopWidth,
        wrap: !!wrap,
        extras: extras.length,
        inside: !!(box && pillBox && box.left >= pillBox.left - 1 && box.right <= pillBox.right + 1 && box.top >= pillBox.top - 1 && box.bottom <= pillBox.bottom + 1)
      };
    });
    const pillText = await page.locator(".nda-c .nda-lv").innerText();
    assert.match(String(pillText), /Light/, size.join("x") + " effort pill missing Light: " + pillText);
    assert.equal(composer.extras, 0, size.join("x") + " figurine sitting beside pill");

    await page.locator(".nda-lv").click();
    await page.waitForSelector(".nda-lvs");
    const faces = await page.evaluate(() => {
      const pill = document.querySelector(".nda-c .nda-lv");
      const opts = [...document.querySelectorAll(".nda-lvs button")].map((btn) => (btn.textContent || "").trim());
      return { pillText: pill && (pill.innerText || pill.textContent || "").replace(/\s+/g, " ").trim(), opts };
    });
    assert.match(String(faces.pillText), /Light/, size.join("x") + " effort pill missing Light: " + faces.pillText);
    assert.ok(faces.opts.length >= 5, size.join("x") + " effort options " + faces.opts.length);
    await page.keyboard.press("Escape");

    for (const [act] of SECTIONS) {
      await openSection(page, size, act);
      if (SUBPAGES.has(act)) await auditSubpage(page, size, act);
      if (act === "computer" || act === "learn") {
        await page.waitForTimeout(500);
        const ted = await visibleTed(page);
        assert.equal(ted.length, 0, size.join("x") + " " + act + " still shows Тед: " + ted.join(" | "));
        await page.keyboard.press("Escape");
        await page.waitForTimeout(200);
      }
      if (act === "site" || act === "cards") {
        const foot = await page.evaluate(() => getComputedStyle(document.querySelector(".nda-foot")).display);
        assert.notEqual(foot, "none", size.join("x") + " " + act + " composer hidden on chat");
      }
      if (SUBPAGES.has(act)) {
        if (act === "dot") {
          if (size[0] < 900) await page.locator('.nda-tabdock [data-tab="home"]').click();
          else await page.locator('.nda-side [data-act="new"]:not(.nda-glass-pill)').first().click({ force: true });
        } else {
          await page.locator(".nda-page [data-back]").click();
        }
        await page.waitForTimeout(200);
        const foot = await page.evaluate(() => getComputedStyle(document.querySelector(".nda-foot")).display);
        assert.notEqual(foot, "none", size.join("x") + " composer not restored after " + act);
      }
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
      assert.ok(overflow, size.join("x") + " overflow after " + act);
    }

    const loaded = await page.evaluate(async () => {
      const files = Array.from({ length: 25 }, (_, i) => "dot-" + String(i + 1).padStart(2, "0"));
      const names = ["fox","owl","panther","wolf","dragon","bear","eagle","chameleon","otter","lion","hedgehog","octopus","rabbit","penguin","deer","jelly","squirrel","elephant","husky","turtle","cat","red-panda","koala","whale","lynx"];
      const out = [];
      for (let i = 0; i < 25; i++) {
        const src = "/mobile/avatars/dot/" + files[i] + "-" + names[i] + ".webp?v=ice3d";
        const img = new Image();
        const ok = await new Promise((resolve) => { img.onload = () => resolve(img.naturalWidth); img.onerror = () => resolve(0); img.src = src; });
        out.push({ src, w: ok });
      }
      return out;
    });
    loaded.forEach((img) => assert.ok(img.w > 0, "missing ice avatar " + img.src));

    if (process.env.TED_SHOTS) {
      fs.mkdirSync(process.env.TED_SHOTS, { recursive: true });
      await page.screenshot({ path: path.join(process.env.TED_SHOTS, "ted-chatgpt9-" + size[0] + ".png") });
      await page.locator(".nda-c").screenshot({ path: path.join(process.env.TED_SHOTS, "ted-chatgpt9-composer-" + size[0] + ".png") });
      await openSection(page, size, "dot");
      await page.screenshot({ path: path.join(process.env.TED_SHOTS, "ted-chatgpt9-dot-" + size[0] + ".png") });
      if (size[0] < 900) await page.locator('.nda-tabdock [data-tab="home"]').click();
      else await page.locator('.nda-side [data-act="new"]:not(.nda-glass-pill)').first().click({ force: true });
    }
  } finally {
    await ctx.close();
  }
}

(async () => {
  const srcComputer = fs.readFileSync(path.join(root, "mobile/ted-computer.js"), "utf8");
  const srcHabits = fs.readFileSync(path.join(root, "mobile/ted-habits.js"), "utf8");
  assert.match(srcComputer, /облачен браузър на DeepShark/);
  assert.doesNotMatch(srcComputer, /Тед/);
  assert.match(srcHabits, /Как да работи DeepShark/);
  assert.match(srcHabits, /Кои инструкции ще избере DeepShark\?/);
  assert.doesNotMatch(srcHabits, /Тед/);

  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || "/usr/bin/google-chrome",
    args: ["--no-sandbox", "--disable-dev-shm-usage"]
  });
  try {
    await runSize(browser, [390, 844]);
    await runSize(browser, [1280, 800]);
    console.log("DeepShark chatgpt9 ice3d cache, composer figurine, subpage title audit OK");
  } finally {
    await browser.close();
  }
})().catch((err) => { console.error(err && err.stack || err); process.exitCode = 1; });
