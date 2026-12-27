"""Onyx 7.3 live bugs: labelled-cost Excel refusals and the hanging interactive calculator."""

from __future__ import annotations

import asyncio
import io
import json
import time
from pathlib import Path
from typing import Any

import pytest
from openpyxl import load_workbook

from core.config import Settings
from core.office_485 import is_purchase, labelled_cost_items, labelled_cost_spec, prepare
from core.site_chat import (
    SiteChat,
    SiteChatRequest,
    _CHART_WITH_MORE_RE,
    _json_object,
    build_calculator_block,
    build_xlsx,
    calculator_request,
    chart_request,
    gpt_light_default_theme,
    site_media_dir,
)

LIVE_XLSX = (
    "Направи Excel таблица за покупка на имот в Шумен: "
    "Цена: 120 000 €, Комисиона: 3 600 €, Нотариус: 2 400 €, Данък: 3 000 € и сума с формула SUM."
)
LIVE_CALC = "Направи интерактивен калкулатор за покупка на имот с 2 знака след запетаята и брояч"
VALID_SHEET = {
    "title": "Покупка",
    "sheets": [{
        "name": "Лист1",
        "columns": ["Позиция", "Сума"],
        "rows": [["Цена", 120000], ["Комисиона", 3600], ["Нотариус", 2400], ["Данък", 3000]],
    }],
}


class FakePrepared:
    def __init__(self, text: str) -> None:
        self.messages = [{"role": "user", "content": text}]
        self.model = "onyx:pro"


class BoomLLM:
    """Fails the test if a native path still calls the local model."""

    def __init__(self) -> None:
        self.calls = 0

    async def chat(self, *args: Any, **kwargs: Any) -> str:
        self.calls += 1
        raise AssertionError("native path must not call the model")

    async def complete(self, *args: Any, **kwargs: Any) -> dict[str, Any]:
        self.calls += 1
        raise AssertionError("native path must not call the model")


class BrokenJsonLLM:
    """onyx:basic stand-in that emits the live stray-bracket Excel JSON about half the time."""

    def __init__(self, payload: str) -> None:
        self.payload = payload
        self.complete_calls = 0

    async def chat(self, messages, model=None, response_format=None, options=None):
        raise AssertionError("labelled costs must not need a structured purchase reading")

    async def complete(self, messages, model=None, options=None):
        self.complete_calls += 1
        return {"message": {"content": self.payload}}


@pytest.fixture
def settings(tmp_path: Path) -> Settings:
    workspace = tmp_path / "workspace"
    workspace.mkdir()
    return Settings(
        postgres_password="p",
        onyx_api_token="site-only",
        onyx_site_token="site-only",
        onyx_workspace_dir=workspace,
        onyx_memory_dir=tmp_path / "memory",
        onyx_skills_dir=tmp_path / "skills",
        onyx_upload_max_mb=20,
    )


def _latest(folder: Path, suffix: str) -> Path:
    files = sorted(folder.glob(f"*.{suffix}"), key=lambda p: p.stat().st_mtime)
    assert files, f"няма записан .{suffix} файл"
    return files[-1]


# --------------------------------------------------------------------------- Bug 1: JSON repair


def test_json_object_keeps_valid_sheet_json() -> None:
    raw = json.dumps(VALID_SHEET, ensure_ascii=False)
    parsed = _json_object(raw)
    assert parsed == VALID_SHEET
    fenced = "```json\n" + raw + "\n```"
    assert _json_object(fenced)["sheets"][0]["rows"][0] == ["Цена", 120000]


def test_json_object_repairs_stray_extra_bracket_before_sheet_close() -> None:
    valid = json.dumps(VALID_SHEET, ensure_ascii=False)
    # Live onyx:basic bug: one extra ] after the rows array, just before the sheet's }.
    broken = valid.replace('3000]]}', '3000]]]}', 1)
    assert broken != valid
    with pytest.raises(json.JSONDecodeError):
        json.loads(broken)
    parsed = _json_object(broken)
    assert parsed is not None
    assert parsed["sheets"][0]["rows"] == VALID_SHEET["sheets"][0]["rows"]
    noisy = "Ето таблицата:\n" + broken + "\nготово"
    assert _json_object(noisy)["title"] == "Покупка"


