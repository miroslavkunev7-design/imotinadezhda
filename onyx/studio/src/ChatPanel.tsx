import { FormEvent, KeyboardEvent, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Agent, errorText, uploadFile } from "./api";
import { useApprovals } from "./approvals";
import { openRecorder, speak, unlockAudio } from "./audio";
import { AgentAvatar } from "./branding";
import {
  ChatLine,
  fileName,
  newConversation,
  patchConversation,
  retryLine,
  sendMessage,
  sendVoice,
  stopAnswer,
  useConversation,
} from "./chat";
import { ChatMessage } from "./ChatMessage";
import { count, DEPTHS, MODES } from "./format";
import { Icon } from "./icons";
import { ErrorNote, Spinner } from "./ui";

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
  const listRef = useRef<HTMLDivElement>(null);
  const followRef = useRef(true);
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  const readAloudRef = useRef(readAloud);
  readAloudRef.current = readAloud;
  const mountedRef = useRef(true);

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

  const onAnswer = useCallback(
    (text: string, lineId: string) => {
      if (!readAloudRef.current || !mountedRef.current) return;
      speak(text, agent.id, lineId).catch((err) => mountedRef.current && setError(errorText(err)));
    },
    [agent.id],
  );

  function submit(event?: FormEvent) {
    event?.preventDefault();
    const text = chat.draft.trim();
    if (chat.busy || (!text && !chat.attachment)) return;
    if (readAloud) unlockAudio();
    setError("");
    followRef.current = true;
    const message = chat.attachment ? `${text || "Прегледай този файл."}\n\nФайл: ${chat.attachment}` : text;
    patchConversation(agent.id, { draft: "", attachment: "" });
    void sendMessage({ agent, text: message, onAnswer });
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
    setError("");
    unlockAudio();
    try {
      const { recorder: next, result } = await openRecorder();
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

  const retry = useCallback((line: ChatLine) => retryLine({ agent, onAnswer }, line), [agent, onAnswer]);
  const resume = useCallback(() => {
    patchConversation(agent.id, { draft: "Продължи със задачата след инсталацията." });
    fieldRef.current?.focus();
  }, [agent.id]);

  const recording = Boolean(recorder);
  const canSend = Boolean(chat.draft.trim() || chat.attachment);

  return (
    <section aria-label={`Чат с ${agent.name}`} className="flex h-full min-h-0 flex-col">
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
          <div className="mx-auto flex min-h-full max-w-3xl flex-col gap-3">
            {chat.lines.length ? (
              chat.lines.map((line, index) => (
                <ChatMessage
                  key={line.id}
                  line={line}
                  agent={agent}
                  canRetry={!chat.busy && index === chat.lines.length - 1}
                  onRetry={retry}
                  onContinue={resume}
                  onOpenLearned={onOpenLearned}
                />
              ))
            ) : (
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

      <form onSubmit={submit} className="shrink-0 border-t border-white/10 bg-onyx-950 px-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-2">
        <div className="mx-auto max-w-3xl space-y-2">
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
              disabled={chat.busy && !recording}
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
                onClick={() => stopAnswer(agent.id)}
                aria-label="Спри отговора"
                title="Спри отговора"
                className="btn-icon bg-slate-200 text-onyx-950 hover:bg-white"
              >
                <Icon name="stop" />
              </button>
            ) : (
              <button type="submit" disabled={!canSend} aria-label="Изпрати" title="Изпрати" className="btn-primary w-11 px-0">
                <Icon name="send" />
              </button>
            )}
          </div>

          <div className="scroll-row fade-right !pr-8 lg:flex-wrap lg:!pr-1">
            {chat.lines.length ? (
              <button
                type="button"
                onClick={() => {
                  followRef.current = true;
                  setAway(false);
                  newConversation(agent.id);
                }}
                className="btn-soft"
              >
                <Icon name="plus" className="h-4 w-4" />
                Нов разговор
              </button>
            ) : null}
            <label className="btn-soft cursor-pointer focus-within:outline focus-within:outline-2 focus-within:outline-onyx-accent">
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
      </form>
    </section>
  );
}
