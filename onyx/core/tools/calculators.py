"""Calculators that recalculate while the person changes a field.

The ready ones run the code that already answers in the chat (car import, loan, purchase, rent), so a number in the card
is the same number the answer gives. A calculator of the person's own is fields and named formulas; the formulas are read
by the safe evaluator, never by eval. A value nobody has given stays empty: the card says what is missing.
"""

from __future__ import annotations

import re
from collections.abc import Callable
from typing import Any

from core.calc import CalcError, format_number, parse_amount, run_calculation
from core.tools.surface_base import DynamicUIError, need_title, read_number, rows_of, safe_text

SHAPE = (
    '{"calculator":"loan_payment|purchase_costs|rent_yield|car_import","values":{"principal":100000}} или свой: '
    '{"title":"Ремонт","fields":[{"id":"area","label":"Площ","unit":"м²","value":80},{"id":"price","label":"Цена на м²","unit":"€"}],'
    '"outputs":[{"label":"Общо","formula":"area * price","unit":"€"}]}; във формула има числа, полета, + - * / ( ) и min, max, sqrt, abs'
)
FIELD_KINDS = ("number", "select", "checkbox")
MAX_FIELDS = 16
_ID = re.compile(r"[A-Za-z_][A-Za-z0-9_]{0,39}")
_FORMULA_WORD = re.compile(r"[A-Za-z_]\w*")
_FUNCTIONS = {"min", "max", "sqrt", "abs"}


def _number(id_: str, label: str, unit: str = "", low: float = 0, high: float = 1e9, step: float = 1, required: bool = True, hint: str = "") -> dict[str, Any]:
    return {"id": id_, "label": label, "kind": "number", "unit": unit, "min": low, "max": high, "step": step, "required": required, "hint": hint}


def _select(id_: str, label: str, options: dict[str, str]) -> dict[str, Any]:
    choices = [{"value": value, "label": name} for value, name in options.items()]
    return {"id": id_, "label": label, "kind": "select", "options": choices, "required": True}


def _check(id_: str, label: str, hint: str = "") -> dict[str, Any]:
    return {"id": id_, "label": label, "kind": "checkbox", "required": False, "hint": hint}


READY: dict[str, dict[str, Any]] = {
    "loan_payment": {
        "title": "Месечна вноска по кредит",
        "words": r"кредит|вноск|ипотек|заем",
        "fields": [
            _number("principal", "Кредит", "€", step=1000),
            _number("annual_rate", "Годишна лихва", "%", high=100, step=0.1),
            _number("months", "Срок", "месеца", low=1, high=1200),
        ],
    },
    "purchase_costs": {
        "title": "Разходи при покупка на имот",
        "words": r"(?:разход|такс|комисион)\w*.*(?:покупк|имот|жилищ|апартамент|къща)|покупк\w* на (?:имот|жилищ|апартамент|къща)",
        "fields": [
            _number("price", "Цена на имота", "€", step=1000),
            _number("commission_percent", "Комисиона", "%", high=100, step=0.1),
            _number("tax_percent", "Местен данък", "%", high=100, step=0.1),
            _number("notary_fee", "Нотариус и вписване", "€", step=10),
        ],
    },
    "rent_yield": {
        "title": "Доходност от наем",
        "words": r"доходност|възвръщаем|наем",
        "fields": [_number("price", "Цена на имота", "€", step=1000), _number("monthly_rent", "Месечен наем", "€", step=10)],
    },
    "car_import": {
        "title": "Внос на автомобил",
        "words": r"\bвнос(?:а|ът|на)?\b|(?:кола|автомобил|джип)\w*.*(?:сащ|америка|коре|япони|герман|швейцари|канада|дубай|оае|англи)",
        "fields": [
            _select(
                "origin",
                "Откъде",
                {
                    "usa": "САЩ", "canada": "Канада", "korea": "Южна Корея", "japan": "Япония", "uae": "ОАЕ", "ch": "Швейцария",
                    "uk": "Великобритания", "eu": "Европейски съюз", "bg": "България",
                },
            ),
            _number("price", "Цена на колата", step=500, low=1),
            _select("currency", "Валута", {"EUR": "евро", "USD": "щатски долари", "CAD": "канадски долари", "GBP": "британски лири", "CHF": "швейцарски франкове", "JPY": "йени", "KRW": "вони", "AED": "дирхами"}),
            _select("buyer", "Купувач", {"private": "частно лице", "company": "фирма"}),
            _check("fta", "Има документ за произход", "За мито 0 %, когато споразумението го позволява"),
            _number("repair", "Ремонт", "€", step=100, required=False),
            _number("parts", "Части", "€", step=100, required=False),
            _number("shipping", "Превоз общо", "€", step=100, required=False, hint="Празно: обичайната цена"),
            _number("vehicle_age_years", "Възраст", "години", high=60, required=False),
        ],
        "start": {"currency": "EUR", "buyer": "private"},
    },
}
# Инструмент от чата → готовият калкулатор за същата сметка.
FROM_TOOL = {"calculate_car_import": "car_import", "loan_payment": "loan_payment", "total_interest": "loan_payment", "purchase_costs": "purchase_costs", "rent_yield": "rent_yield"}


