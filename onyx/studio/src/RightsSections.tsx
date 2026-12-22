import { useCallback, useState } from "react";
import { Agent, api, send } from "./api";
import { count, formatDateTime, toolLabel } from "./format";
import { Choice, ErrorNote, Loading, Spinner, useAction, useLoad } from "./ui";

/** An empty list on the server means everything; a list means only these. */
export function OnlyTheseTools({ agent, names, onUpdated }: { agent: Agent; names: string[]; onUpdated: (agent: Agent) => void }) {
  const { busy, error, setError, run } = useAction();
  const limited = agent.allowed_tools || [];
  const [open, setOpen] = useState(limited.length > 0);
  const [chosen, setChosen] = useState<string[]>(limited.length ? limited : names);
  const save = (tools: string[]) =>
    run(tools.length ? "save" : "all", async () => {
      const data = await send<{ agent: Agent }>(`/api/agents/${agent.id}`, "PATCH", { allowed_tools: tools });
      onUpdated(data.agent);
      if (!tools.length) {
        setChosen(names);
        setOpen(false);
      }
    });
  const mine = names.filter((name) => chosen.includes(name));
  return (
    <details className="row" open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="flex min-h-11 flex-wrap items-center gap-x-2 text-sm font-medium">
        Кои инструменти има изобщо
        <span className="font-normal text-slate-400">{limited.length ? `само ${count(limited.length, "избран", "избрани")}` : "всички"}</span>
      </summary>
      <p className="hint mb-2">Махнатото не съществува за {agent.name}: нито в чата, нито в автоматизациите.</p>
      <div className="grid gap-x-4 sm:grid-cols-2">
        {names.map((name) => (
          <label key={name} className="flex min-h-11 items-center gap-3 text-sm">
            <input
              type="checkbox"
              className="h-5 w-5 shrink-0 accent-onyx-accent"
              checked={chosen.includes(name)}
              onChange={(event) => setChosen((current) => (event.target.checked ? [...current, name] : current.filter((item) => item !== name)))}
            />
            {toolLabel(name)}
          </label>
        ))}
      </div>
      <ErrorNote message={error} onClose={() => setError("")} className="mt-2" />
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          className="btn-primary"
          disabled={Boolean(busy) || !mine.length}
          onClick={() => void save(mine.length === names.length ? [] : mine)}
        >
          {busy === "save" ? <Spinner /> : null}
          Запази избора
        </button>
        {limited.length ? (
          <button type="button" className="btn-soft" disabled={Boolean(busy)} onClick={() => void save([])}>
            {busy === "all" ? <Spinner /> : null}
            Дай всички
          </button>
        ) : null}
      </div>
      {!mine.length ? <p className="hint mt-2">Остави поне един инструмент.</p> : null}
    </details>
  );
}

type Level = "standard" | "strict";
type Stopped = { id: string; what: string; where: string; excerpt: string; created_at: string };

export function SafetySection({ agent }: { agent: Agent }) {
  const { busy, error, setError, run } = useAction();
  const load = useCallback(() => api<{ level: Level; events: Stopped[] }>(`/api/agents/${agent.id}/safety`), [agent.id]);
  const list = useLoad(load);
  const events = list.data?.events || [];
  return (
    <section className="card space-y-3" aria-label="Проверка за безопасност">
      <h3 className="font-medium">Проверка за безопасност</h3>
      <p className="hint">Въпросите и отговорите се четат тук, на сървъра. Фалшификати, измами и опасни указания не минават.</p>
      <ErrorNote message={error} onClose={() => setError("")} />
      <ErrorNote message={list.error} onRetry={() => void list.reload()} />
      {!list.data && list.loading ? <Loading /> : null}
      {list.data ? (
        <>
          <Choice<Level>
            legend="Колко строго"
            value={list.data.level}
            options={[
              { id: "standard", label: "Стандартно", hint: "Спира само явно вредното. Подходящо за работа." },
              { id: "strict", label: "Строго", hint: "При съмнение спира. Подходящо, ако и други хора пишат на агента." },
            ]}
            onChange={(level) => {
              if (busy) return;
              const show = (next: Level) => list.setData((current) => (current ? { ...current, level: next } : current));
              const before = list.data?.level || "standard";
              show(level);
              void run("level", () => send(`/api/agents/${agent.id}/settings`, "PUT", { safety_level: level })).then((saved) => {
                if (!saved) show(before);
              });
            }}
          />
          <details>
            <summary className="flex min-h-11 items-center text-sm font-medium">Какво е спряно ({events.length})</summary>
            {events.length ? (
              <ul className="mt-1 space-y-2">
                {events.map((item) => (
                  <li key={item.id} className="rounded-lg bg-onyx-950 p-3 text-sm">
                    <p>
                      {item.what}
                      <span className="text-slate-400">
                        {item.where ? ` · ${item.where}` : ""} · {formatDateTime(item.created_at)}
                      </span>
                    </p>
                    {item.excerpt ? <p className="hint prose-text">{item.excerpt}</p> : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="hint">Досега нищо не е спирано.</p>
            )}
          </details>
        </>
      ) : null}
    </section>
  );
}
