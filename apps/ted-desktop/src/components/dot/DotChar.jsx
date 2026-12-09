import React, { useId, useState } from "react";

// 0.1.13.5 – героят на Дот като героите на ChatGPT dots: вид (Герой · Пръстен · Любимец), форма, цвят, очи, очила и
// аксесоари – плоски, ярки, „смешни“ форми с мигащи очи, както в оригинала. И повече: уста, шапки, фон, движение,
// обемен стил и любимци. Чист SVG, без снимки – еднакво в сайта, на телефона и в програмата.
// 0.1.13.6 – стил „Реалистичен“ (по подразбиране за нов Дот): рендериран вид с истинска светлина, лъскави очи с клепачи,
// аксесоари от метал/стъкло/плат, които хвърлят сянка върху героя, и физично правдоподобно движение.
export const DOT_OPTS = {
  kind: [["char", "Герой"], ["ring", "Пръстен"], ["pet", "Любимец"]],
  shape: [["round", "Кръгче"], ["bean", "Бобче"], ["pebble", "Камъче"], ["squircle", "Възглавничка"], ["gumdrop", "Бонбон"], ["ghost", "Духче"], ["flower", "Цвете"], ["pill", "Капсула"], ["tri", "Пирамидка"], ["drop", "Капка"], ["cube", "Кубче"], ["egg", "Яйце"], ["cloud", "Облаче"], ["star", "Звезда"], ["heart", "Сърце"], ["hex", "Шестоъгълник"], ["house", "Къщичка"], ["blob", "Желе"]],
  pet: [["cat", "Коте"], ["dog", "Кученце"], ["bunny", "Зайче"], ["fox", "Лисиче"], ["owl", "Совичка"], ["penguin", "Пингвинче"], ["bear", "Мече"], ["frog", "Жабче"], ["flame", "Пламъче"], ["fish", "Рибка"]],
  color: [["#7a1f2b", "Бордо"], ["#c9a227", "Злато"], ["#1f3a8a", "Нощно синьо"], ["#34d399", "Мента"], ["#fb7185", "Корал"], ["#a78bfa", "Лавандула"], ["#38bdf8", "Небе"], ["#fbbf24", "Слънце"], ["#374151", "Графит"], ["#e5e7eb", "Перла"], ["#059669", "Изумруд"], ["#fb923c", "Портокал"], ["#f472b6", "Роза"], ["#7c4a2d", "Шоколад"], ["#111827", "Нощ"], ["#0ea5e9", "Океан"], ["#84cc16", "Лайм"], ["#ef4444", "Червено"], ["#6366f1", "Индиго"], ["#fde68a", "Ванилия"]],
  eyes: [["dots", "Точки"], ["oval", "Овални"], ["happy", "Весели"], ["sleepy", "Сънени"], ["sparkle", "Искрящи"], ["wink", "Намигване"], ["hearts", "Сърчица"], ["stars", "Звездички"], ["focus", "Съсредоточени"], ["anime", "Големи"], ["googly", "Шашави"], ["side", "Поглед встрани"]],
  mouth: [["smile", "Усмивка"], ["grin", "Широка усмивка"], ["oh", "„О!“"], ["calm", "Спокойна"], ["tongue", "Езиче"], ["cat", "Котешка"], ["none", "Без уста"]],
  glasses: [["none", "Без"], ["round", "Кръгли"], ["square", "Квадратни"], ["sun", "Слънчеви"], ["aviator", "Авиатор"], ["cat", "Котешки"], ["monocle", "Монокъл"], ["party", "Парти"], ["visor", "Визьор"], ["nerd", "Дебели рамки"], ["heart", "Сърца"]],
  acc: [["none", "Без"], ["bowtie", "Папийонка"], ["tie", "Вратовръзка"], ["scarf", "Шал"], ["key", "Ключ на имот"], ["badge", "Бадж „Надежда“"], ["headphones", "Слушалки"], ["flower", "Цвете"], ["pen", "Химикалка"], ["cheeks", "Руменина"], ["necklace", "Огърлица"], ["freckles", "Лунички"]],
  hat: [["none", "Без"], ["crown", "Корона"], ["top", "Цилиндър"], ["cap", "Шапка с козирка"], ["hard", "Каска"], ["beanie", "Зимна шапка"], ["party", "Парти шапка"], ["grad", "Абсолвентска"], ["beret", "Барета"], ["halo", "Ореол"], ["sprout", "Кълнче"], ["bow", "Панделка"], ["antenna", "Антенка"]],
  finish: [["flat", "Плосък"], ["soft", "Обемен"], ["real", "Реалистичен"]],
  bg: [["none", "Без"], ["glow", "Сияние"], ["ring", "Златен пръстен"], ["sparkles", "Искри"], ["disc", "Кръг"]],
  motion: [["breathe", "Диша"], ["bounce", "Подскача"], ["float", "Носи се"], ["wobble", "Клати се"], ["none", "Неподвижен"]],
};
export const DOT_DEFAULT = { kind: "char", shape: "bean", pet: "cat", color: "#7a1f2b", eyes: "dots", mouth: "smile", glasses: "round", acc: "none", hat: "none", finish: "real", bg: "none", motion: "breathe" };
const ok = (k, v) => DOT_OPTS[k].some((o) => o[0] === v);
export function cleanLook(l) {
  const o = { ...DOT_DEFAULT };
  if (l && typeof l === "object") {
    for (const k of Object.keys(DOT_OPTS)) if (ok(k, l[k])) o[k] = l[k];
    // Герой, запазен преди 0.1.13.5 (без „finish“), остава обемен, както е изглеждал.
    if (l.shape && !l.finish) o.finish = "soft";
  }
  return o;
}
// „Изненадай ме“ – случайна комбинация (детерминирана по число, за тестове)
export function randomLook(seed) {
  let x = typeof seed === "number" ? seed : Math.floor(Math.random() * 1e9);
  const rnd = (n) => { x = (x * 1103515245 + 12345) & 0x7fffffff; return x % n; };
  const o = {};
  for (const k of Object.keys(DOT_OPTS)) o[k] = DOT_OPTS[k][rnd(DOT_OPTS[k].length)][0];
  if (rnd(3)) o.glasses = "none";
  if (rnd(2)) o.hat = "none";
  o.kind = rnd(5) === 0 ? "pet" : rnd(7) === 0 ? "ring" : "char";
  return o;
}

function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  const c = (v) => Math.max(0, Math.min(255, Math.round(v + (amt > 0 ? (255 - v) * amt : v * amt))));
  return "#" + [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => c(v).toString(16).padStart(2, "0")).join("");
}
const light = (hex) => { const n = parseInt(hex.slice(1), 16); return ((n >> 16) & 255) * 0.299 + ((n >> 8) & 255) * 0.587 + (n & 255) * 0.114 > 170; };

/* тяло: път + къде са очите (y) и колко е широко лицето; bb = [x0, y0, x1, y1] – рамка за светлината в „Реалистичен“ */
const BODY = {
  bean: { d: "M44 28c18-8 46-2 50 22c3 18-6 22-4 34c3 16-16 24-38 20c-24-4-34-20-30-42c3-18 8-28 22-34Z", ey: 58, top: 26, bb: [20, 24, 96, 106] },
  pebble: { d: "M30 46c6-18 34-24 54-16c16 6 22 24 18 42c-4 20-24 32-46 30c-24-2-34-18-30-34c1-8 2-15 4-22Z", ey: 62, top: 30, bb: [24, 27, 104, 102] },
  squircle: { d: "M60 22c34 0 40 6 40 40s-6 42-40 42s-40-8-40-42s6-40 40-40Z", ey: 60, top: 22, bb: [20, 22, 100, 104] },
  gumdrop: { d: "M60 20c24 0 34 26 38 56c2 16-6 26-38 26s-40-10-38-26c4-30 14-56 38-56Z", ey: 66, top: 20, bb: [21, 20, 99, 102] },
  ghost: { d: "M24 62c0-24 16-40 36-40s36 16 36 40v40l-9-7l-9 7l-9-7l-9 7l-9-7l-9 7l-9-7l-9 7Z", ey: 58, top: 22, bb: [24, 22, 96, 102] },
  flower: { d: "M60 22a14 14 0 0 1 24 8a14 14 0 0 1 12 22a14 14 0 0 1 0 22a14 14 0 0 1-12 22a14 14 0 0 1-24 8a14 14 0 0 1-24-8a14 14 0 0 1-12-22a14 14 0 0 1 0-22a14 14 0 0 1 12-22a14 14 0 0 1 24-8Z", ey: 60, top: 24, bb: [14, 15, 106, 107] },
  pill: { d: "M60 18c18 0 28 12 28 28v36c0 16-10 26-28 26s-28-10-28-26V46c0-16 10-28 28-28Z", ey: 56, top: 18, bb: [32, 18, 88, 108] },
  tri: { d: "M60 20c6 0 10 4 14 12l26 52c6 12 0 20-12 20H32c-12 0-18-8-12-20l26-52c4-8 8-12 14-12Z", ey: 74, top: 24, bb: [17, 20, 103, 104] },
  round: { d: "M60 24a40 40 0 1 1 0 80a40 40 0 1 1 0-80Z", ey: 60, top: 24, bb: [20, 24, 100, 104] },
  drop: { d: "M60 16C74 34 100 52 100 74a40 40 0 0 1-80 0C20 52 46 34 60 16Z", ey: 70, top: 22, bb: [20, 16, 100, 114] },
  cube: { d: "M44 26h32a22 22 0 0 1 22 22v32a22 22 0 0 1-22 22H44a22 22 0 0 1-22-22V48a22 22 0 0 1 22-22Z", ey: 60, top: 26, bb: [22, 26, 98, 102] },
  egg: { d: "M60 22c22 0 36 26 36 46c0 22-16 38-36 38S24 90 24 68c0-20 14-46 36-46Z", ey: 64, top: 22, bb: [24, 22, 96, 106] },
  cloud: { d: "M36 100a20 20 0 0 1-6-39a26 26 0 0 1 46-17a22 22 0 0 1 28 27a16 16 0 0 1-8 29Z", ey: 70, top: 32, bb: [12, 28, 108, 100] },
  star: { d: "M60 18l11 25l27 3l-20 18l6 27l-24-14l-24 14l6-27l-20-18l27-3Z", ey: 64, top: 22, round: 9, bb: [10, 14, 110, 95], nb: 90 },
  heart: { d: "M60 102C24 80 16 56 28 40c10-13 26-10 32 2c6-12 22-15 32-2c12 16 4 40-32 62Z", ey: 60, top: 32, bb: [18, 31, 102, 102], nb: 87 },
  hex: { d: "M60 20l36 21v42l-36 21l-36-21V41Z", ey: 62, top: 22, round: 8, bb: [20, 16, 100, 108] },
  house: { d: "M60 22l40 34v42a6 6 0 0 1-6 6H26a6 6 0 0 1-6-6V56Z", ey: 72, top: 24, round: 6, bb: [17, 19, 103, 104] },
  blob: { d: "M62 22c20 0 38 14 38 36c0 26-10 46-40 46c-26 0-40-16-40-40c0-26 18-42 42-42Z", ey: 62, top: 24, bb: [20, 22, 100, 104] },
};

/* любимци: глава (d) + уши/детайли зад (back) и пред (front) лицето. p = палитра: c тяло, k вътрешност на ухото (ko – плътност),
   ink, dk тъмно, w бяло (муцуна/корем), beak клюн, nose нос, yel пламък. В „Реалистичен“ това са градиенти. */
