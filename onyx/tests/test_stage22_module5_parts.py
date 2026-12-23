"""Module 5 part by part: commands, the web app frame, drafts, forms, calculators and the map, each with what broke before."""

from __future__ import annotations

import re
import sqlite3
from pathlib import Path

import pytest
from conftest import FakeDatabase, FakeLLM
from fastapi.testclient import TestClient

from core.canvas import CanvasStore, move_old_files
from core.slash import parse_slash, tool_allowed
from core.surface_maker import ground
from core.tools.calculators import evaluate, validate_calculator
from core.tools.dynamic_ui import SANDBOX, DynamicUIError, validate_web_app

ROOT = Path(__file__).resolve().parents[1]
APP = "<!doctype html><html><head><title>Х</title></head><body><button id=b>Добави</button><script>b.onclick=()=>1</script></body></html>"


# --------------------------------------------------------------------------- commands


@pytest.mark.parametrize(
    ("message", "name", "rest"),
    [
        ("/chart април 3, май 7", "chart", "април 3, май 7"),
        ("/Chart: април 3", "chart", "април 3"),
        ("  /графика април 3", "chart", "април 3"),
        ("/web-app\nсписък със задачи", "web-app", "списък със задачи"),
        ("/canvas", "canvas", ""),
        ("/vision какво има тук", "vision", "какво има тук"),
    ],
)
def test_command_is_the_whole_first_word(message: str, name: str, rest: str) -> None:
    command = parse_slash(message)
    assert command and (command.name, command.rest) == (name, rest)


@pytest.mark.parametrize("message", ["/formula", "/tablet 10", "/chart,3", "/chart/3", "/home/chart", "виж /chart", "chart 3", "/", "", "/::"])
def test_everything_else_is_not_a_command(message: str) -> None:
    assert parse_slash(message) is None


def test_parser_takes_only_the_commands_of_the_caller_and_the_rights_of_the_agent() -> None:
    assert parse_slash("/chart 3", names=("vision", "ocr")) is None
    assert tool_allowed("render_chart", None) and tool_allowed("render_chart", ["render_chart"])
    assert not tool_allowed("render_chart", ["web_search"])


# --------------------------------------------------------------------------- web app


def test_policy_stands_before_everything_the_model_wrote() -> None:
    """A whole page of the model is taken apart, so its own policy, base address or script cannot come first."""
    page = (
        '<html><head><meta http-equiv="Content-Security-Policy" content="default-src *"><base href="https://evil.test/">'
        "<script>var early=1</script></head><body class=x><p>Здравей</p></body></html>"
    )
    document = validate_web_app({"title": "А <b>", "html": page})["document"]
    policy = document.index("Content-Security-Policy")
    assert document.count("Content-Security-Policy") == 1 and policy < document.index("<script>")
    assert "default-src 'none'" in document and "connect-src 'none'" in document and "form-action 'none'" in document
    assert "evil.test" not in document and "default-src *" not in document
    assert "<title>А &lt;b&gt;</title>" in document and "<body class=x>" in document


def test_frame_never_shares_the_origin_of_the_studio() -> None:
    spec = validate_web_app({"title": "x", "html": APP})
    assert spec["sandbox"] == SANDBOX == "allow-scripts allow-forms"
    studio = (ROOT / "studio/src/WebAppSandbox.tsx").read_text(encoding="utf-8")
    assert f'const SANDBOX = "{SANDBOX}"' in studio and "sandbox={SANDBOX}" in studio


@pytest.mark.parametrize(
    "code",
    [
        {"js": "window.parent.document.cookie"},
        {"js": "window['top'].location='https://x.test'"},
        {"html": "<script src='https://cdn.test/a.js'></script><p>x</p>"},
        {"html": "<p>x</p>", "css": "@import url(https://fonts.test/a.css);"},
        {"html": "<img src=//x.test/a.png>"},
    ],
)
def test_code_that_reaches_outside_is_refused(code: dict[str, str]) -> None:
    with pytest.raises(DynamicUIError):
        validate_web_app({"title": "x", **code})


def test_words_that_look_like_outside_code_are_fine() -> None:
    assert validate_web_app({"title": "x", "html": "<p>x</p>", "css": "p{margin-top:4px}", "js": "const topRow = 1; box.style.top = '4px'; node.parentNode"})


