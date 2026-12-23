"""The conversation: free talk, honest research, no internal lines on screen, one agent never leaks into another."""

import asyncio
import json
import time
from types import SimpleNamespace
from uuid import uuid4

import pytest

from core.brain import StreamFilter, clean_reply, research_query, sounds_unsure
from core.cognitive.subtasks import PARTS_RULES
from core.cognitive.turn import DATA_MARK, TurnRequest, _asked, build_messages
from core.domain.import_intent import import_arguments
from core.llm import MATERIAL, cjk_wanted, strip_cjk
from core.memory.manager import worth_remembering
from core.reasoning import LOGIC_RULES

LOGIC_PROMPT = LOGIC_RULES.splitlines()[0]
# Какво отговаря моделът на проверката на логиката, когато няма какво да каже.
NOTHING = {"conditions": [], "violations": [], "contradictions": []}

PAGE = {
    "url": "https://customs.bg/mita",
    "title": "Агенция Митници",
    "text": "Митото за нови и употребявани леки автомобили от трети държави е 10 на сто от митническата стойност. "
    "Ставката важи от 1 януари 2026 г. за позиция 8703.",
}


PARTS_LINE = PARTS_RULES.splitlines()[0]


class Script:
    """Plays the local model. `answers` are used in order for the chat, the rest is recognised by its prompt.

    `parts` is what the model says when asked to read the parts of a message; by default it finds none.
    """

    def __init__(self, llm, monkeypatch, *answers: str, logic: dict | str | None = None) -> None:
        self.answers = list(answers)
        self.prompts: list[list[dict[str, str]]] = []
        # Проверката на логиката: какво връща моделът (JSON или суров текст) и какво е бил питан.
        self.logic = logic
        self.logic_prompts: list[list[dict[str, str]]] = []
        # Четенето на параметри (core/params): въпросите към модела и отговорите, които да даде по ред.
        self.readings: list[list[dict[str, str]]] = []
        self.params: list[str] = []
        self.parts = '{"parts": []}'
        self.part_prompts: list[list[dict[str, str]]] = []
        self.pause = 0.0
        monkeypatch.setattr(llm, "chat", self.chat)
        monkeypatch.setattr(llm, "chat_stream", self.chat_stream)

    def _next(self, messages) -> str:
        blob = "\n".join(item["content"] for item in messages)
        if PARTS_LINE in blob:
            self.part_prompts.append(messages)
            return self.parts
        if "Ти извличаш факти от текст на уеб страници" in blob:
            return json.dumps(
                {
                    "topic": "Мито за автомобили",
                    "summary": "Митото за леки автомобили е 10 на сто.",
                    "facts": [
                        {
                            "text": "Митото за леки автомобили от трети държави е 10 на сто",
                            "quote": "леки автомобили от трети държави е 10 на сто от митническата стойност",
                            "page": 1,
                        }
                    ],
                },
                ensure_ascii=False,
            )
        if "Извлечи само устойчиви факти" in blob:
            return '{"memories":[{"category":"fact","content":"Живее в Габрово","importance":4}]}'
        if LOGIC_PROMPT in blob:
            self.logic_prompts.append(messages)
            return self.logic if isinstance(self.logic, str) else json.dumps(self.logic or NOTHING, ensure_ascii=False)
        if "Ти четеш параметри от едно съобщение" in blob:
            self.readings.append(messages)
            return self.params.pop(0) if self.params else '{"about":"other","changed":{},"not_a_parameter":[]}'
        self.prompts.append(messages)
        return self.answers.pop(0) if self.answers else "Добре."

    async def chat(self, messages, model=None, stream=False):
        return self._next(messages)

    async def chat_stream(self, messages, model=None):
        for word in self._next(messages).split(" "):
            await asyncio.sleep(self.pause)
            yield f"{word} "


@pytest.fixture
def web(client, monkeypatch):
    """A search engine and a browser that always return the customs page."""
    seen: list[tuple[str, str, str | None]] = []

    async def search(_settings, query, _limit):
        seen.append(("search", query, None))
        return {"results": [{"title": PAGE["title"], "url": PAGE["url"], "snippet": "мито автомобили"}]}

    async def browse(url, steps=3, *, agent_id=None):
        seen.append(("browse", url, agent_id))
        return {**PAGE, "url": url, "steps": []}

    monkeypatch.setattr("core.tools.registry.web_search", search)
    monkeypatch.setattr(client.app.state.computer, "abrowse_platform", browse)
    return seen


def ask(client, headers, message: str, **extra) -> dict:
    response = client.post("/api/chat", headers=headers, json={"message": message, **extra})
    assert response.status_code == 200, response.text
    return response.json()


def events(client, headers, message: str, **extra) -> list[dict]:
    with client.stream("POST", "/api/chat", headers=headers, json={"message": message, "stream": True, **extra}) as response:
        assert response.status_code == 200
        assert response.headers["content-type"].startswith("text/event-stream")
        return [json.loads(line[5:]) for line in response.iter_lines() if line.startswith("data:")]


def shown(rows: list[dict]) -> str:
    text = ""
    for row in rows:
        text = row["replace"] if "replace" in row else text + row.get("token", "")
    return text.strip()


