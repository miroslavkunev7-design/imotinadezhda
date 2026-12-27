"""Stage 22: the levels Basic, Pro, Ultra and UltraCode, one name for the model, Obsidian 7.1 and the speed on a processor."""

from __future__ import annotations

import asyncio
import json
import os
import re
import subprocess
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from types import SimpleNamespace

import httpx
import pytest

from core import effort
from core.agents import DEFAULT_AGENT
from core.auto_learn import AutoLearner
from core.cognitive import strengthen as extra
from core.cognitive.strengthen import CODE_HEAD, FINE, LiveText, check_code, code_blocks, second_look, syntax_error
from core.cognitive.turn import TurnRequest, _within
from core.config import Settings
from core.effort import LEVELS, choose, get_level, pick_level, working_at
from core.llm import CUT_NOTE, OllamaClient
from core.memory.embeddings import EMBED_KEEP_ALIVE
from core.naming import PUBLIC_MODEL, NameGuard, about_models, own_name, public_fields, public_text
from core.system import system_stats
from core.tools.registry import ToolRegistry
from core.visual_cards import plan_card

ROOT = Path(__file__).resolve().parents[1]
SEED = (ROOT / "core" / "migrations" / "023_effort.sql").read_text(encoding="utf-8")
ALL = ("onyx:basic", "onyx:pro", "onyx:ultra", "onyx:coder", "onyx:core", "onyx:deep")
FOREIGN = re.compile(r"onyx:|gemma|qwen|bge-m3|ollama|\bcoder\b", re.IGNORECASE)
LONG = "Преди да платиш капаро, провери собственика и тежестите в Имотния регистър, данъчната оценка и дали има възбрана. " * 3
BROKEN = "Ето функцията:\n\n```python\ndef add(a, b)\n    return a + b\n```\n\nСъбира две числа."
FIXED = "```python\ndef add(a, b):\n    return a + b\n\nprint(add(2, 3))\n```"


class Server:
    """The local model server as seen from the client: what is installed, what it was asked, prepared answers in order."""

    def __init__(self, *installed: str) -> None:
        self.installed = list(installed)
        self.asked: list[dict] = []
        self.answers: list = []
        self.coder: list[str] = []
        self.thinks = True
        self.reason = "stop"

    def reply(self, request: httpx.Request) -> httpx.Response:
        if request.method == "GET":
            return httpx.Response(200, json={"models": [{"name": name if ":" in name else f"{name}:latest"} for name in self.installed]})
        body = json.loads(request.content)
        self.asked.append(body)
        if body["model"] not in self.installed:
            return httpx.Response(404, json={"error": f"model '{body['model']}' not found"})
        if body["think"] and not self.thinks:
            return httpx.Response(400, json={"error": "does not support thinking"})
        text = self._text(body)
        end = {"message": {"content": ""}, "done": True, "done_reason": self.reason}
        if not body["stream"]:
            return httpx.Response(200, json={**end, "message": {"content": text}})
        rows = [{"message": {"content": text[at : at + 5]}, "done": False} for at in range(0, len(text), 5)]
        return httpx.Response(200, text="\n".join(json.dumps(row) for row in [*rows, end]))

    def _text(self, body: dict) -> str:
        blob = "\n".join(str(item["content"]) for item in body["messages"])
        if "Извлечи само устойчиви факти" in blob:
            return '{"memories":[]}'
        if body.get("format"):
            return "{}"
        if body["model"] == "onyx:coder":
            return self.coder.pop(0) if self.coder else "```python\nx = 1\ny = 2\n```"
        return self.answers.pop(0) if self.answers else "Добре."

    @property
    def talks(self) -> list[dict]:
        """The calls that write to the person, without the short readings into JSON and the warming."""
        return [item for item in self.asked if not item.get("format") and item["options"]["num_predict"] > 1500]


@pytest.fixture
def server(monkeypatch) -> Server:
    fake = Server(*ALL)
    real = httpx.AsyncClient
    monkeypatch.setattr("core.llm.httpx.AsyncClient", lambda **kw: real(transport=httpx.MockTransport(fake.reply), **kw))
    return fake


@pytest.fixture
def llm(settings: Settings, server: Server) -> OllamaClient:
    settings.onyx_num_thread = 6
    return OllamaClient(settings)


@pytest.fixture
def studio(client, llm: OllamaClient, monkeypatch):
    """The whole core with the real model client in front of the stand-in server."""
    for name in ("chat", "chat_stream", "complete", "continue_from", "choose", "installed", "resolve_model"):
        monkeypatch.setattr(client.app.state.llm, name, getattr(llm, name), raising=False)
    return client


def ask(client, headers, message: str, **body) -> dict:
    response = client.post("/api/chat", headers=headers, json={"message": message, **body})
    assert response.status_code == 200, response.text
    return response.json()


def events(client, headers, message: str, **body) -> list[dict]:
    with client.stream("POST", "/api/chat", headers=headers, json={"message": message, "stream": True, **body}) as response:
        return [json.loads(line[5:]) for line in response.iter_lines() if line.startswith("data:")]


def shown(rows: list[dict]) -> str:
    text = ""
    for row in rows:
        text = row["replace"] if "replace" in row else text + row.get("token", "")
    return text.strip()


def engine_of(client):
    return client.app.state.automation_runner.executor.__self__


def obsidian(client) -> dict:
    """The seeded agent, read from the migration itself."""
    prompt = re.search(r"\$prompt\$(.*?)\$prompt\$", SEED, re.DOTALL)[1].strip()
    fields = {"name": "Obsidian 7.1", "system_prompt": prompt, "memory_scope": "isolated", "default_effort": "ultra", "min_effort": "ultra"}
    return client.app.state.agent_store.create_agent(fields)


# ----------------------------------------------------------------- the levels


