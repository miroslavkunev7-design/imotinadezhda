"""How many times the local model is asked in one turn: never more than once before the answer and once after it,
and not at all beside the answer itself for ordinary talk. On the server's processor every such call is half a minute."""

import pytest
from test_params import EVERYDAY_CHAT
from test_stage15_chat import Script, ask, new_agent, web  # noqa: F401 - web е fixture
from test_subtasks import CALC_LINE, ORDERS, ORDERS_JSON, ORDINARY

GREETINGS_AND_ADVICE = [
    "Здравей!",
    "Здравей, Оникс! Как си днес?",
    "Добро утро! Как върви?",
    "Привет, скъпа Оникс!",
    "Благодаря ти много!",
    "Мерси, лека нощ!",
    "Какво правиш?",
    "Имаш ли минутка?",
    "Мога ли да те питам нещо?",
    "Супер, до утре!",
    "Ок, разбрах.",
    "Ха-ха, добре.",
    "Разкажи ми виц.",
    "Кажи ми нещо мило.",
    "Как да убедя клиента да подпише?",
    "Как да отговоря на клиент, който казва, че е скъпо?",
    "Как да започна разговора с наемателя?",
    "Как да отговоря на клиент, който казва, че е скъпо? Да сваля ли цената веднага?",
    "Как да започна разговора с наемателя? Да вдигна ли наема още сега?",
    "Какво мислиш, да намаля ли цената на двустайния? Или да изчакам още месец?",
    "Да сваля ли цената с 5 000 евро?",
    "Коя оферта да приема: 85 000 € или 90 000 €?",
    "Как да подготвя апартамента за оглед?",
    "Напиши кратка обява за двустаен в Габрово, 62 кв.м, за 68 000 €.",
    "Напиши учтив имейл до купувача, че огледът е утре в 10:30.",
    "Преведи на английски: Апартаментът е на втория етаж.",
    "Дай ми три идеи за заглавие на обява.",
    "Обясни ми с две думи какво е ипотека.",
    "А по-кратко?",
    "Направи го по-весело.",
    "Не ми хареса, опитай пак.",
    "Защо мислиш така?",
    "Сигурна ли си?",
    "Да.",
    "Не, благодаря.",
    "Продължи.",
    "Коя си ти?",
    "Как се казваш? Откъде си?",
    "Какво можеш да правиш?",
    "До утре!",
    "Какво да кажа на клиент, който бърза, а също се колебае?",
    "Помогни ми да се успокоя преди огледа.",
]


def extra_calls(script: Script) -> tuple[int, int]:
    """(before the answer, after it), without the writes themselves."""
    sums = [prompt for prompt in script.prompts if CALC_LINE in prompt[0]["content"]]
    return len(script.part_prompts) + len(script.readings) + len(sums), len(script.logic_prompts) + script.extractions


def test_greetings_advice_and_small_talk_cost_no_extra_call(client, auth_header, web, monkeypatch) -> None:
    assert len(GREETINGS_AND_ADVICE) >= 40
    for message in GREETINGS_AND_ADVICE:
        script = Script(client.app.state.llm, monkeypatch)
        ask(client, auth_header, message, agent_id=new_agent(client, auth_header, "Разговор"))
        assert extra_calls(script) == (0, 0) and len(script.prompts) == 1, message


def test_ordinary_agency_messages_cost_none_before_and_at_most_one_after(client, auth_header, web, monkeypatch) -> None:
    """After a message that tells something („Клиентът кара BMW 320d“) only the memory may read it, once."""
    for message in [*ORDINARY, *EVERYDAY_CHAT]:
        script = Script(client.app.state.llm, monkeypatch)
        ask(client, auth_header, message, agent_id=new_agent(client, auth_header, "Агенция"))
        before, after = extra_calls(script)
        assert before == 0 and after <= 1 and len(script.logic_prompts) == 0 and len(script.prompts) == 1, message


def test_one_conversation_of_follow_ups_costs_no_extra_call(client, auth_header, web, monkeypatch) -> None:
    session, agent = None, new_agent(client, auth_header, "Поредица")
    script = Script(client.app.state.llm, monkeypatch)
    talk = (
        "Колко ще ми излезе BMW X5 от САЩ за 12 000 $?", "а ако е 15 000 евро?", "а от Германия?", "а в лева?",
        "Каква е вноската за кредит 100 000 евро при 4% за 20 години?", "а на 180 месеца?", "Благодаря!",
    )
    for message in talk:
        session = ask(client, auth_header, message, agent_id=agent, **({"session_id": session} if session else {}))["session_id"]
    assert extra_calls(script) == (0, 0) and len(script.prompts) == len(talk)


def test_a_checked_answer_spends_the_one_call_after_it(client, auth_header, web, monkeypatch) -> None:
    """The logic check asked the model once: the memory does not ask a second time, unless the person said „запомни“."""
    told, over = "Търся тристаен апартамент в Габрово до 80 000 евро.", "Намерих хубав тристаен в центъра за 85 000 €."
    script = Script(client.app.state.llm, monkeypatch, over)
    ask(client, auth_header, told)
    assert extra_calls(script) == (0, 1) and script.extractions == 0 and len(script.prompts) == 1
    script = Script(client.app.state.llm, monkeypatch, over)
    ask(client, auth_header, f"Запомни: {told}")
    assert script.extractions == 1
    script = Script(client.app.state.llm, monkeypatch, "Намерих тристаен за 78 000 €.")
    ask(client, auth_header, told)
    assert script.logic_prompts == [] and script.extractions == 1, "без съмнение за проверка паметта си работи"


@pytest.mark.parametrize("answer", [ORDERS_JSON, '{"parts": []}', "счупено {"])
def test_a_reading_that_brings_nothing_is_not_followed_by_another(client, auth_header, web, monkeypatch, answer) -> None:
    script = Script(client.app.state.llm, monkeypatch)
    script.parts = answer
    ask(client, auth_header, ORDERS)
    assert extra_calls(script)[0] == 1 and len(script.prompts) == 1
