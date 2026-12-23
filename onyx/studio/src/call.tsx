import type { Room } from "livekit-client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Agent, api, bulgarian, errorText, send } from "./api";
import { Icon } from "./icons";
import { Spinner } from "./ui";

type Phase = "idle" | "connecting" | "connected";
/** What the agent does right now, as it tells it itself. */
type Doing = "" | "listening" | "thinking" | "speaking";

export type CallStatus = { configured?: boolean; reachable?: boolean; ready?: boolean; reason?: string; worker?: { alive?: boolean } };

const DOING: Record<Doing, string> = { "": "Агентът те слуша", listening: "Слушам те", thinking: "Мисля…", speaking: "Говоря. Можеш да ме прекъснеш." };

export type Call = {
  phase: Phase;
  agent: Agent | null;
  agentPresent: boolean;
  waitingLong: boolean;
  muted: boolean;
  doing: Doing;
  heard: string;
  start: (agent: Agent) => Promise<void>;
  hangUp: () => Promise<void>;
  toggleMute: () => Promise<void>;
};

export function useCall(onError: (message: string) => void): Call {
  const roomRef = useRef<Room | null>(null);
  /** Changes on every start and hang-up, so a call given up while connecting never opens the microphone. */
  const attempt = useRef(0);
  const [phase, setPhase] = useState<Phase>("idle");
  const [agent, setAgent] = useState<Agent | null>(null);
  const [agentPresent, setAgentPresent] = useState(false);
  const [waitingLong, setWaitingLong] = useState(false);
  const [muted, setMuted] = useState(false);
  const [doing, setDoing] = useState<Doing>("");
  const [heard, setHeard] = useState("");

  const reset = useCallback(() => {
    attempt.current += 1;
    roomRef.current = null;
    setPhase("idle");
    setAgent(null);
    setAgentPresent(false);
    setWaitingLong(false);
    setMuted(false);
    setDoing("");
    setHeard("");
  }, []);

  useEffect(() => {
    if (phase !== "connected" || agentPresent) return;
    const timer = window.setTimeout(() => setWaitingLong(true), 12_000);
    return () => window.clearTimeout(timer);
  }, [phase, agentPresent]);

  useEffect(
    () => () => {
      attempt.current += 1;
      void roomRef.current?.disconnect();
    },
    [],
  );

  const start = useCallback(
    async (target: Agent) => {
      if (roomRef.current || phase !== "idle") return;
      setPhase("connecting");
      setAgent(target);
      const mine = ++attempt.current;
      const givenUp = () => attempt.current !== mine;
      let room: Room | null = null;
      let connected = false;
      try {
        const status = await api<CallStatus>("/api/voice/livekit/status");
        if (!status.ready) throw new Error(`${bulgarian(status.reason, "Разговорите на живо не са готови.")} Засега ползвай микрофона в чата.`);
        const issued = await send<{ token: string; url: string }>("/api/voice/livekit/token", "POST", { agent_id: target.id });
        if (givenUp()) return;
        const { Room: LiveRoom, RoomEvent, Track } = await import("livekit-client");
        room = new LiveRoom();
        room
          .on(RoomEvent.Disconnected, () => {
            // A failed connect also ends here, but the catch below has the better explanation.
            if (!connected || givenUp()) return;
            reset();
            onError("Разговорът прекъсна.");
          })
          .on(RoomEvent.ParticipantConnected, () => setAgentPresent(true))
          .on(RoomEvent.ParticipantDisconnected, () => setAgentPresent((room?.remoteParticipants.size || 0) > 0))
          .on(RoomEvent.DataReceived, (payload, _from, _kind, topic) => {
            if (topic !== "onyx") return;
            const said = readState(payload);
            if (said.state) setDoing(said.state);
            if (said.heard) setHeard(said.heard);
          })
          .on(RoomEvent.TrackSubscribed, (track) => {
            if (track.kind !== Track.Kind.Audio) return;
            const element = track.attach();
            element.hidden = true;
            document.body.append(element);
          })
          .on(RoomEvent.TrackUnsubscribed, (track) => track.detach().forEach((element) => element.remove()));
        if (givenUp()) return;
        roomRef.current = room;
        await room.connect(issued.url, issued.token);
        if (givenUp()) return void room.disconnect();
        connected = true;
        await room.localParticipant.setMicrophoneEnabled(true);
        if (givenUp()) return void room.disconnect();
        await room.startAudio().catch(() => undefined);
        setAgentPresent(room.remoteParticipants.size > 0);
        setPhase("connected");
      } catch (err) {
        void room?.disconnect();
        if (givenUp()) return;
        reset();
        const denied = err instanceof DOMException && err.name === "NotAllowedError";
        onError(
          denied
            ? "Няма достъп до микрофона. Разреши го от настройките на браузъра и опитай пак."
            : errorText(err, "Обаждането не тръгна. Опитай пак или ползвай микрофона в чата."),
        );
      }
    },
    [phase, reset, onError],
  );

  const hangUp = useCallback(async () => {
    const room = roomRef.current;
    reset();
    await room?.disconnect();
  }, [reset]);

  const toggleMute = useCallback(async () => {
    const room = roomRef.current;
    if (!room) return;
    try {
      await room.localParticipant.setMicrophoneEnabled(muted);
      setMuted(!muted);
    } catch {
      onError("Микрофонът не се превключи. Опитай пак.");
    }
  }, [muted, onError]);

  return { phase, agent, agentPresent, waitingLong, muted, doing, heard, start, hangUp, toggleMute };
}

function readState(payload: Uint8Array): { state?: Doing; heard?: string } {
  try {
    const data = JSON.parse(new TextDecoder().decode(payload)) as { state?: string; heard?: string };
    return { state: data.state && data.state in DOING ? (data.state as Doing) : undefined, heard: typeof data.heard === "string" ? data.heard : undefined };
  } catch {
    return {};
  }
}

export function CallBar({ call }: { call: Call }) {
  if (call.phase === "idle" || !call.agent) return null;
  const detail =
    call.phase === "connecting"
      ? "Свързвам се…"
      : call.agentPresent
        ? call.muted
          ? "Микрофонът е спрян"
          : DOING[call.doing]
        : call.waitingLong
          ? "Връзката е готова, но агентът още не се е включил. Можеш да ползваш и микрофона в чата."
          : "Чакам агента да се включи…";
  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-white/10 bg-onyx-accent/10 px-4 py-2 text-sm">
      <div className="min-w-0 flex-1 basis-52" role="status">
        <p className="truncate font-medium">Разговор с {call.agent.name}</p>
        <p className="text-xs text-slate-300">{call.phase === "connecting" ? <Spinner label={detail} /> : detail}</p>
        {call.heard ? <p className="truncate text-xs text-slate-400">Чух: „{call.heard}“</p> : null}
      </div>
      {call.phase === "connected" ? (
        <button type="button" aria-pressed={call.muted} onClick={() => void call.toggleMute()} className="btn-soft">
          <Icon name="mic" className="h-4 w-4" />
          {call.muted ? "Включи микрофона" : "Спри микрофона"}
        </button>
      ) : null}
      <button type="button" onClick={() => void call.hangUp()} className="btn-danger">
        Край на разговора
      </button>
    </div>
  );
}
