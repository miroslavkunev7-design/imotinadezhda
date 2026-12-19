import React from "react";

export function TakeoverButton({ controlling, paused, reason, onTakeover, onHandback }) {
  const label = controlling ? "Върни управлението" : "Поеми управлението";
  return (
    <div className="cl-btns" data-testid="takeover-controls">
      {paused && reason ? <span className="cl-pill paused">Пауза: {reason}</span> : null}
      {controlling ? (
        <button className="b wine" onClick={onHandback} data-testid="cloud-return-pc">{label}</button>
      ) : (
        <button className="b wine" onClick={onTakeover} data-testid="cloud-takeover-pc">{label}</button>
      )}
    </div>
  );
}