def ready_for(words: str) -> str:
    """Which ready calculator the words ask for, or an empty string."""
    text = (words or "").lower()
    order = ("car_import", "loan_payment", "purchase_costs", "rent_yield")
    return next((name for name in order if re.search(READY[name]["words"], text)), "")


def ready_calculator(name: str, values: dict[str, Any] | None = None, settings: Any | None = None) -> dict[str, Any]:
    return validate_calculator({"calculator": name, "values": values or {}}, settings)


def for_result(tool: str, arguments: dict[str, Any], settings: Any | None = None) -> dict[str, Any] | None:
    """The same calculation as a card filled with the numbers of the question, so the person can change one of them."""
    name = FROM_TOOL.get(str(arguments.get("operation") or "") if tool == "calculate" else tool)
    if not name:
        return None
    known = {field["id"] for field in READY[name]["fields"]}
    # Каквото картата не може да покаже (комби от търг, такси, пробег), остава скрито, за да излиза същото число.
    kept = {key: value for key, value in arguments.items() if key not in {"operation", "unit"} and value not in (None, "")}
    values = {key: value for key, value in kept.items() if key in known}
    fixed = {key: value for key, value in kept.items() if key not in known}
    try:
        return validate_calculator({"calculator": name, "values": values, "fixed": fixed}, settings)
    except DynamicUIError:
        return None


def validate_calculator(payload: dict[str, Any], settings: Any | None = None) -> dict[str, Any]:
    if not isinstance(payload, dict):
        raise DynamicUIError("калкулаторът е обект", SHAPE)
    name = str(payload.get("calculator") or "").strip()
    given = payload.get("values") if isinstance(payload.get("values"), dict) else {}
    if name:
        if name not in READY:
            raise DynamicUIError("непознат калкулатор", SHAPE)
        ready = READY[name]
        fields = [{**field, "value": _start(field, {**ready.get("start", {}), **given})} for field in ready["fields"]]
        spec = {"title": need_title(payload, ready["title"]), "calculator": name, "fields": fields, "outputs": []}
        spec["fixed"] = _fixed(name, payload.get("fixed"))
    else:
        spec = _own(payload, given)
    values = {field["id"]: field["value"] for field in spec["fields"]}
    return {"type": "calculator", "capability": 30, **spec, "result": evaluate(spec, values, settings)}


def _fixed(name: str, given: Any) -> dict[str, Any]:
    from core.tools.registry import IMPORT_ARGUMENTS

    if name != "car_import" or not isinstance(given, dict):
        return {}
    return {
        key: value
        for key, value in given.items()
        if (key in IMPORT_ARGUMENTS and isinstance(value, (str, int, float, bool)) and len(str(value)) <= 60) or (key == "cost_currencies" and isinstance(value, dict))
    }


def _start(field: dict[str, Any], given: dict[str, Any]) -> Any:
    raw = given.get(field["id"], field.get("value"))
    if field["kind"] == "checkbox":
        return raw is True or str(raw).strip().lower() in {"true", "1", "да"}
    if raw in (None, ""):
        return ""
    if field["kind"] == "select":
        return _option(field, raw)
    found = read_number(raw)
    if found is None:
        raise DynamicUIError(f"„{field['label']}“ не е число", SHAPE)
    return int(found[0]) if found[0].is_integer() else found[0]


