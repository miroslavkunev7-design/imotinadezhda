// Тед – „/translate-for-bank“ и „/analyze-company-finances“ (същите правила като уменията в Claude).
// Не е отделна Vercel функция (името започва с „_“) – ползва се от api/_ted-skills.js.
//  • Превод: всеки документ, всеки език → PDF на български: празно място горе за шапка, синя лента
//    „Превод от <език> на български език“ само на първата страница, текстът стига до долу, „Страница N от M“,
//    декларация на преводача.
//    Дългите файлове (стотици страници) се превеждат на части: всяко извикване продължава задачата (job), докато
//    стигне края, и чак тогава прави PDF-а.
//  • Анализ: извлечения, фактури, данъчни декларации → таблици като изображения (SVG) и кратък отчет.
"use strict";
const fs = require("fs"), path = require("path");
const PDFLib = require("./_vendor/pdf-lib.min.js");
const fontkit = require("./_vendor/fontkit.umd.min.js");

/* ---------------- текст от PDF по страници (pdf.js, без AI) ---------------- */
let PDFJS = null;
async function pdfjs() {
  if (PDFJS) return PDFJS;
  const dir = path.join(__dirname, "_vendor", "pdfjs");
  const lib = await import(path.join(dir, "pdf.min.mjs"));
  lib.GlobalWorkerOptions.workerSrc = path.join(dir, "pdf.worker.min.mjs");
  PDFJS = lib; return lib;
}
/* редове по координата y, думите подредени по x; голяма празнина между думите става „  “ (колони) */
async function pdfPages(buf, opts) {
  const lib = await pdfjs(), o = opts || {};
  const doc = await lib.getDocument({ data: new Uint8Array(buf), isEvalSupported: false, disableFontFace: true, useSystemFonts: false, verbosity: 0 }).promise;
  const out = [], from = Math.max(1, o.from || 1), to = Math.min(doc.numPages, o.to || doc.numPages);
  for (let n = from; n <= to; n++) {
    const pg = await doc.getPage(n), tc = await pg.getTextContent();
    const items = tc.items.filter((it) => it.str && it.str.trim()).map((it) => ({ s: it.str, x: it.transform[4], y: it.transform[5], w: it.width || 0, h: Math.abs(it.transform[3]) || 8 }));
    items.sort((a, b) => b.y - a.y || a.x - b.x);
    const lines = [];
    for (const it of items) {
      const ln = lines.find((l) => Math.abs(l.y - it.y) <= Math.max(2, it.h * 0.35));
      if (ln) ln.items.push(it); else lines.push({ y: it.y, items: [it] });
    }
    lines.sort((a, b) => b.y - a.y);
    const text = lines.map((l) => {
      l.items.sort((a, b) => a.x - b.x); let s = "", end = null;
      for (const it of l.items) { if (end != null) { const gap = it.x - end; s += gap > it.h * 1.6 ? "  " : gap > it.h * 0.15 ? " " : ""; } s += it.s; end = it.x + it.w; }
      return s.replace(/\s+$/, "");
    }).join("\n");
    out.push({ n, text });
    pg.cleanup();
  }
  const total = doc.numPages; await doc.destroy();
  return { total, pages: out };
}
async function pdfPageCount(buf) { const d = await PDFLib.PDFDocument.load(buf, { ignoreEncryption: true }); return d.getPageCount(); }
/* отделна страница като малък PDF (за сканирани страници без текст → към AI като документ) */
async function pagePdf(buf, n) {
  const src = await PDFLib.PDFDocument.load(buf, { ignoreEncryption: true }), out = await PDFLib.PDFDocument.create();
  const [p] = await out.copyPages(src, [n - 1]); out.addPage(p); return Buffer.from(await out.save());
}

