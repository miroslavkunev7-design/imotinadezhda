"""Module 7 (№42–№45): local speech recognition, language auto-detect, Piper TTS, LiveKit token."""

from __future__ import annotations

import asyncio
import base64
import shutil
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import jwt
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from core.config import Settings
from core.site_chat import SiteChat, SiteChatRequest, build_router, issue_dot_voice_token
from core.voice import stt as stt_module
from core.voice.livekit_agent import VoiceTurnPipeline
from core.voice.stt import SURE_LANGUAGE, SpeechToText
from core.voice.tts import TextToSpeech, silent_wav


class BoomLLM:
    async def complete(self, *args: Any, **kwargs: Any) -> dict[str, Any]:
        raise AssertionError("Module 7 native voice must not need a successful model call")


class FakeWhisper:
    made: list[dict[str, Any]] = []
    asked: list[dict[str, Any]] = []
    detected: list[dict[str, Any]] = []
    heard = ("en", 0.96)
    transcript = "Hello from the English recording."

    def __init__(self, folder: str, **options: Any) -> None:
        FakeWhisper.made.append({"folder": folder, **options})

    def detect_language(self, samples: Any, vad_filter: bool = False) -> tuple[str, float, list[Any]]:
        FakeWhisper.detected.append({"vad_filter": vad_filter, "heard": FakeWhisper.heard})
        return (*FakeWhisper.heard, [])

    def transcribe(self, samples: Any, **options: Any) -> tuple[Any, Any]:
        FakeWhisper.asked.append({"samples": samples, **options})
        rows = [(0.0, 1.2, f" {FakeWhisper.transcript} ")]
        return iter(SimpleNamespace(start=a, end=b, text=t) for a, b, t in rows), SimpleNamespace(language=options["language"])


class RecordingSTT:
    def __init__(self, text: str = "Hello from the English recording.", language: str = "en") -> None:
        self.calls: list[dict[str, Any]] = []
        self.text = text
        self.language = language

    def transcribe_bytes(self, filename: str | None, content: bytes, language: str | None = None) -> dict[str, Any]:
        self.calls.append({"filename": filename, "bytes": len(content), "language": language})
        return {"text": self.text, "language": self.language, "duration": 1.2, "segments": []}


class RecordingTTS:
    def __init__(self) -> None:
        self.calls: list[dict[str, Any]] = []

    def speak(self, text: str, voice: str | None = None, language: str | None = None) -> dict[str, Any]:
        self.calls.append({"text": text, "voice": voice, "language": language})
        return {"text": text, "audio": silent_wav(240), "engine": "piper", "fallback": False, "language": language or "bg"}


@pytest.fixture
def settings(tmp_path: Path) -> Settings:
    workspace = tmp_path / "workspace"
    workspace.mkdir()
    (workspace / "outputs").mkdir()
    return Settings(
        postgres_password="p",
        onyx_api_token="site-only",
        onyx_site_token="site-only",
        onyx_workspace_dir=workspace,
        onyx_memory_dir=tmp_path / "memory",
        onyx_skills_dir=tmp_path / "skills",
        onyx_upload_max_mb=20,
        ollama_url="http://127.0.0.1:9",
        livekit_api_key="onyxkey",
        livekit_api_secret="onyxsecret",
        onyx_livekit_url="wss://imotinadezhda.bg/livekit",
        onyx_whisper_language="bg",
        onyx_voice_dir=tmp_path / "models",
    )


