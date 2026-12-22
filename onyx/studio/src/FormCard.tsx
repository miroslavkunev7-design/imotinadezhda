import { FormEvent, useCallback, useEffect, useState } from "react";
import { api, ApiError, errorText, forAgent, saveBlob, send } from "./api";
import type { SurfaceRecord } from "./DynamicUIRenderer";
import { formatDateTime } from "./format";
import { Icon } from "./icons";
import { csvOf, safeName } from "./numbers";
import { CopyButton, SayButton, SurfaceCard, useSurface } from "./surface";
import { Confirm, ErrorNote, Labeled, Spinner, useAction } from "./ui";

type Field = { id: string; label: string; kind: string; required: boolean; placeholder: string; options: string[] };
type Answer = { label: string; value: string };
type Entry = { id: string; title: string; answers: Answer[]; created_at?: string };

const INPUTS: Record<string, string> = { number: "text", email: "email", tel: "tel", date: "date", time: "time" };

function fieldsOf(spec: SurfaceRecord): Field[] {
  const rows = Array.isArray(spec.fields) ? (spec.fields as Array<Partial<Field>>) : [];
  return rows.map((row, index) => ({
    id: String(row.id || `f${index + 1}`),
    label: String(row.label || `Поле ${index + 1}`),
    kind: String(row.kind || "text"),
    required: row.required === true,
    placeholder: String(row.placeholder || ""),
    options: Array.isArray(row.options) ? row.options.map(String) : [],
  }));
}

export const answersText = (title: string, answers: Answer[]) => [title, ...answers.filter((item) => item.value).map((item) => `${item.label}: ${item.value}`)].join("\n");

export default function FormCard({ spec }: { spec: SurfaceRecord }) {
  return (
    <SurfaceCard title={String(spec.title || "Форма")}>
      <FormBody spec={spec} />
    </SurfaceCard>
  );
}

