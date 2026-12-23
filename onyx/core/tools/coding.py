"""Module 4 local coding tools: write, explain, repair and run code, and exact math.

Code is shown to the person only together with what is known about it: checked, run, or honestly neither.
"""

from __future__ import annotations

import ast
import asyncio
import inspect
import math
import operator
import re
import statistics
import time
from collections.abc import Iterable
from typing import Any

from core.config import Settings
from core.effort import current as effort_now
from core.tools.code_sandbox import SandboxError, SandboxUnavailable, check_in_container, run_code_sandbox, stoppable
from core.tools.code_text import (
    code_blocks,
    language_name,
    missing_package,
    read_error,
    short_error,
    syntax_error,
    unified,
    without_blocks,
)
from core.tools.stat_tests import METHODS as STAT_METHODS
from core.tools.stat_tests import analyze_statistics
from core.tools.tables import CodingError, analyze_data

__all__ = [
    "STAT_METHODS",
    "CodingError",
    "analyze_data",
    "analyze_statistics",
    "compute_math",
    "debug_code",
    "execute_code",
    "explain_code",
    "generate_code",
]

MAX_CODE = 80_000
# Колкото се събира в прозореца на модела заедно с указанието и отговора.
MODEL_CODE = 16_000
MAX_MATH = 500
MAX_VALUE = 1e300
DEBUG_ROUNDS = 3
ANSWER_TOKENS = 1600
EXPLAIN_TOKENS = 700
# Моделът пише бавно на процесор. До този срок се връща най-доброто намерено, вместо общата грешка за изтекло време.
GENERATE_SECONDS = 260
DEBUG_SECONDS = 360
RUNNABLE = {"python", "bash"}
NO_ENVIRONMENT = "няма изолирана среда, в която да се пусне"


def _careful() -> bool:
    """UltraCode: още една поправка, повече кръгове и редът с грешката до резултата."""
    return bool(effort_now().code_check)


class _NoTimeError(CodingError):
    pass


async def generate_code(
    llm: Any,
    prompt: str,
    language: str = "python",
    model: str | None = None,
    *,
    settings: Settings | None = None,
    runner: Any | None = None,
    run: bool = False,
) -> dict[str, Any]:
    """#23: code for a task. Its grammar is checked; a broken one goes back to the model once with the exact error."""
    task = (prompt or "").strip()
    if not task:
        raise CodingError("липсва описание на кода")
    lang = language_name(language)
    deadline = time.monotonic() + GENERATE_SECONDS
    sample = " Накрая добави кратка проверка с примерни стойности, която печата резултата." if run else ""
    extra = " Провери наум граничните случаи и не оставяй недовършени места." if _careful() else ""
    text = await _ask(
        llm,
        model,
        f"Напиши само кода, без обяснение извън коментарите. Език: {lang}. Ако са няколко файла, всеки е в отделен блок ``` "
        f"с името му над блока.{sample}{extra} Задача:\n{task[:4000]}",
        deadline=deadline,
    )
    blocks = code_blocks(text, lang) or [{"language": lang, "name": "", "code": text.strip()}]
    error, note = "", ""
    repairs = 2 if _careful() else 1
    for block in blocks:
        problem, why = await _check(block, settings, runner)
        for _attempt in range(repairs):
            if not problem:
                break
            fixed = await _repair(llm, model, block["code"], block["language"], problem, deadline)
            if not fixed:
                break
            again, why = await _check({**block, "code": fixed}, settings, runner)
            # Неуспехът не влошава нещата: остава последният вариант, с грешката до него.
            block["code"], problem = fixed, again
        if problem is None:
            note = note or why
        elif problem:
            error = error or (f"{block['name']}: " if block["name"] else "") + short_error(problem)
    main = blocks[0]
    checked = not error and not note
    outcome: dict[str, Any] = {}
    if run and checked and len(blocks) == 1 and main["language"] in RUNNABLE:
        outcome = await _until_it_runs(
            llm, model, main["code"], main["language"], "", settings, runner, rounds=3 if _careful() else 2, deadline=deadline
        )
        main["code"] = outcome["fixed_code"] or main["code"]
        error, note = outcome["last_error"], outcome["note"]
    ran = bool(outcome.get("verified"))
    if error:
        summary = f"кодът още има грешка: {error}"
    elif ran:
        summary = "кодът е написан и пуснат без грешка"
    elif checked:
        summary = "кодът е написан и синтаксисът му е проверен, но не е пускан"
    else:
        summary = "кодът е написан, но не е проверен"
    return {
        "capability": 21,
        "language": main["language"],
        "code": main["code"],
        "blocks": blocks,
        "checked": checked and not error,
        "ran": ran,
        "output": outcome.get("output", ""),
        "error": error,
        "note": note,
        "summary": summary,
    }


