import { useCallback, useState } from "react";
import { Agent, api, bulgarian, forAgent, send } from "./api";
import { replaceCard } from "./chatState";
import { count, formatBytes, formatDateTime, Tone } from "./format";
import { Icon } from "./icons";
import { RichText } from "./RichText";
import { FullResult } from "./RunHistory";
import { Empty, ErrorNote, Loading, Panel, PanelHead, Spinner, Tag, useAction, useLoad } from "./ui";
import VisualCard, { VisualCardRecord } from "./VisualCard";

type Usage = { total?: number; used?: number; percent?: number };
type Stats = {
  cpu_percent?: number;
  memory?: Usage;
  disk?: Usage;
  ollama?: { ok?: boolean; models?: Array<{ name?: string; size?: number; expires_at?: string }> };
  agent_name?: string;
  version?: string;
};

function Meter({ label, percent, detail }: { label: string; percent?: number; detail?: string }) {
  const value = Math.max(0, Math.min(100, Math.round(Number(percent) || 0)));
  const tone = value > 90 ? "bg-rose-400" : value > 80 ? "bg-amber-300" : "bg-onyx-accent";
  return (
    <div className="card">
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-sm text-slate-300">{label}</p>
        <p className="text-2xl font-semibold tabular-nums">{value}%</p>
      </div>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={value}
        className="mt-2 h-2 overflow-hidden rounded-full bg-white/10"
      >
        <div className={`h-full rounded-full ${tone}`} style={{ width: `${value}%` }} />
      </div>
      {detail ? <p className="mt-2 text-xs text-slate-400">{detail}</p> : null}
    </div>
  );
}

const used = (usage?: Usage) => (usage?.total ? `${formatBytes(usage.used)} от ${formatBytes(usage.total)}` : undefined);

