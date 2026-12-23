"""#63, #67 and #69: what an agent may do is decided in one place, for every road, and an approval runs exactly what was approved."""

from __future__ import annotations

import json
from pathlib import Path

import pytest
from test_stage15_chat import Script, ask, new_agent

from core.cognitive.skills import SkillRegistry
from core.permissions import TOOL_META, PermissionStore, default_policy
from tests.integration_fakes import FakeWeb

DEFAULTS = {"high": "needs_approval", "medium": "auto_review", "low": "always_allow"}


def policy(client, headers, tool: str, value: str, agent: str | None = None) -> None:
    response = client.put("/api/permissions/tools", headers=headers, json={"tool_name": tool, "policy": value, **({"agent_id": agent} if agent else {})})
    assert response.status_code == 200, response.text


def approvals(client, headers, agent: str) -> list[dict]:
    return client.get("/api/approvals", headers=headers, params={"agent_id": agent, "status": "pending"}).json()["approvals"]


def approve(client, headers, approval_id: str, agent: str):
    return client.post(f"/api/approvals/{approval_id}/approve", headers=headers, params={"agent_id": agent})


# ----------------------------------------------------------------- #63 skills


@pytest.mark.parametrize(
    "header",
    [
        "title: Протокол от оглед\ntags:\n  - оглед\n  - 'протокол'\nkeywords:\n- квадратура",
        "title: Протокол от оглед\ntags: [оглед, протокол]\nkeywords: [квадратура]",
        "title: Протокол от оглед\ntags: [оглед,\n  протокол]\nkeywords: квадратура",
        "title: Протокол от оглед\r\ntags: оглед, \"протокол\"\r\nkeywords: квадратура",
    ],
)
def test_the_lists_of_a_skill_are_read_in_every_usual_way(tmp_path: Path, header: str) -> None:
    (tmp_path / "ogled.md").write_text(f"---\n{header}\n---\n# Оглед\nПърво --- квадратурата.\n", encoding="utf-8")
    row = SkillRegistry(tmp_path).load_all()[0]
    assert (row.title, row.tags, row.keywords) == ("Протокол от оглед", ["оглед", "протокол"], ["квадратура"])
    assert row.content == "# Оглед\nПърво --- квадратурата."


def test_a_skill_is_proposed_installed_and_followed_in_the_next_turn(client, auth_header, monkeypatch) -> None:
    agent, other = new_agent(client, auth_header, "Анна"), new_agent(client, auth_header, "Борис")
    text = "# Протокол от оглед\\nКвадратурата винаги е първа."
    call = f'TOOL_CALL {{"name":"propose_skill_or_tool","arguments":{{"kind":"skill","slug":"protokol-ogled","title":"Протокол от оглед","description":"Как се пише.","skill_markdown":"{text}"}}}}'
    Script(client.app.state.llm, monkeypatch, call, "Предлагам умение.")
    proposal = ask(client, auth_header, "Направи умение за протокол от оглед, квадратурата винаги първа", agent_id=agent)["skill_proposal"]
    assert client.post(f"/api/skill-proposals/{proposal['id']}/install", headers=auth_header, params={"agent_id": agent}).status_code == 200
    for who, knows in ((agent, True), (other, False)):
        model = Script(client.app.state.llm, monkeypatch, "Готово.")
        ask(client, auth_header, "Напиши протокол от оглед", agent_id=who)
        assert ("Квадратурата винаги е първа" in str(model.prompts)) is knows


def test_a_made_up_action_is_not_offered(client, auth_header) -> None:
    body = {"kind": "tool", "slug": "send-fax", "title": "Факс", "description": "x", "tool_name": "send_fax"}
    refused = client.post("/api/skill-proposals", headers=auth_header, json=body)
    assert refused.status_code == 400 and refused.json()["detail"] == "няма такова действие, което да се включи"


