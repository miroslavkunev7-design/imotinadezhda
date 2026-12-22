"""One live call: the caller's sound goes in, the agent's spoken answer comes out.

The room and the server are given from outside (core/voice/livekit_agent). Recognition, the agent and its own voice
stay in the main program, so the models are in memory once and the conversation is an ordinary one, seen in the chat.
"""

from __future__ import annotations

import asyncio
import io
import json
import logging
import wave
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import suppress
from typing import Any, Protocol

import numpy as np

from core.voice.ears import RATE, STARTED, Ears
from core.voice.sentences import Sentences

log = logging.getLogger("onyx.call")

OUT_RATE = 48000
# Ако агентът още мисли след толкова секунди, казва го, за да не мълчи линията.
THINKING_ALOUD_SECONDS = 6
GREETING = "Здравей, слушам те."
MOMENT = "Момент, мисля."
TROUBLE = "Нещо се обърка при мен. Кажи го пак, моля."


class Core(Protocol):
    async def hear(self, wav: bytes) -> str: ...

    def answer(self, text: str, agent_id: str | None, session_id: str | None) -> AsyncIterator[dict[str, Any]]: ...

    async def voice(self, text: str, agent_id: str | None) -> bytes: ...

    async def stop(self, session_id: str) -> None: ...


class Speaker(Protocol):
    """Where the agent's sound goes: 48 kHz mono int16."""

    async def play(self, samples: np.ndarray) -> None: ...

    def hush(self) -> None: ...

    async def finished(self) -> None: ...


def to_wav(samples: np.ndarray, rate: int = RATE) -> bytes:
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as handle:
        handle.setnchannels(1)
        handle.setsampwidth(2)
        handle.setframerate(rate)
        handle.writeframes(samples.astype(np.int16).tobytes())
    return buffer.getvalue()


def from_wav(audio: bytes, rate: int = OUT_RATE) -> np.ndarray:
    """The voice at the rate of the call. Piper speaks at 16 or 22 kHz."""
    with wave.open(io.BytesIO(audio), "rb") as handle:
        samples = np.frombuffer(handle.readframes(handle.getnframes()), dtype=np.int16)
        channels, own = handle.getnchannels(), handle.getframerate()
    if channels > 1:
        samples = samples.reshape(-1, channels).mean(axis=1).astype(np.int16)
    if own == rate or not len(samples):
        return samples
    places = np.arange(int(len(samples) * rate / own)) * (own / rate)
    return np.interp(places, np.arange(len(samples)), samples).astype(np.int16)


class _Answer:
    """Sentences on their way to the speaker. A corrected answer has a new version and the old sound is not played."""

    def __init__(self) -> None:
        self.lines: asyncio.Queue[tuple[int, str] | None] = asyncio.Queue()
        # Напред се правят най-много две изречения, за да остане процесорът за самия отговор.
        self.sound: asyncio.Queue[tuple[int, bytes] | None] = asyncio.Queue(maxsize=2)
        self.version = 0
        self.spoken = False


