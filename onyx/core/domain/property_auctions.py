"""Local parser and per-agent watches for Bulgarian property auctions."""

from __future__ import annotations

import re
from datetime import datetime, timedelta, timezone
from typing import Any
from urllib.parse import urlparse
from uuid import uuid4

import httpx
from bs4 import BeautifulSoup

from core.db import Database
from core.tools.ssrf import SSRFError, assert_safe_url

AUCTION_HOSTS = {
    "sales.bcpea.org": "chsi",
    "bcpea.org": "chsi",
    "nap.bg": "nap",
    "www.nap.bg": "nap",
}


def detect_auction_source(url: str) -> str:
    host = (urlparse(url).hostname or "").lower()
    if host in AUCTION_HOSTS:
        return AUCTION_HOSTS[host]
    if "bcpea" in host or "chsi" in host:
        return "chsi"
    if "nap.bg" in host:
        return "nap"
    if "auction" in host or "turg" in host or "obshtina" in host:
        return "municipal"
    return "unknown"


def parse_auction_html(url: str, html: str) -> dict[str, Any]:
    soup = BeautifulSoup(html or "", "lxml")
    text = soup.get_text(" ", strip=True)
    start_price = _money(text, r"(начална цена|start price|цена)[^\d]{0,20}(\d[\d\s.,]+)")
    deposit = round(start_price * 0.10, 2) if start_price is not None else None
    return {
        "ok": True,
        "url": url,
        "source": detect_auction_source(url),
        "city": _city(text),
        "property_type": _property_type(text),
        "start_price": start_price,
        "deposit": deposit,
        "starts_at": _date(text, r"(начало|start)[^\d]{0,12}(\d{1,2}[./-]\d{1,2}[./-]\d{2,4})"),
        "ends_at": _date(text, r"(край|end)[^\d]{0,12}(\d{1,2}[./-]\d{1,2}[./-]\d{2,4})"),
        "case_number": _case(text),
        "encumbrances": _encumbrances(text),
    }


def extract_auction(url: str, html: str | None = None, fetcher: Any | None = None) -> dict[str, Any]:
    page = html
    if page is None:
        try:
            assert_safe_url(url)
            getter = fetcher or _fetch
            page = getter(url)
        except (SSRFError, httpx.HTTPError, OSError) as exc:
            return {"ok": False, "url": url, "error": f"търгът не можа да се извлече: {exc}"}
    return parse_auction_html(url, page or "")


class PropertyWatchStore:
    def __init__(self, db: Any | None = None) -> None:
        self.db = db
        self._rows: dict[str, dict[str, Any]] = {}

    def _use_db(self) -> bool:
        return isinstance(self.db, Database) or (
            self.db is not None and hasattr(self.db, "pool") and hasattr(self.db, "list_property_watches")
        )

    def list_watches(self, agent_id: str) -> list[dict[str, Any]]:
        if self._use_db():
            return self.db.list_property_watches(str(agent_id))
        return [row for row in self._rows.values() if str(row["agent_id"]) == str(agent_id)]

    def create_watch(self, agent_id: str, parsed: dict[str, Any]) -> dict[str, Any]:
        payload = {
            "agent_id": str(agent_id),
            "source_url": parsed.get("url"),
            "city": parsed.get("city"),
            "property_type": parsed.get("property_type"),
            "start_price": parsed.get("start_price"),
            "deposit": parsed.get("deposit"),
            "starts_at": parsed.get("starts_at"),
            "ends_at": parsed.get("ends_at"),
            "case_number": parsed.get("case_number"),
            "encumbrances": parsed.get("encumbrances") or [],
            "payload": parsed,
        }
        if self._use_db():
            payload = dict(payload)
            payload["starts_at"] = _as_dt(payload.get("starts_at"))
            payload["ends_at"] = _as_dt(payload.get("ends_at"))
            return self.db.create_property_watch(payload)
        row = {"id": str(uuid4()), **payload, "created_at": datetime.now(timezone.utc)}
        self._rows[row["id"]] = row
        return row

    def delete_watch(self, agent_id: str, watch_id: str) -> bool:
        if self._use_db():
            return self.db.delete_property_watch(str(agent_id), str(watch_id))
        row = self._rows.get(str(watch_id))
        if not row or str(row["agent_id"]) != str(agent_id):
            return False
        self._rows.pop(str(watch_id), None)
        return True

    def upcoming(self, agent_id: str, now: datetime | None = None) -> list[dict[str, Any]]:
        current = now or datetime.now(timezone.utc)
        rows = []
        for row in self.list_watches(agent_id):
            ends = _as_dt(row.get("ends_at") or row.get("starts_at"))
            if ends is None or ends >= current - timedelta(hours=1):
                rows.append(row)
        return rows


