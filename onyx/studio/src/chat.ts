import { Agent, errorText, send, streamChat, StreamEvent } from "./api";
import { loadApprovals } from "./approvals";
import { converse, playWav, speak } from "./audio";
import { loadLearned, loadTeachings, Source } from "./learning";
import { createStore, useStore } from "./store";
import type { VisualCardRecord } from "./VisualCard";

export type SkillProposal = {
  id: string;
  kind: "skill" | "tool";
  title: string;
  description: string;
  skill_markdown?: string | null;
  tool_name?: string | null;
};

export type LearnedNote = { id?: string; topic: string; action?: "new" | "updated" | "confirmed" };

export type ChatLine = {
  id: string;
  role: "user" | "assistant";
  text: string;
  pending?: boolean;
  status?: string;
  error?: string;
  stopped?: boolean;
  /** The message that led to this answer, so a failed one can be sent again. */
  question?: string;
  reasoning?: Record<string, unknown>;
  tools?: string[];
  sources?: Source[];
  learned?: LearnedNote[];
  pdfPath?: string;
  pdfVersion?: number;
  letterhead?: boolean;
  proposal?: SkillProposal;
  proposalState?: "pending" | "declined" | "installed";
  card?: VisualCardRecord;
  taught?: boolean;
};

export type Conversation = {
  lines: ChatLine[];
  sessionId: string | null;
  busy: boolean;
  draft: string;
  attachment: string;
  /** Empty means "as set in the agent's profile". */
  mode: string;
  depth: string;
};

const BLANK: Conversation = {
  lines: [],
  sessionId: null,
  busy: false,
  draft: "",
  attachment: "",
  mode: "",
  depth: "",
};

const store = createStore<Record<string, Conversation>>({});
/** The server finishes an answer even when the connection drops, so stopping needs its session id too. */
type Running = { controller: AbortController; sessionId: string | null; stopAsked: boolean };

const running = new Map<string, Running>();
let counter = 0;

const nextId = () => `line-${++counter}`;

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

export function newConversation(agentId: string) {
  cutLoose(agentId);
  const { mode, depth } = store.get()[agentId] || BLANK;
  store.set((state) => ({ ...state, [agentId]: { ...BLANK, mode, depth } }));
}

export function forgetConversation(agentId: string) {
  cutLoose(agentId);
  store.set(({ [agentId]: _gone, ...rest }) => rest);
}

function stopOnServer(sessionId: string) {
  return send("/api/chat/stop", "POST", { session_id: sessionId }).catch(() => undefined);
}

export function stopAnswer(agentId: string) {
  const current = running.get(agentId);
  if (!current || current.stopAsked) return;
  current.stopAsked = true;
  // In a brand new conversation the id is still on its way; the stream stops as soon as it arrives.
  if (!current.sessionId) return;
  void stopOnServer(current.sessionId);
  current.controller.abort();
}

/** After signing out nothing may write into the emptied stores. The answers stay saved on the server. */
export function disconnectChats() {
  running.forEach((item) => item.controller.abort());
  running.clear();
}

/** Late events of the old answer must not reach the new conversation. */
function cutLoose(agentId: string) {
  stopAnswer(agentId);
  running.delete(agentId);
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function toolNames(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const names = value.map((item) => (typeof item === "string" ? item : String(asRecord(item)?.tool || asRecord(item)?.name || "")));
  return [...new Set(names.filter(Boolean))];
}

function pdfFrom(...lists: unknown[]): Pick<ChatLine, "pdfPath" | "letterhead"> | undefined {
  for (const list of lists) {
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      const row = asRecord(item);
      const result = asRecord(row?.result) || row;
      const path = result?.pdf_path;
      if (typeof path === "string" && path.toLowerCase().endsWith(".pdf")) {
        return { pdfPath: path, letterhead: Boolean(result?.with_letterhead) };
      }
    }
  }
  return undefined;
}

function sourcesFrom(value: unknown): Source[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.map(asRecord).flatMap((row) => (row?.url ? [{ url: String(row.url), title: String(row.title || "") }] : []));
}

