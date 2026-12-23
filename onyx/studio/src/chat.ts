import { Agent, api, ApiError, bulgarian, errorText, forAgent, NO_VOICE, send, streamChat } from "./api";
import { loadApprovals } from "./approvals";
import { converse, playWav, speak, stopSpeech } from "./audio";
import { applyEvent, sourcesFrom } from "./chatEvents";
import {
  ChatFile,
  ChatLine,
  conversationOf,
  dropConversation,
  isOpened,
  lineOf,
  nextId,
  patchConversation,
  patchLine,
} from "./chatState";
import { levelOf } from "./effort";
import { withToolLabels } from "./format";
import { mergeHistory } from "./history";
import { loadLearned, loadTeachings } from "./learning";
import {
  deleteSession,
  firstTitle,
  forgetRememberedSessions,
  forgetSession,
  knownSessions,
  loadSessions,
  readMessages,
  rememberedSession,
  rememberSession,
  SessionMessages,
} from "./sessions";
import type { VisualCardRecord } from "./VisualCard";

const POLL_MS = 3_000;
const POLL_MAX_MS = 15_000;
/** The server gives a sign of life every 12 seconds; a longer silence means a dead connection. */
const SILENCE_MS = 45_000;
const SILENCE_AFTER_WAKE_MS = 15_000;
/** A spoken question and the learning after an answer are silent by nature. */
const SILENCE_QUIET_MS = 5 * 60_000;
/** After waking up the words waiting in the network get this long to come through. */
const GRACE_MS = 2_500;
/** A recording is first turned into text, and only then the server creates the message. */
const VOICE_PATIENCE_MS = 90_000;
/** Stopping is quick; when it is not, the words are read back later. */
const STOP_MS = 600;
const STOP_TRIES = 8;
const WARM_EVERY_MS = 10 * 60_000;
const KEEP_CONVERSATIONS = 12;

const WRITING = "Още работя по отговора";
const OFFLINE = "Няма връзка. Ще продължа, щом се върне";

type Running = {
  controller: AbortController;
  sessionId: string | null;
  /** The answer comes at once, without signs of life before it. */
  voice: boolean;
  /** The server has confirmed that the question arrived. */
  reached: boolean;
  lastEvent: number;
  settled: boolean;
  stopAsked: boolean;
  /** The person opened another conversation. The server finishes this one on its own. */
  left: boolean;
  /** The connection fell silent and was given up; the messages are read from the server instead. */
  lost: boolean;
  wake: () => void;
};

/** What was sent, so it can be found on the server after a lost connection. */
type Sent = { text: string; voice: boolean; at: number; known: Set<string> | null };
type OnAnswer = (text: string, lineId: string) => void;

const running = new Map<string, Running>();
/** Conversations opened since the page was loaded, so the next opening shows them at once. */
const kept = new Map<string, ChatLine[]>();
const warmed = new Map<string, number>();

const isActive = (agentId: string) => {
  const current = running.get(agentId);
  return Boolean(current && !current.settled);
};

function begin(agentId: string, sessionId: string | null, voice = false): Running {
  const mine: Running = {
    controller: new AbortController(),
    sessionId,
    voice,
    reached: false,
    lastEvent: Date.now(),
    settled: false,
    stopAsked: false,
    left: false,
    lost: false,
    wake: () => undefined,
  };
  running.set(agentId, mine);
  return mine;
}

function adopt(agentId: string, sessionId: string) {
  if (conversationOf(agentId).sessionId === sessionId) return;
  patchConversation(agentId, { sessionId });
  rememberSession(agentId, sessionId);
}

const stopOnServer = (sessionId: string) => send("/api/chat/stop", "POST", { session_id: sessionId });

/** Ends the answer on the screen exactly once. */
function settle(agentId: string, mine: Running, answerId: string, change: Partial<ChatLine> = {}, onAnswer?: OnAnswer) {
  if (mine.settled) return;
  mine.settled = true;
  patchLine(agentId, answerId, (line) => {
    const next = { ...line, ...change };
    // "Готово" without a single word is still a failed answer; never leave an empty bubble.
    const shown = next.text.trim() || next.error || next.stopped || next.card || next.proposal || next.files?.length;
    return { ...change, pending: false, status: undefined, ...(shown ? {} : { error: "Не дойде отговор. Опитай пак." }) };
  });
  if (running.get(agentId) !== mine) return;
  patchConversation(agentId, { busy: false });
  const line = lineOf(agentId, answerId);
  if (line?.text && !line.error && !line.stopped) onAnswer?.(line.text, answerId);
  // The answer may be asking for a permission, and the learning after it can go on for a minute.
  void loadApprovals(agentId);
  // From here on the messages carry their ids from the database.
  void sync(agentId).catch(() => undefined);
  void loadSessions(agentId).catch(() => undefined);
}

