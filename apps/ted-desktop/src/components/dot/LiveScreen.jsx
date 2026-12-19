import React, { useEffect, useState } from "react";

function allowedStream(url) {
  if (!url || typeof url !== "string") return false;
  try {
    const u = new URL(url, typeof window !== "undefined" ? window.location.origin : "https://imotinadezhda.bg");
    if (u.protocol !== "https:" && u.origin !== (typeof window !== "undefined" ? window.location.origin : "")) return false;
    const allowed = String((typeof process !== "undefined" && process.env && process.env.TED_STREAM_ORIGIN) || "").trim();
    if (allowed) return u.origin === allowed || u.href.startsWith(allowed);
    return u.protocol === "https:" || (typeof window !== "undefined" && u.origin === window.location.origin);
  } catch (e) {
    return false;
  }
}

export function LiveScreen({ shot, streamUrl, streamKind, title, url, controlling, onTap, imgRef, sleepStatus }) {
  const screenshot = streamKind === "screenshot" || !streamUrl;
  const [liveOk, setLiveOk] = useState(!screenshot && allowedStream(streamUrl));
  useEffect(() => { setLiveOk(!screenshot && allowedStream(streamUrl)); }, [streamUrl, streamKind]);
  const img = shot;
  return (
    <div className={"cl-screen" + (controlling ? " ctl" : "")} data-testid="live-screen">
      <div className="cl-sleep" data-testid="sleep-status">{sleepStatus === "sleeping" ? "Компютърът спи" : "Компютърът е буден"}</div>
      {liveOk && streamUrl ? (
        <iframe
          title={title || "Жив екран"}
          src={streamUrl}
          data-testid="live-stream"
          sandbox="allow-scripts allow-same-origin"
          referrerPolicy="no-referrer"
          onError={() => setLiveOk(false)}
          style={{ width: "100%", minHeight: 240, border: 0, background: "#111" }}
        />
      ) : img ? (
        <img ref={imgRef} src={img} alt={"Екранът на облачния браузър: " + (title || url || "")} onClick={onTap} draggable={false} data-testid="live-fallback" />
      ) : (
        <div className="cl-boot"><i className="spin" />Стартирам компютъра на Дот…</div>
      )}
    </div>
  );
}
