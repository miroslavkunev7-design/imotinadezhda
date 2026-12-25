import React, { startTransition, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ted } from "./bridge.js";
import Icon from "./components/Icon.jsx";
import { Avatar, It, Modal, Pop, usePhone, usePop } from "./components/ui.jsx";
import Md from "./components/Md.jsx";
import { ActionsCard, EmailCard, ListingCards, PanelCard, SkillPanel, openCrm } from "./components/Cards.jsx";
import Login from "./components/Login.jsx";
import Canvas from "./components/Canvas.jsx";
import PageEditor from "./components/PageEditor.jsx";
import CanvasView from "./components/CanvasView.jsx";
import { RichCard } from "./components/RichCards.jsx";
import ChatGptPanel, { usePanelNarrow } from "./components/ChatGptPanel.jsx";
import SocialPanel, { SocialDots } from "./components/SocialPanel.jsx";
import VoiceMode from "./components/VoiceMode.jsx";
import RealGptConnect from "./components/RealGptConnect.jsx";
import { AntModal, OaiModal } from "./components/layout/Connectors.jsx";
import { AttachProp, DocsModal, propFile } from "./components/Attach.jsx";
import Sidebar from "./components/layout/Sidebar.jsx";
import PhoneDrawer from "./components/layout/PhoneDrawer.jsx";
import TopBar, { ModeToggle } from "./components/layout/TopBar.jsx";
import Home, { HomeChips, HomePlugins } from "./components/layout/Home.jsx";
import Composer from "./components/layout/Composer.jsx";
import PlusMenu from "./components/layout/PlusMenu.jsx";
import { EffortItems, LevelPop, ModelItems } from "./components/layout/ModelEffortPill.jsx";
import { chatModels, isN8n, isOnyxChoice } from "./lib/ownModels.js";
import SettingsView, { SHORTCUTS } from "./components/layout/SettingsView.jsx";
import ProjectsPage from "./components/layout/ProjectsPage.jsx";
import ScheduledPage from "./components/layout/ScheduledPage.jsx";
import LibraryPage from "./components/layout/LibraryPage.jsx";
import PluginsPage, { pluginRows } from "./components/layout/PluginsPage.jsx";
import AgentsPage from "./components/layout/AgentsPage.jsx";
import UpdateBanner from "./components/layout/UpdateBanner.jsx";
import UpdatePanel from "./components/layout/UpdatePanel.jsx";
import VideoWizard from "./components/layout/VideoWizard.jsx";
import AgentSteps from "./components/agent/AgentSteps.jsx";
import { ThinkingLine } from "./components/agent/AgentSteps.jsx";
import ApprovalCard from "./components/agent/ApprovalCard.jsx";
import ConnectCard from "./components/ConnectCard.jsx";
import DraftApprovalCard from "./components/DraftApprovalCard.jsx";
import SecureFormCard from "./components/SecureFormCard.jsx";
import ConsentModal from "./components/agent/ConsentModal.jsx";
import FileCard from "./components/agent/FileCard.jsx";
import ToolsUnsupportedCard from "./components/agent/ToolsUnsupportedCard.jsx";
import OpenInChatGptCard from "./components/agent/OpenInChatGptCard.jsx";
import VideoCard from "./components/agent/VideoCard.jsx";
import { agentSnapshot, useAgentEvents } from "./lib/agent.js";
import { answerMedia, fmtDur, limitText } from "./lib/agent.js";
import { DEF_SETTINGS, ENGINE_NOTE, GROUPS, NOTIFY_DEF, OLD_MODEL_NOTE, ONYX_NAME, REAL_GPT, RG_SIGNIN_CODES, RG_USAGE_URL, ROLES, SESSION_CUT_PLAIN_TEXT, SESSION_CUT_TEXT, SESSION_NOTE, WRITE_EX, effortName, hintOf, levelOf, modeOf, roleOf } from "./lib/consts.js";
import { dayGroup, extOf, firstName, fmtDate, fmtSize, initials, now, uid } from "./lib/format.js";
import { LIMITS, addFiles, chipOf, composeText, engineProblem, libItem } from "./lib/files.js";
import { affirmGuard, answerChanged, chatMarkdown, cleanChats, unfinished, emailBlock, emailResult, histText, markFromReply, newestEmailId, newestInterrupted, raiseMark, readMark, retryOffered, rgHistory, rgModelGone, rgModelsView, safeFileName, serverHistory } from "./lib/chat.js";
import { createSpeaker, startRecorder } from "./lib/voice.js";
import { createStore } from "./lib/store.js";
import ProjectFolder, { SaveToCrmModal } from "./components/layout/ProjectFolder.jsx";
import { createMiniGuard } from "./bubble/gesture.js";
import { clipFile, localImageHandoff, serverImageHandoff } from "./lib/panel.js";
import avatar from "./assets/avatar.webp";
import TabBar, { MoreSheet, DEF_PINS, MAX_PINS, TOOLS } from "./components/layout/TabBar.jsx";
import DotPage, { DOT_LEAD } from "./components/layout/DotPage.jsx";
import DotSetup from "./components/dot/DotSetup.jsx";
import DotChar, { cleanLook } from "./components/dot/DotChar.jsx";
import { CloudCard, CloudComputer } from "./components/dot/Cloud.jsx";
import { PRODUCT, kb } from "./lib/os.js";

const STOP_NOTE = "Спряно изчакването. Ако Тед вече е започнал действие на сървъра, то може да бъде довършено – проверете в CRM.";
const MAYBE_NOTE = "Възможно е действието вече да е изпълнено на сървъра. Проверете в CRM, преди да опитате отново.";
const QUOTA_NOTE = "Ако Тед е започнал действие, преди да спре заради лимита, то може вече да е изпълнено – проверете в CRM, преди да опитате отново.";
const CONN_TEXT = { ok: "Свързан с imotinadezhda.bg", off: "Няма връзка", wait: "Проверка на връзката…", out: "Излезли сте" };
const CHATS_SHOWN = 20; // ChatGPT „Recents“: the newest chats, the rest through „Вижте всички…“
const drafts = new Map(); // unsent composer text per profile, kept if the session expires
// Per profile: the id of the question (server) / answer (Real GPT) that was still running when the CRM session ended
// in this program – after the next sign-in it says „Сесията приключи…“, not „…при затваряне“ (lib/chat.js cleanChats).
const sessionCuts = new Map();

/* ---------- „Балонче“ (0.1.6): the window mode MAIN reports – "normal" | "bubble" | "mini" (docs/CONTRACT.md §22) ---------- */
const WIN_MODES = ["normal", "bubble", "mini"];
function useWinMode() {
  const [mode, setMode] = useState("normal");
  useEffect(() => {
    let off = false;
    const take = (m) => { if (!off && m && WIN_MODES.includes(m.mode)) setMode(m.mode); };
    Promise.resolve(ted.window.state()).then(take, () => {});
    const un = ted.window.onMode(take);
    return () => { off = true; if (typeof un === "function") un(); };
  }, []);
  return mode;
}
const winCall = (fn) => { Promise.resolve().then(fn).catch(() => {}); };
const toBubble = () => winCall(() => ted.window.bubble());
const toNormal = () => winCall(() => ted.window.restore());
// The mini chat that has just come from the bubble takes no pointer input for the rest of Windows' double-click time: the
// second click of a slower double click on the bubble lands where the bubble was (on „Изпрати“ / „Гласов режим“ / „Спри“)
// and must press nothing – it is the double click, i.e. the normal window (src/bubble/gesture.js createMiniGuard).
// Capture phase on window: decided before any handler runs. Meanwhile (and while hidden behind the bubble) the title bar is
// no drag region (html.mini-guard, desktop.css): a press on the mini chat's header reaches the guard instead of moving the
// window. Windows' own caption buttons are MAIN's (electron/bubble.js).
const GUARDED = ["pointerdown", "mousedown", "pointerup", "pointercancel", "mouseup", "click", "dblclick", "auxclick", "contextmenu"];
function useMiniGuard() {
  useEffect(() => {
    let off = false;
    let timer = null;
    const guard = createMiniGuard({ onDouble: toNormal });
    const regions = () => {
      clearTimeout(timer);
      timer = null;
      const ms = off ? 0 : guard.regionsOff();
      document.documentElement.classList.toggle("mini-guard", ms > 0);
      if (ms > 0 && ms !== Infinity) timer = setTimeout(regions, ms + 1);
    };
    const take = (m) => { if (!off && m && WIN_MODES.includes(m.mode)) { guard.mode(m.mode); regions(); } };
    Promise.resolve(ted.window.state()).then(take, () => {});
    const un = ted.window.onMode(take);
    const stop = (e) => { if (guard.swallow(e)) { e.preventDefault(); e.stopImmediatePropagation(); } };
    for (const t of GUARDED) window.addEventListener(t, stop, true);
    return () => { off = true; regions(); if (typeof un === "function") un(); for (const t of GUARDED) window.removeEventListener(t, stop, true); };
  }, []);
}
// Windows draws its own caption buttons over the title bar (Window Controls Overlay). In the mini chat MAIN turns its
// „—“ (and ✕) into „back to the bubble“ and its „☐“ into the normal window, so the header draws no second „–“ next to
// them; only without them (a browser, the tests) the header draws its own single „–“.
const captionOverlay = () => { try { return !!(navigator.windowControlsOverlay && navigator.windowControlsOverlay.visible); } catch { return false; } };
function useCaptionOverlay() {
  const [on, setOn] = useState(captionOverlay);
  useEffect(() => {
    let o = null;
    try { o = navigator.windowControlsOverlay || null; } catch { o = null; }
    if (!o || typeof o.addEventListener !== "function") return undefined;
    const f = () => setOn(captionOverlay());
    o.addEventListener("geometrychange", f);
    return () => { try { o.removeEventListener("geometrychange", f); } catch { /* gone */ } };
  }, []);
  return on;
}
// Esc goes back to the bubble only when nothing else on screen takes the Esc (menus, dialogs, previews, the drawer,
// the inline edit, a rename field, the quick window, the voice mode). Decided when the key is pressed, before any
// handler runs: a React onKeyDown that closes the quick window or a rename field removes it before the document sees it.
const ESC_TAKERS = ".modal, .pop, .lb, .quick-back, .voice, .side.open, .edit-box, .cv-menu";
const escIsFree = (target) => {
  if (document.querySelector(ESC_TAKERS)) return false;
  const el = target && target.nodeType === 1 ? target : document.activeElement;
  return !(el && (el.tagName === "INPUT" || el.tagName === "SELECT"));
};

// The mini chat's header (the title bar of the small always-on-top chat): „⤢ Нормален прозорец“ brings the window
// back exactly as it was; Windows' own „—“ (or the header's „–“ without them) and Esc put Ted back into the bubble.
function MiniBar() {
  const wco = useCaptionOverlay();
  return (
    <div className={"winbar mini-bar" + (wco ? "" : " no-wco")} aria-label="Малкият чат на Тед" data-testid="mini-bar">
      <img src={avatar} alt="" /><b>Тед</b>
      <button className="wbtn mini-normal" data-testid="mini-normal" title="Нормален прозорец – програмата се връща както беше" onClick={toNormal}><span aria-hidden="true">⤢</span> Нормален прозорец</button>
      {wco ? null : <button className="wbtn mini-b" data-testid="mini-bubble" aria-label="Обратно в балончето" title="Обратно в балончето (Esc)" onClick={toBubble}><span aria-hidden="true">–</span></button>}
    </div>
  );
}

/* ---------- Window frame: the title bar is the drag region; Windows draws its own caption buttons ---------- */
function Shell({ phone, conn, onQuick, onBubble, children }) {
  const mode = useWinMode();
  const mini = mode === "mini";
  return (
    <div className={"shell tedwin" + (phone ? " phone" : "") + (mini ? " mini" : "")} data-win={mode}>
      {mini ? <MiniBar /> : (
        <div className="winbar" aria-label="Прозорец на програмата">
          <img src={avatar} alt="" /><b>Тед</b><span className="wb-sub">Имоти Надежда · {ted.web ? "Уеб версия" : PRODUCT}</span>
          <span className={"wb-st " + conn} data-testid="conn"><i />{CONN_TEXT[conn]}</span>
          {onQuick ? <button className="wbtn wq" aria-label="Бърз прозорец" title={kb("Бърз прозорец (Ctrl + Shift + Space)")} onClick={onQuick}>⚡</button> : null}
          {/* 0.1.6: right next to the Windows caption buttons (minimise / maximise / close). */}
          {onBubble ? <button className="wbtn wbub" data-testid="bubble-btn" aria-label="Балонче – свий Тед в балонче" title={kb("Балонче – свий Тед в балонче (Ctrl + Shift + B)")} onClick={onBubble}><Icon n="bubble" /><span className="wbub-t">Балонче</span></button> : null}
        </div>
      )}
      {children}
    </div>
  );
}

/* ---------- Sign-in gate ---------- */
export default function Root() {
  const [auth, setAuth] = useState(null);
  const [notice, setNotice] = useState("");
  const leaving = useRef(false);
  const phone = usePhone();

  useEffect(() => {
    let off = false;
    ted.auth.state().then((s) => { if (!off) setAuth(s && s.status === "signedIn" ? s : { status: "signedOut" }); }, () => { if (!off) setAuth({ status: "signedOut" }); });
    const un = ted.auth.onChange((s) => {
      if (!s) return;
      setAuth((prev) => {
        if (s.status !== "signedIn" && prev && prev.status === "signedIn" && !leaving.current) setNotice("Сесията е изтекла – влезте отново.");
        return s.status === "signedIn" ? s : { status: "signedOut" };
      });
    });
    return () => { off = true; if (typeof un === "function") un(); };
  }, []);

  async function logout() {
    leaving.current = true;
    try { await ted.auth.logout(); } catch { /* the session is dropped locally anyway */ }
    setNotice(""); setAuth({ status: "signedOut" });
    leaving.current = false;
  }

  if (!auth) return <Shell phone={phone} conn="wait"><div className="login"><span className="wait boot"><i className="spin" /> Зареждане…</span></div></Shell>;
  // After a login the full AuthState (with `remembered`) is read back; login itself returns only the user.
  async function loggedIn(user) {
    setNotice("");
    let s = null;
    try { s = await ted.auth.state(); } catch { s = null; }
    setAuth(s && s.status === "signedIn" && s.user ? s : { status: "signedIn", user });
  }

  if (auth.status !== "signedIn" || !auth.user) {
    return (
      <Shell phone={phone} conn="out">
        <Login notice={notice} onLogin={loggedIn} />
      </Shell>
    );
  }
  return <App key={auth.user.id} user={auth.user} remembered={auth.remembered !== false} onLogout={logout} />;
}

// The server answers in one piece (up to ~5 min). Only the elapsed time is real; the line under it is a
// hint chosen by time, never a claimed step.
const WAIT_LIMIT_MS = 300000;
const waitHint = (ms) => (ms < 4000 ? "Тед работи на сървъра…" : ms < 30000 ? "Тед работи – може да ползва CRM, интернет и документи."
  : ms < 90000 ? "Сложна задача – обикновено до 1–2 минути." : ms < 240000 ? "Сложна задача – Тед още работи." : "Почти до лимита от 5 минути…");

// ONE activity line like ChatGPT and like Real GPT's (review: one label, the same „1 с / 1 мин 5 с“ time): the label
// is „Тед работи на сървъра…“ and after 4 s a hint chosen by time (marked as such, never a claimed step), then „Спри“.
// „Създай изображение…“: докато сървърът рисува, стои рамка с проценти като в ChatGPT. Процентите са по време (снимка
// 512×512 отнема ~10–40 s на нашия сървър), не реален напредък – стигат до 96 % и чакат готовата снимка.
export const IMAGE_ASK = /(генерирай|създай|направи|нарисувай|изрисувай|сложи|искам|дай)[^.!?\n]{0,60}(изображени|картинк|снимк|илюстрац|рисунк|постер|визуализац)|^(снимка|картинка|изображение)\s*[:–-]|(изображени|картинк|снимк)[^.!?\n]{0,30}(на|с|за)\b/i;
const imagePct = (ms) => Math.min(96, Math.round(100 * (1 - Math.exp(-ms / 18000))));
function ImageWait({ ms }) {
  const pct = imagePct(ms);
  return (
    <div className="img-wait" data-testid="img-wait" aria-live="polite">
      <div className="img-wait-box"><i className="img-wait-shimmer" /><span className="img-wait-pct">{pct}%</span></div>
      <div className="img-wait-row"><span className="img-wait-t shimmer">Създавам изображението…</span><span className="img-wait-n">{pct}%</span></div>
      <div className="lw-bar img-wait-bar" aria-hidden="true"><i style={{ width: pct + "%" }} /></div>
    </div>
  );
}
function Waiting({ t0, level, onStop, image }) {
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), image ? 250 : 500); return () => clearInterval(t); }, [image]);
  const ms = now() - t0;
  if (image) {
    return (
      <div className="msg a"><span className="mav"><img src={avatar} alt="" /></span><div className="mbody"><div className="ans">
        <ImageWait ms={ms} />
        <div className="act live srv-wait"><div className="act-line static">
          <span className="act-ic" aria-hidden="true"><i className="act-orb" /></span>
          <span className="act-t" data-testid="waiting">Тед рисува на сървъра…</span>
          <span className="act-time" data-testid="wait-clock">{fmtDur(ms)}</span>
          <button className="b stop-b" onClick={onStop}><Icon n="stopsq" />Спри</button>
        </div></div>
      </div></div></div>
    );
  }
  // Ultra и UltraCode мислят с минути – казва се веднага, не чак когато отговорът се забави.
  const label = level && /^ultra/.test(level) && ms < 240000 ? "Onyx 7.3 мисли на ниво " + levelOf(level).name + " – до 5 минути" : ms < 4000 ? "Тед работи на сървъра…" : waitHint(ms);
  return (
    <div className="msg a"><span className="mav"><img src={avatar} alt="" /></span><div className="mbody"><div className="ans">
      <div className="act live srv-wait">
        <div className="act-line static">
          <span className="act-ic" aria-hidden="true"><i className="act-orb" /></span>
          <span className="act-t shimmer" data-testid="waiting" title={ms < 4000 ? undefined : "подсказка според времето, не реална стъпка"}>{label}</span>
          <span className="act-time" data-testid="wait-clock">{fmtDur(ms)}</span>
          <button className="b stop-b" onClick={onStop}><Icon n="stopsq" />Спри</button>
        </div>
        <div className="lw-bar subtle" aria-hidden="true"><i style={{ width: Math.min(100, (ms / WAIT_LIMIT_MS) * 100) + "%" }} /></div>
      </div>
    </div></div></div>
  );
}

// The server's start_video (reply `video`): the website starts the job itself, this program does not. What is kept on the
// message: the mode, the listing and whether the photos came from the chat – so the card can say that nothing has
// started and „Направи видеото тук“ can prepare that listing (findings 0.1.11).
function serverVideo(v) {
  if (!v || typeof v !== "object") return { started: false };
  const p = v.property && typeof v.property === "object" ? v.property : null;
  const str = (x, n) => (typeof x === "string" || typeof x === "number" ? String(x).slice(0, n) : "");
  return {
    started: false,
    ...(str(v.mode, 20) ? { mode: str(v.mode, 20) } : {}),
    ...(p ? { property: { id: str(p.id, 60), code: str(p.code, 40), title: str(p.title, 160) } } : {}),
    ...(v.from_attachments ? { from_attachments: true } : {}),
  };
}

// Old answers are not drawn again while a new one streams (the tree of each answer is parsed once).
const AnswerMd = React.memo(Md, (a, b) => a.text === b.text && a.media === b.media);

// Streamed Real GPT text: drawn in batches every DELTA_MS (one Markdown parse per batch, not per delta).
const DELTA_MS = 60;

// Long chats (0.1.5 speed): the newest THREAD_WINDOW messages are drawn; scrolling up adds THREAD_STEP more.
const THREAD_WINDOW = 40;
const THREAD_STEP = 40;
const NONE = [];

// One question of the employee. Memoised: typing, menus and toasts never draw it again. act.current = App's handlers.
const UserRow = React.memo(function UserRow({ m, act, busy, isLast, editing }) {
  const a = () => act.current;
  const editOpen = editing != null;
  return (
    <div className="msg u">
      <div className="mbody">
        {m.files && m.files.length ? <div className="ufiles">{m.files.map((f) => (f.thumb ? <img key={f.id} src={f.thumb} alt={f.name} onClick={() => a().setLb({ src: f.thumb, cap: f.name })} /> : <div key={f.id} className="card file ufile"><span className={"ficon " + (f.kind === "ref" ? "ref" : extOf(f.name))}>{f.kind === "ref" ? "CRM" : (extOf(f.name) || "file").slice(0, 4).toUpperCase()}</span><div className="fx"><b>{f.name}</b><span className="meta">{f.kind === "ref" ? "препратка към CRM" : fmtSize(f.size)}</span></div></div>))}</div> : null}
        {m.hints && m.hints.length ? <div className="ctags uhints">{m.hints.map((h) => <span className="ctag" key={h}>{(hintOf(h) || { name: h }).name}</span>)}</div> : null}
        {editOpen ? (
          <div className="edit-box" data-testid="edit-box">
            <textarea id="edit-q" autoFocus value={editing} maxLength={20000} onChange={(e) => a().setEditing({ id: m.id, text: e.target.value })} onKeyDown={(e) => { if (e.key === "Escape") a().setEditing(null); }} />
            {m.files && m.files.some((f) => f.kind !== "ref") ? <small className="meta">Прикачените файлове не се изпращат отново – прикачете ги, ако трябват.</small> : null}
            <div className="r"><button className="b" onClick={() => a().setEditing(null)}>Отказ</button><button className="b wine" onClick={() => a().resendEdited(m, editing)} disabled={busy}>Изпрати</button></div>
          </div>
        ) : m.text ? <div className="bub">{m.voice ? "🎤 " : ""}{m.text}</div> : null}
        {!editOpen ? <div className="uacts">
          <button className="ibtn" onClick={() => a().copy(m.text)} aria-label="Копирай"><Icon n="copy" /></button>
          <button className="ibtn" onClick={() => { a().setInput(m.text); a().focusComposer(); }} aria-label="Постави в полето за писане" title="Постави в полето за писане"><Icon n="upload" /></button>
          {isLast && !m.local ? <button className="ibtn" onClick={() => a().setEditing({ id: m.id, text: m.text || "" })} disabled={busy} aria-label="Редактирай" title="Редактирай и изпрати пак"><Icon n="pencil" /></button> : null}
        </div> : null}
      </div>
    </div>
  );
});

