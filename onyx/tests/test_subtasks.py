"""Problem solving and planning: the gate, the model's JSON checked by code, the ordered plan, and silence everywhere else."""

import asyncio
import json
import time

import pytest
from test_stage15_chat import PAGE, PARTS_LINE, Script, ask, events, new_agent, shown, web  # noqa: F401

from core.auto_learn import AutoLearner, Need, courtesy_only
from core.cognitive.subtasks import (
    KINDS,
    MOST_PARTS,
    PART_CHARS,
    PART_TOKENS,
    PARTS_RULES,
    PARTS_SCHEMA,
    SHORTEST_PART,
    Plan,
    PlanError,
    Step,
    gate,
    grounded_parts,
    is_fragment,
    make_plan,
    material,
    order,
    plain_parts,
    read_parts,
    run_plan,
    small_talk,
    standalone,
    with_context,
    worth_checking,
)
from core.cognitive.turn import TurnRequest
from core.domain.calc_intent import CALC_PROMPT
from core.visual_cards import validate_card

CALC_LINE = CALC_PROMPT.splitlines()[0]
TWO_PARTS = "Колко е митото за автомобили? И също колко е ДДС при внос на кола?"


def parts_json(*items: tuple[str, str | None]) -> str:
    """What the model answers when it reads the parts: (text, kind) pairs."""
    return json.dumps({"parts": [{"text": text, "kind": kind} for text, kind in items]}, ensure_ascii=False)


# Само моделът може да раздели това: молба и въпрос в едно изречение, без втора въпросителна.
ORDERS = "Провери митото за кола от САЩ и също какви документи трябват за КАТ."
ORDERS_PARTS = ("Провери митото за кола от САЩ", "какви документи трябват за КАТ.")
TWO_PARTS_JSON = parts_json(("Колко е митото за автомобили?", "question"), ("колко е ДДС при внос на кола?", "question"))


ORDERS_JSON = parts_json((ORDERS_PARTS[0], "task"), (ORDERS_PARTS[1], "question"))


class Reader:
    """A model that answers the parts prompt with one fixed text, or fails."""

    def __init__(self, answer: str | Exception) -> None:
        self.answer = answer
        self.calls: list[tuple[list[dict[str, str]], str | None, object, dict | None]] = []

    async def chat(self, messages, model=None, stream=False, response_format=None, options=None):
        self.calls.append((messages, model, response_format, options))
        if isinstance(self.answer, Exception):
            raise self.answer
        return self.answer


# ----------------------------------------------------------------- the gate


def test_gate_fires_on_two_question_marks_a_list_or_a_joiner() -> None:
    assert gate(TWO_PARTS)
    assert gate("Виж за колата от САЩ:\n1. митото\n2. ДДС-то\n3. срока за регистрация")
    assert gate("Направи:\n- сметка за внос на кола от САЩ за 12 000 $\n- план за продажба на апартамент")
    assert gate("Провери митото за кола от САЩ и също кажи какви документи трябват.")
    assert gate("Първо виж цената на кв.м в Габрово, второ напиши обява за двустайния.")
    assert gate("Напиши обява за двустайния. Освен това провери цената на кв.м в Габрово.")


def test_gate_stays_quiet_for_one_ask_short_chat_and_numbers_in_text() -> None:
    assert not gate("Колко е митото за автомобили?")
    assert not gate("Колко е митото? ДДС?"), "под четиридесет знака няма две молби за разделяне"
    assert not gate("Етаж 1. Цена 85 000 €. Етаж 2. Цена 90 000 €. Кой да взема?"), "номер след дума не е списък"
    assert not gate("Срещата е на 15.03.2026 в 10:30. Обади ми се в 17.30 или в 9.30 утре.")
    assert not gate("Клиентът кара BMW 320d, Euro 5, 2012 г. Иска да я продаде преди да купи апартамента.")
    assert not gate("1) мито") and not gate("") and not gate("   ")
    # Самотна цифра или глагол като „струва“ не отварят вратата: всяко отваряне струва едно четене от модела.
    assert not gate("Апартаментът е на етаж 3, има 2 тераси и 1 гараж, а изгледът е към Балкана и центъра.")
    assert not gate("Апартаментът струва 85 000 евро, а гаражът струва още 10 000 евро според собственика.")
    assert not gate("Колко струва апартаментът на улица Опълченска 5 в Габрово според последната оценка?")


def test_gate_does_not_count_an_alternative_a_confirmation_or_a_two_word_question() -> None:
    assert not gate("Какво мислиш, да намаля ли цената на двустайния? Или да изчакам още месец?")
    assert not gate("Цената на двустайния в центъра е 85 000 €? Нали така беше?")
    assert not gate("Здравей! Как си? Колко жители има Плевен според последното преброяване?")
    assert not gate("Колко е комисионата за двустайния в центъра??")
    # Кратък въпрос с „а“ или „и“ добавя молба, а точката в „гр.“ не е край на изречение.
    assert gate("Колко е митото за кола от САЩ за частно лице? А ДДС-то?")
    assert gate("Колко е таксата при нотариуса за имот на стойност 85 000 €? А общинската такса?")
    assert gate("Колко струва имот в гр. Габрово? Какъв е данъкът за имот в кв. Младост?")


def test_gate_and_grounding_pass_a_50_kb_message_fast() -> None:
    for text in ("Колко струва? " * 3600, "Цената е 85 000 € и също гаражът е 10 000 €. " * 1100, "Описание на имота без знаци. " * 1800):
        assert len(text.encode("utf-8")) >= 50_000
        started = time.perf_counter()
        gate(text)
        assert time.perf_counter() - started < 0.2, text[:30]
    text = "Колко струва? " * 3600 + "Какъв е срокът за регистрация?"
    parsed = json.loads(parts_json(("Колко струва?", "question"), ("Какъв е срокът за регистрация?", "question")))
    started = time.perf_counter()
    assert material(text) == text[:PART_CHARS]
    assert grounded_parts(parsed, material(text)) == [], "частта извън дадения материал отпада и остава една"
    assert grounded_parts(parsed, text) == ["Колко струва?", "Какъв е срокът за регистрация?"]
    assert time.perf_counter() - started < 0.2


# ----------------------------------------------------------------- the model's JSON, checked by code


def test_grounded_parts_keeps_questions_and_tasks_in_the_order_of_the_text() -> None:
    parsed = json.loads(parts_json(("колко е ДДС при внос на кола?", "question"), ("Колко е митото за автомобили?", "question")))
    assert grounded_parts(parsed, TWO_PARTS) == ["Колко е митото за автомобили?", "колко е ДДС при внос на кола?"]
    message = "Здравей! Направи сметка за внос на кола от САЩ за 12 000 $. Освен това напиши обява за апартамента. Благодаря!"
    parsed = json.loads(
        parts_json(
            ("Здравей!", "statement"),
            ("Направи сметка за внос на кола от САЩ за 12 000 $.", "task"),
            ("напиши обява за апартамента.", "task"),
            ("Благодаря!", "statement"),
        )
    )
    assert grounded_parts(parsed, message) == ["Направи сметка за внос на кола от САЩ за 12 000 $.", "напиши обява за апартамента."]


def test_a_statement_a_greeting_or_a_single_ask_is_no_plan() -> None:
    message = "Здравей, как си? Колко е митото за автомобили?"
    assert grounded_parts(json.loads(parts_json(("Здравей, как си?", "statement"), ("Колко е митото за автомобили?", "question"))), message) == []
    assert grounded_parts(json.loads(parts_json(("Колко е митото за автомобили?", "question"))), message) == []
    assert grounded_parts(json.loads('{"parts": []}'), message) == []
    assert grounded_parts(json.loads(parts_json(("Здравей, как си?", None), ("Колко е митото за автомобили?", "question"))), message) == []
    assert make_plan(message, []) is None and make_plan(message, ["Колко е митото за автомобили?"]) is None


def test_a_greeting_or_thanks_labelled_as_a_task_is_dropped() -> None:
    message = "Здравей, Оникс! Колко е митото за кола от САЩ? И също какви документи трябват за КАТ? Благодаря предварително!"
    parsed = json.loads(
        parts_json(
            ("Здравей, Оникс!", "task"),
            ("Колко е митото за кола от САЩ?", "question"),
            ("какви документи трябват за КАТ?", "question"),
            ("Благодаря предварително!", "task"),
        )
    )
    assert grounded_parts(parsed, message) == ["Колко е митото за кола от САЩ?", "какви документи трябват за КАТ?"]
    for text in ("Здравей, Оникс!", "Добър ден!", "Здравейте, колега!", "Благодаря ти много за помощта!", "Мерси, лека нощ!"):
        assert courtesy_only(text), text
    # Молба след поздрава е молба и не се губи.
    for text in (
        "Здравей, напиши обява за двустайния.",
        "Здравей Оникс, провери митото.",
        "Благодаря, провери и митото за кола от САЩ.",
        "Благодаря за помощта и напиши още една обява за двустайния.",
        "Здравей, как си?",
        "Провери митото за кола.",
    ):
        assert not courtesy_only(text), text


