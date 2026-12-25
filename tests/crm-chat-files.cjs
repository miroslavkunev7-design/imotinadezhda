// NODE: node tests/crm-chat-files.cjs <pdf|jpg> ...  – превод на файлове, прикачени в CRM чата (мокнат сървър, истински браузър)
"use strict";
const assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path");
const { chromium } = require("playwright");
const root = path.resolve(__dirname, ".."), host = "https://crm.test", args = process.argv.slice(2);
const src = fs.readFileSync(path.join(__dirname, "ted-chatgpt9.cjs"), "utf8");
const crm = src.slice(src.indexOf("function crm(id)"), src.indexOf("async function openPage"));
const pdf = fs.readFileSync(args.find((a) => /\.pdf$/.test(a)));
(async () => {
  const browser = await chromium.launch(), out = [];
  async function run(text, files, opt) {
    opt = opt || {};
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const log = { up: [], tools: [], model: 0, live: 0, max: 0 }, polls = {};
    await ctx.route("**/*", async (route) => {
      const q = route.request(), u = new URL(q.url());
      if (u.pathname.startsWith("/storage/v1/object/")) { log.up.push({ path: u.pathname, size: (q.postDataBuffer() || "").length }); return route.fulfill({ json: { Key: "x" }, headers: { "access-control-allow-origin": "*" } }); }
      if (u.origin !== host) return route.abort();
      if (u.pathname === "/api/tools") {
        const b = q.postDataJSON(), i = b.input; log.tools.push(b);
        if (i.job_id) {
          log.live++; log.max = Math.max(log.max, log.live); await new Promise((k) => setTimeout(k, 250)); log.live--;
          const n = polls[i.job_id] = (polls[i.job_id] || 0) + 1;
          if (n < 2) return route.fulfill({ json: { ok: true, result: { status: "in_progress", job_id: i.job_id, translated_pages: 6, total_pages: 12, language: "нидерландски" } } });
          return route.fulfill({ json: { ok: true, result: { status: "done", total_pages: 12, heading: "Превод от нидерландски на български език", name: "Превод " + i.job_id + ".pdf", path: "ted-chat/2026-12/" + i.job_id + ".pdf", download_url: host + "/f/prevod-" + i.job_id + ".pdf?k=t1.0123456789abcdef" } } });
        }
        if (opt.fail && log.tools.length === 1) return route.fulfill({ status: 400, json: { ok: false, error: "Файлът е повреден." } });
        return route.fulfill({ json: { ok: true, result: { status: "in_progress", job_id: "j" + log.tools.length, total_pages: 12 } } });
      }
      if (u.pathname.startsWith("/f/")) return route.fulfill({ contentType: "application/pdf", body: pdf });
      if (u.pathname === "/api/assistant") {
        let b = {}; try { b = q.postDataJSON() || {}; } catch (e) {}
        if (/onyx_job_start/.test(b.action || "") || b.messages) log.model++;
        return route.fulfill({ json: { ok: true, text: "отговор от модела", runtime: { available: false }, messages: [], items: [], models: [], approvals: [], agents: [], plugins: [] } });
      }
      const p = path.resolve(root, "." + u.pathname);
      if (p.endsWith("/crm-data.js")) return route.fulfill({ contentType: "application/javascript", body: "(" + crm.trim() + ")('u1')" });
      if (/\/crm-(?:push|me|video|inquiries|chatheads|dictate|collect)\.js$/.test(p)) return route.fulfill({ contentType: "application/javascript", body: "" });
      return fs.existsSync(p) && fs.statSync(p).isFile() ? route.fulfill({ path: p }) : route.fulfill({ status: 404 });
    });
    const page = await ctx.newPage(); page.on("pageerror", (e) => console.log("  JS грешка:", e.message));
    await page.goto(host + "/mobile/crm/crm-nachalo.html"); await page.waitForFunction(() => window.NDAsh);
    await page.locator(".nda-fab:visible, #ndside .sb-ted:visible").first().click();
    await page.waitForSelector(".nda-win.nda-gpt-ready"); await page.waitForTimeout(500);
    const ch = page.waitForEvent("filechooser"); await page.evaluate(() => { const w = [...document.querySelectorAll("*")].filter((e) => e._pick); w[w.length - 1]._pick("files"); });
    await (await ch).setFiles(files.map((f) => ({ name: path.basename(f), mimeType: /pdf$/.test(f) ? "application/pdf" : "image/jpeg", buffer: fs.readFileSync(f) }))); await page.waitForTimeout(600);
    const staged = await page.locator(".nda-win .ted-file").count(); if (staged !== files.length) console.log("  ПРИКАЧЕНИ:", staged, "от", files.length);
    await page.locator(".nda-win textarea").first().fill(text); await page.locator(".nda-win .snd").first().click();
    if (opt.model) { await page.waitForTimeout(2500); }
    else { await page.waitForFunction((n) => (document.querySelector(".nda-list").textContent.match(/Готово:/g) || []).length === n, files.length - (opt.fail ? 1 : 0), { timeout: 40000 }).catch(async (e) => { await page.screenshot({ path: "/tmp/t/greshka.png" }); console.log(JSON.stringify(log).slice(0, 900), "\n", await page.locator(".nda-list").innerText()); throw e; });
      await page.waitForFunction((n) => [...document.querySelectorAll(".nda-list .ted-png img")].filter((i) => i.naturalWidth > 100).length === n, files.length - (opt.fail ? 1 : 0), { timeout: 40000 }).catch(() => {}); }
    const shown = await page.evaluate(() => [...document.querySelectorAll(".nda-list .ted-png img")].filter((i) => i.naturalWidth > 100).length);
    let pagesSeen = 0, pagesAll = 0;
    if (opt.open) {
      await page.locator(process.env.PIC ? ".ted-png-full" : ".nda-file-open").first().click(); await page.waitForSelector(".vpage canvas", { timeout: 20000 });
      pagesAll = await page.locator(".vpage").count(); await page.waitForTimeout(800); await page.screenshot({ path: "/tmp/t/" + opt.open + "-1.png" });
      for (let i = 0; i < pagesAll; i++) { await page.evaluate((k) => document.querySelectorAll(".vpage")[k].scrollIntoView(), i); await page.waitForFunction((k) => document.querySelectorAll(".vpage")[k].querySelector("canvas"), i, { timeout: 15000 }); pagesSeen++; }
      await page.waitForTimeout(500); await page.screenshot({ path: "/tmp/t/" + opt.open + "-2.png" }); await page.locator(".nda-view [data-vx]").click();
    }
    if (opt.shot) { await page.evaluate(() => { const l = document.querySelector(".nda-list"); l.scrollTop = 0; }); await page.screenshot({ path: "/tmp/t/" + opt.shot + "-1.png" }); await page.evaluate(() => { const l = document.querySelector(".nda-list"); l.scrollTop = l.scrollHeight; }); await page.waitForTimeout(400); await page.screenshot({ path: "/tmp/t/" + opt.shot + "-2.png" }); }
    const t = await page.locator(".nda-list").innerText(); await ctx.close();
    return { log, shown, t, pagesSeen, pagesAll };
  }
  if (process.env.SAY) {
    const one = await run(process.env.SAY, args, { open: "strani", shot: "edin" });
    console.log("модел:", one.log.model, "| качени:", one.log.up.length, "| заявка:", JSON.stringify(one.log.tools[0]).slice(0, 200), "| показани:", one.shown, "| страници при клик:", one.pagesSeen + "/" + one.pagesAll);
    await browser.close(); return;
  }
  const pdfs = args.filter((a) => /\.pdf$/.test(a)), jpg = args.filter((a) => /\.jpe?g$/.test(a));
  let r = await run("Преведи ги на български и ми ги върни тук", pdfs.concat(jpg), { shot: "mnogo" });
  console.log("няколко файла:", r.log.up.length, "качени,", r.shown, "показани, модел:", r.log.model, "едновременно:", r.log.max);
  assert.equal(r.log.up.length, 3); assert.equal(r.shown, 3); assert.equal(r.log.model, 0); assert.ok(r.log.max <= 2);
  r = await run("Можеш ли да ми преведеш тази снимка?", jpg, { shot: "snimka" });
  console.log("снимка:", r.shown, "показана, размер", r.log.up[0].size); assert.equal(r.shown, 1); assert.equal(r.log.model, 0);
  r = await run("преведи файловете", pdfs, { fail: true });
  console.log("един повреден:", r.shown, "показан"); assert.equal(r.shown, 1); assert.match(r.t, /повреден/);
  r = await run("Преведи", Array.from({ length: 8 }, () => pdfs[0])); console.log("8 файла:", r.log.up.length, "качени, показани", r.shown); assert.equal(r.shown, 8);
  r = await run("Какво пише в този файл?", [pdfs[0]], { model: true }); console.log("въпрос → модел:", r.log.model); assert.ok(r.log.model >= 1); assert.equal(r.log.tools.length, 0);
  await browser.close(); console.log("ГОТОВО");
})().catch((e) => { console.error(e); process.exit(1); });
