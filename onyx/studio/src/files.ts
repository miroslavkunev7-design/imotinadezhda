import { api, apiBlob, forAgent, send } from "./api";

/** One file as the library shows it. Search adds a line of the text around the words. */
export type LibraryFile = {
  name: string;
  path: string;
  type?: "dir" | "file";
  kind?: string;
  bytes?: number;
  modified?: string;
  snippet?: string;
  /** Only alike in meaning: none of the words stand in it. */
  near?: boolean;
};

export type Template = { id: string; name: string; title: string; own: boolean; path?: string; letterhead?: boolean; fields: string[]; error?: string };
export type FilledTemplate = { path: string; name: string; missing?: string[]; note?: string; summary?: string };

const WORD = ["pdf", "docx", "txt", "md"];
const PHOTO = ["pdf", "docx", "jpg", "png", "webp"];

const TARGETS: Record<string, string[]> = {
  docx: WORD,
  doc: WORD,
  odt: WORD,
  rtf: WORD,
  pdf: ["docx", "xlsx", "txt", "md", "jpg", "png"],
  xlsx: ["pdf", "csv", "docx"],
  xls: ["xlsx", "pdf", "csv"],
  ods: ["xlsx", "pdf", "csv"],
  csv: ["xlsx", "pdf", "docx"],
  pptx: ["pdf", "jpg", "txt"],
  ppt: ["pdf", "jpg", "txt"],
  odp: ["pdf", "jpg", "txt"],
  md: ["pdf", "docx"],
  txt: ["pdf", "docx"],
  html: ["pdf", "docx"],
  htm: ["pdf", "docx"],
  png: PHOTO,
  jpg: PHOTO,
  jpeg: PHOTO,
  webp: PHOTO,
  heic: PHOTO,
  heif: PHOTO,
};

const NAMES: Record<string, string> = { docx: "Word", xlsx: "Excel", pptx: "PowerPoint", pdf: "PDF", csv: "CSV", txt: "Текст", md: "Markdown" };

export function extOf(name: string): string {
  return name.includes(".") ? name.split(".").pop()!.toLowerCase() : "";
}

export function kindName(ext: string): string {
  return NAMES[ext] || ext.toUpperCase() || "Файл";
}

export function targetsOf(name: string): string[] {
  const ext = extOf(name);
  return (TARGETS[ext] || []).filter((target) => target !== ext && !(target === "jpg" && ext === "jpeg"));
}

export function isPhoto(name: string): boolean {
  return ["png", "jpg", "jpeg", "webp", "heic", "heif"].includes(extOf(name));
}

/** What the server can draw as a picture of its first page. */
export function hasPreview(name: string): boolean {
  return isPhoto(name) || ["pdf", "docx", "doc", "odt", "rtf", "xlsx", "xls", "ods", "pptx", "ppt", "odp"].includes(extOf(name));
}

export async function listFolder(path: string, agentId: string): Promise<LibraryFile[]> {
  const data = await api<{ entries?: LibraryFile[] }>(forAgent(`/api/files/list?path=${encodeURIComponent(path)}`, agentId));
  return (data.entries || []).filter((item) => !item.name.startsWith(".")).map((item) => ({ ...item, path: path ? `${path}/${item.name}` : item.name }));
}

export async function searchFiles(query: string, agentId: string): Promise<LibraryFile[]> {
  return (await api<{ files?: LibraryFile[] }>(forAgent(`/api/files/search?q=${encodeURIComponent(query)}`, agentId))).files || [];
}

export const renameFile = (path: string, name: string, agentId: string) => send("/api/files/rename", "POST", { path, name, agent_id: agentId });
export const deleteFile = (path: string, agentId: string) => send<{ name: string; trash: string }>("/api/files/delete", "POST", { path, agent_id: agentId });
export const restoreFile = (trash: string, agentId: string) => send("/api/files/restore", "POST", { trash, agent_id: agentId });

export function pagePicture(path: string, page: number, agentId: string): Promise<Blob> {
  return apiBlob(forAgent(`/api/files/preview?path=${encodeURIComponent(path)}&page=${page}`, agentId));
}

export async function listTemplates(agentId: string): Promise<Template[]> {
  return (await api<{ templates?: Template[] }>(forAgent("/api/documents/templates", agentId))).templates || [];
}

export function uploadTemplate(file: File, agentId: string) {
  const body = new FormData();
  body.append("file", file);
  body.append("agent_id", agentId);
  return api(forAgent("/api/documents/templates", agentId), { method: "POST", body });
}

export const copyTemplate = (template: string, agentId: string) => send<{ path: string }>("/api/documents/templates/copy", "POST", { template, agent_id: agentId });
export const fillTemplate = (template: string, values: Record<string, unknown>, kind: string, agentId: string) =>
  send<FilledTemplate>("/api/documents/templates/fill", "POST", { template, values, kind, agent_id: agentId });
