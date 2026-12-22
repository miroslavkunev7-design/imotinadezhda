import { useState } from "react";
import { Agent } from "./api";
import { CreateAgent, ImportAgent } from "./AgentActions";
import { AgentAvatar, Logo } from "./branding";
import { roleText } from "./format";
import { Icon } from "./icons";

export default function AgentSidebar({
  agents,
  activeId,
  busyIds,
  onSelect,
  onAdded,
  onLogout,
  onClose,
}: {
  agents: Agent[];
  activeId: string;
  busyIds: string[];
  onSelect: (agent: Agent) => void;
  onAdded: (agent: Agent) => void;
  onLogout: () => void;
  onClose?: () => void;
}) {
  const [creating, setCreating] = useState(false);
  return (
    <div className="safe-top flex h-full flex-col">
      <div className="flex min-h-[4rem] items-center justify-between gap-2 px-4 py-2">
        <Logo />
        {onClose ? (
          <button type="button" onClick={onClose} className="btn-icon -mr-2 text-slate-300" aria-label="Скрий списъка с агенти">
            <Icon name="close" />
          </button>
        ) : null}
      </div>
      <h2 className="px-4 pb-2 text-sm font-medium text-slate-400">Агенти</h2>
      <ul className="min-h-0 flex-1 space-y-1 overflow-y-auto px-2 pb-2">
        {agents.map((agent) => (
          <li key={agent.id}>
            <button
              type="button"
              aria-current={agent.id === activeId ? "true" : undefined}
              onClick={() => onSelect(agent)}
              className={`flex min-h-14 w-full items-center gap-3 rounded-xl px-2 py-2 text-left transition-colors ${
                agent.id === activeId ? "bg-onyx-700" : "hover:bg-white/5"
              }`}
            >
              <AgentAvatar agent={agent} />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{agent.name}</span>
                <span className="block truncate text-xs text-slate-400">
                  {busyIds.includes(agent.id)
                    ? "отговаря…"
                    : agent.is_default
                      ? "Основен агент"
                      : roleText(agent.role) || (agent.memory_scope === "isolated" ? "Собствена памет" : "Обща памет")}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      <div className="space-y-2 border-t border-white/10 p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
        <button type="button" onClick={() => setCreating(true)} className="btn-primary w-full">
          <Icon name="plus" />
          Нов агент
        </button>
        <ImportAgent onDone={onAdded} />
        <button type="button" onClick={onLogout} className="btn-quiet w-full">
          Изход
        </button>
      </div>
      {creating ? (
        <CreateAgent
          onClose={() => setCreating(false)}
          onCreated={(agent) => {
            setCreating(false);
            onAdded(agent);
          }}
        />
      ) : null}
    </div>
  );
}
