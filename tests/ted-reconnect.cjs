"use strict";
const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const { openApp } = require("./ted-dot-lg41.cjs");

(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH || "/usr/bin/chromium"});
  try {
    const {page} = await openApp(browser, [390,844]);
    const question = "Колко е 17 плюс 26?";
    const answer = "Сборът е 43. [Календар](/mobile/crm/crm-kalendar.html#id=ev1) и crm-imoti.html#p2, после https://imotinadezhda.bg/mobile/crm/crm-klienti.html#c3.";
    const starts = [], polls = [];
    let ready = false;
    await page.route("**/api/assistant", route => {
      const body = route.request().postDataJSON() || {};
      if (body.action === "onyx_job_start") {
        starts.push(body);
        return route.fulfill({json:{ok:true,jobId:"test-session-001",turn:"signed-ticket",status:"queued"}});
      }
      if (body.action === "onyx_job_status") {
        polls.push(body);
        return route.fulfill({json: ready ? {ok:true,status:"done",text:answer} : {ok:true,status:"running"}});
      }
      return route.fallback();
    });
    const effort = page.locator(".nda-c .nda-lv:visible").first();
    await effort.click();
    const levels = page.locator(".nda-lvs .nda-effort-lab");
    assert.deepEqual(await levels.allTextContents(), ["Light","Medium","High","Extra High","Max","Ultra"]);
    await levels.nth(2).click();
    await page.keyboard.press("Escape");
    const text = page.locator(".nda-c textarea:visible").first();
    await text.fill(question);
    await page.locator(".nda-c .snd:visible").first().click();
    await page.waitForFunction(()=>Object.keys(sessionStorage).some(k=>k.startsWith("nd-onyx:")));
    const pending = await page.evaluate(()=>Object.keys(sessionStorage).filter(k=>k.startsWith("nd-onyx:")));
    assert.equal(pending.length,1);
    assert.ok(pending[0].includes("sess-home"));
    await page.reload({waitUntil:"domcontentloaded"});
    ready = true;
    await page.waitForFunction(() => window.NDAsh);
    await page.locator(".nda-fab:visible, #ndside .sb-ted:visible").first().click();
    const response = page.locator(".nda-m.a").filter({hasText:"Сборът е 43."});
    await response.waitFor();
    assert.deepEqual(await response.locator("a.nda-dl").evaluateAll(links=>links.map(a=>a.getAttribute("href"))),
      ["/mobile/crm/crm-kalendar.html#id=ev1","/mobile/crm/crm-imoti.html#p2","https://imotinadezhda.bg/mobile/crm/crm-klienti.html#c3"]);
    assert.equal(await response.locator("a.nda-dl").last().evaluate(a=>a.nextSibling?.textContent?.trim()),".");
    assert.equal(starts.length,1);
    assert.equal(starts[0].messages.at(-1).text,question);
    assert.equal(starts[0].effort,"high");
    assert.ok(polls.length >= 2 && polls.every(p=>p.turn==="signed-ticket" && p.jobId==="test-session-001"));
    assert.equal(await page.evaluate(()=>Object.keys(sessionStorage).filter(k=>k.startsWith("nd-onyx:")).length),0);
    assert.equal(await page.locator(".nda-m.u").filter({hasText:question}).count(),1);
    await page.evaluate(()=>location.hash="#ted-dots");
    await page.waitForSelector(".nda-mydots h1");
    console.log("PASS levels, direct DOT link. PASS CRM reload resumes the original job, one question, one answer");
  } finally { await browser.close(); }
})().catch(err=>{ console.error(err); process.exitCode = 1; });
