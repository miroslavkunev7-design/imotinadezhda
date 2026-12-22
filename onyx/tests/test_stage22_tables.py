"""Components 25 and 26: tables as Excel and people really write them, and statistics checked against SciPy."""

from __future__ import annotations

import asyncio
import base64
import zlib
from datetime import date, datetime
from pathlib import Path
from typing import Any

import pytest

from core.config import Settings
from core.tools import stat_tests as stat
from core.tools.stat_tests import analyze_statistics
from core.tools.tables import CodingError, analyze_data, pearson


@pytest.fixture
def own(tmp_path: Path) -> Settings:
    workspace = tmp_path / "workspace"
    (workspace / "uploads").mkdir(parents=True)
    return Settings(postgres_password="p", onyx_api_token="t", onyx_workspace_dir=workspace, ollama_url="http://127.0.0.1:9")


def _save(settings: Settings, name: str, text: str, encoding: str = "utf-8") -> str:
    (settings.onyx_workspace_dir / "uploads" / name).write_bytes(text.encode(encoding))
    return f"uploads/{name}"


def _excel(settings: Settings, name: str, *sheets: tuple[str, list[list[Any]]]) -> str:
    from openpyxl import Workbook

    book = Workbook()
    book.remove(book.active)
    for title, rows in sheets:
        page = book.create_sheet(title)
        for row in rows:
            page.append(row)
    book.save(settings.onyx_workspace_dir / "uploads" / name)
    return f"uploads/{name}"


# Файл на Excel 97: район, цена, дата; А, 10, 05.01.2026; Б, 30, 05.02.2026.
OLD_EXCEL = zlib.decompress(base64.b85decode(
    'c-rk)O=uHA6#iyAX?|#vO-+TiP(s0~X$ciA)I+jusO>4Gdhv&Xwl)W;q!PT?i`AN=Ab3)|6zV|_RWJUag5Ep`5j_Zkkm%8qpx~j+`sQV~O>2b)v{0Qd%$qlF=G%GMH}ht9'
    '-xR{d`3J2ftV0rYDBFJ2SJ?y=zuPcD{kE-CxAsx7HMSM}J_=;L2TvPcdsPfoyh|`}U%n&>e4;Xja~PS<W};h&6#FnPln)7#0=LK#L<@V>#PT%D9W3wh$Y(73*>aU-g2oob'
    '2^6f6Sf8_sj~N}@7lgX*Bj$Wy%RV&Ym0HCYuZhZ74+e5)#?NlEj&|9A1yDeTGucc|wL`d#05CWhPp9L@2}MLG*bDe>M}cqdu6_~K_N}!Gkp0J6yZ1MC9|du}{kkE6S=gs|'
    'ljJEcN2ThKqD}V60hy9Z=%sZ5r-**pBM-`?Oh^eaBzsBeQR)GzQd9(lsYF-?RKDl@V6Mpzjl6FfNKPWedYE^QNe(XE`T90JF>0M;%PgM>m6KzaauhZ$DF%^)+*7wAW6bDc'
    'd6}=;#(FEu2)Rym=V-H|49)SFE8N>j^XzB5vvybMdq~fJIsCXi|JmA0`r>eDCbIb6nnwqnWRt{Kzd3Y^ZgKO5!V}A_g_C7IvTXS!<M<5I@!fWg#}Jm)9wUTVR$A)rh?SP%'
    '+$+Tv8?Xhl)%|!*^9yFjIOD|&1~C=S*nnp+PddCxOlFvOmw8E}2@lmE%8siDKtn@ALqkJDL*xH~;Ahgx6S#C<64W!k*ZHoqOr@+pll-$df@%7lr<ck@$Woodg__pSPI!cS'
    'EwM?C`@K-%D9xV36eie@shZa>z3YhT|FdbL`RBG!t@D>_@$)aw{}a+|(Nz'
))  # fmt: skip
# Две празни клетки, интервал в името на район, сбор накрая: както излиза от български Excel.
LISTINGS = (
    "район;цена;площ\nЛозенец;120 000 €;60\nЛозенец;180 000 €;\nМладост;90 000 €;45\nМладост;;50\nлозенец ;150 000 €;75\nМладост;110 000 €;55\nОбщо;650 000 €;\n"
)


# --------------------------------------------------------------------------- 25: reading


