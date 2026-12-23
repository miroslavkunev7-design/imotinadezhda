"""What the higher levels add to a finished answer: a second look at it and a check of the code in it.

Both work on what the person is about to read. The second look continues the same conversation with the model, so the
local model reads only the draft again. The code runs in the isolated sandbox, never on the server itself.
"""

from __future__ import annotations

import ast
import asyncio
import json
import logging
import re
import subprocess
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from typing import Any

from core.brain import research_query
from core.naming import NameGuard
from core.permissions import classify_risk, risky_arguments
from core.textmatch import evidence_numbers
from core.tools.code_tools import run_choice

log = logging.getLogger("onyx.strengthen")

Ask = Callable[[list[dict[str, str]]], Awaitable[str]]
# Пуска кода и връща резултата на пясъчника, или вдига CannotRun с причината за човека.
Run = Callable[[str, str], Awaitable[dict[str, Any]]]

FINE = "ДОБРЕ"
# По-къс отговор няма какво да се преглежда.
WORTH_CHARS = 220
SECOND_LOOK = (
    "Прегледай последния си отговор като строг редактор. Верни ли са фактите, числата и сметките? Отговаря ли на целия въпрос? "
    "Има ли нещо, казано като сигурно, без да е? "
    f"Ако всичко е наред, върни само думата {FINE}. Ако не е, върни целия поправен отговор, без да споменаваш прегледа."
)
STRICT_LOOK = " Всяко число, дата, име или правило, за което нямаш опора в данните, отбележи изрично като непроверено."

MAX_FIXES = 2
MAX_BLOCKS = 2
ERROR_CHARS = 1500
CODE_HEAD = "**Проверка на кода:**"
UNCHECKED = f"{CODE_HEAD} не беше довършена, затова го пробвай, преди да разчиташ на него."
_BLOCK = re.compile(r"^```[ \t]*(?P<language>[\w+-]*)[^\n]*\n(?P<code>.*?)^```[ \t]*$", re.DOTALL | re.MULTILINE)
_LANGUAGES = {"python": "python", "py": "python", "python3": "python", "bash": "bash", "sh": "bash", "shell": "bash", "json": "json"}
# Грешки, които идват от изолираната среда, а не от самия код.
_ENVIRONMENT = (
    (re.compile(r"ModuleNotFoundError: No module named '([\w.]+)'"), "иска библиотеката {0}, която я няма в средата за проба"),
    (re.compile(r"EOFError"), "чака въвеждане от клавиатурата"),
    (re.compile(r"Name or service not known|name resolution|NameResolutionError|Network is unreachable|URLError|ConnectionError|"
                r"ConnectionRefusedError|gaierror|ConnectTimeout"), "иска връзка с мрежата"),
    (re.compile(r"FileNotFoundError.*?'([^'\n]{1,80})'"), "иска файла {0}, който го няма тук"),
    (re.compile(r"TclError|no display|cannot connect to X", re.IGNORECASE), "отваря прозорец на екрана"),
    (re.compile(r"KeyError: '([A-Z][A-Z0-9_]{2,})'"), "иска настройката {0}"),
    (re.compile(r"PermissionError|Read-only file system|MemoryError|Killed"), "иска повече права или памет, отколкото има средата за проба"),
    (re.compile(r"the following arguments are required"), "иска параметри при пускането"),
)
_NO_SANDBOX = re.compile(r"docker|Unable to find image|No such file or directory: 'docker'", re.IGNORECASE)


class CannotRun(RuntimeError):
    """The code was not run. The text says why, in words for the person."""


# --------------------------------------------------------------------------- a second look


def worth_second_look(reply: str) -> bool:
    """Short talk has nothing to check. A short answer with a number in it does."""
    return len(reply) >= WORTH_CHARS or (len(reply) >= 60 and bool(re.search(r"\d", reply)))


async def second_look(ask: Ask, messages: list[dict[str, str]], reply: str, strict: bool = False) -> str:
    """The corrected answer, or an empty string when the first one stands."""
    instruction = SECOND_LOOK + (STRICT_LOOK if strict else "")
    said = (await ask([*messages, {"role": "assistant", "content": reply}, {"role": "user", "content": instruction}])).strip()
    if not said or re.match(rf"\W*{FINE}\b", said, re.IGNORECASE) and len(said) < WORTH_CHARS:
        return ""
    # Забележка вместо отговор не бива да замести написаното.
    return said if len(said) >= 0.5 * len(reply) else ""


def keeps_numbers(before: str, after: str, proven: str) -> bool:
    """A rewritten answer may not lose or change the numbers that the calculator gave."""
    return not (evidence_numbers(before) & evidence_numbers(proven)) - evidence_numbers(after)


# --------------------------------------------------------------------------- the code in the answer


@dataclass(frozen=True)
class CodeBlock:
    language: str
    code: str
    start: int
    end: int


