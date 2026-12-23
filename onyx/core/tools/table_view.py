"""Tables from real rows: the spec is checked, the cells stay as written, the CSV opens in Excel and runs nothing there."""

from __future__ import annotations

from typing import Any

from core.tools.surface_base import DynamicUIError, need_title, read_number, rows_of, safe_text

MAX_ROWS = 200
MAX_COLS = 24
SHAPE = '{"title":"Имоти","columns":["Квартал","Цена"],"rows":[["Лозенец","210 000 €"],["Младост","149 000 €"]]}'


def validate_table(payload: dict[str, Any]) -> dict[str, Any]:
    if not isinstance(payload, dict):
        raise DynamicUIError("таблицата е обект", SHAPE)
    rows_in = rows_of(payload.get("rows"), "липсват редовете на таблицата", SHAPE)
    columns_in = payload.get("columns")
    if not columns_in and all(isinstance(row, dict) for row in rows_in):
        columns_in = list(dict.fromkeys(key for row in rows_in for key in row))
    columns_in = rows_of(columns_in, "липсват колоните на таблицата", SHAPE)
    if len(columns_in) > MAX_COLS:
        raise DynamicUIError(f"таблицата е до {MAX_COLS} колони", SHAPE)
    named_rows = any(isinstance(row, dict) for row in rows_in)
    columns = [_column(column, index, named_rows) for index, column in enumerate(columns_in)]
    keys = [column["key"] for column in columns]
    if len(set(keys)) != len(keys):
        raise DynamicUIError("две колони имат едно и също име", SHAPE)
    rows = [_row(row, keys) for row in rows_in[:MAX_ROWS]]
    for column in columns:
        # Число със знак за валута или мярка пак е число: колоната се подравнява вдясно и се подрежда по стойност.
        filled = [row[column["key"]] for row in rows if row[column["key"]] not in ("", "—", "-")]
        column["numeric"] = bool(filled) and all(read_number(cell) is not None for cell in filled)
    return {
        "type": "interactive_table",
        "capability": 32,
        "title": need_title(payload, "Таблица"),
        "source": safe_text(payload.get("source"), 200),
        "columns": columns,
        "rows": rows,
        "total_rows": len(rows_in),
    }


def _column(column: Any, index: int, named_rows: bool) -> dict[str, Any]:
    if isinstance(column, dict):
        key = safe_text(column.get("key") or column.get("id") or column.get("label") or f"c{index}", 60)
        label = safe_text(column.get("label") or column.get("title") or key, 80)
    elif isinstance(column, str):
        label = safe_text(column, 80)
        key = label if named_rows else f"c{index}"
    else:
        raise DynamicUIError("колоната е име или обект", SHAPE)
    if not key or not label:
        raise DynamicUIError("всяка колона има име", SHAPE)
    return {"key": key, "label": label}


def _row(row: Any, keys: list[str]) -> dict[str, Any]:
    if isinstance(row, dict):
        return {key: _cell(row.get(key)) for key in keys}
    if isinstance(row, (list, tuple)):
        if len(row) > len(keys):
            raise DynamicUIError("редът има повече клетки от колоните", SHAPE)
        return {key: _cell(row[index] if index < len(row) else "") for index, key in enumerate(keys)}
    raise DynamicUIError("редът е списък от клетки", SHAPE)


def _cell(value: Any) -> str | int | float:
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        return value if read_number(value) else ""
    return safe_text(value, 400)


def table_csv(payload: dict[str, Any]) -> str:
    """The table for Excel: a mark for Cyrillic at the start, and no cell that Excel would run as a formula."""
    table = validate_table(payload)
    keys = [column["key"] for column in table["columns"]]
    lines = [[column["label"] for column in table["columns"]], *([row[key] for key in keys] for row in table["rows"])]
    return "\ufeff" + "\r\n".join(",".join(csv_cell(cell) for cell in line) for line in lines) + "\r\n"


def csv_cell(value: Any) -> str:
    text = str(value)
    if text[:1] in {"=", "+", "-", "@", "\t", "\r"} and read_number(text) is None:
        text = f"'{text}"
    if any(char in text for char in ',;"\n\r'):
        return '"' + text.replace('"', '""') + '"'
    return text
