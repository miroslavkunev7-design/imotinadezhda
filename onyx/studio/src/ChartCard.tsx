import { KeyboardEvent, PointerEvent, ReactNode, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { barPath, formatTick, formatValue, niceScale, PALETTE, place, ringSlices, Scale, segments, shownLabels } from "./chartMath";
import type { SurfaceRecord } from "./DynamicUIRenderer";
import { DataTable } from "./InteractiveTable";
import type { Column, Row } from "./numbers";
import { SurfaceCard } from "./surface";

type Series = { name: string; values: Array<number | null> };
type Point = { x: number; y: number; label: string };
type Chart = { kind: string; title: string; unit: string; xLabel: string; yLabel: string; labels: string[]; series: Series[]; points: Point[] };

const INK = "#94a3b8";
const GRID = "rgb(255 255 255 / 0.10)";
const ZERO = "rgb(255 255 255 / 0.40)";
const SURFACE = "#07080b";
const colour = (index: number) => PALETTE[index % PALETTE.length];
const list = <T,>(value: unknown): T[] => (Array.isArray(value) ? (value as T[]) : []);
const text = (value: unknown) => String(value ?? "");
/** About how wide a label is at 12 px. Only the choice of which labels fit depends on it. */
const wide = (label: string) => label.length * 6.8;

/** Cards saved by an older version carry `series: [{label, value}]`. */
function chartOf(spec: SurfaceRecord): Chart {
  const rows = list<Record<string, unknown>>(spec.series);
  const flat = rows.length > 0 && !Array.isArray(rows[0]?.values);
  const number = (value: unknown) => (value === null || value === undefined || !Number.isFinite(Number(value)) ? null : Number(value));
  return {
    kind: text(spec.chart) || "bar",
    title: text(spec.title) || "Графика",
    unit: text(spec.unit),
    xLabel: text(spec.x_label),
    yLabel: text(spec.y_label),
    labels: flat ? rows.map((row) => text(row.label)) : list<unknown>(spec.labels).map(text),
    series: flat ? [{ name: "", values: rows.map((row) => number(row.value)) }] : rows.map((row) => ({ name: text(row.name), values: list<unknown>(row.values).map(number) })),
    points: list<Record<string, unknown>>(spec.points).map((row) => ({ x: Number(row.x), y: Number(row.y), label: text(row.label) })),
  };
}

function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    const measure = () => setWidth(Math.floor(node.clientWidth));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return { ref, width };
}

function Tip({ x, y, width, children }: { x: number; y: number; width: number; children: ReactNode }) {
  const left = Math.max(4, Math.min(width - 164, x + 12 > width - 164 ? x - 172 : x + 12));
  return (
    <div className="pointer-events-none absolute z-10 w-40 rounded-xl border border-white/15 bg-onyx-800 px-3 py-2 text-xs shadow-lg shadow-black/50" style={{ left, top: Math.max(0, y) }}>
      {children}
    </div>
  );
}

const Key = ({ index }: { index: number }) => <span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ backgroundColor: colour(index) }} />;

function TipRows({ chart, at }: { chart: Chart; at: number }) {
  return (
    <>
      <p className="prose-text mb-1 text-slate-300">{chart.labels[at]}</p>
      {chart.series.map((series, index) => (
        <p key={index} className="flex items-center gap-2">
          {chart.series.length > 1 ? <Key index={index} /> : null}
          <span className="font-semibold tabular-nums text-white">{series.values[at] === null ? "няма данни" : formatValue(series.values[at]!, chart.unit)}</span>
          {series.name ? <span className="prose-text min-w-0 text-slate-400">{series.name}</span> : null}
        </p>
      ))}
    </>
  );
}

function Legend({ series }: { series: Series[] }) {
  if (series.length < 2) return null;
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-slate-300">
      {series.map((item, index) => (
        <li key={index} className="flex min-w-0 items-center gap-2">
          <Key index={index} />
          <span className="prose-text min-w-0">{item.name || `Серия ${index + 1}`}</span>
        </li>
      ))}
    </ul>
  );
}