export function FormBody({ spec }: { spec: SurfaceRecord }) {
  const { agentId, sessionId } = useSurface();
  const fields = fieldsOf(spec);
  const title = String(spec.title || "Форма");
  const formKey = String(spec.form_key || "");
  const [values, setValues] = useState<Record<string, string>>({});
  const [wrong, setWrong] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState<Entry | null>(null);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [listError, setListError] = useState("");
  const [removing, setRemoving] = useState<Entry | null>(null);
  const { busy, error, setError, run } = useAction();

  const load = useCallback(async () => {
    if (!formKey) return;
    try {
      const data = await api<{ entries: Entry[] }>(forAgent(`/api/forms/entries?form_key=${encodeURIComponent(formKey)}`, agentId));
      setEntries(data.entries || []);
      setListError("");
    } catch (err) {
      setListError(errorText(err, "Записаните отговори не се заредиха."));
    }
  }, [agentId, formKey]);

  useEffect(() => {
    void load();
  }, [load]);

  const put = (id: string, value: string) => {
    setValues((current) => ({ ...current, [id]: value }));
    setWrong(({ [id]: _gone, ...rest }) => rest);
    setSaved(null);
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void run("save", async () => {
      setWrong({});
      const answers = Object.fromEntries(fields.map((field) => [field.id, field.kind === "checkbox" ? values[field.id] === "да" : values[field.id] || ""]));
      try {
        const data = await send<{ entry: Entry }>(forAgent("/api/forms/entries", agentId), "POST", { form: spec, answers, conversation_id: sessionId, agent_id: agentId });
        setSaved(data.entry);
        setValues({});
        await load();
      } catch (err) {
        const detail = err instanceof ApiError ? (err.detail as { fields?: Record<string, string> } | null) : null;
        if (detail?.fields) setWrong(detail.fields);
        throw err;
      }
    });
  };

  const download = () => {
    const columns = [{ key: "at", label: "Записано" }, ...fields.map((field) => ({ key: field.label, label: field.label }))];
    const rows = entries.map((entry) => ({ at: formatDateTime(entry.created_at), ...Object.fromEntries(entry.answers.map((item) => [item.label, item.value])) }));
    saveBlob(new Blob([csvOf(columns, rows)], { type: "text/csv;charset=utf-8" }), `${safeName(title, "Форма")}.csv`);
  };

  return (
    <div className="min-w-0 space-y-3">
      <form className="space-y-3" onSubmit={submit} noValidate>
        {fields.map((field) => (
          <FormField key={field.id} field={field} value={values[field.id] || ""} problem={wrong[field.id] || ""} onChange={(value) => put(field.id, value)} />
        ))}
        <ErrorNote message={error} onClose={() => setError("")} />
        <button type="submit" disabled={Boolean(busy)} className="btn-primary w-full sm:w-auto">
          {busy === "save" ? <Spinner /> : null}
          {String(spec.submit_label || "Запази")}
        </button>
      </form>
      {saved ? (
        <div role="status" className="space-y-2 rounded-xl bg-emerald-400/10 p-3">
          <p className="flex items-center gap-2 text-emerald-300">
            <Icon name="check" className="h-4 w-4" />
            Записано на сървъра.
          </p>
          <div className="flex flex-wrap gap-2">
            <SayButton text={answersText(title, saved.answers)} label="Прати в разговора" />
            <CopyButton text={answersText(title, saved.answers)} />
          </div>
        </div>
      ) : null}
      <ErrorNote message={listError} onRetry={() => void load()} />
      {entries.length ? (
        <details className="group/inner rounded-xl bg-onyx-900">
          <summary className="flex min-h-11 list-none items-center gap-2 px-3 [&::-webkit-details-marker]:hidden">
            <span className="min-w-0 flex-1">Записани отговори: {entries.length}</span>
            <Icon name="down" className="h-4 w-4 transition-transform group-open/inner:rotate-180" />
          </summary>
          <ul className="space-y-2 px-3 pb-2">
            {entries.map((entry) => (
              <li key={entry.id} className="flex items-start gap-2 border-t border-white/10 pt-2">
                <div className="min-w-0 flex-1">
                  <p className="text-xs text-slate-400">{formatDateTime(entry.created_at)}</p>
                  {entry.answers
                    .filter((item) => item.value)
                    .map((item) => (
                      <p key={item.label} className="prose-text whitespace-pre-line">
                        <span className="text-slate-400">{item.label}:</span> {item.value}
                      </p>
                    ))}
                </div>
                <button type="button" onClick={() => setRemoving(entry)} className="btn-icon text-slate-300" aria-label="Изтрий този запис">
                  <Icon name="trash" className="h-4 w-4" />
                </button>
              </li>
            ))}
          </ul>
          <div className="px-3 pb-3">
            <button type="button" onClick={download} className="btn-soft">
              <Icon name="download" className="h-4 w-4" />
              Свали всички (CSV)
            </button>
          </div>
        </details>
      ) : null}
      {removing ? (
        <Confirm
          title="Да изтрия ли този запис?"
          confirmLabel="Изтрий"
          onClose={() => setRemoving(null)}
          onConfirm={async () => {
            await api(forAgent(`/api/forms/entries/${removing.id}`, agentId), { method: "DELETE" });
            setRemoving(null);
            await load();
          }}
        >
          <p>Записът се маха от сървъра и не може да се върне.</p>
        </Confirm>
      ) : null}
    </div>
  );
}

function FormField({ field, value, problem, onChange }: { field: Field; value: string; problem: string; onChange: (value: string) => void }) {
  const note = problem ? (
    <p role="alert" className="mt-1 text-sm text-rose-200">
      {field.label}: {problem}
    </p>
  ) : null;
  if (field.kind === "checkbox") {
    return (
      <div>
        <label className="flex min-h-11 cursor-pointer items-center gap-3">
          <input type="checkbox" className="h-5 w-5 shrink-0 accent-onyx-accent" checked={value === "да"} onChange={(event) => onChange(event.target.checked ? "да" : "")} />
          <span className="prose-text min-w-0">
            {field.label}
            {field.required ? " *" : ""}
          </span>
        </label>
        {note}
      </div>
    );
  }
  const common = { "aria-invalid": Boolean(problem), "aria-required": field.required, className: `field ${problem ? "!border-rose-400" : ""}` };
  return (
    <div>
      <Labeled label={`${field.label}${field.required ? " *" : ""}`}>
        {(id) =>
          field.kind === "textarea" ? (
            <textarea id={id} {...common} rows={3} value={value} placeholder={field.placeholder} onChange={(event) => onChange(event.target.value)} />
          ) : field.kind === "select" ? (
            <select id={id} {...common} value={value} onChange={(event) => onChange(event.target.value)}>
              <option value="">Избери…</option>
              {field.options.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          ) : (
            <input
              id={id}
              {...common}
              type={INPUTS[field.kind] || "text"}
              inputMode={field.kind === "number" ? "decimal" : undefined}
              value={value}
              placeholder={field.placeholder}
              onChange={(event) => onChange(event.target.value)}
            />
          )
        }
      </Labeled>
      {note}
    </div>
  );
}
