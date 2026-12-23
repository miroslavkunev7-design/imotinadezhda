"""Look something up in the agency's own price list. The rows come from Onyx; the plugin itself opens no file."""

from __future__ import annotations

import re

SHOWN = 20
_PRICE = re.compile(r"цен|price|€|eur|евро|лв|сума|такса", re.IGNORECASE)


def list_tools() -> list[dict]:
    return [
        {
            "name": "find_price",
            "label": "Търсене в ценова листа",
            "description": "Намира редовете от файл с цени, в които са всички търсени думи",
            "parameters": {
                "required": ["file", "query"],
                "properties": {
                    "file": {"type": "string", "format": "file", "label": "файл с цени (CSV или Excel)"},
                    "query": {"type": "string", "label": "какво търсим"},
                },
            },
        }
    ]


def call_tool(name: str, arguments: dict) -> dict:
    if name != "find_price":
        raise ValueError("няма такава функция")
    rows = (arguments.get("file") or {}).get("rows") or []
    if len(rows) < 2:
        raise ValueError("във файла няма таблица с поне един ред под заглавията")
    head, body = [str(cell).strip() for cell in rows[0]], rows[1:]
    words = re.findall(r"\w+", str(arguments.get("query") or "").lower())
    if not words:
        raise ValueError("кажи какво да търся в листата")
    found = [row for row in body if all(_has(row, word) for word in words)]
    column = next((index for index, title in enumerate(head) if _PRICE.search(title)), None)
    result = {
        "found": len(found),
        "rows": [{title or f"колона {index + 1}": str(row[index]).strip() for index, title in enumerate(head) if index < len(row)} for row in found[:SHOWN]],
    }
    prices = [price for row in found if column is not None and column < len(row) and (price := _price(row[column])) is not None]
    if prices:
        result["prices"] = {"column": head[column], "lowest": min(prices), "average": round(sum(prices) / len(prices), 2), "highest": max(prices)}
    if not found:
        result["message"] = "В листата няма ред с всички тези думи."
    return result


def _has(row: list, word: str) -> bool:
    """Bulgarian endings: „тристаен“ also finds „тристайни“. A number must match whole, so 2 does not find 120."""
    text = " ".join(str(cell) for cell in row).lower()
    if word.isdigit():
        return word in re.findall(r"\d+", text)
    return (word[: max(4, len(word) - 3)] if len(word) > 5 else word) in text


def _price(cell: object) -> float | None:
    text = re.sub(r"[^\d.,]", "", str(cell))
    if re.fullmatch(r"\d{1,3}([.,]\d{3})+", text):
        text = re.sub(r"[.,]", "", text)
    elif "," in text and "." in text:
        text = text.replace("," if text.rfind(".") > text.rfind(",") else ".", "")
    try:
        return float(text.replace(",", "."))
    except ValueError:
        return None
