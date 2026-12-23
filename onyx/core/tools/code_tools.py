"""The code tools as the registry knows them: what the model reads, who may run them, and the call itself."""

from __future__ import annotations

import asyncio
from typing import Any

from core.config import Settings
from core.tools import codex, coding
from core.tools.code_sandbox import stoppable

ORDER = ("always_allow", "auto_review", "needs_approval", "blocked")
# Два входа към едно и също пускане; важи по-строгото от двете разрешения.
RUNNERS = ("execute_code", "code_sandbox")
NAMES = {*RUNNERS, "generate_code", "explain_code", "debug_code", "analyze_data", "analyze_statistics", "compute_math", "codex"}
_TEXT, _LIST = {"type": "string"}, {"type": "array", "items": {"type": "string"}}
_LANGUAGE = {"type": "string", "enum": ["python", "bash"]}


def _schema(name: str, description: str, seconds: int, required: list[str], **properties: Any) -> dict[str, Any]:
    return {
        "name": name,
        "description": description,
        "timeout_seconds": seconds,
        "parameters": {"type": "object", "required": required, "properties": properties},
    }


_RUN = (
    "Пуска Python или Bash в изолирана среда без интернет и връща истинския изход. Файловете на човека се подават във files и са "
    "в папка input/. Каквото програмата запише, стига до човека."
)
SCHEMAS: dict[str, dict[str, Any]] = {
    "code_sandbox": _schema("code_sandbox", _RUN, 45, ["code"], code=_TEXT, language=_LANGUAGE, files=_LIST),
    "generate_code": _schema(
        "generate_code",
        "Пише код по задача и проверява синтаксиса му. С run=true го пуска и го поправя, ако даде грешка.",
        300,
        ["prompt"],
        prompt=_TEXT,
        language=_TEXT,
        run={"type": "boolean"},
    ),
    "explain_code": _schema("explain_code", "Обяснява подаден код на български.", 180, ["code"], code=_TEXT, language=_TEXT),
    "debug_code": _schema(
        "debug_code",
        "Пуска кода, намира грешката, поправя го и го пуска пак, за да провери поправката.",
        420,
        ["code"],
        code=_TEXT,
        error=_TEXT,
        language=_TEXT,
        files=_LIST,
        run={"type": "boolean"},
    ),
    "execute_code": _schema("execute_code", _RUN, 45, ["code"], code=_TEXT, language=_LANGUAGE, files=_LIST),
    "analyze_data": _schema(
        "analyze_data",
        "Смята точно върху таблица (Excel, CSV, JSON): средно, сбор, групи, филтър като „цена > 100000“, подредба и тенденция.",
        40,
        ["path"],
        path=_TEXT,
        target=_TEXT,
        group_by=_TEXT,
        agg={"type": "string", "enum": ["mean", "median", "sum", "min", "max", "count"]},
        filter=_TEXT,
        sort=_TEXT,
        limit={"type": "integer"},
        question=_TEXT,
        date_by=_TEXT,
        sheet=_TEXT,
    ),
    "analyze_statistics": _schema(
        "analyze_statistics",
        "Избира статистически метод според данните и проверява дали връзка между две колони или разлика между групи е значима.",
        40,
        ["path"],
        path=_TEXT,
        question=_TEXT,
        target=_TEXT,
        group=_TEXT,
        filter=_TEXT,
        method={"type": "string", "enum": [*coding.STAT_METHODS]},
        sheet=_TEXT,
    ),
    "compute_math": _schema(
        "compute_math",
        "Смята точно формула: + - * / ^, скоби, проценти като 15%, sqrt, log, median, mean, stdev и променливи.",
        10,
        ["expression"],
        expression=_TEXT,
        variables={"type": "object"},
    ),
    "codex": _schema(
        "codex",
        "Работи по софтуерен проект. Промените, тестовете и изтеглянето искат одобрение от човека. "
        "clone(source), read(path), search(query), edit(path, old, new), create(path, content), rename(path, to), "
        "branch(branch, create), tests(suite), commit(message).",
        300,
        ["action"],
        action={"type": "string", "enum": [*codex.ACTIONS]},
        repo=_TEXT,
        source=_TEXT,
        path=_TEXT,
        query=_TEXT,
        glob=_TEXT,
        old=_TEXT,
        new=_TEXT,
        content=_TEXT,
        to=_TEXT,
        branch=_TEXT,
        create={"type": "boolean"},
        message=_TEXT,
        paths=_LIST,
        suite={"type": "string", "enum": ["auto", "test", "tsc", "build"]},
    ),
}
WHEN = (
    "Код, който човекът иска да се пусне или провери → execute_code; грешка в код → debug_code; нов код → generate_code. "
    "Числа от таблица → analyze_data; значима ли е връзка или разлика → analyze_statistics. Не си измисляй изход от програма."
)