def test_the_price_by_district_and_the_relation_with_gaps(own: Settings) -> None:
    path = _save(own, "имоти.csv", LISTINGS, "cp1251")
    result = analyze_data(own, path, question="каква е средната цена по район и връзката между площ и цена")
    assert [(item["group"], item["value"], item["n"]) for item in result["groups"]] == [("Лозенец", 150_000, 3), ("Младост", 100_000, 2)]
    # Само редовете с двете стойности: (60, 120), (45, 90), (75, 150), (55, 110) лежат на една права.
    assert result["correlation"]["площ"] == pytest.approx(1.0) and result["correlation_n"]["площ"] == 4
    assert result["rows"] == 6
    text = result["table"]
    assert "| Лозенец | 150 000 € | 3 |" in text and "| Младост | 100 000 € | 2 |" in text
    assert "по 4 реда с двете стойности" in text and "„Общо“ е сбор" in text and "1 празна клетка" in text


@pytest.mark.parametrize(
    ("text", "encoding"),
    [
        ("a,b\n1,2\n3,4\n", "utf-8"), ("a;b\n1;2\n3;4\n", "utf-8-sig"), ("a\tb\n1\t2\n3\t4\n", "utf-16"), ("a|b\n1|2\n3|4\n", "utf-8"),
        ("sep=;\na;b\n1;2\n3;4\n", "utf-8"), ("Справка за май\n\na;b\n1;2\n3;4\n", "cp1251"), ('"a";"b"\n"1";"2"\n"3";"4"\n', "utf-8"),
    ],
)  # fmt: skip
def test_every_usual_way_to_save_a_table(own: Settings, text: str, encoding: str) -> None:
    result = analyze_data(own, _save(own, "t.csv", text, encoding))
    assert result["columns"] == ["a", "b"] and result["numeric"]["b"]["sum"] == 6 and result["rows"] == 2


@pytest.mark.parametrize(
    ("cells", "total"),
    [
        (["120,000", "95,000"], 215_000), (["120.000", "95.000"], 215_000), (["12,5", "120,000"], 132.5), (["1.234,56", "2,00"], 1236.56),
        (["1,234.56", "2.00"], 1236.56), (["1 200 000", "1\u00a0000"], 1_201_000), (["12%", "8 %"], 20), (["65 кв.м", "40 m²"], 105),
        (["(100)", "50"], -50), (["1,5", "2,5"], 4), (["-5", "−3"], -8),
    ],
)  # fmt: skip
def test_one_rule_for_the_separator_in_a_column(own: Settings, cells: list[str], total: float) -> None:
    result = analyze_data(own, _save(own, "t.csv", "x\ty\n" + "".join(f"{cell}\tа\n" for cell in cells)))
    assert result["numeric"]["x"]["sum"] == pytest.approx(total)


def test_odd_cells_are_counted_and_not_the_end_of_the_column(own: Settings) -> None:
    rows = "цена\n100\nn/a\nпо договаряне\n300\n200\n"
    result = analyze_data(own, _save(own, "t.csv", rows), "цена")
    assert result["numeric"]["цена"]["mean"] == 200
    assert "2 клетки без число са пропуснати („n/a“, „по договаряне“)" in result["table"]
    mixed = analyze_data(own, _save(own, "m.csv", "цена\n195 583 лв\n100 000 €\n"), "цена")
    assert mixed["numeric"]["цена"]["sum"] == pytest.approx(200_000) and "1 сума в лева е превърната" in mixed["table"]
    phones = analyze_data(own, _save(own, "p.csv", "тел;x\n0888123456;1\n0899123456;2\n"))
    assert list(phones["numeric"]) == ["x"]


def test_excel_with_a_title_dates_and_more_sheets(own: Settings) -> None:
    rows = [["Обяви"], [], ["Район", "Цена", "Дата"], ["Център", 100.0, datetime(2026, 1, 5)], ["Изток", 200.0, datetime(2026, 2, 5)], ["Общо", 300.0, None]]
    path = _excel(own, "o.xlsx", ("Празен", []), ("Май", rows), ("Юни", [["x"], [1]]))
    result = analyze_data(own, path, question="как се променя цената по месеци")
    assert result["rows"] == 2 and result["numeric"]["Цена"]["mean"] == 150
    assert [item["month"] for item in result["trend"]["months"]] == ["01.2026", "02.2026"]
    assert "Прочетен е листът „Май“. Има и: Юни." in result["table"]
    assert analyze_data(own, path, sheet="юни")["numeric"]["x"]["sum"] == 1
    with pytest.raises(CodingError, match="Листовете са: Празен, Май, Юни"):
        analyze_data(own, path, sheet="Юли")


