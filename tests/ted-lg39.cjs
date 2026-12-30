// CHROMIUM_PATH=/path/to/chrome node tests/ted-lg39.cjs
// lg39: royal-blue sidebar, real plugins, in-chat site-login popup.
"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");
const sharp = require("sharp");
const root = path.resolve(__dirname, "..");
const host = "https://crm.test";
const uid = "11111111-2222-4333-8444-555555555551";
const OUT = process.env.LG39_SHOTS || "/opt/cursor/artifacts/lg39-verify";
const REF = "/cursor/stores/bot/ui-refs-t449u/sidebar-ref-t482u.png";
const PROJECTS = [
  { id: "p1", title: "Агент Инвестиции" },
  { id: "p2", title: "Персонажи и Дигитални активи" },
  { id: "p3", title: "Огледи Варна" },
  { id: "p4", title: "Договори 2026" }
];
const THREADS = [
  { id: "t-home", title: "Дизайни за начална страница", pinned: false, archived: false, at: Date.now() - 1000, messages: [{ role: "user", text: "здравей" }] },
  { id: "t-pin", title: "Закачен чат", pinned: true, archived: false, at: Date.now() - 2000, messages: [{ role: "user", text: "пин" }] }
];

function crm(id) {
  const session = { user: { id }, access_token: "test-token" };
  const spaces = {
    chat: {
      current: "t-home",
      threads: [
        { id: "t-home", title: "Дизайни за начална страница", pinned: false, archived: false, at: Date.now() - 1000, messages: [{ role: "user", text: "здравей" }] },
        { id: "t-pin", title: "Закачен чат", pinned: true, archived: false, at: Date.now() - 2000, messages: [{ role: "user", text: "пин" }] }
      ],
      projects: [],
      tasks: [],
      custom: {}
    }
  };
  const client = {
    auth: {
      getSession: async () => ({ data: { session }, error: null }),
      getUser: async () => ({ data: { user: session.user }, error: null }),
      onAuthStateChange() { return { data: { subscription: { unsubscribe() {} } } }; }
    },
    rpc: async () => ({ data: { total: 0 }, error: null }),
    storage: { from: () => ({ list: async () => ({ data: [], error: null }) }) },
    from(table) {
      const q = { table, _write: null, then(ok) { return Promise.resolve({ data: [], error: null }).then(ok); } };
      q.select = () => q; q.eq = () => q; q.order = () => q; q.limit = () => q;
      q.insert = (row) => { q._write = row; return q; };
      q.update = (row) => { q._write = row; return q; };
      q.maybeSingle = async () => {
        if (table === "nd_ted_spaces") {
          if (q._write) {
            spaces.chat = q._write.payload || spaces.chat;
            return { data: { owner_id: id, space: "chat", version: q._write.version, payload: spaces.chat }, error: null };
          }
          return { data: { owner_id: id, space: "chat", version: 1, payload: spaces.chat }, error: null };
        }
        return { data: null, error: null };
      };
      q.single = q.maybeSingle;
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

function rgb(value) {
  const m = String(value || "").match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

async function openChat(browser, size) {
  const plugins = [
    { id: "imot_bg", provider: "imot_bg", name: "imot.bg", connected: false, auth_type: "password", permission_mode: "ask" },
    { id: "gmail", provider: "gmail", name: "Gmail", connected: false, auth_type: "oauth2", oauth_url: "/api/connectors/gmail/oauth/start", permission_mode: "ask" }
  ];
  const calls = [];
  const ctx = await browser.newContext({
    viewport: { width: size[0], height: size[1] },
    isMobile: size[0] < 900, hasTouch: size[0] < 900
  });
  await ctx.route("**/*", (route) => {
    const req = route.request(), url = new URL(req.url());
    if (url.origin !== host) return route.abort();
    if (url.pathname === "/api/agents" || url.pathname.startsWith("/api/agents/")) {
      if (req.method() === "GET") return route.fulfill({ json: { ok: true, agents: [] } });
      return route.fulfill({ json: { ok: true, agent: { id: "dot-1", name: "DOT" } } });
    }
    if (url.pathname === "/api/assistant") {
      let body = {};
      try { body = req.postDataJSON() || {}; } catch (e) {}
      const action = body.action || url.searchParams.get("action") || "";
      calls.push({ action, body, method: req.method() });
      if (action === "plugins_list" || action === "site_chat_plugins") return route.fulfill({ json: { ok: true, plugins } });
      if (action === "projects_list") return route.fulfill({ json: { ok: true, items: PROJECTS } });
      if (action === "plugins_connect") {
        if (!body.password && !(body.fields && body.fields.password)) {
          return route.fulfill({ status: 422, json: { ok: false, error: "Въведете парола.", detail: "Въведете парола.", fields: { password: "Въведете парола." } } });
        }
        const hit = plugins.find((p) => p.id === (body.plugin_id || body.provider));
        if (hit) { hit.connected = true; hit.account_label = "broker"; }
        return route.fulfill({ json: { ok: true, connected: true } });
      }
      if (action === "plugins_disconnect") {
        const hit = plugins.find((p) => p.id === (body.plugin_id || body.provider));
        if (hit) hit.connected = false;
        return route.fulfill({ json: { ok: true, connected: false } });
      }
      if (action === "plugins_permission") {
        const hit = plugins.find((p) => p.id === (body.plugin_id || body.provider));
        if (hit) hit.permission_mode = body.permission_mode;
        return route.fulfill({ json: { ok: true, permission_mode: body.permission_mode } });
      }
      if (action === "plugins_oauth_start") return route.fulfill({ json: { ok: true, url: "https://oauth.test/start" } });
      if (action === "site_login_submit") {
        if (body.password === "need-otp") {
          return route.fulfill({ json: { ok: true, status: "otp_required", site_login_required: { type: "site_login_required", challenge_id: "ch-otp", domain: "imot.bg", url: "https://imot.bg/login", challenge_type: "otp_2fa", has_saved_login: false } } });
        }
        return route.fulfill({ json: { ok: true, status: "ok" } });
      }
      if (action === "site_login_cancel" || action === "computer_take_control") return route.fulfill({ json: { ok: true } });
      if (action === "agents_list") return route.fulfill({ json: { ok: true, agents: [] } });
      if (body.messages) {
        return route.fulfill({
          json: {
            ok: true,
            text: "Нужен е вход в сайта.",
            site_login_required: {
              type: "site_login_required",
              challenge_id: "ch-login",
              title: "Вход в imot.bg",
              domain: "imot.bg",
              url: "https://imot.bg/login",
              challenge_type: "login",
              has_saved_login: true,
              can_take_control: true
            }
          }
        });
      }
      return route.fulfill({ json: { ok: true, runtime: { available: false }, messages: [], items: PROJECTS, models: [], approvals: [] } });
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
  await page.waitForSelector(".nda-side");
  await page.waitForTimeout(400);
  return { ctx, page, calls, plugins };
}

async function openDrawer(page, size) {
  if (size[0] < 900) {
    for (let i = 0; i < 4; i++) {
      const open = await page.evaluate(() => document.querySelector(".nda-win").classList.contains("nda-drawer"));
      if (open) break;
      const home = page.locator('.nda-tabdock [data-tab="home"]');
      if (await page.evaluate(() => document.querySelector(".nda-win").classList.contains("nda-hub-open") || document.querySelector(".nda-win").classList.contains("nda-dot-open"))) {
        if (await home.count()) await home.click({ force: true });
        await page.waitForTimeout(150);
      }
      await page.locator("[data-gpt-menu]").click({ force: true });
      await page.waitForTimeout(200);
    }
    await page.waitForSelector(".nda-win.nda-drawer .nda-side");
    await page.waitForTimeout(150);
  }
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || "/usr/local/bin/google-chrome",
    args: ["--no-sandbox", "--disable-dev-shm-usage"]
  });

  const mobile = await openChat(browser, [390, 844]);
  await openDrawer(mobile.page, [390, 844]);
  const mobileInfo = await mobile.page.evaluate(() => {
    const side = document.querySelector(".nda-side");
    const cs = getComputedStyle(side);
    const labels = [...side.querySelectorAll(".nda-side-primary-item span:last-child")].map((el) => el.textContent.trim());
    const neu = side.querySelector(".nda-new-sapphire");
    return {
      labels,
      pinned: side.querySelector(".nda-sec-title") && side.querySelector(".nda-sec-title").textContent,
      chats: [...side.querySelectorAll("h2.nda-sec-title")].map((el) => el.textContent),
      seeAll: side.querySelector('[data-act="see-all"]') && side.querySelector('[data-act="see-all"]').textContent,
      neu: neu && neu.textContent.replace(/\s+/g, " ").trim(),
      search: !!side.querySelector('[data-act="search"]'),
      settings: !!side.querySelector('[data-act="settings"]'),
      bg: cs.backgroundImage,
      color: cs.color,
      neuBg: neu && getComputedStyle(neu).backgroundImage + " " + getComputedStyle(neu).backgroundColor,
      dock: !!document.querySelector(".nda-tabdock [data-tab='dot']")
    };
  });
  assert.deepEqual(mobileInfo.labels, ["Начало", "Моите DOT", "Повече"]);
  const mobileDotIco = await mobile.page.evaluate(() => {
    const home = document.querySelector('.nda-side [data-act="new"] .nda-side-ico svg');
    const more = document.querySelector('.nda-side [data-act="hub"] .nda-side-ico svg');
    const dot = document.querySelector('.nda-side [data-act="dot"] .nda-side-ico svg');
    const box = (el) => el && el.getBoundingClientRect();
    const style = (el) => el && getComputedStyle(el);
    return {
      html: dot && dot.outerHTML,
      smile: !!(dot && dot.querySelector('circle[cx="12"][cy="12"][r="8"]')),
      robot: !!(dot && dot.querySelector('rect[rx="6.3"]') && dot.querySelector('circle[cx="3.55"]')),
      homeStroke: style(home) && style(home).stroke,
      moreStroke: style(more) && style(more).stroke,
      dotStroke: style(dot) && style(dot).stroke,
      homeBox: box(home),
      moreBox: box(more),
      dotBox: box(dot),
      homeWidth: style(home) && style(home).strokeWidth,
      dotWidth: style(dot) && style(dot).strokeWidth
    };
  });
  assert.ok(mobileDotIco.robot && !mobileDotIco.smile, "mobile Моите DOT still uses the smiley icon");
  assert.equal(mobileDotIco.dotStroke, mobileDotIco.homeStroke);
  assert.equal(mobileDotIco.dotStroke, mobileDotIco.moreStroke);
  assert.equal(Math.round(mobileDotIco.dotBox.width), Math.round(mobileDotIco.homeBox.width));
  assert.equal(Math.round(mobileDotIco.dotBox.height), Math.round(mobileDotIco.moreBox.height));
  assert.ok(mobileInfo.chats.includes("Закачено") && mobileInfo.chats.includes("Чатове"));
  assert.match(mobileInfo.seeAll, /Вижте всички/);
  assert.match(mobileInfo.neu, /Нов/);
  assert.ok(mobileInfo.search && mobileInfo.settings);
  assert.match(String(mobileInfo.bg), /linear-gradient\(rgba\(102, 144, 230/);
  assert.doesNotMatch(String(mobileInfo.neuBg).toLowerCase(), /lime|#b6ff|#c6ff|rgb\(198,\s*255/);
  assert.ok(mobileInfo.dock, "lg38 dock missing");
  await mobile.page.screenshot({ path: path.join(OUT, "sidebar-mobile.png") });
  if (fs.existsSync(REF)) await sideBySide(path.join(OUT, "sidebar-mobile.png"), REF, path.join(OUT, "sidebar-mobile-vs-ref.png"), 390, 844);
  else fs.copyFileSync(path.join(OUT, "sidebar-mobile.png"), path.join(OUT, "sidebar-mobile-vs-ref.png"));

  await mobile.page.locator('.nda-side [data-act="see-all"]').click();
  await mobile.page.waitForTimeout(200);
  const pinnedCount = await mobile.page.locator("[data-proj-list] [data-project-id]").count();
  assert.ok(pinnedCount >= 4, "see-all did not expand pinned projects: " + pinnedCount);
  await mobile.page.locator("[data-proj-list] [data-project-id]").first().click();
  await mobile.page.waitForTimeout(200);

  await openDrawer(mobile.page, [390, 844]);
  await mobile.page.waitForSelector('.nda-side [data-ted-thread]');
  const chatBtn = mobile.page.locator('.nda-side [data-ted-thread]').filter({ hasText: "Дизайни за начална страница" }).first();
  await chatBtn.click({ force: true });
  await mobile.page.waitForTimeout(200);

  await openDrawer(mobile.page, [390, 844]);
  await mobile.page.locator('.nda-side [data-act="dot"]').click();
  await mobile.page.waitForSelector(".nda-mydots h1");
  assert.equal(await mobile.page.locator(".nda-mydots h1").textContent(), "Моите DOT");
  await mobile.page.locator('.nda-tabdock [data-tab="home"]').click();
  await mobile.page.waitForTimeout(200);

  await openDrawer(mobile.page, [390, 844]);
  await mobile.page.locator('.nda-side [data-act="hub"]').click();
  await mobile.page.waitForSelector(".nda-hub-tile");
  await mobile.page.locator('.nda-tabdock [data-tab="home"]').click();

  await openDrawer(mobile.page, [390, 844]);
  await mobile.page.locator('.nda-side [data-act="search"]').click();
  await mobile.page.waitForSelector("[data-side-search]:not([hidden]) input");
  await mobile.page.locator("[data-side-search] input").fill("Дизайни");
  await mobile.page.waitForTimeout(150);
  assert.ok(await mobile.page.locator("[data-search-chat]").count() >= 1, "live search missed chat");

  await mobile.page.locator('.nda-side [data-act="settings"]').click();
  await mobile.page.waitForFunction(() => /Настройките на DeepShark/.test((document.querySelector(".nda-page") || {}).innerText || ""));
  await mobile.page.evaluate(() => { const b = document.querySelector(".nda-page [data-back]"); if (b) b.click(); });

  await openDrawer(mobile.page, [390, 844]);
  await mobile.page.locator(".nda-side .nda-new-sapphire").click();
  await mobile.page.waitForTimeout(200);
  await openDrawer(mobile.page, [390, 844]);
  await mobile.page.locator('.nda-side [data-act="new"]:not(.nda-glass-pill)').click();
  await mobile.page.waitForTimeout(200);
  const drawerClosed = await mobile.page.evaluate(() => !document.querySelector(".nda-win").classList.contains("nda-drawer"));
  assert.ok(drawerClosed, "Начало did not close mobile drawer");

  await openDrawer(mobile.page, [390, 844]);
  await mobile.page.locator('.nda-side [data-act="hub"]').click();
  await mobile.page.waitForSelector('.nda-hub-tile[data-id="plugins"]');
  await mobile.page.locator('.nda-hub-tile[data-id="plugins"]').click();
  await mobile.page.waitForSelector(".nda-plug-tile");
  const fake = await mobile.page.evaluate(() => localStorage.getItem("deepshark-plugin-connected"));
  assert.equal(fake, null);
  await mobile.page.locator('[data-connect="imot_bg"]').click();
  await mobile.page.waitForSelector("[data-connect-modal]");
  await mobile.page.screenshot({ path: path.join(OUT, "plugins-connect-modal.png") });
  await mobile.page.locator("[data-connect-modal] button[type=submit]").click();
  await mobile.page.waitForTimeout(200);
  const err = await mobile.page.locator("[data-connect-modal] .nda-st").textContent();
  assert.match(String(err), /парола/i);
  await mobile.page.locator('[data-connect-modal] input[name="username"]').fill("broker");
  await mobile.page.locator('[data-connect-modal] input[name="password"]').fill("secret-pass");
  await mobile.page.locator("[data-connect-modal] button[type=submit]").click();
  await mobile.page.waitForTimeout(500);
  await mobile.page.waitForSelector('[data-disconnect="imot_bg"]');
  await mobile.page.locator('[data-perm="imot_bg"]').selectOption("always_allow");
  await mobile.page.waitForTimeout(250);
  assert.ok(mobile.calls.some((c) => c.action === "plugins_permission" && c.body.permission_mode === "always_allow"), "permission PATCH missing");
  const stored = await mobile.page.evaluate(() => JSON.stringify(localStorage));
  assert.doesNotMatch(stored, /secret-pass/);

  await mobile.page.evaluate(() => { const b = document.querySelector(".nda-plug-close"); if (b) b.click(); });
  await mobile.page.waitForFunction(() => { const p = document.querySelector(".nda-page"); return !p || p.hidden; });
  await mobile.page.evaluate(() => {
    const ta = document.querySelector(".nda-c textarea");
    ta.value = "влез в imot.bg";
    ta.dispatchEvent(new Event("input", { bubbles: true }));
    document.querySelector(".nda-c .snd").click();
  });
  await mobile.page.waitForSelector("[data-site-login]");
  await mobile.page.screenshot({ path: path.join(OUT, "in-chat-site-login-popup.png") });
  const popup = await mobile.page.evaluate(() => document.querySelector("[data-site-login]").innerText);
  assert.match(popup, /imot\.bg/);
  assert.match(popup, /Запази в защитения сейф/);
  assert.match(popup, /Използвай запазен вход/);
  assert.match(popup, /Поемете контрола/);
  await mobile.page.locator('[data-site-login] input[name="username"]').fill("broker");
  await mobile.page.locator('[data-site-login] input[name="password"]').fill("need-otp");
  await mobile.page.locator("[data-site-login] button[type=submit]").click();
  await mobile.page.waitForSelector('[data-site-login] input[name="code"]');
  await mobile.page.locator('[data-site-login] input[name="code"]').fill("123456");
  await mobile.page.locator("[data-site-login] button[type=submit]").click();
  await mobile.page.waitForTimeout(300);
  const leak = await mobile.page.evaluate(() => ({
    chat: document.querySelector(".nda-list") && document.querySelector(".nda-list").innerText,
    html: document.documentElement.innerHTML,
    store: JSON.stringify(localStorage) + JSON.stringify(sessionStorage)
  }));
  assert.doesNotMatch(String(leak.chat), /need-otp|123456|secret-pass/);
  assert.doesNotMatch(String(leak.store), /need-otp|123456|secret-pass/);
  assert.ok(mobile.calls.some((c) => c.action === "site_login_submit" && c.body.password === "need-otp"));
  assert.ok(mobile.calls.some((c) => c.action === "site_login_submit" && c.body.code === "123456"));
  await mobile.ctx.close();

  const desk = await openChat(browser, [1440, 900]);
  const deskInfo = await desk.page.evaluate(() => {
    const side = document.querySelector(".nda-side");
    const r = side.getBoundingClientRect();
    return {
      width: r.width,
      labels: [...side.querySelectorAll(".nda-side-primary-item span:last-child")].map((el) => el.textContent.trim()),
      bg: getComputedStyle(side).backgroundImage
    };
  });
  assert.ok(deskInfo.width > 200, "desktop sidebar width " + deskInfo.width);
  assert.deepEqual(deskInfo.labels, ["Начало", "Моите DOT", "Повече"]);
  const deskDotIco = await desk.page.evaluate(() => {
    const home = document.querySelector('.nda-side [data-act="new"] .nda-side-ico svg');
    const more = document.querySelector('.nda-side [data-act="hub"] .nda-side-ico svg');
    const dot = document.querySelector('.nda-side [data-act="dot"] .nda-side-ico svg');
    const box = (el) => el && el.getBoundingClientRect();
    const style = (el) => el && getComputedStyle(el);
    return {
      smile: !!(dot && dot.querySelector('circle[cx="12"][cy="12"][r="8"]')),
      robot: !!(dot && dot.querySelector('rect[rx="6.3"]') && dot.querySelector('circle[cx="3.55"]')),
      homeStroke: style(home) && style(home).stroke,
      moreStroke: style(more) && style(more).stroke,
      dotStroke: style(dot) && style(dot).stroke,
      homeBox: box(home),
      moreBox: box(more),
      dotBox: box(dot)
    };
  });
  assert.ok(deskDotIco.robot && !deskDotIco.smile, "desktop Моите DOT still uses the smiley icon");
  assert.equal(deskDotIco.dotStroke, deskDotIco.homeStroke);
  assert.equal(deskDotIco.dotStroke, deskDotIco.moreStroke);
  assert.equal(Math.round(deskDotIco.dotBox.width), Math.round(deskDotIco.homeBox.width));
  assert.equal(Math.round(deskDotIco.dotBox.height), Math.round(deskDotIco.moreBox.height));
  assert.match(String(deskInfo.bg), /linear-gradient\(rgba\(102, 144, 230/);
  await desk.page.screenshot({ path: path.join(OUT, "sidebar-desktop.png") });
  await desk.page.locator('.nda-side [data-act="collapse"]').click();
  await desk.page.waitForTimeout(300);
  const collapsed = await desk.page.evaluate(() => document.querySelector(".nda-side").getBoundingClientRect().width);
  assert.ok(collapsed < 8, "desktop collapse width " + collapsed);
  await desk.page.locator("[data-gpt-menu]").click();
  await desk.page.waitForTimeout(300);
  const reopened = await desk.page.evaluate(() => document.querySelector(".nda-side").getBoundingClientRect().width);
  assert.ok(reopened > 200, "desktop reopen width " + reopened);
  await desk.ctx.close();

  await browser.close();
  console.log("ted-lg39 ok", OUT);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
