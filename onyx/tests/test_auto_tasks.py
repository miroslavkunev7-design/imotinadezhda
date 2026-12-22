"""Tasks an agent goes on with by itself: steps on a clock, a restart in the middle, the person's answer, and nobody else's eyes."""

import asyncio
import time
from datetime import datetime, timedelta, timezone

import pytest
from conftest import FakeDatabase, FakeEmbeddings, FakeLLM
from fastapi.testclient import TestClient
from test_auto_steps import call, needs_approval, replies, routine, wait_for
from test_stage15_chat import Script, ask, new_agent

from core.agent_tasks import AgentTasks, TaskStore, read_step
from core.app import create_app

GOAL = "Събери оферти за хотел в Русе и направи списък"


@pytest.fixture
def anna(client, auth_header) -> str:
    return new_agent(client, auth_header, "Анна")


def assign(client, headers, agent: str, goal: str = GOAL, **extra) -> dict:
    response = client.post(f"/api/agents/{agent}/tasks", headers=headers, json={"goal": goal, **extra})
    assert response.status_code == 200, response.text
    return response.json()["task"]


def task_of(client, headers, agent: str) -> dict:
    return client.get(f"/api/agents/{agent}/tasks", headers=headers).json()["tasks"][0]


def tick(client, later: float = 3600.0) -> bool:
    """The clock comes to the next step."""
    tasks = client.app.state.agent_tasks
    for row in tasks.store._rows.values():
        if row["next_step_at"]:
            row["next_step_at"] -= timedelta(seconds=later)
    return client.portal.call(tasks.tick)


# ------------------------------------------------------------- steps on the clock


def test_a_task_goes_on_step_by_step_in_one_conversation(client, auth_header, monkeypatch, anna) -> None:
    script = Script(
        client.app.state.llm, monkeypatch,
        "ПЛАН: намери хотели | направи списък\nНамерих два хотела.\nСТАТУС: ПРОДЪЛЖАВАМ",
        "Ето списъка: Дунав и Рига.\nСТАТУС: ГОТОВО",
    )  # fmt: skip
    assign(client, auth_header, anna)
    assert tick(client)
    first = task_of(client, auth_header, anna)
    assert first["status"] == "open" and first["plan"] == ["намери хотели", "направи списък"] and first["steps_done"] == 1
    assert first["next_step_at"] and first["last_result"] == "Намерих два хотела."
    assert tick(client)
    last = task_of(client, auth_header, anna)
    assert last["status"] == "done" and last["next_step_at"] is None and last["conversation_id"] == first["conversation_id"]
    said = replies(client, last["conversation_id"])
    assert len(said) == 2 and said[0].startswith("**Задача, стъпка 1:**") and said[1].startswith("**Готова задача:**")
    assert not any("СТАТУС" in text or "ПЛАН:" in text for text in said)
    # Втората стъпка знае целта, плана и докъде е стигнала първата.
    prompt = script.prompts[1][-1]["content"]
    assert GOAL in prompt and "1. намери хотели" in prompt and "Намерих два хотела." in prompt
    assert not tick(client)
    notes = client.get(f"/api/notifications?agent_id={anna}", headers=auth_header).json()["notifications"]
    assert [row["title"] for row in notes] == [f"Готова задача: {GOAL}"]


def test_a_step_may_use_tools(client, auth_header, monkeypatch, anna) -> None:
    Script(client.app.state.llm, monkeypatch, call("compute_math", expression="40 * 3"), "Излиза 120.\nСТАТУС: ГОТОВО")
    assign(client, auth_header, anna, "Сметни точно колко струват три нощувки по 40")
    tick(client)
    row = task_of(client, auth_header, anna)
    assert row["status"] == "done" and row["last_result"] == "Излиза 120."


def test_a_task_never_starts_routines_or_other_tasks(client, auth_header, monkeypatch, anna) -> None:
    script = Script(client.app.state.llm, monkeypatch, call("manage_tasks", action="create", goal="още една"), "Готово.\nСТАТУС: ГОТОВО")
    assign(client, auth_header, anna)
    tick(client)
    assert len(client.app.state.agent_tasks.store.list(anna)) == 1
    assert "manage_tasks(" not in script.prompts[0][0]["content"]


