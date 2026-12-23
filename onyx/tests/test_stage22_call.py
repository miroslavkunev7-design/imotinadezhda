"""Module 7, component 44: the live call. The room is a stand-in, the sound, the timing and the server are real."""

from __future__ import annotations

import asyncio
import json
from types import SimpleNamespace
from typing import Any

import httpx
import jwt
import numpy as np
import pytest
from fastapi.testclient import TestClient

from core.voice.call import OUT_RATE, Call, from_wav, to_wav
from core.voice.ears import RATE, STARTED, Ears
from core.voice.livekit import WorkerWatch, call_readiness
from core.voice.livekit_agent import CallWorker, caller_agent
from core.voice.sentences import Sentences


def tone(seconds: float, level: int = 7000, pitch: int = 180) -> np.ndarray:
    return (np.sin(np.arange(int(seconds * RATE)) * 2 * np.pi * pitch / RATE) * level).astype(np.int16)


def quiet(seconds: float, noise: int = 30) -> np.ndarray:
    return (np.random.default_rng(1).standard_normal(int(seconds * RATE)) * noise).astype(np.int16)


def _events(ears: Ears, sound: np.ndarray, agent_speaks: bool = False) -> list[Any]:
    return [event for start in range(0, len(sound), 160) for event in ears.push(sound[start : start + 160], agent_speaks)]


# ---------------------------------------------------------------------- where speech begins and ends


def test_an_utterance_is_cut_out_with_its_beginning_and_without_the_silence() -> None:
    events = _events(Ears(), np.concatenate([quiet(1), tone(1.5), quiet(0.4), tone(0.6), quiet(1.2)]))
    assert [isinstance(event, str) for event in events] == [True, False] and events[0] == STARTED
    # Късата пауза вътре не дели изречението на две.
    assert 2.5 < len(events[1]) / RATE < 3.2


def test_noise_and_a_click_are_not_speech() -> None:
    assert _events(Ears(), quiet(3, noise=120)) == []
    assert _events(Ears(), np.concatenate([quiet(1), tone(0.06), quiet(1)])) == []


def test_while_the_agent_speaks_a_short_sound_does_not_interrupt_it() -> None:
    short = np.concatenate([quiet(1), tone(0.2), quiet(1)])
    assert _events(Ears(), short, agent_speaks=True) == []
    assert _events(Ears(), short)[0] == STARTED
    assert _events(Ears(), np.concatenate([quiet(1), tone(0.6)]), agent_speaks=True) == [STARTED]


def test_the_answer_is_spoken_in_whole_sentences() -> None:
    text = "Апартаментът е на ул. Лайош Кошут 1 и е 64 кв. метра. Огледът е на 15. март. ```py\nx = 1. y\n``` Искаш ли да запиша час?"
    cutter = Sentences()
    ready = [sentence for start in range(0, len(text), 5) for sentence in cutter.feed(text[start : start + 5])]
    assert ready == ["Апартаментът е на ул. Лайош Кошут 1 и е 64 кв. метра.", "Огледът е на 15. март."]
    assert cutter.rest() == "Искаш ли да запиша час?"


def test_voice_is_brought_to_the_rate_of_the_call() -> None:
    sound = from_wav(to_wav(tone(1), RATE))
    assert abs(len(sound) - OUT_RATE) < 10 and abs(int(np.abs(sound).max()) - 7000) < 100


# ---------------------------------------------------------------------- one call from end to end


class FakeCore:
    """What the main program answers. Every utterance is heard as the next of the given texts."""

    def __init__(self, heard: list[str], answers: list[list[dict[str, Any]]], slow: float = 0) -> None:
        self.heard, self.answers, self.slow = heard, answers, slow
        self.asked: list[tuple[str, str | None, str | None]] = []
        self.spoken: list[tuple[str, str | None]] = []
        self.stopped: list[str] = []
        self.sounds: list[bytes] = []

    async def hear(self, wav: bytes) -> str:
        self.sounds.append(wav)
        return self.heard.pop(0)

    async def answer(self, text: str, agent_id: str | None, session_id: str | None) -> Any:
        self.asked.append((text, agent_id, session_id))
        for event in self.answers.pop(0):
            await asyncio.sleep(self.slow)
            yield event

    async def voice(self, text: str, agent_id: str | None) -> bytes:
        self.spoken.append((text, agent_id))
        return to_wav(tone(0.05 + len(text) / 400), RATE)

    async def stop(self, session_id: str) -> None:
        self.stopped.append(session_id)


