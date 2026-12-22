"""Module 5 through the conversation: what the person asks for is on the screen, made of the person's own data."""

from __future__ import annotations

import csv
import json
from collections.abc import Callable
from typing import Any

import pytest
from conftest import FakeDatabase, FakeEmbeddings
from fastapi.testclient import TestClient
from surface_llm import SurfaceLLM

from core.app import create_app
from core.memory.manager import MemoryManager

AUTH = {"Authorization": "Bearer test-token"}
Studio = Callable[..., "Chat"]


class Chat:
    """One conversation with the server, as the Studio holds it."""

    def __init__(self, client: TestClient, llm: SurfaceLLM, db: FakeDatabase) -> None:
        self.client, self.llm, self.db = client, llm, db
        self.session = ""

    def say(self, message: str, **more: Any) -> dict[str, Any]:
        body = {"message": message, "stream": False, **({"session_id": self.session} if self.session else {}), **more}
        reply = self.client.post("/api/chat", headers=AUTH, json=body)
        assert reply.status_code == 200, reply.text
        data = reply.json()
        self.session = data["session_id"]
        return data

    def stream(self, message: str) -> list[dict[str, Any]]:
        body = {"message": message, "stream": True, **({"session_id": self.session} if self.session else {})}
        text = self.client.post("/api/chat", headers=AUTH, json=body).text
        return [json.loads(line[6:]) for line in text.splitlines() if line.startswith("data: ")]

    def get(self, path: str, **params: Any) -> dict[str, Any]:
        return self.client.get(path, headers=AUTH, params=params).json()


@pytest.fixture
def studio(settings, fake_db):
    clients: list[TestClient] = []

    def make(**script: Any) -> Chat:
        llm = SurfaceLLM(**script)
        embeddings = FakeEmbeddings()
        memory = MemoryManager(settings, fake_db, llm, embeddings)
        app = create_app(settings=settings, db=fake_db, llm=llm, embeddings=embeddings, memory=memory, run_migrations=False, start_scheduler=False)
        client = TestClient(app)
        client.__enter__()
        clients.append(client)
        return Chat(client, llm, fake_db)

    yield make
    for client in clients:
        client.__exit__(None, None, None)


# --------------------------------------------------------------------------- 31 charts


def test_chart_from_the_words_needs_no_model(studio: Studio) -> None:
    chat = studio()
    body = chat.say("Направи графика на продажбите: април 3, май 7, юни 5, юли 9")
    chart = body["surface"]
    assert (chart["type"], chart["capability"], chart["chart"]) == ("chart", 31, "line")
    assert chart["labels"] == ["април", "май", "юни", "юли"]
    assert chart["series"][0]["values"] == [3, 7, 5, 9]
    assert "април 3, май 7, юни 5, юли 9" in body["reply"]
    assert not chat.llm.asks("spec"), "числата са казани ясно, моделът не се вика"


def test_chart_without_numbers_asks_and_invents_nothing(studio: Studio) -> None:
    chat = studio()
    body = chat.say("/chart пазар")
    assert "surface" not in body
    assert "трябват числата" in body["reply"]
    assert not chat.llm.asks("spec")


def test_chart_from_words_the_code_cannot_read_goes_through_the_model_and_is_grounded(studio: Studio) -> None:
    spec = {"title": "Огледи", "chart": "bar", "labels": ["Мария", "Петър", "Иван"], "series": [{"name": "", "values": [12, 8, 99]}]}
    fixed = {"title": "Огледи", "chart": "bar", "labels": ["Мария", "Петър"], "series": [{"name": "", "values": [12, 8]}]}
    chat = studio(specs=[spec, fixed])
    body = chat.say("/chart Мария направи дванайсет (12) огледа този месец, а Петър с четири по-малко, тоест 8")
    assert body["surface"]["labels"] == ["Мария", "Петър"]
    assert body["surface"]["series"][0]["values"] == [12, 8]
    assert len(chat.llm.asks("spec")) == 2
    assert "99" in chat.llm.asks("spec")[1][-1]["content"], "вторият опит казва кое число го няма в думите"


