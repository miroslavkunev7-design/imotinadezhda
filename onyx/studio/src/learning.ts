import { api, ApiError, errorText, send } from "./api";
import { Tone } from "./format";
import { createStore, useStore } from "./store";

export type Teaching = {
  id: string;
  title: string;
  content: string;
  version: number;
  history?: Array<{ version: number; content: string; archived_at?: string }>;
  created_at?: string;
  updated_at?: string;
  /** False when the lessons are too many and this one is left out of the answers. */
  in_use?: boolean;
  /** Only the beginning of a very long lesson is used. */
  shortened?: boolean;
};

export type Learned = {
  id: string;
  topic: string;
  summary: string;
  facts?: Array<{
    text: string;
    quote?: string | null;
    url?: string;
    /** Date of the page itself, when it gives one. */
    published?: string;
    agrees?: string[];
    conflicts?: Array<{ url: string; value?: string }>;
  }>;
  source_url: string;
  source_title?: string | null;
  confidence: number;
  version: number;
  history?: Array<{
    version: number;
    summary: string;
    source_url?: string;
    learned_at?: string;
    archived_at?: string;
  }>;
  learned_at?: string;
  verified_at?: string;
  updated_at?: string;
  stale?: boolean;
  ttl_days?: number;
  origin?: string;
};

export type Source = { title: string; url: string; published?: string; excerpt?: boolean };
type Note = { text: string; tone: Tone };

export type Learning = {
  teachings: Teaching[] | null;
  teachingsError: string;
  learned: Learned[] | null;
  learnedError: string;
  refreshing: Record<string, boolean>;
  notes: Record<string, Note>;
  research: { running: boolean; query: string; note: Note | null; sources: Source[]; thorough?: boolean };
  /** What was remembered from the page open in the agent's browser. */
  page: { running: boolean; place: string; note: Note | null; found: Learned[] };
};

const BLANK: Learning = {
  teachings: null,
  teachingsError: "",
  learned: null,
  learnedError: "",
  refreshing: {},
  notes: {},
  research: { running: false, query: "", note: null, sources: [] },
  page: { running: false, place: "", note: null, found: [] },
};

const store = createStore<Record<string, Learning>>({});

function patch(agentId: string, change: (current: Learning) => Partial<Learning>) {
  store.set((state) => {
    const current = state[agentId] || BLANK;
    return { ...state, [agentId]: { ...current, ...change(current) } };
  });
}

export function useLearning(agentId: string): Learning {
  return useStore(store, (state) => state[agentId] || BLANK);
}

export function forgetLearning(agentId: string) {
  store.set(({ [agentId]: _gone, ...rest }) => rest);
}

export async function loadTeachings(agentId: string) {
  try {
    const data = await api<{ teachings?: Teaching[] }>(`/api/agents/${agentId}/teachings`);
    patch(agentId, () => ({ teachings: data.teachings || [], teachingsError: "" }));
  } catch (err) {
    patch(agentId, () => ({ teachingsError: errorText(err) }));
  }
}

export async function loadLearned(agentId: string) {
  try {
    const data = await api<{ learned?: Learned[] }>(`/api/agents/${agentId}/learned`);
    patch(agentId, () => ({ learned: data.learned || [], learnedError: "" }));
  } catch (err) {
    patch(agentId, () => ({ learnedError: errorText(err) }));
  }
}

export async function addTeaching(agentId: string, topic: string, content: string) {
  await send(`/api/agents/${agentId}/teachings`, "POST", { topic, content });
  await loadTeachings(agentId);
}

export async function deleteTeaching(agentId: string, id: string) {
  await api(`/api/agents/${agentId}/teachings/${id}`, { method: "DELETE" });
  patch(agentId, (current) => ({ teachings: current.teachings?.filter((item) => item.id !== id) ?? null }));
}

export async function deleteLearned(agentId: string, id: string) {
  await api(`/api/agents/${agentId}/learned/${id}`, { method: "DELETE" });
  patch(agentId, (current) => ({ learned: current.learned?.filter((item) => item.id !== id) ?? null }));
}