// One answer (Тед на сървъра or Real GPT), laid out like ChatGPT: the activity line and the approvals that wait for the
// employee ABOVE the text (never folded away), the answer, then its results (cards), errors and notes. Memoised.
const AnswerRow = React.memo(function AnswerRow({ m, act, busy, isLast, speaking, showActs, agent, pending, approvalBusy, videoJob, media, emailBusy, emailBlockText, inProject, rgOn, n8nOn, dot }) {
  const a = () => act.current;
  const rgA = agent;
  const acts = m.actions || [];
  const showActsNow = acts.length && (showActs || acts.some((x) => !x.ok || x.mutating));
  const steps = (rgA && rgA.steps) || [];
  const running = !!m.streaming && !!m.agentOn;
  const top = (rgA || (m.engine === "realgpt" && m.streaming && m.agentOn)) && (steps.length || pending.length || running) ? <>
    {steps.length || running ? <AgentSteps steps={steps} live={!!m.streaming} since={m.time} writing={!!m.text} /> : null}
    {pending.length ? <div className="ap-stack">{pending.map((ap) => <ApprovalCard key={ap.id} approval={ap} busy={approvalBusy === ap.id} onDecide={(d, opt) => a().decide(m.requestId, ap, d, opt)} />)}</div> : null}
  </> : null;
  const fl = (rgA && rgA.files) || [];
  const handoffs = (rgA && rgA.chatgpt) || [];
  // 0.1.7: a picture Ted's server could not make (images.generate failed) -> „Направи снимката в ChatGPT“ (§23).
  const srvCards = m.engine === "server" && Array.isArray(m.chatgpt) ? m.chatgpt : NONE;
  const ag = rgA && (fl.length || videoJob || handoffs.length) ? <>
    {handoffs.map((h) => <OpenInChatGptCard key={h.id} handoff={h} onToast={(t) => a().toast(t)} onPanel={(args) => a().openPanel(args)} />)}
    {fl.map((f) => <FileCard key={f.id} file={f} madeBy={m.engine === "realgpt" ? "ChatGPT" : null} onToast={(t) => a().toast(t)} />)}
    {videoJob ? <VideoCard job={videoJob} onToast={(t) => a().toast(t)} /> : null}
  </> : null;
  const below = ag || srvCards.length || m.email || m.panel || m.video || m.listings;
  const e = m.error;
  let errorBox = null;
  if (e) {
    const rgLimit = m.engine === "realgpt" && e.code === "usage_limit";
    const rgSignIn = REAL_GPT && m.engine === "realgpt" && RG_SIGNIN_CODES.includes(e.code);
    // No „Опитай отново“ where a second identical try cannot help (src/lib/chat.js retryOffered).
    const canRetry = retryOffered(m, n8nOn);
    const quota = e.code === "quota" || rgLimit;
    errorBox = (
      <div className={"err" + (quota ? " quota" : "")} role="alert" data-testid={quota ? "quota-banner" : "error-banner"}>
        <span>{quota ? "⏳ " : "⚠️ "}{e.text}</span>
        {e.code === "quota" ? <span className="err-w" data-testid="maybe-note">{QUOTA_NOTE}</span>
          : e.maybeExecuted && !/Проверете в CRM/.test(e.text) ? <span className="err-w" data-testid="maybe-note">{MAYBE_NOTE}</span> : null}
        {rgLimit ? <button className="b wine" onClick={() => a().manageUsage()}><Icon n="external" />Управление на лимита</button> : null}
        {rgSignIn ? <button className="b wine" onClick={() => a().openRealGpt()}><Icon n="external" />Продължи с ChatGPT</button> : null}
        {canRetry ? <button className="b" onClick={() => a().retry(m)} disabled={busy}><Icon n="refresh" />Опитай отново</button> : null}
        {e.code === "quota" || (m.engine === "realgpt" && e.code === "model") ? <button className="b" onClick={(ev) => a().openPop("model", ev)}>Избери друг модел</button> : null}
        {/^onyx_/.test(e.code || "") && !n8nOn ? <button className="b wine" onClick={(ev) => a().openPop("model", ev)} data-testid="pick-n8n">Избери агент n8n</button> : null}
      </div>
    );
  }
  return (
    <div className="msg a" data-engine={m.engine || "local"}>
      <span className={"mav" + (dot ? " dotmav" : "")}>{dot ? <DotChar look={dot.look} size={30} /> : <img src={avatar} alt="" />}</span>
      <div className="mbody">
        <div className="ans">
          {top}
          {m.cloud ? <CloudCard m={m} name={dot ? dot.name : "Дот"} onAct={(k, mm, x) => a().cloud(k, mm, x)} /> : null}
          {showActsNow ? <ActionsCard actions={acts} /> : null}
          {m.text ? <AnswerMd text={m.text} onCanvas={(b) => a().openCanvas(b)} copy={(t) => a().copy(t)} media={media} />
            : m.streaming && !(m.engine === "realgpt" && m.agentOn) ? <ThinkingLine since={m.time} /> : null}
          {m.streaming && m.text ? <span className="caret" /> : null}
          {below ? (
            <div className="cards">
              {ag}
              {srvCards.map((h) => <OpenInChatGptCard key={h.id} handoff={h} onToast={(t) => a().toast(t)} onPanel={(args) => a().openPanel(args)} />)}
              {m.email ? <EmailCard m={m} block={emailBlockText} busy={emailBusy} onSend={() => a().confirmEmail(m.id)} onEdit={() => { a().setInput("Промени имейла: "); a().focusComposer(); }} /> : null}
              {m.listings ? <ListingCards items={m.listings} onAttach={(p) => a().attachRefs([propFile(p)])} /> : null}
              {m.richCard || m.card ? <RichCard card={m.richCard || m.card} /> : null}
              {m.panel || m.video ? <PanelCard panel={m.panel} video={m.video} rgOn={rgOn} onUpload={() => a().uploadHere()} onVideo={() => a().openVideo(m.video)} onCollect={() => a().collectHere()} /> : null}
            </div>
          ) : null}
          {e && e.code === "tools_unsupported" && m.retry ? <ToolsUnsupportedCard refused={e.refused} onTextOnly={() => a().textOnly(m)} /> : null}
          {/* The card already explains a tools refusal: no second red line under it (review). */}
          {e && e.code === "tools_unsupported" && m.retry ? null : errorBox}
          {m.stopped ? <div className="note stop-note" data-testid="stop-note">⏹ {m.engine === "realgpt" ? (m.agentOn ? "Спряно от вас. Стъпките, завършени преди спирането, остават изпълнени – вижте „Изпълнение“ и проверете в CRM." : "Спряно от вас.") : STOP_NOTE}{m.retry ? <> <button className="lnk" onClick={() => a().retry(m)} disabled={busy}>Опитай отново</button></> : null}</div> : null}
          {m.incomplete ? <div className="note">✂️ Отговорът е прекъснат по дължина – натиснете „Продължи“.</div> : null}
          {m.agent && m.agent.limited ? <div className="note" data-testid="limit-note">{limitText(m.agent.limited)}</div> : null}
          {m.local || m.mode || m.fallback || m.effortIgnored || m.fromEmail || m.rgFallback || m.toolsOff ? (
            <div className="foot-tags">
              {m.local ? <span className="demo">ℹ️ Съобщение от програмата – не е изпратено към Тед</span> : null}
              {/* Chats saved by 0.1.4 and earlier may hold such answers; 0.1.5 never sends a Real GPT question to the server. */}
              {m.rgFallback ? <span className="demo fb" data-testid="rg-fallback">↪ Отговор от Тед (сървъра) вместо Real GPT</span> : null}
              {m.fromEmail ? <span className="demo live">Резултат от сървъра · email.send</span> : null}
              {m.mode && roleOf(m.mode) ? <span className="demo">{roleOf(m.mode).em} {roleOf(m.mode).short}</span> : null}
              {m.toolsOff ? <span className="demo">без инструменти</span> : null}
              {m.fallback ? <span className="demo fb">↪ {m.fallback}</span> : null}
              {m.effortIgnored ? <span className="demo fb">Нивото на мислене не се поддържа от този модел и не е приложено</span> : null}
            </div>
          ) : null}
        </div>
        {m.text && !m.streaming ? (
          <div className="macts">
            <button className="ibtn" onClick={() => a().copy(m.text)} aria-label="Копирай" title="Копирай"><Icon n="copy" /></button>
            <button className={"ibtn" + (speaking ? " on" : "")} onClick={() => a().toggleSpeak(m.text, m.id)} aria-label={speaking ? "Спри четенето" : "Чуй"} title={speaking ? "Спри четенето" : "Чуй"}><Icon n={speaking ? "stopsq" : "speaker"} /></button>
            <button className="ibtn" onClick={() => a().openCanvas({ title: "Отговор на Тед", kind: "doc", text: m.text })} aria-label="Отвори в Canvas" title="Отвори в Canvas"><Icon n="pencil" /></button>
            {inProject && !m.local ? <button className="ibtn" onClick={() => a().saveToFolder(m)} aria-label="Запази в папката на проекта" title="Запази отговора в папката на проекта" data-testid="save-to-folder"><Icon n="folderPlus" /></button> : null}
            {isLast && !m.local && !m.fromEmail ? <button className="ibtn" onClick={() => a().regenerate(m)} disabled={busy} aria-label="Отговори пак" title="Отговори пак"><Icon n="refresh" /></button> : null}
            {isLast && (m.incomplete || (m.agent && m.agent.limited)) ? <button className="b macts-b" onClick={() => a().cont(m)} disabled={busy}><Icon n="chevR" />Продължи</button> : null}
            {/* ONE model label per answer, like ChatGPT (review: the second, blue pill above is gone): engine · model. */}
            {m.modelName ? <span className="mdl" data-testid="model-chip" title={"Отговори: " + (m.engine === "realgpt" ? "Real GPT (вашият ChatGPT план) · " : m.engine === "server" ? "Тед на сървъра · " : "") + m.modelName}>{(m.engine === "realgpt" ? "Real GPT · " : m.engine === "server" ? "Сървър · " : "") + (m.modelName.length > 34 ? m.modelName.slice(0, 32) + "…" : m.modelName)}</span> : null}
          </div>
        ) : null}
      </div>
    </div>
  );
});

