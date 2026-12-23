"""The chat side of Module 7: a clear request to transcribe, translate or put the letterhead is done at once.

The request is read by code (core/domain/language_intent), the work goes through ToolRegistry.run with all its
permissions, and the answer is written here, so nothing is said to be ready before it is.
"""

from __future__ import annotations

import asyncio
from collections.abc import Callable
from pathlib import Path
from typing import Any

from core import progress
from core.domain.language_intent import LanguageRequest, read_request, with_history
from core.jobs import plain_error
from core.tools.languages import UNKNOWN, detect_language, name_bg
from core.tools.transcribe import length_words

Emit = Callable[[dict[str, Any]], None]
SHOWN_CHARS = 3500
WHICH_ONE = "Не виждам за кой файл или текст говориш. Прикачи го или го постави тук и ми кажи на кой език го искаш."
CHECK_HEARD = "Имената, датите и сумите понякога се чуват грешно. Провери ги по записа, преди да ги ползваш."


async def answer_language(engine: Any, turn: Any, emit: Emit) -> bool:
    """True when the whole answer is ready. False leaves the message to the model, sometimes with a transcript added."""
    request = read_request(turn.message)
    if request and request.needs_history:
        request = with_history(request, engine.memory.session_history(turn.session_id)[:-1])
    if request is None:
        return False
    if request.tool in {"", "detect_language"}:
        turn.reply = await _which_language(engine, turn, request.arguments) if request.tool else WHICH_ONE
        turn.result["route"] = "language"
        return True
    if request.tool == "translate_text" and "text" in request.arguments and (told := progress.current()):
        told.write = lambda text: emit({"token": text})
    try:
        result = await _run(engine, turn, emit, request.tool, request.arguments)
    finally:
        if told := progress.current():
            told.write = None
    payload = result.get("result") if result.get("ok") else None
    if payload is None:
        turn.reply = _why_not(result)
    elif payload.get("job_id"):
        turn.reply = str(payload["message"])
        _keep_file(turn, payload)
        if request.model_answers or request.then_translate_to:
            turn.reply += " След това ми кажи какво да направя с него."
    elif request.model_answers:
        # Преписът влиза в материала и моделът отговаря на самия въпрос.
        turn.tool_results.append(result)
        return False
    else:
        turn.reply = await _finished(engine, turn, emit, request, payload)
    turn.result.update(command=request.tool, route="language", tools_used=[request.tool])
    return True


async def _which_language(engine: Any, turn: Any, arguments: dict[str, Any]) -> str:
    """Told by code (core/tools/languages). When it is not sure, it says so."""
    path = str(arguments.get("path") or "")
    try:
        text = str(arguments.get("text") or "") or await engine.tools.language.text_of(path, turn.agent_id or None)
    except Exception as exc:  # noqa: BLE001 - причината се казва с думи
        return f"Не можах да отворя файла: {plain_error(exc).rstrip('.')}."
    code = await asyncio.to_thread(detect_language, text)
    if code == UNKNOWN:
        return "Не мога да позная езика със сигурност. Дай ми малко повече текст."
    return f"{'Документът' if path else 'Текстът'} е на {name_bg(code)}."


async def _run(engine: Any, turn: Any, emit: Emit, tool: str, arguments: dict[str, Any]) -> dict[str, Any]:
    if turn.allowed and tool not in turn.allowed:
        return {"ok": False, "decision": "block"}
    first = {"transcribe_audio": "Слушам записа", "apply_letterhead_pdf": "Подготвям документа"}.get(tool, "Превеждам")
    emit({"status": first})
    return await engine._patiently(
        engine.tools.run(tool, arguments, agent_id=turn.agent_id or None, conversation_id=str(turn.session_id)), emit, first
    )


def _why_not(result: dict[str, Any]) -> str:
    if result.get("queued"):
        return "За това ми трябва твоето одобрение. Отвори „Одобрения“, потвърди го и ще го направя."
    if result.get("decision") == "block":
        return "Това действие е спряно за този агент. Можеш да го разрешиш в неговите настройки."
    reason = plain_error(RuntimeError(str(result.get("error") or ""))).rstrip(".")
    return f"Не стана: {reason}."


async def _finished(engine: Any, turn: Any, emit: Emit, request: LanguageRequest, payload: dict[str, Any]) -> str:
    if request.tool == "transcribe_audio":
        if request.then_translate_to and request.then_translate_to != payload.get("language"):
            _keep_file(turn, payload)
            translated = await _run(
                engine, turn, emit, "translate_text", {"document_path": payload["path"], "target_lang": request.then_translate_to}
            )
            done = translated.get("result") if translated.get("ok") else None
            if done is None:
                return f"{_transcript(payload)}\n\nПреводът на преписа не стана. {_why_not(translated)}"
            _keep_file(turn, done)
            if done.get("job_id"):
                return f"{_transcript(payload)}\n\n{done['message']}"
            return f"{_translated(done)}\n\n{str(done.get('text') or '')[:SHOWN_CHARS]}\n\n{CHECK_HEARD}"
        _keep_file(turn, payload)
        return _transcript(payload)
    if request.tool == "translate_text" and "text" in request.arguments:
        return "\n\n".join(filter(None, [payload["text"], payload.get("warning")]))
    _keep_file(turn, payload)
    if request.tool == "apply_letterhead_pdf":
        name = Path(str(payload["pdf_path"])).name
        return f"{'Сложих шапката на' if payload.get('with_letterhead') else 'Махнах шапката от'} „{name}“."
    return _translated(payload)


def _keep_file(turn: Any, payload: dict[str, Any]) -> None:
    """The card with the file, in the shape every other tool uses."""
    from core.cognitive.turn import _file_from_tool

    if card := _file_from_tool(payload):
        turn.result["file"] = card


def _transcript(payload: dict[str, Any]) -> str:
    details = ", ".join(filter(None, [length_words(float(payload["duration"])), name_bg(str(payload["language"]))]))
    text = str(payload["text"])
    lines = [f"**Препис** ({details})", _to_sentence(text, SHOWN_CHARS)]
    if payload.get("cut") or len(text) > SHOWN_CHARS:
        lines.append(f"Това е началото. Целият препис е във файла „{Path(str(payload['file'])).name}“.")
    return "\n\n".join([*lines, CHECK_HEARD])


def _translated(payload: dict[str, Any]) -> str:
    source, target = name_bg(str(payload.get("source_lang") or "")), name_bg(str(payload.get("target_lang") or ""))
    languages = " ".join(filter(None, [f"от {source}" if source else "", f"на {target}" if target else ""]))
    name = Path(str(payload.get("pdf_path") or payload.get("path") or "")).name
    lines = [f"Преводът {languages} е готов и е записан в „{name}“."]
    if payload.get("warning"):
        lines.append(str(payload["warning"]))
    return "\n\n".join(lines)


def _to_sentence(text: str, limit: int) -> str:
    if len(text) <= limit:
        return text
    cut = text[:limit]
    return cut[: max(cut.rfind(". "), cut.rfind("\n"), limit // 2) + 1].rstrip()
