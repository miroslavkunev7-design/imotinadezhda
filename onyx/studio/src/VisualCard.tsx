import { useState } from "react";
import { forAgent, send } from "./api";
import { Icon } from "./icons";
import { ErrorNote, Guard, useAction } from "./ui";

export type VisualCardRecord = {
  id: string;
  topic?: string;
  card_type?: string;
  created_at?: string;
  payload: Record<string, unknown>;
};

type Payload = Record<string, unknown>;
type Subtask = { id: string; text: string; done?: boolean; note?: string };
type Stage = { title: string; icon?: string; subtasks: Subtask[] };
type BodyProps = { card: VisualCardRecord; agentId: string; payload: Payload; onChange?: (card: VisualCardRecord) => void };

function asArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

const share = (value: unknown) => Math.max(0, Math.min(100, Math.round(Number(value) || 0)));

function Bar({ value, label }: { value: number; label: string }) {
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={value}
      className="h-2 overflow-hidden rounded-full bg-white/10"
    >
      <div className="h-full rounded-full bg-onyx-accent transition-[width]" style={{ width: `${value}%` }} />
    </div>
  );
}

export default function VisualCard({
  card,
  agentId,
  onChange,
}: {
  card: VisualCardRecord;
  agentId: string;
  onChange?: (card: VisualCardRecord) => void;
}) {
  return (
    <article className="mt-3 w-full max-w-3xl rounded-2xl border border-white/10 bg-onyx-950 p-4 text-sm">
      <Guard fallback={<p className="hint">Тази карта не може да се покаже.</p>}>
        <CardBody card={card} agentId={agentId} payload={card.payload || {}} onChange={onChange} />
      </Guard>
    </article>
  );
}

function CardBody({ card, agentId, payload, onChange }: BodyProps) {
  const type = String(payload.type || card.card_type || "");
  if (type === "plan_accordion") return <PlanAccordion card={card} agentId={agentId} payload={payload} onChange={onChange} />;
  if (type === "progress_kpi") return <ProgressKpi payload={payload} />;
  if (type === "donut_chart") return <DonutChart payload={payload} />;
  if (type === "diagram") return <DiagramCard payload={payload} />;
  if (type === "composite") {
    return (
      <div className="space-y-5">
        <h3 className="prose-text text-lg font-semibold">{String(payload.title || card.topic || "Карта")}</h3>
        {asArray<Payload>(payload.sections).map((section, index) => (
          <CardBody key={index} card={card} agentId={agentId} payload={section} onChange={onChange} />
        ))}
      </div>
    );
  }
  return <p className="hint">Тази карта не може да се покаже.</p>;
}

function PlanAccordion({ card, agentId, payload, onChange }: BodyProps) {
  const stages = asArray<Stage>(payload.stages).map((stage) => ({ ...stage, subtasks: asArray<Subtask>(stage.subtasks) }));
  const doneIn = (stage: Stage) => stage.subtasks.filter((item) => item.done).length;
  const total = stages.reduce((sum, stage) => sum + stage.subtasks.length, 0);
  const done = stages.reduce((sum, stage) => sum + doneIn(stage), 0);
  // Отворен е етапът, по който има още работа: при готови части това са „Следващи стъпки“.
  const current = Math.max(0, stages.findIndex((stage) => doneIn(stage) < stage.subtasks.length));
  const { busy, error, setError, run } = useAction();

  const toggle = (subtask: Subtask) =>
    run(subtask.id, async () => {
      const data = await send<{ card: VisualCardRecord }>(forAgent(`/api/visual-cards/${card.id}/subtask`, agentId), "PATCH", {
        subtask_id: subtask.id,
        done: !subtask.done,
      });
      onChange?.(data.card);
    });

  return (
    <section className="space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="prose-text font-semibold">{String(payload.title || "План")}</h3>
          {payload.subtitle ? <p className="text-xs text-slate-400">{String(payload.subtitle)}</p> : null}
        </div>
        <p className="shrink-0 text-lg font-semibold tabular-nums">
          {done}
          <span className="text-slate-400"> / {total}</span>
        </p>
      </div>
      <Bar value={total ? share((done / total) * 100) : 0} label="Напредък по плана" />
      <ErrorNote message={error} onClose={() => setError("")} />
      {stages.map((stage, index) => (
        <details key={`${index}-${stage.title}`} open={index === current} className="group rounded-xl bg-onyx-900">
          <summary className="flex min-h-11 list-none items-center gap-3 px-3 py-2 [&::-webkit-details-marker]:hidden">
            <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-onyx-700 text-xs font-semibold tabular-nums">
              {stage.icon || index + 1}
            </span>
            <span className="prose-text min-w-0 flex-1 font-medium">{stage.title}</span>
            <span className="text-xs tabular-nums text-slate-400">
              {doneIn(stage)}/{stage.subtasks.length}
            </span>
            <Icon name="down" className="h-4 w-4 transition-transform group-open:rotate-180" />
          </summary>
          <ul className="px-3 pb-2">
            {stage.subtasks.map((task) => (
              <li key={task.id}>
                <label className="flex min-h-11 cursor-pointer items-center gap-3">
                  <input
                    type="checkbox"
                    checked={Boolean(task.done)}
                    disabled={busy === task.id}
                    onChange={() => void toggle(task)}
                    className="h-5 w-5 shrink-0 accent-onyx-accent"
                  />
                  <span className={`prose-text min-w-0 ${task.done ? "text-slate-400 line-through" : ""}`}>{task.text}</span>
                  {task.note ? <span className="ml-auto max-w-[45%] text-right text-xs text-slate-400">{task.note}</span> : null}
                </label>
              </li>
            ))}
          </ul>
        </details>
      ))}
    </section>
  );
}