// --- sending

export type SendOptions = { agent: Agent; text: string; onAnswer?: OnAnswer };

export async function sendMessage({ agent, text, onAnswer }: SendOptions) {
  const agentId = agent.id;
  const before = conversationOf(agentId);
  const message = text.trim();
  if (!message || before.busy) return;
  const answerId = nextId();
  const mine = begin(agentId, before.sessionId);
  const sent: Sent = { text: message, voice: false, at: Date.now(), known: knownSessions(agentId) };
  const at = new Date().toISOString();
  patchConversation(agentId, {
    busy: true,
    loadError: "",
    lines: [
      ...before.lines,
      { id: nextId(), role: "user", text: message, at },
      { id: answerId, role: "assistant", text: "", at, pending: true, question: message },
    ],
  });
  const isMine = () => running.get(agentId) === mine;

  try {
    await streamChat(
      {
        message,
        session_id: before.sessionId,
        agent_id: agentId,
        mode: before.mode || agent.default_mode || "ops",
        effort: levelOf(agent),
        include_reasoning: true,
        ...(before.project === undefined ? {} : { project_id: before.project }),
        ...(before.openDraft ? { draft_id: before.openDraft } : {}),
      },
      (event) => {
        mine.lastEvent = Date.now();
        if (typeof event.session_id === "string") {
          mine.sessionId = event.session_id;
          if (!mine.reached && !before.sessionId) void loadSessions(agentId).catch(() => undefined);
          mine.reached = true;
          if (isMine()) adopt(agentId, event.session_id);
          if (mine.stopAsked) stopNow(agentId, mine);
          else if (mine.left) mine.controller.abort();
        }
        if (mine.left) return;
        patchLine(agentId, answerId, (line) => applyEvent(line, event));
        if (event.answer_done || event.done || event.error || event.stopped) settle(agentId, mine, answerId, {}, onAnswer);
        if (Array.isArray(event.learned) && event.learned.length) void loadLearned(agentId);
        if (event.teaching || event.badge) void loadTeachings(agentId);
      },
      mine.controller.signal,
    );
    if (!mine.settled && isMine()) await follow(agentId, mine, answerId, sent, onAnswer);
  } catch (err) {
    // After answer_done the text is complete; losing the connection then costs the user nothing.
    if (!mine.settled && isMine()) {
      if (mine.stopAsked) settle(agentId, mine, answerId, { stopped: true, error: "" });
      else if (connectionLost(err)) await follow(agentId, mine, answerId, sent, onAnswer);
      else {
        if (before.sessionId && err instanceof ApiError && err.status === 404) lostSession(agentId, before.sessionId);
        settle(agentId, mine, answerId, { error: errorText(err, "Чатът прекъсна.") });
      }
    }
  } finally {
    // After the answer the line may still show that the new facts are being saved.
    patchLine(agentId, answerId, () => ({ status: undefined }));
    end(agentId, mine);
  }
}

function end(agentId: string, mine: Running) {
  if (running.get(agentId) === mine) running.delete(agentId);
}

function connectionLost(err: unknown): boolean {
  return err instanceof ApiError ? err.unreachable : true;
}

