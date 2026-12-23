import { lazy, Suspense, useMemo, useState } from "react";
import { CalculatorBody } from "./CalculatorCard";
import { ChartBody } from "./ChartCard";
import { FormBody } from "./FormCard";
import { Icon } from "./icons";
import { DataTable, tableColumns } from "./InteractiveTable";
import type { Row } from "./numbers";
import { ActionButton, SurfaceCard, useSurface } from "./surface";
import { Loading } from "./ui";

// The map library is heavy, and most conversations never show a map.
const MapBody = lazy(() => import("./MapCard").then((module) => ({ default: module.MapBody })));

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

/** A chart, a table, a form, a map or a calculator that stands inside a composed view. */
function Embedded({ kind, spec }: { kind: string; spec: SurfaceRecord }) {
  const title = text(spec.title);
  return (
    <section className="min-w-0 space-y-2 rounded-xl bg-onyx-900 p-3">
      {title ? <h4 className="prose-text font-medium">{title}</h4> : null}
      {kind === "chart" ? <ChartBody spec={spec} /> : null}
      {kind === "table" ? <EmbeddedTable spec={spec} title={title} /> : null}
      {kind === "form" ? <FormBody spec={spec} /> : null}
      {kind === "calculator" ? <CalculatorBody spec={spec} /> : null}
      {kind === "map" ? (
        <Suspense fallback={<Loading label="Отварям картата…" />}>
          <MapBody spec={spec} />
        </Suspense>
      ) : null}
    </section>
  );
}

function EmbeddedTable({ spec, title }: { spec: SurfaceRecord; title: string }) {
  const columns = useMemo(() => tableColumns(spec.columns), [spec.columns]);
  const rows = useMemo(() => (Array.isArray(spec.rows) ? (spec.rows as Row[]) : []), [spec.rows]);
  return <DataTable columns={columns} rows={rows} title={title || "Таблица"} />;
}

const EMBEDDED = new Set(["chart", "table", "form", "map", "calculator"]);

function NodeView({ node, title }: { node: Node; title: string }) {
  const kind = text(node.kind || node.type);
  if (EMBEDDED.has(kind)) return <Embedded kind={kind} spec={(node.spec || {}) as SurfaceRecord} />;
  if (kind === "text") return <p className="prose-text whitespace-pre-line text-slate-200">{text(node.text)}</p>;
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
    return <p className={`prose-text whitespace-pre-line rounded-xl px-3 py-2 ${TONE[text(node.tone)] || TONE.calm}`}>{text(node.text)}</p>;
  }
  if (kind === "button") return <ActionButton action={node} title={title} />;
  if (kind === "card") {
    return (
      <section className="min-w-0 space-y-2 rounded-xl bg-onyx-900 p-3">
        {node.title ? <h4 className="prose-text font-medium">{text(node.title)}</h4> : null}
        {node.body ? <p className="prose-text whitespace-pre-line text-slate-300">{text(node.body)}</p> : null}
        {asList(node.children).map((child, index) => (
          <NodeView key={index} node={child} title={title} />
        ))}
      </section>
    );
  }
  if (kind === "grid") {
    const columns = Math.max(1, Math.min(3, Number(node.columns) || 2));
    return (
      <div className={`grid min-w-0 gap-2 ${columns === 1 ? "grid-cols-1" : columns === 3 ? "grid-cols-1 sm:grid-cols-3" : "grid-cols-1 sm:grid-cols-2"}`}>
        {asList(node.children).map((child, index) => (
          <NodeView key={index} node={child} title={title} />
        ))}
      </div>
    );
  }
  if (kind === "tabs") {
    return <Tabs node={node} title={title} />;
  }
  if (kind === "checklist") {
    return <Checklist node={node} title={title} />;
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
              {item.body ? <p className="prose-text whitespace-pre-line text-slate-300">{text(item.body)}</p> : null}
              {asList(item.children).map((child, childIndex) => (
                <NodeView key={childIndex} node={child} title={title} />
              ))}
            </div>
          </details>
        ))}
      </div>
    );
  }
  return null;
}

