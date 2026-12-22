"""Currency conversion to EUR with the ECB daily reference rates.

``get_rates`` may do one bounded (<= 5 s) synchronous download every 12 hours.
It is meant for worker threads (``asyncio.to_thread``). When it is called on a
running event loop it never waits for the network: it returns the rates it
already has and refreshes in a background thread.
"""

from __future__ import annotations

import asyncio
import json
import logging
import os
import re
import tempfile
import threading
import time
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from datetime import date, timedelta
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation
from pathlib import Path
from typing import Any

log = logging.getLogger("onyx.fx")

ECB_DAILY_URL = "https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml"
REFRESH_SECONDS = 12 * 3600
REFRESH_TIMEOUT_S = 5.0
MAX_BODY = 64 * 1024

BGN_PER_EUR = Decimal("1.95583")
AED_PER_USD = Decimal("3.6725")
CENT = Decimal("0.01")

# Units of the currency for 1 EUR.
SNAPSHOT_DATE = "2026-12-21"
SNAPSHOT_RATES = {
    "USD": Decimal("1.0707"),
    "JPY": Decimal("173.05"),
    "GBP": Decimal("0.83743"),
    "CHF": Decimal("0.9277"),
    "CAD": Decimal("1.5431"),
    "KRW": Decimal("1427.52"),
    # Seen in EU listings; a new ECB file is accepted without them.
    "PLN": Decimal("4.4253"),
    "CZK": Decimal("24.491"),
    "HUF": Decimal("365.40"),
    "RON": Decimal("5.3488"),
    "SEK": Decimal("11.2465"),
    "DKK": Decimal("7.4757"),
    "NOK": Decimal("10.6535"),
}
REQUIRED = ("USD", "JPY", "GBP", "CHF", "CAD", "KRW")
SUPPORTED = ("EUR", "BGN", "AED", *SNAPSHOT_RATES)

_SOURCES = {"BGN": "фиксиран курс", "AED": "ЕЦБ и фиксирания курс на дирхама към долара", "EUR": "без превалутиране"}

# Keys are upper case and without spaces. The value is (ISO code, multiplier).
_ALIASES: dict[str, tuple[str, int]] = {
    **{code: (code, 1) for code in SUPPORTED},
    "€": ("EUR", 1), "EURO": ("EUR", 1), "EUROS": ("EUR", 1), "ЕВРО": ("EUR", 1),
    "ЛВ": ("BGN", 1), "ЛВ.": ("BGN", 1), "ЛЕВ": ("BGN", 1), "ЛЕВА": ("BGN", 1),
    "$": ("USD", 1), "US$": ("USD", 1), "USD$": ("USD", 1), "ДОЛАР": ("USD", 1), "ДОЛАРА": ("USD", 1),
    "£": ("GBP", 1),
    "FR": ("CHF", 1), "FR.": ("CHF", 1), "SFR": ("CHF", 1), "SFR.": ("CHF", 1),
    "C$": ("CAD", 1), "CA$": ("CAD", 1), "CAD$": ("CAD", 1),
    "¥": ("JPY", 1), "￥": ("JPY", 1), "JP¥": ("JPY", 1), "円": ("JPY", 1),
    "₩": ("KRW", 1), "원": ("KRW", 1), "만원": ("KRW", 10_000),
    "DH": ("AED", 1), "DHS": ("AED", 1), "DHS.": ("AED", 1), "د.إ": ("AED", 1),
}


def currency_unit(raw: str | None) -> tuple[str, int]:
    """Return (ISO code, multiplier); the multiplier is 10 000 for the Korean "man won"."""
    key = re.sub(r"\s+", "", str(raw or "")).upper()
    found = _ALIASES.get(key)
    if found is None:
        shown = str(raw or "").strip()[:20] or "липсва"
        raise ValueError(f"непозната валута: {shown}. Поддържат се {', '.join(SUPPORTED)}")
    return found


def normalize_currency(raw: str | None) -> str:
    return currency_unit(raw)[0]


MAX_AMOUNT = Decimal("1e13")  # цените във вони и йени са големи числа


def to_decimal(value: Any, name: str = "сумата") -> Decimal:
    """Exact decimal from a number; NaN, infinity and non-numbers raise ValueError."""
    if value is None or isinstance(value, bool):
        raise ValueError(f"{name} трябва да е число")
    try:
        number = Decimal(str(value).strip())
    except InvalidOperation as exc:
        raise ValueError(f"{name} трябва да е число") from exc
    if not number.is_finite():
        raise ValueError(f"{name} трябва да е число")
    if abs(number) > MAX_AMOUNT:
        raise ValueError(f"{name} е твърде голяма")
    return number


