import { FormEvent, useCallback, useMemo, useState } from "react";
import { Agent, api, forAgent, send } from "./api";
import { formatDateTime } from "./format";
import { Empty, ErrorNote, Labeled, Loading, Panel, PanelHead, Tag, useAction, useLoad } from "./ui";

type PluginRow = {
  id: string;
  name: string;
  kind: string;
  enabled?: boolean;
  tools?: Array<{ name?: string }>;
};
type CatalogPlugin = { id: string; name: string; kind: string };
type ConnectorRow = {
  provider: string;
  name: string;
  status?: string;
  connected?: boolean;
  auth_type?: string | null;
  account_label?: string | null;
  last_health?: string | null;
  last_error?: string | null;
};
type SyncState = {
  provider: string;
  name?: string;
  policy?: string;
  last_sync_at?: string | null;
  cursor?: string | null;
};
type SyncRun = {
  id: string;
  provider: string;
  dry_run?: boolean;
  policy?: string;
  created_at?: string;
  summary?: { pulled?: number; pushed?: number; conflicts?: number; skipped?: number };
};
type SyncStatus = {
  local?: Array<{ id: string; title: string; kind?: string }>;
  states?: SyncState[];
  history?: SyncRun[];
  conflicts?: Array<{ id: string; provider: string; record_id: string }>;
};

const SECTIONS = [
  { id: "plugins", label: "Плъгини / MCP" },
  { id: "connectors", label: "Конектори" },
  { id: "sync", label: "Синхронизация" },
] as const;

const POLICIES = [
  { id: "newest_wins", label: "По-новият печели" },
  { id: "local_wins", label: "Локалното печели" },
  { id: "remote_wins", label: "Отсрещното печели" },
  { id: "manual_review", label: "Ръчен преглед" },
] as const;

function statusTone(status?: string, connected?: boolean): "good" | "warn" | "bad" | "calm" {
  if (connected || status === "connected") return "good";
  if (status === "error") return "bad";
  return "calm";
}

function statusLabel(row: ConnectorRow): string {
  if (row.connected || row.status === "connected") return "свързан";
  if (row.status === "error") return "грешка";
  return "изключен";
}

