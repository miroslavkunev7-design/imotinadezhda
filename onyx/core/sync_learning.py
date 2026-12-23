"""What sync brought in becomes searchable for its own agent. It is data with a source, never a rule."""

from __future__ import annotations

import asyncio
import logging
from datetime import datetime, timezone
from typing import Any

from core.auto_learn import LearnedStore
from core.connectors import name_of
from core.textmatch import without_orders
from core.when import shown, to_utc

log = logging.getLogger(__name__)
MOST = 60
TEXT = 1200
EMBED_SECONDS = 20
KEEP_DAYS = 365


class SyncLearner:
    """Called from the thread of a sync run, so the vectors are computed in a loop of its own."""

    def __init__(self, store: LearnedStore, embeddings: Any) -> None:
        self.store = store
        self.embeddings = embeddings

    def __call__(self, agent_id: str | None, changed: list[dict[str, Any]], gone: list[str]) -> None:
        if not agent_id:
            return
        try:
            self._forget(agent_id, [*gone, *(str(row["id"]) for row in changed if row["origin"] == "local")])
            fresh = [row for row in changed if row["origin"] != "local"][:MOST]
            if fresh:
                asyncio.run(self._remember(agent_id, fresh))
        except Exception:
            # Записите вече са при човека. Търсенето в тях идва при следващото пускане.
            log.exception("синхронизираното не влезе в наученото")

    def _forget(self, agent_id: str, record_ids: list[str]) -> None:
        if not record_ids:
            return
        wanted = tuple(f":{record_id}" for record_id in record_ids)
        for row in self.store.list(agent_id):
            if str(row["topic_key"]).startswith("sync:") and str(row["topic_key"]).endswith(wanted):
                self.store.delete(agent_id, str(row["id"]))

    async def _remember(self, agent_id: str, rows: list[dict[str, Any]]) -> None:
        for row in rows:
            title, text = str(row["title"])[:200], _about(row)
            try:
                vector = await asyncio.wait_for(self.embeddings.embed(f"{title}. {text}"[:TEXT]), EMBED_SECONDS)
            except Exception:  # noqa: BLE001 - без вектор записът пак се намира по думите в заглавието
                vector = None
            self.store.save(agent_id, f"sync:{row['origin']}:{row['id']}", lambda old, row=row, title=title, text=text, vector=vector: _values(old, row, title, text, vector))


def _about(row: dict[str, Any]) -> str:
    meta = row.get("meta") or {}
    start = to_utc(meta.get("start"))
    parts = [shown(start) if start else "", str(meta.get("location") or ""), str(meta.get("from") or ""), without_orders(str(row.get("body") or ""))]
    return " · ".join(" ".join(part.split()) for part in parts if part.strip())[:TEXT] or str(row["title"])


def _values(old: dict[str, Any] | None, row: dict[str, Any], title: str, text: str, vector: list[float] | None) -> dict[str, Any]:
    now = datetime.now(timezone.utc)
    return {
        "topic": without_orders(title) or title,
        "summary": text,
        "facts_json": [],
        "source_url": str((row.get("meta") or {}).get("url") or ""),
        "source_title": name_of(row["origin"]),
        "confidence": 0.9,
        "version": int((old or {}).get("version") or 0) + 1,
        "history_json": [],
        "embedding": vector,
        "origin": "sync",
        "ttl_days": KEEP_DAYS,
        "learned_at": (old or {}).get("learned_at") or now,
        "verified_at": now,
        "updated_at": now,
    }
