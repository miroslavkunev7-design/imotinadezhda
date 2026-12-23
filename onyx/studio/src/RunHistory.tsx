import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError, bulgarian, forAgent } from "./api";
import { formatDateTime, Tone } from "./format";
import { RichText } from "./RichText";
import { ErrorNote, Loading, Tag, useLoad } from "./ui";

export type Run = {
  id: string;
  status?: string;
  trigger_source?: string;
  output?: string | null;
  error?: string | null;
  created_at?: string;
  started_at?: string | null;
  finished_at?: string | null;
};

const POLL_MS = 3_000;
const STATES: Record<string, { label: string; tone: Tone }> = {
  queued: { label: "чака ред", tone: "calm" },
  running: { label: "работи", tone: "calm" },
  success: { label: "готово", tone: "good" },
  failed: { label: "не успя", tone: "bad" },
};
const SOURCES: Record<string, string> = {
  manual: "пуснато от теб",
  webhook: "от друга система",
  file_watch: "от нов файл",
  missed: "наваксано след спиране",
  tool: "пуснато от чата",
};

export const isGoing = (run?: Run) => run?.status === "queued" || run?.status === "running";

/** One run with its whole result. A run of the local model may take minutes, so it is asked for until it ends. */
export function RunResult({ run: first, agentId, onEnd }: { run: Run; agentId: string; onEnd?: () => void }) {
  const [run, setRun] = useState(first);
  const [error, setError] = useState("");
  const ended = useRef(onEnd);
  ended.current = onEnd;
  const going = isGoing(run);
  useEffect(() => {
    if (!going) return;
    let alive = true;
    const timer = window.setInterval(async () => {
      if (document.hidden) return;
      try {
        const data = await api<{ run: Run }>(forAgent(`/api/automation-runs/${first.id}`, agentId));
        if (!alive) return;
        setError("");
        setRun(data.run);
        if (!isGoing(data.run)) ended.current?.();
      } catch (err) {
        if (!alive) return;
        setError(err instanceof ApiError ? err.message : "Няма връзка със сървъра.");
        if (err instanceof ApiError && err.status === 404) window.clearInterval(timer);
      }
    }, POLL_MS);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [going, first.id, agentId]);
  const state = STATES[run.status || ""] || STATES.queued;
  const source = SOURCES[run.trigger_source || ""];
  return (
    <div role="status" className="row text-sm">
      <p className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
        <Tag tone={state.tone}>{state.label}</Tag>
        {formatDateTime(run.finished_at || run.started_at || run.created_at)}
        {source ? ` · ${source}` : ""}
      </p>
      {going ? <p className="hint mt-1">Работи на сървъра. Можеш да затвориш екрана, резултатът ще дойде и като известие.</p> : null}
      {run.error ? <p className="prose-text mt-1 text-rose-300">{bulgarian(run.error, "Сървърът не успя да я довърши. Опитай пак след малко.")}</p> : null}
      {run.output ? (
        <div className="mt-1 max-h-96 overflow-y-auto text-slate-300">
          <RichText text={run.output} />
        </div>
      ) : null}
      <ErrorNote message={error} className="mt-2" />
    </div>
  );
}

/** A notification holds only the start of a long result. */
export function FullResult({ runId, agentId }: { runId: string; agentId: string }) {
  const [open, setOpen] = useState(false);
  const load = useCallback(
    async () => (open ? (await api<{ run: Run }>(forAgent(`/api/automation-runs/${runId}`, agentId))).run : null),
    [open, runId, agentId],
  );
  const found = useLoad(load);
  return (
    <div className="mt-1">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="btn-quiet -ml-3 text-[#c5d1ff]">
        {open ? "Скрий резултата" : "Целият резултат"}
      </button>
      {open && !found.data && found.loading ? <Loading /> : null}
      <ErrorNote message={open ? found.error : ""} onRetry={() => void found.reload()} />
      {open && found.data ? <RunResult run={found.data} agentId={agentId} /> : null}
    </div>
  );
}

export default function RunHistory({ automationId, agentId }: { automationId: string; agentId: string }) {
  const load = useCallback(
    async () => (await api<{ runs?: Run[] }>(forAgent(`/api/automations/${automationId}/runs`, agentId))).runs || [],
    [automationId, agentId],
  );
  const list = useLoad(load);
  return (
    <div className="mt-3 space-y-2">
      <ErrorNote message={list.error} onRetry={() => void list.reload()} />
      {!list.data && list.loading ? <Loading /> : null}
      {list.data && !list.data.length ? <p className="hint">Още не е пускана.</p> : null}
      {(list.data || []).map((run) => (
        <RunResult key={`${run.id}-${run.status}`} run={run} agentId={agentId} />
      ))}
    </div>
  );
}
