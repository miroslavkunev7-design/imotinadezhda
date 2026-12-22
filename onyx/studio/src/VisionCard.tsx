import { ReactNode, useEffect, useState } from "react";
import { apiBlob, forAgent } from "./api";
import { VisionRecord } from "./chatState";
import { Icon } from "./icons";
import { clock } from "./media";
import { Spinner, Tag } from "./ui";

function Thumb({ path, agentId, alt, wide = false }: { path: string; agentId: string; alt: string; wide?: boolean }) {
  const [url, setUrl] = useState("");
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let created = "";
    let active = true;
    setFailed(false);
    apiBlob(forAgent(`/api/files/download?path=${encodeURIComponent(path)}`, agentId))
      .then((blob) => {
        if (!active) return;
        created = URL.createObjectURL(blob);
        setUrl(created);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
      if (created) URL.revokeObjectURL(created);
    };
  }, [path, agentId]);
  if (!url) {
    return (
      <div className={`grid shrink-0 place-items-center rounded-lg bg-onyx-800 text-xs text-slate-400 ${wide ? "h-40 w-full" : "h-24 w-full"}`}>
        {failed ? "Снимката не се зареди" : <Spinner />}
      </div>
    );
  }
  return <img src={url} alt={alt} className={`w-full rounded-lg ${wide ? "max-h-64 bg-onyx-950 object-contain" : "h-24 object-cover"}`} />;
}

const MODES: Record<string, string> = {
  describe: "Описание",
  objects: "Предмети",
  ocr_extract: "Надписи",
  real_estate_inspect: "Имот",
  car_damage_inspect: "Щети по кола",
  screen: "Екран",
};
const KINDS: Record<number, string> = { 38: "Снимка", 39: "Прочетен текст", 40: "Видео", 41: "Екран" };

const plain = (value: unknown): string => {
  if (typeof value === "string" || typeof value === "number") return String(value).trim();
  if (!value || typeof value !== "object") return "";
  return Object.values(value)
    .map((item) => (typeof item === "string" || typeof item === "number" ? String(item).trim() : ""))
    .filter(Boolean)
    .join(", ");
};
const listOf = (value: unknown): string[] => (Array.isArray(value) ? value.map(plain).filter(Boolean) : []);
const rowsOf = (value: unknown): Array<Record<string, unknown>> =>
  Array.isArray(value) ? value.filter((row): row is Record<string, unknown> => Boolean(row) && typeof row === "object") : [];
const join = (...parts: unknown[]) => parts.map(plain).filter(Boolean).join(", ");

/** The finding of each kind of look, in the words and in the order a person would tell it. */
function sections(result: VisionRecord): Array<{ title: string; items: string[] }> {
  const found = result.findings || {};
  const objects = rowsOf(found.objects).map((row) => `${plain(row.name)}: ${join(row.count || 1, row.where)}`);
  const damages = rowsOf(found.damages).map((row) => `${plain(row.part)}: ${join(row.severity || "без оценка", row.note)}`);
  return [
    { title: "Предмети", items: objects },
    { title: "Щети", items: damages },
    { title: "Състояние", items: listOf([found.condition]) },
    { title: "Място", items: listOf([found.setting]) },
    { title: "Помещения", items: listOf(found.rooms) },
    { title: "Предимства", items: listOf(found.features) },
    { title: "Забележки", items: listOf(found.issues) },
    { title: "Подробности", items: listOf(found.details) },
    { title: "Бутони", items: listOf(result.buttons) },
    { title: "Полета за попълване", items: listOf(result.forms) },
    { title: "Грешки на екрана", items: listOf(result.errors) },
    { title: "Цени", items: listOf(result.prices) },
    { title: "Следващи стъпки", items: listOf(result.next_steps || found.next_steps) },
  ].filter((section) => section.items.length);
}

const Words = ({ children }: { children: ReactNode }) => <p className="prose-text whitespace-pre-wrap text-sm text-slate-200">{children}</p>;

/** What was looked at. In the chat the words are already in the message, so `brief` shows only the pictures. */
export default function VisionCard({ result, agentId, title, brief = false }: { result: VisionRecord; agentId: string; title?: string; brief?: boolean }) {
  const frames = (result.frames || []).filter((frame) => frame.path);
  const name = title || KINDS[result.capability || 38] || "Находки";
  const mode = MODES[result.mode || ""];
  const safe = result.findings?.safe_to_drive;
  if (brief && !frames.length && !result.thumbnail) return null;
  return (
    <section aria-label={name} className="mt-3 w-full min-w-0 space-y-3 overflow-hidden rounded-2xl border border-white/10 bg-onyx-900 p-3">
      <p className="flex min-w-0 flex-wrap items-center gap-2 text-sm font-medium">
        <Icon name={result.capability === 40 ? "video" : "eye"} className="h-4 w-4 text-onyx-accent" />
        <span className="min-w-0 truncate">{name}</span>
        {mode && mode !== name ? <Tag>{mode}</Tag> : null}
        {result.duration ? <Tag>{clock(result.duration)} мин.</Tag> : null}
        {typeof safe === "boolean" ? <Tag tone={safe ? "good" : "bad"}>{safe ? "Може да се кара" : "Не изглежда безопасна"}</Tag> : null}
      </p>
      {frames.length ? (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3" aria-label="Кадри от видеото">
          {frames.map((frame, index) => (
            <li key={`${frame.path}-${index}`} className="min-w-0">
              <Thumb path={frame.path!} agentId={agentId} alt={frame.summary || `Кадър ${index + 1}`} />
              <p className="prose-text mt-1 text-xs text-slate-300">
                <span className="mr-1 tabular-nums text-slate-400">{clock(frame.t)}</span>
                {frame.summary}
              </p>
            </li>
          ))}
        </ul>
      ) : result.thumbnail ? (
        <Thumb path={result.thumbnail} agentId={agentId} alt="Разгледаната снимка" wide />
      ) : null}
      {brief ? null : (
        <>
          {result.answer ? <Words>{result.answer}</Words> : null}
          {result.summary && result.capability !== 39 ? <Words>{result.summary}</Words> : null}
          {result.capability === 39 ? <Words>{result.text || result.summary}</Words> : null}
          {sections(result).map((section) => (
            <div key={section.title} className="text-sm">
              <p className="font-medium text-slate-300">{section.title}</p>
              <ul className="mt-1 list-disc space-y-1 pl-5 text-slate-200">
                {section.items.map((item, index) => (
                  <li key={index} className="prose-text">
                    {item}
                  </li>
                ))}
              </ul>
            </div>
          ))}
          {result.transcript ? <Words>Казано във видеото: {result.transcript}</Words> : null}
          {[result.note, result.why, ...(result.notes || [])].filter(Boolean).map((note) => (
            <p key={note} className="hint">
              {note}
            </p>
          ))}
        </>
      )}
    </section>
  );
}
