"""Stage 16: the local model behind the chat of the agency site, and local reading of attached files."""

from __future__ import annotations

import asyncio
import io
import json

import httpx
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from core import file_text
from core.file_text import FileTextError, read_file_text
from core.llm import OllamaClient
from core.site_chat import MAX_WAITING, SiteChat, SiteChatError, SiteChatRequest, build_router, calls_in_text, model_messages, repair_call

URL = "/api/v1/chat/completions"
CRM = {
    "type": "function",
    "function": {
        "name": "crm",
        "description": "Действие в CRM",
        "parameters": {
            "type": "object",
            "properties": {"tool": {"type": "string", "enum": ["clients.search", "clients.delete"]}, "input_json": {"type": "string"}},
            "required": ["tool"],
        },
    },
}
SEARCH = {"type": "function", "function": {"name": "web_search", "parameters": {"type": "object", "properties": {"query": {"type": "string"}}}}}


class Model:
    """Ollama as seen from the client: remembers what it got and answers from a list."""

    def __init__(self, *messages, reason: str = "stop") -> None:
        self.messages = list(messages)
        self.seen: list[dict] = []
        self.reason = reason
        self.pause = 0.0
        self.active = self.most = self.cancelled = 0

    async def complete(self, messages, model=None, tools=None, options=None):
        self.seen.append({"messages": messages, "model": model, "tools": tools, "options": options})
        self.active += 1
        self.most = max(self.most, self.active)
        try:
            await asyncio.sleep(self.pause)
        except asyncio.CancelledError:
            self.cancelled += 1
            raise
        finally:
            self.active -= 1
        message = self.messages.pop(0) if self.messages else {"content": "Добре."}
        if isinstance(message, Exception):
            raise message
        return {"message": message, "prompt_eval_count": 90, "eval_count": 10, "done_reason": self.reason}

    async def continue_from(self, messages, model, start):
        yield " и продължавам на български."


@pytest.fixture
def site(settings):
    settings.onyx_site_token = "site-only"

    def make(model: Model) -> TestClient:
        app = FastAPI()
        app.include_router(build_router(settings, SiteChat(settings, model)))
        return TestClient(app)

    return make


def ask(client: TestClient, token: str = "site-only", **body):
    body.setdefault("messages", [{"role": "system", "content": "Ти си Тед."}, {"role": "user", "content": "Здравей"}])
    return client.post(URL, headers={"Authorization": f"Bearer {token}"}, json=body)


def test_plain_answer_has_the_openai_shape(site) -> None:
    model = Model({"content": "Здравей! С какво да помогна?"})
    data = ask(site(model)).json()
    assert data["model"] == "onyx-7.3" and data["object"] == "chat.completion"
    assert data["choices"][0]["message"] == {"role": "assistant", "content": "Здравей! С какво да помогна?"}
    assert data["choices"][0]["finish_reason"] == "stop"
    assert data["usage"] == {"prompt_tokens": 90, "completion_tokens": 10, "total_tokens": 100}
    assert model.seen[0]["options"] == {"temperature": 0.3, "num_predict": 1200}


def test_the_site_key_opens_only_this_door(client, settings, auth_header) -> None:
    settings.onyx_site_token = "site-only"
    limited = {"Authorization": "Bearer site-only"}
    assert client.get("/api/agents", headers=limited).status_code == 401
    assert client.post("/api/chat", headers=limited, json={"message": "Здравей"}).status_code == 401
    body = {"messages": []}
    assert client.post(URL, headers=limited, json=body).status_code == 422
    assert client.post(URL, headers=auth_header, json=body).status_code == 422
    for bad in ({}, {"Authorization": "Bearer "}, {"Authorization": "Bearer грешен".encode()}, {"Authorization": "Bearer CHANGE_ME"}):
        reply = client.post(URL, headers=bad, json=body)
        assert reply.status_code == 401 and reply.json()["error"]["code"] == "auth"


def test_default_key_is_never_accepted(site, settings) -> None:
    settings.onyx_site_token, settings.onyx_api_token = "", "CHANGE_ME"
    assert ask(site(Model()), token="CHANGE_ME").status_code == 401
    assert ask(site(Model()), token="").status_code == 401


