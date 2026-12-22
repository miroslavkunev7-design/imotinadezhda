"""Module 7 behind the tools: translation of text and files, transcription of recordings, letterhead, long work as jobs.

Everything comes here through ToolRegistry.run, so the permissions of the agent hold for the chat, the API, a routine
and the Studio alike. A document of a few pieces is translated while the person waits; a longer one becomes a job.
"""

from __future__ import annotations

import asyncio
import re
import threading
from collections.abc import Callable
from contextvars import ContextVar
from pathlib import Path
from typing import Any

from core import progress
from core.config import Settings
from core.glossary import Term, TermStore, read_terms
from core.jobs import JobRunner, public_job
from core.tools.documents import DocumentError, resolve_inside, workspace_paths
from core.tools.languages import LanguageError, name_bg, normalize_lang
from core.tools.pdf_translate import PdfTranslateError, apply_letterhead_pdf, count_pieces, open_document, translate_document_pdf
from core.tools.transcribe import is_long, recording_seconds, resolve_recording, too_long, transcribe_audio
from core.tools.translate_edit import TranslateEditError, count_file_pieces, is_layout_document, translate_document, translate_text
from core.tools.translate_files import OFFICE, PLAIN, read_office
from core.tools.translator import plan_pieces, translation_model

LANGUAGE_TOOLS = {"translate_text", "translate_document_pdf", "apply_letterhead_pdf", "transcribe_audio"}
# Толкова части човекът изчаква. При повече документът се превежда на заден план.
DIRECT_PIECES = 6

# Думите на човека в този ход. Празно е извън чата: там командата е бутон или заявка към API.
_heard: ContextVar[str | None] = ContextVar("onyx_heard", default=None)
_LETTERHEAD = re.compile(r"\bшапк|\bбланк|letterhead", re.IGNORECASE)
_NO_LETTERHEAD = re.compile(r"\bбез\s+(?:\w+\s+)?(?:шапк|бланк)|\b(?:махни|свали|премахни|изтрий|не\s+слагай|не\s+искам)\b[^.!?]{0,30}(?:шапк|бланк)", re.IGNORECASE)


class LanguageToolError(RuntimeError):
    pass


def begin_turn(message: str, tell: Callable[[str], None]) -> progress.Progress:
    """Called once when a turn starts: what the person said, and where the progress of the tools is shown."""
    _heard.set(message)
    return progress.listen(tell)


def own_words_only(name: str, args: dict[str, Any]) -> dict[str, Any]:
    """Before any permission or approval: a letterhead the person did not ask for is not even proposed."""
    if name == "translate_document_pdf" and "with_letterhead" in args and not letterhead_allowed():
        return {**args, "with_letterhead": False}
    return args


def letterhead_allowed() -> bool:
    """The letterhead of the company is put only when the person asks for it in his own words, never by the model."""
    words = _heard.get()
    return words is None or bool(_LETTERHEAD.search(words) and not _NO_LETTERHEAD.search(words))


def _flag(value: Any, default: bool = False) -> bool:
    if value is None:
        return default
    return value.strip().lower() not in {"", "false", "0", "не", "no", "none", "null"} if isinstance(value, str) else bool(value)


