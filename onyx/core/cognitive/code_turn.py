"""Code and tables in a conversation: the clear requests are done at once, and what really came out is shown as it is.

A small model likes to retype a program or „remember“ its output. So a finished run is written here from the result
itself, and when the model writes the answer, the checked code, the real output and the computed figures are added
word for word if it left them out.
"""

from __future__ import annotations

import asyncio
import re
from collections.abc import Awaitable, Callable
from typing import Any

from core.domain.code_intent import TABLE_TOOLS, CodeRequest
from core.textmatch import evidence_numbers, without_orders
from core.tools.code_text import short_error
from core.tools.documents import DocumentError
from core.tools.tables import CodingError, describe_file, format_number, shown_number

RUN_TOOLS = {"execute_code", "code_sandbox"}
# Тези работят върху файл или проект, който вече съществува; пътят в резултата им не е нов файл.
NO_NEW_FILE = {*TABLE_TOOLS, "codex", "analyze_image", "analyze_video", "extract_ocr"}
STATUS = {
    "execute_code": "Пускам кода",
    "debug_code": "Търся грешката и проверявам поправката",
    "generate_code": "Пиша кода и го проверявам",
    "analyze_data": "Смятам по таблицата",
    "analyze_statistics": "Проверявам данните статистически",
}
WAITS = "Това иска твоето одобрение, преди да се изпълни. Ще го намериш при действията, които чакат одобрение."
READY = (
    "Готова сметка от файла на човека. Числата са точни: не ги преизчислявай, не ги закръгляй и не добавяй други. "
    "Отговори на въпроса с тях и спомени бележките, ако променят смисъла."
)
RAN = "Програмата на човека вече е пусната. Това е истинският ѝ изход: не го променяй и не измисляй друг. Отговори на въпроса по него."
MAX_SHOWN = 6000

Run = Callable[[str, dict[str, Any]], Awaitable[dict[str, Any]]]


async def handle(request: CodeRequest, run: Run, settings: Any) -> tuple[list[dict[str, Any]], str]:
    """(results, the whole answer or "" when the model has to say something about them)."""
    if request.files:
        return await _script_over_files(request, run, settings)
    result = await run(request.tool, request.arguments)
    if not result.get("ok"):
        return [result], _failed(request.tool, result)
    return [result], "" if request.talk else answer(result)


async def _script_over_files(request: CodeRequest, run: Run, settings: Any) -> tuple[list[dict[str, Any]], str]:
    """„Сметни с Python средната цена от файла“: a script for exactly this file, then a run, then at most a repair."""
    try:
        hints = "\n".join([await asyncio.to_thread(describe_file, settings, name) for name in request.files])
    except (CodingError, DocumentError) as exc:
        return [], f"Файлът не можа да се прочете: {exc}."
    prompt = f"{request.arguments['prompt']}\n\n{hints}\nПрочети данните от файла, не ги преписвай в кода. Отпечатай резултата с кратък текст на български."
    written = await run("generate_code", {**request.arguments, "prompt": prompt})
    if not written.get("ok"):
        return [written], _failed("generate_code", written)
    code = written["result"]["code"]
    ran = await run("execute_code", {"code": code, "language": "python", "files": request.files})
    if not ran.get("ok"):
        return [written, ran], f"{answer(written)}\n\n{_failed('execute_code', ran)}"
    if not ran["result"]["passed"]:
        ran = await run("debug_code", {"code": code, "language": "python", "files": request.files})
        return [written, ran], answer(ran) if ran.get("ok") else _failed("debug_code", ran)
    return [written, ran], f"{answer(ran)}\n\n{_block(code, 'python')}"


def block(item: dict[str, Any]) -> str:
    """The result for the prompt, short and once. Names in a table may come from strangers, so orders in them are left out."""
    return f"{READY if item.get('tool') in TABLE_TOOLS else RAN}\n{without_orders(answer(item))}"


def answer(item: dict[str, Any]) -> str:
    """The result in the words of a person, with the code and the output exactly as they are."""
    tool, result = item.get("tool"), item.get("result") or {}
    if tool in RUN_TOOLS:
        return _ran(result)
    if tool == "debug_code":
        return _repaired(result)
    if tool == "generate_code":
        return _written(result)
    if tool == "explain_code":
        return str(result.get("explanation") or "")
    if tool == "compute_math":
        return f"{result.get('summary')}"
    return str(result.get("table") or "") if tool in TABLE_TOOLS else ""


def with_proof(reply: str, results: list[dict[str, Any]]) -> str:
    """The model's answer, plus whatever it was given to show and did not."""
    for item in results:
        tool, result = item.get("tool"), item.get("result")
        if not item.get("ok") or not isinstance(result, dict):
            continue
        if tool in RUN_TOOLS and result.get("stdout", "").strip() and not _has(reply, result["stdout"]):
            reply += f"\n\nИзход от програмата:\n{_block(result['stdout'], 'text')}"
        elif tool in RUN_TOOLS and not result.get("passed") and str(result.get("error") or "") not in reply:
            reply += f"\n\nПрограмата спря с грешка: {result.get('error')}"
        elif tool == "generate_code" and not all(_has(reply, block["code"]) for block in result.get("blocks") or []):
            reply += f"\n\n{_written(result)}"
        elif tool == "debug_code" and result.get("fixed_code") and not _has(reply, result["fixed_code"]):
            reply += f"\n\n{_repaired({**result, 'diagnosis': ''})}"
        elif tool in TABLE_TOOLS and not _shows_figures(reply, result):
            reply += f"\n\n**Сметнато от файла**\n\n{result['table']}"
    return reply.strip()