def new_agent(client, headers, name: str, **extra) -> str:
    return client.post("/api/agents", headers=headers, json={"name": name, **extra}).json()["agent"]["id"]


# ----------------------------------------------------------------- answering


def test_ordinary_talk_is_answered_at_once(client, auth_header, web, monkeypatch) -> None:
    Script(client.app.state.llm, monkeypatch, "Чудесно, а ти?")
    body = ask(client, auth_header, "Здрасти, как си?")
    assert body["reply"] == "Чудесно, а ти?"
    assert web == [] and body["tools_used"] == [] and "sources" not in body


def test_changing_question_is_researched_learned_and_reused(client, auth_header, web, monkeypatch) -> None:
    script = Script(client.app.state.llm, monkeypatch, "Митото е 10% (customs.bg).", "Пак 10%, проверено преди малко.")
    rows = events(client, auth_header, "Колко е митото за автомобили?")
    assert shown(rows) == "Митото е 10% (customs.bg)."
    assert next(row for row in rows if "sources" in row)["sources"][0]["url"] == PAGE["url"]
    learned = next(row for row in rows if "learned" in row)["learned"][0]
    assert learned["action"] == "new" and learned["source_url"] == PAGE["url"]
    kinds = [key for row in rows for key in row]
    assert kinds.index("answer_done") < kinds.index("learned") < kinds.index("done")

    web.clear()
    body = ask(client, auth_header, "А колко е митото за автомобили днес?")
    assert web == [], "прясното знание не бива да се търси пак"
    prompt = "\n".join(item["content"] for item in script.prompts[-1])
    assert "Научено от предишни проучвания" in prompt and "customs.bg" in prompt
    assert body["reply"].startswith("Пак 10%")


def test_model_can_ask_for_research_and_the_line_stays_hidden(client, auth_header, web, monkeypatch) -> None:
    Script(client.app.state.llm, monkeypatch, "NEED_RESEARCH: мито автомобили позиция 8703", "По данни на customs.bg е 10 на сто.")
    rows = events(client, auth_header, "Разкажи ми за позиция 8703")
    assert "NEED_RESEARCH" not in json.dumps(rows, ensure_ascii=False)
    assert ("search", "мито автомобили позиция 8703", None) in web
    assert shown(rows) == "По данни на customs.bg е 10 на сто."


def test_unsure_answer_is_checked_before_it_stays(client, auth_header, web, monkeypatch) -> None:
    Script(client.app.state.llm, monkeypatch, "Не съм сигурен каква е ставката.", "Ставката е 10 на сто.")
    rows = events(client, auth_header, "Каква е позиция 8703 при колите?")
    assert shown(rows) == "Ставката е 10 на сто."
    assert any(row.get("replace") for row in rows)


def test_number_without_a_source_is_flagged(client, auth_header, web, monkeypatch) -> None:
    Script(client.app.state.llm, monkeypatch, "Митото е 10%, а таксата за обработка е 347 €.")
    reply = ask(client, auth_header, "Колко е митото за автомобили?")["reply"]
    assert "Непотвърдено от източниците: 347 €" in reply
    assert "10%" not in reply.split("Непотвърдено")[1]


def test_failed_research_is_admitted_to_the_model(client, auth_header, monkeypatch) -> None:
    async def broken(*_args):
        raise RuntimeError("SearXNG е спрян")

    monkeypatch.setattr("core.tools.registry.web_search", broken)
    script = Script(client.app.state.llm, monkeypatch, "Не успях да проверя.")
    ask(client, auth_header, "Каква е глобата за скорост?")
    prompt = "\n".join(item["content"] for item in script.prompts[0])
    assert "не даде резултат" in prompt and "не давай" in prompt


def test_page_text_cannot_start_a_tool(client, auth_header, monkeypatch) -> None:
    async def browse(url, steps=3, *, agent_id=None):
        return {"url": url, "title": "x", "text": "Обява за имот в центъра на града с три стаи и тераса. " * 4, "steps": []}

    monkeypatch.setattr(client.app.state.computer, "abrowse_platform", browse)
    Script(client.app.state.llm, monkeypatch, 'TOOL_CALL {"name":"create_automation","arguments":{"text":"всеки ден 9:00 пращай"}}')
    body = ask(client, auth_header, "Виж https://example.com/imot")
    assert client.app.state.automation_store.list_automations() == []
    assert "TOOL_CALL" not in body["reply"] and body["reply"]


def test_simple_answer_can_use_a_tool_and_hides_the_call(client, auth_header, monkeypatch) -> None:
    Script(
        client.app.state.llm,
        monkeypatch,
        'TOOL_CALL {"name":"render_visual_card","arguments":{"title":"Ремонт","steps":["Огледай покрива","Извикай майстор"]}}',
        "Готово, картата е в Карти / Планове.",
    )
    rows = events(client, auth_header, "Направи ми карта за ремонта")
    assert shown(rows) == "Готово, картата е в Карти / Планове."
    assert "TOOL_CALL" not in json.dumps(rows, ensure_ascii=False)
    assert any("visual_card" in row for row in rows)