async def explain_code(
    llm: Any,
    code: str,
    language: str = "python",
    model: str | None = None,
) -> dict[str, Any]:
    """Code Explanation."""
    source = _require_code(code)
    lang = language_name(language)
    explanation = await _ask(
        llm,
        model,
        f"Обясни на български какво прави този {lang} код, стъпка по стъпка, без да измисляш:\n{_for_model(source)}",
        EXPLAIN_TOKENS,
    )
    return {
        "capability": 22,
        "language": lang,
        "explanation": explanation,
        "lines": source.count("\n") + 1,
        "summary": "обяснение на код",
    }


async def debug_code(
    llm: Any,
    code: str,
    error: str = "",
    language: str = "python",
    model: str | None = None,
    *,
    settings: Settings | None = None,
    runner: Any | None = None,
    files: Iterable[str] | None = None,
    run: bool = True,
) -> dict[str, Any]:
    """#24: reproduces the error, asks for a corrected program and runs it again, at most three times.

    ``verified`` is true only when the corrected program really ran to its end in the isolated environment.
    """
    source = _require_code(code)
    lang = language_name(language)
    if lang == "python" and re.match(r"\s*(?:#!.*\b(?:bash|sh)\b)", source):
        lang = "bash"
    outcome = await _until_it_runs(
        llm,
        model,
        source,
        lang,
        (error or "").strip(),
        settings,
        runner,
        rounds=5 if _careful() else DEBUG_ROUNDS,
        files=files,
        run=run,
        deadline=time.monotonic() + DEBUG_SECONDS,
    )
    found = read_error(outcome["error_before"], source)
    diagnosis = outcome["diagnosis"]
    if _careful() and found["line"] and found["around"] and found["around"] not in diagnosis:
        diagnosis = (diagnosis + "\n" if diagnosis else "") + f"Редът с грешката:\n{found['around']}"
    return {
        "capability": 23,
        "language": lang,
        "diagnosis": diagnosis,
        "error_before": outcome["error_before"],
        "fixed_code": outcome["fixed_code"],
        "diff": unified(source, outcome["fixed_code"]) if outcome["fixed_code"] else "",
        "verified": outcome["verified"],
        "output": outcome["output"],
        "files": outcome["files"],
        "last_error": outcome["last_error"],
        "rounds": outcome["rounds"],
        "note": outcome["note"],
        "local": {"notes": outcome["error_before"], "line": found["line"], "type": found["type"]},
        "summary": outcome["summary"],
    }


def execute_code(
    settings: Settings,
    code: str,
    language: str = "python",
    timeout: int = 30,
    runner: Any | None = None,
    files: Iterable[str] | None = None,
    stop: Any | None = None,
) -> dict[str, Any]:
    """#21 and #22: runs a script in the isolated environment, over copies of the person's files when they are given."""
    try:
        result = run_code_sandbox(
            settings, code=code, language=language_name(language), timeout=timeout, runner=runner, files=files, stop=stop
        )
    except SandboxError as exc:
        raise CodingError(str(exc)) from exc
    passed = result["returncode"] == 0
    problem = "" if passed else (result["note"] or short_error(result["stderr"]) or "програмата спря с грешка")
    package = missing_package(result["stderr"])
    if package:
        result["note"] = f"Липсва пакетът {package}. Средата е без интернет и не може да го инсталира."
    charts = [item for item in result.get("files") or [] if str(item.get("name") or "").lower().endswith((".png", ".jpg", ".jpeg", ".svg", ".webp"))]
    payload = {
        "capability": 24,
        **result,
        "passed": passed,
        "error": problem,
        "charts": charts,
        "summary": "кодът мина" if passed else f"кодът върна грешка: {problem}",
    }
    if _careful() and not passed:
        found = read_error(result.get("stderr") or "", code)
        payload["local"] = {"line": found["line"], "type": found["type"], "around": found["around"]}
    return payload


# --------------------------------------------------------------------------- the repair loop


