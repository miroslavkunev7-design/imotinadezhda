import { api, errorText, forAgent } from "./api";
import { createStore, useStore } from "./store";

export type Approval = {
  id: string;
  tool_name: string;
  reason?: string | null;
  arguments?: Record<string, unknown> | null;
  /** For what goes outside or to a plugin the server says it in words: the action and its content. */
  title?: string;
  details?: Array<{ label: string; text: string }>;
  status: string;
  created_at?: string;
};

type Entry = { items: Approval[]; error: string };
const NONE: Entry = { items: [], error: "" };
const store = createStore<Record<string, Entry>>({});

export function useApprovals(agentId: string): Entry {
  return useStore(store, (state) => state[agentId] || NONE);
}

export async function loadApprovals(agentId: string) {
  try {
    const data = await api<{ approvals?: Approval[] }>(forAgent("/api/approvals", agentId));
    store.set((state) => ({ ...state, [agentId]: { items: data.approvals || [], error: "" } }));
  } catch (err) {
    store.set((state) => ({ ...state, [agentId]: { items: state[agentId]?.items || [], error: errorText(err) } }));
  }
}
