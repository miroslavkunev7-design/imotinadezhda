"use strict";
/* renderTranslation: синя лента #164C86 само на стр. 1, декларация на последната, валиден многостраничен PDF.
   Стартиране: node api/_bank-docs-render.test.js */
const assert = require("assert");
const PDFLib = require("./_vendor/pdf-lib.min.js");
const BANK = require("./_bank-docs.js");

const BLUE = "0.086 0.298 0.525 rg";
const ORANGE = "0.93 0.36 0.11 rg";
const BAND = "Превод от нидерландски на български език";

function pageStreams(doc, i) {
  const contents = doc.getPage(i).node.Contents();
  const out = [];
  const push = (obj) => {
    if (!obj) return;
    if (obj instanceof PDFLib.PDFArray) { for (let k = 0; k < obj.size(); k++) push(obj.lookup(k)); return; }
    out.push(Buffer.from(PDFLib.decodePDFRawStream(obj).decode()).toString("latin1"));
  };
  push(contents);
  return out.join("\n");
}

(async () => {
  const job = {
    name: "Afschrift 2025.pdf",
    total: 3,
    langs: ["нидерландски"],
    target: "bg",
    done: {
      1: "Извлечение 1.234,56 EUR\nДата | Описание | Сума\n20-03-2025 | Наем | +1.200,00",
      2: "Втора страница 99,10 EUR",
      3: "Трета страница 7.000,00 EUR"
    }
  };
  const out = await BANK.renderTranslation(job, { title: "Превод – Afschrift 2025" });
  assert.ok(Buffer.isBuffer(out.buf), "очаквах Buffer");
  assert.ok(out.buf.length > 100, "PDF е твърде малък");
  assert.strictEqual(out.buf.slice(0, 5).toString("latin1"), "%PDF-", "липсва PDF сигнатура");
  assert.ok(out.buf.slice(-6).toString("latin1").includes("%%EOF") || out.buf.toString("latin1").includes("%%EOF"), "липсва %%EOF");
  assert.strictEqual(out.band, BAND);
  assert.ok(out.pages >= 2, "очаквах многостраничен PDF, страници=" + out.pages);

  const doc = await PDFLib.PDFDocument.load(out.buf);
  assert.strictEqual(doc.getPageCount(), out.pages);
  assert.ok(doc.getPageCount() >= 2);

  const streams = [];
  for (let i = 0; i < doc.getPageCount(); i++) streams.push(pageStreams(doc, i));
  assert.ok(streams[0].includes(BLUE), "стр. 1 няма синя лента #164C86");
  assert.ok(streams[0].includes("1 1 1 rg"), "стр. 1 няма бял текст върху лентата");
  for (let i = 1; i < streams.length; i++) {
    assert.ok(!streams[i].includes(BLUE), "синята лента не трябва да е на стр. " + (i + 1));
  }
  streams.forEach((s, i) => assert.ok(!s.includes(ORANGE), "оранжевата лента остана на стр. " + (i + 1)));

  const extracted = await BANK.pdfPages(out.buf);
  assert.ok(extracted.pages[0].text.includes(BAND), "лентата липсва на стр. 1");
  extracted.pages.slice(1).forEach((p, i) => {
    assert.ok(!p.text.includes(BAND), "лентата не трябва да е на стр. " + (i + 2));
  });
  extracted.pages.forEach((p, i) => {
    assert.ok(p.text.includes("Страница " + (i + 1) + " от " + extracted.total), "долен колонтитул стр. " + (i + 1));
  });
  const last = extracted.pages[extracted.total - 1].text;
  assert.ok(/ДЕКЛАРАЦИЯ НА ПРЕВОДАЧА/.test(last), "декларацията липсва на последната страница");
  extracted.pages.slice(0, -1).forEach((p, i) => {
    assert.ok(!/ДЕКЛАРАЦИЯ НА ПРЕВОДАЧА/.test(p.text), "декларацията не трябва да е на стр. " + (i + 1));
  });

  console.log("PASS  renderTranslation: синя лента #164C86 само на стр. 1, декларация на последната, " + out.pages + " стр. PDF");
})().catch((e) => { console.error("FAIL  " + (e && e.stack || e)); process.exit(1); });
