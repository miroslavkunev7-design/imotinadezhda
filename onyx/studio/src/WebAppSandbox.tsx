import { useMemo, useState } from "react";
import { saveBlob } from "./api";
import { Icon } from "./icons";
import type { SurfaceRecord } from "./DynamicUIRenderer";

export default function WebAppSandbox({ spec }: { spec: SurfaceRecord }) {
  const [mode, setMode] = useState<"preview" | "code">("preview");
  const [viewport, setViewport] = useState<"mobile" | "desktop">("mobile");
  const documentHtml = String(spec.document || spec.html || "");
  const code = useMemo(
    () => `<!-- html -->\n${String(spec.html || "")}\n\n<!-- css -->\n${String(spec.css || "")}\n\n<!-- js -->\n${String(spec.js || "")}`,
    [spec.css, spec.html, spec.js],
  );

  return (
    <article className="mt-3 w-full min-w-0 max-w-3xl rounded-2xl border border-white/10 bg-onyx-950 p-4 text-sm">
      <h3 className="prose-text font-semibold">{String(spec.title || "Уеб приложение")}</h3>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className={mode === "preview" ? "btn-primary min-h-11" : "btn-soft min-h-11"} onClick={() => setMode("preview")}>
          Преглед
        </button>
        <button type="button" className={mode === "code" ? "btn-primary min-h-11" : "btn-soft min-h-11"} onClick={() => setMode("code")}>
          Код
        </button>
        <button type="button" className={viewport === "mobile" ? "btn-primary min-h-11" : "btn-soft min-h-11"} onClick={() => setViewport("mobile")}>
          Телефон
        </button>
        <button type="button" className={viewport === "desktop" ? "btn-primary min-h-11" : "btn-soft min-h-11"} onClick={() => setViewport("desktop")}>
          Настолен
        </button>
        <button
          type="button"
          className="btn-soft min-h-11"
          onClick={() => saveBlob(new Blob([documentHtml], { type: "text/html;charset=utf-8" }), `${String(spec.title || "app")}.html`)}
        >
          <Icon name="download" className="h-4 w-4" />
          Изтегли .html
        </button>
      </div>
      {mode === "code" ? (
        <pre className="prose-text mt-3 max-h-80 overflow-auto whitespace-pre-wrap rounded-xl bg-onyx-900 p-3 text-xs">{code}</pre>
      ) : (
        <div className="mt-3 max-w-full overflow-x-auto">
          <iframe
            title={String(spec.title || "Преглед")}
            sandbox="allow-scripts"
            srcDoc={documentHtml}
            className={`h-80 rounded-xl bg-white ${viewport === "mobile" ? "w-[390px] max-w-full" : "w-full min-w-[20rem]"}`}
          />
        </div>
      )}
    </article>
  );
}