class LanguageTools:
    def __init__(self, llm: Any, stt: Any = None, terms: TermStore | None = None, jobs: JobRunner | None = None) -> None:
        self.llm = llm
        self.stt = stt
        self.terms = terms or TermStore()
        self.jobs = jobs
        self.settings_for: Callable[[str | None], Settings] | None = None
        if jobs is not None:
            jobs.handlers["translate"] = self._translate_job
            jobs.handlers["transcribe"] = self._transcribe_job

    async def run(self, name: str, args: dict[str, Any], settings: Settings, agent_id: str | None, conversation_id: str | None) -> dict[str, Any]:
        if name == "apply_letterhead_pdf":
            return await self._letterhead(args, settings)
        if name == "transcribe_audio":
            return await self._transcribe(args, settings, agent_id, conversation_id)
        path = str(args.get("path") or args.get("document_path") or "")
        if name == "translate_document_pdf" or path:
            return await self._document(name, args, path, settings, agent_id, conversation_id)
        return await self._text(args, settings, agent_id, conversation_id)

    async def text_of(self, path: str, agent_id: str | None) -> str:
        """The words of a file of this agent, only to tell its language."""
        if self.settings_for is None:
            raise LanguageToolError("папката на агента не е намерена")
        settings = self.settings_for(agent_id)
        source = resolve_inside(workspace_paths(settings)["root"], path)
        if not source.is_file():
            raise DocumentError(f"файлът липсва: {source.name}")
        if source.suffix.lower() in OFFICE:
            return "\n".join(await asyncio.to_thread(read_office, source))
        return (await asyncio.to_thread(open_document, settings, path))[1].text

    # ------------------------------------------------------------------ translation

    def _terms_for(self, args: dict[str, Any], agent_id: str | None) -> Callable[[str, str], list[Term]]:
        """Terms given with this call first, then the agent's own, then the built-in ones."""
        given = read_terms(args.get("glossary"))

        def terms(source: str, target: str) -> list[Term]:
            known = {term.source.lower() for term in given}
            return [*given, *(term for term in self.terms.for_pair(agent_id, source, target) if term.source.lower() not in known)]

        return terms

    def _need_llm(self) -> Any:
        if self.llm is None:
            raise LanguageToolError("локалният модел не е свързан и преводът не може да тръгне")
        return self.llm

    async def _text(self, args: dict[str, Any], settings: Settings, agent_id: str | None, conversation_id: str | None) -> dict[str, Any]:
        text = str(args.get("text") or "")
        target = args.get("target_lang") or args.get("target_language") or "bg"
        if self.jobs is not None and len(plan_pieces(text.split("\n"))) > 2 * DIRECT_PIECES:
            # Дълъг поставен текст: записва се като файл и се превежда като документ.
            uploads = settings.onyx_workspace_dir / "uploads"
            await asyncio.to_thread(uploads.mkdir, parents=True, exist_ok=True)
            source = _free_name(uploads / "текст за превод.txt")
            await asyncio.to_thread(source.write_text, text, encoding="utf-8")
            return await self._document(
                "translate_text", {**args, "target_lang": target}, f"uploads/{source.name}", settings, agent_id, conversation_id
            )
        return await translate_text(
            self._need_llm(),
            text,
            args.get("source_lang"),
            str(target),
            model=translation_model(settings, args.get("model")),
            context=args.get("context"),
            terms_for=self._terms_for(args, agent_id),
            fallback_model=settings.onyx_core_model,
        )

    async def _document(
        self, name: str, args: dict[str, Any], path: str, settings: Settings, agent_id: str | None, conversation_id: str | None
    ) -> dict[str, Any]:
        self._need_llm()
        if not path:
            raise LanguageToolError("кажи ми кой документ да преведа или го прикачи")
        target = str(args.get("target_language") or args.get("target_lang") or "bg")
        as_pdf = name == "translate_document_pdf" or is_layout_document(path)
        letterhead = _flag(args.get("with_letterhead")) and letterhead_allowed()
        source = resolve_inside(workspace_paths(settings)["root"], path)
        if not source.is_file():
            raise DocumentError(f"файлът липсва: {source.name}")
        if as_pdf and name == "translate_document_pdf" and source.suffix.lower() in {".xlsx", ".pptx", ".csv", ".tsv"}:
            # Таблица и презентация губят вида си в PDF, затова остават в своя формат.
            as_pdf = False
        order = {
            "path": path,
            "target": normalize_lang(target, target=True),
            "source_lang": args.get("source_lang"),
            "context": args.get("context"),
            "glossary": [[term.source, term.target] for term in read_terms(args.get("glossary"))],
            "with_letterhead": letterhead,
            "output_name": args.get("output_name"),
            "model": args.get("model"),
            "as_pdf": as_pdf,
        }
        progress.report("Чета документа")
        opened = await asyncio.to_thread(open_document, settings, path) if as_pdf else None
        if not as_pdf and source.suffix.lower() not in OFFICE | PLAIN:
            raise DocumentError("превеждам PDF, Word, PowerPoint, Excel, CSV, TXT и снимки JPG, PNG и WEBP")
        pieces = count_pieces(opened[1]) if opened else await asyncio.to_thread(count_file_pieces, source)
        if self.jobs is not None and (pieces > DIRECT_PIECES or _flag(args.get("background"))):
            job = self.jobs.submit("translate", f"Превод на „{source.name}“ на {name_bg(order['target'])}", order, agent_id, conversation_id)
            progress.report("")
            ending = ".pdf" if as_pdf else source.suffix.lower()
            stem = Path(str(order["output_name"])).stem if order["output_name"] else source.stem if as_pdf else f"{source.stem}.{order['target']}"
            why = f"Документът е дълъг, {pieces} части. " if pieces > DIRECT_PIECES else ""
            return _waiting(job, f"outputs/{stem}{ending}", f"{why}Превеждам го на заден план и ще се обадя тук, когато е готов.")
        return await self._translate(order, settings, agent_id, opened)

    async def _translate(self, order: dict[str, Any], settings: Settings, agent_id: str | None, opened: Any = None, wait: Any = None) -> dict[str, Any]:
        terms = self._terms_for({"glossary": order.get("glossary")}, agent_id)
        if order["as_pdf"]:
            result = await translate_document_pdf(
                settings, self.llm, order["path"], order["target"], bool(order["with_letterhead"]), order["output_name"],
                order["model"], order["source_lang"], order["context"], terms, wait, opened,
            )  # fmt: skip
            return {**result, "file": result["pdf_path"], "kind": "pdf"}
        result = await translate_document(
            settings, self.llm, order["path"], order["source_lang"], order["target"], order["model"], order["output_name"],
            order["context"], terms, wait,
        )  # fmt: skip
        result.pop("model", None)
        return {**result, "path": result.get("file") or result["pdf_path"], "kind": result.get("type") or "pdf"}

    async def _translate_job(self, job: dict[str, Any], _stop: threading.Event) -> dict[str, Any]:
        assert self.jobs is not None
        settings = self._files_of(job)
        return await self._translate(job["arguments"], settings, job["agent_id"], wait=self.jobs.step_aside)

    async def _letterhead(self, args: dict[str, Any], settings: Settings) -> dict[str, Any]:
        wanted = _flag(args.get("with_letterhead"), default=True)
        if wanted and not letterhead_allowed():
            raise LanguageToolError("шапката се слага само когато човекът каже „сложи шапка“")
        return await asyncio.to_thread(apply_letterhead_pdf, settings, wanted, args.get("artifact_stem"))

    # ------------------------------------------------------------------ transcription

    async def _transcribe(self, args: dict[str, Any], settings: Settings, agent_id: str | None, conversation_id: str | None) -> dict[str, Any]:
        if self.stt is None:
            raise LanguageToolError("разпознаването на реч не е включено на този сървър")
        path = str(args.get("path") or "")
        source = resolve_recording(settings, path)
        language = args.get("language")
        if language and str(language).strip().lower() not in {"auto", "автоматично"}:
            language = normalize_lang(str(language))
        seconds = await asyncio.to_thread(recording_seconds, settings, source)
        if note := too_long(seconds):
            raise LanguageToolError(note)
        long = is_long(seconds, source.stat().st_size)
        if self.jobs is not None and (long or _flag(args.get("background"))):
            job = self.jobs.submit("transcribe", f"Препис на „{source.name}“", {"path": path, "language": language}, agent_id, conversation_id)
            why = f"Записът е дълъг{f', {round(seconds / 60)} минути' if seconds else ''}. " if long else ""
            return _waiting(job, f"outputs/{source.stem}-препис.docx", f"{why}Преписвам го на заден план и ще се обадя тук, когато е готов.")
        return _bounded(await asyncio.to_thread(transcribe_audio, settings, self.stt, path, language))

    async def _transcribe_job(self, job: dict[str, Any], stop: threading.Event) -> dict[str, Any]:
        settings = self._files_of(job)
        order = job["arguments"]
        return _bounded(await asyncio.to_thread(transcribe_audio, settings, self.stt, order["path"], order.get("language"), stop))

    def _files_of(self, job: dict[str, Any]) -> Settings:
        if self.settings_for is None:
            raise LanguageToolError("папката на агента не е намерена")
        return self.settings_for(job["agent_id"])