@pytest.mark.parametrize("code", [APP.split("</script>")[0], "<html><body><p>x</p>", "<style>p{color:red}<p>x</p>"])
def test_code_cut_in_the_middle_is_said_and_not_shown(code: str) -> None:
    with pytest.raises(DynamicUIError, match="прекъснат"):
        validate_web_app({"title": "x", "html": code})
    assert validate_web_app({"title": "x", "html": APP})


# --------------------------------------------------------------------------- drafts


def test_two_open_editors_do_not_overwrite_each_other(client: TestClient, auth_header: dict[str, str]) -> None:
    text = "Цената е < 200 000 € & <b>торг</b>\n\nред с   интервали"
    draft = client.post("/api/canvas", headers=auth_header, json={"title": "Имейл", "content": text}).json()["document"]
    path = f"/api/canvas/{draft['id']}"
    assert client.get(path, headers=auth_header).json()["document"]["content"] == text

    def put(content: str, version: int):
        return client.put(path, headers=auth_header, json={"title": "Имейл", "content": content, "version": version})

    assert put("първи", 1).json()["document"]["version"] == 2
    late = put("втори", 1)
    assert late.status_code == 409 and "на друго място" in str(late.json()["detail"])
    assert client.get(path, headers=auth_header).json()["document"]["content"] == "първи"

    history = client.get(path, headers=auth_header).json()["versions"]
    assert [(row["version"], row["preview"][:6]) for row in history] == [(2, "първи"), (1, "Цената")]
    back = client.post(f"{path}/restore", headers=auth_header, json={"version": 1}).json()["document"]
    assert back["content"] == text and back["version"] == 3
    assert client.post(f"{path}/restore", headers=auth_header, json={"version": 99}).status_code == 404


def test_a_suggestion_changes_nothing_by_itself(client: TestClient, auth_header: dict[str, str], monkeypatch) -> None:
    draft = client.post("/api/canvas", headers=auth_header, json={"title": "Имейл", "content": "Здравейте всички"}).json()["document"]

    async def answer(_self, _messages, model=None, stream=False):
        return "Здравейте"

    monkeypatch.setattr(FakeLLM, "chat", answer)
    found = client.post(f"/api/canvas/{draft['id']}/suggest", headers=auth_header, json={"text": "Здравейте всички", "instruction": "shorten"}).json()
    assert found["text"] == "Здравейте" and found["same"] is False
    assert client.get(f"/api/canvas/{draft['id']}", headers=auth_header).json()["document"]["version"] == 1


def _old_file(folder: Path, agent: str) -> Path:
    folder.mkdir(parents=True)
    path = folder / "canvas.sqlite"
    with sqlite3.connect(path) as conn:
        conn.execute(
            "CREATE TABLE canvas_docs (id TEXT PRIMARY KEY, agent_id TEXT, conversation_id TEXT, title TEXT, kind TEXT, content TEXT, "
            "version INTEGER, created_at TEXT, updated_at TEXT)"
        )
        conn.execute("CREATE TABLE canvas_versions (document_id TEXT, version INTEGER, content TEXT, created_at TEXT)")
        for number, owner in ((1, agent), (2, ""), (3, "00000000-0000-0000-0000-00000000dead")):
            doc = f"00000000-0000-0000-0000-00000000000{number}"
            conn.execute("INSERT INTO canvas_docs VALUES (?,?,?,?,?,?,?,?,?)", (doc, owner or None, None, f"Стара {number}", "markdown", "нов текст", 2, "2026-07-01T10:00:00+00:00", "2026-07-02T10:00:00+00:00"))
            conn.execute("INSERT INTO canvas_versions VALUES (?,?,?,?)", (doc, 1, "стар текст", "2026-07-01T10:00:00+00:00"))
            conn.execute("INSERT INTO canvas_versions VALUES (?,?,?,?)", (doc, 2, "нов текст", "2026-07-02T10:00:00+00:00"))
    return path


def test_drafts_of_the_old_file_move_into_the_database_once(tmp_path: Path) -> None:
    agent = "00000000-0000-0000-0000-0000000000aa"
    store, path = CanvasStore(FakeDatabase()), _old_file(tmp_path / "workspace", agent)
    assert move_old_files(store, [path.parent], lambda found: found == agent) == 2
    assert not path.exists() and (path.parent / ".canvas-moved.sqlite").is_file()  # преместен, не изтрит
    rows = store.list(agent)
    assert [row["title"] for row in rows] == ["Стара 1"]
    assert [row["content"] for row in store.versions(rows[0]["id"], agent)] == ["нов текст", "стар текст"]
    assert move_old_files(store, [path.parent], lambda _found: True) == 0


