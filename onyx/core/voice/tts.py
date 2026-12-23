"""Local Bulgarian TTS with Markdown cleanup and Piper/espeak adapters."""

from __future__ import annotations

import importlib.util
import logging
import re
import shutil
import subprocess
import sys
import tempfile
import wave
from io import BytesIO
from pathlib import Path
from typing import Any, Callable

from core.config import Settings
from core.voice.stt import VoiceError

log = logging.getLogger("onyx.tts")

# Piper на натоварен процесор говори поне два пъти по-бързо от речта, ~15 знака в секунда.
START_SECONDS = 20
CHARS_PER_SECOND = 20
MAX_SPEAK_SECONDS = 300

_CODE_FENCE = re.compile(r"```.*?```", re.DOTALL)
_INLINE_CODE = re.compile(r"`([^`]*)`")
_IMAGE = re.compile(r"!\[([^\]]*)\]\([^)]+\)")
_LINK = re.compile(r"\[([^\]]+)\]\([^)]+\)")
_HEADING = re.compile(r"^#{1,6}\s*", re.MULTILINE)
_BOLD = re.compile(r"(\*\*|(?<!\w)__)(?=\S)(.+?)(?<=\S)(\*\*|__(?!\w))")
# Само около цели думи: „my_file_name.pdf“ и „2 * 3 * 4“ не са наклонен текст.
_ITALIC = re.compile(r"(?<![\w*])\*(?=[^\s*])([^*\n]+?)(?<=\S)\*(?![\w*])|(?<![\w_])_(?=[^\s_])([^\n]+?)(?<=\S)_(?!\w)")
_LIST = re.compile(r"^\s*(?:[-*+]|\d+\.)\s+", re.MULTILINE)
_QUOTE = re.compile(r"^\s*>\s?", re.MULTILINE)
# Само истински тагове: „етаж < 5 и цена > 300“ е текст.
_HTML = re.compile(r"</?[A-Za-z][A-Za-z0-9-]*(?:\s+[^<>]*)?/?>|<!--.*?-->", re.DOTALL)
_TABLE_LINE = re.compile(r"^\s*\|?\s*:?-{2,}:?\s*(?:\|\s*:?-{2,}:?\s*)*\|?\s*$\n?", re.MULTILINE)
_TABLE_ROW = re.compile(r"^\s*\|(.+)\|\s*$", re.MULTILINE)
_SPACE = re.compile(r"[ \t]+")
_BLANK = re.compile(r"\n{2,}")


_VOICE_NAME = re.compile(r"[A-Za-z0-9][\w.-]{0,79}")
_LANGUAGES = {"bg": "български", "en": "английски", "de": "немски", "ru": "руски", "tr": "турски", "ro": "румънски"}


def _voice_label(name: str) -> str:
    match = re.fullmatch(r"([a-z]{2})_[A-Z]{2}-(.+?)(?:-(?:x_low|low|medium|high))?", name)
    if not match:
        return name
    return f"{match[2].replace('_', ' ').title()} · {_LANGUAGES.get(match[1], match[1])}"


def _row_aloud(match: re.Match[str]) -> str:
    """A table row is read as a list: „Площ, 64 кв. м“."""
    return ", ".join(cell.strip() for cell in match[1].split("|") if cell.strip())


def spoken_language(text: str, given: str | None = None) -> str:
    """Bulgarian or English for the voice. An explicit choice wins; otherwise the letters of the text decide."""
    wanted = (given or "").strip().lower()
    if wanted in {"en", "english", "английски", "на английски"}:
        return "en"
    if wanted in {"bg", "bulgarian", "български", "на български"}:
        return "bg"
    from core.tools.languages import detect_language, script_counts

    counts = script_counts(text)
    if counts.get("cyrillic", 0) > counts.get("latin", 0):
        return "bg"
    if detect_language(text) == "en" or counts.get("latin", 0) > counts.get("cyrillic", 0):
        return "en"
    return "bg"


