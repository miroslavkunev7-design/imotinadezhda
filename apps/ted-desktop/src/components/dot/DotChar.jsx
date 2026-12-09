import React, { useId } from "react";

// 0.1.13.4 – героят на Дот. Като героите на ChatGPT dots („name, shape, color, eyes, glasses and accessories“), но с повече:
// форми (вкл. къщичка), цветове, очи, изражения, очила, аксесоари (вкл. ключ на имот и каска), шапки, фон и движение.
// Чист SVG, без снимки – еднакво в сайта, на телефона и в програмата.
export const DOT_OPTS = {
  shape: [["round", "Кръгче"], ["drop", "Капка"], ["cube", "Кубче"], ["egg", "Яйце"], ["cloud", "Облаче"], ["star", "Звезда"], ["heart", "Сърце"], ["hex", "Шестоъгълник"], ["house", "Къщичка"], ["blob", "Желе"]],
  color: [["#7a1f2b", "Бордо"], ["#c9a227", "Злато"], ["#1f3a8a", "Нощно синьо"], ["#34d399", "Мента"], ["#fb7185", "Корал"], ["#a78bfa", "Лавандула"], ["#38bdf8", "Небе"], ["#fbbf24", "Слънце"], ["#374151", "Графит"], ["#e5e7eb", "Перла"], ["#059669", "Изумруд"], ["#fb923c", "Портокал"], ["#f472b6", "Роза"], ["#7c4a2d", "Шоколад"], ["#111827", "Нощ"], ["#0ea5e9", "Океан"]],
  eyes: [["dots", "Точки"], ["oval", "Овални"], ["happy", "Весели"], ["sleepy", "Сънени"], ["sparkle", "Искрящи"], ["wink", "Намигване"], ["hearts", "Сърчица"], ["stars", "Звездички"], ["focus", "Съсредоточени"], ["anime", "Големи"]],
  mouth: [["smile", "Усмивка"], ["grin", "Широка усмивка"], ["oh", "„О!“"], ["calm", "Спокойна"], ["tongue", "Езиче"], ["none", "Без уста"]],
  glasses: [["none", "Без"], ["round", "Кръгли"], ["square", "Квадратни"], ["sun", "Слънчеви"], ["aviator", "Авиатор"], ["cat", "Котешки"], ["monocle", "Монокъл"], ["party", "Парти"], ["visor", "Визьор"]],
  acc: [["none", "Без"], ["bowtie", "Папийонка"], ["tie", "Вратовръзка"], ["scarf", "Шал"], ["key", "Ключ на имот"], ["badge", "Бадж „Надежда“"], ["headphones", "Слушалки"], ["flower", "Цвете"], ["pen", "Химикалка"], ["cheeks", "Руменина"]],
  hat: [["none", "Без"], ["crown", "Корона"], ["top", "Цилиндър"], ["cap", "Шапка с козирка"], ["hard", "Каска"], ["beanie", "Зимна шапка"], ["party", "Парти шапка"], ["grad", "Абсолвентска"], ["beret", "Барета"], ["halo", "Ореол"], ["sprout", "Кълнче"]],
  bg: [["glow", "Сияние"], ["ring", "Златен пръстен"], ["sparkles", "Искри"], ["disc", "Кръг"], ["none", "Без"]],
  motion: [["breathe", "Диша"], ["bounce", "Подскача"], ["float", "Носи се"], ["none", "Неподвижен"]],
};
export const DOT_DEFAULT = { shape: "round", color: "#7a1f2b", eyes: "sparkle", mouth: "smile", glasses: "none", acc: "bowtie", hat: "none", bg: "glow", motion: "breathe" };
const ok = (k, v) => DOT_OPTS[k].some((o) => o[0] === v);
export function cleanLook(l) {
  const o = { ...DOT_DEFAULT };
  if (l && typeof l === "object") for (const k of Object.keys(DOT_OPTS)) if (ok(k, l[k])) o[k] = l[k];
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
  return o;
}

function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  const c = (v) => Math.max(0, Math.min(255, Math.round(v + (amt > 0 ? (255 - v) * amt : v * amt))));
  return "#" + [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => c(v).toString(16).padStart(2, "0")).join("");
}
const light = (hex) => { const n = parseInt(hex.slice(1), 16); return ((n >> 16) & 255) * 0.299 + ((n >> 8) & 255) * 0.587 + (n & 255) * 0.114 > 170; };

