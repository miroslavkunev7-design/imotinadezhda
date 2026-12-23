import { memo, useState } from "react";
import { Agent, errorText } from "./api";
import { stopSpeech, unlockAudio, useSpeech } from "./audio";
import { speakLine } from "./chat";
import { FileCard, ProposalCard } from "./ChatCards";
import { ChatLine, LearnedNote, replaceCard } from "./chatState";
import { domainOf, safeUrl, sourceNote, toolLabel } from "./format";
import { Icon } from "./icons";
import { mediaWords } from "./media";
import { RichText } from "./RichText";
import { ErrorNote, Spinner } from "./ui";
import VisualCard from "./VisualCard";
import Module5Surface from "./Module5Surface";
import VisionCard from "./VisionCard";
import { useSurface } from "./surface";
import type { SurfaceRecord } from "./DynamicUIRenderer";

type Props = {
  line: ChatLine;
  agent: Agent;
  canRetry: boolean;
  onRetry: (line: ChatLine) => void;
  onContinue: () => void;
  onOpenLearned: () => void;
};

const STEPS: Array<[string, string]> = [
  ["plan", "План"],
  ["act", "Чернова"],
  ["reflect", "След проверка"],
];

function Details({ line }: { line: ChatLine }) {
  const steps = STEPS.flatMap(([key, label]) => {
    const value = line.reasoning?.[key];
    // Lines with TOOL_CALL are machine instructions, not an explanation for a person.
    const text = typeof value === "string" ? value.replace(/^.*TOOL_CALL.*$/gm, "").trim() : "";
    return text ? [{ label, text }] : [];
  });
  if (!steps.length && !line.tools?.length) return null;
  return (
    <details className="group text-sm text-slate-400 open:w-full">
      <summary className="inline-flex min-h-11 items-center gap-1 hover:text-slate-200">
        <Icon name="right" className="h-4 w-4 transition-transform group-open:rotate-90" />
        Как стигнах до отговора
      </summary>
      <div className="prose-text space-y-3 border-l border-white/15 pb-2 pl-3">
        {line.tools?.length ? <p>Използвано: {line.tools.map((name) => toolLabel(name).toLowerCase()).join(", ")}.</p> : null}
        {steps.map((step) => (
          <div key={step.label}>
            <p className="font-medium text-slate-300">{step.label}</p>
            <p className="max-h-72 overflow-y-auto whitespace-pre-wrap">{step.text}</p>
          </div>
        ))}
      </div>
    </details>
  );
}

function Sources({ line }: { line: ChatLine }) {
  const links = (line.sources || []).flatMap((source) => {
    const href = safeUrl(source.url);
    return href ? [{ href, title: source.title, domain: domainOf(source.url), note: sourceNote(source) }] : [];
  });
  const unique = links.filter((link, index) => links.findIndex((other) => other.href === link.href) === index);
  if (!unique.length) return null;
  return (
    <nav aria-label="Източници" className="mt-2 border-t border-white/10 pt-1">
      <ul className="flex flex-wrap items-center gap-x-4 text-sm">
        <li className="text-slate-400">Източници:</li>
        {unique.map((link) => (
          <li key={link.href} className="min-w-0 max-w-full">
            <a
              href={link.href}
              target="_blank"
              rel="noopener noreferrer"
              title={link.title || link.domain}
              className="inline-flex min-h-11 max-w-full items-center gap-1 text-[#b4c4ff] underline-offset-2 hover:underline"
            >
              <span className="truncate">{link.domain}</span>
              <Icon name="external" className="h-3.5 w-3.5" />
            </a>
            {link.note ? <span className="ml-1 whitespace-nowrap text-xs text-slate-400">{link.note}</span> : null}
          </li>
        ))}
      </ul>
    </nav>
  );
}

function learnedText(notes: LearnedNote[]): string {
  const verb = notes.every((note) => note.action === "confirmed")
    ? "Потвърдих наученото"
    : notes.every((note) => note.action === "updated")
      ? "Обнових наученото"
      : "Научих";
  const rest = notes.length > 2 ? ` и още ${notes.length - 2}` : "";
  return `${verb}: ${notes
    .slice(0, 2)
    .map((note) => note.topic)
    .join("; ")}${rest}`;
}

function SpeakButton({ line, agentId }: { line: ChatLine; agentId: string }) {
  const phase = useSpeech(line.id);
  const [error, setError] = useState("");
  return (
    <>
      <button
        type="button"
        onClick={() => {
          unlockAudio();
          setError("");
          if (phase === "idle") speakLine(line, agentId).catch((err) => setError(errorText(err)));
          else stopSpeech();
        }}
        className="btn-quiet -ml-3 text-slate-400"
      >
        {phase === "loading" ? <Spinner /> : <Icon name={phase === "playing" ? "stop" : "volume"} className="h-4 w-4" />}
        {phase === "idle" ? "Прочети на глас" : "Спри четенето"}
      </button>
      <ErrorNote message={error} onClose={() => setError("")} className="w-full" />
    </>
  );
}