def _free_name(path: Path) -> Path:
    number = 2
    free = path
    while free.exists():
        free = path.with_name(f"{path.stem} {number}{path.suffix}")
        number += 1
    return free


def _waiting(job: dict[str, Any], path: str, note: str) -> dict[str, Any]:
    """A job instead of a result. The path is where the file will be, so the same card shows it when it is ready."""
    return {
        "job_id": job["id"],
        "status": "queued",
        "title": job["title"],
        "path": path,
        "kind": Path(path).suffix.lstrip("."),
        "message": note,
    }


def _bounded(result: dict[str, Any]) -> dict[str, Any]:
    """Without the path on the server and with a part of the times: the model does not need two hours of them."""
    return {**result, "path": result["file"], "segments": result["segments"][:200], "segment_count": len(result["segments"])}


def job_message(job: dict[str, Any]) -> tuple[str, str]:
    """The title and the words with which a finished job reports to the person."""
    shown = public_job(job)
    if job["status"] != "done":
        return "Не стана", f"{shown['title']} не стана: {shown['error']}."
    lines = [f"{shown['title']} е готов. Файлът е „{Path(str(shown['file'])).name}“ и е в „Библиотека и файлове“."]
    if shown["warning"]:
        lines.append(shown["warning"])
    return "Готово", "\n\n".join(lines)
