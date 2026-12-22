import type { Agent } from "./api";
import { createStore, useStore } from "./store";

export type LevelId = "basic" | "pro" | "ultra" | "ultracode";
export type Level = { id: LevelId; title: string; hint: string; ready?: boolean; note?: string };
export type LevelsInfo = { name: string; levels: Level[]; default: LevelId; minimum: LevelId | "" };

/** Shown at once. Which of them are ready on the server comes with /api/effort when the menu is opened. */
export const LEVELS: Level[] = [
  { id: "basic", title: "Basic", hint: "Най-бързо. За кратки въпроси, преводи и ежедневни задачи." },
  { id: "pro", title: "Pro", hint: "По-силно и с повече памет за разговора. За повечето задачи." },
  { id: "ultra", title: "Ultra", hint: "Най-силно. Планира, проверява фактите и преглежда отговора си. По-бавно." },
  { id: "ultracode", title: "UltraCode", hint: "Ultra за програмиране. Проверява кода и го поправя, преди да ти го покаже." },
];

const KEY = "onyx-effort:";
const FROM_DEPTH: Record<string, LevelId> = { fast: "basic", deep: "ultra" };
const rank = (id: string) => LEVELS.findIndex((level) => level.id === id);
const known = (id: string | null | undefined): LevelId | "" => LEVELS.find((level) => level.id === id)?.id || "";

/** What was picked for each agent. It is a habit of the person on this device, so it stays after signing out. */
const store = createStore<Record<string, LevelId>>({}, true);

function remembered(agentId: string): LevelId | "" {
  try {
    return known(localStorage.getItem(KEY + agentId));
  } catch {
    return "";
  }
}

export const isBelow = (level: LevelId, minimum?: string | null) => rank(level) < rank(known(minimum));

/** The level an agent starts with, by the same rule as on the server. */
export function startLevel(agent: Agent): LevelId {
  const level = known(agent.default_effort) || FROM_DEPTH[agent.default_depth] || "pro";
  return isBelow(level, agent.min_effort) ? known(agent.min_effort) || level : level;
}

function chosen(agent: Agent, picked: Record<string, LevelId>): LevelId {
  const level = picked[agent.id] || remembered(agent.id);
  return level && !isBelow(level, agent.min_effort) ? level : startLevel(agent);
}

export const levelOf = (agent: Agent): LevelId => chosen(agent, store.get());
export const useLevel = (agent: Agent): LevelId => useStore(store, (picked) => chosen(agent, picked));
export const levelTitle = (id: LevelId) => LEVELS[rank(id)].title;

export function pickLevel(agentId: string, level: LevelId) {
  store.set((picked) => ({ ...picked, [agentId]: level }));
  try {
    localStorage.setItem(KEY + agentId, level);
  } catch {
    // Private browsing: the choice simply lasts until the page closes.
  }
}
