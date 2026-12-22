import { ReactNode, useRef, useState } from "react";
import { errorText, uploadFile } from "./api";
import { fileName, patchConversation } from "./chatState";
import { Icon, IconName } from "./icons";
import { canShareScreen, Look, LOOK_HINTS, LookKind, PHOTO_MODES, shareScreen } from "./media";
import { Spinner } from "./ui";

const PICTURES = "image/png,image/jpeg,image/webp";
const ACCEPTS: Record<Exclude<LookKind, "screen">, string> = {
  photo: PICTURES,
  video: "video/mp4,video/webm,video/quicktime,.mkv,.avi",
  text: `${PICTURES},application/pdf,.docx`,
};

type BarProps = {
  agentId: string;
  disabled: boolean;
  /** An answer is being written. A new file may wait for its turn, a look at the browser may not. */
  answering: boolean;
  onError: (message: string) => void;
  /** The file is on the server and waits above the field. */
  onReady: () => void;
  /** Nothing more is needed: looks at the browser of the agent. */
  onScreen: () => void;
  onDraw: () => void;
};

/** The buttons for a photo, a clip, a text and a screen. What they give goes into the conversation. */
export function MediaButtons({ agentId, disabled, answering, onError, onReady, onScreen, onDraw }: BarProps) {
  const [busy, setBusy] = useState<LookKind | "">("");

  async function take(kind: LookKind, upload: () => Promise<string | null>) {
    setBusy(kind);
    onError("");
    try {
      const path = await upload();
      if (!path) return;
      patchConversation(agentId, { look: { kind, path, mode: PHOTO_MODES[0].id }, attachment: "" });
      onReady();
    } catch (err) {
      onError(errorText(err, "Файлът не се качи."));
    } finally {
      setBusy("");
    }
  }

  const picker = (kind: Exclude<LookKind, "screen">, icon: IconName, label: string) => (
    <FilePicker accept={ACCEPTS[kind]} disabled={disabled || Boolean(busy)} onFile={(file) => void take(kind, () => uploadFile(file, agentId))}>
      {busy === kind ? <Spinner /> : <Icon name={icon} className="h-4 w-4" />}
      {busy === kind ? "Качвам…" : label}
    </FilePicker>
  );

  return (
    <>
      {picker("photo", "eye", "Снимка")}
      {picker("video", "video", "Видео")}
      {picker("text", "scan", "Прочети текста")}
      {canShareScreen() ? (
        <button
          type="button"
          className="btn-soft"
          disabled={disabled || Boolean(busy)}
          onClick={() => void take("screen", () => shareScreen(agentId))}
        >
          {busy === "screen" ? <Spinner /> : <Icon name="screen" className="h-4 w-4" />}
          Сподели екрана
        </button>
      ) : null}
      <button type="button" className="btn-soft" disabled={disabled || answering || Boolean(busy)} onClick={onScreen} title="Разглежда страницата, отворена в „Компютър“">
        <Icon name="eye" className="h-4 w-4" />
        Анализирай екрана
      </button>
      <button type="button" className="btn-soft" onClick={onDraw}>
        <Icon name="brush" className="h-4 w-4" />
        Нарисувай
      </button>
    </>
  );
}

function FilePicker({ accept, disabled, onFile, children }: { accept: string; disabled: boolean; onFile: (file: File) => void; children: ReactNode }) {
  const field = useRef<HTMLInputElement>(null);
  return (
    <div className="relative shrink-0">
      <button type="button" className="btn-soft" disabled={disabled} onClick={() => field.current?.click()}>
        {children}
      </button>
      <input
        ref={field}
        type="file"
        accept={accept}
        tabIndex={-1}
        aria-hidden="true"
        className="sr-only"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) onFile(file);
        }}
      />
    </div>
  );
}

/** The chosen file above the message field, with what to look for in it. */
export function LookChip({ look, agentId }: { look: Look; agentId: string }) {
  return (
    <div className="flex flex-wrap items-center gap-x-2 rounded-xl bg-onyx-800 pl-3 text-sm">
      <Icon name={look.kind === "video" ? "video" : look.kind === "screen" ? "screen" : look.kind === "text" ? "scan" : "eye"} className="h-4 w-4 text-onyx-accent" />
      <span className="min-w-0 flex-1 basis-24 truncate">{look.kind === "screen" ? "Снимка на екрана ти" : fileName(look.path)}</span>
      {look.kind === "photo" ? (
        <select
          aria-label="Какво да гледам на снимката"
          value={look.mode}
          onChange={(event) => patchConversation(agentId, { look: { ...look, mode: event.target.value } })}
          className="field w-auto shrink-0 pr-2 [@media(pointer:fine)]:text-sm"
        >
          {PHOTO_MODES.map((mode) => (
            <option key={mode.id} value={mode.id}>
              {mode.label}
            </option>
          ))}
        </select>
      ) : null}
      <button type="button" onClick={() => patchConversation(agentId, { look: null })} className="btn-icon text-slate-300" aria-label="Махни файла от съобщението">
        <Icon name="close" className="h-4 w-4" />
      </button>
      <p className="hint w-full pb-2">{LOOK_HINTS[look.kind]}</p>
    </div>
  );
}
