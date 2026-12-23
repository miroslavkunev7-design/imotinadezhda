import { ReactNode, useMemo, useState } from "react";
import { saveBlob } from "./api";
import type { SurfaceRecord } from "./DynamicUIRenderer";
import { Icon } from "./icons";
import { Cell, Column, csvOf, filterRows, isNumeric, Row, safeName, Sort, sortRows } from "./numbers";
import { SurfaceCard } from "./surface";

/** Below this many rows the eye finds a row faster than a search field does. */
const SEARCH_FROM = 6;

export function tableColumns(value: unknown): Column[] {
  if (!Array.isArray(value)) return [];
  return value.map((item, index) => {
    const row = (typeof item === "string" ? { label: item } : item || {}) as Partial<Column>;
    return {
      key: String(row.key || `c${index}`),
      label: String(row.label || row.key || `Колона ${index + 1}`),
      numeric: row.numeric,
      sortable: row.sortable !== false,
      filterable: row.filterable !== false,
    };
  });
}

/** The one table of the Studio: a surface of its own, inside a view, under a chart and in the text of an answer. */
export function DataTable({
  columns,
  rows,
  title,
  show = (value) => String(value ?? ""),
  head = (label) => label,
  search = rows.length >= SEARCH_FROM,
}: {
  columns: Column[];
  rows: Row[];
  title: string;
  show?: (value: Cell | undefined) => ReactNode;
  head?: (label: string) => ReactNode;
  search?: boolean;
}) {
  const [words, setWords] = useState("");
  const [key, setKey] = useState("");
  const [sort, setSort] = useState<Sort>(null);
  const numeric = useMemo(() => new Set(columns.filter((column) => column.numeric ?? isNumeric(rows, column.key)).map((column) => column.key)), [columns, rows]);
  const shown = useMemo(() => sortRows(filterRows(rows, columns, words, key), sort), [rows, columns, words, key, sort]);
  const press = (name: string) => setSort((current) => (current?.key !== name ? { key: name, down: false } : current.down ? null : { key: name, down: true }));

  return (
    <div className="min-w-0 space-y-2">
      {search ? (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_11rem]">
          <input className="field" type="search" value={words} onChange={(event) => setWords(event.target.value)} placeholder="Търси в таблицата…" aria-label="Търсене в таблицата" />
          <select className="field" value={key} onChange={(event) => setKey(event.target.value)} aria-label="Къде да търси">
            <option value="">Всички колони</option>
            {columns
              .filter((column) => column.filterable !== false)
              .map((column) => (
                <option key={column.key} value={column.key}>
                  {column.label}
                </option>
              ))}
          </select>
        </div>
      ) : null}
      {/* A wide table moves inside its own frame. The page itself must not grow sideways. */}
      <div tabIndex={0} role="group" aria-label={title || "Таблица"} className="max-w-full overflow-x-auto overscroll-x-contain rounded-xl border border-white/10">
        <table className="w-full border-collapse text-left text-sm">
          <thead className="bg-onyx-900 text-slate-300">
            <tr>
              {columns.map((column) => {
                const active = sort?.key === column.key ? (sort.down ? "descending" : "ascending") : "none";
                const right = numeric.has(column.key);
                return (
                  <th key={column.key} scope="col" aria-sort={active} className={`px-2 font-medium sm:px-3 ${right ? "text-right" : ""}`}>
                    {column.sortable === false ? (
                      head(column.label)
                    ) : (
                      <button
                        type="button"
                        onClick={() => press(column.key)}
                        title="Подреди по тази колона"
                        className={`inline-flex min-h-11 items-center gap-1 ${right ? "flex-row-reverse text-right" : "text-left"}`}
                      >
                        <span>{head(column.label)}</span>
                        <Icon name={active === "descending" ? "down" : "up"} className={`h-3.5 w-3.5 ${active === "none" ? "opacity-25" : "text-onyx-accent"}`} />
                      </button>
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {shown.map((row, index) => (
              <tr key={index} className="border-t border-white/10">
                {columns.map((column) => (
                  <td
                    key={column.key}
                    className={`px-2 py-2 align-top sm:px-3 ${numeric.has(column.key) ? "whitespace-nowrap text-right tabular-nums" : "min-w-[5.5rem] max-w-[22rem] whitespace-pre-line"}`}
                  >
                    {show(row[column.key])}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="hint">{shown.length === rows.length ? (rows.length === 1 ? "1 ред" : `${rows.length} реда`) : shown.length ? `${shown.length} от ${rows.length} реда` : "Няма такъв ред."}</p>
        <button
          type="button"
          className="btn-quiet"
          title="Свали таблицата за Excel"
          onClick={() => saveBlob(new Blob([csvOf(columns, shown)], { type: "text/csv;charset=utf-8" }), `${safeName(title, "Таблица")}.csv`)}
        >
          <Icon name="download" className="h-4 w-4" />
          CSV
        </button>
      </div>
    </div>
  );
}

export default function InteractiveTable({ spec }: { spec: SurfaceRecord }) {
  const columns = useMemo(() => tableColumns(spec.columns), [spec.columns]);
  const rows = useMemo(() => (Array.isArray(spec.rows) ? (spec.rows as Row[]) : []), [spec.rows]);
  const title = String(spec.title || "Таблица");
  const total = Number(spec.total_rows) || rows.length;
  return (
    <SurfaceCard title={title}>
      <DataTable columns={columns} rows={rows} title={title} />
      {total > rows.length ? <p className="hint">Показани са първите {rows.length} от {total} реда.</p> : null}
      {spec.source ? <p className="hint prose-text">Източник: {String(spec.source)}</p> : null}
    </SurfaceCard>
  );
}