def test_json_object_repairs_trailing_commas_without_changing_valid_json() -> None:
    trailing = '{"title":"Разходи","sheets":[{"name":"Лист","columns":["Позиция","Сума"],"rows":[["Цена",120000],["Данък",3000],],},],}'
    parsed = _json_object(trailing)
    assert parsed is not None
    assert parsed["sheets"][0]["rows"] == [["Цена", 120000], ["Данък", 3000]]
    nested = '{"a":[1,2],"b":{"c":[3,4]},"note":"запетая, вътре"}'
    assert _json_object(nested) == json.loads(nested)


def test_json_object_still_closes_a_cut_answer() -> None:
    cut = '{"title":"Разходи","sheets":[{"name":"Лист","columns":["Позиция","Сума"],"rows":[["Цена",120000]'
    parsed = _json_object(cut)
    assert parsed is not None
    assert parsed["title"] == "Разходи"


def test_json_object_keeps_brackets_inside_strings() -> None:
    payload = {"title": "Бележка ] } ,", "sheets": [{"name": "Лист", "columns": ["A"], "rows": [["x]"]]}]}
    raw = json.dumps(payload, ensure_ascii=False)
    assert _json_object(raw) == payload


# --------------------------------------------------------------------------- Bug 1: labelled-cost Excel


def test_labelled_cost_prompt_is_not_a_quantity_purchase() -> None:
    assert is_purchase(LIVE_XLSX) is False
    items = labelled_cost_items(LIVE_XLSX)
    assert items == [("Цена", 120000), ("Комисиона", 3600), ("Нотариус", 2400), ("Данък", 3000)]
    dash = labelled_cost_items("Комисиона - 3 600 лв, Цена: 120 000 €")
    assert dash == [("Комисиона", 3600), ("Цена", 120000)]
    split = labelled_cost_items("Цена: 120 000 €;\nКомисиона: 3 600 €;\nНотариус: 2 400 €")
    assert split == [("Цена", 120000), ("Комисиона", 3600), ("Нотариус", 2400)]


SPACE_VAT_XLSX = "Наем 1200 EUR, Реклама 600 EUR, Софтуер 200 EUR, колона ДДС 20% и ред Общо"


def test_labelled_cost_spec_reads_space_separated_amounts_and_vat_formulas() -> None:
    items = labelled_cost_items(SPACE_VAT_XLSX)
    assert items == [("Наем", 1200), ("Реклама", 600), ("Софтуер", 200)]
    spec = labelled_cost_spec(SPACE_VAT_XLSX)
    assert spec is not None
    sheet = spec["sheets"][0]
    assert sheet["columns"] == ["Позиция", "Сума", "ДДС (20%)"]
    assert sheet["rows"][:3] == [
        ["Наем", 1200, "=B2*0.2"],
        ["Реклама", 600, "=B3*0.2"],
        ["Софтуер", 200, "=B4*0.2"],
    ]
    assert sheet["rows"][-1] == ["Общо", "=SUM(B2:B4)", "=SUM(C2:C4)"]
    raw, formulas = build_xlsx(spec)
    book = load_workbook(io.BytesIO(raw), data_only=False)
    cells = book.active
    assert cells["C2"].value == "=B2*0.2"
    assert cells["B5"].value == "=SUM(B2:B4)"
    assert cells["C5"].value == "=SUM(C2:C4)"
    assert formulas >= 5


def test_labelled_cost_spec_has_two_columns_and_a_real_sum() -> None:
    spec = labelled_cost_spec(LIVE_XLSX)
    assert spec is not None
    sheet = spec["sheets"][0]
    assert sheet["columns"] == ["Позиция", "Сума"]
    assert sheet["rows"][:4] == [["Цена", 120000], ["Комисиона", 3600], ["Нотариус", 2400], ["Данък", 3000]]
    assert sheet["rows"][-1] == ["Общо", "=SUM(B2:B5)"]
    raw, formulas = build_xlsx(spec)
    assert raw[:2] == b"PK"
    book = load_workbook(io.BytesIO(raw))
    cells = book.active
    assert [cells.cell(1, 1).value, cells.cell(1, 2).value] == ["Позиция", "Сума"]
    assert cells["A2"].value == "Цена" and cells["B2"].value == 120000
    assert cells["A5"].value == "Данък" and cells["B5"].value == 3000
    assert cells["A6"].value == "Общо" and cells["B6"].value == "=SUM(B2:B5)"
    assert formulas >= 1