def code_blocks(text: str) -> list[CodeBlock]:
    """The blocks that can be checked here. One-line commands and pieces of a console session are not programs."""
    found = []
    for match in _BLOCK.finditer(text):
        language = _LANGUAGES.get(match["language"].lower(), "")
        code = match["code"]
        lines = [line for line in code.splitlines() if line.strip() and not line.strip().startswith("#")]
        if language and len(lines) >= 2 and not code.lstrip().startswith((">>>", "$ ")):
            found.append(CodeBlock(language, code, match.start("code"), match.end("code")))
    longest = sorted(found, key=lambda block: len(block.code), reverse=True)[:MAX_BLOCKS]
    return [block for block in found if block in longest]


def before_code(text: str) -> str:
    """What may be shown while the code waits for its check."""
    return text.split("```", 1)[0].rstrip() if code_blocks(text) else text


def syntax_error(language: str, code: str) -> str:
    """Reads the code without running it. An empty string means that it is well written."""
    try:
        if language == "python":
            ast.parse(code)
        elif language == "json":
            json.loads(code)
        else:
            # „-n“ само чете: нищо от кода не се изпълнява.
            read = subprocess.run(["bash", "-n"], input=code, capture_output=True, text=True, timeout=5, check=False)
            return read.stderr.strip()[-ERROR_CHARS:] if read.returncode else ""
    except (SyntaxError, ValueError) as exc:
        return f"{type(exc).__name__}: {exc}"
    except (OSError, subprocess.SubprocessError):
        return ""
    return ""


async def _trouble(block: CodeBlock, code: str, run: Run | None) -> tuple[str, str, str]:
    """(error in the code, why it was not run, what it printed)."""
    error = await asyncio.to_thread(syntax_error, block.language, code)
    if error or block.language != "python":
        return error, "" if error or block.language == "json" else "командите се пускат само на твоята машина", ""
    if run is None:
        return "", "тук кодът само се чете", ""
    try:
        result = await run(code, block.language)
    except CannotRun as exc:
        return "", str(exc), ""
    printed, errors = str(result.get("stdout") or "").strip(), str(result.get("stderr") or "").strip()
    if not result.get("returncode"):
        return "", "", printed
    if _NO_SANDBOX.search(errors) and "Traceback" not in errors:
        return "", "средата за проба не е включена на сървъра", ""
    last = "\n".join(errors.splitlines()[-3:])
    for pattern, why in _ENVIRONMENT:
        if found := pattern.search(last):
            return "", why.format(*found.groups()), ""
    return errors[-ERROR_CHARS:] or f"кодът спря с код {result['returncode']}", "", ""


def _fix_messages(block: CodeBlock, code: str, error: str, task: str) -> list[dict[str, str]]:
    return [
        {"role": "system", "content": "Ти поправяш код. Връщаш само целия поправен код в един блок, без обяснения. Коментарите остават на езика си."},
        {
            "role": "user",
            "content": f"Задача: {task[:1200]}\n\nКод:\n```{block.language}\n{code}```\n\nГрешка при пробата:\n{error}\n\nПоправи я.",
        },
    ]


def _only_code(said: str) -> str:
    match = _BLOCK.search(said if said.endswith("\n") else f"{said}\n")
    code = match["code"] if match else "" if "```" in said else said.strip()
    return f"{code.rstrip()}\n" if code.strip() else ""


async def check_code(reply: str, task: str, ask: Ask, run: Run | None, tell: Callable[[str], None] = lambda _text: None) -> str:
    """The answer with working code and one honest line about the check. Without code it comes back unchanged."""
    notes: list[str] = []
    blocks = code_blocks(reply)
    for number, block in reversed(list(enumerate(blocks, start=1))):
        tell("Пробвам кода")
        code, fixes = block.code, 0
        error, unrun, printed = await _trouble(block, code, run)
        while error and fixes < MAX_FIXES:
            tell("Поправям кода")
            fixes += 1
            try:
                better = _only_code(await ask(_fix_messages(block, code, error, task)))
            except Exception:  # noqa: BLE001 - без поправка остава написаното и се казва, че не работи
                log.exception("поправката на кода не успя")
                break
            if not better or better == code:
                break
            code = better
            error, unrun, printed = await _trouble(block, code, run)
        if not error:
            reply = reply[: block.start] + code + reply[block.end :]
        which = f"блок {number}: " if len(blocks) > 1 else ""
        notes.insert(0, which + _verdict(error, unrun, printed, 0 if error else fixes))
    return f"{reply.rstrip()}\n\n{CODE_HEAD} {' '.join(notes)}" if notes else reply


def _verdict(error: str, unrun: str, printed: str, fixes: int) -> str:
    if error:
        last = error.strip().splitlines()[-1][:200]
        return f"при пробата дава грешка, която не успях да поправя: `{last}`."
    mended = {0: "", 1: " след една поправка", 2: " след две поправки"}[fixes]
    if unrun:
        return f"написан е правилно{mended}, но не съм го пускал: {unrun}."
    shown = f" Изходът беше: `{' '.join(printed.split())[:160]}`." if printed else ""
    return f"пуснах го в изолирана среда и мина без грешка{mended}.{shown}"


