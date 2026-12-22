"""Local Bulgarian TTS with Markdown cleanup and Piper/espeak adapters."""

from __future__ import annotations

import re
import shutil
import subprocess
import tempfile
import wave
from io import BytesIO
from pathlib import Path
from typing import Any, Callable

from core.config import Settings
from core.voice.stt import VoiceError

_CODE_FENCE = re.compile(r"```.*?```", re.DOTALL)
_INLINE_CODE = re.compile(r"`([^`]*)`")
_IMAGE = re.compile(r"!\[([^\]]*)\]\([^)]+\)")
_LINK = re.compile(r"\[([^\]]+)\]\([^)]+\)")
_HEADING = re.compile(r"^#{1,6}\s*", re.MULTILINE)
_BOLD = re.compile(r"(\*\*|__)(.*?)\1")
_ITALIC = re.compile(r"(\*|_)(.*?)\1")
_LIST = re.compile(r"^\s*(?:[-*+]|\d+\.)\s+", re.MULTILINE)
_QUOTE = re.compile(r"^\s*>\s?", re.MULTILINE)
_HTML = re.compile(r"<[^>]+>")
_SPACE = re.compile(r"[ \t]+")
_BLANK = re.compile(r"\n{2,}")


_VOICE_NAME = re.compile(r"[A-Za-z0-9][\w.-]{0,79}")
_LANGUAGES = {"bg": "български", "en": "английски", "de": "немски", "ru": "руски", "tr": "турски", "ro": "румънски"}


def _voice_label(name: str) -> str:
    match = re.fullmatch(r"([a-z]{2})_[A-Z]{2}-(.+?)(?:-(?:x_low|low|medium|high))?", name)
    if not match:
        return name
    return f"{match[2].replace('_', ' ').title()} · {_LANGUAGES.get(match[1], match[1])}"


def strip_markdown(text: str) -> str:
    cleaned = text or ""
    cleaned = _CODE_FENCE.sub(" ", cleaned)
    cleaned = _IMAGE.sub(r"\1", cleaned)
    cleaned = _LINK.sub(r"\1", cleaned)
    cleaned = _INLINE_CODE.sub(r"\1", cleaned)
    cleaned = _HEADING.sub("", cleaned)
    cleaned = _BOLD.sub(r"\2", cleaned)
    cleaned = _ITALIC.sub(r"\2", cleaned)
    cleaned = _LIST.sub("", cleaned)
    cleaned = _QUOTE.sub("", cleaned)
    cleaned = _HTML.sub(" ", cleaned)
    cleaned = cleaned.replace("|", " ")
    cleaned = _SPACE.sub(" ", cleaned)
    cleaned = _BLANK.sub("\n", cleaned)
    return cleaned.strip()


def silent_wav(duration_ms: int = 200, sample_rate: int = 16000) -> bytes:
    frames = int(sample_rate * duration_ms / 1000)
    buffer = BytesIO()
    with wave.open(buffer, "wb") as handle:
        handle.setnchannels(1)
        handle.setsampwidth(2)
        handle.setframerate(sample_rate)
        handle.writeframes(b"\x00\x00" * frames)
    return buffer.getvalue()


class TextToSpeech:
    def __init__(
        self,
        settings: Settings,
        synthesizer: Callable[[str], bytes] | None = None,
        runner: Callable[..., Any] | None = None,
    ) -> None:
        self.settings = settings
        self.synthesizer = synthesizer
        self.runner = runner or subprocess.run

    def voices(self) -> list[dict[str, str]]:
        """Piper voices installed on this server."""
        folder = Path(self.settings.onyx_voice_dir)
        names = {path.stem for path in folder.glob("*.onnx")} if folder.is_dir() else set()
        if Path(self.settings.onyx_piper_model).is_file():
            names.add(Path(self.settings.onyx_piper_model).stem)
        return [{"id": name, "label": _voice_label(name)} for name in sorted(names)]

    def speak(self, text: str, voice: str | None = None) -> dict[str, Any]:
        spoken = strip_markdown(text)
        if not spoken:
            raise VoiceError("няма текст за изговор")
        audio = self.synthesizer(spoken) if self.synthesizer else self._synthesize(spoken, voice)
        return {"text": spoken, "audio": audio, "engine": self.settings.onyx_tts_engine}

    def _model_for(self, voice: str | None) -> Path:
        """The agent's own voice when its model is here, otherwise the default one."""
        if voice and _VOICE_NAME.fullmatch(voice):
            model = Path(self.settings.onyx_voice_dir) / f"{voice}.onnx"
            if model.is_file():
                return model
        return Path(self.settings.onyx_piper_model)

    def _synthesize(self, text: str, voice: str | None = None) -> bytes:
        engine = (self.settings.onyx_tts_engine or "piper").lower()
        errors: list[str] = []
        order = [engine]
        fallback = (self.settings.onyx_tts_fallback or "").lower()
        if fallback and fallback not in order:
            order.append(fallback)
        if "espeak" not in order:
            order.append("espeak")
        for name in order:
            try:
                if name == "piper":
                    return self._piper(text, voice)
                if name == "xtts":
                    return self._xtts(text)
                if name in {"espeak", "espeak-ng"}:
                    return self._espeak(text)
            except Exception as exc:  # noqa: BLE001 - fallback engines are optional
                errors.append(f"{name}: {exc}")
        raise VoiceError("локалният TTS не успя: " + "; ".join(errors))

    def _piper(self, text: str, voice: str | None = None) -> bytes:
        model = self._model_for(voice)
        if not model.is_file():
            raise VoiceError(f"липсва Piper модел: {model}")
        binary = self.settings.onyx_piper_bin
        work = Path(tempfile.mkdtemp(prefix="onyx-tts-"))
        output = work / "speech.wav"
        try:
            completed = self.runner(
                [binary, "--model", str(model), "--output_file", str(output)],
                input=text.encode("utf-8"),
                check=False,
                capture_output=True,
            )
            if getattr(completed, "returncode", 1) != 0 or not output.is_file():
                raise VoiceError("Piper не синтезира аудио")
            return output.read_bytes()
        finally:
            shutil.rmtree(work, ignore_errors=True)

    def _espeak(self, text: str) -> bytes:
        binary = self.settings.onyx_espeak_bin
        if shutil.which(binary) is None and not Path(binary).is_file():
            raise VoiceError("espeak-ng липсва")
        work = Path(tempfile.mkdtemp(prefix="onyx-tts-"))
        output = work / "speech.wav"
        try:
            completed = self.runner(
                [binary, "-v", "bg", "-w", str(output), "--stdin"],
                input=text.encode("utf-8"),
                check=False,
                capture_output=True,
            )
            if getattr(completed, "returncode", 1) != 0 or not output.is_file():
                raise VoiceError("espeak-ng не синтезира аудио")
            return output.read_bytes()
        finally:
            shutil.rmtree(work, ignore_errors=True)

    def _xtts(self, text: str) -> bytes:
        try:
            from TTS.api import TTS  # type: ignore
        except Exception as exc:  # noqa: BLE001
            raise VoiceError("XTTS-v2 не е инсталиран локално") from exc
        work = Path(tempfile.mkdtemp(prefix="onyx-tts-"))
        output = work / "speech.wav"
        try:
            model = TTS(self.settings.onyx_xtts_model)
            model.tts_to_file(text=text, file_path=str(output), language="bg")
            if not output.is_file():
                raise VoiceError("XTTS не записа WAV")
            return output.read_bytes()
        finally:
            shutil.rmtree(work, ignore_errors=True)
