"use strict";
// Verify local pages and assets without contacting any external sites.
const path = require("node:path");
const fs = require("node:fs");
const assert = require("node:assert/strict");
const root = path.resolve(__dirname, "..");
const directory = path.join(root, "mobile/crm");
const refs = new Set(), missing = new Set();

function check(source, value) {
  if (!value || /^(?:#|data:|blob:|[a-z]+:|\/\/)/i.test(value)) return;
  const file = value.split(/[?#]/)[0];
  if (!/\.(?:html|css|m?js|jpe?g|png|gif|webp|svg|ico|woff2?|mp4|webmanifest)$/i.test(file)) return;
  if (!/^[\w./%-]+$/.test(file)) return;
  const full = path.resolve(file.startsWith("/") ? root : path.dirname(source), decodeURIComponent(file.replace(/^\//,"")));
  if (!full.startsWith(root + path.sep)) return;
  refs.add(full);
  if (!fs.statSync(full, {throwIfNoEntry:false})?.isFile()) {
    missing.add(path.relative(root, source) + " → " + file);
  }
}

for (const name of fs.readdirSync(directory)) {
  if (!/\.(html|css)$/.test(name)) continue;
  const source = path.join(directory, name);
  const text = fs.readFileSync(source, "utf8").replace(/<!--[\s\S]*?-->/g, "");
  if (name.endsWith(".html")) {
    const markup = text.replace(/(<script\b[^>]*>)[\s\S]*?<\/script>/gi,"$1</script>");
    for (const match of markup.matchAll(/\b(?:src|href|poster|data-href|data-go)\s*=\s*(["'])(.*?)\1/gi)) check(source,match[2]);
  }
  for (const match of text.matchAll(/\burl\(\s*["']?([^)"'\s]+)["']?\s*\)/gi)) check(source,match[1]);
}
assert.deepEqual([...missing], []);
console.log("PASS", refs.size, "distinct CRM asset and navigation targets");
