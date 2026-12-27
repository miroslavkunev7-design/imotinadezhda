"""Module 5: geographic maps, web mini-apps, editable canvas, and site-chat wiring."""

from __future__ import annotations

import asyncio
from typing import Any

import pytest

from core.config import Settings
from core.module1_logic import direct_module1_answer
from core.module3_research import is_module3_research_turn
from core.module4_code import is_module4_code_turn
from core.module5_ui import (
    extract_coordinates,
    haversine_km,
    is_canvas_request,
    is_map_request,
    is_web_app_request,
    parse_vote_options,
    try_module5_ui,
    valid_coord,
)
from core.site_chat import (
    SiteChat,
    SiteChatRequest,
    _attach_ui_blocks,
    calculator_request,
    chart_request,
    detect_plan_card_request,
    site_compat_blocks,
)


Q33 = "Покажи Шумен и Варна на географска карта с маркери."
Q33_LATIN = "Show Shumen and Varna on a map with markers."
Q33_INFLECTED = "Покажи на карта от Пловдива до Бургаса."
Q33_COORDS = "Постави маркери на карта: 43.2712, 26.9361 и 43.2141, 27.9147."
Q33_BAD = "Покажи на карта координати 200.0, 400.0."
Q34 = "Направи уеб приложение за гласуване между А и Б."
Q34_YESNO = "Създай мини приложение: гласуване между Да и Не."
Q34_COUNTER = "Направи уеб приложение с интерактивен брояч."
Q34_TIMER = "Направи таймер приложение в чата."
Q35 = "Отвори редактируем текстов блок: Среща в офиса в 10:00."
Q35_QUOTED = "Сложи в редактируем блок „Чернова на оферта за Шумен“."

M1 = "Отговори сега само с думите с малки букви от „ДЪБ, липа, БОР, ела“, разделени с наклонена черта без интервали."
M2 = "Колко договора има сега в двете папки и чия е всяка?"
M3 = "Потърси в официалния сайт на Python каква е разликата между list.sort и sorted и дай точните връзки."
M4 = "Изпълни Python и покажи изхода, кода за изход и версията на Python: print(2+2)"
CHART = "Направи графика на цените: януари 100, февруари 120"
TABLE = "Направи таблица с колони Град и Цена: Шумен 120000, Варна 95000"
CALC = "Направи интерактивен калкулатор за покупка на имот с 2 знака след запетаята и брояч"
CHECKLIST = "Направи интерактивна карта за задачи с етапи и отметки за преместване на офиса."
GRAPHIC = "/graphic-card план за огледи"
MEMORY_CARD = "Покажи паметна карта за разговора."


class BoomLLM:
    def __init__(self) -> None:
        self.calls = 0

    async def complete(self, *args: Any, **kwargs: Any) -> dict[str, Any]:
        self.calls += 1
        raise AssertionError("Module 5 must answer without a successful model call")


class FakePrepared:
    def __init__(self, text: str) -> None:
        self.messages = [{"role": "user", "content": text}]
        self.model = "onyx:pro"


@pytest.fixture
def settings(tmp_path) -> Settings:
    workspace = tmp_path / "workspace"
    workspace.mkdir()
    (workspace / "outputs").mkdir()
    return Settings(
        postgres_password="p",
        onyx_api_token="site-only",
        onyx_site_token="site-only",
        onyx_workspace_dir=workspace,
        onyx_memory_dir=tmp_path / "memory",
        onyx_skills_dir=tmp_path / "skills",
        onyx_upload_max_mb=20,
    )


def _user(text: str) -> list[dict[str, str]]:
    return [{"role": "user", "content": text}]


def _answer(settings: Settings, question: str) -> dict[str, Any]:
    chat = SiteChat(settings, BoomLLM())
    data = asyncio.run(chat.answer(SiteChatRequest(messages=_user(question), deadline_ms=20_000)))
    return data["choices"][0]["message"]


# --------------------------------------------------------------------------- №33 maps


