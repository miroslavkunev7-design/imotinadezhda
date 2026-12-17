// Тед – „/analyze-company-finances“: извлечения, фактури и данъчни декларации → приходи, разходи, печалба по месеци,
// най-големите преводи и страници по месеци. Правилата са същите като умението в Claude:
//  • РАЗХОД = плащане към фирма, магазин (и с карта), данък/такса към държавата или общината.
//  • Не е нито разход, нито приход: собственикът, съпругата, синът и всички други лица; собствени сметки (спестовна,
//    Револут), брой (банкомат, вноска), лични помощи (жилищна помощ), лотарии, лични абонаменти.
//  • ПРИХОД = постъпление от фирма.
// Не е отделна Vercel функция – ползва се от api/_ted-skills.js. Изображенията са SVG (рисуват се навсякъде, текстът е ясен).
"use strict";
const MONTHS = ["Януари", "Февруари", "Март", "Април", "Май", "Юни", "Юли", "Август", "Септември", "Октомври", "Ноември", "Декември"];
const money = (s) => { const t = String(s).replace(/\s/g, "").replace(/[−–]/g, "-"); const neg = t.startsWith("-"); const v = Number(t.replace(/^[+-]/, "").replace(/\./g, "").replace(",", ".")); return neg ? -v : v; };
const AMT = /([+\-−]\s?\d{1,3}(?:[ .\u00a0]\d{3})*,\d{2})\s*$/;
const TYPES = /\s((?:Онлайн банкиране|Плащане с карта|Входящ превод|Директен дебит|Онлайн плащане|Мобилен превод[^\d]*|Разни|Банкомат|Превод|Теглене|Card payment|Online banking|Transfer))$/i;
const DATE = /^\s*(\d{2})[-.\/](\d{2})[-.\/](\d{4})\s+/;

/* ---------- извлечение: редове с дата, име, вид, сума, описание и страница ---------- */
function parseStatement(pages) {
  const rows = []; let head = {};
  for (const p of pages) {
    const lines = p.text.split("\n");
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i];
      const tot = /Общо (плащания|постъпления)[^0-9]*([\d.]+,\d{2})/i.exec(l); if (tot && head[tot[1]] == null) head[tot[1]] = money(tot[2]);
      const per = /Период:\s*(\d{2}-\d{2}-\d{4})\s*до\s*(\d{2}-\d{2}-\d{4})/.exec(l); if (per && !head.from) { head.from = per[1]; head.to = per[2]; }
      const d = DATE.exec(l), a = AMT.exec(l); if (!d || !a) continue;
      const body = l.slice(d[0].length, a.index).trim(); let parts = body.split(/\s{2,}/);
      if (parts.length < 2) { const tm = TYPES.exec(body); if (tm) parts = [body.slice(0, tm.index).trim(), tm[1]]; }
      let det = []; for (let k = i + 1; k < Math.min(lines.length, i + 6); k++) { if (DATE.test(lines[k]) && AMT.test(lines[k])) break; det.push(lines[k].trim()); }
      rows.push({ page: p.n, date: d[1] + "-" + d[2] + "-" + d[3], y: +d[3], m: +d[2], name: parts[0] || body, type: parts.length > 1 ? parts[parts.length - 1] : "", amt: money(a[1]), det: det.join(" ") });
    }
  }
  const out = -rows.filter((r) => r.amt < 0).reduce((s, r) => s + r.amt, 0), inc = rows.filter((r) => r.amt > 0).reduce((s, r) => s + r.amt, 0);
  const check = { payments: Math.round(out * 100) / 100, receipts: Math.round(inc * 100) / 100, header_payments: head["плащания"] ?? null, header_receipts: head["постъпления"] ?? null };
  check.ok = check.header_payments != null && Math.abs(check.header_payments - check.payments) < 0.01 && Math.abs((check.header_receipts || 0) - check.receipts) < 0.01;
  return { rows, period: head.from ? { from: head.from, to: head.to } : null, check };
}