def test_every_level_is_stronger_than_the_one_before() -> None:
    assert [level.title for level in LEVELS] == ["Light", "Medium", "High", "Extra High", "Max", "Ultra"]
    for lower, higher in zip(LEVELS, LEVELS[1:], strict=False):
        assert lower.num_predict < higher.num_predict
        assert lower.sources <= higher.sources and lower.image <= higher.image and lower.total_seconds <= higher.total_seconds
    assert [level.image for level in LEVELS] == [1, 2, 3, 3, 3, 3]
    assert [level.code_check for level in LEVELS] == [False, False, False, True, True, False]


def test_level_comes_from_the_request_then_the_agent_then_pro() -> None:
    assert pick_level().id == "medium"
    assert pick_level("UltraCode", "fast", {"default_effort": "basic"}).id == "max"
    assert pick_level("max", "fast", {"default_effort": "light"}).id == "max"
    assert pick_level(None, "fast").id == "light" and pick_level(None, "deep").id == "ultra"
    assert pick_level(None, "auto", {"default_effort": "ultra"}).id == "ultra"
    assert pick_level(None, None, {"default_depth": "deep"}).id == "ultra"
    # Строгият агент не слиза под Ultra, каквото и да е избрано.
    assert pick_level("basic", None, {"min_effort": "ultra"}).id == "ultra"
    assert pick_level("ultracode", None, {"min_effort": "ultra"}).id == "ultra"
    assert pick_level("light", None, {"min_effort": "ultra"}).id == "ultra"
    assert pick_level("medium").id == "medium"
    assert pick_level("pro").id == "medium"
    assert pick_level("high").id == "high"
    assert pick_level("xhigh").id == "xhigh"
    assert pick_level("extra_high").id == "xhigh"


def test_model_names_come_from_the_settings(settings) -> None:
    settings.onyx_basic_model, settings.onyx_ultra_model = "small", "big"
    assert choose(settings, get_level("basic"), ["small", "big"]).model == "small"
    assert choose(settings, get_level("ultracode"), ["small:latest", "big:latest"]).model == "big"
    assert effort.fast_model(settings) == "small"
    source = (ROOT / "core" / "effort.py").read_text(encoding="utf-8")
    assert not re.search(r"\"(?:gemma|qwen|onyx:)", source)


@pytest.mark.parametrize(
    ("level", "installed", "model", "note"),
    [
        ("medium", ["onyx:basic", "onyx:core"], "onyx:basic", "Ниво Medium още не е готово на сървъра. Отговарям с Light."),
        ("ultra", ["onyx:basic", "onyx:pro"], "onyx:pro", "Ниво Ultra още не е готово на сървъра. Отговарям с Medium."),
        ("ultra", ["onyx:core", "onyx:deep"], "onyx:deep", ""),
        ("light", ["onyx:core"], "onyx:core", "Ниво Light още не е готово на сървъра. Отговарям с по-силното, което е налично, затова е по-бавно."),
        ("medium", [], "onyx:pro", "Ниво Medium още не е готово на сървъра и няма с кое да го заменя."),
        ("medium", None, "onyx:pro", ""),
    ],
)
def test_missing_model_steps_down_and_says_so(settings, level, installed, model, note) -> None:
    choice = choose(settings, get_level(level), installed)
    assert (choice.model, choice.note) == (model, note)


def test_old_main_name_follows_the_level_of_the_answer(settings) -> None:
    """A translation asked for on Basic does not wake up the big model."""
    with working_at(get_level("basic")):
        assert effort.resolve_model(settings, None, ALL) == "onyx:basic"
        assert effort.resolve_model(settings, settings.onyx_core_model, ALL) == "onyx:basic"
    with working_at(get_level("ultra")):
        assert effort.resolve_model(settings, settings.onyx_core_model, ALL) == "onyx:ultra"
    assert effort.resolve_model(settings, settings.onyx_coder_model, ["onyx:pro"]) == "onyx:pro"


# ----------------------------------------------------------------- what the local server is asked for


def test_streamed_calls_carry_the_same_loading_options(llm, server) -> None:
    """Another num_ctx or num_thread would make the server load the same model again."""

    async def talk() -> None:
        with working_at(get_level("pro")):
            assert [part async for part in llm.chat_stream([{"role": "user", "content": "а"}])]
            await llm.chat([{"role": "user", "content": "а"}])
            await llm.chat([{"role": "user", "content": "а"}], options={"num_predict": 1})
            await llm.complete([{"role": "user", "content": "а"}], options={"temperature": 0.1})

    asyncio.run(talk())
    assert {item["model"] for item in server.asked} == {"onyx:pro"} and [item["stream"] for item in server.asked].count(True) == 1
    assert {(item["options"]["num_ctx"], item["options"]["num_thread"]) for item in server.asked} == {(24576, 6)}
    assert server.asked[0]["options"]["num_predict"] == 4096 and server.asked[2]["options"]["num_predict"] == 1
    assert {item["keep_alive"] for item in server.asked} == {"30m"}


def test_model_of_the_conversation_stays_longest(llm, server) -> None:
    with working_at(get_level("ultra")):
        asyncio.run(llm.chat([{"role": "user", "content": "а"}], model="onyx:basic"))
        asyncio.run(llm.chat([{"role": "user", "content": "а"}], model="onyx:ultra"))
    helper, main = (int(item["keep_alive"].rstrip("m")) for item in server.asked)
    assert helper < int(EMBED_KEEP_ALIVE.rstrip("m")) < main


def test_thinking_is_off_until_allowed_and_a_model_without_it_still_answers(llm, server, settings) -> None:
    server.thinks = False
    with working_at(get_level("ultra")):
        asyncio.run(llm.chat([{"role": "user", "content": "а"}], model="onyx:ultra"))
        assert [item["think"] for item in server.asked] == [False]
        settings.onyx_thinking = True
        server.asked.clear()
        assert asyncio.run(llm.chat([{"role": "user", "content": "а"}], model="onyx:ultra")) == "Добре."
    assert [item["think"] for item in server.asked] == [True, False]