const PET = {
  cat: { d: "M60 36c26 0 40 16 40 36s-16 32-40 32s-40-12-40-32s14-36 40-36Z", back: (p) => <g fill={p.c}><path d="M24 56l4-34l24 18Z" /><path d="M96 56l-4-34l-24 18Z" /><path d="M30 46l2-16l12 9Z M90 46l-2-16l-12 9Z" fill={p.k} opacity={p.ko} /></g>, front: (p) => <g stroke={p.whisk || p.ink} strokeWidth={p.real ? 1.1 : 1.6} strokeLinecap="round" opacity=".7"><path d="M22 80l16 2M22 88l16-2M98 80l-16 2M98 88l-16-2" /></g>, ey: 68, top: 30, bb: [20, 36, 100, 104] },
  dog: { d: "M60 32c24 0 38 16 38 38s-14 34-38 34s-38-12-38-34s14-38 38-38Z", back: () => null, front: (p) => <g fill={p.dk}><path d="M26 44c-12 4-14 30-4 38c6-2 8-20 10-30Z" /><path d="M94 44c12 4 14 30 4 38c-6-2-8-20-10-30Z" /><ellipse cx="60" cy="86" rx="7" ry="5" fill={p.nose} />{p.real ? <ellipse cx="57.6" cy="84.2" rx="2.4" ry="1.3" fill="#fff" opacity=".55" /> : null}</g>, ey: 64, top: 30, mouthDy: 6, realMouthDy: 11, bb: [22, 32, 98, 104] },
  bunny: { d: "M60 44c24 0 36 14 36 32s-14 28-36 28s-36-10-36-28s12-32 36-32Z", back: (p) => <g><ellipse cx="44" cy="26" rx="9" ry="24" fill={p.c} /><ellipse cx="76" cy="26" rx="9" ry="24" fill={p.c} /><ellipse cx="44" cy="28" rx="4" ry="16" fill={p.k} opacity={p.ko} /><ellipse cx="76" cy="28" rx="4" ry="16" fill={p.k} opacity={p.ko} /></g>, front: () => null, ey: 72, top: 4, bb: [24, 44, 96, 104] },
  fox: { d: "M60 40c26 0 40 12 40 28c0 14-20 36-40 36S20 82 20 68c0-16 14-28 40-28Z", back: (p) => <g fill={p.c}><path d="M22 60l6-38l26 22Z" /><path d="M98 60l-6-38l-26 22Z" />{p.real ? <path d="M28 50l3-20l14 12Z M92 50l-3-20l-14 12Z" fill={p.dk} opacity=".55" /> : null}</g>, front: (p) => <path d="M36 80c8 4 16 6 24 6s16-2 24-6c-4 14-14 24-24 24S40 94 36 80Z" fill={p.w} opacity=".9" />, ey: 66, top: 24, bb: [20, 40, 100, 104] },
  owl: { d: "M60 28c24 0 38 18 38 40c0 24-16 36-38 36S22 92 22 68c0-22 14-40 38-40Z", back: (p) => <g fill={p.c}><path d="M26 44l-4-20l18 10Z M94 44l4-20l-18 10Z" /></g>, front: (p) => <g><circle cx="46" cy="64" r="13" fill={p.w} opacity=".85" /><circle cx="74" cy="64" r="13" fill={p.w} opacity=".85" /><path d="M56 76l4 7l4-7Z" fill={p.beak} /></g>, ey: 64, top: 26, eyeInk: "#111", noMouth: true, lidW: true, bb: [22, 28, 98, 104] },
  penguin: { d: "M60 26c22 0 36 22 36 44s-14 34-36 34s-36-12-36-34s14-44 36-44Z", back: () => null, front: (p) => <g><path d="M60 40c16 0 26 16 26 32s-10 26-26 26s-26-10-26-26s10-32 26-32Z" fill={p.w} /><path d="M54 78l6 5l6-5Z" fill={p.beak} /></g>, ey: 66, top: 24, eyeInk: "#111", noMouth: true, lidW: true, bb: [24, 26, 96, 104] },
  bear: { d: "M60 34c24 0 38 16 38 36s-14 34-38 34s-38-14-38-34s14-36 38-36Z", back: (p) => <g><circle cx="30" cy="38" r="12" fill={p.c} /><circle cx="90" cy="38" r="12" fill={p.c} /><circle cx="30" cy="38" r="6" fill={p.k} opacity={p.ko} /><circle cx="90" cy="38" r="6" fill={p.k} opacity={p.ko} /></g>, front: (p) => <g><ellipse cx="60" cy="84" rx="14" ry="10" fill={p.w} opacity={p.real ? 0.75 : 0.55} /><ellipse cx="60" cy="80" rx="5" ry="3.6" fill={p.nose} />{p.real ? <ellipse cx="58.4" cy="78.9" rx="1.8" ry="1" fill="#fff" opacity=".55" /> : null}</g>, ey: 64, top: 26, mouthDy: 8, bb: [22, 34, 98, 104] },
  frog: { d: "M60 44c28 0 40 14 40 30s-14 30-40 30s-40-14-40-30s12-30 40-30Z", back: (p) => <g fill={p.c}><circle cx="40" cy="44" r="14" /><circle cx="80" cy="44" r="14" /></g>, front: () => null, ey: 44, top: 30, mouthDy: 22, bb: [20, 44, 100, 104] },
  flame: { d: "M60 104c-24 0-38-14-38-34c0-22 18-30 20-50c10 8 14 18 14 26c6-6 8-14 8-24c18 12 34 30 34 50c0 18-14 32-38 32Z", back: () => null, front: (p) => <path d="M60 104c-12 0-20-8-20-18c0-12 10-16 12-26c10 8 28 14 28 28c0 10-8 16-20 16Z" fill={p.yel} opacity=".55" />, ey: 70, top: 22, bb: [22, 20, 98, 104] },
  fish: { d: "M52 34c26 0 42 14 42 34s-16 34-42 34c-14 0-26-6-32-14l-10 10V46l10 10c6-14 18-22 32-22Z", back: () => null, front: (p) => <g><path d="M60 34c4-10 14-14 22-12c-2 6-6 10-12 14Z" fill={p.dk} /><path d="M66 60c6 6 6 14 0 20" stroke={p.dk} strokeWidth="2.4" fill="none" /></g>, ey: 64, top: 26, eyeX: [52, 76], noMouth: false, bb: [10, 34, 94, 102] },
};