def _option(field: dict[str, Any], raw: Any) -> str:
    from core.car_import import ORIGIN_ALIASES

    text = str(raw).strip()
    values = {option["value"] for option in field["options"]}
    if text in values:
        return text
    named = next((option["value"] for option in field["options"] if option["label"].lower() == text.lower()), None)
    known = named or (ORIGIN_ALIASES.get(text.lower()) if field["id"] == "origin" else None) or (text.upper() if text.upper() in values else None)
    if known is None:
        raise DynamicUIError(f"„{field['label']}“ няма такъв избор", SHAPE)
    return known


def _own(payload: dict[str, Any], given: dict[str, Any]) -> dict[str, Any]:
    fields_in = rows_of(payload.get("fields"), "липсват полетата на калкулатора", SHAPE)
    outputs_in = rows_of(payload.get("outputs") or payload.get("formulas"), "липсва какво да се смята", SHAPE)
    if len(fields_in) > MAX_FIELDS or len(outputs_in) > MAX_FIELDS:
        raise DynamicUIError(f"калкулаторът е до {MAX_FIELDS} полета", SHAPE)
    fields, seen = [], set()
    for field in fields_in:
        if not isinstance(field, dict):
            raise DynamicUIError("всяко поле е обект", SHAPE)
        cleaned = _own_field(field)
        if cleaned["id"] in seen or cleaned["id"] in _FUNCTIONS:
            raise DynamicUIError("всяко поле има свое име", SHAPE)
        seen.add(cleaned["id"])
        cleaned["value"] = _start(cleaned, {**{cleaned["id"]: field.get("value", field.get("default"))}, **given})
        fields.append(cleaned)
    outputs = []
    for index, output in enumerate(outputs_in):
        if not isinstance(output, dict) or not output.get("formula"):
            raise DynamicUIError("всеки резултат има формула", SHAPE)
        formula = safe_text(output["formula"], 300)
        unknown = set(_FORMULA_WORD.findall(formula)) - seen - _FUNCTIONS
        if unknown:
            raise DynamicUIError(f"във формулата има непознати имена: {', '.join(sorted(unknown))}", SHAPE)
        outputs.append({"label": safe_text(output.get("label"), 80) or f"Резултат {index + 1}", "formula": formula, "unit": safe_text(output.get("unit"), 12)})
    return {"title": need_title(payload, "Калкулатор"), "calculator": "", "fields": fields, "outputs": outputs, "fixed": {}}


def _own_field(field: dict[str, Any]) -> dict[str, Any]:
    id_ = safe_text(field.get("id"), 40)
    if not _ID.fullmatch(id_):
        raise DynamicUIError("името на полето е с латински букви, например area", SHAPE)
    label = safe_text(field.get("label"), 80)
    if not label:
        raise DynamicUIError("всяко поле има надпис", SHAPE)
    kind = str(field.get("kind") or "number")
    if kind not in FIELD_KINDS:
        raise DynamicUIError("полето е число, избор или отметка", SHAPE)
    if kind == "checkbox":
        return _check(id_, label)
    if kind == "select":
        options = {}
        for option in rows_of(field.get("options"), "изборът има възможности", SHAPE)[:20]:
            value = option.get("value") if isinstance(option, dict) else option
            if read_number(value) is None:
                raise DynamicUIError("във формула влизат само избори с число", SHAPE)
            options[str(value)] = safe_text(option.get("label") if isinstance(option, dict) else option, 60) or str(value)
        return _select(id_, label, options)
    low, high = read_number(field.get("min")), read_number(field.get("max"))
    step = read_number(field.get("step"))
    if low and high and low[0] > high[0]:
        raise DynamicUIError(f"границите на „{label}“ са разменени", SHAPE)
    return _number(
        id_, label, safe_text(field.get("unit"), 12), low[0] if low else -1e12, high[0] if high else 1e12, step[0] if step and step[0] > 0 else 1
    )


# --------------------------------------------------------------------------- the calculation