def auction_prompt(rows: list[dict[str, Any]]) -> str:
    if not rows:
        return ""
    lines = ["Активни/предстоящи търгове за този агент:"]
    for row in rows:
        lines.append(
            f"- {row.get('city') or 'неизвестен град'}: {row.get('property_type') or 'имот'}, "
            f"начална цена {row.get('start_price')}, депозит 10% {row.get('deposit')}, "
            f"дело {row.get('case_number') or 'няма'}, край {row.get('ends_at') or 'няма'}"
        )
    return "\n".join(lines)


def remind_due_auctions(store: PropertyWatchStore, notifications: Any, agent_id: str, now: datetime | None = None) -> list[dict[str, Any]]:
    current = now or datetime.now(timezone.utc)
    created = []
    for row in store.upcoming(agent_id, current):
        starts = _as_dt(row.get("starts_at"))
        if starts and timedelta(0) <= (starts - current) <= timedelta(days=2):
            created.append(
                notifications.add_notification(
                    title="Предстоящ търг",
                    body=f"{row.get('city') or ''} {row.get('property_type') or ''} започва скоро. Депозит {row.get('deposit')}.",
                    severity="warn",
                )
            )
    return created


def _fetch(url: str) -> str:
    with httpx.Client(timeout=12.0, follow_redirects=True) as client:
        response = client.get(url, headers={"User-Agent": "OnyxLocal/7.3"})
        response.raise_for_status()
        return response.text


def _money(text: str, pattern: str) -> float | None:
    match = re.search(pattern, text, re.IGNORECASE)
    if not match:
        match = re.search(r"(\d[\d\s.,]{2,})\s*(лв|bgn|eur|€)", text, re.IGNORECASE)
        raw = match.group(1) if match else ""
    else:
        raw = match.group(2)
    digits = re.sub(r"[^\d.]", "", raw.replace(" ", "").replace(",", "."))
    try:
        return float(digits) if digits else None
    except ValueError:
        return None


def _city(text: str) -> str | None:
    match = re.search(r"(гр\.|град)\s*([A-ZА-Я][A-Za-zА-Яа-я\-]+)", text)
    return match.group(2) if match else None


def _property_type(text: str) -> str | None:
    lowered = text.lower()
    for label in ("апартамент", "къща", "парцел", "гараж", "офис", "магазин"):
        if label in lowered:
            return label
    return None


def _date(text: str, pattern: str) -> str | None:
    match = re.search(pattern, text, re.IGNORECASE)
    return match.group(2) if match else None


def _case(text: str) -> str | None:
    match = re.search(r"(ЧСИ|изп\.?\s*дело|дело)\s*№?\s*([A-Za-z0-9\-\/]+)", text, re.IGNORECASE)
    return match.group(2) if match else None


def _encumbrances(text: str) -> list[str]:
    checks = []
    mapping = {
        "ипотека": "ипотека",
        "възбрана": "възбрана",
        "наем": "договор за наем",
        "делба": "делба",
        "тежест": "вписана тежест",
    }
    lowered = text.lower()
    for key, label in mapping.items():
        if key in lowered:
            checks.append(label)
    if not checks:
        checks.append("провери ипотеки, възбрани и договори преди депозит")
    return checks


def _as_dt(value: Any) -> datetime | None:
    if value is None:
        return None
    if isinstance(value, datetime):
        return value if value.tzinfo else value.replace(tzinfo=timezone.utc)
    text = str(value)
    for fmt in ("%d.%m.%Y", "%d/%m/%Y", "%Y-%m-%d"):
        try:
            return datetime.strptime(text[:10], fmt).replace(tzinfo=timezone.utc)
        except ValueError:
            continue
    return None