function learnedFrom(value: unknown): LearnedNote[] | undefined {
  if (!Array.isArray(value) || !value.length) return undefined;
  return value.map(asRecord).flatMap((row) =>
    row?.topic || row?.summary
      ? [{ id: String(row.id || ""), topic: String(row.topic || row.summary), action: row.action as LearnedNote["action"] }]
      : [],
  );
}

function applyEvent(line: ChatLine, event: StreamEvent): Partial<ChatLine> {
  const change: Partial<ChatLine> = {};
  if (typeof event.status === "string") change.status = event.status;
  if (typeof event.reply === "string") change.text = event.reply;
  if (typeof event.replace === "string") change.text = event.replace;
  if (typeof event.token === "string") change.text = (change.text ?? line.text) + event.token;
  const reasoning = asRecord(event.reasoning);
  if (reasoning) change.reasoning = reasoning;
  const tools = toolNames(event.tools_used);
  if (tools) change.tools = tools;
  // tools_used may carry only names; the full results are then in reasoning.tools.
  Object.assign(change, pdfFrom(event.tools_used, reasoning?.tools));
  const sources = sourcesFrom(event.sources);
  if (sources) change.sources = sources;
  const learned = learnedFrom(event.learned);
  if (learned) change.learned = learned;
  const proposal = asRecord(event.skill_proposal);
  if (proposal?.id) {
    change.proposal = proposal as unknown as SkillProposal;
    change.proposalState = "pending";
  }
  const card = asRecord(event.visual_card);
  if (card?.id) change.card = card as unknown as VisualCardRecord;
  if (event.badge || event.teaching) change.taught = true;
  if (event.stopped) change.stopped = true;
  if (typeof event.error === "string" && event.error) change.error = event.error;
  return change;
}

export function fileName(path: string): string {
  return path.split("/").pop() || path;
}

export type SendOptions = { agent: Agent; text: string; onAnswer?: (text: string, lineId: string) => void };

export async function sendMessage({ agent, text, onAnswer }: SendOptions) {
  const agentId = agent.id;
  const before = store.get()[agentId] || BLANK;
  const message = text.trim();
  if (!message || before.busy) return;
  const answerId = nextId();
  const controller = new AbortController();
  const mine: Running = { controller, sessionId: before.sessionId, stopAsked: false };
  running.set(agentId, mine);
  patchConversation(agentId, {
    busy: true,
    lines: [
      ...before.lines,
      { id: nextId(), role: "user", text: message },
      { id: answerId, role: "assistant", text: "", pending: true, question: message },
    ],
  });

  let settled = false;
  const isMine = () => running.get(agentId) === mine;
  const lineNow = () => store.get()[agentId]?.lines.find((line) => line.id === answerId);
  const settle = () => {
    if (settled) return;
    settled = true;
    const line = lineNow();
    // "Готово" without a single word is still a failed answer; never leave an empty bubble.
    const empty = line && !line.text.trim() && !line.error && !line.stopped && !line.card && !line.proposal;
    patchLine(agentId, answerId, () => ({
      pending: false,
      status: undefined,
      ...(empty ? { error: "Не дойде отговор. Опитай пак." } : {}),
    }));
    if (isMine()) patchConversation(agentId, { busy: false });
    if (line?.text && !line.error) onAnswer?.(line.text, answerId);
  };

  try {
    await streamChat(
      {
        message,
        session_id: before.sessionId,
        agent_id: agentId,
        mode: before.mode || agent.default_mode || "ops",
        depth: before.depth || agent.default_depth || "auto",
        include_reasoning: true,
      },
      (event) => {
        if (typeof event.session_id === "string") {
          mine.sessionId = event.session_id;
          if (isMine()) patchConversation(agentId, { sessionId: event.session_id });
          if (mine.stopAsked && !controller.signal.aborted) {
            void stopOnServer(event.session_id);
            controller.abort();
          }
        }
        patchLine(agentId, answerId, (line) => applyEvent(line, event));
        if (event.answer_done || event.done || event.error || event.stopped) settle();
        if (Array.isArray(event.learned) && event.learned.length) void loadLearned(agentId);
        if (event.teaching || event.badge) void loadTeachings(agentId);
      },
      controller.signal,
    );
    if (!settled) {
      if (lineNow()?.text) patchLine(agentId, answerId, () => ({ error: "Връзката прекъсна и отговорът може да не е пълен." }));
      settle();
    }
  } catch (err) {
    // After answer_done the text is complete; losing the connection then costs the user nothing.
    if (!settled) {
      const stopped = controller.signal.aborted;
      patchLine(agentId, answerId, () => (stopped ? { stopped: true, error: "" } : { error: errorText(err, "Чатът прекъсна.") }));
      settled = true;
      patchLine(agentId, answerId, () => ({ pending: false, status: undefined }));
      if (isMine()) patchConversation(agentId, { busy: false });
    }
  } finally {
    // After the answer the line may still show that the new facts are being saved.
    patchLine(agentId, answerId, () => ({ status: undefined }));
    if (isMine()) {
      running.delete(agentId);
      void loadApprovals(agentId);
    }
  }
}