def test_chart_with_invented_numbers_twice_is_not_shown(studio: Studio) -> None:
    invented = {"title": "Пазар", "labels": ["май", "юни"], "series": [{"name": "", "values": [510, 640]}]}
    chat = studio(specs=[invented, invented])
    body = chat.say("/chart как върви пазарът през 2025 и 2026")
    assert "surface" not in body
    assert "трябват числата" in body["reply"]


def test_chart_from_the_attached_file(studio: Studio, settings) -> None:
    folder = settings.onyx_workspace_dir / "inbox"
    folder.mkdir(parents=True, exist_ok=True)
    with (folder / "sales.csv").open("w", encoding="utf-8", newline="") as handle:
        csv.writer(handle).writerows([["Месец", "Продажби"], ["май", "4"], ["юни", "6"], ["юли", "11"]])
    chat = studio()
    chart = chat.say("Направи графика от този файл\n\nФайл: inbox/sales.csv")["surface"]
    assert chart["labels"] == ["май", "юни", "юли"] and chart["series"][0]["values"] == [4, 6, 11]
    assert chart["source"] == "sales.csv"
    table = chat.say("Направи таблица от този файл\n\nФайл: inbox/sales.csv")["surface"]
    assert table["type"] == "interactive_table" and len(table["rows"]) == 3


# --------------------------------------------------------------------------- 32 tables


def test_table_from_the_words(studio: Studio) -> None:
    body = studio().say("Сравни в таблица: Лозенец 210 000 € 92 м², Младост 149 000 € 78 м², Бояна 1 100 000 € 240 м²")
    table = body["surface"]
    assert table["type"] == "interactive_table" and table["capability"] == 32
    assert [column["label"] for column in table["columns"]] == ["Място", "Цена", "Площ"]
    assert [column["numeric"] for column in table["columns"]] == [False, True, True]
    assert [list(row.values()) for row in table["rows"]] == [
        ["Лозенец", "210 000 €", "92 м²"], ["Младост", "149 000 €", "78 м²"], ["Бояна", "1 100 000 €", "240 м²"],
    ]


def test_table_from_the_conversation_keeps_only_what_was_said(studio: Studio) -> None:
    spec = {"title": "Наеми", "columns": ["Квартал", "Наем", "Депозит"], "rows": [["Център", "800 €", "1600 €"], ["Люлин", "550 €", ""]]}
    chat = studio(specs=[spec, spec])
    chat.say("В Център наемът е 800 €, а в Люлин е 550 €.")
    table = chat.say("Направи таблица от това")["surface"]
    assert [list(row.values()) for row in table["rows"]] == [["Център", "800 €", ""], ["Люлин", "550 €", ""]], "измисленият депозит отпада"


# --------------------------------------------------------------------------- 33 map


def test_map_shows_the_place_that_was_asked(studio: Studio) -> None:
    chat = studio()
    body = chat.say("/map Пловдив")
    [marker] = body["surface"]["markers"]
    assert marker["title"] == "Пловдив"
    assert abs(marker["lat"] - 42.15) < 0.05 and abs(marker["lng"] - 24.75) < 0.05
    route = chat.say("Начертай маршрут от София до Пловдив")["surface"]
    [line] = route["polylines"]
    assert 125 < line["km"] < 140 and "права линия" in line["note"]
    assert not chat.llm.asks("spec")


def test_map_with_an_unknown_place_says_so(studio: Studio) -> None:
    body = studio(specs=["", ""]).say("/map Къщата на баба")
    assert "surface" not in body and "Кои места" in body["reply"]


# --------------------------------------------------------------------------- 28 and 29 views, forms, cards


def test_view_of_an_offer_has_exactly_the_facts_of_the_message(studio: Studio) -> None:
    body = studio().say("Направи ми преглед на тази оферта: 3-стаен в Лозенец, 92 м², 210 000 €, капаро до петък")
    view = body["surface"]
    assert (view["type"], view["capability"]) == ("dynamic_ui", 28)
    grid, details = view["layout"]
    assert [(node["label"], node["value"]) for node in grid["children"]] == [("Площ", "92 м²"), ("Цена", "210 000 €")]
    assert [node["text"] for node in details["children"]] == ["3-стаен в Лозенец", "капаро до петък"]


