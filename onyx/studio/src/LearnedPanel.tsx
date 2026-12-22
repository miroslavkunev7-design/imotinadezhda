import { FormEvent, useEffect, useId, useMemo, useState } from "react";
import { Agent } from "./api";
import { confidence, count, domainOf, formatDate, safeUrl, sourceNote } from "./format";
import { Icon } from "./icons";
import {
  addTeaching,
  deleteLearned,
  deleteTeaching,
  Learned,
  Learning,
  loadLearned,
  loadTeachings,
  refreshLearned,
  research,
  Teaching,
  useLearning,
} from "./learning";
import { Confirm, Empty, ErrorNote, Labeled, Loading, Spinner, Tag, useAction } from "./ui";

const FILTER_FROM = 7;

function matches(filter: string, ...texts: Array<string | null | undefined>) {
  const words = filter.toLowerCase().split(/\s+/).filter(Boolean);
  const haystack = texts.filter(Boolean).join(" ").toLowerCase();
  return words.every((word) => haystack.includes(word));
}

function Filter({ value, onChange, label }: { value: string; onChange: (next: string) => void; label: string }) {
  return (
    <input
      type="search"
      value={value}
      onChange={(event) => onChange(event.target.value)}
      aria-label={label}
      placeholder={label}
      className="field"
    />
  );
}

function History({ versions }: { versions: Array<{ version: number; text: string; date: string }> }) {
  if (!versions.length) return null;
  return (
    <details className="group text-sm">
      <summary className="inline-flex min-h-11 items-center gap-1 text-slate-400 hover:text-slate-200">
        <Icon name="right" className="h-4 w-4 transition-transform group-open:rotate-90" />
        Предишни версии ({versions.length})
      </summary>
      <ol className="space-y-2 border-l border-white/15 pb-1 pl-3">
        {[...versions].reverse().map((item) => (
          <li key={item.version}>
            <p className="text-xs text-slate-400">
              Версия {item.version}
              {item.date ? ` · до ${item.date}` : ""}
            </p>
            <p className="prose-text whitespace-pre-wrap text-slate-300">{item.text}</p>
          </li>
        ))}
      </ol>
    </details>
  );
}

function TeachingCard({ row, onDelete }: { row: Teaching; onDelete: () => void }) {
  return (
    <li className="card">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <h4 className="prose-text font-medium">{row.title}</h4>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-400">
            <Tag>версия {row.version}</Tag>
            {row.in_use === false ? <Tag tone="warn">не се прилага</Tag> : null}
            {row.shortened ? <Tag tone="warn">прилага се само началото</Tag> : null}
            {formatDate(row.updated_at || row.created_at)}
          </p>
        </div>
        <button type="button" onClick={onDelete} className="btn-icon -mr-2 -mt-2 text-slate-400 hover:text-rose-300" aria-label={`Изтрий урока „${row.title}“`}>
          <Icon name="trash" />
        </button>
      </div>
      {row.content.trim() !== row.title.trim() ? (
        <p className="prose-text mt-2 whitespace-pre-wrap text-sm text-slate-300">{row.content}</p>
      ) : null}
      <History
        versions={(row.history || []).map((item) => ({
          version: item.version,
          text: item.content,
          date: formatDate(item.archived_at),
        }))}
      />
    </li>
  );
}