const OUTCOME: Record<string, Note> = {
  updated: { text: "Намерих по-ново и го записах.", tone: "good" },
  confirmed: { text: "Проверих източника. Наученото още е вярно.", tone: "good" },
  partly: { text: "Проверих само част от източниците.", tone: "warn" },
  unverified: { text: "Не успях да го потвърдя. Старият запис остава.", tone: "warn" },
};

export async function refreshLearned(agentId: string, id: string) {
  if (store.get()[agentId]?.refreshing[id]) return;
  patch(agentId, (current) => {
    const { [id]: _old, ...notes } = current.notes;
    return { refreshing: { ...current.refreshing, [id]: true }, notes };
  });
  let note: Note;
  try {
    const data = await send<{ action: string; learned?: Learned; message?: string }>(
      `/api/agents/${agentId}/learned/${id}/refresh`,
      "POST",
    );
    const outcome = OUTCOME[data.action] || OUTCOME.unverified;
    note = { ...outcome, text: data.message || outcome.text };
    const row = data.learned;
    if (row) {
      patch(agentId, (current) => ({
        learned: current.learned?.map((item) => (item.id === id ? { ...item, ...row } : item)) ?? null,
      }));
    }
  } catch (err) {
    note = { text: errorText(err), tone: "bad" };
  }
  patch(agentId, (current) => {
    const { [id]: _done, ...refreshing } = current.refreshing;
    return { refreshing, notes: { ...current.notes, [id]: note } };
  });
}

/** The server goes on and saves what it finds, also when the phone loses the connection meanwhile. */
const failure = (err: unknown): Note =>
  err instanceof ApiError && err.unreachable
    ? { text: "Връзката прекъсна, но работата продължава на сървъра. Ако има нещо сигурно, ще го видиш в „Научено“.", tone: "calm" }
    : { text: errorText(err), tone: "bad" };

export async function rememberPage(agentId: string, place: string) {
  if (store.get()[agentId]?.page.running) return;
  patch(agentId, () => ({ page: { running: true, place, note: null, found: [] } }));
  let note: Note;
  let found: Learned[] = [];
  try {
    const data = await send<{ learned?: Learned[]; message?: string }>(`/api/agents/${agentId}/learned/page`, "POST");
    found = data.learned || [];
    note = found.length
      ? { text: data.message || "Записано с източник и дата.", tone: "good" }
      : { text: `${data.message || "На страницата няма ясно потвърден факт."} Нищо не е записано.`, tone: "warn" };
  } catch (err) {
    note = failure(err);
  }
  patch(agentId, () => ({ page: { running: false, place, note, found } }));
  await loadLearned(agentId);
}

export function dismissPage(agentId: string) {
  patch(agentId, () => ({ page: BLANK.page }));
}

/** `thorough` splits the question, searches several times and then looks for what is still unanswered. */
export async function research(agentId: string, query: string, thorough = false) {
  if (store.get()[agentId]?.research.running) return;
  patch(agentId, () => ({ research: { running: true, query, note: null, sources: [], thorough } }));
  let note: Note;
  let sources: Source[] = [];
  let left = "";
  try {
    const data = await send<{ learned?: Learned[]; sources?: Source[]; message?: string }>(
      `/api/agents/${agentId}/learned/research`,
      "POST",
      thorough ? { query, depth: "deep" } : { query },
    );
    const found = data.learned?.length || 0;
    sources = data.sources || [];
    note = found
      ? { text: data.message || "Готово. Наученото е добавено в списъка.", tone: "good" }
      : { text: data.message || "Не намерих нещо, което мога да потвърдя. Нищо не е записано.", tone: "warn" };
    if (!found) left = query;
  } catch (err) {
    note = failure(err);
    left = query;
  }
  patch(agentId, () => ({ research: { running: false, query: left, note, sources, thorough } }));
  // Also after an error: when the phone drops the connection, the server still finishes and saves.
  await loadLearned(agentId);
}