# --------------------------------------------------------------------------- inside a turn of the chat


class LiveText:
    """The words on their way to the screen: no foreign model names, and no code before it was checked."""

    def __init__(self, name: str, subject: bool, hide_code: bool) -> None:
        self._names = NameGuard(name, subject)
        self._hide_code = hide_code
        self._held = ""
        self.hidden = False

    def feed(self, text: str) -> str:
        return self._curtain(self._names.feed(text))

    def finish(self) -> str:
        rest = self._curtain(self._names.finish())
        return rest if self.hidden else rest + self._held

    def _curtain(self, text: str) -> str:
        if not self._hide_code:
            return text
        if self.hidden:
            return ""
        shown, fence, _code = (self._held + text).partition("```")
        self.hidden = bool(fence)
        # Един или два апострофа в края може да са началото на блок код.
        self._held = "" if fence else re.search(r"`*\Z", shown)[0]
        return shown.removesuffix(self._held) if self._held else shown


async def strengthen(engine: Any, turn: Any, emit: Callable[[dict[str, Any]], None]) -> None:
    """The extra work of the chosen level on the finished answer. If it fails, the first answer stays."""
    level = turn.level
    if level.second_pass == "always" and turn.decision.route != "deep" and not turn.refused and worth_second_look(turn.body):
        # Дълбокият път вече е прегледал отговора си.
        try:
            await _look_again(engine, turn, emit)
        except Exception:  # noqa: BLE001 - първият отговор остава
            log.exception("прегледът на отговора не успя")
    if level.code_check and code_blocks(turn.reply):
        reply = turn.reply
        # Ако човекът спре дотук, записаното казва, че кодът не е проверен.
        turn.reply = f"{reply}\n\n{UNCHECKED}"
        try:
            turn.reply = await check_code(
                reply, turn.message, _coder(engine, emit), _sandbox(engine, turn), lambda text: emit({"status": text})
            )
        except Exception:  # noqa: BLE001 - кодът се показва с ясна бележка
            log.exception("проверката на кода не успя")
    if turn.partial.strip() != turn.reply:
        emit({"replace": turn.reply})
        turn.partial = turn.reply


async def _look_again(engine: Any, turn: Any, emit: Callable[[dict[str, Any]], None]) -> None:
    async def ask(messages: list[dict[str, str]]) -> str:
        work = engine.llm.chat(messages, model=turn.decision.model, stream=False)
        return str(await engine._patiently(work, emit, "Преглеждам отговора си"))

    emit({"status": "Преглеждам отговора си"})
    before = turn.body
    said = await second_look(ask, engine._messages(turn), before, turn.strict)
    if not said or "TOOL_CALL" in said or research_query(said):
        return
    better = engine._clean(turn, said)
    ready = " ".join([*turn.blocks, *(json.dumps(item.get("result"), ensure_ascii=False, default=str) for item in turn.tool_results)])
    if not better or not keeps_numbers(before, better, ready):
        turn.body = before
        return
    turn.reply = await engine._logic(turn, better)


def _coder(engine: Any, emit: Callable[[dict[str, Any]], None]) -> Ask:
    async def ask(messages: list[dict[str, str]]) -> str:
        work = engine.llm.chat(messages, model=engine.settings.onyx_coder_model, stream=False)
        return str(await engine._patiently(work, emit, "Поправям кода"))

    return ask


def _sandbox(engine: Any, turn: Any) -> Run:
    """What the owner has decided about running code holds here too. Nothing waits for approval: without the right the code is only read.

    Until there is a decision, choosing this level is the permission: it exists to try the code of its own answer, in a closed
    sandbox without network and files. Commands to the machine and text from outside are never run on their own.
    """
    tool, agent_id = "execute_code", turn.agent_id or None

    async def run(code: str, language: str) -> dict[str, Any]:
        if turn.web_in_prompt:
            raise CannotRun("отговорът стъпва на текст отвън, а такъв код не се пуска сам")
        if turn.allowed and tool not in turn.allowed:
            raise CannotRun("този агент няма право да изпълнява код")
        arguments = {"code": code, "language": language}
        policy = run_choice(engine.permissions, agent_id)
        if policy == "blocked":
            raise CannotRun("този агент няма право да изпълнява код")
        if policy == "needs_approval" or policy == "auto_review" and classify_risk(tool, arguments)[0] or risky_arguments(tool, arguments):
            raise CannotRun("за този агент изпълнението на код иска твоето разрешение, дава се от неговите права")
        done = await engine.tools.run(
            tool, arguments, agent_id=agent_id, conversation_id=str(turn.session_id or "") or None, bypass_policy=policy is None
        )
        if done.get("ok"):
            return done.get("result") or {}
        late = re.search(r"timeout|изтече|навреме|секунди", str(done.get("error") or ""), re.IGNORECASE)
        raise CannotRun("не приключи за времето на пробата" if late else "средата за проба не е включена на сървъра")

    return run
