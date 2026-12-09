import React from "react";
import Icon from "../Icon.jsx";

// Home suggestions (0.1.13.5, артефактът „Тед – нова подредба“): Чат – Намери имот · Прегледай досие · Напиши обява ·
// Справка за клиент; Работа – Създай файл › · Проучи и планирай › · Автоматизирай ›. A suggestion only fills the
// composer or opens a small menu – nothing is sent.
export function HomeChips({ items, phone }) {
  return (
    <div className={"chips home-chips sugg" + (phone ? " ph" : "")} data-testid="home-chips" aria-label="Предложения">
      {items.map(([t, fn, menu]) => <button key={t} className="chip chip-s" onClick={fn} aria-haspopup={menu ? "menu" : undefined}>{t}</button>)}
    </div>
  );
}

// Plugin rows under the composer in „Работа“ (ChatGPT Work, ref 01): icon, name, one line, status or „Свържи“.
export function HomePlugins({ rows }) {
  return (
    <div className="home-plugins" data-testid="home-plugins" aria-label="Свързани услуги">
      {rows.map((r) => (
        <div className="hp-row" key={r.id}>
          <span className="hp-ic"><Icon n={r.icon} /></span>
          <b>{r.name}</b>
          <span className="hp-d">{r.desc}</span>
          {r.action ? <button className="lnk hp-a" onClick={r.action.fn}>{r.action.label}</button> : <span className={"status " + r.st}>{r.status}</span>}
        </div>
      ))}
    </div>
  );
}

// Centred greeting: phone – two lines over the house photo („Здравей отново, Мирослав ✨“ / „Какво е на дневен ред?“),
// the composer stays at the bottom; desktop – „С какво да помогна, Мирослав?“, the composer in the middle, suggestions.
// Работа adds the plugin list.
export default function Home({ phone, title, title2, sub, caseBanner, sessNote, composer, chips, plugins, disc }) {
  if (phone) return (
    <div className="home ph cg gx">
      {caseBanner}
      <h1 className="gx-greet"><b>{title}</b>{title2 ? <span>{title2}</span> : null}</h1>
      {sub ? <p className="sub">{sub}</p> : null}
      {sessNote}
    </div>
  );
  return (
    <div className="home cg gx">
      {caseBanner}
      <h1>{title}</h1>
      {sub ? <p className="sub">{sub}</p> : null}
      {composer}
      {plugins}
      {chips}
      {sessNote}
      {disc ? <div className="home-disc">{disc}</div> : null}
    </div>
  );
}
