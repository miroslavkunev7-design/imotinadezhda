"""Module 7, component 46: translation of text and documents, detection of the language, the agent's own terms.

The model is a stand-in that answers by simple rules, so these tests prove what the code does around it: what it is
asked, in what pieces, what is checked, and what ends up in the file. They do not measure how good the Bulgarian is.
"""

from __future__ import annotations

import asyncio
import re
import shutil
import time
from pathlib import Path
from typing import Any

import pytest
from docx import Document
from fastapi.testclient import TestClient
from openpyxl import Workbook, load_workbook
from pypdf import PdfReader

from core import progress
from core.domain.language_intent import read_request, with_history
from core.glossary import TermStore
from core.tools.documents import DocumentError, write_report
from core.tools.languages import LanguageError, detect_language, normalize_lang
from core.tools.pdf_translate import language_label, translate_document_pdf
from core.tools.translate_edit import TranslateEditError, translate_document, translate_text
from core.tools.translator import NUM_CTX, PIECE_CHARS

_LATIN = dict(zip("абвгдежзийклмнопрстуфхцчшщъьюя", "a b v g d e zh z i y k l m n o p r s t u f h ts ch sh sht a y yu ya".split(), strict=True))


class ToLatin:
    """„Translates“ Bulgarian into Latin letters: every number, tag and mark stays."""

    def __init__(self) -> None:
        self.calls: list[tuple[list[dict[str, str]], str | None, dict[str, Any] | None]] = []

    def translated(self, body: str) -> str:
        return "".join(_LATIN.get(c) or (_LATIN[c.lower()].capitalize() if c.lower() in _LATIN else c) for c in body)

    async def chat(self, messages: Any, model: str | None = None, stream: bool = False, response_format: Any = None, options: Any = None) -> str:
        self.calls.append((messages, model, options))
        return self.translated(messages[-1]["content"].split("\n\n", 1)[1])

    async def chat_stream(self, messages: Any, model: str | None = None, options: Any = None) -> Any:
        for word in re.findall(r"\S+\s*", await self.chat(messages, model, options=options)):
            yield word


