"""HTTP routes of the surfaces in the chat: calculator, map, filled forms, web apps, versions and suggestions of drafts."""

from __future__ import annotations

import asyncio
import re
from collections.abc import Callable
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field

from core.canvas import NOT_FOUND, CanvasError, CanvasStore
from core.config import Settings
from core.domain.places import nearby
from core.drafts import DraftError, change_text
from core.forms import FormError, FormStore
from core.tools.calculators import evaluate, validate_calculator
from core.tools.dynamic_ui import DynamicUIError
from core.web_apps import WebAppStore

# Готовите промени на маркиран текст в редактора.
SUGGESTIONS = {
    "shorten": "Скъси текста, запази всички факти, имена и числа.",
    "fix": "Поправи правописа и пунктуацията, без да променяш смисъла и думите.",
    "polite": "Направи тона по-любезен и уважителен, запази всички факти.",
}
OWN_MAP = "Собствена основа на Onyx: граница, реки и пътища от Natural Earth, имена на места от GeoNames (CC BY 4.0)."


class EvaluateRequest(BaseModel):
    spec: dict[str, Any]
    values: dict[str, Any] = Field(default_factory=dict)
    agent_id: UUID | None = None


class FormEntryRequest(BaseModel):
    form: dict[str, Any]
    answers: dict[str, Any]
    conversation_id: UUID | None = None
    agent_id: UUID | None = None


class VersionRequest(BaseModel):
    version: int = Field(ge=1)
    agent_id: UUID | None = None


class SuggestRequest(BaseModel):
    text: str = Field(min_length=1, max_length=12_000)
    instruction: str = Field(min_length=1, max_length=400)
    agent_id: UUID | None = None


def tiles_config(settings: Settings) -> dict[str, str]:
    """The tile address the owner has set. Without one the map asks nobody and draws on our own base."""
    address = settings.onyx_map_tiles_url.strip()
    good = bool(re.match(r"https?://\S+|/\S+", address)) and all(part in address for part in ("{z}", "{x}", "{y}"))
    return {"tiles": address if good else "", "attribution": settings.onyx_map_attribution.strip() if good else OWN_MAP}


