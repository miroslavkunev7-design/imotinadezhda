import React, { useState } from "react";
import Icon from "./Icon.jsx";
import { safeHref } from "../lib/md.js";

// 0.1.13.5 „Карти на плана“: когато Тед отговори с план, чеклист, напредък или обобщение с числа, отговорът се показва
// като богата карта (като в ChatGPT). Два входа, и двата се обработват в Md.jsx върху дървото на src/lib/md.js:
//  1) изричен блок ```ted-ui (или ```ted-plan) с JSON – строго проверен; невалиден → обикновен блок с код;
//  2) автоматично от обикновен Markdown – заглавие + чеклист, „### Етап N — …“ раздели, „**Етикет:** стойност“ редове.
// Нищо не се измисля: картата показва само текста на отговора (броим само отметките, които са в него).
// Чисти функции (тествани в tests/unit/plan-cards.test.js) + компонентите; линковете минават през ExtLink на Md.jsx.

export const PLAN_LANGS = new Set(["ted-ui", "ted-plan"]);
export const MAX_ITEMS = 40;
const MAX_STAGES = 12;
const MAX_STATS = 12;

/* ============================== JSON блок ============================== */
const txt = (v) => [{ t: "text", v }];
function str(v, max, { optional = false, num = false } = {}) {
  if (v == null && optional) return { ok: true, v: null };
  if (num && typeof v === "number" && Number.isFinite(v)) v = String(v);
  if (typeof v !== "string") return { ok: false };
  const s = v.replace(/\s+/g, " ").trim();
  if (!s) return optional ? { ok: true, v: null } : { ok: false };
  if (s.length > max) return { ok: false };
  return { ok: true, v: s };
}
const isObj = (o) => !!o && typeof o === "object" && !Array.isArray(o);
const optBool = (v) => v === undefined || v === null || typeof v === "boolean";

function jsonItems(arr, min = 1) {
  if (!Array.isArray(arr) || arr.length < min || arr.length > MAX_ITEMS) return null;
  const out = [];
  for (const it of arr) {
    if (!isObj(it)) return null;
    const t = str(it.t, 300);
    if (!t.ok || !optBool(it.done)) return null;
    out.push({ c: txt(t.v), done: it.done === true });
  }
  return out;
}

// The JSON of a ```ted-ui block → a card model, or null (then Md.jsx shows the block as code). Strict: wrong types,
// too long texts, too many items, a non-https button address → null.
export function planFromJson(code) {
  if (typeof code !== "string" || code.length > 20_000) return null;
  let o;
  try { o = JSON.parse(code); } catch { return null; }
  if (!isObj(o)) return null;
  const title = str(o.title, 160, { optional: o.type === "stages" });
  if (!title.ok) return null;
  const T = title.v ? txt(title.v) : null;
  if (o.type === "progress") {
    const items = jsonItems(o.items);
    const label = str(o.label, 40, { optional: true });
    if (!items || !label.ok) return null;
    return { kind: "progress", title: T, label: label.v, items };
  }
  if (o.type === "stages") {
    if (!Array.isArray(o.stages) || !o.stages.length || o.stages.length > MAX_STAGES) return null;
    const stages = [];
    for (const s of o.stages) {
      if (!isObj(s)) return null;
      const t = str(s.t, 160);
      const items = jsonItems(s.items == null ? [] : s.items, 0);
      if (!t.ok || !items || !optBool(s.done)) return null;
      // A stage without items can carry its own „done“; with items it is done when every item is.
      stages.push({ title: txt(t.v), items, done: items.length ? undefined : s.done === true });
    }
    return { kind: "stages", title: T, stages };
  }
  if (o.type === "stats") {
    if (!Array.isArray(o.stats) || !o.stats.length || o.stats.length > MAX_STATS) return null;
    const stats = [];
    for (const s of o.stats) {
      if (!isObj(s)) return null;
      const k = str(s.k, 60), v = str(s.v, 120, { num: true });
      if (!k.ok || !v.ok || !optBool(s.good)) return null;
      stats.push({ k: txt(k.v), v: txt(v.v), good: s.good === true });
    }
    let button = null;
    if (o.button != null) {
      if (!isObj(o.button)) return null;
      const t = str(o.button.t, 60);
      if (!t.ok || !isHttps(o.button.href)) return null;
      button = { t: t.v, href: o.button.href };
    }
    const foot = str(o.foot, 240, { optional: true });
    if (!foot.ok) return null;
    return { kind: "stats", title: T, stats, button, foot: foot.v };
  }
  return null;
}