def test_an_alternative_belongs_to_the_part_before_it() -> None:
    message = "Какво мислиш, да намаля ли цената на двустайния? Или да изчакам още месец?"
    for second in ("Или да изчакам още месец?", "да изчакам още месец?"):
        parsed = json.loads(parts_json(("Какво мислиш, да намаля ли цената на двустайния?", "question"), (second, "question")))
        assert grounded_parts(parsed, message) == [], second
    parsed = json.loads(
        parts_json(
            ("Какво мислиш, да намаля ли цената на двустайния?", "question"),
            ("Или да изчакам още месец?", "question"),
            ("колко е данъкът при продажба?", "question"),
        )
    )
    assert grounded_parts(parsed, message + " И също колко е данъкът при продажба?") == [message, "колко е данъкът при продажба?"]


def test_a_part_that_is_not_in_the_text_is_dropped() -> None:
    # Измислено число: частта не е в съобщението и отпада, а с една останала част няма план.
    parsed = json.loads(parts_json(("Колко е митото за кола за 15 000 €?", "question"), ("колко е ДДС при внос на кола?", "question")))
    assert grounded_parts(parsed, TWO_PARTS) == []
    # Съкратен или преразказан откъс също не е в текста.
    parsed = json.loads(parts_json(("Колко е митото?", "question"), ("колко е ДДС при внос на кола?", "question")))
    assert grounded_parts(parsed, TWO_PARTS) == []
    # Разлика само в празните места е същият текст.
    message = "Колко е митото\nза автомобили?   И също колко е   ДДС при внос на кола?"
    parsed = json.loads(parts_json(("Колко е митото за автомобили?", "question"), ("колко е ДДС при внос на кола?", "question")))
    assert grounded_parts(parsed, message) == ["Колко е митото за автомобили?", "колко е ДДС при внос на кола?"]
    # Една и съща част два пъти е една част; дребен откъс без буква не е част.
    parsed = json.loads(parts_json(("Колко е митото за автомобили?", "question"), ("Колко е митото за автомобили?", "question"), ("?", "question")))
    assert grounded_parts(parsed, TWO_PARTS) == []


def test_wrong_shapes_and_types_give_nothing() -> None:
    for bad in (
        None,
        [],
        "Колко е митото за автомобили?",
        {},
        {"parts": "Колко е митото за автомобили?"},
        {"parts": None},
        {"parts": [["Колко е митото за автомобили?", "question"], ["колко е ДДС при внос на кола?", "question"]]},
        {"parts": [{"text": 5, "kind": "question"}, {"text": "колко е ДДС при внос на кола?", "kind": "question"}]},
        {"parts": [{"text": "Колко е митото за автомобили?", "kind": "въпрос"}, {"text": "колко е ДДС при внос на кола?", "kind": "question"}]},
        {"parts": [{"text": "Колко е митото за автомобили?"}, {"text": "колко е ДДС при внос на кола?", "kind": "question"}]},
        {"parts": [{"text": "Колко е митото за автомобили?", "kind": None}, {"text": "колко е ДДС при внос на кола?", "kind": None}]},
        {"steps": [{"text": "Колко е митото за автомобили?", "kind": "question"}, {"text": "колко е ДДС при внос на кола?", "kind": "question"}]},
        # Една дума не е част: „ДДС“ и „кола“ не получават свой статус „Част 1 от 2: ДДС“.
        {"parts": [{"text": "ДДС", "kind": "question"}, {"text": "кола", "kind": "question"}]},
        {"parts": [{"text": "митото", "kind": "question"}, {"text": "ДДС при внос на кола?", "kind": "question"}]},
        # Булеви стойности, списъци, речници и огромни низове се отхвърлят, не се преобразуват.
        {"parts": [{"text": True, "kind": "question"}, {"text": "колко е ДДС при внос на кола?", "kind": "question"}]},
        {"parts": [{"text": "Колко е митото за автомобили?", "kind": True}, {"text": "колко е ДДС при внос на кола?", "kind": "question"}]},
        {"parts": [{"text": ["Колко е митото за автомобили?"], "kind": "question"}, {"text": "колко е ДДС при внос на кола?", "kind": "question"}]},
        {"parts": [{"text": "Колко е митото за автомобили?", "kind": ["question"]}, {"text": "колко е ДДС при внос на кола?", "kind": "question"}]},
        {"parts": [{"text": {"text": "Колко е митото за автомобили?"}, "kind": "question"}, {"text": "колко е ДДС при внос на кола?", "kind": "question"}]},
        {"parts": [{"text": "Колко е митото за автомобили?", "kind": "Question"}, {"text": "колко е ДДС при внос на кола?", "kind": "none"}]},
        {"parts": [{"text": "Колко е митото за автомобили? " * 4000, "kind": "question"}, {"text": "колко е ДДС при внос на кола?", "kind": "question"}]},
        {"parts": [{"text": "Колко е митото за автомобили?", "kind": "question"}, {"text": 1e308, "kind": "question"}]},
        {"parts": [{"text": "Колко е митото за автомобили?", "kind": "question"}, {"text": float("nan"), "kind": "question"}]},
    ):
        assert grounded_parts(bad, TWO_PARTS) == [], bad
    assert SHORTEST_PART >= 8
    assert PARTS_SCHEMA["properties"]["parts"]["items"]["properties"]["kind"]["enum"] == [*KINDS, None] == ["question", "task", "statement", None]


def test_a_part_and_its_own_clause_are_one_part() -> None:
    message = "Колко е митото за автомобили от САЩ? Знаеш ли?"
    # Въпросът и негова подчаст: един отрязък от текста, не две части.
    parsed = json.loads(parts_json(("Колко е митото за автомобили от САЩ?", "question"), ("митото за автомобили от САЩ?", "question")))
    assert grounded_parts(parsed, message) == []
    # Цялото съобщение плюс една част.
    parsed = json.loads(parts_json((message, "question"), ("Колко е митото за автомобили от САЩ?", "question")))
    assert grounded_parts(parsed, message) == []
    # Стълбица от начала.
    parsed = json.loads(
        parts_json(("Колко е митото", "question"), ("Колко е митото за автомобили", "question"), ("Колко е митото за автомобили от САЩ?", "question"))
    )
    assert grounded_parts(parsed, message) == []
    # Най-дългият отрязък печели мястото си; подчастта му отпада; несвързаната част остава, в реда на текста.
    parsed = json.loads(
        parts_json(("ДДС при внос на кола?", "question"), ("Колко е митото за автомобили? И също колко е", "question"), ("Колко е митото за автомобили?", "question"))
    )
    assert grounded_parts(parsed, TWO_PARTS) == ["Колко е митото за автомобили? И също колко е", "ДДС при внос на кола?"]
    # Един и същ откъс на две места в текста е две части само ако има две свободни места.
    twice = "Колко струва ремонтът? И също колко струва ремонтът?"
    parsed = json.loads(parts_json(("Колко струва ремонтът?", "question"), ("колко струва ремонтът?", "question")))
    assert grounded_parts(parsed, twice) == []
    parsed = json.loads(parts_json(("Колко струва ремонтът? И също", "question"), ("колко струва ремонтът?", "question")))
    assert grounded_parts(parsed, twice) == ["Колко струва ремонтът? И също", "колко струва ремонтът?"]


def test_a_capitalised_part_is_kept_as_written_in_the_message() -> None:
    parsed = json.loads(parts_json(("Колко е митото за автомобили?", "question"), ("Колко е ДДС при внос на кола?", "question")))
    assert grounded_parts(parsed, TWO_PARTS) == ["Колко е митото за автомобили?", "колко е ДДС при внос на кола?"]
    parsed = json.loads(parts_json(("КОЛКО Е МИТОТО ЗА АВТОМОБИЛИ?", "question"), ("колко е ддс при внос на кола?", "question")))
    assert grounded_parts(parsed, TWO_PARTS) == ["Колко е митото за автомобили?", "колко е ДДС при внос на кола?"]
    for part in grounded_parts(parsed, TWO_PARTS):
        assert part in TWO_PARTS, "показаното е дума по дума от съобщението"


def test_too_many_parts_are_bounded_without_a_repeated_heading() -> None:
    message = "Провери:\n" + "\n".join(f"{index}. Колко струва етап {index} на ремонта?" for index in range(1, 9))
    parsed = json.loads(parts_json(*((f"Колко струва етап {index} на ремонта?", "question") for index in range(1, 9))))
    parts = grounded_parts(parsed, message)
    assert len(parts) == MOST_PARTS and "етап 8" in parts[-1] and "Провери" not in parts[-1]
    assert parts[-1].startswith("Колко струва етап 5") and parts[-1] in " ".join(message.split()), "и слятата опашка е откъс от текста"


