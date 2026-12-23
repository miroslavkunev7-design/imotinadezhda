import { useCallback, useEffect, useState } from "react";
import { Agent, api, ApiError, bulgarian, downloadFile, forAgent, send } from "./api";
import { loadApprovals } from "./approvals";
import { fileName } from "./chatState";
import { Icon } from "./icons";
import { Confirm, Empty, ErrorNote, Labeled, Loading, Spinner, useAction, useLoad } from "./ui";

export type LanguageJob = {
  id: string;
  kind: "transcribe" | "translate";
  status: "queued" | "running" | "done" | "failed" | "cancelled";
  title: string;
  progress?: string;
  error?: string | null;
  file?: string | null;
  warning?: string;
  text?: string;
};

type Language = { code: string; name: string };
type Term = { id: string; source_lang: string; target_lang: string; source_term: string; target_term: string };

const SOUND = new Set(["webm", "ogg", "oga", "opus", "mp4", "m4a", "wav", "mp3", "aac", "flac", "3gp", "amr", "caf", "mov", "mkv", "avi"]);
const DOCUMENTS = new Set(["pdf", "docx", "pptx", "xlsx", "csv", "tsv", "txt", "md", "jpg", "jpeg", "png", "webp"]);
/** These keep their own look; everything else becomes a new PDF. */
const SAME_FORMAT = new Set(["xlsx", "pptx", "csv", "tsv"]);
const POLL_MS = 3000;

const extOf = (path: string) => path.split(".").pop()?.toLowerCase() || "";
export const isRecording = (path: string) => SOUND.has(extOf(path));
export const isTranslatable = (path: string) => DOCUMENTS.has(extOf(path));
export const isOver = (job: LanguageJob) => !["queued", "running"].includes(job.status);

export function useLanguages() {
  const load = useCallback(async () => (await api<{ languages?: Language[] }>("/api/language/languages")).languages || [], []);
  return useLoad(load);
}

/** Work that goes on at the server. `missing` means the job is no longer kept, so the file has to speak for itself. */
export function useJob(agentId: string, jobId: string | undefined) {
  const [job, setJob] = useState<LanguageJob | null>(null);
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    setJob(null);
    setMissing(false);
    if (!jobId) return;
    let timer = 0;
    let active = true;
    const ask = async () => {
      try {
        const data = await api<{ job: LanguageJob }>(forAgent(`/api/language/jobs/${jobId}`, agentId));
        if (!active) return;
        setJob(data.job);
        if (isOver(data.job)) return;
      } catch (err) {
        if (!active) return;
        if (err instanceof ApiError && err.status === 404) return setMissing(true);
        // A lost connection is not the end of the work: ask again.
      }
      timer = window.setTimeout(() => void ask(), POLL_MS);
    };
    void ask();
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [agentId, jobId]);
  return { job, setJob, missing };
}

const ended = (text: string) => `${text.replace(/[.…]+$/, "")}…`;

/** How far a translation or a transcription has come, and a way to stop it. */
export function JobProgress({ job, agentId, onChange }: { job: LanguageJob | null; agentId: string; onChange: (job: LanguageJob) => void }) {
  const { busy, error, setError, run } = useAction();
  if (!job) return <Spinner label="Проверявам докъде е стигнало…" />;
  if (job.status === "failed") return <ErrorNote message={`Не стана: ${bulgarian(job.error, "опитай пак след малко")}.`} />;
  if (job.status === "cancelled") return <p className="hint">Спряно е.</p>;
  if (job.status === "done") return null;
  return (
    <div className="text-sm text-slate-300">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Spinner label={ended(bulgarian(job.progress, job.status === "queued" ? "Чака реда си" : "Работя по файла"))} />
        <button
          type="button"
          disabled={Boolean(busy)}
          onClick={() =>
            run("cancel", async () => {
              onChange((await send<{ job: LanguageJob }>(forAgent(`/api/language/jobs/${job.id}/cancel`, agentId), "POST")).job);
            })
          }
          className="btn-quiet"
        >
          Спри
        </button>
      </div>
      <p className="hint">Можеш да затвориш екрана. Работата продължава и без него.</p>
      <ErrorNote message={error} onClose={() => setError("")} className="mt-2" />
    </div>
  );
}

async function begin(path: string, body: Record<string, unknown>): Promise<string> {
  const data = await send<{ queued?: boolean; message?: string; job_id?: string }>(path, "POST", { ...body, background: true });
  if (data.queued) {
    void loadApprovals(String(body.agent_id));
    throw new Error(data.message || "Чака твоето одобрение в „Одобрения“.");
  }
  if (!data.job_id) throw new Error("Работата не тръгна. Опитай пак.");
  return data.job_id;
}

function TargetLanguage({ value, onChange }: { value: string; onChange: (code: string) => void }) {
  const { data } = useLanguages();
  return (
    <Labeled label="На кой език">
      {(id) => (
        <select id={id} value={value} onChange={(event) => onChange(event.target.value)} className="field">
          {(data?.length ? data : [{ code: "bg", name: "български" }]).map((item) => (
            <option key={item.code} value={item.code}>
              {item.name}
            </option>
          ))}
        </select>
      )}
    </Labeled>
  );
}