function YAxis({ scale, left, right, y }: { scale: Scale; left: number; right: number; y: (value: number) => number }) {
  return (
    <g>
      {scale.ticks.map((tick) => (
        <g key={tick}>
          <line x1={left} x2={right} y1={y(tick)} y2={y(tick)} stroke={tick === 0 ? ZERO : GRID} />
          <text x={left - 8} y={y(tick) + 4} textAnchor="end" fontSize="12" fill={INK} className="tabular-nums">
            {formatTick(tick, scale)}
          </text>
        </g>
      ))}
    </g>
  );
}

/** Left and right on the keyboard walk over the points as the pointer does. */
function useWalk(count: number) {
  const [at, setAt] = useState(-1);
  const onKeyDown = (event: KeyboardEvent) => {
    const step = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 0;
    if (event.key === "Escape") setAt(-1);
    if (!step || !count) return;
    event.preventDefault();
    setAt((current) => (current < 0 ? (step > 0 ? 0 : count - 1) : Math.max(0, Math.min(count - 1, current + step))));
  };
  return { at: at < count ? at : -1, setAt, onKeyDown };
}

const HEIGHT = 240;

function LineChart({ chart, width }: { chart: Chart; width: number }) {
  const { labels, series, unit } = chart;
  const { at, setAt, onKeyDown } = useWalk(labels.length);
  const scale = useMemo(() => niceScale(series.flatMap((item) => item.values.filter((value): value is number => value !== null)), false), [series]);
  const left = Math.max(...scale.ticks.map((tick) => wide(formatTick(tick, scale)))) + 14;
  const [top, bottom, right] = [20, HEIGHT - 28, width - 16];
  const x = (index: number) => (labels.length === 1 ? (left + right) / 2 : left + 10 + (index / (labels.length - 1)) * (right - left - 20));
  const y = (value: number) => place(value, scale, bottom, top);
  const shown = shownLabels(labels.length, right - left, Math.max(...labels.map(wide)));
  const numbers = (item: Series) => item.values.map((value, index) => ({ value, index })).filter((row): row is { value: number; index: number } => row.value !== null);
  /** One line has its values written on it while there is room; on a longer one only the highest and the last. */
  const marked = (item: Series) => {
    const rows = numbers(item);
    if (series.length > 1) return new Set<number>();
    if (rows.length <= 6 && width / rows.length > 52) return new Set(rows.map((row) => row.index));
    const top = rows.reduce((best, row) => (row.value > best.value ? row : best), rows[0]);
    return new Set([top.index, rows[rows.length - 1].index]);
  };
  const move = (event: PointerEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const near = labels.reduce((best, _label, index) => (Math.abs(x(index) - (event.clientX - box.left)) < Math.abs(x(best) - (event.clientX - box.left)) ? index : best), 0);
    setAt(near);
  };
  return (
    <div className="relative">
      <svg
        width={width}
        height={HEIGHT}
        role="img"
        tabIndex={0}
        aria-label={`${chart.title}. Линейна графика, ${labels.length} точки. Стрелките показват стойностите.`}
        onKeyDown={onKeyDown}
        onPointerMove={move}
        onPointerDown={move}
        onPointerLeave={() => setAt(-1)}
        onBlur={() => setAt(-1)}
        className="block touch-pan-y"
      >
        <YAxis scale={scale} left={left} right={right} y={y} />
        {at >= 0 ? <line x1={x(at)} x2={x(at)} y1={top} y2={bottom} stroke={ZERO} /> : null}
        {labels.map((label, index) =>
          shown.has(index) ? (
            <text key={index} x={x(index)} y={HEIGHT - 8} fontSize="12" fill={INK} textAnchor={index === 0 && labels.length > 1 ? "start" : index === labels.length - 1 && labels.length > 1 ? "end" : "middle"}>
              {label}
            </text>
          ) : null,
        )}
        {series.map((item, row) => {
          const says = marked(item);
          return (
            <g key={row}>
              {segments(item.values).map((part) =>
                part.length > 1 ? (
                  <polyline key={part[0]} data-line points={part.map((index) => `${x(index)},${y(item.values[index]!)}`).join(" ")} fill="none" stroke={colour(row)} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
                ) : null,
              )}
              {numbers(item).map(({ value, index }) =>
                labels.length <= 24 || index === at ? (
                  <circle key={index} data-point cx={x(index)} cy={y(value)} r={index === at ? 6 : 4} fill={colour(row)} stroke={SURFACE} strokeWidth="2" />
                ) : null,
              )}
              {numbers(item).map(({ value, index }) =>
                says.has(index) && at < 0 ? (
                  <text key={index} x={x(index)} y={Math.max(12, y(value) - 10)} fontSize="12" fontWeight="600" fill="#e8ecf4" textAnchor={index === 0 && labels.length > 1 ? "start" : index === labels.length - 1 && labels.length > 1 ? "end" : "middle"} className="tabular-nums">
                    {formatValue(value, unit)}
                  </text>
                ) : null,
              )}
            </g>
          );
        })}
      </svg>
      {at >= 0 ? (
        <Tip x={x(at)} y={top} width={width}>
          <TipRows chart={chart} at={at} />
        </Tip>
      ) : null}
    </div>
  );
}

