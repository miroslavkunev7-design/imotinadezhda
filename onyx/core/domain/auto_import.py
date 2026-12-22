"""Deterministic Bulgarian car-import cost model and listing parser."""

from __future__ import annotations

import re
from typing import Any
from urllib.parse import urlparse

import httpx
from bs4 import BeautifulSoup

from core.tools.ssrf import SSRFError, assert_safe_url

LISTING_HOSTS = {
    "mobile.bg": "mobile.bg",
    "www.mobile.bg": "mobile.bg",
    "mobile.de": "mobile.de",
    "www.mobile.de": "mobile.de",
    "autoscout24.com": "autoscout24",
    "www.autoscout24.com": "autoscout24",
    "autoscout24.de": "autoscout24",
    "copart.com": "copart",
    "www.copart.com": "copart",
    "iaai.com": "iaai",
    "www.iaai.com": "iaai",
    "encar.com": "encar",
    "www.encar.com": "encar",
    "manheim.com": "manheim",
    "www.manheim.com": "manheim",
    "autowini.com": "autowini",
    "www.autowini.com": "autowini",
    "bca.com": "bca",
    "www.bca.com": "bca",
    "openlane.eu": "openlane",
    "www.openlane.eu": "openlane",
    "autoscout24.ch": "autoscout24.ch",
    "www.autoscout24.ch": "autoscout24.ch",
    "cars.bg": "cars.bg",
    "www.cars.bg": "cars.bg",
}

# Local documented fee schedule used by tests. Amounts are EUR unless noted.
USA_SHIPPING = 1450.0
USA_INLAND = 280.0
USA_BROKER = 180.0
KOREA_SHIPPING = 1250.0
KOREA_INLAND = 220.0
EU_TRANSPORT = 650.0
CH_SHIPPING = 420.0
BG_VAT = 0.20
IMPORT_DUTY = 0.10


def usa_auction_fee(price: float, house: str = "copart") -> float:
    hammer = max(0.0, float(price))
    if house == "iaai":
        if hammer < 1000:
            return 125.0
        if hammer < 4000:
            return 225.0
        if hammer < 8000:
            return 350.0
        return round(hammer * 0.06, 2)
    if hammer < 1000:
        return 100.0
    if hammer < 5000:
        return 250.0
    if hammer < 10000:
        return 400.0
    return round(min(hammer * 0.075, 900.0), 2)


def calculate_car_import_cost(
    origin: str,
    price: float,
    *,
    auction_house: str = "copart",
    fta: bool = False,
    eur1: bool = False,
    margin_scheme: bool = False,
    purchase_price: float | None = None,
    sale_price: float | None = None,
    currency: str = "EUR",
) -> dict[str, Any]:
    origin_key = (origin or "").strip().lower()
    amount = float(price)
    if origin_key == "usa":
        auction = usa_auction_fee(amount, auction_house)
        shipping = USA_SHIPPING
        inland = USA_INLAND
        broker = USA_BROKER
        cif = amount + auction + shipping
        duty = round(cif * IMPORT_DUTY, 2)
        vat_base = cif + duty + inland + broker
        vat = round(vat_base * BG_VAT, 2)
        total = round(cif + duty + inland + broker + vat, 2)
        return {
            "origin": "usa",
            "currency": currency,
            "price": amount,
            "auction_house": auction_house,
            "auction_fee": auction,
            "shipping": shipping,
            "inland": inland,
            "broker": broker,
            "cif": round(cif, 2),
            "duty_rate": IMPORT_DUTY,
            "duty": duty,
            "vat_rate": BG_VAT,
            "vat": vat,
            "total": total,
        }
    if origin_key == "korea":
        shipping = KOREA_SHIPPING
        inland = KOREA_INLAND
        cif = amount + shipping
        duty_rate = 0.0 if fta else IMPORT_DUTY
        duty = round(cif * duty_rate, 2)
        vat = round((cif + duty + inland) * BG_VAT, 2)
        total = round(cif + duty + inland + vat, 2)
        return {
            "origin": "korea",
            "currency": currency,
            "price": amount,
            "fta": fta,
            "shipping": shipping,
            "inland": inland,
            "cif": round(cif, 2),
            "duty_rate": duty_rate,
            "duty": duty,
            "vat_rate": BG_VAT,
            "vat": vat,
            "total": total,
        }
    if origin_key == "eu":
        transport = EU_TRANSPORT
        buy = float(purchase_price if purchase_price is not None else amount)
        sell = float(sale_price if sale_price is not None else amount)
        if margin_scheme:
            margin = max(0.0, sell - buy)
            vat = round(margin * BG_VAT, 2)
            duty = 0.0
            total = round(buy + transport + vat, 2)
        else:
            vat = round((buy + transport) * BG_VAT, 2)
            duty = 0.0
            total = round(buy + transport + vat, 2)
            margin = 0.0
        return {
            "origin": "eu",
            "currency": currency,
            "price": buy,
            "sale_price": sell,
            "margin_scheme": margin_scheme,
            "margin": round(margin, 2),
            "transport": transport,
            "duty_rate": 0.0,
            "duty": duty,
            "vat_rate": BG_VAT,
            "vat": vat,
            "total": total,
            "note": "EU вътрешен трансфер; §25a облага само маржа.",
        }
    if origin_key in {"ch", "switzerland"}:
        shipping = CH_SHIPPING
        cif = amount + shipping
        duty_rate = 0.0 if eur1 else IMPORT_DUTY
        duty = round(cif * duty_rate, 2)
        vat = round((cif + duty) * BG_VAT, 2)
        total = round(cif + duty + vat, 2)
        return {
            "origin": "ch",
            "currency": currency,
            "price": amount,
            "eur1": eur1,
            "shipping": shipping,
            "cif": round(cif, 2),
            "duty_rate": duty_rate,
            "duty": duty,
            "vat_rate": BG_VAT,
            "vat": vat,
            "total": total,
        }
    raise ValueError("поддържат се usa, korea, eu и ch")


