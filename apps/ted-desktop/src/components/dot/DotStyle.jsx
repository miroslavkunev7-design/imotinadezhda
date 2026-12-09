import React, { useRef, useState } from "react";
import Icon from "../Icon.jsx";
import DotChar, { DOT_OPTS, cleanLook, randomLook } from "./DotChar.jsx";

// Външен вид на Дот като в ChatGPT dots: вид (Герой · Пръстен · Любимец), форма, цвят, очи, очила, аксесоари – и повече
// (уста, шапка, стил, фон, движение). „Изненадай ме“. Всяка опция е с малък преглед на самия герой.
const CATS = [["kind", "Вид"], ["shape", "Форма"], ["pet", "Любимец"], ["color", "Цвят"], ["eyes", "Очи"], ["glasses", "Очила"], ["acc", "Аксесоари"], ["mouth", "Уста"], ["hat", "Шапка"], ["finish", "Стил"], ["bg", "Фон"], ["motion", "Движение"]];
const FACE = ["eyes", "glasses", "acc", "mouth", "hat"];
const shown = (k, L) => (k === "shape" ? L.kind === "char" : k === "pet" ? L.kind === "pet" : L.kind === "ring" ? !FACE.includes(k) : true);

export default function DotStyle({ look, onChange, name }) {
  const L = cleanLook(look);
  const [cat0, setCat] = useState("kind");
  const put = (k, v) => onChange({ ...L, [k]: v });
  // „Реалистичен“ – превключвател върху прегледа; помни последния нереалистичен стил (по подразбиране „Обемен“)
  const prevFin = useRef(L.finish !== "real" ? L.finish : "soft");
  if (L.finish !== "real") prevFin.current = L.finish;
  const isReal = L.finish === "real";
  const cats = CATS.filter(([k]) => shown(k, L));
  const cat = cats.some((c) => c[0] === cat0) ? cat0 : "kind";
  return (
    <div className="ds" data-testid="dot-style">
      <div className="ds-prev">
        <DotChar look={L} size={132} title={"Как изглежда " + (name || "Дот")} />
        <div className="ds-prev-acts">
          <button type="button" className={"ds-real" + (isReal ? " on" : "")} aria-pressed={isReal} onClick={() => put("finish", isReal ? prevFin.current || "soft" : "real")} title={isReal ? "Върни към " + ((DOT_OPTS.finish.find((f) => f[0] === prevFin.current) || [])[1] || "Обемен") : "Направи героя реалистичен и рендериран"} data-testid="ds-real-toggle">
            <svg className="ds-real-ic" viewBox="0 0 20 20" aria-hidden="true"><path d="M10 1.5l1.9 5.6l5.6 1.9l-5.6 1.9L10 16.5l-1.9-5.6L2.5 9l5.6-1.9Z" /><path d="M16 13l.8 2.2l2.2.8l-2.2.8L16 19l-.8-2.2l-2.2-.8l2.2-.8Z" /></svg>
            <span>Реалистичен</span><i className="ds-real-sw" aria-hidden="true" />
          </button>
          <button type="button" className="b sm" onClick={() => onChange(cleanLook(randomLook()))} data-testid="dot-random"><Icon n="sparkle" />Изненадай ме</button>
        </div>
      </div>
      <div className="ds-cats" role="tablist" aria-label="Външен вид">
        {cats.map(([k, t]) => <button key={k} type="button" role="tab" aria-selected={cat === k} className={cat === k ? "on" : ""} onClick={() => setCat(k)} data-testid={"ds-cat-" + k}>{t}</button>)}
      </div>
      <div className={"ds-grid" + (cat === "color" ? " colors" : "")} role="radiogroup" aria-label={(CATS.find((c) => c[0] === cat) || [])[1]}>
        {DOT_OPTS[cat].map(([v, t]) => (
          <button key={v} type="button" role="radio" aria-checked={L[cat] === v} className={"ds-opt" + (L[cat] === v ? " on" : "")} onClick={() => put(cat, v)} title={t} data-testid={"ds-" + cat + "-" + v.replace("#", "")}>
            {cat === "color" ? <span className="ds-sw" style={{ background: v }} /> : <DotChar look={{ ...L, [cat]: v, motion: "none" }} size={50} />}
            <span className="ds-t">{t}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
