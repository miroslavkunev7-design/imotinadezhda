import { FormEvent, Fragment, KeyboardEvent, MouseEvent, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Agent, api, errorText, forAgent, uploadFile } from "./api";
import { useApprovals } from "./approvals";
import { openRecorder, speak, unlockAudio } from "./audio";
import { AgentAvatar } from "./branding";
import { enterChat, newConversation, refreshChat, retryLine, sendMessage, sendVoice, stopAnswer, warm } from "./chat";
import { ChatMessage } from "./ChatMessage";
import { ChatLine, fileName, patchConversation, useConversation } from "./chatState";
import { ConversationPanel, ConversationSheet, useOpenTitle } from "./Conversations";
import { count, dayWords, DEPTHS, MODES } from "./format";
import { Icon } from "./icons";
import { useSessions } from "./sessions";
import { ErrorNote, Loading, Spinner, useMedia } from "./ui";
import CanvasEditor, { type DraftFocus } from "./CanvasEditor";
import { SurfaceProvider } from "./surface";
import VisionCard from "./VisionCard";
import { VisionRecord } from "./chatState";

/** Drafts that have already opened by themselves, as id and version: each one does it once. */
const openedDrafts = new Set<string>();

type Props = {
  agent: Agent;
  readAloud: boolean;
  onReadAloud: (next: boolean) => void;
  callBusy: boolean;
  onCall: () => void;
  onOpenLearned: () => void;
  onOpenApprovals: () => void;
};

