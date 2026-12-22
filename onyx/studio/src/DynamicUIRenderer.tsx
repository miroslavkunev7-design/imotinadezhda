import { useMemo, useState } from "react";
import { Icon } from "./icons";

type Node = Record<string, unknown>;

const asList = (value: unknown): Node[] => (Array.isArray(value) ? (value as Node[]) : []);
const text = (value: unknown) => String(value ?? "");

const TONE: Record<string, string> = {
  good: "bg-emerald-400/15 text-emerald-200",
  warn: "bg-amber-400/15 text-amber-100",
  bad: "bg-rose-400/15 text-rose-100",
  calm: "bg-onyx-accent/15 text-[#c5d1ff]",
};

export type SurfaceRecord = {
  type?: string;
  title?: string;
  capability?: number;
  [key: string]: unknown;
};

function NodeView({ node }: { node: Node }) {
  const kind = text(node.kind || node.type);
  if (kind === "text") return <p className="prose-text text-sm text-slate-200">{text(node.text)}</p>;
  if (kind === "badge") {
    return <span className={`tag ${TONE[text(node.tone)] || TONE.calm}`}>{text(node.text)}</span>;
  }
  if (kind === "metric") {
    return (
      <div className="min-w-0 rounded-xl bg-onyx-900 px-3 py-2">
        <p className="prose-text text-xs text-slate-400">{text(node.label)}</p>
        <p className="prose-text text-lg font-semibold tabular-nums">{text(node.value)}</p>
        {node.hint ? <p className="hint">{text(node.hint)}</p> : null}
      </div>
    );
  }
  if (kind === "callout") {
    return <p className={`prose-text rounded-xl px-3 py-2 text-sm ${TONE[text(node.tone)] || TONE.calm}`}>{text(node.text)}</p>;
  }
  if (kind === "button") {
    return (
      <button
        type="button"
        className="btn-soft min-h-11 w-full sm:w-auto"
        onClick={() => {
          const value = text(node.value || node.label);
          if (node.action === "copy" && value) void navigator.clipboard?.writeText(value);
        }}
      >
        {text(node.label) || "Действие"}
      </button>
    );
  }
  if (kind === "card") {
    return (
      <section className="min-w-0 space-y-2 rounded-xl bg-onyx-900 p-3">
        {node.title ? <h4 className="prose-text font-medium">{text(node.title)}</h4> : null}
        {node.body ? <p className="prose-text text-sm text-slate-300">{text(node.body)}</p> : null}
        {asList(node.children).map((child, index) => (
          <NodeView key={index} node={child} />
        ))}
      </section>
    );
  }
  if (kind === "grid") {
    const columns = Math.max(1, Math.min(3, Number(node.columns) || 2));
    return (
      <div className={`grid min-w-0 gap-2 ${columns === 1 ? "grid-cols-1" : columns === 3 ? "grid-cols-1 sm:grid-cols-3" : "grid-cols-1 sm:grid-cols-2"}`}>
        {asList(node.children).map((child, index) => (
          <NodeView key={index} node={child} />
        ))}
      </div>
    );
  }
  if (kind === "tabs") {
    return <Tabs node={node} />;
  }
  if (kind === "checklist") {
    return <Checklist node={node} />;
  }
  if (kind === "accordion") {
    return (
      <div className="space-y-2">
        {asList(node.items).map((item, index) => (
          <details key={index} open={index === 0} className="group rounded-xl bg-onyx-900">
            <summary className="flex min-h-11 list-none items-center gap-2 px-3 py-2 [&::-webkit-details-marker]:hidden">
              <span className="prose-text min-w-0 flex-1 font-medium">{text(item.title)}</span>
              <Icon name="down" className="h-4 w-4 transition-transform group-open:rotate-180" />
            </summary>
            <div className="space-y-2 px-3 pb-3">
              {item.body ? <p className="prose-text text-sm text-slate-300">{text(item.body)}</p> : null}
              {asList(item.children).map((child, childIndex) => (
                <NodeView key={childIndex} node={child} />
              ))}
            </div>
          </details>
        ))}
      </div>
    );
  }
  return null;
}