def test_view_made_by_the_model_is_checked_and_tried_once_more(studio: Studio) -> None:
    broken = {"title": "Избор", "layout": [{"kind": "tabs", "tabs": []}]}
    good = {
        "title": "Избор",
        "layout": [
            {"kind": "tabs", "tabs": [{"label": "Наем", "children": [{"kind": "text", "text": "Без голяма начална сума."}]}, {"label": "Покупка", "children": [{"kind": "text", "text": "Имотът остава твой."}]}]},
            {"kind": "metric", "label": "Среден наем", "value": "930 €"},
        ],
    }
    chat = studio(specs=[broken, good])
    view = chat.say("/dynamic-ui раздели за наем и за покупка на жилище")["surface"]
    assert [node["kind"] for node in view["layout"]] == ["tabs"], "измисленият среден наем го няма"
    assert "разделите са празни" in chat.llm.asks("spec")[1][-1]["content"]


def test_view_that_never_passes_asks_for_the_facts(studio: Studio) -> None:
    body = studio(specs=[{"title": "x"}, {"layout": []}]).say("/dynamic-ui офис")
    assert "surface" not in body and "Напиши фактите" in body["reply"]


def test_interactive_card_holds_the_facts_and_two_real_actions(studio: Studio) -> None:
    body = studio().say("/interactive-card Апартамент в Лозенец: цена 210 000 €, площ 92 м²")
    card = body["surface"]
    assert card["title"] == "Апартамент в Лозенец"
    assert [(fact["label"], fact["value"]) for fact in card["facts"]] == [("Цена", "210 000 €"), ("Площ", "92 м²")]
    assert [action["action"] for action in card["actions"]] == ["copy", "canvas"]
    assert "Цена: 210 000 €" in card["actions"][0]["value"]


def test_form_from_the_words(studio: Studio) -> None:
    form = studio().say("Направи форма за запитване: име*, телефон, бюджет, тип (къща, апартамент), бележка")["surface"]
    assert form["type"] == "form" and form["title"] == "Запитване"
    assert [(field["label"], field["kind"], field["required"]) for field in form["fields"]] == [
        ("Име", "text", True), ("Телефон", "tel", False), ("Бюджет", "number", False), ("Тип", "select", False), ("Бележка", "textarea", False),
    ]
    assert form["submit_label"] == "Запази"


def test_plan_steps_come_from_the_model_and_progress_from_the_ticks(studio: Studio) -> None:
    spec = {"title": "Продажба на апартамент", "steps": ["Провери документите", "Снимай стаите", "Определи цената", "Публикувай обявата", "Организирай огледи"]}
    chat = studio(specs=[spec])
    body = chat.say("Направи план за продажбата на апартамент с 5 конкретни стъпки")
    card = body["visual_card"]
    plan, progress = card["payload"]["sections"]
    steps = plan["stages"][0]["subtasks"]
    assert [step["text"] for step in steps] == spec["steps"]
    assert progress["items"] == [{"label": "Стъпки", "value": 0}]
    assert "нисък" not in json.dumps(card, ensure_ascii=False)
    for step in steps[:2]:
        done = chat.client.patch(f"/api/visual-cards/{card['id']}/subtask", headers=AUTH, json={"subtask_id": step["id"], "done": True})
        assert done.status_code == 200
    [again] = chat.get("/api/visual-cards", conversation_id=chat.session)["cards"]
    metrics = {item["label"]: item["value"] for item in again["payload"]["sections"][1]["metrics"]}
    assert metrics == {"Стъпки": "5", "Готови": "2", "Остават": "3", "Изпълнено": "40%"}


