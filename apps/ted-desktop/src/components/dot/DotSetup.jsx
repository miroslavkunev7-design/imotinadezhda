import React, { useState } from "react";
import Icon from "../Icon.jsx";
import { Emo } from "../ColorIcon.jsx";
import DotChar, { DOT_DEFAULT, cleanLook } from "./DotChar.jsx";
import DotStyle from "./DotStyle.jsx";

// Създаване на Дот – като „Create your dot“: 1) запознаване, 2) име и външен вид, 3) плъгини и компютър.
const TR = { а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ж: "zh", з: "z", и: "i", й: "y", к: "k", л: "l", м: "m", н: "n", о: "o", п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f", х: "h", ц: "ts", ч: "ch", ш: "sh", щ: "sht", ъ: "a", ь: "y", ю: "yu", я: "ya" };
export const slug = (s) => String(s || "").toLowerCase().split("").map((ch) => (TR[ch] != null ? TR[ch] : ch)).join("").replace(/[^a-z0-9]+/g, "").slice(0, 20);
export const handleOf = (owner, name) => "@" + ([slug(owner), slug(name) || "dot"].filter(Boolean).join("-") || "dot");

export default function DotSetup({ owner, onDone, onPlugins }) {
  const [step, setStep] = useState(0);
  const [name, setName] = useState("Дот");
  const [look, setLook] = useState(DOT_DEFAULT);
  const [timezone, setTimezone] = useState("Europe/Sofia");
  const [goals, setGoals] = useState("клиенти, огледи, имейли");
  const [connectors, setConnectors] = useState("gmail, calendar, crm");
  const [boundaries, setBoundaries] = useState("питай преди изпращане, плащане и изтриване");
  const nm = name.trim() || "Дот";
  return (
    <div className="page dot-setup"><div className="page-in" data-testid="dot-setup">
      <div className="dsu-steps" aria-hidden="true">{[0, 1, 2].map((i) => <i key={i} className={i <= step ? "on" : ""} />)}</div>
      {step === 0 ? (
        <div className="dsu-card">
          <DotChar look={look} size={150} />
          <h1>Запознайте се с Дот</h1>
          <p className="dsu-lead">Вашият постоянен агент в Тед. Следи задачите между разговорите, сам решава кога да продължи и се връща с резултат или с въпрос, когато трябва ваше решение.</p>
          <ul className="dsu-list">
            <li><Icon n="clock" />Работи по няколко неща наведнъж – огледи, клиенти, имоти, поща</li>
            <li><Icon n="monitor" />Има свой компютър и браузър в облака – отваря сайтове, попълва, търси</li>
            <li><Icon n="shield" />Пита преди да изпрати, плати, публикува или изтрие нещо</li>
            <li><Icon n="sparkle" />Изберете му име и външен вид – можете да ги смените по всяко време</li>
          </ul>
          <button className="b wine big" onClick={() => setStep(1)} data-testid="dsu-start">Започни</button>
        </div>
      ) : step === 1 ? (
        <div className="dsu-card wide">
          <h2>Име и външен вид</h2>
          <label className="dsu-name"><span>Име</span>
            <input className="inp" value={name} maxLength={24} onChange={(e) => setName(e.target.value)} data-testid="dsu-name" />
            <small>Адрес: {handleOf(owner, nm)}</small>
          </label>
          <DotStyle look={look} onChange={setLook} name={nm} />
          <label className="dsu-name"><span>Часова зона</span>
            <input className="inp" value={timezone} maxLength={64} onChange={(e) => setTimezone(e.target.value)} data-testid="dsu-timezone" />
          </label>
          <div className="dsu-nav"><button className="b ghost" onClick={() => setStep(0)}>Назад</button><button className="b wine" onClick={() => setStep(2)} data-testid="dsu-next">Напред</button></div>
        </div>
      ) : (
        <div className="dsu-card">
          <DotChar look={look} size={110} />
          <h2>Какво може да ползва {nm}</h2>
          <button className="dot-row" onClick={onPlugins}><Emo n="plug" /><span className="tx"><b>Плъгини</b><small>Поща, календар, CRM, документи – свържете ги сега или по-късно</small></span><Icon n="chevR" /></button>
          <div className="dot-row"><Emo n="monitor" /><span className="tx"><b>Облачен компютър</b><small>Готов е – {nm} има свой браузър на сървъра на сайта. Влизане в сайтове – само през частна форма или като поемете управлението.</small></span><Icon n="check" /></div>
          <div className="dot-row"><Emo n="sliders" /><span className="tx"><b>Памет</b><small>{nm} ползва паметта на Тед и инструкциите ви от „Персонализиране“</small></span><Icon n="check" /></div>
          <label className="dsu-name"><span>Цели</span>
            <input className="inp" value={goals} maxLength={400} onChange={(e) => setGoals(e.target.value)} data-testid="dsu-goals" />
          </label>
          <label className="dsu-name"><span>Конектори</span>
            <input className="inp" value={connectors} maxLength={400} onChange={(e) => setConnectors(e.target.value)} data-testid="dsu-connectors" />
          </label>
          <label className="dsu-name"><span>Граници и автономност</span>
            <input className="inp" value={boundaries} maxLength={400} onChange={(e) => setBoundaries(e.target.value)} data-testid="dsu-boundaries" />
          </label>
          <div className="dsu-nav"><button className="b ghost" onClick={() => setStep(1)}>Назад</button>
            <button className="b wine" onClick={() => onDone({ name: nm, look: cleanLook(look), handle: handleOf(owner, nm), timezone, goals, connectors, boundaries })} data-testid="dsu-create">Създай {nm}</button></div>
        </div>
      )}
    </div></div>
  );
}
