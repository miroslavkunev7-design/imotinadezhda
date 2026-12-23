import { useState } from "react";
import { convertFile, downloadFile } from "./api";
import { LibraryFile, deleteFile, extOf, hasPreview, isPhoto, kindName, renameFile, targetsOf } from "./files";
import { formatBytes, formatDate } from "./format";
import { Icon } from "./icons";
import { LanguageActions } from "./language";
import PagePreview from "./PagePreview";
import { ErrorNote, Spinner, Tag, useAction } from "./ui";

export default function FileRow({
  file,
  agentId,
  place,
  picked,
  onPick,
  onChat,
  onConverted,
  onChanged,
  onDeleted,
}: {
  file: LibraryFile;
  agentId: string;
  /** Where the file is, shown when the row came from a search. */
  place?: string;
  picked?: boolean;
  onPick?: () => void;
  onChat: () => void;
  onConverted: () => void;
  onChanged: () => void;
  onDeleted: (name: string, trash: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState<string | null>(null);
  const { busy, error, setError, run } = useAction();
  const ext = extOf(file.name);
  const details = [file.bytes === undefined ? "" : formatBytes(file.bytes), file.modified ? formatDate(file.modified) : "", place || ""].filter(Boolean).join(" · ");

  return (
    <li className="rounded-xl border border-white/10 bg-onyx-800 p-3">
      <div className="flex min-w-0 items-start gap-2">
        {onPick && isPhoto(file.name) ? (
          <label className="-m-1 flex h-11 w-11 shrink-0 items-center justify-center">
            <input type="checkbox" checked={Boolean(picked)} onChange={onPick} className="h-5 w-5 accent-[#7c9cff]" aria-label={`Избери ${file.name}`} />
          </label>
        ) : (
          <Icon name="file" className="mt-1 h-5 w-5 shrink-0 text-slate-400" />
        )}
        <div className="min-w-0 flex-1">
          <p className="prose-text break-words text-sm font-medium">{file.name}</p>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <Tag>{kindName(ext)}</Tag>
            {details ? <span className="hint">{details}</span> : null}
          </div>
          {file.snippet ? <p className="hint prose-text mt-1 line-clamp-2">{file.snippet}</p> : null}
        </div>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" onClick={onChat} className="btn-primary min-h-11 flex-1 sm:flex-none" aria-label={`Отвори ${file.name} в чата`}>
          <Icon name="chat" className="h-4 w-4" />В чата
        </button>
        <button
          type="button"
          disabled={busy === "download"}
          onClick={() => run("download", () => downloadFile(file.path, agentId))}
          className="btn-soft min-h-11 flex-1 sm:flex-none"
          aria-label={`Свали ${file.name}`}
        >
          {busy === "download" ? <Spinner /> : <Icon name="download" className="h-4 w-4" />}
          Свали
        </button>
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="btn-soft min-h-11" aria-label={`Още за ${file.name}`}>
          <Icon name={open ? "up" : "more"} className="h-5 w-5" />
        </button>
      </div>
      <ErrorNote message={error} onClose={() => setError("")} className="mt-2" />
      {open ? (
        <div className="mt-3 space-y-3 border-t border-white/10 pt-3">
          {targetsOf(file.name).length ? (
            <div>
              <p className="hint mb-2">Направи копие като</p>
              <div className="flex flex-wrap gap-2">
                {targetsOf(file.name).map((target) => (
                  <button
                    key={target}
                    type="button"
                    disabled={Boolean(busy)}
                    onClick={() => run(target, () => convertFile(file.path, target, agentId).then(onConverted))}
                    className="btn-soft min-h-11"
                  >
                    {busy === target ? <Spinner /> : null}
                    {kindName(target)}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
          <LanguageActions path={file.path} agentId={agentId} onReady={onConverted} />
          {name === null ? (
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => setName(file.name)} className="btn-soft min-h-11">
                Преименувай
              </button>
              <button
                type="button"
                disabled={Boolean(busy)}
                onClick={() => run("delete", async () => {
                  const gone = await deleteFile(file.path, agentId);
                  onDeleted(gone.name, gone.trash);
                })}
                className="btn-danger min-h-11"
              >
                {busy === "delete" ? <Spinner /> : <Icon name="trash" className="h-4 w-4" />}
                Изтрий
              </button>
            </div>
          ) : (
            <form
              className="flex flex-wrap gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                void run("rename", () => renameFile(file.path, name, agentId)).then((done) => {
                  if (!done) return;
                  setName(null);
                  onChanged();
                });
              }}
            >
              <input value={name} onChange={(event) => setName(event.target.value)} className="field flex-1 basis-56" aria-label="Ново име" autoFocus />
              <button type="submit" disabled={!name.trim() || busy === "rename"} className="btn-primary">
                Запази
              </button>
              <button type="button" onClick={() => setName(null)} className="btn-soft">
                Откажи
              </button>
            </form>
          )}
          {hasPreview(file.name) ? <PagePreview path={file.path} name={file.name} agentId={agentId} /> : null}
        </div>
      ) : null}
    </li>
  );
}
