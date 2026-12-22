import { useEffect, useState } from "react";
import { apiBlob, forAgent, saveBlob } from "./api";
import { decideProposal, toggleLetterhead } from "./chat";
import { ChatFile, ChatLine } from "./chatState";
import { Icon } from "./icons";
import { ErrorNote, Spinner, Tag, useAction } from "./ui";

/** A file made in this answer. A PDF is also shown on the spot and can get or lose the letterhead. */
export function FileCard({ file, line, agentId }: { file: ChatFile; line: ChatLine; agentId: string }) {
  const isPdf = file.kind === "pdf";
  const [url, setUrl] = useState("");
  const [failed, setFailed] = useState(false);
  const { busy, error, setError, run } = useAction();
  const source = isPdf
    ? forAgent(`/api/files/outputs/${encodeURIComponent(file.name)}`, agentId)
    : forAgent(`/api/files/download?path=${encodeURIComponent(file.path)}`, agentId);

  useEffect(() => {
    if (!isPdf) return;
    let created = "";
    let active = true;
    setFailed(false);
    apiBlob(source)
      .then((blob) => {
        if (!active) return;
        // Only ever a PDF: a page of another kind in the frame would run with the rights of the Studio.
        created = URL.createObjectURL(new Blob([blob], { type: "application/pdf" }));
        setUrl(created);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
      if (created) URL.revokeObjectURL(created);
      setUrl("");
    };
  }, [isPdf, source, file.version]);

  return (
    <div className="mt-3 rounded-xl border border-white/10 bg-onyx-950 p-3">
      <p className="prose-text mb-2 flex items-center gap-2 text-sm font-medium">
        <Icon name="file" className="h-4 w-4 text-onyx-accent" />
        <span className="min-w-0">{file.name}</span>
      </p>
      {url ? (
        <iframe title={`Преглед на ${file.name}`} src={url} className="h-72 w-full rounded-lg bg-white md:h-96" />
      ) : isPdf ? (
        <p className="hint py-4">
          {failed ? "Прегледът не се зареди. Опитай да изтеглиш файла." : <Spinner label="Зареждане на документа…" />}
        </p>
      ) : null}
      <ErrorNote message={error} onClose={() => setError("")} className="mt-2" />
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          disabled={Boolean(busy)}
          onClick={() => run("download", async () => saveBlob(await apiBlob(source), file.name))}
          className="btn-primary"
        >
          {busy === "download" ? <Spinner /> : <Icon name="download" />}
          {isPdf ? "Изтегли PDF" : "Изтегли файла"}
        </button>
        {isPdf ? (
          <button
            type="button"
            disabled={Boolean(busy)}
            onClick={() => run("letterhead", () => toggleLetterhead(agentId, line, file, !file.letterhead))}
            className="btn-soft"
          >
            {busy === "letterhead" ? <Spinner /> : null}
            {file.letterhead ? "Махни шапка" : "Сложи шапка"}
          </button>
        ) : null}
      </div>
    </div>
  );
}

export function ProposalCard({ line, agentId, onContinue }: { line: ChatLine; agentId: string; onContinue: () => void }) {
  const { busy, error, setError, run } = useAction();
  const proposal = line.proposal;
  if (!proposal) return null;
  const pending = !line.proposalState || line.proposalState === "pending";
  return (
    <div className="mt-3 rounded-xl border border-white/10 bg-onyx-950 p-3">
      <Tag>{proposal.kind === "tool" ? "Предложен инструмент" : "Предложено умение"}</Tag>
      <p className="mt-2 font-medium">{proposal.title}</p>
      <p className="hint prose-text">{proposal.description}</p>
      {proposal.skill_markdown ? (
        <details className="group mt-1 text-sm text-slate-300">
          <summary className="flex min-h-11 items-center gap-1">
            <Icon name="right" className="h-4 w-4 transition-transform group-open:rotate-90" />
            Виж какво ще се добави
          </summary>
          <pre className="prose-text max-h-64 overflow-y-auto whitespace-pre-wrap rounded-lg bg-onyx-900 p-3 text-xs">
            {proposal.skill_markdown}
          </pre>
        </details>
      ) : null}
      <ErrorNote message={error} onClose={() => setError("")} className="mt-2" />
      {pending ? (
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            disabled={Boolean(busy)}
            onClick={() => run("install", () => decideProposal(agentId, line, "install"))}
            className="btn-primary"
          >
            {busy === "install" ? <Spinner /> : null}
            Инсталирай
          </button>
          <button
            type="button"
            disabled={Boolean(busy)}
            onClick={() => run("decline", () => decideProposal(agentId, line, "decline"))}
            className="btn-soft"
          >
            Откажи
          </button>
        </div>
      ) : (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {line.proposalState === "installed" ? <Tag tone="good">Инсталирано</Tag> : <Tag tone="warn">Отказано</Tag>}
          {line.proposalState === "installed" ? (
            <button type="button" onClick={onContinue} className="btn-quiet text-[#b4c4ff]">
              Продължи задачата
            </button>
          ) : null}
        </div>
      )}
    </div>
  );
}
