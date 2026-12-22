import { api, errorText, forAgent, send } from "./api";
import { createStore, useStore } from "./store";

export type Project = {
  id: string;
  name: string;
  status: string;
  status_label: string;
  summary?: string | null;
  next_steps?: string | null;
  instructions?: string | null;
  updated_at?: string;
  files?: number;
  sessions?: number;
};

export type ProjectFile = { id: string; title: string; path: string; state: "reading" | "ready" | "failed"; note?: string | null; added_at?: string };
export type Decision = { id: string; topic: string; decision: string; rationale?: string | null; created_at?: string };
export type ProjectDetails = {
  project: Project;
  files: ProjectFile[];
  decisions: Decision[];
  sessions: Array<{ id: string; title?: string | null; updated_at?: string }>;
};
export type ProjectDraft = Pick<Project, "name" | "status"> & { summary: string; next_steps: string; instructions: string };

export const STATUSES = [
  { id: "active", label: "в работа" },
  { id: "paused", label: "на пауза" },
  { id: "done", label: "завършен" },
];
/** The kinds of files that can be read for a project. */
export const READABLE = ".pdf,.docx,.xlsx,.csv,.txt,.md,.jpg,.jpeg,.png,.webp";

type Entry = { items: Project[] | null; error: string };
const NONE: Entry = { items: null, error: "" };
const store = createStore<Record<string, Entry>>({});

export function useProjects(agentId: string): Entry {
  return useStore(store, (state) => state[agentId] || NONE);
}

export async function loadProjects(agentId: string): Promise<void> {
  try {
    const data = await api<{ projects?: Project[] }>(forAgent("/api/projects", agentId));
    store.set((state) => ({ ...state, [agentId]: { items: data.projects || [], error: "" } }));
  } catch (err) {
    store.set((state) => ({ ...state, [agentId]: { items: state[agentId]?.items ?? null, error: errorText(err) } }));
    throw err;
  }
}

export function readProject(agentId: string, id: string): Promise<ProjectDetails> {
  return api<ProjectDetails>(forAgent(`/api/projects/${id}`, agentId));
}

export async function saveProject(agentId: string, id: string, draft: ProjectDraft): Promise<Project> {
  const body = { ...draft, agent_id: agentId };
  const data = await send<{ project: Project }>(id ? `/api/projects/${id}` : "/api/projects", id ? "PATCH" : "POST", body);
  await loadProjects(agentId).catch(() => undefined);
  return data.project;
}

export async function deleteProject(agentId: string, id: string) {
  await api(forAgent(`/api/projects/${id}`, agentId), { method: "DELETE" });
  await loadProjects(agentId).catch(() => undefined);
}

export const addProjectFile = (agentId: string, id: string, path: string) =>
  send(`/api/projects/${id}/files`, "POST", { path, agent_id: agentId });

export const removeProjectFile = (agentId: string, id: string, fileId: string) =>
  api(forAgent(`/api/projects/${id}/files/${fileId}`, agentId), { method: "DELETE" });

export async function loadDecisions(agentId: string): Promise<Decision[]> {
  const data = await api<{ decisions?: Decision[] }>(forAgent("/api/decisions", agentId));
  return data.decisions || [];
}

export const addDecision = (agentId: string, projectId: string | null, topic: string, decision: string) =>
  send("/api/decisions", "POST", { topic, decision, project_id: projectId, agent_id: agentId });

export const removeDecision = (agentId: string, id: string) => api(forAgent(`/api/decisions/${id}`, agentId), { method: "DELETE" });