/* тяло: път + къде са очите (y) и колко е широко лицето */
const BODY = {
  round: { d: "M60 24a40 40 0 1 1 0 80a40 40 0 1 1 0-80Z", ey: 60, top: 24 },
  drop: { d: "M60 16C74 34 100 52 100 74a40 40 0 0 1-80 0C20 52 46 34 60 16Z", ey: 70, top: 22 },
  cube: { d: "M44 26h32a22 22 0 0 1 22 22v32a22 22 0 0 1-22 22H44a22 22 0 0 1-22-22V48a22 22 0 0 1 22-22Z", ey: 60, top: 26 },
  egg: { d: "M60 22c22 0 36 26 36 46c0 22-16 38-36 38S24 90 24 68c0-20 14-46 36-46Z", ey: 64, top: 22 },
  cloud: { d: "M36 100a20 20 0 0 1-6-39a26 26 0 0 1 46-17a22 22 0 0 1 28 27a16 16 0 0 1-8 29Z", ey: 70, top: 32 },
  star: { d: "M60 18l11 25l27 3l-20 18l6 27l-24-14l-24 14l6-27l-20-18l27-3Z", ey: 64, top: 22, round: 9 },
  heart: { d: "M60 102C24 80 16 56 28 40c10-13 26-10 32 2c6-12 22-15 32-2c12 16 4 40-32 62Z", ey: 60, top: 32 },
  hex: { d: "M60 20l36 21v42l-36 21l-36-21V41Z", ey: 62, top: 22, round: 8 },
  house: { d: "M60 22l40 34v42a6 6 0 0 1-6 6H26a6 6 0 0 1-6-6V56Z", ey: 72, top: 24, round: 6 },
  blob: { d: "M62 22c20 0 38 14 38 36c0 26-10 46-40 46c-26 0-40-16-40-40c0-26 18-42 42-42Z", ey: 62, top: 24 },
};

function Eyes({ t, y, ink, col }) {
  const L = 46, R = 74;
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
    case "tongue": return <g><path d={`M52 ${m - 1}q8 7 16 0`} stroke={ink} strokeWidth="3" fill="none" strokeLinecap="round" /><path d={`M57 ${m + 2}h6v3a3 3 0 0 1-6 0Z`} fill="#fb7185" /></g>;
    default: return null;
  }
}
function Glasses({ t, y }) {
  const fr = "#1f2937", L = 46, R = 74;
  switch (t) {
    case "round": return <g fill="rgba(255,255,255,.18)" stroke={fr} strokeWidth="2.6"><circle cx={L} cy={y} r="10" /><circle cx={R} cy={y} r="10" /><path d={`M56 ${y}h8`} fill="none" /></g>;
    case "square": return <g fill="rgba(255,255,255,.18)" stroke={fr} strokeWidth="2.6"><rect x={L - 10} y={y - 8} width="20" height="16" rx="3" /><rect x={R - 10} y={y - 8} width="20" height="16" rx="3" /><path d={`M56 ${y}h8`} fill="none" /></g>;
    case "sun": return <g stroke={fr} strokeWidth="2.4"><path d={`M${L - 11} ${y - 7}h22v6a10 10 0 0 1-22 0Z`} fill="#111" /><path d={`M${R - 11} ${y - 7}h22v6a10 10 0 0 1-22 0Z`} fill="#111" /><path d={`M56 ${y - 5}h8`} fill="none" /><path d={`M${L - 8} ${y - 4}l5 0`} stroke="#fff" strokeOpacity=".5" /></g>;
    case "aviator": return <g stroke="#a16207" strokeWidth="2" fill="rgba(56,189,248,.35)"><path d={`M${L - 11} ${y - 7}h22c0 10-4 15-11 15s-11-5-11-15Z`} /><path d={`M${R - 11} ${y - 7}h22c0 10-4 15-11 15s-11-5-11-15Z`} /><path d={`M56 ${y - 6}h8`} fill="none" /></g>;
    case "cat": return <g fill="rgba(255,255,255,.15)" stroke="#be185d" strokeWidth="2.6"><path d={`M${L - 12} ${y - 9}l20 3c2 8-3 14-10 14s-11-6-10-17Z`} /><path d={`M${R + 12} ${y - 9}l-20 3c-2 8 3 14 10 14s11-6 10-17Z`} /><path d={`M57 ${y - 4}h6`} fill="none" /></g>;
    case "monocle": return <g stroke="#c9a227" strokeWidth="2.6" fill="rgba(255,255,255,.2)"><circle cx={R} cy={y} r="10.5" /><path d={`M${R + 7} ${y + 8}q6 14-2 30`} fill="none" strokeWidth="1.4" /></g>;
    case "party": return <g stroke="#7c3aed" strokeWidth="2" fill="#f0abfc" fillOpacity=".55"><path d={`M${L} ${y - 11}l3 7l8 1l-6 5l2 8l-7-4l-7 4l2-8l-6-5l8-1Z`} /><path d={`M${R} ${y - 11}l3 7l8 1l-6 5l2 8l-7-4l-7 4l2-8l-6-5l8-1Z`} /></g>;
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
    case "sprout": return <g><path d={`M60 ${y + 2}v-16`} stroke="#15803d" strokeWidth="3" strokeLinecap="round" /><path d={`M60 ${y - 10}c-12-2-16-10-14-14c8 0 14 6 14 14Z`} fill="#22c55e" /><path d={`M60 ${y - 12}c10-4 16-2 18 2c-6 6-14 6-18-2Z`} fill="#4ade80" /></g>;
    default: return null;
  }
}