@pytest.mark.parametrize(("tool", "gives", "said"), [("code_sandbox", "needs_approval", "пак ще те питам"), ("web_browse", "always_allow", "без да те питам")])
def test_installing_a_right_says_what_it_is_and_never_opens_a_risky_one(client, auth_header, tool, gives, said) -> None:
    agent = new_agent(client, auth_header, "Анна", allowed_tools=["documents"])
    policy(client, auth_header, tool, "blocked", agent)
    body = {"kind": "tool", "slug": tool.replace("_", "-"), "title": "Право", "description": "Трябва ми.", "tool_name": tool, "agent_id": agent}
    proposal = client.post("/api/skill-proposals", headers=auth_header, json=body).json()["proposal"]
    assert said in proposal["description"] and tool not in proposal["description"]
    client.post(f"/api/skill-proposals/{proposal['id']}/install", headers=auth_header, params={"agent_id": agent})
    assert client.app.state.permissions.get_policy(tool, agent) == gives
    assert client.app.state.agent_store.get_agent(agent)["allowed_tools"] == ["documents", tool]


# ----------------------------------------------------------------- #67 rights


def test_every_action_has_a_known_risk_and_a_safe_default() -> None:
    store = PermissionStore()
    for tool, meta in TOOL_META.items():
        wanted = "auto_review" if tool in {"codex", "connector_action", "manage_plugins", "sync_data"} else DEFAULTS[meta["risk"]]
        assert default_policy(tool) == wanted and store.get_policy(tool, "нов") == wanted, tool


def test_every_tool_of_the_registry_is_in_the_list_with_a_bulgarian_name(client, auth_header) -> None:
    tools = client.get("/api/permissions/tools", headers=auth_header).json()["tools"]
    assert {row["name"] for row in tools} <= set(TOOL_META)
    assert all(row["label"] and row["label"] != "Допълнително действие" and not row["label"].isascii() for row in tools)


def test_a_new_agent_asks_before_running_code_and_an_old_choice_stays(client, auth_header, monkeypatch) -> None:
    agent = new_agent(client, auth_header, "Нов")
    call = 'TOOL_CALL {"name":"code_sandbox","arguments":{"language":"python","code":"print(1)"}}'
    Script(client.app.state.llm, monkeypatch, call, "Чакам одобрение.")
    ran: list = []

    def sandbox(*args, **kwargs):
        ran.append(args)
        return {"exit_code": 0, "stdout": "1", "stderr": ""}

    monkeypatch.setattr("core.tools.coding.run_code_sandbox", sandbox)
    body = ask(client, auth_header, "Пусни код print(1)", agent_id=agent)
    assert ran == [] and len(approvals(client, auth_header, agent)) == 1 and "code_sandbox" not in body["reply"]
    policy(client, auth_header, "code_sandbox", "always_allow", agent)
    Script(client.app.state.llm, monkeypatch, call, "Стана 1.")
    ask(client, auth_header, "Пусни код print(1)", agent_id=agent)
    assert len(ran) == 1


@pytest.mark.parametrize("message", ["/chart продажби: 1, 2, 3", "/canvas Договор", "/table имоти"])
def test_the_slash_commands_obey_the_list_of_the_agent(client, auth_header, monkeypatch, message) -> None:
    agent = new_agent(client, auth_header, "Анна", allowed_tools=["web_search"])
    Script(client.app.state.llm, monkeypatch, "Не мога.")
    refused = client.post("/api/chat", headers=auth_header, json={"message": message, "agent_id": agent})
    body = refused.json()
    assert refused.status_code == 200 and "няма право" in body["reply"]
    assert not {"surface", "canvas", "visual_card"} & body.keys()
    audit = [row for row in client.app.state.db.tool_audit if row.get("status") == "ok"]
    assert audit == []


@pytest.mark.parametrize(
    ("tool", "arguments"),
    [("render_chart", {"title": "x", "data": [1, 2]}), ("documents", {"action": "write", "filename": "a.txt", "kind": "csv", "rows": [["x"]]}), ("connector_action", {"action": "list"})],
)
def test_the_api_obeys_the_same_list(client, auth_header, tool, arguments) -> None:
    agent = new_agent(client, auth_header, "Анна", allowed_tools=["web_search"])
    body = client.post("/api/tools/run", headers=auth_header, json={"name": tool, "arguments": arguments, "agent_id": agent}).json()
    assert body["ok"] is False and "изключено за този агент" in body["error"] and tool not in body["error"]


