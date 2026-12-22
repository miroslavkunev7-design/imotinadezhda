import { useCallback, useEffect, useState } from "react";
import { Agent, api, forAgent, send } from "./api";
import { Entry, Match, readFile, useProjectActions } from "./codex";
import { DiffView } from "./DiffView";
import { Icon } from "./icons";
import { Confirm, ErrorNote, Labeled, Loading, Spinner, useAction, useLoad } from "./ui";

type Act = ReturnType<typeof useProjectActions>["act"];
type Props = { agent: Agent; repo: string; version: number; act: Act; onChanged: () => Promise<void> };

/** The files of the project: look, search, change with a preview, add, rename, delete. */
export function CodexFiles({ agent, repo, version, act, onChanged }: Props) {
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<Match[] | null>(null);
  const [open, setOpen] = useState("");
  const [adding, setAdding] = useState(false);
  const { busy, error, setError, run } = useAction();
  const load = useCallback(
    () => api<{ entries: Entry[]; truncated?: boolean }>(forAgent(`/api/codex/tree?repo=${encodeURIComponent(repo)}`, agent.id)),
    // The list is read again after every change of the project.
    [agent.id, repo, version],
  );
  const { data, error: loadError, loading, reload } = useLoad(load);
  const entries = data?.entries || [];

  const search = () =>
    run("search", async () => {
      if (!query.trim()) return setHits(null);
      const found = await send<{ matches?: Match[] }>(forAgent("/api/codex/search", agent.id), "POST", { query: query.trim(), repo, agent_id: agent.id });
      setHits(found.matches || []);
    });

  return (
    <section className="card space-y-3" aria-labelledby="codex-files">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id="codex-files" className="font-medium">
          Файлове
        </h3>
        <button type="button" className="btn-quiet" onClick={() => setAdding(!adding)} aria-expanded={adding}>
          <Icon name="plus" className="h-4 w-4" />
          Нов файл
        </button>
      </div>
      {adding ? (
        <NewFile
          onSave={(path, content) =>
            act("file", { action: "create", path, content, repo }, `Нов файл ${path}`, async () => {
              setAdding(false);
              await onChanged();
              setOpen(path);
            })
          }
        />
      ) : null}
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void search();
        }}
      >
        <input className="field" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Търси в кода" aria-label="Търси в кода" />
        <button type="submit" className="btn-soft" disabled={Boolean(busy)}>
          {busy === "search" ? <Spinner /> : null}
          Търси
        </button>
      </form>
      <ErrorNote message={error} onClose={() => setError("")} />
      <ErrorNote message={loadError} onRetry={() => void reload()} />
      {hits ? (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <p className="hint">{hits.length ? `Намерено на ${hits.length} места` : "Няма такъв текст в проекта."}</p>
            <button type="button" className="btn-quiet" onClick={() => setHits(null)}>
              Всички файлове
            </button>
          </div>
          <ul className="max-h-72 space-y-1 overflow-y-auto">
            {hits.map((hit) => (
              <li key={`${hit.path}:${hit.line}`}>
                <button type="button" onClick={() => setOpen(hit.path)} className="row block min-h-11 w-full min-w-0 text-left hover:bg-onyx-700">
                  <span className="block break-all text-sm text-slate-200">
                    {hit.path}, ред {hit.line}
                  </span>
                  <code className="block truncate text-xs text-slate-400">{hit.text.trim()}</code>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : loading && !data ? (
        <Loading />
      ) : entries.length ? (
        <ul className="max-h-72 overflow-y-auto rounded-xl bg-onyx-950 p-1">
          {entries.map((entry) => {
            const depth = entry.path.split("/").length - 1;
            const name = entry.path.split("/").pop();
            return (
              <li key={entry.path} style={{ paddingLeft: `${Math.min(depth, 6) * 14}px` }}>
                {entry.kind === "dir" ? (
                  <p className="flex min-h-9 items-center gap-2 px-2 text-sm text-slate-400">
                    <Icon name="folder" className="h-4 w-4 shrink-0" />
                    <span className="truncate">{name}</span>
                  </p>
                ) : (
                  <button
                    type="button"
                    onClick={() => setOpen(entry.path)}
                    aria-current={open === entry.path}
                    className={`flex min-h-11 w-full min-w-0 items-center gap-2 rounded-lg px-2 text-left text-sm hover:bg-white/5 ${open === entry.path ? "bg-onyx-accent/15" : ""}`}
                  >
                    <Icon name="file" className="h-4 w-4 shrink-0 text-slate-400" />
                    <span className="truncate">{name}</span>
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="hint">Проектът още няма файлове.</p>
      )}
      {data?.truncated ? <p className="hint">Показани са само първите файлове. Останалите се намират с търсене.</p> : null}
      {open ? <FileView key={open} agent={agent} repo={repo} path={open} version={version} act={act} onChanged={onChanged} onOpen={setOpen} /> : null}
    </section>
  );
}

function NewFile({ onSave }: { onSave: (path: string, content: string) => Promise<unknown> }) {
  const [path, setPath] = useState("");
  const [content, setContent] = useState("");
  const { busy, error, setError, run } = useAction();
  return (
    <form
      className="space-y-3 rounded-xl bg-onyx-950 p-3"
      onSubmit={(event) => {
        event.preventDefault();
        void run("save", () => onSave(path.trim(), content));
      }}
    >
      <Labeled label="Име на файла" hint="Може и с папка, например src/calc.py">
        {(id) => <input id={id} className="field" value={path} onChange={(event) => setPath(event.target.value)} required autoCapitalize="none" autoCorrect="off" />}
      </Labeled>
      <Labeled label="Съдържание">
        {(id) => <CodeField id={id} value={content} onChange={setContent} rows={6} />}
      </Labeled>
      <ErrorNote message={error} onClose={() => setError("")} />
      <button type="submit" className="btn-primary" disabled={Boolean(busy) || !path.trim()}>
        {busy ? <Spinner /> : null}
        Създай файла
      </button>
    </form>
  );
}

function CodeField({ id, value, onChange, rows }: { id: string; value: string; onChange: (next: string) => void; rows: number }) {
  return (
    <textarea
      id={id}
      className="field whitespace-pre font-mono"
      rows={rows}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      spellCheck={false}
      autoCapitalize="none"
      autoCorrect="off"
      wrap="off"
    />
  );
}

type FileProps = Omit<Props, "onChanged"> & { path: string; onChanged: () => Promise<void>; onOpen: (path: string) => void };

function FileView({ agent, repo, path, version, act, onChanged, onOpen }: FileProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [name, setName] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const { busy, error, setError, run } = useAction();
  const load = useCallback(() => readFile(agent.id, repo, path), [agent.id, repo, path, version]);
  const { data: saved, error: loadError, loading, reload } = useLoad(load);
  useEffect(() => setPreview(null), [draft]);

  const changed = draft !== null && draft !== saved;
  const body = () => ({ path, old: saved || "", new: draft || "", repo });
  const look = () =>
    run("preview", async () => {
      const found = await send<{ diff: string }>(forAgent("/api/codex/patch", agent.id), "POST", { ...body(), preview: true, agent_id: agent.id });
      setPreview(found.diff);
    });
  const save = () =>
    run("save", () =>
      act("patch", { ...body(), preview: false }, `Промяна в ${path}`, async () => {
        setDraft(null);
        await onChanged();
      }),
    );

  return (
    <div className="space-y-3 rounded-xl border border-white/10 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="min-w-0 break-all text-sm font-medium">{path}</h4>
        <button type="button" className="btn-icon text-slate-300 hover:bg-white/5" onClick={() => onOpen("")} aria-label="Затвори файла">
          <Icon name="close" className="h-4 w-4" />
        </button>
      </div>
      <ErrorNote message={loadError} onRetry={() => void reload()} />
      <ErrorNote message={error} onClose={() => setError("")} />
      {saved === null ? (
        loading ? (
          <Loading />
        ) : null
      ) : draft === null ? (
        <pre tabIndex={0} aria-label={`Съдържание на ${path}`} className="max-h-96 overflow-auto rounded-xl bg-onyx-950 p-3 text-xs leading-5">
          {saved || "Файлът е празен."}
        </pre>
      ) : (
        <Labeled label="Промени текста">{(id) => <CodeField id={id} value={draft} onChange={setDraft} rows={14} />}</Labeled>
      )}
      {preview !== null ? <DiffView diff={preview} /> : null}
      {name !== null ? (
        <form
          className="flex flex-col gap-2 sm:flex-row"
          onSubmit={(event) => {
            event.preventDefault();
            void run("rename", () =>
              act("file", { action: "rename", path, to: name.trim(), repo }, `${path} става ${name.trim()}`, async () => {
                onOpen("");
                await onChanged();
              }),
            );
          }}
        >
          <input className="field" value={name} onChange={(event) => setName(event.target.value)} aria-label="Ново име на файла" autoCapitalize="none" autoCorrect="off" />
          <button type="submit" className="btn-soft" disabled={Boolean(busy) || !name.trim() || name.trim() === path}>
            {busy === "rename" ? <Spinner /> : null}
            Преименувай
          </button>
          <button type="button" className="btn-quiet" onClick={() => setName(null)}>
            Откажи
          </button>
        </form>
      ) : null}
      {saved !== null ? (
        <div className="flex flex-wrap gap-2">
          {draft === null ? (
            <>
              <button type="button" className="btn-soft" onClick={() => setDraft(saved)}>
                Промени
              </button>
              <button type="button" className="btn-quiet" onClick={() => setName(path)}>
                Друго име
              </button>
              <button type="button" className="btn-quiet text-rose-200" onClick={() => setDeleting(true)}>
                Изтрий
              </button>
            </>
          ) : (
            <>
              <button type="button" className="btn-primary" disabled={Boolean(busy) || !changed} onClick={() => void save()}>
                {busy === "save" ? <Spinner /> : null}
                Запази
              </button>
              <button type="button" className="btn-soft" disabled={Boolean(busy) || !changed} onClick={() => void look()}>
                {busy === "preview" ? <Spinner /> : null}
                Виж разликата
              </button>
              <button type="button" className="btn-quiet" onClick={() => setDraft(null)}>
                Откажи
              </button>
            </>
          )}
        </div>
      ) : null}
      {deleting ? (
        <Confirm
          title="Да изтрия ли файла?"
          confirmLabel="Изтрий"
          onClose={() => setDeleting(false)}
          onConfirm={() =>
            act("file", { action: "delete", path, repo }, `Изтриване на ${path}`, async () => {
              onOpen("");
              await onChanged();
            }).then(() => setDeleting(false))
          }
        >
          <p className="prose-text">{path}</p>
        </Confirm>
      ) : null}
    </div>
  );
}