export async function sendVoice(agent: Agent, recording: Blob) {
  const agentId = agent.id;
  const before = conversationOf(agentId);
  if (before.busy) throw new Error("Предишният отговор още се пише. Изчакай го и го кажи пак.");
  const spokenId = nextId();
  const answerId = nextId();
  const mine = begin(agentId, before.sessionId, true);
  const sent: Sent = { text: "", voice: true, at: Date.now(), known: knownSessions(agentId) };
  const at = new Date().toISOString();
  patchConversation(agentId, {
    busy: true,
    lines: [
      ...before.lines,
      { id: spokenId, role: "user", text: "Гласово съобщение", at, voice: true },
      { id: answerId, role: "assistant", text: "", at, pending: true, status: "Слушам записа" },
    ],
  });
  const isMine = () => running.get(agentId) === mine;
  try {
    const data = await converse(
      recording,
      {
        agentId,
        sessionId: before.sessionId,
        mode: before.mode || agent.default_mode || "ops",
        effort: levelOf(agent),
        project: before.project,
      },
      mine.controller.signal,
    );
    patchLine(agentId, spokenId, () => ({ text: data.transcript, voice: false }));
    patchLine(agentId, answerId, () => ({ text: data.reply, sources: sourcesFrom(data.sources) }));
    if (isMine()) adopt(agentId, data.session_id);
    settle(agentId, mine, answerId);
    if (data.audio_base64 && isMine()) await playWav(data.audio_base64, answerId);
  } catch (err) {
    // The answer is there and only its sound is not. The chat says so above the field.
    if (mine.settled) throw err;
    else if (!isMine()) return;
    else if (mine.stopAsked) settle(agentId, mine, answerId, { stopped: true });
    // Without a working voice the request fails, but the answer is already written.
    else if (err instanceof ApiError && err.message === NO_VOICE) {
      await follow(agentId, mine, answerId, sent);
      throw err;
    } else if (connectionLost(err)) await follow(agentId, mine, answerId, sent);
    else settle(agentId, mine, answerId, { error: errorText(err) });
  } finally {
    end(agentId, mine);
  }
}

/** Removes the failed pair and sends the same words again. An answer that was cut off stays where it is. */
export async function retryLine(options: Omit<SendOptions, "text">, line: ChatLine) {
  const agentId = options.agent.id;
  const { sessionId } = conversationOf(agentId);
  if (sessionId) {
    // Two answers to one question would slow each other down.
    await stopOnServer(sessionId).catch(() => undefined);
    // The answer may have been finished in the meantime. Then there is nothing to ask again.
    await sync(agentId).catch(() => undefined);
  }
  const current = conversationOf(agentId);
  const index = current.lines.findIndex((item) => item.id === line.id);
  if (current.busy || !line.question || index < 0) return;
  const { messageId, interrupted } = current.lines[index];
  if (messageId && !interrupted) return;
  if (!messageId) patchConversation(agentId, { lines: current.lines.filter((_, at) => at !== index && at !== index - 1) });
  void sendMessage({ ...options, text: line.question });
}

// --- stopping

function stopNow(agentId: string, mine: Running) {
  if (mine.sessionId) {
    // The server keeps what was written so far, so read it back once it has stopped.
    void stopOnServer(mine.sessionId)
      .then(() => sync(agentId))
      .catch(() => undefined);
  }
  mine.controller.abort();
}

export function stopAnswer(agentId: string) {
  const current = running.get(agentId);
  if (!current || current.settled || current.stopAsked) return;
  current.stopAsked = true;
  if (!current.lost && (current.voice || current.reached)) return stopNow(agentId, current);
  // Stopped before the server has the question, it would answer all the same. So wait for its first word.
  const answer = conversationOf(agentId).lines.at(-1);
  if (answer?.pending) patchLine(agentId, answer.id, () => ({ status: "Спирам" }));
  current.wake();
}

// --- resuming

/** Waits, but ends early when the person comes back or asks to stop. A hidden page does not poll. */
function rest(mine: Running, ms: number): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      window.clearTimeout(timer);
      mine.wake = () => undefined;
      resolve();
    };
    const timer = window.setTimeout(() => {
      if (!document.hidden) done();
    }, ms);
    mine.wake = done;
  });
}

async function findSession(agentId: string, sent: Sent): Promise<string | null> {
  const rows = await loadSessions(agentId);
  const title = firstTitle(sent.text);
  return rows.find((row) => !sent.known?.has(row.id) && (sent.voice ? sent.known : row.title === title))?.id || null;
}