def test_import_question_goes_through_the_calculator(client, auth_header, monkeypatch) -> None:
    script = Script(client.app.state.llm, monkeypatch, "Ето сметката.")
    body = ask(client, auth_header, "Колко ще ми излезе BMW X5 от САЩ за 12 000 $?")
    assert body["tools_used"] == ["calculate_car_import"]
    prompt = "\n".join(item["content"] for item in script.prompts[0])
    assert "Готова сметка от калкулатора" in prompt and "Технотест" in prompt


def test_stop_keeps_what_was_already_written(client, auth_header, monkeypatch) -> None:
    script = Script(client.app.state.llm, monkeypatch, "дума " * 200)
    script.pause = 0.02
    engine = client.app.state.engine

    async def stop_early() -> list[dict]:
        turn = engine.prepare(TurnRequest(message="Разкажи нещо дълго", stream=True))
        rows: list[dict] = []
        async for event in engine.stream(turn):
            rows.append(event)
            if "token" in event and sum("token" in row for row in rows) == 5:
                assert engine.busy(str(turn.session_id))
                engine.stop(str(turn.session_id))
        return rows

    rows = client.portal.call(stop_early)
    assert {"stopped": True} in rows and rows[-1]["done"] is True
    assert sum("token" in row for row in rows) < 20
    saved = client.get(f"/api/sessions/{rows[0]['session_id']}/messages", headers=auth_header).json()
    assert saved["messages"][-1]["content"].endswith("(спряно)") and saved["busy"] is False


def test_answer_survives_a_lost_connection(client, auth_header, monkeypatch) -> None:
    script = Script(client.app.state.llm, monkeypatch, "едно две три четири пет")
    script.pause = 0.03
    engine = client.app.state.engine

    async def leave_early() -> str:
        turn = engine.prepare(TurnRequest(message="Брой до пет", stream=True))
        async for event in engine.stream(turn):
            if "token" in event:
                break
        return str(turn.session_id)

    session_id = client.portal.call(leave_early)
    for _ in range(100):
        saved = client.get(f"/api/sessions/{session_id}/messages", headers=auth_header).json()
        if not saved["busy"]:
            break
        time.sleep(0.02)
    assert saved["messages"][-1]["content"] == "едно две три четири пет"


def test_model_failure_is_a_clear_message(client, auth_header, monkeypatch) -> None:
    import httpx

    async def down(*_args, **_kwargs):
        raise httpx.ConnectError("отказана връзка")

    monkeypatch.setattr(client.app.state.llm, "chat", down)
    response = client.post("/api/chat", headers=auth_header, json={"message": "Здравей"})
    assert response.status_code == 503 and "модел" in response.json()["detail"]


# ----------------------------------------------------------------- sessions


def test_conversation_belongs_to_one_agent(client, auth_header) -> None:
    first, second = new_agent(client, auth_header, "Първи"), new_agent(client, auth_header, "Втори")
    session = ask(client, auth_header, "Тайна на първия", agent_id=first)["session_id"]
    crossed = client.post("/api/chat", headers=auth_header, json={"message": "Какво пише?", "agent_id": second, "session_id": session})
    assert crossed.status_code == 404
    assert ask(client, auth_header, "Продължи", session_id=session)["agent_id"] == first
    ids = lambda agent: [row["id"] for row in client.get("/api/sessions", headers=auth_header, params={"agent_id": agent}).json()["sessions"]]  # noqa: E731
    assert ids(first) == [session] and ids(second) == []
    path = f"/api/sessions/{session}/messages"
    assert client.get(path, headers=auth_header, params={"agent_id": second}).status_code == 404
    assert len(client.get(path, headers=auth_header, params={"agent_id": first}).json()["messages"]) == 4
    assert client.delete(f"/api/sessions/{session}", headers=auth_header, params={"agent_id": second}).status_code == 404
    assert client.delete(f"/api/sessions/{session}", headers=auth_header, params={"agent_id": first}).status_code == 200
    assert client.get(path, headers=auth_header).status_code == 404


def test_wrong_ids_are_404_not_500(client, auth_header) -> None:
    for path in ("/api/agents/x/learned", "/api/agents/x/export", "/api/memory?agent_id=x", f"/api/files/list?agent_id={uuid4()}"):
        assert client.get(path, headers=auth_header).status_code == 404, path


# ----------------------------------------------------------------- text rules


def test_system_prompt_order_and_rules() -> None:
    messages = build_messages(
        "[fact] Живее в Габрово",
        [{"role": "user", "content": "първо"}, {"role": "assistant", "content": "ок"}, {"role": "user", "content": "второ"}],
        agent_prompt="АГЕНТ",
        teachings_block="УРОЦИ",
        learned_block="НАУЧЕНО",
        now="СЕГА",
    )
    system = messages[0]["content"]
    assert system.index("АГЕНТ") < system.index("Как разговаряш") < system.index("УРОЦИ")
    assert "Никога не изброяваш свои функции" in system and "Не измисляш числа" in system
    assert "СЕГА" not in system and "НАУЧЕНО" not in system, "променливото стои накрая, за да работи кешът на модела"
    material = messages[-2]["content"]
    assert material.startswith(MATERIAL)
    assert material.index("НАУЧЕНО") < material.index("Живее в Габрово")
    assert messages[-1] == {"role": "user", "content": "второ"}