class FakeSpeaker:
    """Plays in real time, so that an interruption finds sound that is still not heard."""

    def __init__(self, pace: float = 1) -> None:
        self.played = 0.0
        self.hushed = 0
        self.pace = pace

    async def play(self, samples: np.ndarray) -> None:
        self.played += len(samples) / OUT_RATE
        await asyncio.sleep(len(samples) / OUT_RATE * self.pace)

    def hush(self) -> None:
        self.hushed += 1

    async def finished(self) -> None:
        return None


async def _frames(*sounds: Any) -> Any:
    """The caller's microphone: 20 ms pieces, faster than real time; a number is a wait."""
    for sound in sounds:
        if callable(sound):
            while not sound():
                yield quiet(0.02)
                await asyncio.sleep(0.005)
            continue
        for start in range(0, len(sound), 320):
            yield sound[start : start + 320]
            await asyncio.sleep(0)


@pytest.mark.asyncio
async def test_two_turns_in_one_conversation_with_the_agent_the_caller_chose() -> None:
    core = FakeCore(
        ["Колко струва?", "", "А кога е огледът?"],
        [
            [{"session_id": "s1"}, {"token": "Апартаментът струва 85 000 евро. "}, {"token": "Искаш ли оглед?"}, {"answer_done": True}],
            [{"session_id": "s1"}, {"token": "Огледът е в събота."}, {"answer_done": True}],
        ],
    )
    states: list[dict[str, Any]] = []

    async def tell(message: dict[str, Any]) -> None:
        states.append(message)

    call = Call(core, FakeSpeaker(0.1), "агент-7", tell)
    speech = np.concatenate([quiet(0.5), tone(1), quiet(1.2)])
    answered = lambda number: lambda: len(core.asked) >= number and states[-1]["state"] == "listening"  # noqa: E731
    greeted = lambda: bool(states) and states[-1]["state"] == "listening"  # noqa: E731
    await asyncio.wait_for(call.run(_frames(greeted, speech, answered(1), speech, speech, answered(2))), 20)

    assert core.asked == [("Колко струва?", "агент-7", None), ("А кога е огледът?", "агент-7", "s1")]
    said = [text for text, _agent in core.spoken]
    assert said[0] == "Здравей, слушам те."
    assert said[-3:] == ["Апартаментът струва 85 000 евро.", "Искаш ли оглед?", "Огледът е в събота."]
    assert {agent for _text, agent in core.spoken} == {"агент-7"}
    assert [state["state"] for state in states][-3:] == ["thinking", "speaking", "listening"]
    thinking = [state for state in states if state["state"] == "thinking"]
    assert "heard" not in thinking[0] and thinking[1]["heard"] == "Колко струва?"
    # Празното изказване не оставя екрана на „Мисля“.
    assert [state.get("heard") for state in thinking if "heard" in state] == ["Колко струва?", "А кога е огледът?"]


@pytest.mark.asyncio
async def test_the_agent_stops_when_the_caller_speaks_over_it() -> None:
    long = [{"session_id": "s1"}, *({"token": f"Това е доста дълго изречение номер {number} за имота. "} for number in range(40)), {"answer_done": True}]
    core = FakeCore(["Разкажи ми всичко", "Стига, кажи цената"], [long, [{"token": "85 000 евро."}, {"answer_done": True}]], slow=0.02)
    speaker, states = FakeSpeaker(), []

    async def tell(message: dict[str, Any]) -> None:
        states.append(message["state"])

    call = Call(core, speaker, None, tell)
    speech = np.concatenate([quiet(0.5), tone(1), quiet(1.2)])
    greeted = lambda: bool(states) and states[-1] == "listening"  # noqa: E731
    second = lambda: len(core.asked) == 2 and states[-1] == "listening"  # noqa: E731
    await asyncio.wait_for(call.run(_frames(greeted, speech, lambda: states[-1] == "speaking", tone(1), quiet(1.2), second)), 20)
    assert core.stopped == ["s1"]
    assert [text for text, *_rest in core.asked] == ["Разкажи ми всичко", "Стига, кажи цената"]
    assert speaker.hushed and len(core.spoken) < 12 and core.spoken[-1][0] == "85 000 евро."


@pytest.mark.asyncio
async def test_corrected_answer_and_trouble_are_said() -> None:
    replaced = [{"token": "Първо грешно изречение за цената. "}, {"replace": "Верният отговор е 90 000 евро."}, {"answer_done": True}]
    core = FakeCore(["едно", "две"], [replaced, [{"error": "сървърът е зает"}]])
    states: list[str] = []

    async def tell(message: dict[str, Any]) -> None:
        states.append(message["state"])

    speech = np.concatenate([quiet(0.5), tone(1), quiet(1.2)])
    greeted = lambda: bool(states) and states[-1] == "listening"  # noqa: E731
    done = lambda number: lambda: len(core.asked) == number and states[-1] == "listening"  # noqa: E731
    await asyncio.wait_for(Call(core, FakeSpeaker(0.05), None, tell).run(_frames(greeted, speech, done(1), speech, done(2))), 20)
    said = [text for text, _agent in core.spoken]
    assert any(text.endswith("Верният отговор е 90 000 евро.") for text in said)
    assert said[-1].startswith("Нещо се обърка")


