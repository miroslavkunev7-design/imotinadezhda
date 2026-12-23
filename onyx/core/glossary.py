"""Terms and names that are always translated one way: the agent's own, and a small built-in list for property and cars."""

from __future__ import annotations

import re
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any
from uuid import uuid4

from core.jobs import is_id
from core.tools.languages import normalize_lang

MAX_TERM = 120
MAX_OWN = 500

# Имоти, договори и автомобили. Редът на езиците: български, английски, немски, нидерландски.
_BUILT_IN = (
    ("продавач", "seller", "Verkäufer", "verkoper"),
    ("купувач", "buyer", "Käufer", "koper"),
    ("наемател", "tenant", "Mieter", "huurder"),
    ("наемодател", "landlord", "Vermieter", "verhuurder"),
    ("договор за наем", "lease agreement", "Mietvertrag", "huurovereenkomst"),
    ("договор за покупко-продажба", "sale and purchase agreement", "Kaufvertrag", "koopovereenkomst"),
    ("предварителен договор", "preliminary contract", "Vorvertrag", "voorlopige koopovereenkomst"),
    ("нотариален акт", "notarial deed", "notarielle Urkunde", "notariële akte"),
    ("недвижим имот", "real estate", "Immobilie", "onroerend goed"),
    ("тежести", "encumbrances", "Belastungen", "bezwaringen"),
    ("ипотека", "mortgage", "Hypothek", "hypotheek"),
    ("капаро", "earnest money", "Anzahlung", "aanbetaling"),
    ("застроена площ", "built-up area", "bebaute Fläche", "bebouwde oppervlakte"),
    ("жилищна площ", "living area", "Wohnfläche", "woonoppervlakte"),
    ("идеални части", "common parts", "Miteigentumsanteile", "gemeenschappelijke delen"),
    ("етажна собственост", "condominium", "Wohnungseigentum", "vereniging van eigenaars"),
    ("данъчна оценка", "tax valuation", "Steuerwert", "belastingwaarde"),
    ("пълномощно", "power of attorney", "Vollmacht", "volmacht"),
    ("неустойка", "contractual penalty", "Vertragsstrafe", "contractuele boete"),
    ("комисиона", "commission", "Provision", "commissie"),
    ("ДДС", "VAT", "MwSt.", "btw"),
    ("съсобственост", "co-ownership", "Miteigentum", "mede-eigendom"),
    ("свидетелство за регистрация", "vehicle registration certificate", "Zulassungsbescheinigung", "kentekenbewijs"),
    ("номер на рама", "chassis number", "Fahrgestellnummer", "chassisnummer"),
    ("пробег", "mileage", "Kilometerstand", "kilometerstand"),
    ("дата на първа регистрация", "date of first registration", "Erstzulassung", "datum eerste toelating"),
)
_BUILT_IN_LANGS = ("bg", "en", "de", "nl")


class GlossaryError(ValueError):
    pass


@dataclass(frozen=True)
class Term:
    source: str
    target: str
    own: bool = False

    def found_in(self, text: str) -> bool:
        return bool(_pattern(self.source).search(text))

    def kept_in(self, text: str) -> bool:
        return bool(_pattern(self.target).search(text))


def _pattern(term: str) -> re.Pattern[str]:
    """The term in any of its forms: „нотариален акт“ also finds „нотариалния акт“."""
    parts = []
    for word in term.split():
        letters = re.sub(r"\W+$", "", word)
        cut = 0 if len(letters) < 5 or letters.isupper() else (2 if re.search(r"[а-я]", letters.lower()) and len(letters) > 5 else 1)
        parts.append(re.escape(letters[: len(letters) - cut]) + r"\w*")
    return re.compile(r"(?<!\w)" + r"[\s-]+".join(parts or [re.escape(term)]), re.IGNORECASE)


def built_in(source: str, target: str) -> list[Term]:
    if source not in _BUILT_IN_LANGS or target not in _BUILT_IN_LANGS:
        return []
    left, right = _BUILT_IN_LANGS.index(source), _BUILT_IN_LANGS.index(target)
    return [Term(row[left], row[right]) for row in _BUILT_IN]


def relevant(terms: Iterable[Term], text: str, limit: int = 40) -> list[Term]:
    """Only the terms that occur in this text, the agent's own first, so the prompt stays short."""
    found = [term for term in terms if term.found_in(text)]
    return sorted(found, key=lambda term: not term.own)[:limit]