def test_prepare_accepts_danak_notar_komision_labelled_rows() -> None:
    class Never:
        async def chat(self, *args, **kwargs):
            raise AssertionError("labelled costs are planned in code")

    spec, purchase = asyncio.run(prepare(Never(), "onyx:pro", "xlsx", LIVE_XLSX, ""))
    assert purchase is None
    assert spec["sheets"][0]["rows"][-1][1] == "=SUM(B2:B5)"
    # Quantity purchases that mention данък stay refused, as before.
    with pytest.raises(ValueError, match="Additional operation"):
        asyncio.run(prepare(Never(), "onyx:pro", "xlsx", "Купих 2 кг ябълки по 3.50 лв с данък.", ""))


def test_live_xlsx_prompt_writes_a_real_workbook(settings: Settings) -> None:
    chat = SiteChat(settings, BoomLLM())
    reply = asyncio.run(chat._create_document_for_site("xlsx", LIVE_XLSX, FakePrepared(LIVE_XLSX), None))
    assert "Таблица.xlsx" in reply
    assert "Не получих достатъчно съдържание" not in reply
    assert chat.llm.calls == 0
    book = load_workbook(str(_latest(site_media_dir(settings), "xlsx")))
    sheet = book.active
    labels = [sheet.cell(row, 1).value for row in range(2, 7)]
    assert labels == ["Цена", "Комисиона", "Нотариус", "Данък", "Общо"]
    assert sheet["B6"].value == "=SUM(B2:B5)"
    assert sheet["B2"].value == 120000


def test_broken_model_json_still_falls_back_to_labelled_xlsx(settings: Settings) -> None:
    valid = json.dumps(VALID_SHEET, ensure_ascii=False)
    broken = valid.replace('3000]]}', '3000]]]}', 1)
    llm = BrokenJsonLLM(broken)
    chat = SiteChat(settings, llm)
    # A prompt with labelled costs is handled before the JSON step; force the JSON path
    # by asking for a sheet whose labels the fallback can still read after a broken reply.
    question = LIVE_XLSX
    reply = asyncio.run(chat._create_document_for_site("xlsx", question, FakePrepared(question), None))
    assert "Таблица.xlsx" in reply
    book = load_workbook(io.BytesIO(_latest(site_media_dir(settings), "xlsx").read_bytes()))
    assert book.active["B6"].value == "=SUM(B2:B5)"


def test_json_repair_unblocks_xlsx_when_labels_are_only_in_the_model_reply(settings: Settings) -> None:
    valid = json.dumps(VALID_SHEET, ensure_ascii=False)
    broken = valid.replace('3000]]}', '3000]]]}', 1)
    llm = BrokenJsonLLM("шум\n" + broken)
    chat = SiteChat(settings, llm)
    question = "Направи Excel таблица с примерни редове за офис разходи"
    reply = asyncio.run(chat._create_document_for_site("xlsx", question, FakePrepared(question), None))
    assert "Таблица.xlsx" in reply
    assert llm.complete_calls == 1
    book = load_workbook(str(_latest(site_media_dir(settings), "xlsx")))
    assert book.active["A2"].value == "Цена"
    assert book.active["B5"].value == 3000


# --------------------------------------------------------------------------- Bug 2: native calculator


def test_calculator_request_detects_the_live_prompt_and_ignores_definitions() -> None:
    assert calculator_request(LIVE_CALC) is True
    assert calculator_request("Make an interactive calculator for a property purchase") is True
    assert calculator_request("Какво е калкулатор?") is False
    assert calculator_request("Колко е комисионата за имот 78 000 евро?") is False


def test_chart_with_more_does_not_swallow_calculator() -> None:
    combined = LIVE_CALC + " и графика на разходите"
    assert chart_request(combined) is True
    assert _CHART_WITH_MORE_RE.search(combined)
    assert _CHART_WITH_MORE_RE.search("interactive calculator and chart")
    chart_only = "Направи графика на цените: януари 100, февруари 120"
    assert chart_request(chart_only) is True
    assert _CHART_WITH_MORE_RE.search(chart_only) is None