/** What was started earlier and still goes on, so that a closed screen does not hide it. */
export function RunningJobs({ agentId }: { agentId: string }) {
  const load = useCallback(async () => (await api<{ jobs?: LanguageJob[] }>(forAgent("/api/language/jobs", agentId))).jobs || [], [agentId]);
  const jobs = useLoad(load);
  const running = (jobs.data || []).filter((job) => !isOver(job));
  if (!running.length) return null;
  return (
    <ul className="space-y-2" aria-label="Работа на заден план">
      {running.map((job) => (
        <RunningJob key={job.id} first={job} agentId={agentId} />
      ))}
    </ul>
  );
}

function RunningJob({ first, agentId }: { first: LanguageJob; agentId: string }) {
  const { job, setJob } = useJob(agentId, first.id);
  const shown = job || first;
  return (
    <li className="space-y-1 rounded-xl border border-white/10 bg-onyx-900 p-3 text-sm">
      <p className="prose-text font-medium">{shown.title}</p>
      <JobProgress job={shown} agentId={agentId} onChange={setJob} />
      {shown.status === "done" ? <p className="hint">Готово. Файлът е в „Готови“.</p> : null}
    </li>
  );
}

/** What can be asked for a file that is attached to the message, with one tap instead of words. */
export function attachmentRequests(path: string): Array<{ label: string; text: string }> {
  if (isRecording(path)) {
    return [
      { label: "Препиши на текст", text: "Препиши този запис на текст." },
      { label: "Препиши и преведи на английски", text: "Препиши този запис и го преведи на английски." },
    ];
  }
  if (!isTranslatable(path)) return [];
  return [
    { label: "Преведи на български", text: "Преведи този документ на български." },
    { label: "Преведи на английски", text: "Преведи този документ на английски." },
  ];
}

/** „Препиши“ under a recording and „Преведи“ under a document in the library of the agent. */
export function LanguageActions({ path, agentId, onReady }: { path: string; agentId: string; onReady: () => void }) {
  const [jobId, setJobId] = useState("");
  const [choosing, setChoosing] = useState(false);
  const [target, setTarget] = useState("bg");
  const { busy, error, setError, run } = useAction();
  const { job, setJob } = useJob(agentId, jobId || undefined);
  const recording = isRecording(path);
  if (!recording && !isTranslatable(path)) return null;
  const waiting = Boolean(jobId) && (!job || !isOver(job));
  const label = recording ? "Препиши на текст" : "Преведи";

  const start = () =>
    run("start", async () => {
      setJobId("");
      const id = recording
        ? await begin("/api/language/transcribe", { path, agent_id: agentId })
        : await begin("/api/language/translate", {
            path,
            target_lang: target,
            output: SAME_FORMAT.has(extOf(path)) ? "same" : "pdf",
            agent_id: agentId,
          });
      setJobId(id);
      setChoosing(false);
    });

  return (
    <div className="mt-2 space-y-2">
      {waiting ? null : (
        <button
          type="button"
          disabled={Boolean(busy)}
          aria-expanded={recording ? undefined : choosing}
          onClick={() => (recording ? void start() : setChoosing(!choosing))}
          className="btn-soft min-h-11 w-full sm:w-auto"
          aria-label={`${label}: ${fileName(path)}`}
        >
          {busy ? <Spinner /> : <Icon name={recording ? "mic" : "book"} className="h-4 w-4" />}
          {label}
        </button>
      )}
      {choosing && !waiting ? (
        <div className="flex flex-wrap items-end gap-2 rounded-xl bg-onyx-950 p-3">
          <div className="min-w-0 flex-1 basis-44">
            <TargetLanguage value={target} onChange={setTarget} />
          </div>
          <button type="button" disabled={Boolean(busy)} onClick={() => void start()} className="btn-primary">
            {busy ? <Spinner /> : null}
            Започни превода
          </button>
          <p className="hint w-full">
            {SAME_FORMAT.has(extOf(path)) ? "Готовият файл запазва вида си." : "Излиза нов PDF само с превода."} Оригиналът остава непроменен.
          </p>
        </div>
      ) : null}
      <ErrorNote message={error} onClose={() => setError("")} />
      {jobId ? <JobProgress job={job} agentId={agentId} onChange={setJob} /> : null}
      {job?.status === "done" && job.file ? <JobResult job={job} agentId={agentId} onShow={onReady} /> : null}
    </div>
  );
}