def cents(value: Decimal) -> Decimal:
    return value.quantize(CENT, rounding=ROUND_HALF_UP)


def bg_date(iso: str) -> str:
    return f"{iso[8:10]}.{iso[5:7]}.{iso[:4]}"


def format_amount(value: Any, currency: str = "EUR", *, decimals: int | None = None) -> str:
    """18500 -> "18 500 €"; cents are shown only when there are any, unless ``decimals`` is set."""
    number = cents(to_decimal(value))
    places = decimals if decimals is not None else (0 if number == number.to_integral_value() else 2)
    text = f"{number:,.{places}f}".replace(",", " ").replace(".", ",")
    unit = {"EUR": "€", "BGN": "лв.", "": ""}.get(currency, currency)
    return f"{text} {unit}".rstrip()


@dataclass(frozen=True)
class Conversion:
    amount: Decimal
    currency: str
    eur: Decimal
    rate: Decimal
    date: str
    source: str
    text: str

    def as_dict(self) -> dict[str, Any]:
        return {
            "amount": float(self.amount),
            "currency": self.currency,
            "eur": float(self.eur),
            "rate": float(self.rate),
            "date": self.date,
            "source": self.source,
            "text": self.text,
        }


@dataclass(frozen=True)
class FxTable:
    rates: Mapping[str, Decimal]
    date: str
    kind: str  # "live", "cache" or "snapshot"

    def rate(self, currency: str) -> Decimal:
        """Units of ``currency`` for 1 EUR."""
        code = normalize_currency(currency)
        if code == "EUR":
            return Decimal(1)
        if code == "BGN":
            return BGN_PER_EUR
        if code == "AED":
            return self.rates["USD"] * AED_PER_USD
        if code not in self.rates:
            raise ValueError(f"няма курс за {code}")
        return self.rates[code]

    def info(self, currency: str) -> dict[str, Any]:
        code = normalize_currency(currency)
        source = _SOURCES.get(code, "ЕЦБ")
        if code == "EUR":
            text = "сумата е в евро"
        elif code == "BGN":
            text = "по фиксирания курс 1 € = 1,95583 лв."
        else:
            text = f"по курс на ЕЦБ от {bg_date(self.date)}"
            if code == "AED":
                text += " и фиксирания курс 1 USD = 3,6725 AED"
        return {"currency": code, "rate": float(self.rate(code)), "date": self.date, "source": source, "text": text}

    def to_eur(self, amount: Any, currency: str) -> Conversion:
        code, unit = currency_unit(currency)
        original = to_decimal(amount) * unit
        rate = self.rate(code)
        info = self.info(code)
        return Conversion(original, code, cents(original / rate), rate, self.date, info["source"], info["text"])

    def from_eur(self, amount: Any, currency: str) -> Decimal:
        code, unit = currency_unit(currency)
        return cents(to_decimal(amount) * self.rate(code) / unit)


SNAPSHOT = FxTable(SNAPSHOT_RATES, SNAPSHOT_DATE, "snapshot")

_refresh_lock = threading.Lock()
_attempts: dict[str, float] = {}
_fetched: dict[str, FxTable] = {}


def get_rates(
    settings: Any | None = None,
    *,
    fetcher: Callable[[], str] | None = None,
    now: float | None = None,
) -> FxTable:
    """Newest known rates; never raises.

    With ``settings.onyx_fx_live`` the ECB file is asked at most once per 12 h,
    failed attempts included. Without ``settings`` no network is used at all.
    """
    path = _cache_path(settings)
    moment = time.time() if now is None else now
    if settings is not None and getattr(settings, "onyx_fx_live", False):
        _, fetched_at = _read_cache(path)
        last = max(fetched_at, _attempts.get(str(path), 0.0))
        # A last attempt in the future means the clock was moved back.
        if not 0 <= moment - last < REFRESH_SECONDS:
            _attempts[str(path)] = moment
            if _on_event_loop():
                threading.Thread(
                    target=refresh_rates, args=(settings,), kwargs={"fetcher": fetcher, "now": moment}, daemon=True
                ).start()
            else:
                return refresh_rates(settings, fetcher=fetcher, now=moment)
    return _known(path)


