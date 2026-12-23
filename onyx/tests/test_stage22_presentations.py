"""Module 8, component 51: slides with text in them, photos in their shape, long lists that go on, changes in a deck."""

from __future__ import annotations

import asyncio
import json
from pathlib import Path
from typing import Any

import pytest
from PIL import Image
from pptx import Presentation

from core.config import Settings
from core.tools import deck_plan, doc_blocks
from core.tools.documents import edit_document, read_document
from core.tools.presentations import PresentationError, generate_presentation


@pytest.fixture(autouse=True)
def folders(settings: Settings) -> None:
    (settings.onyx_workspace_dir / "uploads").mkdir(parents=True, exist_ok=True)


def _deck(settings: Settings, result: dict[str, Any]) -> Any:
    return Presentation(str(settings.onyx_workspace_dir / result["path"]))


def _words(slide: Any) -> str:
    return "\n".join(shape.text_frame.text for shape in slide.shapes if shape.has_text_frame)


@pytest.mark.parametrize("given", [
    {"content": ["Юг", "Асансьор"]}, {"text": "Юг\nАсансьор"}, {"points": ["Юг", "Асансьор"]}, {"body": "- Юг\n- Асансьор"}, {"description": "Юг\nАсансьор"},
    {"bullets": [{"title": "Юг", "text": ""}, "Асансьор"]}, {"type": "text", "content": "Юг\nАсансьор"}, {"type": "kpi", "bullets": ["Юг", "Асансьор"]},
])
def test_content_reaches_the_slide_under_any_name(settings: Settings, given: dict[str, Any]) -> None:
    deck = _deck(settings, generate_presentation(settings, "Лазур", [{"title": "Предимства", **given}]))
    assert deck.slides[1].shapes.title.text_frame.text == "Предимства"
    assert deck.slides[1].placeholders[1].text_frame.text == "Юг\nАсансьор"


def test_unknown_content_is_an_error_and_not_an_empty_slide(settings: Settings) -> None:
    with pytest.raises(PresentationError, match="слайд 2 „Цена“ остава празен: не познавам съдържание"):
        generate_presentation(settings, "Лазур", [{"title": "Цена", "съдържание": "145 000"}])
    for kind, word in (("kpi", "показателите"), ("table", "редовете"), ("image", "снимката"), ("comparison", "двете страни")):
        with pytest.raises(PresentationError, match=word):
            generate_presentation(settings, "Лазур", [{"title": "Цена", "type": kind}])
    assert not list((settings.onyx_workspace_dir / "outputs").glob("*"))


def test_photo_keeps_its_shape_and_stands_upright(settings: Settings) -> None:
    folder = settings.onyx_workspace_dir / "uploads"
    Image.new("RGB", (600, 900), "blue").save(folder / "tall.jpg")
    turned = Image.new("RGB", (900, 600), "blue")
    exif = turned.getexif()
    exif[0x0112] = 6
    turned.save(folder / "phone.jpg", exif=exif)
    Image.new("RGB", (900, 600), "blue").save(folder / "w.webp")
    deck = _deck(settings, generate_presentation(settings, "Снимки", [{"type": "image", "title": name, "image_path": f"uploads/{name}"} for name in ("tall.jpg", "phone.jpg", "w.webp")]))
    ratios = [next(shape.width / shape.height for shape in slide.shapes if shape.shape_type == 13) for slide in list(deck.slides)[1:]]
    assert ratios == pytest.approx([2 / 3, 2 / 3, 1.5], rel=0.01)
    # Помощни файлове не остават при документите на човека.
    assert [item.name for item in (settings.onyx_workspace_dir / "outputs").iterdir()] == ["снимки.pptx"]


def test_long_list_goes_on_and_nothing_runs_off(settings: Settings) -> None:
    items = [f"Точка {number}: имотът е в тиха част на квартала, близо до училище, спирка и магазин, с паркинг пред входа" for number in range(25)]
    result = generate_presentation(settings, "Дълга", [{"title": "Описание", "bullets": items, "notes": "кажи го бавно"}])
    slides = list(_deck(settings, result).slides)[1:]
    assert [slide.shapes.title.text_frame.text for slide in slides][:2] == ["Описание", "Описание (2)"]
    assert [text for slide in slides for text in slide.placeholders[1].text_frame.text.split("\n")] == items
    assert all(run.font.size.pt >= 14 for slide in slides for paragraph in slide.placeholders[1].text_frame.paragraphs for run in paragraph.runs)
    assert "продължава" in result["summary"] and slides[0].notes_slide.notes_text_frame.text == "кажи го бавно"


def test_long_table_goes_on_with_its_headings(settings: Settings) -> None:
    rows = [[f"Разход {number}", f"{number} €"] for number in range(40)]
    slides = list(_deck(settings, generate_presentation(settings, "Т", [{"type": "table", "title": "Разходи", "headers": ["Вид", "Сума"], "rows": rows}])).slides)[1:]
    grids = [next(shape.table for shape in slide.shapes if shape.has_table) for slide in slides]
    assert len(grids) > 1 and all(grid.cell(0, 0).text == "Вид" for grid in grids)
    assert [grid.cell(row, 0).text for grid in grids for row in range(1, len(grid.rows))] == [row[0] for row in rows]
    assert all(sum(row.height for row in grid.rows) / 914400 < 5.9 for grid in grids)


def test_five_metrics_are_not_four(settings: Settings) -> None:
    metrics = [{"label": f"П{number}", "value": number} for number in range(1, 6)]
    deck = _deck(settings, generate_presentation(settings, "Ч", [{"type": "kpi", "title": "Числа", "metrics": metrics}]))
    text = "\n".join(_words(slide) for slide in deck.slides)
    assert all(f"П{number}" in text for number in range(1, 6))


