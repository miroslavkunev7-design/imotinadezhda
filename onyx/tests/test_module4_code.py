"""Module 4: sandbox execution, CSV export, data analysis and write+run turns."""

from __future__ import annotations

import asyncio
import csv
import io
import re
import subprocess
import sys
import uuid
from pathlib import Path
from typing import Any

import pytest

from core.config import Settings
from core.module4_code import (
    classify_module4_intent,
    default_exec_script,
    is_module4_code_turn,
    parse_category_pairs,
)
from core.site_chat import SiteChat, SiteChatRequest, save_site_file, site_media_dir


Q21 = "Изпълни Python и покажи изхода, кода за изход и версията на Python: print(2+2)"
Q22 = (
    "Изпълни Python, изчисли квадратите на нечетните числа 3, 7 и 11 "
    "и запази резултата в сваляем CSV файл."
)
Q25 = "Анализирай данните: червено 7, синьо 4, червено 6. Дай общо по категории, водещата и преднината."
Q27 = "Напиши функция на Python, която обръща дума, и я изпълни за „слива“."
Q21_RANGE = (
    "Изпълни Python код, който пресмята сумата на числата от 1 до 10, "
    "и покажи изхода, кода за изход и версията на Python."
)

CRM = "Покажи активните имоти в Шумен и клиента Иван."
MEMORY = "Запомни за този разговор: синята папка е на Мария."
PROJECT = "Какво е кодовото име на проекта?"
M1 = "Отговори сега само с думите с малки букви от „ДЪБ, липа, БОР, ела“, разделени с наклонена черта без интервали."
M2 = "Колко договора има сега в двете папки и чия е всяка?"
M3 = "Потърси в официалния сайт на Python каква е разликата между list.sort и sorted и дай точните връзки."
OFFICE_DOCX = "Направи Word документ docx с оферта за апартамент в Шумен."
OFFICE_PPTX = "Направи презентация pptx за новия офис."
OFFICE_PDF = "Генерирай PDF файл с договора."
OFFICE_XLSX = (
    "Направи Excel таблица за покупка на имот в Шумен: "
    "Цена: 120 000 €, Комисиона: 3 600 €, Нотариус: 2 400 €, Данък: 3 000 € и сума с формула SUM."
)


class BoomLLM:
    def __init__(self) -> None:
        self.calls = 0

    async def complete(self, *args: Any, **kwargs: Any) -> dict[str, Any]:
        self.calls += 1
        raise AssertionError("Module 4 must answer from the sandbox without a successful model call")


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


def _local_sandbox(settings: Settings, code: str, language: str = "python", timeout: int = 25, **_kwargs: Any) -> dict[str, Any]:
    """Execute the submitted script locally, rewriting /work to a temp folder. Not a fake stdout."""
    run_id = uuid.uuid4().hex
    work = Path(settings.onyx_workspace_dir) / "runs" / run_id
    work.mkdir(parents=True, exist_ok=True)
    rewritten = (code or "").replace("/work/", str(work) + "/").replace("'/work/", f"'{work}/").replace('"/work/', f'"{work}/')
    script = work / "main.py"
    script.write_text(rewritten, encoding="utf-8")
    before = {path.name for path in work.iterdir()}
    done = subprocess.run(
        [sys.executable, str(script)],
        cwd=work,
        capture_output=True,
        text=True,
        timeout=timeout,
        check=False,
    )
    outputs = Path(settings.onyx_workspace_dir) / "outputs"
    outputs.mkdir(parents=True, exist_ok=True)
    created: list[dict[str, Any]] = []
    for path in sorted(work.iterdir()):
        if path.name in before or path.name == "main.py" or not path.is_file():
            continue
        target = outputs / path.name
        target.write_bytes(path.read_bytes())
        created.append({"path": f"outputs/{target.name}", "name": target.name, "bytes": target.stat().st_size})
    return {
        "run_id": run_id,
        "language": language,
        "returncode": int(done.returncode),
        "stdout": done.stdout,
        "stderr": done.stderr,
        "timed_out": False,
        "input": [],
        "files": created,
        "note": "",
    }


@pytest.fixture
def sandbox(monkeypatch: pytest.MonkeyPatch, settings: Settings) -> list[str]:
    seen: list[str] = []

    def wrapped(settings_arg: Any, code: str, language: str = "python", timeout: int = 25, **kwargs: Any) -> dict[str, Any]:
        seen.append(code)
        return _local_sandbox(settings_arg, code, language, timeout, **kwargs)

    monkeypatch.setattr("core.module4_code.run_code_sandbox", wrapped)
    return seen


def _answer(settings: Settings, question: str) -> str:
    chat = SiteChat(settings, BoomLLM())
    data = asyncio.run(chat.answer(SiteChatRequest(messages=_user(question), deadline_ms=20_000)))
    return str(data["choices"][0]["message"]["content"])


# --------------------------------------------------------------------------- detection