def test_the_old_file_is_not_among_the_files_of_the_person(client: TestClient, auth_header: dict[str, str], settings) -> None:
    settings.onyx_workspace_dir.mkdir(parents=True, exist_ok=True)
    (settings.onyx_workspace_dir / "canvas.sqlite").write_bytes(b"x")
    (settings.onyx_workspace_dir / "canvas.sqlite-wal").write_bytes(b"x")
    (settings.onyx_workspace_dir / ".canvas-moved.sqlite").write_bytes(b"x")
    (settings.onyx_workspace_dir / "оферта.txt").write_text("x", encoding="utf-8")
    listed = client.get("/api/files/list", headers=auth_header)
    assert listed.status_code == 200 and "оферта.txt" in listed.text and "sqlite" not in listed.text


# --------------------------------------------------------------------------- forms

FORM = {
    "title": "Запитване",
    "fields": [
        {"label": "Име", "required": True},
        {"label": "Телефон", "kind": "tel"},
        {"label": "Имейл", "kind": "email"},
        {"label": "Бюджет", "kind": "number"},
        {"label": "Тип", "kind": "select", "options": ["къща", "апартамент"]},
        {"label": "Дата", "kind": "date"},
        {"label": "Съгласие", "kind": "checkbox"},
    ],
}


def _send(client: TestClient, header: dict[str, str], answers: dict, **more):
    return client.post("/api/forms/entries", headers=header, json={"form": FORM, "answers": answers, **more})


def test_filled_form_is_kept_and_can_be_deleted(client: TestClient, auth_header: dict[str, str]) -> None:
    saved = _send(client, auth_header, {"f1": "Иван <b>", "f2": "0888 123 456", "f4": "210 000 €", "f5": "къща", "f6": "2026-08-01", "f7": True})
    assert saved.status_code == 200, saved.text
    entry = saved.json()["entry"]
    assert [(row["label"], row["value"]) for row in entry["answers"]] == [
        ("Име", "Иван <b>"), ("Телефон", "0888 123 456"), ("Бюджет", "210 000 €"), ("Тип", "къща"), ("Дата", "2026-08-01"), ("Съгласие", "да"),
    ]
    listed = client.get("/api/forms/entries", headers=auth_header, params={"form_key": entry["form_key"]}).json()["entries"]
    assert [row["id"] for row in listed] == [entry["id"]]
    assert client.get("/api/forms/entries", headers=auth_header, params={"form_key": "друга"}).json()["entries"] == []
    assert client.delete(f"/api/forms/entries/{entry['id']}", headers=auth_header).status_code == 200
    assert client.get("/api/forms/entries", headers=auth_header).json()["entries"] == []


def test_wrong_answers_are_named_field_by_field_and_nothing_is_kept(client: TestClient, auth_header: dict[str, str]) -> None:
    bad = _send(client, auth_header, {"f2": "12", "f3": "иван@", "f4": "много", "f5": "яхта", "f6": "утре"})
    assert bad.status_code == 422
    detail = bad.json()["detail"]
    assert set(detail["fields"]) == {"f1", "f2", "f3", "f4", "f5", "f6"} and "Име" in detail["message"]
    assert not re.search(r"[A-Za-z]{3,}", detail["message"] + " ".join(detail["fields"].values()))
    assert client.get("/api/forms/entries", headers=auth_header).json()["entries"] == []


def test_answers_of_one_agent_are_not_seen_by_another(client: TestClient, auth_header: dict[str, str], fake_db) -> None:
    anna, boris = (client.post("/api/agents", headers=auth_header, json={"name": name, "system_prompt": name}).json()["agent"]["id"] for name in ("Анна", "Борис"))
    fake_db.private_agents.update({anna, boris})
    entry = _send(client, auth_header, {"f1": "Клиент на Анна"}, agent_id=anna).json()["entry"]
    assert client.get("/api/forms/entries", headers=auth_header, params={"agent_id": boris}).json()["entries"] == []
    assert client.delete(f"/api/forms/entries/{entry['id']}", headers=auth_header, params={"agent_id": boris}).status_code == 404
    assert len(client.get("/api/forms/entries", headers=auth_header, params={"agent_id": anna}).json()["entries"]) == 1


