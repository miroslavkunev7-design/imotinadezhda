import React, { useEffect, useState } from "react";
import Icon from "../Icon.jsx";
import { hintOf } from "../../lib/consts.js";
import { extOf, fmtClock, fmtSize, now } from "../../lib/format.js";
import { useStore } from "../../lib/store.js";
import { LevelButton } from "./ModelEffortPill.jsx";

function RecBar({ rec }) {
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 500); return () => clearInterval(t); }, []);
  return rec === "busy"
    ? <div className="recbar live"><i />Разпознавам записа…</div>
    : <div className="recbar"><i />● Записвам {fmtClock(now() - rec.t0)} · натиснете ⏹ за край</div>;
}

const fileSub = (f) => (f.kind === "ref" ? "препратка към CRM" : f.kind === "text" ? "текст · " + f.text.length + " знака" + (f.cut ? " (съкратен)" : "")
  : f.kind === "lib" ? "от Библиотеката" : f.kind === "doc" && f.text != null ? fmtSize(f.size) + " · текст " + f.text.length + " знака" : fmtSize(f.size));
const fileTag = (f) => (f.kind === "ref" ? "CRM" : (extOf(f.name) || "file").slice(0, 4).toUpperCase());

// ChatGPT composer (0.1.13.5, артефактът „Тед – нова подредба“): tags above the text (armed hints, Проект, Агент).
// Desktop: the text, then „+“ · „модел ▾“ · „ниво ▾“ (Basic, Pro, Ultra, UltraCode – only for Onyx 7.3) · mic · round button.
// Phone: one row „+“ · text · mic · round button (the model sits in the top bar). The round button is voice mode when
// empty, send with text/files, stop while busy.
export default function Composer(p) {
  const { phone, S, mode, inputStore, files, setFiles, taRef, rec, busy, onSend, onStop, onMic, onVoice, onPlus, plusOpen, onDropFiles,
    hints, dropHint, curCase, dropCase, role, dropRole, pill, disc, home, above, canvasTag } = p;
  // The text lives in a small store (lib/store.js): typing re-renders only this composer, not the whole window.
  const input = useStore(inputStore);
  const setInput = inputStore.set;
  useEffect(() => { const ta = taRef.current; if (ta) { ta.style.height = "auto"; ta.style.height = Math.min(220, ta.scrollHeight) + "px"; } }, [input, rec]);
  const tags = hints.length || curCase || role || canvasTag;
  return (
    <div className={"dock" + (home ? " in-home" : "")}>
      {above}
      <div className={"compose" + (pill && pill.engine === "realgpt" ? " eng-rg" : /^(oai|ant):/.test(String((S && S.model) || "")) && !(pill && pill.engine === "realgpt") ? " eng-oai" : "")} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); e.stopPropagation(); onDropFiles(e.dataTransfer.files); }}>
        {files.length ? (
          <div className="cfiles">{files.map((f) => (
            <div className="cfile" key={f.id}>
              {f.thumb ? <img src={f.thumb} alt="" /> : <span className={"ficon " + (f.kind === "ref" ? "ref" : extOf(f.name))}>{fileTag(f)}</span>}
              <div className="cfile-tx"><span>{f.name}</span><small>{fileSub(f)}</small></div>
              <button className="x" onClick={() => setFiles((fs) => fs.filter((x) => x.id !== f.id))} aria-label="Премахни"><Icon n="x" /></button>
            </div>))}</div>
        ) : null}
        {tags ? <div className="ctags">
          {hints.map((h) => { const x = hintOf(h); return x ? <span className="ctag hint" key={h} data-testid={"hint-" + h}><Icon n={x.icon} cls="sm14" />{x.name}<button onClick={() => dropHint(h)} aria-label={"Махни „" + x.name + "“"}>×</button></span> : null; })}
          {curCase ? <span className="ctag" data-testid="case-pill"><Icon n="folder" cls="sm14" />Казус: {curCase.title}{dropCase ? <button onClick={dropCase} aria-label="Махни казуса">×</button> : null}</span> : null}
          {role ? <span className="ctag" data-testid="role-pill">{role.em} {role.short}<button onClick={dropRole} aria-label="Махни ролята">×</button></span> : null}
          {canvasTag ? <span className="ctag" data-testid="canvas-pill" title="Текстът на Canvas отива с въпроса към Real GPT"><Icon n="pencil" cls="sm14" />Canvas: {canvasTag.title}<button onClick={canvasTag.drop} aria-label="Затвори Canvas">×</button></span> : null}
        </div> : null}
        {(() => {
          const ta = rec ? <RecBar rec={rec} /> : (
            <textarea id="composer" ref={taRef} rows={1} value={input} placeholder={mode.ph} onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && S.enterSend && !e.nativeEvent.isComposing) { e.preventDefault(); onSend(); } }}
              onPaste={(e) => { if (e.clipboardData.files.length) { e.preventDefault(); onDropFiles(e.clipboardData.files); } }} />
          );
          const plus = <button className="cbtn c-plus" onClick={onPlus} aria-label="Добави" aria-expanded={!!plusOpen} title="Добави снимки и файлове, плъгини, проект"><Icon n="plus" /></button>;
          const mic = <button className={"cbtn c-mic" + (rec ? " rec" : "")} onClick={onMic} disabled={rec === "busy"} aria-label={rec ? "Спри диктовката" : "Диктовка"} title="Диктовка">{rec ? <Icon n="stopsq" fill="currentColor" /> : <Icon n="mic" />}</button>;
          {/* The second click of a double-click on "Изпрати" lands here (the button swaps while busy): it must not stop the request. */}
          const snd = busy ? <button className="snd" onClick={(e) => { if (e.detail > 1) return; onStop(); }} aria-label="Спри" title="Спри"><Icon n="stopsq" fill="currentColor" /></button>
            : (input.trim() || files.length) ? <button className="snd" onClick={() => onSend()} aria-label="Изпрати"><Icon n="up" /></button>
              : <button className="snd" onClick={onVoice} aria-label="Гласов режим" title="Гласов режим"><Icon n="wave" /></button>;
          // Телефон: празно – един ред „+“ · текст · ниво ▾ · микрофон · глас (артефактът); с текст – като ChatGPT: текстът
          // горе, долу „+“ · модел ▾ · ниво ▾ · микрофон · изпрати. Нивото (само при Onyx 7.3) се вижда и с празно поле, за
          // да се сменя с едно докосване. Едни и същи елементи (полето не се пресъздава и не губи фокуса).
          if (phone) {
            const ex = !!(input.trim() || files.length || input.includes("\n"));
            const fade = !ex && pill.level && (mode.ph + pill.level.name).length > 16; // само „Попитайте Тед“ до „Pro“ се побира цяло
            return <div className={"crow one" + (ex ? " ex" : "") + (fade ? " fade" : "")}>{plus}{ta}
              <button className={"lvl ph-lvl" + (pill.engine === "realgpt" ? " eng-rg" : "")} onClick={pill.onClick} aria-haspopup="menu" aria-expanded={!!pill.open} data-testid="model-btn" data-engine={pill.engine} title={pill.title} tabIndex={ex ? 0 : -1} aria-hidden={ex ? undefined : true}>
                <span>{pill.label}</span><Icon n="chev" cls="sm14" />
              </button><LevelButton level={pill.level} />{mic}{snd}</div>;
          }
          return <>
            {ta}
            <div className="crow">
              {plus}
              {pill.chip || null}
              <span className="spacer" />
              <button className={"lvl" + (pill.engine === "realgpt" ? " eng-rg" : "")} onClick={pill.onClick} aria-haspopup="menu" aria-expanded={!!pill.open} data-testid="model-btn" data-engine={pill.engine} title={pill.title}>
                <span>{pill.label}</span><Icon n="chev" cls="sm14" />
              </button>
              <LevelButton level={pill.level} />
              {mic}{snd}
            </div>
          </>;
        })()}
      </div>
      {disc}
    </div>
  );
}