/* ---------- класификация ---------- */
const FIRM = /Б\.?\s?В\.?|Н\.\s?В\.|\(ООД\)|\(АД\)|ЕООД|\bООД\b|\bАД\b|\bЕТ\b(?!\s+[А-Я][а-я]+ова)|ЗАД|Фирма|Юрист|Адвокат|Застрахов|ЗАСТРАХОВ|Енерги|ЕНЕРГИ|Недаско|НЕДАСКО|Ватенфал|Одидо|ОДИДО|Униве|Холдинг|Покрития|Автомобил|Мастеринг|Банка|БАНКА|ИНГ|Лийн|4i|4и|Аутомотиве|строителство|Строителство|Посредничество|Поддръжка|Недвижими|Агенция|агенция|Услуги|УСЛУГИ|Трусто|Курс Група|Автокъща|Раимар|Вибенс|Бедрейфсваген|Груп|Group|BV|B\.V\./;
const TAX = /Данъчна служба|ДАНЪЧНА СЛУЖБА|ДАНЪЦИ|Данъци|Митница|Общин|ОБЩИН/;
const OWN = /спестовна|Револут|Revolut|ВНОСКА|Банкомат|ГЕЛДМАТ|Лотария|Лотария|НЕТФЛИКС|Нетфликс|Гугъл Плей|Google Play/i;
/* семейството и собственикът – по име; останалите лица се разпознават по вида на името */
function personLike(n) {
  const s = String(n || "").replace(/^(Г-н|Г-жа|Г-ца)\s+/, "").replace(/\s+чрез\s+.*$/, "").trim();
  if (FIRM.test(s)) return false;
  return /^([А-ЯA-Z]{1,3}[.\s]+){1,3}[А-ЯA-Z][а-яa-z\-]+$/.test(s) || /^[А-Я][а-я]+\s+[А-Я][а-я]+(ова|ева|ов|ев|ин|ина|ски|ска)?$/.test(s) || /^[А-Я]{1,3}\s+[А-Я]{2,}$/.test(s) || /^(Г-н|Г-жа)\s/.test(n);
}
function classify(r, family) {
  const n = r.name, all = n + " " + r.det, fam = (family || []).find((f) => f && new RegExp(f, "i").test(n));
  if (/ЖИЛИЩНА ПОМОЩ|жилищна помощ|детски|ДЕТСКИ/.test(r.det)) return { kind: "personal", why: "лична помощ от държавата" };
  if (fam) return { kind: "family", why: "семейство/собственик: " + fam };
  if (OWN.test(all) || /Банкомат/.test(r.type)) return { kind: "own", why: "собствена сметка / пари в брой / лично" };
  if (TAX.test(n)) return { kind: "tax", why: "данък/такса" };
  if (/Плащане с карта/.test(r.type)) return { kind: "firm", why: "плащане с карта в магазин/фирма" };
  if (/Директен дебит/.test(r.type) && !personLike(n)) return { kind: "firm", why: "директен дебит" };
  if (FIRM.test(n)) return { kind: "firm", why: "фирма" };
  if (/Такса|Такси ИНГ/.test(n)) return { kind: "firm", why: "банкова такса" };
  if (personLike(n)) return { kind: "person", why: "физическо лице" };
  return { kind: "person", why: "неразпознато – прието за лице" };
}

/* ---------- фактури: една фактура на страница (месец горе вдясно, „Общо без ДДС“, „Общо с ДДС“) ---------- */
function parseInvoices(pages, year) {
  const out = [];
  for (const p of pages) {
    const t = p.text;
    const mon = new RegExp("(" + MONTHS.join("|") + ")\\s+(\\d{4})").exec(t);
    const ex = /Общо без ДДС\s*€?\s*([\d.]+,\d{2})/.exec(t), inc = /Общо с ДДС\s*€?\s*([\d.]+,\d{2})/.exec(t);
    const no = /Номер на фактура:\s*(\S+)/.exec(t), d = /Дата:\s*(\d{1,2}-\d{1,2}-\d{4})/.exec(t);
    if (!ex) continue;
    /* годината – по номера на фактурата (2025-027), иначе по заглавието; месецът – по заглавието или датата */
    const ny = no && /^(20\d{2})[-\/]/.exec(no[1]);
    out.push({ page: p.n, month: mon ? MONTHS.indexOf(mon[1]) + 1 : d ? +d[1].split("-")[1] : null, year: ny ? +ny[1] : mon ? +mon[2] : year, date: d ? d[1] : null, no: no ? no[1] : null, ex: money(ex[1]), inc: inc ? money(inc[1]) : money(ex[1]) });
  }
  const seen = {}, dup = []; out.forEach((x) => { if (x.no) { if (seen[x.no]) dup.push({ no: x.no, pages: [seen[x.no], x.page] }); else seen[x.no] = x.page; } });
  const wrongYear = out.filter((x) => x.date && +x.date.split("-")[2] !== x.year).map((x) => ({ no: x.no, page: x.page, date: x.date }));
  return { invoices: out, duplicates: dup, wrong_year: wrongYear };
}

