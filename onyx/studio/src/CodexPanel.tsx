import { useCallback, useState } from "react";
import { Agent, api, forAgent } from "./api";
import { Changed, Status, Tests, useProjectActions } from "./codex";
import { CodexFiles } from "./CodexFiles";
import { DiffView } from "./DiffView";
import { count } from "./format";
import { Icon } from "./icons";
import { ErrorNote, Labeled, Loading, Panel, PanelHead, Spinner, Tag, useAction, useLoad } from "./ui";

const CHANGE: Array<[RegExp, string]> = [
  [/\?|A/, "нов"],
  [/D/, "изтрит"],
  [/R/, "преименуван"],
  [/M/, "променен"],
];
const changeLabel = (code = "") => CHANGE.find(([pattern]) => pattern.test(code))?.[1] || "променен";

export default function CodexPanel({ agent }: { agent: Agent }) {
  const [version, setVersion] = useState(0);
  const [notice, setNotice] = useState("");
  const [choosing, setChoosing] = useState(false);
  const { busy, error, setError, run } = useAction();
  const { act, waiting, decide } = useProjectActions(agent.id);
  const load = useCallback(() => api<Status>(forAgent("/api/codex/status", agent.id)), [agent.id]);
  const { data, error: loadError, loading, reload } = useLoad(load);

  const refresh = async () => {
    setVersion((current) => current + 1);
    await reload();
  };
  const start = (key: string, work: () => Promise<unknown>) => {
    setNotice("");
    return run(key, work);
  };

  if (loading && !data) return <Loading label="Зареждане на проекта…" />;
  const repo = data?.repo || "";

  return (
    <Panel>
      <PanelHead title="Codex" hint="Работа по проект с код: файлове, промени и тестове. Всичко остава на твоя сървър.">
        <button type="button" className="btn-soft" onClick={() => void refresh()} disabled={Boolean(busy) || loading}>
          <Icon name="refresh" className="h-4 w-4" />
          Обнови
        </button>
      </PanelHead>
      <ErrorNote message={loadError} onRetry={() => void reload()} />
      {/* On a phone the button that was pressed is far below, so the answer follows the eye. */}
      <div className="sticky top-0 z-10 space-y-2 empty:hidden">
        <ErrorNote message={error} onClose={() => setError("")} />
        {notice ? (
          <p role="status" className="rounded-xl border border-emerald-400/30 bg-emerald-950 px-3 py-2 text-sm text-emerald-200">
            {notice}
          </p>
        ) : null}
        {waiting ? (
          <section role="alert" className="card space-y-3 border-amber-400/40 shadow-xl">
            <p className="text-sm">
              <span className="font-medium">Чака твоето одобрение: </span>
              <span className="prose-text break-words">{waiting.label}</span>
            </p>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn-primary" disabled={Boolean(busy)} onClick={() => void start("approve", () => decide("approve"))}>
                {busy === "approve" ? <Spinner /> : null}
                Одобри и изпълни
              </button>
              <button type="button" className="btn-soft" disabled={Boolean(busy)} onClick={() => void start("deny", () => decide("deny"))}>
                Откажи
              </button>
            </div>
          </section>
        ) : null}
      </div>

      {repo && data ? (
        <section className="card space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="min-w-0 break-all font-medium">{repo}</h3>
            <Tag tone={data.clean ? "good" : "warn"}>
              {data.clean ? "всичко е записано" : count(data.changed_files?.length || 0, "незаписан файл", "незаписани файла")}
            </Tag>
            {data.tests ? <Tag tone={data.tests.passed ? "good" : "bad"}>{data.tests.passed ? "тестовете минават" : "тестовете не минават"}</Tag> : null}
          </div>
          {data.model?.fallback && data.model.reason ? <p className="hint">{data.model.reason}</p> : null}
          <Branches
            key={`${repo}/${data.branch}`}
            data={data}
            busy={Boolean(busy)}
            onSwitch={(branch, create) => start("branch", () => act("branch", { branch, create, repo }, `Преминаване към клон ${branch}`, refresh))}
          />
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="btn-primary"
              disabled={Boolean(busy)}
              onClick={() => void start("tests", () => act("tests", { suite: "auto", repo }, "Пускане на тестовете", refresh))}
            >
              {busy === "tests" ? <Spinner /> : null}
              Пусни тестовете
            </button>
            <button type="button" className="btn-soft" onClick={() => setChoosing(!choosing)} aria-expanded={choosing}>
              Друг проект
            </button>
          </div>
        </section>
      ) : null}

      {!repo || choosing ? (
        <Projects
          current={repo}
          repos={data?.repos || []}
          busy={busy}
          onOpen={(body, label) =>
            start("open", () =>
              act("open", body, label, async () => {
                setChoosing(false);
                await refresh();
              }),
            )
          }
        />
      ) : null}

      {repo && data ? (
        <>
          <CodexFiles key={repo} agent={agent} repo={repo} version={version} act={act} onChanged={refresh} />
          <Changes
            files={data.changed_files || []}
            diff={data.diff || ""}
            busy={busy}
            onSave={(message) =>
              start("commit", () =>
                act("commit", { message, repo }, `Записване на промените: ${message}`, async () => {
                  setNotice("Промените са записани.");
                  await refresh();
                }),
              )
            }
            onDrop={() =>
              start("reset", () =>
                act("reset", { repo }, "Махане на незаписаните промени. Файловете се връщат, както бяха при последния запис, а новите се изтриват.", async () => {
                  setNotice("Незаписаните промени са махнати.");
                  await refresh();
                }),
              )
            }
          />
          <TestResults tests={data.tests || null} />
          {data.log?.length ? (
            <section className="card space-y-3">
              <h3 className="font-medium">История</h3>
              <ul className="space-y-2">
                {data.log.map((row) => (
                  <li key={row.commit} className="row">
                    <p className="prose-text text-sm">{row.message}</p>
                    <p className="hint text-xs">{row.date}</p>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </>
      ) : null}
    </Panel>
  );
}

type OpenProps = { current: string; repos: string[]; busy: string; onOpen: (body: Record<string, unknown>, label: string) => Promise<unknown> };

function Projects({ current, repos, busy, onOpen }: OpenProps) {
  const [name, setName] = useState("");
  const [source, setSource] = useState("");
  const others = repos.filter((item) => item !== current);
  return (
    <section className="card space-y-4">
      <div>
        <h3 className="font-medium">{current ? "Друг проект" : "Отвори проект"}</h3>
        <p className="hint">Проектът се пази само за този агент.</p>
      </div>
      {others.length ? (
        <ul className="flex flex-wrap gap-2" aria-label="Твоите проекти">
          {others.map((item) => (
            <li key={item} className="min-w-0">
              <button type="button" className="btn-soft max-w-full" disabled={Boolean(busy)} onClick={() => void onOpen({ name: item }, `Отваряне на ${item}`)}>
                <Icon name="folder" className="h-4 w-4 shrink-0" />
                <span className="truncate">{item}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <form
        className="space-y-3"
        onSubmit={(event) => {
          event.preventDefault();
          const from = source.trim();
          void onOpen({ ...(name.trim() ? { name: name.trim() } : {}), ...(from ? { source: from } : {}) }, from ? `Изтегляне на ${from}` : `Нов проект ${name.trim()}`);
        }}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Labeled label="Адрес за изтегляне" hint="Публичен адрес, който започва с https://. За празен проект остави полето празно.">
            {(id) => (
              <input id={id} type="url" pattern="https://.+" className="field" value={source} onChange={(event) => setSource(event.target.value)} autoCapitalize="none" autoCorrect="off" />
            )}
          </Labeled>
          <Labeled label="Име на проекта" hint="Букви, цифри, точка и тире.">
            {(id) => (
              <input id={id} className="field" value={name} onChange={(event) => setName(event.target.value)} required={!source.trim()} autoCapitalize="none" autoCorrect="off" />
            )}
          </Labeled>
        </div>
        <button type="submit" className="btn-primary" disabled={Boolean(busy) || !(name.trim() || source.trim())}>
          {busy === "open" ? <Spinner /> : null}
          {source.trim() ? "Изтегли проекта" : "Създай проекта"}
        </button>
      </form>
    </section>
  );
}

type BranchProps = { data: Status; busy: boolean; onSwitch: (branch: string, create: boolean) => Promise<unknown> };

function Branches({ data, busy, onSwitch }: BranchProps) {
  const [fresh, setFresh] = useState<string | null>(null);
  const branch = data.branch || "";
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-0 flex-1 basis-48">
          <Labeled label="Клон">
            {(id) => (
              <select id={id} className="field" value={branch} disabled={busy} onChange={(event) => void onSwitch(event.target.value, false)}>
                {[...new Set([branch, ...(data.branches || [])])].filter(Boolean).map((item) => (
                  <option key={item}>{item}</option>
                ))}
              </select>
            )}
          </Labeled>
        </div>
        <button type="button" className="btn-quiet" onClick={() => setFresh(fresh === null ? "" : null)} aria-expanded={fresh !== null}>
          <Icon name="plus" className="h-4 w-4" />
          Нов клон
        </button>
      </div>
      {fresh !== null ? (
        <form
          className="flex flex-col gap-2 sm:flex-row"
          onSubmit={(event) => {
            event.preventDefault();
            void onSwitch(fresh.trim(), true);
          }}
        >
          <input className="field" value={fresh} onChange={(event) => setFresh(event.target.value)} placeholder="Име на новия клон" aria-label="Име на новия клон" autoCapitalize="none" autoCorrect="off" />
          <button type="submit" className="btn-soft" disabled={busy || !fresh.trim()}>
            Създай клона
          </button>
        </form>
      ) : null}
    </div>
  );
}

type ChangesProps = { files: Changed[]; diff: string; busy: string; onSave: (message: string) => Promise<unknown>; onDrop: () => Promise<unknown> };

function Changes({ files, diff, busy, onSave, onDrop }: ChangesProps) {
  const [message, setMessage] = useState("");
  if (!files.length) {
    return (
      <section className="card space-y-1">
        <h3 className="font-medium">Промени</h3>
        <p className="hint">Няма незаписани промени.</p>
      </section>
    );
  }
  return (
    <section className="card space-y-3">
      <h3 className="font-medium">Промени</h3>
      <ul className="space-y-2">
        {files.map((file) => (
          <li key={file.path} className="row flex min-w-0 items-center justify-between gap-2">
            <span className="min-w-0 break-all text-sm">{file.path}</span>
            <Tag tone="warn">{changeLabel(file.code)}</Tag>
          </li>
        ))}
      </ul>
      <DiffView diff={diff} />
      <form
        className="space-y-3"
        onSubmit={async (event) => {
          event.preventDefault();
          if (await onSave(message.trim())) setMessage("");
        }}
      >
        <Labeled label="Какво е променено">
          {(id) => <input id={id} className="field" value={message} onChange={(event) => setMessage(event.target.value)} placeholder="Например: поправен сбор" />}
        </Labeled>
        <div className="flex flex-wrap gap-2">
          <button type="submit" className="btn-primary" disabled={Boolean(busy) || !message.trim()}>
            {busy === "commit" ? <Spinner /> : null}
            Запиши промените
          </button>
          <button type="button" className="btn-quiet text-rose-200" disabled={Boolean(busy)} onClick={() => void onDrop()}>
            Откажи се от промените
          </button>
        </div>
      </form>
    </section>
  );
}

function TestResults({ tests }: { tests: Tests }) {
  return (
    <section className="card space-y-3">
      <h3 className="font-medium">Тестове</h3>
      {tests?.results?.length ? (
        <ul className="space-y-2">
          {tests.results.map((row) => (
            <li key={row.name} className="row space-y-2">
              <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                <span className="prose-text min-w-0 text-sm">{row.summary || row.name}</span>
                <Tag tone={row.passed ? "good" : "bad"}>{row.passed ? "минават" : "не минават"}</Tag>
              </div>
              {row.errors?.length ? (
                <pre tabIndex={0} className="max-h-48 overflow-auto rounded-lg bg-onyx-950 p-2 text-xs leading-5 text-rose-200">
                  {row.errors.join("\n")}
                </pre>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="hint">{tests?.summary || "Още няма пуснати тестове."}</p>
      )}
    </section>
  );
}
