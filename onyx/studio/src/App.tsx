import { FormEvent, useEffect, useMemo, useState } from "react";
import { Agent, api, streamChat } from "./api";

type Screen = "chat" | "memory" | "automations" | "system";

type ChatLine = {
  role: "user" | "assistant";
  text: string;
  reasoning?: unknown;
  tools?: unknown;
};

type ToolInfo = { name: string; description?: string };

type AgentDraft = {
  name: string;
  icon: string;
  role: string;
  system_prompt: string;
  default_mode: string;
  default_depth: string;
  allowed_tools: string[];
  memory_scope: "shared" | "isolated";
};

const SCREENS: { id: Screen; label: string }[] = [
  { id: "chat", label: "Чат" },
  { id: "memory", label: "Памет" },
  { id: "automations", label: "Автоматизации" },
  { id: "system", label: "Система" },
];

const MEMORY_FILES = ["profile.md", "projects.md", "decisions.md"] as const;

const EMPTY_AGENT: AgentDraft = {
  name: "",
  icon: "◆",
  role: "custom",
  system_prompt: "",
  default_mode: "ops",
  default_depth: "auto",
  allowed_tools: [],
  memory_scope: "shared",
};

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

function formatBytes(value: unknown): string {
  const amount = Number(value || 0);
  if (!amount) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let size = amount;
  let unit = 0;
  while (size >= 1024 && unit < units.length - 1) {
    size /= 1024;
    unit += 1;
  }
  return `${size.toFixed(unit === 0 ? 0 : 1)} ${units[unit]}`;
}