function Eyes({ t, y, ink, col, xs }) {
  const [L, R] = xs || [46, 74];
  const both = (f) => <>{f(L)}{f(R)}</>;
  switch (t) {
    case "dots": return both((x) => <circle key={x} cx={x} cy={y} r="5" fill={ink} />);
    case "oval": return both((x) => <g key={x}><ellipse cx={x} cy={y} rx="4.6" ry="7" fill={ink} /><circle cx={x + 1.6} cy={y - 2.6} r="1.6" fill="#fff" /></g>);
    case "happy": return both((x) => <path key={x} d={`M${x - 6} ${y + 2}q6-8 12 0`} stroke={ink} strokeWidth="3.4" fill="none" strokeLinecap="round" />);
    case "sleepy": return both((x) => <g key={x}><path d={`M${x - 6} ${y}q6 5 12 0`} stroke={ink} strokeWidth="3.2" fill="none" strokeLinecap="round" /></g>);
    case "sparkle": return both((x) => <g key={x}><circle cx={x} cy={y} r="7.5" fill="#fff" /><circle cx={x + 1} cy={y + 1} r="4.6" fill="#111" /><circle cx={x + 2.6} cy={y - 1.6} r="1.7" fill="#fff" /><circle cx={x - 1} cy={y + 2.6} r=".9" fill="#fff" /></g>);
    case "wink": return <><circle cx={L} cy={y} r="5" fill={ink} /><path d={`M${R - 6} ${y + 1}q6-7 12 0`} stroke={ink} strokeWidth="3.4" fill="none" strokeLinecap="round" /></>;
    case "hearts": return both((x) => <path key={x} d={`M${x} ${y + 6}c-7-5-8-9-6-11c2-2 5-1 6 1c1-2 4-3 6-1c2 2 1 6-6 11Z`} fill="#e11d48" stroke="#fff" strokeWidth="1" />);
    case "stars": return both((x) => <path key={x} d={`M${x} ${y - 7}l2 5l5 2l-5 2l-2 5l-2-5l-5-2l5-2Z`} fill={col === "#fbbf24" ? "#7a1f2b" : "#fde047"} stroke={ink} strokeWidth=".8" />);
    case "focus": return both((x) => <rect key={x} x={x - 5} y={y - 2.5} width="10" height="5" rx="2.5" fill={ink} />);
    case "googly": return both((x) => <g key={x}><circle cx={x} cy={y} r="8.5" fill="#fff" stroke="#111" strokeWidth="1.2" /><circle cx={x + (x === L ? 2.5 : -1.5)} cy={y + 2.5} r="4" fill="#111" /></g>);
    case "side": return both((x) => <g key={x}><ellipse cx={x} cy={y} rx="6.5" ry="7.5" fill="#fff" /><circle cx={x + 3} cy={y} r="3.6" fill="#111" /></g>);
    case "anime": return both((x) => <g key={x}><ellipse cx={x} cy={y} rx="8" ry="9.5" fill="#111" /><circle cx={x + 2.6} cy={y - 3} r="3" fill="#fff" /><circle cx={x - 2.6} cy={y + 3.4} r="1.5" fill="#fff" /></g>);
    default: return null;
  }
}
function Mouth({ t, y, ink }) {
  const m = y + 15;
  switch (t) {
    case "smile": return <path d={`M53 ${m}q7 6 14 0`} stroke={ink} strokeWidth="3" fill="none" strokeLinecap="round" />;
    case "grin": return <path d={`M50 ${m - 2}h20q-2 10-10 10t-10-10Z`} fill={ink} />;
    case "oh": return <ellipse cx="60" cy={m + 1} rx="3.6" ry="4.4" fill={ink} />;
    case "calm": return <path d={`M55 ${m + 1}h10`} stroke={ink} strokeWidth="3" strokeLinecap="round" />;
    case "cat": return <path d={`M52 ${m - 2}q4 5 8 0q4 5 8 0`} stroke={ink} strokeWidth="2.8" fill="none" strokeLinecap="round" />;
    case "tongue": return <g><path d={`M52 ${m - 1}q8 7 16 0`} stroke={ink} strokeWidth="3" fill="none" strokeLinecap="round" /><path d={`M57 ${m + 2}h6v3a3 3 0 0 1-6 0Z`} fill="#fb7185" /></g>;
    default: return null;
  }
}
function Glasses({ t, y, xs }) {
  const fr = "#1f2937";
  const [L, R] = xs || [46, 74];
  switch (t) {
    case "round": return <g fill="rgba(255,255,255,.18)" stroke={fr} strokeWidth="2.6"><circle cx={L} cy={y} r="10" /><circle cx={R} cy={y} r="10" /><path d={`M56 ${y}h8`} fill="none" /></g>;
    case "square": return <g fill="rgba(255,255,255,.18)" stroke={fr} strokeWidth="2.6"><rect x={L - 10} y={y - 8} width="20" height="16" rx="3" /><rect x={R - 10} y={y - 8} width="20" height="16" rx="3" /><path d={`M56 ${y}h8`} fill="none" /></g>;
    case "sun": return <g stroke={fr} strokeWidth="2.4"><path d={`M${L - 11} ${y - 7}h22v6a10 10 0 0 1-22 0Z`} fill="#111" /><path d={`M${R - 11} ${y - 7}h22v6a10 10 0 0 1-22 0Z`} fill="#111" /><path d={`M56 ${y - 5}h8`} fill="none" /><path d={`M${L - 8} ${y - 4}l5 0`} stroke="#fff" strokeOpacity=".5" /></g>;
    case "aviator": return <g stroke="#a16207" strokeWidth="2" fill="rgba(56,189,248,.35)"><path d={`M${L - 11} ${y - 7}h22c0 10-4 15-11 15s-11-5-11-15Z`} /><path d={`M${R - 11} ${y - 7}h22c0 10-4 15-11 15s-11-5-11-15Z`} /><path d={`M56 ${y - 6}h8`} fill="none" /></g>;
    case "cat": return <g fill="rgba(255,255,255,.15)" stroke="#be185d" strokeWidth="2.6"><path d={`M${L - 12} ${y - 9}l20 3c2 8-3 14-10 14s-11-6-10-17Z`} /><path d={`M${R + 12} ${y - 9}l-20 3c-2 8 3 14 10 14s11-6 10-17Z`} /><path d={`M57 ${y - 4}h6`} fill="none" /></g>;
    case "monocle": return <g stroke="#c9a227" strokeWidth="2.6" fill="rgba(255,255,255,.2)"><circle cx={R} cy={y} r="10.5" /><path d={`M${R + 7} ${y + 8}q6 14-2 30`} fill="none" strokeWidth="1.4" /></g>;
    case "party": return <g stroke="#7c3aed" strokeWidth="2" fill="#f0abfc" fillOpacity=".55"><path d={`M${L} ${y - 11}l3 7l8 1l-6 5l2 8l-7-4l-7 4l2-8l-6-5l8-1Z`} /><path d={`M${R} ${y - 11}l3 7l8 1l-6 5l2 8l-7-4l-7 4l2-8l-6-5l8-1Z`} /></g>;
    case "nerd": return <g fill="rgba(255,255,255,.2)" stroke="#111" strokeWidth="4.2"><rect x={L - 11} y={y - 9} width="22" height="17" rx="5" /><rect x={R - 11} y={y - 9} width="22" height="17" rx="5" /><path d={`M57 ${y - 2}h6`} fill="none" /></g>;
    case "heart": return <g stroke="#be123c" strokeWidth="2" fill="#fb7185" fillOpacity=".55">{[L, R].map((x) => <path key={x} d={`M${x} ${y + 9}c-12-8-13-14-10-18c3-3 8-2 10 2c2-4 7-5 10-2c3 4 2 10-10 18Z`} />)}</g>;
    case "visor": return <g><rect x="28" y={y - 9} width="64" height="18" rx="9" fill="#0f172a" /><rect x="32" y={y - 6} width="56" height="12" rx="6" fill="url(#vz)" /><defs><linearGradient id="vz" x1="0" x2="1"><stop offset="0" stopColor="#22d3ee" /><stop offset="1" stopColor="#a78bfa" /></linearGradient></defs></g>;
    default: return null;
  }
}
function Acc({ t, y, col }) {
  const b = 92;
  switch (t) {
    case "bowtie": return <g><path d={`M60 ${b}l-13-7v14Z M60 ${b}l13-7v14Z`} fill="#c9a227" stroke="#7c5c0a" strokeWidth="1.2" /><circle cx="60" cy={b} r="3.4" fill="#a16207" /></g>;
    case "tie": return <path d={`M56 ${b - 6}h8l-2 5l5 17l-7 7l-7-7l5-17Z`} fill="#1f3a8a" stroke="#0b1b4a" strokeWidth="1" />;
    case "scarf": return <g fill="#dc2626"><path d={`M30 ${b - 6}q30 12 60 0v7q-30 12-60 0Z`} /><path d={`M72 ${b}l6 18h-8l-4-16Z`} fill="#b91c1c" /></g>;
    case "key": return <g><path d={`M44 ${b - 10}q16 12 32 0`} stroke="#a16207" strokeWidth="1.6" fill="none" /><g transform={`translate(60 ${b + 2})`} fill="#c9a227" stroke="#7c5c0a" strokeWidth="1"><circle cx="0" cy="0" r="5" /><circle cx="0" cy="0" r="2" fill="#fff8" /><path d="M-1.5 4.5h3v10h3v2.4h-3v2.6h-3Z" /></g></g>;
    case "badge": return <g><rect x="64" y={b - 8} width="26" height="13" rx="3" fill="#fff" stroke="#c9a227" strokeWidth="1.4" /><text x="77" y={b + 1} textAnchor="middle" fontSize="6.4" fontWeight="700" fill="#7a1f2b" fontFamily="Arial, sans-serif">НАДЕЖДА</text></g>;
    case "headphones": return <g fill="none" stroke="#111827" strokeWidth="4"><path d={`M24 ${y + 4}a36 36 0 0 1 72 0`} /><rect x="17" y={y - 2} width="10" height="18" rx="5" fill="#ef4444" stroke="none" /><rect x="93" y={y - 2} width="10" height="18" rx="5" fill="#ef4444" stroke="none" /></g>;
    case "flower": return <g transform={`translate(88 ${y - 18})`}>{[0, 72, 144, 216, 288].map((a) => <ellipse key={a} cx="0" cy="-6" rx="4" ry="6" fill="#f9a8d4" transform={`rotate(${a})`} />)}<circle r="3.6" fill="#facc15" /></g>;
    case "pen": return <g transform={`rotate(-30 92 ${y + 26})`}><rect x="88" y={y + 6} width="6" height="28" rx="2" fill="#1f3a8a" /><path d={`M88 ${y + 34}h6l-3 6Z`} fill="#c9a227" /></g>;
    case "necklace": return <g><path d={`M40 ${b - 8}q20 14 40 0`} stroke="#fde68a" strokeWidth="1.6" fill="none" />{[44, 52, 60, 68, 76].map((x, i) => <circle key={x} cx={x} cy={b - 6 + [1, 4, 5, 4, 1][i]} r="2.6" fill="#fff" stroke="#c9a227" strokeWidth=".8" />)}</g>;
    case "freckles": return <g fill="#7c4a2d" opacity=".55">{[[36, 0], [41, 3], [38, 6], [84, 0], [79, 3], [82, 6]].map(([x, d], i) => <circle key={i} cx={x} cy={y + 9 + d} r="1.4" />)}</g>;
    case "cheeks": return <g fill={shade(col, 0.35) === col ? "#fb7185" : "#fb7185"} opacity=".55"><ellipse cx="38" cy={y + 11} rx="6" ry="3.6" /><ellipse cx="82" cy={y + 11} rx="6" ry="3.6" /></g>;
    default: return null;
  }
}
function Hat({ t, top }) {
  const y = top + 2;
  switch (t) {
    case "crown": return <path d={`M38 ${y}l4-20l10 12l8-16l8 16l10-12l4 20Z`} fill="#fbbf24" stroke="#a16207" strokeWidth="1.6" strokeLinejoin="round" />;
    case "top": return <g fill="#111827"><rect x="36" y={y - 4} width="48" height="6" rx="3" /><rect x="44" y={y - 30} width="32" height="28" rx="3" /><rect x="44" y={y - 10} width="32" height="5" fill="#7a1f2b" /></g>;
    case "cap": return <g><path d={`M36 ${y}a24 18 0 0 1 48 0Z`} fill="#1f3a8a" /><path d={`M78 ${y - 1}h20a3 3 0 0 1 0 5H78Z`} fill="#1e3a8a" /><circle cx="60" cy={y - 17} r="2.5" fill="#c9a227" /></g>;
    case "hard": return <g><path d={`M34 ${y}a26 22 0 0 1 52 0Z`} fill="#facc15" stroke="#ca8a04" strokeWidth="1.6" /><rect x="28" y={y - 2} width="64" height="6" rx="3" fill="#eab308" /><rect x="57" y={y - 22} width="6" height="20" rx="2" fill="#ca8a04" /></g>;
    case "beanie": return <g><path d={`M36 ${y + 2}a24 24 0 0 1 48 0Z`} fill="#0ea5e9" /><rect x="34" y={y - 3} width="52" height="8" rx="4" fill="#0369a1" /><circle cx="60" cy={y - 24} r="6" fill="#f8fafc" /></g>;
    case "party": return <g><path d={`M46 ${y + 2}l14-34l14 34Z`} fill="#a78bfa" stroke="#6d28d9" strokeWidth="1.4" strokeLinejoin="round" /><circle cx="60" cy={y - 33} r="4" fill="#fde047" /><path d={`M52 ${y - 10}l3 2M64 ${y - 18}l3 2M58 ${y - 4}l3 2`} stroke="#fde047" strokeWidth="2" /></g>;
    case "grad": return <g><path d={`M60 ${y - 18}l30 10l-30 10l-30-10Z`} fill="#111827" /><path d={`M44 ${y - 3}v6q16 8 32 0v-6`} fill="#1f2937" /><path d={`M86 ${y - 8}v14`} stroke="#c9a227" strokeWidth="2" /><circle cx="86" cy={y + 7} r="2.5" fill="#c9a227" /></g>;
    case "beret": return <g><ellipse cx="56" cy={y - 2} rx="26" ry="9" fill="#7a1f2b" /><circle cx="56" cy={y - 11} r="2.5" fill="#7a1f2b" /></g>;
    case "halo": return <ellipse cx="60" cy={y - 12} rx="22" ry="5.5" fill="none" stroke="#fde047" strokeWidth="4" opacity=".95" />;
    case "bow": return <g transform={`translate(80 ${y - 4})`}><path d="M0 0l-14-8v16Z M0 0l14-8v16Z" fill="#f472b6" stroke="#be185d" strokeWidth="1.2" /><circle r="3.6" fill="#be185d" /></g>;
    case "antenna": return <g><path d={`M60 ${y + 2}v-20`} stroke="#374151" strokeWidth="2.6" /><circle cx="60" cy={y - 20} r="5" fill="#ef4444" className="dc-blinky" /></g>;
    case "sprout": return <g><path d={`M60 ${y + 2}v-16`} stroke="#15803d" strokeWidth="3" strokeLinecap="round" /><path d={`M60 ${y - 10}c-12-2-16-10-14-14c8 0 14 6 14 14Z`} fill="#22c55e" /><path d={`M60 ${y - 12}c10-4 16-2 18 2c-6 6-14 6-18-2Z`} fill="#4ade80" /></g>;
    default: return null;
  }
}

/* ================= „Реалистичен“ – рендериран, обемен вид (като реалистичните Dots) =================
   Всичко е чист SVG: светлина отгоре вляво, мек отблясък, ръбова светлина, вътрешна сянка, сянка на земята, лъскави очи
   с клепачи и аксесоари с материали (метал, ацетат, стъкло, плат) и собствена сянка върху героя. Под 64px – без филтри. */
const lum = (hex) => { const n = parseInt(hex.slice(1), 16); return ((n >> 16) & 255) * 0.299 + ((n >> 8) & 255) * 0.587 + (n & 255) * 0.114; };
const S = (o, c, a) => [o, c, a];
const stops = (st) => st.map(([o, c, a], i) => <stop key={i} offset={o} stopColor={c} stopOpacity={a == null ? 1 : a} />);
const lin = (id, st, dir) => {
  const [x1, y1, x2, y2] = dir === "h" ? [0, 0, 1, 0] : dir === "d" ? [0, 0, 1, 1] : [0, 0, 0, 1];
  return <linearGradient key={id} id={id} x1={x1} y1={y1} x2={x2} y2={y2}>{stops(st)}</linearGradient>;
};
const rad = (id, st, cx = "38%", cy = "32%", r = "72%") => <radialGradient key={id} id={id} cx={cx} cy={cy} r={r}>{stops(st)}</radialGradient>;

