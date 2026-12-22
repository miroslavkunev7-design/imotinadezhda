import { applyEvent } from "./chatEvents";
import { ChatLine } from "./chatState";

export type ServerMessage = {
  id: string;
  role: string;
  content: string;
  created_at?: string;
  /** What the answer has shown: a card, a table, a photo, a file or the sources. */
  payload?: Record<string, unknown> | null;
};

/** A question with everything said after it. */
type ServerTurn = { ids: string[]; question?: ServerMessage; replies: ServerMessage[] };
type LocalTurn = { question?: ChatLine; replies: ChatLine[] };

/** The server marks a text that was cut off, and says why. */
const CUT = /\s*\((спряно|прекъснато)\)\s*$/;

function serverTurns(messages: ServerMessage[]): ServerTurn[] {
  const turns: ServerTurn[] = [];
  for (const message of messages) {
    if (message.role === "user") {
      const before = turns[turns.length - 1];
      // A question sent again after a failure stands twice in the database, but the person asked it once.
      if (before?.question && !before.replies.length && before.question.content.trim() === message.content.trim()) {
        before.ids.push(message.id);
        before.question = message;
      } else turns.push({ ids: [message.id], question: message, replies: [] });
    } else if (message.role === "assistant") {
      if (!turns.length) turns.push({ ids: [], replies: [] });
      turns[turns.length - 1].replies.push(message);
    }
  }
  return turns;
}

function localTurns(lines: ChatLine[]): LocalTurn[] {
  const turns: LocalTurn[] = [];
  for (const line of lines) {
    if (line.role === "user") turns.push({ question: line, replies: [] });
    else {
      if (!turns.length) turns.push({ replies: [] });
      turns[turns.length - 1].replies.push(line);
    }
  }
  return turns;
}

function mergeQuestion(local: ChatLine | undefined, message: ServerMessage): ChatLine {
  if (local && local.messageId === message.id && !local.voice) return local;
  return {
    ...(local || { id: `m-${message.id}`, role: "user" }),
    text: message.content,
    messageId: message.id,
    at: message.created_at,
    voice: false,
  };
}

/** The cards of an old answer, only those that the screen does not have already. */
function shownAgain(local: ChatLine | undefined, message: ServerMessage): Partial<ChatLine> {
  if (!message.payload) return {};
  const blank: ChatLine = { id: "", role: "assistant", text: "" };
  const { card, surface, canvas, vision, files, sources, taught } = applyEvent(blank, message.payload);
  const found = { card, surface, canvas, vision, files, sources, taught };
  const missing = Object.entries(found).filter(([key, value]) => value !== undefined && local?.[key as keyof ChatLine] === undefined);
  return Object.fromEntries(missing);
}

/** The words come from the server; the cards too, unless this screen saw them arrive. */
function mergeReply(local: ChatLine | undefined, message: ServerMessage, question?: string): ChatLine {
  const cut = message.content.match(CUT)?.[1];
  const text = cut ? message.content.replace(CUT, "") : message.content;
  const interrupted = cut === "прекъснато";
  const again = shownAgain(local, message);
  const settled = local && !Object.keys(again).length && !local.pending && !local.unanswered && (interrupted ? local.interrupted : !local.error);
  if (settled && local.messageId === message.id && local.text === text) return local;
  return {
    ...(local || { id: `m-${message.id}`, role: "assistant", question }),
    ...again,
    text,
    messageId: message.id,
    at: message.created_at,
    pending: false,
    // The answer may have been taken over while new facts are still being saved.
    status: local?.pending ? undefined : local?.status,
    // Why it was cut off is known only to the screen that saw it happen.
    error: interrupted ? local?.error : undefined,
    unanswered: undefined,
    stopped: cut === "спряно",
    interrupted,
  };
}

function mergeTurn(local: LocalTurn | undefined, server: ServerTurn): ChatLine[] {
  const lines = server.question ? [mergeQuestion(local?.question, server.question)] : [];
  lines.push(...server.replies.map((reply, index) => mergeReply(local?.replies[index], reply, server.question?.content)));
  // A failed or a still pending answer exists only here.
  return [...lines, ...(local?.replies.slice(server.replies.length) || [])];
}

/** Which question on the screen is which one in the database. */
function pairUp(local: LocalTurn[], server: ServerTurn[]): number[] {
  const claimed = new Set(local.flatMap((turn) => turn.question?.messageId || []));
  const pairs = local.map(() => -1);
  const spoken = (turn: LocalTurn, words: string) =>
    turn.question?.voice && !local.some((other) => !other.question?.messageId && other.question?.text.trim() === words);
  let upper = server.length;
  for (let index = local.length - 1; index >= 0; index -= 1) {
    const question = local[index].question;
    let at = -1;
    if (question?.messageId) at = server.findIndex((turn) => turn.ids.includes(question.messageId!));
    else if (question) {
      for (let candidate = upper - 1; candidate >= 0 && at < 0; candidate -= 1) {
        const turn = server[candidate];
        if (!turn.question || turn.ids.every((id) => claimed.has(id))) continue;
        const words = turn.question.content.trim();
        if (words === question.text.trim() || spoken(local[index], words)) at = candidate;
      }
    } else if (server.length && !server[0].question) at = 0;
    if (at < 0 || at >= upper) continue;
    pairs[index] = at;
    upper = at;
  }
  return pairs;
}

/** Nothing on the screen is lost and nothing stands twice: the server decides what was said and in what order. */
export function mergeHistory(lines: ChatLine[], messages: ServerMessage[]): ChatLine[] {
  const server = serverTurns(messages);
  const local = localTurns(lines);
  const pairs = pairUp(local, server);
  const merged: ChatLine[] = [];
  let waiting: ChatLine[] = [];
  let next = 0;
  local.forEach((turn, index) => {
    const at = pairs[index];
    if (at < 0) {
      if (turn.question) waiting.push(turn.question);
      waiting.push(...turn.replies);
      return;
    }
    while (next < at) merged.push(...mergeTurn(undefined, server[next++]));
    merged.push(...waiting, ...mergeTurn(turn, server[at]));
    waiting = [];
    next = at + 1;
  });
  while (next < server.length) merged.push(...mergeTurn(undefined, server[next++]));
  merged.push(...waiting);
  const same = merged.length === lines.length && merged.every((line, index) => line === lines[index]);
  return same ? lines : merged;
}
