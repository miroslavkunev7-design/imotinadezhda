import { FormEvent, useCallback, useState } from "react";
import { Agent, api, forAgent, send } from "./api";
import { formatDateTime } from "./format";
import { Icon } from "./icons";
import RunHistory, { Run, RunResult } from "./RunHistory";
import { Confirm, Empty, ErrorNote, Labeled, Loading, Panel, PanelHead, Spinner, Tag, useAction, useLoad } from "./ui";

type Automation = {
  id: string;
  name: string;
  enabled?: boolean;
  trigger_type?: string;
  trigger_config?: { at?: string };
  prompt_template?: string;
  /** The hour as the server understood it, in words. */
  schedule?: string;
  next_run_at?: string | null;
  hook_path?: string;
  has_secret?: boolean;
  /** Comes only once: right after the creation or with a new key. */
  webhook_secret?: string;
};

/** The hours end with „ч.“, and a sentence has one full stop. */
const sentence = (text: string) => (text.endsWith(".") ? text : `${text}.`);

/** A task for one time stops by itself when its hour has passed. */
const isOver = (item: Automation) => item.trigger_type === "once" && !item.enabled && Date.parse(item.trigger_config?.at || "") < Date.now();

function CopyRow({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState("");
  return (
    <div>
      <p className="text-xs text-slate-400">{label}</p>
      <div className="flex items-center gap-2">
        <code className="min-w-0 flex-1 break-all rounded-lg bg-onyx-950 px-2 py-2 text-xs">{value}</code>
        <button
          type="button"
          onClick={() =>
            // Without a secure page the browser has no clipboard: then the text is copied by hand.
            (navigator.clipboard ? navigator.clipboard.writeText(value) : Promise.reject(new Error()))
              .then(() => setCopied("Копирано"))
              .catch(() => setCopied("Маркирай го и го копирай"))
          }
          className="btn-icon text-slate-200 hover:bg-white/5"
          aria-label={`Копирай: ${label}`}
          title="Копирай"
        >
          <Icon name="copy" />
        </button>
      </div>
      <p role="status" className="text-xs text-emerald-300 empty:hidden">
        {copied}
      </p>
    </div>
  );
}

/** The address for another system. The key is shown once and only here. */
function Hook({ item, secret, busy, onNewKey }: { item: Automation; secret?: string; busy: boolean; onNewKey: () => void }) {
  if (!item.hook_path) return null;
  return (
    <div className="mt-3 space-y-2 rounded-xl border border-white/10 p-3 text-sm">
      <CopyRow label="Адрес, който другата система вика" value={`${window.location.origin}${item.hook_path}`} />
      {secret ? (
        <>
          <CopyRow label="Ключ" value={secret} />
          <p className="text-amber-200">Запази ключа сега. После не се показва, може само да се смени с нов.</p>
          <CopyRow label="Как се изпраща ключът (заглавие на заявката)" value={`Authorization: Bearer ${secret}`} />
        </>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <p className="hint min-w-0 flex-1">{item.has_secret ? "Ключът е даден при създаването и не се показва пак." : "Още няма ключ."}</p>
          <button type="button" disabled={busy} onClick={onNewKey} className="btn-soft">
            {busy ? <Spinner /> : null}
            Нов ключ
          </button>
        </div>
      )}
    </div>
  );
}

function Edit({ item, busy, onSave, onClose }: { item: Automation; busy: boolean; onSave: (text: string) => void; onClose: () => void }) {
  const [text, setText] = useState("");
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (text.trim()) onSave(text.trim());
      }}
      className="mt-3 space-y-2"
    >
      <Labeled label="Кажи наново кога и какво" hint={`Сега: ${sentence(item.schedule || "по график")} ${item.prompt_template || ""}`}>
        {(id) => (
          <input
            id={id}
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder="всеки ден в 8 направи кратък бриф"
            className="field"
          />
        )}
      </Labeled>
      <div className="flex flex-wrap gap-2">
        <button disabled={busy || !text.trim()} className="btn-primary">
          {busy ? <Spinner /> : null}
          Запази
        </button>
        <button type="button" onClick={onClose} className="btn-soft">
          Откажи
        </button>
      </div>
    </form>
  );
}

