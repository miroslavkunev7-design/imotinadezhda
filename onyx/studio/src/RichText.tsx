import { memo, ReactNode } from "react";
import { CodeBlock } from "./CodeBlock";
import { safeUrl } from "./format";
import { DataTable } from "./InteractiveTable";

const INLINE =
  /(`[^`\n]+`)|\*\*([^\n]+?)\*\*|\[([^\]\n]+)\]\(((?:[^\s()]|\([^\s()]*\))+)(?:\s+"[^"\n]*")?\)|(https?:\/\/(?:[^\s<>"'()\]]|\([^\s<>"'()]*\))+)|\*([^\s*](?:[^*\n]*[^\s*])?)\*(?![\w*])/g;

function Anchor({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="text-[#b4c4ff] underline underline-offset-2">
      {children}
    </a>
  );
}

/** Models write this one tag inside tables, where a new line is not possible. */
const breaks = (text: string) => text.replace(/<br\s*\/?>/gi, "\n");

function inline(text: string): ReactNode[] {
  const parts: ReactNode[] = [];
  let last = 0;
  for (const match of text.matchAll(INLINE)) {
    const [whole, code, bold, label, target, bare, italic] = match;
    const at = match.index;
    // "5*3*2" is a product, not italics. (No lookbehind in the pattern: iOS before 16.4 cannot parse it.)
    if (italic && at > 0 && /[\p{L}\d*]/u.test(text[at - 1])) continue;
    let used = whole;
    let node: ReactNode = whole;
    if (code) node = <code className="rounded bg-onyx-950 px-1 py-0.5 text-[0.9em]">{code.slice(1, -1)}</code>;
    else if (bold) node = <strong className="font-semibold text-white">{inline(bold)}</strong>;
    else if (italic) node = <em>{italic}</em>;
    else if (label) {
      const href = safeUrl(target);
      node = href ? <Anchor href={href}>{label}</Anchor> : label;
    } else if (bare) {
      used = bare.replace(/[.,;:!?]+$/, "");
      const href = safeUrl(used);
      node = href ? <Anchor href={href}>{used}</Anchor> : used;
    }
    if (at > last) parts.push(breaks(text.slice(last, at)));
    parts.push(<span key={at}>{node}</span>);
    last = at + used.length;
  }
  if (last < text.length) parts.push(breaks(text.slice(last)));
  return parts;
}

const cells = (line: string) =>
  line
    .trim()
    .replace(/^\||\|$/g, "")
    .split("|")
    .map((cell) => cell.trim());

/** What a cell says without the marks of the formatting, for the order and for the file. */
const plain = (cell: string) =>
  cell
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/\*\*([^*]+)\*\*|`([^`]+)`/g, "$1$2")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .trim();

/** A table in the text of an answer sorts and downloads as every other table. */
const TextTable = memo(
  function TextTable({ head, rows }: { head: string[]; rows: string[][] }) {
    const written = new Map(rows.flat().map((cell) => [plain(cell), cell]));
    return (
      <DataTable
        title="Таблица"
        columns={head.map((label, index) => ({ key: `c${index}`, label }))}
        rows={rows.map((row) => Object.fromEntries(head.map((_, index) => [`c${index}`, plain(row[index] || "")])))}
        head={inline}
        show={(value) => inline(written.get(String(value ?? "")) ?? String(value ?? ""))}
      />
    );
  },
  (before, after) => JSON.stringify(before) === JSON.stringify(after),
);

const FENCE = /^\s*(`{3,})\s*([\w+#.-]*)/;
const ONE_LINE = /^\s*```([^`]+)```\s*$/;
const HEADING = /^\s*#{1,6}\s+(.*)$/;
const ITEM = /^(\s*)(?:[-*•]|(\d{1,3})[.)])\s+(.*)$/;
const RULE = /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/;
const DIVIDER = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;

/** The small part of Markdown that local models really use, built from React nodes, never from raw HTML. */
function blocks(source: string): ReactNode[] {
  const lines = source.replace(/\r\n/g, "\n").split("\n");
  const out: ReactNode[] = [];
  let at = 0;
  while (at < lines.length) {
    const line = lines[at];
    const key = at;
    if (!line.trim() || RULE.test(line)) {
      at += 1;
    } else if (ONE_LINE.test(line)) {
      out.push(<CodeBlock key={key} code={(line.match(ONE_LINE) as RegExpMatchArray)[1].trim()} language="" />);
      at += 1;
    } else if (FENCE.test(line)) {
      const [, fence, language] = line.match(FENCE) as RegExpMatchArray;
      const start = ++at;
      // A longer frame may hold a shorter one: code that itself contains ```.
      while (at < lines.length && !(lines[at].trim().startsWith(fence) && /^`+$/.test(lines[at].trim()))) at += 1;
      out.push(<CodeBlock key={key} code={lines.slice(start, at).join("\n")} language={language} />);
      at += 1;
    } else if (line.includes("|") && lines[at + 1]?.includes("-") && lines[at + 1].includes("|") && DIVIDER.test(lines[at + 1])) {
      const head = cells(line);
      const rows: string[][] = [];
      at += 2;
      while (at < lines.length && lines[at].includes("|")) rows.push(cells(lines[at++]));
      out.push(<TextTable key={key} head={head} rows={rows} />);
    } else if (HEADING.test(line)) {
      out.push(
        <p key={key} className="pt-1 text-base font-semibold text-white">
          {inline(line.match(HEADING)![1])}
        </p>,
      );
      at += 1;
    } else if (ITEM.test(line)) {
      const items: ReactNode[] = [];
      while (at < lines.length && ITEM.test(lines[at])) {
        const [, indent, number, text] = lines[at].match(ITEM)!;
        const level = Math.min(3, Math.floor(indent.replace(/\t/g, "  ").length / 2));
        items.push(
          <li key={at} className="flex gap-2" style={{ paddingLeft: `${level}rem` }}>
            <span aria-hidden="true" className="shrink-0 tabular-nums text-onyx-accent">
              {number ? `${number}.` : "•"}
            </span>
            <span className="min-w-0 whitespace-pre-line">{inline(text)}</span>
          </li>,
        );
        at += 1;
      }
      out.push(
        <ul key={key} className="space-y-1">
          {items}
        </ul>,
      );
    } else {
      const start = at;
      while (
        at < lines.length &&
        lines[at].trim() &&
        (at === start || !(FENCE.test(lines[at]) || HEADING.test(lines[at]) || ITEM.test(lines[at]) || lines[at].trim().startsWith("|")))
      ) {
        at += 1;
      }
      out.push(
        <p key={key} className="whitespace-pre-wrap">
          {inline(lines.slice(start, at).join("\n").replace(/^>\s?/gm, ""))}
        </p>,
      );
    }
  }
  return out;
}

export const RichText = memo(function RichText({ text }: { text: string }) {
  return <div className="prose-text space-y-2 text-[15px] leading-relaxed">{blocks(text)}</div>;
});
