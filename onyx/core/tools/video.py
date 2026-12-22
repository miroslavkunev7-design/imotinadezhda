"""Local video understanding: ffmpeg frames + optional Whisper + Ollama VLM."""

from __future__ import annotations

import json
import shutil
import subprocess
import tempfile
import uuid
from pathlib import Path
from typing import Any, Callable

from core.config import Settings
from core.tools.documents import DocumentError, resolve_inside, workspace_paths
from core.tools.vision import VisionError, analyze_image, prepare_image, save_thumbnail

VIDEO_SUFFIXES = {".mp4", ".webm", ".mov", ".mkv", ".avi"}
MAX_VIDEO_BYTES = 80 * 1024 * 1024
MAX_DURATION_SECONDS = 180
DEFAULT_FRAMES = 8
MIN_FRAMES = 1
MAX_FRAMES = 12


class VideoError(RuntimeError):
    pass


def ffmpeg_bin(settings: Settings) -> str:
    return settings.onyx_ffmpeg_bin or "ffmpeg"


def ffprobe_bin(settings: Settings) -> str:
    ffmpeg = ffmpeg_bin(settings)
    if ffmpeg.endswith("ffmpeg"):
        return ffmpeg[: -len("ffmpeg")] + "ffprobe"
    return "ffprobe"


def _which(binary: str) -> bool:
    return Path(binary).is_file() or shutil.which(binary) is not None


def resolve_video(settings: Settings, path: str) -> Path:
    raw = (path or "").strip()
    if not raw:
        raise VideoError("липсва път към видео")
    try:
        target = resolve_inside(settings.onyx_workspace_dir, raw)
    except DocumentError as exc:
        raise VideoError(str(exc)) from exc
    if not target.is_file():
        raise VideoError(f"видеото липсва: {target.name}")
    if target.suffix.lower() not in VIDEO_SUFFIXES:
        raise VideoError("поддържат се MP4, WEBM, MOV, MKV и AVI")
    limit = min(MAX_VIDEO_BYTES, int(settings.onyx_upload_max_mb) * 1024 * 1024)
    if target.stat().st_size > limit:
        raise VideoError("видеото е твърде голямо за локален анализ")
    return target


def probe_video(
    settings: Settings,
    source: Path,
    runner: Callable[..., Any] | None = None,
) -> dict[str, Any]:
    probe = ffprobe_bin(settings)
    if runner is None and not _which(probe):
        return {"duration": 0.0, "width": 0, "height": 0, "probed": False}
    command = [
        probe,
        "-v",
        "error",
        "-show_entries",
        "format=duration:stream=width,height,codec_type",
        "-of",
        "json",
        str(source),
    ]
    execute = runner or subprocess.run
    try:
        completed = execute(command, check=False, capture_output=True, text=True, timeout=20)
    except (OSError, subprocess.TimeoutExpired) as exc:
        raise VideoError("ffprobe не успя да прочете видеото") from exc
    if getattr(completed, "returncode", 1) != 0:
        raise VideoError("видеото не може да се прочете")
    try:
        payload = json.loads(getattr(completed, "stdout", "") or "{}")
    except json.JSONDecodeError as exc:
        raise VideoError("ffprobe върна невалидни метаданни") from exc
    duration = float((payload.get("format") or {}).get("duration") or 0)
    width = height = 0
    for stream in payload.get("streams") or []:
        if stream.get("codec_type") == "video" or stream.get("width"):
            width = int(stream.get("width") or 0)
            height = int(stream.get("height") or 0)
            break
    return {"duration": duration, "width": width, "height": height, "probed": True}


def extract_frames_ffmpeg(
    settings: Settings,
    source: Path,
    dest_dir: Path,
    max_frames: int,
    interval: float,
    runner: Callable[..., Any] | None = None,
) -> list[Path]:
    ffmpeg = ffmpeg_bin(settings)
    if runner is None and not _which(ffmpeg):
        raise VideoError("ffmpeg липсва. На Ubuntu: sudo apt-get install -y ffmpeg")
    dest_dir.mkdir(parents=True, exist_ok=True)
    pattern = dest_dir / "frame-%02d.jpg"
    fps = 1.0 / max(interval, 0.2)
    command = [
        ffmpeg,
        "-y",
        "-i",
        str(source),
        "-vf",
        f"fps={fps:.4f},scale=1280:-2",
        "-frames:v",
        str(max_frames),
        str(pattern),
    ]
    execute = runner or subprocess.run
    try:
        completed = execute(command, check=False, capture_output=True, text=True, timeout=60)
    except (OSError, subprocess.TimeoutExpired) as exc:
        raise VideoError("ffmpeg не успя да извади кадри") from exc
    frames = sorted(dest_dir.glob("frame-*.jpg"))
    if getattr(completed, "returncode", 1) != 0 and not frames:
        raise VideoError("ffmpeg не създаде кадри от видеото")
    return frames[:max_frames]


def extract_frames_fallback(
    source: Path,
    dest_dir: Path,
    max_frames: int,
    extractor: Callable[..., Any] | None = None,
) -> list[dict[str, Any]]:
    """Pure-Python / mockable extractor used when ffmpeg is absent or tests inject frames."""
    dest_dir.mkdir(parents=True, exist_ok=True)
    if extractor is None:
        raise VideoError("ffmpeg липсва. На Ubuntu: sudo apt-get install -y ffmpeg")
    produced = extractor(source, dest_dir, max_frames)
    rows: list[dict[str, Any]] = []
    for index, item in enumerate(produced or []):
        if isinstance(item, dict):
            path = Path(item.get("path") or "")
            stamp = float(item.get("t") or index)
        else:
            path = Path(item)
            stamp = float(index)
        if path.is_file():
            rows.append({"path": path, "t": stamp})
        if len(rows) >= max_frames:
            break
    if not rows:
        raise VideoError("не бяха извлечени кадри от видеото")
    return rows