def build_ui_router(
    *,
    settings: Settings,
    llm: Any,
    canvas: CanvasStore,
    web_apps: WebAppStore,
    forms: FormStore,
    require_auth: Callable[..., None],
    agent_scope: Callable[[Any], tuple[str | None, bool]],
    need_row: Callable[[dict[str, Any] | None, Any, str], dict[str, Any]],
    listed: Callable[[list[dict[str, Any]], str | None], list[dict[str, Any]]],
) -> APIRouter:
    router = APIRouter(dependencies=[Depends(require_auth)])
    no_app = "приложението не е намерено"

    def bad(exc: Exception) -> HTTPException:
        return HTTPException(status_code=400, detail=str(exc))

    @router.post("/api/calculators/evaluate")
    async def evaluate_calculator(body: EvaluateRequest) -> dict[str, Any]:
        agent_scope(body.agent_id)

        def work() -> dict[str, Any]:
            spec = validate_calculator(body.spec, settings)
            return evaluate(spec, body.values, settings)

        try:
            # Курсът на валутата може да се чете от мрежата, затова е извън основния поток.
            return {"ok": True, "result": await asyncio.to_thread(work)}
        except DynamicUIError as exc:
            raise bad(exc) from exc

    # ---- map

    @router.get("/api/map/config")
    async def map_config() -> dict[str, Any]:
        return {"ok": True, **tiles_config(settings)}

    @router.get("/api/map/places")
    async def map_places(
        south: float = Query(ge=-90, le=90),
        west: float = Query(ge=-180, le=180),
        north: float = Query(ge=-90, le=90),
        east: float = Query(ge=-180, le=180),
        limit: int = Query(default=40, ge=1, le=120),
    ) -> dict[str, Any]:
        rows = nearby(south, west, north, east, limit)
        return {"ok": True, "places": [{"name": row.name, "lat": row.lat, "lng": row.lng, "people": row.people} for row in rows]}

    # ---- filled forms

    @router.post("/api/forms/entries")
    async def save_entry(body: FormEntryRequest) -> dict[str, Any]:
        own = agent_scope(body.agent_id)[0]
        try:
            entry = forms.save(body.form, body.answers, own, str(body.conversation_id) if body.conversation_id else None)
        except FormError as exc:
            raise HTTPException(status_code=422, detail={"message": str(exc), "fields": exc.fields}) from exc
        return {"ok": True, "entry": entry}

    @router.get("/api/forms/entries")
    async def list_entries(form_key: str | None = None, agent_id: str | None = None) -> dict[str, Any]:
        own = agent_scope(agent_id)[0]
        return {"ok": True, "entries": listed(forms.list(own, form_key), own)}

    @router.delete("/api/forms/entries/{entry_id}")
    async def delete_entry(entry_id: str, agent_id: str | None = None) -> dict[str, Any]:
        need_row(forms.find(entry_id), agent_id, "записът не е намерен")
        forms.delete(entry_id)
        return {"ok": True, "deleted": entry_id}

    # ---- web apps

    @router.get("/api/web-apps")
    async def list_apps(agent_id: str | None = None, conversation_id: str | None = None) -> dict[str, Any]:
        own = agent_scope(agent_id)[0]
        return {"ok": True, "apps": listed(web_apps.list(own, conversation_id), own)}

    @router.get("/api/web-apps/{app_id}")
    async def get_app(app_id: str, version: int | None = None, agent_id: str | None = None) -> dict[str, Any]:
        app = need_row(web_apps.find(app_id), agent_id, no_app)
        spec = web_apps.spec(app, version)
        if not spec:
            raise HTTPException(status_code=404, detail="няма такава версия")
        return {"ok": True, "app": spec, "versions": web_apps.versions(app)}

    @router.post("/api/web-apps/{app_id}/restore")
    async def restore_app(app_id: str, body: VersionRequest) -> dict[str, Any]:
        spec = web_apps.restore(need_row(web_apps.find(app_id), body.agent_id, no_app), body.version)
        if not spec:
            raise HTTPException(status_code=404, detail="няма такава версия")
        return {"ok": True, "app": spec}

    @router.delete("/api/web-apps/{app_id}")
    async def delete_app(app_id: str, agent_id: str | None = None) -> dict[str, Any]:
        need_row(web_apps.find(app_id), agent_id, no_app)
        web_apps.delete(app_id)
        return {"ok": True, "deleted": app_id}

    # ---- drafts

    @router.post("/api/canvas/{doc_id}/restore")
    async def restore_draft(doc_id: str, body: VersionRequest) -> dict[str, Any]:
        need_row(canvas.get(doc_id), body.agent_id, NOT_FOUND)
        try:
            document = canvas.restore(doc_id, body.version, agent_scope(body.agent_id)[0])
        except CanvasError as exc:
            raise bad(exc) from exc
        if not document:
            raise HTTPException(status_code=404, detail="няма такава версия")
        return {"ok": True, "document": document}

    @router.post("/api/canvas/{doc_id}/suggest")
    async def suggest(doc_id: str, body: SuggestRequest) -> dict[str, Any]:
        """A changed copy of the marked text. Nothing is saved: the person chooses between the old and the new one."""
        need_row(canvas.get(doc_id), body.agent_id, NOT_FOUND)
        try:
            text = await change_text(llm, settings.onyx_core_model, body.text, SUGGESTIONS.get(body.instruction, body.instruction))
        except DraftError as exc:
            raise bad(exc) from exc
        except Exception as exc:  # noqa: BLE001 - човекът вижда ясно изречение, не грешка на английски
            raise HTTPException(status_code=503, detail="Моделът не отговаря в момента. Опитай пак след малко.") from exc
        return {"ok": True, "text": text, "same": text.strip() == body.text.strip()}

    return router


def brief_versions(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """The history of a draft for the list: when, how long, how it starts. The text itself comes back with a restore."""
    return [
        {
            "version": row["version"],
            "title": row["title"],
            "created_at": row["created_at"],
            "words": len(row["content"].split()),
            "preview": " ".join(row["content"].split())[:160],
        }
        for row in rows
    ]