// A button/link address of a card: only https (the app's own rule – lib/md.js safeHref, without mailto:).
export const isHttps = (href) => typeof href === "string" && /^https:\/\//i.test(href) && safeHref(href);

/* ============================== Markdown ============================== */
const DONE_MARK = /^\s*(✅|☑️|☑|✔️|✔)️?\s*/u;
const OPEN_MARK = /^\s*(⬜|☐|🔲|⏳)️?\s*/u;
const STAGE_RE = /^(Етап|Глава|Стъпка|Фаза|Chapter|Step|Phase)(?![\p{L}\p{N}])/iu;

const plain = (nodes) => (nodes || []).map((n) => (n.t === "text" || n.t === "code" ? n.v : n.t === "br" ? " " : n.c ? plain(n.c) : n.label || "")).join("");
const trimNodes = (nodes) => {
  const a = nodes.slice();
  while (a.length && (a[0].t === "br" || (a[0].t === "text" && !a[0].v.trim()))) a.shift();
  while (a.length && (a[a.length - 1].t === "br" || (a[a.length - 1].t === "text" && !a[a.length - 1].v.trim()))) a.pop();
  return a;
};

// The title of a section: a ##/###/#### heading, or a paragraph that is ONE bold run („**Заглавие**“ / „**Заглавие:**“).
function titleOf(n) {
  if (!n) return null;
  if (n.t === "h" && n.level >= 2 && n.c.length && plain(n.c).trim()) return n.c;
  if (n.t === "p") {
    const c = trimNodes(n.c);
    if (c.length === 1 && c[0].t === "b" && plain(c[0].c).trim() && plain(c[0].c).length <= 160) {
      const inner = c[0].c.slice();
      const last = inner[inner.length - 1];
      if (last && last.t === "text" && /:\s*$/.test(last.v)) inner[inner.length - 1] = { t: "text", v: last.v.replace(/\s*:\s*$/, "") };
      return inner;
    }
  }
  return null;
}

// Strip a leading emoji mark from the first text node of an item's first paragraph.
function stripMark(nodes, re) {
  const a = nodes.slice();
  if (a[0] && a[0].t === "text") a[0] = { t: "text", v: a[0].v.replace(re, "") };
  return trimNodes(a);
}

// A list where EVERY item is a check item (GFM task marker or a leading ✅/☐/⏳ …) → items, else null.
// `streamTail`: the list is the last block of the answer – a half-typed last item („- [“) is left out, so the card
// does not flicker into a plain list while the answer streams.
function checklistOf(n, streamTail) {
  if (!n || n.t !== "list" || !n.items.length || n.items.length > MAX_ITEMS) return null;
  const out = [];
  for (let q = 0; q < n.items.length; q++) {
    const it = n.items[q];
    const first = it.c[0];
    const para = first && first.t === "p" ? first.c : null;
    const rest = para ? it.c.slice(1) : it.c;
    if (it.task != null && para) { out.push({ c: trimNodes(para), done: it.task, rest }); continue; }
    if (para && para[0] && para[0].t === "text") {
      if (DONE_MARK.test(para[0].v)) { out.push({ c: stripMark(para, DONE_MARK), done: true, rest }); continue; }
      const m = OPEN_MARK.exec(para[0].v);
      if (m) { out.push({ c: stripMark(para, OPEN_MARK), done: false, wait: m[1] === "⏳", rest }); continue; }
    }
    if (streamTail && q === n.items.length - 1 && q > 0 && plain(para || []).trim().length <= 3) continue;
    return null;
  }
  return out.length && out.every((x) => plain(x.c).trim()) ? out : null;
}