@pytest.mark.asyncio
async def test_read_parts_sends_only_the_message_and_a_short_budget() -> None:
    reader = Reader(TWO_PARTS_JSON)
    assert await read_parts(reader, "onyx:core", TWO_PARTS) == ["Колко е митото за автомобили?", "колко е ДДС при внос на кола?"]
    assert len(reader.calls) == 1, "една сметка на модела"
    messages, model, schema, options = reader.calls[0]
    assert model == "onyx:core" and options == {"temperature": 0, "num_predict": PART_TOKENS} and PART_TOKENS <= 300
    assert [item["role"] for item in messages] == ["system", "user"]
    assert messages[0]["content"] == PARTS_RULES and messages[0]["content"].startswith(PARTS_LINE)
    assert messages[1]["content"] == f"<съобщение>\n{TWO_PARTS}\n</съобщение>", "само съобщението, не целият разговор"
    assert len(PARTS_RULES) <= 700 and PART_CHARS <= 900, "указанието и материалът са кратки: моделът чете бавно на процесор"
    for word in ("JSON", "null", "не предполагай", "не измисляй"):
        assert word in PARTS_RULES
    assert isinstance(schema, dict) and schema["required"] == ["parts"]


@pytest.mark.asyncio
async def test_read_parts_trims_a_long_message_and_grounds_against_what_was_sent() -> None:
    tail = "Какъв е срокът за регистрация?"
    message = "Колко е митото за автомобили? " + "Колата е от Германия, с пълна история. " * 60 + tail
    assert len(message) > PART_CHARS
    reader = Reader(parts_json(("Колко е митото за автомобили?", "question"), (tail, "question")))
    assert await read_parts(reader, None, message) == [], "частта извън изпратения материал не е доказана"
    sent = reader.calls[0][0][1]["content"]
    assert len(sent) <= PART_CHARS + len("<съобщение>\n\n</съобщение>") and tail not in sent


@pytest.mark.asyncio
async def test_read_parts_gives_nothing_on_broken_json_or_a_failing_model() -> None:
    for answer in ("не е JSON {", "", '{"parts": [{"text": "Колко е митото за автомобили?", "kind": "question"}', "[]", RuntimeError("моделът падна")):
        assert await read_parts(Reader(answer), None, TWO_PARTS) == [], answer
    assert await read_parts(Reader(TWO_PARTS_JSON), None, "") == []


@pytest.mark.asyncio
async def test_a_check_that_raises_on_the_model_answer_gives_nothing(monkeypatch) -> None:
    # Проверката стои в същия try като сметката: каквото и да върне моделът, нищо не стига до съобщението.
    def explode(parsed, text):
        raise TypeError("неочаквана форма")

    monkeypatch.setattr("core.cognitive.subtasks.grounded_parts", explode)
    assert await read_parts(Reader(TWO_PARTS_JSON), None, TWO_PARTS) == []


def test_own_figures_are_not_checked_on_the_web() -> None:
    assert worth_checking("Колко е митото за автомобили?", "темата се променя с времето")
    assert worth_checking("Колко жители има Плевен?", "точен факт за проверка")
    assert not worth_checking("Лихвата е 2,9% или 3,5%?", "темата се променя с времето"), "собствените числа на човека не са факт за света"
    assert not worth_checking("Колко струва апартамент 62 кв.м в Габрово?", "темата се променя с времето")
    assert worth_checking("Провери лихвата от 2,9% на ДСК", "изрична молба за проверка"), "изричната молба се изпълнява и с числа"


def test_a_fragment_is_searched_with_the_part_before_it_and_without_its_conjunction() -> None:
    notary = "Колко е таксата при нотариуса за имот на стойност 85 000 €?"
    assert is_fragment("А общинската такса?") and is_fragment("А ДДС-то?")
    assert not is_fragment("И какви документи трябват за КАТ?") and not is_fragment(notary) and not is_fragment("провери митото")
    assert standalone("А общинската такса?", notary) == "общинската такса?"
    assert standalone("И какви документи трябват за КАТ?", notary) == "какви документи трябват за КАТ?"
    assert standalone("А Габрово?", "Колко жители има Плевен?") == "Колко жители има Габрово?"
    assert standalone("Имам ли право на отпуск?") == "Имам ли право на отпуск?", "„и“ в началото на дума не се реже"
    query = with_context("общинската такса", "А общинската такса?", notary)
    assert query.startswith("Колко е таксата при нотариуса") and query.endswith("общинската такса") and len(query.split()) <= 14
    assert with_context("какви документи трябват за КАТ", "И какви документи трябват за КАТ?", notary) == "какви документи трябват за КАТ"
    assert with_context("общинската такса", "А общинската такса?", "") == "общинската такса"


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
    plan = make_plan(TWO_PARTS, ["Колко е митото за автомобили?", "Колко е ДДС при внос на кола?"])
    assert plan and plan.as_dict()["statuses"] == ["pending", "pending"]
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
        "next": ["Опитай пак „Колко е ДДС при внос на кола?“: подготовката не успя"],
    }
    card = validate_card(plan.as_card())
    assert card["title"].startswith("План: Колко е митото за автомобили?")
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
    await run_plan(plan, lambda step: work(step.text), seen.append, shows.append)
    assert plan.as_dict()["statuses"] == ["failed", "done"]
    assert [row["status"] for row in seen] == ["Част 1 от 2: първо", "Част 2 от 2: второ"]
    assert shows == [False, False, True], "показ преди всяка част и един окончателен"
    assert plan.gathered, "и неуспешният опит е събрано нещо"
    assert not Plan([Step(id="a", text="първо"), Step(id="b", text="второ")]).gathered

    async def named(step: Step) -> str:
        raise PlanError("сметката за вноса не се получи")

    plan = Plan([Step(id="a", text="първо")])
    await run_plan(plan, named, seen.append, shows.append)
    assert plan.as_dict()["statuses"] == ["failed"] and plan.as_dict()["results"] == ["сметката за вноса не се получи"]
    assert "сметката за вноса не се получи: отговори само с това, което знаеш сигурно" in plan.prompt()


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

    plan = make_plan(TWO_PARTS, ["Колко е митото за автомобили?", "колко е ДДС при внос на кола?"])
    store = Store()
    card = PlanCard(store, "conv", "agent")
    assert card.show(plan, final=False) is None and not store.created
    plan.finish(plan.steps[0], "проучено: customs.bg")
    assert card.show(plan, final=False) is None and not store.created and not store.saved
    assert card.show(plan, final=True)["id"] == "card-1"
    assert len(store.created) == 1 and not store.saved


# ----------------------------------------------------------------- through the chat: the happy path


def test_two_part_message_is_researched_part_by_part_and_answered_once(client, auth_header, web, monkeypatch) -> None:
    script = Script(client.app.state.llm, monkeypatch, "1. Митото е 10% (customs.bg).\n2. ДДС се дължи при вноса по общите правила.")
    script.parts = TWO_PARTS_JSON
    rows = events(client, auth_header, TWO_PARTS)
    assert shown(rows) == "1. Митото е 10% (customs.bg).\n2. ДДС се дължи при вноса по общите правила."
    searches = [query for kind, query, _agent in web if kind == "search"]
    assert searches == ["Колко е митото за автомобили", "колко е ДДС при внос на кола"]
    statuses = [row["status"] for row in rows if "status" in row]
    assert "Част 1 от 2: Колко е митото за автомобили?" in statuses and "Част 2 от 2: колко е ДДС при внос на кола?" in statuses
    plan = [row["plan"] for row in rows if "plan" in row][-1]
    assert plan["ids"] == ["part-1", "part-2"] and plan["statuses"] == ["done", "done"]
    assert plan["results"] == ["проучено: customs.bg", "проучено: customs.bg"]
    assert script.part_prompts == [], "два цели въпроса се разделят от кода, без четене от модела"
    assert len(script.prompts) == 1, "една сметка на модела за всички части"
    prompt = "\n".join(item["content"] for item in script.prompts[0])
    assert "Въпросът на човека има 2 части" in prompt and "2. колко е ДДС при внос на кола? (проучено: customs.bg)" in prompt
    assert next(row for row in rows if "sources" in row)["sources"][0]["url"] == PAGE["url"]
    card = [row["visual_card"] for row in rows if "visual_card" in row][-1]
    assert card["payload"]["type"] == "plan_accordion"
    assert [task["done"] for task in card["payload"]["stages"][0]["subtasks"]] == [True, True]
    stored = client.get("/api/visual-cards", headers=auth_header, params={"conversation_id": rows[0]["session_id"]}).json()["cards"]
    assert [row["id"] for row in stored] == [card["id"]]


