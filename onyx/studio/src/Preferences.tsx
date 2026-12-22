import { FormEvent, useCallback, useState } from "react";
import { Agent, api, send } from "./api";
import { ErrorNote, Labeled, Spinner, useAction, useLoad } from "./ui";

type Row = { key: string; value: string };

const EXAMPLES: Record<string, string> = {
  дължина: "напр. кратко, до пет изречения",
  тон: "напр. приятелски",
  обръщение: "напр. на Вие",
  формат: "напр. таблица, когато се сравнява",
  валута: "напр. само евро",
  език: "напр. български",
};

const title = (key: string) => key.charAt(0).toUpperCase() + key.slice(1);

/** How the agent answers. What the person says in a conversation comes here by itself. */
export default function Preferences({ agent }: { agent: Agent }) {
  const path = `/api/agents/${agent.id}/preferences`;
  const load = useCallback(() => api<{ keys: string[]; preferences: Row[] }>(path), [path]);
  const { data, error: loadError, reload } = useLoad(load);
  const [edits, setEdits] = useState<Record<string, string>>({});
  const { busy, error, setError, run } = useAction();
  const saved = Object.fromEntries((data?.preferences || []).map((row) => [row.key, row.value]));
  const keys = [...new Set([...(data?.keys || []), ...Object.keys(saved)])];
  const changed = keys.filter((key) => key in edits && edits[key].trim() !== (saved[key] || ""));

  function submit(event: FormEvent) {
    event.preventDefault();
    void run("save", async () => {
      for (const key of changed) {
        const value = edits[key].trim();
        const url = `${path}/${encodeURIComponent(key)}`;
        if (value) await send(url, "PUT", { value });
        else await api(url, { method: "DELETE" });
      }
      setEdits({});
      await reload();
    });
  }

  return (
    <section aria-label="Предпочитания" className="card space-y-3">
      <div>
        <h2 className="text-lg font-semibold">Предпочитания</h2>
        <p className="hint">
          Как {agent.name} да ти отговаря. Кажи го в чата и се записва само, или го промени тук. Празно поле значи без предпочитание.
        </p>
      </div>
      <ErrorNote message={loadError} onRetry={() => void reload()} />
      <form onSubmit={submit} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {keys.map((key) => (
            <Labeled key={key} label={title(key)}>
              {(id) => (
                <input
                  id={id}
                  value={edits[key] ?? saved[key] ?? ""}
                  onChange={(event) => setEdits((current) => ({ ...current, [key]: event.target.value }))}
                  maxLength={300}
                  placeholder={EXAMPLES[key]}
                  className="field"
                />
              )}
            </Labeled>
          ))}
        </div>
        <ErrorNote message={error} onClose={() => setError("")} />
        {changed.length ? (
          <div className="flex flex-wrap gap-2">
            <button disabled={Boolean(busy)} className="btn-primary">
              {busy ? <Spinner /> : null}
              Запази
            </button>
            <button type="button" onClick={() => setEdits({})} className="btn-soft">
              Откажи
            </button>
          </div>
        ) : null}
      </form>
    </section>
  );
}
