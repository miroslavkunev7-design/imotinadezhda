import { useCallback, useEffect, useRef, useState } from "react";
import { api, forAgent, saveBlob, send } from "./api";
import type { SurfaceRecord } from "./DynamicUIRenderer";
import { formatDateTime } from "./format";
import { Icon } from "./icons";
import { safeName } from "./numbers";
import { CopyButton, SayButton, SurfaceCard, useSurface } from "./surface";
import { ErrorNote, Loading, Modal, Spinner, useAction } from "./ui";

type AppVersion = { version: number; request?: string; created_at?: string };
type Report = { kind: "error" | "blocked"; message: string };

/** Never `allow-same-origin`: with it the app would read this page. Forms may only raise their event, the policy inside
    the document stops them from sending anything. */
const SANDBOX = "allow-scripts allow-forms";

/** The app runs apart from the Studio: no network, no cookies, no access to this page. It can only say that it failed. */
function Frame({ title, code, className, onReport }: { title: string; code: string; className: string; onReport: (report: Report) => void }) {
  const ref = useRef<HTMLIFrameElement>(null);
  useEffect(() => {
    const hear = (event: MessageEvent) => {
      if (!ref.current || event.source !== ref.current.contentWindow) return;
      const data = event.data as { onyx?: unknown; message?: unknown } | null;
      const kind = data?.onyx === "app-error" ? "error" : data?.onyx === "app-blocked" ? "blocked" : null;
      if (kind) onReport({ kind, message: String(data?.message || "").slice(0, 400) });
    };
    window.addEventListener("message", hear);
    return () => window.removeEventListener("message", hear);
  }, [onReport]);
  return <iframe ref={ref} title={title} sandbox={SANDBOX} referrerPolicy="no-referrer" srcDoc={code} className={className} />;
}

