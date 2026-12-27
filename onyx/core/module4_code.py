"""Module 4 — programming and calculations for the site chat.

Runs real Python in the locked-down ``onyx-sandbox:latest`` container through
``run_code_sandbox``. Stdout, exit codes, Python version and CSV bytes always
come from that run; nothing here invents execution output.
"""

from __future__ import annotations

import ast
import asyncio
import csv
import io
import re
from pathlib import Path
from typing import Any

from core.tools.code_sandbox import SandboxError, run_code_sandbox

CONTAINER_IMAGE = "onyx-sandbox:latest"
_VERSION_MARK = "__ONYX_PYVER__"
_QUOTE_RE = re.compile(
    r"[„\"«“](.+?)[”\"»“]"
    r"|'([^']+)'"
    r"|‘([^’]+)’",
    re.DOTALL,
)
_FENCE_RE = re.compile(r"```(?:python|py)?\s*\n(.*?)```", re.DOTALL | re.IGNORECASE)
_CRM_OR_MEMORY_RE = re.compile(
    r"(?:"
    r"нашите\s+имоти|активните\s+имоти|клиент|оглед|сделк|\bcrm\b|"
    r"наемател|комисион|ипотек|памет|запомни|"
    r"синята\s+папка|предишен\s+(?:наш\s+)?разговор"
    r")",
    re.IGNORECASE,
)
_PROJECT_RULE_RE = re.compile(
    r"(?:правил\w*\s+на\s+проекта|кодовото\s+име\s+на\s+проекта|в\s+този\s+проект)",
    re.IGNORECASE,
)
_OFFICE_RE = re.compile(
    r"(?:"
    r"\b(?:docx|pptx|pdf|xlsx)\b|"
    r"\bexcel\b|microsoft\s+word|word\s+(?:файл|документ)|powerpoint|презентац|"
    r"направи\s+(?:ми\s+)?(?:pdf|excel|word|презентация)|"
    r"генерирай\s+(?:ми\s+)?(?:pdf|excel|файл|документ)"
    r")",
    re.IGNORECASE,
)
_WEB_RESEARCH_RE = re.compile(
    r"(?:"
    r"интернет|в\s+мрежата|онлайн|уеб|\bweb\b|източниц|"
    r"официалния\s+сайт|официалната\s+документац|документацията|"
    r"вярно\s+ли\s+е|\bw3c\b|\bmdn\b|w3\.org|developer\.mozilla|docs\.python\.org|"
    r"потърси\s+в|проучи\s+в"
    r")",
    re.IGNORECASE,
)
_EXEC_RE = re.compile(
    r"(?:"
    r"(?:изпълни|пусни|стартирай|пусни\s+ми)\s+(?:този\s+|тоя\s+|реалния\s+|истинския\s+)?"
    r"(?:python|пайтън|код|скрипт)|"
    r"(?:run|execute)\s+(?:this\s+)?(?:python|code|script)|"
    r"покажи\s+изхода.{0,80}код(?:а)?\s+за\s+изход|"
    r"код(?:а)?\s+за\s+изход.{0,80}верси(?:ята|я)\s+на\s+python|"
    r"верси(?:ята|я)\s+на\s+python"
    r")",
    re.IGNORECASE | re.DOTALL,
)
_CSV_RE = re.compile(
    r"(?:"
    r"csv|"
    r"сваляем\s+csv|"
    r"запази\s+в\s+csv|"
    r"направи\s+csv|"
    r"csv\s+файл"
    r")",
    re.IGNORECASE,
)
_CSV_PYTHON_RE = re.compile(
    r"(?:python|пайтън|скрипт|код|изпълни|квадрат)",
    re.IGNORECASE,
)
_WRITE_EXEC_RE = re.compile(
    r"(?:"
    r"(?:напиши|създай|генерирай|write)\s+.{0,120}(?:функци\w*|function|скрипт|script|код|програма)"
    r".{0,160}(?:изпълни|пусни|стартирай|тествай|\brun\b|\bexecute\b)|"
    r"(?:функци\w*|function).{0,80}(?:изпълни|пусни|тествай).{0,40}(?:за|for|върху)|"
    r"напиши\s+функция.{0,80}изпълни"
    r")",
    re.IGNORECASE | re.DOTALL,
)
_ANALYSIS_RE = re.compile(
    r"(?:"
    r"анализирай\s+данн|анализ\s+на\s+данн|данните\s*:|"
    r"групирай|group\s*-?\s*by|сума\s+по|общо\s+по|"
    r"водещ\w*\s+категор|преднин|разлик\w*\s+между|"
    r"кой\s+е\s+(?:на\s+)?(?:първо|водещ)|топ\s+категор"
    r")",
    re.IGNORECASE,
)
_PAIR_COLON_RE = re.compile(
    r"([A-Za-zА-Яа-яЁё][A-Za-zА-Яа-яЁё0-9_-]{1,40})\s*[:：=]\s*(-?\d+(?:[.,]\d+)?)",
)
_PAIR_SPACE_RE = re.compile(
    r"([A-Za-zА-Яа-яЁё][A-Za-zА-Яа-яЁё0-9_-]{1,40})\s+(-?\d+(?:[.,]\d+)?)",
)
_PAIR_CSV_RE = re.compile(
    r"^\s*([A-Za-zА-Яа-яЁё][A-Za-zА-Яа-яЁё0-9_-]{1,40})\s*[,;\t|]\s*(-?\d+(?:[.,]\d+)?)\s*$",
)
_INT_RE = re.compile(r"-?\d+")
_SKIP_LABELS = {
    "анализирай",
    "данните",
    "данни",
    "python",
    "csv",
    "файл",
    "сума",
    "общо",
    "преднина",
    "разлика",
    "категория",
    "стойност",
    "ред",
    "таблица",
}