class ToBulgarian(ToLatin):
    """Writes a Bulgarian line of about the same length, with the numbers of the original in it."""

    def translated(self, body: str) -> str:
        return "\n".join(self._line(line) for line in body.split("\n"))

    def _line(self, line: str) -> str:
        mark = re.match(r"\[\d+\] ", line)
        rest = line[mark.end() :] if mark else line
        numbers = " ".join(re.findall(r"\d[\d.,/]*\d|\d", rest))
        words = "Наемателят плаща наема на наемодателя навреме и пази жилището в добро състояние. " * (len(rest) // 80 + 1)
        return (mark[0] if mark else "") + (words[: max(12, len(rest))].rsplit(" ", 1)[0] + f" {numbers}").strip()


@pytest.fixture
def work(settings: Any) -> Any:
    settings.onyx_workspace_dir.mkdir(parents=True, exist_ok=True)
    return settings


# ---------------------------------------------------------------------- which language


@pytest.mark.parametrize(
    ("text", "code"),
    [
        ("Договор аренды квартиры. Арендатор обязуется платить ежемесячно.", "ru"),
        ("Договорът за наем се сключва между страните и е валиден за една година.", "bg"),
        ("Цей договір укладено між сторонами, і він є чинним протягом року.", "uk"),
        ("Овој договор важи една година и се потпишува од двете страни што ќе го прифатат.", "mk"),
        ("De huurder betaalt de huur voor de eerste dag van iedere maand.", "nl"),
        ("Der Mieter zahlt die Miete bis zum dritten Werktag des Monats.", "de"),
        ("租赁合同 承租人每月支付租金", "zh"),
        ("BMW X5 2019, 184 kW", "unknown"),
        ("12.03.2024 / 85 000", "unknown"),
    ],
)
def test_language_is_recognised_or_honestly_unknown(text: str, code: str) -> None:
    assert detect_language(text) == code


def test_unknown_language_is_not_named_over_the_translation() -> None:
    assert language_label("unknown") == "Превод на български език"
    assert language_label("ru") == "Превод от руски на български език"


def test_languages_are_named_in_bulgarian_english_or_code() -> None:
    assert [normalize_lang(name) for name in ("немски", "German", "de-DE", "на английски", "холандски", "русский")] == ["de", "de", "de", "en", "nl", "ru"]
    with pytest.raises(LanguageError, match="не превеждам"):
        normalize_lang("клингонски")
    with pytest.raises(LanguageError):
        normalize_lang("китайски", target=True)


# ---------------------------------------------------------------------- what the model is asked


def _rent(paragraphs: int) -> str:
    return "\n".join(
        f"{number}. Наемателят се задължава да заплаща месечен наем в размер на {number * 100 + 50} евро до пето число на текущия месец "
        "по банковата сметка на наемодателя, посочена в договора за наем."
        for number in range(1, paragraphs + 1)
    )


def test_long_text_goes_in_pieces_with_a_small_context_and_a_bounded_answer(settings: Any) -> None:
    said: list[str] = []
    written: list[str] = []
    llm = ToLatin()

    async def run() -> dict[str, Any]:
        progress.listen(said.append, written.append)
        return await translate_text(llm, _rent(14), None, "английски", model="fast")

    result = asyncio.run(run())
    assert len(llm.calls) >= 3
    for messages, model, options in llm.calls:
        body = messages[-1]["content"].split("\n\n", 1)[1]
        assert len(body) <= PIECE_CHARS + 150
        assert model == "fast" and options["num_ctx"] == NUM_CTX
        assert len(body) * 0.5 < options["num_predict"] < len(body) * 1.5
    assert f"Превеждам част 2 от {len(llm.calls)}" in said
    # Готовите части се четат, докато останалите се превеждат, и заедно са точно целият превод.
    assert len(written) == len(llm.calls) and "".join(written) == result["text"]
    assert result["text"].count("\n") == 13 and "1450" in result["text"]
    assert not re.search("[а-я]", result["text"])


def test_kind_context_terms_and_the_end_of_the_part_before_reach_the_model(settings: Any) -> None:
    terms = TermStore()
    terms.save("агент", "bg", "en", "наемодател", "the Landlord")
    llm = ToLatin()
    asyncio.run(
        translate_text(
            llm, _rent(12), "bg", "en", context="за банката на Иван", terms_for=lambda source, target: terms.for_pair("агент", source, target)
        )
    )
    system = llm.calls[0][0][0]["content"]
    assert "от български на английски" in system
    assert "договор за наем" in system and "за банката на Иван" in system
    assert "наемодател = the Landlord" in system
    asked = [call[0][-1]["content"] for call in llm.calls if "Предният опит" not in call[0][-1]["content"]]
    assert "завършва така" not in asked[0] and all("завършва така" in text for text in asked[1:]) and len(asked) > 1


def test_a_lost_number_is_asked_for_again_and_then_said() -> None:
    class Forgets(ToLatin):
        def __init__(self, times: int) -> None:
            super().__init__()
            self.times = times

        def translated(self, body: str) -> str:
            self.times -= 1
            return super().translated(body).replace("85 000", "58 000" if self.times >= 0 else "85 000")

    text = "Продажната цена на апартамента е 85 000 евро."
    llm = Forgets(1)
    good = asyncio.run(translate_text(llm, text, "bg", "en"))
    assert "85 000" in good["text"] and not good["warning"] and len(llm.calls) == 2
    assert "не беше верен" in llm.calls[1][0][-1]["content"]
    bad = asyncio.run(translate_text(Forgets(5), text, "bg", "en"))
    assert "85 000" in bad["warning"]


def test_slow_piece_stops_in_time(monkeypatch: pytest.MonkeyPatch) -> None:
    from core.tools import translator

    class Slow(ToLatin):
        async def chat_stream(self, messages: Any, model: str | None = None, options: Any = None) -> Any:
            await asyncio.sleep(10)
            yield ""

    monkeypatch.setattr(translator, "MAX_PIECE_SECONDS", 0.2)
    started = time.monotonic()
    with pytest.raises(TranslateEditError, match="не се преведе"):
        asyncio.run(translate_text(Slow(), "Добър ден на всички", "bg", "en"))
    assert time.monotonic() - started < 3


def test_the_fast_model_falls_back_to_the_main_one() -> None:
    class NoFast(ToLatin):
        async def chat_stream(self, messages: Any, model: str | None = None, options: Any = None) -> Any:
            if model == "fast":
                raise RuntimeError("model not found")
            async for word in super().chat_stream(messages, model, options):
                yield word

    result = asyncio.run(translate_text(NoFast(), "Добър ден на всички", "bg", "en", model="fast", fallback_model="core"))
    assert result["text"] == "Dobar den na vsichki"


# ---------------------------------------------------------------------- files in their own format


def test_word_file_keeps_its_look_and_nothing_is_cut(work: Any) -> None:
    document = Document()
    document.add_heading("Договор за наем", 1)
    line = document.add_paragraph()
    line.add_run("Наемодател:").bold = True
    line.add_run(" Иван Петров")
    for number in range(1, 201):
        document.add_paragraph(f"Точка {number}. Наемателят заплаща {number} евро по сметката на наемодателя до края на всеки календарен месец от срока.")
    table = document.add_table(2, 2)
    for cell, text in zip((c for row in table.rows for c in row.cells), ("Описание", "Сума", "Депозит", "1 700,00"), strict=True):
        cell.text = text
    document.sections[0].header.paragraphs[0].text = "Агенция за имоти"
    document.save(work.onyx_workspace_dir / "наем.docx")
    assert sum(len(p.text) for p in document.paragraphs) > 20_000

    result = asyncio.run(translate_document(work, ToLatin(), "наем.docx", None, "en"))
    assert result["source_lang"] == "bg" and result["title"] == "Превод: наем"
    copy = Document(result["path"])
    texts = [p.text for p in copy.paragraphs]
    assert copy.paragraphs[0].style.name == "Heading 1"
    assert [(run.text, bool(run.bold)) for run in copy.paragraphs[1].runs] == [("Naemodatel:", True), (" Ivan Petrov", False)]
    assert texts[-1].startswith("Tochka 200.") and len(texts) == 202
    assert [cell.text for cell in copy.tables[0].rows[1].cells] == ["Depozit", "1 700,00"]
    assert copy.sections[0].header.paragraphs[0].text == "Agentsiya za imoti"
    assert not re.search("[а-я]", "".join(texts))


def test_excel_keeps_its_own_rows_numbers_and_formulas(work: Any) -> None:
    """Before, the translated table held two invented rows instead of the person's data."""
    book = Workbook()
    sheet = book.active
    for row in (["Описание", "Цена"], ["Такса поддръжка", 120.5], ["Ремонт на покрив", 3400], ["Общо", "=SUM(B2:B3)"]):
        sheet.append(row)
    book.save(work.onyx_workspace_dir / "разходи.xlsx")
    result = asyncio.run(translate_document(work, ToLatin(), "разходи.xlsx", None, "en"))
    rows = [tuple(row) for row in load_workbook(result["path"]).active.iter_rows(values_only=True)]
    assert rows == [("Opisanie", "Tsena"), ("Taksa poddrazhka", 120.5), ("Remont na pokriv", 3400), ("Obshto", "=SUM(B2:B3)")]


def test_csv_keeps_its_separator_and_every_row(work: Any) -> None:
    (work.onyx_workspace_dir / "имоти.csv").write_bytes("Имот;Цена\r\nАпартамент, тухла;100 000,50\r\nКъща;55000\r\n".encode("cp1251"))
    result = asyncio.run(translate_document(work, ToLatin(), "имоти.csv", None, "en"))
    lines = Path(result["path"]).read_text(encoding="utf-8-sig").splitlines()
    assert lines == ["Imot;Tsena", "Apartament, tuhla;100 000,50", "Kashta;55000"]


def test_table_without_rows_is_refused_instead_of_filled_with_samples(work: Any) -> None:
    for kind in ("xlsx", "csv"):
        with pytest.raises(DocumentError, match="липсват данни за таблицата"):
            write_report(work, filename=f"a.{kind}", kind=kind, title="Отчет")


def test_text_file_from_russian(work: Any) -> None:
    (work.onyx_workspace_dir / "письмо.txt").write_text("Уважаемый господин! Квартира продаётся за 85000 евро.", encoding="utf-8")
    llm = ToBulgarian()
    result = asyncio.run(translate_document(work, llm, "письмо.txt", None, "bg"))
    assert result["source_lang"] == "ru" and "85000" in Path(result["path"]).read_text(encoding="utf-8")
    assert "от руски" in llm.calls[0][0][0]["content"]


# ---------------------------------------------------------------------- PDF


DUTCH = """Huurovereenkomst woonruimte

De huurder betaalt de huur van € 1.350,00 voor de eerste dag van iedere maand aan de verhuurder.

""" + "\n\n".join(
    f"Artikel {number}. De huurder gebruikt de woning alleen om er zelf te wonen en houdt de woning in goede staat gedurende de looptijd van "
    "deze overeenkomst, en de verhuurder zorgt voor het onderhoud van het dak en de gevel."
    for number in range(1, 40)
)


def _pages(path: Path) -> list[str]:
    return [page.extract_text() or "" for page in PdfReader(str(path)).pages]


def test_pdf_has_the_label_once_no_original_and_the_letterhead_only_on_command(work: Any) -> None:
    (work.onyx_workspace_dir / "huur.txt").write_text(DUTCH, encoding="utf-8")
    result = asyncio.run(translate_document_pdf(work, ToBulgarian(), "huur.txt"))
    pages = _pages(work.onyx_workspace_dir / result["pdf_path"])
    assert len(pages) > 1
    assert pages[0].count("Превод от нидерландски") == 1 and "Превод от" not in "".join(pages[1:])
    assert "huurder" not in "".join(pages) and "1.350,00" in "".join(pages)
    assert "Тина 96" not in "".join(pages)


def test_pdf_goes_on_from_the_finished_parts_after_a_stop(work: Any) -> None:
    class Dies(ToBulgarian):
        async def chat_stream(self, messages: Any, model: str | None = None, options: Any = None) -> Any:
            if len(self.calls) == 3:
                raise RuntimeError("спря токът")
            async for word in super().chat_stream(messages, model, options):
                yield word

    (work.onyx_workspace_dir / "huur.txt").write_text(DUTCH, encoding="utf-8")
    with pytest.raises(Exception, match="преводът спря"):
        asyncio.run(translate_document_pdf(work, Dies(), "huur.txt"))
    again = ToBulgarian()
    result = asyncio.run(translate_document_pdf(work, again, "huur.txt"))
    assert len(again.calls) == result["parts"] - 3


@pytest.mark.skipif(shutil.which("tesseract") is None or shutil.which("pdftotext") is None, reason="липсва разпознаване на текст в снимка")
def test_scanned_page_is_read_and_translated(work: Any) -> None:
    from PIL import Image, ImageDraw, ImageFont

    fonts = [path for path in ("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf") if Path(path).is_file()]
    if not fonts:
        pytest.skip("няма шрифт за снимката")
    picture = Image.new("RGB", (1654, 1100), "white")
    draw = ImageDraw.Draw(picture)
    for number, line in enumerate(("The tenant pays the rent of 850 euro every month.", "The landlord returns the deposit after the end", "of this agreement and signs for it.")):
        draw.text((120, 150 + number * 60), line, fill="black", font=ImageFont.truetype(fonts[0], 40))
    picture.save(work.onyx_workspace_dir / "scan.pdf")
    llm = ToBulgarian()
    result = asyncio.run(translate_document_pdf(work, llm, "scan.pdf"))
    asked = " ".join(call[0][-1]["content"] for call in llm.calls)
    assert "tenant pays the rent" in asked and "850" in asked
    assert result["source_lang"] == "en" and result["label"] == "Превод от английски на български език"
    assert "снимка" in result["warning"] or "скан" in result["warning"]


# ---------------------------------------------------------------------- the server


@pytest.fixture
def server(client: TestClient) -> TestClient:
    client.app.state.tools.language.llm = ToBulgarian()
    return client


def _agent(client: TestClient, header: dict[str, str], name: str = "") -> str:
    if not name:
        return client.get("/api/agents", headers=header).json()["agents"][0]["id"]
    return client.post("/api/agents", headers=header, json={"name": name, "slug": name.lower(), "memory_scope": "isolated"}).json()["agent"]["id"]


def _folder(client: TestClient, agent: str) -> Path:
    folder = client.app.state.tools.settings_for(agent).onyx_workspace_dir
    (folder / "uploads").mkdir(parents=True, exist_ok=True)
    return folder


def _chat(client: TestClient, header: dict[str, str], agent: str, message: str, session: str | None = None) -> dict[str, Any]:
    body = {"message": message, "agent_id": agent, **({"session_id": session} if session else {})}
    return client.post("/api/chat", headers=header, json=body).json()


def test_document_in_the_chat_then_the_letterhead_on_command(server: TestClient, auth_header: dict[str, str]) -> None:
    agent = _agent(server, auth_header)
    folder = _folder(server, agent)
    (folder / "uploads" / "brief.txt").write_text("De huurder betaalt de huur van 850 euro voor de eerste dag van iedere maand.", encoding="utf-8")
    done = _chat(server, auth_header, agent, "Преведи го\n\nФайл: uploads/brief.txt")
    assert "от нидерландски на български е готов" in done["reply"]
    assert done["file"]["kind"] == "pdf" and done["file"]["letterhead"] is False
    assert "Тина 96" not in "".join(_pages(folder / done["file"]["path"]))
    headed = _chat(server, auth_header, agent, "сложи шапка", done["session_id"])
    assert headed["reply"].startswith("Сложих шапката") and headed["file"]["letterhead"] is True
    assert "Тина 96" in _pages(folder / headed["file"]["path"])[0]
    bare = _chat(server, auth_header, agent, "махни шапката", done["session_id"])
    assert bare["file"]["letterhead"] is False and "Тина 96" not in "".join(_pages(folder / bare["file"]["path"]))


def test_the_model_cannot_put_the_letterhead_by_itself(server: TestClient, auth_header: dict[str, str]) -> None:
    from core.language import begin_turn, letterhead_allowed, own_words_only

    async def said(message: str) -> bool:
        begin_turn(message, lambda _text: None)
        kept = own_words_only("translate_document_pdf", {"path": "a.pdf", "with_letterhead": True})["with_letterhead"]
        assert kept is letterhead_allowed()
        return kept

    assert asyncio.run(said("Преведи договора")) is False
    assert asyncio.run(said("Преведи договора без шапка")) is False
    assert asyncio.run(said("Преведи договора и сложи шапка")) is True
    assert letterhead_allowed() is True  # извън чата командата е бутон


def test_long_document_becomes_a_job_with_its_file(server: TestClient, auth_header: dict[str, str]) -> None:
    agent = _agent(server, auth_header, "Преводач")
    folder = _folder(server, agent)
    (folder / "uploads" / "huur.txt").write_text(DUTCH, encoding="utf-8")
    reply = _chat(server, auth_header, agent, "Преведи договора на български\n\nФайл: uploads/huur.txt")
    assert "на заден план" in reply["reply"] and reply["file"]["job_id"]
    for _ in range(200):
        job = server.get(f"/api/language/jobs/{reply['file']['job_id']}", headers=auth_header, params={"agent_id": agent}).json()["job"]
        if job["status"] not in {"queued", "running"}:
            break
        time.sleep(0.05)
    assert job["status"] == "done" and job["file"] == reply["file"]["path"]
    assert (folder / job["file"]).read_bytes().startswith(b"%PDF-")


def test_text_given_in_the_chat_and_the_last_answer(server: TestClient, auth_header: dict[str, str]) -> None:
    server.app.state.tools.language.llm = ToLatin()
    agent = _agent(server, auth_header)
    first = _chat(server, auth_header, agent, "Преведи на английски: Добър ден, цената е 85 000 евро.")
    assert first["reply"] == "Dobar den, tsenata e 85 000 evro." and first["tools_used"] == ["translate_text"]
    server.app.state.tools.language.llm = ToBulgarian()
    second = _chat(server, auth_header, agent, "Преведи го на български", first["session_id"])
    assert second["tools_used"] == ["translate_text"] and "85 000" in second["reply"]


def test_blocked_translation_stays_blocked_in_the_chat(server: TestClient, auth_header: dict[str, str]) -> None:
    agent = _agent(server, auth_header)
    server.put("/api/permissions/tools", headers=auth_header, json={"tool_name": "translate_text", "policy": "blocked", "agent_id": agent})
    reply = _chat(server, auth_header, agent, "Преведи на английски: Добър ден")["reply"]
    assert "спряно за този агент" in reply and "translate_text" not in reply


def test_terms_belong_to_one_agent(server: TestClient, auth_header: dict[str, str]) -> None:
    first, second = _agent(server, auth_header, "Първи"), _agent(server, auth_header, "Втори")
    term = {"source_lang": "нидерландски", "target_lang": "bg", "source_term": "woning", "target_term": "жилище", "agent_id": first}
    saved = server.post("/api/language/terms", headers=auth_header, json=term).json()["term"]
    assert [row["target_term"] for row in server.get("/api/language/terms", headers=auth_header, params={"agent_id": first}).json()["terms"]] == ["жилище"]
    assert server.get("/api/language/terms", headers=auth_header, params={"agent_id": second}).json()["terms"] == []
    assert server.delete(f"/api/language/terms/{saved['id']}", headers=auth_header, params={"agent_id": second}).status_code == 404
    ask = {"text": "De woning is van de verhuurder en de huurder betaalt.", "agent_id": first}
    llm = server.app.state.tools.language.llm
    server.post("/api/language/translate", headers=auth_header, json=ask)
    assert "woning = жилище" in llm.calls[-1][0][0]["content"]
    server.post("/api/language/translate", headers=auth_header, json={**ask, "agent_id": second})
    assert "woning = жилище" not in llm.calls[-1][0][0]["content"]


def test_translate_api_says_what_is_missing(server: TestClient, auth_header: dict[str, str]) -> None:
    assert server.post("/api/language/translate", json={"text": "x"}).status_code == 401
    nothing = server.post("/api/language/translate", headers=auth_header, json={})
    assert nothing.status_code == 400 and nothing.json()["detail"] == "дай текст или файл за превод"
    same = server.post("/api/language/translate", headers=auth_header, json={"text": "Договорът е на български език и се подписва."})
    assert same.status_code == 400 and "вече е на български" in same.json()["detail"]
    found = server.post("/api/language/detect", headers=auth_header, json={"text": "Der Mieter zahlt die Miete."}).json()
    assert (found["language"], found["name"]) == ("de", "немски")


# ---------------------------------------------------------------------- what the person asked for


@pytest.mark.parametrize(
    ("message", "tool", "arguments"),
    [
        ("преведи на немски със шапка\n\nФайл: uploads/d.docx", "translate_document_pdf", {"path": "uploads/d.docx", "target_language": "de", "with_letterhead": True}),
        ("преведи в същия формат\n\nФайл: uploads/d.docx", "translate_text", {"document_path": "uploads/d.docx", "target_lang": "bg"}),
        ("преведи\n\nФайл: uploads/d.xlsx", "translate_text", {"document_path": "uploads/d.xlsx", "target_lang": "bg"}),
        ("Преведи ми от руски на български: Привет", "translate_text", {"text": "Привет", "target_lang": "bg", "source_lang": "ru"}),
        ("Препиши го\n\nФайл: uploads/a.m4a", "transcribe_audio", {"path": "uploads/a.m4a"}),
        ("какво се казва във видеото\n\nФайл: uploads/v.mp4", "transcribe_audio", {"path": "uploads/v.mp4"}),
    ],
)
def test_clear_requests_are_read_by_code(message: str, tool: str, arguments: dict[str, Any]) -> None:
    request = read_request(message)
    assert request is not None and (request.tool, request.arguments) == (tool, arguments)


@pytest.mark.parametrize(
    "message",
    ["Преведи 500 лв. по сметката на Иван", "Преведи ги на Иван", "На какъв език говориш?", "На кой език са тези договори в Германия и защо", "Купих шапка за зимата", "Как се превежда „hello“?", "Преведи и обобщи\n\nФайл: uploads/d.pdf", "Прегледай този файл.\n\nФайл: uploads/v.mp4"],
)
def test_everything_else_is_left_to_the_model(message: str) -> None:
    request = read_request(message)
    assert request is None


def test_translate_it_means_the_last_file_or_the_last_answer() -> None:
    history = [{"role": "user", "content": "Виж\n\nФайл: uploads/d.pdf"}, {"role": "assistant", "content": "Готово е."}]
    request = read_request("Преведи го на английски")
    assert request is not None and request.needs_history
    answer = with_history(request, history)
    assert answer is not None and answer.arguments == {"text": "Готово е.", "target_lang": "en"}
    document = with_history(read_request("Преведи документа на английски"), history)
    assert document is not None and document.arguments == {"path": "uploads/d.pdf", "target_language": "en"}


TRANSCRIPT = "**Препис** (1 сек., български)\n\nДобър ден. Цената е 85 000.\n\nИмената, датите и сумите понякога се чуват грешно. Провери ги."


@pytest.mark.parametrize(
    ("message", "before", "answer", "arguments"),
    [
        # Само думите от записа, без заглавието и бележката под тях.
        ("А сега го преведи на английски", "Препиши\n\nФайл: uploads/a.m4a", TRANSCRIPT, {"text": "Добър ден. Цената е 85 000.", "target_lang": "en"}),
        (
            "Преведи записа на немски",
            "Препиши\n\nФайл: uploads/a.m4a",
            "Препис на „a.m4a“ е готов. Файлът е „a-препис 2.docx“ и е в „Библиотека и файлове“.",
            {"document_path": "outputs/a-препис 2.docx", "target_lang": "de"},
        ),
        # „Преводът е готов“ не е текст за превод: „го“ е документът.
        (
            "Можеш ли да го преведеш на немски?",
            "Преведи\n\nФайл: uploads/h.pdf",
            "Преводът от нидерландски на български е готов и е записан в „h.pdf“.",
            {"path": "uploads/h.pdf", "target_language": "de"},
        ),
        ("На какъв език е това?", "Bonjour mes amis", "Здравей!", {"text": "Bonjour mes amis"}),
        ("На какъв език е документът?", "Виж\n\nФайл: uploads/h.pdf", "Видях го.", {"path": "uploads/h.pdf"}),
    ],
)
def test_it_is_what_was_said_before(message: str, before: str, answer: str, arguments: dict[str, Any]) -> None:
    request = read_request(message)
    assert request is not None and request.needs_history
    found = with_history(request, [{"role": "user", "content": before}, {"role": "assistant", "content": answer}])
    assert found is not None and found.arguments == arguments


def test_money_is_not_translated_and_a_missing_file_is_asked_for() -> None:
    talk = [{"role": "user", "content": "Дължа 300 лв. на Иван"}, {"role": "assistant", "content": "Записах."}]
    assert with_history(read_request("Преведи ги утре"), talk) is None
    asked = with_history(read_request("Преведи договора"), talk)
    assert asked is not None and asked.tool == ""


def test_spoken_recording_is_translated_after_the_transcript(server: TestClient, auth_header: dict[str, str]) -> None:
    import shutil
    import subprocess

    if shutil.which("ffmpeg") is None:
        pytest.skip("ffmpeg липсва")
    agent = _agent(server, auth_header)
    folder = _folder(server, agent)
    wav = folder / "uploads" / "обаждане.wav"
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "sine=frequency=220:duration=2", str(wav)],
        check=True,
        timeout=60,
    )
    server.app.state.stt.transcriber = lambda _wav: {
        "text": "Добър ден. Цената е 85 000 евро.",
        "segments": [{"start": 0.0, "end": 2.0, "text": "Добър ден. Цената е 85 000 евро."}],
        "language": "bg",
    }
    server.app.state.stt.converter = None
    server.app.state.tools.language.llm = ToLatin()
    reply = _chat(server, auth_header, agent, "Преведи записа на английски\n\nФайл: uploads/обаждане.wav")
    assert "85 000" in reply["reply"]
    assert "transcribe_audio" in reply["tools_used"]
    spoken = reply["reply"].split("Провери")[0]
    assert "Dobar den" in spoken or "tsenata" in spoken.lower() or "Tsenata" in spoken