export default function IntegrationsPanel({ agent }: { agent: Agent }) {
  const [section, setSection] = useState<(typeof SECTIONS)[number]["id"]>("plugins");
  const [secret, setSecret] = useState<Record<string, string>>({});
  const [policy, setPolicy] = useState("newest_wins");
  const [provider, setProvider] = useState("github");
  const { busy, error, setError, run } = useAction();

  const loadPlugins = useCallback(
    () => api<{ plugins: PluginRow[]; catalog: CatalogPlugin[] }>(forAgent("/api/plugins", agent.id)),
    [agent.id],
  );
  const loadConnectors = useCallback(
    () => api<{ connectors: ConnectorRow[] }>(forAgent("/api/connectors", agent.id)),
    [agent.id],
  );
  const loadSync = useCallback(() => api<SyncStatus>(forAgent("/api/sync/status", agent.id)), [agent.id]);

  const plugins = useLoad(loadPlugins);
  const connectors = useLoad(loadConnectors);
  const sync = useLoad(loadSync);

  const installed = useMemo(() => new Set((plugins.data?.plugins || []).map((item) => item.id)), [plugins.data]);

  async function install(pluginId: string) {
    await run("install", async () => {
      await send(forAgent("/api/plugins/install", agent.id), "POST", { plugin_id: pluginId, agent_id: agent.id });
      await plugins.reload();
    });
  }

  async function toggle(plugin: PluginRow) {
    await run(plugin.id, async () => {
      const path = plugin.enabled ? "disable" : "enable";
      await send(forAgent(`/api/plugins/${plugin.id}/${path}`, agent.id), "POST");
      await plugins.reload();
    });
  }

  async function remove(pluginId: string) {
    await run(pluginId, async () => {
      await api(forAgent(`/api/plugins/${pluginId}`, agent.id), { method: "DELETE" });
      await plugins.reload();
    });
  }

  async function connect(row: ConnectorRow, event: FormEvent) {
    event.preventDefault();
    const token = (secret[row.provider] || "").trim();
    if (!token) {
      setError("Въведи токен. Той остава скрит и не се показва отново.");
      return;
    }
    await run(row.provider, async () => {
      await send("/api/connectors/connect", "POST", {
        provider: row.provider,
        auth_type: "pat",
        token,
        agent_id: agent.id,
      });
      setSecret((current) => ({ ...current, [row.provider]: "" }));
      await connectors.reload();
    });
  }

  async function testConnector(row: ConnectorRow) {
    await run(`test-${row.provider}`, async () => {
      await send(forAgent(`/api/connectors/${row.provider}/test`, agent.id), "POST");
      await connectors.reload();
    });
  }

  async function disconnect(row: ConnectorRow) {
    await run(`off-${row.provider}`, async () => {
      await send(forAgent(`/api/connectors/${row.provider}/disconnect`, agent.id), "POST");
      await connectors.reload();
      await sync.reload();
    });
  }

  async function syncNow(dryRun: boolean) {
    await run(dryRun ? "preview" : "sync", async () => {
      await send("/api/sync/config", "PUT", { provider, policy, agent_id: agent.id });
      await send("/api/sync/run", "POST", { provider, policy, dry_run: dryRun, agent_id: agent.id });
      await sync.reload();
    });
  }

  return (
    <Panel>
      <PanelHead title="Интеграции" hint="Локални плъгини, нативни конектори и двупосочна синхронизация. Без n8n и без външни AI API." />
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Раздели на интеграциите">
        {SECTIONS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={section === item.id}
            className={`chip ${section === item.id ? "bg-onyx-accent text-onyx-950" : "bg-onyx-800 text-slate-200"}`}
            onClick={() => setSection(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>
      {error ? <ErrorNote message={error} onClose={() => setError("")} /> : null}

      {section === "plugins" ? (
        <section className="space-y-3" aria-labelledby="plugins-heading">
          <h3 id="plugins-heading" className="text-base font-semibold">
            Плъгини / MCP
          </h3>
          {plugins.loading ? <Loading /> : null}
          {plugins.error ? <ErrorNote message={plugins.error} onRetry={() => void plugins.reload()} /> : null}
          {(plugins.data?.catalog || []).map((item) => (
            <article key={item.id} className="card space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-medium">{item.name}</p>
                  <p className="hint">{item.kind}</p>
                </div>
                <Tag tone={installed.has(item.id) ? "good" : "calm"}>{installed.has(item.id) ? "инсталиран" : "каталог"}</Tag>
              </div>
              {installed.has(item.id) ? null : (
                <button type="button" className="btn-primary w-full sm:w-auto" disabled={Boolean(busy)} onClick={() => void install(item.id)}>
                  Инсталирай
                </button>
              )}
            </article>
          ))}
          {(plugins.data?.plugins || []).length === 0 && !plugins.loading ? (
            <Empty title="Няма инсталирани плъгини">Инсталирай локален Python или MCP плъгин от каталога.</Empty>
          ) : null}
          {(plugins.data?.plugins || []).map((plugin) => (
            <article key={plugin.id} className="row space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-medium">{plugin.name}</p>
                  <p className="hint">
                    {plugin.kind} · {(plugin.tools || []).map((tool) => tool.name).filter(Boolean).join(", ") || "без открити инструменти"}
                  </p>
                </div>
                <Tag tone={plugin.enabled ? "good" : "warn"}>{plugin.enabled ? "включен" : "изключен"}</Tag>
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" className="btn-soft" disabled={Boolean(busy)} onClick={() => void toggle(plugin)}>
                  {plugin.enabled ? "Изключи" : "Включи"}
                </button>
                <button type="button" className="btn-danger" disabled={Boolean(busy)} onClick={() => void remove(plugin.id)}>
                  Премахни
                </button>
              </div>
            </article>
          ))}
        </section>
      ) : null}

      {section === "connectors" ? (
        <section className="space-y-3" aria-labelledby="connectors-heading">
          <h3 id="connectors-heading" className="text-base font-semibold">
            Конектори
          </h3>
          <p className="hint">Токенът се пази криптиран. Полето е маскирано и сървърът никога не връща суровата тайна.</p>
          {connectors.loading ? <Loading /> : null}
          {connectors.error ? <ErrorNote message={connectors.error} onRetry={() => void connectors.reload()} /> : null}
          {(connectors.data?.connectors || []).map((row) => (
            <article key={row.provider} className="card space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-medium">{row.name}</p>
                  <p className="hint">{row.account_label || row.auth_type || "без акаунт"}</p>
                </div>
                <Tag tone={statusTone(row.status, row.connected)}>{statusLabel(row)}</Tag>
              </div>
              {row.last_error ? <p className="text-sm text-rose-300">{row.last_error}</p> : null}
              {row.connected ? (
                <div className="flex flex-wrap gap-2">
                  <button type="button" className="btn-soft" disabled={Boolean(busy)} onClick={() => void testConnector(row)}>
                    Тествай връзката
                  </button>
                  <button type="button" className="btn-danger" disabled={Boolean(busy)} onClick={() => void disconnect(row)}>
                    Прекъсни
                  </button>
                </div>
              ) : (
                <form className="space-y-3" onSubmit={(event) => void connect(row, event)}>
                  <Labeled label="Токен или PAT">
                    {(id) => (
                      <input
                        id={id}
                        className="field"
                        type="password"
                        autoComplete="off"
                        value={secret[row.provider] || ""}
                        onChange={(event) => setSecret((current) => ({ ...current, [row.provider]: event.target.value }))}
                        placeholder="••••••••"
                      />
                    )}
                  </Labeled>
                  <button type="submit" className="btn-primary w-full sm:w-auto" disabled={Boolean(busy)}>
                    Свържи
                  </button>
                </form>
              )}
            </article>
          ))}
        </section>
      ) : null}

      {section === "sync" ? (
        <section className="space-y-3" aria-labelledby="sync-heading">
          <h3 id="sync-heading" className="text-base font-semibold">
            Синхронизация
          </h3>
          {sync.loading ? <Loading /> : null}
          {sync.error ? <ErrorNote message={sync.error} onRetry={() => void sync.reload()} /> : null}
          <div className="card space-y-3">
            <Labeled label="Конектор">
              {(id) => (
                <select id={id} className="field" value={provider} onChange={(event) => setProvider(event.target.value)}>
                  {(connectors.data?.connectors || [])
                    .filter((row) => row.connected)
                    .map((row) => (
                      <option key={row.provider} value={row.provider}>
                        {row.name}
                      </option>
                    ))}
                  {(connectors.data?.connectors || []).every((row) => !row.connected) ? <option value={provider}>Първо свържи конектор</option> : null}
                </select>
              )}
            </Labeled>
            <Labeled label="Политика при конфликт">
              {(id) => (
                <select id={id} className="field" value={policy} onChange={(event) => setPolicy(event.target.value)}>
                  {POLICIES.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.label}
                    </option>
                  ))}
                </select>
              )}
            </Labeled>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn-primary" disabled={Boolean(busy)} onClick={() => void syncNow(false)}>
                Синхронизирай сега
              </button>
              <button type="button" className="btn-soft" disabled={Boolean(busy)} onClick={() => void syncNow(true)}>
                Преглед без запис
              </button>
            </div>
          </div>
          {(sync.data?.states || []).map((state) => (
            <article key={state.provider} className="row">
              <p className="font-medium">{state.name || state.provider}</p>
              <p className="hint">
                Последно: {state.last_sync_at ? formatDateTime(state.last_sync_at) : "още няма"} · политика {state.policy || "newest_wins"}
              </p>
            </article>
          ))}
          {(sync.data?.conflicts || []).length ? (
            <div className="card space-y-2">
              <p className="font-medium">Отворени конфликти</p>
              {(sync.data?.conflicts || []).map((item) => (
                <p key={item.id} className="hint">
                  {item.provider}: {item.record_id}
                </p>
              ))}
            </div>
          ) : null}
          <div className="space-y-2">
            <p className="font-medium">Дневник</p>
            {(sync.data?.history || []).length === 0 ? <Empty title="Няма пускания">Пусни синхронизация, за да видиш дневника.</Empty> : null}
            {(sync.data?.history || []).map((item) => (
              <article key={item.id} className="row">
                <p className="font-medium">
                  {item.provider} {item.dry_run ? "· преглед" : ""}
                </p>
                <p className="hint">
                  {item.created_at ? formatDateTime(item.created_at) : ""} · +{item.summary?.pulled || 0} / −{item.summary?.pushed || 0} · конфликти{" "}
                  {item.summary?.conflicts || 0}
                </p>
              </article>
            ))}
          </div>
        </section>
      ) : null}
    </Panel>
  );
}