def test_an_order_and_a_question_in_one_sentence_are_read_once_by_the_model(client, auth_header, web, monkeypatch) -> None:
    script = Script(client.app.state.llm, monkeypatch, "1. Митото е 10%. 2. Документите.")
    script.parts = ORDERS_JSON
    body = ask(client, auth_header, ORDERS)
    assert body["plan"]["texts"] == list(ORDERS_PARTS) and body["plan"]["statuses"] == ["done", "done"]
    assert len(script.part_prompts) == 1 and len(script.prompts) == 1 and script.readings == [], "едно четене преди отговора и едно писане"
    assert "\n".join(item["content"] for item in script.part_prompts[0]).count(ORDERS) == 1
    assert [query for kind, query, _agent in web if kind == "search"] == ["митото за кола от САЩ", "какви документи трябват за КАТ"]


@pytest.mark.parametrize(
    ("message", "parts", "searches"),
    [
        (
            "Колко е таксата при нотариуса за имот на стойност 85 000 €? А общинската такса?",
            ("Колко е таксата при нотариуса за имот на стойност 85 000 €?", "А общинската такса?"),
            ["Колко е таксата при нотариуса за имот на стойност 85 000 € общинската такса"],
        ),
        (
            "Купих BMW X3 от Германия за 18 000 €. Колко ще ми струва вносът? И какви документи трябват за КАТ?",
            ("Колко ще ми струва вносът?", "какви документи трябват за КАТ?"),
            ["какви документи трябват за КАТ"],
        ),
        (
            "Колко жители има Плевен според последното преброяване? А Габрово?",
            ("Колко жители има Плевен според последното преброяване?", "А Габрово?"),
            None,
        ),
        # „А ДДС-то?“ пита за същата кола: думите на откъса не се режат, а името „САЩ“ остава.
        (
            "Колко е митото за кола от САЩ за частно лице? А ДДС-то?",
            ("Колко е митото за кола от САЩ за частно лице?", "А ДДС-то?"),
            ["Колко е митото за кола от САЩ за частно лице", "Колко е митото за кола от САЩ за частно лице ДДС-то"],
        ),
        (
            "Колко струва двустаен апартамент в центъра на Габрово според последните обяви от тази седмица онлайн? А ДДС-то?",
            ("Колко струва двустаен апартамент в центъра на Габрово според последните обяви от тази седмица онлайн?", "А ДДС-то?"),
            [
                "Колко струва двустаен апартамент в центъра на Габрово според последните обяви от тази седмица",
                "Колко струва двустаен апартамент в центъра на Габрово според последните обяви от тази ДДС-то",
            ],
        ),
        (
            "Колко е митото за кола от САЩ? А от Канада?",
            ("Колко е митото за кола от САЩ?", "А от Канада?"),
            ["Колко е митото за кола от САЩ", "Колко е митото за кола от Канада"],
        ),
    ],
)
def test_a_fragment_part_is_researched_with_its_context(client, auth_header, web, monkeypatch, message, parts, searches) -> None:
    script = Script(client.app.state.llm, monkeypatch, "1. Едното. 2. Другото.")
    body = ask(client, auth_header, message, agent_id=new_agent(client, auth_header, "Откъси"))
    assert body["plan"]["texts"] == list(parts), "на екрана частта остава дума по дума"
    found = [query for kind, query, _agent in web if kind == "search"]
    if searches is None:
        assert len(found) == 2 and "Плевен" in found[0] and "Габрово" in found[1] and "жители" in found[1], found
    else:
        assert found == searches
    assert script.part_prompts == []


def test_plan_card_is_one_write_at_the_end(client, auth_header, web, monkeypatch) -> None:
    store = client.app.state.engine.tools.visual_cards
    writes: list[str] = []
    create, save = store.create, store.save_payload
    monkeypatch.setattr(store, "create", lambda *args, **kw: (writes.append("create"), create(*args, **kw))[1])
    monkeypatch.setattr(store, "save_payload", lambda *args, **kw: (writes.append("save"), save(*args, **kw))[1])
    script = Script(client.app.state.llm, monkeypatch, "1. Мито 10%. 2. ДДС по общите правила.")
    script.parts = TWO_PARTS_JSON
    rows = events(client, auth_header, TWO_PARTS)
    assert writes == ["create"], "една карта накрая, не запис преди всяка част"
    cards = [row["visual_card"] for row in rows if "visual_card" in row]
    assert len(cards) == 1 and [task["done"] for task in cards[0]["payload"]["stages"][0]["subtasks"]] == [True, True]
    assert len([row for row in rows if "plan" in row]) == 3, "събитието за напредъка остава преди всяка част и накрая"


def test_plain_answer_carries_the_plan(client, auth_header, web, monkeypatch) -> None:
    script = Script(client.app.state.llm, monkeypatch, "Готово за двете части.")
    script.parts = TWO_PARTS_JSON
    body = ask(client, auth_header, TWO_PARTS)
    assert body["plan"]["statuses"] == ["done", "done"] and body["plan"]["texts"][1] == "колко е ДДС при внос на кола?"
    assert body["visual_card"]["payload"]["type"] == "plan_accordion"
    assert body["route"] == "plan" and body["reply"] == "Готово за двете части."


def test_explicit_deep_request_keeps_the_deep_loop_after_the_plan(client, auth_header, web, monkeypatch) -> None:
    script = Script(client.app.state.llm, monkeypatch, "План: двете части.", "Чернова.", "1. Мито 10%. 2. ДДС по общите правила.")
    script.parts = TWO_PARTS_JSON
    body = ask(client, auth_header, TWO_PARTS, depth="deep")
    assert body["reply"] == "1. Мито 10%. 2. ДДС по общите правила." and body["plan"]["statuses"] == ["done", "done"]
    assert len(script.prompts) == 3 and "Въпросът на човека има 2 части" in "\n".join(item["content"] for item in script.prompts[0])


def test_two_question_marks_alone_are_answered_in_one_write(client, auth_header, web, monkeypatch) -> None:
    script = Script(client.app.state.llm, monkeypatch, "1. Мито 10%. 2. ДДС по общите правила.")
    script.parts = TWO_PARTS_JSON
    body = ask(client, auth_header, TWO_PARTS)
    assert body["route"] == "plan" and len(script.prompts) == 1, "дълбокият път само заради двата въпроса е самото разделяне"


def test_deep_keyword_with_two_asks_keeps_the_deep_loop(client, auth_header, web, monkeypatch) -> None:
    script = Script(client.app.state.llm, monkeypatch, "План.", "Чернова.", "1. Анализ. 2. Стратегия.")
    # „Направи анализ: …“ е молба и отива при модела за частите.
    script.parts = parts_json(("колко е митото за автомобили?", "question"), ("колко е ДДС при внос на кола?", "question"))
    body = ask(client, auth_header, "Направи анализ: колко е митото за автомобили? И също колко е ДДС при внос на кола?")
    assert body["plan"]["statuses"] == ["done", "done"]
    assert len(script.prompts) == 3, "ключовата дума за дълбок анализ запазва пълния цикъл план/чернова/отговор"
    assert body["reply"] == "1. Анализ. 2. Стратегия."
    script = Script(client.app.state.llm, monkeypatch, "План.", "Чернова.", "Дълго.")
    script.parts = TWO_PARTS_JSON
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
    script.parts = TWO_PARTS_JSON
    body = ask(client, auth_header, TWO_PARTS)
    assert body["plan"]["statuses"] == ["done", "failed"]
    assert body["reply"].startswith("1. Митото е 10%")
    prompt = "\n".join(item["content"] for item in script.prompts[0])
    assert "подготовката на тази част не успя: отговори само с това, което знаеш сигурно" in prompt


def test_calculator_part_and_researched_part_in_one_message(client, auth_header, web, monkeypatch) -> None:
    script = Script(client.app.state.llm, monkeypatch, "Ето сметката и срока.")
    script.parts = parts_json(("Колко ще ми излезе BMW X5 от САЩ за 12 000 $?", "question"), ("какъв е срокът за регистрация?", "question"))
    body = ask(client, auth_header, "Колко ще ми излезе BMW X5 от САЩ за 12 000 $? И какъв е срокът за регистрация?")
    assert body["tools_used"] == ["calculate_car_import"]
    assert body["plan"]["results"][0] == "готова сметка от калкулатора за внос"
    assert body["plan"]["statuses"] == ["done", "done"]
    assert [query for kind, query, _agent in web if kind == "search"] == ["какъв е срокът за регистрация"]


# ----------------------------------------------------------------- through the chat: robustness


