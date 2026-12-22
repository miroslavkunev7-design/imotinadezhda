"""Problem solving and planning: several asks in one message are split, prepared in order and answered together."""

import json
import time

import pytest
from test_stage15_chat import PAGE, Script, ask, events, shown, web  # noqa: F401

from core.auto_learn import Need
from core.cognitive.subtasks import LONGEST, Plan, PlanError, Step, _by_joiners, _merged_short, make_plan, order, run_plan, split
from core.visual_cards import validate_card

# ----------------------------------------------------------------- split


def test_two_questions_are_two_asks() -> None:
    assert split("Колко е митото за автомобили? И също колко е ДДС при внос на кола?") == [
        "Колко е митото за автомобили?",
        "Колко е ДДС при внос на кола?",
    ]


def test_numbered_list_is_split_with_its_heading() -> None:
    assert split("Виж за колата от САЩ: 1) мито 2) ДДС 3) срок за регистрация") == [
        "Виж за колата от САЩ: мито",
        "Виж за колата от САЩ: ДДС",
        "Виж за колата от САЩ: срок за регистрация",
    ]
    assert split("Имам два въпроса. 1. Колко е митото за кола от САЩ? 2. Какви документи трябват за регистрация?") == [
        "Имам два въпроса. Колко е митото за кола от САЩ?",
        "Какви документи трябват за регистрация?",
    ]


def test_bullets_and_connectors_split_too() -> None:
    assert split("Направи:\n- сметка за внос на кола от САЩ за 12 000 $\n- план за продажба на апартамент в Габрово") == [
        "Направи: сметка за внос на кола от САЩ за 12 000 $",
        "Направи: план за продажба на апартамент в Габрово",
    ]
    assert split("Провери митото за кола от САЩ и също кажи какви документи трябват.") == [
        "Провери митото за кола от САЩ",
        "Кажи какви документи трябват.",
    ]


def test_one_question_stays_one_ask() -> None:
    assert split("Колко е митото за автомобили?") == ["Колко е митото за автомобили?"]
    assert split("Колко е митото и ДДС-то за кола от САЩ?") == ["Колко е митото и ДДС-то за кола от САЩ?"]
    assert split("Кола от Германия за 25.000 € крайна цена") == ["Кола от Германия за 25.000 € крайна цена"]
    assert split("") == []


def test_short_follow_up_and_lead_in_stay_with_their_question() -> None:
    assert split("Здрасти, как си? А ти?") == ["Здрасти, как си? А ти?"]
    assert split("Колко е митото? Ще я карам в Габрово.") == ["Колко е митото? Ще я карам в Габрово."]
    assert split("Имам кола от САЩ. Колко е митото? Какъв е срокът за регистрация?") == [
        "Имам кола от САЩ. Колко е митото?",
        "Какъв е срокът за регистрация?",
    ]


def test_tag_question_is_not_an_ask_of_its_own() -> None:
    assert split("Нали така? Това е, което имам предвид. Какво мислиш за цената?") == [
        "Нали така? Това е, което имам предвид. Какво мислиш за цената?"
    ]
    assert split("Хубава е, нали така? Колко е митото за кола от САЩ?") == ["Хубава е, нали така? Колко е митото за кола от САЩ?"]
    assert split("Колко е митото за кола от САЩ? Така ли е и за ДДС-то?") == ["Колко е митото за кола от САЩ? Така ли е и за ДДС-то?"]
    assert len(split("Колко е митото за кола от САЩ? Нали така се смята и ДДС-то при внос?")) == 2, "с достатъчно думи е въпрос"


def test_too_many_parts_are_bounded() -> None:
    parts = split(" ".join(f"{index}) Колко струва етап {index} на ремонта?" for index in range(1, 9)))
    assert len(parts) == 5 and "етап 8" in parts[-1]


