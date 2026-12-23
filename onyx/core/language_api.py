"""The API of Module 7: translate and transcribe a file, long work and its progress, the agent's terms, voice status."""

from __future__ import annotations

import asyncio
from collections.abc import Callable
from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from core.config import Settings
from core.glossary import GlossaryError, TermStore
from core.jobs import JobRunner, plain_error, public_job
from core.tools.documents import DocumentError, resolve_inside, workspace_paths
from core.tools.languages import LANGUAGES, UNKNOWN, LanguageError, detect_language, name_bg
from core.tools.transcribe import TranscribeError, resolve_recording
from core.voice.livekit import WorkerWatch, call_readiness, livekit_status

AgentId = str | None


class TranslateRequest(BaseModel):
    text: str | None = Field(default=None, max_length=400_000)
    path: str | None = None
    target_lang: str = "bg"
    source_lang: str | None = None
    # pdf: подреден превод в PDF. same: копие в същия формат.
    output: Literal["pdf", "same"] = "pdf"
    with_letterhead: bool = False
    context: str | None = Field(default=None, max_length=2000)
    glossary: dict[str, str] | None = None
    background: bool = False
    agent_id: AgentId = None


class TranscribeRequest(BaseModel):
    path: str = Field(min_length=1)
    language: str | None = None
    background: bool = False
    agent_id: AgentId = None


class DetectRequest(BaseModel):
    text: str = Field(min_length=1, max_length=400_000)


class TermRequest(BaseModel):
    source_lang: str
    target_lang: str
    source_term: str = Field(min_length=1, max_length=200)
    target_term: str = Field(min_length=1, max_length=200)
    agent_id: AgentId = None


class WorkerBeat(BaseModel):
    calls: int = Field(default=0, ge=0, le=1000)
    problem: str = Field(default="", max_length=300)


