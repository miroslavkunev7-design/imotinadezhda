// CHROMIUM_PATH=/usr/bin/chromium node tests/crm-mobile-scroll.cjs
// BROWSER=webkit node tests/crm-mobile-scroll.cjs
// Use the full assistant on the dashboard. Layout-only tests omit its viewport listeners.
"use strict";
const assert = require("node:assert/strict");
const { chromium, webkit } = require("playwright");
const { openCRM } = require("./ted-dot-lg41.cjs");

async function settle(page) {
  await page.evaluate(() => new Promise(resolve =>
    requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve)))));
}

async function dashboard(browser) {
  const { page, ctx } = await openCRM(browser, [390, 629]);
  try {
    await page.waitForFunction(() => document.querySelector(".nda-win")?._kbBound);
    const y = () => page.evaluate(() => scrollY);
    const chat = page.locator(".nda-win");
    assert.equal(await chat.isHidden(), true);
    for (const top of [42, 100, 155]) {
      await page.evaluate(top => window.scrollTo({top, behavior:"instant"}), top);
      await settle(page);
      assert.equal(await y(), top, "The closed chat moved the page");
    }
    // Mobile browser controls can move the visual viewport even without a window resize.
    await page.evaluate(() => {
      visualViewport.dispatchEvent(new Event("scroll"));
      visualViewport.dispatchEvent(new Event("resize"));
    });
    await settle(page);
    assert.equal(await y(), 155, "Toolbar movement reset the page");
    await page.setViewportSize({width:390, height:680});
    await settle(page);
    assert.equal(await y(), 155, "Viewport resize reset the page");

    // At this offset the launcher sits directly underneath the future close button.
    await page.evaluate(() => window.scrollTo({top:100,behavior:"instant"}));
    await settle(page);
    await page.locator(".nda-fab").first().tap();
    await chat.waitFor({state:"visible"});
    await page.locator(".nda-c textarea").first().focus();
    await page.setViewportSize({width:390, height:420});
    await settle(page);
    assert.ok(await chat.evaluate(el => el.classList.contains("nda-keyboard-open")));
    assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).overflowY), "hidden");
    const box = await chat.boundingBox();
    assert.ok(Math.abs(box.y) <= 1 && Math.abs(box.height - 420) <= 1, JSON.stringify(box));
    await page.locator(".nda-h .nda-x").first().tap();
    await chat.waitFor({state:"hidden"});
    await page.setViewportSize({width:390, height:629});
    // A delayed focusout callback previously also reset the page after close.
    await page.waitForTimeout(650);
    await settle(page);
    assert.equal(await y(), 100, "Opening and closing the assistant lost the CRM position");
    assert.equal(await page.evaluate(() => document.documentElement.matches(".nda-gpt-open,.tg-locked")), false);
    await page.evaluate(() => window.scrollTo({top:document.scrollingElement.scrollHeight,behavior:"instant"}));
    await settle(page);
    const last = await page.locator('[aria-label="Последни дейности"]').first().boundingBox();
    const dock = await page.locator("#nc-card-dock").boundingBox();
    assert.ok(last.y > 0 && last.y + last.height <= dock.y + 1, JSON.stringify({last,dock}));
    console.log("CRM mobile scroll OK", browser.browserType().name(), await y());
  } finally { await ctx.close(); }
}

(async () => {
  const browser = process.env.BROWSER === "webkit" ? await webkit.launch() :
    await chromium.launch({executablePath:process.env.CHROMIUM_PATH || "/usr/bin/chromium"});
  try { await dashboard(browser); } finally { await browser.close(); }
})().catch(err => { console.error(err); process.exitCode = 1; });
