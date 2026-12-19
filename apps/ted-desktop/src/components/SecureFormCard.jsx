import React, { useState } from "react";
import Icon from "./Icon.jsx";

// Secure login/card form. Values go to the vault; they are never written to chat or logs.
export default function SecureFormCard({ kind, label, onSave, busy }) {
  const [user, setUser] = useState("");
  const [secret, setSecret] = useState("");
  const [done, setDone] = useState(false);
  const k = kind || "login";
  async function submit(e) {
    e.preventDefault();
    if (busy || typeof onSave !== "function") return;
    const r = await onSave({ kind: k, label: label || k, username: user, value: secret });
    setSecret("");
    if (r && r.ok) setDone(true);
  }
  return (
    <form className="card approval ap-secure" data-testid="secure-form-card" onSubmit={submit}>
      <h4><Icon n="lock" />Сигурна форма · {label || (k === "card" ? "карта" : "вход")}</h4>
      <p className="dot-note">Стойностите отиват само във vault. Не се показват в чата и не се пишат в логовете.</p>
      {k !== "card" ? <input className="inp" value={user} onChange={(e) => setUser(e.target.value)} placeholder="Потребител / имейл" autoComplete="username" data-testid="secure-user" /> : null}
      <input className="inp" type="password" value={secret} onChange={(e) => setSecret(e.target.value)} placeholder={k === "card" ? "Номер на карта" : "Парола"} autoComplete={k === "card" ? "cc-number" : "current-password"} data-testid="secure-secret" />
      <div className="acts">
        <button className="b wine" type="submit" disabled={busy || !secret} data-testid="secure-save">{done ? "Записано" : "Запази във vault"}</button>
      </div>
    </form>
  );
}