@pytest.mark.parametrize(
    "answer",
    [
        "не е JSON {",
        "",
        '{"parts": [{"text": "Провери митото за кола от САЩ", "kind": "task"}',
        parts_json(("Провери митото за кола за 15 000 €", "task"), (ORDERS_PARTS[1], "question")),
        parts_json(("Провери митото и ДДС-то за кола от САЩ", "task"), (ORDERS_PARTS[1], "question")),
        '{"parts": "Провери митото за кола от САЩ"}',
        '{"parts": [{"text": 5, "kind": "question"}, {"text": "какви документи трябват за КАТ.", "kind": "question"}]}',
        parts_json((ORDERS_PARTS[0], "въпрос"), (ORDERS_PARTS[1], "задача")),
        parts_json((ORDERS_PARTS[0], None), (ORDERS_PARTS[1], None)),
        parts_json((ORDERS_PARTS[0], "task")),
        '{"parts": []}',
    ],
)
def test_broken_json_a_made_up_number_or_wrong_types_change_nothing(client, auth_header, web, monkeypatch, answer) -> None:
    script = Script(client.app.state.llm, monkeypatch, "Митото е 10% (customs.bg).")
    script.parts = answer
    rows = events(client, auth_header, ORDERS)
    assert shown(rows) == "Митото е 10% (customs.bg)." and not any("error" in row for row in rows)
    assert len(script.part_prompts) == 1 and len(script.prompts) == 1, "моделът е питан веднъж за частите и пише веднъж"
    assert not any("plan" in row or "visual_card" in row for row in rows)
    assert not any(str(row.get("status", "")).startswith("Част ") for row in rows)
    # Пътят на цялото съобщение върви както преди: едно проучване за всичко.
    assert len([row for row in web if row[0] == "search"]) == 1
    for prompts in script.prompts:
        assert "Въпросът на човека има" not in "\n".join(item["content"] for item in prompts)


def test_a_failing_or_slow_model_call_for_the_parts_never_reaches_the_person(client, auth_header, web, monkeypatch) -> None:
    script = Script(client.app.state.llm, monkeypatch, "Митото е 10% (customs.bg).", "Митото е 10% (customs.bg).")
    chat = script.chat
    monkeypatch.setattr("core.cognitive.subtasks.PART_SECONDS", 0.05)

    async def broken() -> str:
        raise RuntimeError("моделът падна")

    async def slow() -> str:
        await asyncio.sleep(30)
        return ORDERS_JSON

    for answer in (broken, slow):
        async def shaky(messages, model=None, stream=False, answer=answer):
            return await answer() if PARTS_LINE in "\n".join(item["content"] for item in messages) else await chat(messages, model=model, stream=stream)

        monkeypatch.setattr(client.app.state.llm, "chat", shaky)
        started = time.perf_counter()
        body = ask(client, auth_header, ORDERS)
        assert body["reply"] == "Митото е 10% (customs.bg)." and "plan" not in body and body.get("route") != "plan"
        assert time.perf_counter() - started < 5, "бавното четене на частите не задържа отговора"


def test_abandoned_plan_still_runs_the_whole_message_research(client, auth_header, web, monkeypatch) -> None:
    message = "Как се казваш? Откъде си? Колко си голям? Какво обичаш? Имаш ли приятели? Къде живееш?"

    def only_whole(text, hits=None, previous=""):
        return Need("цени на имоти в Габрово", "точен факт за проверка") if text == message else None

    monkeypatch.setattr("core.cognitive.turn.research_need", only_whole)
    script = Script(client.app.state.llm, monkeypatch, "Цените са според customs.bg.")
    body = ask(client, auth_header, message)
    assert script.part_prompts == [] and [query for kind, query, _agent in web if kind == "search"] == ["цени на имоти в Габрово"]
    assert "plan" not in body and body["sources"][0]["url"] == PAGE["url"]


def test_single_question_path_is_untouched(client, auth_header, web, monkeypatch) -> None:
    script = Script(client.app.state.llm, monkeypatch, "Митото е 10% (customs.bg).")
    rows = events(client, auth_header, "Колко е митото за автомобили?")
    assert script.part_prompts == [], "една молба не отваря вратата: моделът не е питан за части"
    assert "plan" not in json.dumps(rows, ensure_ascii=False) and not any("visual_card" in row for row in rows)
    assert len([row for row in web if row[0] == "search"]) == 1
    assert shown(rows) == "Митото е 10% (customs.bg)."


def test_a_plan_with_nothing_to_prepare_is_no_plan(client, auth_header, web, monkeypatch) -> None:
    message = "Как се казваш? Откъде си? Колко си голям?"
    script = Script(client.app.state.llm, monkeypatch, "Оникс, от Габрово.")
    rows = events(client, auth_header, message)
    assert script.part_prompts == [] and len(script.prompts) == 1 and shown(rows) == "Оникс, от Габрово."
    assert not any("plan" in row or "visual_card" in row or str(row.get("status", "")).startswith("Част ") for row in rows)
    assert web == []


# ----------------------------------------------------------------- the last review's findings


def test_a_greeting_before_one_question_is_no_plan(client, auth_header, web, monkeypatch) -> None:
    for message, question in (
        ("Здравей, как си? Колко е митото за автомобили?", "Колко е митото за автомобили?"),
        ("Здравей! Как си? Колко жители има Плевен?", "Колко жители има Плевен?"),
    ):
        web.clear()
        script = Script(client.app.state.llm, monkeypatch, "Добре съм. Ето отговора.")
        rows = events(client, auth_header, message)
        assert script.part_prompts == [] and len(script.prompts) == 1 and question in message, message
        assert shown(rows) == "Добре съм. Ето отговора."
        assert not any("plan" in row or "visual_card" in row for row in rows), message
        assert not any(str(row.get("status", "")).startswith("Част ") for row in rows), message
        assert not any("Въпросът на човека има" in "\n".join(item["content"] for item in prompts) for prompts in script.prompts)
        assert len([row for row in web if row[0] == "search"]) == 1, "проучването е за цялото съобщение, както преди"


def test_a_property_description_in_a_list_before_one_question_is_no_plan(client, auth_header, web, monkeypatch) -> None:
    cases = (
        (
            "Плюсове:\n- тераса\n- гараж\nМинуси:\n- няма асансьор\nКаква е средната цена на кв.м в Габрово?",
            "Каква е средната цена на кв.м в Габрово?",
        ),
        (
            "Имотът:\n1. Двустаен\n2. 62 кв.м\n3. Етаж 3\nКакъв е данъкът при продажба на имот?",
            "Какъв е данъкът при продажба на имот?",
        ),
    )
    for message, question in cases:
        script = Script(client.app.state.llm, monkeypatch, "Ето отговора.")
        rows = events(client, auth_header, message)
        assert gate(message) and message.endswith(question) and script.part_prompts == [] and script.readings == [], message
        assert shown(rows) == "Ето отговора."
        assert not any("plan" in row or "visual_card" in row for row in rows), message
        assert not any(str(row.get("status", "")).startswith("Част ") for row in rows), message
        for prompts in script.prompts:
            blob = "\n".join(item["content"] for item in prompts)
            assert "Въпросът на човека има" not in blob and "1. Плюсове" not in blob
        stored = client.get("/api/visual-cards", headers=auth_header, params={"conversation_id": rows[0]["session_id"]}).json()["cards"]
        assert stored == []


def test_one_question_read_as_a_question_and_its_clause_is_no_plan(client, auth_header, web, monkeypatch) -> None:
    message = "Колко е митото за автомобили от САЩ? Знаеш ли го точно?"
    script = Script(client.app.state.llm, monkeypatch, "Митото е 10% (customs.bg).")
    rows = events(client, auth_header, message)
    assert gate(message) and script.part_prompts == [] and len(script.prompts) == 1
    assert shown(rows) == "Митото е 10% (customs.bg)."
    assert not any("plan" in row or "visual_card" in row for row in rows)
    assert not any(str(row.get("status", "")).startswith("Част ") for row in rows)
    assert len([row for row in web if row[0] == "search"]) == 1, "едно проучване за цялото съобщение, не две почти еднакви"
    for prompts in script.prompts:
        assert "Въпросът на човека има" not in "\n".join(item["content"] for item in prompts)