def test_the_steps_have_a_limit_and_then_the_person_is_asked(client, auth_header, monkeypatch, anna) -> None:
    Script(client.app.state.llm, monkeypatch, *[f"Нещо ново {number}.\nСТАТУС: ПРОДЪЛЖАВАМ" for number in range(9)])
    assign(client, auth_header, anna, max_steps=2)
    tick(client), tick(client)
    row = task_of(client, auth_header, anna)
    assert row["status"] == "waiting" and "стигнах до 2 стъпки" in row["question"] and not tick(client)
    ask(client, auth_header, "Да, продължи", session_id=row["conversation_id"], agent_id=anna)
    row = task_of(client, auth_header, anna)
    assert row["status"] == "open" and row["max_steps"] > 2


def test_a_task_that_goes_in_circles_stops_to_ask(client, auth_header, monkeypatch, anna) -> None:
    Script(client.app.state.llm, monkeypatch, *["Търся хотели.\nСТАТУС: ПРОДЪЛЖАВАМ"] * 5)
    assign(client, auth_header, anna)
    tick(client), tick(client)
    assert "едно и също" in task_of(client, auth_header, anna)["question"]


def test_done_is_not_believed_when_a_change_failed(client, auth_header, monkeypatch, anna) -> None:
    bad = call("edit_document", path="няма.csv", action="replace", find="а", replace="б")
    Script(client.app.state.llm, monkeypatch, bad, "Файлът е записан.\nСТАТУС: ГОТОВО")
    assign(client, auth_header, anna, "Промени файла с цените")
    tick(client)
    row = task_of(client, auth_header, anna)
    assert row["status"] == "open" and "Не е направено" in row["last_result"] and row["progress"][-1]["ok"] is False


# ------------------------------------------------------------- the person


def test_a_question_waits_and_the_answer_moves_the_task(client, auth_header, monkeypatch, anna) -> None:
    script = Script(
        client.app.state.llm, monkeypatch,
        "Трябват ми дати.\nСТАТУС: ЧАКАМ за кои дати да търся", "Благодаря, записах го.", "Свободни са и двата.\nСТАТУС: ГОТОВО",
    )  # fmt: skip
    assign(client, auth_header, anna)
    tick(client)
    row = task_of(client, auth_header, anna)
    assert row["status"] == "waiting" and row["question"] == "за кои дати да търся" and not tick(client)
    assert "**Чакам те:** за кои дати" in replies(client, row["conversation_id"])[-1]
    ask(client, auth_header, "От 5 до 7 май", session_id=row["conversation_id"], agent_id=anna)
    assert tick(client) and task_of(client, auth_header, anna)["status"] == "done"
    assert any("От 5 до 7 май" in item["content"] for item in script.prompts[-1])


def test_a_task_waits_for_the_approval_and_goes_on_after_it(client, auth_header, monkeypatch, anna) -> None:
    needs_approval(client, auth_header, "documents", anna)
    write = call("documents", action="write", filename="hoteli.csv", kind="csv", rows=[["Дунав"]])
    Script(client.app.state.llm, monkeypatch, write, "Подготвих файла.\nСТАТУС: ГОТОВО", "Файлът е записан.", "Всичко е готово.\nСТАТУС: ГОТОВО")
    assign(client, auth_header, anna)
    tick(client)
    row = task_of(client, auth_header, anna)
    assert row["status"] == "waiting" and row["question"] == "одобрение за създаване на файл"
    [waiting] = client.get(f"/api/approvals?agent_id={anna}", headers=auth_header).json()["approvals"]
    client.post(f"/api/approvals/{waiting['id']}/approve?agent_id={anna}", headers=auth_header)
    wait_for(lambda: task_of(client, auth_header, anna)["status"] == "open")
    assert replies(client, row["conversation_id"])[-1] == "Файлът е записан."
    tick(client)
    assert task_of(client, auth_header, anna)["status"] == "done"


def test_pause_resume_and_delete(client, auth_header, monkeypatch, anna) -> None:
    Script(client.app.state.llm, monkeypatch, "Първо.\nСТАТУС: ПРОДЪЛЖАВАМ", "Второ.\nСТАТУС: ГОТОВО")
    url = f"/api/agents/{anna}/tasks/{assign(client, auth_header, anna)['id']}"
    assert client.patch(url, headers=auth_header, json={"action": "pause"}).json()["task"]["status"] == "paused"
    assert not tick(client)
    assert client.patch(url, headers=auth_header, json={"action": "resume"}).json()["task"]["status"] == "open"
    assert tick(client)
    assert client.delete(url, headers=auth_header).json()["deleted"] is True
    assert client.get(f"/api/agents/{anna}/tasks", headers=auth_header).json()["tasks"] == []


