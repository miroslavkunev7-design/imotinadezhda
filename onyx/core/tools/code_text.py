"""Code inside text: the blocks a model wrote, their syntax check and the useful part of an error."""

from __future__ import annotations

import ast
import difflib
import json
import re
from typing import Any

ALIASES = {
    "py": "python",
    "python3": "python",
    "sh": "bash",
    "shell": "bash",
    "zsh": "bash",
    "js": "javascript",
    "node": "javascript",
    "mjs": "javascript",
    "ts": "typescript",
    "yml": "yaml",
    "c++": "cpp",
    "c#": "csharp",
}
EXTENSIONS = {
    "py": "python",
    "sh": "bash",
    "js": "javascript",
    "mjs": "javascript",
    "ts": "typescript",
    "tsx": "tsx",
    "json": "json",
    "sql": "sql",
    "html": "html",
    "css": "css",
    "yml": "yaml",
    "yaml": "yaml",
    "php": "php",
    "java": "java",
    "md": "markdown",
    "txt": "text",
}
_FENCE = re.compile(r"^[ \t]{0,3}(`{3,}|~{3,})[ \t]*(.*)$")
_NAME = re.compile(r"(?<![\w./-])([\w-][\w./-]{0,80}\.(?:" + "|".join(EXTENSIONS) + r"))(?![\w/])", re.IGNORECASE)
_FRAME = re.compile(r'File "(?P<file>[^"]+)", line (?P<line>\d+)(?:, in (?P<where>[^\n]+))?')
_LAST = re.compile(r"(?m)^(?P<kind>[A-Za-z_][\w.]*(?:Error|Exception|Exit|Interrupt|Warning|Iteration))(?::[ \t]*(?P<text>.*))?$")
_MISSING = re.compile(r"(?:ModuleNotFoundError|ImportError): No module named '([\w.]+)'")


def language_name(value: str | None, default: str = "python") -> str:
    name = (value or "").strip().lower()
    return ALIASES.get(name, name) or default


def code_blocks(text: str, language: str = "") -> list[dict[str, str]]:
    """Every fenced block with its language and file name. A fence that was never closed ends with the text."""
    blocks: list[dict[str, str]] = []
    lines = (text or "").replace("\r\n", "\n").split("\n")
    at = 0
    while at < len(lines):
        opened = _FENCE.match(lines[at])
        if not opened:
            at += 1
            continue
        mark, info = opened[1], opened[2].strip().strip("`")
        start = at = at + 1
        while at < len(lines) and not re.match(rf"^[ \t]{{0,3}}{re.escape(mark[0])}{{{len(mark)},}}[ \t]*$", lines[at]):
            at += 1
        code = "\n".join(lines[start:at]).strip("\n").rstrip()
        at += 1
        if code.strip():
            blocks.append({**_label(info, lines[max(0, start - 3) : start - 1], language), "code": code})
    return blocks


def _label(info: str, above: list[str], language: str) -> dict[str, str]:
    """„```python title=app.py“, „```app.py“ and a line „**app.py**“ over the block all name the file."""
    name = _NAME.search(info)
    first = re.split(r"[\s:{=]", info, maxsplit=1)[0] if info else ""
    if name and first == name[1]:
        first = ""
    if not name:
        nearest = next((line for line in reversed(above) if line.strip()), "")
        name = _NAME.search(nearest) if len(nearest) < 100 else None
    known = EXTENSIONS.get(name[1].rsplit(".", 1)[-1].lower(), "") if name else ""
    return {"language": language_name(first or known or language), "name": name[1] if name else ""}


def without_blocks(text: str) -> str:
    """The words around the code."""
    kept, mark = [], ""
    for line in (text or "").split("\n"):
        fence = _FENCE.match(line)
        if mark:
            if fence and fence[1][0] == mark[0] and len(fence[1]) >= len(mark) and not fence[2].strip():
                mark = ""
            continue
        if fence:
            mark = fence[1]
            continue
        kept.append(line)
    return re.sub(r"\n{3,}", "\n\n", "\n".join(kept)).strip()


def syntax_error(code: str, language: str) -> str | None:
    """What is wrong with the grammar, "" when it is right, None when this language is not checked here."""
    if language == "python":
        try:
            ast.parse(code)
        except SyntaxError as exc:
            return f"{type(exc).__name__}: {exc.msg} (ред {exc.lineno})"
        except ValueError as exc:
            return f"SyntaxError: {exc}"
        return ""
    if language == "json":
        try:
            json.loads(code)
        except ValueError as exc:
            line = getattr(exc, "lineno", None)
            return f"JSONDecodeError: {getattr(exc, 'msg', exc)}" + (f" (ред {line})" if line else "")
        return ""
    return None


def missing_package(text: str) -> str:
    found = _MISSING.search(text or "")
    return found[1].split(".")[0] if found else ""


def read_error(text: str, code: str = "") -> dict[str, Any]:
    """The last exception of a traceback, the line it came from and the code around it."""
    raw = (text or "").strip()
    last = None
    for last in _LAST.finditer(raw):
        pass
    frames = list(_FRAME.finditer(raw))
    lines = code.split("\n") if code else []
    # Редът от самата програма казва повече от реда в библиотеката, където е гръмнало.
    own = [frame for frame in frames if re.search(r"(?:main\.py|<string>|<stdin>|\.py)$", frame["file"]) and "site-packages" not in frame["file"] and "/lib/python" not in frame["file"]]
    frame = (own or frames or [None])[-1]
    number = int(frame["line"]) if frame else None
    if number is None and (stated := re.search(r"(?:\(ред|line) (\d+)", raw)):
        number = int(stated[1])
    around = ""
    if number and lines and number <= len(lines):
        first = max(1, number - 3)
        around = "\n".join(
            f"{'>' if index == number else ' '} {index:>3} | {lines[index - 1]}" for index in range(first, min(len(lines), number + 3) + 1)
        )
    return {
        "type": last["kind"].rsplit(".", 1)[-1] if last else "",
        "message": ((last["text"] or "") if last else (raw.splitlines()[-1] if raw else ""))[:400],
        "line": number,
        "around": around,
    }


def short_error(text: str) -> str:
    """One line for the answer: „TypeError: … (ред 1)“."""
    found = read_error(text)
    if not found["type"]:
        return found["message"]
    line = f" (ред {found['line']})" if found["line"] and "(ред" not in found["message"] else ""
    return f"{found['type']}: {found['message']}".rstrip(": ") + line


def unified(before: str, after: str, name: str = "", limit: int = 80_000) -> str:
    def lines(text: str) -> list[str]:
        rows = text.splitlines(keepends=True)
        if rows and not rows[-1].endswith("\n"):
            rows[-1] += "\n"
        return rows

    label = name or "код"
    return "".join(difflib.unified_diff(lines(before), lines(after), fromfile=f"a/{label}", tofile=f"b/{label}"))[:limit]