def test_a_very_long_message_is_returned_whole_at_once() -> None:
    # Мерено преди поправката: x1000 = 1.2 s, x2000 = 4.6 s, x4000 = 14 s; „виж това и също“ x500 = 0.35 s.
    for text, count in (("Колко струва? ", 1000), ("Колко струва? ", 2000), ("Колко струва? ", 4000), ("виж това и също ", 500)):
        message = text * count
        assert len(message) > LONGEST
        started = time.perf_counter()
        assert split(message) == [message.strip()]
        assert time.perf_counter() - started < 0.2, "над лимита съобщението се връща цяло, без да се разглобява"


def test_split_is_linear_in_the_text() -> None:
    # Малко под лимита: старият квадратичен вариант отнемаше секунди за такива съобщения.
    for text in ("Колко струва? " * 280, "виж това и също " * 240):
        assert len(text) <= LONGEST
        started = time.perf_counter()
        assert len(split(text)) == 1
        assert time.perf_counter() - started < 0.2
    started = time.perf_counter()
    assert _merged_short(["Колко струва?"] * 4000) == [" ".join(["Колко струва?"] * 4000)]
    assert time.perf_counter() - started < 0.2, "_merged_short не бива да стеми растящото сливане наново"
    started = time.perf_counter()
    assert _by_joiners("виж това и също " * 2000) == [("виж това и също " * 2000).strip()]
    assert time.perf_counter() - started < 0.2, "_by_joiners не бива да стеми целия ляв и десен край за всяка връзка"


def test_linear_split_cuts_exactly_as_before() -> None:
    assert _by_joiners("Провери митото за кола от САЩ и също кажи какви документи трябват.") == [
        "Провери митото за кола от САЩ",
        "кажи какви документи трябват.",
    ]
    assert _by_joiners("Виж и също това.") == ["Виж и също това."], "страна с една дума не се реже"
    assert _by_joiners("Виж за митото и също за ДДС-то и също кажи срока за регистрация.") == [
        "Виж за митото и също за ДДС-то",
        "кажи срока за регистрация.",
    ], "дясна страна с една дума не реже, но остава в лявата за следващата връзка"
    assert _merged_short(["Кола?", "Кола?", "Кола?"]) == ["Кола? Кола? Кола?"], "една и съща дума три пъти е едно стъбло"
    assert _merged_short(["Здрасти, как си?", "А ти?"]) == ["Здрасти, как си? А ти?"]
    assert _merged_short(["А ти?", "Колко е митото за кола?"]) == ["А ти? Колко е митото за кола?"]


# ----------------------------------------------------------------- order


def test_order_follows_dependencies_and_keeps_ties_as_given() -> None:
    assert order([{"id": "a"}, {"id": "b", "after": ["a"]}, {"id": "c", "after": "b"}]) == ["a", "b", "c"]
    assert order([{"id": "b", "after": ["a"]}, {"id": "a"}, {"id": "c"}]) == ["a", "b", "c"]
    assert order([]) == []


def test_order_refuses_cycles_and_unknown_steps_in_bulgarian() -> None:
    with pytest.raises(PlanError, match="в кръг"):
        order([{"id": "a", "after": ["b"]}, {"id": "b", "after": ["a"]}])
    with pytest.raises(PlanError, match="непозната стъпка „x“"):
        order([{"id": "a", "after": ["x"]}])
    with pytest.raises(PlanError, match="два пъти"):
        order([{"id": "a"}, {"id": "a"}])


# ----------------------------------------------------------------- plan


def test_plan_tracks_status_and_result_of_every_part() -> None:
    plan = make_plan("Колко е митото за автомобили? И също колко е ДДС при внос на кола?")
    assert plan and plan.as_dict()["statuses"] == ["pending", "pending"]
    assert make_plan("Колко е митото за автомобили?") is None
    first, second = plan.ordered()
    plan.start(first)
    assert plan.progress(first) == "Част 1 от 2: Колко е митото за автомобили?"
    plan.finish(first, "проучено: customs.bg")
    plan.fail(second, "подготовката не успя")
    assert plan.finished and plan.as_dict() == {
        "ids": ["part-1", "part-2"],
        "texts": ["Колко е митото за автомобили?", "Колко е ДДС при внос на кола?"],
        "statuses": ["done", "failed"],
        "results": ["проучено: customs.bg", "подготовката не успя"],
    }
    card = validate_card(plan.as_card())
    assert [task["done"] for task in card["stages"][0]["subtasks"]] == [True, False]
    assert "(не се подготви)" in card["stages"][0]["subtasks"][1]["text"]
    prompt = plan.prompt()
    assert prompt.startswith("Въпросът на човека има 2 части") and "1. Колко е митото" in prompt and "не е проверено" in prompt


