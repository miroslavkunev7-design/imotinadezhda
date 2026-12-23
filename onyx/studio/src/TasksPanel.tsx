import { FormEvent, useCallback, useEffect, useState } from "react";
import { Agent, api, send } from "./api";
import { openConversation } from "./chat";
import { count, formatDateTime, Tone } from "./format";
import { Icon } from "./icons";
import { RichText } from "./RichText";
import { Confirm, Empty, ErrorNote, Loading, Panel, PanelHead, Spinner, Tag, useAction, useLoad } from "./ui";

type Entry = { step: number; at?: string; text?: string; ok?: boolean };
type Task = {
  id: string;
  goal: string;
  status: "open" | "working" | "waiting" | "paused" | "done" | "failed";
  conversation_id?: string | null;
  plan?: string[];
  progress?: Entry[];
  steps_done: number;
  max_steps: number;
  next_step_at?: string | null;
  last_result?: string | null;
  question?: string | null;
};

const STATES: Record<Task["status"], { label: string; tone: Tone }> = {
  open: { label: "върви", tone: "good" },
  working: { label: "работи сега", tone: "good" },
  waiting: { label: "чака те", tone: "warn" },
  paused: { label: "на пауза", tone: "calm" },
  done: { label: "готова", tone: "good" },
  failed: { label: "не успя", tone: "bad" },
};
const REFRESH_MS = 10_000;

function Steps({ task }: { task: Task }) {
  const steps = (task.progress || []).filter((entry) => entry.text);
  if (!steps.length) return null;
  return (
    <details className="mt-2 text-sm">
      <summary className="inline-flex min-h-11 items-center text-slate-300 underline underline-offset-2">
        Какво направих дотук ({count(steps.length, "запис", "записа")})
      </summary>
      <ol className="mt-1 space-y-2">
        {[...steps].reverse().map((entry, index) => (
          <li key={`${entry.at}-${index}`} className="row">
            <p className="text-xs text-slate-400">
              Стъпка {entry.step}
              {entry.at ? ` · ${formatDateTime(entry.at)}` : ""}
              {entry.ok === false ? <span className="text-amber-200"> · не завърши докрай</span> : null}
            </p>
            <div className="mt-1 text-slate-300">
              <RichText text={entry.text || ""} />
            </div>
          </li>
        ))}
      </ol>
    </details>
  );
}

