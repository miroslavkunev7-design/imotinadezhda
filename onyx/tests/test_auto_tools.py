"""Tool calling: what the model writes is put right or sent back with a hint, and nothing runs on a guess."""

import asyncio
import json
import re

import pytest
from test_stage15_chat import Script, ask, new_agent

from core.tools.arguments import NEEDS, SAME, check, signature
from core.tools.registry import OWN_CHECK, PROMPT_HIDDEN, RARE, TOOL_SCHEMAS, ToolRegistry


@pytest.fixture()
def run(settings):
    tools = ToolRegistry(settings)
    return lambda name, **arguments: asyncio.run(tools.run(name, arguments))


def outputs(settings) -> list[str]:
    folder = settings.onyx_workspace_dir / "outputs"
    return sorted(path.name for path in folder.iterdir()) if folder.exists() else []


def test_an_unknown_action_is_refused_and_writes_no_file(settings, run) -> None:
    result = run("documents", action="изтрий", filename="report.xlsx")
    assert result["ok"] is False and outputs(settings) == []
    assert result["error"] == "какво да направя: не познавам такава възможност"
    assert result["hint"] == "action е read|write"


@pytest.mark.parametrize("arguments", [{"action": "write", "kind": "xlsx"}, {"action": "report", "kind": "csv", "rows": []}, {"action": "write", "kind": "pdf"}])
def test_a_table_without_rows_is_asked_about_and_never_filled_with_a_sample(settings, run, arguments) -> None:
    result = run("documents", **arguments)
    assert result["ok"] is False and result["error"].startswith("липсва: ") and outputs(settings) == []


def test_what_the_model_writes_as_text_becomes_the_right_type(settings, run) -> None:
    written = run("documents", action="create", kind="Excel", filename="цени.xlsx", rows='[["град","цена"],["София",90000]]')
    assert written["ok"], written
    read = run("documents", action="open", path="outputs/цени.xlsx")
    assert read["result"]["sheets"]["report"] == [["град", "цена"], ["София", 90000]]


def test_rows_given_as_objects_keep_their_values(run) -> None:
    rows = [{"град": "София", "цена": 90000}, {"град": "Варна", "етаж": 3}]
    assert run("documents", action="write", kind="csv", filename="a.csv", rows=rows)["ok"]
    assert run("documents", action="read", path="outputs/a.csv")["result"]["rows"] == [
        ["град", "цена", "етаж"],
        ["София", "90000", ""],
        ["Варна", "", "3"],
    ]


@pytest.mark.parametrize(
    ("said", "number"),
    [("12 000", 12000), ("12,5", 12.5), ("18.500", 18500), ("-90", -90), ("1.5", 1.5), (90, 90), ("90 градуса", 90)],
)
def test_numbers_are_read_the_way_people_write_them(said, number) -> None:
    given = {"path": "a.png", "action": "rotate", "angle": said}
    args, wrong, _ = check(TOOL_SCHEMAS["edit_image"], given)
    assert (args["angle"], wrong) == (number, "")


@pytest.mark.parametrize("said", ["много", True, "NaN"])
def test_what_is_not_a_number_is_said(said) -> None:
    _, wrong, hint = check(TOOL_SCHEMAS["edit_image"], {"path": "a.png", "action": "rotate", "angle": said})
    assert wrong.endswith("трябва да е число") and hint == "angle е число"


@pytest.mark.parametrize(("said", "meant"), [("да", True), ("не", False), ("true", True), (False, False)])
def test_yes_and_no(said, meant) -> None:
    args, wrong, _ = check(TOOL_SCHEMAS["apply_letterhead_pdf"], {"with_letterhead": said})
    assert (args["with_letterhead"], wrong) == (meant, "")


def test_every_missing_part_is_named_once_for_the_person_and_exactly_for_the_model() -> None:
    _, wrong, hint = check(TOOL_SCHEMAS["convert_file"], {"path": ""})
    assert wrong == "липсва: кой файл, в какъв вид или къде" and hint == "задължителни: path, target"
    _, wrong, hint = check(TOOL_SCHEMAS["edit_document"], {"path": "a.csv", "action": "add_row"})
    assert wrong == "липсва: новият ред" and hint == "задължителни: row"


def test_no_error_for_the_person_holds_a_name_from_the_code() -> None:
    for schema in TOOL_SCHEMAS.values():
        for given in ({}, {name: {} for name in schema["parameters"]["properties"]}, {"action": "измислено"}):
            _, wrong, _ = check(schema, given)
            assert not re.search(r"[A-Za-z_]{3,}", wrong), (schema["name"], wrong)


