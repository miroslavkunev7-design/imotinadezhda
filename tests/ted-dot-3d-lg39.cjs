// CHROMIUM_PATH=/path/to/chrome node tests/ted-dot-3d-lg39.cjs
"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");
const root = path.resolve(__dirname, "..");
const host = "https://crm.test";
const uid = "11111111-2222-4333-8444-555555555551";
const OUT = process.env.LG39_SHOTS || "/opt/cursor/artifacts/lg39-verify";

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

function sample(page, sel) {
  return page.evaluate((selector) => {
    const c = document.querySelector(selector);
    if (!c) return null;
    const copy = document.createElement("canvas");
    copy.width = c.width; copy.height = c.height;
    const ctx = copy.getContext("2d");
    ctx.drawImage(c, 0, 0);
    const data = ctx.getImageData(0, 0, copy.width, copy.height).data;
    let lit = 0, hash = 0;
    for (let i = 0; i < data.length; i += 16) {
      if (data[i + 3] > 12) lit++;
      hash = (hash + data[i] * 3 + data[i + 1] * 5 + data[i + 2] * 7 + data[i + 3]) % 1000003;
    }
    return {
      dpr: window.devicePixelRatio,
      width: c.width,
      height: c.height,
      css: c.clientWidth,
      lit,
      hash,
      angle: c.getAttribute("data-angle"),
      shape: c.getAttribute("data-shape"),
      color: c.getAttribute("data-color")
    };
  }, sel);
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || "/usr/local/bin/google-chrome",
    args: ["--no-sandbox", "--disable-dev-shm-usage"]
  });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
  await ctx.route("**/*", (route) => {
    const req = route.request(), url = new URL(req.url());
    if (url.origin !== host) return route.abort();
    if (url.pathname === "/api/agents" || url.pathname.startsWith("/api/agents/")) {
      if (req.method() === "GET") return route.fulfill({ json: { ok: true, agents: [{ id: "my-server", name: "My Server", avatar_shape: "crystal", avatar_color: "#0C48FF", last_message: "ok", hidden: false }] } });
      return route.fulfill({ json: { ok: true, agent: { id: "new-dot", name: "Dot", avatar_shape: "star", avatar_color: "#FF9309" } } });
    }
    if (url.pathname === "/api/assistant") {
      let body = {};
      try { body = req.postDataJSON() || {}; } catch (e) {}
      const action = body.action || url.searchParams.get("action") || "";
      if (action === "agents_list") return route.fulfill({ json: { ok: true, agents: [{ id: "my-server", name: "My Server", avatar_shape: "crystal", avatar_color: "#0C48FF", last_message: "ok", hidden: false }] } });
      if (action === "agents_create") return route.fulfill({ json: { ok: true, agent: { id: "created", name: body.name, avatar_shape: body.avatar_shape, avatar_color: body.avatar_color } } });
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
  await page.locator(".nda-tabdock [data-tab='dot']").click();
  await page.waitForSelector(".nda-mydots-card [data-id]");
  await page.waitForTimeout(250);
  const thumb = await sample(page, ".nda-mydot-avatar");
  assert.ok(thumb && thumb.lit > 20, "list thumb blank " + JSON.stringify(thumb));
  assert.ok(thumb.width >= thumb.css * 2, "list thumb DPR " + JSON.stringify(thumb));

  await page.locator("[data-new]").click();
  await page.waitForSelector("[data-preview]");
  await page.waitForTimeout(200);
  const previewA = await sample(page, "[data-preview]");
  assert.ok(previewA && previewA.lit > 30, "preview blank " + JSON.stringify(previewA));
  assert.ok(previewA.width >= Math.round(previewA.css * Math.min(3, previewA.dpr)) - 2, "preview DPR " + JSON.stringify(previewA));
  await page.waitForTimeout(280);
  const previewB = await sample(page, "[data-preview]");
  assert.notEqual(previewA.hash, previewB.hash, "preview did not rotate");
  await page.locator('.nda-newdot-shape[data-shape="star"]').click();
  await page.locator('.nda-newdot-swatch[data-color="#FF9309"]').click();
  await page.waitForTimeout(180);
  const previewC = await sample(page, "[data-preview]");
  assert.equal(previewC.shape, "star");
  assert.equal(String(previewC.color).toUpperCase(), "#FF9309");
  assert.notEqual(previewB.hash, previewC.hash, "shape/color did not change preview");
  await page.locator(".nda-newdot-close").click();

  await page.locator('.nda-mydots-card [data-id="my-server"]').click();
  await page.waitForSelector("[data-dot-hero]");
  await page.waitForTimeout(220);
  const heroA = await sample(page, "[data-dot-hero]");
  assert.ok(heroA && heroA.lit > 40, "hero blank " + JSON.stringify(heroA));
  assert.ok(heroA.width >= Math.round(heroA.css * Math.min(3, heroA.dpr)) - 2, "hero DPR " + JSON.stringify(heroA));
  await page.waitForTimeout(280);
  const heroB = await sample(page, "[data-dot-hero]");
  assert.notEqual(heroA.hash, heroB.hash, "hero did not rotate");
  await page.locator("[data-dot-hero]").screenshot({ path: path.join(OUT, "dot-3d-head.png") });
  await browser.close();
  console.log("ted-dot-3d-lg39 ok", OUT);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