async def _until_it_runs(
    llm: Any,
    model: str | None,
    source: str,
    lang: str,
    symptom: str,
    settings: Settings | None,
    runner: Any | None,
    *,
    rounds: int,
    deadline: float,
    files: Iterable[str] | None = None,
    run: bool = True,
) -> dict[str, Any]:
    brought = list(files or [])
    result: dict[str, Any] = {
        "diagnosis": "", "error_before": "", "fixed_code": "", "verified": False, "output": "", "files": [],
        "last_error": "", "rounds": 0, "note": "", "summary": "",
    }
    trial = await _try(source, lang, settings, runner, brought, run)
    if trial["error"]:
        result["error_before"] = trial["error"]
    elif trial["ran"] and not symptom:
        result.update(verified=True, output=trial["output"], files=trial["files"])
        result["summary"] = "кодът тръгва без грешка"
        return result
    else:
        # Програмата върви, но не прави каквото трябва: за модела важи казаното от човека и показаното от нея.
        result["error_before"] = symptom
    current, error, shown = source, trial["error"] or symptom, trial["output"]
    said = symptom if symptom and symptom != error else ""
    for number in range(1, rounds + 1):
        try:
            answer = await _ask(llm, model, _debug_prompt(current, lang, error, said, shown), deadline=deadline)
        except _NoTimeError:
            if number == 1:
                raise
            break
        fixed = next((block["code"] for block in code_blocks(answer, lang) if block["language"] == lang), "")
        result["rounds"] = number
        result["diagnosis"] = result["diagnosis"] or without_blocks(answer)
        if not fixed or fixed.strip() == current.strip():
            break
        current = result["fixed_code"] = fixed
        trial = await _try(fixed, lang, settings, runner, brought, run)
        result.update(last_error=trial["error"], output=trial["output"], files=trial["files"])
        if not trial["error"]:
            result["verified"] = trial["ran"]
            break
        error, shown = trial["error"], trial["output"]
    result["note"] = _debug_note(result, source, trial, run)
    if result["verified"]:
        result["summary"] = "поправено и проверено с пускане"
    elif result["fixed_code"]:
        result["summary"] = "има предложена поправка, но тя не е проверена" if not result["last_error"] else "поправката още дава грешка"
    else:
        result["summary"] = short_error(result["error_before"]) or "няма намерена поправка"
    return result


async def _try(
    code: str, lang: str, settings: Settings | None, runner: Any | None, files: list[str], run: bool
) -> dict[str, Any]:
    """{error, ran, output, files, why}: grammar first, because that needs no container."""
    outcome: dict[str, Any] = {"error": syntax_error(code, lang) or "", "ran": False, "output": "", "files": [], "why": ""}
    if outcome["error"]:
        return outcome
    if not run:
        return {**outcome, "why": "пускането не е разрешено"}
    if settings is None:
        return {**outcome, "why": NO_ENVIRONMENT}
    if lang not in RUNNABLE:
        return {**outcome, "why": "тук се пускат само Python и Bash"}
    try:
        done = await stoppable(run_code_sandbox, settings, code=code, language=lang, runner=runner, files=files)
    except SandboxUnavailable:
        return {**outcome, "why": NO_ENVIRONMENT}
    except SandboxError as exc:
        return {**outcome, "why": str(exc)}
    error = "" if done["returncode"] == 0 else (done["stderr"].strip()[-3000:] or done["note"] or "програмата спря с грешка")
    if done["timed_out"]:
        error = done["note"]
    return {**outcome, "ran": True, "error": error, "output": done["stdout"], "files": done["files"]}


def _debug_prompt(code: str, lang: str, error: str, said: str, shown: str) -> str:
    found = read_error(error, code)
    where = f"\nРедът с грешката:\n{found['around']}" if found["around"] else ""
    extra = f"\nЧовекът казва: {said[:600]}" if said else ""
    output = f"\nПрограмата отпечата:\n{shown[-600:]}" if shown.strip() else ""
    return (
        "Намери грешката и предложи поправка. Първо обясни на български с едно-две изречения каква е причината, после дай "
        f"целия поправен код в един блок ```{lang}. Запази останалото както е.\n\nКод:\n```{lang}\n{_for_model(code)}\n```\n\n"
        f"Грешка или симптом:\n{error[-1500:] or '(няма)'}{where}{extra}{output}"
    )


def _debug_note(result: dict[str, Any], source: str, trial: dict[str, Any], run: bool) -> str:
    notes = []
    fixed = result["fixed_code"]
    if not fixed:
        notes.append("Не се получи поправен код.")
    elif result["last_error"]:
        notes.append(f"Поправката не е успешна: {short_error(result['last_error'])}")
    elif not result["verified"]:
        notes.append(f"Поправката не е проверена: {trial['why'] or NO_ENVIRONMENT}.")
    kept = [line for line in fixed.splitlines() if line.strip()]
    if fixed and len(kept) * 2 < len([line for line in source.splitlines() if line.strip()]):
        notes.append("Поправката маха голяма част от кода. Прегледай я, преди да я ползваш.")
    return " ".join(notes)