def test_time_limits_to_the_first_word_and_in_total(settings) -> None:
    client = OllamaClient(settings)
    with working_at(get_level("basic")):
        assert client._limits() == (240.0, 900.0)
    settings.onyx_first_token_timeout, settings.onyx_answer_timeout = 30, 20
    assert client._limits() == (20.0, 20.0)


def test_silent_and_endless_answers_are_ended(settings) -> None:
    """A real slow server: the first word does not come, or the words never end."""

    class Slow(BaseHTTPRequestHandler):
        def log_message(self, *_args) -> None: ...

        def do_GET(self) -> None:
            self._send(b'{"models":[{"name":"onyx:pro"}]}')

        def do_POST(self) -> None:
            body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            try:
                if "мълчи" in body["messages"][-1]["content"]:
                    stop.wait(3)
                    return
                self.send_response(200)
                self.end_headers()
                while not stop.wait(0.05):
                    self.wfile.write(b'{"message":{"content":"\\u0438 "},"done":false}\n')
                    self.wfile.flush()
            except OSError:
                return

        def _send(self, raw: bytes) -> None:
            self.send_response(200)
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)

    stop = threading.Event()
    slow = ThreadingHTTPServer(("127.0.0.1", 0), Slow)
    threading.Thread(target=slow.serve_forever, daemon=True).start()
    settings.ollama_url = f"http://127.0.0.1:{slow.server_port}"
    settings.onyx_first_token_timeout, settings.onyx_answer_timeout = 0.5, 1

    async def read(question: str) -> list[str]:
        words = []
        with pytest.raises(httpx.TimeoutException):
            async for part in OllamaClient(settings).chat_stream([{"role": "user", "content": question}]):
                words.append(part)
        return words

    try:
        assert asyncio.run(asyncio.wait_for(read("мълчи"), 10)) == []
        assert len(asyncio.run(asyncio.wait_for(read("говори"), 10))) > 3
    finally:
        stop.set()
        slow.shutdown()
        slow.server_close()


def test_answer_cut_by_its_length_says_so_and_a_translation_is_finished(llm, server) -> None:
    server.reason, server.answers = "length", ["Дълъг отговор", "Първа част", " и втора част."]

    async def read() -> str:
        return "".join([part async for part in llm.chat_stream([{"role": "user", "content": "а"}])])

    assert asyncio.run(read()) == "Дълъг отговор" + CUT_NOTE
    assert asyncio.run(llm.chat([{"role": "user", "content": "Преведи"}])) == "Първа част и втора част."


def test_removed_model_is_noticed_on_the_next_question(llm, server) -> None:
    asyncio.run(llm.installed())
    server.installed.remove("onyx:pro")
    with pytest.raises(httpx.HTTPStatusError):
        asyncio.run(llm.chat([{"role": "user", "content": "а"}], model="onyx:pro"))
    assert asyncio.run(llm.choose(get_level("pro"))).model == "onyx:basic"


def test_history_is_cut_in_steps_so_the_read_part_stays() -> None:
    """If the oldest message fell out on every turn, the model would read the whole conversation again each time."""
    rows: list[dict[str, str]] = []
    starts = []
    for number in range(60):
        rows.append({"role": "user" if number % 2 == 0 else "assistant", "content": f"{number} " + "а" * 400})
        kept = _within(rows, 9000)
        assert sum(len(row["content"]) for row in kept) <= 9000 and kept[-1] == rows[-1]
        starts.append(kept[0]["content"].split()[0])
    assert len(set(starts)) < 12, starts


# ----------------------------------------------------------------- the levels in a conversation


@pytest.mark.parametrize(
    ("level", "model", "shown"),
    [
        ("basic", "onyx:basic", "light"),
        ("pro", "onyx:pro", "medium"),
        ("light", "onyx:basic", "light"),
        ("medium", "onyx:pro", "medium"),
        ("ultra", "onyx:ultra", "ultra"),
        ("ultracode", "onyx:ultra", "max"),
        ("max", "onyx:ultra", "max"),
    ],
)
def test_chosen_level_answers_with_its_model(studio, auth_header, server, level, model, shown) -> None:
    body = ask(studio, auth_header, "Здрасти, как си?", effort=level)
    assert {item["model"] for item in server.talks} == {model}
    assert body["model"] == PUBLIC_MODEL and body["effort"] == {"id": shown, "title": get_level(level).title}


def test_old_depth_still_works(studio, auth_header, server) -> None:
    assert ask(studio, auth_header, "Здрасти!", depth="fast")["effort"]["id"] == "light"
    assert ask(studio, auth_header, "Здрасти!", depth="deep")["effort"]["id"] == "ultra"
    assert studio.post("/api/chat", headers=auth_header, json={"message": "а", "effort": "turbo"}).status_code == 422
    assert studio.post("/api/chat", headers=auth_header, json={"message": "а", "effort": "medium"}).status_code == 200


def test_agent_starts_at_its_own_level(studio, auth_header, server) -> None:
    made = studio.post("/api/agents", headers=auth_header, json={"name": "Бърз", "default_effort": "Basic"}).json()["agent"]
    assert made["default_effort"] == "light"
    assert ask(studio, auth_header, "Здрасти!", agent_id=made["id"])["effort"]["id"] == "light"
    patched = studio.patch(f"/api/agents/{made['id']}", headers=auth_header, json={"default_effort": "ultra"}).json()["agent"]
    assert patched["default_effort"] == "ultra"
    assert ask(studio, auth_header, "Здрасти!", agent_id=made["id"])["effort"]["id"] == "ultra"
    assert ask(studio, auth_header, "Здрасти!")["effort"]["id"] == "medium", "изборът на един агент не засяга друг"