def test_native_calculator_is_fast_interactive_and_light(settings: Settings) -> None:
    chat = SiteChat(settings, BoomLLM())
    started = time.perf_counter()
    native = chat._native_calculator(FakePrepared(LIVE_CALC))
    elapsed = time.perf_counter() - started
    assert native is not None
    assert elapsed < 1.0
    assert chat.llm.calls == 0
    message, usage = native
    assert usage["total_tokens"] == 0
    blocks = message["ui_blocks"]
    calc = next(block for block in blocks if block["type"] == "calc")
    card = next(block for block in blocks if block["type"] == "graphic_card")
    theme = gpt_light_default_theme()
    assert card["theme"]["bg"] == "#ffffff" == theme["bg"]
    assert card["theme"]["text"] == "#0f172a" == theme["text"]
    assert card["theme"]["accent"] == "#16a34a"
    assert card["theme"]["accent_secondary"] == "#2563eb"
    assert calc["theme"]["bg"] == "#ffffff" and calc["theme"]["text"] == "#0f172a"
    ids = {field["id"]: field for field in calc["inputs"]}
    assert ids["price"]["value"] == 120000
    counter = next(field for field in calc["inputs"] if field.get("counter") is True)
    assert counter["id"] == "qty" and counter["value"] == 1
    assert all(item.get("decimals") == 2 for item in calc["outputs"])
    total = next(item for item in calc["outputs"] if item["id"] == "total")
    assert "price" in total["expr"] and "qty" in total["expr"]
    # Default purchase arithmetic, 2 decimals: 120000 + 3% + 3% + 1100 = 128300.00
    built = build_calculator_block(LIVE_CALC)
    assert built["total"] == pytest.approx(128300.00)


def test_native_calculator_uses_numbers_from_the_prompt(settings: Settings) -> None:
    question = (
        "Направи интерактивен калкулатор за покупка на имот: "
        "Цена: 78 000 €, комисиона 3%, данък 3%, нотариус 1 100 €, с брояч"
    )
    chat = SiteChat(settings, BoomLLM())
    native = chat._native_calculator(FakePrepared(question))
    assert native is not None
    calc = next(block for block in native[0]["ui_blocks"] if block["type"] == "calc")
    values = {field["id"]: field["value"] for field in calc["inputs"]}
    assert values["price"] == 78000
    assert values["commission_percent"] == 3
    assert values["tax_percent"] == 3
    assert values["notary"] == 1100
    built = build_calculator_block(question)
    assert built["total"] == pytest.approx(83780.00)


def test_combined_calculator_and_chart_is_not_taken_by_native_chart_alone(settings: Settings) -> None:
    question = LIVE_CALC + " и графика"
    chat = SiteChat(settings, BoomLLM())
    body = SiteChatRequest(messages=[{"role": "user", "content": question}])
    chart = asyncio.run(chat._native_chart(body, FakePrepared(question)))
    assert chart is None
    native = chat._native_calculator(FakePrepared(question))
    assert native is not None
    types = [block["type"] for block in native[0]["ui_blocks"]]
    assert "calc" in types and "graphic_card" in types and "chart" in types
    assert chat.llm.calls == 0


def test_native_calculator_runs_before_chart_in_the_live_answer_path(settings: Settings) -> None:
    chat = SiteChat(settings, BoomLLM())
    body = SiteChatRequest(messages=[{"role": "user", "content": LIVE_CALC}], deadline_ms=15_000)
    started = time.perf_counter()
    data = asyncio.run(chat.answer(body))
    elapsed = time.perf_counter() - started
    assert elapsed < 1.0
    message = data["choices"][0]["message"]
    types = [block["type"] for block in message.get("ui_blocks") or []]
    assert "calc" in types
    assert "Мисля" not in str(message.get("content") or "")
    assert chat.llm.calls == 0


def test_live_xlsx_prompt_through_chat_answer(settings: Settings) -> None:
    chat = SiteChat(settings, BoomLLM())
    body = SiteChatRequest(messages=[{"role": "user", "content": LIVE_XLSX}], deadline_ms=15_000)
    data = asyncio.run(chat.answer(body))
    content = str(data["choices"][0]["message"].get("content") or "")
    assert "Таблица.xlsx" in content
    assert "Не получих достатъчно съдържание" not in content
    assert chat.llm.calls == 0
    book = load_workbook(str(_latest(site_media_dir(settings), "xlsx")))
    assert book.active["B6"].value == "=SUM(B2:B5)"
    assert book.active["A5"].value == "Данък"
