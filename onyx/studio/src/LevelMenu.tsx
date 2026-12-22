import { useCallback, useState } from "react";
import { Agent, api, forAgent } from "./api";
import { warm } from "./chat";
import { patchConversation, useConversation } from "./chatState";
import { isBelow, LEVELS, LevelsInfo, levelTitle, pickLevel, useLevel } from "./effort";
import { MODES } from "./format";
import { Icon } from "./icons";
import { Modal, useLoad } from "./ui";

/** One button near the field. Behind it stand the four levels and the ways of working. */
export function LevelButton({ agent }: { agent: Agent }) {
  const [open, setOpen] = useState(false);
  const level = useLevel(agent);
  return (
    <>
      <button type="button" aria-haspopup="dialog" onClick={() => setOpen(true)} className="btn bg-onyx-accent/20 text-[#c5d1ff] hover:bg-onyx-accent/30">
        <Icon name="sliders" className="h-4 w-4" />
        Ниво: {levelTitle(level)}
      </button>
      {open ? <LevelMenu agent={agent} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function LevelMenu({ agent, onClose }: { agent: Agent; onClose: () => void }) {
  const level = useLevel(agent);
  const mode = useConversation(agent.id).mode || agent.default_mode || "ops";
  const { data } = useLoad(useCallback(() => api<LevelsInfo>(forAgent("/api/effort", agent.id)), [agent.id]));
  return (
    <Modal title="Ниво" onClose={onClose}>
      <p className="hint mb-3">
        {agent.name} помни избора ти. {agent.min_effort ? "По" : "Всичко работи и на Basic, а по"}-високите нива са по-силни и по-бавни.
      </p>
      <div role="group" aria-label="Ниво" className="space-y-2">
        {LEVELS.map((item) => {
          const low = isBelow(item.id, agent.min_effort);
          const live = data?.levels.find((row) => row.id === item.id);
          const note = low ? `${agent.name} работи най-малко на ${levelTitle(data?.minimum || "ultra")}.` : live?.note;
          return (
            <Pick
              key={item.id}
              title={item.title}
              hint={live?.hint || item.hint}
              note={note}
              on={item.id === level}
              disabled={low}
              onPick={() => {
                pickLevel(agent.id, item.id);
                // Another model needs a while to load, so it starts while the question is still being written.
                warm(agent);
                onClose();
              }}
            />
          );
        })}
      </div>
      <h3 className="mb-2 mt-5 font-medium">Режим на работа</h3>
      <div role="group" aria-label="Режим на работа" className="space-y-2">
        {MODES.map((item) => (
          <Pick
            key={item.id}
            title={item.label}
            hint={item.hint}
            on={item.id === mode}
            onPick={() => {
              patchConversation(agent.id, { mode: item.id });
              onClose();
            }}
          />
        ))}
      </div>
    </Modal>
  );
}

function Pick({
  title,
  hint,
  note,
  on,
  disabled,
  onPick,
}: {
  title: string;
  hint: string;
  note?: string;
  on: boolean;
  disabled?: boolean;
  onPick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      disabled={disabled}
      data-focus={on ? "" : undefined}
      onClick={onPick}
      className={`flex min-h-14 w-full items-center gap-3 rounded-xl border px-3 py-2 text-left disabled:cursor-not-allowed disabled:opacity-60 ${
        on ? "border-onyx-accent bg-onyx-accent/10" : "border-white/10 bg-onyx-800 enabled:hover:bg-onyx-700"
      }`}
    >
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium">{title}</span>
        <span className="block text-xs text-slate-400">{hint}</span>
        {note ? <span className="mt-1 block text-xs text-amber-200">{note}</span> : null}
      </span>
      {on ? <Icon name="check" className="h-5 w-5 text-onyx-accent" /> : null}
    </button>
  );
}
