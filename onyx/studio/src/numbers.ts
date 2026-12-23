/** Numbers and dates as people write them in tables: „1 100 000 €“, „92 м²“, „1,5 млн. лв.“, „12.05.2026“. No imports,
    so the tests of the server can run this file on its own. */

export type Cell = string | number;
export type Column = { key: string; label: string; numeric?: boolean; sortable?: boolean; filterable?: boolean };
export type Row = Record<string, Cell>;
export type Sort = { key: string; down: boolean } | null;

const NUMBER = /^[<>~≈]?\s*([-−–+]?)\s*(\d[\d\s\u00a0\u202f.,']*)\s*(хил|млн|млрд)?\.?\s*([^\d\s-][^\d-]{0,14})?$/i;
const SCALE: Record<string, number> = { хил: 1e3, млн: 1e6, млрд: 1e9 };
const MONEY = /^(€|eur|евро|лв\.?|bgn|\$|usd|£|gbp)/i;
const LEV = /^(лв\.?|bgn)/i;
/** The fixed rate of the lev to the euro. */
const LEV_IN_EURO = 1.95583;

/** „1.234,56“, „1,234.56“, „210 000“ and „1,5“ → a number. One mark with exactly three digits after it is a thousand. */
function digits(text: string): number {
  const plain = text.replace(/[\s\u00a0\u202f']/g, "").replace(/[.,]+$/, "");
  const comma = plain.lastIndexOf(",");
  const dot = plain.lastIndexOf(".");
  const mark = Math.max(comma, dot);
  if (mark < 0) return Number(plain);
  const both = comma >= 0 && dot >= 0;
  const char = plain[mark];
  const repeated = plain.split(char).length > 2;
  const thousands = !both && (repeated || (/^[1-9]\d{0,2}[.,]\d{3}$/.test(plain) && char === "."));
  if (thousands) return Number(plain.replace(/[.,]/g, ""));
  return Number(`${plain.slice(0, mark).replace(/[.,]/g, "")}.${plain.slice(mark + 1)}`);
}

export function readNumber(value: unknown): { value: number; unit: string } | null {
  if (typeof value === "number") return Number.isFinite(value) ? { value, unit: "" } : null;
  const text = String(value ?? "").trim();
  if (readDate(text) !== null) return null;
  const match = text.match(NUMBER) || text.replace(/^(€|\$|£)\s*(.*)$/, "$2 $1").match(NUMBER);
  if (!match) return null;
  const number = digits(match[2]) * (SCALE[(match[3] || "").toLowerCase()] || 1);
  if (!Number.isFinite(number)) return null;
  return { value: match[1] && match[1] !== "+" ? -number : number, unit: (match[4] || "").trim() };
}

/** „12.05.2026“, „12.05.2026 г.“, „2026-05-12“, with or without an hour → a number that grows with time. */
export function readDate(value: unknown): number | null {
  const text = String(value ?? "").trim();
  const hour = "(?:[ ,T]+(\\d{1,2}):(\\d{2})(?::\\d{2})?)?";
  const own = text.match(new RegExp(`^(\\d{1,2})[./](\\d{1,2})[./](\\d{4})(?:\\s?г\\.?)?${hour}$`));
  const iso = text.match(new RegExp(`^(\\d{4})-(\\d{2})-(\\d{2})${hour}`));
  const [year, month, day, hours, minutes] = own
    ? [own[3], own[2], own[1], own[4], own[5]]
    : iso
      ? [iso[1], iso[2], iso[3], iso[4], iso[5]]
      : ["", "", "", "", ""];
  if (!year || Number(month) < 1 || Number(month) > 12 || Number(day) < 1 || Number(day) > 31) return null;
  return Date.UTC(Number(year), Number(month) - 1, Number(day), Number(hours || 0), Number(minutes || 0));
}

const filled = (rows: Row[], key: string) => rows.map((row) => String(row[key] ?? "").trim()).filter((text) => text && text !== "-" && text !== "—");

/** Every filled cell of the column is a number, so it stands on the right. */
export function isNumeric(rows: Row[], key: string): boolean {
  const cells = filled(rows, key);
  return cells.length > 0 && cells.every((cell) => readNumber(cell) !== null);
}

/** What the cells of one column are compared by. Different currencies are not mixed, except levs and euros. */
function measure(rows: Row[], key: string): (row: Row) => number | string | null {
  const cells = filled(rows, key);
  const text = (row: Row) => String(row[key] ?? "").trim() || null;
  if (!cells.length) return text;
  if (cells.every((cell) => readDate(cell) !== null)) return (row) => readDate(row[key]);
  if (!cells.every((cell) => readNumber(cell) !== null)) return text;
  const money = new Set(cells.map((cell) => readNumber(cell)!.unit).filter((unit) => MONEY.test(unit)).map((unit) => (LEV.test(unit) ? "€" : unit.toLowerCase().replace(/^(eur|евро).*/, "€"))));
  if (money.size > 1) return text;
  const levs = cells.some((cell) => LEV.test(readNumber(cell)!.unit)) && cells.some((cell) => !LEV.test(readNumber(cell)!.unit));
  return (row) => {
    const read = readNumber(row[key]);
    if (!read) return null;
    return levs && LEV.test(read.unit) ? read.value / LEV_IN_EURO : read.value;
  };
}

/** A new list in the asked order. Empty cells stay last both ways, equal ones keep their places. */
export function sortRows(rows: Row[], sort: Sort): Row[] {
  if (!sort) return rows;
  const of = measure(rows, sort.key);
  return rows
    .map((row, at) => ({ row, at, value: of(row) }))
    .sort((left, right) => {
      if (left.value === null || right.value === null) return left.value === right.value ? left.at - right.at : left.value === null ? 1 : -1;
      const order =
        typeof left.value === "number" && typeof right.value === "number"
          ? left.value - right.value
          : String(left.value).localeCompare(String(right.value), "bg", { numeric: true, sensitivity: "base" });
      return (sort.down ? -order : order) || left.at - right.at;
    })
    .map((item) => item.row);
}

export function filterRows(rows: Row[], columns: Column[], words: string, key: string): Row[] {
  const needle = words.trim().toLowerCase();
  if (!needle) return rows;
  const keys = key ? [key] : columns.map((column) => column.key);
  return rows.filter((row) => keys.some((name) => String(row[name] ?? "").toLowerCase().includes(needle)));
}

function csvCell(value: unknown): string {
  let text = String(value ?? "");
  // Excel runs a cell that starts like a formula. A negative number is not one.
  if (/^[=+\-@\t\r]/.test(text) && !readNumber(text)) text = `'${text}`;
  return /[",;\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** The mark at the start tells Excel that the letters are Cyrillic. */
export function csvOf(columns: Column[], rows: Row[]): string {
  const lines = [columns.map((column) => column.label), ...rows.map((row) => columns.map((column) => row[column.key]))];
  return `\ufeff${lines.map((line) => line.map(csvCell).join(",")).join("\r\n")}\r\n`;
}

/** A name that every system accepts for a file. */
export function safeName(title: string, fallback: string): string {
  return title.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80) || fallback;
}