class Call:
    def __init__(self, core: Core, speaker: Speaker, agent_id: str | None, tell: Callable[[dict[str, Any]], Awaitable[None]]) -> None:
        self.core = core
        self.speaker = speaker
        self.agent_id = agent_id
        self.session_id: str | None = None
        self._tell = tell
        self._speaking = False
        self._answering: asyncio.Task[None] | None = None
        self._heard: asyncio.Queue[bytes] = asyncio.Queue()
        self._moment: bytes = b""
        self._greeted = False

    async def run(self, frames: AsyncIterator[np.ndarray]) -> None:
        """Until the caller's sound ends. Frames are int16 samples at 16 kHz."""
        reader = asyncio.create_task(self._read())
        if not self._greeted:
            self._greeted = True
            self._answering = asyncio.create_task(self._greet())
        ears = Ears()
        try:
            async for samples in frames:
                for event in ears.push(samples, agent_speaks=self._speaking):
                    if isinstance(event, str) and event == STARTED:
                        if self._speaking:
                            await self._hush()
                            await self._state("listening")
                    else:
                        self._heard.put_nowait(to_wav(event))
        finally:
            reader.cancel()
            await self._hush()

    # ------------------------------------------------------------------ listening

    async def _read(self) -> None:
        while True:
            wav = await self._heard.get()
            idle = self._answering is None or self._answering.done()
            if idle:
                # Разпознаването отнема секунди. Човекът вижда, че е чут, още преди думите да са готови.
                await self._state("thinking")
            try:
                text = await self.core.hear(wav)
            except Exception:  # noqa: BLE001 - едно неразбрано изказване не прекъсва разговора
                log.exception("изказването не се разпозна")
                await self._hush()
                self._answering = asyncio.create_task(self._say_once(TROUBLE))
                continue
            if not text:
                if idle:
                    await self._state("listening")
                continue
            # Човекът каза нещо ново: старият отговор вече не му трябва.
            await self._hush()
            self._answering = asyncio.create_task(self._answer(text))

    async def _hush(self) -> None:
        """The caller speaks, so the agent stops at once: the sound, and the answer that is still being written."""
        task, self._answering = self._answering, None
        self.speaker.hush()
        self._speaking = False
        if task is None or task.done():
            return
        task.cancel()
        with suppress(asyncio.CancelledError, Exception):
            await task
        self.speaker.hush()
        if self.session_id:
            with suppress(Exception):
                await self.core.stop(self.session_id)

    # ------------------------------------------------------------------ answering

    async def _greet(self) -> None:
        await self._say_once(GREETING)
        with suppress(Exception):
            self._moment = await self.core.voice(MOMENT, self.agent_id)

    async def _say_once(self, text: str) -> None:
        try:
            await self._play(await self.core.voice(text, self.agent_id))
            await self.speaker.finished()
        except Exception:  # noqa: BLE001 - без глас разговорът се вижда поне в чата
            log.exception("гласът не проговори")
        finally:
            self._speaking = False
        await self._state("listening")

    async def _answer(self, text: str) -> None:
        """Three things at once: the agent writes, its sentences become sound, and the ready sound is played."""
        await self._state("thinking", heard=text)
        answer = _Answer()
        work = [
            asyncio.create_task(self._write(text, answer)),
            asyncio.create_task(self._voice(answer)),
            asyncio.create_task(self._speak(answer)),
        ]
        try:
            await asyncio.gather(*work)
            await self.speaker.finished()
        except asyncio.CancelledError:
            raise
        except Exception:  # noqa: BLE001 - човекът чува, че нещо не е наред, вместо тишина
            log.exception("отговорът в разговора не стана")
            await self._say_once(TROUBLE)
        finally:
            for task in work:
                task.cancel()
            self._speaking = False
        await self._state("listening")

    async def _write(self, text: str, answer: _Answer) -> None:
        cutter, written = Sentences(), ""
        async for event in self.core.answer(text, self.agent_id, self.session_id):
            if event.get("session_id"):
                self.session_id = str(event["session_id"])
            if event.get("error"):
                raise RuntimeError(str(event["error"]))
            piece = str(event.get("token") or "")
            if "replace" in event:
                # Допълнен отговор се дочита. Съвсем друг се казва отначало, защото първият вече не е верен.
                whole = str(event["replace"] or "")
                if whole.startswith(written):
                    piece = whole[len(written) :]
                else:
                    cutter, written, answer.version = Sentences(), "", answer.version + 1
                    piece = f"Поправям се. {whole}" if answer.spoken else whole
            written += piece
            for sentence in cutter.feed(piece):
                answer.lines.put_nowait((answer.version, sentence))
            if event.get("answer_done") or event.get("done"):
                break
        if rest := cutter.rest():
            answer.lines.put_nowait((answer.version, rest))
        answer.lines.put_nowait(None)

    async def _voice(self, answer: _Answer) -> None:
        while (line := await answer.lines.get()) is not None:
            version, sentence = line
            if version == answer.version:
                await answer.sound.put((version, await self.core.voice(sentence, self.agent_id)))
        await answer.sound.put(None)

    async def _speak(self, answer: _Answer) -> None:
        first = asyncio.create_task(answer.sound.get())
        try:
            done, _waiting = await asyncio.wait({first}, timeout=THINKING_ALOUD_SECONDS)
            if not done and self._moment:
                await self._play(self._moment)
                await self.speaker.finished()
                self._speaking = False
                await self._state("thinking")
            ready = await first
            while ready is not None:
                version, audio = ready
                if version == answer.version:
                    answer.spoken = True
                    await self._play(audio)
                ready = await answer.sound.get()
        finally:
            first.cancel()

    async def _play(self, audio: bytes) -> None:
        if not self._speaking:
            self._speaking = True
            await self._state("speaking")
        await self.speaker.play(from_wav(audio))

    async def _state(self, state: str, **more: str) -> None:
        """The Studio shows it as „Слушам“, „Мисля“ and „Говоря“."""
        with suppress(Exception):
            await self._tell({"state": state, **more, **({"session_id": self.session_id} if self.session_id else {})})


def packet(message: dict[str, Any]) -> bytes:
    return json.dumps(message, ensure_ascii=False).encode("utf-8")
