import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { Agent, uploadFile } from "./api";
import { newConversation, openConversation } from "./chat";
import { conversationOf, patchConversation } from "./chatState";
import Decisions from "./Decisions";
import { agoWords, count, Tone } from "./format";
import { Icon } from "./icons";
import {
  addProjectFile,
  deleteProject,
  loadProjects,
  Project,
  ProjectDraft,
  ProjectFile,
  READABLE,
  readProject,
  removeProjectFile,
  saveProject,
  STATUSES,
  useProjects,
} from "./projects";
import { sessionTitle } from "./sessions";
import { Confirm, Empty, ErrorNote, Labeled, Loading, Modal, Panel, PanelHead, Spinner, Tag, useAction, useLoad } from "./ui";

const TONES: Record<string, Tone> = { active: "good", paused: "warn", done: "calm" };
const STATES: Record<ProjectFile["state"], { label: string; tone: Tone }> = {
  reading: { label: "чете се", tone: "calm" },
  ready: { label: "прочетен", tone: "good" },
  failed: { label: "не е прочетен", tone: "bad" },
};
const READING_MS = 2_000;

type Props = { agent: Agent; onOpenChat: () => void };

export default function ProjectsPanel({ agent, onOpenChat }: Props) {
  const { items, error } = useProjects(agent.id);
  const [openId, setOpenId] = useState("");
  const [creating, setCreating] = useState(false);
  useEffect(() => void loadProjects(agent.id).catch(() => undefined), [agent.id]);

  if (openId) return <Details agent={agent} id={openId} onBack={() => setOpenId("")} onOpenChat={onOpenChat} />;
  return (
    <Panel>
      <PanelHead
        title="Проекти"
        hint={`Указания, решения и файлове на едно място. ${agent.name} ги ползва в разговорите по проекта.`}
      >
        <button type="button" onClick={() => setCreating(true)} className="btn-primary">
          <Icon name="plus" />
          Нов проект
        </button>
      </PanelHead>
      <ErrorNote message={error} onRetry={() => void loadProjects(agent.id).catch(() => undefined)} />
      {!items && !error ? <Loading /> : null}
      {items && !items.length ? (
        <Empty title="Още няма проекти">Създай проект за сделка или обект и добави договорите и бележките към него.</Empty>
      ) : null}
      <ul className="grid gap-3 sm:grid-cols-2">
        {(items || []).map((item) => (
          <li key={item.id}>
            <button type="button" onClick={() => setOpenId(item.id)} className="card h-full w-full text-left hover:border-white/25">
              <span className="flex items-start justify-between gap-2">
                <span className="prose-text min-w-0 font-medium">{item.name}</span>
                <Tag tone={TONES[item.status] || "calm"}>{item.status_label}</Tag>
              </span>
              {item.summary ? <span className="prose-text mt-1 line-clamp-3 block text-sm text-slate-300">{item.summary}</span> : null}
              <span className="mt-2 block text-xs text-slate-400">
                {count(item.files || 0, "файл", "файла")} · {count(item.sessions || 0, "разговор", "разговора")} · {agoWords(item.updated_at)}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {creating ? (
        <Modal title="Нов проект" onClose={() => setCreating(false)}>
          <ProjectForm
            agent={agent}
            onSaved={(project) => {
              setCreating(false);
              setOpenId(project.id);
            }}
            onCancel={() => setCreating(false)}
          />
        </Modal>
      ) : null}
    </Panel>
  );
}

function ProjectForm({ agent, project, onSaved, onCancel }: { agent: Agent; project?: Project; onSaved: (saved: Project) => void; onCancel: () => void }) {
  const [draft, setDraft] = useState<ProjectDraft>({
    name: project?.name || "",
    status: project?.status || "active",
    summary: project?.summary || "",
    next_steps: project?.next_steps || "",
    instructions: project?.instructions || "",
  });
  const { busy, error, run } = useAction();
  const edit = (key: keyof ProjectDraft, value: string) => setDraft((current) => ({ ...current, [key]: value }));
  function submit(event: FormEvent) {
    event.preventDefault();
    if (!draft.name.trim()) return;
    void run("save", async () => onSaved(await saveProject(agent.id, project?.id || "", { ...draft, name: draft.name.trim() })));
  }
  const area = (key: "instructions" | "summary" | "next_steps", label: string, placeholder: string, hint?: string) => (
    <Labeled label={label} hint={hint}>
      {(id) => (
        <textarea
          id={id}
          value={draft[key]}
          onChange={(event) => edit(key, event.target.value)}
          rows={3}
          maxLength={4000}
          placeholder={placeholder}
          className="field resize-y"
        />
      )}
    </Labeled>
  );
  return (
    <form onSubmit={submit} className="space-y-4">
      <Labeled label="Име">
        {(id) => (
          <input
            id={id}
            value={draft.name}
            onChange={(event) => edit("name", event.target.value)}
            maxLength={160}
            data-focus
            placeholder="напр. Сграда Дунав"
            className="field"
          />
        )}
      </Labeled>
      <Labeled label="Докъде е">
        {(id) => (
          <select id={id} value={draft.status} onChange={(event) => edit("status", event.target.value)} className="field">
            {STATUSES.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
            {STATUSES.some((item) => item.id === draft.status) ? null : <option value={draft.status}>{draft.status}</option>}
          </select>
        )}
      </Labeled>
      {area("instructions", "Указания", "напр. Всички цени се дават без ДДС.", "Спазват се във всеки отговор в разговорите по проекта.")}
      {area("summary", "Накратко", "Какво е това и за кого е")}
      {area("next_steps", "Следващи стъпки", "напр. Акт 15, оферта от майстора")}
      <ErrorNote message={error} />
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" onClick={onCancel} className="btn-soft">
          Откажи
        </button>
        <button disabled={Boolean(busy) || !draft.name.trim()} className="btn-primary">
          {busy ? <Spinner /> : null}
          Запази
        </button>
      </div>
    </form>
  );
}

function Details({ agent, id, onBack, onOpenChat }: Props & { id: string; onBack: () => void }) {
  const load = useCallback(() => readProject(agent.id, id), [agent.id, id]);
  const { data, error: loadError, reload } = useLoad(load);
  const { busy, error, setError, run } = useAction();
  const [editing, setEditing] = useState(false);
  const [removing, setRemoving] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const reading = Boolean(data?.files.some((file) => file.state === "reading"));

  useEffect(() => {
    if (!reading) return;
    const timer = window.setInterval(() => void reload(), READING_MS);
    return () => window.clearInterval(timer);
  }, [reading, reload]);

  const back = (
    <button type="button" onClick={onBack} className="btn-quiet -ml-3">
      <Icon name="up" className="h-4 w-4 -rotate-90" />
      Всички проекти
    </button>
  );
  if (!data) {
    return (
      <Panel>
        {back}
        {loadError ? <ErrorNote message={loadError} onRetry={() => void reload()} /> : <Loading />}
      </Panel>
    );
  }
  const { project, files, decisions, sessions } = data;

  async function addFiles(chosen: File[]) {
    await run("file", async () => {
      for (const file of chosen) await addProjectFile(agent.id, id, await uploadFile(file, agent.id));
    });
    await reload();
  }

  return (
    <Panel>
      {back}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 basis-56">
          <h2 className="prose-text text-lg font-semibold">{project.name}</h2>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-400">
            <Tag tone={TONES[project.status] || "calm"}>{project.status_label}</Tag>
            променен {agoWords(project.updated_at)}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => {
              newConversation(agent.id, id);
              onOpenChat();
            }}
            className="btn-primary"
          >
            <Icon name="chat" />
            Нов разговор по проекта
          </button>
          <button type="button" onClick={() => setEditing(true)} className="btn-soft">
            Промени
          </button>
          <button type="button" onClick={() => setRemoving(true)} className="btn-icon text-slate-400 hover:text-rose-300" aria-label={`Изтрий проекта „${project.name}“`}>
            <Icon name="trash" />
          </button>
        </div>
      </div>
      <ErrorNote message={error} onClose={() => setError("")} />
      <ErrorNote message={loadError} onRetry={() => void reload()} />

      {project.instructions || project.summary || project.next_steps ? (
        <div className="card space-y-3">
          {[
            { label: "Указания", text: project.instructions },
            { label: "Накратко", text: project.summary },
            { label: "Следващи стъпки", text: project.next_steps },
          ].map((part) =>
            part.text ? (
              <div key={part.label}>
                <h3 className="text-sm font-medium text-slate-400">{part.label}</h3>
                <p className="prose-text whitespace-pre-wrap text-[15px]">{part.text}</p>
              </div>
            ) : null,
          )}
        </div>
      ) : null}

      <section aria-label="Файлове на проекта" className="space-y-2">
        <PanelHead title="Файлове" hint="PDF, Word, Excel, CSV, текст и снимки. Отговорите цитират от кой файл са.">
          <button type="button" disabled={busy === "file"} onClick={() => picker.current?.click()} className="btn-soft">
            {busy === "file" ? <Spinner /> : <Icon name="upload" className="h-4 w-4" />}
            Добави файл
          </button>
          <input
            ref={picker}
            type="file"
            hidden
            multiple
            accept={READABLE}
            aria-label="Файл за проекта"
            onChange={(event) => {
              const chosen = [...(event.target.files || [])];
              event.target.value = "";
              if (chosen.length) void addFiles(chosen);
            }}
          />
        </PanelHead>
        {files.length ? null : <p className="hint">Още няма файлове.</p>}
        <ul className="space-y-2">
          {files.map((file) => (
            <li key={file.id} className="row flex items-center gap-2">
              <Icon name="file" className="h-5 w-5 text-slate-400" />
              <div className="min-w-0 flex-1">
                <p className="prose-text text-sm">{file.title}</p>
                <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-400">
                  <Tag tone={STATES[file.state].tone}>{STATES[file.state].label}</Tag>
                  {file.note}
                </p>
              </div>
              <button
                type="button"
                disabled={Boolean(busy)}
                onClick={() => void run(file.id, () => removeProjectFile(agent.id, id, file.id).then(reload))}
                className="btn-icon -mr-1 text-slate-400 hover:text-rose-300"
                aria-label={`Махни „${file.title}“ от проекта`}
                title="Файлът остава в папката на агента"
              >
                {busy === file.id ? <Spinner /> : <Icon name="close" />}
              </button>
            </li>
          ))}
        </ul>
      </section>

      <Decisions
        agent={agent}
        projectId={id}
        rows={decisions}
        hint="Решеното в разговорите по проекта се записва само. По-новото важи пред по-старото."
        onChanged={reload}
      />

      <section aria-label="Разговори по проекта" className="space-y-2">
        <h2 className="text-lg font-semibold">Разговори</h2>
        {sessions.length ? null : <p className="hint">Още няма разговори по този проект.</p>}
        <ul className="space-y-2">
          {sessions.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                onClick={() => {
                  void openConversation(agent.id, item.id);
                  onOpenChat();
                }}
                className="row min-h-11 w-full text-left hover:bg-onyx-700"
              >
                <span className="prose-text line-clamp-2 text-sm">{sessionTitle(item.title)}</span>
                <span className="mt-0.5 block text-xs text-slate-400">{agoWords(item.updated_at)}</span>
              </button>
            </li>
          ))}
        </ul>
      </section>

      {editing ? (
        <Modal title="Промени проекта" onClose={() => setEditing(false)}>
          <ProjectForm
            agent={agent}
            project={project}
            onCancel={() => setEditing(false)}
            onSaved={() => {
              setEditing(false);
              void reload();
            }}
          />
        </Modal>
      ) : null}
      {removing ? (
        <Confirm
          title="Да изтрия ли проекта?"
          confirmLabel="Изтрий проекта"
          onClose={() => setRemoving(false)}
          onConfirm={async () => {
            await deleteProject(agent.id, id);
            if (conversationOf(agent.id).project === id) patchConversation(agent.id, { project: undefined });
            onBack();
          }}
        >
          <p className="prose-text">
            „{project.name}“ ще бъде изтрит с указанията си. Разговорите, решенията и самите файлове остават.
          </p>
        </Confirm>
      ) : null}
    </Panel>
  );
}
