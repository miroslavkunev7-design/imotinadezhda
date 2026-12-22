import { FormEvent, useState } from "react";
import { errorText, send } from "./api";
import { Logo } from "./branding";
import { ErrorNote, Labeled, Spinner } from "./ui";

export default function Login({ notice, onDone }: { notice: string; onDone: () => Promise<void> }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!password || busy) return;
    setBusy(true);
    setError("");
    try {
      await send("/api/auth/login", "POST", { password });
      await onDone();
    } catch (err) {
      setError(errorText(err, "Входът не успя."));
      setBusy(false);
    }
  }

  return (
    <main className="app-height grid place-items-center overflow-y-auto bg-onyx-950 p-4">
      <form onSubmit={submit} className="w-full max-w-sm space-y-4 rounded-2xl border border-white/10 bg-onyx-900 p-6">
        <Logo large />
        <div>
          <h1 className="text-2xl font-semibold">Вход</h1>
          <p className="hint mt-1">{notice || "Само за теб. Данните ти се пазят на твоя сървър."}</p>
        </div>
        <Labeled label="Парола">
          {(id) => (
            <input
              id={id}
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete="current-password"
              className="field"
            />
          )}
        </Labeled>
        <ErrorNote message={error} />
        <button disabled={busy || !password} className="btn-primary w-full">
          {busy ? <Spinner /> : null}
          Влез
        </button>
      </form>
    </main>
  );
}