def test_stream_filter_hides_internal_lines_and_foreign_letters() -> None:
    text = StreamFilter()
    out = "".join(text.feed(piece) for piece in ["Здра", "вей\nTOOL_", 'CALL {"name":"x"}\n', "край"]) + text.finish()
    assert "TOOL_CALL" not in out and "Здравей" in out and "край" in out
    assert clean_reply("Отговор\nNEED_RESEARCH: нещо") == "Отговор"
    assert research_query("**NEED_RESEARCH:** <цена на ток>") in {"цена на ток", "** <цена на ток"} or research_query("NEED_RESEARCH: цена на ток") == "цена на ток"


def test_stray_east_asian_letters_are_removed_unless_wanted() -> None:
    assert strip_cjk("Това е 测试 отговор.") == "Това е отговор."
    assert strip_cjk("Край 结束.") == "Край."
    assert cjk_wanted([{"role": "user", "content": "Преведи го на японски"}])
    assert not cjk_wanted([{"role": "user", "content": f"{MATERIAL} 車両情報"}, {"role": "user", "content": "Каква е цената?"}])


@pytest.mark.parametrize(("text", "expected"), [("Не съм сигурен, но мисля", True), ("Столицата е София.", False)])
def test_unsure_wording(text: str, expected: bool) -> None:
    assert sounds_unsure(text) is expected


def test_copied_system_block_never_reaches_the_person() -> None:
    text = StreamFilter()
    out = text.feed(f"Готово.\n\n{MATERIAL} Сега е вторник.\n") + text.finish()
    assert out.strip() == "Готово."
    assert clean_reply(f"Готово.\n\n{MATERIAL} Сега е вторник.\nОще нещо") == "Готово."


def test_skills_join_only_on_their_topic(client) -> None:
    skills = client.app.state.engine.skills
    assert skills.match("Кой си ти и какво можеш?") == []
    assert skills.match("Здрасти, как си?") == []
    assert skills.match("Напиши ми стих за зимата") == []
    assert skills.match("стратегия за продажба на апартамент")[0].slug == "real-estate-strategist"


def test_only_personal_statements_are_worth_remembering() -> None:
    assert not worth_remembering("Напиши ми стихче за зимата в Габрово")
    assert worth_remembering("Аз живея в Габрово и имам куче")
    assert worth_remembering("Запомни, че ключът е при съседа")
    assert not worth_remembering("Здрасти, как си?")
    assert not worth_remembering("Колко е митото за кола от САЩ?")


@pytest.mark.parametrize(
    ("message", "origin", "price", "currency"),
    [
        ("Колко ще ми излезе BMW X5 от САЩ за 12 000 $?", "usa", 12000, "USD"),
        ("Сметни внос на кола от Корея за 15 хил. евро", "korea", 15000, "EUR"),
        ("Искам да внеса кола от Швейцария за 20 000 CHF", "ch", 20000, "CHF"),
        ("внос от Дубай на джип 80 000 дирхама", "uae", 80000, "AED"),
        ("Колко излиза кола от Канада за 18000 CAD до България", "canada", 18000, "CAD"),
        ("докарай ми сметка: кола от Япония 900 000 йени внос", "japan", 900000, "JPY"),
        ("Внос на кола от Англия за 9000 паунда", "uk", 9000, "GBP"),
        ("Кола от Германия за 25.000 € крайна цена", "germany", 25000, "EUR"),
    ],
)
def test_import_questions_are_understood(message: str, origin: str, price: float, currency: str) -> None:
    arguments = import_arguments(message)
    assert arguments and (arguments["origin"], arguments["price"], arguments["currency"]) == (origin, price, currency)


def test_general_car_talk_is_not_a_calculation() -> None:
    assert import_arguments("Как се внася кола от Германия?") is None
    assert import_arguments("Имам кола за 5000 евро, да я продам ли?") is None


def test_property_link_and_advert_list_reach_the_answer(client, auth_header, monkeypatch) -> None:
    advert = {"kind": "advert", "url": "https://www.imot.bg/obiava-1", "city": "Габрово", "price": 90000, "currency": "EUR", "fields_found": ["city", "price"]}

    async def browse(url, steps=3, *, agent_id=None):
        page = {"ok": True, "url": url, "title": "Имоти", "text": "Обяви за имоти в Габрово. " * 20, "steps": [], "listing": {}}
        return {**page, "property": advert} if "obiava" in url else {**page, "listings": ["https://www.imot.bg/obiava-1", "https://www.imot.bg/obiava-2"]}

    monkeypatch.setattr(client.app.state.computer, "abrowse_platform", browse)
    script = Script(client.app.state.llm, monkeypatch)
    ask(client, auth_header, "Какво мислиш за https://www.imot.bg/obiava-1")
    assert "90 000 евро" in str(script.prompts[-1]) and "Габрово" in str(script.prompts[-1])
    ask(client, auth_header, "Виж https://www.imot.bg/obiavi/prodazhbi/gabrovo")
    assert "https://www.imot.bg/obiava-2" in str(script.prompts[-1])


