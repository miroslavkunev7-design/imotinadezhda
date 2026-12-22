import { useCallback, useEffect, useState } from "react";
import { api, errorText, forAgent, saveBlob, send } from "./api";
import { Icon } from "./icons";
import { ErrorNote, Spinner, useAction } from "./ui";

export type CanvasDoc = {
  id: string;
  title: string;
  kind: "markdown" | "text" | "code" | string;
  content: string;
  version: number;
  updated_at?: string;
};

type Props = {
  agentId: string;
  open: boolean;
  onClose: () => void;
  focusId?: string;
};

export default function CanvasEditor({ agentId, open, onClose, focusId }: Props) {
  const [docs, setDocs] = useState<CanvasDoc[]>([]);
  const [active, setActive] = useState<CanvasDoc | null>(null);
  const [draft, setDraft] = useState("");
  const [title, setTitle] = useState("");
  const [error, setError] = useState("");
  const { busy, run } = useAction();

  const load = useCallback(async () => {
    const data = await api<{ documents: CanvasDoc[] }>(forAgent("/api/canvas", agentId));
    setDocs(data.documents || []);
    return data.documents || [];
  }, [agentId]);

  useEffect(() => {
    if (!open) return;
    void load()
      .then((rows) => {
        const chosen = rows.find((row) => row.id === focusId) || rows[0] || null;
        setActive(chosen);
        setDraft(chosen?.content || "");
        setTitle(chosen?.title || "");
      })
      .catch((err) => setError(errorText(err)));
  }, [open, load, focusId]);

  if (!open) return null;

  const pick = (doc: CanvasDoc) => {
    setActive(doc);
    setDraft(doc.content);
    setTitle(doc.title);
  };

  const create = () =>
    run("create", async () => {
      const data = await send<{ document: CanvasDoc }>(forAgent("/api/canvas", agentId), "POST", {
        title: "Нова бележка",
        kind: "markdown",
        content: "",
        agent_id: agentId,
      });
      await load();
      pick(data.document);
    });

  const save = () =>
    run("save", async () => {
      if (!active) return;
      const data = await api<{ document: CanvasDoc }>(forAgent(`/api/canvas/${active.id}`, agentId), {
        method: "PUT",
        body: JSON.stringify({ title, content: draft, kind: active.kind, agent_id: agentId }),
      });
      setActive(data.document);
      await load();
    });

  const remove = () =>
    run("delete", async () => {
      if (!active) return;
      await api(forAgent(`/api/canvas/${active.id}`, agentId), { method: "DELETE" });
      setActive(null);
      setDraft("");
      setTitle("");
      await load();
    });

  const download = (ext: "md" | "txt") => {
    const name = `${(title || "canvas").replace(/\s+/g, "-")}.${ext}`;
    saveBlob(new Blob([draft], { type: "text/plain;charset=utf-8" }), name);
  };

  return (
    <aside
      aria-label="Canvas"
      className="fixed inset-0 z-30 flex justify-end bg-black/50 md:static md:z-0 md:w-[26rem] md:shrink-0 md:bg-transparent"
    >
      <div className="flex h-full w-full max-w-full flex-col border-l border-white/10 bg-onyx-900 md:max-w-none">
        <header className="flex items-center gap-2 border-b border-white/10 px-3 py-2">
          <h2 className="min-w-0 flex-1 truncate font-semibold">Canvas</h2>
          <button type="button" className="btn-icon" onClick={() => void create()} aria-label="Нов документ">
            {busy === "create" ? <Spinner /> : <Icon name="plus" />}
          </button>
          <button type="button" className="btn-icon" onClick={onClose} aria-label="Затвори Canvas">
            <Icon name="close" />
          </button>
        </header>
        <div className="scroll-row border-b border-white/10 px-3 py-2">
          {docs.map((doc) => (
            <button
              key={doc.id}
              type="button"
              onClick={() => pick(doc)}
              className={`chip ${active?.id === doc.id ? "bg-onyx-accent font-medium text-onyx-950" : "bg-onyx-800"}`}
            >
              {doc.title}
            </button>
          ))}
        </div>
        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto overflow-x-hidden p-3">
          <ErrorNote message={error} onClose={() => setError("")} />
          {active ? (
            <>
              <input className="field" value={title} onChange={(event) => setTitle(event.target.value)} aria-label="Заглавие" />
              <p className="hint">
                {active.kind} · версия {active.version}
              </p>
              <textarea
                className="field min-h-[16rem] resize-y"
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                aria-label="Съдържание на Canvas"
              />
              <div className="flex flex-wrap gap-2">
                <button type="button" className="btn-primary min-h-11" onClick={() => void save()}>
                  {busy === "save" ? <Spinner /> : null}
                  Запази
                </button>
                <button type="button" className="btn-soft min-h-11" onClick={() => void navigator.clipboard?.writeText(draft)}>
                  <Icon name="copy" className="h-4 w-4" />
                  Копирай
                </button>
                <button type="button" className="btn-soft min-h-11" onClick={() => download("md")}>
                  .md
                </button>
                <button type="button" className="btn-soft min-h-11" onClick={() => download("txt")}>
                  .txt
                </button>
                <button type="button" className="btn-danger min-h-11" onClick={() => void remove()}>
                  Изтрий
                </button>
              </div>
            </>
          ) : (
            <p className="hint">Няма документ. Създай бележка или поискай Canvas в чата.</p>
          )}
        </div>
      </div>
    </aside>
  );
}