def _copy_frame(settings: Settings, frame: Path, index: int) -> str:
    paths = workspace_paths(settings)
    paths["outputs"].mkdir(parents=True, exist_ok=True)
    name = f"video-frame-{index:02d}-{uuid.uuid4().hex[:6]}.jpg"
    target = resolve_inside(paths["outputs"], name)
    prepared = prepare_image(frame)
    target.write_bytes(prepared["bytes"])
    return str(target.relative_to(paths["root"]))


def _maybe_transcript(
    settings: Settings,
    source: Path,
    transcriber: Callable[[Path], str] | None = None,
    runner: Callable[..., Any] | None = None,
) -> str:
    if transcriber is not None:
        try:
            return str(transcriber(source) or "").strip()
        except Exception:
            return ""
    ffmpeg = ffmpeg_bin(settings)
    if not _which(ffmpeg):
        return ""
    work = Path(tempfile.mkdtemp(prefix="onyx-video-audio-"))
    wav = work / "audio.wav"
    command = [ffmpeg, "-y", "-i", str(source), "-ac", "1", "-ar", "16000", "-vn", str(wav)]
    execute = runner or subprocess.run
    try:
        completed = execute(command, check=False, capture_output=True, text=True, timeout=40)
        if getattr(completed, "returncode", 1) != 0 or not wav.is_file() or wav.stat().st_size < 64:
            return ""
        from core.voice.stt import SpeechToText

        text = SpeechToText(settings).transcribe_bytes("clip.wav", wav.read_bytes()).get("text") or ""
        return str(text).strip()
    except Exception:
        return ""
    finally:
        shutil.rmtree(work, ignore_errors=True)


def analyze_video(
    settings: Settings,
    path: str,
    interval: float = 2.0,
    max_frames: int = DEFAULT_FRAMES,
    transcribe: bool = True,
    vision_runner: Callable[..., Any] | None = None,
    probe_runner: Callable[..., Any] | None = None,
    frame_runner: Callable[..., Any] | None = None,
    extractor: Callable[..., Any] | None = None,
    transcriber: Callable[[Path], str] | None = None,
    available_models: list[str] | None = None,
) -> dict[str, Any]:
    source = resolve_video(settings, path)
    frames_wanted = max(MIN_FRAMES, min(int(max_frames or DEFAULT_FRAMES), MAX_FRAMES))
    gap = float(interval or 2.0)
    if gap <= 0:
        raise VideoError("кадрите се гледат през положителен брой секунди")

    meta = probe_video(settings, source, runner=probe_runner)
    duration = float(meta.get("duration") or 0)
    if duration > MAX_DURATION_SECONDS:
        raise VideoError(f"видеото е по-дълго от {MAX_DURATION_SECONDS} секунди")

    work = Path(tempfile.mkdtemp(prefix="onyx-video-"))
    try:
        extracted: list[dict[str, Any]] = []
        if extractor is not None or (frame_runner is None and not _which(ffmpeg_bin(settings))):
            extracted = extract_frames_fallback(source, work, frames_wanted, extractor=extractor)
        else:
            paths = extract_frames_ffmpeg(
                settings, source, work, frames_wanted, gap, runner=frame_runner
            )
            extracted = [{"path": item, "t": round(index * gap, 2)} for index, item in enumerate(paths)]
        if not extracted:
            raise VideoError("не бяха извлечени кадри от видеото")

        scenes: list[dict[str, Any]] = []
        for index, item in enumerate(extracted, start=1):
            frame_path = Path(item["path"])
            relative = _copy_frame(settings, frame_path, index)
            try:
                seen = analyze_image(
                    settings,
                    relative,
                    mode="describe",
                    prompt=f"Кадър {index} от видео, секунда {item['t']}. Опиши сцената кратко.",
                    runner=vision_runner,
                    available_models=available_models if vision_runner is None else [],
                )
                summary = str(seen.get("summary") or "")
            except VisionError as exc:
                if vision_runner is None:
                    raise VideoError(str(exc)) from exc
                summary = str(exc)
            scenes.append(
                {
                    "index": index,
                    "t": item["t"],
                    "path": relative,
                    "summary": summary,
                }
            )

        transcript = _maybe_transcript(settings, source, transcriber=transcriber) if transcribe else ""
        timeline = "\n".join(f"{row['t']}s: {row['summary']}" for row in scenes)
        first = Path(settings.onyx_workspace_dir) / scenes[0]["path"]
        thumbnail = save_thumbnail(settings, prepare_image(first), stem="video")
        summary = scenes[0]["summary"] if len(scenes) == 1 else f"{len(scenes)} сцени. {scenes[0]['summary']}"
        return {
            "capability": 40,
            "path": str(source.relative_to(settings.onyx_workspace_dir.resolve())),
            "duration": duration,
            "resolution": [int(meta.get("width") or 0), int(meta.get("height") or 0)],
            "frames": scenes,
            "frame_count": len(scenes),
            "transcript": transcript,
            "timeline": timeline,
            "summary": summary[:800],
            "thumbnail": thumbnail,
            "ffmpeg": _which(ffmpeg_bin(settings)),
        }
    finally:
        shutil.rmtree(work, ignore_errors=True)
