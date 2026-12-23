import { FormEvent, MouseEvent, useCallback, useEffect, useRef, useState } from "react";
import { Agent, api, apiBlob, ApiError, bulgarian, errorText, forAgent, send } from "./api";
import { domainOf, formatDateTime, formatTime, safeUrl, Tone } from "./format";
import { Icon } from "./icons";
import { dismissPage, Learned, rememberPage, useLearning } from "./learning";
import { ErrorNote, Loading, Modal, PanelHead, Spinner, Tag } from "./ui";
import VisionCard from "./VisionCard";
import { VisionRecord } from "./chatState";

type Blocked = { kind?: string; message?: string };
type Status = {
  active?: boolean;
  busy?: boolean;
  url?: string | null;
  title?: string | null;
  updated_at?: string | number | null;
  last_error?: string | null;
  blocked?: Blocked | null;
  latest_screenshot?: string | null;
  action_count?: number;
};
type Step = { action: string; ts?: number | string; payload?: Record<string, unknown> };
type Result = { ok?: boolean; blocked?: boolean; block_kind?: string; message?: string };

const FAST_MS = 2_000;
const IDLE_MS = 12_000;
/** The name of what was pressed, when the page gave one; places and technical addresses are no name. */
function named(value: string): string {
  const name = value.trim();
  if (!/\p{L}/u.test(name) || /^([#.[:]|body$|xpath=|css=)/i.test(name)) return "";
  return `„${name.length > 60 ? `${name.slice(0, 60)}…` : name}“`;
}

function describe(step: Step): string {
  const data = step.payload || {};
  const text = (key: string) => (typeof data[key] === "string" ? (data[key] as string).trim() : "");
  const place = domainOf(data.url) || text("title");
  if (data.blocked) return place ? `${place} не допусна автоматичен достъп` : "Сайтът не допусна автоматичен достъп";
  // A failed step keeps the name of the action; without this it would read as if it had worked.
  if (text("error")) {
    const failed = step.action === "navigate" && place ? `Не отворих ${place}` : "Не се получи";
    const why = bulgarian(text("error"), "");
    return why ? `${failed}: ${why}` : failed;
  }
  switch (step.action) {
    case "navigate":
    case "open_url":
      return place ? `Отворих ${place}` : "Отворих страница";
    case "browse":
    case "browse_platform":
      return place ? `Разгледах ${place}` : "Разгледах сайта";
    case "click":
      return named(text("clicked")) ? `Натиснах ${named(text("clicked"))}` : "Натиснах в страницата";
    case "click_at":
      return "Натиснах върху екрана";
    case "type_text":
      return named(text("selector")) ? `Попълних ${named(text("selector"))}` : "Попълних поле";
    case "press_key":
      return text("key") ? `Натиснах клавиш ${text("key")}` : "Натиснах клавиш";
    case "back":
      return place ? `Върнах се на ${place}` : "Върнах се назад";
    case "scroll":
      return Number(data.scrolled ?? data.dy) < 0 ? "Превъртях нагоре" : "Превъртях надолу";
    case "screenshot":
      return "Направих снимка на екрана";
    case "extract_page":
      return text("title") ? `Прочетох „${text("title")}“` : "Прочетох страницата";
    case "stop":
      return "Спрях браузъра";
    default:
      return step.action.replace(/_/g, " ");
  }
}

function toAddress(value: string): string | null {
  const raw = value.trim();
  if (!raw) return null;
  return safeUrl(/^[a-z][a-z\d+.-]*:/i.test(raw) && !/^[^/]+:\d+(\/|$)/.test(raw) ? raw : `https://${raw}`);
}

/** Polls status, and the picture only when the server says there is a new one. */
function useComputer(agentId: string) {
  const [status, setStatus] = useState<Status | null>(null);
  const [steps, setSteps] = useState<Step[]>([]);
  const [shot, setShot] = useState("");
  const [error, setError] = useState("");
  const shotUrl = useRef("");
  const shotKey = useRef("");
  const historyKey = useRef("");
  const wake = useRef<() => void>(() => undefined);
  /** Set while a command is on its way: the server may not report "busy" yet. */
  const hurry = useRef(false);

  useEffect(() => {
    let alive = true;
    let running = false;
    let again = false;
    let timer = 0;

    const pull = async () => {
      if (!alive || document.hidden) return;
      if (running) {
        again = true;
        return;
      }
      running = true;
      window.clearTimeout(timer);
      let delay = IDLE_MS;
      try {
        const next = await api<Status>(forAgent("/api/computer/status", agentId));
        if (!alive) return;
        setStatus(next);
        setError("");
        if (next.active || next.busy || hurry.current) delay = FAST_MS;

        const nextHistory = `${next.action_count ?? ""}|${next.updated_at ?? ""}|${next.active}|${next.latest_screenshot ?? ""}`;
        if (nextHistory !== historyKey.current) {
          const data = await api<{ history?: Step[] }>(forAgent("/api/computer/history", agentId));
          if (!alive) return;
          setSteps(data.history || []);
          historyKey.current = nextHistory;
        }

        const name = next.latest_screenshot || "";
        const nextShot = name ? `${name}|${next.updated_at ?? ""}` : "";
        if (nextShot !== shotKey.current) {
          let blob: Blob | null = null;
          try {
            if (name) blob = await apiBlob(forAgent(`/api/computer/screenshot?name=${encodeURIComponent(name)}`, agentId));
          } catch (err) {
            if (!(err instanceof ApiError) || err.status !== 404) throw err;
          }
          if (!alive) return;
          const old = shotUrl.current;
          shotUrl.current = blob ? URL.createObjectURL(blob) : "";
          setShot(shotUrl.current);
          // Kept also for a missing picture, so it is not asked for again until the server has a newer one.
          shotKey.current = nextShot;
          if (old) window.setTimeout(() => URL.revokeObjectURL(old), 1_000);
        }
      } catch (err) {
        if (alive) setError(errorText(err));
      } finally {
        running = false;
        if (alive && !document.hidden) {
          window.clearTimeout(timer);
          timer = window.setTimeout(pull, again ? 0 : delay);
          again = false;
        }
      }
    };

    const onVisibility = () => {
      window.clearTimeout(timer);
      if (!document.hidden) void pull();
    };
    wake.current = () => void pull();
    document.addEventListener("visibilitychange", onVisibility);
    void pull();
    return () => {
      alive = false;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibility);
      wake.current = () => undefined;
      if (shotUrl.current) URL.revokeObjectURL(shotUrl.current);
      shotUrl.current = "";
      shotKey.current = "";
      historyKey.current = "";
    };
  }, [agentId]);

  const refresh = useCallback(() => wake.current(), []);
  return { status, steps, shot, error, refresh, hurry };
}

const LESSON: Record<Tone, { title: string; color: string }> = {
  good: { title: "Научих от", color: "text-emerald-300" },
  warn: { title: "Прочетох", color: "text-amber-200" },
  bad: { title: "Не запомних нищо от", color: "text-rose-300" },
  calm: { title: "Чета", color: "text-slate-300" },
};

/** A short summary often repeats the only fact word for word. */
const newFacts = (row: Learned) => (row.facts || []).filter((fact) => !row.summary.includes(fact.text.replace(/\.$/, ""))).slice(0, 6);

function PageLesson({ agent, onOpenLearned }: { agent: Agent; onOpenLearned: () => void }) {
  const { running, place, note, found } = useLearning(agent.id).page;
  const card = useRef<HTMLElement>(null);
  const waited = useRef(false);
  useEffect(() => {
    // On a phone the result stands below the picture, out of sight.
    if (note && waited.current) card.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    waited.current = running;
  }, [running, note]);
  if (running) {
    return (
      <p role="status" className="card prose-text text-sm text-slate-300">
        <Spinner label={`Чета ${place || "страницата"} и записвам важното. Може да отнеме до 2 минути, а ти продължавай спокойно.`} />
      </p>
    );
  }
  if (!note) return null;
  return (
    <section ref={card} role="status" aria-label="Запомнено от страницата" className="card scroll-my-4 text-sm">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <h3 className="prose-text font-medium">
            {LESSON[note.tone].title} {place || "страницата"}
          </h3>
          <p className={`prose-text mt-0.5 ${LESSON[note.tone].color}`}>{note.text}</p>
        </div>
        <button type="button" onClick={() => dismissPage(agent.id)} className="btn-icon -mr-2 -mt-2 text-slate-400" aria-label="Скрий наученото от страницата">
          <Icon name="close" className="h-4 w-4" />
        </button>
      </div>
      {found.map((row) => (
        <div key={row.id} className="mt-3 border-t border-white/10 pt-3">
          <p className="prose-text font-medium">{row.topic}</p>
          <p className="prose-text mt-1 text-slate-300">{row.summary}</p>
          {newFacts(row).length ? (
            <ul className="mt-2 space-y-1 text-slate-300">
              {newFacts(row).map((fact, index) => (
                <li key={index} className="flex gap-2">
                  <span aria-hidden="true" className="text-onyx-accent">
                    •
                  </span>
                  <span className="prose-text min-w-0">{fact.text}</span>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ))}
      {found.length ? (
        <button type="button" onClick={onOpenLearned} className="btn-soft mt-3">
          <Icon name="book" className="h-4 w-4" />
          Виж в „Научено“
        </button>
      ) : null}
    </section>
  );
}

function PressMark({ at }: { at: { x: number; y: number } }) {
  return (
    <span
      aria-hidden="true"
      className="pointer-events-none absolute h-6 w-6 -translate-x-1/2 -translate-y-1/2 animate-pulse rounded-full border-2 border-onyx-accent bg-onyx-accent/30"
      style={{ left: `${at.x * 100}%`, top: `${at.y * 100}%` }}
    />
  );
}

export default function ComputerPanel({ agent, onOpenLearned }: { agent: Agent; onOpenLearned: () => void }) {
  const { status, steps, shot, error: pollError, refresh, hurry } = useComputer(agent.id);
  const [address, setAddress] = useState("");
  const [working, setWorking] = useState("");
  const [error, setError] = useState("");
  const [blockedNow, setBlockedNow] = useState<Blocked | null>(null);
  const [zoomed, setZoomed] = useState(false);
  /** While on, a tap on the picture presses the same place in the browser. */
  const [hands, setHands] = useState(false);
  const [words, setWords] = useState("");
  /** Where the person pressed, in parts of the picture, until the page answers. */
  const [pressed, setPressed] = useState<{ x: number; y: number } | null>(null);
  const [vision, setVision] = useState<VisionRecord | null>(null);
  const remembering = useLearning(agent.id).page.running;
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  async function act(key: string, path: string, body: Record<string, unknown>): Promise<boolean> {
    if (working && key !== "stop") return false;
    setWorking(key);
    setError("");
    setBlockedNow(null);
    hurry.current = true;
    const pending = send<Result>(path, "POST", { ...body, agent_id: agent.id });
    window.setTimeout(refresh, 300);
    try {
      const result = await pending;
      if (!alive.current) return false;
      if (result?.blocked) setBlockedNow({ kind: result.block_kind, message: result.message });
      else if (result?.ok === false && result.message) setError(bulgarian(result.message, "Не се получи. Опитай пак."));
      return result?.ok !== false && !result?.blocked;
    } catch (err) {
      if (alive.current) setError(errorText(err));
      return false;
    } finally {
      if (alive.current) {
        setWorking((current) => (current === key ? "" : current));
        hurry.current = false;
        refresh();
      }
    }
  }

  const control = (key: string, body: Record<string, unknown>) => act(key, "/api/computer/action", { action: key, ...body });

  function press(event: MouseEvent<HTMLElement>) {
    const picture = event.currentTarget.querySelector("img");
    // From the keyboard there is no place on the picture: Enter must not press its corner.
    if (!picture?.naturalWidth || !event.detail) return;
    const box = picture.getBoundingClientRect();
    const scale = picture.naturalWidth / box.width;
    const [x, y] = [(event.clientX - box.left) * scale, (event.clientY - box.top) * scale].map(Math.round);
    setPressed({ x: (event.clientX - box.left) / box.width, y: (event.clientY - box.top) / box.height });
    void act("press", "/api/computer/action", { action: "click_at", x, y }).finally(() => alive.current && setPressed(null));
  }

  async function write(event: FormEvent) {
    event.preventDefault();
    if (!words.trim()) return;
    if (await act("write", "/api/computer/action", { action: "type_text", selector: "", text: words.trim() })) setWords("");
  }

  function open(event: FormEvent) {
    event.preventDefault();
    const url = toAddress(address);
    if (!url) {
      setError("Това не прилича на адрес на сайт. Пример: example.com");
      return;
    }
    setAddress(url);
    void act("open", "/api/computer/navigate", { url });
  }

  async function analyzeScreen() {
    if (working) return;
    setWorking("vision");
    setError("");
    try {
      // The server photographs the open page anew, so the finding is about what is there now.
      const result = await api<VisionRecord>(forAgent("/api/vision/screen", agent.id), {
        method: "POST",
        body: JSON.stringify({ source: "computer", agent_id: agent.id }),
      });
      if (alive.current) setVision(result);
      if (alive.current) refresh();
    } catch (err) {
      if (alive.current) setError(errorText(err, "Екранът не беше разбран."));
    } finally {
      if (alive.current) setWorking((current) => (current === "vision" ? "" : current));
    }
  }

  const active = Boolean(status?.active);
  const busy = Boolean(working || status?.busy);
  const blocked = blockedNow || status?.blocked || null;
  const page = safeUrl(status?.url);
  const state = blocked
    ? { tone: "warn" as const, text: "блокиран от сайта" }
    : pollError
      ? { tone: "bad" as const, text: "няма връзка" }
      : active || busy
        ? { tone: "good" as const, text: "работи" }
        : { tone: "calm" as const, text: "спрян" };
  const updated = formatDateTime(status?.updated_at);

  return (
    <div className="mx-auto w-full max-w-6xl space-y-4">
      <PanelHead title="Компютър" hint={`Собственият браузър на ${agent.name}. Гледаш на живо какво прави.`}>
        {active || busy ? (
          <button type="button" onClick={() => void act("stop", "/api/computer/stop", {})} disabled={working === "stop"} className="btn-soft">
            {working === "stop" ? <Spinner /> : <Icon name="stop" className="h-4 w-4" />}
            Спри браузъра
          </button>
        ) : null}
      </PanelHead>

      <form onSubmit={open} className="flex gap-2">
        <input
          type="text"
          inputMode="url"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          value={address}
          onChange={(event) => setAddress(event.target.value)}
          aria-label="Адрес на сайт"
          placeholder="Адрес, напр. example.com"
          className="field"
        />
        <button disabled={Boolean(working) || !address.trim()} className="btn-primary">
          {working === "open" ? <Spinner /> : null}
          {working === "open" ? "Отварям…" : "Отвори"}
        </button>
      </form>

      <ErrorNote message={error} onClose={() => setError("")} />
      <ErrorNote message={pollError} onRetry={refresh} />
      {!error && !blocked && status?.last_error ? <ErrorNote message={bulgarian(status.last_error, "Последното действие на компютъра не успя.")} /> : null}
      {blocked ? (
        <div role="status" className="rounded-xl border border-amber-300/30 bg-amber-400/10 p-3 text-sm text-amber-100">
          <p className="font-medium">Сайтът не допуска автоматичен достъп</p>
          <p className="prose-text mt-1">
            {blocked.message || "Onyx не заобикаля такава защита. Отвори страницата сам и копирай нужното в чата."}
          </p>
          {page ? (
            <a
              href={page}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-1 inline-flex min-h-11 items-center gap-1 font-medium underline underline-offset-2"
            >
              Отвори {domainOf(page)} при теб
              <Icon name="external" className="h-4 w-4" />
            </a>
          ) : null}
        </div>
      ) : null}

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-4">
          <section aria-label="Екран на браузъра" className="overflow-hidden rounded-2xl border border-white/10 bg-onyx-900">
            <div className="flex min-w-0 items-center gap-2 border-b border-white/10 px-3 py-2 text-sm">
              <span role="status">
                <Tag tone={state.tone}>{state.text}</Tag>
              </span>
              <span className="min-w-0 flex-1 truncate text-slate-300" title={page || undefined}>
                {status?.title || domainOf(page) || (status ? "Няма отворена страница" : "")}
              </span>
              {busy ? <Spinner /> : null}
            </div>
            {shot ? (
              <button
                type="button"
                onClick={(event) => (hands && active ? press(event) : setZoomed(true))}
                className={`relative block w-full ${hands && active ? "cursor-crosshair" : ""}`}
                aria-label={hands && active ? "Натисни място върху екрана" : "Увеличи снимката на екрана"}
              >
                <img src={shot} alt={`Екранът на браузъра${status?.title ? `: ${status.title}` : ""}`} className="block w-full" />
                {pressed && !zoomed ? <PressMark at={pressed} /> : null}
              </button>
            ) : (
              <div className="grid aspect-video place-items-center p-4 text-center text-sm text-slate-400">
                {status ? (
                  <p className="max-w-sm">
                    Напиши адрес по-горе или помоли {agent.name} в чата да отвори сайт. Екранът и всяка стъпка ще се виждат тук.
                  </p>
                ) : pollError ? (
                  "Няма връзка с браузъра."
                ) : (
                  <Loading />
                )}
              </div>
            )}
            <div className="flex flex-wrap items-center gap-x-2 border-t border-white/10 px-3 py-1 text-xs text-slate-400">
              <span className="min-w-0 flex-1 basis-20 py-2">{updated ? `Последна промяна: ${updated}` : "Без промени засега"}</span>
              {active ? (
                <>
                  <button
                    type="button"
                    disabled={Boolean(working)}
                    onClick={() => void act("up", "/api/computer/action", { action: "scroll", dy: -600 })}
                    className="btn-icon text-slate-200 hover:bg-white/5"
                    aria-label="Превърти страницата нагоре"
                  >
                    <Icon name="up" />
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(working)}
                    onClick={() => void act("down", "/api/computer/action", { action: "scroll", dy: 600 })}
                    className="btn-icon text-slate-200 hover:bg-white/5"
                    aria-label="Превърти страницата надолу"
                  >
                    <Icon name="down" />
                  </button>
                </>
              ) : null}
              {shot ? (
                <button type="button" onClick={() => setZoomed(true)} className="btn-icon text-slate-200 hover:bg-white/5" aria-label="Увеличи екрана" title="Увеличи">
                  <Icon name="plus" />
                </button>
              ) : null}
              <button
                type="button"
                disabled={Boolean(working)}
                onClick={() => (active ? void act("shot", "/api/computer/action", { action: "screenshot" }) : refresh())}
                className="btn-icon text-slate-200 hover:bg-white/5"
                aria-label="Обнови снимката"
              >
                {working === "shot" ? <Spinner /> : <Icon name="refresh" />}
              </button>
            </div>
            {active ? (
              <form onSubmit={(event) => void write(event)} className="space-y-2 border-t border-white/10 p-3 text-sm">
                <label className="flex min-h-11 items-center gap-2">
                  <input
                    type="checkbox"
                    checked={hands}
                    onChange={(event) => setHands(event.target.checked)}
                    className="h-5 w-5 accent-onyx-accent"
                  />
                  Управлявам сам: докосни екрана, за да натиснеш там
                </label>
                {hands ? (
                  <>
                    <button type="button" onClick={() => setZoomed(true)} className="btn-soft w-full sm:hidden">
                      <Icon name="eye" className="h-4 w-4" />
                      Голям екран за точно натискане
                    </button>
                    <div className="flex flex-wrap gap-2">
                      <input
                        type="text"
                        value={words}
                        onChange={(event) => setWords(event.target.value)}
                        aria-label="Текст за избраното поле"
                        placeholder="Първо натисни полето, после пиши тук"
                        className="field min-w-0 flex-1 basis-56"
                      />
                      <button disabled={Boolean(working) || !words.trim()} className="btn-soft">
                        {working === "write" ? <Spinner /> : null}
                        Напиши
                      </button>
                      {["Enter", "Tab"].map((key) => (
                        <button
                          key={key}
                          type="button"
                          disabled={Boolean(working)}
                          onClick={() => void control("press_key", { key })}
                          className="btn-soft"
                        >
                          {key}
                        </button>
                      ))}
                      <button type="button" disabled={Boolean(working)} onClick={() => void control("back", {})} className="btn-soft">
                        {working === "back" ? <Spinner /> : null}
                        Назад
                      </button>
                    </div>
                    <p className="hint">
                      Натисни върху картината, за да натиснеш там в страницата: първо полето, после „Напиши“. Управлява се само този браузър, не и други
                      програми. {agent.name} може да прави същото от чата и пита преди изпращане.
                    </p>
                  </>
                ) : null}
              </form>
            ) : null}
            <div className="flex flex-wrap gap-2 border-t border-white/10 p-3">
              <button
                type="button"
                disabled={busy}
                onClick={() => void analyzeScreen()}
                className="btn-primary w-full sm:w-auto"
              >
                {working === "vision" ? <Spinner /> : <Icon name="eye" className="h-4 w-4" />}
                Анализирай екрана
              </button>
              {active && page && !blocked ? (
                <button
                  type="button"
                  disabled={busy || remembering}
                  onClick={() => void rememberPage(agent.id, domainOf(page))}
                  className="btn-soft w-full sm:w-auto"
                >
                  {remembering ? <Spinner /> : <Icon name="book" className="h-5 w-5 text-onyx-accent" />}
                  {remembering ? "Запомням…" : "Запомни от страницата"}
                </button>
              ) : null}
            </div>
          </section>
          {vision ? <VisionCard result={vision} agentId={agent.id} title="Какво има на екрана" /> : null}
          <PageLesson agent={agent} onOpenLearned={onOpenLearned} />
        </div>

        <section aria-label="Какво е направено" className="card">
          <h3 className="font-medium">Какво направих</h3>
          {steps.length ? (
            <ol tabIndex={0} className="mt-2 max-h-[28rem] divide-y divide-white/5 overflow-y-auto text-sm">
              {[...steps].reverse().map((step, index) => (
                <li key={`${step.ts}-${steps.length - index}`} className="flex gap-3 py-2">
                  <time className="w-11 shrink-0 tabular-nums text-slate-400">{formatTime(step.ts)}</time>
                  <span className="prose-text min-w-0">{describe(step)}</span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="hint mt-1">Още няма действия.</p>
          )}
        </section>
      </div>

      {zoomed && shot ? (
        <Modal title="Снимка на екрана" variant="full" onClose={() => setZoomed(false)}>
          <div className="flex h-full flex-col">
            <div className="safe-top flex items-center justify-between gap-2 border-b border-white/10 px-3 py-1">
              <p className="truncate text-sm">{status?.title || domainOf(page) || "Екран"}</p>
              <button type="button" onClick={() => setZoomed(false)} className="btn-quiet">
                <Icon name="close" />
                Затвори снимката
              </button>
            </div>
            <div
              tabIndex={0}
              role="group"
              aria-label="Увеличена снимка"
              onClick={(event) => (hands && active ? press(event) : undefined)}
              className={`relative min-h-0 flex-1 overflow-auto bg-onyx-950 ${hands && active ? "cursor-crosshair" : ""}`}
            >
              <img src={shot} alt="Увеличен екран на браузъра" className="block w-[1280px] max-w-none" />
              {pressed ? <PressMark at={pressed} /> : null}
            </div>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
