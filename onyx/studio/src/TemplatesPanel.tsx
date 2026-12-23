import { useCallback, useRef, useState } from "react";
import { downloadFile } from "./api";
import { FilledTemplate, Template, copyTemplate, fillTemplate, listTemplates, uploadTemplate } from "./files";
import { Icon } from "./icons";
import { Empty, ErrorNote, Labeled, Loading, Spinner, Tag, useAction, useLoad } from "./ui";

/** „опис.вещ“ and „опис.брой“ are the columns of one list with as many rows as needed. */
function split(fields: string[]): { single: string[]; lists: Array<[string, string[]]> } {
  const lists = new Map<string, string[]>();
  for (const field of fields.filter((item) => item.includes("."))) {
    const [group, column] = [field.slice(0, field.indexOf(".")), field.slice(field.indexOf(".") + 1)];
    lists.set(group, [...(lists.get(group) || []), column]);
  }
  return { single: fields.filter((item) => !item.includes(".")), lists: [...lists] };
}

const title = (field: string) => field.charAt(0).toUpperCase() + field.slice(1).replaceAll("_", " ");

function FillForm({ template, agentId, onClose }: { template: Template; agentId: string; onClose: () => void }) {
  const { single, lists } = split(template.fields);
  const [values, setValues] = useState<Record<string, string>>({});
  const [rows, setRows] = useState<Record<string, Array<Record<string, string>>>>(Object.fromEntries(lists.map(([group]) => [group, [{}]])));
  const [ready, setReady] = useState<FilledTemplate | null>(null);
  const { busy, error, setError, run } = useAction();

  function fill(kind: string) {
    const lines = Object.fromEntries(Object.entries(rows).map(([group, list]) => [group, list.filter((row) => Object.values(row).some((cell) => cell.trim()))]).filter(([, list]) => list.length));
    const said = Object.fromEntries(Object.entries(values).filter(([, value]) => value.trim()));
    return run(kind, async () => setReady(await fillTemplate(template.id, { ...said, ...lines }, kind, agentId)));
  }

  return (
    <div className="mt-3 space-y-3 border-t border-white/10 pt-3">
      <p className="hint">Празните места остават с точки и можеш да ги попълниш на ръка.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        {single.map((field) => (
          <Labeled key={field} label={title(field)}>
            {(id) => <input id={id} value={values[field] || ""} onChange={(event) => setValues({ ...values, [field]: event.target.value })} className="field" />}
          </Labeled>
        ))}
      </div>
      {lists.map(([group, columns]) => (
        <fieldset key={group} className="space-y-2">
          <legend className="mb-1 text-sm font-medium text-slate-200">{title(group)}</legend>
          {rows[group].map((row, at) => (
            <div key={at} className="flex flex-wrap gap-2">
              {columns.map((column) => (
                <input
                  key={column}
                  value={row[column] || ""}
                  placeholder={title(column)}
                  aria-label={`${title(group)}, ред ${at + 1}, ${column}`}
                  onChange={(event) => setRows({ ...rows, [group]: rows[group].map((item, index) => (index === at ? { ...item, [column]: event.target.value } : item)) })}
                  className="field flex-1 basis-32"
                />
              ))}
            </div>
          ))}
          <button type="button" onClick={() => setRows({ ...rows, [group]: [...rows[group], {}] })} className="btn-quiet -ml-3">
            <Icon name="plus" className="h-4 w-4" />
            Добави ред
          </button>
        </fieldset>
      ))}
      <ErrorNote message={error} onClose={() => setError("")} />
      {ready ? (
        <div role="status" className="rounded-xl border border-white/10 bg-onyx-950 p-3 text-sm">
          <p className="prose-text font-medium">{ready.name} е готов.</p>
          {ready.missing?.length ? <p className="hint">Празни останаха: {ready.missing.join(", ")}.</p> : null}
          <button type="button" disabled={busy === "download"} onClick={() => run("download", () => downloadFile(ready.path, agentId))} className="btn-primary mt-2">
            <Icon name="download" className="h-4 w-4" />
            Свали
          </button>
        </div>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={Boolean(busy)} onClick={() => void fill("docx")} className="btn-primary flex-1 sm:flex-none">
          {busy === "docx" ? <Spinner /> : null}
          Готово като Word
        </button>
        <button type="button" disabled={Boolean(busy)} onClick={() => void fill("pdf")} className="btn-soft flex-1 sm:flex-none">
          {busy === "pdf" ? <Spinner /> : null}
          Готово като PDF
        </button>
        <button type="button" onClick={onClose} className="btn-quiet">
          Затвори
        </button>
      </div>
    </div>
  );
}

export default function TemplatesPanel({ agentId }: { agentId: string }) {
  const [opened, setOpened] = useState("");
  const picker = useRef<HTMLInputElement>(null);
  const { busy, error, setError, run } = useAction();
  const list = useLoad(useCallback(() => listTemplates(agentId), [agentId]));

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="hint flex-1 basis-64">
          Своят договор се качва като Word файл с места, написани така: {"{{наемател}}, {{наем}}"}. Файл с име „бланка“ става фирмена бланка за новите документи.
        </p>
        <button type="button" disabled={busy === "upload"} onClick={() => picker.current?.click()} className="btn-soft">
          {busy === "upload" ? <Spinner /> : <Icon name="upload" className="h-4 w-4" />}
          Качи шаблон
        </button>
        <input
          ref={picker}
          type="file"
          accept=".docx"
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) void run("upload", () => uploadTemplate(file, agentId).then(() => list.reload()));
          }}
        />
      </div>
      <ErrorNote message={error} onClose={() => setError("")} />
      <ErrorNote message={list.error} onRetry={() => void list.reload()} />
      {!list.data && list.loading ? <Loading /> : null}
      {list.data && !list.data.length ? <Empty title="Няма шаблони" /> : null}
      <ul className="space-y-2">
        {(list.data || []).map((item) => (
          <li key={item.id} className="rounded-xl border border-white/10 bg-onyx-800 p-3">
            <div className="flex flex-wrap items-center gap-2">
              <p className="prose-text min-w-0 flex-1 basis-40 text-sm font-medium">{item.title}</p>
              <Tag tone={item.own ? "good" : "calm"}>{item.letterhead ? "Фирмена бланка" : item.own ? "Твой" : "Образец"}</Tag>
            </div>
            {item.error ? <p className="hint mt-1">Файлът не се отваря: {item.error}.</p> : null}
            {item.fields.length && opened !== item.id ? <p className="hint prose-text mt-1 line-clamp-2">Места: {item.fields.join(", ")}</p> : null}
            {opened === item.id ? (
              <FillForm template={item} agentId={agentId} onClose={() => setOpened("")} />
            ) : (
              <div className="mt-3 flex flex-wrap gap-2">
                {item.fields.length ? (
                  <button type="button" onClick={() => setOpened(item.id)} className="btn-primary">
                    Попълни
                  </button>
                ) : null}
                <button
                  type="button"
                  disabled={Boolean(busy)}
                  onClick={() =>
                    run(item.id, async () => {
                      await downloadFile(item.own && item.path ? item.path : (await copyTemplate(item.id, agentId)).path, agentId);
                      if (!item.own) await list.reload();
                    })
                  }
                  className="btn-soft"
                >
                  {busy === item.id ? <Spinner /> : <Icon name="download" className="h-4 w-4" />}
                  {item.own ? "Свали" : "Направи мое копие"}
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
