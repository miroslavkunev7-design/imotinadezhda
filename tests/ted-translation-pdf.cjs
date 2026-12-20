"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");
const source = fs.readFileSync(path.join(__dirname, "../mobile/ash.js"), "utf8");
const translationParser = source.slice(source.indexOf("  function pdfTranslationTarget("), source.indexOf("  function kindOf("));
const translationCards = source.slice(source.indexOf("  function tedPdfUrl("), source.indexOf("  function tedImageBox("));
function fixture() {
  const node = (tag) => ({ tag, style: {}, children: [], appendChild(el) { this.children.push(el); }, append(...els) { this.children.push(...els); } });
  return vm.runInNewContext(translationParser + translationCards + "\n({ pdfTranslationTarget, showTranslatedPdfs })", {
    URL, location: { origin: "https://crm.test" }, SB_URL: "https://storage.test",
    document: { createElement: node, createTextNode: (text) => text }, node
  });
}
test("a plain request to translate chooses a PDF and preserves the requested language", () => {
  const { pdfTranslationTarget: target } = fixture();
  for (const text of ["Преведи", "Преведи го.", "Преведи ми прикачения документ", "Моля, преведи ми го като PDF", "Превод"]) assert.equal(target(text), "bg", text);
  assert.equal(target("Преведи документите на английски"), "en");
  assert.equal(target("Преведи снимката на нидерландски"), "nl");
  for (const text of ["Преведи ми го като PNG", "Преведи го само като текст", "Преведи го и изпрати имейл", "Не превеждай", "Може ли да преведеш?", "Преведи го на непознат", "/translate-for-bank"]) assert.equal(target(text), "", text);
});
test("each completed PDF gets its own open and download controls", () => {
  const { showTranslatedPdfs: show } = fixture();
  const links = [];
  const parent = { appendChild: (node) => links.push(node) };
  const doc = { name: "Превод.pdf", mime: "application/pdf", download_url: "https://imotinadezhda.bg/f/12345678.pdf?k=abc.1234567890abcdef" };
  const partTwo = { ...doc, name: "Превод 2.pdf", download_url: "https://storage.test/storage/v1/object/sign/nd-files/example.pdf?token=test" };
  assert.equal(show(parent, { files: [doc, partTwo] }), 2);
  assert.equal(links[0].children[1].href, doc.download_url);
  assert.equal(links[0].children[1].textContent, "Отвори PDF");
  assert.equal(links[0].children[3].href, doc.download_url + "&dl=1");
  assert.equal(links[0].children[3].textContent, "Изтегли PDF");
  assert.equal(new URL(links[1].children[3].href).searchParams.get("download"), partTwo.name);
  assert.equal(show(parent, { ...doc, mime: "image/png" }), 0);
  assert.equal(show(parent, { ...doc, download_url: "https://untrusted.test/f/12345678.pdf?k=abc.1234567890abcdef" }), 0);
  assert.equal(show(parent, { ...doc, download_url: "https://imotinadezhda.bg/f/12345678.pdf" }), 0);
  assert.equal(show(parent, {}), 0);
});
