"""A scripted local model for the tests of Module 5: it answers by what it is asked for and remembers every request."""

from __future__ import annotations

import json
from typing import Any

from conftest import FakeLLM


class SurfaceLLM(FakeLLM):
    """``specs`` are given out in order when a JSON surface is asked for, ``apps`` for app code, ``texts`` for drafts."""

    def __init__(self, specs: list[Any] | None = None, apps: list[str] | None = None, texts: list[str] | None = None, answer: str = "") -> None:
        super().__init__()
        self.specs = list(specs or [])
        self.apps = list(apps or [])
        self.texts = list(texts or [])
        self.answer = answer
        self.asked: list[tuple[str, list[dict[str, str]], str | None]] = []

    def asks(self, kind: str) -> list[list[dict[str, str]]]:
        return [messages for name, messages, _model in self.asked if name == kind]

    async def chat(self, messages: list[dict[str, str]], model: str | None = None, stream: bool = False):
        system = messages[0]["content"] if messages else ""
        for kind, mark, answers in (
            ("spec", "Превръщаш молбата на човека в JSON", self.specs),
            ("app", "Ти си програмист", self.apps),
            ("draft", "Напиши на български текста", self.texts),
            ("change", "Промени текста точно", self.texts),
        ):
            if mark in system:
                self.asked.append((kind, messages, model))
                given = answers.pop(0) if answers else ""
                return given if isinstance(given, str) else json.dumps(given, ensure_ascii=False)
        self.asked.append(("answer", messages, model))
        if self.answer and not stream:
            blob = "\n".join(item.get("content") or "" for item in messages)
            if "Извлечи само устойчиви факти" not in blob and "Ти четеш параметри" not in blob:
                return self.answer
        return await super().chat(messages, model=model, stream=stream)