export default function AutomationsPanel({ agent }: { agent: Agent }) {
  const [text, setText] = useState("");
  const [told, setTold] = useState("");
  const [removing, setRemoving] = useState<Automation | null>(null);
  const [runs, setRuns] = useState<Record<string, Run>>({});
  const [secrets, setSecrets] = useState<Record<string, string>>({});
  const [open, setOpen] = useState<{ id: string; what: "history" | "edit" } | null>(null);
  const { busy, error, setError, run } = useAction();
  const load = useCallback(
    async () => (await api<{ automations?: Automation[] }>(forAgent("/api/automations", agent.id))).automations || [],
    [agent.id],
  );
  const list = useLoad(load);

  const keep = (row: Automation) => {
    if (row.webhook_secret) setSecrets((current) => ({ ...current, [row.id]: row.webhook_secret! }));
  };
  const patch = async (item: Automation, body: Record<string, unknown>) => {
    const data = await send<{ automation: Automation }>(forAgent(`/api/automations/${item.id}`, agent.id), "PATCH", body);
    keep(data.automation);
    await list.reload();
    return data.automation;
  };
  const toggle = (id: string, what: "history" | "edit") => setOpen((current) => (current?.id === id && current.what === what ? null : { id, what }));

  function create(event: FormEvent) {
    event.preventDefault();
    if (!text.trim()) return;
    void run("create", async () => {
      setTold("");
      const { automation } = await send<{ automation: Automation }>("/api/automations", "POST", { text: text.trim(), agent_id: agent.id });
      keep(automation);
      const next = automation.next_run_at ? ` Първо пускане: ${sentence(formatDateTime(automation.next_run_at))}` : "";
      setTold(`${sentence(`Разбрах го така: ${automation.schedule || "по график"}`)}${next}`);
      setText("");
      await list.reload();
    });
  }

  return (
    <Panel>
      <PanelHead title="Автоматизации" hint={`Кажи с думи какво и кога да прави ${agent.name} сам.`} />
      <form onSubmit={create} className="flex flex-col gap-2 sm:flex-row">
        <input
          value={text}
          onChange={(event) => setText(event.target.value)}
          aria-label="Нова автоматизация"
          placeholder="всеки ден в 9 направи кратък бриф"
          className="field"
        />
        <button disabled={busy === "create" || !text.trim()} className="btn-primary">
          {busy === "create" ? <Spinner /> : <Icon name="plus" />}
          Създай
        </button>
      </form>
      <p role="status" className="text-sm text-emerald-300 empty:hidden">
        {told}
      </p>
      <ErrorNote message={error} onClose={() => setError("")} />
      <ErrorNote message={list.error} onRetry={() => void list.reload()} />
      {!list.data && list.loading ? <Loading /> : null}
      {list.data && !list.data.length ? (
        <Empty title="Още няма автоматизации">
          Примери: „всеки понеделник в 10 провери новите търгове и ми кажи“, „утре в 9 ми напомни за огледа“, „когато дойде нов файл, обобщи го“.
        </Empty>
      ) : null}
      <ul className="space-y-3">
        {(list.data || []).map((item) => {
          const shown = open?.id === item.id ? open.what : "";
          const over = isOver(item);
          return (
            <li key={item.id} className="card">
              <div className="flex items-start justify-between gap-2">
                <h3 className="prose-text min-w-0 font-medium">{item.name}</h3>
                <Tag tone={item.enabled ? "good" : over ? "calm" : "warn"}>{item.enabled ? "включена" : over ? "приключила" : "на пауза"}</Tag>
              </div>
              <p className="hint mt-1 first-letter:uppercase">
                {item.schedule}
                {item.enabled && item.next_run_at ? ` · следващо пускане: ${formatDateTime(item.next_run_at)}` : ""}
              </p>
              {item.trigger_type === "file_watch" ? <p className="hint">Файлът се слага от „Настройки“, „Библиотека и файлове“, „За автоматизации“.</p> : null}
              {item.prompt_template && item.prompt_template !== item.name ? (
                <p className="prose-text mt-2 text-sm text-slate-300">{item.prompt_template}</p>
              ) : null}
              <Hook
                item={item}
                secret={secrets[item.id]}
                busy={busy === `key-${item.id}`}
                onNewKey={() => void run(`key-${item.id}`, () => patch(item, { new_secret: true }))}
              />
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={Boolean(busy)}
                  onClick={() =>
                    void run(`run-${item.id}`, async () => {
                      // The model may work for minutes, so the server does it in the background.
                      const data = await send<{ run: Run }>(forAgent(`/api/automations/${item.id}/run?wait=false`, agent.id), "POST");
                      setRuns((current) => ({ ...current, [item.id]: data.run }));
                      setOpen(null);
                    })
                  }
                  className="btn-soft"
                >
                  {busy === `run-${item.id}` ? <Spinner /> : null}
                  Изпълни сега
                </button>
                {over ? null : (
                  <button
                    type="button"
                    disabled={Boolean(busy)}
                    onClick={() => void run(`toggle-${item.id}`, () => patch(item, { enabled: !item.enabled }))}
                    className="btn-soft"
                  >
                    {item.enabled ? "Пауза" : "Включи"}
                  </button>
                )}
                <button type="button" aria-expanded={shown === "history"} onClick={() => toggle(item.id, "history")} className="btn-soft">
                  История
                </button>
                <button type="button" aria-expanded={shown === "edit"} onClick={() => toggle(item.id, "edit")} className="btn-soft">
                  {over ? "Нов час" : "Промени"}
                </button>
                <button
                  type="button"
                  onClick={() => setRemoving(item)}
                  className="btn-icon ml-auto text-slate-400 hover:text-rose-300"
                  aria-label={`Изтрий „${item.name}“`}
                  title="Изтрий"
                >
                  <Icon name="trash" />
                </button>
              </div>
              {shown === "edit" ? (
                <Edit
                  item={item}
                  busy={busy === `edit-${item.id}`}
                  onClose={() => setOpen(null)}
                  onSave={(words) =>
                    void run(`edit-${item.id}`, async () => {
                      const next = await patch(item, { text: words });
                      setTold(sentence(`Променено: ${next.schedule || "по график"}`));
                      setOpen(null);
                    })
                  }
                />
              ) : null}
              {shown === "history" ? <RunHistory automationId={item.id} agentId={agent.id} /> : null}
              {runs[item.id] && shown !== "history" ? (
                <div className="mt-3">
                  <RunResult key={runs[item.id].id} run={runs[item.id]} agentId={agent.id} onEnd={() => void list.reload()} />
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
      {removing ? (
        <Confirm
          title="Да изтрия ли автоматизацията?"
          confirmLabel="Изтрий"
          onClose={() => setRemoving(null)}
          onConfirm={async () => {
            await api(forAgent(`/api/automations/${removing.id}`, agent.id), { method: "DELETE" });
            setRemoving(null);
            await list.reload();
          }}
        >
          <p className="prose-text">„{removing.name}“ и историята на изпълненията ѝ ще бъдат изтрити.</p>
        </Confirm>
      ) : null}
    </Panel>
  );
}
