import { api, send } from "./api";
import { createStore, useStore } from "./store";

const SILENCE = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=";

let player: HTMLAudioElement | null = null;
let currentUrl = "";
let turn = 0;
const playing = createStore<{ key: string; phase: "idle" | "loading" | "playing" }>({ key: "", phase: "idle" });

export function useSpeech(key: string): "idle" | "loading" | "playing" {
  return useStore(playing, (state) => (state.key === key ? state.phase : "idle"));
}

/** iPhone lets a page play sound only from an element that was first started by a tap. */
export function unlockAudio() {
  if (player) return;
  player = new Audio(SILENCE);
  player.play().catch(() => undefined);
}

function release() {
  if (currentUrl) URL.revokeObjectURL(currentUrl);
  currentUrl = "";
  playing.set(() => ({ key: "", phase: "idle" }));
}

export function stopSpeech() {
  turn += 1;
  player?.pause();
  release();
}

export async function playWav(audioBase64: string, key: string) {
  const mine = ++turn;
  const bytes = Uint8Array.from(atob(audioBase64), (char) => char.charCodeAt(0));
  player ||= new Audio();
  player.pause();
  release();
  currentUrl = URL.createObjectURL(new Blob([bytes], { type: "audio/wav" }));
  player.onended = release;
  player.onerror = () => {
    if (mine === turn) release();
  };
  player.src = currentUrl;
  playing.set(() => ({ key, phase: "playing" }));
  try {
    await player.play();
  } catch (err) {
    if (mine !== turn) return;
    release();
    if (err instanceof DOMException && err.name === "NotAllowedError") {
      throw new Error("Браузърът спря звука. Докосни „Прочети на глас“ под отговора.");
    }
    throw new Error("Звукът не може да се пусне на това устройство.");
  }
}

export async function speak(text: string, agentId: string, key: string) {
  if (!text.trim()) return;
  stopSpeech();
  const mine = turn;
  playing.set(() => ({ key, phase: "loading" }));
  try {
    const data = await send<{ audio_base64: string }>("/api/voice/tts", "POST", { text, agent_id: agentId });
    if (mine === turn) await playWav(data.audio_base64, key);
  } catch (err) {
    if (mine === turn) release();
    throw err;
  }
}

export type VoiceTurn = { transcript: string; reply: string; session_id: string; sources?: unknown; audio_base64?: string };

export function converse(
  blob: Blob,
  options: { agentId: string; sessionId: string | null; mode: string; effort: string; project?: string },
  signal: AbortSignal,
): Promise<VoiceTurn> {
  const extension = blob.type.includes("mp4") ? "m4a" : blob.type.includes("ogg") ? "ogg" : "webm";
  const fields: Record<string, string> = { agent_id: options.agentId, mode: options.mode, effort: options.effort };
  if (options.sessionId) fields.session_id = options.sessionId;
  if (options.project !== undefined) fields.project_id = options.project;
  const body = new FormData();
  body.append("file", blob, `speech.${extension}`);
  Object.entries(fields).forEach(([key, value]) => body.append(key, value));
  // The endpoint reads these as query parameters; without them the reply came from the default agent.
  return api<VoiceTurn>(`/api/voice/converse?${new URLSearchParams(fields)}`, { method: "POST", body, signal });
}

export async function openRecorder(): Promise<{ recorder: MediaRecorder; result: Promise<Blob> }> {
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
    throw new Error("Този браузър не дава достъп до микрофона. Отвори Студиото през https.");
  }
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch {
    throw new Error("Няма достъп до микрофона. Разреши го в настройките на браузъра.");
  }
  const recorder = new MediaRecorder(stream);
  const chunks: Blob[] = [];
  const result = new Promise<Blob>((resolve) => {
    recorder.ondataavailable = (event) => {
      if (event.data.size) chunks.push(event.data);
    };
    recorder.onstop = () => {
      stream.getTracks().forEach((track) => track.stop());
      resolve(new Blob(chunks, { type: recorder.mimeType || "audio/webm" }));
    };
  });
  recorder.start();
  return { recorder, result };
}