def new_files(item: dict[str, Any]) -> list[dict[str, Any]]:
    """What a run created, in the shape of a file card."""
    result = item.get("result") if item.get("ok") else None
    files = result.get("files") if isinstance(result, dict) else None
    if item.get("tool") not in {*RUN_TOOLS, "debug_code"} or not isinstance(files, list):
        return []
    return [{"kind": str(row["name"]).rsplit(".", 1)[-1].lower(), "name": row["name"], "path": row["path"]} for row in files]


def _failed(tool: str, result: dict[str, Any]) -> str:
    if result.get("queued"):
        return WAITS
    if result.get("decision") == "block":
        return "Това действие е забранено за този агент в разрешенията му."
    start = {"execute_code": "Кодът не е пуснат", "debug_code": "Поправката не се получи", "generate_code": "Кодът не е написан"}.get(tool, "Не се получи")
    return f"{start}: {str(result.get('error') or 'неизвестна причина').rstrip('.')}."


def _ran(result: dict[str, Any]) -> str:
    output = _block(result["stdout"], "text") if str(result.get("stdout") or "").strip() else ""
    if result.get("passed"):
        text = f"Пуснах кода. Резултатът е:\n\n{output}" if output else "Пуснах кода. Завърши без грешка и не отпечата нищо."
    else:
        text = f"Пуснах кода, но спря с грешка: {result.get('error')}" + (f"\n\nПреди това отпечата:\n\n{output}" if output else "")
    return "\n\n".join(part for part in (text, _notes(result)) if part)


def _repaired(result: dict[str, Any]) -> str:
    parts = [str(result.get("diagnosis") or "").strip()]
    if result.get("error_before") and result.get("fixed_code"):
        parts.insert(0, f"Грешката беше: {short_error(result['error_before'])}")
    if result.get("fixed_code"):
        parts.append(f"Поправен код:\n\n{_block(result['fixed_code'], result.get('language') or 'python')}")
    if result.get("verified"):
        shown = str(result.get("output") or "").strip()
        started = "Пуснах поправения код" if result.get("fixed_code") else "Пуснах кода и той работи без грешка"
        parts.append(f"{started}. Резултатът е:\n\n{_block(result['output'], 'text')}" if shown else f"{started}. Завърши без грешка и не отпечата нищо.")
    return "\n\n".join(part for part in (*parts, _notes(result)) if part)


def _written(result: dict[str, Any]) -> str:
    parts = []
    for block in result.get("blocks") or [{"code": result.get("code") or "", "language": result.get("language") or "", "name": ""}]:
        parts.append((f"**{block['name']}**\n\n" if block["name"] else "") + _block(block["code"], block["language"]))
    if result.get("ran"):
        shown = str(result.get("output") or "").strip()
        parts.append(f"Пуснах го и излезе:\n\n{_block(result['output'], 'text')}" if shown else "Пуснах го и завърши без грешка.")
    elif result.get("error"):
        parts.append(f"Внимание: в кода още има грешка – {result['error']}")
    elif result.get("checked"):
        parts.append("Синтаксисът е проверен. Кодът не е пускан.")
    return "\n\n".join([*parts, *([result["note"]] if result.get("note") else [])])


def _notes(result: dict[str, Any]) -> str:
    names = ", ".join(str(row["name"]) for row in result.get("files") or [])
    return "\n\n".join(part for part in (f"Създадени файлове: {names}." if names else "", str(result.get("note") or "")) if part)


def _block(text: str, language: str) -> str:
    text = text.strip("\n")
    if len(text) > MAX_SHOWN:
        text = f"{text[:MAX_SHOWN]}\n… (показано е началото)"
    # Кодът може сам да съдържа ограждение; тогава външното е по-дълго.
    longest = max((len(found) for found in re.findall(r"`{3,}", text)), default=2)
    fence = "`" * max(3, longest + 1)
    return f"{fence}{language}\n{text}\n{fence}"


def _has(reply: str, text: str) -> bool:
    return re.sub(r"\s+", "", text)[:MAX_SHOWN] in re.sub(r"\s+", "", reply)


def _shows_figures(reply: str, result: dict[str, Any]) -> bool:
    """Whether the answer carries the figures that answer the question: every group, or the method with its result."""
    if result.get("method"):
        said = reply.lower()
        method = str(result["method"]).split("(")[0].split(" с ")[0].strip().lower()
        return method in said and re.search(r"\bp\s*[<=≥>]", said) is not None and str(result["n"]) in evidence_numbers(reply)
    have, target = evidence_numbers(reply), result.get("target")
    groups, top = result.get("groups") or [], result.get("top") or []
    wanted = [shown_number(item["value"]) for item in groups[:6]] + [str(row[target]) for row in top[:3] if target in row]
    # Връзката е втори въпрос в същото изречение; търси се в отговора само ако е сметната заради него.
    table = str(result.get("table") or "")
    linked = [value for value in (result.get("correlation") or {}).values() if value is not None and f"коефициент {format_number(value, 3)} " in table]
    if wanted or linked:
        # „1,000“ би се прочело като хиляда, затова връзката се търси и с два знака.
        return all((evidence_numbers(value) | _rounded(value)) & have for value in wanted) and all(
            evidence_numbers(f"{format_number(value, 3)} {abs(value):.2f}") & have for value in linked
        )
    stats = (result.get("numeric") or {}).get(target)
    known = [shown_number(stats[key]) for key in ("mean", "median", "sum", "min", "max")] if stats else [table]
    return any((evidence_numbers(value) | _rounded(value)) & have for value in known)


def _rounded(value: str) -> set[str]:
    """„150 000,40“ told as „150 000“ is still the figure from the file. A share under one is not rounded away."""
    numbers = evidence_numbers(value)
    return {f"{float(number):.0f}" for number in numbers if float(number) >= 100} if len(numbers) == 1 else set()
