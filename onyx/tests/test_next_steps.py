"""Planning: the steps the person asked for are kept with ticks, „готово“ moves them on and „какво следва?“ picks the next."""

import json

import pytest
from test_stage15_chat import PAGE, Script, ask, events, new_agent, shown, web  # noqa: F401 - web е fixture
from test_stage22_calls import extra_calls

from core.cognitive.next_steps import (
    PLAN_RULE,
    PlanBoard,
    answered_by,
    asks_next,
    finished_by,
    goal_of,
    plan_card,
    steps_of,
    wants_plan,
)
from core.cognitive.subtasks import PlanError, make_plan, run_plan
from core.visual_cards import validate_card

STEPS = [
    "Направи снимки на апартамента",
    "Извади актуална скица и данъчна оценка",
    "Провери таксата при нотариуса за имот",
    "Публикувай обявата в сайтовете",
    "Подпиши предварителен договор с купувача",
    "Обади се на нотариуса за час",
]
ORDER = "Направи ми план за продажба на апартамента."
ANSWER = "Ето план:\n\n" + "\n".join(f"{index}. **{text}.**\n   - подробност" for index, text in enumerate(STEPS, start=1)) + "\n\nУспех!"


def ticked(message: str, last: str = "") -> list[str]:
    return [task["id"] for task in finished_by(message, plan_card("продажба на апартамента", STEPS), last)]


def blob(script: Script) -> str:
    return "\n".join(item["content"] for item in script.prompts[-1])


def done(card: dict) -> list[bool]:
    return [task["done"] for stage in card["payload"]["stages"] for task in stage["subtasks"]]


def test_an_event_that_passed_and_another_form_of_the_word_tick_the_step() -> None:
    plan = plan_card("покупка", ["Направи оглед на апартамента", "Сметни вноската по кредита", "Плати на нотариуса"])
    for message in ("Огледът мина.", "Огледът мина добре, готово", "Огледът приключи"):
        assert [task["id"] for task in finished_by(message, plan)] == ["step-1"], message
    for message in ("Огледът мина ли?", "Времето мина неусетно", "Минах през нотариуса да питам", "Огледът още не е минал"):
        assert not finished_by(message, plan), message
    chosen = plan_card("покупка на апартамент", ["Избери имот", "Виж тежестите в регистъра", "Махни старите мебели"])
    for message, step in (("Избрах имота", "Избери имот"), ("Видях тежестите", "Виж тежестите в регистъра"), ("Махнахме старите мебели", "Махни старите мебели")):
        assert [task["text"] for task in finished_by(message, chosen)] == [step], message
    for message in ("Избрах цвета", "Видях съседа"):
        assert not finished_by(message, chosen), message
    # „кредита“ и „кредит“ са една дума.
    assert [task["text"] for task in answered_by("Каква е вноската за кредит 50 000 евро за 20 години при 3%?", plan)] == ["Сметни вноската по кредита"]


# ----------------------------------------------------------------- the words


def test_a_plan_is_asked_for_in_words_not_drawn() -> None:
    for message in (ORDER, "Какви са стъпките за покупка на имот?", "Обясни ми стъпка по стъпка", "Какво трябва да направя, за да продам колата?", "Искам план за днес"):
        assert wants_plan(message), message
    for message in ("Искам план на апартамента", "Дай ми погасителен план", "Плановете ми са други", "Имам план да купя имот", "Как си?", ""):
        assert not wants_plan(message), message
    assert goal_of(ORDER) == "продажба на апартамента" and goal_of("Какво трябва да направя, за да продам колата?") == "продам колата"
    assert goal_of("Направи план") == "Направи план"


def test_what_comes_next_is_a_short_question_about_the_plan() -> None:
    for message in ("Какво следва?", "Докъде стигнахме?", "Какво остава?", "Каква е следващата стъпка?", "Готово, какво следва?", "Какво да правя сега?"):
        assert asks_next(message), message
    for message in ("Какво остава от сумата?", "Колко остава за плащане?", "Какво следва по закон, ако купувачът не плати в срок и не се яви пред нотариуса в уговорения ден?"):
        assert not asks_next(message), message


def test_the_steps_are_the_longest_numbered_list_of_the_answer() -> None:
    assert steps_of(ANSWER) == [f"{text}." for text in STEPS]
    assert steps_of("## Подготовка\n1. Снимки\n2. Скица\n## Продажба\n1. Обява\n2. Огледи\n3. Договор") == ["Обява", "Огледи", "Договор"]
    assert steps_of("Стъпка 1: Снимки\nСтъпка 2: Скица\nСтъпка 3: Обява в [сайта](https://a.bg)") == ["Снимки", "Скица", "Обява в сайта"]
    for reply in ("1. едно\n2. две", "Няма списък.", "", "3. три\n4. четири\n5. пет", "\n".join(f"{index}. стъпка" for index in range(1, 30))):
        assert steps_of(reply) == [], reply
    assert max(map(len, steps_of("\n".join(f"{index}. {'дълго описание ' * 40}" for index in range(1, 5))))) <= 160


