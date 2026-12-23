"""What a tool expects: shown to the model in one line and checked before anything runs.

The local model writes numbers as text, says „report“ for „write“ and forgets a file name. What is clear is put right
here. What is missing or unknown goes back with an exact hint, so the next call can be correct and nothing is guessed.
"""

from __future__ import annotations

import json
import re
from typing import Any

# Инструмент.параметър → друга дума за същото.
SAME: dict[str, dict[str, str]] = {
    "documents.action": {
        "report": "write", "create": "write", "generate": "write", "make": "write", "save": "write", "new": "write",
        "open": "read", "get": "read", "view": "read", "load": "read",
    },
    "documents.kind": {"excel": "xlsx", "word": "docx", "doc": "docx", "xls": "xlsx"},
    "edit_document.action": {"append_row": "add_row", "set_cell": "update_cell", "append_paragraph": "add_paragraph"},
    "edit_image.action": {"overlay": "text", "grayscale": "filter"},
    "convert_file.target": {"jpeg": "jpg", "word": "docx", "excel": "xlsx", "text": "txt", "markdown": "md"},
    "manage_automation.action": {"stop": "pause", "disable": "pause", "start": "resume", "enable": "resume", "edit": "update", "remove": "delete"},
    "manage_tasks.action": {"add": "create", "new": "create", "stop": "pause", "start": "resume", "continue": "resume", "remove": "delete"},
    "manage_canvas.action": {"new": "create", "write": "create", "ls": "list", "read": "get", "open": "get", "edit": "update", "put": "update", "remove": "delete"},
    "connector_action.action": {"upsert": "create"},
    "sync_data.action": {"sync": "run"},
    "codex.action": {
        "init": "open", "git_status": "status", "file_tree": "tree", "list": "tree", "files": "tree", "read_file": "read", "show": "read",
        "preview_edit": "preview", "apply": "edit", "patch": "edit", "apply_edit": "edit", "git_diff": "diff", "grep": "search", "find": "search",
        "write": "create", "new": "create", "create_file": "create", "remove": "delete", "rm": "delete", "move": "rename", "mv": "rename",
        "checkout": "branch", "switch": "branch", "git_commit": "commit", "reset_hard": "reset", "discard": "reset",
        "test": "tests", "check": "tests", "build": "tests", "run_checks": "tests", "typecheck": "tests",
    },
    "computer_action.action": {"navigate": "open", "type_text": "type", "press_key": "key", "extract_page": "read", "look": "read"},
}  # fmt: skip

# Какво трябва на едно действие, когато самият инструмент има няколко.
NEEDS: dict[str, tuple[str, ...]] = {
    "documents.read": ("path",),
    "edit_document.replace": ("find",),
    "edit_document.add_row": ("row",),
    "edit_document.add_paragraph": ("paragraph",),
    "edit_document.merge": ("merge_path",),
    "edit_document.update_cell": ("cell", "value"),
    "edit_image.crop": ("box",),
    "manage_canvas.get": ("id",),
    "manage_canvas.update": ("id",),
    "manage_canvas.delete": ("id",),
    "manage_tasks.create": ("goal",),
    "manage_plugins.call": ("plugin_id", "tool"),
    "manage_plugins.enable": ("plugin_id",),
    "manage_plugins.disable": ("plugin_id",),
    "manage_plugins.uninstall": ("plugin_id",),
    "connector_action.send": ("provider",),
    "connector_action.create": ("provider",),
    "connector_action.update": ("provider",),
    "connector_action.delete": ("provider",),
    "sync_data.run": ("provider",),
    "sync_data.preview": ("provider",),
    "computer_action.open": ("target",),
    "computer_action.click": ("target",),
    "computer_action.type": ("target", "text"),
    "computer_action.key": ("text",),
}

WORDS = {
    "path": "кой файл", "url": "адресът на страницата", "query": "какво да търся", "code": "кодът", "action": "какво да направя",
    "text": "текстът", "prompt": "какво да бъде", "title": "заглавието", "rows": "редовете с данните", "paragraphs": "текстът на документа",
    "target": "в какъв вид или къде", "goal": "каква е задачата", "find": "кой текст да сменя", "row": "новият ред",
    "paragraph": "новият абзац", "merge_path": "вторият файл", "cell": "коя клетка", "value": "новата стойност", "box": "коя част да остане",
    "id": "кой точно", "provider": "коя услуга", "expression": "какво да сметна", "operation": "каква сметка", "price": "цената",
    "origin": "от коя държава", "plugin_id": "коя добавка", "tool": "кое действие", "source_lang": "от кой език", "target_lang": "на кой език",
    "name": "името", "slug": "краткото име", "description": "описанието", "kind": "видът",
    "interval": "през колко секунди",
}  # fmt: skip
# „-90“ и „1.5“ са ясни. „18.500“ и „18 500 €“ ги чете четецът на цени.
_PLAIN_NUMBER = re.compile(r"-?\d+(?:\.\d{1,2})?")
_TYPES = {"number": "число", "integer": "цяло число", "boolean": "да или не", "array": "списък", "object": "данни"}
_SHORT = {"number": "число", "integer": "число", "boolean": "true|false", "array": "[…]", "object": "{…}"}
_YES = {"true", "1", "yes", "да", "on"}
_NO = {"false", "0", "no", "не", "off", "none", "null", ""}


# Не са работа на модела: идват от разговора или повтарят другите аргументи.
_UNSAID = {"conversation_id", "payload", "model", "artifact_stem"}