def test_item_33_shumen_varna_map_has_markers_center_and_haversine() -> None:
    found = try_module5_ui(Q33)
    assert found is not None
    reply, blocks = found
    assert len(blocks) == 1
    block = blocks[0]
    assert block["type"] == "map"
    labels = [marker["label"] for marker in block["markers"]]
    assert labels == ["Шумен", "Варна"]
    shumen, varna = block["markers"]
    assert shumen["lat"] == pytest.approx(43.2712)
    assert shumen["lng"] == pytest.approx(26.9361)
    assert varna["lat"] == pytest.approx(43.2141)
    assert varna["lng"] == pytest.approx(27.9147)
    assert valid_coord(shumen["lat"], shumen["lng"])
    assert valid_coord(varna["lat"], varna["lng"])
    assert block["lat"] == pytest.approx(round((43.2712 + 43.2141) / 2, 5))
    assert block["lng"] == pytest.approx(round((26.9361 + 27.9147) / 2, 5))
    expected = round(haversine_km(43.2712, 26.9361, 43.2141, 27.9147), 1)
    assert block["distance_km"] == expected
    assert 78.0 <= block["distance_km"] <= 81.0
    assert "Шумен" in reply and "Варна" in reply
    assert "км" in reply


def test_item_33_latin_and_inflected_city_names() -> None:
    latin = try_module5_ui(Q33_LATIN)
    assert latin is not None
    assert [marker["label"] for marker in latin[1][0]["markers"]] == ["Шумен", "Варна"]
    inflected = try_module5_ui(Q33_INFLECTED)
    assert inflected is not None
    assert [marker["label"] for marker in inflected[1][0]["markers"]] == ["Пловдив", "Бургас"]


def test_item_33_explicit_coordinates_and_invalid_coords_rejected() -> None:
    found = try_module5_ui(Q33_COORDS)
    assert found is not None
    markers = found[1][0]["markers"]
    assert len(markers) == 2
    assert markers[0]["lat"] == pytest.approx(43.2712)
    assert extract_coordinates("200.0, 400.0") == []
    assert valid_coord(200.0, 400.0) is False
    assert try_module5_ui(Q33_BAD) is None
    mixed = extract_coordinates("маркери 43.2712, 26.9361 и 99.0, 10.0")
    assert mixed == [(43.2712, 26.9361)]


# --------------------------------------------------------------------------- №34 web apps


def test_item_34_voting_app_between_a_and_b() -> None:
    found = try_module5_ui(Q34)
    assert found is not None
    reply, blocks = found
    block = blocks[0]
    assert block["type"] == "web_app"
    html = block["html"]
    assert html.lstrip().lower().startswith("<!doctype html>")
    assert "#ffffff" in html
    assert "#f9fafb" in html
    assert "#e5e7eb" in html
    assert "#0f172a" in html
    assert "#475569" in html
    assert "#10a37f" in html
    assert "#2563eb" in html
    assert 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif' in html
    assert 'data-vote="0"' in html and 'data-vote="1"' in html
    assert ">А</button>" in html and ">Б</button>" in html
    assert "Нулирай" in html
    assert "data-count" in html and "data-pct" in html
    assert "Нулирай" in html and "reset" in html
    assert "гласуване" in reply.casefold() or "Гласуване" in block["title"]
    assert parse_vote_options(Q34) == ["А", "Б"]
    assert parse_vote_options(Q34_YESNO) == ["Да", "Не"]
    assert "http://" not in html and "https://" not in html
    assert "<script src" not in html.lower()


def test_item_34_counter_and_timer_mini_apps() -> None:
    counter = try_module5_ui(Q34_COUNTER)
    assert counter is not None and counter[1][0]["type"] == "web_app"
    assert "Нулирай" in counter[1][0]["html"]
    timer = try_module5_ui(Q34_TIMER)
    assert timer is not None and timer[1][0]["type"] == "web_app"
    assert "Старт" in timer[1][0]["html"]


# --------------------------------------------------------------------------- №35 canvas