function JobResult({ job, agentId, onShow }: { job: LanguageJob; agentId: string; onShow: () => void }) {
  const { busy, error, setError, run } = useAction();
  const file = job.file || "";
  return (
    <div className="space-y-2 rounded-xl border border-emerald-400/20 bg-onyx-950 p-3 text-sm" role="status">
      <p className="prose-text font-medium">Готово: {fileName(file)}</p>
      {job.text ? <p className="prose-text max-h-60 overflow-y-auto whitespace-pre-wrap text-slate-300">{job.text}</p> : null}
      {job.warning ? <p className="prose-text text-amber-200">{job.warning}</p> : null}
      {job.kind === "transcribe" ? (
        <p className="hint">Имената, датите и сумите понякога се чуват грешно. Провери ги по записа, преди да ги ползваш.</p>
      ) : null}
      <ErrorNote message={error} onClose={() => setError("")} />
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={Boolean(busy)} onClick={() => run("download", () => downloadFile(file, agentId))} className="btn-primary">
          {busy ? <Spinner /> : <Icon name="download" className="h-4 w-4" />}
          Свали
        </button>
        <button type="button" onClick={onShow} className="btn-soft">
          Покажи в „Готови“
        </button>
      </div>
    </div>
  );
}

/** Words that have to be translated one way every time: names of firms, legal terms, parts of a car. */
export function TermsPanel({ agent }: { agent: Agent }) {
  const load = useCallback(async () => (await api<{ terms?: Term[] }>(forAgent("/api/language/terms", agent.id))).terms || [], [agent.id]);
  const terms = useLoad(load);
  const languages = useLanguages();
  const { busy, error, setError, run } = useAction();
  const [draft, setDraft] = useState({ source_lang: "de", target_lang: "bg", source_term: "", target_term: "" });
  const [removing, setRemoving] = useState<Term | null>(null);
  const nameOf = (code: string) => languages.data?.find((item) => item.code === code)?.name || code;
  const complete = draft.source_term.trim() && draft.target_term.trim() && draft.source_lang !== draft.target_lang;
  const change = (part: Partial<typeof draft>) => setDraft((current) => ({ ...current, ...part }));

  const language = (key: "source_lang" | "target_lang", label: string) => (
    <Labeled label={label}>
      {(id) => (
        <select id={id} value={draft[key]} onChange={(event) => change({ [key]: event.target.value })} className="field">
          {(languages.data || []).map((item) => (
            <option key={item.code} value={item.code}>
              {item.name}
            </option>
          ))}
        </select>
      )}
    </Labeled>
  );

  return (
    <section className="card space-y-3" aria-label="Думи за превод">
      <div>
        <h3 className="font-medium">Думи, които се превеждат винаги еднакво</h3>
        <p className="hint">Важат за всеки превод на {agent.name}, и в двете посоки. Другите агенти не ги виждат.</p>
      </div>
      <ErrorNote message={error} onClose={() => setError("")} />
      <ErrorNote message={terms.error || languages.error} onRetry={() => void Promise.all([terms.reload(), languages.reload()])} />
      <form
        className="grid gap-3 sm:grid-cols-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (!complete) return;
          void run("save", async () => {
            await send("/api/language/terms", "POST", { ...draft, agent_id: agent.id });
            change({ source_term: "", target_term: "" });
            await terms.reload();
          });
        }}
      >
        {language("source_lang", "От език")}
        {language("target_lang", "На език")}
        <Labeled label="Дума или израз">
          {(id) => (
            <input id={id} value={draft.source_term} maxLength={120} onChange={(event) => change({ source_term: event.target.value })} className="field" />
          )}
        </Labeled>
        <Labeled label="Превод">
          {(id) => (
            <input id={id} value={draft.target_term} maxLength={120} onChange={(event) => change({ target_term: event.target.value })} className="field" />
          )}
        </Labeled>
        <div className="sm:col-span-2">
          <button type="submit" disabled={!complete || Boolean(busy)} className="btn-primary w-full sm:w-auto">
            {busy === "save" ? <Spinner /> : <Icon name="plus" className="h-4 w-4" />}
            Запомни
          </button>
        </div>
      </form>
      {!terms.data && terms.loading ? <Loading /> : null}
      {terms.data && !terms.data.length ? <Empty title="Още няма запомнени думи" /> : null}
      {terms.data?.length ? (
        <ul className="space-y-2">
          {terms.data.map((term) => (
            <li key={term.id} className="flex min-w-0 items-center gap-2 rounded-xl bg-onyx-800 pl-3 text-sm">
              <span className="prose-text min-w-0 flex-1 py-2">
                {term.source_term} → {term.target_term}
                <span className="block text-xs text-slate-400">
                  {nameOf(term.source_lang)} → {nameOf(term.target_lang)}
                </span>
              </span>
              <button type="button" onClick={() => setRemoving(term)} className="btn-icon text-slate-300" aria-label={`Изтрий „${term.source_term}“`}>
                <Icon name="trash" className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {removing ? (
        <Confirm
          title={`Да изтрия ли „${removing.source_term}“?`}
          confirmLabel="Изтрий"
          onClose={() => setRemoving(null)}
          onConfirm={async () => {
            await api(forAgent(`/api/language/terms/${removing.id}`, agent.id), { method: "DELETE" });
            setRemoving(null);
            await terms.reload();
          }}
        >
          <p>Следващите преводи няма да се съобразяват с тази дума.</p>
        </Confirm>
      ) : null}
    </section>
  );
}
