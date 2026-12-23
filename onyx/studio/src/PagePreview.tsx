import { useEffect, useState } from "react";
import { pagePicture } from "./files";
import { Icon } from "./icons";
import { Spinner } from "./ui";

/** The page as the server draws it, so a contract or a table is seen before it is downloaded. */
export default function PagePreview({ path, name, agentId, version = 0 }: { path: string; name: string; agentId: string; version?: number }) {
  const [page, setPage] = useState(1);
  const [last, setLast] = useState(0);
  const [url, setUrl] = useState("");
  const [failed, setFailed] = useState("");

  useEffect(() => {
    let created = "";
    let active = true;
    setFailed("");
    pagePicture(path, page, agentId)
      .then((blob) => {
        if (!active) return;
        created = URL.createObjectURL(new Blob([blob], { type: "image/png" }));
        setUrl(created);
      })
      .catch((err: unknown) => {
        if (!active) return;
        // Past the last page the server says so; the picture before it stays.
        if (page > 1) {
          setLast(page - 1);
          setPage(page - 1);
        } else setFailed(err instanceof Error && /[а-я]/i.test(err.message) ? err.message : "Прегледът не се зареди. Свали файла.");
      });
    return () => {
      active = false;
      if (created) URL.revokeObjectURL(created);
      setUrl("");
    };
  }, [path, page, agentId, version]);

  if (failed) return <p className="hint py-3">{failed}</p>;
  return (
    <div className="space-y-2">
      <div className="flex min-h-40 items-center justify-center rounded-lg bg-onyx-950">
        {url ? (
          <img src={url} alt={`${name}, страница ${page}`} className="max-h-[70vh] w-full rounded-lg object-contain" />
        ) : (
          <Spinner label="Зареждане на страницата…" />
        )}
      </div>
      {page > 1 || last !== 1 ? (
        <div className="flex items-center justify-center gap-2">
          <button type="button" disabled={page === 1 || !url} onClick={() => setPage(page - 1)} className="btn-icon" aria-label="Предишна страница">
            <Icon name="right" className="h-5 w-5 rotate-180" />
          </button>
          <span className="hint">Страница {page}</span>
          <button type="button" disabled={!url || page === last} onClick={() => setPage(page + 1)} className="btn-icon" aria-label="Следваща страница">
            <Icon name="right" className="h-5 w-5" />
          </button>
        </div>
      ) : null}
    </div>
  );
}