def strip_markdown(text: str) -> str:
    cleaned = text or ""
    cleaned = _CODE_FENCE.sub(" ", cleaned)
    cleaned = _IMAGE.sub(r"\1", cleaned)
    cleaned = _LINK.sub(r"\1", cleaned)
    cleaned = _INLINE_CODE.sub(r"\1", cleaned)
    cleaned = _HEADING.sub("", cleaned)
    cleaned = _BOLD.sub(r"\2", cleaned)
    cleaned = _ITALIC.sub(lambda match: match[1] or match[2], cleaned)
    cleaned = _LIST.sub("", cleaned)
    cleaned = _QUOTE.sub("", cleaned)
    cleaned = _HTML.sub(" ", cleaned)
    cleaned = _TABLE_LINE.sub("", cleaned)
    cleaned = _TABLE_ROW.sub(_row_aloud, cleaned)
    cleaned = cleaned.replace("|", " ")
    cleaned = _SPACE.sub(" ", cleaned)
    cleaned = _BLANK.sub("\n", cleaned)
    return cleaned.strip()


def _program(name: str) -> str | None:
    return name if Path(name).is_file() else shutil.which(name)


def _last_line(completed: Any) -> str:
    lines = (getattr(completed, "stderr", b"") or b"").decode("utf-8", "replace").strip().splitlines()
    return lines[-1][:200] if lines else "без обяснение"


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
        self._warned = ""

    def voices(self) -> list[dict[str, str]]:
        """Piper voices installed on this server."""
        folder = Path(self.settings.onyx_voice_dir)
        names = {path.stem for path in folder.glob("*.onnx")} if folder.is_dir() else set()
        if Path(self.settings.onyx_piper_model).is_file():
            names.add(Path(self.settings.onyx_piper_model).stem)
        return [{"id": name, "label": _voice_label(name)} for name in sorted(names)]

    def speak(self, text: str, voice: str | None = None, language: str | None = None) -> dict[str, Any]:
        spoken = strip_markdown(text)
        if not spoken:
            raise VoiceError("няма текст за изговор")
        lang = spoken_language(spoken, language)
        if self.synthesizer:
            return {"text": spoken, "audio": self.synthesizer(spoken), "engine": self.settings.onyx_tts_engine, "fallback": False, "language": lang}
        audio, engine = self._synthesize(spoken, voice, lang)
        wanted = self._wanted()
        if engine != wanted and self._warned != engine:
            log.warning("гласът „%s“ не работи и се говори с резервния „%s“", wanted, engine)
        self._warned = engine if engine != wanted else ""
        return {"text": spoken, "audio": audio, "engine": engine, "fallback": engine != wanted, "language": lang}

    def ready(self) -> dict[str, Any]:
        """Which voice would speak now, without speaking: piper, only the simple reserve one, or none."""
        if self.synthesizer:
            return {"engine": self._wanted(), "fallback": False, "ready": True}
        if self._wanted() == "piper" and self._piper_command() and Path(self.settings.onyx_piper_model).is_file():
            return {"engine": "piper", "fallback": False, "ready": True}
        if self._wanted() == "xtts" and importlib.util.find_spec("TTS"):
            return {"engine": "xtts", "fallback": False, "ready": True}
        reserve = _program(self.settings.onyx_espeak_bin) is not None
        return {"engine": "espeak" if reserve else "", "fallback": self._wanted() != "espeak", "ready": reserve}

    def _wanted(self) -> str:
        engine = (self.settings.onyx_tts_engine or "piper").lower()
        return "espeak" if engine == "espeak-ng" else engine

    def _model_for(self, voice: str | None, language: str = "bg") -> Path:
        """The agent's own voice when its model is here, otherwise the default one for this language."""
        if voice and _VOICE_NAME.fullmatch(voice):
            model = Path(self.settings.onyx_voice_dir) / f"{voice}.onnx"
            if model.is_file() and (language != "en" or model.stem.lower().startswith("en")):
                return model
        if language == "en":
            english = self._english_model()
            if english is not None:
                return english
            raise VoiceError("на сървъра още няма английски глас")
        return Path(self.settings.onyx_piper_model)

    def _english_model(self) -> Path | None:
        folder = Path(self.settings.onyx_voice_dir)
        if not folder.is_dir():
            return None
        for pattern in ("en_US-*.onnx", "en_GB-*.onnx", "en-*.onnx"):
            found = sorted(path for path in folder.glob(pattern) if path.is_file())
            if found:
                return found[0]
        return None

    def _synthesize(self, text: str, voice: str | None = None, language: str = "bg") -> tuple[bytes, str]:
        """The sound and the engine that really made it."""
        fallback = (self.settings.onyx_tts_fallback or "").lower().replace("espeak-ng", "espeak")
        engines = {
            "piper": lambda: self._piper(text, voice, language),
            "xtts": lambda: self._xtts(text, language),
            "espeak": lambda: self._espeak(text, language),
        }
        for name in dict.fromkeys([self._wanted(), fallback, "espeak"]):
            if name not in engines:
                continue
            try:
                return engines[name](), name
            except Exception as exc:  # noqa: BLE001 - fallback engines are optional
                log.info("гласът %s не проговори: %s", name, exc)
        raise VoiceError("гласът на сървъра не работи в момента. Отговорът остава написан")

    def _piper_command(self) -> list[str]:
        """The service starts with a short PATH, so the program is looked for next to its own Python as well."""
        configured = self.settings.onyx_piper_bin or "piper"
        near = Path(sys.executable).parent
        for candidate in (configured, str(near / Path(configured).name), str(near / "piper")):
            if found := _program(candidate):
                return [found]
        for module in ("piper_tts", "piper"):
            if importlib.util.find_spec(module):
                return [sys.executable, "-m", module]
        return []

    def _run(self, command: list[str], text: str) -> Any:
        """Killed when it takes much longer than the text needs, so that a stuck program does not hold the answer."""
        limit = min(MAX_SPEAK_SECONDS, START_SECONDS + len(text) / CHARS_PER_SECOND)
        try:
            return self.runner(command, input=text.encode("utf-8"), check=False, capture_output=True, timeout=limit)
        except subprocess.TimeoutExpired as exc:
            raise VoiceError(f"изговорът не свърши за {limit:.0f} секунди") from exc

    def _piper(self, text: str, voice: str | None = None, language: str = "bg") -> bytes:
        model = self._model_for(voice, language)
        if not model.is_file():
            raise VoiceError("на сървъра още не е инсталиран гласът")
        # Тестовете с подменен runner нямат нужда от истинска програма.
        command = self._piper_command() or [self.settings.onyx_piper_bin or "piper"]
        work = Path(tempfile.mkdtemp(prefix="onyx-tts-"))
        output = work / "speech.wav"
        try:
            completed = self._run([*command, "--model", str(model), "--output_file", str(output)], text)
            if getattr(completed, "returncode", 1) != 0 or not output.is_file():
                log.info("гласът не изговори текста: %s", _last_line(completed))
                raise VoiceError("гласът не успя да изговори текста")
            audio = output.read_bytes()
            if audio[:4] != b"RIFF":
                raise VoiceError("гласът не върна звук, който може да се пусне")
            return audio
        finally:
            shutil.rmtree(work, ignore_errors=True)

    def _espeak(self, text: str, language: str = "bg") -> bytes:
        binary = _program(self.settings.onyx_espeak_bin)
        if binary is None:
            raise VoiceError("резервният глас на сървъра липсва")
        work = Path(tempfile.mkdtemp(prefix="onyx-tts-"))
        output = work / "speech.wav"
        voice = "en" if language == "en" else "bg"
        try:
            completed = self._run([binary, "-v", voice, "-w", str(output), "--stdin"], text)
            if getattr(completed, "returncode", 1) != 0 or not output.is_file():
                raise VoiceError("резервният глас не успя да изговори текста")
            audio = output.read_bytes()
            if audio[:4] != b"RIFF":
                raise VoiceError("гласът не върна звук, който може да се пусне")
            return audio
        finally:
            shutil.rmtree(work, ignore_errors=True)

    def _xtts(self, text: str, language: str = "bg") -> bytes:
        try:
            from TTS.api import TTS  # type: ignore
        except Exception as exc:  # noqa: BLE001
            raise VoiceError("многоезичният глас не е инсталиран на сървъра") from exc
        work = Path(tempfile.mkdtemp(prefix="onyx-tts-"))
        output = work / "speech.wav"
        try:
            model = TTS(self.settings.onyx_xtts_model)
            model.tts_to_file(text=text, file_path=str(output), language="en" if language == "en" else "bg")
            if not output.is_file():
                raise VoiceError("гласът не записа звук")
            return output.read_bytes()
        finally:
            shutil.rmtree(work, ignore_errors=True)