/** Short names stand under the columns; long ones, as the names of properties are, get a row each. */
function BarChart({ chart, width }: { chart: Chart; width: number }) {
  const band = (width - 56) / Math.max(1, chart.labels.length);
  const upright = chart.labels.every((label) => wide(label) <= band - 6) && band >= chart.series.length * 10 + 8;
  return upright ? <Columns chart={chart} width={width} /> : <Bars chart={chart} width={width} />;
}

function Columns({ chart, width }: { chart: Chart; width: number }) {
  const { labels, series, unit } = chart;
  const { at, setAt, onKeyDown } = useWalk(labels.length);
  const scale = useMemo(() => niceScale(series.flatMap((item) => item.values.filter((value): value is number => value !== null)), true), [series]);
  const left = Math.max(...scale.ticks.map((tick) => wide(formatTick(tick, scale)))) + 14;
  const [top, bottom, right] = [20, HEIGHT - 28, width - 8];
  const band = (right - left) / labels.length;
  const thick = Math.min(24, (band * 0.7 - 2 * (series.length - 1)) / series.length);
  const group = thick * series.length + 2 * (series.length - 1);
  const y = (value: number) => place(value, scale, bottom, top);
  const roomy = series.length === 1 && labels.every((_label, index) => wide(formatValue(series[0].values[index] ?? 0, unit)) <= band - 4);
  return (
    <div className="relative">
      <svg width={width} height={HEIGHT} role="img" tabIndex={0} aria-label={`${chart.title}. Стълбове, ${labels.length} групи. Стрелките показват стойностите.`} onKeyDown={onKeyDown} onPointerLeave={() => setAt(-1)} onBlur={() => setAt(-1)} className="block touch-pan-y">
        {at >= 0 ? <rect x={left + band * at} y={top} width={band} height={bottom - top} fill="rgb(255 255 255 / 0.05)" /> : null}
        <YAxis scale={scale} left={left} right={right} y={y} />
        {labels.map((label, index) => {
          const start = left + band * (index + 0.5) - group / 2;
          return (
            <g key={index}>
              {series.map((item, row) => {
                const value = item.values[index];
                if (value === null || value === undefined) return null;
                const [from, to] = [Math.min(y(value), y(0)), Math.max(y(value), y(0))];
                const x = start + row * (thick + 2);
                return (
                  <g key={row}>
                    {value ? <path data-bar d={barPath(x, from, thick, to - from, value > 0 ? "up" : "down")} fill={colour(row)} /> : null}
                    {roomy ? (
                      <text x={x + thick / 2} y={value < 0 ? to + 14 : from - 6} fontSize="12" fontWeight="600" fill="#e8ecf4" textAnchor="middle" className="tabular-nums">
                        {formatValue(value, unit)}
                      </text>
                    ) : null}
                  </g>
                );
              })}
              <text x={left + band * (index + 0.5)} y={HEIGHT - 8} fontSize="12" fill={INK} textAnchor="middle">
                {label}
              </text>
              <rect x={left + band * index} y={0} width={band} height={HEIGHT} fill="transparent" onPointerEnter={() => setAt(index)} onPointerDown={() => setAt(index)} />
            </g>
          );
        })}
      </svg>
      {at >= 0 ? (
        <Tip x={left + band * (at + 0.5)} y={0} width={width}>
          <TipRows chart={chart} at={at} />
        </Tip>
      ) : null}
    </div>
  );
}

