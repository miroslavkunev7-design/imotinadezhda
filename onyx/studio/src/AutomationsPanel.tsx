import { FormEvent, useCallback, useState } from "react";
import { Agent, api, bulgarian, forAgent, send } from "./api";
import { formatDateTime } from "./format";
import { Icon } from "./icons";
import { Confirm, Empty, ErrorNote, Loading, Panel, PanelHead, Spinner, Tag, useAction, useLoad } from "./ui";

type Automation = {
  id: string;
  name: string;
  enabled?: boolean;
  trigger_type?: string;
  trigger_config?: { cron?: string; seconds?: number };
  prompt_template?: string;
  next_run_at?: string | null;
};
type Run = { status?: string; output?: string | null; error?: string | null };

const DAYS = ["всяка неделя", "всеки понеделник", "всеки вторник", "всяка сряда", "всеки четвъртък", "всеки петък", "всяка събота"];

function schedule(item: Automation): string {
  const { cron = "", seconds = 0 } = item.trigger_config || {};
  if (item.trigger_type === "cron") {
    const [minute, hour, day, month, weekday] = cron.trim().split(/\s+/);
    if (/^\d+$/.test(minute) && /^\d+$/.test(hour) && day === "*" && month === "*") {
      const at = `в ${hour}:${minute.padStart(2, "0")} ч.`;
      if (weekday === "*") return `Всеки ден ${at}`;
      if (weekday === "1-5") return `Всеки работен ден ${at}`;
      if (/^[0-7]$/.test(weekday)) {
        const name = DAYS[Number(weekday) % 7];
        return `${name[0].toUpperCase()}${name.slice(1)} ${at}`;
      }
    }
    return cron ? `По график (${cron})` : "По график";
  }
  if (item.trigger_type === "interval" && seconds) {
    if (seconds % 86_400 === 0) return seconds === 86_400 ? "На всеки 24 часа" : `На всеки ${seconds / 86_400} дни`;
    if (seconds % 3_600 === 0) return seconds === 3_600 ? "На всеки час" : `На всеки ${seconds / 3_600} часа`;
    if (seconds % 60 === 0) return seconds === 60 ? "На всяка минута" : `На всеки ${seconds / 60} минути`;
    return `На всеки ${seconds} секунди`;
  }
  if (item.trigger_type === "webhook") return "Когато друга система я извика";
  if (item.trigger_type === "file_watch") return "Когато се появи нов файл";
  return "";
}

export default function AutomationsPanel({ agent }: { agent: Agent }) {
  const [text, setText] = useState("");
  const [removing, setRemoving] = useState<Automation | null>(null);
  const [results, setResults] = useState<Record<string, Run>>({});
  const { busy, error, setError, run } = useAction();
  const load = useCallback(
    async () => (await api<{ automations?: Automation[] }>(forAgent("/api/automations", agent.id))).automations || [],
    [agent.id],
  );
  const list = useLoad(load);

  function create(event: FormEvent) {
    event.preventDefault();
    if (!text.trim()) return;
    void run("create", async () => {
      await send("/api/automations", "POST", { text: text.trim(), agent_id: agent.id });
      setText("");
      await list.reload();
    });
  }

  return (
    <Panel>
      <PanelHead title="Автоматизации" hint={`Кажи с думи какво и кога да прави ${agent.name} сам.`} />
      <form onSubmit={create} className="flex flex-col gap-2 sm:flex-row">
        <input
          value={text}
          onChange={(event) => setText(event.target.value)}
          aria-label="Нова автоматизация"
          placeholder="всеки ден в 9 направи кратък бриф"
          className="field"
        />
        <button disabled={busy === "create" || !text.trim()} className="btn-primary">
          {busy === "create" ? <Spinner /> : <Icon name="plus" />}
          Създай
        </button>
      </form>
      <ErrorNote message={error} onClose={() => setError("")} />
      <ErrorNote message={list.error} onRetry={() => void list.reload()} />
      {!list.data && list.loading ? <Loading /> : null}
      {list.data && !list.data.length ? (
        <Empty title="Още няма автоматизации">Пример: „всеки понеделник провери новите търгове и ми кажи“.</Empty>
      ) : null}
      <ul className="space-y-3">
        {(list.data || []).map((item) => {
          const result = results[item.id];
          return (
            <li key={item.id} className="card">
              <div className="flex items-start justify-between gap-2">
                <h3 className="prose-text min-w-0 font-medium">{item.name}</h3>
                <Tag tone={item.enabled ? "good" : "warn"}>{item.enabled ? "включена" : "на пауза"}</Tag>
              </div>
              <p className="hint mt-1">
                {schedule(item)}
                {item.enabled && item.next_run_at ? ` · следващо пускане: ${formatDateTime(item.next_run_at)}` : ""}
              </p>
              {item.prompt_template && item.prompt_template !== item.name ? (
                <p className="prose-text mt-2 text-sm text-slate-300">{item.prompt_template}</p>
              ) : null}
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={Boolean(busy)}
                  onClick={() =>
                    run(`run-${item.id}`, async () => {
                      const data = await send<{ run?: Run }>(forAgent(`/api/automations/${item.id}/run`, agent.id), "POST");
                      setResults((current) => ({ ...current, [item.id]: data.run || {} }));
                      await list.reload();
                    })
                  }
                  className="btn-soft"
                >
                  {busy === `run-${item.id}` ? <Spinner /> : null}
                  {busy === `run-${item.id}` ? "Изпълнявам…" : "Изпълни сега"}
                </button>
                <button
                  type="button"
                  disabled={Boolean(busy)}
                  onClick={() =>
                    run(`toggle-${item.id}`, async () => {
                      await send(forAgent(`/api/automations/${item.id}`, agent.id), "PATCH", { enabled: !item.enabled });
                      await list.reload();
                    })
                  }
                  className="btn-soft"
                >
                  {item.enabled ? "Пауза" : "Включи"}
                </button>
                <button
                  type="button"
                  onClick={() => setRemoving(item)}
                  className="btn-icon ml-auto text-slate-400 hover:text-rose-300"
                  aria-label={`Изтрий „${item.name}“`}
                  title="Изтрий"
                >
                  <Icon name="trash" />
                </button>
              </div>
              {result ? (
                <div role="status" className="row mt-3 text-sm">
                  <p className={result.error ? "text-rose-300" : "text-emerald-300"}>
                    {result.error ? "Изпълнението не успя." : "Изпълнено."}
                  </p>
                  {result.error || result.output ? (
                    <p className="prose-text mt-1 max-h-60 overflow-y-auto whitespace-pre-wrap text-slate-300">
                      {result.error ? bulgarian(result.error, "Сървърът не успя да я довърши. Опитай пак след малко.") : result.output}
                    </p>
                  ) : null}
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
      {removing ? (
        <Confirm
          title="Да изтрия ли автоматизацията?"
          confirmLabel="Изтрий"
          onClose={() => setRemoving(null)}
          onConfirm={async () => {
            await api(forAgent(`/api/automations/${removing.id}`, agent.id), { method: "DELETE" });
            setRemoving(null);
            await list.reload();
          }}
        >
          <p className="prose-text">„{removing.name}“ и историята на изпълненията ѝ ще бъдат изтрити.</p>
        </Confirm>
      ) : null}
    </Panel>
  );
}