function Tabs({ node, title }: { node: Node; title: string }) {
  const tabs = asList(node.tabs);
  const [active, setActive] = useState(0);
  const current = tabs[active] || tabs[0];
  return (
    <div className="min-w-0 space-y-2">
      <div role="tablist" className="scroll-row">
        {tabs.map((tab, index) => (
          <button
            key={`${text(tab.label)}-${index}`}
            type="button"
            role="tab"
            aria-selected={index === active}
            onClick={() => setActive(index)}
            className={`chip ${index === active ? "bg-onyx-accent font-medium text-onyx-950" : "bg-onyx-800 text-slate-200"}`}
          >
            {text(tab.label) || `Раздел ${index + 1}`}
          </button>
        ))}
      </div>
      <div role="tabpanel" className="space-y-2">
        {asList(current?.children).map((child, index) => (
          <NodeView key={index} node={child} title={title} />
        ))}
      </div>
    </div>
  );
}

/** The ticks of a list inside a view stay in this browser. A plan, whose ticks every device sees, is a card of its own. */
function Checklist({ node, title }: { node: Node; title: string }) {
  const { agentId } = useSurface();
  const rows = asList(node.items).map((item, index) => ({ id: text(item.id) || `item-${index}`, text: text(item.text || item.label), done: item.done === true }));
  const key = `onyx-ticks:${agentId}:${title}:${rows.map((row) => row.text).join("|")}`.slice(0, 600);
  const [ticks, setTicks] = useState<Record<string, boolean>>(() => {
    try {
      return JSON.parse(localStorage.getItem(key) || "{}") as Record<string, boolean>;
    } catch {
      return {};
    }
  });
  const toggle = (id: string, done: boolean) => {
    const next = { ...ticks, [id]: done };
    setTicks(next);
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      // A private window keeps nothing; the ticks then live as long as the page.
    }
  };
  return (
    <ul className="space-y-1">
      {rows.map((row) => {
        const done = ticks[row.id] ?? row.done;
        return (
          <li key={row.id}>
            <label className="flex min-h-11 cursor-pointer items-center gap-3">
              <input type="checkbox" checked={done} onChange={() => toggle(row.id, !done)} className="h-5 w-5 shrink-0 accent-onyx-accent" />
              <span className={`prose-text min-w-0 ${done ? "text-slate-400 line-through" : ""}`}>{row.text}</span>
            </label>
          </li>
        );
      })}
    </ul>
  );
}

export function InteractiveCard({ spec }: { spec: SurfaceRecord }) {
  const facts = asList(spec.facts);
  const actions = asList(spec.actions);
  const title = text(spec.title) || "Карта";
  return (
    <SurfaceCard title={title} tools={spec.badge ? <span className={`tag ${TONE.good}`}>{text(spec.badge)}</span> : null}>
      {spec.subtitle ? <p className="hint prose-text !mt-0">{text(spec.subtitle)}</p> : null}
      {spec.body ? <p className="prose-text whitespace-pre-line text-slate-300">{text(spec.body)}</p> : null}
      {facts.length ? (
        <dl className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {facts.map((fact, index) => (
            <div key={index} className="min-w-0 rounded-xl bg-onyx-900 px-3 py-2">
              {fact.label ? <dt className="prose-text text-xs text-slate-400">{text(fact.label)}</dt> : null}
              <dd className="prose-text font-medium">{text(fact.value)}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {actions.length ? (
        <div className="flex flex-wrap gap-2">
          {actions.map((action, index) => (
            <ActionButton key={index} action={action} title={title} />
          ))}
        </div>
      ) : null}
    </SurfaceCard>
  );
}

export default function DynamicUIRenderer({ spec }: { spec: SurfaceRecord }) {
  const layout = useMemo(() => asList(spec.layout), [spec.layout]);
  const title = text(spec.title) || "Преглед";
  return (
    <SurfaceCard title={title}>
      {layout.map((node, index) => (
        <NodeView key={index} node={node} title={title} />
      ))}
    </SurfaceCard>
  );
}