function Tabs({ node }: { node: Node }) {
  const tabs = asList(node.tabs);
  const [active, setActive] = useState(0);
  const current = tabs[active] || tabs[0];
  return (
    <div className="min-w-0 space-y-2">
      <div className="scroll-row">
        {tabs.map((tab, index) => (
          <button
            key={`${text(tab.label)}-${index}`}
            type="button"
            onClick={() => setActive(index)}
            className={`chip ${index === active ? "bg-onyx-accent font-medium text-onyx-950" : "bg-onyx-800 text-slate-200"}`}
          >
            {text(tab.label) || `Таб ${index + 1}`}
          </button>
        ))}
      </div>
      <div className="space-y-2">
        {asList(current?.children).map((child, index) => (
          <NodeView key={index} node={child} />
        ))}
      </div>
    </div>
  );
}

function Checklist({ node }: { node: Node }) {
  const initial = asList(node.items).map((item, index) => ({
    id: text(item.id) || `item-${index}`,
    text: text(item.text || item.label),
    done: Boolean(item.done),
  }));
  const [items, setItems] = useState(initial);
  return (
    <ul className="space-y-1">
      {items.map((item) => (
        <li key={item.id}>
          <label className="flex min-h-11 cursor-pointer items-center gap-3">
            <input
              type="checkbox"
              checked={item.done}
              onChange={() => setItems((current) => current.map((row) => (row.id === item.id ? { ...row, done: !row.done } : row)))}
              className="h-5 w-5 shrink-0 accent-onyx-accent"
            />
            <span className={`prose-text min-w-0 ${item.done ? "text-slate-400 line-through" : ""}`}>{item.text}</span>
          </label>
        </li>
      ))}
    </ul>
  );
}

export function InteractiveCard({ spec }: { spec: SurfaceRecord }) {
  const facts = asList(spec.facts);
  const actions = asList(spec.actions);
  return (
    <article className="mt-3 w-full min-w-0 max-w-3xl rounded-2xl border border-white/10 bg-onyx-950 p-4 text-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="prose-text text-lg font-semibold">{text(spec.title) || "Карта"}</h3>
          {spec.subtitle ? <p className="hint">{text(spec.subtitle)}</p> : null}
        </div>
        {spec.badge ? <span className={`tag ${TONE.good}`}>{text(spec.badge)}</span> : null}
      </div>
      {spec.body ? <p className="prose-text mt-2 text-slate-300">{text(spec.body)}</p> : null}
      <dl className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
        {facts.map((fact, index) => (
          <div key={index} className="min-w-0 rounded-xl bg-onyx-900 px-3 py-2">
            {fact.label ? <dt className="text-xs text-slate-400">{text(fact.label)}</dt> : null}
            <dd className="prose-text font-medium">{text(fact.value)}</dd>
          </div>
        ))}
      </dl>
      {actions.length ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {actions.map((action, index) => (
            <button
              key={index}
              type="button"
              className="btn-soft min-h-11"
              onClick={() => {
                const value = text(action.value || action.label);
                if (value) void navigator.clipboard?.writeText(value);
              }}
            >
              {text(action.label)}
            </button>
          ))}
        </div>
      ) : null}
    </article>
  );
}

