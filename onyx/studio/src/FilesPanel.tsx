import { useCallback, useEffect, useRef, useState } from "react";
import { Agent, convertFile, uploadFile } from "./api";
import { patchConversation } from "./chatState";
import FileRow from "./FileRow";
import { LibraryFile, isPhoto, listFolder, restoreFile, searchFiles } from "./files";
import { Icon } from "./icons";
import { RunningJobs } from "./language";
import TemplatesPanel from "./TemplatesPanel";
import { Empty, ErrorNote, Loading, Panel, PanelHead, Spinner, useAction, useLoad } from "./ui";

const TEMPLATES = "шаблони";
const PLACES = [
  { path: "uploads", label: "Качени" },
  { path: "outputs", label: "Готови" },
  { path: "inbox", label: "За автоматизации" },
  { path: "", label: "Всички" },
  { path: TEMPLATES, label: "Шаблони" },
];

function placeOf(path: string): string {
  const folder = path.split("/").slice(0, -1).join("/");
  return PLACES.find((place) => place.path === folder && folder)?.label || folder;
}

export default function FilesPanel({ agent, onChat }: { agent: Agent; onChat: () => void }) {
  const [path, setPath] = useState("uploads");
  const [words, setWords] = useState("");
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [deleted, setDeleted] = useState<{ name: string; trash: string } | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const { busy, error, setError, run } = useAction();

  // The search waits until the typing stops.
  useEffect(() => {
    const timer = window.setTimeout(() => setQuery(words.trim()), 350);
    return () => window.clearTimeout(timer);
  }, [words]);

  const templates = path === TEMPLATES && !query;
  const load = useCallback(async (): Promise<LibraryFile[]> => {
    if (query) return searchFiles(query, agent.id);
    return path === TEMPLATES ? [] : listFolder(path, agent.id);
  }, [agent.id, path, query]);
  const list = useLoad(load);
  const entries = list.data || [];
  const inside = !PLACES.some((place) => place.path === path);
  const photos = entries.filter((item) => item.type !== "dir" && isPhoto(item.name));

  function go(next: string) {
    list.setData(null);
    setPicked([]);
    setWords("");
    setQuery("");
    setPath(next);
  }

  async function showReady() {
    if (path === "outputs" && !query) await list.reload();
    else go("outputs");
  }

  return (
    <Panel>
      <PanelHead
        title="Файлове"
        hint={
          agent.memory_scope === "isolated"
            ? `Библиотеката на ${agent.name}. Другите агенти не я виждат.`
            : "Обща библиотека на агентите с обща памет."
        }
      >
        <button type="button" disabled={busy === "upload"} onClick={() => picker.current?.click()} className="btn-primary">
          {busy === "upload" ? <Spinner /> : <Icon name="upload" />}
          Качи файл
        </button>
        <input
          ref={picker}
          type="file"
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (!file) return;
            void run("upload", async () => {
              const folder = path === "inbox" ? "inbox" : "uploads";
              await uploadFile(file, agent.id, folder);
              if (path === folder && !query) await list.reload();
              else go(folder);
            });
          }}
        />
      </PanelHead>
      <input
        type="search"
        value={words}
        onChange={(event) => setWords(event.target.value)}
        className="field"
        placeholder="Търси по име или по думи във файла"
        aria-label="Търси във файловете"
      />
      <div className="scroll-row">
        {PLACES.map((place) => (
          <button
            key={place.path}
            type="button"
            aria-pressed={path === place.path && !query}
            onClick={() => go(place.path)}
            className={`chip ${path === place.path && !query ? "bg-onyx-accent text-onyx-950" : "bg-onyx-800"}`}
          >
            {place.label}
          </button>
        ))}
      </div>
      {path === "inbox" ? (
        <p className="hint">Всеки нов файл тук пуска автоматизациите от вида „когато дойде нов файл“. Качи го с бутона горе.</p>
      ) : null}
      {inside && !query ? (
        <button type="button" onClick={() => go(path.split("/").slice(0, -1).join("/"))} className="btn-quiet -ml-3 max-w-full">
          <Icon name="up" className="h-4 w-4" />
          <span className="truncate">Назад от {path}</span>
        </button>
      ) : null}
      <RunningJobs agentId={agent.id} />
      {deleted ? (
        <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-onyx-900 px-3 py-2 text-sm">
          <span className="prose-text min-w-0 flex-1">„{deleted.name}“ е изтрит.</span>
          <button
            type="button"
            disabled={busy === "restore"}
            onClick={() =>
              run("restore", async () => {
                await restoreFile(deleted.trash, agent.id);
                setDeleted(null);
                await list.reload();
              })
            }
            className="btn-soft"
          >
            Върни го
          </button>
        </div>
      ) : null}
      {photos.length > 1 && !templates ? (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={picked.length < 2 || Boolean(busy)}
            onClick={() =>
              run("album", async () => {
                await convertFile(picked, "pdf", agent.id);
                setPicked([]);
                await showReady();
              })
            }
            className="btn-soft"
          >
            {busy === "album" ? <Spinner /> : null}
            Избраните снимки в един PDF
          </button>
          <span className="hint">{picked.length ? `Избрани: ${picked.length}` : "Отметни поне две снимки."}</span>
        </div>
      ) : null}
      <ErrorNote message={error} onClose={() => setError("")} />
      {templates ? (
        <TemplatesPanel agentId={agent.id} />
      ) : (
        <>
          <ErrorNote message={list.error} onRetry={() => void list.reload()} />
          {!list.data && list.loading ? <Loading label={query ? "Търся…" : undefined} /> : null}
          {list.data && !entries.length ? <Empty title={query ? `Няма файл за „${query}“` : "Тук няма файлове"} /> : null}
          {query && entries.length > 0 && entries.every((item) => item.near) ? (
            <p className="hint">Няма файл с „{query}“. Тези само приличат по смисъл.</p>
          ) : null}
          <ul className="space-y-2">
            {entries.map((item) =>
              item.type === "dir" ? (
                <li key={item.path} className="rounded-xl border border-white/10 bg-onyx-800 px-3">
                  <button type="button" onClick={() => go(item.path)} className="flex min-h-12 w-full min-w-0 items-center gap-2 text-left text-sm">
                    <Icon name="folder" className="h-5 w-5 shrink-0 text-slate-400" />
                    <span className="truncate">{item.name}</span>
                  </button>
                </li>
              ) : (
                <FileRow
                  key={item.path}
                  file={item}
                  agentId={agent.id}
                  place={query ? placeOf(item.path) : undefined}
                  picked={picked.includes(item.path)}
                  onPick={photos.length > 1 ? () => setPicked((now) => (now.includes(item.path) ? now.filter((one) => one !== item.path) : [...now, item.path])) : undefined}
                  onChat={() => {
                    patchConversation(agent.id, { attachment: item.path });
                    onChat();
                  }}
                  onConverted={() => void showReady()}
                  onChanged={() => void list.reload()}
                  onDeleted={(name, trash) => {
                    setDeleted({ name, trash });
                    setPicked((now) => now.filter((one) => one !== item.path));
                    void list.reload();
                  }}
                />
              ),
            )}
          </ul>
        </>
      )}
    </Panel>
  );
}
