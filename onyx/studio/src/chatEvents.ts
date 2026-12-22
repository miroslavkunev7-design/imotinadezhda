import { bulgarian, type StreamEvent } from "./api";
import { ChatFile, ChatLine, fileName, LearnedNote, SkillProposal } from "./chatState";
import type { Source } from "./learning";
import type { VisualCardRecord } from "./VisualCard";

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

const asList = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

function toolNames(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const names = value.map((item) => (typeof item === "string" ? item : String(asRecord(item)?.tool || asRecord(item)?.name || "")));
  return [...new Set(names.filter(Boolean))];
}

type FoundFile = Omit<ChatFile, "version">;

function fileFrom(value: unknown): FoundFile[] {
  const row = asRecord(value);
  const path = String(row?.path || row?.name || "").trim();
  const name = fileName(String(row?.name || path).trim());
  if (!name) return [];
  return [{ name, path: path || name, kind: String(row?.kind || name.split(".").pop() || "").toLowerCase() }];
}

function pdfFromTool(value: unknown): FoundFile[] {
  const row = asRecord(value);
  const result = asRecord(row?.result) || row;
  const path = result?.pdf_path;
  if (typeof path !== "string" || !path.toLowerCase().endsWith(".pdf")) return [];
  const letterhead = typeof result?.with_letterhead === "boolean" ? result.with_letterhead : undefined;
  return [{ name: fileName(path), path, kind: "pdf", letterhead }];
}

/** The same file may come with the result of the tool and as an event of its own. It is one file. */
export function addFiles(current: ChatFile[] | undefined, found: FoundFile[]): ChatFile[] {
  const files = [...(current || [])];
  for (const file of found) {
    const at = files.findIndex((item) => item.name === file.name);
    if (at < 0) files.push({ ...file, version: 0 });
    else files[at] = { ...files[at], path: file.path, letterhead: file.letterhead ?? files[at].letterhead };
  }
  return files;
}

export function sourcesFrom(value: unknown): Source[] | undefined {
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

export function applyEvent(line: ChatLine, event: StreamEvent): Partial<ChatLine> {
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
  const files = [...asList(event.tools_used).flatMap(pdfFromTool), ...asList(reasoning?.tools).flatMap(pdfFromTool), ...fileFrom(event.file)];
  if (files.length) change.files = addFiles(line.files, files);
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
  if (typeof event.error === "string" && event.error) change.error = bulgarian(event.error, "Отговорът прекъсна. Опитай пак.");
  return change;
}
