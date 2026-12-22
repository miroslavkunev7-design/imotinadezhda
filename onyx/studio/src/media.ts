/** Photos, clips, scans and screens in the conversation: what is chosen, what is sent, and how it reads afterwards. */

import { uploadFile } from "./api";
import { fileName } from "./chatState";
import type { IconName } from "./icons";

export type LookKind = "photo" | "video" | "text" | "screen";
/** A file that waits above the message field with the way it will be looked at. */
export type Look = { kind: LookKind; path: string; mode: string };

/** The word goes into the command, so the server and the person read the same thing. */
export const PHOTO_MODES = [
  { id: "описание", label: "Описание" },
  { id: "имот", label: "Имот" },
  { id: "щети", label: "Щети по кола" },
  { id: "предмети", label: "Предмети" },
  { id: "надписи", label: "Надписи" },
];

const COMMANDS: Record<LookKind, string> = { photo: "/vision", video: "/video", text: "/ocr", screen: "/screen" };
const NAMES: Record<string, { label: string; icon: IconName }> = {
  vision: { label: "Снимка", icon: "eye" },
  video: { label: "Видео", icon: "video" },
  ocr: { label: "Прочети текста", icon: "file" },
  screen: { label: "Екран", icon: "screen" },
  image: { label: "Нарисувай", icon: "brush" },
};

export const LOOK_HINTS: Record<LookKind, string> = {
  photo: "Попитай нещо за снимката или само изпрати.",
  video: "Попитай нещо за видеото или само изпрати.",
  screen: "Попитай нещо за екрана или само изпрати.",
  text: "Ще препиша текста от файла.",
};

export function lookMessage(look: Look, question: string): string {
  const mode = look.kind === "photo" ? `${look.mode || PHOTO_MODES[0].id} ` : "";
  const asked = look.kind === "text" ? "" : question.trim();
  return `${COMMANDS[look.kind]} ${mode}"${look.path}"${asked ? `\n${asked}` : ""}`;
}

export type MediaWords = { label: string; icon: IconName; file: string; words: string };

const COMMAND = /^\/(vision|video|screen|ocr|image)(?=\s|$)\s*/i;
// A title is cut by the server at a fixed length, sometimes in the middle of the name of the file.
const FILE = /^["“„]([^"“”\n]+)(?:["“”]|$)|^([^\n]+?\.(?:png|jpe?g|webp|mp4|webm|mov|mkv|avi|pdf|docx|txt|md))(?=\s|$)/i;

/** A sent command as a person would say it. Null for an ordinary message. */
export function mediaWords(text: string): MediaWords | null {
  const command = text.trim().match(COMMAND);
  if (!command) return null;
  const name = command[1].toLowerCase();
  const { label, icon } = NAMES[name];
  let rest = text.trim().slice(command[0].length);
  if (name === "image") return { label, icon, file: "", words: rest.replace(/^[1-3]\s+(?=\D)/, "") };
  const mode = name === "vision" ? PHOTO_MODES.find((item) => rest.toLowerCase().startsWith(`${item.id} `)) : undefined;
  if (mode) rest = rest.slice(mode.id.length).trim();
  const file = rest.match(FILE);
  const words = file ? rest.slice(file[0].length).trim() : rest;
  const whose = name === "screen" && !file ? "Екранът на „Компютър“" : label;
  return { label: mode && mode !== PHOTO_MODES[0] ? `${label}, ${mode.label.toLowerCase()}` : whose, icon, file: fileName(file?.[1] || file?.[2] || ""), words };
}

/** Phones and old browsers cannot share a screen. There the button is not shown at all. */
export const canShareScreen = () => Boolean(navigator.mediaDevices && "getDisplayMedia" in navigator.mediaDevices);

/** One picture of the screen the person chooses. The sharing stops right after it. */
export async function shareScreen(agentId: string): Promise<string | null> {
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
  } catch (err) {
    // The person closed the choice of a screen. That is an answer, not a mistake.
    if (err instanceof DOMException && ["NotAllowedError", "AbortError"].includes(err.name)) return null;
    throw new Error("Браузърът не даде достъп до екрана.");
  }
  try {
    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.srcObject = stream;
    await video.play();
    // The window for choosing a screen is still fading away in the first frame.
    await new Promise((resolve) => window.setTimeout(resolve, 400));
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext("2d")?.drawImage(video, 0, 0);
    const blob = canvas.width ? await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png")) : null;
    if (!blob) throw new Error("Екранът не можа да се снима. Опитай пак.");
    return await uploadFile(new File([blob], `ekran-${Date.now()}.png`, { type: "image/png" }), agentId);
  } finally {
    stream.getTracks().forEach((track) => track.stop());
  }
}

export function clock(seconds?: number): string {
  const whole = Math.max(0, Math.floor(seconds || 0));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}
