import { useState } from "react";
import { Agent, api } from "./api";
import { createStore, useStore } from "./store";

export type AvatarFile = { src: string; label: string; group: string };
type Branding = { logo: string; mark: string; avatars: AvatarFile[]; loaded: boolean };

const IMAGE_PATH = /^\/(?!\/)[^\s]+\.(webp|png|jpe?g|svg|gif|avif)(\?[^\s]*)?$/i;

/** Returns the value when it is a picture on this server, otherwise an empty string. */
function imagePath(value: unknown): string {
  return typeof value === "string" && IMAGE_PATH.test(value) ? value : "";
}

const NOTHING: Branding = { logo: "", mark: "", avatars: [], loaded: false };
let loadOnce: Promise<void> | null = null;
const store = createStore<Branding>(NOTHING, true);

export function loadBranding(): Promise<void> {
  loadOnce ||= api<{ logo?: unknown; mark?: unknown; avatars?: unknown }>("/api/branding")
    .then((data) => {
      const avatars = Array.isArray(data.avatars) ? (data.avatars as AvatarFile[]) : [];
      store.set(() => ({
        logo: imagePath(data.logo),
        mark: imagePath(data.mark),
        avatars: avatars.filter((item) => imagePath(item?.src)),
        loaded: true,
      }));
    })
    .catch(() => {
      loadOnce = null;
      store.set(() => ({ ...NOTHING, loaded: true }));
    });
  return loadOnce ?? Promise.resolve();
}

export function useBranding(): Branding {
  return useStore(store, (state) => state);
}

export function Logo({ large = false }: { large?: boolean }) {
  const { logo, mark } = useBranding();
  const [broken, setBroken] = useState("");
  const src = large ? logo || mark : mark || logo;
  if (src && src !== broken) {
    return (
      <img
        src={src}
        alt="Onyx"
        onError={() => setBroken(src)}
        className={large ? "max-h-20 w-auto max-w-full object-contain" : "h-9 w-auto max-w-[9rem] object-contain"}
      />
    );
  }
  return (
    <p className={`font-semibold uppercase tracking-[0.3em] text-onyx-accent ${large ? "text-lg" : "text-sm"}`}>
      Onyx{large ? " 7.3" : ""}
    </p>
  );
}

/** A short icon (letter or emoji) is shown as it is; old word icons such as "onyx" fall back to the name. */
function letterFor(agent: Pick<Agent, "name" | "icon">): string {
  const icon = (agent.icon || "").trim();
  if (icon && !imagePath(icon) && [...icon].length <= 2) return icon.toUpperCase();
  return ([...agent.name.trim()][0] || "?").toUpperCase();
}

export function AgentAvatar({
  agent,
  className = "h-10 w-10 text-base",
}: {
  agent: Pick<Agent, "name" | "icon">;
  className?: string;
}) {
  const [broken, setBroken] = useState("");
  const path = imagePath(agent.icon);
  const src = path === broken ? "" : path;
  return (
    <span
      aria-hidden="true"
      className={`grid shrink-0 place-items-center overflow-hidden rounded-full bg-onyx-950 font-semibold text-onyx-accent ring-1 ring-white/10 ${className}`}
    >
      {src ? (
        <img src={src} alt="" loading="lazy" onError={() => setBroken(src)} className="h-full w-full object-cover" />
      ) : (
        letterFor(agent)
      )}
    </span>
  );
}