# ---------------------------------------------------------------------- the room


class FakeRtc(SimpleNamespace):
    """The parts of livekit.rtc the worker uses. The room gives the caller's track and keeps the published sound."""

    def __init__(self, caller: Any) -> None:
        super().__init__()
        rtc = self
        self.published: list[bytes] = []
        self.data: list[dict[str, Any]] = []
        self.connected: list[tuple[str, dict[str, Any]]] = []
        self.left = 0
        self.TrackKind = SimpleNamespace(KIND_AUDIO=1)
        self.TrackSource = SimpleNamespace(SOURCE_MICROPHONE=2)
        self.TrackPublishOptions = lambda **options: options
        self.LocalAudioTrack = SimpleNamespace(create_audio_track=lambda _name, source: source)
        self.AudioFrame = lambda data, rate, channels, size: SimpleNamespace(data=data, rate=rate, size=size)

        class Source:
            def __init__(self, rate: int, _channels: int) -> None:
                assert rate == OUT_RATE

            async def capture_frame(self, frame: Any) -> None:
                assert len(frame.data) == frame.size * 2
                rtc.published.append(frame.data)

            def clear_queue(self) -> None:
                return None

            async def wait_for_playout(self) -> None:
                return None

        class Room:
            def __init__(self) -> None:
                self.handlers: dict[str, Any] = {}
                self.remote_participants: dict[str, Any] = {"caller": caller}
                self.local_participant = self

            def on(self, name: str) -> Any:
                return lambda handler: self.handlers.__setitem__(name, handler)

            async def connect(self, url: str, token: str) -> None:
                rtc.connected.append((url, jwt.decode(token, "onyxsecret", algorithms=["HS256"])))
                self.handlers["track_subscribed"](SimpleNamespace(kind=1), None, caller)

            async def publish_track(self, *_given: Any) -> None:
                return None

            async def publish_data(self, payload: bytes, topic: str) -> None:
                rtc.data.append(json.loads(payload))

            async def disconnect(self) -> None:
                rtc.left += 1

            def caller_leaves(self) -> None:
                self.remote_participants.clear()
                self.handlers["participant_disconnected"](caller)

        class Stream:
            def __init__(self, _track: Any, sample_rate: int, num_channels: int) -> None:
                assert (sample_rate, num_channels) == (RATE, 1)

            def __aiter__(self) -> Any:
                return self._sound()

            async def _sound(self) -> Any:
                states = lambda: [message["state"] for message in rtc.data]  # noqa: E731
                heard = lambda: states()[-1:] == ["listening"]  # noqa: E731
                answered = lambda: "thinking" in states() and heard()  # noqa: E731
                async for samples in _frames(heard, np.concatenate([quiet(0.5), tone(1), quiet(1.2)]), answered):
                    yield SimpleNamespace(frame=SimpleNamespace(data=samples.tobytes()))
                rtc.room.caller_leaves()
                await asyncio.sleep(10)

            async def aclose(self) -> None:
                return None

        def make_room() -> Room:
            self.room = Room()
            return self.room

        self.AudioSource, self.Room, self.AudioStream = Source, make_room, Stream


AGENT = "11111111-2222-3333-4444-555555555555"