def test_a_failed_calculator_part_keeps_the_plan_and_the_calculator_runs_once(client, auth_header, web, monkeypatch) -> None:
    engine = client.app.state.engine
    run, calls = engine.tools.run, []

    async def failing(name, arguments=None, **kw):
        if name == "calculate_car_import":
            calls.append(arguments)
            return {"ok": False, "error": "калкулаторът не отговори"}
        return await run(name, arguments, **kw)

    monkeypatch.setattr(engine.tools, "run", failing)
    script = Script(client.app.state.llm, monkeypatch, "1. Сметката не се получи. 2. Срокът е около месец.")
    script.parts = parts_json(("Колко ще ми излезе BMW X5 от САЩ за 12 000 $?", "question"), ("какъв е срокът за регистрация?", "question"))
    rows = events(client, auth_header, "Колко ще ми излезе BMW X5 от САЩ за 12 000 $? И какъв е срокът за регистрация?")
    statuses = [row["status"] for row in rows if "status" in row]
    assert statuses.count("Смятам вноса") == 1 and len(calls) == 1, "вносът се смята веднъж, не втори път за цялото съобщение"
    plan = [row["plan"] for row in rows if "plan" in row][-1]
    assert plan["statuses"] == ["failed", "done"] and plan["results"] == ["сметката за вноса не се получи", "проучено: customs.bg"]
    assert shown(rows) == "1. Сметката не се получи. 2. Срокът е около месец."
    prompt = "\n".join(item["content"] for item in script.prompts[0])
    assert "1. Колко ще ми излезе BMW X5 от САЩ за 12 000 $? (сметката за вноса не се получи: отговори само с това, което знаеш сигурно" in prompt
    assert not any("calculate_car_import" in (row.get("tools_used") or []) for row in rows), "неуспялата сметка не е използван инструмент"
    # И когато единствената подготвена част е сметката: планът остава, вносът пак е една сметка.
    web.clear(), calls.clear()
    script = Script(client.app.state.llm, monkeypatch, "1. Сметката не се получи. 2. Червена.")
    rows = events(client, auth_header, "Колко ще ми излезе BMW X5 от САЩ за 12 000 $? И също какъв цвят ти харесва?")
    statuses = [row["status"] for row in rows if "status" in row]
    assert statuses.count("Смятам вноса") == 1 and len(calls) == 1 and script.part_prompts == []
    assert [row["plan"] for row in rows if "plan" in row][-1]["statuses"] == ["failed", "done"]
    assert shown(rows) == "1. Сметката не се получи. 2. Червена."


def test_car_and_price_in_different_parts_still_run_the_whole_message_calculator(client, auth_header, web, monkeypatch) -> None:
    message = "Колко ще струва вносът за 12 000 $? И също какъв е срокът за регистрация? Колата е BMW X5 от САЩ."
    script = Script(client.app.state.llm, monkeypatch, "1. Сметката. 2. Срокът.")
    script.parts = parts_json(("Колко ще струва вносът за 12 000 $?", "question"), ("какъв е срокът за регистрация?", "question"))
    rows = events(client, auth_header, message)
    statuses = [row["status"] for row in rows if "status" in row]
    assert "Смятам вноса" in statuses and statuses.index("Част 1 от 2: Колко ще струва вносът за 12 000 $?") < statuses.index("Смятам вноса")
    plan = [row["plan"] for row in rows if "plan" in row][-1]
    assert plan["results"] == ["готова сметка от калкулатора за внос", "проучено: customs.bg"] and plan["statuses"] == ["done", "done"]
    body = next(row for row in rows if "tools_used" in row)
    assert body["tools_used"] == ["calculate_car_import"]
    prompt = "\n".join(item["content"] for item in script.prompts[0])
    assert "Готова сметка от калкулатора за внос" in prompt and "1. Колко ще струва вносът за 12 000 $? (готова сметка" in prompt


def test_whole_message_calculator_runs_before_a_plan_whose_parts_are_all_busy(client, auth_header, web, monkeypatch) -> None:
    message = "Колко е митото за автомобили? И също какъв е срокът за регистрация? Колата е BMW X5 от САЩ за 12 000 $."
    script = Script(client.app.state.llm, monkeypatch, "1. Митото. 2. Срокът.")
    script.parts = parts_json(("Колко е митото за автомобили?", "question"), ("какъв е срокът за регистрация?", "question"))
    rows = events(client, auth_header, message)
    statuses = [row["status"] for row in rows if "status" in row]
    assert statuses.index("Смятам вноса") < statuses.index("Част 1 от 2: Колко е митото за автомобили?")
    assert next(row for row in rows if "tools_used" in row)["tools_used"] == ["calculate_car_import"]
    plan = [row["plan"] for row in rows if "plan" in row][-1]
    assert plan["statuses"] == ["done", "done"] and plan["results"] == ["проучено: customs.bg", "проучено: customs.bg"]


def test_a_heading_that_only_announces_the_list_is_not_in_the_parts(client, auth_header, web, monkeypatch) -> None:
    message = "Два въпроса:\n1. Колко е митото за кола от САЩ?\n2. Колко е ДДС при внос?"
    script = Script(client.app.state.llm, monkeypatch, "1. Митото. 2. ДДС.")
    script.parts = parts_json(("Колко е митото за кола от САЩ?", "question"), ("Колко е ДДС при внос?", "question"))
    rows = events(client, auth_header, message)
    statuses = [row["status"] for row in rows if "status" in row]
    assert "Част 1 от 2: Колко е митото за кола от САЩ?" in statuses and "Част 2 от 2: Колко е ДДС при внос?" in statuses
    searches = [query for kind, query, _agent in web if kind == "search"]
    assert searches and not any(query.startswith("Два въпроса") for query in searches), searches
    assert [row["plan"] for row in rows if "plan" in row][-1]["texts"] == ["Колко е митото за кола от САЩ?", "Колко е ДДС при внос?"]


def test_an_agent_without_web_search_takes_the_usual_path(client, auth_header, web, monkeypatch) -> None:
    message = "Колко е митото за кола от САЩ? Какви документи трябват за КАТ?"
    agent = new_agent(client, auth_header, "Само сметки", allowed_tools=["calculate_car_import"])
    script = Script(client.app.state.llm, monkeypatch, "Не мога да го проверя.")
    rows = events(client, auth_header, message, agent_id=agent)
    assert gate(message) and script.part_prompts == [], "без търсене и без сметка няма какво да се подготви и моделът не се пита"
    assert shown(rows) == "Не мога да го проверя." and web == []
    assert not any("plan" in row or "visual_card" in row for row in rows)
    assert not any(str(row.get("status", "")).startswith("Част ") for row in rows)
    # Със сметка за внос планът остава, но частта за търсене не се отчита като проверена.
    message = "Колко ще ми излезе BMW X5 от САЩ за 12 000 $? И какъв е срокът за регистрация?"
    script = Script(client.app.state.llm, monkeypatch, "Ето сметката.")
    body = ask(client, auth_header, message, agent_id=agent)
    assert body["plan"]["results"] == ["готова сметка от калкулатора за внос", ""] and web == []


def test_a_check_that_brought_nothing_is_not_ticked(client, auth_header, web, monkeypatch) -> None:
    async def broken(*_args):
        raise RuntimeError("SearXNG е спрян")

    monkeypatch.setattr("core.tools.registry.web_search", broken)
    script = Script(client.app.state.llm, monkeypatch, "1. Не е проверено. 2. Не е проверено.")
    script.parts = TWO_PARTS_JSON
    rows = events(client, auth_header, TWO_PARTS)
    plan = [row["plan"] for row in rows if "plan" in row][-1]
    assert plan["statuses"] == ["failed", "failed"] and plan["results"] == ["Търсенето в интернет не успя"] * 2
    tasks = [row["visual_card"] for row in rows if "visual_card" in row][-1]["payload"]["stages"][0]["subtasks"]
    assert [task["done"] for task in tasks] == [False, False] and all("(не се подготви)" in task["text"] for task in tasks)
    prompt = "\n".join(item["content"] for item in script.prompts[0])
    assert "(Търсенето в интернет не успя: отговори само с това, което знаеш сигурно, и кажи, че не е проверено)" in prompt


def test_a_greeting_and_thanks_get_no_part_status(client, auth_header, web, monkeypatch) -> None:
    message = "Здравей, Оникс! Колко е митото за кола от САЩ? И също какви документи трябват за КАТ? Благодаря предварително!"
    script = Script(client.app.state.llm, monkeypatch, "1. Митото. 2. Документите.")
    script.parts = parts_json(
        ("Здравей, Оникс!", "task"),
        ("Колко е митото за кола от САЩ?", "question"),
        ("какви документи трябват за КАТ?", "question"),
        ("Благодаря предварително!", "task"),
    )
    rows = events(client, auth_header, message)
    statuses = [row["status"] for row in rows if str(row.get("status", "")).startswith("Част ")]
    assert statuses == ["Част 1 от 2: Колко е митото за кола от САЩ?", "Част 2 от 2: какви документи трябват за КАТ?"]
    assert "1. Здравей" not in "\n".join(item["content"] for item in script.prompts[0])


def test_an_alternative_gets_no_part_status(client, auth_header, web, monkeypatch) -> None:
    # Второто съобщение отваря вратата заради „а също“, така че и разделянето от кода се минава.
    first = "Какво мислиш, да намаля ли цената на двустайния?"
    for message in (f"{first} Или да изчакам още месец?", f"Клиентът се колебае, а също бърза. {first} Или да изчакам още месец?"):
        script = Script(client.app.state.llm, monkeypatch, "Изчакай.")
        rows = events(client, auth_header, message)
        assert script.part_prompts == [] and len(script.prompts) == 1 and shown(rows) == "Изчакай.", message
        assert not any("plan" in row or "visual_card" in row for row in rows), message
        assert not any(str(row.get("status", "")).startswith("Част ") for row in rows), message
        for prompts in script.prompts:
            assert "Въпросът на човека има" not in "\n".join(item["content"] for item in prompts)


