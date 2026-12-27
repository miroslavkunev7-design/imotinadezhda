"""Local speech-to-text: ffmpeg makes the sound uniform, faster-whisper reads it from a model on the disk.

Nothing here ever goes to the network: the model is put on the disk by the setup script, and when it is not there
the person is told so.
"""

from __future__ import annotations

import logging
import re
import shutil
import subprocess
import tempfile
import threading
import wave
from collections.abc import Callable, Iterator
from pathlib import Path
from typing import Any

from core.config import Settings

log = logging.getLogger("onyx.stt")

ALLOWED_SUFFIXES = {
    ".webm", ".ogg", ".oga", ".opus", ".mp4", ".m4a", ".wav", ".mp3", ".aac", ".flac", ".3gp", ".amr", ".caf", ".mov", ".mkv", ".avi",
}
ALLOWED_MODELS = {"tiny", "base", "small", "medium", "large-v3", "large-v3-turbo"}
# Само записи. Списък за изпълнение (m3u8, concat) с аудио разширение би отворил чужди файлове или адреси.
FORMATS = "matroska,webm,ogg,mov,mp4,m4a,3gp,wav,mp3,aac,flac,amr,caf,avi"
FFMPEG_SECONDS = 120
# Дотук се отговаря веднага, докато човекът чака. По-дългото се преписва като файл.
DIRECT_SECONDS = 10 * 60
MAX_SECONDS = 3 * 3600
SAMPLE_RATE = 16000
# Дълъг запис се чете на парчета: наведнъж три часа биха заели няколко гигабайта памет.
WINDOW_SECONDS = 10 * 60
QUIET_SEARCH_SECONDS = 20
# Малкият модел бърка близки езици. Под тази увереност важи езикът от настройките.
SURE_LANGUAGE = 0.7
_CONTROL = re.compile(r"[\x00-\x1f\x7f]")

ProgressFn = Callable[[float, float], None]


class VoiceError(RuntimeError):
    pass


def safe_audio_filename(filename: str | None) -> str:
    """The name of the recording as the person gave it. On the disk it is never used: only its ending counts."""
    raw = (filename or "speech.webm").strip() or "speech.webm"
    if "/" in raw or "\\" in raw or _CONTROL.search(raw) or raw in {".", ".."}:
        raise VoiceError("името на записа съдържа път и не се приема")
    if Path(raw).suffix.lower() not in ALLOWED_SUFFIXES:
        raise VoiceError("този вид запис не се поддържа. Става с mp3, m4a, wav, ogg, opus, webm, mp4, aac, flac, 3gp, amr и caf")
    return raw


def is_audio(filename: str | None) -> bool:
    try:
        safe_audio_filename(Path(filename or "").name or "?")
    except VoiceError:
        return False
    return True


def _run_ffmpeg(command: list[str], **options: Any) -> Any:
    return subprocess.run(command, timeout=FFMPEG_SECONDS, stdin=subprocess.DEVNULL, **options)


def convert_to_wav(
    settings: Settings,
    source: Path,
    destination: Path,
    runner: Callable[..., Any] | None = None,
) -> Path:
    ffmpeg = settings.onyx_ffmpeg_bin or "ffmpeg"
    if runner is None and shutil.which(ffmpeg) is None and not Path(ffmpeg).is_file():
        raise VoiceError("на сървъра още не е инсталирана обработката на звук")
    command = [
        ffmpeg,
        "-nostdin",
        "-y",
        "-protocol_whitelist",
        "file",
        "-format_whitelist",
        FORMATS,
        "-i",
        str(source),
        "-vn",
        "-ac",
        "1",
        "-ar",
        str(SAMPLE_RATE),
        "-f",
        "wav",
        str(destination),
    ]
    try:
        completed = (runner or _run_ffmpeg)(command, check=False, capture_output=True)
    except subprocess.TimeoutExpired as exc:
        raise VoiceError("обработката на записа отне твърде дълго и беше спряна") from exc
    except OSError as exc:
        raise VoiceError("обработката на звук на сървъра не тръгна") from exc
    if getattr(completed, "returncode", 1) != 0 or not destination.is_file():
        raise VoiceError("записът е повреден или няма звук и не може да се прочете")
    return destination


def wav_seconds(path: Path) -> float:
    try:
        with wave.open(str(path), "rb") as handle:
            return handle.getnframes() / (handle.getframerate() or 1)
    except (wave.Error, EOFError, OSError):
        return 0.0