@pytest.mark.asyncio
async def test_the_worker_joins_the_room_of_the_caller_answers_and_leaves(settings: Any) -> None:
    # Сървърът брои хората със закъснение от няколко секунди: новата стая изглежда празна, а напуснатата пълна.
    rooms = [{"name": "onyx-abc-1", "num_participants": 0}]
    beats: list[dict[str, Any]] = []

    def service(request: httpx.Request) -> httpx.Response:
        assert request.url.path == "/twirp/livekit.RoomService/ListRooms" and request.url.host == "127.0.0.1"
        claims = jwt.decode(request.headers["authorization"].split()[1], "onyxsecret", algorithms=["HS256"])
        assert claims["video"] == {"roomList": True}
        return httpx.Response(200, json={"rooms": rooms})

    core = FakeCore(["Колко струва?"], [[{"session_id": "s1"}, {"token": "85 000 евро."}, {"answer_done": True}]])

    async def beat(calls: int, problem: str) -> None:
        beats.append({"calls": calls, "problem": problem})

    core.beat = beat  # type: ignore[attr-defined]
    rtc = FakeRtc(SimpleNamespace(metadata=AGENT))
    # Публичният адрес е през домейна; работникът не бива да минава през него.
    worker = CallWorker(settings.model_copy(update={"onyx_livekit_url": "wss://example.com/livekit"}), rtc, core, httpx.AsyncClient(transport=httpx.MockTransport(service)))
    running = asyncio.create_task(worker.run())
    for _ in range(1000):
        if rtc.left:
            break
        await asyncio.sleep(0.01)
    rooms[0]["num_participants"] = 1
    await asyncio.sleep(1.2)
    assert len(rtc.connected) == 1 and worker.calls == {}
    worker._left["onyx-abc-1"] -= 60
    assert worker._is_new("onyx-abc-1", 1) and not worker._is_new("onyx-abc-1", 0)
    running.cancel()
    assert [(url, claims["video"]["room"]) for url, claims in rtc.connected] == [("ws://127.0.0.1:7880", "onyx-abc-1")]
    assert core.asked == [("Колко струва?", AGENT, None)]
    assert sum(np.abs(np.frombuffer(data, dtype=np.int16)).max() > 1000 for data in rtc.published) > 5
    assert {"state": "thinking", "heard": "Колко струва?"} in rtc.data
    assert rtc.left == 1 and worker.calls == {} and beats[0] == {"calls": 1, "problem": ""}


def test_agent_of_the_caller_is_read_from_the_token() -> None:
    assert caller_agent(AGENT) == AGENT
    assert caller_agent("") is None and caller_agent("'; drop table") is None


# ---------------------------------------------------------------------- the server


def test_call_is_ready_only_while_the_worker_is_alive(client: TestClient, auth_header: dict[str, str], monkeypatch: pytest.MonkeyPatch) -> None:
    from core.voice import livekit as livekit_module

    class Open:
        def __enter__(self) -> Any:
            return self

        def __exit__(self, *_more: Any) -> None:
            return None

    monkeypatch.setattr(livekit_module.socket, "create_connection", lambda *_given, **_more: Open())
    status = client.get("/api/voice/livekit/status", headers=auth_header).json()
    assert status["ready"] is False and status["worker"]["alive"] is False and "не работи" in status["reason"]
    assert client.post("/api/voice/livekit/worker", json={"calls": 0}).status_code == 401
    client.post("/api/voice/livekit/worker", headers=auth_header, json={"calls": 1})
    status = client.get("/api/voice/livekit/status", headers=auth_header).json()
    assert status["ready"] is True and status["reason"] == "" and status["worker"] == {"alive": True, "calls": 1, "problem": ""}
    client.post("/api/voice/livekit/worker", headers=auth_header, json={"problem": "частта за живи разговори не е инсталирана"})
    status = client.get("/api/voice/livekit/status", headers=auth_header).json()
    assert status["ready"] is False and status["reason"] == "Частта за живи разговори не е инсталирана."


def test_a_silent_worker_is_not_alive() -> None:
    now = [0.0]
    watch = WorkerWatch(clock=lambda: now[0])
    watch.beat(2)
    assert watch.state()["alive"] is True
    now[0] = 60
    assert watch.state() == {"alive": False, "calls": 0, "problem": ""}
    ready, reason = call_readiness({"configured": True, "reachable": True}, {"alive": True, "calls": 0, "problem": ""}, False, True)
    assert ready is False and "Разпознаването на реч" in reason


def test_two_spoken_turns_stay_in_one_conversation(client: TestClient, auth_header: dict[str, str]) -> None:
    audio = {"file": ("speech.webm", b"fake-audio", "audio/webm")}
    agent = client.get("/api/agents", headers=auth_header).json()["agents"][0]["id"]
    first = client.post("/api/voice/converse", headers=auth_header, files=audio, params={"agent_id": agent}).json()
    second = client.post("/api/voice/converse", headers=auth_header, files=audio, params={"agent_id": agent, "session_id": first["session_id"]}).json()
    assert second["session_id"] == first["session_id"] and first["engine"] == "piper"
    messages = client.app.state.db.messages
    assert [row["role"] for row in messages if str(row["session_id"]) == first["session_id"]] == ["user", "assistant"] * 2


def test_raw_voice_is_only_sound_and_leaves_no_file(client: TestClient, auth_header: dict[str, str], settings: Any) -> None:
    raw = client.post("/api/voice/tts", headers=auth_header, params={"raw": "true"}, json={"text": "Здравей"})
    assert raw.headers["content-type"] == "audio/wav" and raw.content[:4] == b"RIFF"
    assert not (settings.onyx_workspace_dir / "voice").exists()
