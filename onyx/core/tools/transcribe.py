"""The spoken words of a recording as text with times, saved as a Word document in the agent's own folder."""

from __future__ import annotations

import re
import subprocess
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from core import progress
from core.config import Settings
from core.tools.documents import DocumentError, resolve_inside, workspace_paths
from core.tools.languages import name_bg
from core.voice.stt import ALLOWED_SUFFIXES, DIRECT_SECONDS, MAX_SECONDS, SpeechToText, VoiceError

# Толкова от преписа чете моделът и се показва в разговора. Целият текст е в документа.
PREVIEW_CHARS = 6000
PARAGRAPH_CHARS = 600
PAUSE_SECONDS = 1.6


class TranscribeError(RuntimeError):
    pass


def is_recording(path: str) -> bool:
    return Path(path).suffix.lower() in ALLOWED_SUFFIXES


def resolve_recording(settings: Settings, path: str) -> Path:
    if not (path or "").strip():
        raise TranscribeError("кажи ми кой запис да препиша или го прикачи")
    try:
        target = resolve_inside(workspace_paths(settings)["root"], path)
    except DocumentError as exc:
        raise TranscribeError(str(exc)) from exc
    if not target.is_file():
        raise TranscribeError(f"записът липсва: {target.name}")
    if target.suffix.lower() not in ALLOWED_SUFFIXES:
        raise TranscribeError("преписвам записи mp3, m4a, wav, ogg, opus, webm, mp4, aac, flac, 3gp, amr и caf")
    return target


def recording_seconds(settings: Settings, source: Path) -> float:
    """How long the recording is, read from its header. 0 when it is not written there, as in a stream from the browser."""
    ffmpeg = settings.onyx_ffmpeg_bin or "ffmpeg"
    ffprobe = f"{ffmpeg[: -len('ffmpeg')]}ffprobe" if ffmpeg.endswith("ffmpeg") else "ffprobe"
    try:
        done = subprocess.run(
            [ffprobe, "-v", "error", "-protocol_whitelist", "file", "-show_entries", "format=duration", "-of", "csv=p=0", str(source)],
            capture_output=True, timeout=30, stdin=subprocess.DEVNULL, check=False,
        )  # fmt: skip
        return float(done.stdout.decode().strip() or 0)
    except (OSError, ValueError, subprocess.TimeoutExpired):
        return 0.0


def is_long(seconds: float, size: int) -> bool:
    """Whether the person should not wait for it. Without a length in the header the size tells: speech is ~1 MB a minute."""
    return seconds > DIRECT_SECONDS if seconds else size > 12 * 1024 * 1024


def too_long(seconds: float) -> str:
    if seconds <= MAX_SECONDS:
        return ""
    return f"записът е {length_words(seconds)}, а най-дългият, който мога да препиша, е {MAX_SECONDS // 3600} часа. Раздели го на части"


def transcribe_audio(
    settings: Settings,
    stt: SpeechToText,
    path: str,
    language: str | None = None,
    stop: threading.Event | None = None,
) -> dict[str, Any]:
    """Blocking work for a thread: recognise, put into paragraphs, save."""
    source = resolve_recording(settings, path)
    if note := too_long(recording_seconds(settings, source)):
        raise TranscribeError(note)
    said = [-1]

    def show(done: float, total: float) -> None:
        percent = min(99, int(100 * done / total)) if total else 0
        if percent >= said[0] + 5 or said[0] < 0:
            said[0] = percent
            progress.report(f"Преписвам записа, готови са {percent}%" if percent else "Преписвам записа")

    progress.report("Слушам записа")
    try:
        heard = stt.transcribe_file(source, language, show, stop)
    except VoiceError as exc:
        raise TranscribeError(str(exc)) from exc
    progress.report("")
    text = heard["text"]
    if not text:
        raise TranscribeError("в записа не чух говор. Провери дали е този файл и дали има звук")
    paragraphs = _paragraphs(heard["segments"]) or [(None, text)]
    target = _own_file(workspace_paths(settings)["outputs"], source)
    save_transcript(target, source.name, heard, paragraphs)
    return {
        "path": str(target),
        "file": f"outputs/{target.name}",
        "kind": "docx",
        "title": f"Препис: {source.stem}",
        "source_path": path,
        "language": heard["language"],
        "duration": heard["duration"],
        "text": _shown(paragraphs)[:PREVIEW_CHARS],
        "characters": len(text),
        "cut": len(_shown(paragraphs)) > PREVIEW_CHARS,
        "segments": heard["segments"],
    }


