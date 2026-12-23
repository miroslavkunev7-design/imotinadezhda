import { useCallback, useEffect, useState } from "react";
import { Agent, api, forAgent, send } from "./api";
import { formatDateTime } from "./format";
import { Connection, Service, Way } from "./integrations";
import { Confirm, ErrorNote, Labeled, Loading, Modal, Spinner, Tag, useAction, useLoad } from "./ui";

const CALLBACK = `${window.location.origin}/api/connectors/oauth/callback`;

function ConnectForm({ service, agent, onClose, onDone }: { service: Service; agent: Agent; onClose: () => void; onDone: () => Promise<void> }) {
  const { busy, error, run } = useAction();
  const [way, setWay] = useState<Way>(service.ways[0]);
  const [values, setValues] = useState<Record<string, string>>({});
  const [away, setAway] = useState("");
  const signIn = way.auth_type === "oauth2";
  const given = () => Object.fromEntries(way.fields.map((field) => [field.name, (values[field.name] || "").trim()]).filter(([, value]) => value));

  return (
    <Modal title={`Свързване: ${service.name}`} onClose={onClose}>
      <form
        className="space-y-3 text-sm"
        onSubmit={(event) => {
          event.preventDefault();
          void run("connect", async () => {
            if (signIn) {
              const data = await send<{ url: string }>(`/api/connectors/${service.provider}/oauth/start`, "POST", {
                fields: given(),
                origin: window.location.origin,
                agent_id: agent.id,
              });
              setAway(data.url);
              return;
            }
            await send("/api/connectors/connect", "POST", { provider: service.provider, auth_type: way.auth_type, credentials: given(), agent_id: agent.id });
            await onDone();
            onClose();
          });
        }}
      >
        {service.ways.length > 1 ? (
          <Labeled label="Как да се свърже">
            {(id) => (
              <select
                id={id}
                className="field"
                value={way.auth_type}
                onChange={(event) => {
                  setWay(service.ways.find((item) => item.auth_type === event.target.value) || service.ways[0]);
                  setAway("");
                }}
              >
                {service.ways.map((item) => (
                  <option key={item.auth_type} value={item.auth_type}>
                    {item.label}
                  </option>
                ))}
              </select>
            )}
          </Labeled>
        ) : null}
        <ol className="prose-text list-decimal space-y-1 rounded-lg bg-onyx-950 p-3 pl-8 text-slate-300">
          {way.steps.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
        {signIn ? (
          <Labeled label="Адрес за връщане" hint="Сложи го в настройките на приложението точно така.">
            {(id) => <input id={id} className="field" readOnly value={CALLBACK} onFocus={(event) => event.target.select()} />}
          </Labeled>
        ) : null}
        {way.fields.map((field) => (
          <Labeled key={field.name} label={`${field.label}${field.required ? "" : " (по желание)"}`} hint={field.hint || undefined}>
            {(id) => (
              <input
                id={id}
                className="field"
                type={field.secret ? "password" : field.name === "email" ? "email" : "text"}
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                required={field.required}
                value={values[field.name] || ""}
                onChange={(event) => setValues((current) => ({ ...current, [field.name]: event.target.value }))}
              />
            )}
          </Labeled>
        ))}
        <p className="hint">Ключовете се пазят заключени на твоя сървър, не се показват повече и ги ползва само {agent.name}.</p>
        <ErrorNote message={error} />
        {away ? (
          <a className="btn-primary w-full" href={away} target="_blank" rel="noopener noreferrer" onClick={onClose}>
            Продължи към входа
          </a>
        ) : (
          <button type="submit" className="btn-primary w-full sm:w-auto" disabled={Boolean(busy)}>
            {busy ? <Spinner /> : null}
            {signIn ? "Подготви входа" : busy ? "Проверявам…" : "Провери и свържи"}
          </button>
        )}
      </form>
    </Modal>
  );
}

export default function ConnectionsTab({ agent, onOpenRights }: { agent: Agent; onOpenRights?: () => void }) {
  const { busy, error, setError, run } = useAction();
  const load = useCallback(() => api<{ connectors: Connection[]; catalog: Service[] }>(forAgent("/api/connectors", agent.id)), [agent.id]);
  const list = useLoad(load);
  const [opened, setOpened] = useState<Service | null>(null);
  const [leaving, setLeaving] = useState<Connection | null>(null);
  const [checked, setChecked] = useState("");
  const { reload } = list;

  // The sign-in happens in another tab: coming back here shows whether it worked.
  useEffect(() => {
    const again = () => void reload();
    window.addEventListener("focus", again);
    return () => window.removeEventListener("focus", again);
  }, [reload]);

  return (
    <section className="space-y-3" aria-label="Свързани приложения">
      <p className="hint">
        {agent.name} чете от тях, когато го попиташ. Преди да изпрати, създаде или изтрие нещо, те пита.
        {onOpenRights ? (
          <button type="button" className="btn-quiet inline text-[#b4c4ff]" onClick={onOpenRights}>
            Промени правата
          </button>
        ) : null}
      </p>
      <ErrorNote message={error} onClose={() => setError("")} />
      <ErrorNote message={list.error} onRetry={() => void list.reload()} />
      {checked ? (
        <p role="status" className="text-sm text-emerald-300">
          {checked}
        </p>
      ) : null}
      {!list.data && list.loading ? <Loading /> : null}
      {(list.data?.catalog || []).map((service) => {
        const row = list.data?.connectors.find((item) => item.provider === service.provider);
        const saved = Boolean(row && row.status !== "disconnected");
        return (
          <article key={service.provider} className="card space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <h3 className="font-medium">{service.name}</h3>
                <p className="hint prose-text">{service.about}</p>
              </div>
              <Tag tone={row?.connected ? "good" : saved ? "bad" : "calm"}>{row?.connected ? "свързано" : saved ? "не работи" : "не е свързано"}</Tag>
            </div>
            {saved && row ? (
              <p className="prose-text text-sm">
                {row.account_label || "Без име на профил"}
                {row.last_health ? <span className="text-slate-400"> · проверено {formatDateTime(row.last_health)}</span> : null}
              </p>
            ) : null}
            {saved && row?.last_error ? <p className="prose-text text-sm text-rose-300">{row.last_error}</p> : null}
            <div className="flex flex-wrap gap-2">
              {saved && row ? (
                <button
                  type="button"
                  className="btn-soft"
                  disabled={Boolean(busy)}
                  onClick={() => {
                    setChecked("");
                    void run(`test-${row.provider}`, async () => {
                      const data = await send<{ connector: Connection }>(forAgent(`/api/connectors/${row.provider}/test`, agent.id), "POST");
                      if (data.connector.connected) setChecked(`${row.name}: връзката работи.`);
                      await list.reload();
                    });
                  }}
                >
                  {busy === `test-${row.provider}` ? <Spinner /> : null}
                  Провери
                </button>
              ) : null}
              <button type="button" className={saved ? "btn-soft" : "btn-primary w-full sm:w-auto"} disabled={Boolean(busy)} onClick={() => setOpened(service)}>
                {saved ? "Смени ключа" : "Свържи"}
              </button>
              {saved && row ? (
                <button type="button" className="btn-danger" disabled={Boolean(busy)} onClick={() => setLeaving(row)}>
                  Прекъсни
                </button>
              ) : null}
            </div>
          </article>
        );
      })}
      {opened ? <ConnectForm service={opened} agent={agent} onClose={() => setOpened(null)} onDone={list.reload} /> : null}
      {leaving ? (
        <Confirm
          title={`Да прекъсна ли ${leaving.name}?`}
          confirmLabel="Прекъсни"
          onClose={() => setLeaving(null)}
          onConfirm={async () => {
            await send(forAgent(`/api/connectors/${leaving.provider}/disconnect`, agent.id), "POST");
            await list.reload();
            setLeaving(null);
          }}
        >
          <p>Ключът се изтрива от сървъра и синхронизацията спира. Вече взетото остава при {agent.name}.</p>
        </Confirm>
      ) : null}
    </section>
  );
}