export function SystemPanel() {
  const load = useCallback(() => api<Stats>("/api/system/stats"), []);
  const stats = useLoad(load);
  const data = stats.data;
  const models = data?.ollama?.models || [];
  return (
    <Panel>
      <PanelHead title="Система" hint={data ? `${data.agent_name || "Onyx"} · версия ${data.version || "7.3"}` : "Как е сървърът в момента."}>
        <button type="button" onClick={() => void stats.reload()} disabled={stats.loading} className="btn-soft">
          {stats.loading ? <Spinner /> : <Icon name="refresh" className="h-4 w-4" />}
          Обнови
        </button>
      </PanelHead>
      <ErrorNote message={stats.error} onRetry={() => void stats.reload()} />
      {!data && stats.loading ? <Loading /> : null}
      {data ? (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <Meter label="Процесор" percent={data.cpu_percent} />
            <Meter label="Памет" percent={data.memory?.percent} detail={used(data.memory)} />
            <Meter label="Диск" percent={data.disk?.percent} detail={used(data.disk)} />
          </div>
          <section className="card">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-medium">Езикови модели</h3>
              <Tag tone={data.ollama?.ok ? "good" : "bad"}>{data.ollama?.ok ? "работят" : "не отговарят"}</Tag>
            </div>
            {models.length ? (
              <ul className="mt-2 space-y-1 text-sm">
                {models.map((model, index) => (
                  <li key={model.name || index} className="flex justify-between gap-3">
                    <span className="prose-text min-w-0">{model.name}</span>
                    <span className="shrink-0 tabular-nums text-slate-400">{formatBytes(model.size)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="hint mt-1">
                {data.ollama?.ok ? "В момента няма зареден модел. Зарежда се при първия въпрос." : "Провери услугата за моделите на сървъра."}
              </p>
            )}
          </section>
        </>
      ) : null}
    </Panel>
  );
}

type Notice = { id: string; title: string; body: string; severity?: string; read?: boolean; created_at?: string; source_run_id?: string | null };
type Watchdog = {
  ok?: boolean;
  checked_at?: string;
  disk_percent?: number;
  ram_percent?: number;
  services?: Array<{ name: string; active?: boolean; restarted?: boolean }>;
};

const SERVICES: Record<string, string> = {
  "onyx-core": "Ядро на Onyx",
  "onyx-voice": "Глас",
  ollama: "Езикови модели",
  "onyx-postgres": "База данни",
  "onyx-searxng": "Търсене в интернет",
  "onyx-livekit": "Разговори на живо",
  "onyx-caddy": "Защитен вход",
};

const SEVERITY: Record<string, { label: string; tone: Tone }> = {
  warn: { label: "внимание", tone: "warn" },
  critical: { label: "спешно", tone: "bad" },
};

function Health() {
  const load = useCallback(async () => (await api<{ report?: Watchdog }>("/api/system/watchdog")).report || {}, []);
  const report = useLoad(load);
  const data = report.data;
  return (
    <section className="card">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-medium">Състояние на услугите</h3>
        {data ? <Tag tone={data.ok ? "good" : "warn"}>{data.ok ? "всичко е наред" : "има проблем"}</Tag> : null}
      </div>
      <ErrorNote message={report.error} onRetry={() => void report.reload()} className="mt-2" />
      {!data && report.loading ? <Loading /> : null}
      {data ? (
        <>
          <p className="hint mt-1">
            {data.checked_at ? `Проверено ${formatDateTime(data.checked_at)} · ` : ""}
            диск {Math.round(data.disk_percent || 0)}% · памет {Math.round(data.ram_percent || 0)}%
          </p>
          <ul className="mt-2 grid gap-x-6 text-sm sm:grid-cols-2">
            {(data.services || []).map((service) => (
              <li key={service.name} className="flex items-center justify-between gap-2 border-b border-white/5 py-2">
                <span>{SERVICES[service.name] || service.name}</span>
                <span className={service.active ? "text-emerald-300" : "text-rose-300"}>
                  {service.active ? (service.restarted ? "рестартирана" : "работи") : "спряна"}
                </span>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </section>
  );
}

export function NoticesPanel({ agent }: { agent: Agent }) {
  const { busy, error, setError, run } = useAction();
  const [night, setNight] = useState("");
  const load = useCallback(
    async () => (await api<{ notifications?: Notice[] }>(forAgent("/api/notifications", agent.id))).notifications || [],
    [agent.id],
  );
  const list = useLoad(load);
  return (
    <Panel>
      <PanelHead title="Известия" hint={`Новото от ${agent.name} и състоянието на сървъра.`}>
        <button type="button" onClick={() => void list.reload()} disabled={list.loading} className="btn-soft">
          {list.loading ? <Spinner /> : <Icon name="refresh" className="h-4 w-4" />}
          Обнови
        </button>
      </PanelHead>
      <ErrorNote message={error} onClose={() => setError("")} />
      <ErrorNote message={list.error} onRetry={() => void list.reload()} />
      {list.data && !list.data.length ? <Empty title="Няма известия">Щом нещо приключи или има проблем, ще го видиш тук.</Empty> : null}
      <ul className="space-y-2">
        {(list.data || []).map((item) => {
          const severity = SEVERITY[item.severity || ""];
          return (
            <li key={item.id} className={`row flex items-start gap-2 ${item.read ? "" : "border-l-2 border-onyx-accent"}`}>
              <div className="min-w-0 flex-1">
                <p className="prose-text flex flex-wrap items-center gap-2 text-sm font-medium">
                  {item.title}
                  {severity ? <Tag tone={severity.tone}>{severity.label}</Tag> : null}
                </p>
                <div className="mt-1 text-sm text-slate-300">
                  <RichText
                    text={item.severity === "critical" ? bulgarian(item.body, "Нещо на сървъра се повреди. Опитай пак след малко.") : item.body}
                  />
                </div>
                <p className="mt-1 text-xs text-slate-400">{formatDateTime(item.created_at)}</p>
                {item.source_run_id ? <FullResult runId={item.source_run_id} agentId={agent.id} /> : null}
              </div>
              {item.read ? null : (
                <button
                  type="button"
                  disabled={busy === item.id}
                  onClick={() =>
                    run(item.id, async () => {
                      await send(forAgent(`/api/notifications/${item.id}/read`, agent.id), "POST");
                      list.setData((current) => (current || []).map((row) => (row.id === item.id ? { ...row, read: true } : row)));
                    })
                  }
                  className="btn-icon -mr-1 -mt-1 text-slate-300 hover:bg-white/5"
                  aria-label={`Отбележи „${item.title}“ като прочетено`}
                  title="Прочетено"
                >
                  <Icon name="check" />
                </button>
              )}
            </li>
          );
        })}
      </ul>
      <Health />
      <section className="card">
        <h3 className="font-medium">Нощен преглед на паметта</h3>
        <p className="hint mt-1">Подрежда спомените, маха повторенията и прави кратки изводи. Нощем се пуска сам.</p>
        <button
          type="button"
          disabled={busy === "sleep"}
          onClick={() =>
            run("sleep", async () => {
              setNight("");
              const data = await send<{ insights?: string[]; merged?: unknown[] }>("/api/sleep/run", "POST");
              setNight(
                `Готово: ${count(data.insights?.length || 0, "нов извод", "нови извода")}, ${count(data.merged?.length || 0, "махнато повторение", "махнати повторения")}.`,
              );
              await list.reload();
            })
          }
          className="btn-soft mt-3"
        >
          {busy === "sleep" ? <Spinner /> : null}
          {busy === "sleep" ? "Подреждам…" : "Пусни сега"}
        </button>
        <p role="status" className="mt-2 text-sm text-emerald-300 empty:hidden">
          {night}
        </p>
      </section>
    </Panel>
  );
}

export function CardsPanel({ agent }: { agent: Agent }) {
  const load = useCallback(
    async () => (await api<{ cards?: VisualCardRecord[] }>(forAgent("/api/visual-cards", agent.id))).cards || [],
    [agent.id],
  );
  const list = useLoad(load);
  return (
    <Panel>
      <PanelHead title="Карти и планове" hint="Планове с отмятане и показатели, направени в чата." />
      <ErrorNote message={list.error} onRetry={() => void list.reload()} />
      {!list.data && list.loading ? <Loading /> : null}
      {list.data && !list.data.length ? <Empty title="Още няма карти">В чата натисни „Карта с план“ и напиши темата.</Empty> : null}
      {(list.data || []).map((card) => (
        <VisualCard
          key={card.id}
          card={card}
          agentId={agent.id}
          onChange={(next) => {
            list.setData((current) => (current || []).map((item) => (item.id === next.id ? next : item)));
            replaceCard(agent.id, next);
          }}
        />
      ))}
    </Panel>
  );
}