def test_the_other_words_and_the_needs_match_the_schemas() -> None:
    for place, words in SAME.items():
        tool, name = place.split(".")
        if tool in TOOL_SCHEMAS:
            assert set(words.values()) <= set(TOOL_SCHEMAS[tool]["parameters"]["properties"][name]["enum"]), place
    for place, names in NEEDS.items():
        tool, action = place.split(".")
        if tool in TOOL_SCHEMAS:
            rules = TOOL_SCHEMAS[tool]["parameters"]["properties"]
            assert action in rules["action"]["enum"] and set(names) <= set(rules), place
    assert set(RARE) <= set(TOOL_SCHEMAS) and set(OWN_CHECK) <= set(TOOL_SCHEMAS)


def test_the_prompt_shows_what_is_required_and_allowed_and_no_internal_tags(settings) -> None:
    text = ToolRegistry(settings).tools_prompt()
    assert "convert_file(path*, target*=pdf|docx|xlsx|csv|png|jpg|webp|html|md|txt" in text
    assert "documents(action*=read|write, path" in text
    assert "Module" not in text and "SQLite" not in text and "payload" not in text
    assert signature(TOOL_SCHEMAS["calculate"], plain=True).startswith("calculate(operation*, expression, price, ")


def test_only_the_tools_for_this_request_are_described(settings) -> None:
    tools = ToolRegistry(settings)
    everyday = tools.tools_prompt(everything=False)
    assert len(everyday) < 0.6 * len(tools.tools_prompt())
    assert "connector_action" not in everyday and "documents(" in everyday
    assert "connector_action(" in tools.rare_tools_prompt(["Прати писмо през Gmail"])
    assert "edit_image(" in tools.rare_tools_prompt(["Завърти тази снимка"])
    assert tools.rare_tools_prompt(["Здравей, как си?"]) == ""
    # Асистент със собствен списък вижда всичко от него.
    assert "edit_image(" in tools.tools_prompt(["edit_image"], everything=False)


def test_every_visible_tool_can_be_offered(settings) -> None:
    everyday = ToolRegistry(settings).tools_prompt(everything=False)
    for name in set(TOOL_SCHEMAS) - PROMPT_HIDDEN:
        assert f"- {name}(" in everyday or name in RARE, name


def test_a_forbidden_tool_is_not_described_to_the_agent(client, auth_header, monkeypatch) -> None:
    anna, boris = new_agent(client, auth_header, "Анна"), new_agent(client, auth_header, "Борис")
    for name in ("create_automation", "edit_image"):
        body = {"tool_name": name, "policy": "blocked", "agent_id": anna}
        assert client.put("/api/permissions/tools", headers=auth_header, json=body).status_code == 200
    prompts = Script(client.app.state.llm, monkeypatch, "Не мога да насрочвам.", "Готово.").prompts
    ask(client, auth_header, "Завърти снимката и насрочи рутина", agent_id=anna)
    ask(client, auth_header, "Завърти снимката и насрочи рутина", agent_id=boris)
    first, second = (json.dumps(messages, ensure_ascii=False) for messages in prompts[:2])
    assert "create_automation(" not in first and "edit_image(" not in first
    assert "create_automation(" in second and "edit_image(" in second


def test_a_wrong_call_is_put_right_in_the_same_turn(client, auth_header, monkeypatch) -> None:
    wrong = 'TOOL_CALL {"name":"documents","arguments":{"action":"write","kind":"csv","filename":"цени.csv"}}'
    right = 'TOOL_CALL {"name":"documents","arguments":{"action":"write","kind":"csv","filename":"цени.csv","rows":[["град","цена"],["София","90000"]]}}'
    script = Script(client.app.state.llm, monkeypatch, wrong, right, "Готово, таблицата е в „цени.csv“.")
    reply = ask(client, auth_header, "Направи CSV таблица с град София и цена 90000")
    assert "задължителни: rows" in json.dumps(script.prompts[1], ensure_ascii=False)
    assert reply["reply"].startswith("Готово") and "Не е направено" not in reply["reply"]


def test_an_english_error_of_a_library_does_not_reach_the_person(settings, monkeypatch) -> None:
    async def broken(self, name, args, call):
        raise KeyError("wb_sheet")

    monkeypatch.setattr(ToolRegistry, "_dispatch", broken)
    result = asyncio.run(ToolRegistry(settings).run("compute_math", {"expression": "1+1"}))
    assert result["ok"] is False and result["error"].startswith("нещо се обърка") and "wb_sheet" not in result["error"]