/** The connection is gone but the answer is not: ask the server from time to time until it is written. */
async function follow(agentId: string, mine: Running, answerId: string, sent: Sent, onAnswer?: OnAnswer) {
  mine.lost = true;
  let failures = 0;
  let misses = 0;
  let stopTries = 0;
  const isMine = () => running.get(agentId) === mine;
  while (isMine()) {
    let pause = POLL_MS;
    try {
      const sessionId = mine.sessionId || (await findSession(agentId, sent));
      if (!isMine()) return;
      if (mine.stopAsked && sessionId && !stopTries) await stopOnServer(sessionId);
      if (sessionId) {
        mine.sessionId = sessionId;
        adopt(agentId, sessionId);
      }
      const data = sessionId ? await readMessages(agentId, sessionId) : null;
      if (!isMine()) return;
      failures = 0;
      if (data) absorb(agentId, data);
      const lines = conversationOf(agentId).lines;
      const at = lines.findIndex((line) => line.id === answerId);
      if (at < 0) return;
      if (lines[at].messageId) return settle(agentId, mine, answerId, {}, onAnswer);
      if (mine.stopAsked) {
        // Until the server has really stopped, the words written so far are not saved yet.
        stopTries += 1;
        if (!data?.busy || stopTries > STOP_TRIES) return settle(agentId, mine, answerId, { stopped: true });
        patchLine(agentId, answerId, () => ({ status: "Спирам" }));
        await rest(mine, STOP_MS);
        continue;
      }
      const arrived = Boolean(lines[at - 1]?.messageId);
      if (data?.busy) misses = 0;
      else {
        misses += 1;
        pause = POLL_MS / 2;
        const waiting = sent.voice && !arrived && Date.now() - sent.at < VOICE_PATIENCE_MS;
        if (misses > 1 && !waiting) {
          const error = arrived
            ? "Отговорът прекъсна. Опитай пак."
            : sent.voice
              ? "Записът не стигна до сървъра. Кажи го пак."
              : "Съобщението не стигна до сървъра. Опитай пак.";
          const asked = arrived && lines[at - 1].role === "user" ? { question: lines[at - 1].text } : {};
          return settle(agentId, mine, answerId, { error, ...asked });
        }
      }
      patchLine(agentId, answerId, () => ({ status: WRITING }));
    } catch (err) {
      if (!isMine()) return;
      const status = err instanceof ApiError ? err.status : 0;
      if (status === 404 && mine.sessionId) {
        lostSession(agentId, mine.sessionId);
        return settle(agentId, mine, answerId, { error: "Този разговор вече го няма." });
      }
      if (status === 401) return pauseUntilLogin(agentId, answerId);
      failures += 1;
      pause = Math.min(POLL_MS * failures, POLL_MAX_MS);
      patchLine(agentId, answerId, () => ({ status: mine.stopAsked ? "Няма връзка. Ще спра, щом се върне" : OFFLINE }));
    }
    await rest(mine, pause);
  }
}

/** The unfinished answer is taken off the screen; opening the chat after the login brings it back. */
function pauseUntilLogin(agentId: string, answerId: string) {
  running.delete(agentId);
  patchConversation(agentId, {
    busy: false,
    lines: conversationOf(agentId).lines.filter((line) => line.id !== answerId),
  });
}

/** Puts what the server has into the open conversation, and starts waiting when an answer is still on its way. */
function absorb(agentId: string, data: SessionMessages) {
  const messages = data.messages || [];
  const current = conversationOf(agentId);
  const lines = mergeHistory(current.lines, messages);
  if (lines !== current.lines) patchConversation(agentId, { lines });
  const last = messages.at(-1);
  if (data.continues && last?.role === "assistant" && !isActive(agentId)) return awaitAnswer(agentId, lines, { id: nextId(), role: "assistant", text: "" });
  if (last?.role !== "user" || isActive(agentId)) return;

  // The last question has no answer in the database.
  const at = lines.findIndex((line) => line.messageId === last.id);
  const placeholder = lines[at + 1];
  if (at < 0 || at < lines.length - 2 || placeholder?.messageId) return;
  if (placeholder && (placeholder.stopped || !data.busy)) return;
  const answerId = placeholder?.id || nextId();
  const answer: ChatLine = { id: answerId, role: "assistant", text: "", question: last.content };
  if (!data.busy) {
    patchConversation(agentId, { lines: [...lines, { ...answer, unanswered: true }] });
    return;
  }
  awaitAnswer(agentId, lines.slice(0, at + 1), answer);
}

/** An answer is being written on the server, and this page did not see it start. */
function awaitAnswer(agentId: string, before: ChatLine[], answer: ChatLine) {
  const mine = begin(agentId, conversationOf(agentId).sessionId);
  patchConversation(agentId, { busy: true, lines: [...before, { ...answer, pending: true, status: WRITING }] });
  mine.lost = true;
  const sent: Sent = { text: answer.question || "", voice: false, at: Date.now(), known: null };
  void rest(mine, POLL_MS)
    .then(() => follow(agentId, mine, answer.id, sent))
    .finally(() => end(agentId, mine));
}