def detect_listing_source(url: str) -> str | None:
    host = (urlparse(url).hostname or "").lower()
    return LISTING_HOSTS.get(host)


def parse_listing_html(url: str, html: str) -> dict[str, Any]:
    source = detect_listing_source(url) or "unknown"
    soup = BeautifulSoup(html or "", "lxml")
    text = soup.get_text(" ", strip=True)
    title = (soup.title.get_text(" ", strip=True) if soup.title else "") or ""
    price, currency = _extract_price(text)
    year = _extract_year(text)
    mileage = _extract_mileage(text)
    fuel = _extract_fuel(text)
    damage = _extract_damage(text)
    make, model = _extract_make_model(title or text)
    country = {
        "mobile.bg": "BG",
        "mobile.de": "DE",
        "autoscout24": "EU",
        "copart": "US",
        "iaai": "US",
        "encar": "KR",
        "manheim": "US",
        "autowini": "KR",
        "bca": "EU",
        "openlane": "EU",
        "autoscout24.ch": "CH",
        "cars.bg": "BG",
    }.get(source)
    return {
        "ok": True,
        "url": url,
        "source": source,
        "make": make,
        "model": model,
        "year": year,
        "price": price,
        "currency": currency,
        "country": country,
        "mileage": mileage,
        "fuel": fuel,
        "damage": damage,
        "title": title,
    }


def analyze_listing(url: str, html: str | None = None, fetcher: Any | None = None) -> dict[str, Any]:
    source = detect_listing_source(url)
    if not source:
        return {"ok": False, "url": url, "error": "URL не е от поддържан автомобилен сайт"}
    page = html
    if page is None:
        try:
            assert_safe_url(url)
            getter = fetcher or _fetch
            page = getter(url)
        except (SSRFError, httpx.HTTPError, OSError) as exc:
            return {
                "ok": False,
                "url": url,
                "source": source,
                "error": f"обявата не можа да се извлече: {exc}",
            }
    parsed = parse_listing_html(url, page or "")
    origin = {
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
        "mobile.bg": "eu",
        "cars.bg": "eu",
    }.get(source)
    if origin and parsed.get("price"):
        house = "iaai" if source == "iaai" else "copart"
        parsed["import_cost"] = calculate_car_import_cost(origin, float(parsed["price"]), auction_house=house)
    return parsed


def listing_context(parsed: dict[str, Any]) -> str:
    if not parsed:
        return ""
    return "Структуриран анализ на автомобилна обява/внос:\n" + str(parsed)


def _fetch(url: str) -> str:
    with httpx.Client(timeout=12.0, follow_redirects=True) as client:
        response = client.get(url, headers={"User-Agent": "OnyxLocal/7.3"})
        response.raise_for_status()
        return response.text


def _extract_price(text: str) -> tuple[float | None, str | None]:
    match = re.search(r"(\d[\d\s.,]{2,})\s*(EUR|€|USD|\$|BGN|лв|KRW|CHF)", text, re.IGNORECASE)
    if not match:
        return None, None
    raw = match.group(1).replace(" ", "").replace(",", "")
    try:
        value = float(raw)
    except ValueError:
        return None, None
    currency = match.group(2).upper().replace("€", "EUR").replace("$", "USD").replace("ЛВ", "BGN")
    return value, currency


def _extract_year(text: str) -> int | None:
    match = re.search(r"\b(19[9]\d|20[0-2]\d)\b", text)
    return int(match.group(1)) if match else None


def _extract_mileage(text: str) -> int | None:
    match = re.search(r"(\d[\d\s.]{2,})\s*(km|км)", text, re.IGNORECASE)
    if not match:
        return None
    digits = re.sub(r"[^\d]", "", match.group(1))
    return int(digits) if digits else None


def _extract_fuel(text: str) -> str | None:
    lowered = text.lower()
    for fuel in ("diesel", "petrol", "hybrid", "electric", "дизел", "бензин", "хибрид", "електро"):
        if fuel in lowered:
            return fuel
    return None


def _extract_damage(text: str) -> str | None:
    match = re.search(r"(damage|щета|primary damage)[:\s]+([A-Za-zА-Яа-я ]{3,40})", text, re.IGNORECASE)
    return match.group(2).strip() if match else None


def _extract_make_model(text: str) -> tuple[str | None, str | None]:
    match = re.search(r"\b([A-Z][A-Za-z]+)\s+([A-Z0-9][A-Za-z0-9\-]+)", text)
    if not match:
        return None, None
    return match.group(1), match.group(2)