export function ChartCard({ spec }: { spec: SurfaceRecord }) {
  const series = asList(spec.series);
  const kind = text(spec.chart) || "bar";
  const max = Math.max(1, ...series.map((item) => Number(item.value) || 0));
  const total = series.reduce((sum, item) => sum + (Number(item.value) || 0), 0) || 1;
  return (
    <article className="mt-3 w-full min-w-0 max-w-3xl rounded-2xl border border-white/10 bg-onyx-950 p-4 text-sm">
      <h3 className="prose-text font-semibold">{text(spec.title) || "Графика"}</h3>
      {kind === "donut" ? (
        <ul className="mt-3 space-y-2">
          {series.map((item, index) => (
            <li key={index} className="flex min-h-11 items-center gap-2">
              <span className="h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: text(item.color) || "#8aa4ff" }} />
              <span className="prose-text min-w-0 flex-1">{text(item.label)}</span>
              <span className="tabular-nums">{Math.round(((Number(item.value) || 0) / total) * 100)}%</span>
            </li>
          ))}
        </ul>
      ) : (
        <ul className="mt-3 space-y-2">
          {series.map((item, index) => {
            const value = Number(item.value) || 0;
            const width = Math.max(4, Math.round((value / max) * 100));
            return (
              <li key={index} className="min-w-0">
                <div className="mb-1 flex justify-between gap-2">
                  <span className="prose-text">{text(item.label)}</span>
                  <span className="tabular-nums text-slate-300">{value.toLocaleString("bg-BG")}</span>
                </div>
                <div className="h-3 overflow-hidden rounded-full bg-white/10">
                  <div className="h-full rounded-full" style={{ width: `${width}%`, backgroundColor: text(item.color) || "#8aa4ff" }} />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </article>
  );
}

export function FormCard({ spec }: { spec: SurfaceRecord }) {
  const fields = asList(spec.fields);
  const [values, setValues] = useState<Record<string, string>>({});
  const [sent, setSent] = useState("");
  const set = (id: string, value: string) => setValues((current) => ({ ...current, [id]: value }));
  return (
    <form
      className="mt-3 w-full min-w-0 max-w-3xl space-y-3 rounded-2xl border border-white/10 bg-onyx-950 p-4 text-sm"
      onSubmit={(event) => {
        event.preventDefault();
        const missing = fields.find((field) => field.required && !String(values[text(field.id)] || "").trim());
        setSent(missing ? `Попълни ${text(missing.label)}.` : "Формата е записана локално в този разговор.");
      }}
    >
      <h3 className="prose-text font-semibold">{text(spec.title) || "Форма"}</h3>
      {fields.map((field) => {
        const id = text(field.id);
        const kind = text(field.kind) || "text";
        return (
          <label key={id} className="block min-w-0">
            <span className="mb-1 block text-slate-300">{text(field.label)}</span>
            {kind === "textarea" ? (
              <textarea className="field min-h-24" value={values[id] || ""} placeholder={text(field.placeholder)} onChange={(event) => set(id, event.target.value)} />
            ) : kind === "select" ? (
              <select className="field" value={values[id] || ""} onChange={(event) => set(id, event.target.value)}>
                <option value="">Избери…</option>
                {(Array.isArray(field.options) ? field.options : []).map((option) => (
                  <option key={text(option)} value={text(option)}>
                    {text(option)}
                  </option>
                ))}
              </select>
            ) : kind === "checkbox" ? (
              <span className="flex min-h-11 items-center gap-3">
                <input
                  type="checkbox"
                  className="h-5 w-5 accent-onyx-accent"
                  checked={values[id] === "да"}
                  onChange={(event) => set(id, event.target.checked ? "да" : "")}
                />
                <span>{text(field.placeholder) || text(field.label)}</span>
              </span>
            ) : (
              <input
                className="field"
                type={kind === "number" ? "number" : kind === "email" ? "email" : "text"}
                value={values[id] || ""}
                placeholder={text(field.placeholder)}
                onChange={(event) => set(id, event.target.value)}
              />
            )}
          </label>
        );
      })}
      <button type="submit" className="btn-primary min-h-11 w-full sm:w-auto">
        {text(spec.submit_label) || "Изпрати"}
      </button>
      {sent ? <p className="hint">{sent}</p> : null}
    </form>
  );
}

export default function DynamicUIRenderer({ spec }: { spec: SurfaceRecord }) {
  const layout = useMemo(() => asList(spec.layout), [spec.layout]);
  return (
    <article className="mt-3 w-full min-w-0 max-w-3xl space-y-3 rounded-2xl border border-white/10 bg-onyx-950 p-4 text-sm">
      <h3 className="prose-text text-lg font-semibold">{text(spec.title) || "Динамичен изглед"}</h3>
      {layout.map((node, index) => (
        <NodeView key={index} node={node} />
      ))}
    </article>
  );
}