/** Reads the open conversation again. Quiet: when nothing is new, nothing changes on the screen. */
async function sync(agentId: string) {
  const { sessionId } = conversationOf(agentId);
  if (!sessionId) return;
  const data = await readMessages(agentId, sessionId);
  if (conversationOf(agentId).sessionId === sessionId) absorb(agentId, data);
}

function lostSession(agentId: string, sessionId: string) {
  forgetSession(agentId, sessionId);
  kept.delete(sessionId);
  if (conversationOf(agentId).sessionId !== sessionId) return;
  patchConversation(agentId, { sessionId: null });
  rememberSession(agentId, null);
}

/** Called when the chat is shown again: after a reload, another agent, another screen or a phone that slept. */
export function enterChat(agent: Agent) {
  const agentId = agent.id;
  warm(agent);
  if (!isOpened(agentId)) {
    const sessionId = rememberedSession(agentId);
    void loadSessions(agentId).catch(() => undefined);
    if (sessionId) void openConversation(agentId, sessionId);
    return;
  }
  refreshChat(agentId);
}

export function refreshChat(agentId: string) {
  void loadSessions(agentId).catch(() => undefined);
  void loadApprovals(agentId);
  const { sessionId, loading, loadError } = conversationOf(agentId);
  if (loading || isActive(agentId)) return;
  if (sessionId && loadError) void load(agentId, sessionId);
  else void sync(agentId).catch(() => undefined);
}

/** The model reads the rules of the agent while the person is still typing. Only for speed, so failures stay silent. */
export function warm(agent: Agent) {
  const effort = levelOf(agent);
  const key = `${agent.id} ${effort}`;
  if (Date.now() - (warmed.get(key) ?? -Infinity) < WARM_EVERY_MS) return;
  // The server keeps one conversation ready, so going back to an earlier level is a new start.
  warmed.clear();
  warmed.set(key, Date.now());
  send(forAgent(`/api/chat/warm?effort=${effort}`, agent.id), "POST").catch(() => undefined);
}

function giveUpSilent(agentId: string, mine: Running, limit: number) {
  if (mine.lost || mine.controller.signal.aborted) return;
  if (Date.now() - mine.lastEvent < (mine.settled || mine.voice ? SILENCE_QUIET_MS : limit)) return;
  const seen = mine.lastEvent;
  window.setTimeout(() => {
    if (running.get(agentId) === mine && mine.lastEvent === seen && !mine.lost) mine.controller.abort();
  }, GRACE_MS);
}

function comeBack() {
  if (document.hidden) return;
  running.forEach((mine, agentId) => {
    if (mine.lost) mine.wake();
    else giveUpSilent(agentId, mine, SILENCE_AFTER_WAKE_MS);
  });
}

document.addEventListener("visibilitychange", comeBack);
window.addEventListener("pageshow", comeBack);
window.addEventListener("online", comeBack);
window.setInterval(() => {
  if (!document.hidden) running.forEach((mine, agentId) => giveUpSilent(agentId, mine, SILENCE_MS));
}, 10_000);

// --- opening and leaving conversations

/** Late events of the old answer must not reach the next conversation. The server finishes and saves it. */
function leave(agentId: string) {
  // The button that stops the reading goes away together with the conversation.
  stopSpeech();
  const current = running.get(agentId);
  if (current) {
    current.left = true;
    running.delete(agentId);
    current.wake();
    // A question that is still on its way out must arrive first; the connection closes with the first event.
    if (current.reached) current.controller.abort();
  }
  const { sessionId, lines } = conversationOf(agentId);
  if (!sessionId || !lines.length) return;
  kept.delete(sessionId);
  kept.set(
    sessionId,
    lines.filter((line) => !line.pending),
  );
  if (kept.size > KEEP_CONVERSATIONS) kept.delete(kept.keys().next().value!);
}

export function newConversation(agentId: string, project?: string) {
  leave(agentId);
  rememberSession(agentId, null);
  patchConversation(agentId, { lines: [], sessionId: null, busy: false, loading: false, loadError: "", project });
}

