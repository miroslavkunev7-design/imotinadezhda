"""Instruction following: the limits the person puts on the answer reach the model last and hold in what is shown."""

import pytest
from test_params import EVERYDAY_CHAT, REVIEW_SENTENCES
from test_stage15_chat import Script, ask, events, shown, web  # noqa: F401 - web е fixture
from test_stage22_calls import extra_calls
from test_subtasks import ORDINARY

from core.cognitive.instructions import Limits, keep_to, limits_block, limits_for, limits_of

LONG = "Ипотеката е кредит срещу имот. Банката вписва тежест върху имота. Ако не плащаш, тя може да го продаде. Затова се смята внимателно."
IDEAS = "Ето идеи:\n1. Слънчев дом\n2. Тих квартал\n   - с градина\n3. До парка\n4. Нов старт\n5. Уют\n\nКоя ти харесва?"


@pytest.mark.parametrize(
    ("message", "limits"),
    [
        ("Какво е ипотека? Отговори с едно изречение.", Limits(sentences=1)),
        ("Обясни ипотеката в две изречения", Limits(sentences=2)),
        ("Какво е ипотека? Най-много 2-3 изречения.", Limits(sentences=3)),
        ("Обясни ми с две думи какво е ипотека", Limits(sentences=2)),
        ("Напиши обява до 50 думи за двустайния", Limits(words=50)),
        ("Напиши SMS до клиента до 160 знака", Limits(chars=160)),
        ("Отговори с една дума", Limits(words=1)),
        ("Отговори само с да или не: има ли мито за кола от Германия?", Limits(yes_no=True)),
        ("Дай ми три идеи за заглавие", Limits(items=3)),
        ("Обобщи в 5 точки", Limits(items=5)),
        ("Дай ми 3 кратки варианта за слоган без емоджи", Limits(items=3, no_emoji=True)),
        ("Сравни ги без таблица", Limits(no_table=True)),
        ("Разкажи ми за Габрово без списък", Limits(no_list=True)),
        ("Напиши имейл на немски до наемателя", Limits(language="немски")),
        ("Напиши обява, но не споменавай ремонта и цената.", Limits(never=("ремонта", "цената"))),
        ("Не споменавай ремонта и напиши обявата по-весело", Limits(never=("ремонта",))),
        # Разказ и описание не са изискване, а два различни броя се оставят на модела.
        ("Клиентът писа с две изречения, че се отказва.", Limits()),
        ("Имам текст от 50 думи", Limits()),
        ("Имаме 3 варианта, кой да взема?", Limits()),
        ("С една дума казано, отказах се.", Limits()),
        ("Дай ми 3 заглавия и 2 описания", Limits()),
        ("Апартамент с два етажа и три стаи", Limits()),
        ("Търся апартамент на английски двор", Limits()),
    ],
)
def test_only_what_is_said_outright_is_a_limit(message, limits) -> None:
    assert limits_of(message) == limits


def test_ordinary_talk_holds_no_limits() -> None:
    for message in [*EVERYDAY_CHAT, *REVIEW_SENTENCES, *ORDINARY]:
        assert not limits_of(message) and limits_block(limits_of(message)) == "", message


def test_a_limit_for_the_whole_talk_stays_until_a_newer_word() -> None:
    earlier = ["Занапред отговаряй с едно изречение и без емоджи.", "Какво е ипотека?"]
    assert limits_for("Какво е нотариус?", earlier) == Limits(sentences=1, no_emoji=True)
    assert limits_for("Обясни подробно какво е ипотека", earlier) == Limits(no_emoji=True)
    assert limits_for("Дай ми три идеи", earlier) == Limits(items=3, no_emoji=True)
    assert limits_for("Отговори в три изречения, може с емоджи", earlier) == Limits(sentences=3)
    # Казаното за един отговор важи само за него.
    assert limits_for("А какво е нотариус?", ["Какво е ипотека? Отговори с едно изречение."]) == Limits()


def test_the_answer_is_cut_only_at_a_whole_sentence() -> None:
    assert keep_to(LONG, Limits(sentences=1)) == "Ипотеката е кредит срещу имот."
    assert keep_to(LONG, Limits(sentences=2)).endswith("тежест върху имота.")
    assert keep_to(LONG, Limits(words=12)) == "Ипотеката е кредит срещу имот. Банката вписва тежест върху имота."
    assert keep_to(LONG, Limits(chars=40)) == "Ипотеката е кредит срещу имот."
    address = "Имотът е на ул. Опълченска 5 в гр. Габрово и е 62 кв.м. Цената е 68 000 €."
    assert keep_to(address, Limits(sentences=1)) == "Имотът е на ул. Опълченска 5 в гр. Габрово и е 62 кв.м."
    # Едно дълго изречение, списък и таблица не се режат по средата.
    for text, limits in ((LONG.replace(". ", ", "), Limits(words=5)), (IDEAS, Limits(sentences=1)), ("| а | б |\n|---|---|\n| 1 | 2 |\nКрай. Още.", Limits(sentences=1))):
        assert keep_to(text, limits) == text
    assert keep_to(LONG, Limits()) == LONG and keep_to("", Limits(sentences=1)) == ""