def test_borrowed_level_is_said_in_the_answer_and_in_the_menu(studio, auth_header, server) -> None:
    server.installed.remove("onyx:pro")
    note = "Ниво Medium още не е готово на сървъра. Отговарям с Light."
    assert next(row["effort"] for row in events(studio, auth_header, "Здрасти!", effort="pro") if "effort" in row)["note"] == note
    menu = studio.get("/api/effort", headers=auth_header).json()
    assert menu["name"] == PUBLIC_MODEL and menu["default"] == "medium" and menu["minimum"] == ""
    assert {row["id"]: (row["ready"], row["note"]) for row in menu["levels"]}["medium"] == (False, note)
    assert [row["ready"] for row in menu["levels"]] == [True, False, True, True, True, True]
    assert studio.get("/api/effort").status_code == 401 and studio.get("/api/effort?agent_id=x", headers=auth_header).status_code == 404


def test_the_rules_stay_byte_identical_between_questions(studio, auth_header, server) -> None:
    """On a processor the unchanged beginning is read once. One different letter would cost minutes."""
    first = ask(studio, auth_header, "Здрасти, как си?", effort="basic")
    ask(studio, auth_header, "А какво ще правиш днес?", effort="basic", session_id=first["session_id"])
    one, two = (item["messages"] for item in server.talks)
    assert one[0]["role"] == "system" and one[0] == two[0]
    assert not re.search(r"\d{4}-\d\d-\d\d|\d\d:\d\d", one[0]["content"]), "датата и часът стоят след правилата"


def test_opening_a_chat_reads_the_rules_with_the_model_of_the_level(studio, server) -> None:
    engine = engine_of(studio)
    for level in ("basic", "basic", "ultra"):
        asyncio.run(engine.warm(None, level))
    assert [(item["model"], item["options"]["num_predict"]) for item in server.asked] == [("onyx:basic", 1), ("onyx:ultra", 1)]


def test_prompt_of_the_tools_is_shorter_and_keeps_every_tool(settings) -> None:
    text = ToolRegistry(settings).tools_prompt()
    assert len(text) < 9_500
    assert not re.search(r"Module \d|#\d|ollama|coder|\bmodel\b|локал", text, re.IGNORECASE)
    for name in ("web_search", "translate_document_pdf", "calculate", "calculate_car_import", "generate_image", "codex", "create_automation"):
        assert f"- {name}(" in text or name == "web_search"
    assert "apply_letterhead_pdf with_letterhead=true" in text and "TOOL_CALL" in text


def test_research_reads_more_pages_on_a_higher_level(settings) -> None:
    pages = []
    for level in ("basic", "pro", "ultra"):
        with working_at(get_level(level)):
            pages.append(effort.sources(settings))
    assert pages == [settings.onyx_autolearn_max_pages - 1, settings.onyx_autolearn_max_pages, settings.onyx_autolearn_max_pages + 2]
    assert "sources(self.settings)" in Path(AutoLearner.__init__.__code__.co_filename).read_text(encoding="utf-8")


# ----------------------------------------------------------------- a second look


def test_second_look_corrects_a_long_answer_only_on_high_levels(studio, auth_header, server) -> None:
    question = "Кажи ми за капарото."
    better = LONG.replace("данъчната оценка", "данъчната оценка, която се вади от общината")
    server.answers = [LONG, better]
    rows = events(studio, auth_header, question, effort="ultra")
    assert shown(rows) == better.strip() and {"status": "Преглеждам отговора си"} in rows
    look = server.talks[1]["messages"]
    # Прегледът продължава същия разговор, затова моделът дочита само черновата.
    assert look[:-2] == server.talks[0]["messages"] and look[-2] == {"role": "assistant", "content": LONG.strip()}

    server.asked.clear()
    server.answers = [LONG]
    assert shown(events(studio, auth_header, question, effort="basic")) == LONG.strip() and len(server.talks) == 1


def test_second_look_keeps_a_good_answer_and_does_not_check_small_talk(studio, auth_header, server) -> None:
    server.answers = [LONG, f"{FINE}."]
    assert shown(events(studio, auth_header, "Кажи ми за капарото.", effort="ultra")) == LONG.strip()
    server.asked.clear()
    server.answers = ["Чудесно, а ти?"]
    assert shown(events(studio, auth_header, "Здрасти, как си?", effort="ultra")) == "Чудесно, а ти?" and len(server.talks) == 1


def test_failed_second_look_leaves_the_first_answer(studio, auth_header, server) -> None:
    server.answers = [LONG, ""]
    assert shown(events(studio, auth_header, "Кажи ми за капарото.", effort="ultra")) == LONG.strip()


def test_remark_instead_of_an_answer_is_not_taken() -> None:
    async def remark(_messages) -> str:
        return "Липсва таксата на нотариуса."

    assert asyncio.run(second_look(remark, [], LONG)) == ""
    assert extra.keeps_numbers("Общо 1200 €", "Общо 1300 €", "1200") is False
    assert extra.keeps_numbers("Общо 1200 €", "Излиза 1200 €", "1200") is True


# ----------------------------------------------------------------- code on UltraCode


def sandbox(monkeypatch, *results: dict) -> list[str]:
    ran: list[str] = []
    prepared = list(results)

    def execute(_settings, code, language="python", *_args, **_kwargs):
        ran.append(code)
        return prepared.pop(0) if prepared else {"returncode": 0, "stdout": "5", "stderr": ""}

    monkeypatch.setattr("core.tools.coding.execute_code", execute)
    return ran


def allow(client, policy: str = "always_allow") -> None:
    agent_id = str(client.app.state.agent_store.get_default()["id"])
    client.app.state.permissions.set_policy("execute_code", policy, agent_id)


def test_ultracode_repairs_and_runs_the_code_before_it_is_shown(studio, auth_header, server, monkeypatch) -> None:
    ran = sandbox(monkeypatch)
    allow(studio)
    server.answers, server.coder = [BROKEN], [FIXED]
    rows = events(studio, auth_header, "Напиши функция, която събира две числа.", effort="ultracode")
    typed = "".join(row.get("token", "") for row in rows)
    assert "def add(a, b)" not in typed, "непробваният код не бива да се появи на екрана"
    answer = shown(rows)
    assert "def add(a, b):" in answer and answer.startswith("Ето функцията:") and "Събира две числа." in answer
    assert f"{CODE_HEAD} пуснах го в изолирана среда и мина без грешка след една поправка. Изходът беше: `5`." in answer
    assert len(ran) == 1 and [item["model"] for item in server.talks] == ["onyx:ultra", "onyx:coder"]