/* материали – само тези, които героят наистина ползва, влизат в <defs> */
const MATS = {
  sh: (i) => rad(i, [S(0, "#000", 0.42), S(0.5, "#000", 0.18), S(1, "#000", 0)], "50%", "50%", "50%"),
  bl: (i) => rad(i, [S(0, "#ff4d73", 0.8), S(0.55, "#ff6f8e", 0.32), S(1, "#ff8fa6", 0)], "50%", "50%", "50%"),
  spec: (i) => rad(i, [S(0, "#fff", 0.9), S(0.4, "#fff", 0.42), S(1, "#fff", 0)], "50%", "50%", "50%"),
  gold: (i) => lin(i, [S(0, "#fff6c8"), S(0.3, "#f2c94c"), S(0.58, "#b8860b"), S(0.8, "#f7d774"), S(1, "#8a6410")]),
  goldH: (i) => lin(i, [S(0, "#9a7212"), S(0.3, "#f7d774"), S(0.5, "#fff3c0"), S(0.72, "#c9971c"), S(1, "#7a5a10")], "h"),
  metal: (i) => lin(i, [S(0, "#ffffff"), S(0.32, "#c7ccd4"), S(0.6, "#6b7482"), S(0.82, "#e5e8ec"), S(1, "#4b5260")]),
  metalH: (i) => lin(i, [S(0, "#5b6270"), S(0.35, "#e9ecf0"), S(0.55, "#9aa2ae"), S(1, "#3f4652")], "h"),
  blk: (i) => lin(i, [S(0, "#666c78"), S(0.3, "#22262e"), S(0.7, "#0a0c10"), S(1, "#30343d")]),
  silk: (i) => lin(i, [S(0, "#151820"), S(0.2, "#2c313c"), S(0.36, "#5a6172"), S(0.5, "#252a34"), S(0.8, "#0c0e13"), S(1, "#1e222b")], "h"),
  glass: (i) => lin(i, [S(0, "#fff", 0.34), S(0.45, "#cfe3ff", 0.1), S(1, "#fff", 0.2)], "d"),
  sunl: (i) => lin(i, [S(0, "#5b6474", 0.96), S(0.5, "#1b2230", 0.97), S(1, "#05070b", 0.98)]),
  teal: (i) => lin(i, [S(0, "#a5e8ff", 0.62), S(0.55, "#38bdf8", 0.5), S(1, "#0e7490", 0.72)]),
  rose: (i) => lin(i, [S(0, "#ffd1dc", 0.6), S(1, "#fb7185", 0.6)]),
  red: (i) => lin(i, [S(0, "#ff8a98"), S(0.45, "#e11d48"), S(1, "#881337")]),
  redR: (i) => rad(i, [S(0, "#ffc2c9"), S(0.3, "#f43f5e"), S(0.8, "#be123c"), S(1, "#7f0d2a")]),
  pink: (i) => lin(i, [S(0, "#fde2f0"), S(0.45, "#f472b6"), S(1, "#9d174d")]),
  pinkR: (i) => rad(i, [S(0, "#ffe4f1"), S(0.45, "#f9a8d4"), S(1, "#db2777")]),
  magenta: (i) => lin(i, [S(0, "#f9a8d4"), S(0.4, "#be185d"), S(1, "#6b0f3a")]),
  purple: (i) => lin(i, [S(0, "#f1e4ff"), S(0.4, "#a78bfa"), S(1, "#5b21b6")], "h"),
  purpleV: (i) => lin(i, [S(0, "#e9d5ff"), S(0.5, "#a78bfa"), S(1, "#6d28d9")]),
  navy: (i) => lin(i, [S(0, "#5b78e6"), S(0.45, "#1f3a8a"), S(1, "#0a1640")]),
  navyR: (i) => rad(i, [S(0, "#7d95f0"), S(0.35, "#2b4bb0"), S(0.8, "#162d70"), S(1, "#0a1640")]),
  navyH: (i) => lin(i, [S(0, "#0f1f55"), S(0.35, "#4c6ad8"), S(0.55, "#1f3a8a"), S(1, "#0a1640")], "h"),
  wine: (i) => lin(i, [S(0, "#c04a5e"), S(0.45, "#7a1f2b"), S(1, "#3d0d16")]),
  wineR: (i) => rad(i, [S(0, "#d4687a"), S(0.35, "#9b2a3b"), S(0.8, "#6a1a26"), S(1, "#3d0d16")]),
  yel: (i) => rad(i, [S(0, "#fffbd1"), S(0.3, "#fde047"), S(0.75, "#eab308"), S(1, "#a16207")]),
  yelV: (i) => lin(i, [S(0, "#fde68a"), S(0.5, "#eab308"), S(1, "#92400e")]),
  fab: (i) => lin(i, [S(0, "#fb8b8b"), S(0.4, "#dc2626"), S(1, "#7f1d1d")]),
  sky: (i) => rad(i, [S(0, "#bae6fd"), S(0.35, "#38bdf8"), S(0.8, "#0369a1"), S(1, "#0c4a6e")]),
  skyV: (i) => lin(i, [S(0, "#38bdf8"), S(0.5, "#0369a1"), S(1, "#0c3a5e")]),
  leaf: (i) => lin(i, [S(0, "#bbf7d0"), S(0.45, "#22c55e"), S(1, "#14532d")], "d"),
  white: (i) => rad(i, [S(0, "#ffffff"), S(0.6, "#f4efe9"), S(1, "#d6cdc2")], "40%", "30%", "75%"),
  pearl: (i) => rad(i, [S(0, "#ffffff"), S(0.45, "#f6f1e6"), S(0.85, "#cfc3ab"), S(1, "#a99a7c")], "35%", "30%", "70%"),
  paper: (i) => lin(i, [S(0, "#ffffff"), S(0.7, "#f7f1e6"), S(1, "#e2d6c2")]),
  pinkIn: (i) => lin(i, [S(0, "#ffe0e7"), S(1, "#f29bb0")]),
  beak: (i) => lin(i, [S(0, "#fde68a"), S(0.5, "#f59e0b"), S(1, "#9a4a08")]),
  nose: (i) => rad(i, [S(0, "#6b5858"), S(0.5, "#241818"), S(1, "#0a0606")], "40%", "30%", "75%"),
  flameY: (i, x) => rad(i, [S(0, "#fffbe6", 0.95), S(0.45, shade(x.col, 0.6), 0.8), S(1, shade(x.col, 0.4), 0)], "50%", "70%", "65%"),
  bead: (i) => rad(i, [S(0, "#5d5d6b"), S(0.45, "#17171e"), S(1, "#000")], "38%", "30%", "75%"),
  sclera: (i) => rad(i, [S(0, "#ffffff"), S(0.65, "#f5f2ed"), S(1, "#d4cec4")], "45%", "40%", "62%"),
  mo: (i) => rad(i, [S(0, "#7a2230"), S(0.55, "#2e0710"), S(1, "#140308")], "50%", "20%", "80%"),
  tg: (i) => rad(i, [S(0, "#ffb0bc"), S(0.6, "#f2607a"), S(1, "#b83652")], "50%", "30%", "70%"),
  teeth: (i) => lin(i, [S(0, "#ffffff"), S(1, "#e7ded3")]),
  heartG: (i) => rad(i, [S(0, "#ffc4cf"), S(0.35, "#ff4d6d"), S(0.85, "#c9184a"), S(1, "#7f0d2a")]),
  starG: (i) => rad(i, [S(0, "#fffbe0"), S(0.4, "#fde047"), S(0.85, "#e0a10b"), S(1, "#92590a")]),
  gemR: (i) => rad(i, [S(0, "#ffd0d6"), S(0.4, "#ef4444"), S(1, "#7f1d1d")]),
  gemB: (i) => rad(i, [S(0, "#d6e4ff"), S(0.4, "#3b82f6"), S(1, "#1e3a8a")]),
  visor: (i) => lin(i, [S(0, "#67e8f9"), S(0.55, "#818cf8"), S(1, "#c084fc")], "h"),
  ear: (i, x) => lin(i, [S(0, shade(x.col, 0.3)), S(0.55, x.col), S(1, shade(x.col, -0.38))]),
  earD: (i, x) => lin(i, [S(0, shade(x.col, -0.05)), S(0.5, shade(x.col, -0.3)), S(1, shade(x.col, -0.55))]),
  iris: (i, x) => rad(i, [S(0, shade(x.iris, -0.5)), S(0.32, shade(x.iris, 0.5)), S(0.72, x.iris), S(0.9, shade(x.iris, -0.45)), S(1, "#05060a")], "50%", "50%", "50%"),
  disc: (i, x) => rad(i, [S(0, shade(x.col, 0.92)), S(0.7, shade(x.col, 0.82)), S(1, shade(x.col, 0.7))], "45%", "35%", "70%"),
};

/* очи: лъскави мъниста или истински очи (бяло, ирис, зеница, отблясъци) + клепач, който мига */
function rEyes(t, y, xs, u, R) {
  const [Lx, Rx] = xs || [46, 74];
  const lid = (k, x, rx, ry) => (R.lite ? null : (
    <g key={"l" + k} clipPath={`url(#${R.id}c${k})`}>
      <g className="dc-lid" transform="scale(1 0)"><rect x={x - rx - 1.5} y={y - ry - 1.6} width={rx * 2 + 3} height={ry * 2 + 3.2} fill={R.lidFill} /><rect x={x - rx - 1.5} y={y + ry + 0.4} width={rx * 2 + 3} height="1.2" fill={R.lidLine} opacity=".55" /></g>
    </g>
  ));
  const clip = (k, el) => <clipPath key={"c" + k} id={R.id + "c" + k}>{el}</clipPath>;
  const sock = (x, rx, ry) => <ellipse cx={x} cy={y + 1.1} rx={rx + 1.6} ry={ry + 1.5} fill={u("sh")} opacity=".7" />;
  const bead = (x, k, rx, ry) => (
    <g key={k}>
      {sock(x, rx, ry)}
      {R.rim ? <ellipse cx={x} cy={y} rx={rx + 0.9} ry={ry + 0.9} fill="none" stroke={R.rim} strokeWidth=".8" opacity=".35" /> : null}
      <defs>{clip(k, <ellipse cx={x} cy={y} rx={rx + 0.2} ry={ry + 0.2} />)}</defs>
      <g className={R.lite ? undefined : "dc-gaze-s"}>
        <ellipse cx={x} cy={y} rx={rx} ry={ry} fill={u("bead")} />
        <ellipse cx={x + rx * 0.15} cy={y + ry * 0.6} rx={rx * 0.62} ry={ry * 0.22} fill="#fff" opacity=".16" />
        <ellipse cx={x - rx * 0.32} cy={y - ry * 0.36} rx={Math.max(1.1, rx * 0.3)} ry={Math.max(1.1, ry * 0.3 * (rx / ry) ** 0.3)} fill="#fff" opacity=".95" />
        <circle cx={x + rx * 0.36} cy={y + ry * 0.34} r={Math.max(0.55, rx * 0.13)} fill="#fff" opacity=".65" />
        {lid(k, x, rx, ry)}
      </g>
    </g>
  );
  // ix – отместване на ириса, ir – радиус на ириса, big – „Големи“ (без бяло)
  const eye = (x, k, rx, ry, ix, iy, ir, big, blk) => (
    <g key={k}>
      {sock(x, rx, ry)}
      <defs>{clip(k, <ellipse cx={x} cy={y} rx={rx} ry={ry} />)}</defs>
      <g clipPath={`url(#${R.id}c${k})`}>
        <ellipse cx={x} cy={y} rx={rx} ry={ry} fill={big ? "#0b0b10" : u("sclera")} />
        <g className={R.lite ? undefined : "dc-gaze"}>
          <ellipse cx={x + ix} cy={y + iy} rx={ir} ry={big ? ir * 1.12 : ir} fill={blk ? u("bead") : u("iris")} />
          <ellipse cx={x + ix} cy={y + iy} rx={ir * 0.46} ry={ir * (big ? 0.55 : 0.48)} fill="#05060a" />
        </g>
        <ellipse cx={x} cy={y - ry * 0.95} rx={rx * 1.1} ry={ry * 0.55} fill="#000" opacity=".16" />
        <ellipse cx={x - rx * 0.34} cy={y - ry * 0.36} rx={Math.max(1, ir * 0.34)} ry={Math.max(1, ir * 0.3)} fill="#fff" opacity=".95" />
        <circle cx={x + rx * 0.3} cy={y + ry * 0.32} r={Math.max(0.5, ir * 0.14)} fill="#fff" opacity=".7" />
        {lid(k, x, rx, ry)}
      </g>
      <ellipse cx={x} cy={y} rx={rx} ry={ry} fill="none" stroke="#3a2a2a" strokeOpacity=".28" strokeWidth=".7" />
    </g>
  );
  const closed = (x, k, d) => <g key={k}><path d={d} stroke="#000" strokeOpacity=".18" strokeWidth="4.2" fill="none" strokeLinecap="round" transform="translate(0 1)" /><path d={d} stroke={R.lineInk} strokeWidth="3" fill="none" strokeLinecap="round" /><path d={d} stroke="#fff" strokeOpacity=".22" strokeWidth=".8" fill="none" strokeLinecap="round" transform="translate(-.4 -.9)" /></g>;
  const dot = (x, k) => (R.darkBody ? eye(x, k, 6, 6.4, 0.6, 0.3, 3.8) : bead(x, k, 5.7, 5.7));
  const both = (f) => <>{f(Lx, "L")}{f(Rx, "R")}</>;
  switch (t) {
    case "dots": return both(dot);
    case "oval": return both((x, k) => bead(x, k, 4.8, 7.2));
    case "focus": return both((x, k) => bead(x, k, 5.4, 2.9));
    case "sparkle": return both((x, k) => eye(x, k, 7.6, 7.6, 0.8, 0.8, 4.9));
    case "anime": return both((x, k) => eye(x, k, 8, 9.5, 0, 0.6, 7, true));
    case "googly": return both((x, k) => <g key={k}>{eye(x, k, 8.5, 8.5, x === Lx ? 2.5 : -1.5, 2.5, 4.3, false, true)}<path d={`M${x - 6} ${y - 3}a7 7 0 0 1 6-5.5`} stroke="#fff" strokeWidth="1.6" fill="none" strokeLinecap="round" opacity=".9" /></g>);
    case "side": return both((x, k) => eye(x, k, 6.5, 7.5, 2.9, 0, 3.7));
    case "happy": return both((x, k) => closed(x, k, `M${x - 6} ${y + 2}q6-8 12 0`));
    case "sleepy": return both((x, k) => closed(x, k, `M${x - 6} ${y}q6 5 12 0`));
    case "wink": return <>{dot(Lx, "L")}{closed(Rx, "R", `M${Rx - 6} ${y + 1}q6-7 12 0`)}</>;
    case "hearts": return both((x, k) => { const d = `M${x} ${y + 6}c-7-5-8-9-6-11c2-2 5-1 6 1c1-2 4-3 6-1c2 2 1 6-6 11Z`; return <g key={k}><path d={d} fill="#000" opacity=".2" transform="translate(.5 1.3)" /><path d={d} fill={u("heartG")} stroke="#7f0d2a" strokeOpacity=".5" strokeWidth=".6" /><ellipse cx={x - 3.2} cy={y - 2.4} rx="1.6" ry="1.1" fill="#fff" opacity=".9" transform={`rotate(-30 ${x - 3.2} ${y - 2.4})`} /></g>; });
    case "stars": return both((x, k) => { const d = `M${x} ${y - 7}l2 5l5 2l-5 2l-2 5l-2-5l-5-2l5-2Z`; return <g key={k}><path d={d} fill="#000" opacity=".2" transform="translate(.5 1.3)" /><path d={d} fill={u("starG")} stroke="#92590a" strokeOpacity=".55" strokeWidth=".6" strokeLinejoin="round" /><circle cx={x - 1.2} cy={y - 2} r="1" fill="#fff" opacity=".9" /></g>; });
    default: return null;
  }
}

