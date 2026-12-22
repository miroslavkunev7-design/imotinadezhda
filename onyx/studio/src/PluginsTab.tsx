import { ChangeEvent, useCallback, useRef, useState } from "react";
import { Agent, api, forAgent, send } from "./api";
import { count } from "./format";
import { POLICIES } from "./SettingsPanels";
import { Plugin, PluginCard, PluginTool, reviewUpload, UploadReview, waits } from "./integrations";
import { Confirm, Empty, ErrorNote, Labeled, Loading, Modal, Spinner, Tag, useAction, useLoad } from "./ui";

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

function Tools({ tools }: { tools: PluginTool[] }) {
  return (
    <ul className="space-y-1 text-sm">
      {tools.map((tool) => (
        <li key={tool.name}>
          <span className="font-medium">{tool.label || tool.name}</span>
          {tool.description ? <span className="text-slate-400"> · {tool.description}</span> : null}
        </li>
      ))}
    </ul>
  );
}

/** What the plugin may do is said before it is added, not after. */
function Rights({ plugin }: { plugin: PluginCard }) {
  return (
    <p className="hint">
      {plugin.network
        ? "Ползва интернет, затова пита преди всяко пускане. Данните, които му дадеш, излизат от сървъра."
        : "Работи в изолация: няма интернет, не вижда файловете, ключовете и паметта ти."}
    </p>
  );
}

/** Every function has its own right, the same four choices as in „Инструменти и права“. */
function Functions({ plugin, agent, onDone }: { plugin: Plugin; agent: Agent; onDone: () => Promise<void> }) {
  const { busy, error, setError, run } = useAction();
  return (
    <div className="space-y-2">
      {plugin.tools.map((tool) => (
        <div key={tool.name} className="flex flex-col gap-2 rounded-lg bg-onyx-950 p-3 text-sm md:flex-row md:items-center">
          <p className="prose-text min-w-0 flex-1">
            <span className="font-medium">{tool.label || tool.name}</span>
            {tool.description ? <span className="block text-xs text-slate-400">{tool.description}</span> : null}
          </p>
          <select
            aria-label={`Права за: ${tool.label || tool.name}`}
            className="field shrink-0 md:w-56"
            value={tool.policy}
            disabled={Boolean(busy)}
            onChange={(event) => {
              const policy = event.target.value;
              void run(tool.name, async () => {
                await send("/api/permissions/tools", "PUT", { tool_name: tool.policy_name, policy, agent_id: agent.id });
                await onDone();
              });
            }}
          >
            {POLICIES.map((policy) => (
              <option key={policy.id} value={policy.id}>
                {policy.label}
              </option>
            ))}
          </select>
        </div>
      ))}
      <ErrorNote message={error} onClose={() => setError("")} />
    </div>
  );
}

function TryTool({ plugin, agent, onClose }: { plugin: Plugin; agent: Agent; onClose: () => void }) {
  const { busy, error, run } = useAction();
  const [chosen, setChosen] = useState(plugin.tools[0]?.name || "");
  const [values, setValues] = useState<Record<string, string>>({});
  const [result, setResult] = useState("");
  const tool = plugin.tools.find((item) => item.name === chosen);
  return (
    <Modal title={`Проба: ${plugin.name}`} onClose={onClose}>
      <form
        className="space-y-3"
        onSubmit={(event) => {
          event.preventDefault();
          setResult("");
          void run("try", async () => {
            const given = Object.fromEntries(Object.entries(values).filter(([, value]) => value.trim()));
            const data = await send<{ text?: string }>(`/api/plugins/${plugin.id}/call`, "POST", { tool: chosen, arguments: given, agent_id: agent.id });
            setResult(waits(data) || data.text || "Готово.");
          });
        }}
      >
        {plugin.tools.length > 1 ? (
          <Labeled label="Какво да направи">
            {(id) => (
              <select
                id={id}
                className="field"
                value={chosen}
                onChange={(event) => {
                  setChosen(event.target.value);
                  setValues({});
                  setResult("");
                }}
              >
                {plugin.tools.map((item) => (
                  <option key={item.name} value={item.name}>
                    {item.label || item.name}
                  </option>
                ))}
              </select>
            )}
          </Labeled>
        ) : null}
        {Object.entries(tool?.parameters || {}).map(([name, about]) => (
          <Labeled
            key={name}
            label={`${capital(about.label || about.description || name)}${tool?.required.includes(name) ? "" : " (по желание)"}`}
            hint={about.format === "file" ? "Името на файл от „Файлове“ на този агент." : undefined}
          >
            {(id) => (
              <input
                id={id}
                className="field"
                value={values[name] || ""}
                required={tool?.required.includes(name)}
                inputMode={about.type === "number" ? "decimal" : undefined}
                onChange={(event) => setValues((current) => ({ ...current, [name]: event.target.value }))}
              />
            )}
          </Labeled>
        ))}
        <ErrorNote message={error} />
        {result ? (
          <p role="status" className="prose-text whitespace-pre-wrap rounded-lg bg-onyx-950 p-3 text-sm">
            {result}
          </p>
        ) : null}
        <button type="submit" className="btn-primary" disabled={Boolean(busy) || !tool}>
          {busy ? <Spinner /> : null}
          Пробвай
        </button>
      </form>
    </Modal>
  );
}

