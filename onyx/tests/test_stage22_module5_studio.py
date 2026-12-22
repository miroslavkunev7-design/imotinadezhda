"""The Studio side of Module 5: the arithmetic of the tables and the charts runs in node, the rest is read from the sources."""

from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
from pathlib import Path
from typing import Any

import pytest

ROOT = Path(__file__).resolve().parents[1]
STUDIO = ROOT / "studio" / "src"
SURFACES = (
    "Module5Surface", "ChartCard", "InteractiveTable", "MapCard", "FormCard", "CalculatorCard", "WebAppSandbox", "CanvasEditor", "DynamicUIRenderer", "VisualCard", "surface",
)


def _node_reads_types() -> bool:
    if not (node := shutil.which("node")):
        return False
    major = re.match(r"v(\d+)", subprocess.run([node, "--version"], capture_output=True, text=True, timeout=20).stdout)
    return bool(major) and int(major[1]) >= 22


NODE = pytest.mark.skipif(not _node_reads_types(), reason="няма node 22, който чете TypeScript")


def run(tmp_path: Path, module: str, code: str) -> Any:
    """What the expression gives with the functions of ``module`` at hand."""
    script = tmp_path / "check.mjs"
    script.write_text(f'import * as it from "{(STUDIO / module).as_uri()}";\nconsole.log(JSON.stringify({code}));\n', encoding="utf-8")
    done = subprocess.run(["node", "--experimental-strip-types", "--no-warnings", str(script)], capture_output=True, text=True, timeout=60)
    assert done.returncode == 0, done.stderr
    return json.loads(done.stdout)


def _order(tmp_path: Path, cells: list[Any], down: bool = False) -> list[Any]:
    rows = json.dumps([{"a": cell} for cell in cells], ensure_ascii=False)
    return run(tmp_path, "numbers.ts", f'it.sortRows({rows}, {{ key: "a", down: {json.dumps(down)} }}).map((row) => row.a)')


@NODE
def test_numbers_are_sorted_as_numbers(tmp_path: Path) -> None:
    prices = ["1 100 000 €", "210 000 €", "", "95 000 €"]
    assert _order(tmp_path, prices) == ["95 000 €", "210 000 €", "1 100 000 €", ""]
    assert _order(tmp_path, prices, down=True) == ["1 100 000 €", "210 000 €", "95 000 €", ""]
    assert _order(tmp_path, ["1,5 млн. €", "900 хил. €", "120 000 €"]) == ["120 000 €", "900 хил. €", "1,5 млн. €"]
    assert _order(tmp_path, ["-5", "10", "9", "-12"]) == ["-12", "-5", "9", "10"]
    assert _order(tmp_path, ["300 000 лв.", "200 000 €"]) == ["300 000 лв.", "200 000 €"]  # 153 388 € е по-малко


@NODE
def test_dates_and_words_are_sorted_as_such(tmp_path: Path) -> None:
    assert _order(tmp_path, ["01.02.2027", "15.12.2026", "3.01.2027 г."]) == ["15.12.2026", "3.01.2027 г.", "01.02.2027"]
    assert _order(tmp_path, ["Яна", "ангел", "Борис"]) == ["ангел", "Борис", "Яна"]
    assert _order(tmp_path, ["Младост 10", "Младост 2"]) == ["Младост 2", "Младост 10"]


@NODE
def test_csv_opens_in_excel_and_runs_nothing(tmp_path: Path) -> None:
    text = run(tmp_path, "numbers.ts", 'it.csvOf([{ key: "a", label: "Имот" }, { key: "b", label: "Цена" }], [{ a: "Къща, \\"Изток\\"", b: "=cmd()" }, { a: "x", b: "-5" }])')
    assert text == '\ufeffИмот,Цена\r\n"Къща, ""Изток""",\'=cmd()\r\nx,-5\r\n'


@NODE
def test_axis_has_round_numbers_and_bars_stand_on_the_zero(tmp_path: Path) -> None:
    assert run(tmp_path, "chartMath.ts", "it.niceScale([210000, 149000, 1100000], true)")["ticks"] == [0, 500000, 1000000, 1500000]
    mixed = run(tmp_path, "chartMath.ts", "it.niceScale([400, -250, 900], true)")
    assert mixed["low"] <= -250 and mixed["high"] >= 900 and 0 in mixed["ticks"]
    assert run(tmp_path, "chartMath.ts", "it.niceScale([0, 0], true)")["high"] == 1
    assert run(tmp_path, "chartMath.ts", "it.place(450, it.niceScale([0, 900], true, 4), 200, 0)") == 110