/* ---------- Application ---------- */
function App({ user, remembered, onLogout }) {
  const [loaded, setLoaded] = useState(false);
  const [chats, setChats] = useState([]);
  const [S, setS] = useState(DEF_SETTINGS);
  // Тема (Настройки › Тема): „ted“ = тъмна бордо (както досега), „light“ = светла, „system“ = като Windows. На Mac – винаги бяло/червено.
  useEffect(() => {
    const el = document.documentElement;
    const mq = window.matchMedia ? window.matchMedia("(prefers-color-scheme: light)") : null;
    const apply = () => el.classList.toggle("theme-light", S.theme === "light" || (S.theme === "system" && !!mq && mq.matches));
    apply();
    if (S.theme !== "system" || !mq || !mq.addEventListener) return undefined;
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, [S.theme]);
  const [cases, setCases] = useState({ status: "loading", items: [], error: "" });
  const [models, setModels] = useState([]);
  const [modelsErr, setModelsErr] = useState("");
  // Real GPT / Real Claude: състоянието на ключовете от сървъра („connected“ | „error“ | „off“) – зелената точка в менюто.
  const [modelKeys, setModelKeys] = useState({});
  const [onyx, setOnyx] = useState(null); // {configured:false, message}: нашият модел още не е настроен на сървъра
  const [rg, setRg] = useState({ connected: false });
  const [rgKnown, setRgKnown] = useState(false); // the first status read has finished (no banner flash at start)
  const [rgModels, setRgModels] = useState([]);
  const [rgErr, setRgErr] = useState("");
  const [rgConsent, setRgConsent] = useState(null); // "all" | "text" | null (not chosen yet; MAIN keeps the real choice)
  const [consentAsk, setConsentAsk] = useState(null);
  const [conn, setConn] = useState("wait");
  const [view, setView] = useState("chat");
  // 0.1.13.4: долната лента (телефон), „Още“, Дот и „Компютърът на Дот“
  const [moreOpen, setMoreOpen] = useState(false);
  const [dotSeen, setDotSeen] = useState(() => Date.now());
  const [pc, setPc] = useState(null); // {cid, mid, control} – отвореният облачен компютър
  const navRef = useRef({ list: [], i: -1 });
  const [navPos, setNavPos] = useState({ i: 0, n: 0 });
  const cloudRun = useRef(null);      // {cid, mid, requestId, takeover} – текущата облачна задача
  const [active, setActive] = useState(null);
  const [caseView, setCaseView] = useState(null);
  const [draftCase, setDraftCase] = useState(null);
  const [drawer, setDrawer] = useState(false);
  const [modal, setModal] = useState(null);
  const [setTab, setSetTab] = useState("general");
  const [pop, openPop, closePop] = usePop();
  const [sub, setSub] = useState(null); // submenu of the „+“ menu / „Разширени“
  const [canvas, setCanvas] = useState(null);
  const [voice, setVoice] = useState(false);
  const [lb, setLb] = useState(null);
  const [toastMsg, setToastMsg] = useState(null);
  // The composer text: a small store, so typing re-renders only the composer (lib/store.js, 0.1.5 speed).
  const inputStore = useMemo(() => createStore(drafts.get(user.id) || ""), []);
  const setInput = inputStore.set;
  const [files, setFiles] = useState([]);
  const [hints, setHints] = useState([]);
  const [busy, setBusy] = useState(null);
  const [rec, setRec] = useState(null);
  const [renaming, setRenaming] = useState(null);
  const [editing, setEditing] = useState(null); // {id, text}: inline edit of the last question
  const [confirm, setConfirm] = useState(null);
  const [search, setSearch] = useState("");
  const [caseTab, setCaseTab] = useState("history");
  const [temp, setTemp] = useState(false);
  const [quick, setQuick] = useState(false);
  const [fold, setFold] = useState({});
  const [atBottom, setAtBottom] = useState(true);
  const [speaking, setSpeaking] = useState(null);
  const [emailBusy, setEmailBusy] = useState(null);
  const [caseBusy, setCaseBusy] = useState(false);
  const [approvals, setApprovals] = useState({});      // requestId -> pending Approval[]
  const [dbApprovals, setDbApprovals] = useState([]);  // pending rows from approvals table
  const [approvalBusy, setApprovalBusy] = useState(null);
  const [videoJobs, setVideoJobs] = useState({});      // jobId -> latest VideoJob
  const [upd, setUpd] = useState(null);                // UpdState, null in a build without the updater
  const [updHidden, setUpdHidden] = useState(false);
  const [updBusy, setUpdBusy] = useState(false);
  const [updPanel, setUpdPanel] = useState(false);     // 0.1.13: полето с инсталирането на новата версия
  const [missed, setMissed] = useState([]);            // scheduled tasks missed while the program was closed
  const [cal, setCal] = useState({ status: "idle" });   // last calendar.list check (Плъгини)
  const [recent, setRecent] = useState({ status: "idle", items: [] });
  const [win, setWin] = useState({ id: null, n: THREAD_WINDOW }); // how many messages of a long chat are drawn
  const [crmSave, setCrmSave] = useState(null);         // „Запази в сайта“ card of a project folder
  const [videoFor, setVideoFor] = useState(null);       // property code the video wizard prepares at once (server start_video)
  // 0.1.7 „ChatGPT панел“ (§23): open = the employee opened it; cgpSt = what MAIN reports about the page.
  const [cgp, setCgp] = useState(false);
  const [cgpSt, setCgpSt] = useState({ open: false, visible: false, loading: false, host: null, error: null, blocked: null });
  const [cgpAdding, setCgpAdding] = useState(false);
  // 0.1.9 „Чатове“ (§24): the agency's real Messenger / Instagram / WhatsApp in a rounded card; socSt from MAIN.
  const [soc, setSoc] = useState(false);
  const [socSt, setSocSt] = useState({ open: false, site: null, visible: false, loading: false, error: null, blocked: null, unread: {} });
  const socRef = useRef(soc); socRef.current = soc;
  const cgpRect = useRef(null); // the placeholder's last rectangle (the toast moves into the chat column meanwhile)
  const phone = usePhone();
  // 0.1.7: the ChatGPT panel's narrow layout (≤ 899 px, its CSS breakpoint) – it then covers the whole content area.
  const cgpNarrow = usePanelNarrow();
  const winMode = useWinMode(); // 0.1.6 „Балонче“: "normal" | "bubble" | "mini"
  useMiniGuard(); // the second click of a double click on the bubble never presses anything in the mini chat
  const [agentState, resetAgent] = useAgentEvents();

  const threadRef = useRef(null);
  const taRef = useRef(null);
  const filesInRef = useRef(null);
  const toastTimer = useRef(null);
  const payloads = useRef(new Map()); // user message id -> {text, items} as typed and attached (this session only, for a manual retry)
  const stream = useRef(null);         // {requestId, cid, mid} of the Real GPT answer being streamed
  const stopReq = useRef(new Set());   // Real GPT requestIds stopped while the attachments were still being stored
  const speaker = useRef(null);
  const recorder = useRef(null);
  const live = useRef({});             // latest values for handlers registered once
  const chatsRef = useRef(chats); chatsRef.current = chats;
  const SRef = useRef(S); SRef.current = S;
  const filesRef = useRef(files); filesRef.current = files;
  const busyRef = useRef(busy); busyRef.current = busy;
  const agentRef = useRef(agentState); agentRef.current = agentState;
  const canvasRef = useRef(canvas); canvasRef.current = canvas;
  const activeRef = useRef(active); activeRef.current = active;
  const canvasStash = useRef(new Map()); // chatId -> Canvas of that chat while another chat is shown
  const canvasDraft = useRef(null);      // unsaved typing in the open Canvas (kept as a version when it is put aside)
  const reqChat = useRef(new Map());     // Real GPT requestId -> chatId (agent canvas versions go to their own chat)
  const consentRef = useRef(rgConsent); consentRef.current = rgConsent;
  const cgpRef = useRef(cgp); cgpRef.current = cgp;
  const narrowRef = useRef(cgpNarrow); narrowRef.current = cgpNarrow;
  const mediaCache = useRef(new WeakMap()); // agent snapshot -> pictures allowed inline (see mediaOf)
  const act = useRef({});                    // handlers of the memoised message rows (read at call time)
  const keepBottom = useRef(null);           // distance from the bottom kept while earlier messages are added
  const canSaveHistory = useRef(true);

  const toast = useCallback((m) => {
    setToastMsg(m); clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToastMsg(null), Math.min(12000, Math.max(4200, String(m || "").length * 55)));
  }, []);
  const manageUsage = () => { Promise.resolve(ted.app.openExternal(RG_USAGE_URL)).catch(() => {}); closePop(); };
  const patch = useCallback(async (obj) => {
    setS((s) => ({ ...s, ...obj }));
    try { if ((await ted.store.setSettings(obj))?.ok !== false) return true; } catch { /* report the failed write below */ }
    toast("Настройките важат в този прозорец. Запазването им не успя.");
    return false;
  }, [toast]);
  const set = (k, v) => patch({ [k]: v });
  // E-mail watermark of this profile (see lib/chat.js readMark); stored in settings under the CRM user id.
  const markOf = (st) => readMark(st && st.emailMarks && typeof st.emailMarks === "object" ? st.emailMarks[user.id] : null);
  function bumpMark(fields) {
    const cur = markOf(SRef.current);
    const next = raiseMark(cur, fields);
    if (Object.keys(next).every((k) => next[k] === cur[k])) return;
    const all = SRef.current.emailMarks && typeof SRef.current.emailMarks === "object" ? SRef.current.emailMarks : {};
    const emailMarks = { ...all, [user.id]: next };
    SRef.current = { ...SRef.current, emailMarks }; // visible to the next event before React re-renders
    patch({ emailMarks });
  }
  const focusComposer = () => setTimeout(() => taRef.current && taRef.current.focus(), 30);
  const focusAfterSwitch = useRef(false); // set when the first message of a chat leaves the Home composer
  useEffect(() => {
    if (!focusAfterSwitch.current) return;
    focusAfterSwitch.current = false;
    if (taRef.current) taRef.current.focus(); else focusComposer();
  }, [active]);
  const closeAll = () => { closePop(); setSub(null); };

  // Connection status comes only from real request results.
  const track = useCallback((r) => {
    if (r && (r.ok || r.status)) setConn("ok");
    else if (r && (r.code === "network" || r.code === "timeout")) setConn("off");
    return r;
  }, []);
  const read = useCallback(async (tool, input2) => {
    try { return track(await ted.crm.read(tool, input2)) || { ok: false, error: "Няма отговор от програмата." }; }
    catch { return { ok: false, error: "Вътрешна грешка в програмата." }; }
  }, []);

  /* ---- Loading and saving ---- */
  useEffect(() => {
    let off = false;
    (async () => {
      const [st, saved] = await Promise.all([
        Promise.resolve(ted.store.getSettings()).catch(() => ({})),
        Promise.resolve(ted.store.loadChats()).catch(() => ({ chats: [] })),
      ]);
      if (off) return;
      const nextS = { ...DEF_SETTINGS, ...(st && typeof st === "object" ? st : {}) };
      // Избран преди друг модел или „Real GPT“: отговаря нашият Onyx и се казва веднъж. Агентът от n8n остава избран.
      const oldEngine = !REAL_GPT && nextS.engine !== "server", oldModel = !REAL_GPT && !isOnyxChoice(nextS.model) && !isN8n({ id: nextS.model });
      if (isOnyxChoice(nextS.model)) nextS.model = ""; // и записан под предишното име – същият модел, без бележка
      if (oldEngine) nextS.engine = "server";
      if (oldModel || (oldEngine && st.engine === "realgpt")) { nextS.model = ""; toast(OLD_MODEL_NOTE); }
      if (oldEngine || oldModel) Promise.resolve(ted.store.setSettings({ engine: nextS.engine, model: nextS.model })).catch(() => {});
      if (saved?.ok === false) {
        canSaveHistory.current = false;
        toast("Локалните чатове не се заредиха. Новите разговори остават само в този прозорец до следващо зареждане.");
      }
      const list = cleanChats(saved && saved.chats, { sessionCut: sessionCuts.get(user.id) });
      sessionCuts.delete(user.id);
      setS(nextS); SRef.current = nextS;
      setChats(list);
      // An interrupted request may have prepared a draft that no card shows: older cards must not send.
      const cut = newestInterrupted(list);
      if (cut) bumpMark({ unsureAt: cut });
      setLoaded(true);
    })();
    return () => { off = true; };
  }, []);

  useEffect(() => {
    if (!loaded) return undefined;
    refreshCases(); refreshRg(); // the server's model list: only when needed (below)
    if (!remembered) toast(SESSION_NOTE);
    const offs = [];
    // Streamed text is drawn at most every DELTA_MS: one render (and one Markdown parse of the answer) per batch of
    // deltas instead of one per delta – a long answer stays smooth on an older laptop (0.1.5 review F2).
    const q = { requestId: null, text: null, add: "", timer: null };
    const flush = () => {
      q.timer = null;
      const s = stream.current;
      if (!s || s.requestId !== q.requestId) { q.text = null; q.add = ""; return; }
      const { text, add } = q;
      q.text = null; q.add = "";
      updMsg(s.cid, s.mid, (m) => ({ ...m, text: text != null ? text + add : (m.text || "") + add }));
    };
    offs.push(ted.realgpt.onDelta((d) => {
      const s = stream.current;
      if (!s || !d || d.requestId !== s.requestId) return;
      if (q.requestId !== d.requestId) { q.requestId = d.requestId; q.text = null; q.add = ""; }
      if (typeof d.text === "string") { q.text = d.text; q.add = ""; } else q.add += d.delta || "";
      if (!q.timer) q.timer = setTimeout(flush, DELTA_MS);
    }));
    offs.push(() => clearTimeout(q.timer));
    // Agent events the shell acts on itself (steps and files go to the FEATURES reducer of useAgentEvents).
    offs.push(ted.realgpt.onEvent((ev) => live.current.onAgentEvent(ev)));
    offs.push(ted.video.onEvent((job) => { if (job && job.id) setVideoJobs((j) => ({ ...j, [job.id]: job })); }));
    offs.push(ted.scheduled.onDue((d) => live.current.onDue(d)));
    offs.push(ted.chatgpt.onState((st) => { if (st && typeof st === "object") { setCgpSt(st); if (st.open === false && cgpRef.current) setCgp(false); } }));
    offs.push(ted.social.onState((st) => { if (st && typeof st === "object") { setSocSt(st); if (st.open === false && socRef.current) setSoc(false); } }));
    Promise.resolve(ted.updates.state()).then((u) => { if (u && typeof u === "object") setUpd(u); }).catch(() => {});
    offs.push(ted.updates.onChange((u) => { if (u && typeof u === "object") { setUpd(u); if (u.status === "ready" || u.status === "available") setUpdHidden(false); } }));
    // 0.1.13: след рестарта – „Тед е обновен до версия …“ веднъж
    Promise.resolve(ted.app.info()).then((i) => {
      const v = i && i.version ? String(i.version).replace(/-web$/, "") : "";
      if (!v) return;
      let prev = null; try { prev = localStorage.getItem("ted:lastVersion"); localStorage.setItem("ted:lastVersion", v); } catch { /* no storage */ }
      if (prev && prev !== v) toast("✓ Тед е обновен до версия " + v + ".");
    }).catch(() => {});
    return () => { offs.forEach((un) => { if (typeof un === "function") un(); }); };
  }, [loaded]);

  // Local history: debounced, without temporary chats and without transient flags.
  useEffect(() => {
    if (!loaded || !canSaveHistory.current) return undefined;
    const t = setTimeout(async () => {
      // A Real GPT answer with Ted's tools that is still running keeps its steps so far: if the window state reloads
      // (session ended, restart, crash) the finished CRM writes are still listed; a waiting card shows as cut off.
      const cutAgent = (m) => {
        const u = unfinished(m);
        if (!m.agentOn || !m.requestId) return u;
        const { email: _e, ...snap } = agentSnapshot(agentRef.current, m.requestId) || {};
        if (!(snap.steps && snap.steps.length) && !(snap.files && snap.files.length)) return u;
        return { ...u, agent: { ...snap, steps: (snap.steps || []).map((x) => (x.status === "wait" ? { ...x, status: "run" } : x)) } };
      };
      const keep = chats.filter((c) => !c.temporary).map((c) => ({ ...c, messages: c.messages.map((m) => (m.streaming ? cutAgent(m) : m)) }));
      let r;
      try { r = await ted.store.saveChats(keep); } catch { r = { ok: false }; }
      if (r && r.ok === false && !live.current.saveWarned) { live.current.saveWarned = true; toast(r.error || "Чатовете не могат да се запазят на този компютър."); }
    }, 500);
    return () => clearTimeout(t);
  }, [chats, loaded, agentState]);

  useEffect(() => () => {
    drafts.set(user.id, inputStore.get());
    const b = busyRef.current;
    if (b && b.cut) sessionCuts.set(user.id, new Set([b.cut]));
    if (speaker.current) speaker.current.stop();
    if (recorder.current) recorder.current.cancel();
    clearTimeout(toastTimer.current);
  }, []);

  useEffect(() => { const el = threadRef.current; if (el && atBottom) el.scrollTop = el.scrollHeight; }, [active, chats, busy, agentState, approvals]);
  useEffect(() => { setAtBottom(true); }, [active]);
  // The mini chat opened from the bubble: the employee can type at once (the chat and the unsent text are as they were).
  useEffect(() => { if (winMode === "mini") focusComposer(); }, [winMode]);
  // Earlier messages were added above: the view stays where the employee was reading.
  useLayoutEffect(() => {
    const el = threadRef.current; const d = keepBottom.current;
    keepBottom.current = null;
    if (el && d != null) el.scrollTop = Math.max(0, el.scrollHeight - d);
  }, [win]);
  useEffect(() => {
    if (loaded && models.length && S.model && !models.some((m) => m.id === S.model)) { patch({ model: "" }); toast("Избраният агент вече не е наличен – отговаря " + ONYX_NAME + "."); }
  }, [models, loaded]);
  // The calendar row of „Плъгини“ shows the result of a real read, made when that list is first on screen.
  useEffect(() => { if (loaded && cal.status === "idle" && (view === "plugins" || (S.mode === "work" && view === "chat" && !active))) checkCal(); }, [loaded, view, S.mode, active]);

  useEffect(() => {
    // The mini chat's Esc: whether anything else takes it is decided first (capture phase on window, before any handler).
    let escFree = false;
    const escPre = (e) => { if (e.key === "Escape") escFree = escIsFree(e.target); };
    const k = (e) => {
      const key = (e.key || "").toLowerCase(); const mod = e.ctrlKey || e.metaKey; const f = live.current;
      if (mod && e.shiftKey && e.code === "Space") { e.preventDefault(); setQuick(true); }
      else if (!ted.web && mod && e.shiftKey && (key === "b" || e.code === "KeyB")) { e.preventDefault(); toBubble(); }
      // The mini chat: Esc goes back to the bubble (after any menu/dialog has taken its own Esc).
      else if (key === "escape" && !e.shiftKey && !mod && f.winMode === "mini" && !e.defaultPrevented && escFree) { e.preventDefault(); toBubble(); }
      else if (mod && key === "k") { e.preventDefault(); setModal("search"); }
      else if (mod && e.shiftKey && key === "o") { e.preventDefault(); f.newChat(); }
      else if (mod && e.shiftKey && key === "s") { e.preventDefault(); f.toggleMini(); }
      else if (mod && key === "/") { e.preventDefault(); setModal("help"); }
      else if (mod && e.shiftKey && key === "c") { e.preventDefault(); if (f.lastAnswer) f.copy(f.lastAnswer); }
      else if (e.shiftKey && key === "escape") { e.preventDefault(); if (taRef.current) taRef.current.focus(); }
    };
    // A file dropped outside the composer must never navigate the window.
    const stopDrop = (e) => { e.preventDefault(); };
    window.addEventListener("keydown", escPre, true);
    document.addEventListener("keydown", k); window.addEventListener("dragover", stopDrop); window.addEventListener("drop", stopDrop);
    return () => { window.removeEventListener("keydown", escPre, true); document.removeEventListener("keydown", k); window.removeEventListener("dragover", stopDrop); window.removeEventListener("drop", stopDrop); };
  }, []);

  // The server's model list (/api/assistant {action:"models"}, no AI on the server) is read only when it is needed:
  // the Ted server engine is active, or a model menu / Settings opens. With Real GPT nothing goes to /api/assistant
  // at start (0.1.5 review).
  const modelsAsked = useRef(false);
  useEffect(() => {
    if (!loaded || modelsAsked.current) return;
    const want = S.engine !== "realgpt" || (pop && (pop.id === "model" || pop.id === "adv")) || modal === "settings";
    if (want) { modelsAsked.current = true; refreshModels(); }
  }, [loaded, S.engine, pop, modal]);

  /* ---- Server data ---- */
  // fresh === true: „Проверка на връзката“ asks the server now (MAIN keeps the list 10 minutes otherwise, §2). Strict,
  // because the menus use refreshModels as a click handler (the click event is not a request for a fresh list).
  async function refreshModels(fresh) {
    let r; try { r = track(await ted.api.models(fresh === true ? { fresh: true } : undefined)); } catch { r = { ok: false, error: "Вътрешна грешка в програмата." }; }
    if (r && r.ok) { setModels(chatModels(r.models)); setOnyx(r.onyx && typeof r.onyx === "object" ? r.onyx : null); setModelKeys(r.keys && typeof r.keys === "object" ? r.keys : {}); setModelsErr(""); }
    else setModelsErr((r && r.error) || "Няма връзка със сървъра.");
    try {
      const listed = await ted.api.models({ approvals: "list" });
      if (listed && Array.isArray(listed.approvals)) setDbApprovals(listed.approvals.filter((a) => a && a.state === "pending"));
    } catch { /* DB approvals stay optional so live CRM chat keeps working */ }
    return r;
  }
  async function refreshCases() {
    const r = await read("cases.list", { status: "open" });
    if (r.ok) setCases({ status: "ok", items: Array.isArray(r.result && r.result.cases) ? r.result.cases : [], error: "" });
    else setCases((c) => ({ status: "error", items: c.items, error: r.error || "Казусите не се заредиха." }));
  }
  async function checkConn() {
    const r = await refreshModels(true);
    toast(r && r.ok ? "Сървърът на Тед отговаря." : "Няма връзка със сървъра: " + ((r && r.error) || "грешка"));
  }
  async function checkCal() {
    setCal({ status: "loading" });
    const from = new Date(); const to = new Date(Date.now() + 14 * 86400000);
    const r = await read("calendar.list", { from: from.toISOString().slice(0, 10), to: to.toISOString().slice(0, 10) });
    if (!r.ok) { setCal({ status: "error", error: r.error || "Календарът не се зареди." }); return; }
    const x = r.result || {};
    const list = Array.isArray(x) ? x : Array.isArray(x.events) ? x.events : Array.isArray(x.items) ? x.items : [];
    setCal({ status: "ok", at: now(), text: list.length ? list.length + " събития в следващите 14 дни" : "Няма събития в следващите 14 дни" });
  }
  // `again === true`: this load follows a status refresh it asked for itself (never a click's event object).
  async function loadRgModels(again) {
    let r; try { r = await ted.realgpt.models(); } catch { r = { ok: false, error: "Вътрешна грешка в програмата." }; }
    const v = rgModelsView(r, again === true);
    setRgModels(v.models); setRgErr(v.err);
    if (v.refresh) refreshRg(true); // the connection ended meanwhile: the banner shows „Продължи с ChatGPT“ (review F9)
  }
  async function loadConsent() {
    let r; try { r = await ted.realgpt.consent(); } catch { r = null; }
    setRgConsent(r && r.ok ? (r.consent === "all" || r.consent === "text" ? r.consent : null) : null);
  }
  async function setConsent(choice) {
    let r; try { r = await ted.realgpt.setConsent(choice); } catch { r = null; }
    if (r && r.ok) { setRgConsent(r.consent === "all" || r.consent === "text" ? r.consent : choice); consentRef.current = r.consent || choice; return true; }
    toast((r && r.error) || "Изборът не беше записан.");
    return false;
  }
  function applyRg(st, again) {
    const s = st && st.connected ? st : { connected: false, ...(st && st.storage === false ? { storage: false } : {}) };
    setRg(s);
    // Disconnected: the last list stays, so the chosen model keeps its name next to the „ChatGPT не е свързан“ banner
    // (the menu offers only „Продължи с ChatGPT“ until the next sign-in reloads it).
    if (s.connected && s.planEnabled !== false) loadRgModels(again === true);
    if (s.connected) loadConsent(); else setRgConsent(null);
    // 0.1.5 (owner: nothing may silently switch to another AI): a lost ChatGPT connection never changes the engine.
    // Sending stays blocked with „Продължи с ChatGPT“ (the composer banner) until the employee signs in again or
    // picks „Тед Асистент · Сървър“ himself from the model menu.
  }
  async function refreshRg(again) {
    let st; try { st = await ted.realgpt.status(); } catch { st = null; }
    applyRg(st, again === true);
    setRgKnown(true);
  }
  async function rgSignOut() {
    let r; try { r = await ted.realgpt.signOut(); } catch { r = { ok: false, error: "Вътрешна грешка в програмата." }; }
    if (!r || r.ok === false) {
      // The tokens may still be saved: keep showing the real status and say so.
      toast("Връзката с Real GPT не беше премахната: " + ((r && r.error) || "грешка") + ".");
      refreshRg(); closeAll();
      return false;
    }
    applyRg({ connected: false });
    setModal((m) => (m === "realgpt" ? null : m)); closeAll();
    toast(r.revoked ? "Връзката с Real GPT е прекъсната." : "Връзката е премахната от този компютър. Отдалеченото прекратяване не е потвърдено – прекъснете я и от ChatGPT → Settings.");
    return true;
  }
  function signOutAll() {
    setConfirm({ title: "Изход от CRM и ChatGPT?", text: "Сесията в CRM и връзката с ChatGPT ще бъдат прекратени на този компютър. Запазените тук чатове остават за следващото ви влизане.",
      ok: async () => { if (rg.connected) { const ok = await rgSignOut(); if (!ok) return; } setModal(null); onLogout(); } });
  }
  async function openCase(id, tab) {
    setView("case"); setDrawer(false); closeAll(); setCaseTab(tab === "folder" || tab === "facts" || tab === "chats" ? tab : "history");
    setCaseView({ id, status: "loading" });
    const r = await read("cases.get", { id });
    setCaseView((cv) => (cv && cv.id === id ? (r.ok ? { id, status: "ok", data: r.result || {} } : { id, status: "error", error: r.error || "Казусът не се зареди." }) : cv));
  }
  async function createCase(title, clientName) {
    if (caseBusy) return;
    setCaseBusy(true);
    let r; try { r = await ted.cases.create({ title, clientName: clientName || undefined }); } catch { r = { ok: false, error: "Вътрешна грешка в програмата." }; }
    // The request left this computer and its outcome is unknown (timeout, 5xx): the list shows whether the case exists.
    if (r && !r.ok && r.maybeExecuted) await refreshCases();
    setCaseBusy(false);
    if (!r || !r.ok) { toast(r && r.maybeExecuted ? "Не е ясно дали казусът е създаден: " + (r.error || "няма отговор от сървъра.") + " Вижте в „Проекти“, преди да опитате отново." : "Казусът не се създаде: " + ((r && r.error) || "грешка")); return; }
    const made = { id: r.result.id, title: r.result.title || title, client: clientName || "" };
    setCases((c) => ({ ...c, items: c.items.some((x) => x.id === made.id) ? c.items : [made, ...c.items] }));
    setModal(null); toast("📁 Казусът е създаден.");
    refreshCases(); openCase(made.id);
  }

  /* ---- Chats ---- */
  const chat = chats.find((c) => c.id === active) || null;
  const caseId = chat ? chat.caseId : draftCase;
  const curCase = caseId ? (cases.items.find((c) => c.id === caseId) || { id: caseId, title: (chat && chat.caseTitle) || "Казус" }) : null;
  const role = roleOf(S.role) || ROLES[0];
  const mode = modeOf(S.mode);
  const rgModel = rgModels.find((m) => m.slug === S.rgModel);
  const rgLabel = rgModel ? rgModel.displayName : S.rgModel || "";
  const serverModel = models.find((m) => m.id === S.model);
  const rgOn = S.engine === "realgpt";
  const rgTools = rgOn && rg.connected && rgConsent === "all";
  // Кой отговаря, на бутона: пълното име на нашия модел или агентът на Тед в n8n.
  const serverLabel = !serverModel ? (isN8n({ id: S.model }) ? "Тед (n8n)" : ONYX_NAME) : /^n8n:/.test(serverModel.id) ? "Тед (n8n) · " + serverModel.name : /^ant:/.test(serverModel.id) ? "Real Claude · " + serverModel.name : /^oai:/.test(serverModel.id) ? "Real GPT · " + serverModel.name : serverModel.name;
  const modelLabel = rgOn ? "Real GPT" + (rgLabel ? " · " + rgLabel : "") : serverLabel;
  // 0.1.13.4 Дот: създаденият агент (null → „Дот“ отваря настройката), неговият разговор и долната лента
  const dotS = S.dot && typeof S.dot === "object" && S.dot.created ? S.dot : null;
  const inDot = !!(dotS && chat && chat.dot === "main" && view === "chat");
  // ← → в горната лента (0.1.13.5, като в ChatGPT): история на местата в програмата (чатове, страници, казуси).
  const navKey = view + "|" + (view === "chat" ? active || "" : view === "case" && caseView ? caseView.id : "");
  useEffect(() => {
    const h = navRef.current;
    if (h.list[h.i] && h.list[h.i].k === navKey) return;
    h.list = h.list.slice(0, h.i + 1).concat({ k: navKey, view, active, caseId: caseView ? caseView.id : null });
    if (h.list.length > 50) h.list.shift();
    h.i = h.list.length - 1;
    setNavPos({ i: h.i, n: h.list.length });
  }, [navKey]);
  function navGo(d) {
    const h = navRef.current, e = h.list[h.i + d];
    if (!e) return;
    h.i += d; setNavPos({ i: h.i, n: h.list.length });
    if (e.view === "chat") { if (e.active && chatsRef.current.some((c) => c.id === e.active && !c.archived)) openChat(e.active); else newChat(); }
    else if (e.view === "case" && e.caseId) openCase(e.caseId);
    else openView(e.view);
  }
  const pins = Array.isArray(S.tabPins) ? S.tabPins.filter((v) => TOOLS.some((t) => t.v === v)).slice(0, MAX_PINS) : DEF_PINS;
  const tabNow = view === "dot" || view === "dotsetup" || inDot ? "dot" : view !== "chat" && pins.includes(view) ? view : view === "chat" && !moreOpen ? "home" : "";
  const dotBusy = !!(busy && chats.some((c) => c.dot && c.id === busy.chatId));
  const dotNew = !!(dotS && !inDot && chats.some((c) => c.dot === "main" && (c.updatedAt || 0) > dotSeen && (c.messages || []).some((m) => m.cloud && ["confirm", "login", "user"].includes(m.cloud.status))));
  function pinTool(v) {
    const on = pins.includes(v);
    const next = on ? pins.filter((x) => x !== v) : [...pins, v].slice(-MAX_PINS);
    patch({ tabPins: next });
    toast(on ? "Откачено от лентата." : "Закачено в лентата.");
  }
  const goDotRef = useRef(null); goDotRef.current = () => goDot();
  const pcChat = pc && pc.cid ? chats.find((c) => c.id === pc.cid) : null;
  const pcMsg = pcChat && pc.mid ? (pcChat.messages || []).find((m) => m.id === pc.mid) || null : null;
  const pcLive = pcMsg && pcMsg.cloud && pcMsg.cloud.status === "running" ? { shot: pcMsg.cloud.shot, url: pcMsg.cloud.url, title: pcMsg.cloud.title, w: pcMsg.cloud.w, h: pcMsg.cloud.h } : null;
  const newestEmail = useMemo(() => newestEmailId(chats), [chats]);
  const mark = markOf(S);
  const visible = chats.filter((c) => !c.archived && !c.temporary);
  const pinned = visible.filter((c) => c.pinned).sort((a, b) => b.updatedAt - a.updatedAt);
  const recentChats = visible.filter((c) => !c.pinned).sort((a, b) => b.updatedAt - a.updatedAt).slice(0, CHATS_SHOWN);

  function updChat(id, fn) { setChats((cs) => cs.map((c) => (c.id === id ? fn(c) : c))); }
  function updMsg(cid, mid, fn) { updChat(cid, (c) => ({ ...c, messages: c.messages.map((m) => (m.id === mid ? fn(m) : m)) })); }
  function dropTemp(keepId) {
    // A temporary chat that is dropped while Ted answers in it has no thread to wait in (as delChat): stop waiting.
    const b = busyRef.current;
    if (b && b.chatId !== keepId && chatsRef.current.some((c) => c.temporary && c.id === b.chatId)) stop();
    setChats((cs) => (cs.some((c) => c.temporary && c.id !== keepId) ? cs.filter((c) => !c.temporary || c.id === keepId) : cs));
  }
  // The Canvas belongs to one chat: switching chats puts it aside and shows the other chat's own (or none), so its
  // text never goes with a question in another chat (security review).
  function switchCanvas(toId) {
    const cv = canvasRef.current;
    const key = toId || "";
    if (cv && (cv.chatId || "") === key) return;
    if (cv) {
      let keep = cv;
      const d = canvasDraft.current;
      if (typeof d === "string") {
        const v = Math.max(...cv.versions.map((x) => x.v)) + 1;
        keep = { ...cv, versions: [...cv.versions, { v, text: d, at: now(), label: "ваша незапазена редакция" }], cur: v };
      }
      canvasStash.current.set(cv.chatId || "", keep);
    }
    canvasDraft.current = null;
    const next = canvasStash.current.get(key) || null;
    canvasStash.current.delete(key);
    canvasRef.current = next;
    setCanvas(next);
  }
  function newChat(forCase) {
    dropTemp(null); setActive(null); setView("chat"); setDraftCase(forCase || null); setDrawer(false); setInput(""); setFiles([]); setHints([]); setTemp(false); setEditing(null); closeAll();
    switchCanvas(null);
    focusComposer();
  }
  function openChat(id) { dropTemp(id); switchCanvas(id); setActive(id); setView("chat"); setDrawer(false); setEditing(null); }
  function openView(v) { setView(v); setDrawer(false); closeAll(); }
  function delChat(id) {
    const b = busyRef.current;
    if (b && b.chatId === id) stop(); // a deleted chat has no thread to wait in: stop waiting, otherwise the Home shows a lone "Спри"
    setChats((cs) => cs.filter((c) => c.id !== id)); if (active === id) setActive(null);
    canvasStash.current.delete(id); // a deleted chat takes its Canvas with it
    if (canvasRef.current && canvasRef.current.chatId === id) { canvasRef.current = null; setCanvas(null); }
  }
  function askDelete(c) { setConfirm({ title: "Изтриване на чата?", text: "„" + c.title + "“ ще бъде изтрит от този компютър. Данните в CRM и паметта на Тед на сървъра не се променят.", ok: () => delChat(c.id) }); }
  function openCanvas(b) { if (cgpRef.current) closePanel(); const txt = String(b.text || ""); setCanvas({ uid: uid("cv_"), title: b.title || "Документ", kind: b.kind || "doc", versions: [{ v: 1, text: txt, at: now() }], cur: 1, chatId: activeRef.current || null }); }
  function openSettings(tab) { closeAll(); setDrawer(false); setSetTab(tab || "general"); setModal("settings"); }

  async function copy(text) {
    let r; try { r = await ted.app.copy(String(text || "")); } catch { r = null; }
    toast(r && r.ok ? "📋 Копирано" : "Копирането не успя. Маркирайте текста ръчно.");
  }
  // „Разклони чата“ (0.1.13.5): копие на разговора, което продължава отделно (оригиналът не се променя).
  function forkChat(id) {
    const c = chatsRef.current.find((x) => x.id === id);
    if (!c) return;
    const nid = uid("c_");
    const msgs = (c.messages || []).filter((m) => !m.streaming).map((m) => ({ ...m, id: uid("m_") }));
    setChats((cs) => [{ ...c, id: nid, title: String(c.title || "Чат").slice(0, 70) + " (разклонение)", dot: undefined, pinned: false, temporary: false, archived: false, updatedAt: now(), messages: msgs }, ...cs]);
    openChat(nid);
    toast("Разклонението е отделен чат – оригиналът не се променя.");
  }
  async function exportChat(id) {
    const c = chatsRef.current.find((x) => x.id === id);
    if (!c) return;
    let r; try { r = await ted.app.saveFile({ suggestedName: safeFileName(c.title, "md"), text: chatMarkdown(c) }); } catch { r = { ok: false, error: "Файлът не можа да се запише." }; }
    if (r && r.ok) toast("✅ Запазено: " + r.path); else if (r && !r.canceled) toast(r.error || "Файлът не можа да се запише.");
  }
  async function clearLocal() {
    let r; try { r = await ted.store.clearLocal(); } catch { r = { ok: false }; }
    if (r && r.ok) {
      canSaveHistory.current = true;
      setChats([]); setActive(null); toast(ted.web ? "Чатовете в този браузър са изтрити." : "Чатовете на този компютър са изтрити.");
    } else if (r && !r.canceled) toast(r.error || "Локалните чатове не бяха изтрити.");
  }
  async function toggleCompact() {
    const on = !SRef.current.compact;
    let r; try { r = await ted.app.setCompact(on); } catch { r = null; }
    if (r && r.ok) set("compact", on); else toast("Размерът на прозореца не можа да се смени.");
    closeAll();
  }

  /* ---- „ChatGPT панел“ (0.1.7, §23): chatgpt.com in the main window – opened only by the employee's click ---- */
  // args: {prompt} (a card: MAIN builds https://chatgpt.com/?q=<prompt>), {bare:true} or {} (as it was).
  async function openPanel(args) {
    let r; try { r = await ted.chatgpt.open(args || {}); } catch { r = { ok: false, error: "Панелът ChatGPT не можа да се отвори." }; }
    if (r && r.ok) {
      if (socRef.current) closeSocial();
      closeAll(); setDrawer(false);
      if (ted.web) return r;
      setCgp(true);
      if (live.current.winMode === "mini") toNormal(); // no panel in the mini chat: the normal window shows it (§22)
    }
    return r || { ok: false, error: "Панелът ChatGPT не можа да се отвори." };
  }
  function closePanel() {
    setCgp(false);
    Promise.resolve(ted.chatgpt.close()).catch(() => {});
  }
  /* ---- „Чатове“ (0.1.9, §24): the round buttons open the real Messenger / Instagram / WhatsApp in a rounded card ---- */
  async function openSocial(site) {
    if (socRef.current && socSt.site === site) { closeSocial(); return; } // the same button again closes the card
    let r; try { r = await ted.social.open({ site }); } catch { r = { ok: false, error: "Чатът не можа да се отвори." }; }
    if (r && r.ok) {
      if (cgpRef.current) closePanel();
      closeAll(); setDrawer(false); setSoc(true);
      if (live.current.winMode === "mini") toNormal();
    } else if (r && r.code === "external") { if (r.error) toast(r.error); }
    else toast((r && r.error) || "Чатът не можа да се отвори.");
  }
  function closeSocial() {
    setSoc(false);
    Promise.resolve(ted.social.close()).catch(() => {});
  }
  // „📋 Добави снимката в чата“: MAIN reads the clipboard's picture (only now) and it is attached like a picked file.
  async function addPanelImage() {
    if (cgpAdding) return;
    setCgpAdding(true);
    let r; try { r = await ted.chatgpt.clipboardImage(); } catch { r = null; }
    setCgpAdding(false);
    const file = clipFile(r);
    if (!file) { toast((r && r.error) || "В клипборда няма снимка."); return; }
    if (view !== "chat") setView("chat");
    const added = await attach([file]); // the same limits as a picked file (count, size, engine)
    if (added && added.items && added.items.length && !added.errors.length) {
      // Narrow layout (≤ 899 px): the panel covers the composer – back to the chat, where the picture now waits in it.
      if (narrowRef.current) closePanel();
      toast("📋 Снимката от ChatGPT е добавена към съобщението – напишете въпроса и изпратете.");
    }
  }

  /* ---- Canvas: the open document goes with the next Real GPT question; the agent adds new versions ---- */
  function canvasCtx(cid) {
    const cv = canvasRef.current;
    if (!cv || (cv.chatId && cv.chatId !== cid)) return null; // only the Canvas of the asking chat goes along
    const cur = cv.versions.find((v) => v.v === cv.cur) || cv.versions[0];
    return cur ? { title: String(cv.title || "Документ").slice(0, 120), text: String(cur.text || "").slice(0, 200000), version: cur.v } : null;
  }
  // chatId = the chat of the request that made the version: shown if that chat's Canvas is on screen, else kept aside.
  function addCanvasVersion(c, chatId) {
    const text = String((c && c.text) || "");
    const label = "ChatGPT: " + String((c && c.label) || "нова версия").slice(0, 60); // Real GPT's update_canvas
    const grow = (cv) => {
      if (!cv) return { uid: uid("cv_"), title: (c && c.title) || "Документ", kind: "doc", versions: [{ v: 1, text, at: now(), label }], cur: 1, chatId: chatId || null };
      const v = Math.max(...cv.versions.map((x) => x.v)) + 1;
      return { ...cv, title: (c && c.title) || cv.title, versions: [...cv.versions, { v, text, at: now(), label }], cur: v };
    };
    const shown = canvasRef.current;
    const here = shown ? (shown.chatId || null) === (chatId || null) : (chatId || null) === (activeRef.current || null);
    if (here || !chatId) { const next = grow(shown); canvasRef.current = next; setCanvas(next); return; }
    canvasStash.current.set(chatId, grow(canvasStash.current.get(chatId) || null));
  }
  async function exportCanvas(format) {
    const cv = canvasRef.current;
    if (!cv) return;
    if ((format === "docx" || format === "pdf") && SRef.current.engine === "realgpt" && rg.connected && consentRef.current === "all") {
      send("Експортирай документа от Canvas („" + cv.title + "“) като ." + format + " файл с create_document. Не променяй текста.");
      return;
    }
    const cur = cv.versions.find((v) => v.v === cv.cur) || cv.versions[0];
    let r; try { r = await ted.app.saveFile({ suggestedName: safeFileName(cv.title, "md"), text: String((cur && cur.text) || "") }); } catch { r = { ok: false, error: "Файлът не можа да се запише." }; }
    if (r && r.ok) toast("✅ Запазено: " + r.path + ((format === "docx" || format === "pdf") ? " (като .md)" : ""));
    else if (r && !r.canceled) toast(r.error || "Файлът не можа да се запише.");
  }

  /* ---- Attachments ---- */
  async function attach(list) {
    closeAll();
    if (!list || !list.length) return;
    const r = await addFiles(list, filesRef.current, { engine: SRef.current.engine, files: ted.files });
    if (r.items.length) setFiles((fs) => [...fs, ...r.items]);
    if (r.errors.length) toast(r.errors.join(" ")); // every refused file is named, not only the first
    focusComposer();
    return r;
  }
  function attachRefs(refs, text) {
    const room = Math.max(0, 6 - filesRef.current.filter((f) => f.kind === "ref").length);
    if (refs.length > room) toast("Най-много 6 препратки към CRM на съобщение.");
    setFiles((fs) => [...fs, ...refs.slice(0, room)]);
    setModal(null);
    if (text) setInput((v) => v || text);
    focusComposer();
  }
  async function loadRecent() {
    setRecent({ status: "loading", items: [] });
    let r; try { r = await ted.library.list({ limit: 8 }); } catch { r = null; }
    setRecent(r && r.ok ? { status: "ok", items: (r.items || []).slice(0, 8) } : { status: "error", items: [], error: (r && r.error) || "Библиотеката не се зареди." });
  }
  // A library file: Real GPT gets its store id; Тед (сървър) gets the bytes like a freshly picked file.
  async function pickRecent(f) {
    closeAll();
    if (SRef.current.engine === "realgpt") {
      if (filesRef.current.filter((x) => x.kind !== "ref").length >= LIMITS.rgFiles) { toast(`Най-много ${LIMITS.rgFiles} файла на съобщение.`); return; }
      setFiles((fs) => (fs.some((x) => x.fileId === f.id) ? fs : [...fs, libItem(f)])); focusComposer(); return;
    }
    let r; try { r = await ted.files.read({ id: f.id }); } catch { r = null; }
    if (!r || !r.ok || !r.data) { toast((r && r.error) || "Файлът не можа да се прочете."); return; }
    attach([new File([r.data], r.name || f.name, { type: r.mime || f.mime || "" })]);
  }

  /* ---- Hints of the „+“ menu: Real GPT gets them as tags; Тед (сървър) as a visible text prefix ---- */
  function toggleHint(id) {
    closeAll();
    const h = hintOf(id);
    if (!h) return;
    if (hints.includes(id)) { setHints((x) => x.filter((y) => y !== id)); focusComposer(); return; }
    // „Режим „План““ is always a text prefix (Real GPT has no „plan“ hint tag).
    if (SRef.current.engine !== "realgpt" || id === "plan") { setInput((v) => (v.startsWith(h.prefix) ? v : h.prefix + v)); focusComposer(); return; }
    setHints((x) => [...x, id]);
    focusComposer();
  }

  /* ---- Voice ---- */
  // The voice („Чуй“, диктовка, гласов режим) runs on Ted's server with Google Gemini – another AI. With Real GPT it is
  // used only after the employee says yes once per session; Real GPT answers are never read aloud by themselves
  // (0.1.5 review: the owner's rule „no other AI in Real GPT“; the voice is the one disclosed exception).
  const voiceOk = useRef(false);
  function voiceGate(run) {
    if (SRef.current.engine !== "realgpt" || voiceOk.current) return run();
    setConfirm({
      title: "Гласът не е от вашия ChatGPT план",
      text: "„Чуй“, диктовката и гласовият режим ползват гласа на сървъра на Тед (Google Gemini) – друг изкуствен интелект, не ChatGPT. Текстът на отговора или записът от микрофона отиват там. Да ги ползвам ли до затваряне на програмата?",
      okLabel: "Да, ползвай гласа",
      ok: () => { voiceOk.current = true; run(); },
    });
    return undefined;
  }
  function getSpeaker() { if (!speaker.current) speaker.current = createSpeaker(); return speaker.current; }
  function stopSpeak() { if (speaker.current) speaker.current.stop(); setSpeaking(null); }
  // Reads a text aloud; resolves when it ends. id marks which button shows "stop".
  async function speak(text, id) {
    const key = id || "voice";
    setSpeaking(key);
    const r = await getSpeaker().speak(text, { voice: SRef.current.voice, style: SRef.current.style });
    setSpeaking((x) => (x === key ? null : x));
    return r;
  }
  async function toggleSpeak(text, id) {
    if (speaking === id) { stopSpeak(); return; }
    voiceGate(async () => {
      const r = await speak(text, id);
      if (r && !r.ok) toast(r.error);
    });
  }
  async function toggleRec() {
    if (rec === "busy") return;
    if (!rec && SRef.current.engine === "realgpt" && !voiceOk.current) { voiceGate(() => live.current.toggleRec()); return; }
    if (rec) {
      const r = recorder.current; recorder.current = null;
      if (!r) { setRec(null); return; }
      setRec("busy");
      const out = await r.stop();
      if (!out.ok) { setRec(null); toast(out.error); return; }
      let t; try { t = track(await ted.voice.transcribe({ mime: out.mime, data: out.data })); } catch { t = { ok: false }; }
      setRec(null);
      if (!t || !t.ok) { toast((t && t.error) || "Разпознаването не успя."); return; }
      const said = String(t.text || "").trim();
      if (!said) { toast("Не чух нищо – опитайте отново."); return; }
      // While Ted answers the recognised text waits in the composer (it would be refused and lost otherwise).
      if (SRef.current.dictSend && !busyRef.current) live.current.send(said, { voice: true }); else { setInput((v) => (v ? v + " " + said : said)); focusComposer(); }
      return;
    }
    const r = await startRecorder({ maxMs: 120000, onLimit: () => live.current.toggleRec() });
    if (!r.ok) { toast(r.error); return; }
    recorder.current = r; setRec({ t0: now() });
  }

  /* ---- Sending ---- */
  function appendLocal(cid, userMsg, text) {
    updChat(cid, (c) => ({ ...c, updatedAt: now(), messages: [...c.messages, userMsg, { id: uid("m_"), role: "assistant", local: true, text, time: now() }] }));
  }
  // The request as it goes to one engine (also used again by a manual retry, which may switch the engine).
  // textOnly: the „Само текст“ retry of one Real GPT answer (images inline, no tools, no file reads).
  // The „Само текст“ retry does what its card promises („без CRM, интернет и файлове“): files only the tools could read
  // (PDF, other) are left out and named (`left`), instead of refusing the retry.
  function prepare(engine, text, itemsIn, textOnly) {
    const readable = (f) => f.kind === "image" || f.kind === "text" || f.kind === "ref" || (f.kind === "doc" && f.text != null);
    const items = textOnly ? itemsIn.filter(readable) : itemsIn;
    const left = textOnly ? itemsIn.filter((f) => !readable(f)).map((f) => f.name) : [];
    const tools = engine === "realgpt" && consentRef.current === "all" && !textOnly;
    const problem = engineProblem(engine, items, tools);
    if (problem) return { ok: false, error: problem };
    if (engine === "realgpt") {
      const c = composeText(text, items, 0, !tools);
      return { ok: true, text: c.text, cut: false, left, images: tools ? [] : items.filter((f) => f.kind === "image").map((f) => ({ mime: f.mime, data: f.data })),
        uploads: tools ? items.filter((f) => f.kind !== "ref" && f.kind !== "text") : [] };
    }
    const c = composeText(text, items, LIMITS.serverText, true);
    // MAIN rejects (never truncates) a server message over 8000 chars; CRM reference lines count too.
    if (c.text.length > LIMITS.serverText) return { ok: false, error: "Съобщението заедно с препратките към CRM е над 8000 знака – съкратете го." };
    return { ok: true, text: c.text, cut: c.cut, files: items.filter((f) => (f.kind === "image" || f.kind === "pdf") && f.data).map((f) => ({ name: f.name, mime: f.mime, data: f.data })) };
  }

  /* ---------- Дот (0.1.13.4) ---------- */
  function wantsComputer(text, mode) {
    if (mode === "on") return true;
    if (mode === "off") return false;
    return /https?:\/\/|www\.|\b[a-z0-9-]+\.(bg|com|net|eu|org|io)\b|сайт|браузър|облачния компютър|отвори (страницата|сайта|линка)|влез в|попълни|резервирай|регистрирай|запиши ме|онлайн форм|в интернет страница/i.test(text);
  }
  function goDot() {
    setMoreOpen(false); setDrawer(false); closeAll();
    if (!dotS) { setView("dotsetup"); return; }
    setDotSeen(Date.now());
    const c = chats.find((x) => x.dot === "main");
    if (c) { openChat(c.id); return; }
    const id = uid("c_"), t = now();
    const intro = "Здравейте! Аз съм **" + dotS.name + "** – вашият постоянен агент в Тед. Кажете ми какво да следя или свърша: клиенти, огледи, имоти, поща, справки в сайтове. " +
      "Работя стъпка по стъпка, имам свой облачен браузър и ви питам преди да изпратя, платя, публикувам или изтрия нещо. Профилът ми (Активност, Планирани, Персонализирай) е горе в лентата.";
    setChats((cs) => [{ id, title: dotS.name, dot: "main", caseId: null, caseTitle: null, updatedAt: t, archived: false, pinned: true, temporary: false, messages: [{ id: uid("m_"), role: "assistant", text: intro, time: t, dotIntro: true }] }, ...cs]);
    switchCanvas(id); setActive(id); setView("chat");
  }
  // „Възложи на Дот“ (0.1.13.5, раздел CRM): отваря разговора с Дот и изпраща задачата там.
  const dotTask = useRef(null);
  function assignDot(text) {
    if (!dotS || dotS.paused) { toast(dotS ? dotS.name + " е на пауза – пуснете го от профила." : "Първо създайте Дот."); return; }
    if (busyRef.current) { toast("Изчакайте текущия отговор да свърши."); return; }
    dotTask.current = String(text || "").slice(0, 2000);
    goDot();
  }
  useEffect(() => {
    const t = dotTask.current;
    if (!t || !inDot || busyRef.current) return;
    dotTask.current = null;
    send(t);
  }, [inDot, active]);
  function createDot(v) {
    const goals = String(v.goals || "").split(/[,;\n]+/).map((s) => s.trim()).filter(Boolean);
    const connectors = String(v.connectors || "").split(/[,;\n]+/).map((s) => s.trim()).filter(Boolean);
    const boundaries = String(v.boundaries || "").split(/[,;\n]+/).map((s) => s.trim()).filter(Boolean);
    patch({ dot: { name: v.name, look: cleanLook(v.look), handle: v.handle, created: now(), behavior: "", rules: boundaries.map((text) => ({ text, kind: "ask" })), computer: "auto", device: "phone", paused: false, timezone: v.timezone || "Europe/Sofia", goals, connectors } }).then(() => {});
    Promise.resolve(ted.cloud.call({ action: "onboarding_save", name: v.name, timezone: v.timezone || "Europe/Sofia", goals, connectors, boundaries })).catch(() => {});
    toast(v.name + " е създаден.");
    setTimeout(() => goDotRef.current(), 0);
  }
  function updateDot(obj, kind) {
    const cur = SRef.current.dot || {};
    const next = { ...cur, ...obj };
    if (kind === "rename") { next.handle = (cur.handle || "@dot").replace(/-[^-]*$|$/, "-" + (String(obj.name).toLowerCase().replace(/[^a-z0-9а-я]+/gi, "").slice(0, 20) || "dot")); setChats((cs) => cs.map((c) => (c.dot === "main" ? { ...c, title: obj.name } : c))); }
    if (kind === "pause" && busyRef.current && busyRef.current.engine === "cloud") stop();
    patch({ dot: next });
  }
  function deleteDot() {
    const nm = (SRef.current.dot || {}).name || "Дот";
    patch({ dot: null });
    setChats((cs) => cs.map((c) => (c.dot ? { ...c, dot: undefined, pinned: false } : c)));
    Promise.resolve(ted.cloud.call({ action: "reset" })).catch(() => {});
    newChat();
    toast(nm + " е изтрит. Разговорите останаха в чатовете.");
  }
  // Облачна задача в разговора с Дот: всяко извикване прави до ~8 стъпки; до 6 извиквания (после „Продължи“).
  function runCloud(cid, userMsg, goal) {
    const mid = uid("m_"), t0 = now();
    updChat(cid, (c) => ({ ...c, updatedAt: t0, messages: [...c.messages, { id: mid, role: "assistant", engine: "cloud", text: "", time: t0, retry: userMsg.id, cloud: { goal, status: "running", steps: [], history: [] } }] }));
    cloudLoop(cid, mid, goal, [], null);
  }
  async function cloudLoop(cid, mid, goal, history, extra) {
    const d = SRef.current.dot || {};
    const requestId = uid("r_");
    cloudRun.current = { cid, mid, requestId, takeover: false };
    setBusy({ chatId: cid, requestId, engine: "cloud", t0: now(), cut: mid });
    updMsg(cid, mid, (m) => ({ ...m, cloud: { ...(m.cloud || {}), status: "running", pending: null, login: null, error: "" } }));
    let hist = history || [];
    for (let round = 0; round < 6; round++) {
      let r;
      try { r = await ted.cloud.call({ action: "agent", goal, behavior: [d.behavior, (d.rules || []).map((x) => x.text + " → " + x.kind).join("; ")].filter(Boolean).join(" | "), history: hist, device: d.device || "phone", ...(extra || {}) }); }
      catch { r = { ok: false, error: "Вътрешна грешка." }; }
      extra = null;
      const stopped = stopReq.current.delete(requestId);
      const take = cloudRun.current && cloudRun.current.takeover;
      if (!r || !r.ok) { updMsg(cid, mid, (m) => ({ ...m, cloud: { ...m.cloud, status: "error", error: (r && r.error) || "Облачният браузър не отговори." } })); break; }
      const steps = Array.isArray(r.steps) ? r.steps : [];
      hist = hist.concat(steps.filter((x) => !["done", "ask", "confirm", "login"].includes(x.action)).map((x) => ({ action: x.action, i: x.i, url: x.url, text: x.text, say: x.say }))).slice(-30);
      let status = r.status || "done";
      if (status === "running" && take) status = "user";
      else if (status === "running" && (stopped || round === 5)) status = "paused";
      const fin = status === "done" || status === "ask";
      updMsg(cid, mid, (m) => ({ ...m, text: fin ? (r.answer || m.text || "") : m.text,
        cloud: { ...m.cloud, status, steps: [...(m.cloud.steps || []), ...steps].slice(-80), history: hist, shot: r.shot || m.cloud.shot, url: r.url || m.cloud.url, title: r.title || "", w: r.w, h: r.h, pending: r.pending || null, login: r.login || null, persist: r.persist } }));
      if (status !== "running") break;
    }
    if (cloudRun.current && cloudRun.current.requestId === requestId) cloudRun.current = null;
    setBusy((b) => (b && b.requestId === requestId ? null : b));
    updChat(cid, (c) => ({ ...c, updatedAt: now() }));
  }
  async function cloudAct(kind, m, x) {
    const cid = activeRef.current;
    const c = m.cloud || {};
    const hist = c.history || [];
    if (kind === "open") { setPc({ cid, mid: m.id, control: c.status === "user" }); return; }
    if (kind === "stop") { stop(); return; }
    if (busyRef.current && kind !== "takeover") { toast("Тед още работи – изчакайте или натиснете „Спри“."); return; }
    if (kind === "approve") { cloudLoop(cid, m.id, c.goal, hist.concat({ action: "approved", say: "Служителят одобри: " + (c.pending && c.pending.say || "") }), { approved: c.pending }); return; }
    if (kind === "deny") { updMsg(cid, m.id, (mm) => ({ ...mm, cloud: { ...mm.cloud, status: "denied", pending: null, login: null } })); return; }
    if (kind === "continue") { cloudLoop(cid, m.id, c.goal, hist, null); return; }
    if (kind === "takeover") {
      if (cloudRun.current && cloudRun.current.mid === m.id) cloudRun.current.takeover = true;
      else updMsg(cid, m.id, (mm) => ({ ...mm, cloud: { ...mm.cloud, status: "user", pending: null, login: null } }));
      setPc({ cid, mid: m.id, control: true }); return;
    }
    if (kind === "return") { setPc(null); cloudLoop(cid, m.id, c.goal, hist.concat({ action: "user", say: "Служителят пое управлението и го върна – продължи от текущата страница" }), null); return; }
    if (kind === "signin") {
      const d = SRef.current.dot || {};
      setBusy({ chatId: cid, requestId: uid("r_"), engine: "cloud", t0: now(), cut: m.id });
      let r; try { r = await ted.cloud.call({ action: "signin", fields: x, submit: c.login && c.login.submit, device: d.device || "phone" }); } catch { r = { ok: false, error: "Вътрешна грешка." }; }
      setBusy(null);
      if (!r || !r.ok) { updMsg(cid, m.id, (mm) => ({ ...mm, cloud: { ...mm.cloud, status: "error", error: (r && r.error) || "Входът не успя." } })); return; }
      cloudLoop(cid, m.id, c.goal, hist.concat({ action: "login", say: "Служителят въведе данните за вход в " + ((c.login && c.login.domain) || "сайта") }), null);
    }
  }

  function send(textArg, opts) {
    const o = opts || {};
    const fromInput = textArg == null;
    const typed = (fromInput ? inputStore.get() : String(textArg)).trim();
    const useFiles = fromInput ? files : [];
    const useHints = fromInput ? hints : (o.hints || []);
    if (!typed && !useFiles.length) return;
    // onDone(answer, problem): the voice mode shows `problem` in its own alert line (the thread is under its overlay).
    const done = (a, err) => { if (o.onDone) o.onDone(a || "", err || ""); };
    if (busyRef.current) { toast("Тед още отговаря – изчакайте или натиснете „Спри“."); done(""); return; }
    const engine = o.engine || S.engine;
    const cur = o.fresh ? null : chat;
    const sendCase = cur ? cur.caseId : (o.fresh ? null : draftCase);
    const prior = cur ? (o.replaceFrom != null ? cur.messages.slice(0, o.replaceFrom) : cur.messages) : [];
    // 0.1.13.4: разговорът с Дот – скрит увод (име, поведение, правила) към сървъра; задача за сайт → облачния браузър
    const dotNow = cur && cur.dot === "main" && dotS ? dotS : null;
    const lead = dotNow && engine !== "realgpt" ? DOT_LEAD(dotNow) : "";
    // Hints armed for Real GPT and then sent to the server become the same visible prefix the server path uses.
    const text = engine === "realgpt" ? typed : useHints.map((h) => (hintOf(h) || {}).prefix || "").filter((p) => p && !typed.startsWith(p)).join("") + typed;

    // Engine checks happen before anything is added to the chat.
    if (engine === "realgpt") {
      if (!rg.connected) { toast("Real GPT не е свързан."); setModal("realgpt"); done(""); return; }
      if (rg.planEnabled === false) { toast("Използването на ChatGPT плана не е разрешено – влезте отново с ChatGPT."); done(""); return; }
      if (!S.rgModel) { toast("Изберете модел на Real GPT от менюто „Модел“."); done(""); return; }
      if (rgModelGone(rgModels, S.rgModel)) { toast("Избраният модел вече не е наличен за вашата ChatGPT връзка – изберете друг от менюто „Модел“."); done(""); return; }
      // One question per ChatGPT account (kept by MAIN): tools for CRM, internet and files, or text only.
      if (consentRef.current === null) {
        setConsentAsk({ textArg: fromInput ? null : textArg, opts: o });
        // The voice overlay would cover the question: it closes, the choice is made in the window.
        if (o.voice) { setVoice(false); toast("Изберете дали Real GPT да ползва инструментите на Тед."); }
        done(""); return;
      }
    } else {
      const imgs = useFiles.filter((f) => f.kind === "image");
      const pdfs = useFiles.filter((f) => f.kind === "pdf");
      if (serverModel && imgs.length && !serverModel.vision) { toast("Избраният модел не приема снимки – изберете друг модел или махнете снимката."); done(""); return; }
      if (serverModel && pdfs.length && !serverModel.pdf) { toast("Избраният модел не приема PDF – изберете друг модел или махнете файла."); done(""); return; }
      if (text.length + lead.length > LIMITS.serverText) { toast("Съобщението е твърде дълго (над 8000 знака)."); done(""); return; }
    }
    const prep = prepare(engine, text, useFiles);
    if (!prep.ok) { toast(prep.error); done(""); return; }
    if (prep.cut) toast("Текстът от прикачения файл е съкратен – сървърът приема до 8000 знака на съобщение.");
    const names = useFiles.filter((f) => f.kind !== "ref").map((f) => "[Прикачен файл: " + f.name + "]");
    const refs = useFiles.filter((f) => f.kind === "ref").map((f) => f.line);
    const userMsg = { id: uid("m_"), role: "user", text, files: useFiles.map(chipOf), hist: [text, ...refs, ...names].filter(Boolean).join("\n"), time: now(), ...(o.voice ? { voice: true } : {}), ...(engine === "realgpt" && useHints.length ? { hints: useHints } : {}) };
    payloads.current.set(userMsg.id, { text: lead + text, items: useFiles });

    let cid = cur ? cur.id : null;
    if (!cid) {
      cid = uid("c_");
      // Cut by code points: a plain slice can split an emoji into a lone surrogate (broken title and file name).
      const title = o.title || Array.from(text || (useFiles[0] && useFiles[0].name) || "Нов чат").slice(0, 48).join("");
      const fresh = { id: cid, title, caseId: sendCase || null, caseTitle: sendCase && curCase ? curCase.title : null, updatedAt: now(), archived: false, pinned: false, temporary: o.fresh ? false : temp, messages: [] };
      setChats((cs) => [fresh, ...cs.filter((c) => !c.temporary)]);
      setActive(cid); setView("chat");
      if (fromInput) focusAfterSwitch.current = true; // the composer under the thread is a new textarea
      // A Canvas opened on the Home (no chat yet) belongs to the chat this first message creates.
      const cvNow = canvasRef.current;
      if (cvNow && !cvNow.chatId) { const own = { ...cvNow, chatId: cid }; canvasRef.current = own; setCanvas(own); }
    }
    if (fromInput) { setInput(""); setFiles([]); setHints([]); }
    // An inline edit left open on an older question must not later replace everything after it (stale „Изпрати“).
    if (o.replaceFrom == null) setEditing(null);
    setAtBottom(true);
    const addUser = (extra) => updChat(cid, (c) => ({ ...c, updatedAt: now(), messages: [...(o.replaceFrom != null ? c.messages.slice(0, o.replaceFrom) : c.messages), ...extra] }));

    // A typed confirmation must never reach the server as a silent "send the e-mail" (see affirmGuard).
    const guard = affirmGuard({ text, hasFiles: useFiles.length > 0, prior, inCase: !!sendCase, newestId: newestEmail, mark: markOf(SRef.current), realgpt: engine === "realgpt" });
    if (guard) {
      const localUser = { ...userMsg, local: true };
      if (guard.kind === "confirm") { addUser([localUser]); confirmEmail(cid, guard.id); }
      else addUser([localUser, { id: uid("m_"), role: "assistant", local: true, text: guard.text, time: now() }]);
      done("", guard.kind === "confirm" ? "" : guard.text); return;
    }

    addUser([userMsg]);
    if (dotNow && engine !== "realgpt" && !useFiles.length && wantsComputer(text, dotNow.computer)) { runCloud(cid, userMsg, text); return; }
    if (engine !== "realgpt" || consentRef.current !== "all") { if (sendCase && !(o.fresh ? false : (cur ? cur.temporary : temp))) intoFolder(useFiles, cid, sendCase); }
    run(cid, prior, userMsg, { engine, caseId: sendCase, onDone: o.onDone, voice: !!o.voice, hints: useHints, temporary: o.fresh ? false : (cur ? !!cur.temporary : temp) });
  }

  // One request. Never retried automatically: a retry is always a click by the user.
  async function run(cid, prior, userMsg, o) {
    const fallbackItems = (userMsg.files || []).filter((f) => f.fileId).map((f) => ({ id: f.id, kind: "lib", fileId: f.fileId, name: f.name, size: f.size || 0 }));
    const payload = payloads.current.get(userMsg.id) || { text: histText(userMsg), items: fallbackItems };
    const requestId = uid("r_");
    const s = SRef.current;
    // Automatic reading aloud uses the server's voice (Gemini): never for a Real GPT answer (the employee can still
    // press „Чуй“, which asks first).
    // The answer goes right under its question (a retry of an older answer stays in place, not under a later question,
    // so the history keeps question → answer order).
    const under = (list, am) => { const i = list.findIndex((x) => x.id === userMsg.id); return i < 0 ? [...list, am] : [...list.slice(0, i + 1), am, ...list.slice(i + 1)]; };
    const finish = (text, mid, err) => {
      if (o.onDone) o.onDone(text || "", err || "");
      else if (text && o.engine !== "realgpt" && (s.speak === "always" || (s.speak === "voice" && o.voice))) speak(text, mid).then((r) => { if (r && !r.ok) toast(r.error); });
    };

    if (o.engine === "realgpt") {
      const mid = uid("m_");
      const label = (rgModels.find((m) => m.slug === s.rgModel) || {}).displayName || s.rgModel;
      const hintsNow = o.hints || userMsg.hints || [];
      const agentMode = hintsNow.includes("research") || s.mode === "work" ? "work" : "chat";
      const tools = consentRef.current === "all" && !o.textOnly;
      const t0 = now(); // the answer's time: its e-mail draft (if any) is dated by it, like a server reply by its arrival
      stream.current = { requestId, cid, mid };
      reqChat.current.set(requestId, cid);
      if (reqChat.current.size > 50) reqChat.current.delete(reqChat.current.keys().next().value);
      setBusy({ chatId: cid, requestId, engine: "realgpt", t0, cut: mid });
      updChat(cid, (c) => ({ ...c, updatedAt: t0, messages: under(c.messages, { id: mid, role: "assistant", engine: "realgpt", text: "", streaming: true, modelName: label, requestId, retry: userMsg.id, time: t0, ...(tools ? { agentOn: true } : {}) }) }));
      const fail = (error, code) => {
        stopReq.current.delete(requestId);
        stream.current = null; setBusy(null);
        updMsg(cid, mid, (m) => ({ ...m, streaming: false, retry: userMsg.id, error: { text: error, code } }));
        finish("", null, error);
      };
      // „Спри“ pressed while the attachments are still being stored: nothing is sent to ChatGPT.
      const stoppedEarly = () => {
        if (!stopReq.current.delete(requestId)) return false;
        stream.current = null; setBusy(null);
        updMsg(cid, mid, (m) => ({ ...m, streaming: false, stopped: true }));
        finish("");
        return true;
      };
      const prep = prepare("realgpt", payload.text, payload.items, !!o.textOnly);
      if (!prep.ok) { fail(prep.error, "invalid"); return; }
      if (prep.left && prep.left.length) toast("Без инструментите на Тед не се изпраща: " + prep.left.map((n) => "„" + n + "“").join(", ") + ".");
      // Attached files go to MAIN's store once (the model reads them with read_document); the id is reused on a retry.
      const ids = [];
      for (const f of prep.uploads) {
        if (stopReq.current.has(requestId)) break;
        if (f.fileId) { ids.push(f.fileId); continue; }
        let a; try { a = await ted.files.add({ name: f.name, mime: f.mime, data: f.data, chatId: cid, ...(o.temporary ? { temporary: true } : o.caseId ? { caseId: o.caseId, caseTitle: caseTitleOf(o.caseId) } : {}) }); } catch { a = null; }
        if (!a || !a.ok || !a.file) { fail("Файлът „" + f.name + "“ не можа да се подготви: " + ((a && a.error) || "грешка") + ". Нищо не е изпратено.", "invalid"); return; }
        f.fileId = a.file.id; ids.push(a.file.id);
      }
      if (stoppedEarly()) return;
      if (ids.length) updMsg(cid, userMsg.id, (m) => ({ ...m, files: (m.files || []).map((ch) => { const it = payload.items.find((x) => x.id === ch.id); return it && it.fileId ? { ...ch, fileId: it.fileId } : ch; }) }));
      // Without Ted's tools the photos of earlier questions go again (they have no store id), so a follow-up question
      // still sees them (review F6). Only photos still held by this window: payloads of this run of the program.
      const imagesOf = tools ? null : (m) => ((payloads.current.get(m.id) || {}).items || []).filter((f) => f.kind === "image" && f.data).map((f) => ({ mime: f.mime, data: f.data }));
      const messages = rgHistory(prior, 20, imagesOf, prep.images.reduce((n, im) => n + String(im.data || "").length, 0));
      const curMsg = { role: "user", text: prep.text };
      if (prep.images.length) curMsg.images = prep.images;
      if (ids.length) curMsg.files = ids.slice(0, 10);
      messages.push(curMsg);
      // chatId/temporary: files Ted makes are filed with this chat in the Библиотека (never for a temporary chat).
      const args = { requestId, messages, model: s.rgModel, chatId: cid, ...(o.temporary ? { temporary: true } : {}), ...(o.textOnly ? { textOnly: true } : {}) };
      // „Мислене“ from the „+“ menu raises a lower explicit effort (Мигновено/none … medium) to high for this question.
      const effort = hintsNow.includes("thinking") && (!s.rgEffort || ["none", "minimal", "low", "medium"].includes(s.rgEffort)) ? "high" : s.rgEffort || "";
      if (effort) args.effort = effort;
      // Настройки → Персонализиране. With tools MAIN adds the nick itself (from the settings) to its own rules.
      const own = [!tools && String(s.nick || "").trim() ? "Обръщай се към служителя с „" + String(s.nick).trim().slice(0, 60) + "“." : "", String(s.instructions || "").trim()].filter(Boolean).join("\n");
      if (own) args.instructions = own.slice(0, 1500);
      if (tools) {
        args.mode = agentMode;
        if (hintsNow.length) args.hints = hintsNow.slice(0, 6);
        const cv = canvasCtx(cid);
        if (cv) args.canvas = cv;
        if (o.caseId) args.caseId = o.caseId;
        if (s.role && s.role !== "auto") args.role = s.role;
      }
      let r;
      try { r = await ted.realgpt.send(args); }
      catch { r = { ok: false, error: "Вътрешна грешка в програмата.", code: "internal" }; }
      stopReq.current.delete(requestId);
      stream.current = null; setBusy(null);
      const snap = agentSnapshot(agentRef.current, requestId) || {};
      const rFiles = Array.isArray(r && r.files) ? r.files : [];
      const allFiles = [...rFiles, ...(snap.files || []).filter((f) => !rFiles.some((x) => x.id === f.id))];
      const steps = Array.isArray(r && r.steps) ? r.steps : (snap.steps || []);
      // The result's `limited` carries rounds / calls and, for the work-time cap, minutes (CONTRACT RgResult); the
      // `limit` event's snapshot stays the fallback for minutes.
      const limited = r && r.limited ? { ...(snap.limited && snap.limited.minutes ? { minutes: snap.limited.minutes } : {}), ...r.limited } : snap.limited;
      const handoffs = [...(snap.chatgpt || [])];
      // 0.1.7: a picture was asked for („+ → Създай изображение“) but GPT cannot make it and gave no card (text only, or
      // answered without one): the same card with the employee's question, so the ChatGPT panel is one click away.
      const ownCard = r && r.ok ? localImageHandoff(hintsNow, handoffs, payload.text) : null;
      if (ownCard) handoffs.push(ownCard);
      const agent = tools || steps.length || allFiles.length || handoffs.length ? { mode: agentMode, steps, files: allFiles, ...(limited ? { limited } : {}), ...(snap.video ? { video: snap.video } : {}), ...(snap.email ? { email: snap.email } : {}), ...(handoffs.length ? { chatgpt: handoffs } : {}), ...(snap.images && snap.images.length ? { images: snap.images } : {}) } : null;
      resetAgent(requestId);
      setApprovals((a) => { if (!a[requestId]) return a; const n = { ...a }; delete n[requestId]; return n; });
      const extra = { ...(agent ? { agent } : {}), ...(agent && agent.email ? { email: agent.email } : {}) };
      if (r && r.ok) {
        updMsg(cid, mid, (m) => ({ ...m, text: r.text, streaming: false, ...extra, ...(r.incomplete ? { incomplete: true } : {}), ...(r.effortIgnored ? { effortIgnored: true } : {}), ...(r.toolsOff ? { toolsOff: true } : {}) }));
        // The newest draft is this answer's (time t0); a later previewAt would disable its own „Да, изпрати“.
        if (agent && agent.email) bumpMark({ previewAt: t0 });
        if (steps.some((x) => x.mutating && x.status === "ok")) refreshCases();
        finish(r.text, mid);
      } else {
        const stopped = !!r && r.code === "aborted";
        // The CRM session ended while ChatGPT answered (review F13): said as such, never „Спряно от вас“.
        const cutText = r && r.code === "session_cut" ? (tools ? SESSION_CUT_TEXT : SESSION_CUT_PLAIN_TEXT) : null;
        const refused = r && r.code === "tools_unsupported" && r.refused && typeof r.refused === "object" ? { refused: r.refused } : {};
        updMsg(cid, mid, (m) => ({ ...m, text: (r && r.text) || m.text || "", streaming: false, retry: userMsg.id, ...extra, ...(stopped ? { stopped: true } : { error: { text: cutText || (r && r.error) || "Грешка в Real GPT.", code: (r && r.code) || "error", ...refused } }) }));
        if (r && ["reauth", "not_connected", "plan_disabled"].includes(r.code)) refreshRg();
        finish("", null, stopped ? "" : (r && r.error) || "Грешка в Real GPT.");
      }
      return;
    }

    // A question asked with „+“ hints and sent to the server again (retry, regenerate) gets the same visible prefixes.
    const sText = (userMsg.hints || []).map((h) => (hintOf(h) || {}).prefix || "").filter((x) => x && !payload.text.startsWith(x)).join("") + payload.text;
    const prep = prepare("server", sText, payload.items);
    if (!prep.ok) {
      updChat(cid, (c) => ({ ...c, updatedAt: now(), messages: under(c.messages, { id: uid("m_"), role: "assistant", engine: "server", text: "", time: now(), retry: userMsg.id, error: { text: prep.error, code: "invalid" } }) }));
      finish("", null, prep.error); return;
    }
    const level = isOnyxChoice(s.model) ? levelOf(s.onyxEffort).id : null; // нивото е само за Onyx 7.3, не за агентите от n8n
    setBusy({ chatId: cid, requestId, engine: "server", t0: now(), cut: userMsg.id, level, image: IMAGE_ASK.test(String(payload.text || "")) && !(payload.items && payload.items.length) });
    // Saved with the chat until the answer arrives: if the program closes meanwhile, the next start shows
    // "interrupted - actions may have run" instead of a question without an answer (lib/chat.js cleanChats).
    updMsg(cid, userMsg.id, (m) => ({ ...m, pending: true }));
    const unpend = (list) => list.map((m) => {
      if (m.id !== userMsg.id || !m.pending) return m;
      const { pending: _done, ...rest } = m;
      return rest;
    });
    const messages = o.caseId ? [] : serverHistory(prior);
    messages.push(prep.files.length ? { role: "user", text: prep.text, files: prep.files } : { role: "user", text: prep.text });
    let r;
    try { r = await ted.api.chat({ requestId, messages, ...(s.model ? { model: s.model } : {}), ...(level ? { effort: level } : {}), ...(s.role !== "auto" ? { mode: s.role } : {}), ...(o.caseId ? { caseId: o.caseId } : {}), ...(/^n8n:/.test(s.model || "") ? { session: cid } : {}) }); }
    catch { r = { ok: false, error: "Вътрешна грешка в програмата. Не е ясно дали заявката е изпълнена.", code: "internal", maybeExecuted: true }; }
    setBusy(null); track(r);
    const mid = uid("m_");
    const at = now();
    bumpMark(markFromReply(r, at));
    if (r && r.ok) {
      // 0.1.7: the server's picture tool failed (free limit, no credits, any error) -> the card „Направи снимката в ChatGPT“.
      const imgCard = serverImageHandoff(r.actions, payload.text);
      const am = {
        id: mid, role: "assistant", engine: "server", text: r.text || "", time: at, actions: Array.isArray(r.actions) ? r.actions : [], ...(imgCard ? { chatgpt: imgCard } : {}),
        ...(r.email ? { email: r.email } : {}), ...(r.mode ? { mode: r.mode } : {}), ...(r.modelName ? { modelName: r.modelName } : {}), ...(r.fallback ? { fallback: r.fallback } : {}),
        ...(r.uiPanel ? { panel: r.uiPanel } : {}), ...(r.video ? { video: serverVideo(r.video) } : {}), ...(r.listings && r.listings.length ? { listings: r.listings } : {}),
      };
      // Ted on the server sent the latest draft itself (email.send in this reply): its card is no longer sendable. When
      // this reply prepared its own draft too, that NEW card is the one sent (not an older card).
      const sentNow = am.actions.some((a) => a.ok && a.tool === "email.send");
      if (sentNow && am.email) am.emailState = "sent";
      const sentBy = sentNow && !am.email ? newestEmailId(chatsRef.current) : null;
      updChat(cid, (c) => ({ ...c, updatedAt: now(), messages: under(unpend(c.messages), am) }));
      if (sentBy) setChats((cs) => cs.map((c) => (c.messages.some((x) => x.id === sentBy) ? { ...c, messages: c.messages.map((x) => (x.id === sentBy && x.time < at ? { ...x, emailState: "sent" } : x)) } : c)));
      if (am.actions.some((a) => a.ok && a.mutating)) refreshCases();
      finish(am.text, mid);
    } else {
      const code = (r && r.code) || "error";
      const am = { id: mid, role: "assistant", engine: "server", text: "", time: at, retry: userMsg.id, ...(r && Array.isArray(r.actions) && r.actions.length ? { actions: r.actions } : {}),
        ...(code === "aborted" ? { stopped: true } : { error: { text: (r && r.error) || "Грешка при връзката със сървъра.", code, maybeExecuted: !!(r && r.maybeExecuted) } }) };
      updChat(cid, (c) => ({ ...c, updatedAt: now(), messages: under(unpend(c.messages), am) }));
      finish("", null, am.error ? am.error.text + (code === "quota" ? " " + QUOTA_NOTE : am.error.maybeExecuted ? " " + MAYBE_NOTE : "") : "");
    }
  }

  function stop() {
    const b = busyRef.current;
    if (!b) return;
    if (b.engine === "cloud") { stopReq.current.add(b.requestId); toast("Спира след текущата стъпка в облачния браузър…"); return; }
    if (b.engine === "realgpt") stopReq.current.add(b.requestId);
    Promise.resolve(b.engine === "realgpt" ? ted.realgpt.cancel(b.requestId) : ted.api.cancel(b.requestId)).catch(() => {});
  }

  // The question an answer belongs to, its index and whether its attachments can be sent again.
  function questionOf(m) {
    if (!chat) return null;
    const idx = chat.messages.findIndex((x) => x.id === m.id);
    let u = m.retry ? chat.messages.findIndex((x) => x.id === m.retry) : idx - 1;
    if (!m.retry) while (u >= 0 && chat.messages[u].role !== "user") u--;
    if (idx < 0 || u < 0) return null;
    const userMsg = chat.messages[u];
    const kept = payloads.current.get(userMsg.id);
    if (!kept && (userMsg.files || []).some((f) => f.kind !== "ref" && !f.fileId)) { toast("Прикачените файлове не се пазят след рестарт – прикачете ги отново и изпратете пак."); return null; }
    return { idx, u, userMsg };
  }

  // Manual "try again" for a failed or stopped answer, always with the same engine: a Real GPT answer is never sent
  // to Ted's server instead (docs/CONTRACT.md §9.6). extra.textOnly = the „Само текст“ retry.
  function retry(m, engine, extra) {
    if (busyRef.current || !chat) return;
    const q = questionOf(m);
    if (!q) return;
    const eng = !REAL_GPT ? "server" : engine || m.engine || S.engine; // отговор от стария „Real GPT“ се пита отново през Тед на сървъра
    const go = () => {
      // „Потвърди“ of the dialog may come after another question started meanwhile (quick window, a scheduled task).
      if (busyRef.current) { toast("Тед още отговаря – изчакайте или натиснете „Спри“."); return; }
      updChat(chat.id, (c) => ({ ...c, messages: c.messages.filter((x) => x.id !== m.id) }));
      run(chat.id, chat.messages.slice(0, q.u), q.userMsg, { engine: eng, caseId: chat.caseId, temporary: !!chat.temporary, ...(extra && extra.textOnly ? { textOnly: true } : {}) });
    };
    const unknown = m.stopped ? m.engine !== "realgpt" || !!m.agentOn || answerChanged(m) : !!(m.error && (m.error.maybeExecuted || m.error.code === "quota")) || answerChanged(m);
    if (unknown) setConfirm({ title: "Да опитам ли отново?", text: "Сигурни ли сте? Проверете в CRM дали действието не е изпълнено. Ако вече е изпълнено, повторното изпращане може да го извърши втори път.", ok: go });
    else go();
  }
  // „Продължи“ under an answer cut by length or a limit: to the engine that answered, with its question's „+“ hints.
  function cont(m) {
    const u = chat && m.retry ? chat.messages.find((x) => x.id === m.retry) : null;
    const eng = !REAL_GPT ? "server" : m.engine === "realgpt" || m.engine === "server" ? m.engine : undefined;
    send("Продължи", { ...(eng ? { engine: eng } : {}), ...(u && Array.isArray(u.hints) && u.hints.length ? { hints: u.hints } : {}) });
  }
  // „Само текст“ after the plan route refused the tools: the same question again to Real GPT, this answer without tools.
  // The stored choice is not changed (Настройки → Безопасност has „Само текст“ for good).
  function textOnly(m) {
    retry(m, "realgpt", { textOnly: true });
  }
  // „Отговори пак“ (ChatGPT regenerate) for the newest answer; asks first when that answer changed CRM data.
  function regenerate(m) {
    if (busyRef.current || !chat) return;
    const q = questionOf(m);
    if (!q) return;
    const eng = !REAL_GPT ? "server" : m.engine === "realgpt" || m.engine === "server" ? m.engine : S.engine;
    const go = () => {
      if (busyRef.current) { toast("Тед още отговаря – изчакайте или натиснете „Спри“."); return; }
      updChat(chat.id, (c) => ({ ...c, messages: c.messages.slice(0, q.idx) }));
      run(chat.id, chat.messages.slice(0, q.u), q.userMsg, { engine: eng, caseId: chat.caseId, temporary: !!chat.temporary });
    };
    if (answerChanged(m)) setConfirm({ title: "Да отговоря ли пак?", text: "Този отговор е променил данни в CRM. Нов отговор може да повтори действието – проверете в CRM, преди да продължите.", ok: go });
    else go();
  }
  // Inline „Редактирай“ of the newest question: the question and everything after it are replaced.
  function resendEdited(m, text) {
    if (!chat) return;
    const t = String(text || "").trim();
    if (!t) { toast("Напишете въпроса."); return; }
    if (busyRef.current) { toast("Тед още отговаря – изчакайте или натиснете „Спри“."); return; }
    const idx = chat.messages.findIndex((x) => x.id === m.id);
    if (idx < 0) return;
    const go = () => { setEditing(null); send(t, { replaceFrom: idx, engine: S.engine }); };
    if (chat.messages.slice(idx + 1).some(answerChanged)) setConfirm({ title: "Да изпратя ли редакцията?", text: "Отговорът под този въпрос е променил данни в CRM. Новият отговор може да повтори действието – проверете в CRM, преди да продължите.", ok: go });
    else go();
  }

  // How this program sends an e-mail: the card button or a short typed confirmation -> native confirmation in
  // MAIN -> the server tool. (Ted on the server can still send mail when explicitly asked in other words; the
  // server's own rules apply then - a hard gate would need a server change.)
  async function confirmEmail(cid, mid) {
    if (live.current.emailBusy) return;
    const c = chatsRef.current.find((x) => x.id === cid);
    const m = c && c.messages.find((x) => x.id === mid);
    if (!m || !m.email) return;
    const block = emailBlock(m, newestEmailId(chatsRef.current), Date.now(), markOf(SRef.current));
    if (block) { toast("Нищо не е изпратено. " + block); return; }
    live.current.emailBusy = true; setEmailBusy(mid);
    let r;
    try { r = await ted.email.confirmSend({ to: m.email.to, subject: m.email.subject || "", attachments: Array.isArray(m.email.attachments) ? m.email.attachments : [] }); }
    catch { r = { ok: false, error: "Не е ясно дали имейлът е изпратен (вътрешна грешка в програмата). Проверете, преди да опитате отново.", maybeExecuted: true }; }
    live.current.emailBusy = false; setEmailBusy(null);
    if (r && r.canceled) { toast("Отказано – нищо не е изпратено."); return; }
    const out = emailResult(r);
    if (out.state === "sent") bumpMark({ sentAt: now() });
    else if (out.state === "unknown") bumpMark({ unsureAt: now() });
    const step = out.state === "unknown" ? [] : [{ raw: "email.send" + (out.state === "sent" ? "" : " ✗"), kind: "tool", tool: "email.send", label: "Изпращане на имейл", ok: out.state === "sent", mutating: true }];
    updChat(cid, (ch) => ({
      ...ch, updatedAt: now(),
      messages: [...ch.messages.map((x) => (x.id === mid ? { ...x, emailState: out.state } : x)),
        { id: uid("m_"), role: "assistant", engine: "server", text: out.text, time: now(), actions: step, fromEmail: true, ...(out.panel ? { panel: out.panel } : {}) }],
    }));
  }

  /* ---- Project folders (docs/CONTRACT.md §8.12) ---- */
  const caseTitleOf = (id) => ((cases.items.find((c) => c.id === id) || {}).title || (chatsRef.current.find((c) => c.caseId === id && c.caseTitle) || {}).caseTitle || "");
  // „Запази в папката“ under an answer: the answer as a Markdown file in the folder of the chat's Проект.
  async function saveToFolder(m) {
    const c = chatsRef.current.find((x) => x.messages.some((y) => y.id === m.id));
    if (!c || !c.caseId) return;
    const title = "Отговор на Тед – " + Array.from(String(c.title || "чат")).slice(0, 60).join("") + " – " + fmtDate(m.time || now()).replace(/[/:]/g, ".");
    let r; try { r = await ted.projects.saveAnswer({ caseId: c.caseId, caseTitle: caseTitleOf(c.caseId), chatId: c.id, title, text: String(m.text || "") }); } catch { r = null; }
    toast(r && r.ok ? "📁 Отговорът е в папката на проекта." : (r && r.error) || "Отговорът не беше запазен в папката.");
  }
  // Attachments of a chat in a Проект go into its folder too (Тед на сървъра reads them inline, so they are not stored
  // otherwise). Real GPT stores them itself with the caseId (run()). Local only, never for a temporary chat.
  function intoFolder(items, cid, caseId) {
    if (!caseId) return;
    const caseTitle = caseTitleOf(caseId);
    for (const f of items) {
      if (f.kind === "ref" || f.kind === "text" || !f.data || f.fileId) continue;
      Promise.resolve(ted.files.add({ name: f.name, mime: f.mime || "", data: f.data, chatId: cid, caseId, caseTitle })).catch(() => {});
    }
  }
  // „Качи имота тук“ (the site's „АИ Качване на имот“ panel): the guided property upload in this program.
  function startPropertyUpload() {
    closeAll(); setModal(null);
    newChat();
    setInput("Качи нов имот в CRM: ");
    toast(rg.connected && consentRef.current === "all"
      ? "Опишете имота (сделка, вид, цена, площ, град, адрес) и прикачете снимките – Тед пита за липсващото, показва резюме и записва имота след вашето „Разреши“."
      : "Опишете имота (сделка, вид, цена, площ, град, адрес) и прикачете снимките. Тед пита за липсващото и показва резюме, преди да запише имота в CRM.");
  }
  // „Видео на имот“ from a skill or a panel card. Тед на сървъра: the server video wizard (paid, with a card).
  // Real GPT: never the server AI video – a new chat with the „Видео“ hint, so GPT prepares a prompt for the ChatGPT
  // app (open_in_chatgpt), exactly like „+ → Още → Видео“.
  function openVideo(v) {
    if (ted.web) { closeAll(); openCrm(); return; }
    if (SRef.current.engine !== "realgpt") {
      const p = v && typeof v === "object" && !v.from_attachments && v.property ? v.property : null;
      closeAll(); setVideoFor(p && (p.code || p.id) ? String(p.code || p.id) : null); setModal("video"); return;
    }
    closeAll(); setModal(null);
    newChat();
    setHints(["video"]);
    setInput("Видео на имот: ");
    toast("С Real GPT видеото се прави в приложението ChatGPT с вашия план: опишете видеото и Тед ще подготви заявката.");
  }
  // „Потърси обяви тук“: owners' listings are searched in this program (Real GPT reads the sites itself).
  function collectHere() {
    closeAll(); setModal(null);
    newChat();
    setInput("Намери частни обяви без посредник (от собственици) за ");
  }
  async function exportFolder(cs) {
    let r; try { r = await ted.projects.exportZip({ caseId: cs.id, title: String(cs.title || "Проект").slice(0, 160), client: String(cs.client || "").slice(0, 160) }); } catch { r = null; }
    if (r && r.ok) toast("✅ Папката е изтеглена: " + r.path + " (" + r.count + " файла)");
    else if (r && !r.canceled) toast((r && r.error) || "ZIP файлът не беше направен.");
  }

  /* ---- Agent events and approvals (Real GPT) ---- */
  function onAgentEvent(ev) {
    if (!ev || typeof ev !== "object") return;
    if (ev.type === "approval" && ev.approval && ev.requestId) {
      setApprovals((a) => ({ ...a, [ev.requestId]: [...(a[ev.requestId] || []).filter((x) => x.id !== ev.approval.id), ev.approval] }));
      // In the narrow layout (≤ 899 px) the ChatGPT panel covers the thread: an approval card must never wait behind it.
      if (cgpRef.current && narrowRef.current) { closePanel(); toast("ChatGPT е скрит – Тед чака вашето решение в чата."); }
      // The voice overlay covers the thread (and its microphone is off while Ted works): the card must be reachable.
      if (voice) { setVoice(false); toast("Гласовият режим е затворен – Тед чака вашето решение в чата."); }
    }
    // A card that expired (10 min) or was ended by „Спри“ (MAIN, §8.3): its buttons go away.
    else if (ev.type === "decided" && ev.requestId && typeof ev.approvalId === "string") {
      setApprovals((a) => (a[ev.requestId] ? { ...a, [ev.requestId]: a[ev.requestId].filter((x) => x.id !== ev.approvalId) } : a));
    }
    else if (ev.type === "canvas" && ev.canvas) addCanvasVersion(ev.canvas, reqChat.current.get(ev.requestId));
    else if (ev.type === "video" && ev.job && ev.job.id) setVideoJobs((j) => ({ ...j, [ev.job.id]: ev.job }));
  }
  async function decide(requestId, ap, decision, options) {
    setApprovalBusy(ap.id);
    let r;
    try {
      if (ap && ap.fromDb) r = await ted.api.models({ decide: { approvalId: ap.id, decision } });
      else r = await ted.realgpt.approve({ requestId, approvalId: ap.id, decision, ...(options ? { options } : {}) });
    } catch { r = { ok: false, error: "Вътрешна грешка в програмата." }; }
    setApprovalBusy(null);
    if (r && r.ok) {
      setApprovals((a) => ({ ...a, [requestId]: (a[requestId] || []).filter((x) => x.id !== ap.id) }));
      setDbApprovals((rows) => rows.filter((x) => x.id !== ap.id));
    } else toast((r && r.error) || "Решението не беше прието.");
  }

  /* ---- Scheduled tasks: reminders, prompts, missed runs (never run silently) ---- */
  // A „prompt“ task that comes due (or „Изпълни сега“) while Ted answers waits here and starts when that answer ends:
  // MAIN has already told Windows „Тед започна задачата“ and moved the next run on.
  const dueQueue = useRef([]);
  // A temporary chat is never saved and a new chat drops it, so a task also waits until the employee leaves it.
  const inTempChat = () => { const id = activeRef.current; return !!id && chats.some((c) => c.id === id && c.temporary); };
  useEffect(() => { if (!busy && dueQueue.current.length && !inTempChat()) runTask(dueQueue.current.shift()); }, [busy, active, chats]);
  function runTask(t) {
    if (t.kind === "prompt") {
      const temp = inTempChat();
      if (busyRef.current || temp) {
        if (!dueQueue.current.some((x) => x.id === t.id)) dueQueue.current.push(t);
        toast("Планирано „" + t.title + "“ започва, " + (temp ? "щом излезете от временния чат." : "щом Тед завърши текущия отговор."));
        return;
      }
      send(String(t.text || t.title), { fresh: true, engine: REAL_GPT && t.engine === "realgpt" ? "realgpt" : "server", title: "Планирано: " + String(t.title).slice(0, 36) });
    } else toast("⏰ " + t.title + (t.text ? " – " + t.text : ""));
  }
  function onDue(d) {
    if (!d || !d.task) return;
    if (d.missed) { setMissed((x) => [...x.filter((y) => y.id !== d.task.id), d.task]); toast("Пропусната планирана задача: „" + d.task.title + "“ – вижте Планирани."); return; }
    runTask(d.task);
  }

  /* ---- Updates ---- */
  const updAct = {
    check: async () => { let r; try { r = await ted.updates.check(); } catch { r = null; } if (r && typeof r === "object") setUpd(r); },
    setAuto: async (on) => { let r; try { r = await ted.updates.setAuto(!!on); } catch { r = null; } if (r && typeof r === "object") setUpd(r); else toast("Настройката не можа да се промени."); },
    download: async () => { let r; try { r = await ted.updates.download(); } catch { r = null; } if (!r || !r.ok) toast((r && r.error) || "Изтеглянето не можа да започне."); },
    open: async () => {
      setUpdPanel(true);
      let cur = upd;
      if (!cur || ["idle", "none", "error"].includes(cur.status)) { try { cur = await ted.updates.check(); } catch { cur = null; } if (cur && typeof cur === "object") setUpd(cur); }
      if (cur && cur.status === "available") { let r; try { r = await ted.updates.download(); } catch { r = null; } if (!r || !r.ok) toast((r && r.error) || "Изтеглянето не можа да започне."); }
    },
    install: async () => {
      const go = async () => { setUpdBusy(true); let r; try { r = await ted.updates.install(); } catch { r = null; } setUpdBusy(false); if (!r || !r.ok) toast((r && r.error) || "Обновяването не можа да започне."); };
      // An answer is running (review F20): the restart would cut it – asked first, never silently.
      if (busyRef.current) setConfirm({ title: "Тед още отговаря", text: "Рестартът ще спре текущия отговор. Ако Тед изпълнява действия, проверете в CRM кои са завършени. Да рестартирам ли сега?", okLabel: "Рестартирай", ok: go });
      else go();
    },
  };

  live.current.send = send; live.current.toggleRec = toggleRec; live.current.newChat = newChat; live.current.copy = copy;
  live.current.onAgentEvent = onAgentEvent; live.current.onDue = onDue;
  live.current.toggleMini = () => set("mini", !SRef.current.mini);
  live.current.winMode = winMode;
  live.current.lastAnswer = chat ? ((chat.messages.filter((m) => m.role === "assistant" && m.text).slice(-1)[0]) || {}).text || null : null;

  /* ---- Parts of the interface ---- */
  const me = <><Avatar text={initials(user.name, user.email)} /><span className="me-txt"><b>{user.name || "Профил"}</b><small>{user.email || user.phoneMasked || "Имоти Надежда"}</small></span></>;
  const pl = { user, conn, checkConn, rg, consent: rgConsent, openRealGpt: () => setModal("realgpt"), rgSignOut, S, patch, cal, checkCal, openBrowser: () => openSettings("browser") };
  const modelBag = { S, patch, set, models, onyx, modelsErr, refreshModels, rg, rgModels, rgErr, loadRgModels, openRealGpt: () => setModal("realgpt"), rgSignOut, manageUsage,
    modelKeys, connectKey: (kind, change) => setModal((kind === "ant" ? "antkey" : "oaikey") + (change ? "-change" : "")) };

  const chatRow = (c) => (
    <div key={c.id} className={"row" + (c.id === active && view === "chat" ? " on" : "")}>
      {renaming === c.id ? (
        <input id={"rn-" + c.id} autoFocus defaultValue={c.title} maxLength={120} onBlur={(e) => { const v = e.target.value.trim(); updChat(c.id, (x) => ({ ...x, title: v || x.title })); setRenaming(null); }} onKeyDown={(e) => { if (e.key === "Enter") e.target.blur(); if (e.key === "Escape") setRenaming(null); }} />
      ) : <button className="t" onClick={() => openChat(c.id)} title={c.title}>{c.pinned ? "📌 " : ""}{c.title}</button>}
      <button className="more" aria-label="Опции на чата" aria-expanded={!!(pop && pop.id === "chat-" + c.id)} onClick={(e) => openPop("chat-" + c.id, e, c)}><Icon n="dots" /></button>
    </div>
  );
  const sideProps = {
    S, setMini: (v) => set("mini", v), drawer, setDrawer, view, active, me, meOpen: pop && pop.id === "me", onMe: (e) => openPop("me", e),
    onNew: () => newChat(), onSearch: () => { setModal("search"); setDrawer(false); }, openView, onPersonal: () => openSettings("personal"),
    cases, caseView, openCase, newCase: () => { closeAll(); setDrawer(false); setModal("newCase"); }, onCaseMenu: (e, cs) => openPop("case-" + cs.id, e, cs), refreshCases,
    pinned, recent: recentChats, total: visible.length, chatRow, fold, setFold,
    dot: dotS, onDot: goDot, dotOn: tabNow === "dot",
    onImages: () => openView("images"), imagesOn: view === "images", onMore: (e) => openPop("side-more", e), moreOn: !!(pop && pop.id === "side-more"),
  };

  // Чат | Работа: on a page (Проекти, Библиотека…) the toggle opens that mode's start screen, as in ChatGPT.
  const setModeHome = (m) => { set("mode", m); if (view !== "chat") newChat(); };
  // Уеб версията на сайта е без кръгчетата Messenger/Instagram/WhatsApp (браузърът не ги показва вътре); остават само в програмата.
  const socDots = import.meta.env.MODE === "web" ? null : <SocialDots unread={socSt.unread} active={soc && winMode === "normal" && !cgp ? socSt.site : null} onSite={openSocial} />;
  const Top = (
    <TopBar phone={phone} chat={chat} view={view} temp={temp} setTemp={setTemp} modelLabel={modelLabel} modelOpen={pop && pop.id === "model"} onModel={(e) => { setSub(null); openPop("model", e); }}
      mode={S.mode} setMode={setModeHome} rgOn={rgOn} manageUsage={manageUsage} onMenu={() => setDrawer(true)}
      onNewChat={() => newChat()} onChatMenu={(e) => { if (chat) { setSub(null); openPop("chat-" + chat.id, e, chat); } }} chatMenuOpen={!!(pop && chat && pop.id === "chat-" + chat.id)} social={socDots}
      onVoice={() => voiceGate(() => setVoice(true))} unread={dotNew} onBack={() => navGo(-1)} onFwd={() => navGo(1)} canBack={navPos.i > 0} canFwd={navPos.i < navPos.n - 1}
      onChatGpt={() => (ted.web || !REAL_GPT ? openPanel({ bare: true }) : setModal("realgpt"))} />
  );

  const fillExample = (ex) => { closeAll(); setInput(ex); focusComposer(); };
  const disc = rgOn
    ? rgTools
      ? phone ? "Само вашият ChatGPT план, с CRM, интернет и файлове. Може да греши." : "Real GPT работи само през вашия ChatGPT план (без друг AI) с CRM, интернет и файловете на този компютър; за промени пита. Може да греши – проверявайте важното."
      : phone ? "Само ChatGPT, без CRM. Може да греши." : "Real GPT отговаря само през вашия ChatGPT план, без достъп до CRM, казусите и паметта на Тед. Може да греши – проверявайте важното."
    : phone ? "Тед може да греши. Проверявайте важното." : "Тед работи с реалните данни в CRM според правата на вашия акаунт. Може да греши – проверявайте важното.";
  const discEl = <div className="disc">{rgOn ? <span className="rg-ind-d" data-testid="rg-ind-narrow">Използва вашия ChatGPT план · <button className="lnk" onClick={manageUsage}>Управление на лимита</button> · </span> : null}{disc}</div>;
  // 0.1.13.5 – подсказките от артефакта; само попълват полето или отварят малко меню, нищо не се изпраща.
  const chipItems = S.mode === "work" ? [
    ["Създай файл ›", (e) => openPop("write", e), true],
    ["Проучи и планирай ›", (e) => openPop("more-ex", e), true],
    ["Автоматизирай ›", (e) => openPop("auto-ex", e), true],
  ] : [
    ["Намери имот", () => setModal("attachProp")],
    ["Прегледай досие", () => fillExample("Прегледай досието на клиент: ")],
    ["Напиши обява", () => fillExample("Напиши обява за имот: ")],
    ["Справка за клиент", () => fillExample("Дай ми справка за клиент: ")],
  ];
  const homeChips = <HomeChips items={chipItems} phone={phone} />;
  const homePlugins = S.mode === "work" ? <HomePlugins rows={pluginRows(pl)} /> : null;
  // Real GPT chosen but the ChatGPT connection is gone: say so and block sending. The engine never changes by itself.
  const rgOff = rgOn && rgKnown && (!rg.connected || rg.planEnabled === false);
  const rgBanner = rgOff ? (
    <div className="err rg-off" role="alert" data-testid="rg-off">
      <span>🔌 {rg.connected ? "Използването на ChatGPT плана не е разрешено." : rg.storage === false ? "Защитеното хранилище на Windows не е достъпно – запазеният вход с ChatGPT не може да се прочете." : "ChatGPT не е свързан."} Real GPT не отговаря, докато не влезете отново – Тед не превключва сам към друг AI.</span>
      <span className="rg-off-b">
        <button className="b wine" onClick={() => setModal("realgpt")}><Icon n="external" />Продължи с ChatGPT</button>
        <button className="b" data-testid="rg-off-server" onClick={() => { patch({ engine: "server" }); toast("Двигател: Тед Асистент · Сървър (избран от вас)."); }}>Премини към Тед (сървър)</button>
      </span>
    </div>
  ) : null;
  const composerEl = (home) => (
    <Composer phone={phone} S={S} mode={mode} inputStore={inputStore} files={files} setFiles={setFiles} taRef={taRef} rec={rec} busy={busy}
      onSend={() => send()} onStop={stop} onMic={toggleRec} onVoice={() => voiceGate(() => setVoice(true))} onPlus={(e) => { setSub(null); openPop("plus", e); }} plusOpen={pop && pop.id === "plus"} onDropFiles={attach}
      hints={hints} dropHint={(h) => setHints((x) => x.filter((y) => y !== h))} curCase={curCase} dropCase={!chat ? () => setDraftCase(null) : null}
      role={S.role !== "auto" ? role : null} dropRole={() => set("role", "auto")}
      pill={{ label: rgOn ? modelLabel + " · " + effortName(S.rgEffort) : serverLabel, engine: rgOn ? "realgpt" : "server", open: pop && pop.id === "model",
        title: (rgOn ? "Real GPT – " + ENGINE_NOTE.realgpt : "Избор на модел · " + serverLabel + ". " + ENGINE_NOTE.server) + ".",
        onClick: (e) => { setSub(null); openPop("model", e); },
        level: !rgOn && isOnyxChoice(S.model) ? { name: levelOf(S.onyxEffort).name, open: pop && pop.id === "level", title: "Ниво на " + ONYX_NAME + ": " + levelOf(S.onyxEffort).name, onClick: (e) => { setSub(null); openPop("level", e); } } : null,
        chip: S.mode === "work" && !chat ? <button className="tchip-b" onClick={(e) => { setSub("projects"); openPop("plus", e); }} data-testid="proj-chip-btn">{curCase ? "Казус: " + curCase.title : "Избери проект"} ▾</button> : null }}
      canvasTag={canvas && rgTools && (!canvas.chatId || canvas.chatId === active) ? { title: String(canvas.title || "Документ").slice(0, 40), drop: () => setCanvas(null) } : null}
      disc={home && !phone ? null : discEl} home={home} above={home ? rgBanner : !chat && phone ? <>{rgBanner}{homePlugins}</> : rgBanner} />
  );

  // Pictures an answer may show without a click (tool results of the same answer), cached per agent object so the
  // memoised rows of old answers are not drawn again.
  const mediaOf = (a) => {
    if (!a || typeof a !== "object") return null;
    let v = mediaCache.current.get(a);
    if (!v) { v = answerMedia(a); mediaCache.current.set(a, v); }
    return v;
  };

  // Every handler a message row may call, read at call time: the rows are memoised (0.1.5 speed) and get this one
  // stable object instead of new functions on every render.
  act.current = {
    copy, setInput, focusComposer, setEditing, resendEdited, setLb, toggleSpeak, openCanvas, regenerate, retry, textOnly, toast, manageUsage,
    send: (t, o) => send(t, o), confirmEmail: (mid) => chat && confirmEmail(chat.id, mid), decide, attachRefs, openPop, openRealGpt: () => setModal("realgpt"),
    saveToFolder, openVideo: (v) => openVideo(v), uploadHere: startPropertyUpload, collectHere, openPanel, cont,
    cloud: (k, m, x) => cloudAct(k, m, x),
  };

  const lastA = chat ? [...chat.messages].reverse().find((x) => x.role === "assistant") : null;
  const lastU = chat ? [...chat.messages].reverse().find((x) => x.role === "user") : null;
  // Long chats: only the newest messages are drawn; earlier ones come in steps while scrolling up (or by the button).
  const shownN = chat ? (win.id === chat.id ? win.n : THREAD_WINDOW) : THREAD_WINDOW;
  const hiddenN = chat ? Math.max(0, chat.messages.length - shownN) : 0;
  function showEarlier() {
    const el = threadRef.current;
    keepBottom.current = el ? el.scrollHeight - el.scrollTop : null;
    // An interruptible render: scrolling stays smooth while the earlier messages are drawn.
    const next = { id: chat.id, n: shownN + THREAD_STEP };
    startTransition(() => setWin(next));
  }
  // Разговорът с Дот: лента с героя, името, @handle, състоянието, „Компютър“ и „Профил“ (Активност · Персонализирай)
  const DotBar = inDot ? (
    <div className="dotbar" data-testid="dotbar">
      <button className="dotbar-who" onClick={() => setView("dot")} aria-label={"Профил на " + dotS.name}>
        <DotChar look={dotS.look} size={36} busy={dotBusy} paused={!!dotS.paused} />
        <span className="tx"><b>{dotS.name}</b><small>{dotS.handle || "@dot"} · {dotS.paused ? "На пауза" : dotBusy ? "Работи…" : "Готов"}</small></span>
      </button>
      <button className="b sm" onClick={() => setPc({ control: false })} data-testid="dotbar-computer"><Icon n="monitor" />Компютър</button>
      <button className="b sm" onClick={() => setView("dot")} data-testid="dotbar-profile"><Icon n="clock" />Активност</button>
    </div>
  ) : null;
  const Thread = chat ? (
    <div className="thread cg-thread" ref={threadRef} onScroll={(e) => {
      const el = e.currentTarget; const b2 = el.scrollHeight - el.scrollTop - el.clientHeight < 90; if (b2 !== atBottom) setAtBottom(b2);
      if (hiddenN && el.scrollTop < 160 && keepBottom.current == null) showEarlier();
    }}>
      <div className="col cg-col">
        {hiddenN ? <button className="b earlier" data-testid="show-earlier" onClick={showEarlier}><Icon n="chev" cls="sm16 up" />По-ранни съобщения ({hiddenN})</button> : null}
        {chat.messages.slice(-shownN).map((m) => (m.role === "user" ? (
          <UserRow key={m.id} m={m} act={act} busy={!!busy} isLast={!!lastU && lastU.id === m.id} editing={editing && editing.id === m.id ? editing.text : null} />
        ) : (() => {
          const live = !!(m.streaming && m.requestId);
          const rgA = m.engine === "realgpt" ? (live ? (agentSnapshot(agentState, m.requestId) || {}) : m.agent || null) : null;
          return (
            <AnswerRow key={m.id} m={m} act={act} busy={!!busy} isLast={!!lastA && lastA.id === m.id} speaking={speaking === m.id} showActs={!!S.showActs}
              agent={rgA} pending={live ? (approvals[m.requestId] || NONE) : NONE} approvalBusy={live ? approvalBusy : null}
              videoJob={rgA && rgA.video ? (videoJobs[rgA.video.jobId] || null) : null} media={rgA ? mediaOf(rgA) : null}
              emailBusy={emailBusy === m.id} emailBlockText={m.email ? emailBlock(m, newestEmail, Date.now(), mark) : null} inProject={!!chat.caseId && !chat.temporary} rgOn={rgOn && !!(m.panel || m.video)} n8nOn={!!m.error && isN8n({ id: S.model })} dot={chat.dot === "main" ? dotS : null} />
          );
        })()))}
        {dbApprovals.length ? <div className="ap-stack" data-testid="db-approvals">{dbApprovals.map((ap) => <ApprovalCard key={ap.id} approval={{ ...(ap.action && typeof ap.action === "object" ? ap.action : {}), id: ap.id, state: ap.state, expires_at: ap.expires_at, fromDb: true, title: (ap.action && ap.action.title) || "Чака одобрение" }} busy={approvalBusy === ap.id} onDecide={(d) => decide("db", { ...ap, fromDb: true }, d)} />)}</div> : null}
        {chat.connect ? <ConnectCard provider={chat.connect.provider || "notion"} name={chat.connect.name || "Notion"} /> : null}
        {chat.draft ? <DraftApprovalCard draft={chat.draft} onDecide={async (d) => {
          const approvalId = chat.draft && (chat.draft.approvalId || chat.draft.id);
          try {
            if (ted && ted.connectors && typeof ted.connectors.call === "function" && approvalId) {
              await ted.connectors.call({ action: "approval_decide", approvalId, decision: d === "allow" ? "allow" : "deny" });
              if (d === "allow") {
                const kind = chat.draft.kind || (chat.draft.type === "DraftExternalMessage" ? "email" : chat.draft.channel) || "email";
                if (kind === "email" || kind === "gmail") {
                  await ted.connectors.call({ action: "connector_exec", provider: "gmail", op: "send", approvalId, args: { approvalId } });
                } else if (kind === "calendar") {
                  await ted.connectors.call({ action: "connector_exec", provider: "calendar", op: chat.draft.op || "create", approvalId, args: chat.draft });
                } else if (kind === "github") {
                  await ted.connectors.call({ action: "connector_exec", provider: "github", op: chat.draft.op || "pr_comment", approvalId, args: chat.draft });
                } else if (kind === "drive") {
                  await ted.connectors.call({ action: "connector_exec", provider: "drive", op: chat.draft.op || (chat.draft.id && chat.draft.name ? "rename" : "upload"), approvalId, args: chat.draft });
                } else if (kind === "notion") {
                  await ted.connectors.call({ action: "connector_exec", provider: "notion", op: chat.draft.op || (chat.draft.id ? "update" : "create"), approvalId, args: chat.draft });
                }
              }
            }
          } catch (e) { /* card stays visible if the server is unavailable */ }
          if (d === "deny") toast("Черновата е отказана. Повторен опит не се пуска сам.");
        }} onEdit={async (next) => {
          try {
            if (!(ted && ted.connectors && typeof ted.connectors.call === "function")) return;
            const kind = next.kind || next.channel || "email";
            let r = null;
            if (kind === "email" || kind === "gmail" || next.type === "DraftExternalMessage") {
              r = await ted.connectors.call({ action: "draft_message", channel: "email", recipients: next.recipients, subject: next.subject, body: next.body });
            } else if (kind === "calendar") {
              r = await ted.connectors.call({ action: "connector_exec", provider: "calendar", op: next.op || "create", args: { summary: next.summary || next.subject, description: next.description || next.body, start: next.start, end: next.end, calendarId: next.calendarId } });
            } else if (kind === "github") {
              r = await ted.connectors.call({ action: "connector_exec", provider: "github", op: next.op || "pr_comment", args: { repo: next.repo, number: next.number, body: next.body } });
            } else if (kind === "drive") {
              r = await ted.connectors.call({ action: "connector_exec", provider: "drive", op: next.op || (next.id && next.name ? "rename" : "upload"), args: { id: next.id, name: next.name || next.subject, content: next.content || next.body, mimeType: next.mimeType, parents: next.parents } });
            } else if (kind === "notion") {
              r = await ted.connectors.call({ action: "connector_exec", provider: "notion", op: next.op || (next.id ? "update" : "create"), args: { id: next.id, title: next.title || next.subject, page_id: next.page_id, properties: next.properties, children: next.children } });
            }
            const card = r && (r.card || (r.approval && { approvalId: r.approval.id, kind }));
            if (card) updChat(chat.id, (c) => ({ ...c, draft: Object.assign({}, card, { kind: kind === "gmail" ? "email" : kind, approvalId: card.approvalId || (r.approval && r.approval.id) }) }));
          } catch (e) { /* keep the previous card if edit cannot persist */ }
        }} /> : null}
        {chat.secureForm ? <SecureFormCard kind={chat.secureForm.kind} label={chat.secureForm.label} onSave={async (payload) => {
          if (!(ted && ted.connectors && typeof ted.connectors.call === "function")) return { ok: false, error: "Vault не е достъпен." };
          return ted.connectors.call({ action: "vault_put", kind: payload.kind, label: payload.label, value: payload.value });
        }} /> : null}
        {busy && busy.chatId === chat.id && busy.engine === "server" ? <Waiting t0={busy.t0} level={busy.level} image={!!busy.image} onStop={stop} /> : null}
      </div>
    </div>
  ) : null;
  const ToBottom = chat && !atBottom ? <button className="tobottom" onClick={() => { const el = threadRef.current; if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" }); setAtBottom(true); }} aria-label="Към последното съобщение"><Icon n="chev" /></button> : null;

  const hello = String(S.nick || "").trim() || firstName(user.name);
  const tempSub = rgOn
    ? "Този чат не се пази на този компютър. Разговорът минава през вашия ChatGPT акаунт."
    : "Този чат не се пази на този компютър. Сървърът на Тед все пак записва разговора в паметта си, както в сайта.";
  const sessNote = remembered ? null : <div className="sess-note" role="note" data-testid="session-note">🔐 {SESSION_NOTE}</div>;
  // 0.1.13.5 – поздравът от артефакта: телефон – два реда, компютър – „С какво да помогна, …?“
  const homeTitle = temp ? "⏳ Временен чат" : S.mode === "work" ? mode.hello : phone ? (hello ? "Здравей отново, " + hello + "\u00a0✨" : "Здравей отново\u00a0✨") : hello ? "С какво да помогна, " + hello + "?" : "С какво да помогна?";
  const homeTitle2 = temp || !phone ? "" : S.mode === "work" ? "Изберете проект или започнете" : "Какво е на дневен ред?";
  const caseBanner = draftCase && curCase ? <span className="case-banner"><Icon n="folder" cls="sm16" />{phone ? "Казус „" + curCase.title + "“" : "Нов чат в казус „" + curCase.title + "“"}</span> : null;
  const HomeView = <Home phone={phone} title={homeTitle} title2={homeTitle2} sub={temp ? tempSub : ""} caseBanner={caseBanner} sessNote={sessNote} composer={composerEl(true)} chips={homeChips} plugins={homePlugins} disc={phone ? null : discEl} />;

  /* ---- Pages ---- */
  const cv = caseView;
  const kase = cv && cv.status === "ok" ? (cv.data.kase || {}) : (cv ? cases.items.find((c) => c.id === cv.id) || {} : {});
  const caseChats = cv ? chats.filter((c) => c.caseId === cv.id && !c.archived && !c.temporary) : [];
  const CasePage = cv ? (
    <div className="page"><div className="page-in" data-testid="case-page">
      <div className="case-h"><span className="fi"><Icon n="folder" /></span><div className="case-tx"><div className="page-h"><h1>{kase.title || "Казус"}</h1></div><span className="case-sub">{[kase.client, kase.status === "closed" ? "затворен" : kase.status === "open" ? "отворен" : "", kase.updated_at ? "обновен " + fmtDate(kase.updated_at) : ""].filter(Boolean).join(" · ") || "Казус с памет на сървъра на Тед"}</span></div>
        <button className="ibtn case-ref" onClick={() => openCase(cv.id)} aria-label="Обнови" title="Обнови"><Icon n="refresh" /></button></div>
      <button className="b wine self-start" onClick={() => newChat(cv.id)}><Icon n="newchat" />Нов чат в този казус</button>
      <div className="seg self-start case-tabs">{[["history", "История"], ["facts", "Факти"], ["chats", phone ? "Чатове" : "Чатове тук"], ["folder", "Папка"]].map(([k, l]) => <button key={k} className={caseTab === k ? "on" : ""} onClick={() => setCaseTab(k)} data-testid={"case-tab-" + k}>{k === "folder" ? <Icon n="folder" cls="sm16" /> : null}{l}</button>)}</div>
      <div className="sheet">
        {cv.status === "loading" ? <div className="empty"><i className="spin" /> Зареждам казуса от сървъра…</div> : null}
        {cv.status === "error" ? <div className="err" role="alert">⚠️ {cv.error} <button className="b" onClick={() => openCase(cv.id)}><Icon n="refresh" />Опитай отново</button></div> : null}
        {cv.status === "ok" && caseTab === "history" ? <>
          {kase.summary ? <div className="info case-sum"><b>Резюме:</b> {kase.summary}</div> : null}
          {(cv.data.messages || []).map((x, i) => <div className={"case-msg " + (x.role === "assistant" ? "a" : "u")} key={i}><small>{x.role === "assistant" ? "Тед" : "Служител"}{x.at ? " · " + fmtDate(x.at) : ""}</small><div>{x.text}</div></div>)}
          {!(cv.data.messages || []).length ? <div className="empty">Още няма разговори по този казус.</div> : null}
          <div className="note">Последните съобщения по казуса, както ги пази сървърът на Тед (дълбоките се съкращават).</div>
        </> : null}
        {cv.status === "ok" && caseTab === "facts" ? <>
          {(cv.data.facts || []).map((f, i) => <div className="mem" key={i}><Icon n="bookmark" /><div className="tx">{String(f)}</div></div>)}
          {!(cv.data.facts || []).length ? <div className="empty">Няма запомнени факти по казуса. Кажете на Тед „запомни …“ в чат по казуса.</div> : null}
        </> : null}
        {caseTab === "folder" ? <ProjectFolder kase={{ id: cv.id, title: kase.title || "Казус", client: kase.client || "", client_id: kase.client_id || "" }} chats={chats} openChat={openChat} toast={toast}
          onExport={exportFolder} onSaveCrm={(k, items) => setCrmSave({ kase: k, files: items })} /> : null}
        {cv.status === "ok" && caseTab === "chats" ? (
          <div className="clist">{caseChats.map((c) => <button key={c.id} onClick={() => openChat(c.id)}><Icon n="chat" /><b>{c.title}</b><small>{dayGroup(c.updatedAt)}</small></button>)}
            {!caseChats.length ? <div className="empty">На този компютър няма чатове по казуса.</div> : null}</div>
        ) : null}
      </div>
    </div></div>
  ) : null;

  /* ---- Popovers ---- */
  function pickCase(id) {
    closeAll();
    if (chat) {
      if ((chat.caseId || null) !== (id || null)) {
        // The text and files the employee prepared for that project go with the new chat (like on the Home).
        const t = inputStore.get(), fs = filesRef.current, hs = hints;
        newChat(id); setInput(t); setFiles(fs); setHints(hs);
        toast(id ? "Нов чат в избрания казус." : "Нов чат без казус.");
      }
    } else setDraftCase(id || null);
  }
  function popContent() {
    if (!pop) return null;
    const id = pop.id;
    // 0.1.13.5 – „Средно ▾“ от артефакта: Мислене (Сила в Работа) с плъзгач · Избери модел · Разширени · бележка за плана.
    if (id === "model") {
      const LV = ["none", "medium", "high", "xhigh"];
      const lv = Math.max(0, LV.indexOf(S.rgEffort));
      if (sub === "effort") return (
        <Pop key="effort" pop={pop} onClose={closeAll} width={360}>
          <It icon="chevL" title="Назад" onClick={() => setSub(null)} />
          <div className="hd">Усилие<small>колко да мисли моделът</small></div>
          <EffortItems S={S} set={set} rgOn={rgOn} close={closeAll} />
        </Pop>
      );
      return (
        <Pop key="lvl" pop={pop} onClose={closeAll} width={360} className="pop-lvl">
          {phone ? <div className="pop-mode"><ModeToggle mode={S.mode} setMode={(x) => { closeAll(); setModeHome(x); }} cls="in-pop" /></div> : null}
          {ted.web || !REAL_GPT ? null : <>
            <div className="hd">{S.mode === "work" ? "Сила" : "Мислене"}<small>{rgOn ? effortName(S.rgEffort) : "само за Real GPT – сървърът на Тед избира сам"}</small></div>
            <div className="sl" aria-hidden="true"><span>Мигновено</span><span>Средно</span><span>Високо</span><span>Много високо</span></div>
            <input className="rng" type="range" min="0" max="3" step="1" value={S.rgEffort ? lv : 1} disabled={!rgOn} aria-label={S.mode === "work" ? "Сила" : "Мислене"} data-testid="lvl-range"
              aria-valuetext={rgOn ? effortName(S.rgEffort) : "само за Real GPT"} onChange={(e) => set("rgEffort", LV[+e.target.value] || "")} />
            {rgOn ? <It icon="bulb" title="Разширени" sub="всички нива, вкл. „Стандартно“" right={<Icon n="chevR" />} onClick={() => setSub("effort")} /> : null}
            <div className="sep" />
          </>}
          <div className="hd">Избери модел<small>кой отговаря</small></div>
          <ModelItems m={modelBag} close={closeAll} />
          <div className="foot">{rgOn ? <>Използва вашия ChatGPT план · <button className="lnk" onClick={manageUsage}>Управление на използването ↗</button></> : "Изборът се помни. Тед работи с правата на вашия акаунт в CRM."}</div>
        </Pop>
      );
    }
    if (id === "level") return <LevelPop pop={pop} onClose={closeAll} value={S.onyxEffort} onPick={(v) => set("onyxEffort", v)} />;
    if (id === "auto-ex") return (
      <Pop pop={pop} onClose={closeAll} width={340}>
        <div className="hd">Автоматизирай<small>попълват полето, нищо не се изпраща</small></div>
        <It em="⏰" title="Напомняне по график" sub="Планирани задачи" onClick={() => { closeAll(); openView("scheduled"); }} />
        <It em="📅" title="Оглед в календара" sub="Запиши оглед за …" onClick={() => fillExample("Запиши оглед в календара за ")} />
        <It em="🔁" title="Седмична справка" sub="Всеки понеделник ми давай справка за …" onClick={() => fillExample("Всеки понеделник ми давай справка за ")} />
        <It em="✉️" title="Отговор на запитване" sub="Подготви отговор на новите запитвания" onClick={() => fillExample("Подготви отговори на новите запитвания от сайта")} />
      </Pop>
    );
    if (id === "side-more") return (
      <Pop pop={pop} onClose={closeAll} width={300}>
        <div className="hd">Разгледай</div>
        <It ci="telescope" title="Задълбочено проучване" right="↗" onClick={() => { closeAll(); newChat(); setTimeout(() => toggleHint("research"), 0); }} />
        <It ci="image" title="Изображения" right="↗" onClick={() => openView("images")} />
        <It icon="mic" title="Глас" right="↗" onClick={() => { closeAll(); voiceGate(() => setVoice(true)); }} />
        <It ci="plug" title="Плъгини" right="↗" onClick={() => openView("plugins")} />
        <It ci="sliders" title="Персонализирай" onClick={() => { closeAll(); openSettings("personal"); }} />
      </Pop>
    );
    if (id === "plus") return (
      <PlusMenu pop={pop} onClose={closeAll} phone={phone} compact={!chat} sub={sub} mode={S.mode} setSub={(x) => { if (x === "recent") loadRecent(); setSub(x); }} hints={hints} onHint={toggleHint} rgOn={rgOn}
        recent={recent} onRecent={pickRecent} cases={cases} curCase={curCase} onCase={pickCase}
        a={{
          files: () => { closeAll(); filesInRef.current.click(); },
          canvas: () => { closeAll(); openCanvas({ title: "Нов документ", kind: "doc", text: "" }); },
          video: openVideo,
          docs: () => { closeAll(); setModal("docs"); },
          prop: () => { closeAll(); setModal("attachProp"); },
          newCase: () => { closeAll(); setModal("newCase"); },
          agents: () => openView("agents"),
          plugins: () => openView("plugins"),
          write: (e) => { setSub(null); openPop("write", e); },
          templates: (e) => { setSub(null); openPop("more-ex", e); },
          email: () => fillExample("Напиши имейл чернова до "),
          upload: ted.web ? null : () => { closeAll(); startPropertyUpload(); },
          scan: ted.web ? null : () => { closeAll(); collectHere(); },
        }} />
    );
    if (id === "write") return (
      <Pop pop={pop} onClose={closeAll} width={340}>
        <div className="hd">Пиши или редактирай</div>
        {WRITE_EX.map((w) => <It key={w.name} em={w.em} title={w.name} sub={w.ex.trim()} onClick={() => fillExample(w.ex)} />)}
        <div className="sep" />
        <It icon="pencil" title="Отвори Canvas" sub="празен документ встрани от чата" onClick={() => { closeAll(); openCanvas({ title: "Нов документ", kind: "doc", text: "" }); }} />
      </Pop>
    );
    if (id === "more-ex") return (
      <Pop pop={pop} onClose={closeAll} width={360}>
        <div className="hd">Още предложения<small>попълват полето, нищо не се изпраща</small></div>
        {GROUPS.map((g) => <It key={g.id} em={g.em} title={g.name} sub={g.ex} onClick={() => fillExample(g.ex)} />)}
      </Pop>
    );
    if (id === "me") return (
      <Pop pop={pop} onClose={closeAll} width={280}>
        <div className="hd">{user.name || "Профил"}<small className="hd-sub">{user.email || user.phoneMasked || ""}</small></div>
        <div className="sep" />
        <It ci="gear" title="Настройки" onClick={() => openSettings("general")} />
        <It ci="help" title="Помощ" sub="клавишни комбинации" onClick={() => { closeAll(); setDrawer(false); setModal("help"); }} />
        {ted.web || winMode === "mini" ? null : <It ci="monitor" title={S.compact ? "Пълен прозорец" : "Компактен прозорец"} sub="тесен прозорец с подредба като на телефон" onClick={toggleCompact} />}
        {ted.web ? null : winMode === "mini"
          ? <It ci="monitor" title="Нормален прозорец" sub="програмата се връща както беше" onClick={() => { closeAll(); toNormal(); }} />
          : <It ci="bubble" title="Балонче" sub={kb("свий Тед в балонче на края на екрана · Ctrl + Shift + B")} onClick={() => { closeAll(); setDrawer(false); toBubble(); }} />}
        <div className="sep" />
        <It ci="logout" title="Изход" onClick={() => { closeAll(); onLogout(); }} />
      </Pop>
    );
    if (id.startsWith("chat-")) {
      const c = pop.data;
      if (sub === "move") return (
        <Pop key="move" pop={pop} onClose={closeAll} align="right" width={280}>
          <It icon="chevL" title="Назад" onClick={() => setSub(null)} />
          <div className="hd">Премести в проект<small>следващите въпроси вървят с паметта на казуса</small></div>
          <It ci="chat" title="Без проект" check={!c.caseId} onClick={() => { updChat(c.id, (x) => ({ ...x, caseId: null, caseTitle: null })); closeAll(); toast("Чатът е без проект."); }} />
          {cases.items.map((cs) => <It key={cs.id} ci="folder" title={cs.title} sub={cs.client || undefined} check={c.caseId === cs.id} onClick={() => { updChat(c.id, (x) => ({ ...x, caseId: cs.id, caseTitle: cs.title })); closeAll(); toast("Преместен в „" + cs.title + "“."); }} />)}
          {cases.status === "error" ? <div className="info pop-info">Казусите не се заредиха: {cases.error}</div> : null}
        </Pop>
      );
      return (
        <Pop pop={pop} onClose={closeAll} align="right" width={250}>
          <It icon="pencil" title="Преименувай" onClick={() => { closeAll(); setRenaming(c.id); if (S.mini) set("mini", false); if (window.innerWidth < 900) setDrawer(true); }} />
          <It icon="pin" title={c.pinned ? "Откачи" : "Закачи"} onClick={() => { updChat(c.id, (x) => ({ ...x, pinned: !x.pinned })); closeAll(); }} />
          <It icon="download" title="Експортирай" sub="запис като файл (Markdown)" onClick={() => { closeAll(); exportChat(c.id); }} />
          {!c.dot && !c.temporary ? <It icon="folder" title="Премести в проект" right={<Icon n="chevR" />} onClick={() => setSub("move")} /> : null}
          <It icon="copy" title="Разклони чата" sub="копие, което продължавате отделно" onClick={() => { closeAll(); forkChat(c.id); }} />
          {S.mode !== "work" ? <It ci="briefcase" title="Продължи в „Работа“" onClick={() => { closeAll(); set("mode", "work"); openChat(c.id); }} /> : null}
          <It icon="archive" title="Архивирай" onClick={() => { updChat(c.id, (x) => ({ ...x, archived: true })); if (active === c.id) setActive(null); closeAll(); toast("Архивирано. Виж Настройки → Контрол на данните."); }} />
          <div className="sep" />
          <It icon="trash" title="Изтрий" danger onClick={() => { closeAll(); askDelete(c); }} />
        </Pop>
      );
    }
    if (id.startsWith("case-")) {
      const cs = pop.data;
      return (
        <Pop pop={pop} onClose={closeAll} align="right" width={240}>
          <It icon="newchat" title="Нов чат в казуса" onClick={() => newChat(cs.id)} />
          <It icon="folder" title="Отвори казуса" sub="история и факти от сървъра" onClick={() => openCase(cs.id)} />
        </Pop>
      );
    }
    return null;
  }

  /* ---- Modals ---- */
  function modalContent() {
    if (!modal) return null;
    const close = () => setModal(null);
    if (modal === "search") {
      const q = search.trim().toLowerCase();
      // Empty query = „Вижте всички…“: every chat (not archived), newest first. With a query archived ones are found too.
      const res = chats.filter((c) => !c.temporary && (q ? c.title.toLowerCase().includes(q) || c.messages.some((m) => (m.text || "").toLowerCase().includes(q)) : !c.archived))
        .sort((a, b) => b.updatedAt - a.updatedAt).slice(0, q ? 100 : 2000);
      const hl = (s) => { if (!q) return s; const i = s.toLowerCase().indexOf(q); return i < 0 ? s : <>{s.slice(0, i)}<mark>{s.slice(i, i + q.length)}</mark>{s.slice(i + q.length)}</>; };
      return (
        <Modal title="Търсене в чатовете" onClose={() => { close(); setSearch(""); }} size="md">
          <div className="search-in"><Icon n="search" /><input id="srch" autoFocus value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Търси по заглавие или текст…" /></div>
          <div className="mb mb0"><div className="sres">
            <It icon="newchat" title="Нов чат" onClick={() => { close(); newChat(); }} />
            {res.map((c) => { const hit = q ? c.messages.find((m) => (m.text || "").toLowerCase().includes(q)) : null; return <It key={c.id} icon={c.caseId ? "folder" : "chat"} title={hl(c.title)} sub={hit ? hl((hit.text || "").slice(0, 90)) : (c.archived ? "в архива · " : "") + dayGroup(c.updatedAt)} onClick={() => { close(); setSearch(""); if (c.archived) updChat(c.id, (x) => ({ ...x, archived: false })); openChat(c.id); }} />; })}
            {!res.length ? <div className="empty">Няма намерени чатове на този компютър.</div> : null}
          </div></div>
        </Modal>
      );
    }
    if (modal === "settings") return (
      <SettingsView phone={phone} S={S} set={set} patch={patch} tab={setTab} setTab={setSetTab} close={close} user={user} chats={chats} setChats={setChats} active={active} toast={toast}
        testVoice={() => toggleSpeak("Здравейте! Аз съм Тед, вашият асистент в Имоти Надежда.", "test")} speaking={speaking === "test"}
        models={models} onyx={onyx} modelsErr={modelsErr} refreshModels={refreshModels} rg={rg} rgModels={rgModels} rgErr={rgErr} openRealGpt={() => setModal("realgpt")} rgSignOut={rgSignOut}
        read={read} conn={conn} onConn={track} exportChat={exportChat} deleteChat={askDelete} clearLocal={clearLocal} setConfirm={setConfirm} logout={onLogout}
        remembered={remembered} manageUsage={manageUsage} consent={rgConsent} setConsent={setConsent} pl={pl} upd={upd} updAct={updAct} signOutAll={signOutAll} />
    );
    if (modal === "newCase") return (
      <Modal title="Нов проект" onClose={close} size="sm" foot={<><button className="b" onClick={close}>Отказ</button><button className="b wine" disabled={caseBusy} onClick={() => {
        const t = document.getElementById("nc-t").value.trim(); const cl = document.getElementById("nc-c").value.trim();
        if (!t) { toast("Въведете име на проекта."); return; }
        createCase(t.slice(0, 160), cl.slice(0, 120));
      }}>{caseBusy ? <i className="spin" /> : null}Създай проект</button></>}>
        <div className="mb">
          <div className="fld"><label htmlFor="nc-t">Име на проекта</label><input id="nc-t" className="inp" autoFocus maxLength={160} placeholder="Напр. Продажба · къща с двор" /></div>
          <div className="fld"><label htmlFor="nc-c">Клиент (по желание)</label><input id="nc-c" className="inp" maxLength={120} placeholder="Име на клиент от CRM" /></div>
          <div className="info">Проектът (в сайта – „казус“) се създава на сървъра на Тед и се вижда и в сайта. Всичко, казано в него, се помни там.</div>
        </div>
      </Modal>
    );
    if (modal === "attachProp") return <AttachProp close={close} read={read} onAttach={(ps) => { attachRefs(ps.map(propFile)); toast("🏠 Към съобщението е добавена препратка към имота."); }} />;
    if (modal === "docs") return <DocsModal close={close} read={read} onAttach={(f) => { attachRefs([f]); toast("📄 Към съобщението е добавена препратка към документа."); }} />;
    // The server AI video wizard (Kling/Veo/Gemini via /api/video) belongs to the Ted server engine only: with Real GPT
    // it never opens, whatever opened the modal (docs/CONTRACT.md §9.6).
    if (modal === "video" && !rgOn) return <VideoWizard close={() => { setVideoFor(null); close(); }} code={videoFor} read={read} jobs={videoJobs} onJob={(j) => setVideoJobs((x) => ({ ...x, [j.id]: j }))} toast={toast} />;
    if (modal === "help") return (
      <Modal title="Помощ" onClose={close} size="sm">
        <div className="mb">
          <div className="sec-h">Клавишни комбинации</div>
          <dl className="kv">{SHORTCUTS.map(([a, b]) => <React.Fragment key={a}><dt>{a}</dt><dd>{b}</dd></React.Fragment>)}</dl>
          <div className="sec-h mt">Как работи</div>
          <p className="help-p">Тед отговаря през сървъра на imotinadezhda.bg със същите права и памет като в сайта. {ted.web ? "Локалните чатове се пазят в този браузър." : "Локалните чатове се пазят шифровано на този компютър."} Бутонът „✅ Да, изпрати“ и кратко „да“ под имейл карта отварят потвърждение за последната чернова на сървъра.</p>
          <div className="clist">
            <button onClick={() => openSettings("about")}>💻 <b>Относно</b><small>версия, връзка, лицензи</small></button>
            <button onClick={() => openSettings("helpc")}>📘 <b>Помощен център</b><small>ръководство и комбинации</small></button>
            <button onClick={openCrm}>🌐 <b>CRM на сайта</b><small>отваря се в браузъра</small></button>
          </div>
        </div>
      </Modal>
    );
    if (REAL_GPT && modal === "realgpt") return <RealGptConnect close={close} rg={rg} onStatus={applyRg} onSignOut={rgSignOut} onManage={manageUsage} onPanel={ted.web ? null : () => { close(); openPanel({ bare: true }); }} />;
    // „Свържи“ в менюто с модели: същите частни форми като в Плъгини → Конектори (ключът отива само към сървъра).
    if (modal === "oaikey" || modal === "oaikey-change" || modal === "antkey" || modal === "antkey-change") {
      const KeyModal = modal.startsWith("ant") ? AntModal : OaiModal;
      return <KeyModal change={modal.endsWith("-change")} onClose={close} onDone={(text, pre, ok) => { close(); refreshModels(true); toast((ok ? "✅ " : "⚠️ ") + text); }} />;
    }
    if (typeof modal === "string" && modal.startsWith("skill-")) return <SkillPanel id={modal.slice(6)} close={close} rgOn={rgOn} onStart={(sid) => (sid === "upload" ? startPropertyUpload() : sid === "video" ? openVideo() : collectHere())} />;
    return null;
  }

  async function consentDecide(choice) {
    const ask = consentAsk;
    setConsentAsk(null);
    if (choice !== "all" && choice !== "text") return; // closed without a choice: nothing is sent
    if (!(await setConsent(choice))) return;
    if (ask) live.current.send(ask.textArg, ask.opts);
  }

  if (!loaded) return <Shell phone={phone} conn="wait"><div className="login"><span className="wait boot"><i className="spin" /> Зареждане…</span></div></Shell>;

  const bodyMain = view === "agents" ? <AgentsPage S={S} setRole={(r) => { set("role", r.id); toast("Роля: " + r.name); }} openSkill={(sid) => setModal("skill-" + sid)} />
    : view === "projects" ? <ProjectsPage cases={cases} chats={chats} openCase={openCase} newCase={() => setModal("newCase")} newChatIn={(id) => newChat(id)} refreshCases={refreshCases} />
      : view === "scheduled" ? <ScheduledPage read={read} toast={toast} missed={missed} onRunNow={(t) => { setMissed((x) => x.filter((y) => y.id !== t.id)); runTask(t); }} onDismissMissed={(tid) => setMissed((x) => x.filter((y) => y.id !== tid))} rgReady={rg.connected && rg.planEnabled !== false} />
        : view === "library" || view === "images" ? <LibraryPage key={view} initial={view === "images" ? "image" : "all"} chats={chats} openChat={openChat} toast={toast} cases={cases} />
          : view === "plugins" ? <PluginsPage pl={pl} />
            : view === "case" ? CasePage
              : view === "dotsetup" ? <DotSetup owner={firstName(user.name) || ""} onDone={createDot} onPlugins={() => openView("plugins")} />
                : view === "dot" && dotS ? <DotPage dot={dotS} chats={chats} busy={busy} onUpdate={updateDot} onMessage={goDot} onComputer={() => setPc({ control: false })}
                    openChat={(id) => openChat(id)} openView={openView} onPersonal={sideProps.onPersonal} onDelete={deleteDot} toast={toast} onAssign={assignDot} />
                  : (chat ? (inDot ? <>{DotBar}{Thread}</> : Thread) : HomeView);
  const notify = { ...NOTIFY_DEF, ...(S.notify && typeof S.notify === "object" ? S.notify : {}) };
  // The ChatGPT panel: never in the bubble or the mini chat (§22) – it comes back with the normal window.
  const cgpShown = cgp && winMode === "normal";
  const socShown = soc && winMode === "normal" && !cgpShown;
  // A toast is centred in the chat column while the panel's native view takes the right side (it would cover it).
  const cr = cgpShown && !cgpNarrow ? cgpRect.current : null;
  const toastAt = cr && cr.visible && cr.x > 200 ? { left: Math.round(cr.x / 2) + "px", maxWidth: Math.max(160, cr.x - 32) + "px" } : undefined;
  return (
    <Shell phone={phone} conn={conn} onQuick={() => setQuick(true)} onBubble={ted.web ? undefined : toBubble}>
      <div className={"app cg-app" + (S.big ? " big" : "")}>
        {phone ? <PhoneDrawer {...sideProps} /> : <Sidebar {...sideProps} />}
        {drawer ? <div className="scrim" onClick={() => setDrawer(false)} /> : null}
        <main className="main" id="main-area">
          {Top}
          {notify.updates && !updHidden ? <UpdateBanner upd={upd} onOpen={updAct.open} onHide={() => setUpdHidden(true)} /> : null}
          {updPanel ? <UpdatePanel upd={upd} busy={updBusy} onDownload={updAct.download} onInstall={updAct.install} onRetry={updAct.open} onClose={() => setUpdPanel(false)} /> : null}
          <div className="body">
            <div className="center">
              {bodyMain}
              {view === "chat" ? ToBottom : null}
              {view === "chat" && (chat || phone) ? composerEl(false) : null}
            </div>
            {/* While the ChatGPT panel is on screen the Canvas stays mounted but hidden (its unsaved typing is kept). */}
            {canvas ? <div className="cv-slot" style={{ display: cgpShown || socShown ? "none" : "contents" }}>{canvas.kind === "live" ? <CanvasView key={canvas.uid || "cv"} canvas={canvas.live || canvas} slots={canvas.data_slots} title={canvas.title} /> : canvas.kind === "page" || canvas.collab ? <PageEditor key={canvas.uid || "cv"} draft={canvasDraft} cv={canvas} setCv={setCanvas} toast={toast} copy={copy} onExport={exportCanvas} comments={canvas.comments} shares={canvas.shares} versions={canvas.versions} /> : <Canvas key={canvas.uid || "cv"} draft={canvasDraft} cv={canvas} setCv={setCanvas} toast={toast} copy={copy} onExport={exportCanvas} />}</div> : null}
            {socShown ? <SocialPanel phone={cgpNarrow} st={socSt} onSite={openSocial} onClose={closeSocial} toast={toast} /> : null}
            {cgpShown ? <ChatGptPanel phone={cgpNarrow} st={cgpSt} onClose={closePanel} onAddImage={addPanelImage} adding={cgpAdding} onRect={(b) => { cgpRect.current = b; }} toast={toast} notice={cgpNarrow ? toastMsg : null} onConnect={REAL_GPT ? () => { closePanel(); setModal("realgpt"); } : null} /> : null}
          </div>
          {phone ? <TabBar tab={tabNow} mode={S.mode} pins={pins} dotNew={dotNew} onHome={() => { setMoreOpen(false); if (S.mode === "work") set("mode", "chat"); newChat(); }}
            onWork={() => { setMoreOpen(false); if (S.mode !== "work") set("mode", "work"); newChat(); }}
            onTool={(v) => { setMoreOpen(false); openView(v); }} onMore={() => setMoreOpen((o) => !o)} moreOpen={moreOpen} /> : null}
        </main>
        {moreOpen ? <MoreSheet pins={pins} onOpen={(v) => { setMoreOpen(false); openView(v); }} onPin={pinTool} onSettings={() => { setMoreOpen(false); openSettings("general"); }}
          onPersonal={() => { setMoreOpen(false); openSettings("personal"); }} onImages={() => { setMoreOpen(false); openView("images"); }}
          onResearch={() => { setMoreOpen(false); newChat(); setTimeout(() => toggleHint("research"), 0); }} onVoice={() => { setMoreOpen(false); voiceGate(() => setVoice(true)); }} onClose={() => setMoreOpen(false)}
          mode={S.mode} onMode={() => { setMoreOpen(false); set("mode", S.mode === "work" ? "chat" : "work"); newChat(); }}
          modelLabel={modelLabel} onModel={(e) => { setMoreOpen(false); setSub(null); openPop("model", e); }}
          temp={temp} onTemp={() => { setMoreOpen(false); if (view !== "chat" || chat) newChat(); setTemp(!temp); }} social={socDots}
          dot={dotS} dotBusy={dotBusy} dotNew={dotNew} onDot={() => { setMoreOpen(false); goDot(); }} /> : null}
        {pc ? <CloudComputer name={dotS ? dotS.name : "Дот"} device={dotS ? dotS.device : "phone"} controlling={!!pc.control} live={pcLive} toast={toast}
          onTakeover={() => { if (pc.mid) { const mm = pcMsg; if (mm) cloudAct("takeover", mm); else setPc({ ...pc, control: true }); } else setPc({ ...pc, control: true }); }}
          onReturn={() => { if (pc.mid && pcMsg && pcMsg.cloud && pcMsg.cloud.status === "user") cloudAct("return", pcMsg); else setPc({ ...pc, control: false }); }}
          onClose={() => setPc(null)} /> : null}
        <input ref={filesInRef} className="file-in" data-testid="files-in" type="file" multiple onChange={(e) => { attach(Array.from(e.target.files)); e.target.value = ""; }} />
        {popContent()}
        {modalContent()}
        {consentAsk ? <ConsentModal account={rg.email || ""} onDecide={consentDecide} /> : null}
        {crmSave ? <SaveToCrmModal kase={crmSave.kase} files={crmSave.files} onClose={() => setCrmSave(null)} toast={toast} /> : null}
        {confirm ? (
          <Modal title={confirm.title} onClose={() => setConfirm(null)} size="sm" foot={<><button className="b" onClick={() => setConfirm(null)}>Отказ</button><button className="b wine" data-testid="confirm-ok" onClick={() => { const ok = confirm.ok; setConfirm(null); ok(); }}>{confirm.okLabel || "Потвърди"}</button></>}>
            <div className="mb"><p className="p0">{confirm.text}</p></div>
          </Modal>
        ) : null}
        {voice ? <VoiceMode close={() => setVoice(false)} toast={toast} speak={(t) => speak(t, "voice")} stopSpeak={stopSpeak} ask={(q, done) => send(q, { onDone: done, voice: true })} /> : null}
        {quick ? (
          <div className="quick-back" onMouseDown={(e) => { if (e.target === e.currentTarget) setQuick(false); }}>
            <div className="quick" role="dialog" aria-label="Бърз прозорец"><img src={avatar} alt="" />
              <input id="quick-in" autoFocus placeholder="Попитай Тед…  Enter изпраща · Esc затваря" maxLength={8000} onKeyDown={(e) => { if (e.key === "Escape") setQuick(false); if (e.key === "Enter" && e.target.value.trim()) { if (busyRef.current) { toast("Тед още отговаря – изчакайте или натиснете „Спри“."); return; } const v = e.target.value; setQuick(false); send(v, { fresh: true }); } }} />
              <kbd>{kb("Ctrl + Shift + Space")}</kbd></div>
          </div>
        ) : null}
        {lb ? (
          <div className="lb" onClick={() => setLb(null)} role="dialog" aria-label="Преглед">
            <img src={lb.src} alt={lb.cap} onClick={(e) => e.stopPropagation()} />
            <div className="r"><span>{lb.cap}</span><button className="b" onClick={() => setLb(null)}><Icon n="x" />Затвори</button></div>
          </div>
        ) : null}
        {toastMsg && !(cgpShown && cgpNarrow) ? <div className="toast" role="status" style={toastAt}>{toastMsg}</div> : null}
      </div>
    </Shell>
  );
}