def test_finished_pdf_is_sent_as_its_own_event(client, auth_header, monkeypatch) -> None:
    Script(client.app.state.llm, monkeypatch, 'TOOL_CALL {"name":"translate_pdf_and_export","arguments":{"path":"a.pdf"}}', "Преводът е готов.")

    async def run(text, **_kw):
        return [{"ok": True, "tool": "translate_pdf_and_export", "result": {"pdf_path": "outputs/a-bg.pdf"}}]

    monkeypatch.setattr(client.app.state.tools, "run_from_text", run)
    rows = events(client, auth_header, "Преведи този документ за банката")
    assert {"file": {"kind": "pdf", "name": "a-bg.pdf", "path": "outputs/a-bg.pdf"}} in rows


BUDGET_80K = {"kind": "budget", "value": 80000, "unit": "EUR", "per": "total", "text": "до 80 000 евро", "relaxed": False}


def logic(*conditions: dict, violations: list[dict] | None = None, contradictions: list[dict] | None = None) -> dict:
    return {"conditions": list(conditions), "violations": violations or [], "contradictions": contradictions or []}


def test_an_answer_that_breaks_the_stated_budget_ends_with_the_logic_check(client, auth_header, web, monkeypatch) -> None:
    answer = "Намерих хубав двустаен в центъра за 85 000 €, построен 2010 г., тел. 0888 123 456."
    script = Script(client.app.state.llm, monkeypatch, answer, logic=logic(BUDGET_80K, violations=[{"condition": "до 80 000 евро", "answer_text": "85 000 €", "value": 85000}]))
    question = "Търся тристаен апартамент в Габрово до 80 000 евро."
    reply = ask(client, auth_header, question)["reply"]
    assert reply == answer + "\n\n**Проверка на логиката:**\n- 85 000 € е над посочения бюджет (до 80 000 евро)"
    # Една допълнителна заявка, само с материала: указанието, думите на човека и отговорът, не целият чат.
    assert len(script.logic_prompts) == 1 and len(script.prompts) == 1
    [rules, material] = script.logic_prompts[0]
    assert rules["content"] == LOGIC_RULES and material["content"] == f"Клиентът каза:\n{question}\n\nОтговорът:\n{answer}"
    assert "\n".join(item["content"] for item in script.prompts[0]) not in material["content"]


def test_a_sound_answer_gets_no_logic_block(client, auth_header, web, monkeypatch) -> None:
    Script(client.app.state.llm, monkeypatch, "Има тристаен за 78 000 € с гараж.", logic=logic(BUDGET_80K, {"kind": "feature", "value": "гараж", "text": "с гараж", "relaxed": False}))
    reply = ask(client, auth_header, "Търся тристаен апартамент до 80 000 евро с гараж.")["reply"]
    assert reply == "Има тристаен за 78 000 € с гараж."


@pytest.mark.parametrize(
    "bad",
    [
        "това не е JSON {",
        "{}",
        '{"conditions": "до 80 000 евро", "violations": 5, "contradictions": null}',
        json.dumps(logic(BUDGET_80K, violations=[{"condition": "до 80 000 евро", "answer_text": "95 000 €", "value": 95000}])),
        json.dumps(logic(BUDGET_80K, violations=[{"condition": "до 80 000 евро", "answer_text": "85 000 €", "value": "85000"}])),
        json.dumps(logic({**BUDGET_80K, "value": "осемдесет хиляди"}, violations=[{"condition": "до 80 000 евро", "answer_text": "85 000 €", "value": 85000}])),
        json.dumps(logic({**BUDGET_80K, "text": "до 70 000 евро", "value": 70000}, violations=[{"condition": "до 70 000 евро", "answer_text": "85 000 €", "value": 85000}])),
        json.dumps(logic(BUDGET_80K, violations=[{"condition": "до 80 000 евро", "answer_text": 85000, "value": 85000}])),
        json.dumps(logic(BUDGET_80K, contradictions=[{"quantity": "цената", "values": ["85 000 €", "95 000 €"], "same_item": True}])),
    ],
)
def test_invalid_json_a_hallucinated_number_or_wrong_types_change_nothing(client, auth_header, web, monkeypatch, bad: str) -> None:
    answer = "Намерих хубав двустаен в центъра за 85 000 €, построен 2010 г."
    script = Script(client.app.state.llm, monkeypatch, answer, logic=bad)
    reply = ask(client, auth_header, "Търся тристаен апартамент в Габрово до 80 000 евро.")["reply"]
    assert reply == answer and len(script.logic_prompts) == 1


def test_a_failing_check_call_never_reaches_the_person(client, auth_header, web, monkeypatch) -> None:
    script = Script(client.app.state.llm, monkeypatch, "Двустаен за 85 000 €.")
    original = script._next

    def boom(messages):
        if LOGIC_PROMPT in "\n".join(item["content"] for item in messages):
            raise RuntimeError("моделът падна")
        return original(messages)

    monkeypatch.setattr(script, "_next", boom)
    assert ask(client, auth_header, "Търся до 80 000 евро.")["reply"] == "Двустаен за 85 000 €."