function Review({ review, agent, onClose, onDone }: { review: UploadReview; agent: Agent; onClose: () => void; onDone: () => Promise<void> }) {
  const { busy, error, run } = useAction();
  return (
    <Modal title={`Добавяне на „${review.name}“`} onClose={onClose}>
      <div className="space-y-3 text-sm">
        {review.description ? <p className="prose-text">{review.description}</p> : null}
        <Rights plugin={review} />
        <Tools tools={review.tools} />
        <details>
          <summary className="flex min-h-11 items-center">{count(review.files.length, "файл", "файла")} в архива</summary>
          <ul className="hint space-y-1">
            {review.files.map((file) => (
              <li key={file.name} className="prose-text">
                {file.name} · {Math.max(1, Math.round(file.size / 1024))} KB
              </li>
            ))}
          </ul>
        </details>
        {review.replaces ? <p className="text-amber-200">Ще замени разширението със същото име, което вече имаш.</p> : null}
        <p className="hint">Добавяй само разширения, на чийто автор вярваш.</p>
        <ErrorNote message={error} />
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className="btn-soft" onClick={onClose}>
            Откажи
          </button>
          <button
            type="button"
            className="btn-primary"
            disabled={Boolean(busy)}
            onClick={() =>
              void run("install", async () => {
                await send("/api/plugins/install", "POST", { upload_id: review.upload_id, agent_id: agent.id });
                await onDone();
                onClose();
              })
            }
          >
            {busy ? <Spinner /> : null}
            Добави
          </button>
        </div>
      </div>
    </Modal>
  );
}