/* уста: тъмна вътрешност, езиче, зъбки и мека светлина на долната устна */
function rMouth(t, y, u, R) {
  const m = y + 15;
  const ci = R.id + "mc";
  const inner = (d, extra) => <g><defs><clipPath id={ci}><path d={d} /></clipPath></defs><path d={d} fill={u("mo")} /><g clipPath={`url(#${ci})`}>{extra}</g><path d={d} fill="none" stroke={R.lip} strokeOpacity=".55" strokeWidth=".8" strokeLinejoin="round" /></g>;
  const line = (d, w = 2.7) => <g><path d={d} stroke="#000" strokeOpacity=".16" strokeWidth={w + 1.4} fill="none" strokeLinecap="round" transform="translate(0 .9)" /><path d={d} stroke={R.lineInk} strokeWidth={w} fill="none" strokeLinecap="round" /></g>;
  const hl = (x0, x1, yy) => <path d={`M${x0} ${yy}q${(x1 - x0) / 2} 2 ${x1 - x0} 0`} stroke="#fff" strokeOpacity=".22" strokeWidth="1.1" fill="none" strokeLinecap="round" />;
  switch (t) {
    case "smile": return <g>{inner(`M51.5 ${m - 1.4}q8.5 11 17 0q-8.5 3.4-17 0Z`, <ellipse cx="60" cy={m + 4.4} rx="5" ry="2.6" fill={u("tg")} />)}{hl(55, 65, m + 6.4)}</g>;
    case "grin": return <g>{inner(`M50 ${m - 2}h20q-2 10-10 10t-10-10Z`, <><rect x="49" y={m - 2.4} width="22" height="3.2" rx="1" fill={u("teeth")} /><ellipse cx="60" cy={m + 7.2} rx="6" ry="3.4" fill={u("tg")} /></>)}{hl(54, 66, m + 9.6)}</g>;
    case "oh": return <g>{inner(`M60 ${m - 3.6}a3.9 4.7 0 1 1 0 9.4a3.9 4.7 0 1 1 0-9.4Z`, <ellipse cx="60" cy={m + 4.4} rx="3" ry="1.8" fill={u("tg")} />)}{hl(57, 63, m + 7)}</g>;
    case "calm": return <g>{line(`M55 ${m + 1}q5 1.2 10 0`, 2.5)}{hl(56, 64, m + 3.6)}</g>;
    case "cat": return line(`M52 ${m - 2}q4 5 8 0q4 5 8 0`, 2.5);
    case "tongue": return <g>{line(`M52 ${m - 1}q8 7 16 0`)}<path d={`M56.4 ${m + 1.6}h7.2v3.6a3.6 3.6 0 0 1-7.2 0Z`} fill={u("tg")} /><path d={`M60 ${m + 2.2}v3.4`} stroke="#b83652" strokeWidth=".8" strokeLinecap="round" /><ellipse cx="58.2" cy={m + 3.2} rx="1" ry=".7" fill="#fff" opacity=".45" /></g>;
    default: return null;
  }
}

/* очила: рамка от метал/ацетат, стъкло с диагонален отблясък; върху лицето – сянка от рамката, наноски и дръжки */
function rGlasses(t, y, xs, u, R) {
  const [Lx, Rx] = xs || [46, 74];
  const lensPath = {
    round: (x) => ["c", { cx: x, cy: y, r: 10 }],
    square: (x) => ["r", { x: x - 10, y: y - 8, width: 20, height: 16, rx: 3 }],
    nerd: (x) => ["r", { x: x - 11, y: y - 9, width: 22, height: 17, rx: 5 }],
    sun: (x) => ["p", { d: `M${x - 11} ${y - 7}h22v6a10 10 0 0 1-22 0Z` }],
    aviator: (x) => ["p", { d: `M${x - 11} ${y - 7}h22c0 10-4 15-11 15s-11-5-11-15Z` }],
    cat: (x) => ["p", { d: x === Lx ? `M${x - 12} ${y - 9}l20 3c2 8-3 14-10 14s-11-6-10-17Z` : `M${x + 12} ${y - 9}l-20 3c-2 8 3 14 10 14s11-6 10-17Z` }],
    monocle: (x) => ["c", { cx: x, cy: y, r: 10.5 }],
    party: (x) => ["p", { d: `M${x} ${y - 11}l3 7l8 1l-6 5l2 8l-7-4l-7 4l2-8l-6-5l8-1Z` }],
    heart: (x) => ["p", { d: `M${x} ${y + 9}c-12-8-13-14-10-18c3-3 8-2 10 2c2-4 7-5 10-2c3 4 2 10-10 18Z` }],
  };
  const cfg = {
    round: { fr: "gold", w: 1.9, lens: "glass", br: `M56 ${y}q4-2.6 8 0`, hw: 10 },
    square: { fr: "blk", w: 2.6, lens: "glass", br: `M56 ${y - 1}q4-2 8 0`, hw: 10 },
    nerd: { fr: "blk", w: 4, lens: "glass", br: `M57 ${y - 2}h6`, hw: 11 },
    sun: { fr: "blk", w: 2.3, lens: "sunl", br: `M56 ${y - 5}h8`, hw: 11 },
    aviator: { fr: "gold", w: 1.7, lens: "teal", br: `M56 ${y - 6}h8M57 ${y - 3.5}q3-1.2 6 0`, hw: 11 },
    cat: { fr: "magenta", w: 2.5, lens: "glass", br: `M57 ${y - 4}h6`, hw: 12 },
    monocle: { fr: "gold", w: 2.2, lens: "glass", hw: 10.5, one: true },
    party: { fr: "purpleV", w: 1.8, lens: "rose", hw: 9 },
    heart: { fr: "red", w: 1.8, lens: "rose", hw: 10 },
  }[t];
  if (t === "visor") {
    return {
      decal: <g><rect x="29" y={y - 6} width="64" height="18" rx="9" fill={u("sh")} opacity=".9" /></g>,
      main: <g><rect x="28" y={y - 9} width="64" height="18" rx="9" fill={u("blk")} /><rect x="32" y={y - 6} width="56" height="12" rx="6" fill={u("visor")} /><rect x="32" y={y - 6} width="56" height="12" rx="6" fill={u("glass")} /><path d={`M36 ${y - 3.4}h40`} stroke="#fff" strokeOpacity=".7" strokeWidth="1.6" strokeLinecap="round" /><path d={`M30 ${y - 7.6}h60`} stroke="#fff" strokeOpacity=".25" strokeWidth=".8" strokeLinecap="round" /></g>,
    };
  }
  if (!cfg) return { decal: null, main: null };
  const xsUse = cfg.one ? [Rx] : [Lx, Rx];
  const el = (x, props, k) => { const [tag, a] = lensPath[t](x); const T = tag === "c" ? "circle" : tag === "r" ? "rect" : "path"; return React.createElement(T, { key: k, ...a, ...props }); };
  const sw = { strokeLinejoin: "round", strokeLinecap: "round" };
  const shadowF = R.lite ? undefined : `url(#${R.id}f1)`;
  const decal = (
    <g>
      <g transform="translate(.7 2.6)" filter={shadowF} opacity=".9">
        {xsUse.map((x, i) => el(x, { fill: "none", stroke: "#000", strokeOpacity: 0.22, strokeWidth: cfg.w + 0.6, ...sw }, "s" + i))}
        {cfg.br ? <path d={cfg.br} fill="none" stroke="#000" strokeOpacity=".22" strokeWidth={cfg.w} /> : null}
      </g>
      {cfg.one ? null : <><ellipse cx="56.6" cy={y + 4.4} rx="1.9" ry="1.2" fill={u("sh")} /><ellipse cx="63.4" cy={y + 4.4} rx="1.9" ry="1.2" fill={u("sh")} /></>}
      {cfg.one ? null : <g stroke={u(cfg.fr)} strokeWidth={Math.max(1.4, cfg.w * 0.75)} strokeLinecap="round" fill="none"><path d={`M${Lx - cfg.hw + 0.5} ${y - 2.5}q-4-.6-9-2`} /><path d={`M${Rx + cfg.hw - 0.5} ${y - 2.5}q4-.6 9-2`} /></g>}
    </g>
  );
  const main = (
    <g>
      <defs>{xsUse.map((x, i) => <clipPath key={i} id={R.id + "gl" + i}>{el(x, {}, "k")}</clipPath>)}</defs>
      {xsUse.map((x, i) => <g key={i}>
        {el(x, { fill: u(cfg.lens) }, "f")}
        <g clipPath={`url(#${R.id}gl${i})`}>
          <path d={`M${x - 15} ${y + 4}L${x - 2} ${y - 13}L${x + 4} ${y - 13}L${x - 9} ${y + 4}Z`} fill="#fff" opacity={cfg.lens === "sunl" ? 0.22 : 0.42} />
          <path d={`M${x - 5} ${y + 9}L${x + 7} ${y - 7}L${x + 9} ${y - 7}L${x - 3} ${y + 9}Z`} fill="#fff" opacity={cfg.lens === "sunl" ? 0.12 : 0.22} />
        </g>
        {el(x, { fill: "none", stroke: u(cfg.fr), strokeWidth: cfg.w, ...sw }, "r")}
        {el(x, { fill: "none", stroke: "#fff", strokeOpacity: 0.45, strokeWidth: Math.max(0.5, cfg.w * 0.28), transform: "translate(-.35 -.5)", ...sw }, "h")}
      </g>)}
      {cfg.br ? <><path d={cfg.br} fill="none" stroke={u(cfg.fr)} strokeWidth={cfg.w} strokeLinecap="round" /><path d={cfg.br} fill="none" stroke="#fff" strokeOpacity=".4" strokeWidth=".5" transform="translate(0 -.5)" /></> : null}
      {cfg.one ? <><path d={`M${Rx + 7} ${y + 8}q6 14-2 30`} fill="none" stroke={u("goldH")} strokeWidth="1.3" strokeDasharray="1.8 .9" /><circle cx={Rx + 7.4} cy={y + 7.9} r="1.4" fill={u("gold")} /></> : null}
    </g>
  );
  return { decal, main };
}