def test_a_person_who_talks_goes_first(client, auth_header, anna) -> None:
    assign(client, auth_header, anna)
    engine = client.app.state.engine
    talk = type("Talk", (), {"finish": None})()
    engine._running["x"] = {object(): talk}
    try:
        assert not tick(client)
    finally:
        del engine._running["x"]


def test_a_failing_step_is_tried_three_times_and_then_told(client, auth_header, monkeypatch, anna) -> None:
    async def broken(*_args, **_kw):
        raise RuntimeError("connection reset by peer")

    monkeypatch.setattr(client.app.state.llm, "chat", broken)
    assign(client, auth_header, anna)
    for state in ("open", "open", "failed"):
        assert tick(client) and task_of(client, auth_header, anna)["status"] == state
    row = task_of(client, auth_header, anna)
    assert "Опитах 3 пъти" in replies(client, row["conversation_id"])[-1] and "connection" not in replies(client, row["conversation_id"])[-1]


# ------------------------------------------------------------- in the chat


def test_a_task_is_given_and_asked_about_in_the_chat(client, auth_header, monkeypatch, anna) -> None:
    script = Script(
        client.app.state.llm, monkeypatch,
        call("manage_tasks", action="create", goal="следи цените на наемите", every_minutes=60), "Поемам го.",
        "Средно 400.\nСТАТУС: ПРОДЪЛЖАВАМ", "Стигнах до средно 400.",
    )  # fmt: skip
    body = ask(client, auth_header, "Работи по това: следи цените на наемите и ми пиши", agent_id=anna)
    assert "Поех задачата" in body["reply"]
    row = task_of(client, auth_header, anna)
    assert row["conversation_id"] == body["session_id"] and row["every_seconds"] == 3600
    tick(client)
    assert "Средно 400." in replies(client, body["session_id"])[-1]
    ask(client, auth_header, "Докъде стигна задачата?", agent_id=anna)
    prompt = "\n".join(item["content"] for item in script.prompts[-1])
    assert "следи цените на наемите" in prompt and "Последно: Средно 400." in prompt


def test_the_agent_knows_what_its_routine_brought(client, auth_header, monkeypatch, anna) -> None:
    row = routine(client, auth_header, "Сутрешни обяви", agent_id=anna)
    script = Script(client.app.state.llm, monkeypatch, "Има три нови обяви в Русе.", "Три нови обяви.", "Добре.", "Нищо.")
    client.post(f"/api/automations/{row['id']}/run?agent_id={anna}", headers=auth_header)
    ask(client, auth_header, "Какво излезе от рутината?", agent_id=anna)
    seen = "\n".join(item["content"] for item in script.prompts[-1])
    assert "Сутрешни обяви" in seen and "Има три нови обяви в Русе." in seen
    # За обикновен разговор и за друг агент това го няма.
    ask(client, auth_header, "Добро утро", agent_id=anna)
    assert "Има три нови обяви" not in str(script.prompts[-1])
    boris = new_agent(client, auth_header, "Борис")
    ask(client, auth_header, "Какво излезе от рутината?", agent_id=boris)
    assert "Има три нови обяви" not in str(script.prompts[-1])


# ------------------------------------------------------------- one agent, one restart


def test_another_agent_cannot_see_or_touch_a_task(client, auth_header, anna) -> None:
    row, boris = assign(client, auth_header, anna), new_agent(client, auth_header, "Борис")
    assert client.get(f"/api/agents/{boris}/tasks", headers=auth_header).json()["tasks"] == []
    url = f"/api/agents/{boris}/tasks/{row['id']}"
    assert client.patch(url, headers=auth_header, json={"action": "pause"}).status_code == 404
    assert client.delete(url, headers=auth_header).status_code == 404
    run = client.app.state.tools.run
    listed = client.portal.call(lambda: run("manage_tasks", {"action": "list"}, agent_id=boris))
    assert listed["result"]["tasks"] == []
    stolen = client.portal.call(lambda: run("manage_tasks", {"action": "delete", "id": row["id"]}, agent_id=boris))
    assert not stolen["ok"] and GOAL not in stolen["error"]
    assert task_of(client, auth_header, anna)["status"] == "open"
    assert client.get(f"/api/agents/{anna}/tasks").status_code == 401


