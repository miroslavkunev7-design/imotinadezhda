// Generates src/styles/light.css – „Светла“ тема за Windows и уеб Тед (собственикът, 8 дек.: „нека работи светлата
// версия … придържаш се към нашите цветове“). Взема всяко правило на светлия Mac изглед (html.os-mac …) от CSS
// файловете, пази САМО цветовите свойства (без разположение – напр. мястото за бутоните на Mac) и сменя
// розово-червената гама на Mac с нашата: кремаво/бяло, бордо и злато. Синьото балонче остава.
// Пускане: node scripts/gen-light.mjs (след промяна в Mac правилата).
import fs from "node:fs";
import path from "node:path";
import postcss from "postcss";

const DIR = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../src/styles");
const FILES = ["style.css", "desktop.css", "layout.css", "agent.css", "premium.css", "mac.css", "web.css", "dot.css", "gx.css", "connectors.css"]; // plan.css: the plan cards stay our burgundy
const KEEP = /^(--|color$|color-scheme$|background|border(-(top|right|bottom|left))?(-color)?$|border-(top|right|bottom|left|block|inline)(-color)?$|box-shadow$|outline(-color)?$|fill$|stroke$|-webkit-text-fill-color$|text-shadow$|caret-color$|accent-color$|text-decoration-color$|-webkit-text-stroke|scrollbar-color$)/;

// Mac (бяло/червено) → нашата светла (кремаво, бордо, злато)
const HEX = {
  "#c3053d": "#8c1530", "#9b0339": "#7a1226", "#d8094d": "#9c1a38", "#7c0420": "#5a0f22", "#6c0223": "#4a0614",
  "#ba063d": "#8c1530", "#8c042e": "#6b0a1f", "#5e021f": "#4a0614", "#3d0414": "#2b0a12", "#7f5149": "#6b4a3e",
  "#e8c9cf": "#e3c88f", "#ecd3d8": "#e8d3a6", "#f2b8c6": "#e0b866", "#f6d6dd": "#ecd9ad", "#f4cdd6": "#e6cd96",
  "#fdf8f6": "#fdf6ea", "#faf3f1": "#f8eedb", "#fffafa": "#fffaf0", "#fef9f6": "#fef8ee", "#fcf4ef": "#fbf1de",
  "#fcf8f3": "#fbf4e6", "#fdf9f5": "#fdf7ec", "#f8efe9": "#f5e8cf", "#fff5f7": "#fff8ea", "#fdeef1": "#fbf0d9",
  "#f6eceb": "#f6ecd9", "#d01446": "#9c1a38", "#a0042f": "#6b0a1f",
  "#ffffff": "#fffdf8", "#fff": "#fffdf8",
};
const RGB = { "155,3,57": "122,18,38", "216,9,77": "201,149,47", "195,5,61": "140,21,48", "124,4,32": "90,15,34", "61,4,20": "43,10,18" };

function recolour(v) {
  let out = v.replace(/#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b/g, (h) => HEX[h.toLowerCase()] || h);
  out = out.replace(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/g, (m, r, g, b) => { const k = r + "," + g + "," + b; return RGB[k] ? m.replace(/\d+\s*,\s*\d+\s*,\s*\d+/, RGB[k]) : m; });
  return out;
}

const out = postcss.root();
out.append(postcss.comment({ text: " ГЕНЕРИРАН ФАЙЛ (scripts/gen-light.mjs) – не се редактира на ръка. „Светла“ тема: html.theme-light (само извън Mac). " }));
for (const f of FILES) {
  const file = path.join(DIR, f);
  if (!fs.existsSync(file)) continue;
  const root = postcss.parse(fs.readFileSync(file, "utf8"), { from: file });
  root.walkRules((rule) => {
    if (!/html\.os-mac/.test(rule.selector)) return;
    if (rule.parent && rule.parent.type === "atrule" && /keyframes/.test(rule.parent.name)) return;
    const sels = rule.selectors.filter((s) => /html\.os-mac/.test(s)).map((s) => s.replace(/html\.os-mac/g, "html.theme-light:not(.os-mac)"));
    if (!sels.length) return;
    const decls = [];
    rule.each((n) => { if (n.type === "decl" && KEEP.test(n.prop)) decls.push(postcss.decl({ prop: n.prop, value: recolour(n.value), important: n.important })); });
    if (!decls.length) return;
    const r = postcss.rule({ selectors: sels });
    decls.forEach((d) => r.append(d));
    // keep the @media wrapper (e.g. the phone layout) when the rule sits inside one
    let target = out;
    if (rule.parent && rule.parent.type === "atrule" && rule.parent.name === "media") {
      target = postcss.atRule({ name: "media", params: rule.parent.params });
      out.append(target);
    }
    target.append(r);
  });
}
const css = out.toString().replace(/\n{3,}/g, "\n\n") + "\n";
fs.writeFileSync(path.join(DIR, "light.css"), css);
const left = new Set((css.match(/#[0-9a-fA-F]{6}\b/g) || []).map((x) => x.toLowerCase()));
console.log("light.css", css.length, "bytes;", (css.match(/\{/g) || []).length, "rules; colours:", [...left].join(" "));