@pytest.mark.asyncio
async def test_run_plan_goes_on_after_a_failed_part() -> None:
    plan = Plan([Step(id="b", text="второ", after=("a",)), Step(id="a", text="първо")])
    assert [step.id for step in plan.ordered()] == ["a", "b"], "зависимостта подрежда, не редът на изброяване"
    seen: list[dict] = []

    async def work(text: str) -> str:
        if text == "първо":
            raise RuntimeError("мрежата падна")
        return "готово"

    shows: list[bool] = []
    await run_plan(plan, work, seen.append, shows.append)
    assert plan.as_dict()["statuses"] == ["failed", "done"]
    assert [row["status"] for row in seen] == ["Част 1 от 2: първо", "Част 2 от 2: второ"]
    assert shows == [False, False, True], "показ преди всяка част и един окончателен"
    assert plan.gathered, "и неуспешният опит е събрано нещо"
    assert not Plan([Step(id="a", text="първо"), Step(id="b", text="второ")]).gathered


def test_plan_card_is_stored_only_when_final() -> None:
    class Store:
        def __init__(self) -> None:
            self.created: list[dict] = []
            self.saved: list[dict] = []

        def create(self, payload, **_kw):
            self.created.append(payload)
            return {"id": "card-1", "payload": payload}

        def save_payload(self, card_id, payload):
            self.saved.append(payload)
            return {"id": card_id, "payload": payload}

    from core.cognitive.subtasks import PlanCard

    plan = make_plan(TWO_PARTS)
    store = Store()
    card = PlanCard(store, "conv", "agent")
    assert card.show(plan, final=False) is None and not store.created
    plan.finish(plan.steps[0], "проучено: customs.bg")
    assert card.show(plan, final=False) is None and not store.created and not store.saved
    assert card.show(plan, final=True)["id"] == "card-1"
    assert len(store.created) == 1 and not store.saved


# ----------------------------------------------------------------- through the chat

TWO_PARTS = "Колко е митото за автомобили? И също колко е ДДС при внос на кола?"


def test_two_part_message_is_researched_part_by_part_and_answered_once(client, auth_header, web, monkeypatch) -> None:
    script = Script(client.app.state.llm, monkeypatch, "1. Митото е 10% (customs.bg).\n2. ДДС се дължи при вноса по общите правила.")
    rows = events(client, auth_header, TWO_PARTS)
    assert shown(rows) == "1. Митото е 10% (customs.bg).\n2. ДДС се дължи при вноса по общите правила."
    searches = [query for kind, query, _agent in web if kind == "search"]
    assert searches == ["Колко е митото за автомобили", "Колко е ДДС при внос на кола"]
    statuses = [row["status"] for row in rows if "status" in row]
    assert "Част 1 от 2: Колко е митото за автомобили?" in statuses and "Част 2 от 2: Колко е ДДС при внос на кола?" in statuses
    plan = [row["plan"] for row in rows if "plan" in row][-1]
    assert plan["ids"] == ["part-1", "part-2"] and plan["statuses"] == ["done", "done"]
    assert plan["results"] == ["проучено: customs.bg", "проучено: customs.bg"]
    assert len(script.prompts) == 1, "една сметка на модела за всички части"
    prompt = "\n".join(item["content"] for item in script.prompts[0])
    assert "Въпросът на човека има 2 части" in prompt and "2. Колко е ДДС при внос на кола? (проучено: customs.bg)" in prompt
    assert next(row for row in rows if "sources" in row)["sources"][0]["url"] == PAGE["url"]
    card = [row["visual_card"] for row in rows if "visual_card" in row][-1]
    assert card["payload"]["type"] == "plan_accordion"
    assert [task["done"] for task in card["payload"]["stages"][0]["subtasks"]] == [True, True]
    stored = client.get("/api/visual-cards", headers=auth_header, params={"conversation_id": rows[0]["session_id"]}).json()["cards"]
    assert [row["id"] for row in stored] == [card["id"]]