function Teachings({ agent, state, headingId }: { agent: Agent; state: Learning; headingId: string }) {
  const [topic, setTopic] = useState("");
  const [rule, setRule] = useState("");
  const [filter, setFilter] = useState("");
  const [removing, setRemoving] = useState<Teaching | null>(null);
  const { busy, error, setError, run } = useAction();
  const rows = state.teachings;
  const shown = useMemo(
    () => (rows || []).filter((row) => matches(filter, row.title, row.content)),
    [rows, filter],
  );

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!topic.trim() || !rule.trim()) return;
    void run("add", async () => {
      await addTeaching(agent.id, topic.trim(), rule.trim());
      setTopic("");
      setRule("");
    });
  }

  return (
    <section aria-labelledby={headingId} className="space-y-3">
      <div>
        <h3 id={headingId} className="scroll-mt-4 text-lg font-semibold">
          Лични уроци (/teach)
        </h3>
        <p className="hint">Правила от теб. {agent.name} винаги ги спазва. Същата тема обновява стария урок.</p>
      </div>
      <form onSubmit={submit} className="card space-y-3">
        <Labeled label="Тема">
          {(id) => (
            <input
              id={id}
              value={topic}
              onChange={(event) => setTopic(event.target.value)}
              maxLength={120}
              className="field"
              placeholder="напр. Цени на имоти"
            />
          )}
        </Labeled>
        <Labeled label="Правило">
          {(id) => (
            <textarea
              id={id}
              value={rule}
              onChange={(event) => setRule(event.target.value)}
              rows={3}
              className="field resize-y"
              placeholder="напр. Винаги показвай цената и на квадратен метър."
            />
          )}
        </Labeled>
        <ErrorNote message={error} onClose={() => setError("")} />
        <button disabled={Boolean(busy) || !topic.trim() || !rule.trim()} className="btn-primary w-full sm:w-auto">
          {busy === "add" ? <Spinner /> : <Icon name="plus" />}
          Запиши урока
        </button>
      </form>

      <ErrorNote message={state.teachingsError} onRetry={() => void loadTeachings(agent.id)} />
      {rows && (filter || rows.length >= FILTER_FROM) ? <Filter value={filter} onChange={setFilter} label="Търси в уроците" /> : null}
      {!rows ? state.teachingsError ? null : <Loading /> : null}
      {rows && !rows.length ? (
        <Empty title="Още няма лични уроци">Запиши правило тук или напиши в чата „Искам да те науча на това: …“.</Empty>
      ) : null}
      {rows?.length && !shown.length ? <Empty title="Няма урок с тези думи" /> : null}
      {rows?.some((row) => row.in_use === false) ? (
        <p role="status" className="rounded-xl bg-amber-400/15 px-3 py-2 text-sm text-amber-100">
          Уроците са повече, отколкото {agent.name} може да спазва наведнъж. Прилагат се най-новите. Изтрий ненужните или ги съкрати.
        </p>
      ) : null}
      <ul className="space-y-3">
        {shown.map((row) => (
          <TeachingCard key={row.id} row={row} onDelete={() => setRemoving(row)} />
        ))}
      </ul>
      {removing ? (
        <Confirm
          title="Да изтрия ли урока?"
          confirmLabel="Изтрий урока"
          onClose={() => setRemoving(null)}
          onConfirm={async () => {
            await deleteTeaching(agent.id, removing.id);
            setRemoving(null);
          }}
        >
          <p className="prose-text">
            „{removing.title}“ ще бъде изтрит заедно с предишните си версии. {agent.name} вече няма да спазва това правило.
          </p>
        </Confirm>
      ) : null}
    </section>
  );
}

/** Who else says the same, who says something else, and how old the page is. */
function FactMarks({ fact }: { fact: NonNullable<Learned["facts"]>[number] }) {
  const agrees = [...new Set((fact.agrees || []).map(domainOf).filter(Boolean))];
  const conflicts = (fact.conflicts || []).filter((item) => domainOf(item.url));
  const from = [domainOf(fact.url), fact.published ? `страница от ${formatDate(fact.published)}` : ""].filter(Boolean).join(", ");
  return (
    <>
      {from ? <span className="block text-xs text-slate-400">{from}</span> : null}
      {agrees.length ? <span className="block text-xs text-emerald-300">Потвърждава и {agrees.join(", ")}</span> : null}
      {conflicts.map((item) => (
        <span key={item.url} className="block text-xs text-amber-200">
          Източниците се разминават: {domainOf(item.url)}
          {item.value ? ` дава ${item.value}` : ""}
        </span>
      ))}
    </>
  );
}