def evaluate(spec: dict[str, Any], values: dict[str, Any], settings: Any | None = None) -> dict[str, Any]:
    """The rows and the total for these values; or, without a total, which fields are empty or wrong."""
    clean: dict[str, Any] = {}
    errors: dict[str, str] = {}
    absent: list[str] = []
    for field in spec["fields"]:
        raw = values.get(field["id"])
        if field["kind"] == "checkbox":
            clean[field["id"]] = raw is True
            continue
        if raw in (None, ""):
            if field.get("required"):
                absent.append(field["label"])
            continue
        if field["kind"] == "select":
            if str(raw) not in {option["value"] for option in field["options"]}:
                errors[field["id"]] = "избери от списъка"
                continue
            clean[field["id"]] = str(raw)
            continue
        found = read_number(raw)
        if found is None:
            errors[field["id"]] = "въведи число"
        elif not field["min"] <= found[0] <= field["max"]:
            low, high = (format_number(parse_amount(bound), 2).removesuffix(",00") for bound in (abs(field["min"]), field["max"]))
            errors[field["id"]] = f"между {'-' if field['min'] < 0 else ''}{low} и {high}"
        else:
            clean[field["id"]] = found[0]
    if errors or absent:
        return {"ok": False, "missing": absent, "errors": errors, "lines": [], "total": None, "note": ""}
    try:
        run: Callable[..., dict[str, Any]] = {"car_import": _car, "": _formulas}.get(spec["calculator"], _formula)
        return {"ok": True, "missing": [], "errors": {}, **run(spec, clean, settings)}
    except (CalcError, ValueError) as exc:
        return {"ok": False, "missing": [], "errors": {"": str(exc)}, "lines": [], "total": None, "note": ""}


def _formula(spec: dict[str, Any], values: dict[str, Any], _settings: Any | None) -> dict[str, Any]:
    done = run_calculation(spec["calculator"], values)
    lines = [{"label": label, "text": text, "note": ""} for label, _colon, text in (line.partition(": ") for line in done["lines"])]
    return {"lines": lines, "total": {"label": done["title"], "text": done["total_text"], "value": float(done["total"])}, "note": ""}


def _car(spec: dict[str, Any], values: dict[str, Any], settings: Any | None) -> dict[str, Any]:
    from core.tools.registry import import_cost

    given = {key: value for key, value in values.items() if value is not False}
    cost = import_cost({**spec.get("fixed", {}), **given}, settings)
    rows = [row for row in cost["breakdown"] if row["key"] != "total" and (row["eur"] or row["key"] in {"duty", "vat"})]
    lines = [
        {"label": row["label"], "text": _euro(row["eur"]), "note": f"{row['note']}{' (ориентировъчно)' if row['estimate'] and row['note'] else ''}"} for row in rows
    ]
    total = cost["turnkey_total"]
    return {"lines": lines, "total": {"label": "Общо до регистрация", "text": _euro(total), "value": float(total)}, "note": " ".join(cost.get("warnings") or [])[:600]}


def _formulas(spec: dict[str, Any], values: dict[str, Any], _settings: Any | None) -> dict[str, Any]:
    from core.tools.coding import CodingError, compute_math

    names = {key: float(value) for key, value in values.items()}
    lines = []
    for output in spec["outputs"]:
        try:
            value = compute_math(output["formula"], names)["value"]
        except CodingError as exc:
            zero = "zero" in str(exc) or "division" in str(exc)
            raise CalcError("дели се на нула" if zero else "формулата не може да се сметне с тези числа") from exc
        lines.append({"label": output["label"], "text": _shown(value, output["unit"]), "note": "", "value": round(float(value), 6)})
    last = lines[-1]
    return {"lines": lines, "total": {"label": last["label"], "text": last["text"], "value": last["value"]}, "note": ""}


def _shown(value: float, unit: str) -> str:
    amount = parse_amount(round(float(value), 2))
    places = 2 if unit in {"€", "лв.", "$"} or amount != amount.to_integral_value() else 0
    return format_number(amount, places, unit)


def _euro(value: Any) -> str:
    return format_number(parse_amount(value), 2, "€")
