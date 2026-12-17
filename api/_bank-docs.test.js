"use strict";
/* Тед · /translate-for-bank и /analyze-company-finances (api/_bank-docs.js, api/_finance.js).
   Изолиран тест: Supabase и Gemini са имитирани; pdf-lib, pdf.js и resvg са истинските. Само измислени данни.
   Стартиране: node api/_bank-docs.test.js */
const assert = require("assert");
process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || "test-service-key";
process.env.GEMINI_API_KEY = process.env.GEMINI_API_KEY || "test-gemini-key";
const PDFLib = require("./_vendor/pdf-lib.min.js");
const GEM = require("./_gem.js");
const TED = require("./_ted-skills.js");
const BANK = require("./_bank-docs.js");
const FIN = require("./_finance.js");
const API = require("./tools.js");

/* ---------- имитация на Supabase ---------- */
function makeCtx() {
  const tables = {}, files = new Map(); let seq = 0;
  const tbl = (n) => (tables[n] = tables[n] || []);
  const col = (r, c) => (r[c] !== undefined ? r[c] : (r.data || {})[c]);
  function query(name) {
    const st = { filters: [], op: "select", payload: null };
    const run = () => {
      const t = tbl(name);
      if (st.op === "upsert") {
        const r = st.payload; let hit = r.id ? t.find((x) => x.id === r.id) : null;
        if (hit) hit.data = r.data; else { hit = { id: r.id || ("id" + String(++seq).padStart(10, "0")), data: r.data, created_at: new Date().toISOString() }; t.push(hit); }
        hit.updated_at = new Date().toISOString(); return [hit];
      }
      if (st.op === "insert") { [].concat(st.payload).forEach((r) => t.push(Object.assign({ id: "id" + String(++seq).padStart(10, "0") }, r))); return []; }
      return t.filter((r) => st.filters.every(([c, v]) => col(r, c) === v));
    };
    const q = {
      select() { return q; }, order() { return q; }, limit() { return q; },
      eq(c, v) { st.filters.push([c, v]); return q; },
      upsert(r) { st.op = "upsert"; st.payload = r; return q; },
      insert(r) { st.op = "insert"; st.payload = r; return q; },
      maybeSingle() { const d = run(); return Promise.resolve({ data: d[0] || null, error: null }); },
      single() { const d = run(); return Promise.resolve(d[0] ? { data: d[0], error: null } : { data: null, error: { message: "no rows" } }); },
      then(ok, bad) { return Promise.resolve({ data: run(), error: null }).then(ok, bad); }
    };
    return q;
  }
  const storage = { from() { return {
    download(p) { const b = files.get(p); return Promise.resolve(b ? { data: { arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) }, error: null } : { data: null, error: { message: "Object not found" } }); },
    upload(p, buf) { files.set(p, Buffer.from(buf)); return Promise.resolve({ error: null }); },
    createSignedUrl(p) { return Promise.resolve({ data: { signedUrl: "https://hyvwfsmjbaynozceookv.supabase.co/storage/v1/object/sign/nd-files/" + p + "?token=t" }, error: null }); }
  }; } };
  const sb = { from: query, storage };
  return { ctx: { sb, userId: "u1", user: { id: "u1", email: "broker@test.local" }, token: "t" }, tables, files, tbl,
    addClient(name, num) { const r = { id: "cl" + String(++seq).padStart(10, "0"), data: { name, num }, updated_at: new Date().toISOString() }; tbl("nd_clients").push(r); return r.id; },
    addProp(code, title) { const r = { id: "pr" + String(++seq).padStart(10, "0"), data: { code, title, docs: [], pics: [] }, updated_at: new Date().toISOString() }; tbl("nd_properties").push(r); return r.id; },
    put(p, buf) { files.set(p, buf); return p; } };
}

