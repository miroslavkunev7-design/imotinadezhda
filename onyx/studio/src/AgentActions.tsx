import { FormEvent, useRef, useState } from "react";
import { Agent, api, errorText, MemoryScope, saveBlob, send } from "./api";
import { count } from "./format";
import { Icon } from "./icons";
import { Choice, Confirm, ErrorNote, Labeled, Modal, Spinner, Toggle, useAction } from "./ui";

type Counts = Record<string, number>;

const PARTS: Array<{ id: string; label: string; one: string; many: string }> = [
  { id: "teachings", label: "Лични уроци", one: "личен урок", many: "лични урока" },
  { id: "learned", label: "Научено от проучвания", one: "запис от проучвания", many: "записа от проучвания" },
  { id: "memories", label: "Спомени", one: "спомен", many: "спомена" },
  { id: "permissions", label: "Права на инструментите", one: "право за инструмент", many: "права за инструменти" },
  { id: "skills", label: "Умения", one: "умение", many: "умения" },
  { id: "routines", label: "Автоматизации", one: "автоматизация", many: "автоматизации" },
];

export const MEMORY_CHOICES: Array<{ id: MemoryScope; label: string; hint: string }> = [
  { id: "isolated", label: "Собствена памет (препоръчано)", hint: "Пази спомените и файловете си отделно от другите агенти." },
  { id: "shared", label: "Обща памет", hint: "Споделя спомени и файлове с другите агенти на обща памет." },
];

function Totals({ counts }: { counts: Counts }) {
  const rows = PARTS.filter((part) => Number(counts[part.id]) > 0);
  if (!rows.length) return <p>Пренесени са само настройките му.</p>;
  return (
    <ul className="space-y-1">
      {rows.map((part) => (
        <li key={part.id} className="flex items-center gap-2">
          <Icon name="check" className="h-4 w-4 text-emerald-300" />
          {count(Number(counts[part.id]), part.one, part.many)}
        </li>
      ))}
    </ul>
  );
}

export function CreateAgent({ onCreated, onClose }: { onCreated: (agent: Agent) => void; onClose: () => void }) {
  const [name, setName] = useState("");
  const [role, setRole] = useState("");
  const [scope, setScope] = useState<MemoryScope>("isolated");
  const { busy, error, run } = useAction();

  function submit(event: FormEvent) {
    event.preventDefault();
    const title = name.trim();
    if (!title) return;
    void run("create", async () => {
      const data = await send<{ agent: Agent }>("/api/agents", "POST", {
        name: title,
        role: role.trim() || null,
        system_prompt: `Ти си ${title} – локален агент на Миро.${role.trim() ? ` Занимаваш се с: ${role.trim()}.` : ""}`,
        default_mode: "ops",
        memory_scope: scope,
      });
      onCreated(data.agent);
    });
  }

  return (
    <Modal title="Нов агент" onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <Labeled label="Име">
          {(id) => (
            <input
              id={id}
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={80}
              required
              className="field"
              placeholder="напр. Асистент за имоти"
            />
          )}
        </Labeled>
        <Labeled label="С какво ще се занимава (по желание)">
          {(id) => (
            <input
              id={id}
              value={role}
              onChange={(event) => setRole(event.target.value)}
              maxLength={160}
              className="field"
              placeholder="напр. огледи и оценки в София"
            />
          )}
        </Labeled>
        <Choice legend="Памет" value={scope} options={MEMORY_CHOICES} onChange={setScope} />
        <ErrorNote message={error} />
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="btn-soft">
            Откажи
          </button>
          <button disabled={Boolean(busy) || !name.trim()} className="btn-primary">
            {busy ? <Spinner /> : null}
            Създай
          </button>
        </div>
      </form>
    </Modal>
  );
}

