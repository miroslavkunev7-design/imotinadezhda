"use strict";
const {openApp}=require("./ted-dot-lg41.cjs");
const {chromium}=require("playwright");
const assert=require("node:assert/strict");
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||"/usr/bin/chromium"});
  try {
    const {page}=await openApp(browser,[390,844]);
    let calls=[];
    const errors=[];
    page.on("pageerror",e=>errors.push(e.message));
    await page.route("**/api/assistant",async route=>{
      const b=route.request().postDataJSON();
      if(!b?.chat_check)return route.fallback();
      calls.push(b);
      const text={chat:"43,00",context:"51",dot:"17.00"}[b.chat_check.step];
      await route.fulfill({json:{ok:true,text}});
    });
    await page.evaluate(()=>location.hash="#ted-check");
    const box=page.locator("#nd-chat-check");
    await box.waitFor({timeout:12000});
    assert.equal(calls.length,0);
    await box.locator("[data-start]").click();
    await box.getByText("3 от 3 успешни проверки.").waitFor({timeout:10000});
    assert.deepEqual(calls.map(b=>b.chat_check.step),["chat","context","dot"]);
    assert.equal(new Set(calls.map(b=>b.chat_check.run)).size,1);
    assert.equal(calls[1].messages.length,3);
    assert.equal(calls[2].messages.length,1);
    assert.ok(calls[2].dot_id);
    assert.equal(errors.length,0,errors.join(","));
    if(process.env.CHECK_SHOT)await page.screenshot({path:process.env.CHECK_SHOT});
    await box.locator("[data-close]").click();
    await box.waitFor({state:"detached"});
    console.log("PASS on-demand chat check, history, DOT, close");
  } finally {await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