def test_plan_card_is_one_write_at_the_end(client, auth_header, web, monkeypatch) -> None:
    store = client.app.state.engine.tools.visual_cards
    writes: list[str] = []
    create, save = store.create, store.save_payload
    monkeypatch.setattr(store, "create", lambda *args, **kw: (writes.append("create"), create(*args, **kw))[1])
    monkeypatch.setattr(store, "save_payload", lambda *args, **kw: (writes.append("save"), save(*args, **kw))[1])
    Script(client.app.state.llm, monkeypatch, "1. Мито 10%. 2. ДДС по общите правила.")
    rows = events(client, auth_header, TWO_PARTS)
    assert writes == ["create"], "една карта накрая, не запис преди всяка част"
    cards = [row["visual_card"] for row in rows if "visual_card" in row]
    assert len(cards) == 1 and [task["done"] for task in cards[0]["payload"]["stages"][0]["subtasks"]] == [True, True]
    assert len([row for row in rows if "plan" in row]) == 3, "събитието за напредъка остава преди всяка част и накрая"


def test_plain_answer_carries_the_plan(client, auth_header, web, monkeypatch) -> None:
    Script(client.app.state.llm, monkeypatch, "Готово за двете части.")
    body = ask(client, auth_header, TWO_PARTS)
    assert body["plan"]["statuses"] == ["done", "done"] and body["plan"]["texts"][1] == "Колко е ДДС при внос на кола?"
    assert body["visual_card"]["payload"]["type"] == "plan_accordion"
    assert body["route"] == "plan" and body["reply"] == "Готово за двете части."


def test_explicit_deep_request_keeps_the_deep_loop_after_the_plan(client, auth_header, web, monkeypatch) -> None:
    script = Script(client.app.state.llm, monkeypatch, "План: двете части.", "Чернова.", "1. Мито 10%. 2. ДДС по общите правила.")
    body = ask(client, auth_header, TWO_PARTS, depth="deep")
    assert body["reply"] == "1. Мито 10%. 2. ДДС по общите правила." and body["plan"]["statuses"] == ["done", "done"]
    assert len(script.prompts) == 3 and "Въпросът на човека има 2 части" in "\n".join(item["content"] for item in script.prompts[0])


def test_two_question_marks_alone_are_answered_in_one_write(client, auth_header, web, monkeypatch) -> None:
    script = Script(client.app.state.llm, monkeypatch, "1. Мито 10%. 2. ДДС по общите правила.")
    body = ask(client, auth_header, TWO_PARTS)
    assert body["route"] == "plan" and len(script.prompts) == 1, "дълбокият път само заради двата въпроса е самото разделяне"


def test_deep_keyword_with_two_asks_keeps_the_deep_loop(client, auth_header, web, monkeypatch) -> None:
    script = Script(client.app.state.llm, monkeypatch, "План.", "Чернова.", "1. Анализ. 2. Стратегия.")
    body = ask(client, auth_header, "Направи анализ: колко е митото за автомобили? И също колко е ДДС при внос на кола?")
    assert body["plan"]["statuses"] == ["done", "done"]
    assert len(script.prompts) == 3, "ключовата дума за дълбок анализ запазва пълния цикъл план/чернова/отговор"
    assert body["reply"] == "1. Анализ. 2. Стратегия."
    script = Script(client.app.state.llm, monkeypatch, "План.", "Чернова.", "Дълго.")
    long_two = TWO_PARTS + " Контекст: " + "колата е от Германия, купена миналата година, с пълна история. " * 4
    body = ask(client, auth_header, long_two)
    assert "plan" in body and len(script.prompts) == 3, "дългото съобщение също не се сваля до едно писане"


