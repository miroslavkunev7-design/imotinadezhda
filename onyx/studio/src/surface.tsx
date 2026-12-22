import { createContext, ReactNode, useContext, useEffect, useRef, useState } from "react";
import { errorText, forAgent, send } from "./api";
import { safeUrl } from "./format";
import { Icon } from "./icons";
import { Spinner } from "./ui";

/** What a card in the conversation may ask of the conversation. */
export type SurfaceHost = {
  agentId: string;
  sessionId: string | null;
  /** Sends the words as the person. False while an answer is still being written. */
  say: (text: string) => boolean;
  openDraft: (id: string) => void;
};

const Context = createContext<SurfaceHost>({ agentId: "", sessionId: null, say: () => false, openDraft: () => undefined });

export const SurfaceProvider = Context.Provider;
export const useSurface = () => useContext(Context);

export const BUSY = "Изчакай отговора и натисни пак.";

/** The clipboard of the browser works only over https; the old way works everywhere else. */
export async function copyText(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    return;
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    area.style.position = "fixed";
    area.style.opacity = "0";
    // A dialog keeps the focus inside itself, so the field has to stand in it.
    (document.activeElement?.closest("dialog") || document.body).append(area);
    area.select();
    const copied = document.execCommand("copy");
    area.remove();
    if (!copied) throw new Error("Копирането е забранено в този браузър. Маркирай текста и го копирай на ръка.");
  }
}

/** A button that does one thing and says how it went in its own place. */
export function DoButton({
  label,
  done,
  icon,
  work,
  className = "btn-soft",
}: {
  label: string;
  done: string;
  icon?: ReactNode;
  work: () => Promise<unknown> | void;
  className?: string;
}) {
  const [state, setState] = useState<"" | "busy" | "done">("");
  const [error, setError] = useState("");
  const timer = useRef(0);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      window.clearTimeout(timer.current);
    };
  }, []);
  async function press() {
    window.clearTimeout(timer.current);
    setState("busy");
    setError("");
    try {
      await work();
      if (!alive.current) return;
      setState("done");
      timer.current = window.setTimeout(() => setState(""), 2500);
    } catch (err) {
      if (!alive.current) return;
      setState("");
      setError(errorText(err));
    }
  }
  return (
    <>
      <button type="button" disabled={state === "busy"} onClick={() => void press()} className={className}>
        {state === "busy" ? <Spinner /> : state === "done" ? <Icon name="check" className="h-4 w-4" /> : icon}
        <span className="prose-text">{state === "done" ? done : label}</span>
      </button>
      {error ? (
        <p role="alert" className="w-full text-sm text-rose-200">
          {error}
        </p>
      ) : null}
    </>
  );
}

export const CopyButton = ({ text, label = "Копирай" }: { text: string; label?: string }) => (
  <DoButton label={label} done="Копирано" icon={<Icon name="copy" className="h-4 w-4" />} work={() => copyText(text)} />
);

export function DraftButton({ text, title, label = "Запази като чернова" }: { text: string; title: string; label?: string }) {
  const { agentId, sessionId, openDraft } = useSurface();
  return (
    <DoButton
      label={label}
      done="Записано в „Чернови“"
      icon={<Icon name="file" className="h-4 w-4" />}
      work={async () => {
        const saved = await send<{ document: { id: string } }>(forAgent("/api/canvas", agentId), "POST", {
          title,
          content: text,
          kind: "text",
          agent_id: agentId,
          conversation_id: sessionId,
        });
        openDraft(saved.document.id);
      }}
    />
  );
}

export function SayButton({ text, label }: { text: string; label: string }) {
  const { say } = useSurface();
  return (
    <DoButton
      label={label}
      done="Изпратено"
      icon={<Icon name="send" className="h-4 w-4" />}
      work={() => {
        if (!say(text)) throw new Error(BUSY);
      }}
    />
  );
}

/** The buttons a card may carry. Whatever the server lets through but the Studio does not know is not drawn. */
export function ActionButton({ action, title }: { action: Record<string, unknown>; title: string }) {
  const label = String(action.label || "");
  const value = String(action.value || "");
  if (!label || !value) return null;
  if (action.action === "copy") return <CopyButton text={value} label={label} />;
  if (action.action === "canvas") return <DraftButton text={value} title={title} label={label} />;
  if (action.action === "message") return <SayButton text={value} label={label} />;
  const href = action.action === "link" ? safeUrl(value) : "";
  if (!href) return null;
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="btn-soft">
      <Icon name="external" className="h-4 w-4" />
      <span className="prose-text">{label}</span>
    </a>
  );
}

/** The frame every surface stands in. */
export function SurfaceCard({ title, children, tools }: { title?: string; children: ReactNode; tools?: ReactNode }) {
  return (
    <article className="mt-3 w-full min-w-0 max-w-3xl space-y-3 rounded-2xl border border-white/10 bg-onyx-950 p-4 text-sm">
      {title || tools ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          {title ? <h3 className="prose-text min-w-0 flex-1 basis-40 text-base font-semibold">{title}</h3> : null}
          {tools}
        </div>
      ) : null}
      {children}
    </article>
  );
}
