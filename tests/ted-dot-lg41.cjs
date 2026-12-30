// CHROMIUM_PATH=/path/to/chrome node tests/ted-dot-lg41.cjs
// lg41: Drive liquid-glass assets, Нов DOT card style, any-color picker, mobile+desktop.
"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");
const root = path.resolve(__dirname, "..");
const host = "https://crm.test";
const uid = "11111111-2222-4333-8444-555555555551";
const OUT = process.env.LG41_SHOTS || "/opt/cursor/artifacts/lg41-verify";
const DOT_A = "aaaaaaaa-bbbb-4ccc-8ddd-000000000001";
const DOT_B = "aaaaaaaa-bbbb-4ccc-8ddd-000000000002";
const DOT_C = "aaaaaaaa-bbbb-4ccc-8ddd-000000000003";
const DOT_D = "aaaaaaaa-bbbb-4ccc-8ddd-000000000004";
const DOT_E = "aaaaaaaa-bbbb-4ccc-8ddd-000000000005";
const DOT_F = "aaaaaaaa-bbbb-4ccc-8ddd-000000000006";
const LIVE_AGENTS = [
  { id: DOT_A, uuid: DOT_A, name: "Onyx 7.3", last_message: "На линия", avatar_shape: "robot", avatar_color: "#0C48FF", hidden: true, updated_at: Date.now() - 1000 },
  { id: DOT_B, uuid: DOT_B, name: "Имоти Надежда", last_message: "CRM е готов.", avatar_shape: "star", avatar_color: "#FF9309", hidden: true, updated_at: Date.now() - 2000 },
  { id: DOT_C, uuid: DOT_C, name: "Правен и Авто Експерт", last_message: "Правни въпроси.", avatar_shape: "cloud", avatar_color: "#10B981", hidden: true, updated_at: Date.now() - 3000 },
  { id: DOT_D, uuid: DOT_D, name: "Преводач", last_message: "Превод на документи.", avatar_shape: "droplet", avatar_color: "#EC4899", hidden: true, updated_at: Date.now() - 4000 },
  { id: DOT_E, uuid: DOT_E, name: "Код и Сайтове", last_message: "Сайтове и код.", avatar_shape: "crystal", avatar_color: "#3B82F6", hidden: true, updated_at: Date.now() - 5000 },
  { id: DOT_F, uuid: DOT_F, name: "Miro's Bro", last_message: "Готов.", avatar_shape: "robot", avatar_color: "#F5C542", hidden: false, updated_at: Date.now() - 500 }
];