// „**Етикет:** стойност“ (or „**Етикет**: стойност“) → {k, v} | null.
function statOf(nodes) {
  const c = trimNodes(nodes);
  if (c.length < 2 || c[0].t !== "b") return null;
  let k = c[0].c.slice();
  let v = c.slice(1);
  const lastK = k[k.length - 1];
  if (lastK && lastK.t === "text" && /:\s*$/.test(lastK.v)) k[k.length - 1] = { t: "text", v: lastK.v.replace(/\s*:\s*$/, "") };
  else if (v[0].t === "text" && /^\s*:/.test(v[0].v)) v = [{ t: "text", v: v[0].v.replace(/^\s*:\s*/, "") }, ...v.slice(1)];
  else return null;
  v = trimNodes(v.map((x, i) => (i === 0 && x.t === "text" ? { t: "text", v: x.v.replace(/^\s+/, "") } : x)));
  const kp = plain(k).trim();
  if (!kp || kp.length > 60 || !v.length || !plain(v).trim() || plain(v).length > 160) return null;
  return { k, v, good: false };
}
function splitBr(nodes) {
  const lines = [[]];
  for (const n of nodes) { if (n.t === "br") lines.push([]); else lines[lines.length - 1].push(n); }
  return lines.filter((l) => plain(l).trim() || l.some((x) => x.t !== "text"));
}
// 3–8 stat lines: one paragraph of „**Етикет:** стойност“ lines or a bullet list of them.
function statsOf(n) {
  let lines = null;
  if (n && n.t === "p") lines = splitBr(n.c);
  else if (n && n.t === "list" && !n.ordered && n.items.every((it) => it.task == null && it.c.length === 1 && it.c[0].t === "p")) lines = n.items.map((it) => it.c[0].c);
  if (!lines || lines.length < 3 || lines.length > 8) return null;
  const stats = lines.map(statOf);
  return stats.every(Boolean) ? stats : null;
}
// A paragraph that is only one link → the card's button (only an https link).
function buttonOf(n) {
  if (!n || n.t !== "p") return null;
  const c = trimNodes(n.c);
  if (c.length !== 1 || (c[0].t !== "a" && c[0].t !== "chip") || !isHttps(c[0].href)) return null;
  const t = c[0].t === "a" ? plain(c[0].c).trim() : c[0].label;
  return t && t.length <= 80 ? { t, href: c[0].href } : null;
}

// The top-level blocks of an answer with plan sections replaced by {t:"plan", plan} (Md.jsx draws them as cards).
// Conservative: only a titled checklist, consecutive stage sections or a titled block of 3–8 stat lines change;
// every other block (ordinary lists, tables, code, quotes) stays exactly as it was.
export function detectPlans(tree) {
  if (!Array.isArray(tree)) return [];
  const out = [];
  const N = tree.length;
  const section = (i) => {
    const title = titleOf(tree[i]);
    if (!title) return null;
    const items = checklistOf(tree[i + 1], i + 2 === N);
    return items ? { title, items, next: i + 2 } : null;
  };
  let i = 0;
  while (i < N) {
    const n = tree[i];
    if (n && n.t === "code" && PLAN_LANGS.has(String(n.lang || "").toLowerCase())) {
      const plan = planFromJson(n.code);
      out.push(plan ? { t: "plan", plan } : n);
      i++; continue;
    }
    const s = section(i);
    if (s && STAGE_RE.test(plain(s.title).trim())) {
      const stages = [{ title: s.title, items: s.items }];
      let j = s.next;
      while (j < N && stages.length < MAX_STAGES) {
        let k = j;
        while (k < N && tree[k].t === "hr") k++;
        const t = section(k);
        if (!t || !STAGE_RE.test(plain(t.title).trim())) break;
        stages.push({ title: t.title, items: t.items });
        j = t.next;
      }
      if (stages.length >= 2) {
        // A heading right above the first stage (one level higher) is the card's title.
        let title = null;
        const prev = out[out.length - 1];
        const lv = tree[i].t === "h" ? tree[i].level : 5;
        if (prev && prev.t === "h" && prev.level < lv && prev === tree[i - 1]) { title = prev.c; out.pop(); }
        out.push({ t: "plan", plan: { kind: "stages", title, stages } });
        i = j; continue;
      }
    }
    if (s) { out.push({ t: "plan", plan: { kind: "progress", title: s.title, label: null, items: s.items } }); i = s.next; continue; }
    const title = n && n.t === "h" && n.level >= 2 ? n.c : null;
    const stats = title ? statsOf(tree[i + 1]) : null;
    if (stats) {
      const button = buttonOf(tree[i + 2]);
      out.push({ t: "plan", plan: { kind: "stats", title, stats, button, foot: null } });
      i += button ? 3 : 2; continue;
    }
    out.push(n); i++;
  }
  return out;
}

