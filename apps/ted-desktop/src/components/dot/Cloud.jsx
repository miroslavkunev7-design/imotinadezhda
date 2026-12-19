import React, { useEffect, useRef, useState } from "react";
import Icon from "../Icon.jsx";
import { ted } from "../../bridge.js";
import { LiveScreen } from "./LiveScreen.jsx";
import { TakeoverButton } from "./TakeoverButton.jsx";

// 0.1.13.4 – „Компютърът на Дот“ (като „{name}’s Computer“ на ChatGPT dots): облачен браузър на сървъра на сайта.
// CloudCard – картата на една задача в разговора с Дот (екран, стъпки, одобрение, частна форма за вход).
// CloudComputer – целият екран: адрес, жива снимка, „Поеми управлението“ / „Върни управлението“, клик и писане.
const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return ""; } };
const call = async (a) => { try { return await ted.cloud.call(a); } catch { return { ok: false, error: "Вътрешна грешка." }; } };
const STEP_IC = { goto: "globe", click: "check", type: "pencil", key: "chevR", scroll: "chev", back: "arrowL", wait: "clock", search: "search", done: "check", confirm: "shield", login: "lock", ask: "help" };

export function CloudSteps({ steps, open }) {
  const [o, setO] = useState(!!open);
  const list = (steps || []).filter((s) => s && (s.say || s.url || s.action));
  if (!list.length) return null;
  return (
    <div className="cl-steps">
      <button className="cl-steps-h" onClick={() => setO(!o)} aria-expanded={o}><Icon n="chev" cls={"sm14" + (o ? " up" : "")} />{list.length} {list.length === 1 ? "стъпка" : "стъпки"} в облачния браузър</button>
      {o ? <ol>{list.map((s, i) => (
        <li key={i} className={s.error ? "bad" : ""}><Icon n={STEP_IC[s.action] || "dots"} cls="sm14" /><span>{s.say || s.action}{s.url && s.action === "goto" ? <small> · {host(s.url)}</small> : null}{s.error ? <small className="e"> · {s.error}</small> : null}</span></li>
      ))}</ol> : null}
    </div>
  );
}

export function CloudCard({ m, name, onAct }) {
  const c = m.cloud || {};
  const [vals, setVals] = useState({});
  const st = c.status;
  const nm = name || "Дот";
  const pill = st === "running" ? nm + " има управлението" : st === "user" ? "Вие имате управлението" : st === "confirm" ? "Чака вашето „Да“" : st === "login" ? "Чака вход" : st === "paused" ? "На пауза" : st === "error" ? "Грешка" : st === "denied" ? "Отказано" : "Готово";
  return (
    <div className={"cl-card st-" + (st || "done")} data-testid="cloud-card">
      <div className="cl-top">
        <span className="cl-ttl"><Icon n="monitor" cls="sm16" />Компютърът на {nm}</span>
        <span className={"cl-pill " + (st || "done")}>{st === "running" ? <i className="spin" /> : null}{pill}</span>
      </div>
      {c.shot ? (
        <button className="cl-shot" onClick={() => onAct("open", m)} aria-label="Отвори компютъра на Дот" data-testid="cloud-shot">
          <span className="cl-url"><Icon n="lock" cls="sm14" />{host(c.url) || "about:blank"}{c.title ? <em> · {c.title}</em> : null}</span>
          <img src={c.shot} alt={"Екранът на облачния браузър: " + (c.title || host(c.url))} />
        </button>
      ) : st === "running" ? <div className="cl-boot"><i className="spin" />Стартирам облачния браузър…</div> : null}
      <CloudSteps steps={c.steps} />

      {st === "confirm" && c.pending ? (
        <div className="cl-ask" role="group" aria-label="Одобрение">
          <b><Icon n="shield" cls="sm16" />{nm} иска да продължи</b>
          <p>{m.text || c.pending.say}{c.pending.label ? <> · бутон „{c.pending.label}“</> : null}</p>
          <div className="cl-btns">
            <button className="b wine" onClick={() => onAct("approve", m)} data-testid="cloud-approve">Да, направи го</button>
            <button className="b" onClick={() => onAct("deny", m)} data-testid="cloud-deny">Не</button>
            <button className="b ghost" onClick={() => onAct("takeover", m)}>Ще го направя сам</button>
          </div>
        </div>
      ) : null}

      {st === "login" && c.login ? (
        <form className="cl-login" onSubmit={(e) => { e.preventDefault(); onAct("signin", m, c.login.fields.map((f) => ({ i: f.i, value: vals[f.i] || "" }))); setVals({}); }} data-testid="cloud-login">
          <b><Icon n="lock" cls="sm16" />Вход в {c.login.domain || "сайта"}</b>
          <p>{nm} иска да влезе, за да продължи. Данните отиват направо в облачния браузър – не се записват в чата и не се виждат от модела.</p>
          {c.login.fields.map((f) => (
            <label key={f.i} className="cl-f"><span>{f.label}</span>
              <input className="inp" type={f.secret ? "password" : "text"} autoComplete={f.secret ? "current-password" : "username"} value={vals[f.i] || ""} onChange={(e) => setVals((v) => ({ ...v, [f.i]: e.target.value }))} /></label>
          ))}
          <div className="cl-btns">
            <button type="submit" className="b wine" data-testid="cloud-signin">Влез</button>
            <button type="button" className="b" onClick={() => onAct("takeover", m)}>Поеми управлението, за да влезеш</button>
            <button type="button" className="b ghost" onClick={() => onAct("deny", m)}>Не сега</button>
          </div>
        </form>
      ) : null}

      {st === "running" ? <div className="cl-btns"><button className="b" onClick={() => onAct("takeover", m)} data-testid="cloud-takeover">Поеми управлението</button><button className="b ghost" onClick={() => onAct("stop", m)}>Спри</button></div> : null}
      {st === "user" ? <div className="cl-btns"><button className="b wine" onClick={() => onAct("return", m)} data-testid="cloud-return">Върни управлението</button><button className="b" onClick={() => onAct("open", m)}>Отвори компютъра</button></div> : null}
      {st === "paused" ? <div className="cl-btns"><button className="b wine" onClick={() => onAct("continue", m)}>Продължи</button><button className="b" onClick={() => onAct("open", m)}>Отвори компютъра</button></div> : null}
      {st === "error" ? <div className="err" role="alert"><span>⚠️ {c.error || "Облачният браузър не успя."}</span><button className="b" onClick={() => onAct("continue", m)}><Icon n="refresh" />Опитай отново</button></div> : null}
      {st === "denied" ? <div className="note">Нищо не е изпратено. Кажете на {nm} как да продължи.</div> : null}
    </div>
  );
}