export default function App() {
  const [ready, setReady] = useState(false);
  const [authed, setAuthed] = useState(false);
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [screen, setScreen] = useState<Screen>("chat");
  const [agents, setAgents] = useState<Agent[]>([]);
  const [agentId, setAgentId] = useState<string>("");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [mode, setMode] = useState("ops");
  const [depth, setDepth] = useState("auto");
  const [draft, setDraft] = useState("");
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [lines, setLines] = useState<ChatLine[]>([]);
  const [busy, setBusy] = useState(false);
  const [downloadPath, setDownloadPath] = useState("");
  const [tools, setTools] = useState<ToolInfo[]>([]);
  const [agentModalOpen, setAgentModalOpen] = useState(false);
  const [agentDraft, setAgentDraft] = useState<AgentDraft>(EMPTY_AGENT);
  const [memories, setMemories] = useState<Array<Record<string, unknown>>>([]);
  const [projects, setProjects] = useState<Array<Record<string, unknown>>>([]);
  const [decisions, setDecisions] = useState<Array<Record<string, unknown>>>([]);
  const [preferences, setPreferences] = useState<Array<Record<string, unknown>>>([]);
  const [memoryQuery, setMemoryQuery] = useState("");
  const [memoryDraft, setMemoryDraft] = useState("");
  const [memoryFile, setMemoryFile] = useState<(typeof MEMORY_FILES)[number]>("profile.md");
  const [memoryMarkdown, setMemoryMarkdown] = useState("");
  const [automations, setAutomations] = useState<Array<Record<string, unknown>>>([]);
  const [automationText, setAutomationText] = useState("");
  const [selectedAutomationId, setSelectedAutomationId] = useState<string>("");
  const [runs, setRuns] = useState<Array<Record<string, unknown>>>([]);
  const [notifications, setNotifications] = useState<Array<Record<string, unknown>>>([]);
  const [stats, setStats] = useState<Record<string, unknown> | null>(null);

  const activeAgent = useMemo(
    () => agents.find((item) => item.id === agentId) || agents[0],
    [agents, agentId],
  );

  async function refreshAgents() {
    const data = (await api("/api/agents")) as { agents: Agent[] };
    setAgents(data.agents);
    setAgentId((current) => current || data.agents[0]?.id || "");
  }

  async function loadTools() {
    const data = (await api("/api/tools")) as { tools: ToolInfo[] };
    setTools(data.tools || []);
  }

  useEffect(() => {
    api("/api/auth/me")
      .then(async () => {
        setAuthed(true);
        await refreshAgents();
        await loadTools();
      })
      .catch(() => setAuthed(false))
      .finally(() => setReady(true));
  }, []);

  useEffect(() => {
    if (activeAgent) {
      setMode(activeAgent.default_mode || "ops");
      setDepth(activeAgent.default_depth || "auto");
    }
  }, [activeAgent?.id]);

  async function onLogin(event: FormEvent) {
    event.preventDefault();
    setError("");
    try {
      await api("/api/auth/login", { method: "POST", body: JSON.stringify({ password }) });
      setAuthed(true);
      setPassword("");
      await refreshAgents();
      await loadTools();
    } catch (err) {
      setError(err instanceof Error ? err.message : "входът неуспешен");
    }
  }

  async function onLogout() {
    await api("/api/auth/logout", { method: "POST" }).catch(() => undefined);
    setAuthed(false);
    setLines([]);
  }

  function openAgentModal() {
    setAgentDraft({
      ...EMPTY_AGENT,
      system_prompt: "Ти си локален агент на Миро.",
    });
    setAgentModalOpen(true);
  }

  async function createAgent(event: FormEvent) {
    event.preventDefault();
    if (!agentDraft.name.trim() || !agentDraft.system_prompt.trim()) {
      setError("нужни са име и инструкции");
      return;
    }
    const created = (await api("/api/agents", {
      method: "POST",
      body: JSON.stringify({
        name: agentDraft.name.trim(),
        icon: agentDraft.icon.trim() || "agent",
        role: agentDraft.role.trim() || "custom",
        system_prompt: agentDraft.system_prompt.trim(),
        default_mode: agentDraft.default_mode,
        default_depth: agentDraft.default_depth,
        allowed_tools: agentDraft.allowed_tools,
        memory_scope: agentDraft.memory_scope,
      }),
    })) as { agent: Agent };
    setAgentModalOpen(false);
    await refreshAgents();
    setAgentId(created.agent.id);
    setSidebarOpen(false);
  }

  function toggleTool(name: string) {
    setAgentDraft((current) => ({
      ...current,
      allowed_tools: current.allowed_tools.includes(name)
        ? current.allowed_tools.filter((item) => item !== name)
        : [...current.allowed_tools, name],
    }));
  }

  async function sendChat(event: FormEvent) {
    event.preventDefault();
    if (!draft.trim() || !activeAgent) return;
    const message = draft.trim();
    setDraft("");
    setBusy(true);
    setLines((current) => [...current, { role: "user", text: message }, { role: "assistant", text: "" }]);
    try {
      await streamChat(
        {
          message,
          session_id: sessionId,
          agent_id: activeAgent.id,
          mode,
          depth,
          include_reasoning: true,
        },
        (eventData) => {
          if (typeof eventData.session_id === "string") setSessionId(eventData.session_id);
          setLines((current) => {
            const next = [...current];
            const last = next[next.length - 1];
            if (!last || last.role !== "assistant") return current;
            next[next.length - 1] = {
              ...last,
              text: typeof eventData.token === "string" ? last.text + eventData.token : last.text,
              reasoning: eventData.reasoning ?? last.reasoning,
              tools: eventData.tools_used ?? last.tools,
            };
            return next;
          });
        },
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "чатът прекъсна");
    } finally {
      setBusy(false);
    }
  }

  async function uploadFile(file: File) {
    const body = new FormData();
    body.append("file", file);
    const saved = (await api("/api/files/upload", { method: "POST", body })) as { path: string };
    setDownloadPath(saved.path);
  }

  async function downloadFile() {
    if (!downloadPath) return;
    const response = await fetch(`/api/files/download?path=${encodeURIComponent(downloadPath)}`, {
      credentials: "include",
    });
    if (!response.ok) throw new Error("свалянето неуспешно");
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = downloadPath.split("/").pop() || "file";
    link.click();
    URL.revokeObjectURL(url);
  }

  async function loadMemory() {
    if (memoryQuery.trim()) {
      const data = (await api(`/api/memory/search?q=${encodeURIComponent(memoryQuery.trim())}`)) as {
        results: Array<Record<string, unknown>>;
      };
      setMemories(data.results);
    } else {
      const data = (await api("/api/memory")) as { memories: Array<Record<string, unknown>> };
      setMemories(data.memories);
    }
    const [projectData, decisionData, preferenceData, fileData] = await Promise.all([
      api("/api/memory/projects") as Promise<{ projects: Array<Record<string, unknown>> }>,
      api("/api/memory/decisions") as Promise<{ decisions: Array<Record<string, unknown>> }>,
      api("/api/memory/preferences") as Promise<{ preferences: Array<Record<string, unknown>> }>,
      api(`/api/memory/files/${memoryFile}`) as Promise<{ content: string }>,
    ]);
    setProjects(projectData.projects);
    setDecisions(decisionData.decisions);
    setPreferences(preferenceData.preferences);
    setMemoryMarkdown(fileData.content || "");
  }

  async function addMemory(event: FormEvent) {
    event.preventDefault();
    if (!memoryDraft.trim()) return;
    await api("/api/memory/add", {
      method: "POST",
      body: JSON.stringify({ content: memoryDraft.trim(), category: "fact", importance: 3 }),
    });
    setMemoryDraft("");
    await loadMemory();
  }

  async function saveMemoryFile() {
    await api(`/api/memory/files/${memoryFile}`, {
      method: "PUT",
      body: JSON.stringify({ content: memoryMarkdown }),
    });
  }

  async function loadAutomations() {
    const [automationData, notificationData] = await Promise.all([
      api("/api/automations") as Promise<{ automations: Array<Record<string, unknown>> }>,
      api("/api/notifications") as Promise<{ notifications: Array<Record<string, unknown>> }>,
    ]);
    setAutomations(automationData.automations);
    setNotifications(notificationData.notifications);
    const current = selectedAutomationId || String(automationData.automations[0]?.id || "");
    if (current) {
      setSelectedAutomationId(current);
      const runData = (await api(`/api/automations/${current}/runs`)) as { runs: Array<Record<string, unknown>> };
      setRuns(runData.runs);
    } else {
      setRuns([]);
    }
  }

  async function createAutomation(event: FormEvent) {
    event.preventDefault();
    if (!automationText.trim()) return;
    await api("/api/automations", { method: "POST", body: JSON.stringify({ text: automationText.trim() }) });
    setAutomationText("");
    await loadAutomations();
  }

  async function runAutomation(id: string) {
    await api(`/api/automations/${id}/run`, { method: "POST" });
    setSelectedAutomationId(id);
    await loadAutomations();
  }

  async function toggleAutomation(item: Record<string, unknown>) {
    await api(`/api/automations/${item.id}`, {
      method: "PATCH",
      body: JSON.stringify({ enabled: !item.enabled }),
    });
    await loadAutomations();
  }

  async function markNotificationRead(id: string) {
    await api(`/api/notifications/${id}/read`, { method: "POST" });
    await loadAutomations();
  }

  async function loadStats() {
    const data = (await api("/api/system/stats")) as Record<string, unknown>;
    setStats(data);
  }

  useEffect(() => {
    if (!authed) return;
    if (screen === "memory") loadMemory().catch((err: Error) => setError(err.message));
    if (screen === "automations") loadAutomations().catch((err: Error) => setError(err.message));
    if (screen === "system") loadStats().catch((err: Error) => setError(err.message));
  }, [screen, authed, memoryFile]);

  useEffect(() => {
    if (!authed || screen !== "automations" || !selectedAutomationId) return;
    api(`/api/automations/${selectedAutomationId}/runs`)
      .then((data) => setRuns((data as { runs: Array<Record<string, unknown>> }).runs))
      .catch((err: Error) => setError(err.message));
  }, [authed, screen, selectedAutomationId]);

  useEffect(() => {
    if (!authed || screen !== "system") return;
    const timer = window.setInterval(() => {
      loadStats().catch((err: Error) => setError(err.message));
    }, 3000);
    return () => window.clearInterval(timer);
  }, [screen, authed]);

  if (!ready) {
    return <div className="grid min-h-screen place-items-center text-slate-400">Зареждане…</div>;
  }

  if (!authed) {
    return (
      <div className="grid min-h-screen place-items-center bg-onyx-950 px-4">
        <form onSubmit={onLogin} className="w-full max-w-sm rounded-2xl border border-white/10 bg-onyx-900 p-6">
          <p className="text-xs uppercase tracking-[0.3em] text-onyx-accent">Onyx 7.3</p>
          <h1 className="mt-2 text-2xl font-semibold">Вход в Studio</h1>
          <p className="mt-2 text-sm text-slate-400">Локална сесия с HttpOnly cookie. Няма външен identity доставчик.</p>
          <input
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            className="mt-4 w-full rounded-xl border border-white/10 bg-onyx-800 px-3 py-2 outline-none"
            placeholder="Парола"
            autoComplete="current-password"
          />
          {error ? <p className="mt-2 text-sm text-rose-400">{error}</p> : null}
          <button className="mt-4 w-full rounded-xl bg-onyx-accent px-3 py-2 font-medium text-onyx-950">Влез</button>
        </form>
      </div>
    );
  }

  const memoryStats = asRecord(stats?.memory);
  const diskStats = asRecord(stats?.disk);
  const ollamaStats = asRecord(stats?.ollama);
  const loadedModels = Array.isArray(ollamaStats.models) ? ollamaStats.models : [];

  return (
    <div className="flex min-h-screen bg-onyx-950">
      <aside
        className={`${sidebarOpen ? "translate-x-0" : "-translate-x-full"} fixed inset-y-0 z-20 w-72 border-r border-white/10 bg-onyx-900 p-4 transition md:static md:translate-x-0`}
      >
        <div className="flex items-center justify-between">
          <div>
            <p className="text-xs uppercase tracking-[0.3em] text-onyx-accent">Onyx</p>
            <h1 className="text-lg font-semibold">Агенти</h1>
          </div>
          <button className="md:hidden" onClick={() => setSidebarOpen(false)}>
            Затвори
          </button>
        </div>
        <div className="mt-4 space-y-2">
          {agents.map((agent) => (
            <button
              key={agent.id}
              onClick={() => {
                setAgentId(agent.id);
                setSessionId(null);
                setLines([]);
                setSidebarOpen(false);
              }}
              className={`flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left ${
                agent.id === activeAgent?.id ? "bg-onyx-700" : "bg-onyx-800"
              }`}
            >
              <span className="grid h-9 w-9 place-items-center rounded-full bg-onyx-950 text-sm">
                {(agent.icon || agent.name).slice(0, 1)}
              </span>
              <span>
                <span className="block font-medium">{agent.name}</span>
                <span className="block text-xs text-slate-400">{agent.role || agent.slug}</span>
              </span>
            </button>
          ))}
        </div>
        <button onClick={openAgentModal} className="mt-4 w-full rounded-xl bg-onyx-accent px-3 py-2 text-sm text-onyx-950">
          + Нов агент
        </button>
        <button onClick={onLogout} className="mt-6 text-sm text-slate-400">
          Изход
        </button>
      </aside>

      {agentModalOpen ? (
        <div className="fixed inset-0 z-30 grid place-items-center bg-black/70 p-4">
          <form onSubmit={(event) => createAgent(event).catch((err: Error) => setError(err.message))} className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-white/10 bg-onyx-900 p-4">
            <h2 className="text-lg font-semibold">Нов агент</h2>
            <label className="mt-3 block text-sm">
              Име
              <input value={agentDraft.name} onChange={(event) => setAgentDraft({ ...agentDraft, name: event.target.value })} className="mt-1 w-full rounded-xl bg-onyx-800 px-3 py-2" required />
            </label>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <label className="block text-sm">
                Икона
                <input value={agentDraft.icon} onChange={(event) => setAgentDraft({ ...agentDraft, icon: event.target.value })} className="mt-1 w-full rounded-xl bg-onyx-800 px-3 py-2" />
              </label>
              <label className="block text-sm">
                Роля
                <input value={agentDraft.role} onChange={(event) => setAgentDraft({ ...agentDraft, role: event.target.value })} className="mt-1 w-full rounded-xl bg-onyx-800 px-3 py-2" />
              </label>
            </div>
            <label className="mt-3 block text-sm">
              Инструкции
              <textarea value={agentDraft.system_prompt} onChange={(event) => setAgentDraft({ ...agentDraft, system_prompt: event.target.value })} className="mt-1 min-h-24 w-full rounded-xl bg-onyx-800 px-3 py-2" required />
            </label>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <label className="block text-sm">
                Режим
                <select value={agentDraft.default_mode} onChange={(event) => setAgentDraft({ ...agentDraft, default_mode: event.target.value })} className="mt-1 w-full rounded-xl bg-onyx-800 px-3 py-2">
                  <option value="ops">Оперативен</option>
                  <option value="strategist">Стратег</option>
                  <option value="builder">Строител</option>
                </select>
              </label>
              <label className="block text-sm">
                Модел / дълбочина
                <select value={agentDraft.default_depth} onChange={(event) => setAgentDraft({ ...agentDraft, default_depth: event.target.value })} className="mt-1 w-full rounded-xl bg-onyx-800 px-3 py-2">
                  <option value="auto">auto</option>
                  <option value="fast">fast / onyx:core</option>
                  <option value="deep">deep / onyx:deep</option>
                </select>
              </label>
            </div>
            <label className="mt-3 block text-sm">
              Памет
              <select value={agentDraft.memory_scope} onChange={(event) => setAgentDraft({ ...agentDraft, memory_scope: event.target.value as "shared" | "isolated" })} className="mt-1 w-full rounded-xl bg-onyx-800 px-3 py-2">
                <option value="shared">споделена</option>
                <option value="isolated">изолирана</option>
              </select>
            </label>
            <fieldset className="mt-3">
              <legend className="text-sm">Позволени инструменти</legend>
              <p className="text-xs text-slate-400">Празно означава всички локални инструменти.</p>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                {tools.map((tool) => (
                  <label key={tool.name} className="flex items-center gap-2 rounded-lg bg-onyx-800 px-2 py-1 text-sm">
                    <input type="checkbox" checked={agentDraft.allowed_tools.includes(tool.name)} onChange={() => toggleTool(tool.name)} />
                    {tool.name}
                  </label>
                ))}
              </div>
            </fieldset>
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={() => setAgentModalOpen(false)} className="rounded-xl bg-onyx-800 px-3 py-2">
                Отказ
              </button>
              <button className="rounded-xl bg-onyx-accent px-3 py-2 text-onyx-950">Създай агент</button>
            </div>
          </form>
        </div>
      ) : null}

      <main className="flex min-h-screen min-w-0 flex-1 flex-col">
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-4 py-3">
          <button className="shrink-0 md:hidden" onClick={() => setSidebarOpen(true)}>
            Агенти
          </button>
          <nav className="flex min-w-0 flex-wrap gap-2">
            {SCREENS.map((item) => (
              <button
                key={item.id}
                onClick={() => setScreen(item.id)}
                className={`rounded-full px-3 py-1 text-sm ${screen === item.id ? "bg-onyx-accent text-onyx-950" : "bg-onyx-800"}`}
              >
                {item.label}
              </button>
            ))}
          </nav>
          <span className="hidden text-sm text-slate-400 md:inline">{activeAgent?.name}</span>
        </header>

        {error ? <p className="px-4 py-2 text-sm text-rose-400">{error}</p> : null}

        {screen === "chat" ? (
          <section className="flex flex-1 flex-col">
            <div className="flex min-w-0 flex-wrap gap-2 border-b border-white/10 px-4 py-3">
              <select value={mode} onChange={(event) => setMode(event.target.value)} className="rounded-lg bg-onyx-800 px-2 py-1">
                <option value="ops">Оперативен</option>
                <option value="strategist">Стратег</option>
                <option value="builder">Строител</option>
              </select>
              <select value={depth} onChange={(event) => setDepth(event.target.value)} className="rounded-lg bg-onyx-800 px-2 py-1">
                <option value="auto">auto</option>
                <option value="fast">fast / onyx:core</option>
                <option value="deep">deep / onyx:deep</option>
              </select>
              <label className="rounded-lg bg-onyx-800 px-2 py-1 text-sm">
                Качи файл
                <input
                  type="file"
                  className="hidden"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file) uploadFile(file).catch((err: Error) => setError(err.message));
                  }}
                />
              </label>
              <input
                value={downloadPath}
                onChange={(event) => setDownloadPath(event.target.value)}
                className="min-w-[10rem] flex-1 rounded-lg bg-onyx-800 px-2 py-1 text-sm"
                placeholder="път за сваляне, напр. uploads/note.txt"
              />
              <button onClick={() => downloadFile().catch((err: Error) => setError(err.message))} className="rounded-lg bg-onyx-700 px-3 py-1 text-sm">
                Свали
              </button>
            </div>
            <div className="flex-1 space-y-3 overflow-y-auto px-4 py-4">
              {lines.map((line, index) => (
                <article key={index} className={`max-w-3xl rounded-2xl px-4 py-3 ${line.role === "user" ? "ml-auto bg-onyx-700" : "bg-onyx-800"}`}>
                  <p className="whitespace-pre-wrap text-sm">{line.text || (busy ? "…" : "")}</p>
                  {line.reasoning ? (
                    <details className="mt-2 text-xs text-slate-400">
                      <summary>Разсъждение</summary>
                      <pre className="mt-1 overflow-x-auto whitespace-pre-wrap">{JSON.stringify(line.reasoning, null, 2)}</pre>
                    </details>
                  ) : null}
                  {line.tools ? (
                    <details className="mt-2 text-xs text-slate-400">
                      <summary>Инструменти</summary>
                      <pre className="mt-1 overflow-x-auto whitespace-pre-wrap">{JSON.stringify(line.tools, null, 2)}</pre>
                    </details>
                  ) : null}
                </article>
              ))}
            </div>
            <form onSubmit={sendChat} className="border-t border-white/10 p-4">
              <div className="flex min-w-0 flex-col gap-2 sm:flex-row">
                <input
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  className="min-w-0 flex-1 rounded-xl border border-white/10 bg-onyx-900 px-3 py-3"
                  placeholder="Пиши на избрания агент…"
                />
                <button disabled={busy} className="rounded-xl bg-onyx-accent px-4 py-3 font-medium text-onyx-950">
                  Изпрати
                </button>
              </div>
            </form>
          </section>
        ) : null}

        {screen === "memory" ? (
          <section className="space-y-4 overflow-y-auto p-4">
            <form onSubmit={addMemory} className="flex flex-col gap-2 sm:flex-row">
              <input value={memoryDraft} onChange={(event) => setMemoryDraft(event.target.value)} className="flex-1 rounded-xl bg-onyx-800 px-3 py-2" placeholder="Нов факт" />
              <button className="rounded-xl bg-onyx-accent px-3 py-2 text-onyx-950">Добави</button>
            </form>
            <div className="flex flex-col gap-2 sm:flex-row">
              <input value={memoryQuery} onChange={(event) => setMemoryQuery(event.target.value)} className="flex-1 rounded-xl bg-onyx-800 px-3 py-2" placeholder="Търсене в паметта" />
              <button onClick={() => loadMemory().catch((err: Error) => setError(err.message))} className="rounded-xl bg-onyx-700 px-3 py-2">
                Търси
              </button>
            </div>
            <ul className="space-y-2">
              {memories.map((item, index) => (
                <li key={String(item.id || index)} className="rounded-xl bg-onyx-800 px-3 py-2 text-sm">
                  <span className="text-xs text-slate-400">{String(item.category || "")}</span>
                  <p>{String(item.content || "")}</p>
                </li>
              ))}
            </ul>
            <div className="grid gap-3 lg:grid-cols-3">
              <section className="rounded-xl bg-onyx-900 p-3">
                <h2 className="font-medium">Проекти</h2>
                <ul className="mt-2 space-y-2 text-sm">
                  {projects.map((item, index) => (
                    <li key={String(item.id || index)}>
                      <strong>{String(item.name || "")}</strong>
                      <p className="text-slate-400">{String(item.summary || item.status || "")}</p>
                    </li>
                  ))}
                </ul>
              </section>
              <section className="rounded-xl bg-onyx-900 p-3">
                <h2 className="font-medium">Решения</h2>
                <ul className="mt-2 space-y-2 text-sm">
                  {decisions.map((item, index) => (
                    <li key={String(item.id || index)}>
                      <strong>{String(item.topic || "")}</strong>
                      <p className="text-slate-400">{String(item.decision || "")}</p>
                    </li>
                  ))}
                </ul>
              </section>
              <section className="rounded-xl bg-onyx-900 p-3">
                <h2 className="font-medium">Предпочитания</h2>
                <ul className="mt-2 space-y-2 text-sm">
                  {preferences.map((item, index) => (
                    <li key={String(item.key || index)}>
                      <strong>{String(item.key || "")}</strong>: {String(item.value || "")}
                    </li>
                  ))}
                </ul>
              </section>
            </div>
            <section className="rounded-xl bg-onyx-900 p-3">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-medium">Markdown памет</h2>
                <select value={memoryFile} onChange={(event) => setMemoryFile(event.target.value as (typeof MEMORY_FILES)[number])} className="rounded-lg bg-onyx-800 px-2 py-1 text-sm">
                  {MEMORY_FILES.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
                <button onClick={() => saveMemoryFile().catch((err: Error) => setError(err.message))} className="rounded-lg bg-onyx-accent px-3 py-1 text-sm text-onyx-950">
                  Запази
                </button>
              </div>
              <textarea value={memoryMarkdown} onChange={(event) => setMemoryMarkdown(event.target.value)} className="mt-3 min-h-48 w-full rounded-xl bg-onyx-800 px-3 py-2 font-mono text-sm" />
            </section>
          </section>
        ) : null}

        {screen === "automations" ? (
          <section className="space-y-4 overflow-y-auto p-4">
            <form onSubmit={createAutomation} className="flex flex-col gap-2 sm:flex-row">
              <input value={automationText} onChange={(event) => setAutomationText(event.target.value)} className="flex-1 rounded-xl bg-onyx-800 px-3 py-2" placeholder="всеки ден в 9 направи кратък бриф" />
              <button className="rounded-xl bg-onyx-accent px-3 py-2 text-onyx-950">Създай</button>
            </form>
            <ul className="space-y-2">
              {automations.map((item) => (
                <li key={String(item.id)} className="rounded-xl bg-onyx-800 px-3 py-2 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button onClick={() => setSelectedAutomationId(String(item.id))} className="text-left">
                      <strong>{String(item.name)}</strong>
                      <span className="ml-2 text-xs text-slate-400">{item.enabled ? "активна" : "пауза"}</span>
                    </button>
                    <div className="flex gap-2">
                      <button
                        onClick={() => runAutomation(String(item.id)).catch((err: Error) => setError(err.message))}
                        className="text-onyx-accent"
                      >
                        Пусни сега
                      </button>
                      <button
                        onClick={() => toggleAutomation(item).catch((err: Error) => setError(err.message))}
                        className="text-slate-300"
                      >
                        {item.enabled ? "Пауза" : "Пусни отново"}
                      </button>
                    </div>
                  </div>
                  <p className="text-slate-400">{String(item.prompt_template || item.trigger_type || "")}</p>
                </li>
              ))}
            </ul>
            <section className="rounded-xl bg-onyx-900 p-3">
              <h2 className="font-medium">Дневник на изпълненията</h2>
              <ul className="mt-2 space-y-2 text-sm">
                {runs.map((item, index) => (
                  <li key={String(item.id || index)} className="rounded-lg bg-onyx-800 px-3 py-2">
                    <span className="text-xs text-slate-400">{String(item.status || "")}</span>
                    <p>{String(item.output || item.error || item.trigger_source || "")}</p>
                  </li>
                ))}
              </ul>
            </section>
            <section className="rounded-xl bg-onyx-900 p-3">
              <h2 className="font-medium">Известия</h2>
              <ul className="mt-2 space-y-2 text-sm">
                {notifications.map((item, index) => (
                  <li key={String(item.id || index)} className="flex items-start justify-between gap-2 rounded-lg bg-onyx-800 px-3 py-2">
                    <div>
                      <strong>{String(item.title || "")}</strong>
                      <p className="text-slate-400">{String(item.body || "")}</p>
                    </div>
                    {!item.read ? (
                      <button onClick={() => markNotificationRead(String(item.id)).catch((err: Error) => setError(err.message))} className="text-onyx-accent">
                        Прочетено
                      </button>
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>
          </section>
        ) : null}

        {screen === "system" ? (
          <section className="space-y-4 overflow-y-auto p-4">
            <div className="flex items-center justify-between">
              <h2 className="font-medium">Живи показатели</h2>
              <button onClick={() => loadStats().catch((err: Error) => setError(err.message))} className="rounded-xl bg-onyx-700 px-3 py-2 text-sm">
                Обнови
              </button>
            </div>
            <div className="grid gap-3 md:grid-cols-3">
              {[
                { label: "CPU", value: Number(stats?.cpu_percent || 0), detail: `${Number(stats?.cpu_percent || 0).toFixed(1)}%` },
                { label: "RAM", value: Number(memoryStats.percent || 0), detail: `${formatBytes(memoryStats.used)} / ${formatBytes(memoryStats.total)}` },
                { label: "Диск", value: Number(diskStats.percent || 0), detail: `${formatBytes(diskStats.used)} / ${formatBytes(diskStats.total)}` },
              ].map((item) => (
                <article key={item.label} className="rounded-xl bg-onyx-900 p-3">
                  <div className="flex justify-between text-sm">
                    <span>{item.label}</span>
                    <span>{item.detail}</span>
                  </div>
                  <div className="mt-2 h-2 overflow-hidden rounded-full bg-onyx-800">
                    <div className="h-full bg-onyx-accent" style={{ width: `${Math.min(100, Math.max(0, item.value))}%` }} />
                  </div>
                </article>
              ))}
            </div>
            <section className="rounded-xl bg-onyx-900 p-3">
              <h3 className="font-medium">Заредени модели</h3>
              <p className="text-xs text-slate-400">{ollamaStats.ok ? "Ollama е достъпен" : "Ollama не отговаря"}</p>
              <ul className="mt-2 space-y-2 text-sm">
                {loadedModels.length === 0 ? <li className="text-slate-400">Няма заредени модели.</li> : null}
                {loadedModels.map((item, index) => {
                  const model = asRecord(item);
                  return (
                    <li key={String(model.name || index)} className="rounded-lg bg-onyx-800 px-3 py-2">
                      {String(model.name || model.model || "модел")}
                    </li>
                  );
                })}
              </ul>
            </section>
          </section>
        ) : null}
      </main>
    </div>
  );
}