/* аксесоари: decal (сянка/рисунка върху тялото, изрязана по силуета) + main (предметът със собствена сянка) */
function rAcc(t, y, u, R) {
  // на по-ниско лице (Къщичка, Пирамидка, Капка, Облаче…) нашийниците слизат под устата, за да не я закриват
  const b = R.nb || 92 + Math.max(0, Math.min(7, y - 64));
  switch (t) {
    case "bowtie": {
      const wing = (s) => `M60 ${b}C${60 - 6 * s} ${b - 3} ${60 - 10 * s} ${b - 8.5} ${60 - 13.5 * s} ${b - 7.5}C${60 - 15.5 * s} ${b - 3} ${60 - 15.5 * s} ${b + 3} ${60 - 13.5 * s} ${b + 7.5}C${60 - 10 * s} ${b + 8.5} ${60 - 6 * s} ${b + 3} 60 ${b}Z`;
      return {
        decal: <ellipse cx="60.5" cy={b + 5} rx="16" ry="4.5" fill={u("sh")} />,
        main: <g><path d={wing(1)} fill={u("gold")} stroke="#7c5c0a" strokeWidth=".7" /><path d={wing(-1)} fill={u("gold")} stroke="#7c5c0a" strokeWidth=".7" /><path d={`M51 ${b - 4}q3 4 0 8M69 ${b - 4}q-3 4 0 8`} stroke="#6b4a06" strokeOpacity=".45" strokeWidth=".8" fill="none" /><rect x="56.4" y={b - 4.2} width="7.2" height="8.4" rx="2.6" fill={u("goldH")} stroke="#7c5c0a" strokeWidth=".6" /><path d={`M51 ${b - 5.5}q-2 1.5-1.4 3`} stroke="#fff" strokeOpacity=".7" strokeWidth=".9" fill="none" strokeLinecap="round" /></g>,
      };
    }
    case "tie": return {
      decal: <path d={`M57 ${b}h7l4 16l-7 8l-7-8Z`} fill="#000" opacity=".16" transform="translate(1.2 1.6)" />,
      main: <g><defs><clipPath id={R.id + "tie"}><path d={`M57.6 ${b - 1.2}h4.8l4.4 16.6l-7 7.2l-7-7.2Z`} /></clipPath></defs><path d={`M57.6 ${b - 1.2}h4.8l4.4 16.6l-7 7.2l-7-7.2Z`} fill={u("navyH")} /><g clipPath={`url(#${R.id}tie)`} stroke="#c9a227" strokeOpacity=".75" strokeWidth="1.2">{[0, 6, 12, 18].map((d) => <path key={d} d={`M50 ${b + d}l20-8`} />)}</g><path d={`M55.6 ${b - 6.5}h8.8l-1.8 5.6h-5.2Z`} fill={u("navy")} stroke="#0b1b4a" strokeWidth=".6" strokeLinejoin="round" /><path d={`M57 ${b - 5.6}h3`} stroke="#fff" strokeOpacity=".5" strokeWidth=".8" strokeLinecap="round" /></g>,
    };
    case "scarf": return {
      decal: <ellipse cx="60" cy={b + 7} rx="32" ry="5.5" fill={u("sh")} />,
      main: <g><path d={`M30 ${b - 6}q30 12 60 0v7q-30 12-60 0Z`} fill={u("fab")} /><path d={`M30 ${b - 6}q30 12 60 0`} stroke="#fff" strokeOpacity=".35" strokeWidth=".9" fill="none" /><g stroke="#7f1d1d" strokeOpacity=".35" strokeWidth=".7">{[36, 42, 48, 54, 60, 66, 72, 78, 84].map((x) => <path key={x} d={`M${x} ${b - 5 + Math.abs(60 - x) * -0.1 + 4}v6`} />)}</g><path d={`M72 ${b}l6 18h-8l-4-16Z`} fill={u("fab")} stroke="#7f1d1d" strokeOpacity=".4" strokeWidth=".6" /><path d={`M70.4 ${b + 18}v2.4M72.4 ${b + 18}v2.4M74.4 ${b + 18}v2.4M76.4 ${b + 18}v2.4`} stroke="#b91c1c" strokeWidth=".9" strokeLinecap="round" /></g>,
    };
    case "key": return {
      decal: <g><path d={`M44 ${b - 9}q16 12 32 0`} stroke="#000" strokeOpacity=".14" strokeWidth="1.8" fill="none" transform="translate(.4 1.2)" /><ellipse cx="61" cy={b + 12} rx="5" ry="10" fill={u("sh")} /></g>,
      main: <g><path d={`M44 ${b - 10}q16 12 32 0`} stroke={u("goldH")} strokeWidth="1.4" fill="none" strokeDasharray="1.6 .7" /><g transform={`translate(60 ${b + 2})`} stroke="#7c5c0a" strokeWidth=".7"><path d="M-1.6 4.4h3.2v10h3.2v2.4h-3.2v2.6h-3.2Z" fill={u("goldH")} /><circle r="5.2" fill={u("gold")} /><circle r="2" fill={R.col} stroke="#7c5c0a" /><path d="M-3.4-2.6a4.2 4.2 0 0 1 3-1.8" stroke="#fff" strokeOpacity=".85" strokeWidth=".9" fill="none" strokeLinecap="round" /></g></g>,
    };
    case "badge": return {
      decal: <ellipse cx="78" cy={b + 5.5} rx="15" ry="3.4" fill={u("sh")} />,
      main: <g><rect x="64" y={b - 8} width="26" height="13" rx="3" fill={u("paper")} stroke={u("gold")} strokeWidth="1.5" /><path d={`M65.5 ${b - 6.4}h23`} stroke="#fff" strokeWidth="1.2" strokeOpacity=".9" strokeLinecap="round" /><text x="77" y={b + 1} textAnchor="middle" fontSize="6.4" fontWeight="700" fill="#7a1f2b" fontFamily="Arial, sans-serif">НАДЕЖДА</text><rect x="74.5" y={b - 10} width="5" height="3.6" rx="1" fill={u("metal")} stroke="#4b5260" strokeWidth=".4" /></g>,
    };
    case "headphones": return {
      decal: <g><ellipse cx="27.5" cy={y + 8} rx="5" ry="10" fill={u("sh")} /><ellipse cx="92.5" cy={y + 8} rx="5" ry="10" fill={u("sh")} /></g>,
      main: <g><path d={`M24 ${y + 4}a36 36 0 0 1 72 0`} fill="none" stroke={u("blk")} strokeWidth="4.4" /><path d={`M27 ${y - 2}a33 33 0 0 1 27-26`} fill="none" stroke="#fff" strokeOpacity=".35" strokeWidth=".9" strokeLinecap="round" />{[17, 93].map((x) => <g key={x}><rect x={x} y={y - 2} width="10" height="18" rx="5" fill={u("red")} /><rect x={x === 17 ? x + 6.4 : x - 0.4} y={y - 0.5} width="4" height="15" rx="2" fill="#1a1a1f" /><path d={`M${x + 2.4} ${y + 1}v9`} stroke="#fff" strokeOpacity=".55" strokeWidth="1.2" strokeLinecap="round" /></g>)}</g>,
    };
    case "flower": return {
      decal: <ellipse cx="89" cy={y - 14} rx="10" ry="6" fill={u("sh")} />,
      main: <g transform={`translate(88 ${y - 18})`}>{[0, 72, 144, 216, 288].map((a) => <ellipse key={a} cx="0" cy="-6" rx="4.2" ry="6.2" fill={u("pinkR")} stroke="#db2777" strokeOpacity=".35" strokeWidth=".5" transform={`rotate(${a})`} />)}<circle r="3.8" fill={u("yel")} /><circle cx="-1.2" cy="-1.2" r="1" fill="#fff" opacity=".8" /></g>,
    };
    case "pen": return {
      decal: <rect x="90" y={y + 9} width="6" height="28" rx="2" fill="#000" opacity=".16" transform={`rotate(-30 92 ${y + 26})`} />,
      main: <g transform={`rotate(-30 92 ${y + 26})`}><rect x="88" y={y + 6} width="6" height="28" rx="2" fill={u("navyH")} /><path d={`M88 ${y + 34}h6l-3 6Z`} fill={u("goldH")} /><rect x="88" y={y + 6} width="6" height="4" rx="1.6" fill={u("goldH")} /><path d={`M92.6 ${y + 9}v11`} stroke={u("goldH")} strokeWidth="1.1" strokeLinecap="round" /></g>,
    };
    case "necklace": {
      const P = [44, 52, 60, 68, 76].map((x, i) => [x, b - 6 + [1, 4, 5, 4, 1][i]]);
      return {
        decal: <g>{P.map(([x, yy]) => <ellipse key={x} cx={x + 0.5} cy={yy + 2.2} rx="3.4" ry="1.8" fill={u("sh")} />)}</g>,
        main: <g><path d={`M40 ${b - 8}q20 14 40 0`} stroke={u("goldH")} strokeWidth="1.3" fill="none" />{P.map(([x, yy]) => <g key={x}><circle cx={x} cy={yy} r="2.8" fill={u("pearl")} /><circle cx={x - 0.9} cy={yy - 1} r=".75" fill="#fff" /></g>)}</g>,
      };
    }
    case "freckles": return { decal: <g fill="#6b3a22">{[[36, 0, 1.5], [41, 3, 1.2], [38, 6, 1.35], [84, 0, 1.5], [79, 3, 1.2], [82, 6, 1.35]].map(([x, d, r], i) => <circle key={i} cx={x} cy={y + 9 + d} r={r} opacity=".42" />)}</g>, main: null };
    default: return { decal: null, main: null };
  }
}