async function call(env, tool, input) {
  const t = API.tools[tool]; assert.ok(t, "няма умение " + tool);
  const parsed = t.input.safeParse(input); assert.ok(parsed.success, tool + ": невалиден вход " + JSON.stringify(parsed.error && parsed.error.issues));
  return t.run(env.ctx, parsed.data);
}
const results = [];
async function t(name, fn) { try { await fn(); results.push(["PASS", name]); } catch (e) { results.push(["FAIL", name, e && e.stack]); } }
/* PDF с текст (по една страница на елемент) – с кирилица, за да се чете от pdf.js */
async function textPages(pages) { return TED.textPdf([].concat(...pages.map((p, i) => (i ? [{ space: 9999 }] : []).concat(p.split("\n").map((l) => ({ p: l }))))), {}); }
async function count(buf) { return (await PDFLib.PDFDocument.load(buf)).getPageCount(); }

const STATEMENT = [
  "Извлечение от разплащателна сметка\nПериод: 01-01-2025 до 31-12-2025\nОбщо постъпления (евро): 12.500,00\nОбщо плащания (евро): 6.270,50\nДата  Име / Описание  Вид  Сума (евро)\n" +
  "20-03-2025 4и-Лийн  Входящ превод  +12.000,00\nОписание: 2025-001\n" +
  "21-03-2025 Строй Фирма Б.В. (ООД)  Онлайн банкиране  -2.000,00\nОписание: материали\n" +
  "22-03-2025 Баувмат Ротердам  Плащане с карта  -150,50\nПореден № на картата: 900\n" +
  "23-03-2025 Салза Аврамова  Онлайн банкиране  -3.000,00\nБанкова сметка: BG00\n" +
  "24-03-2025 М Т Петров  Онлайн банкиране  -1.000,00\nБанкова сметка: NL00",
  "Извлечение от разплащателна сметка\nДата  Име / Описание  Вид  Сума (евро)\n" +
  "05-04-2025 Към Оранйе спестовна сметка Z1  Онлайн банкиране  -100,00\nВальор: 05-04-2025\n" +
  "06-04-2025 ДАНЪЧНА СЛУЖБА  Входящ превод  +500,00\nОписание: АВАНС ЖИЛИЩНА ПОМОЩ 2025\n" +
  "07-04-2025 Данъчна служба Ротердам  Онлайн банкиране  -20,00\nОписание: такса"
];