@pytest.fixture
def whisper(settings: Settings, tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Settings:
    import faster_whisper

    folder = tmp_path / "models" / "whisper" / "small"
    folder.mkdir(parents=True)
    for name in ("model.bin", "config.json", "tokenizer.json"):
        (folder / name).write_bytes(b"x")
    FakeWhisper.made, FakeWhisper.asked, FakeWhisper.detected = [], [], []
    FakeWhisper.heard = ("en", 0.96)
    FakeWhisper.transcript = "Hello from the English recording."
    monkeypatch.setattr(faster_whisper, "WhisperModel", FakeWhisper)
    monkeypatch.setattr(stt_module, "has_speech", lambda _samples: True)
    return settings.model_copy(update={"onyx_voice_dir": tmp_path / "models"})


def _copy_wav(_settings: Settings, source: Path, destination: Path) -> Path:
    shutil.copy(source, destination)
    return destination


def _stt(settings: Settings) -> SpeechToText:
    return SpeechToText(settings, converter=_copy_wav)


def _audio_message(question: str, raw: bytes | None = None, name: str = "clip.mp3") -> list[dict[str, Any]]:
    payload = raw if raw is not None else silent_wav(800)
    return [{
        "role": "user",
        "content": question,
        "files": [{"name": name, "mime": "audio/mpeg" if name.endswith(".mp3") else "audio/wav", "data": base64.b64encode(payload).decode()}],
    }]


def _site_client(settings: Settings, tts: Any | None = None) -> TestClient:
    app = FastAPI()
    app.include_router(build_router(settings, SiteChat(settings, BoomLLM())))
    if tts is not None:
        import core.site_chat as site_chat

        site_chat._SITE_TTS = tts
    return TestClient(app)


# --------------------------------------------------------------------------- №45 language auto-detect


def test_transcribe_bytes_none_language_auto_detects_instead_of_forcing_bg(whisper: Settings) -> None:
    result = _stt(whisper).transcribe_bytes("english.wav", silent_wav(900), None)
    assert FakeWhisper.detected, "Whisper must hear the language itself when none is forced"
    assert FakeWhisper.asked, "Whisper must transcribe after language detection"
    assert FakeWhisper.asked[0]["language"] is None or FakeWhisper.asked[0]["language"] == "en"
    assert FakeWhisper.asked[0]["language"] != "bg"
    assert result["language"] == "en"
    assert "Hello from the English recording." in result["text"]


def test_transcribe_bytes_keeps_sure_language_fallback(whisper: Settings) -> None:
    FakeWhisper.heard = ("en", SURE_LANGUAGE - 0.05)
    result = _stt(whisper).transcribe_bytes("unsure.wav", silent_wav(900), None)
    assert FakeWhisper.detected
    assert FakeWhisper.asked[0]["language"] == "bg"
    assert result["language"] == "bg"


def test_transcribe_bytes_explicit_bg_still_forces_bulgarian(whisper: Settings) -> None:
    FakeWhisper.heard = ("en", 0.99)
    result = _stt(whisper).transcribe_bytes("forced.wav", silent_wav(900), "bg")
    assert FakeWhisper.detected == []
    assert FakeWhisper.asked[0]["language"] == "bg"
    assert result["language"] == "bg"


def test_hear_for_site_passes_auto_and_formats_detected_language(settings: Settings, monkeypatch: pytest.MonkeyPatch) -> None:
    import core.site_chat as site_chat

    recorder = RecordingSTT()
    monkeypatch.setattr(site_chat, "_SITE_STT", recorder)
    monkeypatch.setattr(site_chat, "_site_stt", lambda _settings: recorder)
    chat = SiteChat(settings, BoomLLM())
    data = asyncio.run(
        chat.answer(SiteChatRequest(messages=_audio_message("Препиши записа."), deadline_ms=20_000))
    )
    content = str(data["choices"][0]["message"].get("content") or "")
    assert recorder.calls, "the attached recording must be transcribed locally"
    assert recorder.calls[0]["language"] == "auto"
    assert "Разпознат език: английски" in content
    assert "Hello from the English recording." in content


def test_audio_transcribe_is_not_hijacked_by_iso_date_marker(
    settings: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    import core.site_chat as site_chat
    from core.module2_memory import (
        answer_cross_chat_recall,
        direct_module2_answer,
        is_cross_chat_recall,
        repair_module2_answer,
    )

    question = "2026-12-27, 21:10 ч. Транскрибирай и обобщи това гласово съобщение на български."
    messages = [{"role": "user", "content": question}]
    hijack = "Кодът 2026-12 означава 27, 21:10 ч."
    assert is_cross_chat_recall(question) is False
    assert answer_cross_chat_recall(messages, question) is None
    assert direct_module2_answer(messages, question) is None
    assert repair_module2_answer(messages, question, hijack) == hijack

    recorder = RecordingSTT(text="Добър ден от гласовото съобщение.", language="bg")
    monkeypatch.setattr(site_chat, "_SITE_STT", recorder)
    monkeypatch.setattr(site_chat, "_site_stt", lambda _settings: recorder)
    chat = SiteChat(settings, BoomLLM())
    data = asyncio.run(
        chat.answer(
            SiteChatRequest(
                messages=_audio_message(question, name="bg_speech.wav"),
                deadline_ms=20_000,
            )
        )
    )
    content = str(data["choices"][0]["message"].get("content") or "")
    assert recorder.calls, "the attached recording must be transcribed locally"
    assert "Добър ден от гласовото съобщение." in content
    assert "Транскрипция" in content
    assert "Кодът 2026-12" not in content
    assert "означава 27" not in content


def test_hear_for_site_honours_explicit_bulgarian_request(settings: Settings, monkeypatch: pytest.MonkeyPatch) -> None:
    import core.site_chat as site_chat

    recorder = RecordingSTT(text="Добър ден от записа.", language="bg")
    monkeypatch.setattr(site_chat, "_SITE_STT", recorder)
    monkeypatch.setattr(site_chat, "_site_stt", lambda _settings: recorder)
    chat = SiteChat(settings, BoomLLM())
    data = asyncio.run(
        chat.answer(SiteChatRequest(messages=_audio_message("Транскрибирай записа на български."), deadline_ms=20_000))
    )
    content = str(data["choices"][0]["message"].get("content") or "")
    assert recorder.calls[0]["language"] == "bg"
    assert "Разпознат език: български" in content
    assert "Добър ден от записа." in content


def test_livekit_pipeline_passes_auto_language(settings: Settings) -> None:
    seen: dict[str, Any] = {}

    class STT:
        def transcribe_bytes(self, filename: str, audio: bytes, language: str | None = None) -> dict[str, Any]:
            seen["filename"] = filename
            seen["language"] = language
            return {"text": "hello from the call"}

    pipeline = VoiceTurnPipeline(
        settings,
        stt=STT(),  # type: ignore[arg-type]
        tts=TextToSpeech(settings, synthesizer=lambda _text: silent_wav()),
        chat=lambda text, _agent_id: f"reply:{text}",
    )
    result = pipeline.run(b"fake-wav", filename="speech.wav")
    assert seen["language"] == "auto"
    assert result["transcript"] == "hello from the call"


# --------------------------------------------------------------------------- local Piper TTS HTTP


def test_voice_tts_returns_wav_with_local_piper_header(settings: Settings) -> None:
    tts = RecordingTTS()
    client = _site_client(settings, tts)
    reply = client.post(
        "/api/v1/voice/tts",
        headers={"Authorization": "Bearer site-only"},
        json={"text": "Здравей от локалния глас.", "voice": "bg_BG-dimitar-medium", "language": "bg"},
    )
    assert reply.status_code == 200
    assert reply.headers["content-type"].startswith("audio/wav")
    assert reply.headers.get("cache-control") == "no-store"
    assert reply.headers.get("x-onyx-tts-engine") == "local-piper"
    assert reply.content[:4] == b"RIFF"
    assert tts.calls == [{"text": "Здравей от локалния глас.", "voice": "bg_BG-dimitar-medium", "language": "bg"}]


def test_voice_tts_requires_site_key(settings: Settings) -> None:
    client = _site_client(settings, RecordingTTS())
    denied = client.post("/api/v1/voice/tts", json={"text": "Здравей"})
    assert denied.status_code == 401
    wrong = client.post(
        "/api/v1/voice/tts",
        headers={"Authorization": "Bearer wrong-key"},
        json={"text": "Здравей"},
    )
    assert wrong.status_code == 401


def test_voice_tts_rejects_empty_text(settings: Settings) -> None:
    client = _site_client(settings, RecordingTTS())
    empty = client.post(
        "/api/v1/voice/tts",
        headers={"Authorization": "Bearer site-only"},
        json={"text": "   "},
    )
    assert empty.status_code == 400
    missing = client.post(
        "/api/v1/voice/tts",
        headers={"Authorization": "Bearer site-only"},
        json={},
    )
    assert missing.status_code == 400


# --------------------------------------------------------------------------- LiveKit DOT token


def test_issue_dot_voice_token_returns_room_token_and_wss_url(settings: Settings) -> None:
    issued = issue_dot_voice_token(settings, "ted")
    assert issued["ok"] is True
    assert issued["token"]
    assert issued["room"].startswith("onyx-voice-")
    assert issued["url"].startswith("wss://")
    assert issued["url"].endswith("/livekit") or "/livekit" in issued["url"]
    claims = jwt.decode(issued["token"], "onyxsecret", algorithms=["HS256"])
    assert claims["iss"] == "onyxkey"
    assert claims["video"]["roomJoin"] is True
    assert claims["video"]["room"] == issued["room"]

    client = _site_client(settings)
    denied = client.post("/api/v1/voice/token", json={"identity": "ted"})
    assert denied.status_code == 401
    ok = client.post(
        "/api/v1/voice/token",
        headers={"Authorization": "Bearer site-only"},
        json={"identity": "ted"},
    )
    assert ok.status_code == 200
    body = ok.json()
    assert body["token"] and body["room"].startswith("onyx-voice-")
    assert str(body["url"]).startswith("wss://") and "/livekit" in str(body["url"])
    assert ok.headers.get("cache-control") == "no-store"
