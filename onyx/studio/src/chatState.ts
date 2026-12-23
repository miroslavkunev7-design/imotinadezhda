import type { Source } from "./learning";
import type { Look } from "./media";
import { createStore, useStore } from "./store";
import type { VisualCardRecord } from "./VisualCard";
import type { SurfaceRecord } from "./DynamicUIRenderer";

export type SkillProposal = {
  id: string;
  kind: "skill" | "tool";
  title: string;
  description: string;
  skill_markdown?: string | null;
  tool_name?: string | null;
};

export type LearnedNote = { id?: string; topic: string; action?: "new" | "updated" | "confirmed" };

export type ChatFile = {
  name: string;
  path: string;
  kind: string;
  letterhead?: boolean;
  summary?: string;
  slide_count?: number;
  preview?: Record<string, unknown>;
  /** The file is still being made at the server; the card shows how far it has come. */
  job_id?: string;
  /** Grows when the same file is written anew, so the preview is loaded again. */
  version: number;
};

export type ChatLine = {
  id: string;
  role: "user" | "assistant";
  text: string;
  /** The id in the database. Without it the server has not confirmed the message yet. */
  messageId?: string;
  at?: string;
  pending?: boolean;
  status?: string;
  /** Said when the answer came from another level than the one that was picked. */
  levelNote?: string;
  error?: string;
  stopped?: boolean;
  /** Something on the server cut the answer off; the words up to there are kept. */
  interrupted?: boolean;
  /** An old question that was left without an answer. */
  unanswered?: boolean;
  /** Spoken on the phone; the words come from the server. */
  voice?: boolean;
  /** The message that led to this answer, so a failed one can be sent again. */
  question?: string;
  reasoning?: Record<string, unknown>;
  tools?: string[];
  sources?: Source[];
  learned?: LearnedNote[];
  files?: ChatFile[];
  proposal?: SkillProposal;
  proposalState?: "pending" | "declined" | "installed";
  card?: VisualCardRecord;
  surface?: SurfaceRecord;
  canvas?: SurfaceRecord;
  vision?: VisionRecord;
  taught?: boolean;
};

export type VisionRecord = {
  capability?: number;
  summary?: string;
  question?: string;
  answer?: string;
  thumbnail?: string;
  path?: string;
  duration?: number;
  /** How the text was read. */
  why?: string;
  note?: string;
  notes?: string[];
  mode?: string;
  frames?: Array<{ path?: string; t?: number; summary?: string }>;
  findings?: Record<string, unknown>;
  buttons?: string[];
  forms?: string[];
  errors?: string[];
  prices?: string[];
  next_steps?: string[];
  text?: string;
  timeline?: string;
  transcript?: string;
};

export type Conversation = {
  lines: ChatLine[];
  sessionId: string | null;
  busy: boolean;
  /** An older conversation is being read from the server. */
  loading: boolean;
  loadError: string;
  draft: string;
  attachment: string;
  /** A photo, a clip or a screen that waits for the question about it. */
  look: Look | null;
  /** Empty means "as set in the agent's profile". */
  mode: string;
  /** The project the person chose here; empty means none. Without a choice it stays as saved with the conversation. */
  project?: string;
  /** The draft open next to the chat, so „скъси го“ is about it. */
  openDraft: string;
};

const BLANK: Conversation = {
  lines: [],
  sessionId: null,
  busy: false,
  loading: false,
  loadError: "",
  draft: "",
  attachment: "",
  look: null,
  mode: "",
  openDraft: "",
};

const store = createStore<Record<string, Conversation>>({});
let counter = 0;

export const nextId = () => `line-${++counter}`;

export function fileName(path: string): string {
  return path.split("/").pop() || path;
}

export function useConversation(agentId: string): Conversation {
  return useStore(store, (state) => state[agentId] || BLANK);
}

/** One string, so the list only changes when some agent starts or finishes, not on every word. */
export function useBusyAgents(): string[] {
  const ids = useStore(store, (state) =>
    Object.keys(state)
      .filter((id) => state[id].busy)
      .join(","),
  );
  return ids ? ids.split(",") : [];
}

export function conversationOf(agentId: string): Conversation {
  return store.get()[agentId] || BLANK;
}

export function isOpened(agentId: string): boolean {
  return agentId in store.get();
}

export function lineOf(agentId: string, lineId: string): ChatLine | undefined {
  return conversationOf(agentId).lines.find((line) => line.id === lineId);
}

export function patchConversation(agentId: string, change: Partial<Conversation>) {
  store.set((state) => ({ ...state, [agentId]: { ...(state[agentId] || BLANK), ...change } }));
}

export function patchLine(agentId: string, lineId: string, change: (line: ChatLine) => Partial<ChatLine>) {
  store.set((state) => {
    const current = state[agentId];
    if (!current?.lines.some((line) => line.id === lineId)) return state;
    const lines = current.lines.map((line) => (line.id === lineId ? { ...line, ...change(line) } : line));
    return { ...state, [agentId]: { ...current, lines } };
  });
}

export function replaceCard(agentId: string, card: VisualCardRecord) {
  store.set((state) => {
    const current = state[agentId];
    if (!current?.lines.some((line) => line.card?.id === card.id)) return state;
    const lines = current.lines.map((line) => (line.card?.id === card.id ? { ...line, card } : line));
    return { ...state, [agentId]: { ...current, lines } };
  });
}

export function dropConversation(agentId: string) {
  store.set(({ [agentId]: _gone, ...rest }) => rest);
}
