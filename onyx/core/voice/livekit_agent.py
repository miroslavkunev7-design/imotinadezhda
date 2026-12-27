"""The live call worker: it joins the room of every caller, listens, and answers with the agent's voice.

It runs as its own service next to the main program (systemd/onyx-voice.service) and holds no model: speech
recognition, the agent and its voice are asked from the main program over the local address.
"""

from __future__ import annotations

import asyncio
import json
import logging
import time
from collections.abc import AsyncIterator, Callable
from contextlib import suppress
from typing import Any
from uuid import UUID

import httpx
import numpy as np

from core.config import Settings, get_settings
from core.voice.call import OUT_RATE, Call, packet
from core.voice.ears import RATE
from core.voice.livekit import issue_livekit_token, local_livekit_url, room_service_token
from core.voice.stt import SpeechToText
from core.voice.tts import TextToSpeech

log = logging.getLogger("onyx.livekit_agent")

LOOK_SECONDS = 1.0
BEAT_SECONDS = 15
EMPTY_ROOM_SECONDS = 30
REJOIN_SECONDS = 10
MAX_CALLS = 3
IDENTITY = "onyx-agent"
FRAME = OUT_RATE // 50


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
        transcript = self.stt.transcribe_bytes(filename, audio, "auto")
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


class CoreClient:
    """The main program over the local address. The same endpoints and permissions as for the Studio."""

    def __init__(self, settings: Settings, client: httpx.AsyncClient | None = None) -> None:
        self.client = client or httpx.AsyncClient(
            base_url=f"http://{settings.onyx_api_host}:{settings.onyx_api_port}",
            headers={"Authorization": f"Bearer {settings.onyx_api_token}"},
            timeout=httpx.Timeout(300, connect=10),
        )

    async def hear(self, wav: bytes) -> str:
        response = await self.client.post("/api/voice/stt", files={"file": ("call.wav", wav, "audio/wav")})
        response.raise_for_status()
        return str(response.json().get("text") or "").strip()

    async def answer(self, text: str, agent_id: str | None, session_id: str | None) -> AsyncIterator[dict[str, Any]]:
        body: dict[str, Any] = {"message": text, "stream": True, "title": f"Разговор: {text[:50]}"}
        if agent_id:
            body["agent_id"] = agent_id
        if session_id:
            body["session_id"] = session_id
        async with self.client.stream("POST", "/api/chat", json=body) as response:
            response.raise_for_status()
            async for line in response.aiter_lines():
                if line.startswith("data: "):
                    yield json.loads(line[6:])

    async def voice(self, text: str, agent_id: str | None) -> bytes:
        response = await self.client.post("/api/voice/tts", params={"raw": "true"}, json={"text": text, "agent_id": agent_id})
        response.raise_for_status()
        return response.content

    async def stop(self, session_id: str) -> None:
        await self.client.post("/api/chat/stop", json={"session_id": session_id})

    async def beat(self, calls: int, problem: str) -> None:
        response = await self.client.post("/api/voice/livekit/worker", json={"calls": calls, "problem": problem})
        response.raise_for_status()


class RoomSpeaker:
    """The agent's track in the room. hush() throws away what is not heard yet."""

    def __init__(self, rtc: Any, source: Any) -> None:
        self.rtc = rtc
        self.source = source
        self._turn = 0

    async def play(self, samples: np.ndarray) -> None:
        mine = self._turn
        for start in range(0, len(samples), FRAME):
            if mine != self._turn:
                return
            piece = samples[start : start + FRAME]
            if len(piece) < FRAME:
                piece = np.pad(piece, (0, FRAME - len(piece)))
            await self.source.capture_frame(self.rtc.AudioFrame(piece.tobytes(), OUT_RATE, 1, FRAME))

    def hush(self) -> None:
        self._turn += 1
        self.source.clear_queue()

    async def finished(self) -> None:
        await self.source.wait_for_playout()


def caller_agent(metadata: str | None) -> str | None:
    """The agent the caller chose. The token of the Studio carries it (core/voice/livekit)."""
    try:
        return str(UUID((metadata or "").strip()))
    except ValueError:
        return None


async def _samples(stream: Any) -> AsyncIterator[np.ndarray]:
    async for event in stream:
        yield np.frombuffer(event.frame.data, dtype=np.int16)


