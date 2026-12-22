import { useEffect, useState } from "react";
import { apiBlob, forAgent } from "./api";
import { VisionRecord } from "./chatState";
import { Icon } from "./icons";
import { Spinner, Tag } from "./ui";

function fileUrl(path: string, agentId: string) {
  return forAgent(`/api/files/download?path=${encodeURIComponent(path)}`, agentId);
}

function Thumb({ path, agentId, alt, wide = false }: { path: string; agentId: string; alt: string; wide?: boolean }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    let created = "";
    let active = true;
    apiBlob(fileUrl(path, agentId))
      .then((blob) => {
        if (!active) return;
        created = URL.createObjectURL(blob);
        setUrl(created);
      })
      .catch(() => {
        if (active) setUrl("");
      });
    return () => {
      active = false;
      if (created) URL.revokeObjectURL(created);
    };
  }, [path, agentId]);
  if (!url) {
    return (
      <div className={`grid shrink-0 place-items-center rounded-lg bg-onyx-800 ${wide ? "h-40 w-full" : "h-20 w-28"}`}>
        <Spinner />
      </div>
    );
  }
  return <img src={url} alt={alt} className={`rounded-lg object-contain ${wide ? "max-h-56 w-full bg-onyx-950" : "h-20 w-28 shrink-0 object-cover"}`} />;
}

function linesOf(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((item) => (typeof item === "string" ? item : JSON.stringify(item))).filter(Boolean);
}

export default function VisionCard({
  result,
  agentId,
  title = "Анализ",
}: {
  result: VisionRecord;
  agentId: string;
  title?: string;
}) {
  const frames = result.frames || [];
  const findings = result.findings || {};
  const bullets = [
    ...linesOf(result.buttons).map((item) => `Бутон: ${item}`),
    ...linesOf(result.forms).map((item) => `Форма: ${item}`),
    ...linesOf(result.errors).map((item) => `Грешка: ${item}`),
    ...linesOf(result.prices).map((item) => `Цена: ${item}`),
    ...linesOf(result.next_steps).map((item) => `Следва: ${item}`),
    ...linesOf(findings.objects),
    ...linesOf(findings.issues),
    ...linesOf(findings.damages),
    ...linesOf(findings.details),
    ...linesOf(findings.lines),
  ].slice(0, 12);

  return (
    <section aria-label={title} className="w-full min-w-0 overflow-hidden rounded-2xl border border-white/10 bg-onyx-900 p-3">
      <p className="mb-2 flex min-w-0 items-center gap-2 text-sm font-medium">
        <Icon name="eye" className="h-4 w-4 shrink-0 text-onyx-accent" />
        <span className="min-w-0 truncate">{title}</span>
        {result.mode ? <Tag>{result.mode}</Tag> : null}
      </p>
      {result.thumbnail ? (
        <div className="mb-2 overflow-hidden rounded-xl bg-onyx-950">
          <Thumb path={result.thumbnail} agentId={agentId} alt="Преглед на анализирания кадър" wide />
        </div>
      ) : null}
      {frames.length ? (
        <div className="scroll-row mb-2" aria-label="Кадри от видеото">
          {frames.map((frame, index) =>
            frame.path ? (
              <figure key={`${frame.path}-${index}`} className="w-28 shrink-0">
                <Thumb path={frame.path} agentId={agentId} alt={`Кадър ${index + 1}`} />
                <figcaption className="mt-1 truncate text-xs text-slate-400">
                  {typeof frame.t === "number" ? `${frame.t}s` : `кадър ${index + 1}`}
                </figcaption>
              </figure>
            ) : null,
          )}
        </div>
      ) : null}
      {result.summary ? <p className="prose-text text-sm text-slate-100">{result.summary}</p> : null}
      {result.text ? <p className="prose-text mt-2 whitespace-pre-wrap text-sm text-slate-200">{result.text}</p> : null}
      {result.transcript ? <p className="hint mt-2">Звук: {result.transcript}</p> : result.transcript_note ? <p className="hint mt-2">{result.transcript_note}</p> : null}
      {bullets.length ? (
        <ul className="mt-2 space-y-1 text-sm text-slate-300">
          {bullets.map((item) => (
            <li key={item} className="prose-text">
              {item}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
