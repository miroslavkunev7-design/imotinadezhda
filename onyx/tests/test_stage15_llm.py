"""The local model sometimes slips into Chinese in the middle of a Bulgarian sentence."""

import asyncio
import json

import httpx
import pytest

from core.llm import CJK, OllamaClient


@pytest.fixture
def ollama(settings, monkeypatch):
    """Ollama that gives the prepared answers one after another and remembers what it was asked."""
    asked: list[dict] = []
    answers: list[str] = []

    def reply(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content)
        asked.append(body)
        text = answers.pop(0)
        if not body["stream"]:
            return httpx.Response(200, json={"message": {"content": text}, "done": True})
        pieces = [text[index : index + 3] for index in range(0, len(text), 3)]
        rows = [{"message": {"content": piece}, "done": False} for piece in pieces] + [{"message": {"content": ""}, "done": True}]
        return httpx.Response(200, text="\n".join(json.dumps(row) for row in rows))

    real = httpx.AsyncClient
    monkeypatch.setattr("core.llm.httpx.AsyncClient", lambda **kw: real(transport=httpx.MockTransport(reply), **kw))
    client = OllamaClient(settings)

    def stream(question: str, *prepared: str) -> str:
        answers[:] = prepared

        async def collect() -> str:
            return "".join([part async for part in client.chat_stream([{"role": "user", "content": question}])])

        return asyncio.run(collect())

    client.asked, client.answers, client.collect = asked, answers, stream  # type: ignore[attr-defined]
    return client


def test_plain_answer_comes_through_whole(ollama) -> None:
    text = "Здравей!\n\n- първо  нещо\n- второ нещо\n\nКрай."
    assert ollama.collect("Здрасти", text) == text
    assert len(ollama.asked) == 1 and ollama.asked[0]["options"]["stop"] == ["[Материал]"]
    # Модел, който може да мисли на глас, би мълчал минути преди първата дума.
    assert ollama.asked[0]["think"] is False


def test_sentence_is_finished_in_bulgarian(ollama) -> None:
    answer = ollama.collect("Как си?", "Здрасти! Днес съм на 线 и помагам", " съм на линия и ти помагам.")
    assert answer == "Здрасти! Днес съм на линия и ти помагам."
    last = ollama.asked[1]["messages"][-1]
    assert last == {"role": "assistant", "content": "Здрасти! Днес"}


def test_last_try_strips_instead_of_looping(ollama) -> None:
    answer = ollama.collect("Как си?", *["Едно две три 测试 четири"] * 4)
    assert not CJK.search(answer) and answer.endswith("четири")
    assert len(ollama.asked) == 4


def test_whole_answer_is_repaired_too(ollama) -> None:
    ollama.answers[:] = ["Цената е около 十 хиляди", " е около десет хиляди."]
    answer = asyncio.run(ollama.chat([{"role": "user", "content": "Колко?"}]))
    assert answer == "Цената е около десет хиляди."


def test_requested_translation_keeps_the_characters(ollama) -> None:
    assert ollama.collect("Преведи „здравей“ на китайски", "你好") == "你好"
