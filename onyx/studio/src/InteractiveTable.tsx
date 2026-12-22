import { useMemo, useState } from "react";
import { saveBlob } from "./api";
import { Icon } from "./icons";
import type { SurfaceRecord } from "./DynamicUIRenderer";

type Column = { key: string; label: string; sortable?: boolean; filterable?: boolean };
type Row = Record<string, string | number>;

const asColumns = (value: unknown): Column[] =>
  Array.isArray(value)
    ? value.map((item, index) => {
        if (typeof item === "string") return { key: `c${index}`, label: item, sortable: true, filterable: true };
        const row = item as Column;
        return { key: String(row.key || `c${index}`), label: String(row.label || row.key || `Колона ${index + 1}`), sortable: row.sortable !== false, filterable: row.filterable !== false };
      })
    : [];

function csvOf(columns: Column[], rows: Row[]): string {
  const cell = (value: unknown) => {
    const text = String(value ?? "");
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  return [columns.map((column) => cell(column.label)).join(","), ...rows.map((row) => columns.map((column) => cell(row[column.key])).join(","))].join("\n") + "\n";
}

export default function InteractiveTable({ spec }: { spec: SurfaceRecord }) {
  const columns = asColumns(spec.columns);
  const source = Array.isArray(spec.rows) ? (spec.rows as Row[]) : [];
  const [query, setQuery] = useState("");
  const [filterKey, setFilterKey] = useState(columns[0]?.key || "");
  const [sortKey, setSortKey] = useState("");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase();
    let next = source.filter((row) => {
      if (!needle) return true;
      if (filterKey) return String(row[filterKey] ?? "").toLowerCase().includes(needle);
      return columns.some((column) => String(row[column.key] ?? "").toLowerCase().includes(needle));
    });
    if (sortKey) {
      next = [...next].sort((left, right) => {
        const a = left[sortKey];
        const b = right[sortKey];
        const numeric = typeof a === "number" && typeof b === "number";
        const cmp = numeric ? Number(a) - Number(b) : String(a ?? "").localeCompare(String(b ?? ""), "bg");
        return sortDir === "asc" ? cmp : -cmp;
      });
    }
    return next;
  }, [source, query, filterKey, sortKey, sortDir, columns]);

  const toggleSort = (key: string) => {
    if (sortKey === key) setSortDir((current) => (current === "asc" ? "desc" : "asc"));
    else {
      setSortKey(key);
      setSortDir("asc");
    }
  };

  return (
    <article className="mt-3 w-full min-w-0 max-w-3xl rounded-2xl border border-white/10 bg-onyx-950 p-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="prose-text min-w-0 font-semibold">{String(spec.title || "Таблица")}</h3>
        <button
          type="button"
          className="btn-soft min-h-11"
          onClick={() => saveBlob(new Blob([csvOf(columns, rows)], { type: "text/csv;charset=utf-8" }), `${String(spec.title || "table")}.csv`)}
        >
          <Icon name="download" className="h-4 w-4" />
          CSV
        </button>
      </div>
      <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_10rem]">
        <input className="field" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Търси в таблицата…" aria-label="Търсене в таблицата" />
        <select className="field" value={filterKey} onChange={(event) => setFilterKey(event.target.value)} aria-label="Колона за филтър">
          {columns.filter((column) => column.filterable !== false).map((column) => (
            <option key={column.key} value={column.key}>
              {column.label}
            </option>
          ))}
        </select>
      </div>
      {/* Horizontal scroll stays inside the table. The page itself must not grow sideways. */}
      <div className="mt-3 max-w-full overflow-x-auto overscroll-x-contain rounded-xl border border-white/10">
        <table className="min-w-full border-collapse text-left text-sm">
          <thead className="bg-onyx-900">
            <tr>
              {columns.map((column) => (
                <th key={column.key} className="whitespace-nowrap px-3 py-2 font-medium">
                  {column.sortable === false ? (
                    column.label
                  ) : (
                    <button type="button" className="inline-flex min-h-11 items-center gap-1" onClick={() => toggleSort(column.key)}>
                      {column.label}
                      <span className="text-xs text-slate-400">{sortKey === column.key ? (sortDir === "asc" ? "↑" : "↓") : "↕"}</span>
                    </button>
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr key={index} className="border-t border-white/10">
                {columns.map((column) => (
                  <td key={column.key} className="whitespace-nowrap px-3 py-2 tabular-nums">
                    {String(row[column.key] ?? "")}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="hint mt-2">
        {rows.length} от {source.length} реда
      </p>
    </article>
  );
}