// done / total of a list of items; a stage without items uses its own „done“ (JSON only).
export function tally(items) {
  const total = items.length;
  const done = items.filter((x) => x.done).length;
  return { done, total, pct: total ? Math.round((done / total) * 100) : 0 };
}
const stageDone = (s) => (s.items.length ? s.items.every((x) => x.done) : s.done === true);

// „Етап 2 — Огледи“ → eyebrow „Етап 2“ + „Огледи“ (only when the title starts with plain text and has a separator).
export function splitEyebrow(nodes) {
  if (!Array.isArray(nodes) || !nodes.length || nodes[0].t !== "text") return { eyebrow: "", rest: nodes || [] };
  const m = /^\s*((?:Етап|Глава|Стъпка|Фаза|Chapter|Step|Phase)\s*[\p{N}IVXivx]{1,4}\.?)\s*[—–:\-]\s*(?=\S)/iu.exec(nodes[0].v);
  if (!m) return { eyebrow: "", rest: nodes };
  return { eyebrow: m[1], rest: [{ t: "text", v: nodes[0].v.slice(m[0].length) }, ...nodes.slice(1)] };
}

/* ============================== компоненти ============================== */
function Bar({ pct, label }) {
  return (
    <div className="pc-bar" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
      <i style={{ width: pct + "%" }} />
    </div>
  );
}

function Items({ items, R }) {
  return (
    <ul className="pc-items">
      {items.map((it, q) => (
        <li key={q} className={it.done ? "pc-on" : it.wait ? "pc-wait" : undefined}>
          <span className="pc-dot" role="img" aria-label={it.done ? "изпълнено" : it.wait ? "в процес" : "предстои"}>
            {it.done ? <Icon n="check" /> : null}
          </span>
          <div className="pc-it">{R.inline(it.c, "pi" + q)}{it.rest && it.rest.length ? R.blocks(it.rest, "pr" + q) : null}</div>
        </li>
      ))}
    </ul>
  );
}

function Title({ nodes, R, k }) {
  if (!nodes) return null;
  const { eyebrow, rest } = splitEyebrow(nodes);
  return (
    <div className="pc-head">
      {eyebrow ? <span className="pc-eye">{eyebrow}</span> : null}
      <div className="pc-title" role="heading" aria-level={4}>{R.inline(rest, k)}</div>
    </div>
  );
}

function Progress({ plan, R }) {
  const { done, total, pct } = tally(plan.items);
  return (
    <>
      <Title nodes={plan.title} R={R} k="pt" />
      <div className="pc-score">
        <b className={"pc-frac" + (done === total ? " pc-full" : "")}>{done}/{total}</b>
        <span className="pc-pct">{pct}% {plan.label || "изпълнени"}</span>
      </div>
      <Bar pct={pct} label={"Напредък: " + done + " от " + total} />
      <Items items={plan.items} R={R} />
    </>
  );
}

