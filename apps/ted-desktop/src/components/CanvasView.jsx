import React from "react";

// Live Canvas: routine data slots plus a sandboxed iframe for HTML/Chart/Map artifacts.
// sandbox is exactly "allow-scripts" and stays origin-isolated.
export const SANDBOX = "allow-scripts";
export const CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: https:; font-src data:; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; worker-src 'none'";

export function sandboxSrcDoc(html) {
  return "<!doctype html><html><head><meta charset=\"utf-8\"><meta http-equiv=\"Content-Security-Policy\" content=\"" + CSP + "\"></head><body>" + String(html || "") + "</body></html>";
}

export default function CanvasView({ canvas, slots, title }) {
  const data = slots || (canvas && canvas.data_slots) || {};
  const html = (canvas && canvas.html) || "";
  const keys = Object.keys(data);
  return (
    <section className="canvas live-canvas" aria-label="Live Canvas" data-testid="canvas-view">
      <div className="cv-h"><b>{title || (canvas && canvas.title) || "Live Canvas"}</b></div>
      <div className="cv-body">
        {keys.length ? (
          <dl className="cv-slots" data-testid="canvas-slots">
            {keys.map((k) => (
              <React.Fragment key={k}>
                <dt>{k}</dt>
                <dd>{typeof data[k] === "string" ? data[k] : JSON.stringify(data[k])}</dd>
              </React.Fragment>
            ))}
          </dl>
        ) : <div className="note">Няма данни в слотовете.</div>}
        {html ? (
          <iframe
            title={title || "Live Canvas artifact"}
            data-testid="canvas-sandbox"
            sandbox={SANDBOX}
            referrerPolicy="no-referrer"
            srcDoc={sandboxSrcDoc(html)}
            className="cv-sandbox"
          />
        ) : null}
      </div>
    </section>
  );
}
