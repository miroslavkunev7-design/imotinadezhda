import { useEffect, useState } from "react";
import { Icon } from "./icons";

const LANGUAGES: Record<string, string> = {
  python: "Python", py: "Python", bash: "Bash", sh: "Bash", javascript: "JavaScript", js: "JavaScript", typescript: "TypeScript", ts: "TypeScript",
  tsx: "TypeScript", sql: "SQL", html: "HTML", css: "CSS", json: "JSON", yaml: "YAML", java: "Java", php: "PHP", diff: "Разлика", text: "Резултат",
};

/** The clipboard needs https; on a plain address in the home network the old way still works. */
async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.append(area);
    area.select();
    const done = document.execCommand("copy");
    area.remove();
    return done;
  }
}

export function CodeBlock({ code, language }: { code: string; language: string }) {
  const [state, setState] = useState<"" | "done" | "failed">("");
  useEffect(() => {
    if (!state) return;
    const timer = window.setTimeout(() => setState(""), 2000);
    return () => window.clearTimeout(timer);
  }, [state]);
  return (
    <div className="overflow-hidden rounded-xl border border-white/10 bg-onyx-950">
      <div className="flex items-center justify-between gap-2 border-b border-white/10 pl-3">
        <span className="text-xs text-slate-400">{LANGUAGES[language.toLowerCase()] || "Код"}</span>
        <button type="button" onClick={async () => setState((await copyText(code)) ? "done" : "failed")} className="btn-quiet text-xs">
          <Icon name={state === "done" ? "check" : "copy"} className="h-4 w-4" />
          <span aria-live="polite">{state === "done" ? "Копирано" : state === "failed" ? "Не се копира" : "Копирай"}</span>
        </button>
      </div>
      <pre tabIndex={0} className="overflow-x-auto p-3 text-xs leading-relaxed">
        {code}
      </pre>
    </div>
  );
}