function Stage({ s, q, open, onToggle, R }) {
  const { done, total } = tally(s.items);
  const full = stageDone(s);
  const { eyebrow, rest } = splitEyebrow(s.title);
  const id = "pcs-" + q + "-" + R.uid;
  return (
    <div className={"pc-stage" + (open ? " pc-open" : "") + (full ? " pc-full" : "")} data-testid="plan-stage">
      <button type="button" className="pc-row" aria-expanded={open} aria-controls={total ? id : undefined} onClick={onToggle} disabled={!total}>
        <span className="pc-rt">{eyebrow ? <span className="pc-eye">{eyebrow}</span> : null}<span className="pc-rn">{R.inline(rest, "st" + q)}</span></span>
        <b className={"pc-frac pc-sm" + (full ? " pc-full" : done ? " pc-part" : " pc-zero")}>{total ? done + "/" + total : full ? "✓" : "—"}</b>
        {total ? <span className="pc-chev" aria-hidden="true"><Icon n="chev" /></span> : null}
      </button>
      {open && total ? <div className="pc-panel" id={id}><Items items={s.items} R={R} /></div> : null}
    </div>
  );
}

function Stages({ plan, R }) {
  const first = plan.stages.findIndex((s) => !stageDone(s));
  const [open, setOpen] = useState(() => new Set(first >= 0 ? [first] : []));
  const all = plan.stages.flatMap((s) => s.items);
  const { done, total, pct } = tally(all);
  const fin = plan.stages.filter(stageDone).length;
  const toggle = (q) => setOpen((o) => { const n = new Set(o); if (n.has(q)) n.delete(q); else n.add(q); return n; });
  return (
    <>
      <Title nodes={plan.title} R={R} k="sg" />
      <div className="pc-score">
        <b className={"pc-frac" + (fin === plan.stages.length ? " pc-full" : "")}>{fin}/{plan.stages.length}</b>
        <span className="pc-pct">{plan.stages.length === 1 ? "етап завършен" : "етапа завършени"}{total ? " · " + done + "/" + total + " задачи" : ""}</span>
      </div>
      {total ? <Bar pct={pct} label={"Напредък: " + done + " от " + total + " задачи"} /> : null}
      <div className="pc-stages">
        {plan.stages.map((s, q) => <Stage key={q} s={s} q={q} open={open.has(q)} onToggle={() => toggle(q)} R={R} />)}
      </div>
    </>
  );
}

function Stats({ plan, R }) {
  const { Link } = R;
  return (
    <>
      <Title nodes={plan.title} R={R} k="ss" />
      <dl className="pc-stats">
        {plan.stats.map((s, q) => (
          <div key={q} className="pc-stat">
            <dt>{R.inline(s.k, "sk" + q)}</dt>
            <dd className={s.good ? "pc-good" : undefined}>{R.inline(s.v, "sv" + q)}</dd>
          </div>
        ))}
      </dl>
      {plan.button && isHttps(plan.button.href) ? (
        <Link className="pc-btn" href={plan.button.href} title={plan.button.href}>
          <Icon n={/видео|video|клип/i.test(plan.button.t) ? "play" : "external"} /><span>{plan.button.t}</span>
        </Link>
      ) : null}
      {plan.foot ? <p className="pc-foot">{plan.foot}</p> : null}
    </>
  );
}

let seq = 0;
// R = {inline(nodes, key), blocks(nodes, key), Link} from Md.jsx (the same safe rendering as the rest of the answer).
export function PlanCard({ plan, inline, blocks, Link }) {
  const [uid] = useState(() => String(++seq));
  const R = { inline, blocks, Link, uid };
  const Body = plan.kind === "progress" ? Progress : plan.kind === "stages" ? Stages : plan.kind === "stats" ? Stats : null;
  if (!Body) return null;
  return (
    <section className={"plan-card pc-" + plan.kind} data-testid="plan-card" data-kind={plan.kind}>
      <Body plan={plan} R={R} />
    </section>
  );
}

export default PlanCard;