@pytest.mark.parametrize(
    "question,intent",
    [
        (Q21, 21),
        ("пусни Python print(1)", 21),
        ("run python and show the output", 21),
        (Q22, 22),
        ("направи CSV с Python за числата 3, 7, 11", 22),
        (Q25, 25),
        ("Анализирай данните:\nчервено: 7\nсиньо: 4\nчервено: 6", 25),
        (Q27, 27),
        ("Write a Python function that reverses a word and run it for 'слива'", 27),
    ],
)
def test_module4_trigger_positive(question: str, intent: int) -> None:
    assert is_module4_code_turn(question) is True
    assert classify_module4_intent(question) == intent


@pytest.mark.parametrize(
    "question",
    [CRM, MEMORY, PROJECT, M1, M2, M3, OFFICE_DOCX, OFFICE_PPTX, OFFICE_PDF, OFFICE_XLSX],
)
def test_module4_trigger_negative(question: str) -> None:
    assert is_module4_code_turn(question) is False
    assert classify_module4_intent(question) is None


def test_parse_repeated_category_pairs() -> None:
    pairs = parse_category_pairs(Q25)
    assert pairs == [("червено", 7.0), ("синьо", 4.0), ("червено", 6.0)]


# --------------------------------------------------------------------------- №21 №22 №25 №27


def test_item_21_range_sum_uses_inclusive_range_not_endpoint_sum(
    settings: Settings, sandbox: list[str]
) -> None:
    script = default_exec_script(Q21_RANGE)
    assert "sum(range(1, 11))" in script
    assert "sum([1, 10])" not in script
    content = _answer(settings, Q21_RANGE)
    assert sandbox, "run_code_sandbox must be called"
    assert any("sum(range(1, 11))" in code for code in sandbox)
    assert re.search(r"(?m)^55$", content)
    assert not re.search(r"(?m)^11$", content)
    assert "Код за изход: 0" in content


def test_item_21_reports_real_stdout_exit_version_container_and_run_id(
    settings: Settings, sandbox: list[str]
) -> None:
    content = _answer(settings, Q21)
    assert sandbox, "run_code_sandbox must be called"
    assert "4" in content
    assert "Код за изход: 0" in content
    assert re.search(r"Python: 3\.\d+", content)
    assert "onyx-sandbox:latest" in content
    assert re.search(r"Run ID: [0-9a-f]{32}", content)


def test_item_22_writes_csv_saves_site_file_and_links_download(
    settings: Settings, sandbox: list[str]
) -> None:
    content = _answer(settings, Q22)
    assert sandbox
    match = re.search(r"\[([^\]]+\.csv)\]\((https://[^)]+)\)", content)
    assert match, content
    assert "Код за изход: 0" in content
    assert re.search(r"Run ID: [0-9a-f]{32}", content)
    saved = list(site_media_dir(settings).glob("*.csv"))
    assert saved, "save_site_file must persist the CSV"
    payload = saved[0].read_bytes()
    text = payload.decode("utf-8")
    assert "3,9" in text
    assert "7,49" in text
    assert "11,121" in text
    rows = list(csv.reader(io.StringIO(text)))
    flat = {tuple(row) for row in rows}
    assert ("3", "9") in flat
    assert ("7", "49") in flat
    assert ("11", "121") in flat
    outputs = list((Path(settings.onyx_workspace_dir) / "outputs").glob("*.csv"))
    assert outputs and outputs[0].read_bytes() == payload


def test_save_site_file_csv_round_trip(settings: Settings) -> None:
    raw = "число,квадрат\n3,9\n7,49\n11,121\n".encode("utf-8")
    url = save_site_file(settings, raw, "csv", "squares.csv")
    assert url.startswith("https://")
    assert "/api/v1/site-media/" in url
    name = url.rsplit("/", 1)[-1]
    stored = site_media_dir(settings) / name
    assert stored.read_bytes() == raw
    assert (site_media_dir(settings) / (name + ".name")).read_text(encoding="utf-8") == "squares.csv"


def test_item_25_aggregates_repeated_categories_in_sandbox(
    settings: Settings, sandbox: list[str]
) -> None:
    content = _answer(settings, Q25)
    assert sandbox
    assert any("defaultdict" in code or "Decimal" in code for code in sandbox)
    assert re.search(r"червено:\s*13", content)
    assert re.search(r"синьо:\s*4", content)
    assert re.search(r"(?:преднина|разлика):\s*9", content)
    assert re.search(r"Run ID: [0-9a-f]{32}", content)


def test_item_27_returns_code_and_real_reversed_stdout(
    settings: Settings, sandbox: list[str]
) -> None:
    content = _answer(settings, Q27)
    assert sandbox
    assert "```python" in content
    assert "def " in content
    assert "авилс" in content
    assert "авлис" not in content
    assert "Код за изход: 0" in content
    assert re.search(r"Run ID: [0-9a-f]{32}", content)
    stdout_line = next(line.strip() for line in content.splitlines() if line.strip() == "авилс")
    assert stdout_line == "авилс"
