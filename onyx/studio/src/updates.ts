import { useEffect, useState } from "react";

const CHECK_EVERY_MS = 10 * 60_000;

const entryOf = (html: string) => html.match(/\/assets\/index-[\w-]+\.js/)?.[0] || "";

/** An app kept open on the phone for days never reloads itself, so say when the server has a newer one. */
export function useNewVersion(): boolean {
  const [available, setAvailable] = useState(false);
  useEffect(() => {
    const current = entryOf(document.documentElement.innerHTML);
    if (!current || available) return;
    let last = Date.now();
    const check = async () => {
      if (document.hidden || Date.now() - last < CHECK_EVERY_MS) return;
      last = Date.now();
      try {
        const response = await fetch("/", { cache: "no-store" });
        const latest = response.ok ? entryOf(await response.text()) : "";
        if (latest && latest !== current) setAvailable(true);
      } catch {
        // No network right now; the next return to the app checks again.
      }
    };
    document.addEventListener("visibilitychange", check);
    return () => document.removeEventListener("visibilitychange", check);
  }, [available]);
  return available;
}
