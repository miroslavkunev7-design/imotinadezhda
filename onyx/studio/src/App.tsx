import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { Room, RoomEvent } from "livekit-client";
import { Agent, api, streamChat } from "./api";
import AgentConfig from "./AgentConfig";
import VisualCard, { VisualCardRecord } from "./VisualCard";

type Screen = "chat" | "memory" | "automations" | "system" | "notices" | "cards" | "computer";

type SkillProposal = {
  id: string;
  kind: "skill" | "tool";
  title: string;
  description: string;
  skill_markdown?: string | null;
  tool_name?: string | null;
  status?: string;
};


type ChatLine = {
  role: "user" | "assistant";
  text: string;
  reasoning?: unknown;
  tools?: unknown;
  pdfPath?: string;
  letterhead?: boolean;
  proposal?: SkillProposal;
  proposalState?: "pending" | "declined" | "installed";
  card?: VisualCardRecord;
  badge?: string;
};

const SCREENS: { id: Screen; label: string }[] = [
  { id: "chat", label: "Чат" },
  { id: "memory", label: "Памет" },
  { id: "automations", label: "Автоматизации" },
  { id: "system", label: "Система" },
  { id: "notices", label: "Известия" },
  { id: "cards", label: "Карти / Планове" },
  { id: "computer", label: "Компютър" },
];

