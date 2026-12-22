"""Worldwide turnkey car import wrapper around Stage 13 formulas."""

from __future__ import annotations

from typing import Any

from core.domain.auto_import import BG_VAT, IMPORT_DUTY, calculate_car_import_cost

ORIGIN_ALIASES = {
    "usa": "usa",
    "us": "usa",
    "korea": "korea",
    "kr": "korea",
    "eu": "eu",
    "de": "eu",
    "germany": "eu",
    "ch": "ch",
    "switzerland": "ch",
    "ca": "canada",
    "canada": "canada",
    "uae": "uae",
    "dubai": "uae",
    "jp": "japan",
    "japan": "japan",
    "uk": "uk",
    "gb": "uk",
    "bg": "bg",
}

PLATFORM_ORIGIN = {
    "copart": "usa",
    "iaai": "usa",
    "manheim": "usa",
    "encar": "korea",
    "autowini": "korea",
    "mobile.de": "eu",
    "autoscout24": "eu",
    "bca": "eu",
    "openlane": "eu",
    "autoscout24.ch": "ch",
    "mobile.bg": "bg",
    "cars.bg": "bg",
}

PORT = 160.0
BROKER = 180.0
TECHNOTEST = 90.0
KAT = 120.0
ECO = 70.0
LAND = {
    "usa": 1450.0,
    "korea": 1250.0,
    "eu": 650.0,
    "ch": 420.0,
    "canada": 1550.0,
    "uae": 980.0,
    "japan": 1680.0,
    "uk": 520.0,
    "bg": 80.0,
}


def normalize_origin(origin: str) -> str:
    key = (origin or "").strip().lower()
    if key not in ORIGIN_ALIASES:
        raise ValueError("неподдържан произход")
    return ORIGIN_ALIASES[key]


def calculate_turnkey_import(
    origin: str,
    price: float,
    *,
    repair: float = 0.0,
    fta: bool = False,
    eur1: bool = False,
    margin_scheme: bool = False,
    platform: str | None = None,
) -> dict[str, Any]:
    if platform and platform in PLATFORM_ORIGIN:
        origin = PLATFORM_ORIGIN[platform]
    resolved = normalize_origin(origin)
    amount = float(price)
    repair_cost = max(0.0, float(repair))
    if resolved in {"usa", "korea", "eu", "ch"}:
        base = calculate_car_import_cost(
            resolved,
            amount,
            fta=fta,
            eur1=eur1,
            margin_scheme=margin_scheme,
        )
    else:
        shipping = LAND[resolved]
        intra = resolved == "bg"
        cif = amount + shipping
        duty = 0.0 if intra else round(cif * IMPORT_DUTY, 2)
        vat = round((cif + duty) * BG_VAT, 2)
        base = {
            "origin": resolved,
            "price": amount,
            "shipping": shipping,
            "cif": round(cif, 2),
            "duty_rate": 0.0 if intra else IMPORT_DUTY,
            "duty": duty,
            "vat_rate": BG_VAT,
            "vat": vat,
            "total": round(cif + duty + vat, 2),
        }
    extras = PORT + BROKER + TECHNOTEST + KAT + ECO + repair_cost
    total = round(float(base["total"]) + extras, 2)
    return {
        **base,
        "origin": resolved,
        "platform": platform,
        "port": PORT,
        "broker": BROKER,
        "technotest": TECHNOTEST,
        "kat": KAT,
        "eco": ECO,
        "repair": repair_cost,
        "turnkey_total": total,
    }