def test_translate_api_refuses_a_foreign_or_missing_file(server: TestClient, auth_header: dict[str, str]) -> None:
    first, second = _agent(server, auth_header, "Един"), _agent(server, auth_header, "Друг")
    folder = _folder(server, first)
    (folder / "uploads" / "brief.txt").write_text("De huurder betaalt de huur van 850 euro.", encoding="utf-8")
    stolen = server.post(
        "/api/language/translate",
        headers=auth_header,
        json={"path": "uploads/brief.txt", "agent_id": second, "output": "same"},
    )
    assert stolen.status_code == 400 and "липсва" in stolen.json()["detail"]
    outside = server.post("/api/language/translate", headers=auth_header, json={"path": "../../etc/passwd"})
    assert outside.status_code == 400 and "/etc" not in outside.json()["detail"]
    assert outside.json().get("queued") is not True


def test_unknown_language_is_refused_and_not_turned_into_bulgarian(client: Any, auth_header: dict[str, str], settings: Any) -> None:
    request = read_request("Преведи на шведски\n\nФайл: uploads/d.txt")
    assert request is not None and request.arguments["target_language"] == "шведски"
    agent = client.get("/api/agents", headers=auth_header).json()["agents"][0]["id"]
    uploads = settings.onyx_workspace_dir / "uploads"
    uploads.mkdir(parents=True, exist_ok=True)
    (uploads / "d.txt").write_text("Der Mieter zahlt die Miete an den Vermieter.", encoding="utf-8")
    reply = _chat(client, auth_header, agent, "Преведи на шведски\n\nФайл: uploads/d.txt")["reply"]
    assert reply.startswith("Не стана: не превеждам на") and "шведски" in reply and "немски" in reply
    assert _chat(client, auth_header, agent, "Преведи договора")["reply"].startswith("Не виждам за кой файл")
    assert _chat(client, auth_header, agent, "На какъв език е този файл?\n\nФайл: uploads/d.txt")["reply"] == "Документът е на немски."
    assert _chat(client, auth_header, agent, "На какъв език пише: De huurder betaalt de huur aan de verhuurder")["reply"] == "Текстът е на нидерландски."


def test_another_document_with_the_same_name_does_not_write_over_the_first(work: Any) -> None:
    from core.tools.pdf_translate import translate_document_pdf

    uploads = work.onyx_workspace_dir / "uploads"
    uploads.mkdir(parents=True, exist_ok=True)
    for name in ("huur.txt", "huur.md"):
        (uploads / name).write_text("De huurder betaalt de huur van 900 euro aan de verhuurder.", encoding="utf-8")

    def made(name: str, target: str = "bg") -> str:
        return str(asyncio.run(translate_document_pdf(work, ToBulgarian() if target == "bg" else Same(), f"uploads/{name}", target))["pdf_path"])

    class Same(ToLatin):
        def translated(self, body: str) -> str:
            return body.replace("De huurder betaalt de huur van", "The tenant pays the rent of").replace("aan de verhuurder", "to the landlord")

    assert made("huur.txt") == "outputs/huur.pdf" and made("huur.txt") == "outputs/huur.pdf"
    assert made("huur.md") == "outputs/huur-bg.pdf" and made("huur.md") == "outputs/huur-bg.pdf"
    assert made("huur.txt", "en") == "outputs/huur-en.pdf"