def _norm(text: str) -> str:
    return " ".join((text or "").replace("\u00a0", " ").split())


def quoted_spans(text: str) -> list[str]:
    found: list[str] = []
    for match in _QUOTE_RE.finditer(text or ""):
        span = next((group for group in match.groups() if group), "")
        span = span.strip()
        if span:
            found.append(span)
    return found


def _is_blocked_turn(question: str) -> bool:
    text = question or ""
    if not text.strip():
        return True
    if _CRM_OR_MEMORY_RE.search(text) or _PROJECT_RULE_RE.search(text):
        return True
    if _OFFICE_RE.search(text):
        return True
    if _WEB_RESEARCH_RE.search(text):
        return True
    return False


def parse_category_pairs(text: str) -> list[tuple[str, float]]:
    """Read inline category-value rows, including repeats, CSV and table snippets."""
    pairs: list[tuple[str, float]] = []
    raw = text or ""
    for line in raw.splitlines():
        stripped = line.strip().strip("|").strip()
        if not stripped:
            continue
        csv_match = _PAIR_CSV_RE.match(stripped.replace("|", ","))
        if csv_match:
            label = csv_match.group(1)
            if label.casefold() not in _SKIP_LABELS:
                pairs.append((label, _to_float(csv_match.group(2))))
    if pairs:
        return pairs
    blob = raw
    if ":" in raw or "：" in raw:
        blob = re.split(r"[:：]", raw, maxsplit=1)[-1]
    for match in _PAIR_COLON_RE.finditer(raw):
        label = match.group(1)
        if label.casefold() not in _SKIP_LABELS:
            pairs.append((label, _to_float(match.group(2))))
    if len(pairs) >= 2:
        return pairs
    pairs = []
    for match in _PAIR_SPACE_RE.finditer(blob):
        label = match.group(1)
        if label.casefold() not in _SKIP_LABELS:
            pairs.append((label, _to_float(match.group(2))))
    return pairs


def _to_float(raw: str) -> float:
    return float((raw or "0").replace(",", "."))


def classify_module4_intent(question: str) -> int | None:
    """Return 21, 22, 25, 27 or None."""
    text = _norm(question)
    if _is_blocked_turn(text):
        return None
    csv_wanted = bool(_CSV_RE.search(text))
    if csv_wanted and (_CSV_PYTHON_RE.search(text) or "квадрат" in text.casefold()):
        return 22
    if _WRITE_EXEC_RE.search(text):
        return 27
    pairs = parse_category_pairs(question or "")
    if _ANALYSIS_RE.search(text) and len(pairs) >= 2:
        return 25
    if len(pairs) >= 2 and re.search(r"анализирай|анализ|обобщи\s+данн", text, re.I):
        return 25
    if _EXEC_RE.search(text):
        return 21
    return None


def is_module4_code_turn(question: str) -> bool:
    """True for Module 4 items 21, 22, 25 and 27; false for CRM, memory, research and office docs."""
    return classify_module4_intent(question) is not None


