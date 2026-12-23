"""Module 1 as a person meets it: free text through /api/chat, one conversation per component, no extra model calls."""

import pytest
from test_followups import searched
from test_stage15_chat import EVERYTHING, Script, ask, web  # noqa: F401 - web е fixture
from test_stage22_calls import extra_calls

from core.auto_learn import research_need


def material(script: Script) -> str:
    return "\n".join(item["content"] for item in script.prompts[-1][:-1])


@pytest.mark.parametrize(
    ("message", "tool", "search", "in_prompt"),
    [
        ("Колко ще ми излезе БМВ Х5 от САЩ за 12 хиляди долара до България?", "calculate_car_import", "", "Готова сметка от калкулатора за внос"),
        ("колко ми е вноската ако взема 100000 евро за 20 години при 3 процента", "calculate", "", "Месечна вноска: 554,60 €"),
        ("Каква е лихвата по жилищните кредити в ДСК?", "", "Каква е лихвата по жилищните кредити в ДСК", "10 на сто"),
        ("Търся двустаен в Габрово, до 70 000 евро съм", "", "", "цена до 70 000 евро, 2 стаи, град Габрово"),
        ("Направи ми план за продажба на апартамента", "", "", "сложи като ранна стъпка „Уточни"),
        ("Днес ми беше тежко, кажи ми нещо хубаво с едно изречение", "", "", "точно едно изречение"),
        ("Добро утро! Как си?", "", "", ""),
    ],
)
def test_free_text_leads_to_what_the_person_means(client, auth_header, web, monkeypatch, message, tool, search, in_prompt) -> None:
    script = Script(client.app.state.llm, monkeypatch, "Ето.")
    body = ask(client, auth_header, message)
    assert body["tools_used"] == ([tool] if tool else body["tools_used"]) and ("calculate" in str(body["tools_used"])) == bool(tool)
    assert searched(web) == ([search] if search else []) and in_prompt in material(script)
    assert extra_calls(script)[0] == 0


@pytest.mark.parametrize(
    ("answer", "added"),
    [
        ("Капарото е 10 000 €, остават 95 000 €.", "\n\n**Точната сметка:** 100 000 - 10% = 90 000."),
        ("Сметнах го.", "\n\n**Точната сметка:** 100 000 - 10% = 90 000."),
        ("Остават 90 000 € след капарото.", ""),
        ("Остават около 90 хил. €", ""),
    ],
)
def test_the_exact_result_stands_in_the_answer_whatever_the_model_wrote(client, auth_header, web, monkeypatch, answer, added) -> None:
    script = Script(client.app.state.llm, monkeypatch, answer)
    assert ask(client, auth_header, "Цената е 100 000 евро, капарото 10%, колко остава?")["reply"] == answer + added
    assert not web and extra_calls(script) == (0, 0)


def test_a_decision_of_the_person_is_talked_over_not_searched() -> None:
    for message in (
        "Да сваля ли цената с 5 000 евро?",
        "Какво мислиш, да намаля ли цената на двустайния? Или да изчакам още месец?",
        "Цената е 85 000 €, нали? Или беше 90 000 €?",
        "Лихвата е 2,9% или 3,5%? Коя оферта е по-добра? Срокът е 25 години.",
        "Имам наемател, който не си плаща наема. Какво да правя?",
        "Клиентът пита за цената, какво да му кажа?",
        "Етаж 1. Цена 85 000 €. Етаж 2. Цена 90 000 €. Кой да взема?",
    ):
        assert research_need(message) is None, message


def test_a_question_about_the_rules_or_the_market_is_still_checked() -> None:
    for message, query in (
        ("Трябва ли да плащам данък, ако продам жилището си?", None),
        ("Какъв е срокът да подам декларация?", None),
        ("Ще платя ли 2 000 евро мито?", None),
        ("Имаме оферта 3,2% от ОББ. Каква е лихвата в ДСК в момента?", "Каква е лихвата в ДСК в момента"),
        ("Вариант 1. Двустаен за 85 000 €. Вариант 2. Тристаен за 110 000 €. Коя е средната цена на кв.м в Габрово?", "Коя е средната цена на кв.м в Габрово"),
        ("Купих кола за 8 000 евро от Германия. Колко е данъкът?", "Купих кола за 8 000 евро от Германия. Колко е данъкът"),
    ):
        need = research_need(message)
        assert need and (query is None or need.query == query), message


def test_one_talk_uses_every_part_of_the_module(client, auth_header, web, monkeypatch) -> None:
    """Looks for a flat, changes the limits, computes, plans, moves the plan on and keeps the asked form of the answer."""
    plan = "Ето план:\n1. Направи оглед на апартамента\n2. Сметни вноската по кредита\n3. Подпиши предварителен договор\n4. Плати на нотариуса"
    script = Script(
        client.app.state.llm, monkeypatch,
        "Разбрах.", "Добре.", "Ето тристаен за 85 000 €.", plan, "Вноската е готова.", "Следва договорът.", "Ипотеката е тежест върху имота. Банката я вписва. Пази се.",
        logic=EVERYTHING,
    )
    session = ask(client, auth_header, "Търся двустаен апартамент в Габрово до 70 000 евро")["session_id"]

    def say(message: str) -> dict:
        return ask(client, auth_header, message, session_id=session)

    say("нека е в Севлиево")
    assert "цена до 70 000 евро, 2 стаи, град Севлиево (променено сега: град)" in material(script)
    warned = say("до 60 хиляди")["reply"]
    assert "цена до 60 000 евро" in material(script)
    assert "**Проверка на логиката:**" in warned and "(до 60 хиляди)" in warned, "предложеното е над новата граница"
    card = say("Направи ми план за покупката")["visual_card"]
    assert [task["done"] for stage in card["payload"]["stages"] for task in stage["subtasks"]] == [False] * 4
    card = say("Каква е вноската за кредит 50 000 евро за 20 години при 3%?")["visual_card"]
    assert "Месечна вноска: 277,30 €" in material(script)
    assert [task["done"] for stage in card["payload"]["stages"] for task in stage["subtasks"]] == [False, True, False, False]
    card = say("Огледът мина, готово. Какво следва?")["visual_card"]
    assert [task["done"] for stage in card["payload"]["stages"] for task in stage["subtasks"]] == [True, True, False, False]
    assert "Подпиши предварителен договор" in material(script)
    assert say("Какво е ипотека? С едно изречение.")["reply"] == "Ипотеката е тежест върху имота."
    assert len(script.logic_prompts) == 1 and not script.readings and not script.part_prompts and len(script.prompts) == 7