/** Removes the failed pair and sends the same words again. */
export async function retryLine(options: Omit<SendOptions, "text">, line: ChatLine) {
  const sessionId = store.get()[options.agent.id]?.sessionId;
  // A lost connection does not stop the server; two answers to one question would slow each other down.
  if (sessionId) await stopOnServer(sessionId);
  const current = store.get()[options.agent.id];
  if (!current || current.busy || !line.question) return;
  const index = current.lines.findIndex((item) => item.id === line.id);
  patchConversation(options.agent.id, { lines: current.lines.filter((_, at) => at !== index && at !== index - 1) });
  void sendMessage({ ...options, text: line.question });
}

export async function sendVoice(agent: Agent, recording: Blob) {
  const agentId = agent.id;
  const current = store.get()[agentId] || BLANK;
  const spokenId = nextId();
  const answerId = nextId();
  const controller = new AbortController();
  const mine: Running = { controller, sessionId: current.sessionId, stopAsked: false };
  running.set(agentId, mine);
  patchConversation(agentId, {
    busy: true,
    lines: [
      ...current.lines,
      { id: spokenId, role: "user", text: "Гласово съобщение" },
      { id: answerId, role: "assistant", text: "", pending: true, status: "Слушам записа…" },
    ],
  });
  try {
    const data = await converse(
      recording,
      {
        agentId,
        sessionId: current.sessionId,
        mode: current.mode || agent.default_mode || "ops",
        depth: current.depth || agent.default_depth || "auto",
      },
      controller.signal,
    );
    patchLine(agentId, spokenId, () => ({ text: data.transcript }));
    patchLine(agentId, answerId, () => ({ text: data.reply, sources: sourcesFrom(data.sources), pending: false, status: undefined }));
    if (running.get(agentId) === mine) patchConversation(agentId, { sessionId: data.session_id });
    if (data.audio_base64) await playWav(data.audio_base64, answerId);
  } catch (err) {
    const change = controller.signal.aborted ? { stopped: true } : { error: errorText(err) };
    patchLine(agentId, answerId, () => ({ pending: false, status: undefined, ...change }));
  } finally {
    if (running.get(agentId) === mine) {
      running.delete(agentId);
      patchConversation(agentId, { busy: false });
      void loadApprovals(agentId);
    }
  }
}

export function speakLine(line: ChatLine, agentId: string) {
  return speak(line.text, agentId, line.id);
}

export async function toggleLetterhead(agentId: string, line: ChatLine, enabled: boolean) {
  const data = await send<{ ok?: boolean; error?: string; result?: { pdf_path?: string } }>("/api/tools/run", "POST", {
    name: "apply_letterhead_pdf",
    // Without the name the server changes the most recent translation, not the one on this card.
    arguments: { with_letterhead: enabled, artifact_stem: fileName(line.pdfPath || "").replace(/\.pdf$/i, "") },
    agent_id: agentId,
  });
  if (data.ok === false) throw new Error(data.error || "Шапката не се промени.");
  patchLine(agentId, line.id, (current) => ({
    pdfPath: data.result?.pdf_path || current.pdfPath,
    pdfVersion: (current.pdfVersion || 0) + 1,
    letterhead: enabled,
  }));
}

export async function decideProposal(agentId: string, line: ChatLine, decision: "install" | "decline") {
  if (!line.proposal) return;
  await send(`/api/skill-proposals/${line.proposal.id}/${decision}`, "POST");
  patchLine(agentId, line.id, () => ({ proposalState: decision === "install" ? "installed" : "declined" }));
}