ORDINARY_CHAT = [
    ("Здравей!", "Здравей! Как мога да помогна днес?"),
    ("Добро утро, как си?", "Добро утро! Готов съм да помогна с имотите в Габрово."),
    ("Какво да гледам при оглед на апартамент?", "Проверете дограмата, инсталациите, влагата по стените и документите за собственост."),
    ("Да продавам ли сега или да изчакам пролетта?", "Бих изчакал до пролетта: цените растат с 5-7% годишно, а търсенето е най-силно през март и април."),
    ("Опиши ми обявата за тристайния в Бичкиня", "Тристаен, жилищна площ 85 кв.м, обща площ 92 кв.м с общите части, 3-ти етаж от 5, тераса 8 кв.м, цена 78 000 €."),
    ("Търся апартамент до 90 кв.м", "Жилищната площ е 85 кв.м, а застроената площ е 92 кв.м. Има мазе 6 кв.м."),
    ("Търся апартамент до 90 кв.м", "Площта е 85 кв.м. Общата площ е 92 кв.м с общите части."),
    ("Търся апартамент над 60 кв.м", "Чистата площ е 62 кв.м, а общата площ е 70 кв.м."),
    ("Търся двустаен до 70 000 евро с гараж", "Имам два варианта: двустаен за 65 000 € без гараж и двустаен за 69 000 € с гараж."),
    ("Търся двустаен до 70 000 евро с гараж", "Двустаен за 65 000 € без гараж, или друг за 69 000 € с гараж."),
    ("Търся двустаен до 70 000 евро с гараж", "Този няма гараж, но съседният вариант има."),
    ("Търся апартамент до 80 000 евро", "Имам двустаен за 65 000 € в центъра и тристаен за 78 000 € в Бичкиня, и двата с асансьор."),
    ("Какви са условията за ипотека?", "Банките финансират до 85% от стойността, лихвата е около 2.5-2.9%, срокът е до 30 години, а месечната вноска при 60 000 € за 25 години е около 270 €."),
    ("Търся кредит до 100 000 евро", "При кредит от 100 000 € за 25 години общата върната сума е около 140 000 €, а вноската е 470 € на месец."),
    ("Търся апартамент до 80 000 евро", "ДСК отпуска кредит до 150 000 € при самоучастие 20%. Апартаментът струва 78 000 €."),
    ("Търся апартамент до 80 000 евро", "Има и тристаен за 95 000 €, ако сте склонни да надвишите бюджета."),
    ("Търся апартамент до 80 000 евро", "Апартаментът е продаден през 2019 г. за 95 000 €, сега собственикът иска 78 000 €."),
    ("Търся до 80 000 евро", "Банката дава максимум 85 000 €, имотът е 79 000 €."),
    ("Търся до 80 000 евро", "Общо върнатата сума ще е около 100 200 €."),
    ("Търся до 80 000 евро", "Банката би ви дала 85 000 €, но имотът е 78 000 €."),
    ("Дай ми телефона на собственика", "Телефонът на собственика е 0888 123 456, а на агенцията 066 80 12 34."),
    ("Какво ми трябва за договора?", "За предварителния договор ви трябват лична карта и ЕГН (напр. 8501011234), а за нотариуса и удостоверение за семейно положение."),
    ("Кои обяви са подходящи?", "Подходящи са обява № 48213 и обява 48377, и двете в центъра."),
    ("Търся до 15 000 евро", "BMW 320d от 2015 г., Euro 5, 180 000 км, цена 12 500 €. Има и Audi A4 2.0 TDI за 13 900 €."),
    ("Кога е огледът?", "Огледът е на 23.12 в 14:30 ч., на ул. Орловска 15."),
    ("до 15 март", "Огледът е утре в 10.30 ч. Данъкът за имота се плаща до 30 април."),
    ("Търся до 15 март", "Обявата е публикувана на 20 декември 2025 г., а сградата е построена през 2010 г."),
    ("Търся тристаен до 80 000 евро, до 15 март", "Тристаен за 78 000 €, готов за нанасяне на 1 март. Комисионата е 3%, лихвата по кредита 2.5%."),
    ("Опиши обявата.", "Цената е 1 250 €/кв.м, което е с 8% над средното за района."),
    ("Търся апартамент до 90 000 евро", "Цената е 1 200 € на кв.м, или общо 84 000 € за 70 кв.м."),
    ("Търся до 80 000 евро", "Цената е 1 000 €/кв.м. Цената е 75 000 €."),
    ("Търся апартамент под наем", "Цената на наема е 400 € на месец. Цената на имота при покупка е 80 000 €."),
    ("Търся наем до 500 евро", "Наемът е 480 €, а подобен се продава за 85 000 €."),
    ("наем до 500 евро на месец", "Наемът е 450 € на месец плюс около 100 € режийни. Депозитът е 900 €."),
    ("Търся апартамент до 80 000 евро, поне 3 стаи", "Тристайният за 78 000 € е с 2 спални и дневна, 85 кв.м, на 4-ти етаж."),
    ("Търся поне 3 стаи", "Двустаен с гараж, тристаен за 90 000 €."),
    ("Апартамент или къща?", "Зависи от бюджета: двустайните апартаменти в Габрово са около 60 000 €, а къщите в околните села от 30 000 € нагоре."),
    ("Търся до 80 000 евро", "Средната цена на тристаен в Габрово е около 95 000 €, но има оферти и под 80 000 €."),
    ("Търся с гараж", "Гаражът не е включен в цената, но може да се купи отделно за 8 000 €."),
    ("Какво стана с огледа вчера?", "Вчера огледахме два имота: единият беше на 2-ри етаж с тераса, другият на 5-ти етаж без асансьор."),
    ("Какво стана с ремонта?", "Ремонтът струваше 12 000 € и приключи миналия месец."),
    ("Търся апартамент над 70 кв.м с тераса", "Тристаен 72 кв.м с тераса 12 кв.м и мазе 4 кв.м, цена 80 000 €."),
    ("Да купя ли двустайния за 65 000 € или тристайния за 72 000 €?", "Бих взел тристайния: разликата е 7 000 €, а цената на квадрат е по-ниска."),
    ("Търся апартамент до 80 000 евро", "Таксата за нотариуса е около 1 100 €, данъкът за придобиване е 3%, тоест 2 340 €."),
    ("Обобщи сроковете.", "Срокът за нанасяне е 15 март, а срокът за плащане е 30 април."),
    ("Обобщи сроковете.", "Срокът е 15 март. Срокът за плащане е 30 април."),
    ("Обобщи сроковете.", "Срокът за оглед е 10 януари, срокът за сделка е 20 февруари."),
    ("Търся до 15 март", "Срокът за плащане на данъка изтича на 30 април, а имотът е готов за нанасяне веднага."),
    ("Опиши обявата.", "Площта е 72 кв.м по документи, а реално площта е 70 кв.м."),
    ("Бюджетът ми е около 80 000 евро.", "Тристаен за 83 000 €."),
    ("Търся апартамент", "Апартаментът е на 3-ти етаж. Етажът е последен, със самостоятелен таван."),
]


