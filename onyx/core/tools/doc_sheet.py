"""Excel and CSV: reading with formulas and results, ranges, sums by group, and changes that keep the rest of the file."""

from __future__ import annotations

import logging
import re
import tempfile
import zipfile
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import date, datetime, time
from pathlib import Path
from typing import Any

from core.tools import doc_office
from core.tools.doc_io import (
    CsvFile,
    DocumentError,
    as_number,
    csv_cell,
    number_text,
    read_csv,
    typed,
    write_csv,
)

log = logging.getLogger("onyx.documents")

MAX_ROWS = 20_000
MAX_CELLS = 400_000
SHOW_ROWS = 120
BROKEN = "Excel файлът е повреден или е защитен с парола"


@dataclass
class Sheet:
    """Values as a person sees them, and next to them the formulas behind."""

    name: str
    rows: list[list[Any]] = field(default_factory=list)
    formulas: dict[str, str] = field(default_factory=dict)
    first_row: int = 1
    first_column: int = 1
    total_rows: int = 0
    total_columns: int = 0


# --------------------------------------------------------------------------- reading


def open_book(path: Path, values: bool = False) -> Any:
    from openpyxl import load_workbook

    try:
        return load_workbook(path, data_only=values)
    except Exception as exc:  # noqa: BLE001 - zip и XML библиотеките хвърлят свои грешки за повреден файл
        raise DocumentError(BROKEN) from exc


def read_book(path: Path) -> tuple[list[Sheet], bool]:
    """(sheets, known): known is false when some formula has no result and there is nothing here to compute it."""
    formulas = open_book(path)
    values = open_book(path, values=True)
    missing = _missing_results(formulas, values)
    if missing and doc_office.available():
        with tempfile.TemporaryDirectory(prefix="onyx-sheet-") as folder:
            fresh = Path(folder) / "fresh.xlsx"
            try:
                doc_office.office_convert(path, fresh)
                values = open_book(fresh, values=True)
                missing = _missing_results(formulas, values)
            except DocumentError:
                log.warning("формулите не се преизчислиха", exc_info=True)
    return [_sheet(formulas[name], values[name] if name in values.sheetnames else formulas[name]) for name in _tables(formulas)], not missing


def _tables(book: Any) -> list[str]:
    return [sheet.title for sheet in book.worksheets]


def _missing_results(formulas: Any, values: Any) -> bool:
    for sheet in formulas.worksheets:
        if sheet.title not in values.sheetnames:
            continue
        other = values[sheet.title]
        for row in sheet.iter_rows():
            for cell in row:
                if cell.data_type == "f" and other[cell.coordinate].value is None:
                    return True
    return False


def _sheet(source: Any, values: Any) -> Sheet:
    sheet = Sheet(source.title)
    rows, columns = _used(source)
    if rows * columns > MAX_CELLS or rows > MAX_ROWS:
        raise DocumentError(f"листът „{source.title}“ има {rows} реда. Това е твърде много за едно четене")
    sheet.total_rows, sheet.total_columns = rows, columns
    for row in range(1, rows + 1):
        line = []
        for column in range(1, columns + 1):
            cell = source.cell(row, column)
            if cell.data_type == "f":
                sheet.formulas[cell.coordinate] = formula_text(cell.value)
                line.append(values.cell(row, column).value)
            else:
                line.append(cell.value)
        sheet.rows.append(line)
    return sheet


def _used(sheet: Any) -> tuple[int, int]:
    """The last row and column with something in them. Excel often counts empty painted cells too."""
    filled = [(cell.row, cell.column) for cell in sheet._cells.values() if cell.value is not None]
    return (max(row for row, _column in filled), max(column for _row, column in filled)) if filled else (0, 0)


def formula_text(value: Any) -> str:
    return str(getattr(value, "text", value) or "")


def csv_sheet(path: Path) -> tuple[Sheet, CsvFile]:
    file = read_csv(path)
    width = max((len(row) for row in file.rows), default=0)
    if len(file.rows) > MAX_ROWS:
        raise DocumentError(f"таблицата има {len(file.rows)} реда. Това е твърде много за едно четене")
    decimal = decimal_mark(file)
    rows = [[typed(cell, decimal) if index else cell for cell in row] + [""] * (width - len(row)) for index, row in enumerate(file.rows)]
    return Sheet(path.stem, rows, total_rows=len(rows), total_columns=width), file


def decimal_mark(file: CsvFile) -> str:
    """A comma between the columns means that the decimals are cut by a point."""
    return "." if file.delimiter == "," else ","


# --------------------------------------------------------------------------- ranges


def cells(reference: str) -> tuple[int, int, int, int]:
    """(first column, first row, last column, last row) of „A1:C5“, „B2“, „B:B“ or „3:5“. A missing end is 0."""
    text = re.sub(r"[\s$]", "", str(reference or "")).upper().translate(str.maketrans("АВСЕНКМОРТХ", "ABCEHKMOPTX"))
    match = re.fullmatch(r"([A-Z]{0,3})(\d{0,7})(?::([A-Z]{0,3})(\d{0,7}))?", text)
    if not match or not (match[1] or match[2]):
        raise DocumentError(f"не разбирам клетките „{reference}“. Напиши ги така: B2 или A1:C5")
    from openpyxl.utils import column_index_from_string

    def column(letters: str | None) -> int:
        return column_index_from_string(letters) if letters else 0

    if ":" not in text:
        return column(match[1]), int(match[2] or 0), column(match[1]), int(match[2] or 0)
    left, top, right, bottom = column(match[1]), int(match[2] or 0), column(match[3]), int(match[4] or 0)
    if right and left > right:
        left, right = right, left
    if bottom and top > bottom:
        top, bottom = bottom, top
    return left, top, right, bottom


def one_cell(reference: str) -> str:
    from openpyxl.utils import get_column_letter

    left, top, right, bottom = cells(reference)
    if not left or not top or (left, top) != (right, bottom):
        raise DocumentError(f"„{reference}“ не е една клетка. Напиши я така: B2")
    return f"{get_column_letter(left)}{top}"


