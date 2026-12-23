"""Routines from the chat: the hour is read, asked about or refused, the answer says what was scheduled, and secrets stay inside."""

import json

import pytest
from test_auto_steps import call, replies, routine, state, wait_for
from test_stage15_chat import Script, ask, new_agent

from core.automation.triggers import UNCLEAR
from core.cognitive.turn import ROUTINE_NOW


def run(client, tool: str, arguments: dict, agent: str | None = None) -> dict:
    return client.portal.call(lambda: client.app.state.tools.run(tool, arguments, agent_id=agent))


def routines(client) -> list[dict]:
    return client.app.state.automation_store.list_automations()


def test_the_answer_says_the_schedule_that_was_understood(client, auth_header, monkeypatch) -> None:
    Script(client.app.state.llm, monkeypatch, call("create_automation", text="всеки понеделник и четвъртък в 10 провери пощата"), "Готово.")
    body = ask(client, auth_header, "Всеки понеделник и четвъртък в 10 проверявай пощата")
    assert "**Насрочено:** всеки понеделник и четвъртък в 10:00 ч." in body["reply"] and "Следващо пускане:" in body["reply"]
    assert routines(client)[0]["trigger_config"] == {"cron": "0 10 * * 1,4"}


def test_a_schedule_already_said_is_not_repeated(client, auth_header, monkeypatch) -> None:
    said = "Ще го правя всеки ден в 9:00 ч., както поиска."
    Script(client.app.state.llm, monkeypatch, call("create_automation", text="всеки ден в 9 провери пощата"), said)
    assert ask(client, auth_header, "Всеки ден в 9 проверявай пощата")["reply"] == said


@pytest.mark.parametrize(
    "arguments",
    [
        {"text": "проверявай цените"},
        {"routine": {"name": "Цени", "prompt": "провери цените", "trigger_type": "interval"}},
        {"routine": {"name": "Цени", "prompt": "провери цените", "trigger_type": "cron", "trigger_config": {}}},
        {"routine": "daily"},
        {},
    ],
)
def test_without_an_hour_nothing_is_scheduled_and_the_person_is_asked(client, arguments: dict) -> None:
    result = run(client, "create_automation", arguments)
    assert result["ok"] is False and routines(client) == []
    assert result["error"] in {UNCLEAR, "празна рутина"}


def test_an_hour_in_the_words_of_a_ready_routine_is_used(client) -> None:
    result = run(client, "create_automation", {"routine": {"name": "Цени", "prompt": "утре в 10 провери цените", "trigger_type": "interval"}})
    assert result["ok"] and result["result"]["trigger_type"] == "once" and result["result"]["name"] == "Цени"


def test_the_key_of_a_webhook_never_reaches_the_model(client, auth_header, monkeypatch) -> None:
    script = Script(client.app.state.llm, monkeypatch, call("create_automation", text="при webhook обобщи входа"), "Готово.", call("manage_automation", action="list"), "Имаш една.")
    body = ask(client, auth_header, "Направи рутина, която при webhook обобщава входа")
    ask(client, auth_header, "Какви рутини имам?", session_id=body["session_id"])
    secret = routines(client)[0]["webhook_secret"]
    assert secret and secret not in json.dumps(script.prompts, ensure_ascii=False)
    assert "Автоматизации" in body["reply"]


def test_a_routine_is_changed_by_name(client, auth_header) -> None:
    row = routine(client, auth_header, "Новини за деня")
    assert run(client, "manage_automation", {"action": "pause", "name": "новини"})["ok"] and state(client, auth_header, row["id"]) is False
    changed = run(client, "manage_automation", {"action": "update", "id": row["id"], "text": "всеки ден в 7 кажи новините"})["result"]
    assert changed["schedule"] == "всеки ден в 7:00 ч." and state(client, auth_header, row["id"]) is False
    resumed = run(client, "manage_automation", {"action": "resume", "id": row["id"]})["result"]
    assert "всеки ден в 7:00" in resumed["tell"] and state(client, auth_header, row["id"]) is True
    routine(client, auth_header, "Новини за седмицата")
    twice = run(client, "manage_automation", {"action": "delete", "name": "новини"})
    assert "Коя точно" in twice["error"] and len(routines(client)) == 2
    missing = run(client, "manage_automation", {"action": "delete", "name": "поща"})
    assert "Новини за деня" in missing["error"] and len(routines(client)) == 2


def test_only_the_routines_of_this_agent_are_seen(client, auth_header) -> None:
    anna, boris = new_agent(client, auth_header, "Анна"), new_agent(client, auth_header, "Борис")
    row = routine(client, auth_header, "Тайна на Анна", agent_id=anna)
    assert run(client, "manage_automation", {"action": "list"}, boris)["result"]["automations"] == []
    result = run(client, "manage_automation", {"action": "delete", "id": row["id"]}, boris)
    assert result["ok"] is False and "Тайна" not in result["error"] and len(routines(client)) == 1


def test_a_routine_started_from_the_chat_does_not_hold_the_chat(client, auth_header, monkeypatch) -> None:
    row = routine(client, auth_header)
    Script(client.app.state.llm, monkeypatch, call("manage_automation", action="run", id=row["id"]), "Пускам я.", "Новините за днес.")
    body = ask(client, auth_header, "Пусни рутината за новините сега")
    assert "Резултатът идва в известията" in body["reply"]
    store = client.app.state.automation_store
    wait_for(lambda: store.list_runs(row["id"])[0]["status"] == "success")
    listed = run(client, "manage_automation", {"action": "list"})["result"]["automations"][0]
    assert listed["last_run"]["result"] == store.list_runs(row["id"])[0]["output"] and listed["last_run"]["status"] == "success"
    assert len(replies(client, body["session_id"])) == 1


def test_a_routine_knows_that_its_hour_has_come(client, auth_header, monkeypatch) -> None:
    row = routine(client, auth_header, prompt="всеки ден в 9 напомни ми за огледа")
    script = Script(client.app.state.llm, monkeypatch, "Огледът е днес.")
    client.post(f"/api/automations/{row['id']}/run", headers=auth_header)
    assert any(ROUTINE_NOW in item["content"] for item in script.prompts[0])