def signature(schema: dict[str, Any], plain: bool = False) -> str:
    """„documents(action*=read|write, path, rows=[…])“: the star marks what is required, the bars the allowed values.

    ``plain`` gives only the names, for a tool whose description already explains the values.
    """
    needed = set(schema["parameters"].get("required") or [])
    parts = []
    for name, rule in schema["parameters"]["properties"].items():
        if name in _UNSAID:
            continue
        values = "" if plain else "|".join(map(str, rule["enum"])) if rule.get("enum") else _SHORT.get(str(rule.get("type")), "")
        parts.append(f"{name}{'*' if name in needed else ''}{f'={values}' if values else ''}")
    return f"{schema['name']}({', '.join(parts)})"


def check(schema: dict[str, Any], given: dict[str, Any]) -> tuple[dict[str, Any], str, str]:
    """(the arguments put right, what is wrong for the person, an exact hint for the model). No error means it may run."""
    tool, rules = schema["name"], schema["parameters"]["properties"]
    args = dict(given)
    for name, rule in rules.items():
        if name not in args:
            continue
        value = args[name]
        if value is None or (value == "" and rule.get("type") != "string"):
            args.pop(name)
            continue
        if name == "paragraphs" and isinstance(value, str) and not value.lstrip().startswith("["):
            value = [line for line in value.splitlines() if line.strip()]
        try:
            args[name] = _fit(value, rule, SAME.get(f"{tool}.{name}", {}))
        except ValueError as exc:
            values = "|".join(map(str, rule["enum"])) if rule.get("enum") else _TYPES.get(str(rule.get("type")), "текст")
            return given, f"{WORDS.get(name, 'стойността')}: {exc}", f"{name} е {values}"
    action = str(args.get("action") or "")
    missing = [name for name in (schema["parameters"].get("required") or []) if _empty(args.get(name))]
    missing += [name for name in NEEDS.get(f"{tool}.{action}", ()) if _empty(args.get(name)) and name not in missing]
    if tool == "documents" and action == "write":
        # Празна таблица не се пълни с примери: данните се дават или се питат.
        kind = str(args.get("kind") or "")
        has_text = not _empty(args.get("paragraphs")) or not _empty(args.get("sections"))
        has_rows = not _empty(args.get("rows"))
        if kind in {"xlsx", "csv"} and not has_rows:
            missing.append("rows")
        elif kind in {"docx", "pdf", "md", "txt"} and not has_text:
            missing.append("paragraphs")
        elif not kind and not has_text and not has_rows:
            missing.append("rows")
    if tool == "generate_presentation" and (
        not _empty(args.get("path")) or not _empty(args.get("source_text")) or not _empty(args.get("slides"))
    ):
        # Заглавието се взима от файла или от слайдовете, когато човекът не го е казал.
        missing = [name for name in missing if name != "title"]
    if missing:
        words = ", ".join(dict.fromkeys(WORDS.get(name, "част от данните") for name in missing))
        return given, f"липсва: {words}", f"задължителни: {', '.join(missing)}"
    return args, "", ""


def _empty(value: Any) -> bool:
    return value is None or value == "" or value == [] or value == {}


def _fit(value: Any, rule: dict[str, Any], same: dict[str, str]) -> Any:
    kind = rule.get("type")
    if isinstance(kind, list):
        # Схемата понякога приема повече от един вид. Първият, който пасва, остава.
        last = "стойността не е от позволения вид"
        for one in kind:
            try:
                return _fit(value, {**rule, "type": one}, same)
            except ValueError as exc:
                last = str(exc)
        raise ValueError(last)
    if kind == "string":
        text = value if isinstance(value, str) else json.dumps(value, ensure_ascii=False) if isinstance(value, dict | list) else str(value)
        return _one_of(text, rule, same)
    if kind in {"number", "integer"}:
        return _number(value, rule, whole=kind == "integer")
    if kind == "boolean":
        if isinstance(value, bool):
            return value
        word = str(value).strip().lower()
        if word in _YES | _NO:
            return word in _YES
        raise ValueError("трябва да е да или не")
    if kind in {"array", "object"}:
        wanted = list if kind == "array" else dict
        if isinstance(value, str):
            try:
                value = json.loads(value)
            except json.JSONDecodeError as exc:
                raise ValueError(f"трябва да е {_TYPES[kind]}") from exc
        if not isinstance(value, wanted):
            raise ValueError(f"трябва да е {_TYPES[kind]}")
    return value


def _one_of(text: str, rule: dict[str, Any], same: dict[str, str]) -> str:
    allowed = rule.get("enum")
    if not allowed or text in allowed:
        return text
    word = text.strip().lower().lstrip(".")
    word = same.get(word, word)
    if word in allowed:
        return word
    raise ValueError("не познавам такава възможност")


def _number(value: Any, rule: dict[str, Any], whole: bool) -> float | int:
    from core.domain.listings import parse_number

    if isinstance(value, str) and _PLAIN_NUMBER.fullmatch(value.strip()):
        value = float(value) if "." in value else int(value)
    number = None if isinstance(value, bool) else float(value) if isinstance(value, int | float) else parse_number(str(value))
    if number is None or number != number or abs(number) == float("inf"):
        raise ValueError("трябва да е число")
    if "minimum" in rule and number < rule["minimum"]:
        raise ValueError(f"трябва да е поне {rule['minimum']}")
    if "maximum" in rule and number > rule["maximum"]:
        raise ValueError(f"може да е най-много {rule['maximum']}")
    if whole:
        if number != int(number):
            raise ValueError("трябва да е цяло число")
        return int(number)
    return value if isinstance(value, int | float) else number
