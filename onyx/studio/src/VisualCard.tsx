import { useState } from "react";
import { api } from "./api";

export type VisualCardRecord = {
  id: string;
  topic?: string;
  card_type?: string;
  payload: Record<string, unknown>;
};

type Subtask = { id: string; text: string; done?: boolean };
type Stage = { title: string; icon?: string; subtasks: Subtask[] };

function asArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

export default function VisualCard({
  card,
  onChange,
}: {
  card: VisualCardRecord;
  onChange?: (card: VisualCardRecord) => void;
}) {
  return (
    <article className="mt-3 w-full max-w-3xl rounded-2xl border border-white/10 bg-onyx-950 p-3 text-sm">
      <CardBody card={card} payload={card.payload} onChange={onChange} />
    </article>
  );
}

function CardBody({
  card,
  payload,
  onChange,
}: {
  card: VisualCardRecord;
  payload: Record<string, unknown>;
  onChange?: (card: VisualCardRecord) => void;
}) {
  const type = String(payload.type || card.card_type || "");
  if (type === "plan_accordion") return <PlanAccordion card={card} payload={payload} onChange={onChange} />;
  if (type === "progress_kpi") return <ProgressKpi payload={payload} />;
  if (type === "donut_chart") return <DonutChart payload={payload} />;
  if (type === "diagram") return <DiagramCard payload={payload} />;
  if (type === "composite") {
    return (
      <div className="space-y-3">
        <h3 className="text-base font-semibold">{String(payload.title || card.topic || "Карта")}</h3>
        {asArray<Record<string, unknown>>(payload.sections).map((section, index) => (
          <CardBody key={index} card={card} payload={section} onChange={onChange} />
        ))}
      </div>
    );
  }
  return <p className="text-slate-400">Непозната карта</p>;
}