def test_the_old_excel_format(own: Settings) -> None:
    pytest.importorskip("xlrd")
    (own.onyx_workspace_dir / "uploads/old.xls").write_bytes(OLD_EXCEL)
    result = analyze_data(own, "uploads/old.xls", "цена", date_by="дата")
    assert result["numeric"]["цена"]["mean"] == 20 and [item["month"] for item in result["trend"]["months"]] == ["01.2026", "02.2026"]


def test_the_old_excel_format_without_its_reader_is_said(own: Settings, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setitem(__import__("sys").modules, "xlrd", None)
    (own.onyx_workspace_dir / "uploads/old.xls").write_bytes(b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1" + b"\0" * 600)
    with pytest.raises(CodingError, match="Запази файла като .xlsx"):
        analyze_data(own, "uploads/old.xls")


def test_json_and_bad_files(own: Settings) -> None:
    assert analyze_data(own, _save(own, "a.json", '{"rows":[{"x":1},{"x":3,"y":"а"}]}'))["numeric"]["x"]["mean"] == 2
    for name, text in (("a.json", "{"), ("a.json", "[1,2]"), ("a.csv", ""), ("a.xls", "<html><table></table></html>"), ("a.pdf", "x")):
        with pytest.raises(CodingError) as caught:
            analyze_data(own, _save(own, name, text))
        assert not any(word in str(caught.value).lower() for word in ("error", "expecting", "codec", "traceback"))
    (own.onyx_workspace_dir / "uploads/bad.xlsx").write_bytes(b"PK\x03\x04broken")
    with pytest.raises(CodingError, match="не можа да се прочете"):
        analyze_data(own, "bad.xlsx")


def test_a_long_table_is_counted_whole(own: Settings, monkeypatch: pytest.MonkeyPatch) -> None:
    path = _save(own, "big.csv", "n;v\n" + "".join(f"{number};{number * 2}\n" for number in range(12_000)))
    result = analyze_data(own, path)
    assert result["rows"] == result["total_rows"] == 12_000 and result["truncated"] is False
    assert result["numeric"]["n"]["max"] == 11_999
    monkeypatch.setattr("core.tools.tables.MAX_ROWS", 100)
    cut = analyze_data(own, path)
    assert cut["truncated"] is True and cut["total_rows"] == 12_000 and "12 000 реда; сметнати са първите 100" in cut["table"]


# --------------------------------------------------------------------------- 25: questions


def test_filter_sort_and_first_rows(own: Settings) -> None:
    path = _save(own, "i.csv", LISTINGS)
    result = analyze_data(own, path, filter="цена >= 110000 и район = лозенец", sort="цена desc", limit=2)
    assert [row["цена"] for row in result["top"]] == ["180 000 €", "150 000 €"] and result["rows"] == 3
    assert analyze_data(own, path, filter={"column": "район", "op": "contains", "value": "млад"})["rows"] == 3
    assert analyze_data(own, path, filter="цена > 9999999")["table"].startswith("Няма редове")
    for bad in ("цена > много", "нещо = 1", "район > 5", "глупости"):
        with pytest.raises(CodingError):
            analyze_data(own, path, filter=bad)


@pytest.mark.parametrize(
    ("question", "how", "first"),
    [("сборът на цените по район", "sum", 450_000), ("медианата на цената за всеки район", "median", 150_000), ("колко са имотите по район", "count", 3)],
)
def test_the_question_chooses_what_is_counted(own: Settings, question: str, how: str, first: float) -> None:
    result = analyze_data(own, _save(own, "i.csv", LISTINGS), question=question)
    assert result["agg"] == how and result["groups"][0]["value"] == first


def test_the_arguments_of_the_model_find_the_column(own: Settings) -> None:
    path = _save(own, "i.csv", LISTINGS)
    assert analyze_data(own, path, "ЦЕНАТА", group_by="районите", agg="средно")["group_by"] == "район"
    with pytest.raises(CodingError, match="Колоните са: район, цена, площ"):
        analyze_data(own, path, "етаж")


def test_described_columns_have_the_usual_measures(own: Settings) -> None:
    stats = analyze_data(own, _save(own, "x.csv", "x\n1\n2\n2\n3\n4\n5\n100\n"))["numeric"]["x"]
    assert (stats["median"], stats["q1"], stats["q3"], stats["mode"]) == (3, 2, 4.5, 2)
    # Извадково отклонение (n - 1), както го смята STDEV.S.
    assert stats["stdev"] == pytest.approx(36.7501, abs=1e-3) and stats["outlier_values"] == [100]


def test_missing_cells_do_not_shift_the_pairs() -> None:
    assert pearson([1, 2, 3, 4], [2, 4, 6, 8]) == pytest.approx(1.0) and pearson([1, 1], [1, 2]) is None


# --------------------------------------------------------------------------- 26: SciPy 1.18 gives the same numbers

A, B, C = [120, 135, 128, 142, 150, 131, 139], [101, 115, 98, 110, 125, 107, 112, 119], [90, 95, 99, 105, 93, 97]
X, Y = [45, 52, 60, 61, 70, 72, 80, 85, 90, 110], [98, 120, 118, 140, 150, 149, 171, 190, 185, 240]
TIED = [1, 2, 2, 3, 4, 5, 5, 6, 7, 90], [4, 5, 6, 7, 8, 9, 9, 10, 11, 12]


def test_the_methods_match_scipy() -> None:
    near = lambda value: pytest.approx(value, rel=1e-9)  # noqa: E731
    assert pearson(X, Y) == near(0.9860115152377457) and stat.correlation_p(pearson(X, Y), 10) == near(1.6472209423839648e-07)
    rho = pearson(stat.ranks(X), stat.ranks(Y))
    assert rho == near(0.9636363636363635) and stat.correlation_p(rho, 10) == near(7.3209748095299185e-06)
    line = stat.regression(X, Y)
    assert (line["slope"], line["intercept"], line["slope_error"]) == (near(2.1214485499779183), near(2.2949801266009047), near(0.12678904812289973))
    test = stat.welch(A, B)
    assert (test["statistic"], test["df"], test["p"]) == (near(4.938831933640966), near(12.318967607824096), near(0.0003172216132320052))
    assert (test["low"], test["high"]) == (near(13.512509386085817), near(34.73749061391418))
    assert stat.mann_whitney(A, B)["p"] == near(0.0006216006216006216)
    assert stat.mann_whitney(*TIED)["p"] == near(0.022876014776608958)
    test = stat.anova(A, B, C)
    assert (test["statistic"], test["p"]) == (near(35.122532791350594), near(6.112778709854851e-07))
    test = stat.kruskal(A, B, C)
    assert (test["statistic"], test["p"]) == (near(16.302411873840455), near(0.00028838737286506746))
    test = stat.chi_square([[20, 10, 5], [8, 15, 12]])
    assert (test["statistic"], test["p"]) == (near(9.025210084033613), near(0.01096984601166056))
    assert stat.chi_square([[20, 10], [8, 15]])["p"] == near(0.042666427022500585)
    assert stat.fisher([[8, 2], [1, 5]]) == near(0.034965034965034975)
    assert stat.t_critical(7) == near(2.364624251592784) and stat.f_above(3.2, 2, 18) == near(0.06470593376987126)


def _rows(*columns: list[Any]) -> str:
    return "".join(";".join(map(str, row)) + "\n" for row in zip(*columns, strict=True))


def test_two_numbers_choose_a_correlation(own: Settings) -> None:
    path = _save(own, "o.csv", "площ;цена\n" + _rows(X, Y))
    result = analyze_statistics(own, path, "има ли статистически значима връзка между площ и цена")
    assert result["method_id"] == "pearson" and result["columns"] == ["цена", "площ"] and result["n"] == 10
    assert result["regression"]["slope"] == pytest.approx(2.1214485499779183) and result["significant"] is True
    text = result["table"]
    assert "корелация на Пиърсън" in text and "r = 0,986" in text and "n = 10" in text and "p < 0,001" in text and "ориентировъчен" in text
    assert "не доказва" in text
    odd = analyze_statistics(own, _save(own, "e.csv", "a;b\n" + _rows([*X, 5000], [*Y, 250])), "")
    assert odd["method_id"] == "spearman" and "крайни стойности" in odd["why"]
    curve = [2**number for number in range(1, 13)]
    assert analyze_statistics(own, _save(own, "c.csv", "a;b\n" + _rows(list(range(12)), curve)), "")["method_id"] == "spearman"


def test_groups_choose_a_test_for_two_or_more(own: Settings) -> None:
    two = _save(own, "g2.csv", "район;цена\n" + _rows(["А"] * 7 + ["Б"] * 8, A + B))
    result = analyze_statistics(own, two, "различава ли се цената по район")
    assert result["method_id"] == "welch" and result["p_value"] == pytest.approx(0.0003172216132320052)
    assert {item["group"]: item["median"] for item in result["groups"]} == {"А": 135, "Б": 111}
    odd = _save(own, "g2o.csv", "район;цена\n" + _rows(["А"] * 10 + ["Б"] * 10, TIED[0] + TIED[1]))
    assert analyze_statistics(own, odd, target="цена", group="район")["method_id"] == "mann_whitney"
    three = _save(own, "g3.csv", "район;цена\n" + _rows(["А"] * 7 + ["Б"] * 8 + ["В"] * 6, A + B + C))
    assert analyze_statistics(own, three)["method_id"] == "anova"
    wild = [1, 2, 900, 3, 2, 1, 2]
    assert analyze_statistics(own, _save(own, "g3o.csv", "район;цена\n" + _rows(["А"] * 7 + ["Б"] * 7 + ["В"] * 7, A + B[:7] + wild)))["method_id"] == "kruskal"
    # Число за група, когато се пита за разлика: стаи 2 и 3.
    rooms = _save(own, "r.csv", "стаи;цена\n" + _rows([2] * 7 + [3] * 8, A + B))
    assert analyze_statistics(own, rooms, "има ли разлика в цената според стаи")["method_id"] == "welch"


def test_two_kinds_of_groups(own: Settings) -> None:
    def table(name: str, counts: dict[tuple[str, str], int]) -> str:
        return _save(own, name, "пол;избор\n" + "".join(f"{left};{right}\n" * count for (left, right), count in counts.items()))

    big = analyze_statistics(own, table("c.csv", {("м", "да"): 20, ("м", "не"): 10, ("ж", "да"): 8, ("ж", "не"): 15}))
    assert big["method_id"] == "chi_square" and big["p_value"] == pytest.approx(0.042666427022500585)
    small = analyze_statistics(own, table("f.csv", {("м", "да"): 8, ("м", "не"): 2, ("ж", "да"): 1, ("ж", "не"): 5}))
    assert small["method_id"] == "fisher" and small["p_value"] == pytest.approx(0.034965034965034975)


def test_a_difference_that_may_be_chance_is_said_so(own: Settings) -> None:
    path = _save(own, "n.csv", "г;x\n" + _rows(["а", "б"] * 5, [5, 5, 6, 7, 7, 6, 8, 8, 5, 6]))
    result = analyze_statistics(own, path)
    assert result["significant"] is False and "може да е случайна" in result["table"]


def test_what_cannot_be_tested_is_said(own: Settings) -> None:
    cases = {
        "a;b;c\n1;2;3\n2;3;4\n": "не е ясно кои две колони",
        "a;b\n1;2\n2;3\n": "поне 3",
        "a;b\n1;5\n2;5\n3;5\n4;5\n": "само една и съща стойност",
        "a;b\nх;1\nу;2\n": "две групи с по две стойности",
    }
    for text, said in cases.items():
        with pytest.raises(CodingError, match=said):
            analyze_statistics(own, _save(own, "x.csv", text))
    with pytest.raises(CodingError, match="този метод не се смята"):
        analyze_statistics(own, _save(own, "x.csv", "a;b\n1;2\n"), method="магия")


def test_a_date_column_is_a_trend(own: Settings) -> None:
    rows = _rows([date(2026, month, 1).strftime("%d.%m.%Y") for month in range(1, 11)], [100 + 10 * month for month in range(10)])
    result = analyze_statistics(own, _save(own, "d.csv", "дата;цена\n" + rows), "променя ли се цената с времето: дата")
    assert result["columns"] == ["цена", "дата"] and "за един месец" in result["table"] and result["regression"]["slope"] == pytest.approx(10, abs=0.2)


def test_the_tools_are_registered_and_free_to_use(client: Any, auth_header: dict[str, str], settings: Settings) -> None:
    (settings.onyx_workspace_dir / "uploads").mkdir(parents=True, exist_ok=True)
    _save(settings, "o.csv", "площ;цена\n" + _rows(X, Y))
    tools = client.app.state.tools
    result = asyncio.run(tools.run("analyze_statistics", {"path": "uploads/o.csv", "question": "значима ли е връзката"}))
    assert result["ok"] is True and result["result"]["method_id"] == "pearson"
    assert "- analyze_statistics(" in tools.tools_prompt()