def test_item_35_canvas_preserves_exact_initial_text() -> None:
    found = try_module5_ui(Q35)
    assert found is not None
    reply, blocks = found
    block = blocks[0]
    assert block["type"] == "canvas"
    assert block["title"] == "Редактируем текстов блок"
    assert block["text"] == "Среща в офиса в 10:00."
    quoted = try_module5_ui(Q35_QUOTED)
    assert quoted is not None
    assert quoted[1][0]["text"] == "Чернова на оферта за Шумен"
    assert "редактируем" in reply.casefold()


# --------------------------------------------------------------------------- site-chat integration


def test_site_chat_attaches_module5_blocks_and_survives_compat(settings: Settings) -> None:
    message = _answer(settings, Q33)
    blocks = message.get("ui_blocks") or []
    mapped = next(block for block in blocks if block.get("type") == "map")
    assert [marker["label"] for marker in mapped["markers"]] == ["Шумен", "Варна"]
    attached = _attach_ui_blocks(
        {"role": "assistant", "content": message["content"], "ui_blocks": [mapped]},
        _user(Q33),
    )
    assert any(block.get("type") == "map" and block.get("markers") for block in attached)
    compat = site_compat_blocks([mapped])
    assert compat[0]["type"] == "map"
    assert compat[0]["distance_km"] == mapped["distance_km"]

    vote = _answer(settings, Q34)
    web = next(block for block in vote["ui_blocks"] if block.get("type") == "web_app")
    kept = _attach_ui_blocks(
        {"role": "assistant", "content": vote["content"], "ui_blocks": [web]},
        _user(Q34),
    )
    assert kept[0]["type"] == "web_app"
    assert "data-vote" in kept[0]["html"]
    assert site_compat_blocks([web])[0]["html"] == web["html"]

    canvas_msg = _answer(settings, Q35)
    canvas = next(block for block in canvas_msg["ui_blocks"] if block.get("type") == "canvas")
    survived = site_compat_blocks(
        _attach_ui_blocks(
            {"role": "assistant", "content": canvas_msg["content"], "ui_blocks": [canvas]},
            _user(Q35),
        )
    )
    assert survived[0]["type"] == "canvas"
    assert survived[0]["text"] == "Среща в офиса в 10:00."


def test_native_module5_runs_in_both_answer_paths(settings: Settings) -> None:
    chat = SiteChat(settings, BoomLLM())
    native = chat._native_module5(FakePrepared(Q33))
    assert native is not None
    assert native[0]["ui_blocks"][0]["type"] == "map"
    data = asyncio.run(chat.answer(SiteChatRequest(messages=_user(Q34), deadline_ms=15_000)))
    assert data["choices"][0]["message"]["ui_blocks"][0]["type"] == "web_app"
    assert chat.llm.calls == 0


# --------------------------------------------------------------------------- non-hijack


@pytest.mark.parametrize(
    "question",
    [M1, M2, M3, M4, CHART, TABLE, CALC, CHECKLIST, GRAPHIC, MEMORY_CARD],
)
def test_module5_does_not_hijack_other_turns(question: str) -> None:
    assert try_module5_ui(question) is None
    assert is_map_request(question) is False
    assert is_web_app_request(question) is False
    assert is_canvas_request(question) is False


def test_prior_modules_and_native_routes_still_claim_their_prompts(settings: Settings) -> None:
    assert direct_module1_answer(M1)
    assert is_module3_research_turn(Q34) is False
    assert is_module3_research_turn(M3) is True
    assert is_module4_code_turn(M4) is True
    assert calculator_request(CALC) is True
    assert chart_request(CHART) is True
    assert detect_plan_card_request(CHECKLIST) is not None

    calc = _answer(settings, CALC)
    types = [block.get("type") for block in calc.get("ui_blocks") or []]
    assert "calc" in types
    assert "web_app" not in types
    assert "map" not in types

    module1 = _answer(settings, M1)
    assert str(module1.get("content") or "") == "липа/ела"
    assert not (module1.get("ui_blocks") or [])
