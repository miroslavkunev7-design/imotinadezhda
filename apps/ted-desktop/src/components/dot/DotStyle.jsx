import React, { useState } from "react";
import Icon from "../Icon.jsx";
import DotChar, { DOT_OPTS, cleanLook, randomLook } from "./DotChar.jsx";

// Външен вид на Дот: голям преглед + категории (Форма, Цвят, Очи, Уста, Очила, Аксесоари, Шапка, Фон, Движение)
// и „Изненадай ме“. Всяка опция е с малък преглед на самия герой.
const CATS = [["shape", "Форма"], ["color", "Цвят"], ["eyes", "Очи"], ["mouth", "Уста"], ["glasses", "Очила"], ["acc", "Аксесоари"], ["hat", "Шапка"], ["bg", "Фон"], ["motion", "Движение"]];

export default function DotStyle({ look, onChange, name }) {
  const L = cleanLook(look);
  const [cat, setCat] = useState("shape");
  const put = (k, v) => onChange({ ...L, [k]: v });
  return (
    <div className="ds" data-testid="dot-style">
      <div className="ds-prev">
        <DotChar look={L} size={132} title={"Как изглежда " + (name || "Дот")} />
        <button type="button" className="b sm" onClick={() => onChange(cleanLook(randomLook()))} data-testid="dot-random"><Icon n="sparkle" />Изненадай ме</button>
      </div>
      <div className="ds-cats" role="tablist" aria-label="Външен вид">
        {CATS.map(([k, t]) => <button key={k} type="button" role="tab" aria-selected={cat === k} className={cat === k ? "on" : ""} onClick={() => setCat(k)} data-testid={"ds-cat-" + k}>{t}</button>)}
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