def refresh_rates(
    settings: Any,
    *,
    fetcher: Callable[[], str] | None = None,
    now: float | None = None,
) -> FxTable:
    """Download now. Synchronous, waits at most 5 s, never raises: call it from a thread."""
    path = _cache_path(settings)
    if not _refresh_lock.acquire(blocking=False):
        return _known(path)
    try:
        moment = time.time() if now is None else now
        _attempts[str(path)] = moment
        table = parse_ecb(_bounded(fetcher or _download))
        _fetched[str(path)] = table
        _write_cache(path, table, moment)
        return _known(path)
    except Exception as exc:  # noqa: BLE001 - old rates are always better than a failed answer
        log.warning("курсовете на ЕЦБ не са обновени: %s", exc)
        return _known(path)
    finally:
        _refresh_lock.release()


def convert_to_eur(amount: Any, currency: str, rates: FxTable | None = None, settings: Any | None = None) -> dict[str, Any]:
    """{amount, currency, eur, rate, date, source, text}; ``rate`` is units for 1 EUR."""
    return (rates or get_rates(settings)).to_eur(amount, currency).as_dict()


def parse_ecb(body: str) -> FxTable:
    """Read the ECB file with a strict pattern, so no XML entity is ever expanded."""
    text = body[:MAX_BODY]
    day = re.search(r"<Cube\s+time=['\"](\d{4}-\d{2}-\d{2})['\"]\s*>", text)
    if not day:
        raise ValueError("липсва дата в отговора на ЕЦБ")
    pairs = re.findall(r"<Cube\s+currency=['\"]([A-Z]{3})['\"]\s+rate=['\"](\d{1,7}(?:\.\d{1,8})?)['\"]\s*/>", text)
    return _checked(day.group(1), dict(pairs), "live")


def _checked(day: str, raw: Mapping[str, Any], kind: str) -> FxTable:
    """Accept a table only if it is complete, dated sensibly and close to the built-in rates."""
    when = date.fromisoformat(day)
    if not date.fromisoformat(SNAPSHOT_DATE) <= when <= date.today() + timedelta(days=1):
        raise ValueError(f"неправдоподобна дата на курса: {day}")
    rates: dict[str, Decimal] = {}
    for code, known in SNAPSHOT_RATES.items():
        if code not in raw and code not in REQUIRED:
            continue
        value = to_decimal(raw.get(code), f"курсът за {code}")
        if not known / 2 < value < known * 2:
            raise ValueError(f"неправдоподобен курс за {code}: {value}")
        rates[code] = value
    return FxTable(rates, when.isoformat(), kind)


def _known(path: Path) -> FxTable:
    cached, _ = _read_cache(path)
    tables = [table for table in (_fetched.get(str(path)), cached, SNAPSHOT) if table]
    return max(tables, key=lambda table: table.date)


def _cache_path(settings: Any | None) -> Path:
    if settings is None:
        from core.config import get_settings

        settings = get_settings()
    return Path(settings.onyx_fx_cache)


def _read_cache(path: Path) -> tuple[FxTable | None, float]:
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        return _checked(str(data["date"]), data["rates"], "cache"), float(data["fetched_at"])
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        return None, 0.0


def _write_cache(path: Path, table: FxTable, moment: float) -> None:
    payload = {
        "source": ECB_DAILY_URL,
        "date": table.date,
        "fetched_at": moment,
        "rates": {code: str(rate) for code, rate in table.rates.items()},
    }
    temp = None
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        with tempfile.NamedTemporaryFile("w", encoding="utf-8", dir=path.parent, suffix=".tmp", delete=False) as handle:
            temp = handle.name
            json.dump(payload, handle)
        os.replace(temp, path)
    except OSError as exc:
        log.warning("курсовете не са записани в %s: %s", path, exc)
        if temp:
            Path(temp).unlink(missing_ok=True)


def _bounded(call: Callable[[], str]) -> str:
    # HTTP client timeouts do not cover name resolution, so the wait itself is limited.
    box: dict[str, Any] = {}

    def run() -> None:
        try:
            box["value"] = call()
        except Exception as exc:  # noqa: BLE001 - re-raised in the waiting thread
            box["error"] = exc

    worker = threading.Thread(target=run, daemon=True)
    worker.start()
    worker.join(REFRESH_TIMEOUT_S)
    if "error" in box:
        raise box["error"]
    if "value" not in box:
        raise TimeoutError("ЕЦБ не отговори навреме")
    return str(box["value"])


def _download() -> str:
    import httpx

    response = httpx.get(ECB_DAILY_URL, timeout=4.0, headers={"User-Agent": "OnyxLocal/7.3"})
    response.raise_for_status()
    return response.text


def _on_event_loop() -> bool:
    try:
        asyncio.get_running_loop()
    except RuntimeError:
        return False
    return True