export async function openConversation(agentId: string, sessionId: string) {
  if (conversationOf(agentId).sessionId === sessionId) return refreshChat(agentId);
  leave(agentId);
  rememberSession(agentId, sessionId);
  patchConversation(agentId, { lines: kept.get(sessionId) || [], sessionId, busy: false, loadError: "", project: undefined });
  await load(agentId, sessionId);
}

async function load(agentId: string, sessionId: string) {
  const isOpen = () => conversationOf(agentId).sessionId === sessionId;
  patchConversation(agentId, { loading: true, loadError: "" });
  try {
    const data = await readMessages(agentId, sessionId);
    if (!isOpen()) return;
    patchConversation(agentId, { loading: false });
    absorb(agentId, data);
    void attachCards(agentId, sessionId).catch(() => undefined);
  } catch (err) {
    if (!isOpen()) return;
    const gone = err instanceof ApiError && err.status === 404;
    if (gone) lostSession(agentId, sessionId);
    patchConversation(agentId, {
      loading: false,
      loadError: gone ? "Този разговор вече го няма. Можеш да започнеш нов." : errorText(err),
      ...(gone ? { lines: [] } : {}),
    });
  }
}

/** Answers from before the cards were saved with them say only that a card is ready; it is kept separately. */
async function attachCards(agentId: string, sessionId: string) {
  const { lines } = conversationOf(agentId);
  if (!lines.some((line) => line.role === "assistant" && !line.card)) return;
  const path = `/api/visual-cards?conversation_id=${encodeURIComponent(sessionId)}`;
  const { cards = [] } = await api<{ cards?: VisualCardRecord[] }>(forAgent(path, agentId));
  if (conversationOf(agentId).sessionId !== sessionId) return;
  const time = (value?: string) => (value ? Date.parse(value) : NaN);
  for (const card of [...cards].sort((one, two) => time(one.created_at) - time(two.created_at))) {
    const answers = conversationOf(agentId).lines.filter((line) => line.role === "assistant" && line.messageId);
    if (answers.some((line) => line.card?.id === card.id)) continue;
    const line = answers.find((item) => time(item.at) >= time(card.created_at));
    if (line && !line.card) patchLine(agentId, line.id, () => ({ card }));
  }
}

export async function removeConversation(agentId: string, sessionId: string) {
  await deleteSession(agentId, sessionId);
  if (conversationOf(agentId).sessionId === sessionId) newConversation(agentId);
  kept.delete(sessionId);
}

export function forgetConversation(agentId: string) {
  leave(agentId);
  rememberSession(agentId, null);
  dropConversation(agentId);
}

/** After signing out nothing may write into the emptied stores. The answers stay saved on the server. */
export function disconnectChats() {
  running.forEach((item) => {
    item.left = true;
    item.controller.abort();
    item.wake();
  });
  running.clear();
  kept.clear();
  warmed.clear();
  forgetRememberedSessions();
}

// --- actions on one answer

export function speakLine(line: ChatLine, agentId: string) {
  return speak(line.text, agentId, line.id);
}

export async function toggleLetterhead(agentId: string, line: ChatLine, file: ChatFile, enabled: boolean) {
  const data = await send<{ ok?: boolean; queued?: boolean; error?: string; result?: { pdf_path?: string } }>("/api/tools/run", "POST", {
    name: "apply_letterhead_pdf",
    // Without the name the server changes the most recent translation, not the one on this card.
    arguments: { with_letterhead: enabled, artifact_stem: file.name.replace(/\.pdf$/i, "") },
    agent_id: agentId,
  });
  if (data.queued) {
    void loadApprovals(agentId);
    throw new Error("Смяната на шапката чака твоето одобрение.");
  }
  if (data.ok === false) throw new Error(withToolLabels(bulgarian(data.error, "Шапката не се промени.")));
  patchLine(agentId, line.id, (current) => ({
    files: current.files?.map((item) =>
      item.name === file.name
        ? { ...item, path: data.result?.pdf_path || item.path, letterhead: enabled, version: item.version + 1 }
        : item,
    ),
  }));
}

export async function decideProposal(agentId: string, line: ChatLine, decision: "install" | "decline") {
  if (!line.proposal) return;
  await send(forAgent(`/api/skill-proposals/${line.proposal.id}/${decision}`, agentId), "POST");
  patchLine(agentId, line.id, () => ({ proposalState: decision === "install" ? "installed" : "declined" }));
}
