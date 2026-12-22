import { FormEvent, useState } from "react";
import { Agent } from "./api";
import { formatDate } from "./format";
import { Icon } from "./icons";
import { addDecision, Decision, removeDecision } from "./projects";
import { ErrorNote, PanelHead, Spinner, useAction } from "./ui";

type Props = { agent: Agent; projectId?: string; rows: Decision[]; hint: string; onChanged: () => Promise<void> };

/** What was decided: seen, added and removed by hand, for one project or for everything with the agent. */
export default function Decisions({ agent, projectId, rows, hint, onChanged }: Props) {
  const [topic, setTopic] = useState("");
  const [decision, setDecision] = useState("");
  const { busy, error, setError, run } = useAction();
  function add(event: FormEvent) {
    event.preventDefault();
    if (!topic.trim() || !decision.trim()) return;
    void run("add", async () => {
      await addDecision(agent.id, projectId || null, topic.trim(), decision.trim());
      setTopic("");
      setDecision("");
      await onChanged();
    });
  }
  return (
    <section aria-label="Решения" className="space-y-2">
      <PanelHead title="Решения" hint={hint} />
      <form onSubmit={add} className="flex flex-col gap-2 sm:flex-row">
        <input value={topic} onChange={(event) => setTopic(event.target.value)} maxLength={200} aria-label="За какво е решението" placeholder="За какво" className="field sm:max-w-56" />
        <input value={decision} onChange={(event) => setDecision(event.target.value)} maxLength={2000} aria-label="Какво е решено" placeholder="Какво е решено" className="field" />
        <button disabled={Boolean(busy) || !topic.trim() || !decision.trim()} className="btn-soft">
          {busy === "add" ? <Spinner /> : <Icon name="plus" className="h-4 w-4" />}
          Добави
        </button>
      </form>
      <ErrorNote message={error} onClose={() => setError("")} />
      <ul className="space-y-2">
        {rows.map((row) => (
          <li key={row.id} className="row flex items-start gap-2">
            <div className="min-w-0 flex-1">
              <p className="prose-text text-[15px]">
                <span className="text-slate-400">{row.topic}:</span> {row.decision}
              </p>
              <p className="mt-1 text-xs text-slate-400">{[formatDate(row.created_at), row.rationale].filter(Boolean).join(" · ")}</p>
            </div>
            <button
              type="button"
              disabled={Boolean(busy)}
              onClick={() => void run(row.id, () => removeDecision(agent.id, row.id).then(onChanged))}
              className="btn-icon -mr-1 -mt-1 text-slate-400 hover:text-rose-300"
              aria-label={`Изтрий решението за ${row.topic}`}
            >
              {busy === row.id ? <Spinner /> : <Icon name="trash" />}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