function PlanAccordion({
  card,
  payload,
  onChange,
}: {
  card: VisualCardRecord;
  payload: Record<string, unknown>;
  onChange?: (card: VisualCardRecord) => void;
}) {
  const stages = asArray<Stage>(payload.stages);
  const total = stages.reduce((sum, stage) => sum + stage.subtasks.length, 0);
  const done = stages.reduce((sum, stage) => sum + stage.subtasks.filter((item) => item.done).length, 0);
  const percent = total ? Math.round((done / total) * 100) : 0;
  const [open, setOpen] = useState<Record<number, boolean>>({ 0: true });

  async function toggle(subtask: Subtask) {
    const data = (await api(`/api/visual-cards/${card.id}/subtask`, {
      method: "PATCH",
      body: JSON.stringify({ subtask_id: subtask.id, done: !subtask.done }),
    })) as { card: VisualCardRecord };
    onChange?.(data.card);
  }

  return (
    <section className="space-y-2">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="font-semibold">{String(payload.title || "План")}</h3>
          <p className="text-xs text-slate-400">
            {String(payload.subtitle || "")} · {done}/{total}
          </p>
        </div>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-onyx-800">
        <div className="h-full bg-onyx-accent" style={{ width: `${percent}%` }} />
      </div>
      {stages.map((stage, index) => (
        <div key={stage.title} className="rounded-xl bg-onyx-900">
          <button
            className="flex w-full items-center gap-2 px-3 py-2 text-left"
            onClick={() => setOpen((current) => ({ ...current, [index]: !current[index] }))}
          >
            <span className="grid h-7 w-7 place-items-center rounded-full bg-onyx-800 text-xs">{stage.icon || index + 1}</span>
            <span className="flex-1">
              <span className="block font-medium">
                {index + 1}. {stage.title}
              </span>
              <span className="text-xs text-slate-400">
                {stage.subtasks.filter((item) => item.done).length}/{stage.subtasks.length} подзадачи
              </span>
            </span>
            <span>{open[index] ? "▾" : "▸"}</span>
          </button>
          {open[index] ? (
            <ul className="space-y-1 px-3 pb-3">
              {stage.subtasks.map((task) => (
                <li key={task.id}>
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked={Boolean(task.done)} onChange={() => toggle(task).catch(() => undefined)} />
                    <span className={task.done ? "text-slate-500 line-through" : ""}>{task.text}</span>
                  </label>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ))}
    </section>
  );
}

function ProgressKpi({ payload }: { payload: Record<string, unknown> }) {
  const items = asArray<{ label: string; value: number }>(payload.items);
  const metrics = asArray<{ label: string; value: string }>(payload.metrics);
  return (
    <section className="space-y-2">
      <h3 className="font-semibold">{String(payload.title || "KPI")}</h3>
      {items.map((item) => (
        <div key={item.label}>
          <div className="flex justify-between text-xs">
            <span>{item.label}</span>
            <span>{item.value}%</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-onyx-800">
            <div className="h-full bg-onyx-accent" style={{ width: `${Math.max(0, Math.min(100, item.value))}%` }} />
          </div>
        </div>
      ))}
      <p className="rounded-xl bg-emerald-950 px-3 py-2 text-emerald-300">{String(payload.summary || "")}</p>
      <div className="grid grid-cols-2 gap-2">
        {metrics.map((item) => (
          <div key={item.label} className="rounded-xl bg-onyx-900 px-3 py-2">
            <p className="text-xs text-slate-400">{item.label}</p>
            <p className="font-semibold">{item.value}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

function DonutChart({ payload }: { payload: Record<string, unknown> }) {
  const slices = asArray<{ label: string; value: number; color: string }>(payload.slices);
  const total = slices.reduce((sum, item) => sum + item.value, 0) || 1;
  const [hover, setHover] = useState<string>("");
  let offset = 0;
  const radius = 42;
  const circumference = 2 * Math.PI * radius;
  return (
    <section className="space-y-2">
      <h3 className="font-semibold">{String(payload.title || "Donut")}</h3>
      <div className="flex flex-col items-center gap-3 sm:flex-row">
        <svg viewBox="0 0 120 120" className="h-36 w-36" role="img">
          {slices.map((slice) => {
            const length = (slice.value / total) * circumference;
            const circle = (
              <circle
                key={slice.label}
                cx="60"
                cy="60"
                r={radius}
                fill="none"
                stroke={slice.color}
                strokeWidth="16"
                strokeDasharray={`${length} ${circumference - length}`}
                strokeDashoffset={-offset}
                transform="rotate(-90 60 60)"
                onMouseEnter={() => setHover(`${slice.label}: ${slice.value}`)}
                onMouseLeave={() => setHover("")}
              />
            );
            offset += length;
            return circle;
          })}
        </svg>
        <ul className="space-y-1 text-xs">
          {slices.map((slice) => (
            <li key={slice.label} className="flex items-center gap-2">
              <span className="h-2 w-2 rounded-full" style={{ background: slice.color }} />
              {slice.label} · {slice.value}
            </li>
          ))}
          {hover ? <li className="text-onyx-accent">{hover}</li> : null}
        </ul>
      </div>
    </section>
  );
}

function DiagramCard({ payload }: { payload: Record<string, unknown> }) {
  const cycle = asArray<string>(payload.cycle);
  const layers = asArray<string>(payload.layers);
  return (
    <section className="space-y-3">
      <h3 className="font-semibold">{String(payload.title || "Диаграма")}</h3>
      <svg viewBox="0 0 320 220" className="h-auto w-full" role="img">
        <circle cx="160" cy="100" r="28" fill="#151922" stroke="#8aa4ff" />
        <text x="160" y="104" textAnchor="middle" fill="#e8ecf4" fontSize="10">
          Onyx
        </text>
        {cycle.map((label, index) => {
          const angle = (Math.PI * 2 * index) / cycle.length - Math.PI / 2;
          const x = 160 + Math.cos(angle) * 78;
          const y = 100 + Math.sin(angle) * 62;
          return (
            <g key={label}>
              <circle cx={x} cy={y} r="18" fill="#1d2330" stroke="#8aa4ff" />
              <text x={x} y={y + 3} textAnchor="middle" fill="#e8ecf4" fontSize="6">
                {label}
              </text>
            </g>
          );
        })}
      </svg>
      <div className="grid gap-2 sm:grid-cols-2">
        {layers.map((layer) => (
          <div key={layer} className="rounded-xl bg-onyx-900 px-3 py-2 text-xs">
            {layer}
          </div>
        ))}
      </div>
    </section>
  );
}