def test_tool_call_and_its_result_travel_both_ways(site) -> None:
    model = Model({"content": "", "tool_calls": [{"function": {"name": "crm", "arguments": {"tool": "clients.search", "input_json": {"q": "Иванов"}}}}]})
    choice = ask(site(model), tools=[CRM]).json()["choices"][0]
    call = choice["message"]["tool_calls"][0]
    assert choice["finish_reason"] == "tool_calls" and choice["message"]["content"] is None
    assert call["type"] == "function" and call["id"]
    assert json.loads(call["function"]["arguments"]) == {"tool": "clients.search", "input_json": '{"q": "Иванов"}'}
    assert model.seen[0]["tools"] == [CRM]

    follow = [
        {"role": "user", "content": "Намери Иванов"},
        {"role": "assistant", "content": None, "tool_calls": [call]},
        {"role": "tool", "tool_call_id": call["id"], "content": '{"rows":[]}'},
    ]
    rows = model_messages(follow)
    assert rows[1]["tool_calls"][0]["function"]["arguments"]["tool"] == "clients.search"
    assert rows[2] == {"role": "tool", "content": '{"rows":[]}', "tool_name": "crm"}


def test_wrong_names_and_calls_written_as_text_are_repaired() -> None:
    tools = {"crm": CRM["function"]["parameters"], "web_search": SEARCH["function"]["parameters"]}
    assert repair_call("clients.search", {"q": "Иванов"}, tools) == {"name": "crm", "arguments": {"tool": "clients.search", "input_json": '{"q": "Иванов"}'}}
    assert repair_call("clients.search", {"input_json": '{"q":"А"}'}, tools)["arguments"]["input_json"] == '{"q":"А"}'
    assert repair_call("rm_rf", {}, tools) is None
    text, calls = calls_in_text('Проверявам.\n<tool_call>\n{"name": "web_search", "arguments": {"query": "лихви"}}\n</tool_call>')
    assert text == "Проверявам." and calls == [{"name": "web_search", "arguments": {"query": "лихви"}}]
    assert calls_in_text('{"name": "web_search", "arguments": {"query": "а"}}')[1]
    assert calls_in_text('Ето пример: {"цена": 5}') == ('Ето пример: {"цена": 5}', [])


def test_unknown_tool_never_reaches_the_site(site) -> None:
    reply = ask(site(Model({"content": "", "tool_calls": [{"function": {"name": "drop_table", "arguments": {}}}]})), tools=[CRM]).json()
    assert "tool_calls" not in reply["choices"][0]["message"] and reply["choices"][0]["message"]["content"]


def test_text_that_looks_like_a_call_stays_when_no_tools_are_offered(site) -> None:
    raw = '{"name": "crm", "arguments": {}}'
    assert ask(site(Model({"content": raw}))).json()["choices"][0]["message"]["content"] == raw
    model = Model({"content": "Добре."})
    ask(site(model), tools=[CRM], tool_choice="none")
    assert model.seen[0]["tools"] == []


def test_too_long_prompt_is_refused_and_not_cut(site) -> None:
    model = Model()
    reply = ask(site(model), messages=[{"role": "system", "content": "правило " * 8000}, {"role": "user", "content": "Здравей"}])
    assert reply.status_code == 413 and reply.json()["error"]["code"] == "too_long" and model.seen == []


def test_errors_are_named(site) -> None:
    offline = ask(site(Model(httpx.ConnectError("няма връзка"))))
    assert offline.status_code == 503 and offline.headers["retry-after"] == "30"
    slow = Model()
    slow.pause = 5
    assert ask(site(slow), deadline_ms=1000).json()["error"]["code"] == "timeout"
    assert slow.cancelled == 1
    assert ask(site(Model({"content": "  "}))).status_code == 502
    assert ask(site(Model(reason="length"))).json()["choices"][0]["finish_reason"] == "length"


def test_chinese_is_replaced_by_a_bulgarian_ending(site) -> None:
    text = ask(site(Model({"content": "Клиентът чака отговор от вас 你好 утре."}))).json()["choices"][0]["message"]["content"]
    assert text.startswith("Клиентът чака") and text.endswith("на български.") and "你" not in text


def test_one_at_a_time_and_a_short_queue(settings) -> None:
    async def run() -> None:
        model = Model()
        model.pause = 0.05
        chat = SiteChat(settings, model)
        body = SiteChatRequest(messages=[{"role": "user", "content": "Здравей"}])
        results = await asyncio.gather(*(chat.answer(body) for _ in range(MAX_WAITING + 2)), return_exceptions=True)
        busy = [item for item in results if isinstance(item, SiteChatError)]
        assert len(busy) == 2 and all(item.status == 429 and item.retry_after for item in busy)
        assert model.most == 1
        assert (await chat.answer(body))["choices"]

    asyncio.run(run())