export default function PluginsTab({ agent }: { agent: Agent }) {
  const { busy, error, setError, run } = useAction();
  const load = useCallback(() => api<{ plugins: Plugin[]; catalog: PluginCard[] }>(forAgent("/api/plugins", agent.id)), [agent.id]);
  const list = useLoad(load);
  const picker = useRef<HTMLInputElement>(null);
  const folder = useRef<HTMLInputElement | null>(null);
  const [review, setReview] = useState<UploadReview | null>(null);
  const [trying, setTrying] = useState<Plugin | null>(null);
  const [removing, setRemoving] = useState<Plugin | null>(null);
  const [warning, setWarning] = useState("");
  const mine = list.data?.plugins || [];
  const upload = (event: ChangeEvent<HTMLInputElement>) => {
    const files = [...(event.target.files || [])];
    event.target.value = "";
    if (files.length) void run("upload", async () => setReview(await reviewUpload(files, agent.id)));
  };
  const more = (list.data?.catalog || []).filter((item) => !mine.some((plugin) => plugin.id === item.id));

  return (
    <section className="space-y-3" aria-label="Разширения">
      <p className="hint">Малки програми за една работа. {agent.name} ги ползва сам, когато въпросът е за тях.</p>
      <ErrorNote message={error} onClose={() => setError("")} />
      <ErrorNote message={list.error} onRetry={() => void list.reload()} />
      <ErrorNote message={warning} onClose={() => setWarning("")} />
      {!list.data && list.loading ? <Loading /> : null}
      {list.data && !mine.length ? <Empty title="Още няма добавени разширения">Избери от готовите по-долу или качи свое.</Empty> : null}
      {mine.map((plugin) => (
        <article key={plugin.id} className="card space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              <h3 className="font-medium">{plugin.name}</h3>
              <p className="hint prose-text">{plugin.description}</p>
            </div>
            <Tag tone={plugin.enabled ? "good" : "warn"}>{plugin.enabled ? "включено" : "изключено"}</Tag>
          </div>
          <Functions plugin={plugin} agent={agent} onDone={list.reload} />
          <Rights plugin={plugin} />
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-primary" disabled={Boolean(busy) || !plugin.enabled} onClick={() => setTrying(plugin)}>
              Пробвай
            </button>
            <button
              type="button"
              className="btn-soft"
              disabled={Boolean(busy)}
              onClick={() =>
                void run(plugin.id, async () => {
                  await send(forAgent(`/api/plugins/${plugin.id}/${plugin.enabled ? "disable" : "enable"}`, agent.id), "POST");
                  await list.reload();
                })
              }
            >
              {plugin.enabled ? "Изключи" : "Включи"}
            </button>
            <button type="button" className="btn-danger" disabled={Boolean(busy)} onClick={() => setRemoving(plugin)}>
              Премахни
            </button>
          </div>
        </article>
      ))}
      {more.length ? <h3 className="pt-2 text-base font-semibold">Готови за добавяне</h3> : null}
      {more.map((item) => (
        <article key={item.id} className="row space-y-3">
          <div>
            <h4 className="font-medium">{item.name}</h4>
            <p className="hint prose-text">{item.description}</p>
          </div>
          <Rights plugin={item} />
          <button
            type="button"
            className="btn-primary w-full sm:w-auto"
            disabled={Boolean(busy)}
            onClick={() =>
              void run(item.id, async () => {
                const data = await send<{ plugin?: Plugin }>("/api/plugins/install", "POST", { plugin_id: item.id, agent_id: agent.id });
                setWarning(data.plugin?.warning || "");
                await list.reload();
              })
            }
          >
            {busy === item.id ? <Spinner /> : null}
            Добави
          </button>
        </article>
      ))}
      <div className="row space-y-3">
        <div>
          <h3 className="font-medium">Свое разширение</h3>
          <p className="hint">Качи го като архив (.zip) или папка. Първо ще видиш какво прави и какво иска, и чак тогава решаваш.</p>
        </div>
        <input
          ref={picker}
          type="file"
          accept=".zip,application/zip"
          className="hidden"
          aria-label="Архив с разширение"
          onChange={upload}
        />
        <input
          ref={(input) => {
            input?.setAttribute("webkitdirectory", "");
            folder.current = input;
          }}
          type="file"
          multiple
          className="hidden"
          aria-label="Папка с разширение"
          onChange={upload}
        />
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-soft" disabled={Boolean(busy)} onClick={() => picker.current?.click()}>
            {busy === "upload" ? <Spinner /> : null}
            Качи архив
          </button>
          <button type="button" className="btn-soft" disabled={Boolean(busy)} onClick={() => folder.current?.click()}>
            Качи папка
          </button>
        </div>
      </div>
      {review ? <Review review={review} agent={agent} onClose={() => setReview(null)} onDone={list.reload} /> : null}
      {trying ? <TryTool plugin={trying} agent={agent} onClose={() => setTrying(null)} /> : null}
      {removing ? (
        <Confirm
          title={`Да премахна ли „${removing.name}“?`}
          confirmLabel="Премахни"
          onClose={() => setRemoving(null)}
          onConfirm={async () => {
            await api(forAgent(`/api/plugins/${removing.id}`, agent.id), { method: "DELETE" });
            await list.reload();
            setRemoving(null);
          }}
        >
          <p>{agent.name} вече няма да може да го ползва.</p>
        </Confirm>
      ) : null}
    </section>
  );
}
