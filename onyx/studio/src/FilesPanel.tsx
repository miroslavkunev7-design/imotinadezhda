import { useCallback, useRef, useState } from "react";
import { Agent, api, downloadFile, forAgent, uploadFile } from "./api";
import { Icon } from "./icons";
import { Empty, ErrorNote, Loading, Panel, PanelHead, Spinner, useAction, useLoad } from "./ui";

type Entry = { name: string; type: "dir" | "file" };

const PLACES = [
  { path: "uploads", label: "Качени" },
  { path: "outputs", label: "Готови" },
  { path: "", label: "Всички" },
];

export default function FilesPanel({ agent }: { agent: Agent }) {
  const [path, setPath] = useState("uploads");
  const picker = useRef<HTMLInputElement>(null);
  const { busy, error, setError, run } = useAction();
  const load = useCallback(
    async () =>
      (await api<{ entries?: Entry[] }>(forAgent(`/api/files/list?path=${encodeURIComponent(path)}`, agent.id))).entries || [],
    [agent.id, path],
  );
  const list = useLoad(load);
  const entries = (list.data || []).filter((item) => !item.name.startsWith("."));
  const join = (name: string) => (path ? `${path}/${name}` : name);
  const inside = !PLACES.some((place) => place.path === path);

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
              await uploadFile(file, agent.id);
              if (path === "uploads") await list.reload();
              else {
                list.setData(null);
                setPath("uploads");
              }
            });
          }}
        />
      </PanelHead>
      <div className="scroll-row">
        {PLACES.map((place) => (
          <button
            key={place.path}
            type="button"
            aria-pressed={path === place.path}
            onClick={() => {
              list.setData(null);
              setPath(place.path);
            }}
            className={`chip ${path === place.path ? "bg-onyx-accent text-onyx-950" : "bg-onyx-800"}`}
          >
            {place.label}
          </button>
        ))}
      </div>
      {inside ? (
        <button
          type="button"
          onClick={() => {
            list.setData(null);
            setPath(path.split("/").slice(0, -1).join("/"));
          }}
          className="btn-quiet -ml-3 max-w-full"
        >
          <Icon name="up" className="h-4 w-4" />
          <span className="truncate">Назад от {path}</span>
        </button>
      ) : null}
      <ErrorNote message={error} onClose={() => setError("")} />
      <ErrorNote message={list.error} onRetry={() => void list.reload()} />
      {!list.data && list.loading ? <Loading /> : null}
      {list.data && !entries.length ? <Empty title="Тук няма файлове" /> : null}
      <ul className="space-y-2">
        {entries.map((item) => (
          <li key={item.name} className="flex items-center gap-2 rounded-xl bg-onyx-800 pl-3">
            <Icon name={item.type === "dir" ? "folder" : "file"} className="h-5 w-5 text-slate-400" />
            {item.type === "dir" ? (
              <button
                type="button"
                onClick={() => {
                  list.setData(null);
                  setPath(join(item.name));
                }}
                className="flex min-h-11 min-w-0 flex-1 items-center text-left text-sm"
              >
                <span className="truncate">{item.name}</span>
              </button>
            ) : (
              <>
                <span className="prose-text min-w-0 flex-1 py-2 text-sm">{item.name}</span>
                <button
                  type="button"
                  disabled={Boolean(busy)}
                  onClick={() => run(item.name, () => downloadFile(join(item.name), agent.id))}
                  className="btn-quiet text-[#b4c4ff]"
                  aria-label={`Свали ${item.name}`}
                >
                  {busy === item.name ? <Spinner /> : <Icon name="download" className="h-4 w-4" />}
                  Свали
                </button>
              </>
            )}
          </li>
        ))}
      </ul>
    </Panel>
  );
}
