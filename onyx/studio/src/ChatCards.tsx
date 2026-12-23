import { useEffect, useState } from "react";
import { apiBlob, forAgent, saveBlob } from "./api";
import { decideProposal, toggleLetterhead } from "./chat";
import { ChatFile, ChatLine, fileName, patchLine } from "./chatState";
import { hasPreview } from "./files";
import { Icon } from "./icons";
import { isOver, JobProgress, useJob } from "./language";
import PagePreview from "./PagePreview";
import { ErrorNote, Spinner, Tag, useAction, useMedia } from "./ui";

const IMAGE_KINDS = new Set(["png", "jpg", "jpeg", "webp", "gif"]);

function downloadLabel(kind: string): string {
  if (kind === "pdf") return "Изтегли PDF";
  if (kind === "pptx") return "Изтегли презентацията";
  if (IMAGE_KINDS.has(kind)) return "Изтегли снимката";
  return "Изтегли файла";
}

function kindLabel(kind: string): string {
  if (kind === "pptx") return "PowerPoint";
  if (kind === "pdf") return "PDF";
  if (kind === "docx") return "Word";
  if (kind === "xlsx") return "Excel";
  if (kind === "csv") return "CSV";
  if (IMAGE_KINDS.has(kind)) return kind.toUpperCase();
  return kind.toUpperCase() || "Файл";
}

/** A long translation or transcription: how far it is, and then the finished file in the same place. */
export function FileCard({ file, line, agentId }: { file: ChatFile; line: ChatLine; agentId: string }) {
  const { job, setJob, missing } = useJob(agentId, file.job_id);
  useEffect(() => {
    if (job?.status !== "done" || !job.file) return;
    const ready = { path: job.file, name: fileName(job.file), job_id: undefined };
    patchLine(agentId, line.id, (current) => ({
      files: current.files?.map((item) => (item.job_id === job.id ? { ...item, ...ready, summary: job.warning || item.summary } : item)),
    }));
  }, [job, agentId, line.id]);
  if (!file.job_id || missing) return <ReadyFile file={file} line={line} agentId={agentId} />;
  return (
    <div className="mt-3 w-full min-w-0 space-y-2 rounded-xl border border-white/10 bg-onyx-950 p-3">
      <p className="prose-text flex min-w-0 items-center gap-2 text-sm font-medium">
        <Icon name="file" className="h-4 w-4 shrink-0 text-onyx-accent" />
        <span className="min-w-0 truncate">{job?.title || file.name}</span>
        {job && isOver(job) ? null : <Tag>прави се</Tag>}
      </p>
      <JobProgress job={job} agentId={agentId} onChange={setJob} />
    </div>
  );
}

/** A file made in this answer. PDF and images are shown on the spot; PPTX and converted files stay tap-to-download. */
function ReadyFile({ file, line, agentId }: { file: ChatFile; line: ChatLine; agentId: string }) {
  const isPdf = file.kind === "pdf";
  const isImage = IMAGE_KINDS.has(file.kind);
  // A phone and some browsers show nothing in a frame with a PDF, so there the page comes as a picture.
  const framed = useMedia("(min-width: 768px)") && navigator.pdfViewerEnabled !== false;
  const [url, setUrl] = useState("");
  const [failed, setFailed] = useState(false);
  const { busy, error, setError, run } = useAction();
  const source = forAgent(`/api/files/download?path=${encodeURIComponent(file.path)}`, agentId);

  useEffect(() => {
    if (!isImage && !(isPdf && framed)) return;
    let created = "";
    let active = true;
    setFailed(false);
    apiBlob(source)
      .then((blob) => {
        if (!active) return;
        // Only ever a PDF or an image: a page of another kind in the frame would run with the rights of the Studio.
        const type = isPdf ? "application/pdf" : blob.type || `image/${file.kind === "jpg" ? "jpeg" : file.kind}`;
        created = URL.createObjectURL(new Blob([blob], { type }));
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
  }, [isPdf, isImage, framed, source, file.version, file.kind]);

  const slides = file.slide_count || (typeof file.preview?.slide_count === "number" ? file.preview.slide_count : 0);

  return (
    <div className="mt-3 w-full min-w-0 rounded-xl border border-white/10 bg-onyx-950 p-3">
      <p className="prose-text mb-2 flex min-w-0 items-center gap-2 text-sm font-medium">
        <Icon name="file" className="h-4 w-4 shrink-0 text-onyx-accent" />
        <span className="min-w-0 truncate">{file.name}</span>
        <Tag>{kindLabel(file.kind)}</Tag>
      </p>
      {file.summary ? <p className="hint prose-text mb-2">{file.summary}</p> : null}
      {file.kind === "pptx" ? (
        <p className="hint mb-2">{slides ? `${slides} слайда · докосни, за да изтеглиш` : "Презентацията е готова за изтегляне."}</p>
      ) : null}
      {isPdf && !framed ? (
        <PagePreview path={file.path} name={file.name} agentId={agentId} version={file.version} />
      ) : url && isPdf ? (
        <iframe title={`Преглед на ${file.name}`} src={url} className="h-72 w-full rounded-lg bg-white md:h-96" />
      ) : url && isImage ? (
        <img src={url} alt={file.name} className="max-h-72 w-full rounded-lg object-contain md:max-h-96" />
      ) : isPdf || isImage ? (
        <p className="hint py-4">
          {failed ? "Прегледът не се зареди. Опитай да изтеглиш файла." : <Spinner label="Зареждане на документа…" />}
        </p>
      ) : hasPreview(file.name) ? (
        <PagePreview path={file.path} name={file.name} agentId={agentId} version={file.version} />
      ) : null}
      <ErrorNote message={error} onClose={() => setError("")} className="mt-2" />
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          disabled={Boolean(busy)}
          onClick={() => run("download", async () => saveBlob(await apiBlob(source), file.name))}
          className="btn-primary min-h-11 w-full sm:w-auto"
        >
          {busy === "download" ? <Spinner /> : <Icon name="download" />}
          {downloadLabel(file.kind)}
        </button>
        {isPdf && typeof file.letterhead === "boolean" ? (
          <button
            type="button"
            disabled={Boolean(busy)}
            onClick={() => run("letterhead", () => toggleLetterhead(agentId, line, file, !file.letterhead))}
            className="btn-soft min-h-11 w-full sm:w-auto"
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
