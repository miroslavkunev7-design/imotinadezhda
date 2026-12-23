import { useCallback, useState } from "react";
import { Agent, api, forAgent, send } from "./api";
import { formatDateTime } from "./format";
import { Conflict, CONFLICT_RULES, INTERVALS, Note, PLANNED, Side, SyncResult, SyncState, SyncStatus, waits } from "./integrations";
import { Confirm, Empty, ErrorNote, Labeled, Loading, Modal, Spinner, Tag, useAction, useLoad } from "./ui";

/** „2027-01-05T10:00:00+02:00“ becomes what the time field of the browser takes, in the hours of the person. */
function forInput(value?: string): string {
  if (!value) return "";
  const moment = new Date(value);
  if (Number.isNaN(moment.getTime())) return "";
  return new Date(moment.getTime() - moment.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

function when(side: { start?: string; end?: string }): string {
  if (!side.start) return "";
  return side.start.length === 10 ? side.start.split("-").reverse().join(".") : formatDateTime(side.start);
}

function OneSide({ title, side, action, busy, onPick }: { title: string; side: Side; action: string; busy: boolean; onPick: () => void }) {
  return (
    <div className="flex min-w-0 flex-col gap-2 rounded-lg bg-onyx-950 p-3 text-sm">
      <p className="text-xs text-slate-400">
        {title}
        {side.updated_at ? ` · ${formatDateTime(side.updated_at)}` : ""}
      </p>
      {side.deleted ? (
        <p className="flex-1 text-rose-300">Изтрито е.</p>
      ) : (
        <div className="flex-1 space-y-1">
          <p className="prose-text font-medium">{side.title}</p>
          {when(side) ? <p className="text-slate-300">{when(side)}</p> : null}
          {side.location ? <p className="text-slate-300">{side.location}</p> : null}
          <p className="prose-text max-h-48 overflow-y-auto whitespace-pre-wrap text-slate-300">{side.body || "Без текст"}</p>
        </div>
      )}
      <button type="button" className="btn-soft w-full" disabled={busy} onClick={onPick}>
        {action}
      </button>
    </div>
  );
}

function ConflictCard({ item, agent, onDone }: { item: Conflict; agent: Agent; onDone: () => Promise<void> }) {
  const { busy, error, run } = useAction();
  const pick = (winner: "local" | "remote") =>
    void run(winner, async () => {
      await send(`/api/sync/conflicts/${item.id}/resolve`, "POST", { winner, agent_id: agent.id });
      await onDone();
    });
  return (
    <article className="space-y-3 rounded-2xl border border-amber-300/30 bg-amber-400/10 p-3">
      <p className="text-sm">
        „{item.local.title}“ е променено и тук, и в {item.name}. Кое да остане?
      </p>
      <div className="grid gap-3 md:grid-cols-2">
        <OneSide title="Тук" side={item.local} action="Остави моето" busy={Boolean(busy)} onPick={() => pick("local")} />
        <OneSide title={item.name} side={item.remote} action="Вземи отсрещното" busy={Boolean(busy)} onPick={() => pick("remote")} />
      </div>
      <ErrorNote message={error} />
    </article>
  );
}

function NoteForm({ note, states, agent, onClose, onDone }: { note: Note | null; states: SyncState[]; agent: Agent; onClose: () => void; onDone: () => Promise<void> }) {
  const { busy, error, run } = useAction();
  const [title, setTitle] = useState(note?.title || "");
  const [body, setBody] = useState(note?.body || "");
  const wholeDay = note?.start?.length === 10;
  const asked = wholeDay ? note?.start || "" : forInput(note?.start);
  const [start, setStart] = useState(asked);
  const [place, setPlace] = useState(note?.location || "");
  const [share, setShare] = useState<string[]>(note?.share_with || []);
  const ours = !note || note.origin === "local";
  const targets = states.filter((state) => state.two_way);
  return (
    <Modal title={note ? "Промяна на бележка" : "Нова бележка"} onClose={onClose}>
      <form
        className="space-y-3"
        onSubmit={(event) => {
          event.preventDefault();
          void run("save", async () => {
            await send("/api/sync/local", "POST", {
              id: note?.id,
              title,
              body,
              kind: start ? "event" : "note",
              start: start && start !== asked ? (wholeDay ? start : new Date(start).toISOString()) : undefined,
              location: note || place ? place : undefined,
              share_with: ours ? share : undefined,
              agent_id: agent.id,
            });
            await onDone();
            onClose();
          });
        }}
      >
        <Labeled label="Заглавие">{(id) => <input id={id} className="field" required value={title} onChange={(event) => setTitle(event.target.value)} />}</Labeled>
        <Labeled label="Текст">
          {(id) => <textarea id={id} className="field min-h-28" value={body} onChange={(event) => setBody(event.target.value)} />}
        </Labeled>
        <div className="grid gap-3 sm:grid-cols-2">
          <Labeled label={asked ? "Кога" : "Кога, ако е среща (по желание)"}>
            {(id) => (
              <input
                id={id}
                type={wholeDay ? "date" : "datetime-local"}
                className="field"
                required={Boolean(asked)}
                value={start}
                onChange={(event) => setStart(event.target.value)}
              />
            )}
          </Labeled>
          <Labeled label="Място (по желание)">{(id) => <input id={id} className="field" value={place} onChange={(event) => setPlace(event.target.value)} />}</Labeled>
        </div>
        {ours && targets.length ? (
          <fieldset>
            <legend className="mb-1 text-sm font-medium">Праща се и в</legend>
            {targets.map((state) => (
              <label key={state.provider} className="flex min-h-11 items-center gap-3 text-sm">
                <input
                  type="checkbox"
                  className="h-5 w-5 accent-onyx-accent"
                  checked={share.includes(state.provider)}
                  onChange={(event) => setShare((current) => (event.target.checked ? [...current, state.provider] : current.filter((name) => name !== state.provider)))}
                />
                {state.name}
              </label>
            ))}
            <p className="hint">Без отметка бележката остава само тук.</p>
          </fieldset>
        ) : null}
        {!ours ? <p className="hint">Дойде от {note?.origin_name}. Промяната ще отиде само там, при следващата синхронизация.</p> : null}
        <ErrorNote message={error} />
        <button type="submit" className="btn-primary" disabled={Boolean(busy)}>
          {busy ? <Spinner /> : null}
          Запази
        </button>
      </form>
    </Modal>
  );
}

function ServiceSync({ state, agent, choices, onDone }: { state: SyncState; agent: Agent; choices: number; onDone: () => Promise<void> }) {
  const { busy, error, setError, run } = useAction();
  const [result, setResult] = useState<SyncResult | null>(null);
  const [waiting, setWaiting] = useState("");
  const keep = (key: string, change: Record<string, unknown>) =>
    void run(key, async () => {
      await send("/api/sync/config", "PUT", { provider: state.provider, agent_id: agent.id, ...change });
      await onDone();
    });
  const sync = (dryRun: boolean) => {
    setResult(null);
    setWaiting("");
    void run(dryRun ? "preview" : "sync", async () => {
      const data = await send<SyncResult>("/api/sync/run", "POST", { provider: state.provider, dry_run: dryRun, agent_id: agent.id });
      const asks = waits(data);
      if (asks) setWaiting(asks);
      else setResult({ ...data, dry_run: dryRun });
      await onDone();
    });
  };
  // Once every choice is made, the list that asked for it is an old one.
  const shown = result && (result.dry_run || choices || !result.planned?.some((item) => item.op === "conflict")) ? result : null;
  const seconds = state.schedule_seconds || 0;
  const intervals = INTERVALS.some((item) => item.seconds === seconds) ? INTERVALS : [...INTERVALS, { seconds, label: `На ${Math.round(seconds / 60)} минути` }];
  return (
    <article className="card space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="font-medium">{state.name}</h3>
          <p className="hint">
            {state.last_sync_at ? `Последно: ${formatDateTime(state.last_sync_at)}` : "Още не е синхронизирано"}
            {state.two_way ? "" : " · само чете оттам"}
          </p>
        </div>
        {seconds ? <Tag tone="good">върви само</Tag> : null}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Labeled label="Колко често">
          {(id) => (
            <select id={id} className="field" value={seconds} disabled={Boolean(busy)} onChange={(event) => keep("interval", { schedule_seconds: Number(event.target.value) })}>
              {intervals.map((item) => (
                <option key={item.seconds} value={item.seconds}>
                  {item.label}
                </option>
              ))}
            </select>
          )}
        </Labeled>
        {state.two_way ? (
          <Labeled label="Ако е променено и на двете места">
            {(id) => (
              <select id={id} className="field" value={state.policy} disabled={Boolean(busy)} onChange={(event) => keep("policy", { policy: event.target.value })}>
                {CONFLICT_RULES.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.label}
                  </option>
                ))}
              </select>
            )}
          </Labeled>
        ) : null}
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-primary" disabled={Boolean(busy)} onClick={() => sync(false)}>
          {busy === "sync" ? <Spinner /> : null}
          Синхронизирай сега
        </button>
        <button type="button" className="btn-soft" disabled={Boolean(busy)} onClick={() => sync(true)}>
          {busy === "preview" ? <Spinner /> : null}
          Покажи какво ще се промени
        </button>
      </div>
      <ErrorNote message={error} onClose={() => setError("")} />
      {waiting ? (
        <p role="status" className="text-sm text-amber-200">
          {waiting}
        </p>
      ) : null}
      {shown ? (
        <div className="space-y-2">
          <p role="status" className="text-sm text-emerald-300">
            {shown.message}
          </p>
          {(shown.planned || []).length ? (
            <ul className="max-h-80 space-y-2 overflow-y-auto">
              {(shown.planned || []).map((item, index) => (
                <li key={`${item.op}-${index}`} className="rounded-lg bg-onyx-950 p-3 text-sm">
                  <p className="font-medium">
                    {PLANNED[item.op] || "Промяна"}: {item.title}
                  </p>
                  {item.reason ? <p className="hint">{item.reason}</p> : null}
                  {item.before ? <p className="prose-text text-slate-400">{item.op === "conflict" ? "Тук" : "Преди"}: {item.before}</p> : null}
                  {item.after ? <p className="prose-text text-slate-200">{item.op === "conflict" ? "Там" : item.before ? "След" : "Ново"}: {item.after}</p> : null}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}

export default function SyncTab({ agent, onConnect }: { agent: Agent; onConnect: () => void }) {
  const { busy, error, setError, run } = useAction();
  const load = useCallback(() => api<SyncStatus>(forAgent("/api/sync/status", agent.id)), [agent.id]);
  const list = useLoad(load);
  const [form, setForm] = useState<{ note: Note | null } | null>(null);
  const [removing, setRemoving] = useState<Note | null>(null);
  const states = list.data?.states || [];
  const notes = list.data?.local || [];
  const history = list.data?.history || [];
  const nameOf = (provider: string) => states.find((state) => state.provider === provider)?.name || "изключено приложение";

  return (
    <section className="space-y-3" aria-label="Синхронизация">
      <p className="hint">Каквото дойде от приложенията, {agent.name} го знае в разговора. Навън отива само това, което ти отбележиш.</p>
      <ErrorNote message={error} onClose={() => setError("")} />
      <ErrorNote message={list.error} onRetry={() => void list.reload()} />
      {!list.data && list.loading ? <Loading /> : null}
      {(list.data?.conflicts || []).map((item) => (
        <ConflictCard key={item.id} item={item} agent={agent} onDone={list.reload} />
      ))}
      {list.data && !states.length ? (
        <div className="space-y-3">
          <Empty title="Няма свързано приложение">Свържи поща, календар или друго, за да има какво да се синхронизира.</Empty>
          <button type="button" className="btn-primary w-full sm:w-auto" onClick={onConnect}>
            Свържи приложение
          </button>
        </div>
      ) : null}
      {states.map((state) => (
        <ServiceSync
          key={state.provider}
          state={state}
          agent={agent}
          choices={(list.data?.conflicts || []).filter((item) => item.provider === state.provider).length}
          onDone={list.reload}
        />
      ))}
      {list.data ? (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
            <h3 className="text-base font-semibold">Бележки и срещи тук ({notes.length})</h3>
            <button type="button" className="btn-soft" onClick={() => setForm({ note: null })}>
              Нова бележка
            </button>
          </div>
          {!notes.length ? <p className="hint">Още няма нищо.</p> : null}
          {notes.map((note) => (
            <article key={note.id} className="row space-y-2">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <p className="prose-text min-w-0 flex-1 font-medium">{note.title}</p>
                <Tag>{note.origin === "local" ? "оттук" : note.origin_name}</Tag>
              </div>
              {note.start || note.location ? <p className="text-sm text-slate-300">{[when(note), note.location].filter(Boolean).join(" · ")}</p> : null}
              {note.body ? <p className="prose-text line-clamp-3 whitespace-pre-wrap text-sm text-slate-300">{note.body}</p> : null}
              {note.share_with.length ? <p className="hint">Праща се и в: {note.share_with.map(nameOf).join(", ")}</p> : null}
              <div className="flex flex-wrap gap-2">
                <button type="button" className="btn-quiet" onClick={() => setForm({ note })}>
                  Промени
                </button>
                {note.versions ? (
                  <button
                    type="button"
                    className="btn-quiet"
                    disabled={Boolean(busy)}
                    onClick={() =>
                      void run(note.id, async () => {
                        await send(forAgent(`/api/sync/local/${note.id}/restore`, agent.id), "POST");
                        await list.reload();
                      })
                    }
                  >
                    Върни предишния текст
                  </button>
                ) : null}
                <button type="button" className="btn-quiet text-rose-300" onClick={() => setRemoving(note)}>
                  Махни
                </button>
              </div>
            </article>
          ))}
        </div>
      ) : null}
      {history.length ? (
        <details className="row">
          <summary className="flex min-h-11 items-center font-medium">Последни синхронизации</summary>
          <ul className="mt-2 space-y-2 text-sm">
            {history.map((item) => (
              <li key={item.id}>
                <span className="font-medium">{item.name}</span>
                <span className="text-slate-400">
                  {" "}
                  · {item.created_at ? formatDateTime(item.created_at) : ""}
                  {item.dry_run ? " · само преглед" : ""} · взети {item.summary?.pulled || 0}, изпратени {item.summary?.pushed || 0}, за избор {item.summary?.conflicts || 0}
                  {item.summary?.failed ? `, неуспешни ${item.summary.failed}` : ""}
                </span>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      {form ? <NoteForm note={form.note} states={states} agent={agent} onClose={() => setForm(null)} onDone={list.reload} /> : null}
      {removing ? (
        <Confirm
          title={`Да махна ли „${removing.title}“?`}
          confirmLabel="Махни"
          onClose={() => setRemoving(null)}
          onConfirm={async () => {
            await api(forAgent(`/api/sync/local/${removing.id}`, agent.id), { method: "DELETE" });
            await list.reload();
            setRemoving(null);
          }}
        >
          <p>
            {removing.origin === "local"
              ? removing.share_with.length
                ? "Ще изчезне и от приложението, в което е пратена, при следващата синхронизация."
                : "Бележката е само тук."
              : `Маха се само оттук. В ${removing.origin_name} остава.`}
          </p>
        </Confirm>
      ) : null}
    </section>
  );
}