def test_same_title_does_not_overwrite(settings: Settings) -> None:
    first, second = (generate_presentation(settings, "Лазур", [{"title": "А", "text": str(number)}]) for number in range(2))
    assert (first["name"], second["name"]) == ("лазур.pptx", "лазур-2.pptx")


def test_slides_are_changed_added_moved_and_deleted(settings: Settings) -> None:
    path = generate_presentation(settings, "Лазур", [{"title": "Цена", "bullets": ["140 000 €", "без ДДС"]}, {"title": "Етаж", "bullets": ["4"]}])["path"]

    def titles() -> list[str]:
        return [slide.shapes.title.text_frame.text for slide in Presentation(str(settings.onyx_workspace_dir / path)).slides]

    edit_document(settings, path, "set_slide", index=2, bullets=["145 000 €"])
    slide = Presentation(str(settings.onyx_workspace_dir / path)).slides[1]
    assert slide.placeholders[1].text_frame.text == "145 000 €" and titles() == ["Лазур", "Цена", "Етаж"]
    assert slide.placeholders[1].text_frame.paragraphs[0].runs[0].font.name == "Arial"
    edit_document(settings, path, "add_slide", index=2, slide={"title": "Площ", "type": "kpi", "metrics": {"Площ": "68 м²"}})
    edit_document(settings, path, "move_slide", index=4, to=2)
    assert titles() == ["Лазур", "Етаж", "Площ", "Цена"]
    edit_document(settings, path, "delete_slide", index="последния")
    edit_document(settings, path, "replace", find="68 м²", replace="70 м²")
    assert titles() == ["Лазур", "Етаж", "Площ"] and "70 м²" in read_document(settings, path)["text"]
    edit_document(settings, path, "set_slide", index=3, type="table", rows=[["Стая", "Площ"], ["Хол", "24"]])
    assert "Хол | 24" in read_document(settings, path)["text"] and titles() == ["Лазур", "Етаж", "Площ"]
    with pytest.raises(PresentationError, match="от 1 до 3"):
        edit_document(settings, path, "delete_slide", index=9)


class _Model:
    def __init__(self, answer: Any) -> None:
        self.answer, self.asked = answer, []

    async def chat(self, messages: list[dict[str, str]], model: str | None = None, stream: bool = False) -> str:
        self.asked.append(messages)
        if isinstance(self.answer, Exception):
            raise self.answer
        return json.dumps(self.answer, ensure_ascii=False)


SOURCE = "# Оферта\n\n## Цена\nЦената е 145 000 евро. Капарото е 10 %.\n\n## Имотът\nДвустаен, 68 м², четвърти етаж.\n\n| Стая | Площ |\n|---|---|\n| Хол | 24 |\n"


def test_document_becomes_slides_without_invented_numbers() -> None:
    model = _Model({"title": "Двустаен в Лазур", "slides": [{"title": "Цена", "bullets": ["145 000 евро", "Отстъпка 5 000 евро"]}, {"title": "Имотът", "bullets": ["68 м²", "Четвърти етаж"]}]})
    title, slides = asyncio.run(deck_plan.plan_slides(model, doc_blocks.from_markdown(SOURCE), count=4))
    assert title == "Двустаен в Лазур" and len(model.asked) == 1
    assert slides[0] == {"title": "Цена", "bullets": ["145 000 евро"]} and slides[1]["bullets"] == ["68 м²", "Четвърти етаж"]
    # Таблицата е част от искания брой: заглавен, два с точки и таблицата са точно четири.
    assert slides[2]["rows"][1] == ["Хол", "24"] and len(slides) == 3


@pytest.mark.parametrize("answer", [RuntimeError("няма модел"), {"slides": []}, {"slides": [{"title": "Цена 999", "bullets": ["999 евро"]}]}, {"x": 1}])
def test_without_a_useful_model_the_headings_divide_it(answer: Any) -> None:
    title, slides = asyncio.run(deck_plan.plan_slides(_Model(answer), doc_blocks.from_markdown(SOURCE)))
    assert title == "Оферта" and [slide["title"] for slide in slides] == ["Цена", "Имотът", "Имотът"]
    assert slides[0]["bullets"] == ["Цената е 145 000 евро.", "Капарото е 10 %."]


def test_invented_advantages_and_places_are_left_out() -> None:
    """No number in them, so only the words can show that nobody said it."""
    plan = {"slides": [{"title": "Имотът", "bullets": ["Площ 68 м²", "До Морската градина", "Отлична инвестиция с висока доходност"]}, {"title": "Цена", "bullets": ["Цената е 145 000 евро"]}]}
    _title, slides = asyncio.run(deck_plan.plan_slides(_Model(plan), doc_blocks.from_markdown(SOURCE), count=4))
    assert [slide.get("bullets") for slide in slides[:2]] == [["Площ 68 м²"], ["Цената е 145 000 евро"]]


def test_wanted_number_of_slides_without_a_model(settings: Settings) -> None:
    blocks = doc_blocks.from_text(" ".join(f"Изречение номер {number}." for number in range(12)))
    _title, slides = asyncio.run(deck_plan.plan_slides(None, blocks, "Лазур", 5))
    assert len(slides) == 4 and sum(len(slide["bullets"]) for slide in slides) == 12
    assert Path(generate_presentation(settings, "Лазур", slides)["path"]).name == "лазур.pptx"