def test_the_tasks_of_a_deleted_agent_go_with_it(client, auth_header, anna) -> None:
    assign(client, auth_header, anna)
    client.delete(f"/api/agents/{anna}", headers=auth_header)
    assert client.app.state.agent_tasks.store._rows == {}


def test_a_task_goes_on_after_a_restart(settings, auth_header, monkeypatch) -> None:
    """The real clock of the server: a step in one life of the program, the restart cuts the second, the next life finishes it."""
    monkeypatch.setattr("core.agent_tasks.TICK_SECONDS", 0.05)
    db, llm = FakeDatabase(), FakeLLM()
    script = Script(llm, monkeypatch, "ПЛАН: едно | две\nСвърших първата.\nСТАТУС: ПРОДЪЛЖАВАМ")
    app = create_app(settings=settings, db=db, llm=llm, embeddings=FakeEmbeddings())
    store = app.state.agent_tasks.store
    stuck = asyncio.Event()

    async def hang(*_args, **_kw):
        await stuck.wait()

    with TestClient(app) as client:
        agent = new_agent(client, auth_header, "Анна")
        row = assign(client, auth_header, agent, every_seconds=10)
        wait_for(lambda: store.get(row["id"], agent)["steps_done"] == 1)
        monkeypatch.setattr(llm, "chat", hang)
        store._rows[row["id"]]["next_step_at"] = datetime.now(timezone.utc)
        wait_for(lambda: store.get(row["id"], agent)["status"] == "working")
        time.sleep(0.1)
    assert store.get(row["id"], agent)["status"] == "working"

    script.answers = ["И втората е готова.\nСТАТУС: ГОТОВО"]
    monkeypatch.setattr(llm, "chat", script.chat)
    again = create_app(settings=settings, db=db, llm=llm, embeddings=FakeEmbeddings(), agent_store=app.state.agent_store)
    again.state.agent_tasks.store._rows = store._rows
    with TestClient(again) as client:
        wait_for(lambda: store.get(row["id"], agent)["status"] == "done")
        done = store.get(row["id"], agent)
        assert replies(client, done["conversation_id"])[-1].endswith("И втората е готова.")
        assert "прекъсната" in script.prompts[-1][-1]["content"] and done["steps_done"] == 2


# ------------------------------------------------------------- what the model says and what the program reads


@pytest.mark.parametrize(
    ("reply", "state", "question", "plan"),
    [
        ("Готово е.\n**СТАТУС:** ГОТОВО", "done", "", []),
        ("Работя.\nСтатус: продължавам.", "open", "", []),
        ("Кажи.\n- СТАТУС: ЧАКАМ - кой град", "waiting", "кой град", []),
        ("ПЛАН:\n1. първо\n2. второ\nТекст", "", "", ["първо", "второ"]),
        ("План: ще мина през града\nТекст", "", "", []),
        ("Няма ред за програмата.", "", "", []),
    ],
)
def test_the_lines_for_the_program_are_read_and_hidden(reply: str, state: str, question: str, plan: list[str]) -> None:
    read = read_step(reply)
    assert (read["state"], read["question"], read["plan"]) == (state, question, plan)
    assert "СТАТУС" not in read["text"].upper() and read["text"]


def test_wrong_numbers_are_refused(client, auth_header, anna) -> None:
    url = f"/api/agents/{anna}/tasks"
    assert client.post(url, headers=auth_header, json={"goal": "x", "max_steps": 500}).status_code == 400
    assert client.post(url, headers=auth_header, json={"goal": "x", "every_seconds": 1}).status_code == 400
    assert client.post(url, headers=auth_header, json={"goal": "  "}).status_code == 400


def test_two_clocks_never_take_the_same_step() -> None:
    store = TaskStore()
    store.create("a", "едно")
    assert store.take_due() and store.take_due() is None
    assert AgentTasks(store, None, None, None, None).recover() == 1 and store.take_due()
