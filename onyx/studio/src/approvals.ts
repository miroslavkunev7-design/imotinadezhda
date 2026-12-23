import { api, bulgarian, errorText, forAgent, send } from "./api";
import { toolLabel, withToolLabels } from "./format";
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
  conversation_id?: string | null;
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

/** What will happen, in the words of the step itself when it has them. */
export function askedFor(item: Approval): string {
  const asked = String(item.arguments?.asked || "").trim();
  return asked ? asked.charAt(0).toUpperCase() + asked.slice(1) : toolLabel(item.tool_name);
}

export type Outcome = {
  good: boolean;
  text: string;
  /** The agent goes on with the conversation by itself. */
  continues: boolean;
};

export async function decideApproval(agentId: string, item: Approval, decision: "approve" | "deny"): Promise<Outcome> {
  const data = await send<{ result?: { ok?: boolean; error?: string; result?: { message?: string } | null }; continues?: boolean; text?: string }>(
    forAgent(`/api/approvals/${item.id}/${decision}`, agentId),
    "POST",
  );
  await loadApprovals(agentId);
  const name = `„${item.title || toolLabel(item.tool_name)}“`;
  const continues = Boolean(data.continues);
  if (decision === "deny") return { good: true, text: data.text || `${name} е отказано.`, continues };
  if (data.result?.ok === false) {
    return { good: false, text: `${name} не успя. ${withToolLabels(bulgarian(data.result.error, "Сървърът не каза защо."))}`, continues };
  }
  const said = item.tool_name === "browser_task" ? bulgarian(data.result?.result?.message, "") : "";
  return { good: true, text: said || data.text || `${name} е изпълнено.`, continues };
}
