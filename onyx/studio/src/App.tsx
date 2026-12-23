import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import AgentConfig, { ConfigSection } from "./AgentConfig";
import AgentSidebar from "./AgentSidebar";
import { Agent, api, ApiError, errorText, send, setUnauthorizedHandler } from "./api";
import { loadApprovals } from "./approvals";
import { stopSpeech } from "./audio";
import AutomationsPanel from "./AutomationsPanel";
import { AgentAvatar, loadBranding } from "./branding";
import { CallBar, useCall } from "./call";
import { disconnectChats, forgetConversation } from "./chat";
import ChatPanel from "./ChatPanel";
import IntegrationsPanel from "./IntegrationsPanel";
import { useBusyAgents } from "./chatState";
import CodexPanel from "./CodexPanel";
import ComputerPanel from "./ComputerPanel";
import { roleText } from "./format";
import { Icon } from "./icons";
import LearnedPanel from "./LearnedPanel";
import { forgetLearning } from "./learning";
import Login from "./Login";
import MemoryPanel from "./MemoryPanel";
import ProjectsPanel from "./ProjectsPanel";
import { resetStores } from "./store";
import { CardsPanel, NoticesPanel, SystemPanel } from "./SystemPanels";
import TasksPanel from "./TasksPanel";
import { ErrorNote, Guard, Loading, Modal } from "./ui";
import { useNewVersion } from "./updates";

const SCREENS = [
  { id: "chat", label: "Чат" },
  { id: "learned", label: "Научено" },
  { id: "computer", label: "Компютър" },
  { id: "codex", label: "Codex" },
  { id: "memory", label: "Памет" },
  { id: "projects", label: "Проекти" },
  { id: "tasks", label: "Задачи" },
  { id: "automations", label: "Автоматизации" },
  { id: "integrations", label: "Интеграции" },
  { id: "cards", label: "Карти и планове" },
  { id: "notices", label: "Известия" },
  { id: "system", label: "Система" },
] as const;

type Screen = (typeof SCREENS)[number]["id"];

/** These screens are also sections of the settings, and read their rows only when they open. */
const LISTS: ReadonlySet<Screen> = new Set<Screen>(["memory", "automations"]);

const LAST_AGENT = "onyx-last-agent";

function remember(agentId: string) {
  try {
    localStorage.setItem(LAST_AGENT, agentId);
  } catch {
    // Private browsing: the choice simply lasts until the page closes.
  }
}

function lastAgent(): string {
  try {
    return localStorage.getItem(LAST_AGENT) || "";
  } catch {
    return "";
  }
}