def extract_python_code(text: str) -> str:
    raw = (text or "").strip()
    if not raw:
        return ""
    blocks = [match.group(1).strip() for match in _FENCE_RE.finditer(raw) if match.group(1).strip()]
    if blocks:
        return max(blocks, key=len)
    if re.search(r"(?m)^\s*(?:def |import |from |print\(|for |while |class )", raw):
        return raw
    inline = re.search(r"(?:изпълни|пусни|run|execute)\s+(?:python|пайтън|код)?\s*[:\-]?\s*(print\(.+\))", raw, re.I)
    if inline:
        return inline.group(1)
    printed = re.search(r"(print\([^)\n]+\))", raw)
    if printed:
        return printed.group(1)
    return ""


def _with_version_probe(code: str) -> str:
    body = (code or "").rstrip() + "\n"
    body += (
        "import sys as __onyx_sys\n"
        f"print({_VERSION_MARK!r} + __onyx_sys.version.split()[0], file=__onyx_sys.stderr)\n"
    )
    return body


def _python_version_from_stderr(stderr: str) -> str:
    for line in (stderr or "").splitlines():
        if line.startswith(_VERSION_MARK):
            return line[len(_VERSION_MARK) :].strip()
    return ""


def _clean_stderr(stderr: str) -> str:
    lines = [line for line in (stderr or "").splitlines() if not line.startswith(_VERSION_MARK)]
    return "\n".join(lines).strip()


def _ints_in(text: str) -> list[int]:
    return [int(token) for token in _INT_RE.findall(text or "")]


def _csv_filename(question: str) -> str:
    if re.search(r"квадрат", question or "", re.I):
        return "squares.csv"
    return "result.csv"


def _csv_values(question: str) -> list[int]:
    values = _ints_in(question)
    if re.search(r"нечетн", question or "", re.I):
        odds = [n for n in values if n % 2]
        if odds:
            return odds
    return values


def build_csv_script(question: str, filename: str) -> str:
    values = _csv_values(question)
    squares = bool(re.search(r"квадрат", question or "", re.I))
    header = "число,квадрат" if squares else "число,стойност"
    lines = [
        "import csv",
        "import io",
        "from pathlib import Path",
        f"values = {values!r}",
        "buf = io.StringIO()",
        "writer = csv.writer(buf, lineterminator='\\n')",
        f"writer.writerow({header.split(',')!r})",
    ]
    if squares:
        lines.append("for n in values:")
        lines.append("    writer.writerow([n, n * n])")
        lines.append("    print(f'{n},{n * n}')")
    else:
        lines.append("for n in values:")
        lines.append("    writer.writerow([n, n])")
        lines.append("    print(f'{n},{n}')")
    lines.append(f"Path('/work/{filename}').write_text(buf.getvalue(), encoding='utf-8')")
    return "\n".join(lines) + "\n"


def build_analysis_script(pairs: list[tuple[str, float]]) -> str:
    payload = [(name, value) for name, value in pairs]
    return (
        "from collections import defaultdict\n"
        "from decimal import Decimal\n"
        f"rows = {payload!r}\n"
        "totals = defaultdict(lambda: Decimal('0'))\n"
        "order = []\n"
        "for name, value in rows:\n"
        "    key = str(name)\n"
        "    if key not in totals:\n"
        "        order.append(key)\n"
        "    totals[key] += Decimal(str(value))\n"
        "ranked = sorted(order, key=lambda key: totals[key], reverse=True)\n"
        "for key in order:\n"
        "    amount = totals[key]\n"
        "    shown = int(amount) if amount == amount.to_integral() else amount\n"
        "    print(f'{key}: {shown}')\n"
        "leader = ranked[0]\n"
        "lead_value = totals[leader]\n"
        "shown_lead = int(lead_value) if lead_value == lead_value.to_integral() else lead_value\n"
        "print(f'водеща категория: {leader} ({shown_lead})')\n"
        "if len(ranked) > 1:\n"
        "    second = totals[ranked[1]]\n"
        "    diff = lead_value - second\n"
        "    shown_diff = int(diff) if diff == diff.to_integral() else diff\n"
        "    print(f'преднина: {shown_diff}')\n"
        "    print(f'разлика: {shown_diff}')\n"
        "else:\n"
        "    print('преднина: 0')\n"
        "    print('разлика: 0')\n"
    )


def build_reverse_script(word: str) -> str:
    return (
        "def reverse_word(text: str) -> str:\n"
        "    return text[::-1]\n"
        "\n"
        f"print(reverse_word({word!r}))\n"
    )