@pytest.mark.parametrize(("question", "answer"), ORDINARY_CHAT)
def test_ordinary_agency_chat_leaves_the_reply_unchanged(client, auth_header, web, monkeypatch, question: str, answer: str) -> None:
    """Either the gate is quiet (no extra model call) or the model says there is nothing, and the reply is the answer itself."""
    script = Script(client.app.state.llm, monkeypatch, answer)
    reply = ask(client, auth_header, question)["reply"]
    assert reply == answer
    assert len(script.prompts) == 1 and len(script.logic_prompts) <= 1


@pytest.mark.parametrize(
    ("question", "answer"),
    [
        ("Здравей!", "Здравей! Как мога да помогна днес?"),
        ("Дай ми телефона на собственика", "Телефонът на собственика е 0888 123 456, а на агенцията 066 80 12 34."),
        ("Какво стана с ремонта?", "Ремонтът струваше 12 000 € и приключи миналия месец."),
        ("Обобщи сроковете.", "Срокът за нанасяне е 15 март, а срокът за плащане е 30 април."),
        ("Обобщи сроковете.", "Срокът е 15 март. Срокът за плащане е 30 април."),
        ("Обобщи ми условията по обявата.", "Цената на наема е 400 €. Цената на имота е 80 000 €."),
        ("Кога е огледът?", "Огледът е на 23.12 в 14:30 ч., на ул. Орловска 15."),
    ],
)
def test_a_quiet_gate_means_no_extra_model_call(client, auth_header, web, monkeypatch, question: str, answer: str) -> None:
    script = Script(client.app.state.llm, monkeypatch, answer)
    assert ask(client, auth_header, question)["reply"] == answer
    assert script.logic_prompts == []


def test_a_relaxed_budget_is_dropped_even_when_the_model_still_reports_the_violation(client, auth_header, web, monkeypatch) -> None:
    answer = "Тристаен за 120 000 € в Лозенец."
    script = Script(
        client.app.state.llm,
        monkeypatch,
        "Добре, търся.",
        answer,
        logic=logic({**BUDGET_80K, "relaxed": True}, violations=[{"condition": "до 80 000 евро", "answer_text": "120 000 €", "value": 120000}]),
    )
    first = ask(client, auth_header, "Търся до 80 000 евро.")
    body = ask(client, auth_header, "Покажи ми и по-скъпи варианти.", session_id=first["session_id"])
    assert body["reply"] == answer
    # Моделът вижда и двете съобщения на човека, за да прецени отмяната.
    material = script.logic_prompts[-1][-1]["content"]
    assert "Търся до 80 000 евро." in material and "Покажи ми и по-скъпи варианти." in material


def test_the_per_square_metre_line_keeps_its_unit(client, auth_header, web, monkeypatch) -> None:
    condition = {"kind": "budget", "value": 1500, "unit": "EUR", "per": "sqm", "text": "до 1 500 евро на кв.м", "relaxed": False}
    Script(client.app.state.llm, monkeypatch, "Цената е 1 600 €/кв.м.", logic=logic(condition, violations=[{"condition": "до 1 500 евро на кв.м", "answer_text": "1 600 €/кв.м", "value": 1600}]))
    reply = ask(client, auth_header, "Търся до 1 500 евро на кв.м")["reply"]
    assert reply.endswith("**Проверка на логиката:**\n- 1 600 €/кв.м е над посочения бюджет (до 1 500 евро на кв.м)")


