import { api, ApiError, forAgent } from "./api";

export type PluginTool = {
  name: string;
  label?: string;
  description?: string;
  parameters: Record<string, { type?: string; label?: string; description?: string; format?: string }>;
  required: string[];
  policy: string;
  policy_name: string;
};
export type PluginCard = { id: string; name: string; description: string; network: boolean; address?: string | null; tools: PluginTool[] };
export type Plugin = PluginCard & { enabled: boolean; source: string; warning?: string };
export type UploadReview = PluginCard & { upload_id: string; replaces: boolean; files: Array<{ name: string; size: number }> };

export type Field = { name: string; label: string; hint?: string; secret: boolean; required: boolean };
export type Way = { auth_type: string; label: string; fields: Field[]; steps: string[] };
export type Service = { provider: string; name: string; about: string; actions: string[]; ways: Way[] };
export type Connection = {
  provider: string;
  name: string;
  status: string;
  connected: boolean;
  two_way?: boolean;
  account_label?: string | null;
  last_health?: string | null;
  last_error?: string | null;
};

export type Note = {
  id: string;
  title: string;
  body: string;
  origin: string;
  origin_name: string;
  share_with: string[];
  updated_at?: string;
  start?: string;
  end?: string;
  location?: string;
  url?: string;
  versions: number;
};
export type Side = { title?: string; body?: string; start?: string; end?: string; location?: string; updated_at?: string; deleted?: boolean };
export type Conflict = { id: string; provider: string; name: string; record_id: string; local: Side; remote: Side };
export type SyncState = {
  provider: string;
  name: string;
  policy: string;
  schedule_seconds?: number | null;
  last_sync_at?: string | null;
  two_way: boolean;
};
export type Planned = { op: string; title: string; before?: string; after?: string; reason?: string };
export type SyncResult = { message: string; dry_run: boolean; planned?: Planned[] };
export type SyncRun = { id: string; provider: string; name: string; dry_run: boolean; created_at?: string; summary?: Record<string, number> };
export type SyncStatus = { local: Note[]; states: SyncState[]; history: SyncRun[]; conflicts: Conflict[] };

export const POLICIES = [
  { id: "newest_wins", label: "По-новото остава" },
  { id: "local_wins", label: "Остава моето тук" },
  { id: "remote_wins", label: "Остава отсрещното" },
  { id: "manual_review", label: "Питай ме всеки път" },
];

export const INTERVALS = [
  { seconds: 0, label: "Само когато натисна" },
  { seconds: 900, label: "На 15 минути" },
  { seconds: 3600, label: "На всеки час" },
  { seconds: 21600, label: "На 6 часа" },
  { seconds: 86400, label: "Веднъж на ден" },
];

export const PLANNED: Record<string, string> = {
  pull: "Идва тук",
  push: "Отива там",
  conflict: "Променено и на двете места",
  delete: "Маха се",
  skip: "Не се праща",
  failed: "Не стана",
};

/** The server answers 202 when the action waits for a permission; then the approvals are in „Инструменти и права“. */
export type Waiting = { queued?: boolean; detail?: string };

export function waits(data: unknown): string {
  const row = data as Waiting | null;
  return row?.queued ? `${row.detail || "Действието чака одобрението ти."} Ще го намериш в „Инструменти и права“.` : "";
}

export async function reviewUpload(files: File[], agentId: string): Promise<UploadReview> {
  const body = new FormData();
  body.append("agent_id", agentId);
  for (const file of files) body.append("files", file, file.webkitRelativePath || file.name);
  const data = await api<{ review?: UploadReview }>(forAgent("/api/plugins/upload", agentId), { method: "POST", body });
  if (!data.review) throw new ApiError("Архивът не можа да се прочете.", 400);
  return data.review;
}

/** A result of a plugin as lines a person reads: names with values, without braces. */
export function readable(value: unknown, depth = 0): string {
  if (value === null || value === undefined || value === "") return "няма";
  if (typeof value === "boolean") return value ? "да" : "не";
  if (typeof value === "number") return value.toLocaleString("bg-BG");
  if (typeof value === "string") return value;
  const pad = "  ".repeat(depth);
  if (Array.isArray(value)) return value.length ? value.map((item) => `${pad}• ${readable(item, depth + 1).trim()}`).join("\n") : "няма";
  return Object.entries(value as Record<string, unknown>)
    .map(([name, item]) => {
      const nested = item !== null && typeof item === "object";
      const label = RESULT[name] ?? (/[а-я]/i.test(name) ? name : "");
      const text = readable(item, nested ? depth + 1 : depth);
      return `${pad}${label ? `${label}:${nested ? "\n" : " "}` : ""}${text}`;
    })
    .join("\n");
}

const RESULT: Record<string, string> = {
  valid: "Вярно",
  message: "",
  note: "Бележка",
  text: "",
  iban: "IBAN",
  bank: "Банка",
  kind: "Вид",
  born: "Роден на",
  sex: "Пол",
  costs_eur: "Разходи в евро",
  total_eur: "Общо в евро",
  base_eur: "Смятано върху, в евро",
  found: "Намерени",
  rows: "Редове",
  columns: "Колони",
  lowest: "Най-ниска",
  average: "Средна",
  highest: "Най-висока",
};
