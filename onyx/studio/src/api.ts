export type MemoryScope = "shared" | "isolated";

export type Agent = {
  id: string;
  name: string;
  slug: string;
  icon?: string | null;
  role?: string | null;
  system_prompt: string;
  default_mode: string;
  default_depth: string;
  default_effort?: string;
  /** A strict agent has a floor below which it does not work. */
  min_effort?: string;
  allowed_tools: string[];
  memory_scope: MemoryScope;
  is_default: boolean;
};

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    /** Onyx itself did not answer: no network, or only the proxy in front of it spoke. */
    readonly unreachable = false,
    /** What the server said as data, for example which fields of a form are wrong. */
    readonly detail: unknown = null,
  ) {
    super(message);
  }
}

let onUnauthorized: () => void = () => undefined;

export function setUnauthorizedHandler(handler: () => void) {
  onUnauthorized = handler;
}

export const NO_VOICE = "Гласът не проработи на сървъра. Провери го в „Настройки“, „Глас и разговори“.";

/** Details meant for the log of the server, said the way a person would understand them. */
const PLAIN: Array<[RegExp, string]> = [
  [/\b(bearer|token)\b/i, "Сесията изтече. Влез отново."],
  [/\b(tts|piper|espeak|xtts)/i, NO_VOICE],
  [/\b(ffmpeg|whisper)/i, "Записът не можа да се разчете на сървъра. Напиши го с думи."],
];

/** Text of the browser, of a library or of a proxy is in English; the server and this app speak Bulgarian. */
export function bulgarian(text: string | null | undefined, fallback: string): string {
  return text && /[а-я]/i.test(text) ? text : fallback;
}

const rawDetail = (data: unknown): unknown => (data && typeof data === "object" && "detail" in data ? (data as { detail: unknown }).detail : null);

function detailOf(data: unknown): string {
  const detail = rawDetail(data);
  const said = detail && typeof detail === "object" && "message" in detail ? (detail as { message: unknown }).message : detail;
  const text = bulgarian(typeof said === "string" ? said.trim() : "", "");
  if (text.startsWith("<")) return "";
  // The server writes some of its messages without a capital letter.
  return PLAIN.find(([words]) => words.test(text))?.[1] || text.charAt(0).toUpperCase() + text.slice(1);
}

function describeFailure(status: number, data: unknown): string {
  const detail = detailOf(data);
  if (detail) return detail;
  if (status === 401) return "Сесията изтече. Влез отново.";
  if (status === 404) return "Не е намерено.";
  if (status === 413) return "Файлът е твърде голям.";
  if (status === 422) return "Попълненото не е прието. Провери полетата.";
  if (status >= 500) return `Сървърът не успя да отговори (${status}). Опитай пак след малко.`;
  return `Заявката не мина (${status}).`;
}

async function request(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  if (init.body && !(init.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  let response: Response;
  try {
    // Nothing here may come from the browser's cache: a PDF keeps its address after the letterhead changes.
    response = await fetch(path, { cache: "no-store", ...init, headers, credentials: "include" });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") throw err;
    throw new ApiError("Няма връзка със сървъра. Провери мрежата и опитай пак.", 0, true);
  }
  if (!response.ok) {
    const text = await response.text().catch(() => "");
    let data: unknown = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }
    if (response.status === 401 && !path.startsWith("/api/auth/")) onUnauthorized();
    const unreachable = [502, 503, 504].includes(response.status) && !detailOf(data);
    throw new ApiError(describeFailure(response.status, data), response.status, unreachable, rawDetail(data));
  }
  return response;
}

export async function api<T = unknown>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await request(path, init);
  const text = await response.text();
  try {
    return (text ? JSON.parse(text) : null) as T;
  } catch {
    throw new ApiError("Сървърът върна неразбираем отговор.", response.status);
  }
}

export function send<T = unknown>(path: string, method: "POST" | "PUT" | "PATCH", body?: unknown): Promise<T> {
  return api<T>(path, { method, body: body === undefined ? undefined : JSON.stringify(body) });
}

export async function apiBlob(path: string): Promise<Blob> {
  return (await request(path)).blob();
}

export function forAgent(path: string, agentId: string): string {
  return `${path}${path.includes("?") ? "&" : "?"}agent_id=${encodeURIComponent(agentId)}`;
}

export function errorText(err: unknown, fallback = "Нещо се обърка. Опитай пак."): string {
  return err instanceof Error ? bulgarian(err.message, fallback) : fallback;
}

export function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  // Safari starts the download after click() returns, so an immediate revoke would cancel it.
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export async function downloadFile(path: string, agentId: string) {
  const blob = await apiBlob(forAgent(`/api/files/download?path=${encodeURIComponent(path)}`, agentId));
  saveBlob(blob, path.split("/").pop() || "файл");
}

/** The folder "inbox" starts the automations that wait for a new file. */
export async function uploadFile(file: File, agentId: string, folder: "uploads" | "inbox" = "uploads"): Promise<string> {
  const body = new FormData();
  body.append("file", file);
  body.append("agent_id", agentId);
  const saved = await api<{ path: string }>(forAgent(`/api/files/upload?folder=${folder}`, agentId), { method: "POST", body });
  return saved.path;
}

export async function convertFile(path: string | string[], target: string, agentId: string) {
  return api<{ path: string; name: string; kind: string; summary?: string }>(forAgent("/api/files/convert", agentId), {
    method: "POST",
    body: JSON.stringify({ path, target, agent_id: agentId }),
  });
}

export type StreamEvent = Record<string, unknown>;

/** Sends a chat turn. A plain JSON answer arrives as one event. */
export async function streamChat(
  payload: Record<string, unknown>,
  onEvent: (event: StreamEvent) => void,
  signal?: AbortSignal,
) {
  const response = await request("/api/chat", {
    method: "POST",
    body: JSON.stringify({ ...payload, stream: true }),
    signal,
  });
  if ((response.headers.get("content-type") || "").includes("application/json")) {
    onEvent({ ...((await response.json()) as StreamEvent), done: true });
    return;
  }
  if (!response.body) throw new ApiError("Отговорът дойде празен.", response.status);
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  const flush = (block: string) => {
    const data = block
      .split(/\r?\n/)
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trim())
      .join("\n");
    if (!data) return;
    let event: unknown;
    try {
      event = JSON.parse(data);
    } catch {
      return;
    }
    if (event && typeof event === "object") onEvent(event as StreamEvent);
  };
  while (true) {
    const { value, done } = await reader.read();
    buffer += decoder.decode(value, { stream: !done });
    const blocks = buffer.split(/\r?\n\r?\n/);
    buffer = done ? "" : blocks.pop() || "";
    blocks.forEach(flush);
    if (done) break;
  }
}
