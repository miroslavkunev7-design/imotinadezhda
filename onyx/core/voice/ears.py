"""Where one utterance begins and ends in the sound of a live call. Only arithmetic, so it costs nothing per frame.

The level is compared with the noise of the room, which is learned all the time. Whether a piece really has speech is
decided once more by the detector before Whisper (core/voice/stt), so a slammed door is not taken for a question.
"""

from __future__ import annotations

from collections import deque

import numpy as np

RATE = 16000
STEP = RATE // 50  # 20 ms
QUIET_LEVEL = 0.006
OVER_NOISE = 3.0
BEFORE_STEPS = 15  # 300 ms преди първата дума, за да не се губи началото ѝ
START_STEPS = 6  # 120 ms глас от последните 200 ms
INTERRUPT_STEPS = 16  # докато агентът говори, за прекъсване трябват 320 ms глас: ехото и „ъ-хъ“ не го спират
END_STEPS = 40  # 800 ms тишина са край на изказването
LONGEST_STEPS = 30 * 50

STARTED = "started"


class Ears:
    """push() takes any amount of int16 samples and returns STARTED, finished utterances as int16 arrays, or nothing."""

    def __init__(self) -> None:
        self._left = np.zeros(0, dtype=np.int16)
        self._noise = QUIET_LEVEL
        self._before: deque[np.ndarray] = deque(maxlen=BEFORE_STEPS)
        self._recent: deque[bool] = deque(maxlen=INTERRUPT_STEPS + 4)
        self._said: list[np.ndarray] | None = None
        self._quiet = 0

    def push(self, samples: np.ndarray, agent_speaks: bool = False) -> list[str | np.ndarray]:
        found: list[str | np.ndarray] = []
        data = np.concatenate([self._left, samples.astype(np.int16, copy=False)])
        whole = len(data) // STEP * STEP
        self._left = data[whole:]
        for step in data[:whole].reshape(-1, STEP):
            if (event := self._step(step, agent_speaks)) is not None:
                found.append(event)
        return found

    def _step(self, step: np.ndarray, agent_speaks: bool) -> str | np.ndarray | None:
        level = float(np.sqrt(np.mean((step.astype(np.float32) / 32768.0) ** 2)))
        voice = level > max(QUIET_LEVEL, self._noise * OVER_NOISE)
        # Надолу шумът се учи бързо, нагоре бавно, за да не стане самият говор „шум“.
        self._noise += (level - self._noise) * (0.2 if level < self._noise else 0.002)
        if self._said is None:
            self._before.append(step)
            self._recent.append(voice)
            needed, window = (INTERRUPT_STEPS, INTERRUPT_STEPS + 4) if agent_speaks else (START_STEPS, 10)
            if sum(list(self._recent)[-window:]) < needed:
                return None
            self._said = [*self._recent_sound(window)]
            self._quiet = 0
            return STARTED
        self._said.append(step)
        self._quiet = 0 if voice else self._quiet + 1
        if self._quiet < END_STEPS and len(self._said) < LONGEST_STEPS:
            return None
        said = np.concatenate(self._said[: len(self._said) - max(0, self._quiet - 10)])
        self._said = None
        self._recent.clear()
        self._before.clear()
        return said

    def _recent_sound(self, window: int) -> list[np.ndarray]:
        return list(self._before)[-max(window, BEFORE_STEPS) :]