def sound_windows(wav: Path) -> Iterator[tuple[float, Any]]:
    """The 16 kHz mono WAV as (start in seconds, float32 samples), cut at a quiet place at most every ten minutes.

    The samples go to Whisper directly. Its own file reader depends on the version of PyAV and fails with new ones.
    """
    import numpy as np

    size = WINDOW_SECONDS * SAMPLE_RATE
    search = QUIET_SEARCH_SECONDS * SAMPLE_RATE
    try:
        with wave.open(str(wav), "rb") as handle:
            total, start = handle.getnframes(), 0
            while start < total:
                handle.setpos(start)
                samples = np.frombuffer(handle.readframes(size), dtype=np.int16).astype(np.float32) / 32768.0
                if not len(samples):
                    return
                if start + len(samples) < total and len(samples) > search:
                    samples = samples[: len(samples) - search + _quietest(samples[-search:])]
                yield start / SAMPLE_RATE, samples
                start += len(samples)
    except (wave.Error, EOFError) as exc:
        raise VoiceError("записът е повреден и не може да се прочете") from exc


def _quietest(samples: Any) -> int:
    """Where to cut so that no word is split: the middle of the quietest 0.2 seconds."""
    step = SAMPLE_RATE // 5
    blocks = samples[: len(samples) // step * step].reshape(-1, step)
    return int((blocks**2).mean(axis=1).argmin()) * step + step // 2


def has_speech(samples: Any) -> bool:
    """The small speech detector that comes with faster-whisper. On silence Whisper itself invents words."""
    from faster_whisper.vad import VadOptions, get_speech_timestamps

    return bool(len(samples)) and bool(get_speech_timestamps(samples, VadOptions(min_speech_duration_ms=120)))


class SpeechToText:
    """One instance for the whole server, so that a model is loaded once and shared by chat, files and video."""

    def __init__(
        self,
        settings: Settings,
        transcriber: Callable[[Path], str | dict[str, Any]] | None = None,
        converter: Callable[[Settings, Path, Path], Path] | None = None,
    ) -> None:
        self.settings = settings
        self.transcriber = transcriber
        self.converter = converter
        self._models: dict[str, Any] = {}
        self._loading = threading.Lock()

    # ------------------------------------------------------------------ public

    def transcribe_bytes(self, filename: str | None, content: bytes, language: str | None = None) -> dict[str, Any]:
        """A short recording that is still in memory: the microphone and one turn of a call."""
        if not content:
            raise VoiceError("записът е празен")
        safe_name = safe_audio_filename(filename)
        with tempfile.TemporaryDirectory(prefix="onyx-stt-") as folder:
            source = Path(folder) / f"source{Path(safe_name).suffix.lower()}"
            source.write_bytes(content)
            # None / omitted language means auto-detect, matching transcribe_file.
            return self._read(source, Path(folder), language or "auto", self.settings.onyx_whisper_model, DIRECT_SECONDS)

    def transcribe_file(
        self,
        source: Path,
        language: str | None = None,
        progress: ProgressFn | None = None,
        stop: threading.Event | None = None,
    ) -> dict[str, Any]:
        """A recording on the disk, up to three hours long, in any language. `progress` gets the seconds read and the total."""
        safe_audio_filename(source.name)
        with tempfile.TemporaryDirectory(prefix="onyx-stt-") as folder:
            model = self.settings.onyx_whisper_file_model or self.settings.onyx_whisper_model
            return self._read(source, Path(folder), language or "auto", model, MAX_SECONDS, progress, stop)

    def ready(self) -> bool:
        """Whether recognition can work at all, without loading anything."""
        if self.transcriber:
            return True
        ffmpeg = self.settings.onyx_ffmpeg_bin or "ffmpeg"
        if shutil.which(ffmpeg) is None and not Path(ffmpeg).is_file():
            return False
        try:
            self._folder(self.settings.onyx_whisper_model)
        except VoiceError:
            return False
        return True

    def warm(self) -> None:
        """Load the model before the first word is said."""
        if not self.transcriber:
            self._model(self.settings.onyx_whisper_model)

    # ------------------------------------------------------------------ the work

    def _read(
        self,
        source: Path,
        work: Path,
        language: str | None,
        model: str,
        limit: int,
        progress: ProgressFn | None = None,
        stop: threading.Event | None = None,
    ) -> dict[str, Any]:
        wav = work / "speech-16k.wav"
        (self.converter or convert_to_wav)(self.settings, source, wav)
        duration = wav_seconds(wav)
        if duration > limit:
            raise VoiceError(_too_long(duration, limit))
        spoken = self._language(language)
        if self.transcriber:
            found = self.transcriber(wav)
            found = found if isinstance(found, dict) else {"text": str(found)}
        else:
            found = self._whisper(wav, spoken, model, progress, stop)
        return {
            "text": str(found.get("text") or "").strip(),
            "language": found.get("language") or spoken or self.settings.onyx_whisper_language,
            "duration": round(float(found.get("duration") or duration), 1),
            "segments": list(found.get("segments") or []),
        }

    def _language(self, language: str | None) -> str | None:
        """A two-letter code, or None when Whisper has to hear the language itself."""
        value = (language or self.settings.onyx_whisper_language or "").strip().lower()
        if value in {"", "auto", "автоматично"}:
            return None
        from core.tools.languages import LanguageError, normalize_lang

        try:
            return normalize_lang(value)
        except LanguageError as exc:
            raise VoiceError("този език за разпознаване не се поддържа") from exc

    def _whisper(
        self,
        wav: Path,
        language: str | None = None,
        model: str | None = None,
        progress: ProgressFn | None = None,
        stop: threading.Event | None = None,
    ) -> dict[str, Any]:
        total = wav_seconds(wav)
        rows: list[dict[str, Any]] = []
        try:
            for start, samples in sound_windows(wav):
                if stop is not None and stop.is_set():
                    raise VoiceError("преписването е спряно")
                if progress is not None:
                    progress(start, total)
                if not has_speech(samples):
                    continue
                engine = self._model(model or self.settings.onyx_whisper_model)
                language = language or self._heard_language(engine, samples)
                # Без пренасяне на предишния текст едно повторение не се проточва до края на записа.
                segments, _info = engine.transcribe(samples, language=language, vad_filter=True, condition_on_previous_text=False)
                for segment in segments:
                    if stop is not None and stop.is_set():
                        raise VoiceError("преписването е спряно")
                    text = str(segment.text or "").strip()
                    begin, end = start + float(segment.start), start + float(segment.end)
                    if text:
                        rows.append({"start": round(begin, 2), "end": round(end, 2), "text": text})
                    if progress is not None:
                        progress(end, total)
        except VoiceError:
            raise
        except Exception as exc:  # noqa: BLE001 - библиотеката хвърля различни грешки; подробността е в дневника
            log.exception("разпознаването на реч спря")
            raise VoiceError("разпознаването на речта спря с грешка. Опитай пак") from exc
        return {
            "text": " ".join(row["text"] for row in rows),
            "segments": rows,
            "language": language,
            "duration": total,
        }

    def _heard_language(self, engine: Any, samples: Any) -> str | None:
        """The language of the first piece with speech, which then holds for the whole recording."""
        found, sure, _all = engine.detect_language(samples, vad_filter=True)
        usual = (self.settings.onyx_whisper_language or "").strip().lower()
        return found if sure >= SURE_LANGUAGE or usual in {"", "auto"} else usual

    def _model(self, name: str) -> Any:
        """The loaded model. The lock keeps parallel first requests from loading it several times."""
        with self._loading:
            if name not in self._models:
                folder = self._folder(name)
                from faster_whisper import WhisperModel

                try:
                    self._models[name] = WhisperModel(
                        str(folder),
                        device="cpu",
                        compute_type=self.settings.onyx_whisper_compute,
                        cpu_threads=self.settings.onyx_whisper_threads,
                        local_files_only=True,
                    )
                except Exception as exc:  # noqa: BLE001 - повреден или непълен модел
                    log.exception("моделът за реч не се зареди")
                    raise VoiceError("моделът за разпознаване на реч на сървъра е повреден. Нужно е да се инсталира отново") from exc
            return self._models[name]

    def _folder(self, name: str) -> Path:
        """The complete model on the disk. A missing file would make the library ask the internet for it."""
        if name not in ALLOWED_MODELS:
            raise VoiceError("в настройките на сървъра е избран непознат модел за реч")
        root = Path(self.settings.onyx_voice_dir) / "whisper"
        candidates = [root / name, *sorted(root.glob(f"models--*--faster-whisper-{name}/snapshots/*"), reverse=True)]
        for folder in candidates:
            if all((folder / needed).is_file() for needed in ("model.bin", "config.json", "tokenizer.json")):
                return folder
        raise VoiceError("на сървъра още не е инсталиран моделът за разпознаване на реч")


def _too_long(duration: float, limit: int) -> str:
    if limit == DIRECT_SECONDS:
        return f"записът е {round(duration / 60)} минути. Прикачи го като файл в чата и напиши „Препиши записа“"
    return f"записът е {duration / 3600:.1f} часа, а най-дългият, който мога да препиша, е {limit // 3600} часа. Раздели го на части".replace(".", ",", 1)