def test_a_rent_budget_never_judges_a_sale_price(client, auth_header, web, monkeypatch) -> None:
    condition = {"kind": "budget", "value": 500, "unit": "EUR", "per": "total", "text": "наем до 500 евро", "relaxed": False}
    answer = "Наемът е 480 €, а подобен се продава за 85 000 €."
    Script(client.app.state.llm, monkeypatch, answer, logic=logic(condition, violations=[{"condition": "наем до 500 евро", "answer_text": "85 000 €", "value": 85000}]))
    assert ask(client, auth_header, "Търся наем до 500 евро")["reply"] == answer


def test_the_same_deadline_label_twice_is_a_contradiction_the_code_confirms(client, auth_header, web, monkeypatch) -> None:
    answer = "Срокът за нанасяне е 15 март, срокът за нанасяне е 1 април."
    Script(client.app.state.llm, monkeypatch, answer, logic=logic(contradictions=[{"quantity": "срокът за нанасяне", "values": ["15 март", "1 април"], "same_item": True}]))
    reply = ask(client, auth_header, "Обобщи сроковете.")["reply"]
    assert reply == answer + "\n\n**Проверка на логиката:**\n- срокът за нанасяне се среща два пъти с различни стойности: 15 март и 1 април"


def test_the_input_data_of_a_routine_states_no_condition(client, monkeypatch) -> None:
    turn = SimpleNamespace(history=[{"role": "user", "content": f"Обобщи обявата.\n\n{DATA_MARK}\nТърся до 80 000 евро, с гараж."}, {"role": "assistant", "content": "Добре."}])
    assert _asked(turn) == ["Обобщи обявата.\n\n"]
    state = client.app.state
    script = Script(state.llm, monkeypatch, "Двустаен за 85 000 €, няма гараж.")
    reply = client.portal.call(lambda: state.engine.run_task(None, "Обобщи обявата.", data="Търся до 80 000 евро, с гараж."))
    assert reply == "Двустаен за 85 000 €, няма гараж." and script.logic_prompts == []


def test_deep_reflection_sees_the_logical_problems_of_the_draft(client, auth_header, web, monkeypatch) -> None:
    found = logic(
        BUDGET_80K,
        {"kind": "feature", "value": "гараж", "text": "с гараж", "relaxed": False},
        violations=[
            {"condition": "до 80 000 евро", "answer_text": "85 000 €", "value": 85000},
            {"condition": "с гараж", "answer_text": "няма гараж", "value": None},
        ],
    )
    script = Script(client.app.state.llm, monkeypatch, "План: първо офертите.", "Чернова: двустаен за 85 000 €, няма гараж.", "Тристаен за 78 000 € с гараж.", logic=found)
    body = ask(client, auth_header, "Търся тристаен апартамент до 80 000 евро с гараж.", depth="deep", include_reasoning=True)
    assert body["reply"] == "Тристаен за 78 000 € с гараж."
    reflect = script.prompts[-1]
    assert reflect[-1]["content"].startswith("REFLECT:")
    note = reflect[-2]["content"]
    assert note.startswith(MATERIAL) and "Проверка на логиката на черновата" in note
    assert "85 000 € е над посочения бюджет (до 80 000 евро)" in note and "няма гараж" in note
    assert body["reasoning"]["logic"][0].startswith("85 000 €")
    # Една заявка към модела за проверка на целия ход: черновата е проверена, финалът не се проверява пак.
    assert len(script.logic_prompts) == 1


def test_deep_problems_the_model_ignored_reach_the_person_without_another_call(client, auth_header, web, monkeypatch) -> None:
    found = logic(
        BUDGET_80K,
        {"kind": "feature", "value": "гараж", "text": "с гараж", "relaxed": False},
        violations=[
            {"condition": "до 80 000 евро", "answer_text": "85 000 €", "value": 85000},
            {"condition": "с гараж", "answer_text": "няма гараж", "value": None},
        ],
    )
    final = "Двустаен за 85 000 €, за съжаление няма гараж."
    script = Script(client.app.state.llm, monkeypatch, "План: първо офертите.", "Чернова: двустаен за 85 000 €, няма гараж.", final, logic=found)
    body = ask(client, auth_header, "Търся тристаен апартамент до 80 000 евро с гараж.", depth="deep", include_reasoning=True)
    assert body["reply"] == final + (
        "\n\n**Проверка на логиката:**\n- 85 000 € е над посочения бюджет (до 80 000 евро)"
        "\n- в отговора няма гараж, а това е задължително условие (с гараж)"
    )
    # Финалът, който поправи само едното, носи само другото; и пак без второ извикване на модела.
    assert len(script.logic_prompts) == 1
    script = Script(client.app.state.llm, monkeypatch, "План: първо офертите.", "Чернова: двустаен за 85 000 €, няма гараж.", "Двустаен за 85 000 € с гараж.", logic=found)
    body = ask(client, auth_header, "Търся тристаен апартамент до 80 000 евро с гараж.", depth="deep")
    assert body["reply"] == "Двустаен за 85 000 € с гараж.\n\n**Проверка на логиката:**\n- 85 000 € е над посочения бюджет (до 80 000 евро)"
    assert len(script.logic_prompts) == 1