@NODE
def test_a_missing_value_is_a_gap_and_ring_slices_add_up(tmp_path: Path) -> None:
    assert run(tmp_path, "chartMath.ts", "it.segments([1, 2, null, 4])") == [[0, 1], [3]]
    slices = run(tmp_path, "chartMath.ts", "it.ringSlices([45, 40, 15], 80, 50)")
    assert [round(item["share"], 2) for item in slices] == [0.45, 0.4, 0.15] and all(item["path"].startswith("M") for item in slices)
    whole = run(tmp_path, "chartMath.ts", "it.ringSlices([7, 0], 80, 50)")
    assert whole[0]["path"].count("Z") == 2 and whole[1]["path"] == ""


@NODE
def test_values_are_written_in_bulgarian(tmp_path: Path) -> None:
    shown = run(tmp_path, "chartMath.ts", '[it.formatValue(1100000, "€"), it.formatValue(12.5, "%"), it.formatTick(500000, it.niceScale([1100000], true))]')
    assert [text.replace("\u00a0", " ") for text in shown] == ["1 100 000 €", "12,5 %", "0,5 млн."]


# --------------------------------------------------------------------------- what the sources promise


def test_page_and_server_keep_the_app_frame_inside_onyx() -> None:
    page, caddy = ((ROOT / name).read_text(encoding="utf-8") for name in ("studio/index.html", "Caddyfile"))
    assert "frame-src 'self' blob:" in page and page.index("frame-src") < page.index("<script")
    assert "frame-src 'self' blob:; base-uri 'self'; frame-ancestors 'self'" in caddy


def test_map_asks_nobody_outside_by_itself() -> None:
    """The address of the tiles comes from the settings of the owner only."""
    for path in STUDIO.rglob("*.ts*"):
        text = path.read_text(encoding="utf-8")
        assert not re.search(r"openstreetmap\.org|tile\.|unpkg\.com|cdnjs|googleapis", text), path.name
    settings = (ROOT / ".env.example").read_text(encoding="utf-8")
    assert re.search(r"^ONYX_MAP_TILES_URL=$", settings, re.MULTILINE)


@pytest.mark.parametrize("name", SURFACES)
def test_person_sees_no_english_and_no_inner_names(name: str) -> None:
    source = (STUDIO / f"{name}.tsx").read_text(encoding="utf-8")
    source = re.sub(r"/\*[\s\S]*?\*/|(?<!:)//[^\n]*", "", source)
    shown = re.findall(r'(?:aria-label|title|placeholder|label|alt)="([^"]*)"', source) + re.findall(r">\s*([^<>{}=;()&|]*[A-Za-zА-Яа-я][^<>{}=;()&|]*)\s*</", source)
    for text in shown:
        assert not re.search(r"[A-Za-z]{4,}", re.sub(r"Onyx|Excel|https?|\.txt|\.md", "", text)), f"{name}: {text!r}"
    assert "dangerouslySetInnerHTML" not in source


# --------------------------------------------------------------------------- the server script


def _script(folder: Path) -> str:
    environment = {**os.environ, "ONYX_ROOT": str(folder), "PATH": "/usr/bin:/bin"}
    done = subprocess.run(["bash", str(ROOT / "scripts/stage22-ui.sh")], env=environment, capture_output=True, text=True, timeout=60)
    assert done.returncode == 0, done.stderr
    return done.stdout


def test_server_script_changes_things_once(tmp_path: Path) -> None:
    old = "https://x {\n\thandle {\n\t\troot * /opt/onyx/studio/dist\n\t\tfile_server\n\t}\n}\n"
    (tmp_path / "Caddyfile").write_text(old, encoding="utf-8")
    (tmp_path / ".env").write_text("ONYX_API_TOKEN=x\n", encoding="utf-8")
    assert "добавих защитата" in _script(tmp_path)
    first = [(tmp_path / name).read_text(encoding="utf-8") for name in ("Caddyfile", ".env")]
    assert "frame-ancestors 'self'" in first[0] and first[1].count("ONYX_MAP_TILES_URL=") == 1
    assert "вече е в Caddyfile" in _script(tmp_path)
    assert first == [(tmp_path / name).read_text(encoding="utf-8") for name in ("Caddyfile", ".env")]
    assert (tmp_path / "Caddyfile.before-stage22").read_text(encoding="utf-8") == old


def test_server_script_without_our_line_changes_nothing(tmp_path: Path) -> None:
    (tmp_path / "Caddyfile").write_text(":80 {\n\trespond ok\n}\n", encoding="utf-8")
    assert "Нищо не променям" in _script(tmp_path)
    assert (tmp_path / "Caddyfile").read_text(encoding="utf-8") == ":80 {\n\trespond ok\n}\n"
