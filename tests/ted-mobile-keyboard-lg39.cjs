// CHROMIUM_PATH=/path/to/chrome node tests/ted-mobile-keyboard-lg39.cjs
// lg39: separated Dot bubbles, thinking pill, iPhone keyboard lock, full-bleed chat.
"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");
const root = path.resolve(__dirname, "..");
const host = "https://crm.test";
const uid = "11111111-2222-4333-8444-555555555551";
const OUT = process.env.LG39_SHOTS || "/opt/cursor/artifacts/lg39-verify";
const AGENT = { id: "miro-bro", name: "Miro's Bro", avatar_shape: "crystal", avatar_color: "#0C48FF", last_message: "ok", hidden: false };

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

function rgb(value) {
  const m = String(value || "").match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

async function openChat(browser, size) {
  const ctx = await browser.newContext({ viewport: { width: size[0], height: size[1] }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await ctx.route("**/*", async (route) => {
    const req = route.request(), url = new URL(req.url());
    if (url.origin !== host) return route.abort();
    if (url.pathname === "/api/agents" || url.pathname.startsWith("/api/agents/")) {
      if (req.method() === "GET") return route.fulfill({ json: { ok: true, agents: [AGENT] } });
      return route.fulfill({ json: { ok: true, agent: AGENT } });
    }
    if (url.pathname === "/api/assistant") {
      let body = {};
      try { body = req.postDataJSON() || {}; } catch (e) {}
      const action = body.action || url.searchParams.get("action") || "";
      if (action === "agents_list") return route.fulfill({ json: { ok: true, agents: [AGENT] } });
      if (body.messages) {
        await new Promise((resolve) => setTimeout(resolve, 700));
        return route.fulfill({ json: { ok: true, text: "Разбира се. Как мога да помогна?", reply: "Разбира се. Как мога да помогна?" } });
      }
      return route.fulfill({ json: { ok: true, plugins: [], items: [], messages: [], models: [] } });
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
  await page.waitForSelector(".nda-c textarea");
  return { ctx, page };
}

async function auditShell(page, label) {
  return page.evaluate((name) => {
    const win = document.querySelector(".nda-win");
    const box = win.getBoundingClientRect();
    const dock = document.querySelector(".nda-tabdock");
    const composer = document.querySelector(".nda-c") || document.querySelector(".nda-dot-composer");
    const field = document.querySelector(".nda-c textarea") || document.querySelector("[data-dot-input]");
    const effort = document.querySelector(".nda-c .nda-lv");
    const cs = (el) => el && getComputedStyle(el);
    const fieldCs = cs(field);
    const effortCs = cs(effort);
    const corners = [[2, 2], [innerWidth - 3, 2], [2, innerHeight - 3], [innerWidth - 3, innerHeight - 3]].map(([x, y]) => {
      const hit = document.elementFromPoint(x, y);
      return !!(hit && (hit === win || win.contains(hit)));
    });
    const composerBox = composer && composer.getBoundingClientRect();
    const panel = document.querySelector("[data-dot-panel]") || document.querySelector(".nda-list") || document.querySelector(".nda-home");
    const panelBox = panel && panel.getBoundingClientRect();
    return {
      name,
      win: { left: box.left, top: box.top, width: box.width, height: box.height, right: box.right, bottom: box.bottom },
      vw: innerWidth,
      vh: innerHeight,
      corners,
      dockDisplay: dock ? cs(dock).display : "missing",
      keyboard: win.classList.contains("nda-keyboard-open"),
      fontSize: fieldCs && parseFloat(fieldCs.fontSize),
      scale: visualViewport.scale,
      outline: fieldCs && fieldCs.outlineStyle,
      outlineWidth: fieldCs && fieldCs.outlineWidth,
      outlineColor: fieldCs && fieldCs.outlineColor,
      shadow: fieldCs && fieldCs.boxShadow,
      effortBg: effortCs && effortCs.backgroundColor,
      effortRadius: effortCs && effortCs.borderRadius,
      effortBorder: effortCs && effortCs.borderTopColor,
      composerBottom: composerBox && composerBox.bottom,
      panelBottom: panelBox && panelBox.bottom,
      overlap: !!(composerBox && panelBox && panelBox.bottom > composerBox.top + 1 && panelBox.top < composerBox.bottom)
    };
  }, label);
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || "/usr/local/bin/google-chrome",
    args: ["--no-sandbox", "--disable-dev-shm-usage"]
  });
  try {
    const home = await openChat(browser, [390, 844]);
    await home.page.screenshot({ path: path.join(OUT, "home-composer-clean.png") });
    const homeOpen = await auditShell(home.page, "home-844");
    assert.ok(homeOpen.fontSize >= 16, "Small chat font " + homeOpen.fontSize);
    assert.equal(homeOpen.scale, 1, "Unexpected viewport scale");
    assert.ok(homeOpen.win.width >= homeOpen.vw - 1, "home window not full width " + JSON.stringify(homeOpen.win));
    assert.ok(homeOpen.win.left <= 1, "home side bar " + homeOpen.win.left);
    assert.ok(homeOpen.corners.every(Boolean), "CRM bleed or side bars on home " + homeOpen.corners);
    assert.notEqual(homeOpen.dockDisplay, "none", "dock hidden before keyboard");
    const effortAlpha = String(homeOpen.effortBg || "").match(/rgba\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*,\s*([0-9.]+)\s*\)/);
    assert.ok(homeOpen.effortRadius && parseFloat(homeOpen.effortRadius) >= 12, "effort pill radius " + homeOpen.effortRadius);
    assert.ok(effortAlpha && Number(effortAlpha[1]) > 0 && Number(effortAlpha[1]) < 0.4, "effort pill is flat gray " + homeOpen.effortBg);

    await home.page.locator(".nda-c textarea").click();
    await home.page.setViewportSize({ width: 390, height: 460 });
    await home.page.waitForTimeout(200);
    await home.page.locator(".nda-c textarea").click();
    await home.page.waitForTimeout(120);
    const homeKb = await auditShell(home.page, "home-460");
    assert.ok(homeKb.fontSize >= 16, "Small chat font " + homeKb.fontSize);
    assert.equal(homeKb.scale, 1, "Unexpected viewport scale");
    assert.equal(homeKb.keyboard, true, "home keyboard-open missing");
    assert.equal(homeKb.dockDisplay, "none", "home dock still visible with keyboard");
    assert.ok(homeKb.win.width >= homeKb.vw - 1 && homeKb.win.left <= 1, "home keyboard side bars " + JSON.stringify(homeKb.win));
    assert.ok(homeKb.corners.every(Boolean), "home keyboard CRM bleed " + homeKb.corners);
    assert.ok(homeKb.composerBottom <= homeKb.vh + 1, "home composer below keyboard viewport " + homeKb.composerBottom);
    assert.equal(homeKb.overlap, false, "home composer overlaps messages");
    assert.ok(homeKb.outline === "none" || homeKb.outlineWidth === "0px", "home red outline " + homeKb.outline + " " + homeKb.outlineColor);
    await home.page.screenshot({ path: path.join(OUT, "mobile-keyboard-open-clean.png") });
    await home.ctx.close();

    const dot = await openChat(browser, [390, 844]);
    await dot.page.locator(".nda-tabdock [data-tab='dot']").click();
    await dot.page.waitForSelector(".nda-mydots-card [data-id='miro-bro']");
    await dot.page.locator(".nda-mydots-card [data-id='miro-bro']").click();
    await dot.page.waitForSelector(".nda-c textarea");
    await dot.page.locator(".nda-c textarea").fill("Здравей");
    await dot.page.locator(".nda-c .snd").click();
    await dot.page.waitForSelector("[data-dot-thinking]");
    const thinking = await dot.page.locator("[data-dot-thinking]").innerText();
    assert.match(thinking, /Miro's Bro мисли/);
    await dot.page.waitForSelector(".nda-dot-turn.a .nda-dot-bubble");
    await dot.page.locator(".nda-c textarea").fill("Какво правиш");
    await dot.page.locator(".nda-c .snd").click();
    await dot.page.waitForFunction(() => document.querySelectorAll(".nda-dot-turn.u").length >= 2 && !document.querySelector("[data-dot-thinking]"));
    const bubbles = await dot.page.evaluate(() => {
      const user = document.querySelector(".nda-dot-turn.u .nda-dot-bubble");
      const reply = document.querySelector(".nda-dot-turn.a .nda-dot-bubble");
      const u = user.getBoundingClientRect();
      const a = reply.getBoundingClientRect();
      const panel = document.querySelector("[data-dot-panel]").getBoundingClientRect();
      return {
        userText: user.textContent,
        replyText: reply.textContent,
        userRight: u.right,
        replyLeft: a.left,
        panelRight: panel.right,
        panelLeft: panel.left,
        userBg: getComputedStyle(user).backgroundImage,
        userMax: u.width / panel.width,
        separated: Math.abs(u.top - a.top) > 8 || u.left > a.right - 4
      };
    });
    assert.match(bubbles.userText, /Здравей/);
    assert.match(bubbles.replyText, /Как мога да помогна/);
    assert.ok(bubbles.userRight > bubbles.panelRight - 28, "user bubble not right aligned " + JSON.stringify(bubbles));
    assert.ok(bubbles.replyLeft < bubbles.panelLeft + 28, "dot reply not left aligned " + JSON.stringify(bubbles));
    assert.ok(bubbles.userMax <= 0.86, "user bubble wider than 82% " + bubbles.userMax);
    assert.match(bubbles.userBg, /gradient|rgb/);
    assert.equal(bubbles.separated, true, "messages not separated");
    await dot.page.screenshot({ path: path.join(OUT, "dot-chat-separated-bubbles.png") });

    await dot.page.locator(".nda-c textarea").click();
    await dot.page.setViewportSize({ width: 390, height: 460 });
    await dot.page.waitForTimeout(200);
    await dot.page.locator(".nda-c textarea").click();
    const dotKb = await auditShell(dot.page, "dot-460");
    assert.ok(dotKb.fontSize >= 16, "Small chat font " + dotKb.fontSize);
    assert.equal(dotKb.scale, 1, "Unexpected viewport scale");
    assert.equal(dotKb.keyboard, true, "dot keyboard-open missing");
    assert.equal(dotKb.dockDisplay, "none", "dot dock still visible with keyboard");
    assert.ok(dotKb.corners.every(Boolean), "dot keyboard bleed " + dotKb.corners);
    assert.ok(dotKb.composerBottom <= dotKb.vh + 1, "dot composer below viewport " + dotKb.composerBottom);
    assert.equal(dotKb.overlap, false, "dot composer overlaps messages");
    assert.ok(dotKb.outline === "none" || dotKb.outlineWidth === "0px", "dot red outline " + dotKb.outline);
    await dot.ctx.close();
    console.log("ted-mobile-keyboard-lg39 ok", OUT);
  } finally {
    await browser.close();
  }
})().catch((err) => {
  console.error(err && err.stack || err);
  process.exit(1);
});