@pytest.mark.parametrize(
    ("message", "ids"),
    [
        ("Готово, снимките са направени.", ["step-1"]),
        ("Направих снимките", ["step-1"]),
        ("Снимките са готови, какво следва?", ["step-1"]),
        ("Скицата и данъчната оценка са извадени", ["step-2"]),
        ("Извадих актуалната скица от кадастъра", ["step-2"]),
        ("Публикувах обявата вчера", ["step-4"]),
        ("Подписахме предварителния договор", ["step-5"]),
        ("Обадих се на нотариуса", ["step-6"]),
        ("Обявата и снимките са готови", ["step-1", "step-4"]),
        ("Свърших със снимките, но обявата още не е готова", ["step-1"]),
        ("Стъпка 2 е готова", ["step-2"]),
        ("Стъпки 1-3 са готови", ["step-1", "step-2", "step-3"]),
        ("Първата стъпка е готова", ["step-1"]),
        ("Всичко е готово!", [f"step-{index}" for index in range(1, 7)]),
        # Отказ, намерение, чужда вещ, друг глагол или две възможни стъпки: нищо не се отмята.
        ("Не съм направил снимките", []),
        ("Обещах да направя снимките", []),
        ("Забравих снимките", []),
        ("Ще публикувам обявата утре", []),
        ("Снимките готови ли са?", []),
        ("Видях обявата", []),
        ("Договорът с наемателя е подписан", []),
        ("Апартаментът е готов", []),
        ("Продадохме колата", []),
        ("Купувачът беше на оглед", []),
        ("Стъпка 9 е готова", []),
        ("Благодаря!", []),
    ],
)
def test_only_the_step_the_person_names_as_finished_is_ticked(message, ids) -> None:
    assert ticked(message) == ids


def test_a_bare_done_ticks_only_the_step_the_last_answer_named() -> None:
    assert ticked("Готово", f"Следваща стъпка: {STEPS[0]}.") == ["step-1"]
    assert ticked("Готово, какво следва?", f"Следва: {STEPS[0]}") == ["step-1"]
    assert ticked("Готово", "Радвам се!") == [] and ticked("Готово", STEPS[3]) == []


def test_a_looked_up_step_is_the_one_asked_about() -> None:
    card = plan_card("продажба", STEPS)
    assert [task["id"] for task in answered_by("Колко е таксата при нотариуса за имот на стойност 85 000 €?", card)] == ["step-3"]
    assert answered_by("Каква е таксата?", card) == [] and answered_by("Публикувай обявата в сайтовете", card) == [], "само стъпка за проверка"


@pytest.mark.asyncio
async def test_the_next_steps_follow_from_what_did_not_come() -> None:
    plan = make_plan("две неща", ["Каква е вноската за кредит 100 000 евро при 4%?", "Колко е митото за кола от САЩ?", "Кога да започна?"])

    async def work(step):
        if step.id == "part-1":
            raise PlanError("за сметката липсва: срокът", missing="срокът", tool="calculate")
        if step.id == "part-2":
            raise PlanError("Търсенето в интернет не успя")
        return ""

    await run_plan(plan, work, lambda _row: None, lambda _final: None)
    ahead = ["Кажи срокът, за да сметна „Каква е вноската за кредит 100 000 евро при 4%?“", "Опитай пак „Колко е митото за кола от САЩ?“: Търсенето в интернет не успя"]
    assert plan.as_dict()["next"] == ahead and all(text in plan.prompt() for text in ahead)
    card = validate_card(plan.as_card())
    assert [stage["title"] for stage in card["stages"]] == ["Части на въпроса", "Следващи стъпки"]
    assert [(task["text"], task["done"], task.get("tool")) for task in card["stages"][1]["subtasks"]] == [(ahead[0], False, "calculate"), (ahead[1], False, None)]


def test_a_broken_store_is_silence() -> None:
    class Broken:
        def list(self, *_args):
            raise RuntimeError("базата е спряна")

        create = save_payload = list

    board = PlanBoard(Broken(), "conv", "agent")
    assert board.current() is None and board.create("цел", STEPS) is None
    assert board.tick({"id": "1", "payload": plan_card("цел", STEPS)}, []) is None
    assert PlanBoard(None, "conv", None).current() is None and PlanBoard(Broken(), None, None).current() is None


# ----------------------------------------------------------------- through the chat


