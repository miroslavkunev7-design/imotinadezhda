import { MutableRefObject, useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError, forAgent, saveBlob, send } from "./api";
import { formatDateTime } from "./format";
import { Icon } from "./icons";
import { safeName } from "./numbers";
import { RichText } from "./RichText";
import { CopyButton } from "./surface";
import { Confirm, ErrorNote, Loading, Spinner, useAction } from "./ui";

export type CanvasDoc = {
  id: string;
  title: string;
  kind: "markdown" | "text" | "code" | string;
  content: string;
  version: number;
  updated_at?: string;
};
type DraftVersion = { version: number; title: string; created_at?: string; words: number; preview: string };
type Suggestion = { from: number; before: string; after: string };
/** Which draft to show. A higher version of the same draft means that Onyx has just changed it. */
export type DraftFocus = { id: string; version: number };

type Props = {
  agentId: string;
  sessionId: string | null;
  open: boolean;
  onClose: () => void;
  focus: DraftFocus | null;
  /** The draft the next message may speak of: „скъси го“. */
  onActive: (id: string) => void;
  /** Saves what is typed but not saved, before Onyx works on the draft. Null when there is nothing to save. */
  saveRef: MutableRefObject<(() => Promise<boolean>) | null>;
};

const KINDS: Record<string, string> = { markdown: "Текст", text: "Текст", code: "Код" };
const CHANGES = [
  ["shorten", "Скъси"],
  ["fix", "Поправи"],
  ["polite", "По-любезно"],
] as const;
const words = (text: string) => text.split(/\s+/).filter(Boolean).length;