async def _check(block: dict[str, str], settings: Settings | None, runner: Any | None) -> tuple[str | None, str]:
    """(error, reason): "" is right, None means nobody checked it and the reason says why."""
    problem = syntax_error(block["code"], block["language"])
    if problem is not None:
        return problem, ""
    if settings is None:
        return None, "Кодът не е проверен: " + NO_ENVIRONMENT + "."
    try:
        problem = await stoppable(check_in_container, settings, block["code"], block["language"], runner=runner)
    except SandboxError:
        return None, "Кодът не е проверен: " + NO_ENVIRONMENT + "."
    return problem, "" if problem is not None else "Кодът не е проверен: за този език няма проверка тук."


async def _repair(llm: Any, model: str | None, code: str, lang: str, problem: str, deadline: float) -> str:
    found = read_error(problem, code)
    around = f"\n{found['around']}" if found["around"] else ""
    prompt = (
        f"Кодът има грешка: {problem}{around}\nВърни целия поправен код в един блок ```{lang}, без обяснения.\n"
        f"```{lang}\n{_for_model(code)}\n```"
    )
    try:
        answer = await _ask(llm, model, prompt, deadline=deadline)
    except _NoTimeError:
        return ""
    fixed = next((block["code"] for block in code_blocks(answer, lang)), "" if "```" in answer else answer.strip())
    return fixed if fixed.strip() != code.strip() else ""


async def _ask(llm: Any, model: str | None, prompt: str, tokens: int = ANSWER_TOKENS, deadline: float | None = None) -> str:
    if llm is None:
        raise CodingError("локалният модел не е на разположение")
    extra: dict[str, Any] = {}
    if "options" in inspect.signature(llm.chat).parameters:
        extra["options"] = {"num_predict": tokens, "temperature": 0.2}
    asked = llm.chat([{"role": "user", "content": prompt}], model=model, stream=False, **extra)
    try:
        text = await (asked if deadline is None else asyncio.wait_for(asked, timeout=max(0.1, deadline - time.monotonic())))
    except TimeoutError as exc:
        raise _NoTimeError("времето за писане на кода не стигна. Опитай с по-малка задача") from exc
    cleaned = str(text or "").strip()
    if not cleaned:
        raise CodingError("локалният модел върна празен отговор")
    return cleaned


def _require_code(code: str) -> str:
    source = code or ""
    if not source.strip():
        raise CodingError("празен код")
    if len(source) > MAX_CODE:
        raise CodingError("кодът е твърде дълъг")
    return source


def _for_model(code: str) -> str:
    return code if len(code) <= MODEL_CODE else f"{code[:MODEL_CODE]}\n# … останалата част не се събира"


# --------------------------------------------------------------------------- exact math

_BINOPS = {
    ast.Add: operator.add,
    ast.Sub: operator.sub,
    ast.Mult: operator.mul,
    ast.Div: operator.truediv,
    ast.FloorDiv: operator.floordiv,
    ast.Mod: operator.mod,
    ast.Pow: operator.pow,
}
_UNARY = {ast.UAdd: operator.pos, ast.USub: operator.neg}
_FUNCS = {
    "abs": abs,
    "round": lambda value, places=0: round(value, int(places)),
    "min": min,
    "max": max,
    "sum": lambda *values: math.fsum(values),
    "mean": lambda *values: statistics.fmean(values),
    "median": lambda *values: statistics.median(values),
    "stdev": lambda *values: statistics.stdev(values),
    "sqrt": math.sqrt,
    "sin": math.sin,
    "cos": math.cos,
    "tan": math.tan,
    "log": math.log,
    "log10": math.log10,
    "exp": math.exp,
    "floor": math.floor,
    "ceil": math.ceil,
    "pow": math.pow,
    "fabs": math.fabs,
    "pct": lambda value: value / 100,
}
_FUNCS_BG = {"корен": "sqrt", "средно": "mean", "медиана": "median", "сума": "sum", "закръгли": "round", "мин": "min", "макс": "max"}
_SIGNS = str.maketrans({"×": "*", "·": "*", "÷": "/", "−": "-", "–": "-", "—": "-", "\u00a0": " ", "\u202f": " "})