def test_two_rounds_at_most_and_the_failure_is_admitted(studio, auth_header, server, monkeypatch) -> None:
    trouble = {"returncode": 1, "stdout": "", "stderr": "Traceback (most recent call last):\nZeroDivisionError: division by zero"}
    ran = sandbox(monkeypatch, trouble, trouble, trouble, trouble)
    allow(studio)
    server.answers = ["```python\nx = 0\nprint(1 / x)\n```"]
    server.coder = ["```python\nx = 0\nprint(2 / x)\n```", "```python\nx = 0\nprint(3 / x)\n```", "```python\nx = 1\nprint(x)\n```"]
    answer = ask(studio, auth_header, "Напиши функция за две числа.", effort="ultracode")["reply"]
    assert len(ran) == 3 and [item["model"] for item in server.talks].count("onyx:coder") == 2
    assert "print(1 / x)" in answer and "не успях да поправя: `ZeroDivisionError: division by zero`" in answer


def test_other_levels_do_not_run_code(studio, auth_header, server, monkeypatch) -> None:
    ran = sandbox(monkeypatch)
    allow(studio)
    server.answers = ["```python\nx = 1\nprint(x)\n```"]
    assert CODE_HEAD not in ask(studio, auth_header, "Напиши функция за две числа.", effort="ultra")["reply"] and ran == []


@pytest.mark.parametrize("policy", ["needs_approval", "blocked"])
def test_code_is_only_read_without_the_right_to_run_it(studio, auth_header, server, monkeypatch, policy) -> None:
    ran = sandbox(monkeypatch)
    allow(studio, policy)
    server.answers = ["```python\nx = 1\nprint(x)\n```"]
    answer = ask(studio, auth_header, "Напиши функция за две числа.", effort="ultracode")["reply"]
    assert ran == [] and f"{CODE_HEAD} написан е правилно, но не съм го пускал:" in answer


@pytest.mark.parametrize(
    ("stderr", "why"),
    [
        ("Traceback\nModuleNotFoundError: No module named 'pandas'", "иска библиотеката pandas"),
        ("Traceback\nEOFError: EOF when reading a line", "чака въвеждане от клавиатурата"),
        ("docker: Cannot connect to the Docker daemon", "средата за проба не е включена на сървъра"),
    ],
)
def test_the_sandbox_is_not_taken_for_a_mistake_in_the_code(stderr, why) -> None:
    async def run(_code, _language):
        return {"returncode": 1, "stdout": "", "stderr": stderr}

    async def never(_messages) -> str:
        raise AssertionError("няма какво да се поправя")

    text = "```python\nx = 1\nprint(x)\n```"
    said = asyncio.run(check_code(text, "", never, run))
    assert said.startswith(text) and why in said and "написан е правилно" in said


def test_shell_commands_are_read_and_never_run(tmp_path) -> None:
    mark = tmp_path / "mark"

    async def run(_code, _language):
        raise AssertionError("командите не се пускат")

    async def same(_messages) -> str:
        return ""

    said = asyncio.run(check_code(f"```bash\ncd /tmp\ntouch {mark}\n```", "", same, run))
    assert "само на твоята машина" in said and not mark.exists()
    assert syntax_error("bash", "if true; then\necho 1\n") and not syntax_error("json", '{"a": 1}') and syntax_error("json", "{a: 1}")
    assert code_blocks("```python\nprint(1)\n```") == [] and code_blocks("```\nтекст\nтекст\n```") == []


# ----------------------------------------------------------------- one name


@pytest.mark.parametrize(
    ("said", "expected"),
    [
        ("Здравей. Аз съм Gemma, модел на Google. Как да помогна?", "Здравей. Аз съм Onyx 7.3. Как да помогна?"),
        ("Аз съм голям езиков модел, обучен от Google.", "Аз съм Onyx 7.3."),
        ("Работя с модела onyx:deep и gemma4:26b-a4b-it-qat.", "Работя с модела Onyx 7.3 и Onyx 7.3."),
        ("I am Qwen, created by Alibaba Cloud. How can I help?", "I am Onyx 7.3. How can I help?"),
        ("Аз съм готов да ти помогна с Google Drive.", "Аз съм готов да ти помогна с Google Drive."),
        ("Срокът е 12:30, а колата е BMW X5.", "Срокът е 12:30, а колата е BMW X5."),
    ],
)
def test_foreign_names_become_the_one_name(said, expected) -> None:
    assert own_name(said) == expected
    for size in (1, 3, 7):
        guard = NameGuard()
        typed = "".join(guard.feed(said[at : at + size]) for at in range(0, len(said), size)) + guard.finish()
        assert typed == expected, size


def test_question_about_other_models_is_answered_freely() -> None:
    assert about_models(["Каква е разликата между Gemma и Qwen?"]) and not about_models(["Колко струва?"])
    said = "Моделът Gemma е на Google, а Qwen е на Alibaba."
    assert own_name(said, subject=True) == said and own_name("Аз съм Gemma.", subject=True) == "Аз съм Onyx 7.3."


def test_code_waits_and_the_words_before_it_do_not() -> None:
    live = LiveText(PUBLIC_MODEL, False, hide_code=True)
    typed = "".join(live.feed(part) for part in ("Ето го:\n\n`", "``python\n", "x = 1\n```\nКрай")) + live.finish()
    assert typed.strip() == "Ето го:" and live.hidden
    open_text = LiveText(PUBLIC_MODEL, False, hide_code=True)
    assert open_text.feed("Без код, само `име`") + open_text.finish() == "Без код, само `име`"


