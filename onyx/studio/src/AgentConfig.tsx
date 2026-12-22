import { useEffect, useState } from "react";
import { Agent, api } from "./api";

type ToolPolicy = {
  name: string;
  description: string;
  category: string;
  risk: string;
  global_policy: string;
  effective_policy: string;
};

type Approval = {
  id: string;
  tool_name: string;
  reason?: string;
  arguments?: Record<string, unknown>;
  status: string;
};

const POLICIES = [
  { id: "always_allow", label: "Винаги позволявай" },
  { id: "auto_review", label: "Автоматичен преглед" },
  { id: "needs_approval", label: "Изисква одобрение" },
  { id: "blocked", label: "Блокиран" },
];

const SECTIONS = [
  { id: "tools", label: "Инструменти и права" },
  { id: "skills", label: "Умения" },
  { id: "routines", label: "Автоматизации" },
  { id: "files", label: "Библиотека / файлове" },
  { id: "voice", label: "Глас и LiveKit" },
  { id: "memory", label: "Известия и памет" },
  { id: "teachings", label: "Научено" },
] as const;

export default function AgentConfig({
  agent,
  onClose,
  onCall,
}: {
  agent: Agent;
  onClose: () => void;
  onCall: () => void;
}) {
  const [section, setSection] = useState<(typeof SECTIONS)[number]["id"]>("tools");
  const [tools, setTools] = useState<ToolPolicy[]>([]);
  const [category, setCategory] = useState("all");
  const [approvals, setApprovals] = useState<Approval[]>([]);
  const [skills, setSkills] = useState<Array<Record<string, unknown>>>([]);
  const [enabledSkills, setEnabledSkills] = useState<string[]>([]);
  const [routines, setRoutines] = useState<Array<Record<string, unknown>>>([]);
  const [routineText, setRoutineText] = useState("");
  const [files, setFiles] = useState<Array<Record<string, unknown>>>([]);
  const [filePath, setFilePath] = useState("uploads");
  const [voiceStatus, setVoiceStatus] = useState<Record<string, unknown> | null>(null);
  const [piperVoice, setPiperVoice] = useState("bg_BG-dimitar-medium");
  const [notificationsEnabled, setNotificationsEnabled] = useState(true);
  const [memoryQuery, setMemoryQuery] = useState("");
  const [memories, setMemories] = useState<Array<Record<string, unknown>>>([]);
  const [error, setError] = useState("");
  const [teachings, setTeachings] = useState<Array<Record<string, unknown>>>([]);

  async function loadTools() {
    const data = (await api(`/api/permissions/tools?agent_id=${agent.id}`)) as { tools: ToolPolicy[] };
    setTools(data.tools);
    const queue = (await api("/api/approvals")) as { approvals: Approval[] };
    setApprovals(queue.approvals);
  }

  async function loadSkills() {
    const data = (await api("/api/skills")) as { skills: Array<Record<string, unknown>> };
    setSkills(data.skills);
    const settings = (await api(`/api/agents/${agent.id}/settings`)) as {
      settings: { skills?: string[]; notifications_enabled?: boolean; piper_voice?: string };
    };
    setEnabledSkills(settings.settings.skills || data.skills.map((item) => String(item.slug)));
    setNotificationsEnabled(settings.settings.notifications_enabled !== false);
    setPiperVoice(settings.settings.piper_voice || "bg_BG-dimitar-medium");
  }

  async function loadRoutines() {
    const data = (await api("/api/automations")) as { automations: Array<Record<string, unknown>> };
    setRoutines(data.automations);
  }

  async function loadFiles(path = filePath) {
    const data = (await api(`/api/files/list?path=${encodeURIComponent(path)}`)) as {
      entries: Array<Record<string, unknown>>;
    };
    setFiles(data.entries);
  }

  async function loadVoice() {
    const data = (await api("/api/voice/livekit/status")) as Record<string, unknown>;
    setVoiceStatus(data);
  }

  async function searchMemory() {
    if (!memoryQuery.trim()) {
      const data = (await api("/api/memory")) as { memories: Array<Record<string, unknown>> };
      setMemories(data.memories);
      return;
    }
    const data = (await api(`/api/memory/search?q=${encodeURIComponent(memoryQuery.trim())}`)) as {
      results: Array<Record<string, unknown>>;
    };
    setMemories(data.results);
  }

  useEffect(() => {
    api(`/api/agents/${agent.id}/teachings`)
      .then((data) => setTeachings((data as { teachings: Array<Record<string, unknown>> }).teachings))
      .catch((err: Error) => setError(err.message));
    Promise.all([loadTools(), loadSkills(), loadRoutines(), loadFiles(), loadVoice(), searchMemory()]).catch(
      (err: Error) => setError(err.message),
    );
  }, [agent.id]);

  const categories = ["all", ...Array.from(new Set(tools.map((item) => item.category)))];
  const visibleTools = tools.filter((item) => category === "all" || item.category === category);

  return (
    <div className="fixed inset-0 z-40 overflow-y-auto bg-black/70 p-3 md:p-6">
      <div className="mx-auto max-w-5xl rounded-2xl border border-white/10 bg-onyx-900 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-xs uppercase tracking-[0.3em] text-onyx-accent">Конфигурация</p>
            <h2 className="text-xl font-semibold">{agent.name}</h2>
          </div>
          <button onClick={onClose} className="rounded-xl bg-onyx-800 px-3 py-2 text-sm">
            Затвори
          </button>
        </div>
        {error ? <p className="mt-2 text-sm text-rose-400">{error}</p> : null}
        <div className="mt-4 flex flex-wrap gap-2">
          {SECTIONS.map((item) => (
            <button
              key={item.id}
              onClick={() => setSection(item.id)}
              className={`rounded-full px-3 py-1 text-sm ${section === item.id ? "bg-onyx-accent text-onyx-950" : "bg-onyx-800"}`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {section === "tools" ? (
          <section className="mt-4 space-y-3">
            <div className="flex flex-wrap gap-2">
              <select value={category} onChange={(event) => setCategory(event.target.value)} className="rounded-lg bg-onyx-800 px-2 py-1">
                {categories.map((item) => (
                  <option key={item} value={item}>
                    {item === "all" ? "Всички категории" : item}
                  </option>
                ))}
              </select>
              {[
                ["safe", "Безопасен"],
                ["free", "Свободен"],
                ["strict", "Стриктен"],
              ].map(([id, label]) => (
                <button
                  key={id}
                  onClick={() =>
                    api("/api/permissions/tools", {
                      method: "PUT",
                      body: JSON.stringify({ preset: id, agent_id: agent.id }),
                    })
                      .then(loadTools)
                      .catch((err: Error) => setError(err.message))
                  }
                  className="rounded-lg bg-onyx-800 px-3 py-1 text-sm"
                >
                  {label}
                </button>
              ))}
            </div>
            <ul className="space-y-2">
              {visibleTools.map((tool) => (
                <li key={tool.name} className="rounded-xl bg-onyx-800 p-3">
                  <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
                    <div>
                      <strong>{tool.name}</strong>
                      <p className="text-xs text-slate-400">
                        {tool.category} · риск {tool.risk} · {tool.description}
                      </p>
                    </div>
                    <select
                      value={tool.effective_policy}
                      onChange={(event) =>
                        api("/api/permissions/tools", {
                          method: "PUT",
                          body: JSON.stringify({
                            tool_name: tool.name,
                            policy: event.target.value,
                            agent_id: agent.id,
                          }),
                        })
                          .then(loadTools)
                          .catch((err: Error) => setError(err.message))
                      }
                      className="rounded-lg bg-onyx-900 px-2 py-1 text-sm"
                    >
                      {POLICIES.map((policy) => (
                        <option key={policy.id} value={policy.id}>
                          {policy.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </li>
              ))}
            </ul>
            <section className="rounded-xl bg-onyx-950 p-3">
              <h3 className="font-medium">Чакащи одобрения</h3>
              <ul className="mt-2 space-y-2">
                {approvals.length === 0 ? <li className="text-sm text-slate-400">Няма чакащи заявки.</li> : null}
                {approvals.map((item) => (
                  <li key={item.id} className="rounded-lg bg-onyx-800 p-2 text-sm">
                    <strong>{item.tool_name}</strong>
                    <p className="text-slate-400">{item.reason}</p>
                    <div className="mt-2 flex gap-2">
                      <button
                        onClick={() => api(`/api/approvals/${item.id}/approve`, { method: "POST" }).then(loadTools)}
                        className="text-onyx-accent"
                      >
                        Одобри
                      </button>
                      <button
                        onClick={() => api(`/api/approvals/${item.id}/deny`, { method: "POST" }).then(loadTools)}
                        className="text-rose-400"
                      >
                        Откажи
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          </section>
        ) : null}

        {section === "skills" ? (
          <ul className="mt-4 space-y-2">
            {skills.map((skill) => {
              const slug = String(skill.slug);
              const checked = enabledSkills.includes(slug);
              return (
                <li key={slug} className="flex items-center justify-between rounded-xl bg-onyx-800 px-3 py-2 text-sm">
                  <span>{String(skill.title || slug)}</span>
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => {
                      const next = checked ? enabledSkills.filter((item) => item !== slug) : [...enabledSkills, slug];
                      setEnabledSkills(next);
                      api(`/api/agents/${agent.id}/settings`, {
                        method: "PUT",
                        body: JSON.stringify({ skills: next }),
                      }).catch((err: Error) => setError(err.message));
                    }}
                  />
                </li>
              );
            })}
          </ul>
        ) : null}

        {section === "routines" ? (
          <section className="mt-4 space-y-3">
            <form
              className="flex flex-col gap-2 sm:flex-row"
              onSubmit={(event) => {
                event.preventDefault();
                api("/api/automations", { method: "POST", body: JSON.stringify({ text: routineText }) })
                  .then(() => {
                    setRoutineText("");
                    return loadRoutines();
                  })
                  .catch((err: Error) => setError(err.message));
              }}
            >
              <input
                value={routineText}
                onChange={(event) => setRoutineText(event.target.value)}
                className="flex-1 rounded-xl bg-onyx-800 px-3 py-2"
                placeholder="всеки ден в 9 направи кратък бриф"
              />
              <button className="rounded-xl bg-onyx-accent px-3 py-2 text-onyx-950">Създай</button>
            </form>
            <ul className="space-y-2">
              {routines.map((item) => (
                <li key={String(item.id)} className="flex items-center justify-between rounded-xl bg-onyx-800 px-3 py-2 text-sm">
                  <span>{String(item.name)}</span>
                  <button
                    onClick={() =>
                      api(`/api/automations/${item.id}`, {
                        method: "PATCH",
                        body: JSON.stringify({ enabled: !item.enabled }),
                      }).then(loadRoutines)
                    }
                  >
                    {item.enabled ? "Пауза" : "Пусни"}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {section === "files" ? (
          <section className="mt-4 space-y-3">
            <div className="flex gap-2">
              {["uploads", "outputs", ""].map((path) => (
                <button
                  key={path || "root"}
                  onClick={() => {
                    setFilePath(path);
                    loadFiles(path).catch((err: Error) => setError(err.message));
                  }}
                  className="rounded-lg bg-onyx-800 px-3 py-1 text-sm"
                >
                  {path || "workspace"}
                </button>
              ))}
            </div>
            <ul className="space-y-1 text-sm">
              {files.map((item) => (
                <li key={String(item.name)} className="rounded-lg bg-onyx-800 px-3 py-2">
                  {String(item.type)} · {String(item.name)}
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {section === "voice" ? (
          <section className="mt-4 space-y-3">
            <pre className="overflow-x-auto rounded-xl bg-onyx-800 p-3 text-xs">{JSON.stringify(voiceStatus, null, 2)}</pre>
            <label className="block text-sm">
              Piper глас
              <select
                value={piperVoice}
                onChange={(event) => {
                  setPiperVoice(event.target.value);
                  api(`/api/agents/${agent.id}/settings`, {
                    method: "PUT",
                    body: JSON.stringify({ piper_voice: event.target.value }),
                  }).catch((err: Error) => setError(err.message));
                }}
                className="mt-1 w-full rounded-xl bg-onyx-800 px-3 py-2"
              >
                <option value="bg_BG-dimitar-medium">bg_BG-dimitar-medium</option>
              </select>
            </label>
            <button onClick={onCall} className="rounded-xl bg-onyx-accent px-3 py-2 text-onyx-950">
              Обади се с LiveKit
            </button>
          </section>
        ) : null}

        {section === "teachings" ? (
          <ul className="mt-4 space-y-2 text-sm">
            {teachings.length === 0 ? <li className="text-slate-400">Няма записани уроци за този агент.</li> : null}
            {teachings.map((item) => (
              <li key={String(item.id)} className="rounded-xl bg-onyx-800 px-3 py-2">
                <strong>{String(item.title)}</strong> · v{String(item.version)}
                <p className="text-slate-400">{String(item.content)}</p>
              </li>
            ))}
          </ul>
        ) : null}

        {section === "memory" ? (
          <section className="mt-4 space-y-3">
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={notificationsEnabled}
                onChange={(event) => {
                  setNotificationsEnabled(event.target.checked);
                  api(`/api/agents/${agent.id}/settings`, {
                    method: "PUT",
                    body: JSON.stringify({ notifications_enabled: event.target.checked }),
                  }).catch((err: Error) => setError(err.message));
                }}
              />
              Известията са включени
            </label>
            <div className="flex gap-2">
              <input
                value={memoryQuery}
                onChange={(event) => setMemoryQuery(event.target.value)}
                className="flex-1 rounded-xl bg-onyx-800 px-3 py-2"
                placeholder="Търсене в паметта"
              />
              <button onClick={() => searchMemory().catch((err: Error) => setError(err.message))} className="rounded-xl bg-onyx-700 px-3 py-2">
                Търси
              </button>
            </div>
            <ul className="space-y-2 text-sm">
              {memories.map((item, index) => (
                <li key={String(item.id || index)} className="rounded-xl bg-onyx-800 px-3 py-2">
                  {String(item.content || "")}
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>
    </div>
  );
}