(async () => {
  let gemImpl = null; const gemCalls = [];
  GEM.generate = async (o) => { gemCalls.push(o); return { text: await gemImpl(o) }; };
  /* имитиран преводач: връща текста на всяка поискана страница с „[BG] “ отпред и пази числата */
  gemImpl = async (o) => {
    const txt = o.parts.filter((p) => p.text).map((p) => p.text).join("\n");
    const pages = []; const re = /=== СТРАНИЦА (\d+)[^\n]*===\n([\s\S]*?)(?=\n\n=== СТРАНИЦА|\n\nПреведи горните|$)/g; let m;
    while ((m = re.exec(txt))) pages.push({ n: +m[1], text: "[BG] " + m[2] });
    return JSON.stringify({ source_language: "nl", pages });
  };

  await t("B1 превод: празно място горе, „Превод от нидерландски на български език“ на всяка страница, „Страница N от M“, декларация", async () => {
    const env = makeCtx(); const buf = await textPages(["Rekeningafschrift 2025\nBedrag 1.234,56 EUR IBAN NL76INGB0100274439", "Pagina twee 99,10", "Pagina drie 7.000,00"]);
    const r = await call(env, "documents.translate", { path: env.put("ted-chat/2026-12/a.pdf", buf), name: "Afschrift 2025.pdf", mime: "application/pdf" });
    assert.strictEqual(r.status, "done"); assert.strictEqual(r.heading, "Превод от нидерландски на български език");
    const out = env.files.get(r.path), ex = await BANK.pdfPages(out);
    assert.ok(ex.pages.every((p) => p.text.includes("Превод от нидерландски на български език")), "лентата липсва на някоя страница");
    ex.pages.forEach((p, i) => assert.ok(p.text.includes("Страница " + (i + 1) + " от " + ex.total), "долен колонтитул стр. " + (i + 1)));
    const last = ex.pages[ex.total - 1].text; assert.ok(/ДЕКЛАРАЦИЯ НА ПРЕВОДАЧА/.test(last) && /от нидерландски на български език/.test(last) && new RegExp("от " + ex.total + " страниц").test(last), "декларацията");
    assert.ok(ex.pages[0].text.includes("1.234,56") && ex.pages[0].text.includes("NL76INGB0100274439"), "числата/IBAN са запазени");
    assert.ok(!/не е заверен|Автоматичен превод/.test(ex.pages.map((p) => p.text).join(" ")), "не пише стария текст „автоматичен превод“");
    /* празно място горе: първият текст на страницата е под горните ~3.5 см */
    const doc = await (await import(require("path").join(__dirname, "_vendor/pdfjs/pdf.min.mjs"))).getDocument({ data: new Uint8Array(out), verbosity: 0 }).promise;
    const tc = await (await doc.getPage(1)).getTextContent(); const top = Math.max(...tc.items.map((it) => it.transform[5]));
    assert.ok(top < 841.89 - 100, "горното място за шапка е заето (y=" + top + ")");
  });

  await t("B2 дълъг файл: превежда на части с job_id и продължава, докато свърши", async () => {
    const env = makeCtx(); const pages = []; for (let k = 1; k <= 7; k++) pages.push("Pagina " + k + " totaal " + k + "00,00 EUR " + "x".repeat(4000));
    const buf = await textPages(pages); let calls = 0; const prev = gemImpl;
    gemImpl = async (o) => { calls++; await new Promise((r) => setTimeout(r, 30)); return prev(o); };
    process.env.TED_TOOL_BUDGET_MS = "60000"; const realNow = Date.now; let fake = realNow();
    Date.now = () => (fake += 9000); /* всяко питане „колко време остава“ изяжда 9 сек → спира по средата */
    let r; try { r = await call(env, "documents.translate", { path: env.put("ted-chat/2026-12/long.pdf", buf), name: "long.pdf", mime: "application/pdf" }); } finally { Date.now = realNow; }
    assert.strictEqual(r.status, "in_progress"); assert.ok(r.job_id && r.translated_pages < 7, JSON.stringify(r));
    delete process.env.TED_TOOL_BUDGET_MS;
    const r2 = await call(env, "documents.translate", { job_id: r.job_id });
    assert.strictEqual(r2.status, "done"); assert.strictEqual(r2.source_pages, await count(buf)); gemImpl = prev;
  });

  await t("B3 шапка на агенцията: слага се горе на всяка страница", async () => {
    const env = makeCtx(); const head = await TED.textPdf([{ h1: "НЕДВИЖИМИ ИМОТИ НАДЕЖДА" }], {});
    const r = await call(env, "documents.translate", { path: env.put("ted-chat/2026-12/b.pdf", await textPages(["Hallo 12,00"])), name: "b.pdf", mime: "application/pdf", header_path: env.put("ted-chat/2026-12/head.pdf", head) });
    const ex = await BANK.pdfPages(env.files.get(r.path)); assert.ok(ex.pages.every((p) => p.text.includes("НЕДВИЖИМИ ИМОТИ НАДЕЖДА")));
  });

  await t("B4 снимка → превод PDF", async () => {
    const env = makeCtx(); const prev = gemImpl; gemImpl = async () => JSON.stringify({ source_language: "es", text: "Банково извлечение 1.000,00" });
    const { PNG } = require("./_vendor/pngjs/lib/png.js"); const p = new PNG({ width: 20, height: 20 }); p.data.fill(255);
    const r = await call(env, "documents.translate", { path: env.put("ted-chat/2026-12/c.png", PNG.sync.write(p)), name: "c.png", mime: "image/png" });
    gemImpl = prev; assert.strictEqual(r.heading, "Превод от испански на български език");
  });

  await t("F1 разпознаване на извлечение: сборовете съвпадат с общите суми; правилата за разход", async () => {
    const ex = await BANK.pdfPages(await textPages(STATEMENT)); const st = FIN.parseStatement(ex.pages);
    assert.strictEqual(st.rows.length, 8); assert.ok(st.check.ok, JSON.stringify(st.check));
    const a = FIN.analyzeStatement(st, ["Салза", "Назиф", "Хасан"]), k = {}; a.rows.forEach((r) => { k[r.name] = r.kind; });
    assert.strictEqual(k["Строй Фирма Б.В. (ООД)"], "firm"); assert.strictEqual(k["Баувмат Ротердам"], "firm"); assert.strictEqual(k["Салза Аврамова"], "family");
    assert.strictEqual(k["М Т Петров"], "person"); assert.strictEqual(k["Към Оранйе спестовна сметка Z1"], "own"); assert.strictEqual(k["ДАНЪЧНА СЛУЖБА"], "personal"); assert.strictEqual(k["Данъчна служба Ротердам"], "tax");
    const M = a.months["2025-3"]; assert.strictEqual(M.income, 12000); assert.strictEqual(Math.round(M.firms * 100) / 100, 2150.5);
    assert.strictEqual(a.months["2025-4"].tax, 20); assert.strictEqual(a.months["2025-4"].income, 0, "жилищната помощ не е приход");
  });

  await t("F2 finance.analyze: изображения (PNG), проверка на сумите, декларация, фактури с двоен номер", async () => {
    const env = makeCtx();
    const st = await textPages(STATEMENT);
    const inv = await textPages(["Март 2025 г.\nНомер на фактура: 2025-001\nДата: 20-3-2025\nОбщо без ДДС € 12.000,00\nОбщо с ДДС € 12.000,00", "Март 2025 г.\nНомер на фактура: 2025-001\nДата: 21-3-2025\nОбщо без ДДС € 100,00\nОбщо с ДДС € 100,00"]);
    const decl = await textPages(["Данъчен отчет към декларацията за данък върху доходите за 2025 г.\nДанък върху доходите за плащане € 3.000\nЗдравноосигурителна вноска според дохода за плащане € 500\nОбща сума за плащане € 3.500", "Облагаема печалба от стопанска дейност 9.000\nНетен оборот 12.100\nОбщо разходи за покупки и външни изпълнители -2.000\nСалдо на изчислената данъчна печалба 10.100"]);
    const r = await call(env, "finance.analyze", { files: [{ path: env.put("ted-chat/x/st.pdf", st), name: "Превод 2025 фирмени извлечения.pdf", mime: "application/pdf" }, { path: env.put("ted-chat/x/inv.pdf", inv), name: "превод на фактури 25.pdf", mime: "application/pdf" }, { path: env.put("ted-chat/x/d.pdf", decl), name: "декларация.pdf", mime: "application/pdf" }] });
    assert.deepStrictEqual(r.years, [2025]); assert.ok(r.checks[0].matches_statement_totals);
    assert.deepStrictEqual(r.images.map((x) => x.report).sort(), ["declarations", "pages", "profit_invoices", "profit_statements", "top"]);
    r.images.forEach((im) => { assert.ok(/\.png$/.test(im.name)); });
    const pngs = env.tbl("nd_documents").filter((d) => d.data.mime === "image/png"); assert.strictEqual(pngs.length, 5);
    pngs.forEach((d) => { const b = env.files.get(d.data.path); assert.strictEqual(b.slice(1, 4).toString(), "PNG"); });
    assert.strictEqual(r.declarations[2025].net, 10100 - 3500); assert.strictEqual(r.declarations[2025].costs, 2000);
    assert.ok(r.problems.some((p) => /2025-001.*два пъти/.test(p)), JSON.stringify(r.problems));
    assert.strictEqual(Math.round(r.totals.statements[2025].inc), 12000);
  });

  for (const r of results) console.log(r[0] + "  " + r[1] + (r[2] ? "\n      " + r[2] : ""));
  const failed = results.filter((r) => r[0] === "FAIL").length;
  console.log("\n" + (results.length - failed) + "/" + results.length + " минаха");
  process.exit(failed ? 1 : 0);
})();