def test_internal_names_do_not_reach_the_person(studio, auth_header, server, monkeypatch, settings) -> None:
    server.answers = ["Аз съм Gemma, модел на Google. Ползвам onyx:core."]
    rows = events(studio, auth_header, "Кой си ти?")
    assert not FOREIGN.search(json.dumps(rows, ensure_ascii=False)) and "Аз съм Onyx 7.3." in shown(rows)
    session = next(row["session_id"] for row in rows if "session_id" in row)
    saved = studio.get(f"/api/sessions/{session}/messages", headers=auth_header).json()
    assert not FOREIGN.search(json.dumps(saved, ensure_ascii=False)) and saved["messages"][-1]["model_used"] == PUBLIC_MODEL

    done = asyncio.run(studio.app.state.tools.run("translate_text", {"text": "Hello", "target_lang": "bg"}, agent_id=None))
    assert done["ok"] and done["result"]["model"] in (None, PUBLIC_MODEL)
    assert not FOREIGN.search(json.dumps(studio.get("/api/codex/status", headers=auth_header).json(), ensure_ascii=False))
    assert not FOREIGN.search(json.dumps(plan_card("Как работи Onyx", ["Прочети въпроса", "Отговори"]), ensure_ascii=False))


def test_masking_touches_only_the_fields_of_the_model() -> None:
    row = {"model": "onyx:deep", "available": ["onyx:core", "onyx:deep"], "car": {"model": "X5"}, "text": "gemma4:26b е модел"}
    assert public_fields(row) == {"model": PUBLIC_MODEL, "available": [PUBLIC_MODEL], "car": {"model": "X5"}, "text": "gemma4:26b е модел"}
    assert public_text("грешка в onyx:core") == "грешка в Onyx 7.3"


def test_system_screen_names_the_work_and_not_the_model(settings, monkeypatch) -> None:
    names = ["onyx:ultra", "onyx:basic", settings.onyx_embed_model, "onyx:core"]

    def reply(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"models": [{"name": name, "model": name, "size": 5, "details": {"family": "gemma"}} for name in names]})

    real = httpx.AsyncClient
    monkeypatch.setattr("core.system.httpx.AsyncClient", lambda **kw: real(transport=httpx.MockTransport(reply), **kw))
    rows = asyncio.run(system_stats(settings))["ollama"]["models"]
    assert [row["name"] for row in rows] == [
        "Onyx 7.3 · ниво High и Extra High и Max и Ultra", "Onyx 7.3 · ниво Light", "Onyx 7.3 · търсене в паметта", "Onyx 7.3 · разговор"
    ]
    assert not FOREIGN.search(json.dumps(rows, ensure_ascii=False))


def test_no_model_name_is_written_in_the_studio() -> None:
    for path in (ROOT / "studio" / "src").glob("*.ts*"):
        text = path.read_text(encoding="utf-8").replace('"Ollama onyx:core / onyx:deep": "Локални езикови модели"', "")
        assert not re.search(r"onyx:(?:core|deep|coder|basic|pro|ultra)\b|gemma|qwen", text, re.IGNORECASE), path.name


# ----------------------------------------------------------------- the site


def test_site_chooses_a_level_and_sees_one_name(studio, server, settings) -> None:
    settings.onyx_site_token = "site-only"

    def site(content: str, **body) -> dict:
        sent = {"messages": [{"role": "user", "content": content}], **body}
        return studio.post("/api/v1/chat/completions", headers={"Authorization": "Bearer site-only"}, json=sent).json()

    server.answers = ["Аз съм Gemma, модел на Google."]
    plain = site("Кой си ти?")
    assert plain["model"] == PUBLIC_MODEL and plain["choices"][0]["message"]["content"] == "Аз съм Onyx 7.3."
    assert server.asked[-1]["model"] == "onyx:ultra", "без избрано ниво сайтът остава на досегашната сила"
    site("Здравей", effort="basic")
    assert server.asked[-1]["model"] == "onyx:basic" and server.asked[-1]["options"]["num_ctx"] == 16384
    assert site("Здравей", effort="turbo")["error"]["code"] == "bad_request"


def test_site_second_look_and_code_that_is_never_run(studio, server, settings, monkeypatch) -> None:
    settings.onyx_site_token = "site-only"
    ran = sandbox(monkeypatch)

    def site(**body) -> str:
        sent = {"messages": [{"role": "user", "content": "Кажи ми за капарото."}], **body}
        reply = studio.post("/api/v1/chat/completions", headers={"Authorization": "Bearer site-only"}, json=sent).json()
        return reply["choices"][0]["message"]["content"]

    better = LONG.replace("възбрана", "възбрана или ипотека")
    server.answers = [LONG, better]
    assert site(effort="ultra") == better.strip()
    server.answers = [LONG, better]
    assert site() == LONG.strip(), "без изрично избрано ниво няма второ писане"
    server.answers, server.coder = [BROKEN, FINE], [FIXED]
    said = site(effort="ultracode")
    assert "def add(a, b):" in said and "тук кодът само се чете" in said and ran == []


# ----------------------------------------------------------------- Obsidian 7.1


def test_obsidian_is_seeded_once_and_touches_no_other_agent() -> None:
    assert "CREATE TABLE IF NOT EXISTS agent_seeds" in SEED and SEED.count("ADD COLUMN IF NOT EXISTS") == 2
    assert not re.search(r"\b(?:UPDATE|DELETE|DROP|TRUNCATE)\b", re.sub(r"--.*", "", SEED), re.IGNORECASE)
    assert "ON CONFLICT (slug) DO NOTHING" in SEED and "'Obsidian 7.1'" in SEED and "'isolated'" in SEED
    prompt = re.search(r"\$prompt\$(.*?)\$prompt\$", SEED, re.DOTALL)[1]
    assert "план" in prompt.lower() and "доказано" in prompt.lower() and not FOREIGN.search(prompt)
    assert DEFAULT_AGENT["min_effort"] == "" and DEFAULT_AGENT["default_effort"] == ""