def policy_for(permissions: Any, tool: str, args: dict[str, Any], agent_id: str | None) -> str:
    """The permission for what this call really does, not only for the name it came with."""
    if tool in RUNNERS:
        return _runs(permissions, agent_id)
    policy = permissions.get_policy(tool, agent_id)
    if tool == "codex" and policy != "blocked":
        return _codex_policy(policy, args)
    if tool in {"generate_code", "debug_code"} and _wants_run(tool, args):
        running = _runs(permissions, agent_id)
        # Забраненото пускане не спира работата: тогава кодът просто не се пуска и това се казва.
        if running in {"auto_review", "needs_approval"}:
            return max(policy, "needs_approval", key=ORDER.index)
    return policy


def run_choice(permissions: Any, agent_id: str | None) -> str | None:
    """What the owner has decided about running code, under either of its two names. The stricter one wins."""
    chosen = [policy for name in RUNNERS if (policy := permissions.choice(name, agent_id))]
    return max(chosen, key=ORDER.index) if chosen else None


def _runs(permissions: Any, agent_id: str | None) -> str:
    return run_choice(permissions, agent_id) or max((permissions.get_policy(name, agent_id) for name in RUNNERS), key=ORDER.index)


def _codex_policy(policy: str, args: dict[str, Any]) -> str:
    try:
        action = codex.action_name(args.get("action"))
    except codex.CodexError:
        # Непознатото действие няма да свърши нищо; грешката се казва веднага, без да чака човек.
        return "always_allow"
    if action in codex.READ_ACTIONS or (action == "open" and not args.get("source")):
        return "always_allow"
    # Загубената работа не се връща, затова това винаги се пита.
    return "needs_approval" if action == "reset" else policy


def _wants_run(tool: str, args: dict[str, Any]) -> bool:
    value = args.get("run", tool == "debug_code")
    return value.strip().lower() in {"true", "1", "да", "yes"} if isinstance(value, str) else bool(value)


async def call(
    name: str,
    args: dict[str, Any],
    settings: Settings,
    *,
    llm: Any | None = None,
    runner: Any | None = None,
    permissions: Any | None = None,
    agent_id: str | None = None,
    approved: bool = False,
) -> dict[str, Any]:
    def text(key: str, default: str = "") -> str:
        value = args.get(key)
        return default if value is None else str(value)

    language, files = text("language") or "python", _names(args.get("files"))
    if name in RUNNERS:
        return await stoppable(coding.execute_code, settings, code=text("code"), language=language, runner=runner, files=files)
    if name == "analyze_data":
        keys = ("group_by", "agg", "filter", "sort", "limit", "date_by", "sheet")
        given = {key: args.get(key) for key in keys if args.get(key) not in (None, "")}
        return await asyncio.to_thread(
            coding.analyze_data, settings, text("path"), args.get("target"), question=text("question"), **given
        )
    if name == "analyze_statistics":
        given = {key: args.get(key) for key in ("target", "group", "method", "filter", "sheet") if args.get(key) not in (None, "")}
        return await asyncio.to_thread(coding.analyze_statistics, settings, text("path"), text("question"), **given)
    if name == "compute_math":
        return coding.compute_math(text("expression"), args.get("variables") if isinstance(args.get("variables"), dict) else None)
    if name == "codex":
        return await stoppable(codex.dispatch, settings, text("action", "status"), args, approved=approved, runner=runner)
    model = await asyncio.to_thread(codex.coder_model, settings, args.get("model"))
    if name == "explain_code":
        return await coding.explain_code(llm, text("code"), language, model)
    run = _wants_run(name, args) and (permissions is None or _runs(permissions, agent_id) != "blocked")
    if name == "generate_code":
        return await coding.generate_code(llm, text("prompt"), language, model, settings=settings, runner=runner, run=run)
    return await coding.debug_code(
        llm, text("code"), text("error"), language, model, settings=settings, runner=runner, files=files, run=run
    )


def _names(value: Any) -> list[str]:
    """The model writes one file as a plain text now and then."""
    items = value if isinstance(value, list) else [value] if value else []
    return [str(item) for item in items if item]