/* шапки: материал + сянка, която шапката хвърля върху главата */
function rHat(t, top, u, R) {
  const y = top + 2;
  const c = (cx, cy, rx, ry, o = 1) => <ellipse cx={cx} cy={cy} rx={rx} ry={ry} fill={u("sh")} opacity={o} />;
  switch (t) {
    case "crown": return {
      decal: c(60, y + 2.5, 24, 5.5),
      main: <g><path d={`M38 ${y}l4-20l10 12l8-16l8 16l10-12l4 20Z`} fill={u("gold")} stroke="#8a6410" strokeWidth="1" strokeLinejoin="round" /><path d={`M38.6 ${y - 5}h42.8v4.6H38.6Z`} fill={u("goldH")} opacity=".9" />{[[48, "gemR"], [60, "gemB"], [72, "gemR"]].map(([x, g]) => <g key={x}><circle cx={x} cy={y - 2.6} r="2.1" fill={u(g)} /><circle cx={x - 0.7} cy={y - 3.3} r=".6" fill="#fff" /></g>)}{[[42, y - 20], [60, y - 24], [78, y - 20]].map(([x, yy]) => <g key={x}><circle cx={x} cy={yy} r="2.2" fill={u("pearl")} /><circle cx={x - 0.7} cy={yy - 0.7} r=".6" fill="#fff" /></g>)}<path d={`M42.6 ${y - 18}l-2.4 12`} stroke="#fff" strokeOpacity=".6" strokeWidth=".9" strokeLinecap="round" /></g>,
    };
    case "top": return {
      decal: c(60, y + 2.5, 26, 5.5),
      main: <g><ellipse cx="60" cy={y - 1} rx="25" ry="4.4" fill={u("blk")} /><path d={`M44 ${y - 30}h32v27q-16 4-32 0Z`} fill={u("silk")} /><rect x="44" y={y - 10} width="32" height="5" fill={u("wine")} /><path d={`M44 ${y - 5}q16 4 32 0`} stroke="#000" strokeOpacity=".35" strokeWidth=".8" fill="none" /><ellipse cx="60" cy={y - 30} rx="16" ry="2.4" fill="#2b303b" /><path d={`M47 ${y - 28}v16`} stroke="#fff" strokeOpacity=".18" strokeWidth="2" strokeLinecap="round" /><path d={`M38 ${y - 3}q22-3.4 44 0`} stroke="#fff" strokeOpacity=".3" strokeWidth=".7" fill="none" /></g>,
    };
    case "cap": return {
      decal: c(61, y + 2.5, 26, 5.5),
      main: <g><path d={`M76 ${y - 1.5}h22a3 3 0 0 1 0 5.4H76Z`} fill={u("navy")} /><path d={`M78 ${y + 3.4}h19`} stroke="#000" strokeOpacity=".3" strokeWidth="1" /><path d={`M36 ${y}a24 18 0 0 1 48 0Z`} fill={u("navyR")} /><path d={`M60 ${y - 18}v18M60 ${y - 18}q-11 6-14 18M60 ${y - 18}q11 6 14 18`} stroke="#0a1640" strokeOpacity=".35" strokeWidth=".7" fill="none" /><path d={`M36 ${y}h48`} stroke="#0a1640" strokeOpacity=".5" strokeWidth="1.2" /><circle cx="60" cy={y - 17.4} r="2.5" fill={u("gold")} /><path d={`M43 ${y - 6}q4-8 11-10`} stroke="#fff" strokeOpacity=".35" strokeWidth="1.3" fill="none" strokeLinecap="round" /></g>,
    };
    case "hard": return {
      decal: c(60, y + 3.5, 31, 5.5),
      main: <g><path d={`M34 ${y}a26 22 0 0 1 52 0Z`} fill={u("yel")} stroke="#a16207" strokeWidth=".9" /><rect x="57" y={y - 22} width="6" height="20" rx="2" fill={u("yelV")} /><rect x="28" y={y - 2} width="64" height="6" rx="3" fill={u("yelV")} stroke="#a16207" strokeWidth=".6" /><path d={`M30 ${y - 0.6}h60`} stroke="#fff" strokeOpacity=".5" strokeWidth=".8" strokeLinecap="round" /><ellipse cx="46" cy={y - 12} rx="5.5" ry="3.4" fill={u("spec")} transform={`rotate(-35 46 ${y - 12})`} /></g>,
    };
    case "beanie": return {
      decal: c(60, y + 4.5, 27, 5.5),
      main: <g><defs><clipPath id={R.id + "bn"}><path d={`M36 ${y + 2}a24 24 0 0 1 48 0Z`} /></clipPath></defs><path d={`M36 ${y + 2}a24 24 0 0 1 48 0Z`} fill={u("sky")} /><g clipPath={`url(#${R.id}bn)`} stroke="#0c4a6e" strokeOpacity=".22" strokeWidth="1.2">{[40, 44, 48, 52, 56, 60, 64, 68, 72, 76, 80].map((x) => <path key={x} d={`M${x} ${y + 2}Q${60 + (x - 60) * 0.5} ${y - 14} 60 ${y - 22}`} fill="none" />)}</g><rect x="34" y={y - 3} width="52" height="8" rx="4" fill={u("skyV")} /><g stroke="#0c3a5e" strokeOpacity=".35" strokeWidth=".9">{[38, 41, 44, 47, 50, 53, 56, 59, 62, 65, 68, 71, 74, 77, 80, 83].map((x) => <path key={x} d={`M${x} ${y - 2}v6`} />)}</g><g filter={R.lite ? undefined : `url(#${R.id}fur)`}><circle cx="60" cy={y - 24} r="6.4" fill={u("white")} /></g></g>,
    };
    case "party": return {
      decal: c(60, y + 3.5, 15, 3.8),
      main: <g><defs><clipPath id={R.id + "pt"}><path d={`M46 ${y + 2}l14-34l14 34Z`} /></clipPath></defs><path d={`M46 ${y + 2}l14-34l14 34Z`} fill={u("purple")} strokeLinejoin="round" /><g clipPath={`url(#${R.id}pt)`} stroke="#fde047" strokeOpacity=".85" strokeWidth="2.4">{[-2, 8, 18].map((d) => <path key={d} d={`M40 ${y - d}l40-10`} />)}</g><path d={`M46 ${y + 2}q14 3 28 0`} stroke="#5b21b6" strokeOpacity=".5" strokeWidth="1" fill="none" /><circle cx="60" cy={y - 33} r="4.2" fill={u("yel")} /><circle cx="58.8" cy={y - 34.3} r="1.1" fill="#fff" opacity=".85" /></g>,
    };
    case "grad": return {
      decal: c(60, y + 4.5, 18, 4.5),
      main: <g><path d={`M44 ${y - 3}v6q16 8 32 0v-6`} fill={u("blk")} /><path d={`M60 ${y - 18}l30 10l-30 10l-30-10Z`} fill={u("blk")} stroke="#000" strokeWidth=".6" strokeLinejoin="round" /><path d={`M33 ${y - 8.4}l27-9`} stroke="#fff" strokeOpacity=".3" strokeWidth=".8" strokeLinecap="round" /><path d={`M60 ${y - 8}L86 ${y - 8}v14`} stroke={u("goldH")} strokeWidth="1.6" fill="none" /><circle cx="60" cy={y - 8} r="1.6" fill={u("gold")} /><path d={`M84.6 ${y + 5}h2.8l.8 5h-4.4Z`} fill={u("gold")} /></g>,
    };
    case "beret": return {
      decal: c(57, y + 3.5, 25, 5),
      main: <g><ellipse cx="56" cy={y - 2} rx="26" ry="9" fill={u("wineR")} /><path d={`M31 ${y}q25 8 50 0`} stroke="#2a0810" strokeOpacity=".45" strokeWidth="1.2" fill="none" /><path d={`M56 ${y - 11}v-3`} stroke="#5b1520" strokeWidth="2.4" strokeLinecap="round" /><ellipse cx="46" cy={y - 6} rx="8" ry="2.4" fill="#fff" opacity=".14" /></g>,
    };
    case "halo": return {
      decal: <ellipse cx="60" cy={y + 3} rx="21" ry="6" fill="#fde047" opacity=".22" />,
      main: <g>{R.lite ? null : <ellipse cx="60" cy={y - 12} rx="22" ry="5.5" fill="none" stroke="#fde047" strokeWidth="6" opacity=".55" filter={`url(#${R.id}f2)`} />}<ellipse cx="60" cy={y - 12} rx="22" ry="5.5" fill="none" stroke={u("gold")} strokeWidth="3.6" /><ellipse cx="60" cy={y - 12.6} rx="21" ry="4.6" fill="none" stroke="#fff" strokeOpacity=".65" strokeWidth=".8" strokeDasharray="14 60" /></g>,
    };
    case "bow": return {
      decal: c(80, y + 2.5, 13, 4),
      main: <g transform={`translate(80 ${y - 4})`}><path d="M0 0C-4-6-10-9-14-8C-15-3-15 3-14 8C-10 9-4 6 0 0Z" fill={u("pink")} stroke="#9d174d" strokeOpacity=".5" strokeWidth=".7" /><path d="M0 0C4-6 10-9 14-8C15-3 15 3 14 8C10 9 4 6 0 0Z" fill={u("pink")} stroke="#9d174d" strokeOpacity=".5" strokeWidth=".7" /><path d="M-9-4q2 4 0 8M9-4q-2 4 0 8" stroke="#9d174d" strokeOpacity=".4" strokeWidth=".7" fill="none" /><ellipse rx="3.6" ry="4" fill={u("magenta")} /><path d="M-12-6q-1 3 0 5" stroke="#fff" strokeOpacity=".75" strokeWidth=".9" fill="none" strokeLinecap="round" /></g>,
    };
    case "antenna": return {
      decal: c(60, y + 3, 7, 2.4),
      main: <g><path d={`M60 ${y + 2}v-20`} stroke={u("metalH")} strokeWidth="2.6" strokeLinecap="round" /><ellipse cx="60" cy={y + 1.6} rx="4" ry="1.6" fill={u("metal")} />{R.lite ? null : <circle cx="60" cy={y - 20} r="7.5" fill="#ef4444" opacity=".35" filter={`url(#${R.id}f2)`} className="dc-blinky" />}<circle cx="60" cy={y - 20} r="5" fill={u("redR")} /><circle cx="58.3" cy={y - 21.7} r="1.4" fill="#fff" opacity=".9" /></g>,
    };
    case "sprout": return {
      decal: c(60, y + 3, 5, 1.8),
      main: <g><path d={`M60 ${y + 2}v-16`} stroke="#15803d" strokeWidth="2.6" strokeLinecap="round" /><path d={`M60 ${y - 10}c-12-2-16-10-14-14c8 0 14 6 14 14Z`} fill={u("leaf")} /><path d={`M60 ${y - 12}c10-4 16-2 18 2c-6 6-14 6-18-2Z`} fill={u("leaf")} /><path d={`M59 ${y - 11}q-6-4-11-12M61 ${y - 12}q7-1 15 1`} stroke="#14532d" strokeOpacity=".45" strokeWidth=".7" fill="none" /></g>,
    };
    default: return { decal: null, main: null };
  }
}

/* фон в „Реалистичен“ */
function rBg(bg, u, id, col) {
  if (bg === "glow") return <circle cx="60" cy="64" r="58" fill={`url(#h${id})`} />;
  if (bg === "disc") return <circle cx="60" cy="62" r="57" fill={u("disc")} />;
  if (bg === "ring") return <><circle cx="60" cy="62" r="55" fill="none" stroke={u("gold")} strokeWidth="3.2" /><circle cx="60" cy="62" r="55" fill="none" stroke="#fff" strokeOpacity=".6" strokeWidth=".8" strokeDasharray="30 316" transform="rotate(-140 60 62)" /></>;
  if (bg === "sparkles") return <g>{[[14, 22, 1], [104, 30, 0.8], [100, 100, 1.1], [18, 96, 0.7], [60, 6, 0.6]].map(([x, y, s], i) => <path key={i} transform={`translate(${x} ${y}) scale(${s})`} d="M0-7l2 5l5 2l-5 2l-2 5l-2-5l-5-2l5-2Z" fill={u("starG")} />)}</g>;
  return null;
}

export default function DotChar({ look, size = 48, busy, paused, title, className }) {
  const L = cleanLook(look);
  const id = useId().replace(/[^a-zA-Z0-9]/g, "");
  // докосване → малък подскок (само за големия герой, не в малките бутони/списъци)
  const [hop, setHop] = useState(0);
  const tap = size >= 64;
  const onTap = tap ? () => setHop((h) => (h === 1 ? 2 : 1)) : undefined;
  const onHopEnd = tap ? (e) => { if (/^dcHop/.test(e.animationName)) setHop(0); } : undefined;
  const real = L.finish === "real";
  const flat = L.finish === "flat";
  const lite = size < 64;
  const fill = flat ? L.color : `url(#g${id})`;
  const dark = shade(L.color, -0.28);
  const ink = light(L.color) ? "#1f2937" : "#fff";
  const eyes = paused ? "sleepy" : L.eyes;
  const mot = paused || L.motion === "none" ? "" : " dc-" + L.motion;
  // различно забавяне за всеки герой – мигат и се оглеждат по различно време (без JS таймери)
  const hsh = [...id].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) >>> 0, 7);
  const cls = "dot-char" + mot + (real ? " dc-real" + (lite ? "" : " dc-lids") : "") + (mot ? "" : " dc-still") + (busy ? " dc-busy" : "") + (L.kind === "ring" ? " dc-ringkind" : "") + (hop ? " dc-hop" + hop : "") + (tap ? " dc-tap" : "") + (className ? " " + className : "");
  const a11y = { role: title ? "img" : undefined, "aria-hidden": title ? undefined : "true", "aria-label": title || undefined };
  const svgProps = { className: cls, width: size, height: size, viewBox: "0 0 120 120", onPointerDown: onTap, style: real ? { "--dcd": -((hsh % 89) / 10) + "s" } : undefined, ...a11y };
  const defs = (
    <defs>
      <radialGradient id={"g" + id} cx="38%" cy="30%" r="80%"><stop offset="0" stopColor={shade(L.color, 0.42)} /><stop offset=".55" stopColor={L.color} /><stop offset="1" stopColor={shade(L.color, -0.35)} /></radialGradient>
      <radialGradient id={"h" + id} cx="50%" cy="50%" r="50%"><stop offset="0" stopColor={shade(L.color, 0.3)} stopOpacity=".55" /><stop offset="1" stopColor={L.color} stopOpacity="0" /></radialGradient>
    </defs>
  );
  const busyRing = busy ? <circle className="dc-ring" cx="60" cy="62" r="56" fill="none" stroke="#c9a227" strokeWidth="3" strokeDasharray="60 300" strokeLinecap="round" /> : null;
  if (real) return <RealDot L={L} id={id} lite={lite} eyes={eyes} svgProps={svgProps} defs={defs} busyRing={busyRing} onHopEnd={onHopEnd} />;
  const bg = <>
    {L.bg === "glow" ? <circle cx="60" cy="64" r="58" fill={`url(#h${id})`} /> : null}
    {L.bg === "disc" ? <circle cx="60" cy="62" r="57" fill={shade(L.color, 0.82)} /> : null}
    {L.bg === "ring" ? <circle cx="60" cy="62" r="55" fill="none" stroke="#c9a227" strokeWidth="3" /> : null}
    {L.bg === "sparkles" ? <g fill="#fbbf24">{[[14, 22, 1], [104, 30, .8], [100, 100, 1.1], [18, 96, .7], [60, 6, .6]].map(([x, y, s], i) => <path key={i} transform={`translate(${x} ${y}) scale(${s})`} d="M0-7l2 5l5 2l-5 2l-2 5l-2-5l-5-2l5-2Z" />)}</g> : null}
  </>;
  // „Пръстен“ – минималният вид на Dots: плосък цветен пръстен, който леко пулсира (без лице).
  if (L.kind === "ring") return (
    <svg {...svgProps}>
      {defs}{bg}
      <g className="dc-hop" onAnimationEnd={onHopEnd}><g className="dc-body">
        <circle className="dc-pulse" cx="60" cy="62" r="38" fill="none" stroke={L.color} strokeOpacity=".28" strokeWidth="18" />
        <circle cx="60" cy="62" r="38" fill="none" stroke={fill} strokeWidth="11" />
        {flat ? null : <circle cx="60" cy="62" r="38" fill="none" stroke="#fff" strokeOpacity=".25" strokeWidth="3" strokeDasharray="40 200" transform="rotate(-130 60 62)" />}
      </g></g>
      {busyRing}
    </svg>
  );
  const P = L.kind === "pet" ? PET[L.pet] || PET.cat : null;
  const B = P || BODY[L.shape] || BODY.round;
  const xs = P && P.eyeX ? P.eyeX : null;
  const eyeInk = (P && P.eyeInk) || (L.eyes === "sparkle" || L.eyes === "anime" ? "#111" : ink);
  const my = B.ey + ((P && P.mouthDy) || 0);
  const pal = P ? { c: fill, k: "#fff", ko: 0.35, ink: eyeInk === "#111" ? "#111" : ink, nose: eyeInk === "#111" ? "#111" : ink, dk: dark, w: "#fff", beak: "#f59e0b", yel: "#fde047" } : null;
  return (
    <svg {...svgProps}>
      {defs}{bg}
      <g className="dc-hop" onAnimationEnd={onHopEnd}><g className="dc-body">
        {P ? P.back(pal) : null}
        <path d={B.d} fill={fill} stroke={B.round ? fill : "none"} strokeWidth={B.round || 0} strokeLinejoin="round" />
        {flat ? <path d={B.d} fill="none" stroke={dark} strokeOpacity=".55" strokeWidth="2" strokeLinejoin="round" /> : <path d={B.d} fill="none" stroke="#000" strokeOpacity=".12" strokeWidth="1.2" strokeLinejoin="round" />}
        {P ? P.front(pal) : null}
        {L.acc === "headphones" ? null : <Acc t={L.acc} y={B.ey} col={L.color} />}
        <g className="dc-eyes"><Eyes t={eyes} y={B.ey} ink={eyeInk} col={L.color} xs={xs} /></g>
        {P && P.noMouth ? null : <Mouth t={L.mouth} y={my} ink={ink} />}
        <Glasses t={L.glasses} y={B.ey} xs={xs} />
        {L.acc === "headphones" ? <Acc t="headphones" y={B.ey} col={L.color} /> : null}
        <Hat t={L.hat} top={B.top} />
      </g></g>
      {busyRing}
    </svg>
  );
}

