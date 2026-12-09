import React, { useEffect, useRef } from "react";
import Icon from "../Icon.jsx";
import ColorIcon from "../ColorIcon.jsx";
import avatar from "../../assets/avatar.webp";
import DotChar from "../dot/DotChar.jsx";

// 0.1.13.4 – the new ChatGPT phone layout (help.openai.com „Using the new experience in the ChatGPT mobile app“):
// a bottom tab bar „Начало“ · „Дот“ (in the middle) · up to two pinned tools · „Още“ (four circles). „Още“ opens tiles;
// „Закачи“ / „Откачи“ on a tile puts it in the bar (at most two, the oldest one is replaced).
export const TOOLS = [
  { v: "projects", icon: "folder", name: "Проекти" },
  { v: "library", icon: "library", name: "Библиотека" },
  { v: "scheduled", icon: "clock", name: "Планирани" },
  { v: "plugins", icon: "plug", name: "Плъгини" },
  { v: "agents", icon: "bot", name: "Агенти" },
];
export const MAX_PINS = 2;
export const DEF_PINS = ["projects"];
const toolOf = (v) => TOOLS.find((t) => t.v === v);

const FourCircles = () => (
  <svg viewBox="0 0 24 24" className="ico" aria-hidden="true"><g fill="none" stroke="currentColor" strokeWidth="1.9">
    <circle cx="7" cy="7" r="3.2" /><circle cx="17" cy="7" r="3.2" /><circle cx="7" cy="17" r="3.2" /><circle cx="17" cy="17" r="3.2" /></g></svg>
);

export default function TabBar({ tab, pins, dot, dotBusy, dotNew, onHome, onDot, onTool, onMore, moreOpen }) {
  const shown = (pins || []).map(toolOf).filter(Boolean).slice(0, MAX_PINS);
  return (
    <nav className="tabbar" aria-label="Долна лента" data-testid="tabbar">
      <button className={"tb" + (tab === "home" ? " on" : "")} onClick={onHome} aria-current={tab === "home" ? "page" : undefined} data-testid="tab-home">
        <Icon n="home" /><span>Начало</span>
      </button>
      <button className={"tb tb-dot" + (tab === "dot" ? " on" : "")} onClick={onDot} aria-current={tab === "dot" ? "page" : undefined} data-testid="tab-dot">
        <span className={"tb-dot-av" + (dotBusy ? " busy" : "") + (dot && dot.look ? " char" : "")}>{dot && dot.look ? <DotChar look={dot.look} size={34} paused={!!dot.paused} /> : <img src={avatar} alt="" />}{dotNew ? <i className="tb-new" aria-label="ново" /> : null}</span><span>{(dot && dot.name) || "Дот"}</span>
      </button>
      {shown.map((t) => (
        <button key={t.v} className={"tb" + (tab === t.v ? " on" : "")} onClick={() => onTool(t.v)} aria-current={tab === t.v ? "page" : undefined} data-testid={"tab-" + t.v}>
          <ColorIcon n={t.icon} /><span>{t.name}</span>
        </button>
      ))}
      <button className={"tb" + (moreOpen ? " on" : "")} onClick={onMore} aria-haspopup="dialog" aria-expanded={!!moreOpen} data-testid="tab-more">
        <FourCircles /><span>Още</span>
      </button>
    </nav>
  );
}

// „Още“: the tools as tiles + Настройки / Персонализиране. A tile opens its page; the pin button pins or unpins it.
export function MoreSheet({ pins, onOpen, onPin, onSettings, onPersonal, onClose }) {
  const ref = useRef(null);
  useEffect(() => {
    const first = ref.current && ref.current.querySelector("button");
    if (first) first.focus();
    const k = (e) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", k);
    return () => document.removeEventListener("keydown", k);
  }, []);
  return (
    <div className="more-back" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="more-sheet" ref={ref} role="dialog" aria-label="Още" data-testid="more-sheet">
        <div className="more-grab" aria-hidden="true" />
        <div className="more-h"><b>Още</b><button className="ib" onClick={onClose} aria-label="Затвори"><Icon n="x" /></button></div>
        <div className="more-grid">
          {TOOLS.map((t) => {
            const on = (pins || []).includes(t.v);
            return (
              <div className="more-tile" key={t.v}>
                <button className="mt-open" onClick={() => onOpen(t.v)} data-testid={"more-" + t.v}><ColorIcon n={t.icon} /><span>{t.name}</span></button>
                <button className={"mt-pin" + (on ? " on" : "")} onClick={() => onPin(t.v)} aria-pressed={on} aria-label={(on ? "Откачи " : "Закачи ") + t.name + (on ? " от лентата" : " в лентата")} title={on ? "Откачи от лентата" : "Закачи в лентата"}><Icon n="pin" /></button>
              </div>
            );
          })}
          <div className="more-tile"><button className="mt-open" onClick={onPersonal}><ColorIcon n="sliders" /><span>Персонализиране</span></button></div>
          <div className="more-tile"><button className="mt-open" onClick={onSettings} data-testid="more-settings"><Icon n="gear" /><span>Настройки</span></button></div>
        </div>
        <p className="more-note">Закачете до {MAX_PINS} инструмента в долната лента с <Icon n="pin" cls="sm14" />.</p>
      </div>
    </div>
  );
}