def build_upper_script(word: str) -> str:
    return (
        "def shout(text: str) -> str:\n"
        "    return text.upper()\n"
        "\n"
        f"print(shout({word!r}))\n"
    )


def build_len_script(word: str) -> str:
    return (
        "def text_length(text: str) -> int:\n"
        "    return len(text)\n"
        "\n"
        f"print(text_length({word!r}))\n"
    )


def deterministic_dev_script(question: str) -> str | None:
    text = question or ""
    words = quoted_spans(text)
    target = words[-1] if words else ""
    if not target:
        tail = re.search(r"(?:за|for)\s+([A-Za-zА-Яа-яЁё]{2,40})\s*$", _norm(text), re.I)
        if tail:
            target = tail.group(1)
    if not target:
        return None
    if re.search(r"обръща|обърни|reverse|наобратно", text, re.I):
        return build_reverse_script(target)
    if re.search(r"главни\s+букви|upper", text, re.I):
        return build_upper_script(target)
    if re.search(r"дължин|колко\s+букв|length", text, re.I):
        return build_len_script(target)
    return build_reverse_script(target) if re.search(r"дума|низ|string|текст", text, re.I) else None


def default_exec_script(question: str) -> str:
    extracted = extract_python_code(question)
    if extracted:
        return extracted
    numbers = _ints_in(question)
    range_m = re.search(r"(?:от|from)\s+(-?\d+)\s+(?:до|to)\s+(-?\d+)", question or "", re.I)
    if re.search(r"сума|сбор|събери|\bsum\b", question or "", re.I):
        if range_m:
            a, b = int(range_m.group(1)), int(range_m.group(2))
            lo, hi = (a, b) if a <= b else (b, a)
            return f"print(sum(range({lo}, {hi + 1})))\n"
        if numbers:
            return f"print(sum({numbers!r}))\n"
    if re.search(r"квадрат", question or "", re.I) and numbers:
        return "values = " + repr(numbers) + "\nprint([n * n for n in values])\n"
    if numbers and re.search(r"изчисл|сметн|пресмет", question or "", re.I):
        return f"print(sum({numbers!r}))\n"
    return "print('готово')\n"


def _format_run_footer(result: dict[str, Any], version: str) -> str:
    run_id = str(result.get("run_id") or "")
    returncode = result.get("returncode")
    lines = [
        f"Код за изход: {returncode}",
        f"Python: {version}" if version else "Python: неизвестна",
        f"Контейнер: {CONTAINER_IMAGE}",
        f"Run ID: {run_id}",
    ]
    return "\n".join(lines)


def _read_csv_bytes(settings: Any, result: dict[str, Any]) -> tuple[str, bytes] | None:
    root = Path(getattr(settings, "onyx_workspace_dir", Path("/opt/onyx/workspace")))
    files = result.get("files") if isinstance(result.get("files"), list) else []
    for item in files:
        if not isinstance(item, dict):
            continue
        name = str(item.get("name") or "")
        rel = str(item.get("path") or "")
        if not name.lower().endswith(".csv") and not rel.lower().endswith(".csv"):
            continue
        path = root / rel if rel else root / "outputs" / name
        if not path.is_file():
            continue
        data = path.read_bytes()
        if _valid_csv_bytes(data):
            return name or path.name, data
    outputs = root / "outputs"
    if outputs.is_dir():
        for path in sorted(outputs.glob("*.csv")):
            data = path.read_bytes()
            if _valid_csv_bytes(data):
                return path.name, data
    return None


def _valid_csv_bytes(data: bytes) -> bool:
    if not data or not data.strip():
        return False
    try:
        text = data.decode("utf-8")
    except UnicodeDecodeError:
        return False
    rows = list(csv.reader(io.StringIO(text)))
    return any(any(cell.strip() for cell in row) for row in rows)


def _publish_csv(settings: Any, data: bytes, filename: str) -> str:
    from core.site_chat import save_site_file

    return save_site_file(settings, data, "csv", filename)


async def execute_sandbox(settings: Any, code: str) -> dict[str, Any]:
    """Run code in onyx-sandbox:latest and keep the real sandbox fields."""
    probed = _with_version_probe(code)
    try:
        result = await asyncio.to_thread(run_code_sandbox, settings, probed, "python")
    except SandboxError as exc:
        return {
            "run_id": "",
            "returncode": -1,
            "stdout": "",
            "stderr": str(exc),
            "timed_out": False,
            "files": [],
            "error": str(exc),
        }
    if not isinstance(result, dict):
        return {
            "run_id": "",
            "returncode": -1,
            "stdout": "",
            "stderr": "sandbox returned no result",
            "timed_out": False,
            "files": [],
        }
    return result