/* ---------------- езици ---------------- */
const LANG_BG = { nl: "нидерландски", de: "немски", en: "английски", es: "испански", fr: "френски", it: "италиански", pt: "португалски", tr: "турски", ro: "румънски", el: "гръцки", ru: "руски", uk: "украински", pl: "полски", cs: "чешки", sk: "словашки", hu: "унгарски", sr: "сръбски", mk: "македонски", hr: "хърватски", sv: "шведски", da: "датски", no: "норвежки", fi: "фински", ar: "арабски", bg: "български" };
const langBg = (code, name) => LANG_BG[String(code || "").toLowerCase().slice(0, 2)] || (name && String(name).toLowerCase()) || "чужд език";
/* „Превод от нидерландски на български език“; два езика → „от нидерландски и френски“ */
const bandText = (langs, target) => "Превод от " + (langs.length > 1 ? langs.slice(0, -1).join(", ") + " и " + langs[langs.length - 1] : langs[0] || "чужд език") + " на " + langBg(target || "bg") + " език";

/* ---------------- числа: проверка, че преводът пази всяка сума/дата/IBAN ---------------- */
const NUM_RE = /\d[\d .,'’]*\d|\d/g;
const normNum = (s) => s.replace(/[^\d]/g, "");
function numbersMissing(src, dst) {
  const want = {}, have = {};
  (String(src).match(NUM_RE) || []).map(normNum).filter((x) => x.length >= 3).forEach((x) => { want[x] = (want[x] || 0) + 1; });
  (String(dst).match(NUM_RE) || []).map(normNum).forEach((x) => { have[x] = (have[x] || 0) + 1; });
  const miss = []; Object.keys(want).forEach((k) => { if ((have[k] || 0) < want[k]) miss.push(k); });
  return miss;
}

/* ---------------- превод на части ---------------- */
const RULES = "Правила: преведи ВСИЧКО на български – нито една чужда дума не остава (освен имена на улици и градове, които се транслитерират). " +
  "Имената на хора и фирми се пишат на кирилица по звучене (напр. „ING Bank N.V.“ → „ИНГ Банк Н.В. (АД)“, „B.V.“ → „Б.В. (ООД)“). " +
  "Всички суми, дати, часове, IBAN, номера на сметки, фактури, ДДС, BSN и KVK се копират ТОЧНО, символ по символ, без закръгляне и без смяна на формата. Съкращенията и етикетите също са на кирилица: BSN → БСН, KVK → КвК, BTW → ДДС, B.V. → Б.В.; на латиница остават само самите номера (IBAN, BSN номер и т.н.). " +
  "Запази реда на редовете и колоните: колоните на таблица се разделят с „ | “. Една и съща дума се превежда навсякъде еднакво: Aanneemsom → Договорена сума, Schilderwerk/Schilderswerk → бояджийски работи, Stucwerk → мазилка, Kluswerk → майсторски работи, Meerwerk → допълнителна работа, Factuurnummer → Фактура №, BTW verlegd → ДДС – обратно начисляване, Locatie → Обект, Werkzaamheden → Дейности. Нищо не пропускай, нищо не добавяй, без бележки и обяснения. Нечетлив текст → [нечетливо].";
/* части до maxChars знака и до maxPages страници (по-малки части → повече паралелни заявки, по-кратък отговор от AI) */
function chunkPages(pages, maxChars, maxPages) {
  const out = [], mp = maxPages || 8; let cur = [], len = 0;
  for (const p of pages) { const l = p.text.length + 40; if (cur.length && (len + l > maxChars || cur.length >= mp)) { out.push(cur); cur = []; len = 0; } cur.push(p); len += l; }
  if (cur.length) out.push(cur); return out;
}
async function translateChunk(deps, chunk, info, target, aiMs) {
  const tgt = langBg(target || "bg");
  const scanned = chunk.filter((p) => p.text.replace(/\s/g, "").length < 4);
  const parts = [];
  const body = chunk.filter((p) => !scanned.includes(p)).map((p) => "=== СТРАНИЦА " + p.n + " ===\n" + p.text).join("\n\n");
  for (const p of scanned) parts.push({ text: "=== СТРАНИЦА " + p.n + " (сканирана – прочети я от приложения файл) ===" }, { inline_data: { mime_type: "application/pdf", data: (await pagePdf(info.buf, p.n)).toString("base64") } });
  parts.push({ text: (body ? body + "\n\n" : "") + "Преведи горните страници на " + tgt + ". " + (tgt === "български" ? RULES : RULES.replace(/български/g, tgt).replace(/на кирилица по звучене/g, "както са в оригинала")) +
    " Върни САМО JSON: {\"source_language\": ISO кодовете на ВСИЧКИ езици в оригинала, разделени със запетая (напр. \"nl\" или \"bg,en\"), \"pages\": [{\"n\": номер на страницата, \"text\": преведеният текст на страницата}]} – по един елемент за ВСЯКА страница от входа, със същия номер; никога не обединявай две страници в една." });
  let last = null; const raw = {};
  for (let attempt = 0; attempt < 2; attempt++) {
    const t = await deps.gemini(parts, { json: true, budgetMs: aiMs });
    let j; try { j = JSON.parse(t); } catch (e) { const m = String(t).match(/\{[\s\S]*\}/); try { j = m ? JSON.parse(m[0]) : null; } catch (e2) { j = null; } }
    const got = j && Array.isArray(j.pages) ? j.pages : [];
    if (chunk.length === 1 && got.length === 1) got[0].n = chunk[0].n;   /* една страница → отговорът е за нея, дори AI да я е номерирал „1“ */
    const byN = {}; got.forEach((g) => { byN[Number(g.n)] = String(g.text || "").replace(/^\s*=+\s*СТРАНИЦА[^\n]*\n?/gim, "").replace(/^\s*СТРАНИЦА\s+\d+\s*(?:\n|$)/i, ""); });
    if (chunk.length === 1 && byN[chunk[0].n] && byN[chunk[0].n].trim()) raw[chunk[0].n] = byN[chunk[0].n]; /* резерва за единична страница */
    /* страница, върнала текста на друга страница (на живо: на мястото на стр. 9 – текстът на стр. 12), се хваща по числата:
       липсват повече от половината числа от оригинала ѝ → смята се за липсваща и се превежда отново сама */
    got.forEach((g) => { if (/=+\s*СТРАНИЦА\s*\d+/i.test(String(g.text || "")) && chunk.length > 1) byN[Number(g.n)] = ""; });
    chunk.forEach((p) => { if (!byN[p.n] || scanned.includes(p)) return; const want = (String(p.text).match(NUM_RE) || []).map(normNum).filter((x) => x.length >= 3); if (want.length >= 3 && numbersMissing(p.text, byN[p.n]).length > want.length / 2) byN[p.n] = ""; });
    const miss = chunk.filter((p) => !(byN[p.n] || "").trim()).map((p) => p.n);
    const numMiss = chunk.filter((p) => byN[p.n] && !scanned.includes(p)).reduce((a, p) => a.concat(numbersMissing(p.text, byN[p.n])), []);
    last = { lang: String((j && j.source_language) || ""), pages: chunk.map((p) => ({ n: p.n, text: byN[p.n] || "" })), missing: miss, numbers_missing: numMiss };
    if (!miss.length && numMiss.length <= 1) break;
    parts.push({ text: "ВНИМАНИЕ: в предишния опит липсваха страници " + miss.join(", ") + (numMiss.length ? " и числа " + numMiss.slice(0, 20).join(", ") : "") + ". Преведи отново ВСИЧКИ страници изцяло – всяка страница е ОТДЕЛЕН елемент в \"pages\" със своя номер, не ги обединявай." });
  }
  /* единична страница, която не мина проверката на числата и в двата опита: остава най-добрият превод + предупреждение за числата */
  if (last && chunk.length === 1 && last.missing.length && raw[chunk[0].n]) { last.pages = [{ n: chunk[0].n, text: raw[chunk[0].n] }]; last.missing = []; last.numbers_missing = last.numbers_missing.concat(numbersMissing(chunk[0].text, raw[chunk[0].n])); }
  /* AI понякога слива кратки страници в една (на живо: стр. 10–12 от 12-странична декларация). Липсващите се превеждат
     поотделно – по една страница на заявка. */
  if (last && last.missing.length && chunk.length > 1) {
    const solo = await Promise.allSettled(last.missing.map((n) => translateChunk(deps, chunk.filter((p) => p.n === n), info, target, aiMs)));
    solo.forEach((s) => {
      if (s.status !== "fulfilled") return;
      s.value.pages.forEach((sp) => { if (sp.text.trim()) { const k = last.pages.findIndex((x) => x.n === sp.n); if (k >= 0) last.pages[k] = sp; last.missing = last.missing.filter((m) => m !== sp.n); } });
      last.numbers_missing = last.numbers_missing.concat(s.value.numbers_missing);
      if (!last.lang && s.value.lang) last.lang = s.value.lang;
    });
  }
  /* още липсват → последен опит: самата страница като файл (AI я чете с очи), вместо извлечения текст */
  if (last && last.missing.length && !scanned.length && info && info.kind === "pdf") {
    const seen = await Promise.allSettled(last.missing.map((n) => translateChunk(deps, [{ n, text: "" }], info, target, aiMs)));
    seen.forEach((s) => {
      if (s.status !== "fulfilled") return;
      s.value.pages.forEach((sp) => { if (!sp.text.trim()) return; const k = last.pages.findIndex((x) => x.n === sp.n), src = chunk.find((p) => p.n === sp.n); if (k >= 0) last.pages[k] = sp; last.missing = last.missing.filter((m) => m !== sp.n); last.numbers_missing = last.numbers_missing.concat(numbersMissing(src.text, sp.text)); });
    });
  }
  return last;
}

/* задача за превод: { v, name, path, total, langs, done: {n: text}, warnings } – пази се в хранилището */
async function translateStep(deps, job, info, budgetMs, opts) {
  const t0 = Date.now(), left = () => budgetMs - (Date.now() - t0);
  if (!job.total) job.total = info.kind === "pdf" ? await pdfPageCount(info.buf) : 1;
  job.done = job.done || {}; job.langs = job.langs || []; job.warnings = job.warnings || [];
  const todo = []; for (let n = 1; n <= job.total; n++) if (!job.done[n]) todo.push(n);
  if (!todo.length) return job;
  if (info.kind === "image") {
    const r = await translateImage(deps, info, job.target); if (!r.text.trim()) throw Object.assign(new Error("Преводът не върна страници"), { status: 502 }); job.done[1] = r.text; String(r.lang).split(/[,\s]+/).forEach((l) => l && addLang(job, l)); return job;
  }
  if (info.kind === "text") {
    const text = String(info.text || "").trim();
    if (!text) throw Object.assign(new Error("Документът няма текст за превод"), { status: 422 });
    const r = await translateChunk(deps, [{ n: 1, text }], info, job.target, (opts && opts.aiMs) || 50000);
    const page = r && r.pages && r.pages[0] && String(r.pages[0].text || "").trim();
    if (!page) throw Object.assign(new Error("Преводът не върна страници"), { status: 502 });
    job.done[1] = page; String(r.lang || "").split(/[,\s]+/).forEach((l) => l && addLang(job, l)); return job;
  }
  /* На вълни: няколко части се превеждат едновременно (o.concurrency), всяка с времето на една AI заявка (o.aiMs).
     Нова вълна започва само ако има време да завърши – иначе задачата се връща „in_progress“ и следващото извикване
     продължава оттук. Провалена част не спира задачата: страниците ѝ остават за следващата вълна.
     (Преди: цикълът искаше 45 s, а получаваше ~37 s – PDF-ите никога не започваха и стояха на „0 от N“.) */
  const o = opts || {}, conc = Math.max(1, Math.min(12, o.concurrency || 5)), aiMs = Math.max(20000, o.aiMs || 50000);
  const need = aiMs + 6000, errors = [];
  let progressed = 0;
  while (todo.length && left() > need) {
    const slice = todo.splice(0, conc * 8), ext = await pdfPages(info.buf, { from: slice[0], to: slice[slice.length - 1] });
    const pages = ext.pages.filter((p) => slice.includes(p.n));
    const chunks = chunkPages(pages, 6500);
    while (chunks.length && left() > need) {
      const wave = chunks.splice(0, conc);
      const res = await Promise.allSettled(wave.map((c) => translateChunk(deps, c, info, job.target, aiMs)));
      res.forEach((s, k) => {
        const chunk = wave[k];
        if (s.status !== "fulfilled") { errors.push(s.reason); todo.unshift(...chunk.map((p) => p.n)); return; }
        const r = s.value;
        if (r.missing.length === chunk.length) { errors.push(new Error("AI не върна текст за стр. " + chunk.map((p) => p.n).join(","))); todo.unshift(...chunk.map((p) => p.n)); return; }
        r.pages.forEach((p) => { if (p.text.trim()) { job.done[p.n] = p.text; progressed++; } });
        /* страница без текст и след 2 опита – празна/нечетлива: отбелязва се, за да не спре задачата */
        r.missing.forEach((n) => { if (!job.done[n]) { job.done[n] = "[Страницата е без текст или е нечетлива]"; progressed++; } });
        String(r.lang).split(/[,\s]+/).forEach((l) => l && addLang(job, l));
        if (r.missing.length) job.warnings.push("Страници без превод след 2 опита: " + r.missing.join(", "));
        if (r.numbers_missing.length > 1) job.warnings.push("Стр. " + chunk.map((p) => p.n).join(",") + ": провери числа " + r.numbers_missing.slice(0, 8).join(", "));
      });
      if (res.every((s) => s.status !== "fulfilled")) break; /* цялата вълна падна (лимит/мрежа) – не хабим времето */
    }
    chunks.forEach((c) => todo.unshift(...c.map((p) => p.n)));
    todo.sort((a, b) => a - b);
    if (errors.length && !progressed) break;
  }
  /* нито една страница в това извикване и има грешки → три поредни такива извиквания спират задачата с ясна грешка */
  if (errors.length && !progressed) {
    job.stalls = (job.stalls || 0) + 1;
    const msg = String((errors[0] && errors[0].message) || errors[0] || "AI не отговори");
    job.last_error = msg;
    if (job.stalls >= 3 || !Object.keys(job.done).length && job.stalls >= 2) throw Object.assign(new Error("Преводът спря: " + msg), { status: (errors[0] && errors[0].status) || 502 });
  } else if (progressed) { job.stalls = 0; job.last_error = null; }
  return job;
}
function addLang(job, code) { const l = langBg(code); job.codes = job.codes || []; if (code && !job.codes.includes(code)) job.codes.push(String(code).toLowerCase()); if (l !== langBg(job.target || "bg") && !job.langs.includes(l)) job.langs.push(l); }
async function translateImage(deps, info, target) {
  const tgt = langBg(target || "bg");
  const t = await deps.gemini([{ inline_data: { mime_type: info.mime || "image/jpeg", data: info.buf.toString("base64") } }, { text: "Прочети документа на снимката и го преведи на " + tgt + ". " + RULES + " Върни САМО JSON: {\"source_language\": ISO кодовете на ВСИЧКИ езици на документа, разделени със запетая (напр. \"bg,en\"), \"text\": преведеният текст}." }], { json: true });
  let j; try { j = JSON.parse(t); } catch (e) { const m = String(t).match(/\{[\s\S]*\}/); j = m ? JSON.parse(m[0]) : {}; }
  const text = j.text != null ? String(j.text) : Array.isArray(j.pages) ? j.pages.map((p) => String(p.text || "")).join("\n\n") : "";
  return { lang: j.source_language || "", text };
}
const jobComplete = (job) => job.total && Object.keys(job.done || {}).length >= job.total;

/* ---------------- PDF на превода ---------------- */
const FONT_DIR = path.join(__dirname, "_vendor");
let FONTS = null;
const fonts = () => FONTS || (FONTS = { reg: fs.readFileSync(path.join(FONT_DIR, "DejaVuSans.ttf")), bold: fs.readFileSync(path.join(FONT_DIR, "DejaVuSans-Bold.ttf")) });
/* header: PDF/снимка с шапка на агенцията (по желание) – слага се в празното място горе на всяка страница */
async function renderTranslation(job, opts) {
  const o = opts || {}, F = fonts(), doc = await PDFLib.PDFDocument.create(); doc.registerFontkit(fontkit);
  const reg = await doc.embedFont(F.reg, { subset: true }), bold = await doc.embedFont(F.bold, { subset: true });
  const W = 595.28, H = 841.89, ML = 46, MR = 46, MB = 46, HEAD = 112, SIZE = 8.6, LH = SIZE * 1.5, ink = PDFLib.rgb(0.08, 0.08, 0.08), grey = PDFLib.rgb(0.42, 0.42, 0.42);
  const band = bandText(job.langs && job.langs.length ? job.langs : ["чужд език"], job.target);
  let header = null;
  if (o.header && o.header.buf) {
    try {
      if (o.header.kind === "pdf") { const [e] = await doc.embedPdf(o.header.buf, [0]); header = { e, pdf: true }; }
      else { const real = o.header.buf[0] === 0x89 ? "png" : "jpg"; header = { e: real === "png" ? await doc.embedPng(o.header.buf) : await doc.embedJpg(o.header.buf) }; }
    } catch (e) { header = null; }
  }
  const pages = []; let page, y;
  const newPage = () => {
    page = doc.addPage([W, H]); pages.push(page);
    if (header) {
      const e = header.e, sw = e.width, sh = e.height, k = Math.min((W - 2 * ML) / sw, (HEAD - 26) / sh), box = { x: (W - sw * k) / 2, y: H - 14 - sh * k, width: sw * k, height: sh * k };
      if (header.pdf) page.drawPage(e, box); else page.drawImage(e, box);
    }
    if (pages.length === 1) {
      const by = H - HEAD;
      page.drawRectangle({ x: ML, y: by - 16, width: W - ML - MR, height: 16, color: PDFLib.rgb(0.086, 0.298, 0.525) });
      const bw = bold.widthOfTextAtSize(band, 8.5); page.drawText(band, { x: (W - bw) / 2, y: by - 11.5, size: 8.5, font: bold, color: PDFLib.rgb(1, 1, 1) });
      y = by - 30;
    } else y = header ? H - HEAD - 8 : H - 56;
  };
  const wrap = (txt, font, size, width) => {
    const out = []; let cur = "";
    for (const w of String(txt).split(" ")) {
      const t = cur ? cur + " " + w : w;
      if (font.widthOfTextAtSize(t, size) <= width) { cur = t; continue; }
      if (cur) out.push(cur);
      if (font.widthOfTextAtSize(w, size) > width) { let s = ""; for (const ch of w) { if (font.widthOfTextAtSize(s + ch, size) > width) { out.push(s); s = ch; } else s += ch; } cur = s; } else cur = w;
    }
    out.push(cur); return out;
  };
  const safe = (s) => String(s).replace(/[\u0000-\u0008\u000b-\u001f\u200b-\u200f\ufeff]/g, "").replace(/\t/g, "  ");
  const line = (txt, font, size, color, x0) => {
    const width = W - MR - (x0 || ML);
    for (const ln of wrap(safe(txt), font, size, width)) { if (y - size < MB) newPage(); try { page.drawText(ln, { x: x0 || ML, y: y - size, size, font, color: color || ink }); } catch (e) { page.drawText(ln.replace(/[^\u0000-\u04ff€№„“–—«»…]/g, "?"), { x: x0 || ML, y: y - size, size, font, color: color || ink }); } y -= size * 1.5; }
  };
  let size = SIZE, air = 0;
  const tableRow = (cells) => {
    const TS = size - 0.4, n = cells.length, cw = (W - ML - MR) / n, wrapped = cells.map((c) => wrap(safe(c.trim()), reg, TS, cw - 6)), h = Math.max(...wrapped.map((w) => w.length)) * (TS) * 1.45 + 3;
    if (y - h < MB) newPage();
    wrapped.forEach((ls, i) => ls.forEach((ln, k) => { try { page.drawText(ln, { x: ML + i * cw + (i === n - 1 && /^[+\-−]?\s?[\d .,]+$/.test(ln) ? cw - 6 - reg.widthOfTextAtSize(ln, TS) : 0), y: y - (TS) - k * (TS) * 1.45, size: TS, font: reg, color: ink }); } catch (e) {} }));
    y -= h;
  };
  const ns = Object.keys(job.done).map(Number).sort((a, b) => a - b), DECL = 170;
  const rowsOf = (n) => String(job.done[n]).replace(/\r/g, "").replace(/\n{3,}/g, "\n\n").trim().split("\n").map((raw) => { const t = raw.replace(/\s+$/, ""); return !/\s\|\s/.test(t) && / {2,}|\t/.test(t.trim()) ? t.trim().split(/ {2,}|\t+/).join(" | ") : t; });   /* колони, останали с интервали → пак таблица */
  const isBold = (t) => /^[A-ZА-ЯЁ0-9 .,:;()\-–]{4,60}$/.test(t.trim()) && t.trim().length < 60;
  const cellsOf = (t) => /\s\|\s/.test(t) ? t.replace(/^\s*\|/, "").replace(/\|\s*$/, "").split("|") : null;
  /* височината на една страница при даден размер на буквите */
  const heightOf = (rows, size) => rows.reduce((h, t) => {
    if (!t.trim()) return h + size * 0.68;
    const c = cellsOf(t); if (c) { const cw = (W - ML - MR) / c.length; return h + Math.max(...c.map((x) => wrap(safe(x.trim()), reg, size - 0.4, cw - 6).length)) * (size - 0.4) * 1.45 + 3; }
    return h + wrap(safe(t), isBold(t) ? bold : reg, size, W - ML - MR).length * size * 1.5;
  }, 0);
  /* всяка страница от оригинала е на своя страница в превода: буквите се избират така, че да се събере и да стига до долу */
  ns.forEach((n, idx) => {
    newPage();
    const rows = rowsOf(n), room = y - MB - (idx === ns.length - 1 ? DECL : 0) - (job.total > 1 ? LH : 0);
    if (job.total > 1) line("— Оригинал, стр. " + n + " —", reg, 7, grey);
    size = [SIZE, 8.2, 7.8, 7.4, 7, 6.6].find((s) => heightOf(rows, s) <= room) || SIZE;
    const spare = room - heightOf(rows, size), gaps = rows.length - 1;
    air = spare > 0 && gaps > 0 ? Math.min(spare / gaps, size * 0.9) : 0;
    for (const t of rows) {
      if (!t.trim()) y -= size * 0.68; else { const c = cellsOf(t); if (c) tableRow(c); else line(t, isBold(t) ? bold : reg, size); }
      y -= air;
    }
  });
  if (!ns.length) newPage();
  /* декларация на преводача – последната страница */
  const decl = () => {
    const langs = band.replace(/^Превод /, "").replace(/ на \S+ език$/, ""), tname = langBg(job.target || "bg");
    const need = DECL - 14, extra = y - need < MB, total = pages.length + (extra ? 1 : 0);
    if (extra) newPage();
    y -= 24; line("ДЕКЛАРАЦИЯ НА ПРЕВОДАЧА", bold, 11);
    y -= 8;
    line("Аз, долуподписаният/ата ........................................................................................, декларирам, че извършеният от мен превод " + langs + " на " + tname + " език на приложения документ" + (job.name ? " („" + job.name + "“)" : "") + ", състоящ се от " + total + " " + (total === 1 ? "страница" : "страници") + ", е пълен и верен спрямо оригиналния документ.", reg, 10);
    y -= 26;
    line("Дата: ............................      Преводач: .............................................      Подпис: ............................", reg, 10);
  };
  decl();
  const total = pages.length, title = o.title || job.name || "Превод";
  pages.forEach((p, i) => {
    p.drawText(title.slice(0, 80), { x: ML, y: 22, size: 7.5, font: reg, color: grey });
    const s = "Страница " + (i + 1) + " от " + total, sw = reg.widthOfTextAtSize(s, 7.5);
    p.drawText(s, { x: W - MR - sw, y: 22, size: 7.5, font: reg, color: grey });
  });
  return { buf: Buffer.from(await doc.save()), pages: total, band };
}

module.exports = { pdfPages, pdfPageCount, pagePdf, langBg, bandText, numbersMissing, chunkPages, translateChunk, translateStep, translateImage, jobComplete, renderTranslation, LANG_BG };