function crm(id) {
  const session = { user: { id }, access_token: "test-token" };
  const now = Date.now();
  const spaces = {
    chat: {
      current: "sess-home",
      threads: [{ id: "sess-home", title: "Дизайни за начална страница", pinned: false, archived: false, at: now - 1000, messages: [
        { role: "user", text: "Подготви документ за сделката в PDF." },
        { role: "assistant", text: "Графична карта: Финансов профил на сделката. Старши брокер." }
      ] }],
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

function parseRgba(value) {
  const m = String(value || "").match(/rgba?\(([^)]+)\)/);
  if (!m) return null;
  const p = m[1].split(",").map((x) => Number(x.trim()));
  return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
}
function isOpaqueNavy(style) {
  const bg = parseRgba(style.backgroundColor);
  if (bg && bg.a >= 0.92 && bg.b > bg.r && bg.b < 140 && bg.r < 50) return true;
  const img = String(style.backgroundImage || "");
  if (/rgba?\(\s*8,\s*18,\s*52,\s*0\.9/.test(img) || /rgba?\(\s*18,\s*36,\s*86,\s*0\.8/.test(img)) return true;
  return false;
}

async function openCRM(browser, size, section = "nachalo") {
  const agents = LIVE_AGENTS.map((a) => Object.assign({}, a));
  const ctx = await browser.newContext({
    viewport: { width: size[0], height: size[1] },
    isMobile: size[0] < 900, hasTouch: size[0] < 900
  });
  await ctx.route("**/*", (route) => {
    const req = route.request(), url = new URL(req.url());
    if (url.origin !== host) return route.abort();
    if (url.pathname === "/api/agents" || url.pathname.startsWith("/api/agents/")) {
      if (req.method() === "GET") return route.fulfill({ json: { ok: true, agents } });
      let body = {};
      try { body = req.postDataJSON() || {}; } catch (e) {}
      return route.fulfill({ json: { ok: true, agent: Object.assign({ id: "new-dot", name: body.name || "Dot" }, body) } });
    }
    if (url.pathname === "/api/assistant") {
      let body = {};
      try { body = req.postDataJSON() || {}; } catch (e) {}
      const action = body.action || url.searchParams.get("action") || "";
      if (action === "agents_list") return route.fulfill({ json: { ok: true, agents } });
      if (action === "plugins_list" || action === "site_chat_plugins") {
        return route.fulfill({ json: { ok: true, plugins: [{ id: "imot_bg", name: "imot.bg", connected: false }] } });
      }
      if (action === "projects_list") return route.fulfill({ json: { ok: true, items: [] } });
      if (body.messages) return route.fulfill({ json: { ok: true, text: "Onyx 7.3 прие съобщението." } });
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
  page.setDefaultTimeout(25000);
  await page.goto(host + "/mobile/crm/crm-" + section + ".html");
  await page.waitForFunction(() => window.NDAsh);
  return { ctx, page, agents };
}

async function openApp(browser, size) {
  const { ctx, page, agents } = await openCRM(browser, size);
  await page.locator(".nda-fab:visible, #ndside .sb-ted:visible").first().click();
  await page.waitForSelector(".nda-win.nda-gpt-ready");
  return { ctx, page, agents };
}

async function openDots(page) {
  const dock = page.locator(".nda-tabdock [data-tab='dot']");
  if (await dock.count() && await dock.first().isVisible()) {
    await dock.first().click();
  } else {
    if (!(await page.locator(".nda-side").first().isVisible().catch(() => false))) {
      await page.locator("[data-gpt-menu]").click({ force: true }).catch(() => {});
    }
    await page.locator('.nda-side [data-act="dot"]').click({ force: true });
  }
  await page.waitForSelector(".nda-mydots h1");
}

async function inspectGlass(page, selector) {
  return page.locator(selector).first().evaluate((el) => {
    const s = getComputedStyle(el);
    return {
      backgroundColor: s.backgroundColor,
      backgroundImage: s.backgroundImage,
      backdropFilter: s.backdropFilter || s.webkitBackdropFilter,
      border: s.borderTopColor,
      color: s.color
    };
  });
}

module.exports = {openCRM, openApp, openDots};
if (require.main === module) (async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const html = fs.readFileSync(path.join(root, "mobile/crm/crm-nachalo.html"), "utf8");
  assert.match(html, /ash\.js\?v=27chatgpt27-lg48/);
  assert.ok(fs.existsSync(path.join(root, "mobile/assets/dot/shapes/robot-512.webp")));
  assert.ok(fs.existsSync(path.join(root, "mobile/assets/dot/panel/custom-color-wheel.webp")));
  assert.ok(fs.existsSync(path.join(root, "mobile/assets/dot/robot-head-640-alpha.webp")));
  const avatarJs = fs.readFileSync(path.join(root, "mobile/crm/dot-3d-avatar.mjs"), "utf8");
  assert.doesNotMatch(avatarJs, /WebGL2|createGL|drawGL/);
  const vercelFns = fs.readdirSync(path.join(root, "api")).filter((f) => f.endsWith(".js") && !f.startsWith("_"));
  assert.ok(vercelFns.length <= 12, "Vercel functions " + vercelFns.length);

  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || "/usr/local/bin/google-chrome",
    args: ["--no-sandbox", "--disable-dev-shm-usage"]
  });

  for (const size of [[390, 844], [1280, 800]]) {
    const tag = size[0] < 900 ? "mobile" : "desktop";
    const app = await openApp(browser, size);
    const page = app.page;
    await page.screenshot({ path: path.join(OUT, tag + "-chat-home.png") });

    const assistant = page.locator(".nda-m.a").first();
    if (await assistant.count()) {
      const shadow = await assistant.evaluate((el) => getComputedStyle(el).textShadow);
      assert.ok(shadow && shadow !== "none", tag + " assistant text missing readability shadow");
    }
    const homeUser = page.locator(".nda-m.u").first();
    if (await homeUser.count()) {
      const homeBubble = await homeUser.evaluate((el) => {
        const s = getComputedStyle(el);
        return { image: s.backgroundImage, color: s.color };
      });
      assert.match(String(homeBubble.image), /24,\s*92,\s*255/);
      assert.match(String(homeBubble.color), /255,\s*255,\s*255/);
    }

    if (size[0] >= 900) {
      await page.waitForSelector(".nda-side");
      const side = await inspectGlass(page, ".nda-side");
      assert.equal(isOpaqueNavy(side), false, tag + " sidebar is opaque navy: " + JSON.stringify(side));
      assert.match(String(side.backdropFilter), /blur/);
      await page.screenshot({ path: path.join(OUT, tag + "-sidebar.png") });
    } else {
      await page.locator("[data-gpt-menu]").click({ force: true });
      await page.waitForSelector(".nda-side");
      const side = await inspectGlass(page, ".nda-side");
      assert.equal(isOpaqueNavy(side), false, tag + " drawer is opaque navy: " + JSON.stringify(side));
      await page.screenshot({ path: path.join(OUT, tag + "-sidebar.png") });
      await page.locator(".nda-side-close").click({ force: true }).catch(() => {});
    }

    await openDots(page);
    await page.waitForSelector(".nda-mydot-avatar");
    await page.waitForFunction(() => [...document.querySelectorAll(".nda-mydots-card [data-id] b")].some((el) => el.textContent === "Miro's Bro"));
    const hub = await page.evaluate(() => ({
      names: [...document.querySelectorAll(".nda-mydots-card [data-id] b")].map((el) => el.textContent),
      hiddenCount: document.querySelector("[data-hidden] b") && document.querySelector("[data-hidden] b").textContent
    }));
    ["Onyx 7.3", "Имоти Надежда", "Правен и Авто Експерт", "Преводач", "Код и Сайтове", "Miro's Bro"].forEach((name) => {
      assert.ok(hub.names.includes(name), tag + " Моите DOT auto-hid " + name + ": " + hub.names.join(", "));
    });
    assert.equal(hub.hiddenCount, "0", tag + " built-in Dots were moved under Скрити чатове");
    const thumb = await page.locator(".nda-mydot-avatar").first().evaluate((el) => ({ tag: el.tagName, src: el.getAttribute("src") || "" }));
    assert.equal(thumb.tag, "IMG", tag + " list avatar is not a Drive img");
    assert.match(thumb.src, /\/mobile\/assets\/dot\//);
    assert.equal(await page.locator("canvas.nda-mydot-avatar, canvas.nda-dot-3d").count(), 0, tag + " still has WebGL canvas avatars");
    await page.screenshot({ path: path.join(OUT, tag + "-my-dots.png") });

    await page.locator("[data-new]").click();
    await page.waitForSelector(".nda-newdot-card");
    const modal = await page.evaluate(() => ({
      shapes: document.querySelectorAll(".nda-newdot-shape").length,
      shapeSrc: [...document.querySelectorAll(".nda-newdot-shape img")].map((img) => img.getAttribute("src")),
      colors: document.querySelectorAll(".nda-newdot-swatch").length,
      orbs: [...document.querySelectorAll(".nda-newdot-orb")].map((img) => img.getAttribute("src")),
      wheel: document.querySelector(".nda-newdot-custom img") && document.querySelector(".nda-newdot-custom img").getAttribute("src"),
      picker: !!document.querySelector('.nda-newdot-picker[type="color"]'),
      hex: document.querySelector("[data-hex-preview]") && document.querySelector("[data-hex-preview]").textContent,
      preview: document.querySelector("[data-preview]") && document.querySelector("[data-preview]").tagName,
      previewSrc: document.querySelector("[data-preview]") && document.querySelector("[data-preview]").getAttribute("src")
    }));
    assert.equal(modal.shapes, 6);
    assert.equal(modal.colors, 7);
    assert.ok(modal.shapeSrc.every((s) => /\/mobile\/assets\/dot\/shapes\//.test(s)), JSON.stringify(modal.shapeSrc));
    assert.ok(modal.orbs.every((s) => /\/mobile\/assets\/dot\/panel\/color-/.test(s)), JSON.stringify(modal.orbs));
    assert.match(modal.wheel, /custom-color-wheel\.webp/);
    assert.equal(modal.picker, true);
    assert.equal(modal.hex, "#0C48FF");
    assert.equal(modal.preview, "IMG");
    assert.match(modal.previewSrc, /robot-head-640|shapes\/robot-512|shapes\/robot-256/);
    const card = await inspectGlass(page, ".nda-newdot-card");
    assert.equal(isOpaqueNavy(card), false, tag + " Нов DOT card is opaque navy: " + JSON.stringify(card));
    assert.match(String(card.backdropFilter), /blur/);
    await page.locator('.nda-newdot-shape[data-shape="star"]').click();
    await page.screenshot({ path: path.join(OUT, tag + "-new-dot.png") });
    await page.locator("[data-color-input]").evaluate((el) => { el.value = "#22c55e"; el.dispatchEvent(new Event("input", { bubbles: true })); });
    const customHex = await page.locator("[data-hex-preview]").textContent();
    assert.equal(customHex, "#22C55E");
    await page.screenshot({ path: path.join(OUT, tag + "-new-dot-custom-color.png") });
    await page.keyboard.press("Escape");
    await page.waitForSelector(".nda-newdot-modal", { state: "hidden" });
    assert.equal(await page.locator(".nda-win").first().isVisible(), true, tag + " Escape closed DeepShark instead of Нов DOT");
    await page.locator("[data-new]").click();
    await page.waitForSelector(".nda-newdot-card");
    await page.locator(".nda-newdot-close").click();

    await page.locator('.nda-mydots-card [data-id="' + DOT_A + '"]').click();
    await page.waitForSelector("[data-dot-hero]");
    await page.waitForSelector("[data-dot-tabs]");
    const tabsFit = await page.evaluate(() => {
      const nav = document.querySelector("[data-dot-tabs]");
      const tabs = [...document.querySelectorAll("[data-dot-tab]")];
      const box = nav.getBoundingClientRect();
      return {
        labels: tabs.map((el) => el.textContent),
        clipped: tabs.filter((el) => {
          const r = el.getBoundingClientRect();
          return r.width < 8 || r.right > box.right + 1 || r.left < box.left - 1;
        }).map((el) => el.textContent)
      };
    });
    assert.deepEqual(tabsFit.labels, ["Чат", "Памет", "Задачи", "Описи", "Правила", "Активност", "Проактивност"]);
    assert.deepEqual(tabsFit.clipped, [], tag + " clipped DOT tabs: " + tabsFit.clipped.join(", "));
    const hero = await page.locator("[data-dot-hero]").evaluate((el) => ({ tag: el.tagName, src: el.getAttribute("src") || "" }));
    assert.equal(hero.tag, "IMG");
    assert.match(hero.src, /robot-head-640|shapes\/robot|avatar-blue-rounded-robot/);
    await page.locator(".nda-dot-chat").evaluate((el) => el.style.setProperty("--dot-accent", "#F5C542"));
    let starts = [], polls = [];
    await page.route("**/api/assistant", async route => {
      const body = route.request().postDataJSON() || {};
      if (body.action === "onyx_job_start" && body.dot_id) {
        starts.push(body);
        return route.fulfill({json:{ok:true,status:"queued",jobId:"dot-test-1",turn:"signed-1"}});
      }
      if (body.action === "onyx_job_status" && body.jobId === "dot-test-1") {
        polls.push(body.turn);
        if (polls.length === 1) return route.abort("connectionreset");
        return route.fulfill({json:{ok:true,status:"done",text:"Здравей! Как мога да помогна? [Сделки](crm-sdelki.html#id=deal1)"}});
      }
      return route.fallback();
    });
    await page.evaluate(() => {
      const set = Storage.prototype.setItem;
      Storage.prototype.setItem = function(key, value) {
        if (key.startsWith("deepshark-dot-threads:")) throw new DOMException("Test", "QuotaExceededError");
        return set.call(this, key, value);
      };
    });
    await page.locator("[data-dot-input]").fill("Здравей");
    await page.locator("[data-dot-composer]").evaluate((form) => form.requestSubmit());
    await page.waitForSelector(".nda-dot-turn.u .nda-dot-bubble");
    await page.locator(".nda-dot-turn.a .nda-dot-bubble").filter({hasText:"Как мога да помогна?"}).waitFor();
    assert.equal(starts.length,1);
    assert.deepEqual(polls,["signed-1","signed-1"]);
    await page.getByText("Неуспешен запис на устройството.",{exact:false}).waitFor();
    assert.equal(await page.locator(".nda-dot-turn.a a.nda-dl").last().getAttribute("href"),"/mobile/crm/crm-sdelki.html#id=deal1");
    assert.equal(starts[0].dot_id,DOT_A);
    assert.equal(starts[0].messages.filter(m=>m.text==="Здравей").length,1);
    const bubbles = await page.evaluate(() => {
      const u = document.querySelector(".nda-dot-turn.u");
      const a = document.querySelector(".nda-dot-turn.a");
      const ub = u && u.querySelector(".nda-dot-bubble");
      const us = ub && getComputedStyle(ub);
      return {
        userJustify: u && getComputedStyle(u).justifyContent,
        asstJustify: a && getComputedStyle(a).justifyContent,
        asstShadow: a && getComputedStyle(a.querySelector(".nda-dot-bubble")).textShadow,
        userImage: us && us.backgroundImage,
        userColor: us && us.color
      };
    });
    assert.equal(bubbles.userJustify, "flex-end");
    assert.equal(bubbles.asstJustify, "flex-start");
    assert.match(String(bubbles.userImage), /24,\s*92,\s*255/);
    assert.doesNotMatch(String(bubbles.userImage), /245,\s*197,\s*66|#F5C542/i);
    assert.match(String(bubbles.userColor), /255,\s*255,\s*255/);
    await page.screenshot({ path: path.join(OUT, tag + "-dot-chat.png") });

    await page.locator("[data-dot-back]").click();
    await page.waitForSelector(".nda-mydots h1");
    const hubDock = page.locator(".nda-tabdock [data-tab='hub']");
    if (await hubDock.count() && await hubDock.first().isVisible()) {
      await hubDock.first().click();
    } else {
      await page.evaluate(() => {
        const hub = document.querySelector('.nda-side [data-act="hub"]');
        if (hub) hub.click();
      });
      await page.waitForSelector('.nda-hub-tile[data-id="plugins"]');
    }
    const pluginsBtn = page.locator('.nda-hub-tile[data-id="plugins"]');
    if (await pluginsBtn.count()) await pluginsBtn.click();
    if (await page.locator(".nda-plug-sheet").count()) {
      const sheet = await inspectGlass(page, ".nda-plug-sheet");
      assert.equal(isOpaqueNavy(sheet), false, tag + " plugins sheet is opaque navy: " + JSON.stringify(sheet));
      await page.screenshot({ path: path.join(OUT, tag + "-plugins.png") });
      const connect = page.locator('[data-connect="imot_bg"], .nda-plug-tile[data-id="imot_bg"]');
      if (await connect.count()) {
        await connect.first().click();
        await page.waitForSelector(".nda-connect-modal");
        const conn = await inspectGlass(page, ".nda-connect-modal");
        assert.equal(isOpaqueNavy(conn), false, tag + " connect modal is opaque navy: " + JSON.stringify(conn));
        await page.screenshot({ path: path.join(OUT, tag + "-connect-imot.png") });
        await page.keyboard.press("Escape");
        await page.waitForSelector(".nda-modal", { state: "hidden" });
        assert.equal(await page.locator(".nda-win").first().isVisible(), true, tag + " Escape closed DeepShark instead of Свързване modal");
      }
    }
    await app.ctx.close();
  }

  await browser.close();
  console.log("ted-dot-lg41 ok", OUT);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