export default function App() {
  const [auth, setAuth] = useState<"checking" | "in" | "out" | "offline">("checking");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [agents, setAgents] = useState<Agent[]>([]);
  const [agentId, setAgentId] = useState(lastAgent);
  const [screen, setScreen] = useState<Screen>("chat");
  const [config, setConfig] = useState<ConfigSection | "">("");
  /** Grows when the settings close: they may have changed what the screen under them shows. */
  const [visit, setVisit] = useState(0);
  const [drawer, setDrawer] = useState(false);
  const [readAloud, setReadAloud] = useState(false);
  const activeTab = useRef<HTMLButtonElement>(null);
  const busyIds = useBusyAgents();
  const newVersion = useNewVersion();
  const call = useCall(setError);
  const hangUp = call.hangUp;

  const agent = useMemo(
    () => agents.find((item) => item.id === agentId) || agents.find((item) => item.is_default) || agents[0],
    [agents, agentId],
  );

  const enter = useCallback(async () => {
    const data = await api<{ agents: Agent[] }>("/api/agents");
    setAgents(data.agents);
    setNotice("");
    setError("");
    setAuth("in");
  }, []);

  const start = useCallback(() => {
    setAuth("checking");
    api("/api/auth/me")
      .then(enter)
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) setAuth("out");
        else {
          setError(errorText(err));
          setAuth("offline");
        }
      });
  }, [enter]);

  useEffect(() => {
    void loadBranding();
    start();
    setUnauthorizedHandler(() => {
      // Behind the login there is no button to end the call or to stop the voice.
      void hangUp();
      stopSpeech();
      setNotice("Сесията изтече. Влез отново, разговорите ти са тук.");
      setConfig("");
      setDrawer(false);
      setAuth((current) => (current === "in" ? "out" : current));
    });
  }, [start, hangUp]);

  useEffect(() => {
    activeTab.current?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [screen, auth]);

  const activeId = agent?.id;
  useEffect(() => {
    if (auth === "in" && activeId) void loadApprovals(activeId);
  }, [auth, activeId]);

  function open(next: Agent) {
    if (next.id !== agent?.id) stopSpeech();
    setAgentId(next.id);
    remember(next.id);
    setScreen("chat");
    setConfig("");
    setDrawer(false);
    setError("");
  }

  function added(next: Agent) {
    setAgents((current) => [...current.filter((item) => item.id !== next.id), next]);
    open(next);
  }

  function updated(next: Agent) {
    setAgents((current) => current.map((item) => (item.id === next.id ? { ...item, ...next } : item)));
  }

  function removed(gone: Agent) {
    if (call.agent?.id === gone.id) void hangUp();
    setAgents((current) => current.filter((item) => item.id !== gone.id));
    forgetConversation(gone.id);
    forgetLearning(gone.id);
    setAgentId("");
    setConfig("");
    setScreen("chat");
  }

  async function logout() {
    try {
      await send("/api/auth/logout", "POST");
    } catch (err) {
      if (!(err instanceof ApiError) || err.status !== 401) {
        // Without the server the session stays open, and a reload would sign in again.
        setDrawer(false);
        setError(`Не излезе от профила. ${errorText(err)}`);
        return;
      }
    }
    stopSpeech();
    void hangUp();
    disconnectChats();
    resetStores();
    setDrawer(false);
    setConfig("");
    setNotice("");
    setAuth("out");
  }

  function show(next: Screen) {
    setScreen(next);
    setError("");
  }

  if (auth === "out") return <Login notice={notice} onDone={enter} />;
  if (auth !== "in" || !agent) {
    return (
      <main className="app-height grid place-items-center p-4">
        {auth === "checking" ? <Loading /> : <ErrorNote message={error || "Няма нито един агент."} onRetry={start} />}
      </main>
    );
  }

  const startCall = () => void call.start(agent);
  const sidebar = {
    agents,
    activeId: agent.id,
    busyIds,
    onSelect: open,
    onAdded: added,
    onLogout: () => void logout(),
  };

  return (
    <div className="app-height safe-x flex overflow-hidden bg-onyx-950">
      <aside aria-label="Агенти" className="hidden w-72 shrink-0 border-r border-white/10 bg-onyx-900 md:block">
        <AgentSidebar {...sidebar} />
      </aside>
      {drawer ? (
        <Modal title="Агенти" variant="drawer" onClose={() => setDrawer(false)}>
          <AgentSidebar {...sidebar} onClose={() => setDrawer(false)} />
        </Modal>
      ) : null}

      <div className="flex min-w-0 flex-1 flex-col overflow-x-hidden">
        <header className="safe-top shrink-0 border-b border-white/10 bg-onyx-950">
          <div className="flex items-center gap-2 px-4 pt-2">
            <button
              type="button"
              onClick={() => setDrawer(true)}
              className="flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-xl text-left md:hidden"
              aria-label={`Смени агента. Сега: ${agent.name}`}
            >
              <Icon name="menu" />
              <AgentAvatar agent={agent} className="h-9 w-9 text-sm" />
              <span className="truncate font-semibold">{agent.name}</span>
            </button>
            <div className="hidden min-w-0 flex-1 items-center gap-3 md:flex">
              <AgentAvatar agent={agent} className="h-9 w-9 text-sm" />
              <div className="min-w-0">
                <h1 className="truncate font-semibold leading-tight">{agent.name}</h1>
                {roleText(agent.role) ? <p className="truncate text-xs text-slate-400">{roleText(agent.role)}</p> : null}
              </div>
            </div>
            <button type="button" onClick={() => setConfig("profile")} className="btn-soft">
              <Icon name="sliders" className="h-4 w-4" />
              Настройки
            </button>
          </div>
          <nav aria-label="Екрани" className="fade-right min-w-0 overflow-x-hidden">
            <div className="flex min-w-0 gap-2 overflow-x-auto py-2 pl-4 pr-8 [scrollbar-width:none]">
              {SCREENS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  ref={screen === item.id ? activeTab : undefined}
                  aria-current={screen === item.id ? "page" : undefined}
                  onClick={() => show(item.id)}
                  className={`chip ${screen === item.id ? "bg-onyx-accent font-medium text-onyx-950" : "bg-onyx-800 text-slate-200 hover:bg-onyx-700"}`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </nav>
        </header>

        {newVersion ? (
          <div className="flex items-center justify-between gap-2 border-b border-white/10 bg-onyx-accent/10 px-4 py-1 text-sm" role="status">
            Има по-нова версия на Студиото.
            <button type="button" onClick={() => window.location.reload()} className="btn-quiet text-[#c5d1ff]">
              Презареди
            </button>
          </div>
        ) : null}
        <CallBar call={call} />
        {error ? (
          <div className="px-4 pt-3">
            <ErrorNote message={error} onClose={() => setError("")} />
          </div>
        ) : null}

        <main className="min-h-0 flex-1">
          {screen === "chat" ? (
            <Guard key={agent.id}>
              <ChatPanel
                agent={agent}
                readAloud={readAloud}
                onReadAloud={setReadAloud}
                callBusy={call.phase !== "idle"}
                onCall={startCall}
                onOpenLearned={() => show("learned")}
                onOpenApprovals={() => setConfig("tools")}
              />
            </Guard>
          ) : (
            <div key={`${agent.id}-${screen}-${LISTS.has(screen) ? visit : 0}`} className="h-full overflow-y-auto overflow-x-hidden overscroll-contain p-4 md:p-6">
              <Guard>
                {screen === "learned" ? <LearnedPanel agent={agent} /> : null}
                {screen === "computer" ? <ComputerPanel agent={agent} onOpenLearned={() => show("learned")} /> : null}
                {screen === "codex" ? <CodexPanel agent={agent} /> : null}
                {screen === "memory" ? <MemoryPanel agent={agent} /> : null}
                {screen === "projects" ? <ProjectsPanel agent={agent} onOpenChat={() => show("chat")} /> : null}
                {screen === "tasks" ? <TasksPanel agent={agent} onOpenChat={() => show("chat")} /> : null}
                {screen === "automations" ? <AutomationsPanel agent={agent} /> : null}
                {screen === "integrations" ? <IntegrationsPanel agent={agent} onOpenRights={() => setConfig("tools")} /> : null}
                {screen === "cards" ? <CardsPanel agent={agent} /> : null}
                {screen === "notices" ? <NoticesPanel agent={agent} /> : null}
                {screen === "system" ? <SystemPanel /> : null}
              </Guard>
              <div className="safe-bottom" />
            </div>
          )}
        </main>
      </div>

      {config ? (
        <AgentConfig
          key={agent.id}
          agent={agent}
          initialSection={config}
          callBusy={call.phase !== "idle"}
          onClose={() => {
            setConfig("");
            setVisit((current) => current + 1);
          }}
          onCall={startCall}
          onUpdated={updated}
          onOpenAgent={added}
          onDeleted={removed}
        />
      ) : null}
    </div>
  );
}