def test_obsidian_works_at_least_on_ultra_and_plans_first(studio, auth_header, server) -> None:
    agent = obsidian(studio)
    server.answers = ["План: проверявам тежестите.", LONG, LONG]
    body = ask(studio, auth_header, "Какво да проверя, преди да купя апартамент с ипотека?", agent_id=str(agent["id"]), effort="basic")
    assert body["effort"] == {"id": "ultra", "title": "Ultra", "note": "Obsidian 7.1 работи най-малко на Ultra."}
    assert {item["model"] for item in server.talks} == {"onyx:ultra"} and body["route"] == "deep"
    menu = studio.get(f"/api/effort?agent_id={agent['id']}", headers=auth_header).json()
    assert menu["default"] == "ultra" and menu["minimum"] == "ultra"


def test_obsidian_introduces_itself_with_its_own_name(studio, auth_header, server) -> None:
    agent = obsidian(studio)
    server.answers = ["Аз съм Gemma, модел на Google."]
    body = ask(studio, auth_header, "Кой си ти?", agent_id=str(agent["id"]))
    assert body["reply"] == "Аз съм Obsidian 7.1." and body["model"] == PUBLIC_MODEL


def test_obsidian_marks_a_number_without_a_source(studio, auth_header, server) -> None:
    said = "Нотариалната такса за такава сделка е 743 €, а данъкът се определя от общината."
    question = "Каква такса ще платя при нотариуса за апартамента?"
    server.answers = [said] * 6
    strict = ask(studio, auth_header, question, agent_id=str(obsidian(studio)["id"]))["reply"]
    assert re.search(r"(?:Без потвърден източник|Непотвърдено от източниците): 743 €", strict)


def test_level_of_an_agent_travels_with_its_profile(studio, auth_header) -> None:
    agent = obsidian(studio)
    copy = studio.post(f"/api/agents/{agent['id']}/clone", headers=auth_header, json={"name": "Втори"}).json()["agent"]
    assert (copy["default_effort"], copy["min_effort"]) == ("ultra", "ultra")


# ----------------------------------------------------------------- routines, voice and the engine


def test_routine_works_at_the_level_of_its_agent(studio, server) -> None:
    engine = engine_of(studio)
    agent = studio.app.state.agent_store.create_agent({"name": "Нощен", "default_effort": "basic"})
    assert asyncio.run(engine.run_task(str(agent["id"]), "Напиши кратко обобщение")) == "Добре."
    assert {item["model"] for item in server.asked} == {"onyx:basic"}
    asyncio.run(engine.warm(None, "ultra"))
    assert server.asked[-1]["model"] == "onyx:ultra" and server.asked[-1]["options"]["num_predict"] == 1
    assert engine._turn(TurnRequest(message="а", effort="ultracode"), None).level.id == "max"


# ----------------------------------------------------------------- Modelfiles, the script and the speed test


def values(path: Path) -> dict[str, str]:
    rows = [line.split() for line in path.read_text(encoding="utf-8").splitlines()]
    return {row[1]: row[2] for row in rows if row[:1] == ["PARAMETER"]} | {row[0]: row[1] for row in rows if row[:1] == ["FROM"]}


def test_model_files_match_the_levels() -> None:
    bases = {"basic": "gemma4:e2b-it-qat", "pro": "gemma4:e4b-it-qat", "ultra": "gemma4:26b-a4b-it-qat"}
    mapped = {"basic": "light", "pro": "medium", "ultra": "high"}
    for name, base in bases.items():
        file = ROOT / "modelfiles" / f"onyx-{name}.Modelfile"
        found = values(file)
        assert found["FROM"] == base and int(found["num_ctx"]) == get_level(mapped[name]).num_ctx
        assert int(found["num_predict"]) == get_level(mapped[name]).num_predict
        assert "\nSYSTEM" not in file.read_text(encoding="utf-8"), "правилата идват с разговора и не се четат два пъти"
        assert file.read_bytes() == (ROOT / "models" / file.name).read_bytes()
    assert int(values(ROOT / "modelfiles" / "onyx-coder.Modelfile")["num_ctx"]) == effort.CODER_CONTEXT


@pytest.fixture
def machine(tmp_path):
    """A server with stand-ins for ollama, systemctl and curl. Only the list of installed models is real."""
    folder, store, calls = tmp_path / "bin", tmp_path / "installed", tmp_path / "calls"
    folder.mkdir()
    store.write_text("onyx:core\nonyx:deep\ngemma4:26b-a4b-it-qat\n")
    calls.write_text("")
    answer = json.dumps(
        {
            "message": {"content": "Провери тежестите. def add"},
            "prompt_eval_count": 120,
            "prompt_eval_duration": 10**9,
            "eval_count": 40,
            "eval_duration": 5 * 10**9,
            "load_duration": 0,
        }
    )
    scripts = {
        "ollama": f"""case "$1" in
  list) echo "NAME ID"; sed 's/$/ x/' {store} ;;
  pull) [[ "$2" == "${{FAIL_PULL:-none}}" ]] && exit 1; echo "$2" >> {store} ;;
  create) grep -Fxq "$2" {store} || echo "$2" >> {store} ;;
  rm) grep -Fxv "$2" {store} > {store}.new; mv {store}.new {store} ;;
esac
[[ "$1" == list ]] || echo "ollama $1 $2" >> {calls}""",
        "systemctl": f'echo "systemctl $*" >> {calls}',
        "curl": f"""case "$*" in
  *api/version*) echo '{{"version":"0.31.0"}}' ;;
  *) jq -c '{{model,options,think}}' >> {tmp_path}/asked; echo '{answer}' ;;
esac""",
        "df": 'echo Avail; echo " ${FREE_GB:-200}G"',
        "nproc": "echo 12",
    }
    for name, body in scripts.items():
        (folder / name).write_text(f"#!/usr/bin/env bash\n{body}\n")
        (folder / name).chmod(0o755)

    def run(*args: str, **env: str) -> subprocess.CompletedProcess:
        full = {
            **os.environ,
            "PATH": f"{folder}:{os.environ['PATH']}",
            "ONYX_OLLAMA_DROPIN_DIR": str(tmp_path / "dropin"),
            "ONYX_ROOT": str(tmp_path / "opt"),
            **env,
        }
        script = str(ROOT / "scripts" / "stage22-effort.sh")
        return subprocess.run(["bash", script, *args], env=full, capture_output=True, text=True, timeout=60, check=False)

    return SimpleNamespace(run=run, installed=lambda: store.read_text().split(), calls=calls, dropin=tmp_path / "dropin" / "onyx-stage22.conf", asked=tmp_path / "asked")


