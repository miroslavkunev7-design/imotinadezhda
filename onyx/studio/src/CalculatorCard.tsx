import { ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { errorText, forAgent, send } from "./api";
import type { SurfaceRecord } from "./DynamicUIRenderer";
import { Icon } from "./icons";
import { CopyButton, DraftButton, SurfaceCard, useSurface } from "./surface";
import { ErrorNote, Labeled, Spinner } from "./ui";

type Value = string | number | boolean;
type Field = { id: string; label: string; kind: string; unit?: string; min?: number; max?: number; step?: number; required?: boolean; hint?: string; options?: Array<{ value: string; label: string }>; value?: Value };
type Line = { label: string; text: string; note?: string };
type Result = { ok: boolean; missing: string[]; errors: Record<string, string>; lines: Line[]; total: { label: string; text: string } | null; note: string };

const EMPTY: Result = { ok: false, missing: [], errors: {}, lines: [], total: null, note: "" };
/** The person is still typing; one question to the server after they stop is enough. */
const PAUSE = 250;

const shown = (value: Value | undefined) => (typeof value === "number" ? String(value).replace(".", ",") : String(value ?? ""));

export function CalculatorBody({ spec }: { spec: SurfaceRecord }) {
  const { agentId } = useSurface();
  const fields = useMemo(() => (Array.isArray(spec.fields) ? (spec.fields as Field[]) : []), [spec.fields]);
  const [values, setValues] = useState<Record<string, Value>>(() => Object.fromEntries(fields.map((field) => [field.id, field.kind === "checkbox" ? field.value === true : shown(field.value)])));
  const [result, setResult] = useState<Result>({ ...EMPTY, ...((spec.result as Partial<Result>) || {}) });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const turn = useRef(0);
  const touched = useRef(false);

  useEffect(() => {
    if (!touched.current) return;
    const mine = ++turn.current;
    const timer = window.setTimeout(async () => {
      setBusy(true);
      try {
        const data = await send<{ result: Result }>(forAgent("/api/calculators/evaluate", agentId), "POST", { spec: { ...spec, values: undefined, result: undefined }, values, agent_id: agentId });
        if (mine !== turn.current) return;
        setResult({ ...EMPTY, ...data.result });
        setError("");
      } catch (err) {
        if (mine === turn.current) setError(errorText(err, "Сметката не мина. Опитай пак."));
      } finally {
        if (mine === turn.current) setBusy(false);
      }
    }, PAUSE);
    return () => window.clearTimeout(timer);
  }, [values, spec, agentId]);
  useEffect(
    () => () => {
      turn.current += 1;
    },
    [],
  );

  const put = (id: string, value: Value) => {
    touched.current = true;
    setValues((current) => ({ ...current, [id]: value }));
  };
  const title = String(spec.title || "Калкулатор");
  const inputs = fields.flatMap((field) => {
    const value = values[field.id];
    if (value === "" || value === false || value === undefined) return [];
    const text = field.kind === "select" ? field.options?.find((option) => option.value === value)?.label || String(value) : value === true ? "да" : `${value}${field.unit ? ` ${field.unit}` : ""}`;
    return [`${field.label}: ${text}`];
  });
  const report = [title, ...inputs, "", ...result.lines.map((line) => `${line.label}: ${line.text}`), ...(result.total ? [`${result.total.label}: ${result.total.text}`] : [])].join("\n");
  const general = result.errors[""] || "";
  const last = result.lines[result.lines.length - 1];
  const lines = result.total && last?.label === result.total.label && last.text === result.total.text ? result.lines.slice(0, -1) : result.lines;

  // What the question already filled in stands in front; the rest waits behind one press. The split is made once, so no
  // field jumps away while the person types in it.
  const [front, rest] = useMemo(() => {
    const given = (field: Field) => field.required || (field.value !== "" && field.value !== false && field.value !== undefined);
    const extra = fields.filter((field) => !given(field));
    return extra.length > 3 ? [fields.filter(given), extra] : [fields, []];
  }, [fields]);
  const grid = (items: Field[]) => (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      {items.map((field) => (
        <CalculatorField key={field.id} field={field} value={values[field.id]} problem={result.errors[field.id] || ""} onChange={(value) => put(field.id, value)} />
      ))}
    </div>
  );

  return (
    <div className="min-w-0 space-y-3">
      {grid(front)}
      {rest.length ? (
        <More label="Още данни за по-точна сметка" open={rest.some((field) => result.errors[field.id])}>
          {grid(rest)}
        </More>
      ) : null}
      <ErrorNote message={error} onRetry={() => put(fields[0].id, values[fields[0].id])} />
      <div aria-live="polite" aria-busy={busy} className={`space-y-2 rounded-xl bg-onyx-900 p-3 transition-opacity ${busy ? "opacity-60" : ""}`}>
        {result.total ? (
          <div className="flex flex-wrap items-baseline justify-between gap-x-4">
            <p className="prose-text text-slate-300">{result.total.label}</p>
            <p className="text-2xl font-semibold tabular-nums">{result.total.text}</p>
          </div>
        ) : general ? (
          <p className="text-amber-100">Не може да се сметне: {general}.</p>
        ) : Object.keys(result.errors).length ? (
          <p className="text-amber-100">Поправи отбелязаните полета.</p>
        ) : (
          <p className="text-slate-300">{result.missing.length ? `Попълни: ${result.missing.join(", ")}.` : "Попълни полетата."}</p>
        )}
        {lines.length > 4 ? (
          <More label="Как се получава">
            <Lines lines={lines} note={result.note} />
          </More>
        ) : (
          <Lines lines={lines} note={result.note} />
        )}
        {busy ? (
          <span className="sr-only">
            <Spinner label="Смятам…" />
          </span>
        ) : null}
      </div>
      {result.total ? (
        <div className="flex flex-wrap gap-2">
          <CopyButton text={report} label="Копирай сметката" />
          <DraftButton text={report} title={title} />
        </div>
      ) : null}
    </div>
  );
}

function More({ label, open, children }: { label: string; open?: boolean; children: ReactNode }) {
  return (
    <details open={open || undefined} className="group/inner rounded-xl border border-white/10">
      <summary className="flex min-h-11 list-none items-center gap-2 px-3 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 flex-1">{label}</span>
        <Icon name="down" className="h-4 w-4 transition-transform group-open/inner:rotate-180" />
      </summary>
      <div className="px-3 pb-3">{children}</div>
    </details>
  );
}

function Lines({ lines, note }: { lines: Line[]; note: string }) {
  return (
    <>
      {lines.length ? (
        <dl className="divide-y divide-white/10 border-t border-white/10">
          {lines.map((line, index) => (
            <div key={index} className="flex items-baseline justify-between gap-4 py-2">
              <dt className="prose-text min-w-0 text-slate-300">
                {line.label}
                {line.note ? <span className="block text-xs text-slate-400">{line.note}</span> : null}
              </dt>
              <dd className="shrink-0 tabular-nums">{line.text}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {note ? <p className="hint prose-text">{note}</p> : null}
    </>
  );
}

function CalculatorField({ field, value, problem, onChange }: { field: Field; value: Value | undefined; problem: string; onChange: (value: Value) => void }) {
  if (field.kind === "checkbox") {
    return (
      <label className="flex min-h-11 cursor-pointer items-center gap-3 self-end">
        <input type="checkbox" className="h-5 w-5 shrink-0 accent-onyx-accent" checked={value === true} onChange={(event) => onChange(event.target.checked)} />
        <span className="prose-text min-w-0">
          {field.label}
          {field.hint ? <span className="block text-xs text-slate-400">{field.hint}</span> : null}
        </span>
      </label>
    );
  }
  return (
    <div className="min-w-0">
      <Labeled label={field.unit ? `${field.label}, ${field.unit}` : field.label} hint={problem ? undefined : field.hint}>
        {(id) =>
          field.kind === "select" ? (
            <select id={id} className="field" value={String(value ?? "")} onChange={(event) => onChange(event.target.value)}>
              {value ? null : <option value="">Избери…</option>}
              {(field.options || []).map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          ) : (
            <input
              id={id}
              className={`field text-right tabular-nums ${problem ? "!border-rose-400" : ""}`}
              inputMode="decimal"
              autoComplete="off"
              aria-invalid={Boolean(problem)}
              value={String(value ?? "")}
              onChange={(event) => onChange(event.target.value)}
            />
          )
        }
      </Labeled>
      {problem ? (
        <p role="alert" className="mt-1 text-sm text-rose-200">
          {field.label}: {problem}
        </p>
      ) : null}
    </div>
  );
}

export default function CalculatorCard({ spec }: { spec: SurfaceRecord }) {
  return (
    <SurfaceCard title={String(spec.title || "Калкулатор")}>
      <CalculatorBody spec={spec} />
    </SurfaceCard>
  );
}