def part(sheet: Sheet, reference: str) -> Sheet:
    """Only the asked cells, with the place they stand in."""
    from openpyxl.utils import get_column_letter

    left, top, right, bottom = cells(reference)
    left, top = left or 1, top or 1
    right, bottom = min(right or sheet.total_columns, sheet.total_columns), min(bottom or sheet.total_rows, sheet.total_rows)
    if left > sheet.total_columns or top > sheet.total_rows:
        raise DocumentError(f"в листа „{sheet.name}“ няма нищо в {reference}")
    wanted = {f"{get_column_letter(column)}{row}" for row in range(top, bottom + 1) for column in range(left, right + 1)}
    rows = [row[left - 1 : right] for row in sheet.rows[top - 1 : bottom]]
    formulas = {place: text for place, text in sheet.formulas.items() if place in wanted}
    return Sheet(sheet.name, rows, formulas, top, left, sheet.total_rows, sheet.total_columns)


# --------------------------------------------------------------------------- numbers computed by the code


def heading_row(rows: list[list[Any]]) -> int:
    """The row with the names of the columns: the first with two or more texts and no number. -1 when there is none."""
    for index, row in enumerate(rows[:10]):
        words = [cell for cell in row if isinstance(cell, str) and cell.strip()]
        if len(words) >= min(2, len(row)) and not any(as_number(cell) is not None for cell in row):
            return index
    return -1


def totals(sheet: Sheet) -> dict[str, dict[str, Any]]:
    """Sum, average, smallest and largest of every column with numbers. Rows that are totals already do not count."""
    head = heading_row(sheet.rows)
    body = [row for row in sheet.rows[head + 1 :] if not _is_total(row)]
    result = {}
    for column in range(max((len(row) for row in sheet.rows), default=0)):
        numbers = [number for row in body if column < len(row) and (number := as_number(row[column])) is not None]
        if len(numbers) < 2 or len(numbers) < 0.6 * sum(column < len(row) and row[column] not in (None, "") for row in body):
            continue
        name = _column_name(sheet, head, column)
        if re.search(r"(?i)^(?:№|#|номер|no\.?|id|егн|еик|тел)", name):
            continue
        result[name] = {"sum": _round(sum(numbers)), "average": _round(sum(numbers) / len(numbers)), "min": _round(min(numbers)), "max": _round(max(numbers)), "count": len(numbers)}
    return result


def _is_total(row: list[Any]) -> bool:
    return any(isinstance(cell, str) and re.match(r"(?i)\s*(?:общо|всичко|сума|тотал|total|sum|обща сума)\b", cell) for cell in row)


def _column_name(sheet: Sheet, head: int, column: int) -> str:
    from openpyxl.utils import get_column_letter

    name = str(sheet.rows[head][column] or "").strip() if head >= 0 and column < len(sheet.rows[head]) else ""
    return name or f"колона {get_column_letter(sheet.first_column + column)}"


def _round(value: float) -> int | float:
    value = round(value, 4)
    return int(value) if float(value).is_integer() else value


def find_column(sheet: Sheet, wanted: Any) -> int:
    """The column a person names: „Сума“, „сума“, „C“ or 3."""
    head = heading_row(sheet.rows)
    text = str(wanted or "").strip()
    names = [str(cell or "").strip().lower() for cell in sheet.rows[head]] if head >= 0 else []
    for test in (lambda name: name == text.lower(), lambda name: name.startswith(text.lower()), lambda name: text.lower() in name):
        for index, name in enumerate(names):
            if text and name and test(name):
                return index
    if text.isdigit() and 1 <= int(text) <= sheet.total_columns:
        return int(text) - 1
    if re.fullmatch(r"[A-Za-zАВСЕНКМОРТХ]{1,2}", text):
        column = cells(text)[0]
        if column <= sheet.total_columns:
            return column - 1
    raise DocumentError(f"няма колона „{text}“. Колоните са: {', '.join(name for name in names if name) or 'без заглавия'}")


def grouped(sheet: Sheet, by: Any, value: Any = None) -> list[list[Any]]:
    """Rows [group, count, sum, average] computed in code, the largest first."""
    head = heading_row(sheet.rows)
    key = find_column(sheet, by)
    number_columns = [name for name in totals(sheet)]
    if value in (None, "") and not number_columns:
        raise DocumentError("в таблицата няма колона с числа за събиране")
    at = find_column(sheet, value if value not in (None, "") else number_columns[-1])
    sums: dict[str, list[float]] = {}
    for row in sheet.rows[head + 1 :]:
        number = as_number(row[at]) if at < len(row) else None
        name = csv_cell(row[key]).strip() if key < len(row) else ""
        if number is not None and name and not _is_total(row):
            sums.setdefault(name, []).append(number)
    if not sums:
        raise DocumentError("няма какво да се събере по тези колони")
    rows = [[name, len(found), _round(sum(found)), _round(sum(found) / len(found))] for name, found in sums.items()]
    rows.sort(key=lambda row: -row[2])
    return [[_column_name(sheet, head, key), "брой", f"сбор {_column_name(sheet, head, at)}", "средно"], *rows]


def sheet_text(sheet: Sheet, limit: int = SHOW_ROWS) -> tuple[str, bool]:
    """(text, cut). Every row carries its number in Excel, so „ред 7“ and C7 mean the same for all."""
    from openpyxl.utils import get_column_letter

    if not sheet.rows:
        return f"Лист „{sheet.name}“ е празен.", False
    letters = [get_column_letter(sheet.first_column + index) for index in range(max(len(row) for row in sheet.rows))]
    lines = [f"Лист „{sheet.name}“: {sheet.total_rows} реда, {sheet.total_columns} колони", "ред | " + " | ".join(letters)]
    shown = [index for index in range(len(sheet.rows)) if index < limit or index >= len(sheet.rows) - 3]
    before = -1
    for index in shown:
        if index != before + 1:
            lines.append(f"… още {index - before - 1} реда …")
        lines.append(f"{sheet.first_row + index} | " + " | ".join(_shown(cell) for cell in sheet.rows[index]))
        before = index
    if sheet.formulas:
        lines.append("Формули: " + "; ".join(f"{place} {text}" for place, text in list(sheet.formulas.items())[:40]))
    return "\n".join(lines), len(shown) < len(sheet.rows)


