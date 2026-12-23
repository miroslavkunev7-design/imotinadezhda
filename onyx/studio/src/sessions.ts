import { api, ApiError, errorText, forAgent, send } from "./api";
import type { ServerMessage } from "./history";
import { mediaWords } from "./media";
import { createStore, useStore } from "./store";

export type Session = {
  id: string;
  title?: string | null;
  created_at?: string;
  updated_at?: string;
  messages?: number;
  project_id?: string | null;
};

/** A conversation found by its title or by what was said in it. */
export type Found = { session_id: string; title?: string | null; at?: string; snippet: string; role?: string | null };

export const SESSION_LIMIT = 200;
const TITLE_LENGTH = 70;
const OPEN_KEY = "onyx-chat-";

type Entry = { items: Session[] | null; error: string };
const NONE: Entry = { items: null, error: "" };
const store = createStore<Record<string, Entry>>({});

export function useSessions(agentId: string): Entry {
  return useStore(store, (state) => state[agentId] || NONE);
}

export function knownSessions(agentId: string): Set<string> | null {
  const items = store.get()[agentId]?.items;
  return items ? new Set(items.map((item) => item.id)) : null;
}

function patch(agentId: string, change: (entry: Entry) => Partial<Entry>) {
  store.set((state) => {
    const entry = state[agentId] || NONE;
    return { ...state, [agentId]: { ...entry, ...change(entry) } };
  });
}

/** A list that was asked for before the deletion must not bring the conversation back. */
const gone = new Set<string>();

/** The list may be old after an error, so the caller gets the error too. */
export async function loadSessions(agentId: string): Promise<Session[]> {
  try {
    const data = await api<{ sessions?: Session[] }>(forAgent(`/api/sessions?limit=${SESSION_LIMIT}`, agentId));
    const items = (data.sessions || []).filter((item) => !gone.has(item.id));
    patch(agentId, () => ({ items, error: "" }));
    return items;
  } catch (err) {
    patch(agentId, () => ({ error: errorText(err) }));
    throw err;
  }
}

export async function searchSessions(agentId: string, query: string): Promise<Found[]> {
  const data = await api<{ results?: Found[] }>(forAgent(`/api/sessions/search?q=${encodeURIComponent(query)}`, agentId));
  return (data.results || []).filter((item) => !gone.has(item.session_id));
}

export type SessionMessages = {
  busy?: boolean;
  /** After an approval the agent goes on without a new question. */
  continues?: boolean;
  messages?: ServerMessage[];
};

export function readMessages(agentId: string, sessionId: string): Promise<SessionMessages> {
  return api<SessionMessages>(forAgent(`/api/sessions/${sessionId}/messages`, agentId));
}

export async function renameSession(agentId: string, sessionId: string, title: string) {
  await send(forAgent(`/api/sessions/${sessionId}`, agentId), "PATCH", { title });
  patch(agentId, (entry) => ({
    items: entry.items?.map((item) => (item.id === sessionId ? { ...item, title } : item)) ?? null,
  }));
}

export async function deleteSession(agentId: string, sessionId: string) {
  await api(forAgent(`/api/sessions/${sessionId}`, agentId), { method: "DELETE" }).catch((err) => {
    // Already deleted from another device: that is what was asked for.
    if (!(err instanceof ApiError) || err.status !== 404) throw err;
  });
  forgetSession(agentId, sessionId);
}

export function forgetSession(agentId: string, sessionId: string) {
  gone.add(sessionId);
  patch(agentId, (entry) => ({ items: entry.items?.filter((item) => item.id !== sessionId) ?? null }));
}

/** The first words of the conversation are its title, so commands and file names are cleaned for reading. */
export function sessionTitle(title?: string | null): string {
  const media = mediaWords(title || "");
  const text = (media ? [media.label, media.words || media.file].filter(Boolean).join(": ") : title || "")
    .replace(/^\/graphics-card\s*/i, "Карта с план: ")
    .replace(/^\/teach\s*/i, "Урок: ")
    .replace(/\s*Файл: (uploads\/)?/, " · ")
    .replace(/[\s:·]+$/, "")
    .trim();
  // The server cuts a long first message at this length without a sign.
  const cut = [...(title || "")].length >= TITLE_LENGTH && !/[.!?…]$/.test(text);
  return text ? `${text}${cut ? "…" : ""}` : "Разговор без заглавие";
}

/** The title the server gives to a new conversation. */
export function firstTitle(message: string): string {
  return [...message.split(/\s+/).filter(Boolean).join(" ")].slice(0, TITLE_LENGTH).join("");
}

// --- which conversation is open, kept across reloads

export function rememberedSession(agentId: string): string | null {
  try {
    return localStorage.getItem(OPEN_KEY + agentId);
  } catch {
    return null;
  }
}

export function rememberSession(agentId: string, sessionId: string | null) {
  try {
    if (sessionId) localStorage.setItem(OPEN_KEY + agentId, sessionId);
    else localStorage.removeItem(OPEN_KEY + agentId);
  } catch {
    // Private browsing: the choice simply lasts until the page closes.
  }
}

export function forgetRememberedSessions() {
  try {
    Object.keys(localStorage)
      .filter((key) => key.startsWith(OPEN_KEY))
      .forEach((key) => localStorage.removeItem(key));
  } catch {
    // Nothing was stored either.
  }
}
