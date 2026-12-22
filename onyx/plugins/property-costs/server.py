"""A Model Context Protocol server over stdin and stdout: the costs of buying a property in Bulgaria."""

from __future__ import annotations

import json
import re
import sys
from decimal import ROUND_HALF_UP, Decimal

RATE = Decimal("1.95583")
# Тарифата за нотариалните такси: до тази сума в лева, основа в лева, процент върху горницата над предишния праг.
STEPS = (
    (100, "30", "0"), (1_000, "30", "1.5"), (10_000, "43.50", "1.3"), (50_000, "160.50", "0.8"),
    (100_000, "480.50", "0.5"), (500_000, "730.50", "0.2"), (None, "1530.50", "0.1"),
)
MOST = Decimal(6000)
TOOL = {
    "name": "purchase_costs",
    "description": "Нотариална такса, вписване и местен данък в евро. Процента на местния данък го определя общината: питай човека, не го измисляй",
    "inputSchema": {
        "type": "object",
        "required": ["price_eur", "local_tax_percent"],
        "properties": {
            "price_eur": {"type": "number", "label": "цена на имота в евро"},
            "local_tax_percent": {"type": "number", "label": "процент на местния данък в общината (от 0,1 до 3)"},
            "tax_value_eur": {"type": "number", "label": "данъчна оценка в евро"},
        },
    },
}


def notary_fee(value_eur: Decimal) -> Decimal:
    value, below = value_eur * RATE, Decimal(0)
    for top, base, percent in STEPS:
        if top is None or value <= top:
            return min(Decimal(base) + (value - below) * Decimal(percent) / 100, MOST) / RATE
        below = Decimal(top)
    raise AssertionError


def number(arguments: dict, name: str) -> Decimal | None:
    given = arguments.get(name)
    raw = str(given if given is not None else "").replace("\u00a0", "").replace(" ", "").rstrip("€%")
    if not raw:
        return None
    grouped = re.fullmatch(r"(\d{1,3}(?:[.,]\d{3})+)([.,]\d{1,2})?", raw)
    if grouped and isinstance(given, str) and name.endswith("_eur"):
        # „100.000“, written by hand, is a hundred thousand and not a hundred.
        raw = re.sub(r"[.,]", "", grouped[1]) + (grouped[2] or "")
    raw = raw.replace(",", ".")
    try:
        value = Decimal(raw)
    except ArithmeticError:
        raise ValueError("сумата не може да се прочете като число") from None
    if not value.is_finite() or value <= 0 or value > 10**9:
        raise ValueError("сумата трябва да е положително число")
    return value


def purchase_costs(arguments: dict) -> dict:
    price, percent, rated = (number(arguments, name) for name in ("price_eur", "local_tax_percent", "tax_value_eur"))
    if price is None:
        raise ValueError("кажи цената на имота в евро")
    if percent is None or not Decimal("0.1") <= percent <= 3:
        raise ValueError("кажи процента на местния данък в общината: той е между 0,1 и 3 на сто и се определя от общинския съвет")
    base = max(price, rated or price)
    fee = notary_fee(base)
    parts = {"нотариална такса": fee, "ДДС върху нея (20%)": fee / 5, "вписване (0,1%)": base / 1000, f"местен данък ({percent}%)": base * percent / 100}
    rounded = {name: value.quantize(Decimal("0.01"), ROUND_HALF_UP) for name, value in parts.items()}
    return {
        "costs_eur": {name: float(value) for name, value in rounded.items()},
        "total_eur": float(sum(rounded.values())),
        "base_eur": float(base),
        "note": "По Тарифата за нотариалните такси, превърната по 1,95583 лв. за евро, върху по-високата от цената и данъчната оценка. "
        "Без изготвяне на акта, преписи и комисиона. Точната сума я казва нотариусът.",
    }


def answer(message: dict) -> dict | None:
    if "id" not in message:
        return None
    method, params = message.get("method"), message.get("params") or {}
    if method == "initialize":
        result = {"protocolVersion": params.get("protocolVersion") or "2025-06-18", "capabilities": {"tools": {}}, "serverInfo": {"name": "property-costs", "version": "1.0.0"}}
    elif method == "tools/list":
        result = {"tools": [TOOL]}
    elif method == "tools/call" and params.get("name") == TOOL["name"]:
        try:
            found = purchase_costs(params.get("arguments") or {})
            result = {"content": [{"type": "text", "text": json.dumps(found, ensure_ascii=False)}], "structuredContent": found}
        except ValueError as error:
            result = {"content": [{"type": "text", "text": str(error)}], "isError": True}
    else:
        return {"jsonrpc": "2.0", "id": message["id"], "error": {"code": -32601, "message": "няма такава заявка"}}
    return {"jsonrpc": "2.0", "id": message["id"], "result": result}


def main() -> None:
    sys.stdin.reconfigure(encoding="utf-8")
    sys.stdout.reconfigure(encoding="utf-8")
    for line in sys.stdin:
        if line.strip() and (reply := answer(json.loads(line))) is not None:
            print(json.dumps(reply, ensure_ascii=False), flush=True)


if __name__ == "__main__":
    main()