# --------------------------------------------------------------------------- calculators


def test_calculator_of_the_card_gives_the_sum_of_the_code(client: TestClient, auth_header: dict[str, str]) -> None:
    spec = validate_calculator({"calculator": "loan_payment", "values": {"principal": 100000, "annual_rate": 3, "months": 240}})
    values = {field["id"]: field["value"] for field in spec["fields"]}
    here = evaluate(spec, values)
    there = client.post("/api/calculators/evaluate", headers=auth_header, json={"spec": spec, "values": values}).json()["result"]
    # 100 000 по 3% за 240 месеца: 100000 * 0.0025 / (1 - 1.0025 ** -240)
    assert there["total"] == here["total"] and there["total"]["text"].startswith("554,60")
    changed = client.post("/api/calculators/evaluate", headers=auth_header, json={"spec": spec, "values": {**values, "principal": "200 000"}}).json()["result"]
    assert changed["total"]["text"].startswith("1 109,20") or changed["total"]["text"].startswith("1109,20")


def test_calculator_of_the_person_and_its_missing_and_wrong_values() -> None:
    spec = validate_calculator(
        {
            "title": "Ремонт",
            "fields": [{"id": "area", "label": "Площ", "unit": "м²", "value": 80}, {"id": "price", "label": "Цена на м²", "unit": "€"}],
            "outputs": [{"label": "Общо", "formula": "area * price", "unit": "€"}],
        }
    )
    empty = evaluate(spec, {"area": 80, "price": ""})
    assert not empty["ok"] and empty["missing"] == ["Цена на м²"]
    assert evaluate(spec, {"area": 80, "price": "0,1"})["total"]["text"].startswith("8")
    wrong = evaluate(spec, {"area": 80, "price": "абв"})
    assert not wrong["ok"] and "price" in wrong["errors"]


@pytest.mark.parametrize("formula", ["__import__('os')", "area.real", "area ** 9999", "open(area)", "nothing * 2"])
def test_formula_is_only_arithmetic(formula: str) -> None:
    with pytest.raises(DynamicUIError):
        spec = validate_calculator({"title": "x", "fields": [{"id": "area", "label": "Площ", "value": 80}], "outputs": [{"label": "Общо", "formula": formula}]})
        if not evaluate(spec, {"area": 80})["ok"]:
            raise DynamicUIError("не се смята")


# --------------------------------------------------------------------------- map


def test_map_names_come_from_our_own_file(client: TestClient, auth_header: dict[str, str]) -> None:
    box = {"south": 42.5, "west": 23.1, "north": 42.9, "east": 23.6, "limit": 5}
    places = client.get("/api/map/places", headers=auth_header, params=box).json()["places"]
    assert places[0]["name"] == "София" and len(places) == 5
    assert all(42.5 <= row["lat"] <= 42.9 and 23.1 <= row["lng"] <= 23.6 for row in places)


def test_tiles_only_from_the_address_of_the_owner(client: TestClient, auth_header: dict[str, str], settings) -> None:
    config = client.get("/api/map/config", headers=auth_header).json()
    assert config["tiles"] == "" and "Собствена основа" in config["attribution"]
    settings.onyx_map_tiles_url, settings.onyx_map_attribution = "https://maps.agency.test/{z}/{x}/{y}.png", "Наш сървър"
    assert client.get("/api/map/config", headers=auth_header).json()["tiles"] == "https://maps.agency.test/{z}/{x}/{y}.png"
    settings.onyx_map_tiles_url = "javascript:alert(1)//{z}{x}{y}"
    assert client.get("/api/map/config", headers=auth_header).json()["tiles"] == ""


def test_map_of_the_model_keeps_only_places_and_numbers_from_the_text() -> None:
    spec = {
        "title": "Имоти",
        "markers": [{"place": "Варна", "popup": "95 000 €", "lat": 1, "lng": 2}, {"place": "Варна, Чайка", "popup": "120 000 €"}, {"place": "Банско"}],
    }
    kept, foreign = ground("render_map", spec, "Покажи Варна с цена 95 000 €")
    assert kept["markers"] == [{"place": "Варна", "popup": "95 000 €"}, {"place": "Варна, Чайка"}]
    assert foreign == ["120 000 €", "Банско"]