def test_nothing_is_stored(client, settings, monkeypatch, fake_db) -> None:
    settings.onyx_site_token = "site-only"
    model = Model({"content": "Здравей!"})
    monkeypatch.setattr(client.app.state.llm, "complete", model.complete, raising=False)
    before = client.get("/api/sessions", headers={"Authorization": "Bearer test-token"}).json()
    assert ask(client).status_code == 200
    assert client.get("/api/sessions", headers={"Authorization": "Bearer test-token"}).json() == before


def test_client_sends_tools_to_ollama(settings, monkeypatch) -> None:
    sent: list[dict] = []

    def handler(request: httpx.Request) -> httpx.Response:
        sent.append(json.loads(request.content))
        return httpx.Response(200, json={"message": {"content": "", "tool_calls": []}})

    original = httpx.AsyncClient
    monkeypatch.setattr("core.llm.httpx.AsyncClient", lambda **kw: original(transport=httpx.MockTransport(handler), **kw))
    asyncio.run(OllamaClient(settings).complete([{"role": "user", "content": "а"}], tools=[CRM], options={"temperature": 0.3}))
    assert sent[0]["tools"] == [CRM] and sent[0]["stream"] is False and sent[0]["options"] == {"temperature": 0.3}


# --------------------------------------------------------------------------- files


def _picture(kind: str = "PNG") -> bytes:
    from PIL import Image, ImageDraw, ImageFont

    image = Image.new("RGB", (1400, 420), "white")
    font = ImageFont.truetype("DejaVuSans.ttf", 54)
    ImageDraw.Draw(image).text((40, 60), "Нотариален акт № 145\nгр. Шумен, 85 000 евро", fill="black", font=font, spacing=30)
    out = io.BytesIO()
    image.save(out, kind)
    return out.getvalue()


needs_ocr = pytest.mark.skipif(not file_text.available(), reason="tesseract не е инсталиран")


@needs_ocr
@pytest.mark.parametrize("kind", ["PNG", "JPEG", "WEBP", "PDF"])
def test_bulgarian_text_is_read_from_photo_and_scan(kind: str) -> None:
    result = read_file_text(_picture(kind))
    assert result["ocr"] is True and result["pages"] == 1
    assert "Нотариален акт" in result["text"] and "145" in result["text"] and "85 000" in result["text"]


def test_pdf_with_text_needs_no_ocr(monkeypatch) -> None:
    from reportlab.pdfgen import canvas

    monkeypatch.setattr(file_text, "available", lambda: False)
    out = io.BytesIO()
    page = canvas.Canvas(out)
    page.drawString(72, 700, "Contract 145, price 85000 EUR, signed in Shumen on 12.03.2026")
    page.save()
    result = read_file_text(out.getvalue())
    assert result["ocr"] is False and "85000" in result["text"]


@pytest.mark.parametrize("data", [b"", b"MZ\x90\x00", b"<svg xmlns='http://www.w3.org/2000/svg'/>", b"%PDF-1.7 broken", b"GIF89a" + b"\x00" * 40])
def test_other_and_broken_files_are_refused(data: bytes) -> None:
    with pytest.raises(FileTextError):
        read_file_text(data)


def test_missing_ocr_is_said_plainly(monkeypatch) -> None:
    monkeypatch.setattr(file_text, "available", lambda: False)
    with pytest.raises(FileTextError, match="не е инсталирано"):
        read_file_text(_picture())


def test_file_route(site, monkeypatch) -> None:
    client = site(Model())
    head = {"Authorization": "Bearer site-only"}
    assert client.post("/api/v1/files/text", content=b"x").status_code == 401
    bad = client.post("/api/v1/files/text", headers=head, content=b"x")
    assert bad.status_code == 422 and bad.json()["error"]["code"] == "unreadable"
    monkeypatch.setattr("core.site_chat.read_file_text", lambda data: {"text": "Акт", "pages": 1, "read_pages": 1, "ocr": True, "cut": False})
    assert client.post("/api/v1/files/text", headers=head, content=b"%PDF").json()["text"] == "Акт"
    monkeypatch.setattr("core.site_chat.MAX_BYTES", 10)
    assert client.post("/api/v1/files/text", headers=head, content=b"x" * 11).status_code == 413