function PdfCard({
  path,
  letterhead,
  onPreview,
  onToggle,
  onDownload,
}: {
  path: string;
  letterhead: boolean;
  onPreview: (path: string) => Promise<string>;
  onToggle: (enabled: boolean) => void;
  onDownload: () => void;
}) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    let active = true;
    onPreview(path)
      .then((next) => {
        if (active) setUrl(next);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [path, letterhead, onPreview]);
  return (
    <div className="mt-3 rounded-xl border border-white/10 bg-onyx-950 p-2">
      {url ? <iframe title="Преглед на PDF" src={url} className="h-64 w-full rounded-lg bg-white" /> : <p className="text-xs text-slate-400">Зареждане на PDF…</p>}
      <div className="mt-2 flex flex-wrap gap-2">
        <button onClick={onDownload} className="rounded-lg bg-onyx-accent px-3 py-1 text-sm text-onyx-950">
          Изтегли PDF
        </button>
        <button onClick={() => onToggle(!letterhead)} className="rounded-lg bg-onyx-700 px-3 py-1 text-sm">
          {letterhead ? "Махни шапка" : "Сложи шапка"}
        </button>
      </div>
    </div>
  );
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
  const [memories, setMemories] = useState<Array<Record<string, unknown>>>([]);
  const [memoryQuery, setMemoryQuery] = useState("");
  const [memoryDraft, setMemoryDraft] = useState("");
  const [automations, setAutomations] = useState<Array<Record<string, unknown>>>([]);
  const [automationText, setAutomationText] = useState("");
  const [stats, setStats] = useState<Record<string, unknown> | null>(null);
  const [notices, setNotices] = useState<Array<Record<string, unknown>>>([]);
  const [watchdog, setWatchdog] = useState<Record<string, unknown> | null>(null);
  const [configAgent, setConfigAgent] = useState<Agent | null>(null);
  const [cards, setCards] = useState<VisualCardRecord[]>([]);
  const [computerStatus, setComputerStatus] = useState<Record<string, unknown> | null>(null);
  const [computerHistory, setComputerHistory] = useState<Array<Record<string, unknown>>>([]);
  const [computerUrl, setComputerUrl] = useState("https://www.mobile.bg");
  const [computerShot, setComputerShot] = useState<string>("");
  const [newAgentName, setNewAgentName] = useState("");
  const [recording, setRecording] = useState(false);
  const [voiceMode, setVoiceMode] = useState(false);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const roomRef = useRef<Room | null>(null);
  const [callState, setCallState] = useState("idle");
  const [agentCallState, setAgentCallState] = useState("офлайн");
  const [muted, setMuted] = useState(false);

  const activeAgent = useMemo(
    () => agents.find((item) => item.id === agentId) || agents[0],
    [agents, agentId],
  );

  async function refreshAgents() {
    const data = (await api("/api/agents")) as { agents: Agent[] };
    setAgents(data.agents);
    setAgentId((current) => current || data.agents[0]?.id || "");
  }

  useEffect(() => {
    api("/api/auth/me")
      .then(async () => {
        setAuthed(true);
        await refreshAgents();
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
    } catch (err) {
      setError(err instanceof Error ? err.message : "входът неуспешен");
    }
  }

  async function onLogout() {
    await api("/api/auth/logout", { method: "POST" }).catch(() => undefined);
    setAuthed(false);
    setLines([]);
  }

  async function createAgent() {
    const name = newAgentName.trim() || "Нов агент";
    const created = (await api("/api/agents", {
      method: "POST",
      body: JSON.stringify({
        name,
        system_prompt: `Ти си ${name} — локален агент на Миро.`,
        default_mode: "ops",
        memory_scope: "shared",
      }),
    })) as { agent: Agent };
    setNewAgentName("");
    await refreshAgents();
    setAgentId(created.agent.id);
    setSidebarOpen(false);
  }

  function pdfFromTools(tools: unknown): string | undefined {
    if (!Array.isArray(tools)) return undefined;
    for (const item of tools) {
      const row = item && typeof item === "object" ? (item as Record<string, unknown>) : {};
      const result = row.result && typeof row.result === "object" ? (row.result as Record<string, unknown>) : row;
      const path = String(result.pdf_path || "");
      if (path.endsWith(".pdf")) return path;
    }
    return undefined;
  }

  async function previewPdf(path: string) {
    const name = path.split("/").pop() || path;
    const response = await fetch(`/api/files/outputs/${encodeURIComponent(name)}`, { credentials: "include" });
    if (!response.ok) throw new Error("прегледът на PDF неуспешен");
    return URL.createObjectURL(await response.blob());
  }

  async function toggleLetterhead(lineIndex: number, enabled: boolean) {
    const result = (await api("/api/tools/run", {
      method: "POST",
      body: JSON.stringify({
        name: "apply_letterhead_pdf",
        arguments: { with_letterhead: enabled },
        agent_id: activeAgent?.id,
      }),
    })) as { ok?: boolean; result?: { pdf_path?: string } };
    const pdfPath = result.result?.pdf_path;
    setLines((current) =>
      current.map((line, index) =>
        index === lineIndex ? { ...line, pdfPath: pdfPath || line.pdfPath, letterhead: enabled } : line,
      ),
    );
  }

  async function sendChat(event: FormEvent) {
    event.preventDefault();
    if (!draft.trim() || !activeAgent) return;
    const message = draft.trim();
    setDraft("");
    setBusy(true);
    setLines((current) => [...current, { role: "user", text: message }, { role: "assistant", text: "" }]);
    const teachLike = /^\/teach\b/i.test(message) || /^искам да те науча на това/i.test(message);
    if (teachLike) {
      try {
        const data = (await api("/api/chat", {
          method: "POST",
          body: JSON.stringify({ message, agent_id: activeAgent.id, stream: false }),
        })) as { reply: string; badge?: string };
        setLines((current) => {
          const next = [...current];
          next[next.length - 1] = { role: "assistant", text: data.reply, badge: data.badge || data.reply };
          return next;
        });
      } catch (err) {
        setError(err instanceof Error ? err.message : "урокът не се записа");
      } finally {
        setBusy(false);
      }
      return;
    }
    try {
      if (message.toLowerCase().startsWith("/graphics-card")) {
        const data = (await api("/api/chat", {
          method: "POST",
          body: JSON.stringify({
            message,
            session_id: sessionId,
            agent_id: activeAgent.id,
            stream: false,
          }),
        })) as { reply: string; session_id: string; visual_card?: VisualCardRecord };
        setSessionId(data.session_id);
        setLines((current) => {
          const next = [...current];
          next[next.length - 1] = { role: "assistant", text: data.reply, card: data.visual_card };
          return next;
        });
        if (data.visual_card) setCards((current) => [data.visual_card!, ...current]);
        return;
      }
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
              pdfPath: pdfFromTools(eventData.tools_used) || last.pdfPath,
              proposal: (eventData.skill_proposal as SkillProposal | undefined) ?? last.proposal,
              proposalState: eventData.skill_proposal ? "pending" : last.proposalState,
            };
            return next;
          });
        },
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "чатът прекъсна");
    } finally {
      setBusy(false);
      if (voiceMode) {
        setLines((current) => {
          const last = current[current.length - 1];
          if (last?.role === "assistant" && last.text) {
            speakText(last.text).catch((err: Error) => setError(err.message));
          }
          return current;
        });
      }
    }
  }

  function playBase64Wav(audioBase64: string) {
    const binary = atob(audioBase64);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
    const url = URL.createObjectURL(new Blob([bytes], { type: "audio/wav" }));
    const audio = new Audio(url);
    audio.onended = () => URL.revokeObjectURL(url);
    return audio.play();
  }

  async function speakText(text: string) {
    if (!text.trim()) return;
    const data = (await api("/api/voice/tts", { method: "POST", body: JSON.stringify({ text }) })) as {
      audio_base64: string;
    };
    await playBase64Wav(data.audio_base64);
  }

  async function startRecording() {
    if (!activeAgent || recording) return;
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const recorder = new MediaRecorder(stream);
    chunksRef.current = [];
    recorder.ondataavailable = (event) => {
      if (event.data.size) chunksRef.current.push(event.data);
    };
    recorder.onstop = () => {
      stream.getTracks().forEach((track) => track.stop());
      const blob = new Blob(chunksRef.current, { type: recorder.mimeType || "audio/webm" });
      sendVoice(blob).catch((err: Error) => setError(err.message));
    };
    recorderRef.current = recorder;
    recorder.start();
    setRecording(true);
  }

  function stopRecording() {
    recorderRef.current?.stop();
    recorderRef.current = null;
    setRecording(false);
  }

  async function startCall() {
    if (!activeAgent) return;
    setError("");
    const issued = (await api("/api/voice/livekit/token", {
      method: "POST",
      body: JSON.stringify({ agent_id: activeAgent.id }),
    })) as { token: string; url: string; room: string };
    const status = (await api("/api/voice/livekit/status")) as { reachable: boolean };
    setAgentCallState(status.reachable ? "сървърът е готов" : "LiveKit не отговаря");
    const room = new Room();
    room.on(RoomEvent.Connected, () => setCallState("свързан"));
    room.on(RoomEvent.Disconnected, () => setCallState("idle"));
    room.on(RoomEvent.ParticipantConnected, () => setAgentCallState("агентът е в стаята"));
    await room.connect(issued.url, issued.token);
    await room.localParticipant.setMicrophoneEnabled(true);
    roomRef.current = room;
    setMuted(false);
    setCallState("свързан");
  }

  async function hangupCall() {
    await roomRef.current?.disconnect();
    roomRef.current = null;
    setCallState("idle");
    setMuted(false);
  }

  async function toggleMute() {
    const room = roomRef.current;
    if (!room) return;
    const next = !muted;
    await room.localParticipant.setMicrophoneEnabled(!next);
    setMuted(next);
  }

  async function sendVoice(blob: Blob) {
    if (!activeAgent) return;
    setBusy(true);
    const body = new FormData();
    body.append("file", blob, "speech.webm");
    body.append("agent_id", activeAgent.id);
    body.append("mode", mode);
    body.append("depth", depth);
    if (sessionId) body.append("session_id", sessionId);
    try {
      const data = (await api("/api/voice/converse", { method: "POST", body })) as {
        transcript: string;
        reply: string;
        session_id: string;
        audio_base64: string;
      };
      setSessionId(data.session_id);
      setLines((current) => [
        ...current,
        { role: "user", text: data.transcript },
        { role: "assistant", text: data.reply },
      ]);
      if (voiceMode || data.audio_base64) await playBase64Wav(data.audio_base64);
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
      return;
    }
    const data = (await api("/api/memory")) as { memories: Array<Record<string, unknown>> };
    setMemories(data.memories);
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

  async function loadAutomations() {
    const data = (await api("/api/automations")) as { automations: Array<Record<string, unknown>> };
    setAutomations(data.automations);
  }

  async function createAutomation(event: FormEvent) {
    event.preventDefault();
    if (!automationText.trim()) return;
    await api("/api/automations", { method: "POST", body: JSON.stringify({ text: automationText.trim() }) });
    setAutomationText("");
    await loadAutomations();
  }

  async function loadStats() {
    const data = (await api("/api/system/stats")) as Record<string, unknown>;
    setStats(data);
  }

  async function loadComputer() {
    const status = (await api("/api/computer/status")) as Record<string, unknown>;
    const history = (await api("/api/computer/history")) as { history: Array<Record<string, unknown>> };
    setComputerStatus(status);
    setComputerHistory(history.history || []);
    if (status.latest_screenshot) {
      const response = await fetch("/api/computer/screenshot", { credentials: "include" });
      if (response.ok) {
        const blob = await response.blob();
        setComputerShot(URL.createObjectURL(blob));
      }
    }
  }

  async function loadNotices() {
    const data = (await api("/api/notifications")) as { notifications: Array<Record<string, unknown>> };
    setNotices(data.notifications);
    const report = (await api("/api/system/watchdog")) as { report: Record<string, unknown> };
    setWatchdog(report.report);
  }

  useEffect(() => {
    if (!authed) return;
    if (screen === "memory") loadMemory().catch((err: Error) => setError(err.message));
    if (screen === "automations") loadAutomations().catch((err: Error) => setError(err.message));
    if (screen === "system") loadStats().catch((err: Error) => setError(err.message));
    if (screen === "notices") loadNotices().catch((err: Error) => setError(err.message));
    if (screen === "cards") {
      api("/api/visual-cards")
        .then((data) => setCards((data as { cards: VisualCardRecord[] }).cards))
        .catch((err: Error) => setError(err.message));
    }
    if (screen === "computer") loadComputer().catch((err: Error) => setError(err.message));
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
                setConfigAgent(agent);
              }}
              className={`flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left ${
                agent.id === activeAgent?.id ? "bg-onyx-700" : "bg-onyx-800"
              }`}
            >
              <span className="grid h-9 w-9 place-items-center rounded-full bg-onyx-950 text-sm">
                {(agent.icon || agent.name).slice(0, 1).toUpperCase()}
              </span>
              <span>
                <span className="block font-medium">{agent.name}</span>
                <span className="block text-xs text-slate-400">{agent.role || agent.slug}</span>
              </span>
            </button>
          ))}
        </div>
        <div className="mt-4 flex gap-2">
          <input
            value={newAgentName}
            onChange={(event) => setNewAgentName(event.target.value)}
            className="min-w-0 flex-1 rounded-xl border border-white/10 bg-onyx-800 px-3 py-2 text-sm"
            placeholder="Име на агент"
          />
          <button onClick={() => createAgent().catch((err: Error) => setError(err.message))} className="rounded-xl bg-onyx-accent px-3 py-2 text-sm text-onyx-950">
            + Нов агент
          </button>
        </div>
        <button onClick={onLogout} className="mt-6 text-sm text-slate-400">
          Изход
        </button>
      </aside>

      {configAgent ? (
        <AgentConfig
          agent={configAgent}
          onClose={() => setConfigAgent(null)}
          onCall={() => startCall().catch((err: Error) => setError(err.message))}
        />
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
                  {line.card ? (
                    <VisualCard
                      card={line.card}
                      onChange={(next) => {
                        setLines((current) => current.map((item) => (item.card?.id === next.id ? { ...item, card: next } : item)));
                        setCards((current) => current.map((item) => (item.id === next.id ? next : item)));
                      }}
                    />
                  ) : null}
                  {line.badge ? (
                    <p className="mt-2 inline-block rounded-full bg-onyx-950 px-2 py-1 text-xs text-onyx-accent">{line.badge}</p>
                  ) : null}
                  {line.role === "assistant" && line.text ? (
                    <button
                      onClick={() => speakText(line.text).catch((err: Error) => setError(err.message))}
                      className="mt-2 text-xs text-onyx-accent"
                    >
                      Прочети на глас
                    </button>
                  ) : null}
                  {line.pdfPath ? (
                    <PdfCard
                      path={line.pdfPath}
                      letterhead={Boolean(line.letterhead)}
                      onPreview={previewPdf}
                      onToggle={(enabled) => toggleLetterhead(index, enabled).catch((err: Error) => setError(err.message))}
                      onDownload={() => {
                        setDownloadPath(line.pdfPath || "");
                        downloadFile().catch((err: Error) => setError(err.message));
                      }}
                    />
                  ) : null}
                  {line.proposal ? (
                    <div className="mt-3 rounded-xl border border-white/10 bg-onyx-950 p-3">
                      <span className="rounded-full bg-onyx-700 px-2 py-0.5 text-[10px] uppercase tracking-wide">
                        {line.proposal.kind === "tool" ? "ИНСТРУМЕНТ" : "SKILL"}
                      </span>
                      <p className="mt-2 text-sm font-medium">{line.proposal.title}</p>
                      <p className="text-xs text-slate-400">{line.proposal.description}</p>
                      {line.proposal.skill_markdown ? (
                        <details className="mt-2 text-xs text-slate-400">
                          <summary>SKILL.md</summary>
                          <pre className="mt-1 whitespace-pre-wrap">{line.proposal.skill_markdown}</pre>
                        </details>
                      ) : null}
                      {line.proposalState === "declined" ? <p className="mt-2 text-xs text-slate-400">Отказано</p> : null}
                      {line.proposalState === "installed" ? (
                        <div className="mt-2 flex gap-2">
                          <p className="text-xs text-emerald-400">Инсталирано ✓</p>
                          <button
                            className="text-xs text-onyx-accent"
                            onClick={() => {
                              setDraft("Продължи със задачата след инсталацията.");
                            }}
                          >
                            Продължи
                          </button>
                        </div>
                      ) : null}
                      {!line.proposalState || line.proposalState === "pending" ? (
                        <div className="mt-2 flex gap-2">
                          <button
                            className="rounded-lg bg-onyx-800 px-2 py-1 text-xs"
                            onClick={() =>
                              api(`/api/skill-proposals/${line.proposal?.id}/decline`, { method: "POST" })
                                .then(() =>
                                  setLines((current) =>
                                    current.map((item, itemIndex) =>
                                      itemIndex === index ? { ...item, proposalState: "declined" } : item,
                                    ),
                                  ),
                                )
                                .catch((err: Error) => setError(err.message))
                            }
                          >
                            Откажи
                          </button>
                          <button
                            className="rounded-lg bg-onyx-accent px-2 py-1 text-xs text-onyx-950"
                            onClick={() =>
                              api(`/api/skill-proposals/${line.proposal?.id}/install`, { method: "POST" })
                                .then(() =>
                                  setLines((current) =>
                                    current.map((item, itemIndex) =>
                                      itemIndex === index ? { ...item, proposalState: "installed" } : item,
                                    ),
                                  ),
                                )
                                .catch((err: Error) => setError(err.message))
                            }
                          >
                            Инсталирай
                          </button>
                        </div>
                      ) : null}
                    </div>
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
                {draft.startsWith("/") || draft === "" ? (
                  <button
                    type="button"
                    onClick={() => setDraft("/graphics-card ")}
                    className="rounded-xl bg-onyx-800 px-3 py-3 text-xs text-onyx-accent"
                  >
                    /graphics-card
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => (recording ? stopRecording() : startRecording().catch((err: Error) => setError(err.message)))}
                  className={`rounded-xl px-4 py-3 font-medium ${recording ? "bg-rose-500 text-white" : "bg-onyx-700"}`}
                >
                  {recording ? "Запис…" : "Микрофон"}
                </button>
                <button disabled={busy} className="rounded-xl bg-onyx-accent px-4 py-3 font-medium text-onyx-950">
                  Изпрати
                </button>
              </div>
              <label className="mt-2 flex items-center gap-2 text-sm text-slate-400">
                <input type="checkbox" checked={voiceMode} onChange={(event) => setVoiceMode(event.target.checked)} />
                Гласов режим: чети отговорите автоматично
              </label>
              <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
                <button type="button" onClick={() => startCall().catch((err: Error) => setError(err.message))} className="rounded-xl bg-onyx-700 px-3 py-2">
                  Обади се
                </button>
                <button type="button" onClick={() => hangupCall().catch((err: Error) => setError(err.message))} className="rounded-xl bg-onyx-800 px-3 py-2">
                  Затвори
                </button>
                <button type="button" onClick={() => toggleMute().catch((err: Error) => setError(err.message))} className="rounded-xl bg-onyx-800 px-3 py-2">
                  {muted ? "Включи звука" : "Заглуши"}
                </button>
                <span className="text-slate-400">връзка: {callState}</span>
                <span className="text-slate-400">агент: {agentCallState}</span>
              </div>
            </form>
          </section>
        ) : null}

        {screen === "memory" ? (
          <section className="space-y-4 p-4">
            <form onSubmit={addMemory} className="flex gap-2">
              <input value={memoryDraft} onChange={(event) => setMemoryDraft(event.target.value)} className="flex-1 rounded-xl bg-onyx-800 px-3 py-2" placeholder="Нов факт" />
              <button className="rounded-xl bg-onyx-accent px-3 py-2 text-onyx-950">Добави</button>
            </form>
            <div className="flex gap-2">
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
          </section>
        ) : null}

        {screen === "automations" ? (
          <section className="space-y-4 p-4">
            <form onSubmit={createAutomation} className="flex gap-2">
              <input value={automationText} onChange={(event) => setAutomationText(event.target.value)} className="flex-1 rounded-xl bg-onyx-800 px-3 py-2" placeholder="всеки ден в 9 направи кратък бриф" />
              <button className="rounded-xl bg-onyx-accent px-3 py-2 text-onyx-950">Създай</button>
            </form>
            <ul className="space-y-2">
              {automations.map((item) => (
                <li key={String(item.id)} className="rounded-xl bg-onyx-800 px-3 py-2 text-sm">
                  <div className="flex items-center justify-between gap-2">
                    <strong>{String(item.name)}</strong>
                    <button
                      onClick={() =>
                        api(`/api/automations/${item.id}/run`, { method: "POST" })
                          .then(loadAutomations)
                          .catch((err: Error) => setError(err.message))
                      }
                      className="text-onyx-accent"
                    >
                      Пусни
                    </button>
                  </div>
                  <p className="text-slate-400">{String(item.prompt_template || item.trigger_type || "")}</p>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {screen === "system" ? (
          <section className="space-y-3 p-4">
            <button onClick={() => loadStats().catch((err: Error) => setError(err.message))} className="rounded-xl bg-onyx-700 px-3 py-2">
              Обнови
            </button>
            <pre className="overflow-x-auto rounded-xl bg-onyx-800 p-3 text-xs">{JSON.stringify(stats, null, 2)}</pre>
          </section>
        ) : null}

        {screen === "cards" ? (
          <section className="space-y-3 overflow-y-auto p-4">
            {cards.length === 0 ? <p className="text-sm text-slate-400">Няма записани карти. Ползвай /graphics-card в чата.</p> : null}
            {cards.map((card) => (
              <VisualCard
                key={card.id}
                card={card}
                onChange={(next) => setCards((current) => current.map((item) => (item.id === next.id ? next : item)))}
              />
            ))}
          </section>
        ) : null}

        {screen === "computer" ? (
          <section className="space-y-3 p-4">
            <div className="rounded-xl bg-onyx-900 p-3 text-sm">
              <p>Статус: {computerStatus?.active ? "активен" : "спрян"}</p>
              <p>URL: {String(computerStatus?.url || "няма")}</p>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row">
              <input value={computerUrl} onChange={(event) => setComputerUrl(event.target.value)} className="flex-1 rounded-xl bg-onyx-800 px-3 py-2" />
              <button
                onClick={() =>
                  api("/api/computer/navigate", { method: "POST", body: JSON.stringify({ url: computerUrl }) })
                    .then(loadComputer)
                    .catch((err: Error) => setError(err.message))
                }
                className="rounded-xl bg-onyx-accent px-3 py-2 text-onyx-950"
              >
                Навигирай
              </button>
              <button onClick={() => loadComputer().catch((err: Error) => setError(err.message))} className="rounded-xl bg-onyx-700 px-3 py-2">
                Обнови снимката
              </button>
              <button
                onClick={() => api("/api/computer/stop", { method: "POST" }).then(loadComputer).catch((err: Error) => setError(err.message))}
                className="rounded-xl bg-onyx-800 px-3 py-2"
              >
                Спри
              </button>
            </div>
            {computerShot ? <img src={computerShot} alt="Последна снимка от компютъра" className="max-h-80 rounded-xl border border-white/10" /> : null}
            <ul className="space-y-2 text-sm">
              {computerHistory.map((item, index) => (
                <li key={index} className="rounded-xl bg-onyx-800 px-3 py-2">
                  {String(item.action)}
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {screen === "notices" ? (
          <section className="space-y-3 p-4">
            <div className="flex flex-wrap gap-2">
              <button onClick={() => loadNotices().catch((err: Error) => setError(err.message))} className="rounded-xl bg-onyx-700 px-3 py-2">
                Обнови
              </button>
              <button
                onClick={() => api("/api/sleep/run", { method: "POST" }).then(loadNotices).catch((err: Error) => setError(err.message))}
                className="rounded-xl bg-onyx-accent px-3 py-2 text-onyx-950"
              >
                Пусни нощна консолидация
              </button>
            </div>
            {watchdog ? (
              <pre className="overflow-x-auto rounded-xl bg-onyx-800 p-3 text-xs">{JSON.stringify(watchdog, null, 2)}</pre>
            ) : null}
            <ul className="space-y-2">
              {notices.map((item, index) => (
                <li key={String(item.id || index)} className="rounded-xl bg-onyx-800 px-3 py-2 text-sm">
                  <strong>{String(item.title || "")}</strong>
                  <p className="text-slate-400">{String(item.body || "")}</p>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </main>
    </div>
  );
}
