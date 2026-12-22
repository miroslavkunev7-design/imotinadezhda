import { FormEvent, useCallback, useState } from "react";
import { Agent, api, forAgent, send } from "./api";
import Decisions from "./Decisions";
import { formatDate, memoryKind } from "./format";
import { Icon } from "./icons";
import Preferences from "./Preferences";
import { loadDecisions } from "./projects";
import { Confirm, Empty, ErrorNote, Loading, Panel, PanelHead, Spinner, Tag, useAction, useLoad } from "./ui";

type Memory = { id: string; content: string; category?: string; created_at?: string; agent_id?: string | null };

export default function MemoryPanel({ agent }: { agent: Agent }) {
  const [fact, setFact] = useState("");
  const [words, setWords] = useState("");
  const [query, setQuery] = useState("");
  const [removing, setRemoving] = useState<Memory | null>(null);
  const { busy, error, setError, run } = useAction();
  const load = useCallback(async () => {
    if (query) {
      const found = await api<{ results?: Memory[] }>(forAgent(`/api/memory/search?q=${encodeURIComponent(query)}`, agent.id));
      return found.results || [];
    }
    const all = await api<{ memories?: Memory[] }>(forAgent("/api/memory", agent.id));
    return all.memories || [];
  }, [agent.id, query]);
  const list = useLoad(load);
  const decisions = useLoad(useCallback(() => loadDecisions(agent.id), [agent.id]));

  function add(event: FormEvent) {
    event.preventDefault();
    if (!fact.trim()) return;
    void run("add", async () => {
      await send("/api/memory/add", "POST", { content: fact.trim(), category: "fact", importance: 3, agent_id: agent.id });
      setFact("");
      await list.reload();
    });
  }

  return (
    <Panel>
      <PanelHead
        title="Памет"
        hint={
          agent.memory_scope === "isolated"
            ? `Само ${agent.name} вижда тези спомени.`
            : "Обща памет: виждат я всички агенти, които са на обща памет."
        }
      />
      <Preferences agent={agent} />
      <ErrorNote message={decisions.error} onRetry={() => void decisions.reload()} />
      {decisions.data ? (
        <Decisions
          agent={agent}
          rows={decisions.data}
          hint="Решеното в разговорите се записва само и се ползва по-късно. По-новото важи пред по-старото."
          onChanged={decisions.reload}
        />
      ) : null}
      <h2 className="text-lg font-semibold">Спомени</h2>
      <form onSubmit={add} className="flex flex-col gap-2 sm:flex-row">
        <input
          value={fact}
          onChange={(event) => setFact(event.target.value)}
          aria-label="Нов факт за запомняне"
          placeholder="Нещо, което да запомня…"
          className="field"
        />
        <button disabled={busy === "add" || !fact.trim()} className="btn-primary">
          {busy === "add" ? <Spinner /> : <Icon name="plus" />}
          Запомни
        </button>
      </form>
      <form
        role="search"
        onSubmit={(event) => {
          event.preventDefault();
          setQuery(words.trim());
        }}
        className="flex gap-2"
      >
        <input
          type="search"
          value={words}
          onChange={(event) => {
            setWords(event.target.value);
            if (!event.target.value) setQuery("");
          }}
          aria-label="Търсене в паметта"
          placeholder="Търси в паметта"
          className="field"
        />
        <button className="btn-soft">Търси</button>
      </form>
      <ErrorNote message={error} onClose={() => setError("")} />
      <ErrorNote message={list.error} onRetry={() => void list.reload()} />
      {!list.data && list.loading ? <Loading /> : null}
      {list.data && !list.data.length ? (
        query ? (
          <Empty title={`Няма спомен за „${query}“`} />
        ) : (
          <Empty title="Паметта е празна">Важното от разговорите се записва само. Можеш да добавиш и ръчно.</Empty>
        )
      ) : null}
      <ul className={`space-y-2 ${list.loading && list.data ? "opacity-60" : ""}`}>
        {(list.data || []).map((item) => (
          <li key={item.id} className="row flex items-start gap-2">
            <div className="min-w-0 flex-1">
              <p className="prose-text whitespace-pre-wrap text-[15px]">{item.content}</p>
              <p className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-400">
                {item.category ? <Tag>{memoryKind(item.category)}</Tag> : null}
                {formatDate(item.created_at)}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setRemoving(item)}
              className="btn-icon -mr-1 -mt-1 text-slate-400 hover:text-rose-300"
              aria-label={`Забрави: ${item.content.slice(0, 60)}`}
            >
              <Icon name="trash" />
            </button>
          </li>
        ))}
      </ul>
      {removing ? (
        <Confirm
          title="Да забравя ли това?"
          confirmLabel="Забрави"
          onClose={() => setRemoving(null)}
          onConfirm={async () => {
            await api(forAgent(`/api/memory/${removing.id}`, agent.id), { method: "DELETE" });
            list.setData((current) => (current || []).filter((item) => item.id !== removing.id));
            setRemoving(null);
          }}
        >
          <p className="prose-text max-h-60 overflow-y-auto whitespace-pre-wrap">{removing.content}</p>
          {agent.memory_scope === "shared" ? <p>Споменът е общ и ще изчезне за всички агенти на обща памет.</p> : null}
        </Confirm>
      ) : null}
    </Panel>
  );
}