function CloneAgent({ agent, onDone, onClose }: { agent: Agent; onDone: (agent: Agent) => void; onClose: () => void }) {
  const [name, setName] = useState(`${agent.name} – копие`);
  const [include, setInclude] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(PARTS.map((part) => [part.id, part.id !== "routines"])),
  );
  const [made, setMade] = useState<{ agent: Agent; copied: Counts } | null>(null);
  const { busy, error, run } = useAction();

  if (made) {
    return (
      <Modal title="Копието е готово" onClose={() => onDone(made.agent)}>
        <div className="space-y-4 text-sm text-slate-300">
          <p className="prose-text">Създаден е „{made.agent.name}“. Пренесено:</p>
          <Totals counts={made.copied} />
          {made.copied.routines ? <p>Копираните автоматизации са на пауза, за да не се пускат двойно.</p> : null}
          <button type="button" onClick={() => onDone(made.agent)} className="btn-primary w-full">
            Отвори копието
          </button>
        </div>
      </Modal>
    );
  }
  return (
    <Modal title={`Копие на ${agent.name}`} onClose={onClose}>
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          void run("clone", async () => {
            const data = await send<{ agent: Agent; copied?: Counts }>(`/api/agents/${agent.id}/clone`, "POST", {
              name: name.trim() || undefined,
              include,
            });
            setMade({ agent: data.agent, copied: data.copied || {} });
          });
        }}
      >
        <Labeled label="Име на копието">
          {(id) => <input id={id} value={name} onChange={(event) => setName(event.target.value)} maxLength={80} className="field" />}
        </Labeled>
        <fieldset>
          <legend className="text-sm font-medium">Какво да се пренесе</legend>
          <div className="mt-1 divide-y divide-white/5">
            {PARTS.map((part) => (
              <Toggle
                key={part.id}
                label={part.label}
                hint={part.id === "routines" ? "Копират се на пауза." : undefined}
                checked={include[part.id]}
                onChange={(on) => setInclude((current) => ({ ...current, [part.id]: on }))}
              />
            ))}
          </div>
        </fieldset>
        <ErrorNote message={error} />
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="btn-soft">
            Откажи
          </button>
          <button disabled={Boolean(busy)} className="btn-primary">
            {busy ? <Spinner /> : <Icon name="copy" className="h-4 w-4" />}
            Направи копие
          </button>
        </div>
      </form>
    </Modal>
  );
}

async function exportAgent(agent: Agent, memories: boolean) {
  const data = await api<{ filename?: string; profile: unknown }>(`/api/agents/${agent.id}/export?memories=${memories}`);
  saveBlob(
    new Blob([JSON.stringify(data.profile, null, 2)], { type: "application/json" }),
    data.filename || `${agent.slug || "agent"}.json`,
  );
}

function ExportAgent({ agent, onClose }: { agent: Agent; onClose: () => void }) {
  const [memories, setMemories] = useState(true);
  const { busy, error, run } = useAction();
  return (
    <Modal title={`Изнасяне на ${agent.name}`} onClose={onClose}>
      <div className="space-y-4 text-sm text-slate-300">
        <p>
          Сваля се един файл с инструкциите, уроците, наученото, правата, уменията и автоматизациите. Пароли и ключове не влизат в него.
        </p>
        <Toggle label="Включи и спомените" hint="Може да съдържат лични неща. Изключи, ако ще даваш файла на друг." checked={memories} onChange={setMemories} />
        <ErrorNote message={error} />
        <button
          type="button"
          disabled={Boolean(busy)}
          onClick={async () => {
            if (await run("export", () => exportAgent(agent, memories))) onClose();
          }}
          className="btn-primary w-full"
        >
          {busy ? <Spinner /> : <Icon name="download" />}
          Свали файла
        </button>
      </div>
    </Modal>
  );
}

function DeleteAgent({ agent, onDeleted, onClose }: { agent: Agent; onDeleted: () => void; onClose: () => void }) {
  const { busy, error, run } = useAction();
  return (
    <Confirm
      title={`Да изтрия ли „${agent.name}“?`}
      confirmLabel="Изтрий завинаги"
      onClose={onClose}
      onConfirm={async () => {
        await api(`/api/agents/${agent.id}`, { method: "DELETE" });
        onDeleted();
      }}
      extra={
        <button type="button" disabled={Boolean(busy)} onClick={() => void run("export", () => exportAgent(agent, true))} className="btn-quiet w-full sm:mr-auto sm:w-auto">
          {busy ? <Spinner /> : <Icon name="download" className="h-4 w-4" />}
          Първо свали копие
        </button>
      }
    >
      <p>Това не може да се върне. Заедно с агента се изтриват:</p>
      <ul className="list-disc space-y-1 pl-5">
        <li>инструкциите и настройките му</li>
        <li>личните му уроци и наученото от проучвания</li>
        <li>{agent.memory_scope === "isolated" ? "собствените му спомени и разговори" : "разговорите му и спомените, записани от него"}</li>
        <li>автоматизациите, правата и чакащите одобрения</li>
      </ul>
      <ErrorNote message={error} />
    </Confirm>
  );
}