function ProgressKpi({ payload }: { payload: Payload }) {
  const items = asArray<{ label: string; value: number }>(payload.items);
  const metrics = asArray<{ label: string; value: string }>(payload.metrics);
  return (
    <section className="space-y-3">
      <h3 className="prose-text font-semibold">{String(payload.title || "Показатели")}</h3>
      {items.map((item) => (
        <div key={item.label}>
          <div className="mb-1 flex justify-between gap-2">
            <span className="prose-text">{item.label}</span>
            <span className="font-medium tabular-nums">{share(item.value)}%</span>
          </div>
          <Bar value={share(item.value)} label={item.label} />
        </div>
      ))}
      {payload.summary ? (
        <p className="prose-text rounded-xl bg-emerald-400/10 px-3 py-2 text-emerald-300">{String(payload.summary)}</p>
      ) : null}
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {metrics.map((item) => (
          <div key={item.label} className="min-w-0 rounded-xl bg-onyx-900 px-3 py-2">
            <dt className="prose-text text-xs text-slate-400">{item.label}</dt>
            <dd className="prose-text text-lg font-semibold tabular-nums">{item.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function DonutChart({ payload }: { payload: Payload }) {
  const slices = asArray<{ label: string; value: number; color: string }>(payload.slices);
  const total = slices.reduce((sum, item) => sum + (Number(item.value) || 0), 0) || 1;
  const radius = 42;
  const circumference = 2 * Math.PI * radius;
  const [active, setActive] = useState(-1);
  let offset = 0;
  return (
    <section className="space-y-3">
      <h3 className="prose-text font-semibold">{String(payload.title || "Разпределение")}</h3>
      <div className="flex flex-col items-center gap-4 sm:flex-row">
        <svg viewBox="0 0 120 120" className="h-36 w-36 shrink-0" aria-hidden="true">
          {slices.map((slice, index) => {
            const length = ((Number(slice.value) || 0) / total) * circumference;
            // A 1.5 gap keeps neighbouring slices apart without relying on colour alone.
            const visible = Math.max(0, length - (slices.length > 1 ? 1.5 : 0));
            const start = offset;
            offset += length;
            return (
              <circle
                key={slice.label}
                cx="60"
                cy="60"
                r={radius}
                fill="none"
                stroke={slice.color}
                strokeWidth={active === index ? 20 : 16}
                strokeDasharray={`${visible} ${circumference - visible}`}
                strokeDashoffset={-start}
                transform="rotate(-90 60 60)"
                onPointerEnter={() => setActive(index)}
                onPointerLeave={() => setActive(-1)}
              />
            );
          })}
        </svg>
        <ul className="w-full min-w-0 space-y-2">
          {slices.map((slice, index) => (
            <li key={slice.label} className={`flex items-center gap-2 ${active === index ? "text-white" : ""}`}>
              <span aria-hidden="true" className="h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: slice.color }} />
              <span className="prose-text min-w-0 flex-1">{slice.label}</span>
              {total === 100 ? null : (
                <span className="tabular-nums text-slate-400">{(Number(slice.value) || 0).toLocaleString("bg-BG")}</span>
              )}
              <span className="w-12 text-right font-medium tabular-nums">
                {share(((Number(slice.value) || 0) / total) * 100)}%
              </span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/** Older saved cards keep the English step names. */
const STEP_NAMES: Record<string, string> = {
  Observe: "Наблюдава",
  Reason: "Обмисля",
  Plan: "Планира",
  "Select Tool": "Избира как",
  Execute: "Изпълнява",
  Verify: "Проверява",
  Remember: "Запомня",
  Resume: "Продължава",
  Studio: "Студио",
  "FastAPI core": "Ядро на Onyx",
  "Postgres + Native Automations": "База данни и автоматизации",
  "Ollama onyx:core / onyx:deep": "Локални езикови модели",
};

function DiagramCard({ payload }: { payload: Payload }) {
  const cycle = asArray<string>(payload.cycle);
  const layers = asArray<string>(payload.layers);
  return (
    <section className="space-y-3">
      <h3 className="prose-text font-semibold">{String(payload.title || "Как работи")}</h3>
      <ol className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {cycle.map((label, index) => (
          <li key={label} className="flex min-w-0 items-center gap-2 rounded-xl border border-onyx-accent/30 bg-onyx-900 px-3 py-2">
            <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-onyx-accent/20 text-xs font-semibold tabular-nums text-[#c5d1ff]">
              {index + 1}
            </span>
            <span className="prose-text min-w-0">{STEP_NAMES[label] || label}</span>
          </li>
        ))}
      </ol>
      <ul className="space-y-1">
        {layers.map((layer) => (
          <li key={layer} className="prose-text rounded-xl bg-onyx-900 px-3 py-2 text-slate-300">
            {STEP_NAMES[layer] || layer}
          </li>
        ))}
      </ul>
    </section>
  );
}
