/* Builds mobile/crm/crm-lux.css from the readable sources in this folder.
   In the sources every size is written in reference pixels of the approved 1536×1024 design
   with the unit "u" (12u). The build turns it into calc(var(--u)*12), so one variable (--u,
   set by crm-lux.js from the screen size) scales the whole card on desktop, tablet and phone.
   Run:  node tools/lux/build-lux.js */
var fs = require("fs"), path = require("path");
var dir = __dirname, out = path.join(dir, "..", "..", "mobile", "crm", "crm-lux.css");
var parts = ["base.src.css", "rail.src.css", "property.src.css", "cards.src.css"].filter(function (f) { return fs.existsSync(path.join(dir, f)); });
var css = parts.map(function (f) { return "/* ---- " + f + " ---- */\n" + fs.readFileSync(path.join(dir, f), "utf8"); }).join("\n");
css = css.replace(/url\([^)]*\)/g, function (m) { return m.replace(/u/g, "\u0001"); });          /* keep file names intact */
css = css.replace(/(^|[\s:,(\/+*-])(-?(?:\d+\.?\d*|\.\d+))u(?![\w%-])/g, function (m, pre, n) { return pre + "calc(var(--u)*" + n + ")"; });
css = css.replace(/\u0001/g, "u");
css = css.replace(/\/\*[\s\S]*?\*\//g, function (c) { return /^\/\* ----/.test(c) ? c : ""; }).replace(/\n\s*\n+/g, "\n").replace(/^\s+/gm, "");
fs.writeFileSync(out, "/* Имоти Надежда CRM · Lux карти и страничен панел (по одобрената референция 1536×1024).\n   Генериран файл – редактирай tools/lux/*.src.css и пусни node tools/lux/build-lux.js */\n" + css);
console.log("crm-lux.css", (css.length / 1024).toFixed(1) + " KB", "from", parts.join(", "));