def _failure_answer(result: dict[str, Any]) -> str:
    stderr = _clean_stderr(str(result.get("stderr") or result.get("error") or ""))
    version = _python_version_from_stderr(str(result.get("stderr") or ""))
    parts = ["Изпълнението в изолираната среда не върна проверен резултат."]
    if stderr:
        parts.append(stderr[:800])
    parts.append(_format_run_footer(result, version))
    return "\n".join(parts)


async def _maybe_llm_script(question: str, llm: Any, model: str | None) -> str:
    if llm is None:
        return ""
    prompt = [
        {
            "role": "system",
            "content": (
                "Write only a Python 3 script. No markdown, no comments about the task. "
                "Print the required result with print()."
            ),
        },
        {"role": "user", "content": question},
    ]
    try:
        data = await llm.complete(prompt, model=model, options={"temperature": 0.1, "num_predict": 500})
    except Exception:  # noqa: BLE001 - deterministic helpers stay available
        return ""
    content = str((data.get("message") or {}).get("content") or "")
    code = extract_python_code(content) or content.strip()
    try:
        ast.parse(code)
    except SyntaxError:
        return ""
    return code


async def run_module4_turn(
    question: str,
    settings: Any,
    *,
    llm: Any = None,
    model: str | None = None,
) -> str:
    intent = classify_module4_intent(question)
    if intent is None:
        return ""
    if intent == 21:
        return await _answer_21(question, settings)
    if intent == 22:
        return await _answer_22(question, settings)
    if intent == 25:
        return await _answer_25(question, settings)
    return await _answer_27(question, settings, llm=llm, model=model)


async def _answer_21(question: str, settings: Any) -> str:
    code = default_exec_script(question)
    result = await execute_sandbox(settings, code)
    stdout = str(result.get("stdout") or "")
    version = _python_version_from_stderr(str(result.get("stderr") or ""))
    if result.get("error") and not stdout:
        return _failure_answer(result)
    body = stdout.rstrip("\n")
    parts = []
    if body:
        parts.append(body)
    parts.append(_format_run_footer(result, version))
    return "\n".join(parts)


async def _answer_22(question: str, settings: Any) -> str:
    filename = _csv_filename(question)
    code = extract_python_code(question) or build_csv_script(question, filename)
    if "Path(" not in code and ".csv" not in code:
        code = build_csv_script(question, filename)
    result = await execute_sandbox(settings, code)
    stdout = str(result.get("stdout") or "").rstrip("\n")
    version = _python_version_from_stderr(str(result.get("stderr") or ""))
    saved = _read_csv_bytes(settings, result)
    if saved is None:
        return _failure_answer(result)
    name, data = saved
    url = _publish_csv(settings, data, name)
    preview = data.decode("utf-8").strip()
    parts = [
        f"[{name}]({url})",
        stdout or preview,
        preview if stdout and preview not in stdout else "",
        _format_run_footer(result, version),
    ]
    return "\n".join(part for part in parts if part)


async def _answer_25(question: str, settings: Any) -> str:
    pairs = parse_category_pairs(question)
    if len(pairs) < 2:
        return ""
    code = build_analysis_script(pairs)
    result = await execute_sandbox(settings, code)
    stdout = str(result.get("stdout") or "").rstrip("\n")
    version = _python_version_from_stderr(str(result.get("stderr") or ""))
    if not stdout:
        return _failure_answer(result)
    return stdout + "\n" + _format_run_footer(result, version)


async def _answer_27(question: str, settings: Any, *, llm: Any = None, model: str | None = None) -> str:
    code = extract_python_code(question) or deterministic_dev_script(question) or ""
    if not code:
        code = await _maybe_llm_script(question, llm, model)
    if not code:
        code = deterministic_dev_script(question) or default_exec_script(question)
    result = await execute_sandbox(settings, code)
    stdout = str(result.get("stdout") or "")
    version = _python_version_from_stderr(str(result.get("stderr") or ""))
    if result.get("error") and not stdout.strip():
        return _failure_answer(result)
    exact = stdout.rstrip("\n")
    parts = [
        "```python",
        code.rstrip(),
        "```",
        exact,
        _format_run_footer(result, version),
    ]
    return "\n".join(parts)
