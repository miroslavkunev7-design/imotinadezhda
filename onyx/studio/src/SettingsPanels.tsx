import { useCallback, useEffect, useState } from "react";
import { Agent, api, bulgarian, forAgent, send } from "./api";
import { Approval, loadApprovals, useApprovals } from "./approvals";
import { speak, stopSpeech, unlockAudio, useSpeech } from "./audio";
import type { CallStatus } from "./call";
import { categoryLabel, count, describeParam, formatDateTime, RISKS, skillLabel, toolHint, toolLabel, withToolLabels } from "./format";
import { Icon } from "./icons";
import { OnlyTheseTools, SafetySection } from "./RightsSections";
import { TermsPanel } from "./language";
import { Confirm, Empty, ErrorNote, Labeled, Loading, Panel, PanelHead, Spinner, Tag, Toggle, useAction, useLoad } from "./ui";

type Settings = { skills?: string[]; notifications_enabled?: boolean; piper_voice?: string };

const settingsPath = (agent: Agent) => `/api/agents/${agent.id}/settings`;

async function readSettings(agent: Agent): Promise<Settings> {
  return (await api<{ settings?: Settings }>(settingsPath(agent))).settings || {};
}

type Outcome = { good: boolean; text: string };

function ApprovalCard({ item, agent, onOutcome }: { item: Approval; agent: Agent; onOutcome: (outcome: Outcome | null) => void }) {
  const { busy, error, run } = useAction();
  const called = item.title || toolLabel(item.tool_name);
  const details = item.details || Object.entries(item.arguments || {}).map(([key, value]) => describeParam(key, value));
  const decide = (decision: "approve" | "deny") =>
    run(decision, async () => {
      const data = await send<{ result?: { ok?: boolean; error?: string; result?: { message?: string } | null }; text?: string }>(
        forAgent(`/api/approvals/${item.id}/${decision}`, agent.id),
        "POST",
      );
      // The card goes away with the list below, so what happened is told above it.
      const name = `„${called}“`;
      if (decision === "deny") onOutcome({ good: true, text: `${name} е отказано.` });
      else if (data.result?.ok === false) {
        const why = withToolLabels(bulgarian(data.result.error, "Сървърът не каза защо."));
        onOutcome({ good: false, text: `${name} не успя. ${why}` });
      } else {
        // What the site answered after a form was sent matters more than that the button was pressed.
        const said = item.tool_name === "browser_task" ? bulgarian(data.result?.result?.message, "") : "";
        onOutcome({ good: true, text: said || data.text || `${name} е изпълнено.` });
      }
      await loadApprovals(agent.id);
    });
  return (
    <li className="rounded-xl bg-onyx-950 p-3 text-sm">
      <p className="prose-text font-medium">{called}</p>
      <p className="hint prose-text">
        {item.reason ? withToolLabels(item.reason) : null}
        {item.created_at ? ` · ${formatDateTime(item.created_at)}` : ""}
      </p>
      {details.length ? (
        <dl className="mt-2 max-h-48 space-y-1 overflow-y-auto rounded-lg bg-onyx-900 p-2">
          {details.map(({ label, text }) => (
            <div key={label}>
              <dt className="text-xs text-slate-400">{label}</dt>
              <dd className="prose-text whitespace-pre-wrap">{text}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      <ErrorNote message={error} className="mt-2" />
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" disabled={Boolean(busy)} onClick={() => void decide("approve")} className="btn-primary">
          {busy === "approve" ? <Spinner /> : null}
          Одобри и изпълни
        </button>
        <button type="button" disabled={Boolean(busy)} onClick={() => void decide("deny")} className="btn-soft">
          Откажи
        </button>
      </div>
    </li>
  );
}

function Approvals({ agent }: { agent: Agent }) {
  const { items, error } = useApprovals(agent.id);
  useEffect(() => {
    void loadApprovals(agent.id);
  }, [agent.id]);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const told = outcome ? (
    outcome.good ? (
      <p role="status" className="prose-text whitespace-pre-line text-sm text-emerald-300">
        {outcome.text}
      </p>
    ) : (
      <ErrorNote message={outcome.text} onClose={() => setOutcome(null)} />
    )
  ) : null;
  if (!items.length && !error) {
    return (
      <div className="space-y-2">
        {told}
        <p className="hint">Няма действия, които чакат одобрение.</p>
      </div>
    );
  }
  return (
    <div className="space-y-2">
      {told}
      <section className="rounded-2xl border border-amber-300/30 bg-amber-400/10 p-3">
        <h3 className="font-medium">{count(items.length, "действие чака", "действия чакат")} одобрение</h3>
        <ErrorNote message={error} onRetry={() => void loadApprovals(agent.id)} className="mt-2" />
        <ul className="mt-2 space-y-2">
          {items.map((item) => (
            <ApprovalCard key={item.id} item={item} agent={agent} onOutcome={setOutcome} />
          ))}
        </ul>
      </section>
    </div>
  );
}

type ToolRow = { name: string; description: string; category: string; risk: string; effective_policy: string };

export const POLICIES = [
  { id: "always_allow", label: "Винаги позволено" },
  { id: "auto_review", label: "Пита само при риск" },
  { id: "needs_approval", label: "Пита всеки път" },
  { id: "blocked", label: "Забранено" },
];

const PRESETS = [
  { id: "safe", label: "Безопасно", hint: "Пита преди по-сериозни действия." },
  { id: "free", label: "Свободно", hint: "Действа сам, без да пита." },
  { id: "strict", label: "Строго", hint: "Пита почти за всичко." },
];

export function ToolsPanel({ agent, onUpdated }: { agent: Agent; onUpdated: (agent: Agent) => void }) {
  const [category, setCategory] = useState("");
  const { busy, error, setError, run } = useAction();
  const load = useCallback(
    async () => (await api<{ tools?: ToolRow[] }>(forAgent("/api/permissions/tools", agent.id))).tools || [],
    [agent.id],
  );
  const list = useLoad(load);
  const tools = list.data || [];
  const categories = [...new Set(tools.map((tool) => tool.category))];

  return (
    <Panel>
      <PanelHead title="Инструменти и права" hint={`Какво може да прави ${agent.name} сам и за какво първо те пита.`} />
      <Approvals agent={agent} />
      <fieldset>
        <legend className="mb-1 text-sm font-medium">Бърза настройка за всички</legend>
        <div className="grid gap-2 sm:grid-cols-3">
          {PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              disabled={Boolean(busy)}
              onClick={() =>
                run(preset.id, async () => {
                  await send("/api/permissions/tools", "PUT", { preset: preset.id, agent_id: agent.id });
                  await list.reload();
                })
              }
              className="row min-h-11 border border-white/10 text-left transition-colors hover:border-onyx-accent/60 disabled:opacity-50"
            >
              <span className="flex items-center gap-2 text-sm font-medium">
                {busy === preset.id ? <Spinner /> : null}
                {preset.label}
              </span>
              <span className="block text-xs text-slate-400">{preset.hint}</span>
            </button>
          ))}
        </div>
      </fieldset>
      <ErrorNote message={error} onClose={() => setError("")} />
      <ErrorNote message={list.error} onRetry={() => void list.reload()} />
      {!list.data && list.loading ? <Loading /> : null}
      {categories.length > 1 ? (
        <Labeled label="Покажи">
          {(id) => (
            <select id={id} value={category} onChange={(event) => setCategory(event.target.value)} className="field sm:w-64">
              <option value="">Всички</option>
              {categories.map((item) => (
                <option key={item} value={item}>
                  {categoryLabel(item)}
                </option>
              ))}
            </select>
          )}
        </Labeled>
      ) : null}
      <ul className="space-y-2">
        {tools
          .filter((tool) => !category || tool.category === category)
          .map((tool) => (
            <li key={tool.name} className="row flex flex-col gap-3 md:flex-row md:items-center">
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
                  {toolLabel(tool.name)}
                  <Tag tone={tool.risk === "high" ? "bad" : tool.risk === "medium" ? "warn" : "good"}>
                    {RISKS[tool.risk] || tool.risk}
                  </Tag>
                </p>
                <p className="prose-text mt-1 text-xs text-slate-400">{toolHint(tool.name) || tool.description}</p>
              </div>
              <select
                aria-label={`Права за: ${toolLabel(tool.name)}`}
                value={tool.effective_policy}
                disabled={Boolean(busy)}
                onChange={(event) => {
                  const policy = event.target.value;
                  void run(tool.name, async () => {
                    await send("/api/permissions/tools", "PUT", { tool_name: tool.name, policy, agent_id: agent.id });
                    list.setData((current) =>
                      (current || []).map((item) => (item.name === tool.name ? { ...item, effective_policy: policy } : item)),
                    );
                  });
                }}
                className="field shrink-0 bg-onyx-900 md:w-56"
              >
                {POLICIES.map((policy) => (
                  <option key={policy.id} value={policy.id}>
                    {policy.label}
                  </option>
                ))}
              </select>
            </li>
          ))}
      </ul>
      {tools.length ? <OnlyTheseTools key={agent.id} agent={agent} names={tools.map((tool) => tool.name)} onUpdated={onUpdated} /> : null}
      <SafetySection agent={agent} />
    </Panel>
  );
}

type Skill = { slug: string; title?: string; path?: string; installed?: boolean };

/** Skills made on request live in their own folder; the built-in ones are single files. */
const isMade = (skill: Skill) => (skill.path || "").endsWith("SKILL.md");

export function SkillsPanel({ agent }: { agent: Agent }) {
  const [removing, setRemoving] = useState<Skill | null>(null);
  const { busy, error, setError, run } = useAction();
  const load = useCallback(async () => {
    const [own, settings] = await Promise.all([
      api<{ skills?: Skill[] }>(forAgent("/api/skills", agent.id)),
      readSettings(agent),
    ]);
    return { skills: own.skills || [], chosen: settings.skills || [] };
  }, [agent]);
  const list = useLoad(load);
  const rows = list.data?.skills || [];
  const made = rows.filter(isMade);
  const added = made.filter((skill) => skill.installed);
  const available = made.filter((skill) => !skill.installed);
  const builtIn = rows.filter((skill) => !isMade(skill));

  async function save(slug: string, on: boolean) {
    const others = (list.data?.chosen || []).filter((item) => item !== slug);
    await send(settingsPath(agent), "PUT", { skills: on ? [...others, slug] : others });
    await list.reload();
  }


  return (
    <Panel>
      <PanelHead title="Умения" hint={`Готови знания и начини на работа. ${agent.name} сам избира подходящото според темата.`} />
      <ErrorNote message={error} onClose={() => setError("")} />
      <ErrorNote message={list.error} onRetry={() => void list.reload()} />
      {!list.data && list.loading ? <Loading /> : null}
      {list.data && !rows.length ? <Empty title="Още няма добавени умения" /> : null}
      {added.length ? (
        <section>
          <h3 className="mb-2 font-medium">Добавени за този агент</h3>
          <ul className="space-y-2">
            {added.map((skill) => (
              <li key={skill.slug} className="row flex items-center gap-2 py-1">
                <span className="prose-text min-w-0 flex-1 text-sm">{skillLabel(skill)}</span>
                <button
                  type="button"
                  onClick={() => setRemoving(skill)}
                  className="btn-icon text-slate-400 hover:text-rose-300"
                  aria-label={`Махни умението „${skillLabel(skill)}“`}
                  title="Махни"
                >
                  <Icon name="trash" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {available.length ? (
        <section>
          <h3 className="font-medium">Можеш да добавиш</h3>
          <p className="hint mb-2">Готови умения, които още не са добавени за {agent.name}.</p>
          <ul className="space-y-2">
            {available.map((skill) => (
              <li key={skill.slug} className="row flex items-center gap-2 py-1">
                <span className="prose-text min-w-0 flex-1 text-sm">{skillLabel(skill)}</span>
                <button
                  type="button"
                  disabled={Boolean(busy)}
                  onClick={() => void run(skill.slug, () => save(skill.slug, true))}
                  className="btn-soft"
                  aria-label={`Добави умението „${skillLabel(skill)}“`}
                >
                  {busy === skill.slug ? <Spinner /> : <Icon name="plus" className="h-4 w-4" />}
                  Добави
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {builtIn.length ? (
        <section>
          <h3 className="font-medium">Вградени</h3>
          <p className="hint mb-2">
            Ползват се, когато темата го изисква. Включи някое, за да важи във всеки разговор. Колкото повече са включени,
            толкова по-бавно идва отговорът.
          </p>
          <ul className="space-y-2">
            {builtIn.map((skill) => (
              <li key={skill.slug} className="rounded-xl bg-onyx-800 px-3 py-1">
                <Toggle
                  label={skillLabel(skill)}
                  hint={skill.installed ? "Във всеки разговор" : "Само по темата"}
                  checked={Boolean(skill.installed)}
                  disabled={Boolean(busy)}
                  onChange={(on) => void run(skill.slug, () => save(skill.slug, on))}
                />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {removing ? (
        <Confirm
          title={`Да махна ли „${skillLabel(removing)}“?`}
          confirmLabel="Махни умението"
          onClose={() => setRemoving(null)}
          onConfirm={async () => {
            await save(removing.slug, false);
            setRemoving(null);
          }}
        >
          <p>{agent.name} няма да го ползва повече. Можеш да го добавиш пак от този екран.</p>
        </Confirm>
      ) : null}
    </Panel>
  );
}

export function NotificationsToggle({ agent }: { agent: Agent }) {
  const { busy, error, setError, run } = useAction();
  const load = useCallback(() => readSettings(agent), [agent]);
  const settings = useLoad(load);
  return (
    <div className="mx-auto w-full max-w-4xl">
      <div className="card py-2">
        <Toggle
          label="Известия от този агент"
          hint="Когато приключи автоматизация или трябва да знаеш нещо."
          checked={settings.data?.notifications_enabled !== false}
          disabled={Boolean(busy) || !settings.data}
          onChange={(on) =>
            void run("notify", async () => {
              await send(settingsPath(agent), "PUT", { notifications_enabled: on });
              settings.setData((current) => ({ ...current, notifications_enabled: on }));
            })
          }
        />
      </div>
      <ErrorNote message={error || settings.error} onClose={error ? () => setError("") : undefined} className="mt-2" />
    </div>
  );
}

export function VoicePanel({ agent, onCall, callBusy }: { agent: Agent; onCall: () => void; callBusy: boolean }) {
  const { busy, error, setError, run } = useAction();
  const phase = useSpeech("voice-sample");
  const loadVoices = useCallback(async () => {
    const [voices, settings] = await Promise.all([
      api<{ voices?: Array<{ id: string; label?: string }> }>("/api/voice/voices"),
      readSettings(agent),
    ]);
    return { voices: voices.voices || [], current: settings.piper_voice || "" };
  }, [agent]);
  const voices = useLoad(loadVoices);
  const loadServer = useCallback(() => api<CallStatus & { tts?: { ready?: boolean; fallback?: boolean } }>("/api/voice/livekit/status"), []);
  const server = useLoad(loadServer);
  const known = voices.data?.voices || [];
  const current = voices.data?.current || known[0]?.id || "";
  // A voice that was chosen and later removed from the server keeps its place, but it is not offered as working.
  const absent = known.length > 0 && Boolean(current) && !known.some((voice) => voice.id === current);
  const options = absent ? [{ id: current, label: "Избраният преди глас вече липсва" }, ...known] : known;

  return (
    <Panel>
      <PanelHead title="Глас и разговори" hint={`Как звучи ${agent.name} и как да му се обадиш.`} />
      <ErrorNote message={error} onClose={() => setError("")} />
      <section className="card space-y-3">
        <ErrorNote message={voices.error} onRetry={() => void voices.reload()} />
        {!voices.data && voices.loading ? <Loading /> : null}
        {voices.data ? (
          options.length ? (
            <>
              <Labeled label="Глас на агента">
                {(id) => (
                  <select
                    id={id}
                    value={current}
                    disabled={Boolean(busy)}
                    onChange={(event) => {
                      const voice = event.target.value;
                      void run("voice", async () => {
                        await send(settingsPath(agent), "PUT", { piper_voice: voice });
                        voices.setData((data) => (data ? { ...data, current: voice } : data));
                      });
                    }}
                    className="field"
                  >
                    {options.map((voice) => (
                      <option key={voice.id} value={voice.id}>
                        {voice.label || voice.id}
                      </option>
                    ))}
                  </select>
                )}
              </Labeled>
              <button
                type="button"
                disabled={busy === "voice"}
                onClick={() => {
                  unlockAudio();
                  if (phase !== "idle") stopSpeech();
                  else void run("sample", () => speak(`Здравей, аз съм ${agent.name}. Така звуча.`, agent.id, "voice-sample"));
                }}
                className="btn-soft"
              >
                {phase === "loading" ? <Spinner /> : <Icon name={phase === "playing" ? "stop" : "volume"} />}
                {phase === "idle" ? "Чуй гласа" : "Спри"}
              </button>
            </>
          ) : (
            <p className="hint">На сървъра още няма инсталиран български глас.</p>
          )
        ) : null}
        {server.data?.tts?.ready && server.data.tts.fallback ? (
          <p className="hint">Избраният глас не може да се пусне в момента. Чува се резервният, по-машинен глас.</p>
        ) : null}
      </section>
      <section className="card space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="font-medium">Разговор на живо</h3>
          {server.data ? (
            server.data.ready ? (
              <Tag tone="good">готов</Tag>
            ) : server.data.configured === false ? (
              <Tag tone="warn">не е настроен</Tag>
            ) : (
              <Tag tone="bad">не е готов</Tag>
            )
          ) : null}
        </div>
        {server.data && !server.data.ready ? (
          <p className="hint">{bulgarian(server.data.reason, "Разговорите на живо не са готови.")} Гласовите съобщения в чата са отделно от тях.</p>
        ) : (
          <p className="hint">Говориш свободно, а агентът ти отговаря с глас. Можеш да го прекъснеш, докато говори.</p>
        )}
        <ErrorNote message={server.error} onRetry={() => void server.reload()} />
        <button type="button" onClick={onCall} disabled={callBusy || !server.data?.ready} className="btn-primary">
          <Icon name="phone" />
          Обади се
        </button>
      </section>
      <TermsPanel agent={agent} />
    </Panel>
  );
}