def test_plan_keeps_no_invented_amounts(studio: Studio) -> None:
    spec = {"title": "Ремонт", "steps": ["Избери майстори", "Плати 4 500 € аванс", "Приеми работата"]}
    body = studio(specs=[spec, spec]).say("/graphics-card ремонт на банята")
    texts = [step["text"] for step in body["visual_card"]["payload"]["sections"][0]["stages"][0]["subtasks"]]
    assert texts == ["Избери майстори", "Приеми работата"]


# --------------------------------------------------------------------------- 30 calculators


def test_calculator_on_request_starts_empty_and_says_what_is_missing(studio: Studio) -> None:
    chat = studio()
    body = chat.say("Направи калкулатор за вноска по кредит")
    spec = body["surface"]
    assert spec["type"] == "calculator" and spec["calculator"] == "loan_payment"
    assert all(field["value"] in ("", None) for field in spec["fields"])
    assert "Попълни: Кредит, Годишна лихва, Срок" in body["reply"]


def test_car_import_answer_brings_the_same_sum_as_a_calculator(studio: Studio) -> None:
    chat = studio(answer="Ето сметката за внос.")
    body = chat.say("Колко ще ми излезе BMW X5 от САЩ за 12 000 $?")
    spec = body["surface"]
    assert spec["calculator"] == "car_import"
    values = {field["id"]: field["value"] for field in spec["fields"]}
    assert (values["origin"], values["price"], values["currency"]) == ("usa", 12000, "USD")
    tool = chat.client.post("/api/tools/run", headers=AUTH, json={"name": "calculate_car_import", "arguments": {"origin": "usa", "price": 12000, "currency": "USD"}}).json()
    assert spec["result"]["total"]["value"] == pytest.approx(tool["result"]["turnkey_total"])
    changed = chat.client.post("/api/calculators/evaluate", headers=AUTH, json={"spec": spec, "values": {**values, "price": 15000}}).json()["result"]
    dearer = chat.client.post("/api/tools/run", headers=AUTH, json={"name": "calculate_car_import", "arguments": {"origin": "usa", "price": 15000, "currency": "USD"}}).json()
    assert changed["total"]["value"] == pytest.approx(dearer["result"]["turnkey_total"])
    assert changed["total"]["value"] > spec["result"]["total"]["value"]


# --------------------------------------------------------------------------- 34 web apps

TASKS = '<!DOCTYPE html><html><head><title>Огледи</title><style>main{margin-top:8px}</style></head><body><main><ul id="l"></ul></main><script>const l=document.getElementById("l");</script></body></html>'
COUNTER = '<main><button id="b">0</button></main><script>let n=0;document.getElementById("b").onclick=e=>{e.target.textContent=++n}</script>'


def test_two_requests_make_two_different_apps(studio: Studio, settings) -> None:
    chat = studio(apps=[f"```html\n{TASKS}\n```", f"Ето:\n```html\n{COUNTER}\n```"])
    first = chat.say("Направи приложение: списък със задачи за огледи с адрес, час и отметка")
    second = chat.say("/web-app брояч на огледи")
    one, two = first["surface"], second["surface"]
    assert one["type"] == two["type"] == "web_app"
    assert one["document"] != two["document"] and one["app_id"] != two["app_id"]
    assert "margin-top:8px" in one["document"], "обикновен стил не се бърка с излизане от рамката"
    asked = [messages[-1]["content"] for messages in chat.llm.asks("app")]
    assert "адрес, час и отметка" in asked[0] and "брояч на огледи" in asked[1]
    assert {app["title"] for app in chat.get("/api/web-apps")["apps"]} == {one["title"], two["title"]}


def test_changing_the_app_gives_the_model_its_code_and_keeps_the_old_version(studio: Studio) -> None:
    chat = studio(apps=[f"```html\n{COUNTER}\n```", f"```html\n{COUNTER.replace('<main>', '<main class=blue>')}\n```"])
    made = chat.say("/web-app брояч на огледи")["surface"]
    body = chat.say("смени цвета на бутона на син")
    changed = body["surface"]
    assert changed["app_id"] == made["app_id"] and (made["version"], changed["version"]) == (1, 2)
    assert "++n" in chat.llm.asks("app")[1][-1]["content"], "сегашният код отива при модела"
    assert body["reply"].startswith("Промених приложението")
    back = chat.client.post(f"/api/web-apps/{made['app_id']}/restore", headers=AUTH, json={"version": 1}).json()["app"]
    assert back["version"] == 3 and "class=blue" not in back["document"]