def _own_file(folder: Path, source: Path) -> Path:
    """The same recording again replaces its transcript. „среща.m4a“ and „среща.mp3“ keep one each."""
    from docx import Document

    for number in range(1, 1000):
        target = folder / f"{source.stem}-препис{f' {number}' if number > 1 else ''}.docx"
        if not target.exists():
            return target
        try:
            if Document(str(target)).core_properties.subject == source.name:
                return target
        except Exception:  # noqa: BLE001 - файл, който не се чете, не е наш и не се пипа
            continue
    raise TranscribeError("вече има твърде много преписи с това име. Преименувай записа")


def _paragraphs(segments: list[dict[str, Any]]) -> list[tuple[float | None, str]]:
    """Whisper gives phrases. A longer pause or a finished sentence after enough text starts a new paragraph."""
    paragraphs: list[tuple[float | None, str]] = []
    before = 0.0
    for segment in segments:
        text = str(segment["text"]).strip()
        pause = float(segment["start"]) - before
        before = float(segment["end"])
        if paragraphs:
            start, written = paragraphs[-1]
            full = len(written) > PARAGRAPH_CHARS and written.endswith((".", "!", "?", "…"))
            if pause < PAUSE_SECONDS and not full:
                paragraphs[-1] = (start, f"{written} {text}")
                continue
        paragraphs.append((float(segment["start"]), text))
    return paragraphs


def clock(seconds: float) -> str:
    whole = int(seconds)
    hours, rest = divmod(whole, 3600)
    return f"{hours}:{rest // 60:02d}:{rest % 60:02d}" if hours else f"{rest // 60:02d}:{rest % 60:02d}"


def length_words(seconds: float) -> str:
    whole = max(1, round(seconds))
    if whole < 600:
        parts = [f"{whole // 60} мин." if whole >= 60 else "", f"{whole % 60} сек." if whole % 60 else ""]
        return " ".join(filter(None, parts))
    minutes = round(whole / 60)
    return f"{minutes} мин." if minutes < 60 else f"{minutes // 60} ч. {minutes % 60} мин."


def _shown(paragraphs: list[tuple[float | None, str]]) -> str:
    return "\n\n".join(text if start is None else f"[{clock(start)}] {text}" for start, text in paragraphs)


def save_transcript(target: Path, name: str, heard: dict[str, Any], paragraphs: list[tuple[float | None, str]]) -> None:
    from docx import Document
    from docx.shared import Pt, RGBColor

    document = Document()
    document.core_properties.subject = name[:255]
    title = document.add_heading(f"Препис на „{name}“", level=1)
    for run in title.runs:
        run.font.color.rgb = RGBColor(0x16, 0x4C, 0x86)
    language = name_bg(str(heard.get("language") or ""))
    details = [f"Времетраене {length_words(float(heard['duration']))}", f"език {language}" if language else ""]
    details.append(f"преписан на {datetime.now(timezone.utc).astimezone():%d.%m.%Y}")
    note = document.add_paragraph(", ".join(filter(None, details)) + ". Преписът е машинен, провери имената и числата по записа.")
    note.runs[0].font.size = Pt(9)
    for start, text in paragraphs:
        paragraph = document.add_paragraph()
        if start is not None:
            mark = paragraph.add_run(f"[{clock(start)}] ")
            mark.font.color.rgb = RGBColor(0x16, 0x4C, 0x86)
            mark.font.size = Pt(9)
        # Знаци, които XML не приема, понякога идват от разпознаването.
        paragraph.add_run(re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", "", text))
    target.parent.mkdir(parents=True, exist_ok=True)
    document.save(str(target))


