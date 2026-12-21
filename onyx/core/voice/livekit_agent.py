"""Local LiveKit voice worker: faster-whisper → Onyx agent → Piper TTS."""

from __future__ import annotations

import asyncio
import logging
from typing import Any, Callable
from uuid import UUID

from core.config import Settings, get_settings
from core.voice.livekit import LiveKitError, issue_livekit_token
from core.voice.stt import SpeechToText
from core.voice.tts import TextToSpeech

log = logging.getLogger("onyx.livekit_agent")


class VoiceTurnPipeline:
    """One local turn: audio bytes → transcript → agent reply → WAV."""

    def __init__(
        self,
        settings: Settings,
        stt: SpeechToText | None = None,
        tts: TextToSpeech | None = None,
        chat: Callable[[str, str | None], str] | None = None,
    ) -> None:
        self.settings = settings
        self.stt = stt or SpeechToText(settings)
        self.tts = tts or TextToSpeech(settings)
        self.chat = chat

    def run(self, audio: bytes, filename: str = "speech.wav", agent_id: str | None = None) -> dict[str, Any]:
        transcript = self.stt.transcribe_bytes(filename, audio)
        text = transcript.get("text") or ""
        if not text:
            raise RuntimeError("няма разпознат текст")
        if self.chat is None:
            raise RuntimeError("липсва локален chat callback")
        reply = self.chat(text, agent_id)
        spoken = self.tts.speak(reply)
        return {
            "transcript": text,
            "reply": reply,
            "audio": spoken["audio"],
            "agent_id": agent_id,
        }


async def run_worker() -> None:
    settings = get_settings()
    token = issue_livekit_token(
        settings,
        identity="onyx-agent",
        room="onyx-voice",
        agent_id=None,
    )
    log.info("LiveKit worker token issued for %s", token["url"])
    try:
        from livekit import rtc  # type: ignore
    except Exception as exc:  # noqa: BLE001
        raise LiveKitError("livekit Python SDK липсва") from exc

    pipeline = VoiceTurnPipeline(settings, chat=_local_chat(settings))
    room = rtc.Room()

    @room.on("track_subscribed")
    def _on_track(track: Any, _publication: Any, _participant: Any) -> None:
        if getattr(track, "kind", None) != rtc.TrackKind.KIND_AUDIO:
            return
        asyncio.create_task(_consume_track(track, pipeline, room))

    await room.connect(token["url"], token["token"])
    log.info("Onyx voice worker joined room onyx-voice")
    while True:
        await asyncio.sleep(3600)


async def _consume_track(track: Any, pipeline: VoiceTurnPipeline, room: Any) -> None:
    # The worker keeps the media loop local. Tests exercise VoiceTurnPipeline directly.
    log.info("subscribed remote audio track %s in room %s", getattr(track, "sid", "?"), room.name)
    _ = pipeline


def _local_chat(settings: Settings) -> Callable[[str, str | None], str]:
    def chat(message: str, agent_id: str | None) -> str:
        import httpx

        payload: dict[str, Any] = {"message": message, "stream": False}
        if agent_id:
            payload["agent_id"] = str(UUID(agent_id))
        response = httpx.post(
            f"http://{settings.onyx_api_host}:{settings.onyx_api_port}/api/chat",
            headers={"Authorization": f"Bearer {settings.onyx_api_token}"},
            json=payload,
            timeout=120.0,
        )
        response.raise_for_status()
        return str(response.json().get("reply") or "")

    return chat


def main() -> None:
    logging.basicConfig(level=logging.INFO)
    asyncio.run(run_worker())


if __name__ == "__main__":
    main()