def test_code_that_reaches_outside_goes_back_once_and_then_is_refused(studio: Studio) -> None:
    outside = '```html\n<main></main><script src="https://cdn.example.com/x.js"></script>\n```'
    chat = studio(apps=[outside, f"```html\n{COUNTER}\n```"])
    assert chat.say("/web-app брояч")["surface"]["type"] == "web_app"
    assert "от интернет" in chat.llm.asks("app")[1][-1]["content"]
    refused = studio(apps=[outside, outside]).say("/web-app брояч")
    assert "surface" not in refused and "Не се получи" in refused["reply"]


def test_app_without_words_asks(studio: Studio) -> None:
    body = studio().say("/web-app")
    assert "surface" not in body and "Какво да прави приложението" in body["reply"]


# --------------------------------------------------------------------------- 35 drafts


def test_draft_is_written_then_shortened_as_the_same_draft(studio: Studio) -> None:
    long = "Здравейте,\nБлагодаря за интереса към апартамента. Предлагам оглед в събота. Кажете ми кой час е удобен.\nПоздрави"
    short = "Здравейте,\nПредлагам оглед в събота. Кога ви е удобно?"
    chat = studio(texts=[long, short])
    first = chat.say("Напиши чернова на имейл до купувач за оглед в събота")
    draft = first["canvas"]["document"]
    assert draft["content"] == long and draft["title"] == "Имейл до купувач за оглед в събота"
    second = chat.say("скъси го")
    after = second["canvas"]["document"]
    assert (after["id"], after["version"], after["content"]) == (draft["id"], 2, short)
    assert "Промених черновата" in second["reply"]
    assert long in chat.llm.asks("change")[0][-1]["content"]
    assert len(chat.get("/api/canvas", conversation_id=chat.session)["documents"]) == 1
    restored = chat.client.post(f"/api/canvas/{draft['id']}/restore", headers=AUTH, json={"version": 1}).json()["document"]
    assert restored["content"] == long and restored["version"] == 3


def test_numbers_nobody_said_are_named_in_the_answer(studio: Studio) -> None:
    body = studio(texts=["Предлагам оглед в 14 часа, цената е 185 000 €."]).say("Напиши чернова на имейл до купувач за оглед в 14 часа")
    assert "Провери тези числа, не си ми ги казвал: 185000." in body["reply"]


def test_canvas_command_with_a_name_opens_an_empty_page(studio: Studio) -> None:
    chat = studio()
    body = chat.say("/canvas Бележка")
    assert body["canvas"]["document"]["content"] == "" and body["canvas"]["document"]["title"] == "Бележка"
    assert "празна" in body["reply"] and not chat.llm.asks("draft")


def test_open_draft_is_in_the_prompt_only_when_the_message_speaks_of_it(studio: Studio) -> None:
    chat = studio(answer="Да.")
    draft = chat.client.post("/api/canvas", headers=AUTH, json={"title": "Оферта", "content": "Цена 210 000 € с капаро."}).json()["document"]
    chat.say("Има ли капаро в текста?", draft_id=draft["id"])
    assert any("капаро." in item["content"] for item in chat.llm.asks("answer")[0]), "черновата е пред модела"
    plain = studio(answer="Да.")
    plain.say("Има ли капаро в договора?")
    assert not any("Цена 210 000 €" in item["content"] for item in plain.llm.asks("answer")[0])


# --------------------------------------------------------------------------- commands and rights


@pytest.mark.parametrize("message", ["/formula за лихва", "/tablet 10 инча", "/maps", "/charts април 3, май 5", "/canvasser", "/visionary идея"])
def test_a_longer_word_is_not_a_command(studio: Studio, message: str) -> None:
    body = studio(answer="Обикновен отговор.").say(message)
    assert body["reply"].startswith("Обикновен отговор.")
    assert not {"surface", "canvas", "visual_card", "vision"} & body.keys()


