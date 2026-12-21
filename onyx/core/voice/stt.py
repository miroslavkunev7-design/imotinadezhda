"""Local speech-to-text with ffmpeg conversion and faster-whisper."""

from __future__ import annotations

import re
import shutil
import subprocess
import tempfile
from pathlib import Path
from typing import Any, Callable

from core.config import Settings

ALLOWED_SUFFIXES = {".webm", ".ogg", ".oga", ".mp4", ".m4a", ".wav"}
SAFE_NAME = re.compile(r"^[A-Za-z0-9._-]+$")
ALLOWED_MODELS = {"tiny", "base", "small", "medium", "large-v3", "large-v3-turbo"}


class VoiceError(RuntimeError):
    pass


def safe_audio_filename(filename: str | None) -> str:
    raw = (filename or "speech.webm").strip() or "speech.webm"
    name = Path(raw).name
    if name != raw or ".." in raw or "/" in raw or "\\" in raw:
        raise VoiceError("path traversal е блокиран")
    if not SAFE_NAME.match(name):
        raise VoiceError("невалидно име на аудио файл")
    suffix = Path(name).suffix.lower()
    if suffix not in ALLOWED_SUFFIXES:
        raise VoiceError("позволени са само webm, ogg, mp4 и wav")
    return name


def convert_to_wav(
    settings: Settings,
    source: Path,
    destination: Path,
    runner: Callable[..., Any] | None = None,
) -> Path:
    ffmpeg = settings.onyx_ffmpeg_bin
    if not ffmpeg or "/" in Path(ffmpeg).name and not Path(ffmpeg).is_file() and shutil.which(ffmpeg) is None:
        if shutil.which(ffmpeg) is None and not Path(ffmpeg).is_file():
            raise VoiceError("ffmpeg липсва")
    command = [
        ffmpeg,
        "-y",
        "-i",
        str(source),
        "-ac",
        "1",
        "-ar",
        "16000",
        "-f",
        "wav",
        str(destination),
    ]
    run = runner or subprocess.run
    completed = run(command, check=False, capture_output=True)
    if getattr(completed, "returncode", 1) != 0 or not destination.is_file():
        raise VoiceError("ffmpeg не успя да конвертира аудиото")
    return destination


class SpeechToText:
    def __init__(
        self,
        settings: Settings,
        transcriber: Callable[[Path], str] | None = None,
        converter: Callable[[Settings, Path, Path], Path] | None = None,
    ) -> None:
        self.settings = settings
        self.transcriber = transcriber
        self.converter = converter
        self._model = None

    def transcribe_bytes(self, filename: str | None, content: bytes) -> dict[str, str]:
        if not content:
            raise VoiceError("празно аудио")
        safe_name = safe_audio_filename(filename)
        work = Path(tempfile.mkdtemp(prefix="onyx-stt-"))
        source = work / safe_name
        wav = work / "speech-16k.wav"
        try:
            source.write_bytes(content)
            if self.converter:
                self.converter(self.settings, source, wav)
            else:
                convert_to_wav(self.settings, source, wav)
            text = self.transcriber(wav) if self.transcriber else self._whisper(wav)
            return {"text": text.strip(), "language": self.settings.onyx_whisper_language}
        finally:
            shutil.rmtree(work, ignore_errors=True)

    def _whisper(self, wav: Path) -> str:
        model_name = self.settings.onyx_whisper_model
        if model_name not in ALLOWED_MODELS:
            raise VoiceError("неподдържан Whisper модел")
        if self._model is None:
            from faster_whisper import WhisperModel

            download_root = str(self.settings.onyx_voice_dir / "whisper")
            self._model = WhisperModel(
                model_name,
                device="cpu",
                compute_type=self.settings.onyx_whisper_compute,
                cpu_threads=self.settings.onyx_whisper_threads,
                download_root=download_root,
            )
        segments, _info = self._model.transcribe(
            str(wav),
            language=self.settings.onyx_whisper_language,
        )
        return " ".join(segment.text.strip() for segment in segments if segment.text).strip()
