// CHROMIUM_PATH=/path/to/chrome node tests/crm-input-size.cjs
// WEBKIT_PATH=/path/to/MiniBrowser node tests/crm-input-size.cjs
// Browser emulation doesn't reproduce the iOS keyboard's auto-zoom. Check
// its trigger (small text), including the CRM's nested CSS zoom factors.
"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium, webkit } = require("playwright");
const { localOnly } = require("./crm-detail-layout.cjs");
const root = path.join(__dirname, "../mobile/crm");

function entryPages() {
  const pages = fs.readdirSync(root).filter(name => name.endsWith(".html") && name !== "index.html");
  for (const name of pages) {
    const head = fs.readFileSync(path.join(root, name), "utf8").split("</head>", 1)[0];
    assert.match(head, /href="crm-input-size\.css\?v=\w+"/, name);
    assert.match(head, /src="crm-input-size\.js\?v=\w+"/, name);
    assert.doesNotMatch(head, /user-scalable\s*=\s*(no|0)|maximum-scale\s*=/i, name);
  }
  console.log("PASS", pages.length, "CRM pages, manual zoom allowed");
}

function measure(field) {
  let zoom = 1;
  for (let node = field; node; node = node.parentElement) {
    zoom *= parseFloat(getComputedStyle(node).zoom) || 1;
  }
  const size = parseFloat(getComputedStyle(field).fontSize);
  return { size, rendered: size * zoom, scale: visualViewport.scale,
    width: field.getBoundingClientRect().width, focused: field === document.activeElement };
}

async function check(field, tap = false) {
  await field.waitFor();
  const before = await field.evaluate(measure);
  assert.ok(before.size >= 16 && before.rendered >= 16, field + " " + JSON.stringify(before));
  if (tap) {
    await field.tap();
    const after = await field.evaluate(measure);
    assert.ok(after.focused && after.rendered >= 16, field + " " + JSON.stringify(after));
    assert.equal(after.scale, 1);
    assert.ok(Math.abs(after.width - before.width) < 1, "Field jumped on focus");
    await field.blur();
  }
}

async function panels(page, mobile) {
  await page.evaluate(() => {
    const box = document.createElement("section");
    box.style = "position:fixed;top:10px;left:0;background:white;z-index:2147483647;zoom:.5";
    box.innerHTML = '<div style="zoom:.8"><label for="dynamic">Open editor</label>' +
      '<textarea id="dynamic" style="font-size:12px!important;transition:all 1s"></textarea>' +
      '<div contenteditable="true" id="rich" style="font-size:11px">Text</div>' +
      '<input id="toggle" type="checkbox" style="font-size:10px"></div>';
    document.body.append(box);
  });
  const input = page.locator("#dynamic");
  if (mobile) {
    await page.locator('label[for="dynamic"]').dispatchEvent("pointerdown");
    assert.ok((await input.evaluate(measure)).rendered >= 16, "Before native focus via label");
    await input.fill("Тест");
    assert.equal(await input.inputValue(), "Тест");
    await page.locator("#rich").focus();
    await check(page.locator("#rich"));
    const checkbox = page.locator("#toggle");
    const original = await checkbox.getAttribute("style");
    await checkbox.dispatchEvent("pointerdown");
    assert.equal(await checkbox.getAttribute("style"), original, "Checkbox must not be resized");
  } else {
    const original = await input.getAttribute("style");
    await input.focus();
    assert.equal(await input.getAttribute("style"), original, "Unchanged mouse-only desktop");
  }
}

(async () => {
  entryPages();
  const browser = process.env.WEBKIT_PATH
    ? await webkit.launch({ executablePath: process.env.WEBKIT_PATH })
    : await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  try {
    for (const width of [320, 390, 430, 1280]) {
      const mobile = width < 1024;
      const ctx = await browser.newContext({ viewport: { width, height: 844 }, isMobile: mobile,
        hasTouch: mobile, serviceWorkers: "block", reducedMotion: "reduce" });
      await ctx.route("**/*", localOnly);
      const page = await ctx.newPage();
      page.setDefaultTimeout(18000);
      await page.goto("https://crm.test/mobile/crm/crm-klienti.html");
      const card = page.locator("article.ndp-card").first();
      await card.waitFor();
      if (mobile) {
        await check(page.locator("#q-sales"), true);
        await card.click();
        await page.locator("#nc-note-edit").click();
        await check(page.locator("#m-notes"), true);
        await page.locator("#mc-cancel").click();
        await page.locator("#mc-total").click();
        await check(page.locator("#k-budget"), true);
        await check(page.locator("#k-type"));
        await page.goto("https://crm.test/mobile/crm/crm-imoti.html");
        await page.locator("#i-q").waitFor();
        await check(page.locator("#i-q"), true);
        await check(page.locator("#f-city"));
      }
      await panels(page, mobile);
      await ctx.close();
      console.log("PASS", width, mobile ? "CRM controls and dynamic panels" : "desktop");
    }
  } finally { await browser.close(); }
})().catch(err => { console.error(err); process.exitCode = 1; });