def _shown(value: Any) -> str:
    if value is None:
        return ""
    if isinstance(value, float):
        return repr(_round(value)).replace(".", ",")
    return csv_cell(value).replace("\n", " ").replace("|", "/")


def totals_text(found: dict[str, dict[str, Any]]) -> str:
    return "\n".join(
        f"{name}: сбор {number_text(item['sum'])}, средно {number_text(item['average'])}, най-малко {number_text(item['min'])}, най-много {number_text(item['max'])}, {item['count']} числа"
        for name, item in found.items()
    )


# --------------------------------------------------------------------------- changes in a workbook


def check_formula(text: Any) -> str:
    """The formula in the shape Excel stores, or a clear reason why it is not one."""
    from openpyxl.formula import Tokenizer
    from openpyxl.formula.translate import Translator  # noqa: F401 - проверява и че библиотеката е цяла
    from openpyxl.utils import FORMULAE

    formula = f"={str(text or '').strip().lstrip('=').strip()}"
    if len(formula) < 2:
        raise DocumentError("липсва формула")
    for bulgarian, name in {"СУМА": "SUM", "СРЕДНО": "AVERAGE", "СРЕДНА": "AVERAGE", "МИН": "MIN", "МАКС": "MAX", "БРОЙ": "COUNT", "АКО": "IF", "ЗАКРЪГЛИ": "ROUND"}.items():
        formula = re.sub(rf"\b{bulgarian}\s*\(", f"{name}(", formula, flags=re.IGNORECASE)
    outside = re.sub(r'"[^"]*"', '""', formula)
    if re.search(r"(?i)\b(?:WEBSERVICE|IMPORTXML|IMPORTDATA|DDE|CALL|REGISTER|RTD)\s*\(|\[|\|", outside):
        raise DocumentError("формули, които теглят данни отвън, не са позволени")
    if outside.count("(") != outside.count(")") or formula.count('"') % 2:
        raise DocumentError(f"във формулата {formula} има незатворена скоба или кавичка")
    # Българският Excel дели аргументите с ;, а във файла те винаги са със запетая.
    if ";" in outside:
        formula = "".join(piece if index % 2 else re.sub(r"(?<=\d),(?=\d)", ".", piece).replace(";", ",") for index, piece in enumerate(re.split(r'("[^"]*")', formula)))
    try:
        tokens = Tokenizer(formula)
    except Exception as exc:  # noqa: BLE001 - всяка грешка на анализатора значи грешна формула
        raise DocumentError(f"формулата {formula} не е правилна") from exc
    for token in tokens.items:
        if token.type == "FUNC" and token.subtype == "OPEN" and token.value[:-1].upper().removeprefix("_XLFN.") not in FORMULAE | _NEW_FUNCTIONS:
            raise DocumentError(f"Excel няма функция {token.value[:-1]}")
    kinds = [token for token in tokens.items if token.type != "WHITE-SPACE"]
    if kinds[-1].type.startswith("OPERATOR-I") or kinds[0].type == "OPERATOR-INFIX" or re.search(r"[+*/^&=<>,(]\s*[)*/^&,]|\(\s*\)", re.sub(r"(?i)\b(?:TODAY|NOW|PI|RAND|TRUE|FALSE|ROW|COLUMN|NA)\(\s*\)", "0", outside)):
        raise DocumentError(f"формулата {formula} не е довършена")
    if any(token.subtype == "RANGE" and not re.fullmatch(r"(?:'[^']+'!|[\w.]+!)?\$?[A-Za-z]{1,3}\$?\d+(?::\$?[A-Za-z]{1,3}\$?\d+)?|(?:'[^']+'!|[\w.]+!)?\$?[A-Za-z]{1,3}:\$?[A-Za-z]{1,3}|(?:'[^']+'!|[\w.]+!)?\$?\d+:\$?\d+", token.value) for token in kinds if token.type == "OPERAND"):
        raise DocumentError(f"във формулата {formula} има име, което не е клетка")
    return formula


_NEW_FUNCTIONS = {"IFERROR", "SUMIFS", "COUNTIFS", "AVERAGEIF", "AVERAGEIFS", "XLOOKUP", "MAXIFS", "MINIFS", "TEXTJOIN", "CONCAT", "IFS", "SWITCH", "FILTER", "SORT", "UNIQUE", "NETWORKDAYS.INTL", "WORKDAY.INTL"}
_MONEY = re.compile(r"(?i)\b(?:цена|сума|наем|стойност|такса|разход|приход|общо|депозит|комисион\w*|вноска|заплата|price|amount|total)\b|€|евро|\bлв")
FORMATS = {
    "евро": '#,##0.00\\ "€"', "eur": '#,##0.00\\ "€"', "€": '#,##0.00\\ "€"', "лева": '#,##0.00\\ "лв."', "лв": '#,##0.00\\ "лв."', "лв.": '#,##0.00\\ "лв."',
    "%": "0.00%", "процент": "0.00%", "проценти": "0.00%", "дата": "DD.MM.YYYY", "число": "#,##0.00", "цяло": "#,##0", "цяло число": "#,##0", "текст": "@",
}


def value_for(value: Any) -> Any:
    """What goes into the cell: a real number or date from „1 200,50“ and „22.12.2026“, a checked formula from „=…“."""
    if isinstance(value, str) and value.strip().startswith("="):
        return check_formula(value)
    if isinstance(value, (list, dict)):
        raise DocumentError("в една клетка влиза само една стойност")
    return typed(value)