function Bars({ chart, width }: { chart: Chart; width: number }) {
  const { labels, series, unit } = chart;
  const values = series.flatMap((item) => item.values.filter((value): value is number => value !== null));
  const [low, high] = [Math.min(0, ...values), Math.max(0, ...values)];
  const span = high - low || 1;
  const room = Math.max(...values.map((value) => wide(formatValue(value, unit)))) + 10;
  // The value stands after the end of its bar, so both sides keep room for the longest one.
  const [from, to] = [low < 0 ? room : 0, width - (high > 0 ? room : 0)];
  const x = (value: number) => from + ((value - low) / span) * (to - from);
  const thick = series.length > 1 ? 14 : 18;
  const height = series.length * thick + 2 * (series.length - 1);
  return (
    <ul className="space-y-3" aria-label={chart.title}>
      {labels.map((label, index) => (
        <li key={index}>
          <p className="prose-text mb-1 text-slate-200">{label}</p>
          <svg width={width} height={height} aria-hidden="true" className="block">
            <line x1={x(0)} x2={x(0)} y1={0} y2={height} stroke={ZERO} />
            {series.map((item, row) => {
              const value = item.values[index];
              const y = row * (thick + 2);
              if (value === null || value === undefined) {
                return (
                  <text key={row} x={x(0) + 6} y={y + thick / 2 + 4} fontSize="12" fill={INK}>
                    няма данни
                  </text>
                );
              }
              return (
                <g key={row}>
                  <title>{`${label}${item.name ? `, ${item.name}` : ""}: ${formatValue(value, unit)}`}</title>
                  {value ? <path data-bar d={barPath(Math.min(x(0), x(value)), y, Math.max(1, Math.abs(x(value) - x(0))), thick, value > 0 ? "right" : "left")} fill={colour(row)} /> : null}
                  <text x={value < 0 ? x(value) - 6 : x(value) + 6} y={y + thick / 2 + 4} fontSize="12" fontWeight="600" fill="#e8ecf4" textAnchor={value < 0 ? "end" : "start"} className="tabular-nums">
                    {formatValue(value, unit)}
                  </text>
                </g>
              );
            })}
          </svg>
          <span className="sr-only">{series.map((item) => `${item.name} ${item.values[index] === null ? "няма данни" : formatValue(item.values[index]!, unit)}`).join("; ")}</span>
        </li>
      ))}
    </ul>
  );
}