def compute_math(expression: str, variables: dict[str, Any] | None = None) -> dict[str, Any]:
    """A formula with a safe AST evaluator. No eval(). Understands ``^``, 15% and a decimal comma."""
    raw = (expression or "").strip()
    if not raw:
        raise CodingError("липсва израз")
    if len(raw) > MAX_MATH:
        raise CodingError("изразът е твърде дълъг")
    names = {str(key): _as_number(value) for key, value in (variables or {}).items()}
    try:
        value = _eval_math(ast.parse(_plain_math(raw), mode="eval").body, names)
    except CodingError:
        raise
    except ZeroDivisionError as exc:
        raise CodingError("в израза се дели на нула") from exc
    except OverflowError as exc:
        raise CodingError("резултатът е твърде голям") from exc
    except SyntaxError as exc:
        raise CodingError("изразът не е записан правилно") from exc
    except (ValueError, TypeError, statistics.StatisticsError, RecursionError, MemoryError) as exc:
        raise CodingError("изразът не може да се сметне с тези числа") from exc
    if not math.isfinite(value):
        raise CodingError("резултатът не е крайно число")
    return {
        "capability": 26,
        "expression": raw,
        "variables": names,
        "value": value,
        "summary": f"{raw} = {value:.12g}",
    }


def _plain_math(text: str) -> str:
    """„2^3“, „15% * 200“ and „1,5 + 2“ as Python writes them. In „max(1,2)“ the comma still separates."""
    text = text.translate(_SIGNS).strip().rstrip("=?").replace("^", "**")
    # Интервалът дели хиляди само пред точно три цифри.
    text = re.sub(r"(?<=\d) (?=\d{3}(?!\d))", "", text)
    out, inside = [], []
    for index, char in enumerate(text):
        if char == "(":
            # Скоба след име е списък от аргументи, иначе е просто скоба.
            inside.append(bool(re.search(r"[^\W\d]\w*\s*$", text[:index])))
        elif char == ")" and inside:
            inside.pop()
        digits = 0 < index < len(text) - 1 and text[index - 1].isdigit() and text[index + 1].isdigit()
        out.append("." if char == "," and digits and not any(inside) else char)
    # „15% * 200“ е процент, „10 % 3“ и „10%3“ са остатък.
    return re.sub(r"(\d+(?:\.\d+)?|\))\s*%(?!\s*[\w(])", _percent, "".join(out))


def _percent(match: re.Match[str]) -> str:
    return ")/100" if match[1] == ")" else f"pct({match[1]})"


def _eval_math(node: ast.AST, names: dict[str, float]) -> float:
    if isinstance(node, ast.Constant) and isinstance(node.value, (int, float)) and not isinstance(node.value, bool):
        return float(node.value)
    if isinstance(node, ast.Name):
        if node.id in names:
            return names[node.id]
        if node.id == "pi":
            return math.pi
        if node.id == "e":
            return math.e
        raise CodingError(f"непозната променлива: {node.id}")
    if isinstance(node, ast.UnaryOp) and type(node.op) in _UNARY:
        return float(_UNARY[type(node.op)](_eval_math(node.operand, names)))
    if isinstance(node, ast.BinOp) and type(node.op) in _BINOPS:
        left = _eval_math(node.left, names)
        right = _eval_math(node.right, names)
        if isinstance(node.op, (ast.Add, ast.Sub)) and _is_percent(node.right):
            # „200 + 15%“ е 230, както го казва човек.
            right *= left
        # Всичко е с плаваща запетая, затова и голяма степен е една бърза стъпка; граница има само резултатът.
        return _real(_BINOPS[type(node.op)](left, right))
    if isinstance(node, ast.Call) and isinstance(node.func, ast.Name):
        function = _FUNCS.get(_FUNCS_BG.get(node.func.id.lower(), node.func.id))
        if function is None:
            raise CodingError("изразът съдържа непозволена операция")
        if node.keywords:
            raise CodingError("именувани аргументи не се приемат")
        return _real(function(*[_eval_math(arg, names) for arg in node.args]))
    raise CodingError("изразът съдържа непозволена операция")


def _is_percent(node: ast.AST) -> bool:
    return isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id == "pct"


def _real(value: Any) -> float:
    if isinstance(value, complex):
        raise CodingError("резултатът не е реално число")
    number = float(value)
    if abs(number) > MAX_VALUE:
        raise CodingError("резултатът е твърде голям")
    return number


def _as_number(value: Any) -> float:
    if isinstance(value, bool) or value is None:
        raise CodingError("променливите трябва да са числа")
    if isinstance(value, str):
        value = value.strip().replace("\u00a0", "").replace(" ", "")
        value = value.replace(",", ".") if value.count(",") == 1 and "." not in value else value
    try:
        number = float(value)
    except (TypeError, ValueError) as exc:
        raise CodingError("променливите трябва да са числа") from exc
    if not math.isfinite(number):
        raise CodingError("променливите трябва да са крайни числа")
    return number
