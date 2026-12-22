"""Module 4 local coding tools: generate, explain, debug, execute, analyze, math."""

from __future__ import annotations

import ast
import csv
import json
import math
import operator
import statistics
from pathlib import Path
from typing import Any

from core.config import Settings
from core.tools.code_sandbox import SandboxError, run_code_sandbox
from core.tools.documents import DocumentError, resolve_inside, workspace_paths

MAX_CODE = 80_000
MAX_MATH = 500
MAX_ROWS = 5_000


class CodingError(RuntimeError):
    pass


async def generate_code(
    llm: Any,
    prompt: str,
    language: str = "python",
    model: str | None = None,
) -> dict[str, Any]:
    """#21 Code Generation via the local Ollama coder/core model."""
    task = (prompt or "").strip()
    if not task:
        raise CodingError("липсва описание на кода")
    lang = (language or "python").strip().lower() or "python"
    text = await _ask(
        llm,
        model,
        "Напиши само кода, без обяснение извън коментарите. Език: "
        f"{lang}. Задача:\n{task[:4000]}",
    )
    code = _extract_code(text)
    return {"capability": 21, "language": lang, "code": code, "model": model or "", "summary": f"генериран {lang} код"}


async def explain_code(
    llm: Any,
    code: str,
    language: str = "python",
    model: str | None = None,
) -> dict[str, Any]:
    """#22 Code Explanation."""
    source = _require_code(code)
    lang = (language or "python").strip().lower() or "python"
    explanation = await _ask(
        llm,
        model,
        f"Обясни на български какво прави този {lang} код, стъпка по стъпка, без да измисляш:\n{source}",
    )
    return {
        "capability": 22,
        "language": lang,
        "explanation": explanation,
        "lines": source.count("\n") + 1,
        "model": model or "",
        "summary": "обяснение на код",
    }


async def debug_code(
    llm: Any,
    code: str,
    error: str = "",
    language: str = "python",
    model: str | None = None,
) -> dict[str, Any]:
    """#23 Debugging: local diagnosis plus a suggested fix."""
    source = _require_code(code)
    lang = (language or "python").strip().lower() or "python"
    symptom = (error or "").strip()
    local = _local_debug(source, symptom, lang)
    advice = await _ask(
        llm,
        model,
        "Намери грешката и предложи поправка. Код:\n"
        f"{source}\n\nГрешка или симптом:\n{symptom or '(няма)'}\n\nЛокален анализ:\n{local['notes']}",
    )
    return {
        "capability": 23,
        "language": lang,
        "diagnosis": advice,
        "local": local,
        "model": model or "",
        "summary": local["summary"],
    }


def execute_code(
    settings: Settings,
    code: str,
    language: str = "python",
    timeout: int = 30,
    runner: Any | None = None,
) -> dict[str, Any]:
    """#24 Code Execution through the existing isolated sandbox."""
    try:
        result = run_code_sandbox(settings, code=code, language=language, timeout=timeout, runner=runner)
    except SandboxError as exc:
        raise CodingError(str(exc)) from exc
    return {
        "capability": 24,
        **result,
        "passed": result.get("returncode") == 0,
        "summary": "кодът мина" if result.get("returncode") == 0 else "кодът върна грешка",
    }


def analyze_data(settings: Settings, path: str, target: str | None = None) -> dict[str, Any]:
    """#25 Data Analysis over a local CSV or JSON table."""
    paths = workspace_paths(settings)
    paths["root"].mkdir(parents=True, exist_ok=True)
    try:
        source = resolve_inside(paths["root"], path)
    except DocumentError as exc:
        raise CodingError(str(exc)) from exc
    if not source.is_file():
        raise CodingError(f"файлът липсва: {source.name}")
    rows = _load_table(source)
    if not rows:
        raise CodingError("таблицата е празна")
    columns = list(rows[0].keys())
    numeric = {name: _numeric_column(rows, name) for name in columns}
    stats = {
        name: _describe(values)
        for name, values in numeric.items()
        if values
    }
    chosen = (target or "").strip()
    correlation = None
    if chosen and chosen in stats:
        correlation = {
            name: _pearson(numeric[chosen], numeric[name])
            for name in stats
            if name != chosen and numeric[name]
        }
    preview = rows[:8]
    return {
        "capability": 25,
        "path": str(source.relative_to(paths["root"])),
        "rows": len(rows),
        "columns": columns,
        "numeric": stats,
        "target": chosen or None,
        "correlation": correlation,
        "preview": preview,
        "summary": f"{len(rows)} реда, {len(columns)} колони",
    }