/* „Реалистичен“: слоеве светлина и сянка върху силуета + материали за аксесоарите */
function RealDot({ L, id, lite, eyes, svgProps, defs, busyRing, onHopEnd }) {
  const col = L.color;
  const used = new Set();
  const u = (k) => { used.add(k); return `url(#${id}${k})`; };
  const lm = lum(col);
  const darkBody = lm < 48;
  const iris = lm > 200 ? "#5b6b8a" : shade(col, darkBody ? 0.25 : -0.35);
  const blur = (n) => (lite ? undefined : `url(#${id}f${n})`);
  const ground = (cx, cy, rx) => (
    <g className="dc-shh"><g className="dc-shadow" style={{ transformOrigin: `${cx}px ${cy}px` }}>
      <ellipse cx={cx} cy={cy} rx={rx} ry={Math.max(3.2, rx * 0.13)} fill={u("sh")} />
      <ellipse cx={cx} cy={cy - 0.3} rx={rx * 0.62} ry={Math.max(1.8, rx * 0.06)} fill={u("sh")} />
    </g></g>
  );
  const bgEl = rBg(L.bg, u, id, col);
  const filters = lite ? null : <>
    <filter id={id + "f2"} x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="1.6" /></filter>
    <filter id={id + "f1"} x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation=".9" /></filter>
    <filter id={id + "in"} x="-5%" y="-5%" width="110%" height="110%" colorInterpolationFilters="sRGB">
      <feOffset in="SourceAlpha" dx="-3.5" dy="-4.5" /><feGaussianBlur stdDeviation="4.5" result="b1" /><feComposite in="SourceAlpha" in2="b1" operator="out" result="e1" />
      <feFlood floodColor={shade(col, -0.72)} floodOpacity=".6" /><feComposite in2="e1" operator="in" result="s1" />
      <feOffset in="SourceAlpha" dx="3" dy="3.5" /><feGaussianBlur stdDeviation="3" result="b2" /><feComposite in="SourceAlpha" in2="b2" operator="out" result="e2" />
      <feFlood floodColor="#fff" floodOpacity=".34" /><feComposite in2="e2" operator="in" result="s2" />
      <feOffset in="SourceAlpha" dx="-1.4" dy="-1.7" /><feGaussianBlur stdDeviation=".9" result="b3" /><feComposite in="SourceAlpha" in2="b3" operator="out" result="e3" />
      <feFlood floodColor={shade(col, 0.72)} floodOpacity=".6" /><feComposite in2="e3" operator="in" result="s3" />
      <feMerge><feMergeNode in="SourceGraphic" /><feMergeNode in="s1" /><feMergeNode in="s2" /><feMergeNode in="s3" /></feMerge>
    </filter>
    <filter id={id + "ds"} x="-30%" y="-30%" width="160%" height="180%"><feDropShadow dx=".4" dy="1.4" stdDeviation="1" floodColor="#1a0006" floodOpacity=".32" /></filter>
    <filter id={id + "fur"} x="-12%" y="-12%" width="124%" height="124%"><feTurbulence type="fractalNoise" baseFrequency=".8" numOctaves="2" seed="5" result="n" /><feDisplacementMap in="SourceGraphic" in2="n" scale="2.1" xChannelSelector="R" yChannelSelector="G" /></filter>
  </>;
  const matDefs = () => [...used].map((k) => (MATS[k] ? MATS[k](id + k, { col, iris }) : null));

  // ---------- Пръстен: стъклен/метален тор ----------
  if (L.kind === "ring") {
    const sh = ground(60, 106, 30);
    const body = (
      <g className="dc-hop" onAnimationEnd={onHopEnd}><g className="dc-sway"><g className="dc-body" style={{ transformOrigin: "60px 104px" }}>
        <circle className="dc-pulse" cx="60" cy="62" r="38" fill="none" stroke={col} strokeOpacity=".2" strokeWidth="20" />
        <circle cx="60" cy="62" r="38" fill="none" stroke={u("ringBase")} strokeWidth="13" />
        <circle cx="60" cy="62" r="38" fill="none" stroke={`url(#${id}tube)`} strokeWidth="13" />
        <circle cx="60" cy="62" r="40.5" fill="none" stroke="#fff" strokeOpacity=".8" strokeWidth="3" strokeLinecap="round" strokeDasharray="30 225" transform="rotate(-150 60 62)" filter={blur(1)} />
        <circle cx="60" cy="62" r="40.5" fill="none" stroke="#fff" strokeOpacity=".95" strokeWidth="1.1" strokeLinecap="round" strokeDasharray="12 243" transform="rotate(-140 60 62)" />
        <circle cx="60" cy="62" r="34" fill="none" stroke="#fff" strokeOpacity=".35" strokeWidth="1.2" strokeLinecap="round" strokeDasharray="20 194" transform="rotate(30 60 62)" />
        <circle cx="60" cy="62" r="43.6" fill="none" stroke={shade(col, 0.55)} strokeOpacity=".5" strokeWidth=".9" strokeDasharray="70 204" transform="rotate(10 60 62)" />
      </g></g></g>
    );
    return (
      <svg {...svgProps}>
        {defs}
        <defs>
          <radialGradient id={id + "tube"} gradientUnits="userSpaceOnUse" cx="60" cy="62" r="44.5">{stops([S(0.708, "#000", 0.5), S(0.77, "#000", 0.08), S(0.84, "#fff", 0.22), S(0.9, "#000", 0.05), S(1, "#000", 0.55)])}</radialGradient>
          <linearGradient id={id + "ringBase"} x1="0" y1="0" x2="1" y2="1">{stops([S(0, shade(col, 0.45)), S(0.45, col), S(1, shade(col, -0.45))])}</linearGradient>
          {filters}{matDefs()}
        </defs>
        {bgEl}{sh}{body}{busyRing}
      </svg>
    );
  }

  // ---------- Герой / Любимец ----------
  const P = L.kind === "pet" ? PET[L.pet] || PET.cat : null;
  const B = P || BODY[L.shape] || BODY.round;
  const [x0, y0, x1, y1] = B.bb || [20, B.top, 100, 104];
  const w = x1 - x0, h = y1 - y0, cx = (x0 + x1) / 2;
  const xs = P && P.eyeX ? P.eyeX : null;
  const [Lx, Rx] = xs || [46, 74];
  const my = B.ey + ((P && (P.realMouthDy || P.mouthDy)) || 0);
  const rw = B.round || 0;
  const R = {
    id, lite, col, darkBody, nb: B.nb,
    lidFill: P && P.lidW ? "#efe9e1" : `url(#${id}b)`,
    lidLine: shade(col, -0.55),
    rim: !darkBody && lm < 110 && !(P && P.lidW) ? shade(col, 0.4) : null,
    lineInk: darkBody ? shade(col, 0.72) : "#24100f",
    lip: shade(col, 0.35),
  };
  const fur = P && !lite && P !== PET.flame && P !== PET.fish && P !== PET.frog;
  const pal = P ? { real: true, c: u("ear"), k: u("pinkIn"), ko: 0.95, ink: "#1a1010", whisk: lm < 90 ? "#f5efe8" : "#2a1a14", nose: u("nose"), dk: u("earD"), w: u("white"), beak: u("beak"), yel: u("flameY") } : null;
  const glasses = rGlasses(L.glasses, B.ey, xs, u, R);
  const acc = rAcc(L.acc, B.ey, u, R);
  const hat = rHat(L.hat, B.top, u, R);
  const ds = lite ? undefined : `url(#${id}ds)`;
  const blushO = L.acc === "cheeks" ? 0.85 : 0.32;
  const shape = (props) => <path d={B.d} strokeWidth={rw || undefined} strokeLinejoin="round" {...props} />;
  const masked = `url(#${id}m)`;

  const body = (
    <g className="dc-hop" onAnimationEnd={onHopEnd}><g className="dc-sway" style={{ transformOrigin: `${cx}px ${y1}px` }}><g className="dc-body" style={{ transformOrigin: `${cx}px ${y1}px` }}>
      {P ? <g filter={fur ? `url(#${id}fur)` : undefined}>{P.back(pal)}</g> : null}
      {/* тялото: градиент + вътрешна сянка долу вдясно, мека светлина по горния ляв ръб и ръбова светлина (филтър по силуета) */}
      <g filter={fur ? `url(#${id}fur)` : undefined}>{shape({ fill: `url(#${id}b)`, stroke: rw ? `url(#${id}b)` : "none", filter: lite ? undefined : `url(#${id}in)` })}</g>
      <g mask={masked}>
        {/* отразена светлина от земята */}
        <ellipse cx={cx + w * 0.04} cy={y1 + 1} rx={w * 0.36} ry={h * 0.13} fill={`url(#${id}bo)`} />
        {/* огледален отблясък */}
        <ellipse cx={x0 + w * 0.33} cy={y0 + h * 0.21} rx={w * 0.17} ry={h * 0.1} fill={u("spec")} transform={`rotate(-28 ${x0 + w * 0.33} ${y0 + h * 0.21})`} opacity={lm > 200 ? 0.75 : 0.9} />
        <ellipse cx={x0 + w * 0.29} cy={y0 + h * 0.18} rx={w * 0.05} ry={h * 0.028} fill="#fff" opacity=".75" transform={`rotate(-28 ${x0 + w * 0.29} ${y0 + h * 0.18})`} />
        {/* руменина */}
        {P && P.lidW ? null : <><ellipse cx={Lx - 8} cy={B.ey + 11} rx="7.5" ry="4.6" fill={u("bl")} opacity={blushO} /><ellipse cx={Rx + 8} cy={B.ey + 11} rx="7.5" ry="4.6" fill={u("bl")} opacity={blushO} /></>}
        {/* следи от аксесоарите върху тялото */}
        {hat.decal}{acc.decal}{glasses.decal}
      </g>
      {P ? P.front(pal) : null}
      {L.acc === "headphones" || !acc.main ? null : <g filter={ds}>{acc.main}</g>}
      <g className="dc-eyes" style={{ transformOrigin: `60px ${B.ey}px` }}>{rEyes(eyes, B.ey, xs, u, R)}</g>
      {P && P.noMouth ? null : rMouth(L.mouth, my, u, R)}
      {glasses.main ? <g filter={ds}>{glasses.main}</g> : null}
      {L.acc === "headphones" ? <g filter={ds}>{acc.main}</g> : null}
      {hat.main ? <g filter={ds}>{hat.main}</g> : null}
    </g></g></g>
  );
  const sh = ground(cx + 1, y1 + 2, w * 0.4);
  return (
    <svg {...svgProps}>
      {defs}
      <defs>
        <radialGradient id={id + "b"} gradientUnits="userSpaceOnUse" cx={cx} cy={y0 + h * 0.55} r={Math.max(w, h) * 0.66} fx={x0 + w * 0.34} fy={y0 + h * 0.24}>
          {stops([S(0, shade(col, 0.55)), S(0.2, shade(col, 0.22)), S(0.52, col), S(0.82, shade(col, -0.3)), S(1, shade(col, -0.52))])}
        </radialGradient>
        <radialGradient id={id + "bo"} cx="50%" cy="50%" r="50%">{stops([S(0, shade(col, 0.5), 0.5), S(1, shade(col, 0.5), 0)])}</radialGradient>
        <mask id={id + "m"} maskUnits="userSpaceOnUse" x="0" y="0" width="120" height="120"><path d={B.d} fill="#fff" stroke={rw ? "#fff" : "none"} strokeWidth={rw || undefined} strokeLinejoin="round" /></mask>
        {filters}{matDefs()}
      </defs>
      {bgEl}{sh}{body}{busyRing}
    </svg>
  );
}