def test_script_installs_everything_once_and_prints_the_speed(machine) -> None:
    look = machine.run("--check")
    assert look.returncode == 0 and "липсва: Basic" in look.stdout and machine.calls.read_text() == "" and not machine.dropin.exists()
    first = machine.run()
    assert first.returncode == 0, first.stderr
    assert {"onyx:basic", "onyx:pro", "onyx:ultra", "onyx:coder", "onyx:core", "onyx:deep"} <= set(machine.installed())
    assert first.stdout.count("чете 120 и пише 8 токена в секунда") == 4
    assert "ollama pull gemma4:26b-a4b-it-qat" not in machine.calls.read_text(), "вече изтегленото не се тегли пак"
    text = machine.dropin.read_text()
    for line in ("OLLAMA_NUM_PARALLEL=1", "OLLAMA_MAX_LOADED_MODELS=2", "OLLAMA_KEEP_ALIVE=30m", "OLLAMA_FLASH_ATTENTION=1"):
        assert f'Environment="{line}"' in text
    # Пробата пита със същите настройки като ядрото, за да остане моделът зареден.
    asked = [json.loads(line) for line in machine.asked.read_text().splitlines()]
    assert {row["model"]: row["options"]["num_ctx"] for row in asked} == {
        "onyx:basic": 16384, "onyx:pro": 24576, "onyx:ultra": 32768, "onyx:coder": effort.CODER_CONTEXT
    }
    assert {row["options"]["num_thread"] for row in asked} == {10}

    machine.calls.write_text("")
    again = machine.run()
    assert again.returncode == 0 and "systemctl" not in machine.calls.read_text() and "pull" not in machine.calls.read_text()


def test_script_goes_on_after_one_failed_download_and_admits_it(machine) -> None:
    done = machine.run(FAIL_PULL="gemma4:e4b-it-qat")
    assert done.returncode == 1 and "не са готови: Pro. Onyx ще отговаря с най-доброто" in done.stderr
    assert "onyx:basic" in machine.installed() and "onyx:ultra" in machine.installed() and "onyx:pro" not in machine.installed()


def test_script_stops_without_room_and_can_go_back(machine) -> None:
    full = machine.run(FREE_GB="6")
    assert full.returncode == 1 and "мястото не стига" in full.stderr and machine.calls.read_text() == ""
    machine.run()
    back = machine.run("--rollback")
    assert back.returncode == 0 and not machine.dropin.exists()
    assert not {"onyx:basic", "onyx:pro", "onyx:ultra"} & set(machine.installed()) and "onyx:core" in machine.installed()


def test_speed_test_measures_every_level_and_tells_what_is_missing(llm, server, settings, tmp_path) -> None:
    from scripts import bench

    settings.onyx_workspace_dir = tmp_path
    server.installed.remove("onyx:pro")
    levels: list[int] = []

    def draw(_settings, _prompt, level: int = 2):
        levels.append(level)
        if level == 1:
            raise RuntimeError("рисуването не е качено")

    async def measure() -> list[dict]:
        return [await bench.measure(settings, llm, level, True, "Правила", draw) for level in LEVELS]

    rows = asyncio.run(measure())
    text = bench.table(rows)
    assert levels == [1, 2, 3, 3, 3, 3]
    assert [line.split()[0] for line in text.splitlines()[3:9]] == ["Light", "Medium", "High", "Extra", "Max", "Ultra"]
    assert "Medium: Ниво Medium още не е готово на сървъра. Отговарям с Light." in text and "Light: картинка: рисуването не е качено" in text
    assert all(row["warm"]["all"] is not None and row["page"] is not None for row in rows)
    assert not FOREIGN.search(text)


def test_speed_test_tells_when_nothing_answers(settings, server, llm) -> None:
    from scripts import bench

    server.installed[:] = []
    row = asyncio.run(bench.measure(settings, llm, get_level("basic"), False, "Правила"))
    assert row["cold"]["all"] is None and row["problems"][0] == "кратък отговор: моделът го няма на сървъра"


def test_spoken_question_is_answered_at_the_chosen_level(studio, auth_header, server) -> None:
    for level in ("basic", "ultra"):
        sound = {"file": ("speech.wav", b"RIFF0000WAVE", "audio/wav")}
        body = studio.post(f"/api/voice/converse?effort={level}", headers=auth_header, files=sound).json()
        assert body["effort"]["id"] == get_level(level).id and body["reply"]
    assert [item["model"] for item in server.talks] == ["onyx:basic", "onyx:ultra"]


def test_ultracode_tries_its_own_code_until_the_owner_decides_otherwise(studio, auth_header, server, monkeypatch) -> None:
    ran = sandbox(monkeypatch)
    server.answers, server.coder = [FIXED], [FIXED]
    ask = "Напиши функция, която събира две числа."
    assert "пуснах го в изолирана среда" in shown(events(studio, auth_header, ask, effort="ultracode")) and len(ran) == 1
    for policy in ("needs_approval", "blocked"):
        studio.app.state.permissions.set_policy("code_sandbox", policy)
        server.answers = [FIXED]
        assert "пуснах го" not in shown(events(studio, auth_header, ask, effort="ultracode"))
    assert len(ran) == 1, "изричната забрана важи и тук"
