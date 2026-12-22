import { useEffect, useMemo, useState } from "react";
import { Agent, send } from "./api";
import { AgentAvatar, AvatarFile, loadBranding, useBranding } from "./branding";
import { Icon } from "./icons";
import { Empty, ErrorNote, Loading, Panel, PanelHead, Spinner, useAction } from "./ui";

const GROUPS: Record<string, string> = { cyber: "Кибер", ice: "Лед" };

function Option({
  file,
  selected,
  saving,
  disabled,
  onPick,
}: {
  file: AvatarFile;
  selected: boolean;
  saving: boolean;
  disabled: boolean;
  onPick: () => void;
}) {
  const [broken, setBroken] = useState(false);
  if (broken) return null;
  return (
    <li>
      <button
        type="button"
        aria-pressed={selected}
        aria-label={`Аватар ${file.label}`}
        title={file.label}
        disabled={disabled}
        onClick={onPick}
        className={`relative block aspect-square w-full overflow-hidden rounded-2xl bg-onyx-950 ring-offset-2 ring-offset-onyx-900 transition-shadow ${
          selected ? "ring-2 ring-onyx-accent" : "ring-1 ring-white/10 hover:ring-white/40"
        }`}
      >
        <img
          src={file.src}
          alt=""
          loading="lazy"
          decoding="async"
          onError={() => setBroken(true)}
          className="h-full w-full object-cover"
        />
        {selected || saving ? (
          <span className="absolute bottom-1 right-1 grid h-6 w-6 place-items-center rounded-full bg-onyx-accent text-onyx-950">
            {saving ? <Spinner /> : <Icon name="check" className="h-4 w-4" />}
          </span>
        ) : null}
      </button>
    </li>
  );
}

export default function AvatarPicker({ agent, onUpdated }: { agent: Agent; onUpdated: (agent: Agent) => void }) {
  const { avatars, loaded } = useBranding();
  const { busy, error, setError, run } = useAction();
  useEffect(() => {
    void loadBranding();
  }, []);
  const groups = useMemo(() => {
    const map = new Map<string, AvatarFile[]>();
    avatars.forEach((file) => map.set(file.group || "", [...(map.get(file.group || "") || []), file]));
    return [...map.entries()];
  }, [avatars]);

  const pick = (icon: string) =>
    run(icon || "letter", async () => {
      const data = await send<{ agent: Agent }>(`/api/agents/${agent.id}`, "PATCH", { icon });
      onUpdated(data.agent);
    });

  return (
    <Panel>
      <PanelHead title="Аватар" hint={`Така ще изглежда ${agent.name} навсякъде в Студиото.`} />
      <div className="card flex flex-wrap items-center gap-4">
        <AgentAvatar agent={agent} className="h-20 w-20 text-3xl" />
        <div className="min-w-0 flex-1 basis-40">
          <p className="prose-text font-medium">{agent.name}</p>
          <p className="hint">Промяната се записва веднага.</p>
        </div>
        {agent.icon ? (
          <button type="button" disabled={Boolean(busy)} onClick={() => void pick("")} className="btn-soft">
            {busy === "letter" ? <Spinner /> : null}
            Само буква
          </button>
        ) : null}
      </div>
      <ErrorNote message={error} onClose={() => setError("")} />
      {!loaded ? <Loading /> : null}
      {loaded && !avatars.length ? (
        <Empty title="Още няма качени картинки">Засега показваме първата буква от името. Щом картинките са на сървъра, ще ги видиш тук.</Empty>
      ) : null}
      {groups.map(([group, files]) => (
        <section key={group} aria-label={GROUPS[group] || group || "Аватари"}>
          {group || groups.length > 1 ? (
            <h3 className="mb-2 text-sm font-medium text-slate-300">
              {GROUPS[group] || group || "Други"} <span className="text-slate-400">({files.length})</span>
            </h3>
          ) : null}
          <ul className="grid grid-cols-4 gap-3 sm:grid-cols-6 lg:grid-cols-8">
            {files.map((file) => (
              <Option
                key={file.src}
                file={file}
                selected={agent.icon === file.src}
                saving={busy === file.src}
                disabled={Boolean(busy)}
                onPick={() => void pick(file.src)}
              />
            ))}
          </ul>
        </section>
      ))}
    </Panel>
  );
}