def test_the_form_is_repaired_without_changing_a_word() -> None:
    assert keep_to(IDEAS, Limits(items=3)) == "Ето идеи:\n1. Слънчев дом\n2. Тих квартал\n   - с градина\n3. До парка\n\nКоя ти харесва?"
    assert keep_to("- а а\n- б б\n- в в", Limits(items=2)) == "- а а\n- б б" and keep_to("1. едно", Limits(items=3)) == "1. едно"
    assert keep_to("Чудесно! 🎉 Успех 👍🏽.", Limits(no_emoji=True)) == "Чудесно! Успех."
    assert keep_to("Сметка:\n| Ред | Сума |\n|---|---|\n| Мито | 1 200 € |\n| ДДС | 2 640 € |", Limits(no_table=True)) == "Сметка:\nМито: 1 200 €\nДДС: 2 640 €"
    assert keep_to("Плюсове:\n- тих квартал\n- гараж", Limits(no_list=True)) == "Плюсове: тих квартал. гараж."
    assert keep_to("## Имот\n**Цена:** 68 000 €", Limits(plain=True)) == "Имот\nЦена: 68 000 €"
    assert keep_to("Не, от Европейския съюз няма мито.", Limits(yes_no=True)) == "Не."
    assert keep_to("Не мога да потвърдя това.", Limits(yes_no=True)) == "Не мога да потвърдя това.", "несигурното не става „Не.“"
    assert keep_to("Да, разбира се.", Limits(words=1)) == "Да." and keep_to("Зависи от банката", Limits(words=1)) == "Зависи от банката"


def test_what_must_not_be_mentioned_leaves_the_answer() -> None:
    advert = "Продава се двустаен в центъра. Има тераса и мазе. Нуждае се от ремонт. Обади се за оглед."
    assert keep_to(advert, Limits(never=("ремонта",))) == "Продава се двустаен в центъра. Има тераса и мазе. Обади се за оглед."
    assert keep_to("Нуждае се от ремонт.", Limits(never=("ремонта",))) == "Нуждае се от ремонт.", "останало нищо не е отговор"


def test_the_limits_reach_the_model_last_and_hold_on_the_screen(client, auth_header, web, monkeypatch) -> None:
    script = Script(client.app.state.llm, monkeypatch, LONG, IDEAS)
    rows = events(client, auth_header, "Какво е ипотека? Отговори с едно изречение.")
    assert shown(rows) == "Ипотеката е кредит срещу имот."
    asked = script.prompts[0]
    assert "точно едно изречение" in asked[-2]["content"] and asked[-1]["content"].startswith("Какво е ипотека?"), "изискването стои точно преди въпроса"
    body = ask(client, auth_header, "Дай ми три идеи за заглавие на обява.")
    assert body["reply"].count("\n") == 6 and "4." not in body["reply"] and "Коя ти харесва?" in body["reply"]
    assert len(script.prompts) == 2 and extra_calls(script) == (0, 0), "спазването не струва второ писане"
    saved = client.get(f"/api/sessions/{body['session_id']}/messages", headers=auth_header)
    assert saved.status_code != 200 or "Нов старт" not in saved.text


def test_a_standing_limit_holds_in_the_next_answers(client, auth_header, web, monkeypatch) -> None:
    script = Script(client.app.state.llm, monkeypatch, "Добре.", LONG, LONG)
    session = ask(client, auth_header, "Занапред отговаряй с едно изречение.")["session_id"]
    assert ask(client, auth_header, "Какво е ипотека?", session_id=session)["reply"] == "Ипотеката е кредит срещу имот."
    assert ask(client, auth_header, "Обясни ми подробно какво е ипотека", session_id=session)["reply"] == LONG
    assert "Изисквания на човека" not in "\n".join(item["content"] for item in script.prompts[-1])


def test_a_warning_of_the_checks_is_never_cut_away(client, auth_header, web, monkeypatch) -> None:
    script = Script(client.app.state.llm, monkeypatch, "Намерих тристаен за 85 000 €. Близо е до парка.", logic={"confirmed": [1]})
    reply = ask(client, auth_header, "Търся тристаен апартамент в Габрово до 80 000 евро. Отговори с едно изречение.")["reply"]
    assert reply.startswith("Намерих тристаен за 85 000 €.\n\n**Проверка на логиката:**") and "парка" not in reply
    assert len(script.logic_prompts) == 1