export function AgentActions({
  agent,
  onOpenAgent,
  onDeleted,
}: {
  agent: Agent;
  onOpenAgent: (agent: Agent) => void;
  onDeleted: (agent: Agent) => void;
}) {
  const [open, setOpen] = useState<"" | "clone" | "export" | "delete">("");
  const close = () => setOpen("");
  return (
    <section className="card space-y-3">
      <h3 className="font-medium">Копие, изнасяне и изтриване</h3>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => setOpen("clone")} className="btn-soft">
          <Icon name="copy" className="h-4 w-4" />
          Направи копие
        </button>
        <button type="button" onClick={() => setOpen("export")} className="btn-soft">
          <Icon name="download" className="h-4 w-4" />
          Изнеси във файл
        </button>
        {agent.is_default ? null : (
          <button type="button" onClick={() => setOpen("delete")} className="btn-quiet text-rose-300 hover:text-rose-200">
            <Icon name="trash" className="h-4 w-4" />
            Изтрий агента
          </button>
        )}
      </div>
      {agent.is_default ? <p className="hint">Това е основният агент и не може да се изтрие.</p> : null}
      {open === "clone" ? <CloneAgent agent={agent} onDone={onOpenAgent} onClose={close} /> : null}
      {open === "export" ? <ExportAgent agent={agent} onClose={close} /> : null}
      {open === "delete" ? <DeleteAgent agent={agent} onDeleted={() => onDeleted(agent)} onClose={close} /> : null}
    </section>
  );
}

export function ImportAgent({ onDone }: { onDone: (agent: Agent) => void }) {
  const picker = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<{ agent: Agent; imported: Counts; skipped: string[] } | null>(null);

  async function read(file: File) {
    setBusy(true);
    setError("");
    try {
      let data: unknown;
      try {
        data = JSON.parse(await file.text());
      } catch {
        throw new Error("Файлът не е от Onyx или е повреден.");
      }
      const row = data && typeof data === "object" ? (data as Record<string, unknown>) : {};
      const profile = (row.profile && typeof row.profile === "object" ? row.profile : row) as Record<string, unknown>;
      if (profile.format !== "onyx-agent") throw new Error("Този файл не съдържа агент от Onyx.");
      const saved = await send<{ agent: Agent; imported?: Counts; skipped?: string[] }>("/api/agents/import", "POST", { profile });
      setResult({ agent: saved.agent, imported: saved.imported || {}, skipped: saved.skipped || [] });
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  function finish(agent: Agent) {
    // On a wide screen the sidebar stays, so the summary has to be closed here.
    setResult(null);
    onDone(agent);
  }

  return (
    <>
      <button type="button" disabled={busy} onClick={() => picker.current?.click()} className="btn-soft w-full">
        {busy ? <Spinner /> : <Icon name="upload" className="h-4 w-4" />}
        Внеси агент от файл
      </button>
      <input
        ref={picker}
        type="file"
        accept="application/json,.json"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void read(file);
        }}
      />
      <ErrorNote message={error} onClose={() => setError("")} />
      {result ? (
        <Modal title="Агентът е внесен" onClose={() => finish(result.agent)}>
          <div className="space-y-4 text-sm text-slate-300">
            <p className="prose-text">„{result.agent.name}“ е готов. Внесено:</p>
            <Totals counts={result.imported} />
            {result.skipped.length ? (
              <div className="rounded-xl bg-amber-400/10 p-3 text-amber-100">
                <p className="font-medium">Обърни внимание:</p>
                <ul className="mt-1 list-disc space-y-1 pl-5">
                  {result.skipped.map((item, index) => (
                    <li key={index} className="prose-text">
                      {item}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            <button type="button" onClick={() => finish(result.agent)} className="btn-primary w-full">
              Отвори агента
            </button>
          </div>
        </Modal>
      ) : null}
    </>
  );
}