export function CloudComputer({ name, device, controlling, live, onTakeover, onReturn, onClose, toast }) {
  const nm = name || "Дот";
  const [v, setV] = useState(live || null);
  const [busy, setBusy] = useState(false);
  const [url, setUrl] = useState("");
  const [txt, setTxt] = useState("");
  const [err, setErr] = useState("");
  const imgRef = useRef(null);
  const [box, setBox] = useState(null);
  const dev = device === "desktop" ? "desktop" : "phone";
  async function act(a) {
    if (busy) return;
    setBusy(true); setErr("");
    const r = await call({ device: dev, ...a });
    setBusy(false);
    if (r && r.ok) { if (r.shot) setV(r); if (r.url) setUrl(r.url); }
    else setErr((r && r.error) || "Облачният браузър не отговори.");
    return r;
  }
  async function refreshBox() {
    const r = await call({ action: "sandbox_status", device: dev });
    if (r && r.ok) setBox(r.sandbox || r);
    const look = await call({ action: "browser_look", device: dev });
    if (look && look.ok && look.view && look.view.shot) setV({ shot: look.view.shot, url: look.view.url, title: look.view.title, w: 1280, h: 800, streamKind: "screenshot" });
  }
  useEffect(() => { if (live && live.shot) { setV(live); if (live.url) setUrl(live.url); } }, [live && live.shot]);
  useEffect(() => { if (!live || !live.shot) act({ action: "look" }); refreshBox(); }, []);
  useEffect(() => {
    call({ action: "onboarding_get" }).then((r) => {
      if (r && r.ok && r.profile && r.profile.timezone) setErr((e) => e);
    }).catch(() => {});
  }, []);
  // докато Дот работи, екранът се опреснява сам
  useEffect(() => {
    if (controlling) return undefined;
    const t = setInterval(() => { if (!document.hidden && !live) act({ action: "look" }); }, 4000);
    return () => clearInterval(t);
  }, [controlling, !!live]);
  useEffect(() => { const k = (e) => { if (e.key === "Escape") onClose(); }; document.addEventListener("keydown", k); return () => document.removeEventListener("keydown", k); }, []);

  function tap(e) {
    if (!controlling || !v || !imgRef.current) return;
    const r = imgRef.current.getBoundingClientRect();
    const x = Math.round(((e.clientX - r.left) / r.width) * (v.w || 412)), y = Math.round(((e.clientY - r.top) / r.height) * (v.h || 800));
    act({ action: "click", x, y });
  }
  return (
    <div className="cl-back" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={"cl-pc" + (dev === "desktop" ? " wide" : "")} role="dialog" aria-label={"Компютърът на " + nm} data-testid="cloud-computer">
        <div className="cl-pc-h">
          <b><Icon n="monitor" cls="sm16" />Компютърът на {nm}</b>
          <span className={"cl-pill " + (controlling ? "user" : "running")}>{controlling ? "Вие имате управлението" : nm + " има управлението"}</span>
          <span className="cl-pill" data-testid="cloud-sleep-pill">{box && box.status === "sleeping" ? "спи" : "буден"}</span>
          <button className="ib" onClick={onClose} aria-label="Затвори"><Icon n="x" /></button>
        </div>
        <form className="cl-bar" onSubmit={(e) => { e.preventDefault(); if (!controlling) { toast("Първо „Поеми управлението“."); return; } if (url.trim()) act({ action: "goto", url: url.trim() }); }}>
          <button type="button" className="ib" onClick={() => controlling && act({ action: "back" })} disabled={!controlling || busy} aria-label="Назад"><Icon n="arrowL" /></button>
          <button type="button" className="ib" onClick={() => act({ action: "look" })} disabled={busy} aria-label="Обнови"><Icon n="refresh" /></button>
          <input className="inp" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="Адрес на сайт…" aria-label="Адрес" readOnly={!controlling} data-testid="cloud-url" />
          <button type="submit" className="b sm" disabled={!controlling || busy}>Отвори</button>
        </form>
        <LiveScreen shot={v && v.shot} streamUrl={v && v.stream} streamKind={v && v.streamKind} title={v && v.title} url={v && v.url} controlling={controlling} onTap={tap} imgRef={imgRef} sleepStatus={box && box.status} />
        {busy ? <span className="cl-busy"><i className="spin" /></span> : null}
        {err ? <div className="err" role="alert"><span>⚠️ {err}</span></div> : null}
        {controlling ? (
          <div className="cl-keys">
            <form className="cl-type" onSubmit={(e) => { e.preventDefault(); if (txt) { act({ action: "type", text: txt }); setTxt(""); } }}>
              <input className="inp" value={txt} onChange={(e) => setTxt(e.target.value)} placeholder="Текст за полето, където сте кликнали…" aria-label="Текст" autoComplete="off" />
              <button type="submit" className="b sm">Напиши</button>
            </form>
            <div className="cl-kb">
              <button className="b sm" onClick={() => act({ action: "key", key: "Enter" })}>Enter</button>
              <button className="b sm" onClick={() => act({ action: "key", key: "Tab" })}>Tab</button>
              <button className="b sm" onClick={() => act({ action: "key", key: "Backspace" })}>⌫</button>
              <button className="b sm" onClick={() => act({ action: "scroll", dy: -600 })} aria-label="Нагоре">▲</button>
              <button className="b sm" onClick={() => act({ action: "scroll", dy: 600 })} aria-label="Надолу">▼</button>
              <button className="b sm" onClick={() => act({ action: "key", key: "Escape" })}>Esc</button>
            </div>
            <p className="cl-hint">Кликнете върху екрана, за да натиснете. Паролите пишете само тук – не в чата.</p>
          </div>
        ) : null}
        <div className="cl-btns end">
          <TakeoverButton controlling={controlling} paused={v && v.status === "paused"} reason={v && v.paused_reason} onTakeover={async () => { const t = await call({ action: "takeover_start", device: dev }); if (t && t.ok) setV((prev) => Object.assign({}, prev || {}, { stream: t.stream && t.stream.url, streamKind: t.stream && t.stream.kind, shot: (t.stream && t.stream.shot) || (t.view && t.view.shot) || (prev && prev.shot) })); onTakeover && onTakeover(); }} onHandback={async () => { await call({ action: "takeover_handback", device: dev }); onReturn && onReturn(); }} />
          <button className="b" onClick={async () => { const asleep = box && box.status === "sleeping"; const r = await call({ action: asleep ? "sandbox_wake" : "sandbox_sleep", device: dev }); if (r && r.ok) setBox(r.sandbox || r); }} data-testid="cloud-sleep-toggle">{box && box.status === "sleeping" ? "Събуди" : "Приспи"}</button>
          <button className="b ghost" onClick={async () => { const r = await call({ action: "reset", device: dev }); toast(r && r.ok ? "Облачният браузър забрави входовете и бисквитките." : (r && r.error) || "Не успя."); if (r && r.ok) setV(null); }}>Забрави входовете</button>
        </div>
        {v && v.persist === false ? <p className="cl-hint">Входовете в сайтове се пазят само докато сървърът е активен (няма ключ за криптиране на сесиите).</p> : null}
      </div>
    </div>
  );
}