def test_parts_are_not_read_when_nothing_could_be_prepared(client, auth_header, web, monkeypatch) -> None:
    script = Script(client.app.state.llm, monkeypatch)
    script.parts = ORDERS_JSON
    monkeypatch.setattr(AutoLearner, "enabled", property(lambda _self: False))
    body = ask(client, auth_header, ORDERS)
    assert script.part_prompts == [] and "plan" not in body, "изключено учене и никаква сметка: моделът не се пита за части"
    script.parts = parts_json(("Сметни колко ще ми излезе BMW X5 от САЩ за 12 000 $", "task"), ("напиши обява за нея.", "task"))
    body = ask(client, auth_header, "Сметни колко ще ми излезе BMW X5 от САЩ за 12 000 $ и също напиши обява за нея.")
    assert len(script.part_prompts) == 1 and body["plan"]["results"][0] == "готова сметка от калкулатора за внос"


def test_the_parts_are_read_while_the_memories_are_recalled(client, auth_header, web, monkeypatch) -> None:
    engine = client.app.state.engine
    recall, order_seen = engine.memory.recall, []

    async def slow_recall(*args, **kw):
        await asyncio.sleep(0.05)
        order_seen.append(len(script.part_prompts))
        return await recall(*args, **kw)

    monkeypatch.setattr(engine.memory, "recall", slow_recall)
    script = Script(client.app.state.llm, monkeypatch, "1. Мито. 2. Документи.")
    script.parts = ORDERS_JSON
    body = ask(client, auth_header, ORDERS)
    assert order_seen[0] == 1 and len(script.part_prompts) == 1, "едно четене, тръгнало преди спомените да са готови"
    assert body["plan"]["statuses"] == ["done", "done"]


# ----------------------------------------------------------------- the hook changes nothing for ordinary agency chat

ORDINARY = [
    "Здравей! Как си днес?",
    "Добро утро, Оникс. Как върви? Имаш ли нещо за мен?",
    "Благодаря ти, много ми помогна. До утре!",
    "Как си? Какво ново?",
    "Как да убедя клиента да подпише? Той се колебае, а също така иска отстъпка.",
    "Банката иска ли превод на документите? И също така трябва ли нотариална заверка?",
    "Купувачът иска 10% отстъпка. Продавачът дава максимум 5%. Как да ги сближа?",
    "Тристаен апартамент, 95 кв.м чиста площ, 110 кв.м обща. Етаж 3 от 5. Цена 120 000 €.",
    "Моля, напиши обява за двустаен апартамент в Габрово, 62 кв.м, 3 етаж, южно изложение, цена 68 000 €.",
    "Апартаментът е 65.5 кв.м. Цената е 72 000 €. Квадратурата включва ли мазето?",
    "Апартаментът е на 4-ти етаж. Асансьор няма. Цената е 55 000 €. Да го предложа ли на младото семейство?",
    "Имам три оферти: 85 000 €, 90 000 € и 95 000 €. Коя да приема?",
    "Двустаен 58 кв.м за 61 000 €, тристаен 82 кв.м за 89 000 € и мезонет 120 кв.м за 140 000 €.",
    "Етаж 1. Цена 85 000 €. Етаж 2. Цена 90 000 €. Кой да взема?",
    "Вариант 1. Двустаен за 85 000 €. Вариант 2. Тристаен за 110 000 €. Коя е средната цена на кв.м в Габрово?",
    "Офертата е 85 000 €, но клиентът дава 80 000 €. Или да го оставим?",
    "Банката предлага 2,9% за 25 години. ДСК дава 3,1%. Какво ще кажеш?",
    "Ипотечният кредит е за 20 години при 2,95% лихва. Месечната вноска е около 550 €.",
    "Лихвата е 2,9% или 3,5%? Коя оферта е по-добра? Срокът е 25 години.",
    "Купувачът има 30% самоучастие. Останалите 70% са от банката. Достатъчно ли е?",
    "Лихвата падна от 3,2% на 2,8%. Това е добра новина за клиентите с ипотека.",
    "Телефонът на клиента е 0888 123 456, обади му се утре.",
    "Звъни ми Иван Петров от 0899 555 777. Да му върна ли обаждане? Или да изчакам?",
    "ЕГН на купувача: 8501011234.",
    "ЕГН 8501011234, тел. 0888 123 456. Това ли трябва за договора? Или и нотариален акт?",
    "Обява № 12345 е продадена. Обява № 12346 е още активна.",
    "Виж обява № 4521 и обява № 4530. Коя е по-добра за инвестиция?",
    "Клиентът кара BMW 320d, Euro 5, 2012 г.",
    "Колата е Audi A4 2.0 TDI, 2015 г., Euro 6. Минала е 180 000 км и е на един собственик.",
    "Срещата е на 15.03.2026 в 10:30. Ще дойдеш ли?",
    "Кога е огледът? В 14:00 или в 16:00?",
    "Обади ми се днес в 17.30. Или утре в 9.30? Как ти е удобно?",
    "Добро утро! Днес имаме два огледа: 10:00 на ул. Опълченска 5 и 14:30 на бул. Априлов 12.",
    "Вчера в 15:00 имахме оглед. Днес в 11:00 имаме втори. Утре подписваме.",
    "Комисионата е 3% от цената, т.е. 2 550 €.",
    "Цената на кв.м в центъра е 1 200 €/кв.м. В квартал Младост е 950 €/кв.м.",
    "Вчера подписахме предварителния договор. Клиентът беше доволен.",
    "Ремонтът на покрива струваше 4 500 € миналата година. Боядисването излезе 1 200 €.",
    "Да вземем ли двустайния или тристайния? Бюджетът е 100 000 €.",
    "Клиентът иска двустаен или тристаен в Габрово до 90 000 €. Какво имаме?",
    "Какво мислиш, да намаля ли цената на двустайния? Или да изчакам още месец?",
    "Цената е 85 000 €, нали? Или беше 90 000 €?",
    "Документите са готови: нотариален акт, скица, данъчна оценка. Удостоверение за тежести взехме вчера.",
    "Колко е таксата при нотариуса за имот на стойност 85 000 €? А общинската такса?",
    "Виж, 1 етаж е с градина. 2 етаж е с тераса. Кое е по-търсено?",
    "Клиентът пита: 1. Колко е комисионата? 2. Кога може оглед?",
    "Огледът мина добре. Клиентът пита за паркомясто: има ли и колко струва?",
]


# Единственото от тези, което е истински две питания: кодът го разделя сам.
TWO_ASKS = "Колко е таксата при нотариуса за имот на стойност 85 000 €? А общинската такса?"


def test_ordinary_agency_chat_costs_no_reading_and_starts_no_plan(client, auth_header, web, monkeypatch) -> None:
    """The gate stays quiet or the code settles it alone: no model reading, nothing shown and nothing touched."""
    engine = client.app.state.engine
    agent = engine.agents.get_default()
    assert len(ORDINARY) >= 40 and engine.learner.enabled and agent, "проверката важи с включено учене и агент"
    script = Script(client.app.state.llm, monkeypatch)
    assert len([message for message in ORDINARY if gate(message)]) >= 5
    for message in ORDINARY:
        turn = engine._turn(TurnRequest(message=message), agent)
        turn.one_reading = engine._one_reading(turn)
        assert turn.one_reading == "", message
        if message == TWO_ASKS:
            assert turn.asks == ["Колко е таксата при нотариуса за имот на стойност 85 000 €?", "А общинската такса?"]
            continue
        emitted: list[dict] = []
        before = (list(turn.blocks), dict(turn.result), list(turn.notes))
        assert asyncio.run(engine._parts(turn, emitted.append)) is False, message
        assert emitted == [] and not turn.researches and not turn.tool_results, message
        assert (turn.blocks, turn.result, turn.notes) == before, message
    assert script.part_prompts == [] and script.readings == [] and script.prompts == []
    assert web == [], "нищо не се търси и не се смята предварително за обикновен разговор"


