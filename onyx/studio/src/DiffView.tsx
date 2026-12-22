function tone(line: string): string {
  if (/^(?:\+\+\+|---|diff |index )/.test(line)) return "text-slate-500";
  if (line.startsWith("+")) return "text-emerald-300";
  if (line.startsWith("-")) return "text-rose-300";
  return line.startsWith("@@") ? "text-onyx-accent" : "text-slate-300";
}

/** Added lines are green, removed ones are red. */
export function DiffView({ diff }: { diff: string }) {
  if (!diff.trim()) return <p className="hint">Няма промени.</p>;
  return (
    <pre tabIndex={0} aria-label="Разлика" className="max-h-80 overflow-auto rounded-xl bg-onyx-950 p-3 text-xs leading-5">
      {diff
        .trimEnd()
        .split("\n")
        .map((line, index) => (
          <div key={index} className={tone(line)}>
            {line || " "}
          </div>
        ))}
    </pre>
  );
}