def read_terms(value: Any) -> list[Term]:
    """Terms given with one call: {"seller": "продавач"} or [{"source": .., "target": ..}] or "seller = продавач"."""
    pairs: list[tuple[Any, Any]] = []
    if isinstance(value, dict):
        pairs = list(value.items())
    elif isinstance(value, str):
        pairs = [tuple(re.split(r"\s*(?:=>|->|→|=)\s*", line, maxsplit=1)) for line in re.split(r"[\n;]+", value) if re.search(r"=|→|->", line)]  # type: ignore[misc]
    elif isinstance(value, list):
        for item in value:
            if isinstance(item, dict):
                pairs.append((item.get("source") or item.get("source_term"), item.get("target") or item.get("target_term")))
            elif isinstance(item, (list, tuple)) and len(item) == 2:
                pairs.append((item[0], item[1]))
    return [Term(_clean(left), _clean(right), own=True) for left, right in pairs if _clean(left) and _clean(right)]


def _clean(value: Any) -> str:
    return " ".join(str(value or "").split())[:MAX_TERM]


class TermStore:
    """The terms of one agent never reach another. Tests without Postgres keep them in memory."""

    def __init__(self, db: Any | None = None) -> None:
        self.db = db
        self._rows: dict[str, dict[str, Any]] = {}

    def _pool(self) -> Any | None:
        return getattr(self.db, "pool", None)

    def list(self, agent_id: str) -> list[dict[str, Any]]:
        if not agent_id:
            return []
        if pool := self._pool():
            with pool.connection() as conn:
                rows = conn.execute(
                    "SELECT id, source_lang, target_lang, source_term, target_term, updated_at FROM translation_terms "
                    "WHERE agent_id = %s ORDER BY lower(source_term), source_lang LIMIT %s",
                    (str(agent_id), MAX_OWN),
                ).fetchall()
            return [{**dict(row), "id": str(row["id"])} for row in rows]
        rows = [_public(row) for row in self._rows.values() if row["agent_id"] == str(agent_id)]
        return sorted(rows, key=lambda row: (row["source_term"].lower(), row["source_lang"]))[:MAX_OWN]

    def save(self, agent_id: str, source_lang: str, target_lang: str, source_term: str, target_term: str) -> dict[str, Any]:
        source, target = normalize_lang(source_lang), normalize_lang(target_lang, target=True)
        left, right = _clean(source_term), _clean(target_term)
        if source == target:
            raise GlossaryError("двата езика на термина са еднакви")
        if not left or not right:
            raise GlossaryError("попълни термина и превода му")
        if len(self.list(agent_id)) >= MAX_OWN:
            raise GlossaryError(f"този агент вече има {MAX_OWN} термина. Изтрий някои, преди да добавиш нов")
        if pool := self._pool():
            with pool.connection() as conn:
                row = conn.execute(
                    "INSERT INTO translation_terms (agent_id, source_lang, target_lang, source_term, target_term) "
                    "VALUES (%s, %s, %s, %s, %s) "
                    "ON CONFLICT (agent_id, source_lang, target_lang, lower(source_term)) "
                    "DO UPDATE SET source_term = EXCLUDED.source_term, target_term = EXCLUDED.target_term, updated_at = now() "
                    "RETURNING id, source_lang, target_lang, source_term, target_term, updated_at",
                    (str(agent_id), source, target, left, right),
                ).fetchone()
            return {**dict(row), "id": str(row["id"])}
        key = (str(agent_id), source, target, left.lower())
        current = next(
            (
                row
                for row in self._rows.values()
                if (row["agent_id"], row["source_lang"], row["target_lang"], row["source_term"].lower()) == key
            ),
            None,
        )
        if current is None:
            current = {"id": str(uuid4()), "agent_id": str(agent_id), "source_lang": source, "target_lang": target}
            self._rows[current["id"]] = current
        current.update(source_term=left, target_term=right, updated_at=datetime.now(timezone.utc))
        return _public(current)

    def delete(self, agent_id: str, term_id: str) -> bool:
        if not is_id(term_id):
            return False
        if pool := self._pool():
            with pool.connection() as conn:
                row = conn.execute(
                    "DELETE FROM translation_terms WHERE id = %s AND agent_id = %s RETURNING id", (str(term_id), str(agent_id))
                ).fetchone()
            return bool(row)
        row = self._rows.get(str(term_id))
        if not row or row["agent_id"] != str(agent_id):
            return False
        del self._rows[str(term_id)]
        return True

    def for_pair(self, agent_id: str | None, source: str, target: str) -> list[Term]:
        """The agent's own terms in both directions, then the built-in ones it has not decided otherwise."""
        own: dict[str, Term] = {}
        for row in self.list(str(agent_id or "")):
            if (row["source_lang"], row["target_lang"]) == (source, target):
                own[row["source_term"].lower()] = Term(row["source_term"], row["target_term"], own=True)
            elif (row["target_lang"], row["source_lang"]) == (source, target):
                own.setdefault(row["target_term"].lower(), Term(row["target_term"], row["source_term"], own=True))
        return [*own.values(), *(term for term in built_in(source, target) if term.source.lower() not in own)]


def _public(row: dict[str, Any]) -> dict[str, Any]:
    return {key: value for key, value in row.items() if key != "agent_id"}