function LearnedCard({ row, state, agentId, onDelete }: { row: Learned; state: Learning; agentId: string; onDelete: () => void }) {
  const trust = confidence(row.confidence);
  const href = safeUrl(row.source_url);
  const refreshing = Boolean(state.refreshing[row.id]);
  const note = state.notes[row.id];
  const learnedAt = formatDate(row.learned_at);
  const verifiedAt = formatDate(row.verified_at);
  const facts = (row.facts || []).filter((fact) => fact?.text);
  return (
    <li className="card" aria-busy={refreshing}>
      <h4 className="prose-text font-medium">{row.topic || row.summary}</h4>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Tag tone={trust.tone}>
          {trust.word} · {trust.percent}%
        </Tag>
        {row.stale ? <Tag tone="warn">остаряло</Tag> : null}
        <Tag>версия {row.version}</Tag>
      </div>
      {row.topic ? <p className="prose-text mt-3 text-sm leading-relaxed text-slate-200">{row.summary}</p> : null}
      {facts.length ? (
        <ul className="mt-2 space-y-1 text-sm text-slate-300">
          {facts.map((fact, index) => (
            <li key={index} className="flex gap-2">
              <span aria-hidden="true" className="text-onyx-accent">
                •
              </span>
              <span className="prose-text min-w-0">
                {fact.text}
                <FactMarks fact={fact} />
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      <dl className="mt-3 grid gap-x-4 text-sm sm:grid-cols-[auto_1fr]">
        <dt className="text-slate-400 sm:py-2.5">Източник</dt>
        <dd className="min-w-0">
          {href ? (
            <a
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              title={row.source_title || undefined}
              className="inline-flex min-h-11 max-w-full items-center gap-1 text-[#b4c4ff] underline underline-offset-2"
            >
              <span className="truncate">{domainOf(row.source_url)}</span>
              <Icon name="external" className="h-4 w-4" />
              <span className="sr-only">(отваря се в нов прозорец)</span>
            </a>
          ) : (
            <span className="inline-flex min-h-11 items-center text-slate-400">няма адрес</span>
          )}
        </dd>
        {learnedAt ? (
          <>
            <dt className="text-slate-400">Научено</dt>
            <dd>{learnedAt}</dd>
          </>
        ) : null}
        {verifiedAt ? (
          <>
            <dt className="mt-1 text-slate-400">Проверено</dt>
            <dd className="sm:mt-1">
              {verifiedAt}
              {row.stale ? <span className="text-amber-200"> – време е за нова проверка</span> : null}
            </dd>
          </>
        ) : null}
      </dl>
      <History
        versions={(row.history || []).map((item) => ({
          version: item.version,
          text: item.summary,
          date: formatDate(item.archived_at || item.learned_at),
        }))}
      />
      <div role="status" className="text-sm">
        {refreshing ? (
          <p className="mt-2 text-slate-300">
            <Spinner label="Проверявам източника. Може да отнеме до 3 минути." />
          </p>
        ) : note ? (
          <p className="mt-2">
            <span className={{ good: "text-emerald-300", warn: "text-amber-200", bad: "text-rose-300", calm: "text-slate-300" }[note.tone]}>
              {note.text}
            </span>
          </p>
        ) : null}
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          disabled={refreshing}
          onClick={() => void refreshLearned(agentId, row.id)}
          className="btn-soft"
          aria-label={`Обнови „${row.topic}“`}
        >
          <Icon name="refresh" className="h-4 w-4" />
          Обнови
        </button>
        <button
          type="button"
          disabled={refreshing}
          onClick={onDelete}
          className="btn-quiet text-rose-300 hover:text-rose-200"
          aria-label={`Изтрий „${row.topic}“`}
        >
          <Icon name="trash" className="h-4 w-4" />
          Изтрий
        </button>
      </div>
    </li>
  );
}

function FromResearch({ agent, state, headingId }: { agent: Agent; state: Learning; headingId: string }) {
  const [query, setQuery] = useState(state.research.running ? "" : state.research.query);
  const [thorough, setThorough] = useState(Boolean(state.research.thorough));
  const [filter, setFilter] = useState("");
  const [removing, setRemoving] = useState<Learned | null>(null);
  const rows = state.learned;
  const { running, note, sources } = state.research;
  const stale = rows?.filter((row) => row.stale).length || 0;
  const shown = useMemo(
    () =>
      (rows || []).filter((row) =>
        matches(filter, row.topic, row.summary, domainOf(row.source_url), ...(row.facts || []).map((fact) => fact.text)),
      ),
    [rows, filter],
  );
  const links = sources.filter((source) => safeUrl(source.url));

  function submit(event: FormEvent) {
    event.preventDefault();
    if (query.trim().length < 3 || running) return;
    void research(agent.id, query.trim(), thorough);
    setQuery("");
  }

  return (
    <section aria-labelledby={headingId} className="space-y-3">
      <div>
        <h3 id={headingId} className="scroll-mt-4 text-lg font-semibold">
          Научено от проучвания
        </h3>
        <p className="hint">
          {rows?.length
            ? `${count(rows.length, "запис", "записа")}, всеки с източник и дата${stale ? `. За нова проверка: ${stale}` : ""}.`
            : "Проверени факти от интернет, винаги с източник и дата."}
        </p>
      </div>
      <form onSubmit={submit} className="card space-y-3">
        <Labeled label="Проучи и научи" hint={running ? undefined : "Търся в интернет, сверявам и записвам само потвърденото."}>
          {(id) => (
            <input
              id={id}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              className="field"
              placeholder="напр. Колко е данъкът при покупка на имот в София?"
              disabled={running}
            />
          )}
        </Labeled>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <button disabled={running || query.trim().length < 3} className="btn-primary w-full sm:w-auto">
            <Icon name="book" />
            Проучи
          </button>
          <label className="flex min-h-11 items-center gap-2 text-sm text-slate-200">
            <input
              type="checkbox"
              checked={thorough}
              onChange={(event) => setThorough(event.target.checked)}
              disabled={running}
              className="h-5 w-5 accent-onyx-accent"
            />
            Задълбочено: няколко търсения, до 10 минути
          </label>
        </div>
        <div role="status" className="text-sm empty:hidden">
          {running ? (
            <p className="prose-text text-slate-300">
              <Spinner label={`Проучвам „${state.research.query}“. Може да отнеме няколко минути, а ти продължавай спокойно.`} />
            </p>
          ) : null}
          {!running && note ? (
            <p className={`prose-text ${note.tone === "good" ? "text-emerald-300" : note.tone === "bad" ? "text-rose-300" : "text-amber-200"}`}>
              {note.text}
            </p>
          ) : null}
        </div>
        {!running && links.length ? (
          <ul aria-label="Прегледани страници" className="flex flex-wrap gap-x-4 text-sm">
            {links.map((source) => (
              <li key={source.url} className="min-w-0 max-w-full">
                <a
                  href={safeUrl(source.url)!}
                  target="_blank"
                  rel="noopener noreferrer"
                  title={source.title}
                  className="inline-flex min-h-11 max-w-full items-center gap-1 text-[#b4c4ff] underline-offset-2 hover:underline"
                >
                  <span className="truncate">{domainOf(source.url)}</span>
                  <Icon name="external" className="h-3.5 w-3.5" />
                </a>
                {sourceNote(source) ? <span className="ml-1 whitespace-nowrap text-xs text-slate-400">{sourceNote(source)}</span> : null}
              </li>
            ))}
          </ul>
        ) : null}
      </form>

      <ErrorNote message={state.learnedError} onRetry={() => void loadLearned(agent.id)} />
      {rows && (filter || rows.length >= FILTER_FROM) ? <Filter value={filter} onChange={setFilter} label="Търси в наученото" /> : null}
      {!rows ? state.learnedError ? null : <Loading /> : null}
      {rows && !rows.length ? (
        <Empty title="Още няма научено от проучвания">
          Когато {agent.name} проучи нещо в интернет, провереното се записва тук. Можеш и сам да зададеш тема по-горе.
        </Empty>
      ) : null}
      {rows?.length && !shown.length ? <Empty title="Няма запис с тези думи" /> : null}
      <ul className="space-y-3">
        {shown.map((row) => (
          <LearnedCard key={row.id} row={row} state={state} agentId={agent.id} onDelete={() => setRemoving(row)} />
        ))}
      </ul>
      {removing ? (
        <Confirm
          title="Да изтрия ли наученото?"
          confirmLabel="Изтрий записа"
          onClose={() => setRemoving(null)}
          onConfirm={async () => {
            await deleteLearned(agent.id, removing.id);
            setRemoving(null);
          }}
        >
          <p className="prose-text">
            „{removing.topic || removing.summary}“ ще бъде изтрито заедно с предишните си версии. При нужда {agent.name} може да го проучи отново.
          </p>
        </Confirm>
      ) : null}
    </section>
  );
}

export default function LearnedPanel({ agent }: { agent: Agent }) {
  const state = useLearning(agent.id);
  // The settings can show the same section over this screen.
  const place = useId();
  useEffect(() => {
    const load = () => {
      if (document.hidden) return;
      void loadTeachings(agent.id);
      void loadLearned(agent.id);
    };
    load();
    // Something may have been learned while the phone slept.
    document.addEventListener("visibilitychange", load);
    return () => document.removeEventListener("visibilitychange", load);
  }, [agent.id]);
  const jumps = [
    { id: `${place}teachings`, label: "Лични уроци", amount: state.teachings?.length },
    { id: `${place}learned`, label: "От проучвания", amount: state.learned?.length },
  ];
  return (
    <div className="mx-auto w-full max-w-6xl">
      {/* On a phone the second section starts far below the first one. */}
      <div role="group" aria-label="Към раздел" className="mb-4 grid grid-cols-2 gap-2 lg:hidden">
        {jumps.map((jump) => (
          <button
            key={jump.id}
            type="button"
            onClick={() => document.getElementById(jump.id)?.scrollIntoView({ block: "start", behavior: "smooth" })}
            className="btn-soft px-2"
          >
            {jump.label}
            {jump.amount === undefined ? null : <span className="tabular-nums text-slate-400">{jump.amount}</span>}
          </button>
        ))}
      </div>
      <div className="grid items-start gap-8 lg:grid-cols-2">
        <Teachings agent={agent} state={state} headingId={jumps[0].id} />
        <FromResearch agent={agent} state={state} headingId={jumps[1].id} />
      </div>
    </div>
  );
}
