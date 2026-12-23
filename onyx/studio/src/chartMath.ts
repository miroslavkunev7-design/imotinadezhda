/** The arithmetic of the charts, without React and without imports, so the tests of the server can run it on its own. */

/** Checked with the palette validator on the dark card: neighbours stay apart for colour-blind eyes too. */
export const PALETTE = ["#338ced", "#e76624", "#00a888", "#d28e05", "#e24d8b", "#0aac23"];

export type Scale = { low: number; high: number; ticks: number[] };

/** Round numbers around the data. The zero is always inside when `zero` is asked, as bars need it. */
export function niceScale(values: number[], zero: boolean, count = 5): Scale {
  let low = Math.min(...values);
  let high = Math.max(...values);
  // A line that moves only near its top would be flat above the zero; the axis then shows from where it starts.
  if (zero || low <= 0.6 * high) low = Math.min(0, low);
  if (zero || high < 0) high = Math.max(0, high);
  if (low === high) {
    if (low === 0) high = 1;
    else [low, high] = low > 0 ? [0, high] : [low, 0];
  }
  const rough = (high - low) / Math.max(1, count - 1);
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((part) => part * power).find((part) => part >= rough * 0.999) || 10 * power;
  const first = Math.floor(low / step + 1e-9);
  const last = Math.ceil(high / step - 1e-9);
  const ticks = Array.from({ length: last - first + 1 }, (_, index) => Number(((first + index) * step).toPrecision(12)));
  return { low: ticks[0], high: ticks[ticks.length - 1], ticks };
}

export const place = (value: number, scale: Scale, from: number, to: number): number => from + ((value - scale.low) / (scale.high - scale.low)) * (to - from);

/** The parts of a line between the empty places: a missing month is a gap and not a zero. */
export function segments(values: Array<number | null>): number[][] {
  const parts: number[][] = [];
  let open: number[] = [];
  values.forEach((value, index) => {
    if (value === null) {
      if (open.length) parts.push(open);
      open = [];
    } else open.push(index);
  });
  if (open.length) parts.push(open);
  return parts;
}

/** Ring slices as arcs, with a gap of two units on the outer edge between them. */
export function ringSlices(values: number[], outer: number, inner: number, gap = 2): Array<{ path: string; share: number }> {
  const total = values.reduce((sum, value) => sum + value, 0);
  const alone = values.filter((value) => value > 0).length === 1;
  let angle = -Math.PI / 2;
  const at = (radius: number, turn: number) => `${(radius * Math.cos(turn)).toFixed(3)} ${(radius * Math.sin(turn)).toFixed(3)}`;
  return values.map((value) => {
    const share = total > 0 ? value / total : 0;
    const from = angle;
    angle += share * 2 * Math.PI;
    if (share <= 0) return { path: "", share: 0 };
    if (alone) {
      const ring = (radius: number, sweep: number) =>
        `M${at(radius, 0)}A${radius} ${radius} 0 1 ${sweep} ${at(radius, Math.PI)}A${radius} ${radius} 0 1 ${sweep} ${at(radius, 2 * Math.PI)}Z`;
      return { path: `${ring(outer, 1)}${ring(inner, 0)}`, share };
    }
    const cut = Math.min(gap / 2 / outer, (angle - from) / 4);
    const [start, end] = [from + cut, angle - cut];
    const large = end - start > Math.PI ? 1 : 0;
    return { path: `M${at(outer, start)}A${outer} ${outer} 0 ${large} 1 ${at(outer, end)}L${at(inner, end)}A${inner} ${inner} 0 ${large} 0 ${at(inner, start)}Z`, share };
  });
}

/** A bar with a round end away from the zero and a straight foot on it, in both directions. */
export function barPath(x: number, y: number, width: number, height: number, end: "up" | "down" | "right" | "left"): string {
  const along = end === "up" || end === "down" ? height : width;
  const r = Math.min(4, along, (end === "up" || end === "down" ? width : height) / 2);
  const [left, top, right, bottom] = [x, y, x + width, y + height];
  if (end === "up") return `M${left} ${bottom}V${top + r}Q${left} ${top} ${left + r} ${top}H${right - r}Q${right} ${top} ${right} ${top + r}V${bottom}Z`;
  if (end === "down") return `M${left} ${top}V${bottom - r}Q${left} ${bottom} ${left + r} ${bottom}H${right - r}Q${right} ${bottom} ${right} ${bottom - r}V${top}Z`;
  if (end === "right") return `M${left} ${top}H${right - r}Q${right} ${top} ${right} ${top + r}V${bottom - r}Q${right} ${bottom} ${right - r} ${bottom}H${left}Z`;
  return `M${right} ${top}H${left + r}Q${left} ${top} ${left} ${top + r}V${bottom - r}Q${left} ${bottom} ${left + r} ${bottom}H${right}Z`;
}

/** „210 000 €“, „12,5 %“: the way the numbers stand in the answers. */
export function formatValue(value: number, unit = ""): string {
  const text = value.toLocaleString("bg-BG", { maximumFractionDigits: Math.abs(value) >= 100 ? 0 : 2, useGrouping: Math.abs(value) >= 10_000 });
  return unit ? `${text}\u00a0${unit}` : text;
}

/** Short for the axis: „200 хил.“, „1,2 млн.“. */
export function formatTick(value: number, scale: Scale): string {
  const top = Math.max(Math.abs(scale.low), Math.abs(scale.high));
  const [part, word] = top >= 1e9 ? [1e9, " млрд."] : top >= 1e6 ? [1e6, " млн."] : top >= 1e4 ? [1e3, " хил."] : [1, ""];
  if (value === 0) return "0";
  return `${(value / part).toLocaleString("bg-BG", { maximumFractionDigits: 2, useGrouping: false })}${word}`;
}

/** Which labels fit side by side: the first and the last always, the rest at an even step. */
export function shownLabels(count: number, room: number, widest: number): Set<number> {
  const fit = Math.max(2, Math.floor(room / Math.max(1, widest + 8)));
  if (count <= fit) return new Set(Array.from({ length: count }, (_, index) => index));
  const step = Math.ceil((count - 1) / (fit - 1));
  const shown = new Set<number>();
  for (let index = 0; index < count; index += step) shown.add(index);
  return shown;
}