def test_a_plan_is_kept_moved_on_and_continued(client, auth_header, web, monkeypatch) -> None:
    script = Script(client.app.state.llm, monkeypatch, ANSWER, "Чудесно, отбелязах.", "Следва скицата.", "Супер.", "Остават още.")
    agent = new_agent(client, auth_header, "План")
    rows = events(client, auth_header, ORDER, agent_id=agent)
    session = rows[0]["session_id"]
    assert PLAN_RULE in blob(script) and shown(rows).startswith("Ето план:")
    card = [row["visual_card"] for row in rows if "visual_card" in row][-1]
    assert card["payload"]["title"] == "План: продажба на апартамента" and [task["text"] for task in card["payload"]["stages"][0]["subtasks"]] == [f"{text}." for text in STEPS]
    assert done(card) == [False] * 6

    def say(message: str) -> dict:
        return ask(client, auth_header, message, agent_id=agent, session_id=session)

    body = say("Готово, снимките са направени.")
    assert done(body["visual_card"]) == [True, *[False] * 5] and body["visual_card"]["id"] == card["id"], "същата карта, не нова"
    assert "Човекът току-що каза, че е готово и е отбелязано: Направи снимки на апартамента" in blob(script)
    assert "Следваща стъпка: Извади актуална скица и данъчна оценка" in blob(script)

    # Отметнатото в Studio също се вижда, когато човекът попита какво следва.
    patched = client.patch(f"/api/visual-cards/{card['id']}/subtask", headers=auth_header, params={"agent_id": agent}, json={"subtask_id": "step-2", "done": True})
    assert patched.status_code == 200
    body = say("Какво следва?")
    assert "готови 2 от 6 стъпки" in blob(script) and "Следваща стъпка: Провери таксата при нотариуса за имот" in blob(script)
    assert done(body["visual_card"]) == [True, True, *[False] * 4] and web == []

    # Проверката, която стъпката искаше, е направена: тя се отмята с източника.
    body = say("Колко е таксата при нотариуса за имот на стойност 85 000 €?")
    assert done(body["visual_card"]) == [True, True, True, *[False] * 3] and body["sources"][0]["url"] == PAGE["url"]
    say("Докъде стигнахме?")
    assert "Провери таксата при нотариуса за имот. (проучено: customs.bg)" in blob(script) and "готови 3 от 6 стъпки" in blob(script)
    assert extra_calls(script)[0] == 0 and script.logic_prompts == [] and len(script.prompts) == 5, "планирането не струва нито едно питане"
    stored = client.get("/api/visual-cards", headers=auth_header, params={"conversation_id": session, "agent_id": agent}).json()["cards"]
    assert len(stored) == 1


def test_a_number_given_later_finishes_the_waiting_part(client, auth_header, web, monkeypatch) -> None:
    Script(client.app.state.llm, monkeypatch, "1. За колко години? 2. Митото е 10%.", "Ето вноската.")
    first = ask(client, auth_header, "Каква е вноската за кредит 100 000 евро при 4%? Колко е митото за кола от САЩ?")
    assert first["plan"]["next"][0].startswith("Кажи срокът") and done(first["visual_card"]) == [False, True, False]
    second = ask(client, auth_header, "Каква е вноската за кредит 100 000 евро при 4% за 20 години?", session_id=first["session_id"])
    assert second["tools_used"] == ["calculate"] and done(second["visual_card"]) == [True, True, True]
    assert "не се подготви" not in json.dumps(second["visual_card"], ensure_ascii=False)


def test_ordinary_talk_leaves_the_plan_alone(client, auth_header, web, monkeypatch) -> None:
    script = Script(client.app.state.llm, monkeypatch, ANSWER)
    session = ask(client, auth_header, ORDER)["session_id"]
    for message in ("Благодаря!", "Не съм направил снимките.", "Вчера подписахме договора с наемателя.", "Как да отговоря на купувача?", "Какво остава от сумата?"):
        body = ask(client, auth_header, message, session_id=session)
        assert "visual_card" not in body and "Планът на този разговор" not in blob(script), message
    # Без план в разговора „Какво следва?“ е обикновен въпрос.
    body = ask(client, auth_header, "Какво следва?")
    assert "visual_card" not in body and "Планът на този разговор" not in blob(script)


def test_an_answer_without_steps_keeps_no_card(client, auth_header, web, monkeypatch) -> None:
    Script(client.app.state.llm, monkeypatch, "Първо ми кажи кой апартамент продаваме.")
    assert "visual_card" not in ask(client, auth_header, ORDER)
    Script(client.app.state.llm, monkeypatch, ANSWER)
    assert "visual_card" not in ask(client, auth_header, "Опиши апартамента."), "списък без молба за план не е план"


def test_one_agents_plan_is_not_seen_by_another(client, auth_header, web, monkeypatch) -> None:
    script = Script(client.app.state.llm, monkeypatch, ANSWER)
    session = ask(client, auth_header, ORDER, agent_id=new_agent(client, auth_header, "Първи"))["session_id"]
    other = client.post("/api/chat", headers=auth_header, json={"message": "Какво следва?", "agent_id": new_agent(client, auth_header, "Втори"), "session_id": session})
    assert "Планът на този разговор" not in blob(script) and "visual_card" not in other.json()