export default function CanvasEditor({ agentId, sessionId, open, onClose, focus, onActive, saveRef }: Props) {
  const [docs, setDocs] = useState<CanvasDoc[]>([]);
  const [active, setActive] = useState<CanvasDoc | null>(null);
  const [versions, setVersions] = useState<DraftVersion[]>([]);
  const [draft, setDraft] = useState("");
  const [title, setTitle] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [preview, setPreview] = useState(false);
  const [saved, setSaved] = useState(false);
  const [removing, setRemoving] = useState(false);
  /** What the person wanted to do while there was unsaved text. */
  const [waiting, setWaiting] = useState<(() => void) | null>(null);
  /** A newer version on the server than the one that is being edited here. */
  const [newer, setNewer] = useState<CanvasDoc | null>(null);
  const [suggestion, setSuggestion] = useState<Suggestion | null>(null);
  const [marked, setMarked] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const { busy, error, setError, run } = useAction();
  const dirty = Boolean(active) && (draft !== active!.content || title !== active!.title);
  const now = useRef({ active, dirty });
  now.current = { active, dirty };

  const show = useCallback((doc: CanvasDoc | null, history: DraftVersion[] = []) => {
    setActive(doc);
    setVersions(history);
    setDraft(doc?.content || "");
    setTitle(doc?.title || "");
    setNewer(null);
    setSuggestion(null);
    setSaved(false);
    setMarked(false);
    setError("");
  }, [setError]);

  const loadList = useCallback(async () => {
    const data = await api<{ documents: CanvasDoc[] }>(forAgent("/api/canvas", agentId));
    setDocs(data.documents || []);
    return data.documents || [];
  }, [agentId]);
  const read = useCallback((id: string) => api<{ document: CanvasDoc; versions: DraftVersion[] }>(forAgent(`/api/canvas/${id}`, agentId)), [agentId]);

  useEffect(() => {
    if (!open) return;
    void run("load", async () => {
      const rows = await loadList().finally(() => setLoaded(true));
      const { active: current, dirty: typed } = now.current;
      const wanted = focus?.id || current?.id || rows[0]?.id;
      if (!wanted) return show(null);
      const data = await read(wanted);
      // Text the person has typed is never replaced behind their back.
      if (typed && current) {
        if (current.id !== wanted) setWaiting(() => () => show(data.document, data.versions));
        else if (data.document.version > current.version) setNewer(data.document);
        return;
      }
      show(data.document, data.versions);
    });
  }, [open, focus, loadList, read, run, show]);

  const activeId = open ? active?.id || "" : "";
  useEffect(() => {
    onActive(activeId);
  }, [activeId, onActive]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  /** `over` is the version to write upon: the one that was read, or the newer one when the person chose their own text. */
  const save = async (over?: number) => {
    let clash = false;
    const good = await run("save", async () => {
      if (!active) return;
      try {
        const data = await send<{ document: CanvasDoc }>(forAgent(`/api/canvas/${active.id}`, agentId), "PUT", {
          title: title.trim() || "Без заглавие",
          content: draft,
          kind: active.kind,
          version: over ?? active.version,
          agent_id: agentId,
        });
        setActive(data.document);
        setTitle(data.document.title);
        setNewer(null);
        setSaved(true);
      } catch (err) {
        if (!(err instanceof ApiError && err.status === 409)) throw err;
        // The note about the newer version says it, with the two ways out.
        clash = true;
        setNewer((await read(active.id)).document);
        return;
      }
      await loadList();
      setVersions((await read(active.id)).versions);
    });
    return good && !clash;
  };
  saveRef.current = open && dirty ? () => save() : null;
  useEffect(
    () => () => {
      saveRef.current = null;
    },
    [saveRef],
  );

  if (!open) return null;

  /** Does it at once, or after the person has said what happens with the unsaved text. */
  const guarded = (work: () => void) => (dirty ? setWaiting(() => work) : work());
  const pick = (id: string) => guarded(() => void run("load", async () => { const data = await read(id); show(data.document, data.versions); }));
  const create = () =>
    guarded(
      () =>
        void run("create", async () => {
          const data = await send<{ document: CanvasDoc }>(forAgent("/api/canvas", agentId), "POST", { title: "Нова чернова", kind: "markdown", content: "", agent_id: agentId, conversation_id: sessionId });
          await loadList();
          show(data.document);
        }),
    );
  const restore = (version: number) =>
    guarded(
      () =>
        void run(`back-${version}`, async () => {
          if (!active) return;
          await send(forAgent(`/api/canvas/${active.id}/restore`, agentId), "POST", { version, agent_id: agentId });
          await loadList();
          const data = await read(active.id);
          show(data.document, data.versions);
        }),
    );
  const suggest = (instruction: string) =>
    run(instruction, async () => {
      if (!active) return;
      const area = field.current;
      const [start, end] = area && area.selectionEnd > area.selectionStart ? [area.selectionStart, area.selectionEnd] : [0, draft.length];
      const before = draft.slice(start, end);
      if (!before.trim()) throw new Error("Няма текст за промяна.");
      const data = await send<{ text: string; same: boolean }>(forAgent(`/api/canvas/${active.id}/suggest`, agentId), "POST", { text: before, instruction, agent_id: agentId });
      if (data.same) throw new Error("Не намерих какво да променя в този текст.");
      setSuggestion({ from: start, before, after: data.text });
    });
  const accept = () => {
    if (!suggestion) return;
    const { from, before, after } = suggestion;
    // The person may have typed while the suggestion was coming.
    const at = draft.slice(from, from + before.length) === before ? from : draft.indexOf(before);
    if (at < 0) {
      setError("Текстът е променен междувременно. Маркирай го и поискай промяната пак.");
      setSuggestion(null);
      return;
    }
    setDraft(draft.slice(0, at) + after + draft.slice(at + before.length));
    setSuggestion(null);
    setSaved(false);
    setMarked(false);
  };
  const download = (extension: "md" | "txt") => saveBlob(new Blob([draft], { type: "text/plain;charset=utf-8" }), `${safeName(title, "Чернова")}.${extension}`);
  const working = Boolean(busy);

  return (
    <aside aria-label="Чернови" className="fixed inset-0 z-30 flex justify-end bg-black/50 xl:static xl:z-0 xl:w-[28rem] xl:shrink-0 xl:bg-transparent">
      <div className="safe-top safe-bottom flex h-full w-full max-w-full flex-col border-l border-white/10 bg-onyx-900 md:max-w-lg xl:max-w-none">
        <header className="flex items-center gap-2 border-b border-white/10 px-3 py-2">
          <h2 className="min-w-0 flex-1 truncate font-semibold">Чернови</h2>
          <button type="button" className="btn-icon" disabled={working} onClick={create} aria-label="Нова чернова" title="Нова чернова">
            {busy === "create" ? <Spinner /> : <Icon name="plus" />}
          </button>
          <button type="button" className="btn-icon" onClick={() => guarded(onClose)} aria-label="Затвори черновите" title="Затвори">
            <Icon name="close" />
          </button>
        </header>
        {docs.length > 1 ? (
          <div className="border-b border-white/10 px-3 py-2">
            <div className="scroll-row">
              {docs.map((doc) => (
                <button key={doc.id} type="button" aria-pressed={active?.id === doc.id} onClick={() => active?.id !== doc.id && pick(doc.id)} className={`chip max-w-[14rem] ${active?.id === doc.id ? "bg-onyx-accent font-medium text-onyx-950" : "bg-onyx-800"}`}>
                  <span className="truncate">{doc.title}</span>
                </button>
              ))}
            </div>
          </div>
        ) : null}
        <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto overflow-x-hidden p-3">
          <ErrorNote message={error} onClose={() => setError("")} />
          {active ? (
            <>
              {newer ? (
                <div role="alert" className="space-y-2 rounded-xl bg-amber-400/15 p-3 text-sm text-amber-100">
                  <p>Черновата вече има по-нова версия, а тук има незаписани твои промени.</p>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className="btn-soft" onClick={() => void run("load", async () => { const data = await read(active.id); show(data.document, data.versions); })}>
                      Покажи новата
                    </button>
                    <button type="button" className="btn-soft" onClick={() => void save(newer.version)}>
                      Запази моята
                    </button>
                  </div>
                </div>
              ) : null}
              <input className="field font-medium" value={title} onChange={(event) => { setTitle(event.target.value); setSaved(false); }} aria-label="Заглавие" maxLength={200} />
              <div className="flex flex-wrap items-center justify-between gap-x-3">
                <p className="hint" role="status">
                  {KINDS[active.kind] || "Текст"} · версия {active.version} · {words(draft)} думи · {dirty ? "не е запазено" : saved ? "запазено" : `от ${formatDateTime(active.updated_at)}`}
                </p>
                {active.kind === "code" ? null : (
                  <button type="button" aria-pressed={preview} onClick={() => setPreview((current) => !current)} className="btn-quiet">
                    <Icon name="eye" className="h-4 w-4" />
                    {preview ? "Пиши" : "Преглед"}
                  </button>
                )}
              </div>
              {preview && active.kind !== "code" ? (
                <div className="min-h-[14rem] flex-1 overflow-y-auto rounded-xl bg-onyx-800 p-3">
                  <RichText text={draft || "Черновата е празна."} />
                </div>
              ) : (
                <textarea
                  ref={field}
                  className={`field min-h-[14rem] flex-1 resize-none ${active.kind === "code" ? "font-mono text-sm" : "leading-relaxed"}`}
                  value={draft}
                  spellCheck={active.kind !== "code"}
                  onChange={(event) => { setDraft(event.target.value); setSaved(false); setMarked(false); }}
                  onSelect={(event) => setMarked(event.currentTarget.selectionEnd > event.currentTarget.selectionStart)}
                  aria-label="Текст на черновата"
                  placeholder="Пиши тук или кажи в разговора какво да напиша."
                />
              )}
              {suggestion ? (
                <div className="space-y-2 rounded-xl border border-onyx-accent/40 bg-onyx-950 p-3 text-sm">
                  <p className="text-xs text-slate-400">Беше</p>
                  <p className="prose-text max-h-32 overflow-y-auto whitespace-pre-wrap text-slate-400">{suggestion.before}</p>
                  <p className="text-xs text-slate-400">Предложение</p>
                  <p className="prose-text max-h-48 overflow-y-auto whitespace-pre-wrap">{suggestion.after}</p>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className="btn-primary" onClick={accept}>
                      Сложи новия
                    </button>
                    <button type="button" className="btn-soft" onClick={() => setSuggestion(null)}>
                      Остави стария
                    </button>
                  </div>
                </div>
              ) : active.kind !== "code" && draft.trim() && !preview ? (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="hint">{marked ? "Маркираното:" : "Целия текст:"}</span>
                  {CHANGES.map(([instruction, label]) => (
                    // The press must not take the selection away from the field.
                    <button key={instruction} type="button" disabled={working} className="btn-soft px-3" onMouseDown={(event) => event.preventDefault()} onClick={() => void suggest(instruction)}>
                      {busy === instruction ? <Spinner /> : null}
                      {label}
                    </button>
                  ))}
                </div>
              ) : null}
              <div className="flex flex-wrap gap-2">
                <button type="button" disabled={working || !dirty} className="btn-primary" onClick={() => void save()}>
                  {busy === "save" ? <Spinner /> : null}
                  Запази
                </button>
                <CopyButton text={draft} />
                <button type="button" className="btn-soft" onClick={() => download("txt")} title="Свали като обикновен текст">
                  <Icon name="download" className="h-4 w-4" />
                  .txt
                </button>
                <button type="button" className="btn-soft" onClick={() => download("md")} title="Свали с форматирането">
                  <Icon name="download" className="h-4 w-4" />
                  .md
                </button>
                <button type="button" className="btn-quiet text-rose-200" onClick={() => setRemoving(true)}>
                  <Icon name="trash" className="h-4 w-4" />
                  Изтрий
                </button>
              </div>
              {versions.length > 1 ? (
                <details className="group shrink-0 rounded-xl bg-onyx-800">
                  <summary className="flex min-h-11 list-none items-center gap-2 px-3 text-sm [&::-webkit-details-marker]:hidden">
                    <span className="flex-1">Предишни версии: {versions.filter((item) => item.version !== active.version).length}</span>
                    <Icon name="down" className="h-4 w-4 transition-transform group-open:rotate-180" />
                  </summary>
                  <ul className="space-y-2 px-3 pb-3 text-sm">
                    {versions
                      .filter((item) => item.version !== active.version)
                      .map((item) => (
                        <li key={item.version} className="flex flex-wrap items-center gap-2 border-t border-white/10 pt-2">
                          <div className="min-w-0 flex-1 basis-44">
                            <p>
                              Версия {item.version}, {item.words} думи
                            </p>
                            <p className="hint prose-text line-clamp-2">{[formatDateTime(item.created_at), item.preview].filter(Boolean).join(" · ")}</p>
                          </div>
                          <button type="button" disabled={working} className="btn-soft" onClick={() => restore(item.version)}>
                            {busy === `back-${item.version}` ? <Spinner /> : null}
                            Върни тази версия
                          </button>
                        </li>
                      ))}
                  </ul>
                </details>
              ) : null}
            </>
          ) : !loaded || busy === "load" ? (
            <Loading label="Отварям черновите…" />
          ) : (
            <div className="space-y-3 py-6 text-center">
              <p className="hint">Още няма чернови. Започни празна или кажи в разговора: „Напиши чернова на имейл до купувач“.</p>
              <button type="button" className="btn-primary" disabled={working} onClick={create}>
                Нова чернова
              </button>
            </div>
          )}
        </div>
      </div>
      {waiting ? (
        <Confirm
          title="Има незапазени промени"
          confirmLabel="Продължи без запис"
          onClose={() => setWaiting(null)}
          onConfirm={() => {
            show(active, versions);
            setWaiting(null);
            waiting();
          }}
          extra={
            <button
              type="button"
              className="btn-primary"
              onClick={async () => {
                const good = await save();
                setWaiting(null);
                if (good) waiting();
              }}
            >
              Запази и продължи
            </button>
          }
        >
          <p>Променил си „{title || active?.title}“, но още не си го запазил.</p>
        </Confirm>
      ) : null}
      {removing && active ? (
        <Confirm
          title={`Да изтрия ли „${active.title}“?`}
          confirmLabel="Изтрий"
          onClose={() => setRemoving(false)}
          onConfirm={async () => {
            await api(forAgent(`/api/canvas/${active.id}`, agentId), { method: "DELETE" });
            setRemoving(false);
            const [next] = await loadList();
            if (next) {
              const data = await read(next.id);
              show(data.document, data.versions);
            } else show(null);
          }}
        >
          <p>Черновата се маха заедно с предишните ѝ версии и не може да се върне.</p>
        </Confirm>
      ) : null}
    </aside>
  );
}