def test_a_blocked_action_is_not_even_offered_to_the_model(client, auth_header, monkeypatch) -> None:
    agent = new_agent(client, auth_header, "Анна")
    prompt = client.app.state.tools.tools_prompt(None, agent_id=agent)
    assert "execute_code" in prompt and "code_sandbox" not in prompt
    policy(client, auth_header, "code_sandbox", "blocked", agent)
    hidden = client.app.state.tools.tools_prompt(None, agent_id=agent)
    assert "execute_code" not in hidden and "code_sandbox" not in hidden


def test_a_command_in_the_arguments_waits_even_when_everything_is_allowed(client, auth_header) -> None:
    agent = new_agent(client, auth_header, "Анна")
    policy(client, auth_header, "web_browse", "always_allow", agent)
    body = client.post("/api/tools/run", headers=auth_header, json={"name": "web_browse", "arguments": {"url": "http://localhost:11434"}, "agent_id": agent}).json()
    assert body["queued"] is True


def test_the_strict_preset_stops_code_and_waits_for_the_rest(client, auth_header) -> None:
    agent = new_agent(client, auth_header, "Анна")
    response = client.put("/api/permissions/tools", headers=auth_header, json={"preset": "strict", "agent_id": agent})
    assert response.status_code == 200, response.text
    code = client.post("/api/tools/run", headers=auth_header, json={"name": "code_sandbox", "arguments": {"code": "print(1)"}, "agent_id": agent}).json()
    assert code["ok"] is False
    write = client.post("/api/tools/run", headers=auth_header, json={"name": "documents", "arguments": {"action": "write", "filename": "a.txt", "kind": "csv", "rows": [["x"]]}, "agent_id": agent}).json()
    assert write["ok"] is False


# ----------------------------------------------------------------- #69 approval


@pytest.fixture
def anna(client, auth_header) -> str:
    client.app.state.connectors.transport = FakeWeb()
    agent = new_agent(client, auth_header, "Анна")
    policy(client, auth_header, "documents", "needs_approval", agent)
    return agent


def write(client, headers, agent: str, name: str = "Оферта.csv", content: str = "185 000 евро") -> dict:
    body = {"name": "documents", "arguments": {"action": "write", "filename": name, "kind": "csv", "rows": [["Цена"], [content]]}, "agent_id": agent}
    return client.post("/api/tools/run", headers=headers, json=body).json()


def files(client, agent: str) -> list[Path]:
    root = Path(str(client.app.state.settings.onyx_workspace_dir)).parent
    return [path for path in root.rglob("Оферта*.csv") if path.is_file()]


def test_nothing_is_made_before_the_approval_and_exactly_one_thing_after_two_presses(client, auth_header, anna) -> None:
    waiting = write(client, auth_header, anna)
    assert waiting["queued"] and files(client, anna) == []
    first, second = approve(client, auth_header, waiting["approval_id"], anna), approve(client, auth_header, waiting["approval_id"], anna)
    assert first.json()["result"]["ok"] is True and second.status_code in (404, 409)
    assert len(files(client, anna)) == 1 and approvals(client, auth_header, anna) == []


def test_the_same_question_is_not_asked_twice(client, auth_header, anna, monkeypatch) -> None:
    """The model repeats its call in the same conversation: one approval must not become two files."""
    call = 'TOOL_CALL {"name":"documents","arguments":{"action":"write","filename":"Оферта.csv","kind":"csv","rows":[["%s"]]}}'
    Script(client.app.state.llm, monkeypatch, call % "x", "Чака одобрение.", call % "x", "Чака одобрение.", call % "y", "Чака одобрение.")
    talk = ask(client, auth_header, "Запиши офертата във файл", agent_id=anna)["session_id"]
    ask(client, auth_header, "Запиши офертата във файл", agent_id=anna, session_id=talk)
    assert len(approvals(client, auth_header, anna)) == 1
    ask(client, auth_header, "Запиши новата оферта във файл", agent_id=anna, session_id=talk)
    assert len(approvals(client, auth_header, anna)) == 2