def build_language_router(
    *,
    settings: Settings,
    tools: Any,
    jobs: JobRunner,
    terms: TermStore,
    stt: Any,
    tts: Any,
    worker: WorkerWatch,
    require_auth: Callable[..., None],
    agent_scope: Callable[[Any], tuple[str | None, bool]],
    main_agent_id: Callable[[], str | None],
) -> APIRouter:
    router = APIRouter(dependencies=[Depends(require_auth)])

    def files_of(agent_id: AgentId) -> Settings:
        """The folder of this agent. A missing agent is 404, never another agent's files."""
        own = agent_scope(agent_id)[0]
        try:
            return tools.settings_for(own)
        except LookupError as exc:
            raise HTTPException(status_code=404, detail="агентът не е намерен") from exc

    def owned_recording(path: str, agent_id: AgentId) -> None:
        """The recording must already exist in this agent's folder. Traversal is refused here, before any approval queue."""
        try:
            resolve_recording(files_of(agent_id), path)
        except TranscribeError as exc:
            raise HTTPException(status_code=400, detail=plain_error(exc)) from exc

    def owned_document(path: str, agent_id: AgentId) -> None:
        """The document must already exist in this agent's folder."""
        try:
            target = resolve_inside(workspace_paths(files_of(agent_id))["root"], path)
        except DocumentError as exc:
            raise HTTPException(status_code=400, detail=plain_error(exc)) from exc
        if not target.is_file():
            raise HTTPException(status_code=400, detail=f"файлът липсва: {target.name}")

    async def run(tool: str, arguments: dict[str, Any], agent_id: AgentId) -> dict[str, Any]:
        """Through the same permissions as in the chat. A refusal is said in plain words."""
        result = await tools.run(tool, {key: value for key, value in arguments.items() if value is not None}, agent_id=agent_scope(agent_id)[0])
        if result.get("ok"):
            return {"ok": True, **(result.get("result") or {})}
        if result.get("queued"):
            return {"ok": False, "queued": True, "message": "Чака твоето одобрение в „Одобрения“."}
        if result.get("decision") == "block":
            raise HTTPException(status_code=403, detail="това действие е спряно за този агент. Можеш да го разрешиш в неговите настройки")
        raise HTTPException(status_code=400, detail=plain_error(RuntimeError(str(result.get("error") or ""))))

    @router.get("/api/language/languages")
    async def languages() -> dict[str, Any]:
        return {"ok": True, "languages": [{"code": code, "name": names[0]} for code, names in LANGUAGES.items()]}

    @router.post("/api/language/detect")
    async def detect(body: DetectRequest) -> dict[str, Any]:
        code = await asyncio.to_thread(detect_language, body.text)
        return {"ok": True, "language": None if code == UNKNOWN else code, "name": name_bg(code) or None}

    @router.post("/api/language/translate")
    async def translate(body: TranslateRequest) -> dict[str, Any]:
        if bool(body.text and body.text.strip()) == bool(body.path):
            raise HTTPException(status_code=400, detail="дай текст или файл за превод")
        if body.path:
            owned_document(body.path, body.agent_id)
        more = {"source_lang": body.source_lang, "context": body.context, "glossary": body.glossary, "background": body.background or None}
        if body.path and body.output == "pdf":
            arguments = {"path": body.path, "target_language": body.target_lang, "with_letterhead": body.with_letterhead, **more}
            return await run("translate_document_pdf", arguments, body.agent_id)
        return await run("translate_text", {"text": body.text, "document_path": body.path, "target_lang": body.target_lang, **more}, body.agent_id)

    @router.post("/api/language/transcribe")
    async def transcribe(body: TranscribeRequest) -> dict[str, Any]:
        owned_recording(body.path, body.agent_id)
        arguments = {"path": body.path, "language": body.language, "background": body.background or None}
        return await run("transcribe_audio", arguments, body.agent_id)

    # ------------------------------------------------------------------ long work

    @router.get("/api/language/jobs")
    async def list_jobs(agent_id: AgentId = None) -> dict[str, Any]:
        rows = await asyncio.to_thread(jobs.store.list, agent_scope(agent_id)[0])
        return {"ok": True, "jobs": [public_job(row) for row in rows]}

    @router.get("/api/language/jobs/{job_id}")
    async def one_job(job_id: str, agent_id: AgentId = None) -> dict[str, Any]:
        row = await asyncio.to_thread(jobs.store.get, job_id, agent_scope(agent_id)[0])
        if row is None:
            raise HTTPException(status_code=404, detail="няма такава задача при този агент")
        return {"ok": True, "job": public_job(row)}

    @router.post("/api/language/jobs/{job_id}/cancel")
    async def cancel_job(job_id: str, agent_id: AgentId = None) -> dict[str, Any]:
        row = jobs.cancel(job_id, agent_scope(agent_id)[0])
        if row is None:
            raise HTTPException(status_code=404, detail="няма такава задача при този агент")
        return {"ok": True, "job": public_job(row)}

    # ------------------------------------------------------------------ the agent's own terms

    def owner(agent_id: AgentId) -> str:
        """Terms belong to an agent. Without an id these are the terms of the main one."""
        own = agent_scope(agent_id)[0] or main_agent_id()
        if not own:
            raise HTTPException(status_code=404, detail="агентът не е намерен")
        return own

    @router.get("/api/language/terms")
    async def list_terms(agent_id: AgentId = None) -> dict[str, Any]:
        return {"ok": True, "terms": await asyncio.to_thread(terms.list, owner(agent_id))}

    @router.post("/api/language/terms")
    async def save_term(body: TermRequest) -> dict[str, Any]:
        try:
            row = await asyncio.to_thread(
                terms.save, owner(body.agent_id), body.source_lang, body.target_lang, body.source_term, body.target_term
            )
        except (GlossaryError, LanguageError) as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        return {"ok": True, "term": row}

    @router.delete("/api/language/terms/{term_id}")
    async def delete_term(term_id: str, agent_id: AgentId = None) -> dict[str, Any]:
        if not await asyncio.to_thread(terms.delete, owner(agent_id), term_id):
            raise HTTPException(status_code=404, detail="няма такъв термин при този агент")
        return {"ok": True, "deleted": True}

    # ------------------------------------------------------------------ voice

    def voice_state() -> dict[str, Any]:
        """What works right now, so that the Studio never shows a button that leads nowhere."""
        status, alive = livekit_status(settings), worker.state()
        hears, speaks = stt.ready(), tts.ready()
        ready, reason = call_readiness(status, alive, hears, speaks["ready"])
        return {**status, "worker": alive, "ready": ready, "reason": reason, "stt": {"ready": hears}, "tts": speaks}

    @router.get("/api/voice/livekit/status")
    async def call_status() -> dict[str, Any]:
        return {"ok": True, **await asyncio.to_thread(voice_state)}

    @router.post("/api/voice/livekit/worker")
    async def worker_beat(body: WorkerBeat) -> dict[str, Any]:
        worker.beat(body.calls, body.problem)
        return {"ok": True}

    return router