/** The draft an answer has written or changed, one press away. */
function DraftLink({ canvas }: { canvas: SurfaceRecord }) {
  const { openDraft } = useSurface();
  const draft = (canvas.document || {}) as { id?: string; title?: string; version?: number };
  const title = String(draft.title || canvas.title || "Без заглавие");
  if (!draft.id) return <p className="hint mt-2">Чернова: „{title}“</p>;
  return (
    <button type="button" onClick={() => openDraft(draft.id!)} className="btn-soft mt-2 max-w-full">
      <Icon name="file" className="h-4 w-4" />
      <span className="truncate">Отвори черновата „{title}“</span>
    </button>
  );
}

const progress = (status?: string) => `${(status || "Мисля").replace(/[.…]+$/, "")}…`;

export const ChatMessage = memo(function ChatMessage({ line, agent, canRetry, onRetry, onContinue, onOpenLearned }: Props) {
  if (line.role === "user") {
    const media = mediaWords(line.text);
    const words = media ? media.words : line.text;
    return (
      <article aria-label="Ти" className="ml-auto w-fit max-w-[88%] rounded-2xl rounded-br-md bg-onyx-700 px-4 py-3 md:max-w-[75%]">
        {media ? (
          <p className="flex min-w-0 items-center gap-2 text-sm text-slate-300">
            <Icon name={media.icon} className="h-4 w-4 text-onyx-accent" />
            <span className="prose-text min-w-0">{media.file ? `${media.label}: ${media.file}` : media.label}</span>
          </p>
        ) : null}
        {words ? <p className={`prose-text whitespace-pre-wrap text-[15px] leading-relaxed ${media ? "mt-1" : ""}`}>{words}</p> : null}
      </article>
    );
  }
  const finished = !line.pending;
  const wide = line.card || line.surface || line.canvas || line.vision || line.files?.length ? "w-full" : "w-fit";
  return (
    <article aria-label={agent.name} className={`${wide} min-w-0 max-w-full rounded-2xl rounded-bl-md bg-onyx-800 px-4 py-3`}>
      {line.text ? <RichText text={line.text} /> : null}
      {line.pending && (line.status || !line.text) ? (
        <p className={`text-sm text-slate-400 ${line.text ? "mt-2" : ""}`}>
          <Spinner label={progress(line.status)} />
        </p>
      ) : null}
      {line.levelNote && line.text ? <p className="hint mt-2">{line.levelNote}</p> : null}
      {line.stopped ? <p className="hint mt-1">Спряно от теб.</p> : null}
      {line.unanswered || (line.interrupted && !line.error) ? (
        <div className={`flex flex-wrap items-center gap-x-4 gap-y-2 ${line.text ? "mt-2" : ""}`}>
          <p className="hint">{line.unanswered ? "Този въпрос остана без отговор." : "Отговорът прекъсна дотук."}</p>
          {canRetry && line.question ? (
            <button type="button" onClick={() => onRetry(line)} className="btn-soft">
              <Icon name="refresh" className="h-4 w-4" />
              Попитай пак
            </button>
          ) : null}
        </div>
      ) : null}
      <ErrorNote
        message={line.error || ""}
        onRetry={canRetry && line.question ? () => onRetry(line) : undefined}
        className={line.text ? "mt-2" : ""}
      />
      {line.card ? <VisualCard card={line.card} agentId={agent.id} onChange={(card) => replaceCard(agent.id, card)} /> : null}
      {line.surface ? <Module5Surface spec={line.surface} /> : null}
      {line.vision ? <VisionCard result={line.vision} agentId={agent.id} brief={Boolean(line.text)} /> : null}
      {line.canvas ? <DraftLink canvas={line.canvas} /> : null}
      {line.files?.map((file) => <FileCard key={file.name} file={file} line={line} agentId={agent.id} />)}
      {line.proposal ? <ProposalCard line={line} agentId={agent.id} onContinue={onContinue} /> : null}
      <Sources line={line} />
      {line.taught || line.learned?.length ? (
        <button
          type="button"
          onClick={onOpenLearned}
          className="mt-1 inline-flex min-h-11 max-w-full items-center gap-2 text-left text-sm text-emerald-300/90 underline-offset-2 hover:underline"
        >
          <Icon name="book" className="h-4 w-4" />
          <span className="prose-text min-w-0">
            {line.learned?.length ? learnedText(line.learned) : "Урокът е записан. Виж всички"}
          </span>
        </button>
      ) : null}
      {finished && line.status ? (
        <p className="mt-2 text-sm text-slate-400">
          <Spinner label={progress(line.status)} />
        </p>
      ) : null}
      {finished && line.text ? (
        <div className="mt-1 flex flex-wrap items-center gap-x-4">
          <SpeakButton line={line} agentId={agent.id} />
          <Details line={line} />
        </div>
      ) : null}
    </article>
  );
});