def test_another_agent_cannot_see_or_approve(client, auth_header, anna) -> None:
    waiting = write(client, auth_header, anna)
    other = new_agent(client, auth_header, "Борис")
    assert approvals(client, auth_header, other) == []
    assert approve(client, auth_header, waiting["approval_id"], other).status_code == 404 and files(client, anna) == []


def test_a_denied_action_never_runs_and_it_is_said_in_the_conversation(client, auth_header, anna, monkeypatch) -> None:
    Script(client.app.state.llm, monkeypatch, 'TOOL_CALL {"name":"documents","arguments":{"action":"write","filename":"Оферта.csv","kind":"csv","rows":[["x"]]}}', "Чака одобрение.")
    body = ask(client, auth_header, "Запиши офертата във файл", agent_id=anna)
    row = approvals(client, auth_header, anna)[0]
    client.post(f"/api/approvals/{row['id']}/deny", headers=auth_header, params={"agent_id": anna})
    assert files(client, anna) == [] and approve(client, auth_header, row["id"], anna).status_code in (404, 409)
    texts = [item["content"] for item in client.app.state.db.messages if str(item["session_id"]) == str(body["session_id"])]
    assert "не го правя" in texts[-1].lower() or "отказа" in texts[-1].lower() or "Отказ" in texts[-1]


def test_what_was_done_after_the_approval_is_in_the_conversation(client, auth_header, anna, monkeypatch) -> None:
    Script(client.app.state.llm, monkeypatch, 'TOOL_CALL {"name":"documents","arguments":{"action":"write","filename":"Оферта.csv","kind":"csv","rows":[["x"]]}}', "Чака одобрение.")
    body = ask(client, auth_header, "Запиши офертата във файл", agent_id=anna)
    done = approve(client, auth_header, approvals(client, auth_header, anna)[0]["id"], anna).json()
    texts = [item["content"] for item in client.app.state.db.messages if str(item["session_id"]) == str(body["session_id"])]
    assert done["continues"] is True and "Оферта" in done["text"] and str(client.app.state.settings.onyx_workspace_dir) not in done["text"]
    assert texts[-1] and str(client.app.state.settings.onyx_workspace_dir) not in texts[-1]


def test_a_secret_is_in_no_approval_no_log_and_no_file(client, auth_header, anna) -> None:
    secret = "ghp_TESTTOKEN_do_not_leak_1234567890"
    policy(client, auth_header, "connector_action", "needs_approval", anna)
    body = {"name": "documents", "arguments": {"action": "write", "filename": "Оферта.csv", "kind": "csv", "rows": [["x"]], "token": secret, "password": "парола-123"}, "agent_id": anna}
    waiting = client.post("/api/tools/run", headers=auth_header, json=body).json()
    assert secret not in json.dumps(approvals(client, auth_header, anna), default=str)
    stored = client.app.state.permissions.get_approval(waiting["approval_id"])
    assert secret not in str(stored) and "парола-123" not in str(stored)
    approve(client, auth_header, waiting["approval_id"], anna)
    assert secret not in str(client.app.state.db.tool_audit) and "парола-123" not in str(client.app.state.db.tool_audit)
    root = Path(str(client.app.state.settings.onyx_workspace_dir)).parent
    assert not [path for path in root.rglob("*") if path.is_file() and secret.encode() in path.read_bytes()]


def test_the_model_cannot_connect_an_account_or_take_a_key(client, auth_header, anna) -> None:
    body = {"name": "connector_action", "arguments": {"action": "connect", "provider": "slack", "credentials": {"token": "good"}}, "agent_id": anna}
    answer = client.post("/api/tools/run", headers=auth_header, json=body).json()
    assert answer["ok"] is False and client.app.state.connectors.connected(anna) == []


def test_rights_are_checked_again_at_the_moment_of_the_approval(client, auth_header, anna) -> None:
    waiting = write(client, auth_header, anna)
    policy(client, auth_header, "documents", "blocked", anna)
    result = approve(client, auth_header, waiting["approval_id"], anna)
    assert files(client, anna) == [], result.text
