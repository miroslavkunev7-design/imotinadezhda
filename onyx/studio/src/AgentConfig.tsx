import { useCallback, useEffect, useRef, useState } from "react";
import { Agent } from "./api";
import AgentProfile from "./AgentProfile";
import AutomationsPanel from "./AutomationsPanel";
import AvatarPicker from "./AvatarPicker";
import { AgentAvatar } from "./branding";
import FilesPanel from "./FilesPanel";
import { Icon } from "./icons";
import LearnedPanel from "./LearnedPanel";
import MemoryPanel from "./MemoryPanel";
import { NotificationsToggle, SkillsPanel, ToolsPanel, VoicePanel } from "./SettingsPanels";
import { Confirm, Modal } from "./ui";

const SECTIONS = [
  { id: "profile", label: "Профил" },
  { id: "avatar", label: "Аватар" },
  { id: "learned", label: "Научено" },
  { id: "tools", label: "Инструменти и права" },
  { id: "skills", label: "Умения" },
  { id: "routines", label: "Автоматизации" },
  { id: "files", label: "Библиотека и файлове" },
  { id: "voice", label: "Глас и разговори" },
  { id: "memory", label: "Известия и памет" },
] as const;

export type ConfigSection = (typeof SECTIONS)[number]["id"];

export default function AgentConfig({
  agent,
  initialSection,
  callBusy,
  onClose,
  onCall,
  onUpdated,
  onOpenAgent,
  onDeleted,
}: {
  agent: Agent;
  initialSection: ConfigSection;
  callBusy: boolean;
  onClose: () => void;
  onCall: () => void;
  onUpdated: (agent: Agent) => void;
  onOpenAgent: (agent: Agent) => void;
  onDeleted: (agent: Agent) => void;
}) {
  const [section, setSection] = useState<ConfigSection>(initialSection);
  const [leaving, setLeaving] = useState<(() => void) | null>(null);
  const dirty = useRef(false);
  const activeTab = useRef<HTMLButtonElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const setDirty = useCallback((next: boolean) => {
    dirty.current = next;
  }, []);

  useEffect(() => {
    activeTab.current?.scrollIntoView({ block: "nearest", inline: "center" });
    body.current?.scrollTo(0, 0);
  }, [section]);

  /** Unsaved profile text is lost when its section closes, so ask first. */
  function leave(next: () => void) {
    if (dirty.current) setLeaving(() => next);
    else next();
  }

  return (
    <Modal title={`Настройки на ${agent.name}`} variant="full" onClose={() => leave(onClose)}>
      <div className="flex h-full flex-col">
        <header className="safe-top shrink-0 border-b border-white/10">
          <div className="flex items-center gap-3 px-4 py-2">
            <AgentAvatar agent={agent} />
            <div className="min-w-0 flex-1">
              <p className="text-xs text-slate-400">Настройки на агента</p>
              <p className="truncate font-semibold">{agent.name}</p>
            </div>
            <button type="button" onClick={() => leave(onClose)} className="btn-soft">
              <Icon name="chat" className="h-4 w-4" />
              Към чата
            </button>
          </div>
        </header>
        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
          <nav
            aria-label="Раздели с настройки"
            className="fade-right shrink-0 border-b border-white/10 md:w-60 md:overflow-y-auto md:border-b-0 md:border-r md:[mask-image:none]"
          >
            <div className="flex gap-2 overflow-x-auto py-3 pl-4 pr-8 [scrollbar-width:none] md:flex-col md:gap-1 md:px-3">
              {SECTIONS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  ref={section === item.id ? activeTab : undefined}
                  aria-current={section === item.id ? "true" : undefined}
                  onClick={() => section !== item.id && leave(() => setSection(item.id))}
                  className={`chip md:rounded-xl ${
                    section === item.id
                      ? "bg-onyx-accent font-medium text-onyx-950"
                      : "bg-onyx-800 text-slate-200 hover:bg-onyx-700 md:bg-transparent"
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </nav>
          <div ref={body} className="min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain p-4 md:p-6">
            {section === "profile" ? (
              <AgentProfile agent={agent} onUpdated={onUpdated} onDirty={setDirty} onOpenAgent={onOpenAgent} onDeleted={onDeleted} />
            ) : null}
            {section === "avatar" ? <AvatarPicker agent={agent} onUpdated={onUpdated} /> : null}
            {section === "learned" ? <LearnedPanel agent={agent} /> : null}
            {section === "tools" ? <ToolsPanel agent={agent} onUpdated={onUpdated} /> : null}
            {section === "skills" ? <SkillsPanel agent={agent} /> : null}
            {section === "routines" ? <AutomationsPanel agent={agent} /> : null}
            {section === "files" ? <FilesPanel agent={agent} onChat={onClose} /> : null}
            {section === "voice" ? (
              <VoicePanel
                agent={agent}
                callBusy={callBusy}
                onCall={() => {
                  onCall();
                  onClose();
                }}
              />
            ) : null}
            {section === "memory" ? (
              <div className="space-y-6">
                <NotificationsToggle agent={agent} />
                <MemoryPanel agent={agent} />
              </div>
            ) : null}
            <div className="safe-bottom" />
          </div>
        </div>
      </div>
      {leaving ? (
        <Confirm
          title="Да отхвърля ли промените?"
          confirmLabel="Отхвърли"
          onClose={() => setLeaving(null)}
          onConfirm={() => {
            dirty.current = false;
            setLeaving(null);
            leaving();
          }}
        >
          <p>В профила има незапазени промени.</p>
        </Confirm>
      ) : null}
    </Modal>
  );
}