@pytest.mark.parametrize(
    "message", ["/chart април 3, май 7", "/graphics-card план", "/canvas Бележка", "/vision inbox/a.png", "/ocr inbox/a.png", "/calculator кредит", "Направи графика: април 3, май 7"]
)
def test_agent_without_the_right_gets_no_surface(studio: Studio, fake_db: FakeDatabase, message: str) -> None:
    chat = studio(answer="Нямам такова действие.")
    agent = chat.client.post("/api/agents", headers=AUTH, json={"name": "Ема", "system_prompt": "Ема", "allowed_tools": ["translate_text"]}).json()["agent"]
    body = chat.say(message, agent_id=agent["id"])
    assert not {"surface", "canvas", "visual_card", "vision"} & body.keys()
    if message.startswith("/"):
        assert "няма право" in body["reply"]


def test_blocked_tool_is_said_in_bulgarian(studio: Studio) -> None:
    chat = studio()
    chat.client.put("/api/permissions/tools", headers=AUTH, json={"tool_name": "render_chart", "policy": "blocked"})
    body = chat.say("/chart април 3, май 7")
    assert "surface" not in body and "няма право" in body["reply"] and "render_chart" not in body["reply"]


def test_surface_comes_in_the_stream_and_the_answer_is_saved(studio: Studio) -> None:
    chat = studio()
    rows = chat.stream("Направи графика на продажбите: април 3, май 7")
    assert next(row["surface"] for row in rows if "surface" in row)["type"] == "chart"
    assert "Готова е графиката" in "".join(row.get("token", "") for row in rows)
    session = rows[0]["session_id"]
    assert any("Готова е графиката" in row["content"] for row in chat.db.messages if str(row["session_id"]) == session)


def test_tool_call_of_the_model_without_data_is_an_error_that_teaches_it(studio: Studio) -> None:
    chat = studio()
    for name in ("render_dynamic_ui", "render_interactive_card", "render_chart", "render_form", "render_table", "render_map", "render_calculator", "render_visual_card", "generate_web_app"):
        result = chat.client.post("/api/tools/run", headers=AUTH, json={"name": name, "arguments": {"title": "офис"}}).json()
        assert result["ok"] is False, name
        if name != "generate_web_app":
            assert "Приема се:" in result["error"], name


def test_the_app_named_in_quotes_is_the_one_that_changes(studio: Studio) -> None:
    """The button „Поправи“ under an older app speaks of that app, not of the last one."""
    page = "```html\n<html><head><title>{0}</title></head><body><p>{0}</p></body></html>\n```"
    chat = studio(apps=[page.format("Огледи"), page.format("Ключове"), page.format("Огледи поправени")])
    first = chat.say("/web-app огледи с адрес и час")["surface"]
    second = chat.say("/web-app кой е взел ключове")["surface"]
    assert first["app_id"] != second["app_id"]
    fixed = chat.say("/web-app поправи приложението „Огледи“, при работа дава грешка: x is not defined")["surface"]
    assert (fixed["app_id"], fixed["version"]) == (first["app_id"], 2)
    assert "<p>Огледи</p>" in chat.llm.asks("app")[-1][1]["content"]


def test_code_cut_in_the_middle_goes_back_to_the_model(studio: Studio) -> None:
    whole = "<html><body><button>Добави</button><script>let a=1</script></body></html>"
    chat = studio(apps=[f"```html\n{whole[:50]}", f"```html\n{whole}\n```"])
    data = chat.say("/web-app списък с огледи")
    assert data["surface"]["html"] == whole
    assert "прекъснат" in chat.llm.asks("app")[-1][-1]["content"]


def test_chart_is_called_by_its_own_name(studio: Studio) -> None:
    assert studio().say("Направи графика на продажбите: април 3, май 7")["reply"].startswith("Готова е графиката на продажбите: април 3")