def _put(cell: Any, value: Any) -> None:
    if type(cell).__name__ == "MergedCell":
        raise DocumentError(f"клетката {cell.coordinate} е част от обединени клетки. Пиши в първата от тях")
    before = cell.number_format
    cell.value = value_for(value)
    if isinstance(cell.value, (date, datetime)) and before == "General":
        cell.number_format = "DD.MM.YYYY"
    elif before not in {"General", ""} and not isinstance(cell.value, (date, datetime, time)):
        cell.number_format = before


def pick_sheet(book: Any, name: Any = None) -> Any:
    if name in (None, ""):
        sheet = book.active
        return sheet if hasattr(sheet, "cell") else book.worksheets[0]
    text = str(name).strip().lower()
    found = next((sheet for sheet in book.worksheets if sheet.title.lower() == text), None)
    found = found or next((sheet for sheet in book.worksheets if text in sheet.title.lower()), None)
    if found is None:
        raise DocumentError(f"няма лист „{name}“. Листовете са: {', '.join(_tables(book))}")
    return found


def change_book(path: Path, target: Path, action: str, args: dict[str, Any]) -> dict[str, Any]:
    """Make one change and save. The formulas are computed again and their results are stored in the file."""
    book = open_book(path)
    if action == "add_sheet":
        sheet, note = _add_sheet(book, args)
    else:
        sheet = pick_sheet(book, args.get("sheet"))
        step = ACTIONS.get(action)
        if step is None:
            raise DocumentError("за Excel мога: " + ", ".join(ACTION_NAMES.values()))
        note = step(sheet, args)
    has_formulas = any(cell.data_type == "f" for item in book.worksheets for cell in item._cells.values())
    if has_formulas and book.calculation is not None:
        book.calculation.fullCalcOnLoad = True
    book.save(target)
    title = sheet.title
    computed = store_results(target) if has_formulas else True
    result: dict[str, Any] = {"summary": note, "sheet": title}
    if has_formulas and not computed:
        result["note"] = "Формулите ще се изчислят, когато отвориш файла в Excel. Тук няма с какво да ги сметна."
    if action == "add_total":
        after = next(item for item in read_sheets(target) if item.name == title)
        head = heading_row(after.rows)
        sums = {_column_name(after, head, at): _plain(after.rows[-1][at]) for at in range(after.total_columns) if f"{_letter(at + 1)}{after.total_rows}" in after.formulas}
        result.update(totals=sums, formulas={place: formula for place, formula in after.formulas.items() if place.endswith(str(after.total_rows))})
        if computed:
            result["summary"] += ": " + ", ".join(f"{name} {number_text(value) if isinstance(value, (int, float)) else value}" for name, value in sums.items())
    place = args.get("range") or args.get("cell")
    if place and action in {"set_formula", "update_cell", "set_range", "clear_range"}:
        shown = part(next(item for item in read_sheets(target) if item.name == title), str(place)) if action != "clear_range" else None
        if shown is not None:
            result["cells"] = [[_plain(cell) for cell in row] for row in shown.rows]
            if shown.formulas:
                result["formulas"] = shown.formulas
            if action in {"set_formula", "update_cell"} and shown.formulas and computed:
                result["value"] = _plain(shown.rows[0][0])
                result["summary"] += f", резултат {_shown(shown.rows[0][0])}"
    return result


def _letter(column: int) -> str:
    from openpyxl.utils import get_column_letter

    return get_column_letter(column)


def read_sheets(path: Path) -> list[Sheet]:
    """Without computing anything: the results stored in the file."""
    formulas, values = open_book(path), open_book(path, values=True)
    return [_sheet(formulas[name], values[name]) for name in _tables(formulas)]


def _plain(value: Any) -> Any:
    return csv_cell(value) if isinstance(value, (date, datetime, time)) else value


def _place(args: dict[str, Any]) -> tuple[int, int, int, int]:
    return cells(str(args.get("range") or args.get("cell") or ""))


def _update_cell(sheet: Any, args: dict[str, Any]) -> str:
    place = one_cell(str(args.get("cell") or args.get("range") or ""))
    if "value" not in args:
        raise DocumentError(f"липсва стойност за {place}")
    _put(sheet[place], args.get("value"))
    return f"{place} е променена"


def _set_formula(sheet: Any, args: dict[str, Any]) -> str:
    """One cell, or a column of cells where the references move down with the rows."""
    from openpyxl.formula.translate import Translator
    from openpyxl.utils import get_column_letter

    formula = check_formula(args.get("formula") or args.get("value"))
    left, top, right, bottom = _place(args)
    if not (left and top and right and bottom):
        raise DocumentError("кажи в коя клетка да сложа формулата, например C12")
    origin = f"{get_column_letter(left)}{top}"
    for row in range(top, bottom + 1):
        for column in range(left, right + 1):
            place = f"{get_column_letter(column)}{row}"
            _put(sheet[place], Translator(formula, origin=origin).translate_formula(place))
    if sheet[origin].number_format == "General":
        _borrow_format(sheet, left, top, right, bottom)
    return f"формулата {formula} е в {args.get('range') or args.get('cell')}"


def _add_total(sheet: Any, args: dict[str, Any]) -> str:
    """A row „Общо“ under the list with a SUM formula in every column of amounts, or only in the one that was asked for."""
    from openpyxl.utils import get_column_letter

    view = _view(sheet)
    head = heading_row(view.rows)
    if view.total_rows and _is_total(view.rows[-1]):
        raise DocumentError(f"в листа вече има сбор на ред {view.total_rows}")
    if args.get("column") not in (None, ""):
        columns = [find_column(view, args["column"])]
    else:
        # Сборът на формулите също се брои: в колоната с резултати стоят формули, а не числа.
        plain = Sheet(view.name, [[1 if isinstance(cell, str) and cell.startswith("=") else cell for cell in row] for row in view.rows], total_rows=view.total_rows, total_columns=view.total_columns)
        found = totals(plain)
        columns = [at for at in range(view.total_columns) if _column_name(view, head, at) in found and not re.search(r"(?i)година|етаж|стая|стаи|дата|код", _column_name(view, head, at))]
    if not columns or view.total_rows < head + 2:
        raise DocumentError("не открих колона с числа за сбор. Кажи коя да събера")
    row = view.total_rows + 1
    first = head + 2
    for at in columns:
        letter = get_column_letter(at + 1)
        cell = sheet.cell(row, at + 1)
        above = sheet.cell(row - 1, at + 1)
        if above.has_style:
            cell._style = above._style.__copy__()
        cell.value = f"=SUM({letter}{first}:{letter}{row - 1})"
        _borrow_format(sheet, at + 1, row, at + 1, row)
        _bold(cell)
    label = next((at for at in range(view.total_columns) if at not in columns), None)
    if label is not None and label < columns[0]:
        sheet.cell(row, label + 1, "Общо")
        _bold(sheet.cell(row, label + 1))
    return f"добавен е ред {row} със сбор"