export default function WebAppSandbox({ spec }: { spec: SurfaceRecord }) {
  const { agentId } = useSurface();
  const appId = String(spec.app_id || "");
  const [app, setApp] = useState<SurfaceRecord>(spec);
  const [versions, setVersions] = useState<AppVersion[]>([]);
  const [mode, setMode] = useState<"app" | "code" | "versions">("app");
  const [narrow, setNarrow] = useState(false);
  const [large, setLarge] = useState(false);
  const [report, setReport] = useState<Report | null>(null);
  /** Grows when the app has to start from the beginning. */
  const [run, setRun] = useState(0);
  const { busy, error, setError, run: act } = useAction();
  const title = String(app.title || spec.title || "Приложение");
  const version = Number(app.version || spec.version || 0);
  const code = String(app.document || "");

  const show = useCallback((next: SurfaceRecord) => {
    setApp(next);
    setReport(null);
    setRun((current) => current + 1);
  }, []);

  /** After a reload the conversation remembers which app and which version it was; the code itself stays in the database. */
  const load = useCallback(
    async (wanted?: number) => {
      const data = await api<{ app: SurfaceRecord; versions: AppVersion[] }>(forAgent(`/api/web-apps/${encodeURIComponent(appId)}${wanted ? `?version=${wanted}` : ""}`, agentId));
      setVersions(data.versions || []);
      return data.app;
    },
    [agentId, appId],
  );
  useEffect(() => {
    show(spec);
    if (spec.document || !appId) return;
    void act("load", async () => show(await load(Number(spec.version) || undefined)));
  }, [spec, appId, load, act, show]);

  const openVersions = () => {
    setMode("versions");
    if (appId) void act("versions", () => load(version));
  };
  const choose = (mode_: typeof mode) => `chip ${mode === mode_ ? "bg-onyx-accent font-medium text-onyx-950" : "bg-onyx-800 text-slate-200"}`;
  const latest = Math.max(version, ...versions.map((item) => item.version));

  return (
    <SurfaceCard title={title} tools={version > 1 ? <span className="tag bg-onyx-accent/15 text-[#c5d1ff]">версия {version}</span> : null}>
      <div className="scroll-row">
        <button type="button" aria-pressed={mode === "app"} className={choose("app")} onClick={() => setMode("app")}>
          Приложение
        </button>
        <button type="button" aria-pressed={mode === "code"} className={choose("code")} onClick={() => setMode("code")}>
          Код
        </button>
        {appId ? (
          <button type="button" aria-pressed={mode === "versions"} className={choose("versions")} onClick={openVersions}>
            Версии
          </button>
        ) : null}
      </div>
      <ErrorNote message={error} onClose={() => setError("")} />
      {mode === "code" ? (
        <pre tabIndex={0} className="max-h-96 max-w-full overflow-auto whitespace-pre-wrap break-all rounded-xl bg-onyx-900 p-3 text-xs leading-relaxed">
          {[app.html, app.css ? `<style>\n${String(app.css)}\n</style>` : "", app.js ? `<script>\n${String(app.js)}\n</script>` : ""].filter(Boolean).map(String).join("\n\n") || code}
        </pre>
      ) : mode === "versions" ? (
        <ul className="space-y-2">
          {versions.length ? null : <li>{busy === "versions" ? <Spinner label="Зареждам версиите…" /> : <span className="hint">Няма записани версии.</span>}</li>}
          {versions.map((item) => (
            <li key={item.version} className="flex flex-wrap items-center gap-2 rounded-xl bg-onyx-900 px-3 py-2">
              <div className="min-w-0 flex-1 basis-48">
                <p className="font-medium">
                  Версия {item.version}
                  {item.version === version ? " (на екрана)" : ""}
                </p>
                <p className="hint prose-text line-clamp-2">{[formatDateTime(item.created_at), item.request].filter(Boolean).join(" · ")}</p>
              </div>
              {item.version === version ? null : (
                <button type="button" disabled={Boolean(busy)} className="btn-soft" onClick={() => void act(`show-${item.version}`, async () => { show(await load(item.version)); setMode("app"); })}>
                  Виж
                </button>
              )}
              {item.version === latest ? null : (
                <button
                  type="button"
                  disabled={Boolean(busy)}
                  className="btn-soft"
                  onClick={() =>
                    void act(`back-${item.version}`, async () => {
                      const data = await send<{ app: SurfaceRecord }>(forAgent(`/api/web-apps/${encodeURIComponent(appId)}/restore`, agentId), "POST", { version: item.version, agent_id: agentId });
                      show(await load(Number(data.app.version) || undefined));
                      setMode("app");
                    })
                  }
                >
                  {busy === `back-${item.version}` ? <Spinner /> : null}
                  Върни тази версия
                </button>
              )}
            </li>
          ))}
        </ul>
      ) : code ? (
        large ? (
          <p className="hint">Приложението е отворено на цял екран.</p>
        ) : (
          <div className="max-w-full overflow-hidden rounded-xl border border-white/10 bg-onyx-900">
            <Frame key={run} title={title} code={code} onReport={setReport} className={`mx-auto block h-[28rem] w-full max-w-full border-0 bg-[#0d1016] ${narrow ? "max-w-[390px]" : ""}`} />
          </div>
        )
      ) : busy === "load" ? (
        <Loading label="Отварям приложението…" />
      ) : (
        <p className="hint">Кодът на това приложение не е запазен. Поискай го отново в разговора.</p>
      )}
      {report && mode === "app" ? (
        <div role="alert" className="space-y-2 rounded-xl bg-amber-400/15 px-3 py-2 text-amber-100">
          <p>{report.kind === "error" ? "Приложението даде грешка, докато работеше." : "Приложението опита да вземе нещо отвън и беше спряно. То работи без интернет."}</p>
          <SayButton
            label="Поправи"
            text={
              report.kind === "error"
                ? `/web-app поправи приложението „${title}“, при работа дава грешка: ${report.message}`
                : `/web-app поправи приложението „${title}“ да работи без нищо от интернет`
            }
          />
        </div>
      ) : null}
      {code ? (
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-soft" onClick={() => setLarge(true)}>
            <Icon name="external" className="h-4 w-4" />
            Цял екран
          </button>
          <button type="button" aria-pressed={narrow} className="btn-soft hidden md:inline-flex" onClick={() => setNarrow((current) => !current)}>
            <Icon name="phone" className="h-4 w-4" />
            {narrow ? "Покажи широко" : "Покажи като на телефон"}
          </button>
          <button type="button" className="btn-soft" onClick={() => show(app)}>
            <Icon name="refresh" className="h-4 w-4" />
            Започни отначало
          </button>
          <button type="button" className="btn-soft" onClick={() => saveBlob(new Blob([code], { type: "text/html;charset=utf-8" }), `${safeName(title, "Приложение")}.html`)}>
            <Icon name="download" className="h-4 w-4" />
            Свали
          </button>
          {mode === "code" ? <CopyButton text={code} label="Копирай кода" /> : null}
        </div>
      ) : null}
      <p className="text-xs text-slate-400">Работи отделно от Onyx и без интернет. Въведеното в него се пази, докато е отворено.</p>
      {large ? (
        <Modal title={title} variant="full" onClose={() => setLarge(false)}>
          <div className="flex h-full flex-col">
            <div className="safe-top flex items-center gap-2 border-b border-white/10 px-3 py-1">
              <p className="min-w-0 flex-1 truncate font-medium">{title}</p>
              <button type="button" onClick={() => setLarge(false)} className="btn-icon" aria-label="Затвори целия екран">
                <Icon name="close" />
              </button>
            </div>
            <Frame key={run} title={title} code={code} onReport={setReport} className="min-h-0 w-full max-w-full flex-1 border-0 bg-[#0d1016]" />
          </div>
        </Modal>
      ) : null}
    </SurfaceCard>
  );
}