/** A ring of parts. The names, the numbers and the shares stand next to it, so the colour is never the only sign. */
export function Donut({ labels, values, unit = "", title }: { labels: string[]; values: number[]; unit?: string; title: string }) {
  const [active, setActive] = useState(-1);
  const total = values.reduce((sum, value) => sum + value, 0);
  const slices = ringSlices(values, 60, 38);
  const percent = (index: number) => `${(slices[index].share * 100).toLocaleString("bg-BG", { maximumFractionDigits: slices[index].share < 0.1 ? 1 : 0 })}%`;
  const parts = unit === "%";
  return (
    <div className="flex flex-col items-center gap-4 sm:flex-row">
      <svg viewBox="-66 -66 132 132" className="h-44 w-44 shrink-0" role="img" aria-label={`${title}. Кръгова графика, ${labels.length} части.`}>
        {slices.map((slice, index) =>
          slice.path ? (
            <path key={index} data-slice d={slice.path} fill={colour(index)} fillRule="evenodd" opacity={active < 0 || active === index ? 1 : 0.4} onPointerEnter={() => setActive(index)} onPointerLeave={() => setActive(-1)}>
              <title>{`${labels[index]}: ${formatValue(values[index], unit)}${parts ? "" : ` (${percent(index)})`}`}</title>
            </path>
          ) : null,
        )}
        <text textAnchor="middle" y={active < 0 && !parts ? 0 : 5} fontSize="15" fontWeight="600" fill="#e8ecf4" className="tabular-nums">
          {active < 0 ? (parts ? "100%" : formatTick(total, { low: 0, high: total, ticks: [] })) : percent(active)}
        </text>
        {active < 0 && !parts ? (
          <text textAnchor="middle" y="15" fontSize="9" fill={INK}>
            {unit ? `общо, ${unit}` : "общо"}
          </text>
        ) : null}
      </svg>
      <ul className="w-full min-w-0 flex-1">
        {labels.map((label, index) => (
          <li key={index} onPointerEnter={() => setActive(index)} onPointerLeave={() => setActive(-1)} className={`flex min-h-9 items-center gap-2 rounded-lg px-2 ${active === index ? "bg-white/5" : ""}`}>
            <Key index={index} />
            <span className="prose-text min-w-0 flex-1">{label}</span>
            {parts ? null : <span className="tabular-nums text-slate-400">{formatValue(values[index], unit)}</span>}
            <span className="w-14 text-right font-medium tabular-nums">{percent(index)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function ScatterChart({ chart, width }: { chart: Chart; width: number }) {
  const { points, unit } = chart;
  const { at, setAt, onKeyDown } = useWalk(points.length);
  const [across, up] = useMemo(() => [niceScale(points.map((point) => point.x), false), niceScale(points.map((point) => point.y), false)], [points]);
  const left = Math.max(...up.ticks.map((tick) => wide(formatTick(tick, up)))) + 14;
  const [top, bottom, right] = [16, HEIGHT - 28, width - 16];
  const x = (value: number) => place(value, across, left + 8, right);
  const y = (value: number) => place(value, up, bottom, top);
  const near = (event: PointerEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const [px, py] = [event.clientX - box.left, event.clientY - box.top];
    const distance = (point: Point) => Math.hypot(x(point.x) - px, y(point.y) - py);
    const best = points.reduce((found, point, index) => (distance(point) < distance(points[found]) ? index : found), 0);
    setAt(distance(points[best]) < 28 ? best : -1);
  };
  const ticks = across.ticks.filter((_tick, index) => index % Math.ceil((across.ticks.length * 56) / (right - left)) === 0);
  return (
    <div className="relative">
      <svg width={width} height={HEIGHT} role="img" tabIndex={0} aria-label={`${chart.title}. Точкова графика, ${points.length} точки. Стрелките показват стойностите.`} onKeyDown={onKeyDown} onPointerMove={near} onPointerDown={near} onPointerLeave={() => setAt(-1)} onBlur={() => setAt(-1)} className="block touch-pan-y">
        <YAxis scale={up} left={left} right={right} y={y} />
        {ticks.map((tick) => (
          <text key={tick} x={x(tick)} y={HEIGHT - 8} fontSize="12" fill={INK} textAnchor="middle" className="tabular-nums">
            {formatTick(tick, across)}
          </text>
        ))}
        {points.map((point, index) => (
          <circle key={index} data-point cx={x(point.x)} cy={y(point.y)} r={index === at ? 7 : 5} fill={colour(0)} stroke={SURFACE} strokeWidth="2" />
        ))}
      </svg>
      {at >= 0 ? (
        <Tip x={x(points[at].x)} y={Math.min(y(points[at].y), HEIGHT - 90)} width={width}>
          {points[at].label ? <p className="prose-text mb-1 text-slate-300">{points[at].label}</p> : null}
          <p className="tabular-nums">{`${chart.xLabel || "x"}: ${formatValue(points[at].x)}`}</p>
          <p className="tabular-nums">{`${chart.yLabel || "y"}: ${formatValue(points[at].y, unit)}`}</p>
        </Tip>
      ) : null}
    </div>
  );
}

function tableOf(chart: Chart): { columns: Column[]; rows: Row[] } {
  if (chart.points.length) {
    const named = chart.points.some((point) => point.label);
    return {
      columns: [...(named ? [{ key: "label", label: "Име" }] : []), { key: "x", label: chart.xLabel || "x", numeric: true }, { key: "y", label: chart.yLabel || "y", numeric: true }],
      rows: chart.points.map((point) => ({ label: point.label, x: formatValue(point.x), y: formatValue(point.y, chart.unit) })),
    };
  }
  return {
    columns: [{ key: "label", label: chart.xLabel || "Име" }, ...chart.series.map((series, index) => ({ key: `v${index}`, label: series.name || chart.yLabel || "Стойност", numeric: true }))],
    rows: chart.labels.map((label, at) => ({ label, ...Object.fromEntries(chart.series.map((series, index) => [`v${index}`, series.values[at] === null || series.values[at] === undefined ? "" : formatValue(series.values[at]!, chart.unit)])) })),
  };
}

export function ChartBody({ spec }: { spec: SurfaceRecord }) {
  const chart = useMemo(() => chartOf(spec), [spec]);
  const { ref, width } = useWidth();
  const [asTable, setAsTable] = useState(false);
  const id = useId();
  const table = useMemo(() => tableOf(chart), [chart]);
  const empty = !chart.points.length && !chart.series.some((series) => series.values.some((value) => value !== null));
  if (empty) return <p className="hint">В тази графика няма данни.</p>;
  const donut = chart.kind === "donut";
  return (
    <div className="min-w-0 space-y-2">
      {donut ? null : <Legend series={chart.series} />}
      {chart.yLabel && !asTable && !donut ? <p className="text-xs text-slate-400">{chart.unit ? `${chart.yLabel}, ${chart.unit}` : chart.yLabel}</p> : null}
      <div ref={ref} id={id} className="min-w-0">
        {asTable ? (
          <DataTable columns={table.columns} rows={table.rows} title={chart.title} search={false} />
        ) : !width ? null : donut ? (
          <Donut labels={chart.labels} values={chart.series[0].values.map((value) => value ?? 0)} unit={chart.unit} title={chart.title} />
        ) : chart.kind === "scatter" ? (
          <ScatterChart chart={chart} width={width} />
        ) : chart.kind === "line" ? (
          <LineChart chart={chart} width={width} />
        ) : (
          <BarChart chart={chart} width={width} />
        )}
      </div>
      {chart.xLabel && !asTable && !donut ? <p className="text-center text-xs text-slate-400">{chart.xLabel}</p> : null}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="hint prose-text min-w-0">{spec.source ? `Източник: ${text(spec.source)}` : ""}</p>
        <button type="button" aria-pressed={asTable} aria-controls={id} onClick={() => setAsTable((current) => !current)} className="btn-quiet">
          {asTable ? "Покажи графиката" : "Покажи числата"}
        </button>
      </div>
    </div>
  );
}

export default function ChartCard({ spec }: { spec: SurfaceRecord }) {
  return (
    <SurfaceCard title={text(spec.title) || "Графика"}>
      <ChartBody spec={spec} />
    </SurfaceCard>
  );
}