def _bold(cell: Any) -> None:
    font = cell.font.__copy__()
    font.b = True
    cell.font = font


def _borrow_format(sheet: Any, left: int, top: int, right: int, bottom: int) -> None:
    """A sum under prices looks like the prices above it."""
    for column in range(left, right + 1):
        above = next((sheet.cell(row, column) for row in range(top - 1, 0, -1) if sheet.cell(row, column).value is not None), None)
        if above is not None and above.number_format not in {"General", "@"} and not isinstance(above.value, (date, datetime)):
            for row in range(top, bottom + 1):
                sheet.cell(row, column).number_format = above.number_format


def _rows_of(args: dict[str, Any]) -> list[list[Any]]:
    values = args.get("values")
    if values is None:
        values = args.get("rows")
    if values is None:
        values = args.get("row") or args.get("value")
    if isinstance(values, (str, int, float)):
        values = [[values]]
    if not isinstance(values, list) or not values:
        raise DocumentError("липсват стойности за клетките")
    return [list(row) if isinstance(row, (list, tuple)) else [row] for row in (values if any(isinstance(row, (list, tuple)) for row in values) else [values])]


def _set_range(sheet: Any, args: dict[str, Any]) -> str:
    rows = _rows_of(args)
    left, top, right, bottom = _place(args)
    left, top = left or 1, top or 1
    single = (left, top) == (right, bottom)
    if len(rows) == 1 and not single and right == left and bottom - top + 1 == len(rows[0]):
        rows = [[value] for value in rows[0]]
    high, wide = len(rows), max(len(row) for row in rows)
    if not single and ((bottom and high != bottom - top + 1) or (right and wide != right - left + 1)):
        raise DocumentError(f"стойностите са {high} реда по {wide} колони, а клетките {args.get('range')} са друг брой")
    for down, row in enumerate(rows):
        for across, value in enumerate(row):
            _put(sheet.cell(top + down, left + across), value)
    return f"записани са {high} реда по {wide} колони"


def _clear_range(sheet: Any, args: dict[str, Any]) -> str:
    left, top, right, bottom = _place(args)
    rows, columns = sheet.max_row, sheet.max_column
    count = 0
    for row in range(top or 1, min(bottom or rows, rows) + 1):
        for column in range(left or 1, min(right or columns, columns) + 1):
            cell = sheet.cell(row, column)
            if cell.value is not None and type(cell).__name__ != "MergedCell":
                cell.value, count = None, count + 1
    return f"изчистени са {count} клетки"


def _add_row(sheet: Any, args: dict[str, Any]) -> str:
    """Right under the last row with data, before a row with totals when there is one, in the look of the row above."""
    rows = _rows_of(args)
    used, width = _used(sheet)
    total = used if used > 1 and _is_total([sheet.cell(used, column).value for column in range(1, width + 1)]) else 0
    at = args.get("index") or args.get("position")
    at = int(at) if at else total or used + 1
    if at <= used:
        _shift(sheet, at, len(rows))
    for offset, row in enumerate(rows):
        for column, value in enumerate(row, start=1):
            cell = sheet.cell(at + offset, column)
            above = sheet.cell(at - 1, column) if at > 2 else None
            if above is not None and above.has_style and not isinstance(above.value, str):
                cell.number_format = above.number_format
            if above is not None and above.has_style:
                cell._style = above._style.__copy__()
            _put(cell, value)
    if total and at == total:
        _grow_sums(sheet, total, total + len(rows))
    return f"добавен е ред {at}" if len(rows) == 1 else f"добавени са {len(rows)} реда от ред {at}"


def _grow_sums(sheet: Any, first_new: int, total: int) -> None:
    """The total under the list counts the new rows too: SUM(B2:B10) becomes SUM(B2:B11)."""
    for cell in list(sheet[total]):
        if cell.data_type == "f" and isinstance(cell.value, str):
            cell.value = re.sub(r"(\$?[A-Z]{1,3}\$?\d+:\$?[A-Z]{1,3}\$?)(\d+)", lambda match: f"{match[1]}{total - 1}" if int(match[2]) == first_new - 1 else match[0], cell.value)


def _shift(sheet: Any, at: int, count: int, column: bool = False) -> None:
    """Insert (count > 0) or delete (count < 0) rows or columns. openpyxl moves the cells, the formulas are moved here."""
    book = sheet.parent
    if column:
        sheet.insert_cols(at, count) if count > 0 else sheet.delete_cols(at, -count)
    else:
        merged = [str(item) for item in sheet.merged_cells.ranges]
        heights = {row: item.height for row, item in sheet.row_dimensions.items() if item.height}
        sheet.insert_rows(at, count) if count > 0 else sheet.delete_rows(at, -count)
        for reference in merged:
            sheet.merged_cells.remove(reference)
            moved = _moved(reference, at, count, False)
            if "#REF!" not in moved and ":" in moved:
                sheet.merged_cells.add(moved)
        for row in heights:
            sheet.row_dimensions[row].height = None
        for row, height in heights.items():
            if row < at or count > 0 or row >= at - count:
                sheet.row_dimensions[row if row < at else row + count].height = height
    for other in book.worksheets:
        for cell in other._cells.values():
            if cell.data_type == "f" and isinstance(cell.value, str):
                cell.value = _moved_formula(cell.value, at, count, column, sheet.title, other.title == sheet.title)