/** What the agent goes on with by itself, also when nobody is looking. */
export default function TasksPanel({ agent, onOpenChat }: { agent: Agent; onOpenChat: () => void }) {
  const [goal, setGoal] = useState("");
  const [removing, setRemoving] = useState<Task | null>(null);
  const { busy, error, setError, run } = useAction();
  const base = `/api/agents/${agent.id}/tasks`;
  const load = useCallback(async () => (await api<{ tasks?: Task[] }>(base)).tasks || [], [base]);
  const list = useLoad(load);
  const { reload } = list;
  useEffect(() => {
    const timer = window.setInterval(() => !document.hidden && void reload(), REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [reload]);

  function create(event: FormEvent) {
    event.preventDefault();
    if (!goal.trim()) return;
    void run("create", async () => {
      await send(base, "POST", { goal: goal.trim() });
      setGoal("");
      await reload();
    });
  }

  const change = (task: Task, action: "pause" | "resume") =>
    void run(`${action}-${task.id}`, async () => {
      await send(`${base}/${task.id}`, "PATCH", { action });
      await reload();
    });

  return (
    <Panel>
      <PanelHead title="Задачи" hint={`По-дълга работа, която ${agent.name} върши сам, стъпка по стъпка. Продължава и когато Студиото е затворено.`} />
      <form onSubmit={create} className="flex flex-col gap-2 sm:flex-row">
        <input
          value={goal}
          onChange={(event) => setGoal(event.target.value)}
          aria-label="Нова задача"
          placeholder="напр. проучи какви документи трябват за внос на кола"
          maxLength={2000}
          className="field"
        />
        <button disabled={busy === "create" || !goal.trim()} className="btn-primary">
          {busy === "create" ? <Spinner /> : <Icon name="plus" />}
          Възложи
        </button>
      </form>
      <ErrorNote message={error} onClose={() => setError("")} />
      <ErrorNote message={list.error} onRetry={() => void reload()} />
      {!list.data && list.loading ? <Loading /> : null}
      {list.data && !list.data.length ? (
        <Empty title="Още няма задачи">Възложи нещо по-дълго тук или в чата: „работи по това и ми пиши, когато стане“.</Empty>
      ) : null}
      <ul className="space-y-3">
        {(list.data || []).map((task) => {
          const state = STATES[task.status] || STATES.open;
          const plan = task.plan || [];
          const running = task.status === "open" || task.status === "working" || task.status === "waiting";
          return (
            <li key={task.id} className="card">
              <div className="flex items-start justify-between gap-2">
                <h3 className="prose-text min-w-0 font-medium">{task.goal}</h3>
                <Tag tone={state.tone}>{state.label}</Tag>
              </div>
              <p className="hint mt-1">
                {task.steps_done ? `Направени стъпки: ${task.steps_done}` : "Още не е започната"}
                {task.status === "open" && task.next_step_at ? ` · следваща: ${formatDateTime(task.next_step_at)}` : ""}
              </p>
              {task.question ? (
                <p className="prose-text mt-2 rounded-xl bg-amber-400/10 p-3 text-sm text-amber-100">Чакам те: {task.question}</p>
              ) : null}
              {plan.length ? (
                <ol className="mt-2 space-y-1 text-sm">
                  {plan.map((step, index) => (
                    <li key={index} className={`flex gap-2 ${index < task.steps_done || task.status === "done" ? "text-slate-400" : "text-slate-200"}`}>
                      <span aria-hidden="true" className="w-5 shrink-0 text-onyx-accent">
                        {index < task.steps_done || task.status === "done" ? "✓" : `${index + 1}.`}
                      </span>
                      <span className="prose-text min-w-0">{step}</span>
                    </li>
                  ))}
                </ol>
              ) : null}
              {task.last_result ? (
                <div className="row mt-3 max-h-60 overflow-y-auto text-sm text-slate-300">
                  <RichText text={task.last_result} />
                </div>
              ) : null}
              <Steps task={task} />
              <div className="mt-3 flex flex-wrap gap-2">
                {task.conversation_id ? (
                  <button
                    type="button"
                    onClick={() => {
                      void openConversation(agent.id, task.conversation_id!);
                      onOpenChat();
                    }}
                    className="btn-soft"
                  >
                    <Icon name="chat" className="h-4 w-4" />
                    Към разговора
                  </button>
                ) : null}
                {running ? (
                  <button type="button" disabled={Boolean(busy)} onClick={() => change(task, "pause")} className="btn-soft">
                    {busy === `pause-${task.id}` ? <Spinner /> : null}
                    Пауза
                  </button>
                ) : null}
                {task.status !== "open" && task.status !== "working" ? (
                  <button type="button" disabled={Boolean(busy)} onClick={() => change(task, "resume")} className="btn-soft">
                    {busy === `resume-${task.id}` ? <Spinner /> : null}
                    Продължи
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => setRemoving(task)}
                  className="btn-icon ml-auto text-slate-400 hover:text-rose-300"
                  aria-label={`Изтрий задачата „${task.goal}“`}
                  title="Изтрий"
                >
                  <Icon name="trash" />
                </button>
              </div>
            </li>
          );
        })}
      </ul>
      {removing ? (
        <Confirm
          title="Да изтрия ли задачата?"
          confirmLabel="Изтрий"
          onClose={() => setRemoving(null)}
          onConfirm={async () => {
            await api(`${base}/${removing.id}`, { method: "DELETE" });
            setRemoving(null);
            await reload();
          }}
        >
          <p className="prose-text">„{removing.goal}“ спира и се маха от списъка. Написаното в разговора остава.</p>
        </Confirm>
      ) : null}
    </Panel>
  );
}