export default function DotChar({ look, size = 48, busy, paused, title, className }) {
  const L = cleanLook(look);
  const id = useId().replace(/[^a-zA-Z0-9]/g, "");
  const B = BODY[L.shape] || BODY.round;
  const ink = light(L.color) ? "#1f2937" : "#fff";
  const eyeInk = L.eyes === "sparkle" || L.eyes === "anime" ? "#111" : ink;
  const eyes = paused ? "sleepy" : L.eyes;
  const mot = paused || L.motion === "none" ? "" : " dc-" + L.motion;
  return (
    <svg className={"dot-char" + mot + (busy ? " dc-busy" : "") + (className ? " " + className : "")} width={size} height={size} viewBox="0 0 120 120" role={title ? "img" : undefined} aria-hidden={title ? undefined : "true"} aria-label={title || undefined}>
      <defs>
        <radialGradient id={"g" + id} cx="38%" cy="30%" r="80%"><stop offset="0" stopColor={shade(L.color, 0.42)} /><stop offset=".55" stopColor={L.color} /><stop offset="1" stopColor={shade(L.color, -0.35)} /></radialGradient>
        <radialGradient id={"h" + id} cx="50%" cy="50%" r="50%"><stop offset="0" stopColor={shade(L.color, 0.3)} stopOpacity=".55" /><stop offset="1" stopColor={L.color} stopOpacity="0" /></radialGradient>
      </defs>
      {L.bg === "glow" ? <circle cx="60" cy="64" r="58" fill={`url(#h${id})`} /> : null}
      {L.bg === "disc" ? <circle cx="60" cy="62" r="57" fill={shade(L.color, 0.82)} /> : null}
      {L.bg === "ring" ? <circle cx="60" cy="62" r="55" fill="none" stroke="#c9a227" strokeWidth="3" /> : null}
      {L.bg === "sparkles" ? <g fill="#fbbf24">{[[14, 22, 1], [104, 30, .8], [100, 100, 1.1], [18, 96, .7], [60, 6, .6]].map(([x, y, s], i) => <path key={i} transform={`translate(${x} ${y}) scale(${s})`} d="M0-7l2 5l5 2l-5 2l-2 5l-2-5l-5-2l5-2Z" />)}</g> : null}
      <g className="dc-body">
        <path d={B.d} fill={`url(#g${id})`} stroke={B.round ? `url(#g${id})` : "none"} strokeWidth={B.round || 0} strokeLinejoin="round" />
        <path d={B.d} fill="none" stroke="#000" strokeOpacity=".12" strokeWidth="1.2" strokeLinejoin="round" />
        {L.acc === "headphones" ? null : <Acc t={L.acc} y={B.ey} col={L.color} />}
        <g className="dc-eyes"><Eyes t={eyes} y={B.ey} ink={eyeInk} col={L.color} /></g>
        <Mouth t={L.mouth} y={B.ey} ink={ink} />
        <Glasses t={L.glasses} y={B.ey} />
        {L.acc === "headphones" ? <Acc t="headphones" y={B.ey} col={L.color} /> : null}
        <Hat t={L.hat} top={B.top} />
      </g>
      {busy ? <circle className="dc-ring" cx="60" cy="62" r="56" fill="none" stroke="#c9a227" strokeWidth="3" strokeDasharray="60 300" strokeLinecap="round" /> : null}
    </svg>
  );
}