_REFERENCE = re.compile(r"(?P<sheet>'[^']+'!|[A-Za-zА-Яа-я_][\w.]*!)?(?P<cells>\$?[A-Z]{1,3}\$?\d+(?::\$?[A-Z]{1,3}\$?\d+)?)(?![\w(])")


def _moved_formula(formula: str, at: int, count: int, column: bool, title: str, same: bool) -> str:
    def move(match: re.Match[str]) -> str:
        name = (match["sheet"] or "").rstrip("!").strip("'")
        if (name and name != title) or (not name and not same):
            return match[0]
        return f"{match['sheet'] or ''}{_moved(match['cells'], at, count, column)}"

    return "".join(piece if index % 2 else _REFERENCE.sub(move, piece) for index, piece in enumerate(re.split(r'("[^"]*")', formula)))


def _moved(reference: str, at: int, count: int, column: bool) -> str:
    from openpyxl.utils import column_index_from_string, get_column_letter

    ends = [re.fullmatch(r"(\$?)([A-Z]{1,3})(\$?)(\d+)", item) for item in reference.split(":")]
    places = [[column_index_from_string(item[2]), int(item[4])] for item in ends if item]
    axis = 0 if column else 1
    last = at - count - 1
    if count < 0 and all(at <= place[axis] <= last for place in places):
        return "#REF!"
    for index, place in enumerate(places):
        if count > 0:
            place[axis] += count if place[axis] >= at else 0
        elif at <= place[axis] <= last:
            place[axis] = at if index == 0 else at - 1
        elif place[axis] > last:
            place[axis] += count
    return ":".join(f"{item[1]}{get_column_letter(place[0])}{item[3]}{place[1]}" for item, place in zip(ends, places, strict=True) if item)


def _delete_row(sheet: Any, args: dict[str, Any]) -> str:
    first, last = _span(args, 1)
    if first > sheet.max_row:
        raise DocumentError(f"в листа има {sheet.max_row} реда, няма ред {first}")
    _shift(sheet, first, first - last - 1)
    return f"изтрит е ред {first}" if first == last else f"изтрити са редове {first}-{last}"


def _span(args: dict[str, Any], axis: int) -> tuple[int, int]:
    given = args.get("range") or args.get("cell") or args.get("index") or args.get("row") or args.get("column")
    if isinstance(given, (int, float)) or str(given or "").isdigit():
        return int(given), int(given)
    if not isinstance(given, str) or not given.strip():
        raise DocumentError("кажи кой ред, например 7" if axis else "кажи коя колона, например C")
    left, top, right, bottom = cells(given)
    first, last = (top, bottom) if axis else (left, right)
    if not first or not last:
        raise DocumentError("кажи кой ред, например 7" if axis else "кажи коя колона, например C")
    return first, last


def _view(sheet: Any) -> Sheet:
    """The open sheet as values, for finding a column by its name."""
    rows, columns = _used(sheet)
    return Sheet(sheet.title, [[sheet.cell(row, column).value for column in range(1, columns + 1)] for row in range(1, rows + 1)], total_rows=rows, total_columns=columns)


def _delete_column(sheet: Any, args: dict[str, Any]) -> str:
    try:
        first, last = _span(args, 0)
    except DocumentError:
        first = last = find_column(_view(sheet), args.get("column") or args.get("range") or args.get("cell")) + 1
    _shift(sheet, first, first - last - 1, column=True)
    return "колоната е изтрита" if first == last else f"изтрити са {last - first + 1} колони"


def _sort(sheet: Any, args: dict[str, Any]) -> str:
    """Whole rows change places together with their look. A row with totals stays last."""
    from openpyxl.formula.translate import Translator
    from openpyxl.utils import get_column_letter

    view = _view(sheet)
    column = find_column(view, args.get("column") or args.get("by") or args.get("range"))
    first = heading_row(view.rows) + 2
    last = view.total_rows - (1 if view.rows and _is_total(view.rows[-1]) else 0)
    down = bool(args.get("descending")) or str(args.get("order") or "").lower() in {"desc", "descending", "низходящо", "намаляващо"}
    if sheet.merged_cells.ranges:
        raise DocumentError("в листа има обединени клетки и подреждането би ги разместило")

    def key(row: int) -> tuple[int, Any]:
        value = sheet.cell(row, column + 1).value
        if sheet.cell(row, column + 1).data_type == "f":
            raise DocumentError("тази колона е от формули. Подреди по колона с готови стойности")
        number = as_number(value)
        if number is not None:
            return 0, number
        if isinstance(value, (date, datetime)):
            return 1, value.isoformat()
        return (2, str(value).lower()) if value not in (None, "") else (3, "")

    order = sorted(range(first, last + 1), key=key, reverse=down)
    if down:
        order.sort(key=lambda row: key(row)[0] == 3)
    copy = {row: [(sheet.cell(row, at).value, sheet.cell(row, at)._style.__copy__()) for at in range(1, view.total_columns + 1)] for row in order}
    for place, row in enumerate(order, start=first):
        for at, (value, style) in enumerate(copy[row], start=1):
            cell = sheet.cell(place, at)
            if isinstance(value, str) and value.startswith("="):
                letter = get_column_letter(at)
                value = Translator(value, origin=f"{letter}{row}").translate_formula(f"{letter}{place}")
            cell.value, cell._style = value, style
    return f"подредени са {len(order)} реда"