def compute_math(expression: str, variables: dict[str, Any] | None = None) -> dict[str, Any]:
    """#26 Mathematical Computation with a safe AST evaluator. No eval()."""
    raw = (expression or "").strip()
    if not raw:
        raise CodingError("липсва израз")
    if len(raw) > MAX_MATH:
        raise CodingError("изразът е твърде дълъг")
    names = {str(key): _as_number(value) for key, value in (variables or {}).items()}
    try:
        tree = ast.parse(raw, mode="eval")
        value = _eval_math(tree.body, names)
    except CodingError:
        raise
    except Exception as exc:
        raise CodingError(f"изразът не може да се сметне: {exc}") from exc
    if isinstance(value, float) and not math.isfinite(value):
        raise CodingError("резултатът не е крайно число")
    return {
        "capability": 26,
        "expression": raw,
        "variables": names,
        "value": value,
        "summary": f"{raw} = {value}",
    }


async def _ask(llm: Any, model: str | None, prompt: str) -> str:
    if llm is None:
        raise CodingError("липсва локален LLM")
    text = await llm.chat([{"role": "user", "content": prompt}], model=model, stream=False)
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


def _extract_code(text: str) -> str:
    fenced = text.strip()
    if "```" in fenced:
        parts = fenced.split("```")
        if len(parts) >= 3:
            body = parts[1]
            if "\n" in body:
                first, rest = body.split("\n", 1)
                if first.strip().isalpha() or first.strip() in {"python", "py", "js", "ts", "bash"}:
                    return rest.strip()
            return body.strip()
    return fenced


def _local_debug(code: str, error: str, language: str) -> dict[str, Any]:
    notes: list[str] = []
    if language in {"python", "py"}:
        try:
            ast.parse(code)
            notes.append("синтаксисът на Python е валиден")
        except SyntaxError as exc:
            notes.append(f"SyntaxError ред {exc.lineno}: {exc.msg}")
    lowered = error.lower()
    if "traceback" in lowered or "error" in lowered:
        notes.append("подаден е traceback или съобщение за грешка")
    if "nameerror" in lowered:
        notes.append("вероятно липсва дефинирано име")
    if "typeerror" in lowered:
        notes.append("вероятно несъвместими типове")
    return {"notes": "; ".join(notes) or "няма локални синтактични бележки", "summary": notes[0] if notes else "нужен е преглед"}


def _load_table(path: Path) -> list[dict[str, Any]]:
    suffix = path.suffix.lower()
    if suffix == ".json":
        data = json.loads(path.read_text(encoding="utf-8"))
        if isinstance(data, dict) and isinstance(data.get("rows"), list):
            data = data["rows"]
        if not isinstance(data, list):
            raise CodingError("JSON трябва да е списък от обекти")
        rows = [row for row in data if isinstance(row, dict)]
        return rows[:MAX_ROWS]
    if suffix not in {".csv", ".txt"}:
        raise CodingError("анализът приема CSV или JSON")
    with path.open(encoding="utf-8", newline="") as handle:
        reader = csv.DictReader(handle)
        return [dict(row) for row in reader][:MAX_ROWS]


def _numeric_column(rows: list[dict[str, Any]], name: str) -> list[float]:
    values: list[float] = []
    for row in rows:
        raw = row.get(name)
        if raw in (None, ""):
            continue
        try:
            values.append(float(str(raw).replace(",", ".").replace(" ", "")))
        except ValueError:
            return []
    return values


def _describe(values: list[float]) -> dict[str, float]:
    return {
        "count": float(len(values)),
        "min": min(values),
        "max": max(values),
        "mean": statistics.fmean(values),
        "stdev": statistics.pstdev(values) if len(values) > 1 else 0.0,
        "sum": float(sum(values)),
    }


def _pearson(left: list[float], right: list[float]) -> float | None:
    n = min(len(left), len(right))
    if n < 2:
        return None
    xs, ys = left[:n], right[:n]
    mean_x, mean_y = statistics.fmean(xs), statistics.fmean(ys)
    num = sum((x - mean_x) * (y - mean_y) for x, y in zip(xs, ys, strict=True))
    den_x = math.sqrt(sum((x - mean_x) ** 2 for x in xs))
    den_y = math.sqrt(sum((y - mean_y) ** 2 for y in ys))
    if den_x == 0 or den_y == 0:
        return None
    return num / (den_x * den_y)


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
    "round": round,
    "min": min,
    "max": max,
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
}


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
        if isinstance(node.op, ast.Pow) and abs(right) > 12:
            raise CodingError("степента е твърде голяма")
        return float(_BINOPS[type(node.op)](left, right))
    if isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id in _FUNCS:
        if node.keywords:
            raise CodingError("именувани аргументи не се приемат")
        args = [_eval_math(arg, names) for arg in node.args]
        return float(_FUNCS[node.func.id](*args))
    raise CodingError("изразът съдържа непозволена операция")


def _as_number(value: Any) -> float:
    if isinstance(value, bool) or value is None:
        raise CodingError("променливите трябва да са числа")
    try:
        number = float(value)
    except (TypeError, ValueError) as exc:
        raise CodingError("променливите трябва да са числа") from exc
    if not math.isfinite(number):
        raise CodingError("променливите трябва да са крайни числа")
    return number