class CallWorker:
    def __init__(self, settings: Settings, rtc: Any, core: Any, service: httpx.AsyncClient | None = None) -> None:
        self.settings = settings
        self.rtc = rtc
        self.core = core
        self.service = service or httpx.AsyncClient(timeout=5)
        self.calls: dict[str, asyncio.Task[None]] = {}
        self._left: dict[str, float] = {}
        self.problem = ""

    async def run(self) -> None:
        last_beat = 0.0
        while True:
            try:
                rooms = await self.open_rooms()
                self._left = {name: when for name, when in self._left.items() if name in rooms}
                for name, people in rooms.items():
                    if name not in self.calls and len(self.calls) < MAX_CALLS and self._is_new(name, people):
                        self.calls[name] = asyncio.create_task(self._call(name))
                self.problem = ""
            except (httpx.HTTPError, ValueError) as exc:
                if not self.problem:
                    log.warning("сървърът за разговори не отговаря: %s", exc)
                self.problem = "сървърът за разговори не отговаря"
            if time.monotonic() - last_beat >= BEAT_SECONDS:
                with suppress(httpx.HTTPError):
                    await self.core.beat(len(self.calls), self.problem)
                    last_beat = time.monotonic()
            await asyncio.sleep(LOOK_SECONDS)

    def _is_new(self, name: str, people: int) -> bool:
        """A room exists because somebody has just called. One that was left is joined again only if its caller came back."""
        left = self._left.get(name)
        return left is None or (people > 0 and time.monotonic() - left > REJOIN_SECONDS)

    async def open_rooms(self) -> dict[str, int]:
        """The open rooms and how many are in them. The number is up to five seconds old, so a new call does not wait for it."""
        address = local_livekit_url(self.settings).replace("ws://", "http://", 1)
        response = await self.service.post(
            f"{address}/twirp/livekit.RoomService/ListRooms",
            headers={"Authorization": f"Bearer {room_service_token(self.settings)}"},
            json={},
        )
        response.raise_for_status()
        rooms = response.json().get("rooms") or []
        return {str(room["name"]): int(room.get("num_participants") or room.get("numParticipants") or 0) for room in rooms if room.get("name")}

    async def _call(self, name: str) -> None:
        try:
            await self.join(name)
        except Exception:  # noqa: BLE001 - един разговор не бива да спре останалите
            log.exception("разговорът прекъсна")
        finally:
            self.calls.pop(name, None)
            self._left[name] = time.monotonic()

    async def join(self, name: str) -> None:
        """One room from the joining to the moment the caller is gone."""
        rtc, room = self.rtc, self.rtc.Room()
        over = asyncio.Event()
        voice: asyncio.Queue[tuple[Any, Any]] = asyncio.Queue()

        @room.on("track_subscribed")
        def _on_track(track: Any, _publication: Any, participant: Any) -> None:
            if track.kind == rtc.TrackKind.KIND_AUDIO:
                voice.put_nowait((track, participant))

        @room.on("participant_disconnected")
        def _on_leave(_participant: Any) -> None:
            if not room.remote_participants:
                over.set()

        @room.on("disconnected")
        def _on_end(*_reason: Any) -> None:
            over.set()

        token = issue_livekit_token(self.settings, identity=IDENTITY, room=name, agent_id=None)["token"]
        await room.connect(local_livekit_url(self.settings), token)
        ending = asyncio.create_task(over.wait())
        talking: asyncio.Task[None] | None = None
        try:
            source = rtc.AudioSource(OUT_RATE, 1)
            track = rtc.LocalAudioTrack.create_audio_track("onyx-voice", source)
            await room.local_participant.publish_track(track, rtc.TrackPublishOptions(source=rtc.TrackSource.SOURCE_MICROPHONE))
            first = asyncio.create_task(voice.get())
            done, _ = await asyncio.wait({first, ending}, timeout=EMPTY_ROOM_SECONDS, return_when=asyncio.FIRST_COMPLETED)
            if first not in done:
                first.cancel()
                return

            async def tell(message: dict[str, Any]) -> None:
                await room.local_participant.publish_data(packet(message), topic="onyx")

            heard, caller = first.result()
            call = Call(self.core, RoomSpeaker(rtc, source), caller_agent(caller.metadata), tell)
            while not over.is_set():
                stream = rtc.AudioStream(heard, sample_rate=RATE, num_channels=1)
                talking = asyncio.create_task(call.run(_samples(stream)))
                following = asyncio.create_task(voice.get())
                await asyncio.wait({talking, following, ending}, return_when=asyncio.FIRST_COMPLETED)
                if talking.done() and not over.is_set() and not following.done():
                    # Микрофонът е спрян и пак ще бъде пуснат като нова пътека.
                    await asyncio.wait({following, ending}, return_when=asyncio.FIRST_COMPLETED)
                await _end(talking)
                with suppress(Exception):
                    await stream.aclose()
                if not following.done():
                    following.cancel()
                    return
                heard, _caller = following.result()
        finally:
            await _end(talking)
            ending.cancel()
            await room.disconnect()


async def _end(task: asyncio.Task[Any] | None) -> None:
    if task is None:
        return
    task.cancel()
    with suppress(asyncio.CancelledError, Exception):
        await task


async def run_worker() -> None:
    settings = get_settings()
    core = CoreClient(settings)
    problem = ""
    if not (settings.livekit_api_key and settings.livekit_api_secret):
        problem = "ключовете за разговори липсват в настройките на сървъра"
    try:
        from livekit import rtc
    except Exception as exc:  # noqa: BLE001 - липсваща системна библиотека също е OSError
        if not problem:
            log.error("livekit не се зареди: %s", exc)
        problem = problem or "частта за живи разговори не е инсталирана"
    if problem:
        # Не излиза с грешка: иначе услугата се рестартира на всеки три секунди и причината не се вижда в Студиото.
        log.error("%s", problem)
        while True:
            with suppress(httpx.HTTPError):
                await core.beat(0, problem)
            await asyncio.sleep(BEAT_SECONDS)
    log.info("готов съм за разговори на %s", local_livekit_url(settings))
    await CallWorker(settings, rtc, core).run()


def main() -> None:
    logging.basicConfig(level=logging.INFO)
    logging.getLogger("httpx").setLevel(logging.WARNING)
    asyncio.run(run_worker())


if __name__ == "__main__":
    main()