def _filter(sheet: Any, args: dict[str, Any]) -> str:
    """Rows that do not match are hidden, not deleted, and the filter of Excel stands above the table."""
    from openpyxl.utils import get_column_letter

    view = _view(sheet)
    column = find_column(view, args.get("column") or args.get("by"))
    wanted = args.get("value") if args.get("value") not in (None, "") else args.get("find")
    if wanted in (None, ""):
        raise DocumentError("кажи по каква стойност да филтрирам")
    head = heading_row(view.rows) + 1
    test = _condition(wanted)
    shown = 0
    values = set()
    for row in range(head + 1, view.total_rows + 1):
        cell = view.rows[row - 1][column]
        match = test(cell)
        sheet.row_dimensions[row].hidden = not match
        shown += match
        if match:
            values.add(csv_cell(cell))
    sheet.auto_filter.ref = f"A{max(head, 1)}:{get_column_letter(view.total_columns)}{view.total_rows}"
    sheet.auto_filter.filterColumn.clear()
    sheet.auto_filter.add_filter_column(column, sorted(values))
    return f"показват се {shown} от {view.total_rows - head} реда, другите са скрити"


def _condition(wanted: Any) -> Callable[[Any], bool]:
    match = re.fullmatch(r"\s*(<=|>=|<>|<|>|=|над|под|поне|до)\s*(.+)", str(wanted), re.IGNORECASE)
    number = as_number(match[2]) if match else as_number(wanted)
    if match and number is not None:
        sign = match[1].lower()
        tests: dict[str, Callable[[float], bool]] = {
            "<=": lambda it: it <= number, "до": lambda it: it <= number, ">=": lambda it: it >= number, "поне": lambda it: it >= number,
            "<": lambda it: it < number, "под": lambda it: it < number, ">": lambda it: it > number, "над": lambda it: it > number,
            "<>": lambda it: it != number, "=": lambda it: it == number,
        }
        return lambda cell: (it := as_number(cell)) is not None and tests[sign](it)
    if number is not None:
        return lambda cell: as_number(cell) == number
    text = str(wanted).strip().lower()
    return lambda cell: text in csv_cell(cell).lower()


def _number_format(sheet: Any, args: dict[str, Any]) -> str:
    wanted = str(args.get("format") or args.get("number_format") or args.get("value") or "").strip()
    code = FORMATS.get(wanted.lower(), wanted)
    if not re.search(r"[0#@]|[dmy]{2}", code, re.IGNORECASE) or len(code) > 60:
        raise DocumentError(f"не познавам този вид число. Мога: {', '.join(dict.fromkeys(name for name in FORMATS if len(name) > 2))}")
    if args.get("range") or args.get("cell"):
        left, top, right, bottom = _place(args)
    else:
        view = _view(sheet)
        left = right = find_column(view, args.get("column")) + 1
        top, bottom = heading_row(view.rows) + 2, view.total_rows
    count = 0
    for row in range(top or 1, (bottom or sheet.max_row) + 1):
        for column in range(left or 1, (right or sheet.max_column) + 1):
            cell = sheet.cell(row, column)
            if isinstance(cell.value, str) and cell.data_type != "f" and as_number(cell.value) is not None and code != "@":
                cell.value = as_number(cell.value)
            cell.number_format, count = code, count + 1
    return f"видът на {count} клетки е сменен"


def _replace(sheet: Any, args: dict[str, Any]) -> str:
    find = str(args.get("find") or "")
    if not find:
        raise DocumentError("липсва текст за търсене")
    count = 0
    for cell in sheet._cells.values():
        if isinstance(cell.value, str) and cell.data_type != "f" and find in cell.value:
            cell.value, count = typed(cell.value.replace(find, str(args.get("replace") or ""))), count + 1
        elif cell.value is not None and cell.data_type != "f" and not isinstance(cell.value, str) and csv_cell(cell.value) == find.strip():
            cell.value, count = value_for(str(args.get("replace") or "")), count + 1
    if not count:
        raise DocumentError(f"„{find}“ го няма в листа „{sheet.title}“")
    return f"сменени са {count} клетки"


def _add_sheet(book: Any, args: dict[str, Any]) -> tuple[Any, str]:
    name = re.sub(r"[\\/*?:\[\]]", " ", str(args.get("sheet") or args.get("title") or "")).strip()[:31]
    if not name:
        raise DocumentError("кажи как да се казва новият лист")
    if name.lower() in {item.lower() for item in book.sheetnames}:
        raise DocumentError(f"вече има лист „{name}“")
    sheet = book.create_sheet(name)
    if args.get("values") or args.get("rows"):
        fill_sheet(sheet, _rows_of(args))
    return sheet, f"добавен е лист „{name}“"


ACTIONS: dict[str, Callable[[Any, dict[str, Any]], str]] = {
    "update_cell": _update_cell, "set_range": _set_range, "clear_range": _clear_range, "set_formula": _set_formula, "add_row": _add_row,
    "delete_row": _delete_row, "delete_column": _delete_column, "sort": _sort, "filter": _filter, "number_format": _number_format, "replace": _replace,
    "add_total": _add_total,
}
ACTION_NAMES = {
    "update_cell": "смяна на клетка", "set_range": "запис в клетки", "clear_range": "изчистване", "set_formula": "формула", "add_row": "нов ред",
    "delete_row": "триене на ред", "delete_column": "триене на колона", "sort": "подреждане", "filter": "филтър", "number_format": "вид на числата",
    "replace": "замяна на текст", "add_sheet": "нов лист", "add_total": "ред със сбор",
}


# --------------------------------------------------------------------------- results of the formulas


def store_results(path: Path) -> bool:
    """Compute the formulas and write the results beside them, so a phone or a preview shows numbers and not blanks."""
    if not doc_office.available():
        return False
    try:
        with tempfile.TemporaryDirectory(prefix="onyx-sheet-") as folder:
            fresh = Path(folder) / "fresh.xlsx"
            doc_office.office_convert(path, fresh)
            values = open_book(fresh, values=True)
            _write_results(path, values, Path(folder) / "done.xlsx")
        return True
    except DocumentError:
        log.warning("формулите не се преизчислиха", exc_info=True)
        return False


