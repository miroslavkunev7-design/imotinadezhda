import { useState } from "react";
import { api, bulgarian, forAgent, send } from "./api";
import { loadApprovals } from "./approvals";

export type Changed = { code?: string; path: string };
export type TestRow = { name: string; passed: boolean; summary?: string; errors?: string[] };
export type Tests = { passed: boolean; summary?: string; results?: TestRow[] } | null;
export type Status = {
  empty?: boolean;
  repo?: string | null;
  branch?: string | null;
  branches?: string[];
  repos?: string[];
  clean?: boolean;
  changed_files?: Changed[];
  diff?: string;
  log?: Array<{ commit: string; date: string; message: string }>;
  tests?: Tests;
  model?: { fallback?: boolean; reason?: string };
};
export type Entry = { path: string; kind: "file" | "dir"; bytes: number };
export type Match = { path: string; line: number; text: string };

type Reply = { queued?: boolean; approval_id?: string | null } & Record<string, unknown>;
export type Waiting = { id: string; label: string; done: (result: Record<string, unknown>) => unknown };

/**
 * Everything that changes a project goes through here. When the rules of the agent ask for the person's consent, the
 * action waits on this screen with its two buttons; nothing has happened until they press one.
 */
export function useProjectActions(agentId: string) {
  const [waiting, setWaiting] = useState<Waiting | null>(null);

  async function act(path: string, body: Record<string, unknown>, label: string, done: Waiting["done"]) {
    setWaiting(null);
    const reply = await send<Reply>(forAgent(`/api/codex/${path}`, agentId), "POST", { ...body, agent_id: agentId });
    if (!reply.queued) return void (await done(reply));
    void loadApprovals(agentId);
    setWaiting({ id: String(reply.approval_id || ""), label, done });
  }

  async function decide(decision: "approve" | "deny") {
    if (!waiting) return;
    const data = await send<{ result?: { ok?: boolean; error?: string; result?: Record<string, unknown> } }>(
      forAgent(`/api/approvals/${waiting.id}/${decision}`, agentId),
      "POST",
    );
    setWaiting(null);
    void loadApprovals(agentId);
    if (decision === "deny") return;
    if (data.result?.ok === false) throw new Error(bulgarian(data.result.error, "Действието не успя."));
    await waiting.done(data.result?.result || {});
  }

  return { act, waiting, decide };
}

/** The lines come numbered for the model; here the numbers are cut off again. */
export async function readFile(agentId: string, repo: string, path: string): Promise<string> {
  const query = `repo=${encodeURIComponent(repo)}&path=${encodeURIComponent(path)}`;
  const data = await api<{ content: string }>(forAgent(`/api/codex/file?${query}`, agentId));
  return data.content.replace(/^ *\d+\|/gm, "");
}