@pytest.mark.parametrize("message", [message for message in ORDINARY if gate(message) and message != TWO_ASKS])
def test_gated_ordinary_chat_answers_exactly_as_with_the_hook_off(client, auth_header, web, monkeypatch, message) -> None:
    engine = client.app.state.engine
    parts = engine._parts

    async def off(turn, emit):
        return False

    # Всеки от двата пътя тръгва от чист агент: наученото от първия иначе спестява проучването на втория.
    monkeypatch.setattr(engine, "_parts", off)
    Script(client.app.state.llm, monkeypatch, "Добре.")
    baseline = ask(client, auth_header, message, agent_id=new_agent(client, auth_header, "Без кука"))
    searched = list(web)
    web.clear()
    monkeypatch.setattr(engine, "_parts", parts)
    script = Script(client.app.state.llm, monkeypatch, "Добре.")
    body = ask(client, auth_header, message, agent_id=new_agent(client, auth_header, "С кука"))
    assert script.part_prompts == [] and script.readings == [] and len(script.prompts) == 1, "нито едно допълнително повикване"
    for key in ("reply", "route", "tools_used", "plan", "visual_card", "sources"):
        assert body.get(key) == baseline.get(key), key
    assert [row[:2] for row in web] == [row[:2] for row in searched], "същите проучвания, нито едно повече"
    assert "plan" not in body and "visual_card" not in body
    stored = client.get("/api/visual-cards", headers=auth_header, params={"conversation_id": body["session_id"]}).json()["cards"]
    assert stored == []


# ----------------------------------------------------------------- the code reads the parts, advice stays advice


def test_the_code_splits_only_whole_questions() -> None:
    assert plain_parts(TWO_PARTS) == ["Колко е митото за автомобили?", "колко е ДДС при внос на кола?"]
    assert plain_parts("Виж:\n1. Колко е митото за кола от САЩ?\n2. Какви документи трябват за КАТ?") is None, "„виж“ е молба: решава моделът"
    assert plain_parts("1. Колко е митото за кола от САЩ?\n2. Какви документи трябват за КАТ?") == ["Колко е митото за кола от САЩ?", "Какви документи трябват за КАТ?"]
    assert plain_parts("Банката предлага кредит. Колко е таксата? Какъв е срокът за отговор?") == ["Колко е таксата?", "Какъв е срокът за отговор?"]
    for message in (
        ORDERS,
        "Колко е митото за кола от САЩ и също какви документи трябват за КАТ? Кога да започна?",
        "Напиши обява за двустайния. Колко е таксата при нотариуса?",
        "Колко е митото за кола от САЩ? какви документи трябват за КАТ",
    ):
        assert plain_parts(message) is None, message
    # Описание, поздрав, благодарност и дума за разговор не са част; с една останала няма план.
    for message in ("Двустаен, 62 кв.м, 3 етаж. Колко струва?", "Благодаря! Как си? Колко е митото за кола от САЩ?", ""):
        assert plain_parts(message) == [], message


@pytest.mark.parametrize("talk", ["Как си днес?", "Как върви денят?", "Мога ли да те питам нещо?", "Имаш ли минутка?", "Какво правиш?"])
def test_small_talk_is_never_a_part(client, auth_header, web, monkeypatch, talk) -> None:
    question = "Колко е митото за кола от САЩ?"
    assert small_talk(talk) and small_talk(f"Здравей, Оникс! {talk}")
    assert plain_parts(f"Здравей, Оникс! {talk} {question}") == []
    # И когато моделът го нарече въпрос.
    assert grounded_parts(json.loads(parts_json((talk, "question"), (question, "question"))), f"{talk} {question}") == []
    script = Script(client.app.state.llm, monkeypatch, "Добре съм. Митото е 10% (customs.bg).")
    rows = events(client, auth_header, f"Здравей, Оникс! {talk} {question}")
    assert not any("plan" in row or "visual_card" in row or str(row.get("status", "")).startswith("Част ") for row in rows)
    assert len(script.prompts) == 1 and script.part_prompts == [] and len([row for row in web if row[0] == "search"]) == 1


def test_a_question_that_only_starts_like_small_talk_stays_a_part() -> None:
    message = "Как си с документите за КАТ? Колко е митото за кола от САЩ?"
    assert not small_talk("Как си с документите за КАТ?")
    assert plain_parts(message) == ["Как си с документите за КАТ?", "Колко е митото за кола от САЩ?"]


@pytest.mark.parametrize(
    "text",
    ["Мерси много, лека нощ!", "Благодаря ти, Оникс!", "Здравей, мила Оникс!", "Привет, скъпа Оникс!", "Благодаря предварително за помощта!"],
)
def test_a_courtesy_with_an_address_is_no_part(text) -> None:
    assert courtesy_only(text)
    parsed = json.loads(parts_json((text, "task"), ("Колко е митото за кола от САЩ?", "question")))
    assert grounded_parts(parsed, f"{text} Колко е митото за кола от САЩ?") == []


@pytest.mark.parametrize(
    "message",
    [
        "Как да отговоря на клиент, който казва, че е скъпо? Да сваля ли цената веднага?",
        "Как да започна разговора с наемателя? Да вдигна ли наема още сега?",
        "Как да започна разговора с наемателя? Наемът не е ли висок за квартала?",
    ],
)
def test_a_message_that_asks_for_advice_gets_no_plan_card_and_no_search(client, auth_header, web, monkeypatch, message) -> None:
    assert gate(message)
    script = Script(client.app.state.llm, monkeypatch, "Спокойно.")
    rows = events(client, auth_header, message)
    assert shown(rows) == "Спокойно." and web == [], [row for row in web if row[0] == "search"]
    assert not any("plan" in row or "visual_card" in row or str(row.get("status", "")).startswith("Част ") for row in rows)
    assert len(script.prompts) == 1 and script.part_prompts == [] and script.readings == []


# ----------------------------------------------------------------- sums and web checks in one message


def test_a_sum_and_a_fact_in_one_message_both_get_their_result(client, auth_header, web, monkeypatch) -> None:
    for message, plan in (
        ("Каква е вноската за кредит 100 000 евро при 4% за 20 години? Какви са лихвите в ДСК в момента?", ["готова сметка", "проучено: customs.bg"]),
        ("Каква е вноската за кредит 100 000 евро при 4% за 20 години и какви са лихвите в ДСК в момента?", None),
    ):
        web.clear()
        script = Script(client.app.state.llm, monkeypatch, "1. Вноската. 2. Лихвите.")
        body = ask(client, auth_header, message, agent_id=new_agent(client, auth_header, "Смесено"))
        assert body["tools_used"] == ["calculate"] and (body.get("plan") or {}).get("results") == plan, message
        assert [query.lower() for kind, query, _agent in web if kind == "search"] == ["какви са лихвите в дск в момента"], message
        prompt = "\n".join(item["content"] for item in script.prompts[-1])
        assert "605,98" in prompt and PAGE["title"] in prompt and len(script.prompts) == 1 and script.part_prompts == [], message
    # Сама сметка не тръгва да търси.
    web.clear()
    body = ask(client, auth_header, "Каква е вноската за кредит 100 000 евро при 4% за 20 години?")
    assert body["tools_used"] == ["calculate"] and web == []


def test_a_part_with_a_missing_number_says_what_is_missing(client, auth_header, web, monkeypatch) -> None:
    script = Script(client.app.state.llm, monkeypatch, "1. За колко години? 2. Митото е 10%.")
    body = ask(client, auth_header, "Каква е вноската за кредит 100 000 евро при 4%? Колко е митото за кола от САЩ?")
    assert body["plan"]["statuses"] == ["failed", "done"] and body["plan"]["results"][0].startswith("за сметката липсва: ")
    assert "срок" in body["plan"]["results"][0] and body["tools_used"] == []
    task = body["visual_card"]["payload"]["stages"][0]["subtasks"][0]
    assert task["done"] is False and "(не се подготви)" in task["text"]
    assert "за сметката липсва" in "\n".join(item["content"] for item in script.prompts[0])


def test_several_open_gates_cost_one_reading_before_the_answer(client, auth_header, web, monkeypatch) -> None:
    """Parts, sum and parameters at once: the model is asked at most once before it writes and never for what the code knows."""
    engine = client.app.state.engine
    cases = {
        # Кола със сметка и нова цена „ако“ без ясна стойност, плюс молба: спорят частите и параметрите.
        "Колко ще ми излезе BMW X5 от САЩ за 12 000 $ и също напиши обява за нея.": "parts",
        "Провери митото за кола от САЩ и също сметни вноската по кредита ми, около сто хиляди за двайсет години при четири процента.": None,
        TWO_PARTS: "",
        ORDERS: "parts",
    }
    for message, expected in cases.items():
        script = Script(client.app.state.llm, monkeypatch)
        turn = engine._turn(TurnRequest(message=message), engine.agents.get_default())
        reading = engine._one_reading(turn)
        assert reading in {"", "sum", "parts", "params"} and (expected is None or reading == expected), (message, reading)
        ask(client, auth_header, message)
        sums = [prompt for prompt in script.prompts if CALC_LINE in prompt[0]["content"]]
        before = len(script.part_prompts) + len(script.readings) + len(sums)
        assert before == (1 if reading else 0) and len(script.prompts) - len(sums) == 1 and len(script.logic_prompts) <= 1, (message, reading, before)
