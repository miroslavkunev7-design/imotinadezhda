import React, { useEffect, useState } from "react";

export function LiveScreen({ shot, streamUrl, title, url, controlling, onTap, imgRef, sleepStatus }) {
  const [liveOk, setLiveOk] = useState(!!streamUrl);
  useEffect(() => { setLiveOk(!!streamUrl); }, [streamUrl]);
  return (
    <div className={"cl-screen" + (controlling ? " ctl" : "")} data-testid="live-screen">
      <div className="cl-sleep" data-testid="sleep-status">{sleepStatus === "sleeping" ? "Компютърът спи" : "Компютърът е буден"}</div>
      {liveOk && streamUrl ? (
        <iframe
          title={title || "Жив екран"}
          src={streamUrl}
          data-testid="live-stream"
          onError={() => setLiveOk(false)}
          style={{ width: "100%", minHeight: 240, border: 0, background: "#111" }}
        />
      ) : shot ? (
        <img ref={imgRef} src={shot} alt={"Екранът на облачния браузър: " + (title || url || "")} onClick={onTap} draggable={false} data-testid="live-fallback" />
      ) : (
        <div className="cl-boot"><i className="spin" />Стартирам компютъра на Дот…</div>
      )}
    </div>
  );
}
