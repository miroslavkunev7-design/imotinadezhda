import { useState } from "react";
import { Agent } from "./api";
import ConnectionsTab from "./ConnectionsTab";
import PluginsTab from "./PluginsTab";
import SyncTab from "./SyncTab";
import { Panel, PanelHead } from "./ui";

const SECTIONS = [
  { id: "connectors", label: "Свързани приложения" },
  { id: "plugins", label: "Разширения" },
  { id: "sync", label: "Синхронизация" },
] as const;

type Section = (typeof SECTIONS)[number]["id"];

export default function IntegrationsPanel({ agent, onOpenRights }: { agent: Agent; onOpenRights?: () => void }) {
  const [section, setSection] = useState<Section>("connectors");
  return (
    <Panel>
      <PanelHead title="Интеграции" hint={`Пощата, календарът и другите приложения на ${agent.name}. Всичко минава през твоя сървър.`} />
      <div className="flex flex-wrap gap-2" role="group" aria-label="Раздели на интеграциите">
        {SECTIONS.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-pressed={section === item.id}
            className={`chip ${section === item.id ? "bg-onyx-accent text-onyx-950" : "bg-onyx-800 text-slate-200"}`}
            onClick={() => setSection(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>
      {section === "connectors" ? <ConnectionsTab key={agent.id} agent={agent} onOpenRights={onOpenRights} /> : null}
      {section === "plugins" ? <PluginsTab key={agent.id} agent={agent} /> : null}
      {section === "sync" ? <SyncTab key={agent.id} agent={agent} onConnect={() => setSection("connectors")} /> : null}
    </Panel>
  );
}