export default function ChatPanel({ agent, readAloud, onReadAloud, callBusy, onCall, onOpenLearned, onOpenApprovals }: Props) {
  const chat = useConversation(agent.id);
  const approvals = useApprovals(agent.id).items.length;
  const [error, setError] = useState("");
  const [uploading, setUploading] = useState(false);
  const [recorder, setRecorder] = useState<MediaRecorder | null>(null);
  const [away, setAway] = useState(false);
  const [sheet, setSheet] = useState(false);
  const large = useMedia("(min-width: 1280px)");
  const huge = useMedia("(min-width: 1700px)");
  const title = useOpenTitle(agent.id);
  const saved = useSessions(agent.id).items?.length || 0;
  const listRef = useRef<HTMLDivElement>(null);
  const followRef = useRef(true);
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  const readAloudRef = useRef(readAloud);
  readAloudRef.current = readAloud;
  const mountedRef = useRef(true);
  /** The browser is asking for the microphone. */
  const openingRef = useRef(false);
  const tapRef = useRef({ at: -Infinity, busy: false });
  const [said, setSaid] = useState("");
  const [canvasOpen, setCanvasOpen] = useState(false);
  // With the drafts beside the conversation the list of conversations gives its place, or the chat is too narrow to read.
  const wide = canvasOpen ? huge : large;
  const [canvasFocus, setCanvasFocus] = useState<DraftFocus | null>(null);
  const saveDraft = useRef<(() => Promise<boolean>) | null>(null);
  const [visionBusy, setVisionBusy] = useState("");
  const [vision, setVision] = useState<VisionRecord | null>(null);
  const photoRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLInputElement>(null);

  const toBottom = useCallback(() => {
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, []);

  useLayoutEffect(() => {
    if (followRef.current) toBottom();
  }, [chat.lines, toBottom]);

  // Pictures, tables and PDF previews grow after they are added, so follow the size and not only the text.
  useEffect(() => {
    const content = listRef.current?.firstElementChild;
    if (!content) return;
    const observer = new ResizeObserver(() => {
      if (followRef.current) toBottom();
    });
    observer.observe(content);
    return () => observer.disconnect();
  }, [toBottom]);

  // Before the first paint, so a remembered conversation does not start with the greeting of an empty one.
  useLayoutEffect(() => enterChat(agent.id), [agent.id]);

  useEffect(() => {
    const back = () => {
      if (document.hidden) return;
      warm(agent.id);
      refreshChat(agent.id);
    };
    document.addEventListener("visibilitychange", back);
    window.addEventListener("online", back);
    return () => {
      document.removeEventListener("visibilitychange", back);
      window.removeEventListener("online", back);
    };
  }, [agent.id]);

  useLayoutEffect(() => {
    const field = fieldRef.current;
    if (!field) return;
    field.style.height = "auto";
    field.style.height = `${Math.min(field.scrollHeight + 2, 176)}px`;
  }, [chat.draft]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(
    () => () => {
      if (recorder?.state === "recording") recorder.stop();
    },
    [recorder],
  );

  // A screen reader does not follow the words as they come, so it hears when they are all there.
  const last = chat.lines.at(-1);
  const writing = last?.pending ? last.id : "";
  const wroteRef = useRef("");
  useEffect(() => {
    if (writing) setSaid("");
    else if (wroteRef.current && wroteRef.current === last?.id && last.text) setSaid(last.stopped ? "Отговорът е спрян." : "Отговорът е готов.");
    wroteRef.current = writing;
  }, [writing, last]);

  const onAnswer = useCallback(
    (text: string, lineId: string) => {
      if (!readAloudRef.current || !mountedRef.current) return;
      speak(text, agent.id, lineId).catch((err) => mountedRef.current && setError(errorText(err)));
    },
    [agent.id],
  );

  /** „Изпрати“ and „Спри“ stand in one place, so the second tap of a double tap would undo the first. */
  function secondTap(event: MouseEvent) {
    const quick = event.timeStamp - tapRef.current.at < 350 && tapRef.current.busy !== chat.busy;
    tapRef.current = { at: event.timeStamp, busy: chat.busy };
    if (quick) event.preventDefault();
    return quick;
  }

  function submit(event?: FormEvent) {
    event?.preventDefault();
    const text = chat.draft.trim();
    if (chat.busy || !canSend) return;
    if (readAloud) unlockAudio();
    setError("");
    const message = chat.attachment ? `${text || "Прегледай този файл."}\n\nФайл: ${chat.attachment}` : text;
    const go = () => {
      followRef.current = true;
      patchConversation(agent.id, { draft: "", attachment: "" });
      void sendMessage({ agent, text: message, onAnswer });
    };
    // „Скъси го“ has to work on what the person sees in the open draft and not on what was saved before.
    const saving = saveDraft.current?.();
    if (!saving) go();
    else void saving.then((saved) => (saved ? go() : setError("Черновата не се запази, затова още не съм изпратил съобщението.")));
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    // On a phone the Enter key makes a new line; on a keyboard it sends.
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
    if (window.matchMedia("(pointer: coarse)").matches) return;
    event.preventDefault();
    submit();
  }

  async function record() {
    if (recorder) {
      recorder.stop();
      return;
    }
    if (openingRef.current) return;
    openingRef.current = true;
    setError("");
    unlockAudio();
    try {
      const { recorder: next, result } = await openRecorder().finally(() => {
        openingRef.current = false;
      });
      if (!mountedRef.current) {
        // The person went to another screen before allowing the microphone.
        next.stop();
        return;
      }
      setRecorder(next);
      const recording = await result;
      setRecorder(null);
      if (!recording.size || !mountedRef.current) return;
      followRef.current = true;
      await sendVoice(agent, recording);
    } catch (err) {
      setRecorder(null);
      setError(errorText(err));
    }
  }

  async function attach(file: File) {
    setUploading(true);
    setError("");
    try {
      patchConversation(agent.id, { attachment: await uploadFile(file, agent.id) });
    } catch (err) {
      setError(errorText(err, "Файлът не се качи."));
    } finally {
      setUploading(false);
    }
  }

  async function analyzeUpload(file: File, kind: "image" | "video") {
    setVisionBusy(kind);
    setError("");
    try {
      const path = await uploadFile(file, agent.id);
      const endpoint = kind === "video" ? "/api/vision/video" : "/api/vision/analyze";
      const body = kind === "video" ? { path, agent_id: agent.id, max_frames: 8 } : { path, agent_id: agent.id, mode: "describe" };
      const result = await api<VisionRecord>(forAgent(endpoint, agent.id), { method: "POST", body: JSON.stringify(body) });
      setVision(result);
    } catch (err) {
      setError(errorText(err, "Анализът не успя."));
    } finally {
      setVisionBusy("");
    }
  }

  async function analyzeScreen() {
    setVisionBusy("screen");
    setError("");
    try {
      const result = await api<VisionRecord>(forAgent("/api/vision/screen", agent.id), {
        method: "POST",
        body: JSON.stringify({ source: "computer", agent_id: agent.id }),
      });
      setVision(result);
    } catch (err) {
      setError(errorText(err, "Екранът не беше разбран."));
    } finally {
      setVisionBusy("");
    }
  }

  const retry = useCallback((line: ChatLine) => retryLine({ agent, onAnswer }, line), [agent, onAnswer]);
  const resume = useCallback(() => {
    patchConversation(agent.id, { draft: "Продължи със задачата след инсталацията." });
    fieldRef.current?.focus();
  }, [agent.id]);

  const showEnd = useCallback(() => {
    followRef.current = true;
    setAway(false);
  }, []);
  const startNew = useCallback(() => {
    showEnd();
    setError("");
    newConversation(agent.id);
    if (window.matchMedia("(pointer: fine)").matches) fieldRef.current?.focus();
  }, [agent.id, showEnd]);

  // Days are named only when the conversation was not held entirely today.
  const days = chat.lines.map((line) => dayWords(line.at));
  const severalDays = days.some((day) => day && day !== "днес");
  const recording = Boolean(recorder);
  // Until the old messages are here, a new question could be taken for an old one with the same words.
  const unread = chat.loading || Boolean(chat.sessionId && chat.loadError && !chat.lines.length);
  const canSend = Boolean(chat.draft.trim() || chat.attachment) && !uploading && !recording && !unread;

  // A new draft opens by itself once, when it comes. Lines read from the server („m-…“) open only by their button.
  useEffect(() => {
    const line = chat.lines.at(-1);
    const draft = line?.canvas?.document as { id?: string; version?: number } | undefined;
    if (!line || !draft?.id || line.id.startsWith("m-")) return;
    const key = `${draft.id}:${draft.version || 1}`;
    if (openedDrafts.has(key)) return;
    openedDrafts.add(key);
    setCanvasFocus({ id: draft.id, version: draft.version || 1 });
    setCanvasOpen(true);
  }, [chat.lines]);
  const onActiveDraft = useCallback((id: string) => patchConversation(agent.id, { openDraft: id }), [agent.id]);
  const surface = useMemo(
    () => ({
      agentId: agent.id,
      sessionId: chat.sessionId,
      say: (text: string) => {
        if (chat.busy) return false;
        followRef.current = true;
        void sendMessage({ agent, text, onAnswer });
        return true;
      },
      openDraft: (id: string) => {
        setCanvasFocus({ id, version: 0 });
        setCanvasOpen(true);
      },
    }),
    [agent, chat.sessionId, chat.busy, onAnswer],
  );

  return (
    <SurfaceProvider value={surface}>
    <div className="flex h-full min-h-0 min-w-0">
      {wide ? <ConversationPanel agent={agent} onChosen={showEnd} onNew={startNew} /> : null}
      <section aria-label={`Чат с ${agent.name}`} className="flex min-w-0 flex-1 flex-col">
        {wide ? null : (
          <div className="flex shrink-0 items-center gap-2 border-b border-white/10 px-2 short:hidden">
            <button
              type="button"
              onClick={() => setSheet(true)}
              aria-label={title ? `Разговори. Отворен е „${title}“` : "Разговори"}
              className="flex min-h-12 min-w-0 flex-1 items-center gap-2 rounded-xl px-2 text-left"
            >
              <Icon name="chat" className="h-5 w-5 text-onyx-accent" />
              <span className="min-w-0 truncate text-sm font-medium">{title || "Разговори"}</span>
              {!title && saved ? <span className="text-sm tabular-nums text-slate-400">{saved}</span> : null}
              <Icon name="down" className="h-4 w-4 text-slate-400" />
            </button>
            {chat.lines.length || chat.sessionId ? (
              <button type="button" onClick={startNew} className="btn-quiet">
                <Icon name="plus" className="h-4 w-4" />
                Нов разговор
              </button>
            ) : null}
          </div>
        )}
        <div className="relative min-h-0 flex-1">
          <div
            ref={listRef}
            onScroll={(event) => {
              const list = event.currentTarget;
              const near = list.scrollHeight - list.scrollTop - list.clientHeight < 96;
              followRef.current = near;
              setAway(!near);
            }}
            className="h-full overflow-y-auto overflow-x-hidden overscroll-contain px-4 py-4"
          >
            <div className="mx-auto flex min-h-full max-w-[52rem] flex-col gap-3">
              {chat.lines.length ? (
                chat.lines.map((line, index) => (
                  <Fragment key={line.id}>
                    {severalDays && days[index] && days[index] !== days[index - 1] ? (
                      <p className="pt-2 text-center text-xs text-slate-400">{days[index]}</p>
                    ) : null}
                    <ChatMessage
                      line={line}
                      agent={agent}
                      canRetry={!chat.busy && index === chat.lines.length - 1}
                      onRetry={retry}
                      onContinue={resume}
                      onOpenLearned={onOpenLearned}
                    />
                  </Fragment>
                ))
              ) : chat.loading ? (
                <div className="m-auto">
                  <Loading label="Отварям разговора…" />
                </div>
              ) : chat.sessionId && chat.loadError ? null : (
                <div className="m-auto max-w-sm py-8 text-center">
                  <AgentAvatar agent={agent} className="mx-auto h-20 w-20 text-3xl" />
                  <p className="mt-4 text-xl font-semibold">{agent.name}</p>
                  <p className="hint mt-1">Питай ме каквото искаш, с твои думи. Можеш да пишеш или да говориш.</p>
                </div>
              )}
            </div>
          </div>
          {away && chat.lines.length ? (
            <button
              type="button"
              onClick={() => {
                followRef.current = true;
                toBottom();
              }}
              className="btn-soft absolute bottom-3 left-1/2 -translate-x-1/2 border border-white/15 shadow-lg shadow-black/40"
            >
              <Icon name="down" className="h-4 w-4" />
              Към последното
            </button>
          ) : null}
        </div>

        <form onSubmit={submit} className="min-w-0 shrink-0 overflow-x-hidden border-t border-white/10 bg-onyx-950 px-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-2">
          <div className="mx-auto min-w-0 max-w-[52rem] space-y-2">
            {approvals ? (
              <button
                type="button"
                onClick={onOpenApprovals}
                className="flex min-h-11 w-full items-center justify-between gap-2 rounded-xl bg-amber-400/15 px-3 text-left text-sm text-amber-100"
              >
                <span>{approvals === 1 ? "Едно действие чака твоето одобрение." : `${count(approvals, "действие чака", "действия чакат")} твоето одобрение.`}</span>
                <span className="shrink-0 font-medium underline underline-offset-2">Прегледай</span>
              </button>
            ) : null}
            <ErrorNote message={error} onClose={() => setError("")} />
            <ErrorNote
              message={chat.loadError}
              onRetry={chat.sessionId ? () => refreshChat(agent.id) : undefined}
              onClose={chat.sessionId ? undefined : () => patchConversation(agent.id, { loadError: "" })}
            />
            {vision ? <VisionCard result={vision} agentId={agent.id} title="Находки" /> : null}
            {chat.attachment ? (
              <div className="flex items-center gap-2 rounded-xl bg-onyx-800 pl-3 text-sm">
                <Icon name="file" className="h-4 w-4 text-onyx-accent" />
                <span className="min-w-0 flex-1 truncate">{fileName(chat.attachment)}</span>
                <button
                  type="button"
                  onClick={() => patchConversation(agent.id, { attachment: "" })}
                  className="btn-icon text-slate-300"
                  aria-label="Махни файла от съобщението"
                >
                  <Icon name="close" className="h-4 w-4" />
                </button>
              </div>
            ) : null}

            <div className="flex items-end gap-2">
              <textarea
                ref={fieldRef}
                rows={1}
                value={chat.draft}
                onChange={(event) => patchConversation(agent.id, { draft: event.target.value })}
                onKeyDown={onKeyDown}
                aria-label={`Съобщение до ${agent.name}`}
                placeholder={recording ? "Говори… натисни пак, за да изпратиш" : "Напиши съобщение…"}
                className="field max-h-44 resize-none bg-onyx-900 py-2.5"
                enterKeyHint="enter"
              />
              <button
                type="button"
                onClick={() => void record()}
                disabled={(chat.busy || unread) && !recording}
                aria-pressed={recording}
                aria-label={recording ? "Спри записа и изпрати" : "Говори с микрофона"}
                title={recording ? "Спри записа и изпрати" : "Говори с микрофона"}
                className={`btn-icon ${recording ? "animate-pulse bg-rose-600 text-white" : "bg-onyx-700 hover:bg-[#27304a]"}`}
              >
                <Icon name={recording ? "stop" : "mic"} />
              </button>
              {chat.busy ? (
                <button
                  type="button"
                  onClick={(event) => {
                    if (!secondTap(event)) stopAnswer(agent.id);
                  }}
                  aria-label="Спри отговора"
                  title="Спри отговора"
                  className="btn-icon bg-slate-200 text-onyx-950 hover:bg-white"
                >
                  <Icon name="stop" />
                </button>
              ) : (
                <button
                  type="submit"
                  onClick={secondTap}
                  disabled={!canSend}
                  aria-label="Изпрати"
                  title={uploading ? "Изчакай файла да се качи" : "Изпрати"}
                  className="btn-primary w-11 px-0"
                >
                  <Icon name="send" />
                </button>
              )}
            </div>

            <div className="scroll-row fade-right !pr-8 lg:flex-wrap lg:!pr-1">
              {/* A phone held sideways has no room for the row above the messages. */}
              {wide ? null : (
                <button type="button" onClick={() => setSheet(true)} className="btn-soft hidden short:inline-flex">
                  <Icon name="chat" className="h-4 w-4" />
                  Разговори
                </button>
              )}
              <div className="relative shrink-0">
                <button type="button" className="btn-soft" disabled={Boolean(visionBusy)} onClick={() => photoRef.current?.click()}>
                  {visionBusy === "image" ? <Spinner /> : <Icon name="eye" className="h-4 w-4" />}
                  Снимка
                </button>
                <input
                  ref={photoRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="sr-only"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = "";
                    if (file) void analyzeUpload(file, "image");
                  }}
                />
              </div>
              <div className="relative shrink-0">
                <button type="button" className="btn-soft" disabled={Boolean(visionBusy)} onClick={() => videoRef.current?.click()}>
                  {visionBusy === "video" ? <Spinner /> : <Icon name="video" className="h-4 w-4" />}
                  Видео
                </button>
                <input
                  ref={videoRef}
                  type="file"
                  accept="video/mp4,video/webm,video/quicktime"
                  className="sr-only"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = "";
                    if (file) void analyzeUpload(file, "video");
                  }}
                />
              </div>
              <button type="button" className="btn-soft" disabled={Boolean(visionBusy)} onClick={() => void analyzeScreen()}>
                {visionBusy === "screen" ? <Spinner /> : <Icon name="eye" className="h-4 w-4" />}
                Анализирай екрана
              </button>
              <label className="btn-soft relative cursor-pointer focus-within:outline focus-within:outline-2 focus-within:outline-onyx-accent">
                {uploading ? <Spinner /> : <Icon name="attach" className="h-4 w-4" />}
                {uploading ? "Качвам…" : "Файл"}
                <input
                  type="file"
                  className="sr-only"
                  disabled={uploading}
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = "";
                    if (file) void attach(file);
                  }}
                />
              </label>
              <button
                type="button"
                onClick={() => {
                  patchConversation(agent.id, { draft: `/graphics-card ${chat.draft.replace(/^\/graphics-card\s*/, "")}` });
                  fieldRef.current?.focus();
                }}
                className="btn-soft"
              >
                <Icon name="chart" className="h-4 w-4" />
                Карта с план
              </button>
              <button type="button" onClick={() => setCanvasOpen(true)} className="btn-soft">
                <Icon name="file" className="h-4 w-4" />
                Чернови
              </button>
              <button type="button" onClick={onCall} disabled={callBusy} className="btn-soft">
                <Icon name="phone" className="h-4 w-4" />
                Обади се
              </button>
              <button
                type="button"
                aria-pressed={readAloud}
                onClick={() => {
                  unlockAudio();
                  onReadAloud(!readAloud);
                }}
                className={readAloud ? "btn bg-onyx-accent/20 text-[#c5d1ff]" : "btn-soft"}
              >
                <Icon name="volume" className="h-4 w-4" />
                {readAloud ? "Чета на глас" : "Чети на глас"}
              </button>
              {/* Together, so that on a narrow desktop they move to the next row as a pair. */}
              <div className="flex shrink-0 gap-2">
                <select
                  aria-label="Режим на работа"
                  value={chat.mode || agent.default_mode || "ops"}
                  onChange={(event) => patchConversation(agent.id, { mode: event.target.value })}
                  className="field w-auto shrink-0 pr-2 [@media(pointer:fine)]:text-sm"
                >
                  {MODES.map((mode) => (
                    <option key={mode.id} value={mode.id}>
                      {mode.label}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Колко да мисли"
                  value={chat.depth || agent.default_depth || "auto"}
                  onChange={(event) => patchConversation(agent.id, { depth: event.target.value })}
                  className="field w-auto shrink-0 pr-2 [@media(pointer:fine)]:text-sm"
                >
                  {DEPTHS.map((depth) => (
                    <option key={depth.id} value={depth.id}>
                      {depth.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>
        </form>
      </section>
      <p role="status" className="sr-only">
        {said}
      </p>
      {sheet && !wide ? <ConversationSheet agent={agent} onChosen={showEnd} onNew={startNew} onClose={() => setSheet(false)} /> : null}
      <CanvasEditor
        key={agent.id}
        agentId={agent.id}
        sessionId={chat.sessionId}
        open={canvasOpen}
        onClose={() => setCanvasOpen(false)}
        focus={canvasFocus}
        onActive={onActiveDraft}
        saveRef={saveDraft}
      />
    </div>
    </SurfaceProvider>
  );
}
