import { useCallback, useState } from "react";
import { Agent, api, forAgent, send } from "./api";
import { Empty, ErrorNote, Loading, Panel, PanelHead, Tag, useAction, useLoad } from "./ui";

type Changed = { code?: string; path?: string };
type TestRow = { name?: string; passed?: boolean; summary?: string };
type Tests = { passed?: boolean; results?: TestRow[]; errors?: string[] } | null;
type Status = {
  ok?: boolean;
  empty?: boolean;
  repo?: string | null;
  branch?: string | null;
  clean?: boolean;
  changed_files?: Changed[];
  diff?: string;
  tests?: Tests;
  model?: { model?: string; fallback?: boolean; reason?: string };
};

function DiffView({ diff }: { diff: string }) {
  if (!diff.trim()) {
    return <p className="hint">Няма незаписани промени.</p>;
  }
  return (
    <pre className="max-h-80 overflow-auto rounded-xl bg-onyx-950 p-3 text-xs leading-5 text-slate-200">
      {diff.split("\n").map((line, index) => {
        const tone = line.startsWith("+") && !line.startsWith("+++")
          ? "text-emerald-300"
          : line.startsWith("-") && !line.startsWith("---")
            ? "text-rose-300"
            : line.startsWith("@@")
              ? "text-onyx-accent"
              : "text-slate-300";
        return (
          <div key={`${index}-${line.slice(0, 24)}`} className={`whitespace-pre-wrap break-all ${tone}`}>
            {line || " "}
          </div>
        );
      })}
    </pre>
  );
}

export default function CodexPanel({ agent }: { agent: Agent }) {
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<Array<{ path: string; line: number; text: string }>>([]);
  const { busy, error, setError, run } = useAction();
  const load = useCallback(
    () => api<Status>(forAgent("/api/codex/status", agent.id)),
    [agent.id],
  );
  const { data, error: loadError, loading, reload } = useLoad(load);

  async function openRepo() {
    await run("open", async () => {
      await send(forAgent("/api/codex/open", agent.id), "POST", { name: "repo", agent_id: agent.id });
      await reload();
    });
  }

  async function runTests() {
    await run("tests", async () => {
      await send(forAgent("/api/codex/tests", agent.id), "POST", { suite: "auto", agent_id: agent.id });
      await reload();
    });
  }

  async function search() {
    const needle = query.trim();
    if (!needle) return;
    await run("search", async () => {
      const result = await send<{ matches?: Array<{ path: string; line: number; text: string }> }>(
        forAgent("/api/codex/search", agent.id),
        "POST",
        { query: needle, agent_id: agent.id },
      );
      setHits(result.matches || []);
    });
  }

  if (loading && !data) return <Loading label="Зареждане на Codex…" />;

  const tests = data?.tests;
  const files = data?.changed_files || [];

  return (
    <Panel>
      <PanelHead title="Codex" hint="Локално хранилище на агента: клон, diff и тестове.">
        <button type="button" className="btn-soft" onClick={() => void reload()} disabled={!!busy}>
          Обнови
        </button>
      </PanelHead>
      {loadError ? <ErrorNote message={loadError} onRetry={() => void reload()} /> : null}
      {error ? <ErrorNote message={error} onClose={() => setError("")} /> : null}

      {data?.empty || !data?.repo ? (
        <Empty title="Няма отворено хранилище">
          Отвори локален workspace в пясъчника на този агент. Файловете остават само тук.
          <div className="mt-4">
            <button type="button" className="btn-primary w-full sm:w-auto" onClick={() => void openRepo()} disabled={!!busy}>
              Отвори workspace
            </button>
          </div>
        </Empty>
      ) : (
        <>
          <section className="card space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <Tag>{data.repo}</Tag>
              <Tag tone="calm">{data.branch || "без клон"}</Tag>
              <Tag tone={data.clean ? "good" : "warn"}>{data.clean ? "чисто" : `${files.length} промени`}</Tag>
              {data.model?.fallback ? <Tag tone="warn">модел: {data.model.model}</Tag> : <Tag tone="good">{data.model?.model || "onyx:coder"}</Tag>}
            </div>
            {data.model?.fallback ? <p className="hint">{data.model.reason}</p> : null}
            <div className="grid gap-2 sm:grid-cols-2">
              <button type="button" className="btn-primary w-full" onClick={() => void runTests()} disabled={!!busy}>
                Пусни тестовете
              </button>
              <button type="button" className="btn-soft w-full" onClick={() => void reload()} disabled={!!busy}>
                Виж diff
              </button>
            </div>
          </section>

          <section className="card space-y-3">
            <h3 className="font-medium">Променени файлове</h3>
            {files.length ? (
              <ul className="space-y-2">
                {files.map((file) => (
                  <li key={`${file.code}-${file.path}`} className="row flex min-w-0 items-center justify-between gap-2">
                    <span className="prose-text min-w-0 truncate">{file.path}</span>
                    <Tag tone="warn">{file.code || "M"}</Tag>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="hint">Работното дърво е чисто.</p>
            )}
          </section>

          <section className="card space-y-3">
            <h3 className="font-medium">Unified diff</h3>
            <DiffView diff={data.diff || ""} />
          </section>

          <section className="card space-y-3">
            <h3 className="font-medium">Тестове</h3>
            {tests?.results?.length ? (
              <ul className="space-y-2">
                {tests.results.map((row) => (
                  <li key={row.name} className="row flex min-w-0 items-center justify-between gap-2">
                    <span className="min-w-0 truncate">{row.summary || row.name}</span>
                    <Tag tone={row.passed ? "good" : "bad"}>{row.passed ? "pass" : "fail"}</Tag>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="hint">Още няма пуснати проверки.</p>
            )}
            {tests?.errors?.length ? (
              <ul className="space-y-1 text-sm text-rose-200">
                {tests.errors.slice(0, 6).map((item) => (
                  <li key={item} className="prose-text">
                    {item}
                  </li>
                ))}
              </ul>
            ) : null}
          </section>

          <section className="card space-y-3">
            <h3 className="font-medium">Търсене в хранилището</h3>
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                className="field"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Текст или символ"
                aria-label="Търсене в Codex"
              />
              <button type="button" className="btn-soft w-full sm:w-auto" onClick={() => void search()} disabled={!!busy}>
                Търси
              </button>
            </div>
            {hits.length ? (
              <ul className="space-y-2">
                {hits.map((hit) => (
                  <li key={`${hit.path}:${hit.line}`} className="row">
                    <p className="text-sm text-slate-200">
                      {hit.path}:{hit.line}
                    </p>
                    <p className="hint prose-text">{hit.text}</p>
                  </li>
                ))}
              </ul>
            ) : null}
          </section>
        </>
      )}
    </Panel>
  );
}
