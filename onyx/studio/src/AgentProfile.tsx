import { FormEvent, useEffect, useState } from "react";
import { Agent, send } from "./api";
import { AgentActions, MEMORY_CHOICES } from "./AgentActions";
import { isBelow, LEVELS, pickLevel, startLevel } from "./effort";
import { MODES, roleText } from "./format";
import { Choice, ErrorNote, Labeled, Panel, PanelHead, Spinner, useAction } from "./ui";

type Draft = Pick<Agent, "name" | "system_prompt" | "default_mode" | "memory_scope"> & { role: string; default_effort: string };

const draftOf = (agent: Agent): Draft => ({
  name: agent.name,
  role: roleText(agent.role),
  system_prompt: agent.system_prompt || "",
  default_mode: agent.default_mode || "ops",
  default_effort: startLevel(agent),
  memory_scope: agent.memory_scope,
});

export default function AgentProfile({
  agent,
  onUpdated,
  onDirty,
  onOpenAgent,
  onDeleted,
}: {
  agent: Agent;
  onUpdated: (agent: Agent) => void;
  onDirty: (dirty: boolean) => void;
  onOpenAgent: (agent: Agent) => void;
  onDeleted: (agent: Agent) => void;
}) {
  const [draft, setDraft] = useState(() => draftOf(agent));
  const [saved, setSaved] = useState("");
  const { busy, error, setError, run } = useAction();
  const original = draftOf(agent);
  const changed = (Object.keys(draft) as Array<keyof Draft>).filter((key) => draft[key] !== original[key]);
  const dirty = changed.length > 0;
  useEffect(() => onDirty(dirty), [dirty, onDirty]);

  function edit<K extends keyof Draft>(key: K, value: Draft[K]) {
    setSaved("");
    setDraft((current) => ({ ...current, [key]: value }));
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!draft.name.trim()) {
      setError("Името не може да е празно.");
      return;
    }
    void run("save", async () => {
      const patch = Object.fromEntries(changed.map((key) => [key, typeof draft[key] === "string" ? draft[key].trim() : draft[key]]));
      const data = await send<{ agent: Agent; note?: string }>(`/api/agents/${agent.id}`, "PATCH", patch);
      onUpdated(data.agent);
      // The chat remembers the last picked level, which would otherwise hide the one just set here.
      if ("default_effort" in patch) pickLevel(agent.id, startLevel(data.agent));
      setDraft(draftOf(data.agent));
      // The server explains what happens to the files when the memory becomes separate or common.
      setSaved(`Запазено. ${data.note || ""}`.trim());
    });
  }

  return (
    <Panel>
      <PanelHead title="Профил" hint="Кой е агентът и как работи." />
      <form onSubmit={submit} className="space-y-4">
        <div className="card space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Labeled label="Име">
              {(id) => (
                <input id={id} value={draft.name} onChange={(event) => edit("name", event.target.value)} maxLength={80} className="field" />
              )}
            </Labeled>
            <Labeled label="Роля">
              {(id) => (
                <input
                  id={id}
                  value={draft.role}
                  onChange={(event) => edit("role", event.target.value)}
                  maxLength={160}
                  className="field"
                  placeholder="напр. имоти и огледи"
                />
              )}
            </Labeled>
          </div>
          <Labeled label="Инструкции" hint="С какво се занимава, как да говори, какво да избягва.">
            {(id) => (
              <textarea
                id={id}
                value={draft.system_prompt}
                onChange={(event) => edit("system_prompt", event.target.value)}
                rows={7}
                className="field resize-y"
              />
            )}
          </Labeled>
        </div>
        <div className="card grid gap-4 sm:grid-cols-2">
          <Labeled label="Режим на работа" hint={MODES.find((mode) => mode.id === draft.default_mode)?.hint}>
            {(id) => (
              <select id={id} value={draft.default_mode} onChange={(event) => edit("default_mode", event.target.value)} className="field">
                {MODES.map((mode) => (
                  <option key={mode.id} value={mode.id}>
                    {mode.label}
                  </option>
                ))}
              </select>
            )}
          </Labeled>
          <Labeled label="Ниво в началото" hint={LEVELS.find((level) => level.id === draft.default_effort)?.hint}>
            {(id) => (
              <select id={id} value={draft.default_effort} onChange={(event) => edit("default_effort", event.target.value)} className="field">
                {LEVELS.map((level) => (
                  <option key={level.id} value={level.id} disabled={isBelow(level.id, agent.min_effort)}>
                    {level.title}
                  </option>
                ))}
              </select>
            )}
          </Labeled>
        </div>
        <div className="card">
          <Choice legend="Памет" value={draft.memory_scope} options={MEMORY_CHOICES} onChange={(scope) => edit("memory_scope", scope)} />
        </div>
        <ErrorNote message={error} onClose={() => setError("")} />
        <div className="flex flex-wrap items-center gap-3">
          <button disabled={!dirty || Boolean(busy)} className="btn-primary w-full sm:w-auto">
            {busy ? <Spinner /> : null}
            Запази промените
          </button>
          <p role="status" className={`text-sm ${dirty ? "text-amber-200" : "text-emerald-300"}`}>
            {dirty ? "Има незапазени промени." : saved}
          </p>
        </div>
      </form>
      <AgentActions agent={agent} onOpenAgent={onOpenAgent} onDeleted={onDeleted} />
    </Panel>
  );
}
