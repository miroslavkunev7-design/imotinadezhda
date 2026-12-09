import React, { useRef } from "react";
import { ted } from "../../bridge.js";
import Icon from "../Icon.jsx";
import { It, Pop } from "../ui.jsx";
import { HINTS } from "../../lib/consts.js";
import { fmtSize } from "../../lib/format.js";

// The composer „+“ menu in ChatGPT's order: Добави снимки и файлове · Последни файлове › · ── · Създай изображение ·
// Мислене · Задълбочено проучване · Търсене в мрежата · Още › · ── · Проекти ›. Submenus open in place („Назад“).
// Hints are optional: the user can always just type.
// compact (the Home screen on a desktop): single-line rows without subtitles (they stay as tooltips), so every root
// item fits between the top bar and the window edge even at 1366×768 / 1280×720 (review).
// 0.1.13.5 – the root level as in the artifact „Тед – нова подредба“: two groups „Добави“ and „Плъгини“, different for
// Чат and Работа. Everything that was here before is still reachable (Мислене, Видео, Нов проект… are under „Още ›“).
export default function PlusMenu({ pop, onClose, phone, sub, setSub, hints, onHint, rgOn, recent, onRecent, a, cases, curCase, onCase, compact, mode }) {
  // ChatGPT keeps the menu on one side of the composer: the side chosen for the root level is reused by every
  // sub-level, and the menu never covers the top bar (Чат | Работа).
  const placed = useRef({ pop: null, side: null });
  if (placed.current.pop !== pop) placed.current = { pop, side: null };
  const topBar = typeof document !== "undefined" ? document.querySelector(".shell .top") : null;
  const minTop = topBar ? Math.round(topBar.getBoundingClientRect().bottom) + 4 : 44;
  const back = <It ci="back" title="Назад" onClick={() => setSub(null)} />;
  let body;
  if (sub === "recent") {
    body = <>
      {back}<div className="hd">Последни файлове<small>от Библиотеката на този компютър</small></div>
      {recent.status === "loading" ? <div className="info pop-info"><i className="spin" /> Зареждам…</div> : null}
      {recent.status === "error" ? <div className="info pop-info">{recent.error}</div> : null}
      {recent.status === "ok" && !recent.items.length ? <div className="info pop-info">Още няма файлове. Тук се появяват снимките и документите, които Тед направи или вие прикачите.</div> : null}
      {(recent.items || []).map((f) => <It key={f.id} ci={f.kind === "image" ? "image" : f.kind === "video" ? "film" : f.kind === "pdf" || f.kind === "docx" || f.kind === "xlsx" || f.kind === "csv" || f.kind === "text" ? "doc" : "file"} title={f.name} sub={[f.kind, f.size ? fmtSize(f.size) : ""].filter(Boolean).join(" · ")} onClick={() => onRecent(f)} />)}
    </>;
  } else if (sub === "more") {
    body = <>
      {back}<div className="hd">Още</div>
      <It ci="bulb" title="Мислене" sub="добавя се като начало на въпроса" check={hints.includes("thinking")} onClick={() => onHint("thinking")} />
      {/* Работа: search and image stay reachable from „+“ (they are in the Чат root). */}
      {mode === "work" ? <>
        <It ci="image" title={HINTS.find((h) => h.id === "image").name + (rgOn ? " ↗" : "")} sub={rgOn ? "в ChatGPT с вашия план – Тед подготвя заявката, отваряте я с бутон" : undefined} check={hints.includes("image")} onClick={() => onHint("image")} />
        <It ci="globe" title="Търсене в мрежата" check={hints.includes("search")} onClick={() => onHint("search")} />
        <It ci="telescope" title="Задълбочено проучване" sub="Получете подробен доклад" check={hints.includes("research")} onClick={() => onHint("research")} />
      </> : null}
      <It ci="palette" title="Canvas" sub="празен документ встрани от чата" onClick={a.canvas} />
      {/* Real GPT has no AI video of its own (docs/CONTRACT.md §9.6): the hint asks GPT for a prompt to open in ChatGPT. */}
      {rgOn
        ? <It ci="film" title="Видео" sub="в ChatGPT (Sora) с вашия план – Тед подготвя заявката, отваряте я с бутон" check={hints.includes("video")} onClick={() => onHint("video")} />
        : <It ci="film" title="Видео на имот" sub={ted.web ? "Отвори CRM за AI разходка от снимките" : "AI разходка от снимките на обявата · платено, с потвърждение"} onClick={a.video} />}
      <It ci="doc" title="Документи от CRM" sub="прикачва се препратка, не файлът" onClick={a.docs} />
      <It ci="house" title="Имот от CRM" sub="търсене в имотите на агенцията" onClick={a.prop} />
      <It ci="folderPlus" title="Нов проект" sub="казус с памет на сървъра на Тед" onClick={a.newCase} />
      <It ci="bot" title="Умения и роли" sub="ролите на Тед и вградените умения" onClick={a.agents} />
      <It ci="plug" title="Свързани услуги" sub="CRM, ChatGPT план, интернет, имейл, календар" onClick={a.plugins} />
    </>;
  } else if (sub === "projects") {
    body = <>
      {back}<div className="hd">Проекти<small>казуси с памет на сървъра на Тед</small></div>
      <It ci="chat" title="Общ разговор" sub="без казус, с дългосрочната памет на Тед" check={!curCase} onClick={() => onCase(null)} />
      {cases.items.map((cs) => <It key={cs.id} ci="folder" title={cs.title} sub={cs.client || undefined} check={!!curCase && curCase.id === cs.id} onClick={() => onCase(cs.id)} />)}
      {cases.status === "error" ? <div className="info pop-info">Казусите не се заредиха: {cases.error}</div> : null}
      <It ci="folderPlus" title="Нов проект…" sub="име и по желание клиент" onClick={a.newCase} />
    </>;
  } else if (mode === "work") {
    body = <>
      <div className="hd">Добави</div>
      <It ci="folder" title="Файлове и папки" sub="Напр. снимки на имот от папка" onClick={a.files} />
      <It ci="library" title="Добави от Библиотеката" right={<Icon n="chevR" />} onClick={() => setSub("recent")} />
      <It ci="folder" title="Работи в проект" sub={curCase ? "Казус: " + curCase.title : undefined} right={<Icon n="chevR" />} onClick={() => setSub("projects")} />
      <It ci="bulb" title="Режим „План“" sub="Тед първо прави план стъпка по стъпка" check={hints.includes("plan")} onClick={() => onHint("plan")} />
      <div className="sep" />
      <div className="hd">Плъгини</div>
      <It ci="doc" title="Документи (Word)" sub="напиши или редактирай документ" onClick={a.write} />
      <It ci="doc" title="PDF" sub="прикачи PDF – Тед го чете" onClick={a.files} />
      <It ci="doc" title="Таблици (Excel / CSV)" sub="прикачи таблица" onClick={a.files} />
      <It ci="palette" title="Шаблони" sub="готови текстове – попълват полето" onClick={a.templates} />
      {a.scan ? <It ci="file" title="Сканирай лична карта" sub="данни на клиент от снимка" onClick={a.scan} /> : null}
      {a.upload ? <It ci="house" title="Качи имот от папка" sub="снимки и описание към CRM" onClick={a.upload} /> : null}
      <It ci="more" title="Още" right={<Icon n="chevR" />} onClick={() => setSub("more")} />
    </>;
  } else {
    const hint = (id) => HINTS.find((h) => h.id === id);
    body = <>
      <div className="hd">Добави</div>
      <It ci="clip" title="Добави снимки и файлове" sub={ted.web ? "Снимки, PDF и текст · до 3 файла" : rgOn ? "Real GPT: всякакви документи до 20 MB, до 10 файла" : "снимки и PDF (до 3), Word, Excel и текст"} onClick={a.files} />
      <It ci="library" title="Добави от Библиотеката" right={<Icon n="chevR" />} onClick={() => setSub("recent")} />
      <It ci="folder" title="Работи в проект" sub={curCase ? "Казус: " + curCase.title : undefined} right={<Icon n="chevR" />} onClick={() => setSub("projects")} />
      <It ci="telescope" title="Задълбочено проучване" sub="Получете подробен доклад" check={hints.includes("research")} onClick={() => onHint("research")} />
      <div className="sep" />
      <div className="hd">Плъгини</div>
      <It ci="image" title={hint("image").name + (rgOn ? " ↗" : "")} sub={rgOn ? "в ChatGPT с вашия план – Тед подготвя заявката, отваряте я с бутон" : undefined} check={hints.includes("image")} onClick={() => onHint("image")} />
      <It ci="globe" title="Търсене в мрежата" check={hints.includes("search")} onClick={() => onHint("search")} />
      <It ci="palette" title="Документ (пишем заедно)" sub="Canvas встрани от чата" onClick={a.canvas} />
      <It ci="house" title="Имот от CRM" onClick={a.prop} />
      <It ci="doc" title="Документи от CRM" onClick={a.docs} />
      <It ci="chat" title="Имейл чернова" sub="Само чернова – вие решавате" onClick={a.email} />
      <It ci="plug" title="Управлявай плъгините" onClick={a.plugins} />
      <It ci="more" title="Още" right={<Icon n="chevR" />} onClick={() => setSub("more")} />
    </>;
  }
  // Луксозната заглавка „Възможности с Тед“ (референцията на собственика) – на основното ниво; на началния екран на
  // компютъра (compact) я няма, за да се събират всички редове.
  const lux = !sub && !(compact && !phone) ? <div className="lux-h"><b>Възможности с Тед</b><span>{mode === "work" ? "Файлове, документи и задачи с много стъпки." : "Създавайте, анализирайте и намирайте информация по-лесно."}</span></div> : null;
  return <Pop key={sub || "root"} pop={pop} onClose={onClose} width={phone ? undefined : 340} minTop={minTop} fit className={"pop-plus" + (compact && !phone ? " pop-compact" : "") + (!sub ? " pop-root" : "")}
    side={placed.current.side || undefined} onPlaced={(s) => { if (!placed.current.side) placed.current.side = s; }}>{lux}{body}</Pop>;
}