/* ---------- обобщения ---------- */
function analyzeStatement(st, family) {
  const rows = st.rows.map((r) => Object.assign({}, r, classify(r, family)));
  const months = {};
  for (const r of rows) {
    const k = r.y + "-" + r.m, M = months[k] || (months[k] = { y: r.y, m: r.m, income: 0, firms: 0, tax: 0, pages: [] });
    M.pages.push(r.page);
    if (r.amt > 0 && (r.kind === "firm" || r.kind === "tax")) M.income += r.amt;
    if (r.amt < 0 && r.kind === "firm") M.firms += -r.amt;
    if (r.amt < 0 && r.kind === "tax") M.tax += -r.amt;
  }
  Object.values(months).forEach((M) => { M.from = Math.min(...M.pages); M.to = Math.max(...M.pages); M.page_count = M.to - M.from + 1; delete M.pages; });
  const top = rows.filter((r) => r.amt < 0 && r.kind !== "own").sort((a, b) => a.amt - b.amt).slice(0, 30);
  const excluded = {}; rows.filter((r) => r.amt < 0 && !["firm", "tax"].includes(r.kind)).forEach((r) => { excluded[r.kind] = (excluded[r.kind] || 0) + -r.amt; });
  return { rows, months, top, excluded };
}

/* ---------- изображения (SVG) – същият вид като таблиците в Claude ---------- */
const esc = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const eur = (x, sign) => (sign ? (x >= 0 ? "+" : "−") : x < 0 ? "−" : "") + Math.round(Math.abs(x)).toLocaleString("en-US").replace(/,/g, " ") + " €";
const eur2 = (x) => Math.abs(x).toFixed(2).replace(".", ",").replace(/\B(?=(\d{3})+(?!\d))/g, " ") + " €";
const C = { navy: "#12263f", alt: "#f3f6fa", sum: "#e3ecf7", green: "#15803d", red: "#b91c1c", greenBg: "#dcfce7", grey: "#55606e", ink: "#1b1f24", faint: "#9aa3ad", warn: "#fff4e0" };
function svgDoc(w, h, body) {
  return '<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + " " + h + '" font-family="DejaVu Sans, Arial, Helvetica, sans-serif"><rect width="100%" height="100%" fill="#fff"/>' + body + "</svg>";
}
function T(x, y, s, o) { o = o || {}; return '<text x="' + x + '" y="' + y + '" font-size="' + (o.size || 20) + '"' + (o.bold ? ' font-weight="700"' : "") + ' fill="' + (o.fill || C.ink) + '"' + (o.anchor ? ' text-anchor="' + o.anchor + '"' : "") + ">" + esc(s) + "</text>"; }
function R(x, y, w, h, fill) { return '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" fill="' + fill + '"/>'; }
/* обща таблица: заглавие, подзаглавия, колони, редове (клетка = текст или {t, sub, bold, fill}), бележки */
function table(o) {
  const cw = o.cols.map((c) => c.w), W = cw.reduce((a, b) => a + b, 0) + 60, rh = o.rowH || 48;
  let y = 30, s = T(30, y + 26, o.title, { size: 30, bold: true, fill: C.navy }); y += 52;
  (o.subtitle || []).forEach((t) => { s += T(30, y + 16, t, { size: 18, fill: C.grey }); y += 26; });
  y += 14; s += R(30, y, W - 60, 52, C.navy); let x = 30;
  o.cols.forEach((c) => { s += T(x + 12, y + 33, c.h, { size: 20, bold: true, fill: "#fff" }); x += c.w; }); y += 52;
  o.rows.forEach((r, k) => {
    const h = r._h || rh; s += R(30, y, W - 60, h, r._bg || (k % 2 ? C.alt : "#fff")); x = 30;
    r.cells.forEach((c, i) => {
      const cell = typeof c === "object" && c ? c : { t: c };
      if (cell.sub != null) { s += T(x + 12, y + 28, cell.t, { size: cell.size || 22, bold: cell.bold !== false, fill: cell.fill }); s += T(x + 12, y + 54, cell.sub, { size: 16, fill: C.grey }); }
      else s += T(x + 12, y + h / 2 + 7, cell.t, { size: cell.size || 19, bold: cell.bold, fill: cell.fill });
      x += o.cols[i].w;
    });
    y += h;
  });
  y += 18; (o.notes || []).forEach((t) => { s += T(30, y + 16, t, { size: 17, fill: C.grey }); y += 28; });
  return svgDoc(W, y + 20, s);
}
function svgTopTransfers(year, a, totalPages, fileName) {
  const MP = {}; Object.values(a.months).filter((M) => M.y === year).forEach((M) => { MP[M.m] = M; });
  const rows = a.top.filter((r) => r.y === year || true).map((r, i) => ({ cells: [String(i + 1), { t: eur2(r.amt), bold: true }, { t: MONTHS[r.m - 1], bold: true }, r.date, { t: r.page + " от " + totalPages, bold: true }, MP[r.m] ? { t: "стр. " + MP[r.m].from + "–" + MP[r.m].to + " (" + MP[r.m].page_count + " стр.)", size: 16 } : "", r.name.length > 30 ? r.name.slice(0, 29) + "…" : r.name] }));
  const sum = a.top.reduce((s, r) => s - r.amt, 0);
  rows.push({ _bg: C.sum, cells: [{ t: "Сбор на тези " + a.top.length + " превода: " + eur2(-sum).replace("−", ""), bold: true, fill: C.navy }, "", "", "", "", "", ""] });
  return table({ title: "Извлечение " + year + " – " + a.top.length + "-те най-големи превода", subtitle: ["Всеки ред е един отделен превод · без собствени сметки и пари в брой", "Файл: " + fileName + " · отчетът съдържа " + totalPages + " страници"], cols: [{ h: "#", w: 50 }, { h: "Сума", w: 165 }, { h: "Месец", w: 140 }, { h: "Дата", w: 135 }, { h: "Стр.", w: 150 }, { h: "Целият месец", w: 250 }, { h: "Получател", w: 380 }], rows, notes: ["„Целият месец“ = на кои страници в отчета е този месец и колко страници са."] });
}
function svgPagesPerMonth(byYear) {
  const years = Object.keys(byYear).map(Number).sort();
  const rows = MONTHS.map((mn, i) => ({ _h: 70, cells: [{ t: String(i + 1).padStart(2, "0") + " " + mn, bold: true }].concat(years.map((y) => { const M = byYear[y].months[y + "-" + (i + 1)]; return M ? { t: M.page_count + " стр.", sub: M.from === M.to ? "стр. " + M.from : "стр. " + M.from + "–" + M.to } : { t: "няма извлечение", fill: C.faint, size: 17 }; })) }));
  return table({ title: "Колко страници извлечение има всеки месец", subtitle: ["По преводите на фирмените извлечения"], cols: [{ h: "Месец", w: 190 }].concat(years.map((y) => ({ h: y + " (" + byYear[y].total_pages + " стр.)", w: 260 }))), rows, notes: ["Първата и последната страница на месеца често са общи със съседния месец."] });
}
/* печалба по месеци: source = "statements" | "invoices" */
function svgProfit(source, years, data, declTax) {
  const rows = [], tot = {};
  years.forEach((y) => { tot[y] = { inc: 0, firms: 0, tax: 0 }; });
  MONTHS.forEach((mn, i) => {
    rows.push({ _h: 72, cells: [{ t: String(i + 1).padStart(2, "0") + " " + mn, bold: true }].concat(years.map((y) => {
      const d = data[y] && data[y][i + 1];
      if (!d) return { t: "–", fill: C.faint };
      if (d.exp == null) { tot[y].inc += d.inc; return { t: eur(d.inc), sub: "няма извлечение", fill: C.ink }; }
      tot[y].inc += d.inc; tot[y].firms += d.firms; tot[y].tax += d.tax;
      const p = d.inc - d.firms - d.tax; return { t: eur(p, true), sub: eur(d.inc) + " / −" + eur(d.firms + d.tax), fill: p >= 0 ? C.green : C.red };
    })) });
  });
  const label = source === "invoices" ? "По фактури" : "По извлечения";
  rows.push({ _bg: "#fff", _h: 64, cells: [{ t: label, size: 28, bold: true, fill: C.navy }].concat(years.map(() => "")) });
  const line = (name, f, bg, fill, big) => rows.push({ _bg: bg, _h: big ? 56 : 50, cells: [{ t: name, bold: true, fill }].concat(years.map((y) => ({ t: f(y), bold: true, fill, size: big ? 23 : 20 }))) });
  line(source === "invoices" ? "Фактурирано" : "Приходи", (y) => eur(tot[y].inc), C.sum, C.navy);
  line("Разходи (фирми, магазини)", (y) => "− " + eur(tot[y].firms), C.alt, C.ink);
  line("Данъци (от сметката)", (y) => "− " + eur(tot[y].tax), C.alt, C.ink);
  line("Печалба преди данък", (y) => eur(tot[y].inc - tot[y].firms - tot[y].tax, true), C.sum, C.navy);
  line("Данък (по декларация)", (y) => declTax[y] != null ? "− " + eur(declTax[y]) : "няма", C.alt, C.red);
  line("ЧИСТА ПЕЧАЛБА", (y) => declTax[y] != null ? eur(tot[y].inc - tot[y].firms - tot[y].tax - declTax[y], true) : "няма декл.", C.greenBg, C.green, true);
  return { svg: table({ title: (source === "invoices" ? "Фактури" : "Извлечения") + ": печалба по месеци", subtitle: [source === "invoices" ? "Фактурирано (без ДДС) − плащания към фирми, магазини и данъци от извлечението" : "Приходи от фирми − плащания към фирми, магазини и данъци", "Без преводи към собственика, семейството и други лица, собствени сметки и пари в брой"], cols: [{ h: "Месец", w: 330 }].concat(years.map((y) => ({ h: String(y), w: 245 }))), rows, notes: ["Под печалбата на всеки месец: приход / разход.", "Данъкът по декларацията се изважда и когато е платен от друга сметка."] }), totals: tot };
}
function svgDeclarations(decl) {
  const years = Object.keys(decl).map(Number).sort(), m = (v, neg) => v == null ? "няма" : (neg && v ? "− " : "") + eur(Math.abs(v));
  const L = [["Оборот", "revenue"], ["Разходи", "costs", 1], ["Печалба (брутна)", "profit"], ["Облагаема печалба", "taxable"], ["Данък върху доходите", "income_tax", 1], ["Здравна вноска", "health", 1], ["Данъци общо", "tax_total", 1], ["ЧИСТА ПЕЧАЛБА", "net"]];
  const rows = L.map(([n, k, neg], i) => ({ _bg: k === "net" ? C.greenBg : k === "profit" ? C.sum : i % 2 ? C.alt : "#fff", cells: [{ t: n, bold: true, fill: k === "net" ? C.green : /tax|health/.test(k) ? C.red : C.ink }].concat(years.map((y) => ({ t: m(decl[y][k], neg), bold: true, size: k === "net" ? 23 : 20, fill: k === "net" ? C.green : /tax|health/.test(k) ? C.red : C.ink }))) }));
  return table({ title: "По данъчни декларации", subtitle: ["Данните са от самите декларации"], cols: [{ h: "", w: 330 }].concat(years.map((y) => ({ h: String(y), w: 240 }))), rows });
}

/* SVG → PNG (resvg, вграден шрифт DejaVu – кирилицата излиза еднакво навсякъде) */
let RESVG = null;
async function toPng(svg, width) {
  const fs = require("fs"), path = require("path"), dir = path.join(__dirname, "_vendor");
  if (!RESVG) { const m = require(path.join(dir, "resvg", "index.js")); await m.initWasm(fs.readFileSync(path.join(dir, "resvg", "index_bg.wasm"))); RESVG = { m, fonts: [fs.readFileSync(path.join(dir, "DejaVuSans.ttf")), fs.readFileSync(path.join(dir, "DejaVuSans-Bold.ttf"))] }; }
  const r = new RESVG.m.Resvg(svg, { font: { fontBuffers: RESVG.fonts, defaultFontFamily: "DejaVu Sans", loadSystemFonts: false }, fitTo: { mode: "width", value: width || 1100 } });
  return Buffer.from(r.render().asPng());
}

module.exports = { toPng, MONTHS, money, parseStatement, parseInvoices, classify, personLike, analyzeStatement, svgTopTransfers, svgPagesPerMonth, svgProfit, svgDeclarations, table };