def _write_results(path: Path, values: Any, work: Path) -> None:
    from lxml import etree

    main = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
    # openpyxl записва листовете по ред като sheet1.xml, sheet2.xml …
    names = {f"xl/worksheets/sheet{index}.xml": sheet.title for index, sheet in enumerate(open_book(path).worksheets, start=1)}
    with zipfile.ZipFile(path) as package, zipfile.ZipFile(work, "w", zipfile.ZIP_DEFLATED) as copy:
        for item in package.infolist():
            data = package.read(item)
            if item.filename in names and names[item.filename] in values.sheetnames:
                sheet = values[names[item.filename]]
                root = etree.fromstring(data, etree.XMLParser(resolve_entities=False, no_network=True, huge_tree=True))
                for cell in root.iter(f"{main}c"):
                    if cell.find(f"{main}f") is None:
                        continue
                    _store(cell, sheet[cell.get("r")].value, main)
                data = etree.tostring(root, xml_declaration=True, encoding="UTF-8", standalone=True)
            copy.writestr(item, data)
    path.write_bytes(work.read_bytes())


def _store(cell: Any, value: Any, main: str) -> None:
    from lxml import etree
    from openpyxl.utils.datetime import to_excel

    slot = cell.find(f"{main}v")
    if slot is None:
        slot = etree.SubElement(cell, f"{main}v")
    cell.attrib.pop("t", None)
    if value is None:
        cell.remove(slot)
    elif isinstance(value, bool):
        cell.set("t", "b")
        slot.text = "1" if value else "0"
    elif isinstance(value, (int, float)):
        slot.text = repr(value)
    elif isinstance(value, (date, datetime, time)):
        slot.text = repr(to_excel(value))
    else:
        cell.set("t", "e" if str(value).startswith("#") else "str")
        slot.text = str(value)


# --------------------------------------------------------------------------- new workbook, CSV changes


def new_book(sheets: list[tuple[str, list[list[Any]]]]) -> Any:
    from openpyxl import Workbook

    book = Workbook()
    book.remove(book.active)
    book.properties.creator = "Onyx 7.3"
    for name, rows in sheets:
        title = re.sub(r"[\\/*?:\[\]]", " ", name).strip()[:31] or "Лист"
        taken = {item.lower() for item in book.sheetnames}
        number, base = 2, title
        while title.lower() in taken:
            title, number = f"{base[:28]} {number}", number + 1
        fill_sheet(book.create_sheet(title), rows)
    return book


def fill_sheet(sheet: Any, rows: list[list[Any]]) -> None:
    """Real numbers and dates, a heading that stays in place, and columns as wide as their text."""
    from openpyxl.styles import Alignment, Font, PatternFill
    from openpyxl.utils import get_column_letter

    for row, line in enumerate(rows, start=1):
        for column, value in enumerate(line, start=1):
            _put(sheet.cell(row, column), value)
    if heading_row(rows[:1]) == 0 and len(rows) > 1:
        for cell in sheet[1]:
            cell.font, cell.fill = Font(name="Calibri", size=11, bold=True, color="0F2744"), PatternFill("solid", fgColor="E8EEF6")
            cell.alignment = Alignment(vertical="center", wrap_text=True)
        sheet.freeze_panes = "A2"
    for column in range(1, max((len(row) for row in rows), default=0) + 1):
        _amounts(sheet, column, len(rows))
        longest = max((len(csv_cell(row[column - 1])) for row in rows if column <= len(row)), default=0)
        sheet.column_dimensions[get_column_letter(column)].width = min(max(longest + 3, 9), 60)
        for row in range(1, len(rows) + 1):
            if len(csv_cell(sheet.cell(row, column).value)) > 60:
                sheet.cell(row, column).alignment = Alignment(wrap_text=True, vertical="top")


def _amounts(sheet: Any, column: int, rows: int) -> None:
    """Amounts look like amounts: 145000.5 is shown as 145 000,50. Codes and years stay as they are."""
    cells = [cell for row in range(1, rows + 1) if isinstance((cell := sheet.cell(row, column)).value, (int, float)) and not isinstance(cell.value, bool) and cell.number_format == "General"]
    cents = any(isinstance(cell.value, float) and cell.value != int(cell.value) for cell in cells)
    if any(round(cell.value, 2) != cell.value for cell in cells) or not (cents or _MONEY.search(str(sheet.cell(1, column).value or ""))):
        return
    for cell in cells:
        cell.number_format = "#,##0.00" if cents else "#,##0"


def change_csv(path: Path, target: Path, action: str, args: dict[str, Any]) -> dict[str, Any]:
    """The same changes for a CSV; the file keeps its own encoding and separator."""
    file = read_csv(path)
    if action == "replace":
        find = str(args.get("find") or "")
        count = sum(cell.count(find) for row in file.rows for cell in row) if find else 0
        if not count:
            raise DocumentError(f"„{find}“ го няма в таблицата" if find else "липсва текст за търсене")
        file.rows = [[cell.replace(find, str(args.get("replace") or "")) for cell in row] for row in file.rows]
        note = f"сменени са {count} места"
    elif action in ACTIONS and action not in {"set_formula", "filter", "number_format", "add_total"}:
        # Таблицата минава през лист в паметта: едни и същи правила за клетки, редове и подреждане.
        from openpyxl import Workbook

        sheet = Workbook().active
        for row, line in enumerate(file.rows, start=1):
            for column, value in enumerate(line, start=1):
                sheet.cell(row, column, value).data_type = "s"
        note = ACTIONS[action](sheet, args)
        rows, columns = _used(sheet)
        mark = decimal_mark(file)
        file.rows = [[_csv_text(sheet.cell(row, column).value, mark) for column in range(1, columns + 1)] for row in range(1, rows + 1)]
    else:
        raise DocumentError("CSV няма формули и изглед. Обърни го в Excel и тогава мога да ги добавя")
    write_csv(target, file)
    return {"summary": note}


def _csv_text(value: Any, mark: str) -> str:
    text = csv_cell(value)
    return text.replace(",", ".") if mark == "." and isinstance(value, float) else text