def test_failed_part_is_marked_and_the_answer_still_comes(client, auth_header, web, monkeypatch) -> None:
    engine = client.app.state.engine
    research = engine._research

    async def shaky(turn, query, emit):
        if "ДДС" in query:
            raise RuntimeError("търсачката падна")
        return await research(turn, query, emit)

    monkeypatch.setattr(engine, "_research", shaky)
    script = Script(client.app.state.llm, monkeypatch, "1. Митото е 10%. 2. За ДДС не мога да потвърдя сега.")
    body = ask(client, auth_header, TWO_PARTS)
    assert body["plan"]["statuses"] == ["done", "failed"]
    assert body["reply"].startswith("1. Митото е 10%")
    prompt = "\n".join(item["content"] for item in script.prompts[0])
    assert "подготовката на тази част не успя: отговори само с това, което знаеш сигурно" in prompt


def test_calculator_part_and_researched_part_in_one_message(client, auth_header, web, monkeypatch) -> None:
    Script(client.app.state.llm, monkeypatch, "Ето сметката и срока.")
    body = ask(client, auth_header, "Колко ще ми излезе BMW X5 от САЩ за 12 000 $? И какъв е срокът за регистрация?")
    assert body["tools_used"] == ["calculate_car_import"]
    assert body["plan"]["results"][0] == "готова сметка от калкулатора за внос"
    assert body["plan"]["statuses"] == ["done", "done"]
    assert [query for kind, query, _agent in web if kind == "search"] == ["Какъв е срокът за регистрация"]


@pytest.mark.parametrize(
    "message",
    [
        "Как се казваш? Откъде си? Колко си голям? Какво обичаш? Имаш ли приятели? Къде живееш?",
        "Искам да купя кола и също да я регистрирам в Габрово.",
    ],
)
def test_chit_chat_that_only_looks_like_several_asks_leaves_everything_as_before(client, auth_header, web, monkeypatch, message) -> None:
    assert len(split(message)) == 2, "разделянето само по себе си го дели на части"
    script = Script(client.app.state.llm, monkeypatch, "Добре.")
    rows = events(client, auth_header, message)
    body = ask(client, auth_header, message)
    assert "plan" not in body and body.get("route") != "plan" and "visual_card" not in body
    assert not any("visual_card" in row for row in rows)
    for prompts in script.prompts:
        blob = "\n".join(item["content"] for item in prompts)
        assert "Въпросът на човека има" not in blob and "отговори на всяка с нейния номер" not in blob
    assert not [row for row in web if row[0] == "search"], "нищо не се проучва за бъбрене"
    stored = client.get("/api/visual-cards", headers=auth_header, params={"conversation_id": rows[0]["session_id"]}).json()["cards"]
    assert stored == [], "няма карта под Карти/Планове за бъбрене"


def test_abandoned_split_still_runs_the_whole_message_research(client, auth_header, web, monkeypatch) -> None:
    message = "Как се казваш? Откъде си? Колко си голям? Какво обичаш? Имаш ли приятели? Къде живееш?"

    def only_whole(text, hits=None, previous=""):
        return Need("цени на имоти в Габрово", "точен факт за проверка") if text == message else None

    monkeypatch.setattr("core.cognitive.turn.research_need", only_whole)
    Script(client.app.state.llm, monkeypatch, "Цените са според customs.bg.")
    body = ask(client, auth_header, message)
    assert [query for kind, query, _agent in web if kind == "search"] == ["цени на имоти в Габрово"]
    assert "plan" not in body and body["sources"][0]["url"] == PAGE["url"]


def test_single_question_path_is_untouched(client, auth_header, web, monkeypatch) -> None:
    Script(client.app.state.llm, monkeypatch, "Митото е 10% (customs.bg).")
    rows = events(client, auth_header, "Колко е митото за автомобили?")
    assert "plan" not in json.dumps(rows, ensure_ascii=False) and not any("visual_card" in row for row in rows)
    assert len([row for row in web if row[0] == "search"]) == 1
    assert shown(rows) == "Митото е 10% (customs.bg)."
