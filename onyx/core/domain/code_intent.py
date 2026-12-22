"""What a message asks to be done with code or with an attached table, read by rules, without asking the model.

„Пусни този код“, „оправи грешката“, „напиши Python функция“ and „каква е средната цена по район“ with a file go straight
to the tool with the person's exact code, file and question: the model must not retype a program it was given. Anything
less clear is left to the ordinary answer, where the model may still call the same tools.
"""

from __future__ import annotations

import ast
import re
from dataclasses import dataclass, field
from pathlib import PurePosixPath
from typing import Any

from core.tools.code_text import code_blocks, without_blocks
from core.tools.inputs import attached_files

TABLES = {".csv", ".tsv", ".tab", ".xlsx", ".xlsm", ".xls", ".json"}
CODE_TOOLS = {"execute_code", "code_sandbox", "debug_code"}
TABLE_TOOLS = {"analyze_data", "analyze_statistics"}
MAX_TASK = 3000
_RUN = re.compile(r"\b(?:пусни|изпълни|стартирай|пробвай|тествай|run)\b", re.IGNORECASE)
_FIX = re.compile(
    r"\b(?:оправи|поправи|дебъгни|дебъгвай|коригирай|отстрани|debug|fix)\b|\b(?:намери|открий|къде е|каква е)\s+грешк"
    r"|\bзащо\s+(?:този\s+код\s+|това\s+)?(?:не\s+(?:работи|тръгва|минава)|гърми|дава\s+грешка|се\s+чупи)",
    re.IGNORECASE,
)
_NOT_RUN = re.compile(r"\b(?:не\s+(?:го\s+|я\s+|ги\s+)?(?:пускай|изпълнявай|стартирай|пробвай)|без\s+да\s+(?:го\s+|я\s+|ги\s+)?(?:пускаш|изпълняваш|стартираш))", re.IGNORECASE)
_NOT_FIX = re.compile(r"\bне\s+(?:го\s+|я\s+|ги\s+)?(?:оправяй|поправяй|коригирай|променяй|пипай)", re.IGNORECASE)
_WRITE = re.compile(r"\b(?:напиши|направи|създай|генерирай|състави|дай|искам|трябва\s+ми|write)\b", re.IGNORECASE)
_PROVE = re.compile(r"\b(?:провери|пусни|изпълни|тествай|пробвай|сметни|изчисли|покажи\s+(?:ми\s+)?(?:резултат|изход))", re.IGNORECASE)
_LANGUAGES = (
    ("python", r"python|пайтън|питон"),
    ("bash", r"bash|баш\s+скрипт|shell|шел\s+скрипт"),
    ("typescript", r"typescript|тайпскрипт"),
    ("javascript", r"javascript|джаваскрипт|\bjs\b|node\.?js"),
    ("sql", r"\bsql\b"),
    ("html", r"\bhtml\b"),
    ("css", r"\bcss\b"),
    ("php", r"\bphp\b"),
    ("java", r"\bjava\b"),
)
_PROGRAM = re.compile(r"\bскрипт\w{0,3}\b|\bфункция\s*,?\s+която\b|\bпрограм(?:а|ка)\s*,?\s+(?:на\s+\w+\s*,?\s*)?която\s+(?:смята|чете|изчислява|отваря|сортира|превръща|печата)|\bпрограмен\s+код\b", re.IGNORECASE)
_MADE = re.compile(r"\b(?:скрипт|функци|програм|код|клас|заявк|регулярен|страниц)\w*", re.IGNORECASE)
_NUMBERS = re.compile(
    r"\bсредн|\bмедиан|\bсбор|\bсума|\bобщ[аоия]\b|\bколко\b|\bнай-|\bмаксим|\bминим|\bпроцент|\bброй|\bсметни|\bизчисли|\bанализ|\bстатист"
    r"|\bсравни|\bгрупирай|\bразпредел|\bтенденц|\bтренд|\bпо\s+(?:месец|годин|район|град|тип|вид)|\bпървите\s+\d|\bтоп\s+\d|\bподреди|\bотклонени",
    re.IGNORECASE,
)
_TESTED = re.compile(r"\bзначим|\bслучайн|\bстатистически\s+(?:тест|метод|анализ)|\bt-?тест|\banova\b|\bхи[- ]?квадрат|\bкорелац|\bрегреси|\bp-?стойност|\bзависи\b|\bвлия", re.IGNORECASE)
_RELATED = re.compile(r"\bвръзк|\bзависимост", re.IGNORECASE)
_EXPLAIN = re.compile(r"\bобясни|\bзащо\b|\bкакво\s+(?:прави|означава|показва)|\bкоментирай|\bпрепоръч|\bсравни|\?", re.IGNORECASE)
_THE_TABLE = re.compile(r"\b(?:таблица|таблицата|файл|файла|файлът|в\s+него|от\s+него|в\s+нея|от\s+нея|данните)\b", re.IGNORECASE)
# Второ поръчение в същото съобщение или работа в проект: редът на стъпките решава моделът.
_MORE = re.compile(r"\b(?:потърси|провери\s+в\s+интернет|прати|изпрати|напомни|запомни|преведи|презентация|в\s+проекта|хранилище(?:то)?|github)\b", re.IGNORECASE)
_CODE_LINE = re.compile(
    r"^\s*(?:(?:import|from|def|class|for|while|if|elif|else|try|except|finally|with|return|raise|print|echo|async|await|assert|lambda|del|global"
    r"|function|const|let|var|sudo|cd|ls|cat|grep|curl)\b|[A-Za-z_][\w.\[\]'\", ]*\s*[-+*/%]?=[^=]|[A-Za-z_][\w.]*\s*\(|[@#})\]]|\"\"\")"
)
_QUOTED = re.compile(r"(\"\"\".*?\"\"\"|'''.*?'''|\"[^\"\n]*\"|'[^'\n]*'|#.*$)", re.MULTILINE | re.DOTALL)


@dataclass(frozen=True)
class CodeRequest:
    tool: str
    arguments: dict[str, Any]
    # Кодът да се напише за този файл и после да се пусне върху него.
    files: list[str] = field(default_factory=list)
    # Дали освен резултата човекът иска и думи: тогава отговорът се пише от модела върху готовото.
    talk: bool = False


def code_request(message: str, said: list[str] | None = None) -> CodeRequest | None:
    """``said`` is what the person wrote before, the newest last; a table attached there can still be meant."""
    text = message or ""
    if text.lstrip().startswith("/"):
        return None
    files = attached_files([text])
    words = _without_files(text)
    blocks = code_blocks(words)
    if blocks:
        words, code, language = without_blocks(words), blocks[0]["code"], blocks[0]["language"]
    else:
        words, code, language = _loose_code(words)
    if _MORE.search(words):
        return None
    if code:
        return _with_code(words, code, language or _guess(code), files, len(blocks))
    return _table(words, files, said or []) or _new_code(words, files)


def fill_arguments(name: str, arguments: dict[str, Any], said: list[str]) -> dict[str, Any]:
    """The attached file and the person's question, when the model called the right tool but left them out."""
    if name not in CODE_TOOLS | TABLE_TOOLS or not said:
        return arguments
    now = attached_files(said[:1])
    known = list(dict.fromkeys([*now, *attached_files(reversed(said[1:]))]))
    if name in CODE_TOOLS:
        if arguments.get("files"):
            return arguments
        code = str(arguments.get("code") or "")
        files = [item for item in known if PurePosixPath(item).name in code] or now
        return {**arguments, "files": files} if files else arguments
    tables = [item for item in known if PurePosixPath(item).suffix.lower() in TABLES]
    filled = dict(arguments)
    if tables and not any(str(filled.get("path") or "").endswith(PurePosixPath(item).name) for item in tables):
        filled["path"] = tables[0]
    filled.setdefault("question", _without_files(said[0])[:MAX_TASK])
    return filled


def _with_code(words: str, code: str, language: str, files: list[str], count: int) -> CodeRequest | None:
    may_run = not _NOT_RUN.search(words)
    more = {"files": files} if files else {}
    if _FIX.search(words) and not _NOT_FIX.search(words) and count < 2:
        said = " ".join(words.split())[:600]
        run = {} if may_run else {"run": False}
        return CodeRequest("debug_code", {"code": code, "language": language, "error": _symptom(said), **more, **run})
    if _RUN.search(words) and may_run and count < 2:
        return CodeRequest("execute_code", {"code": code, "language": language, **more}, talk=bool(_EXPLAIN.search(words)))
    return None


def _symptom(words: str) -> str:
    """Only what says more than „оправи го“: „трябва да излезе 8“, or a pasted error."""
    rest = _FIX.sub(" ", _RUN.sub(" ", words))
    rest = re.sub(r"\b(?:кода|код|грешката|грешка|грешките|този|това|тази|и|го|провери|проверѝ|дали|работи|моля|те|ми|докато|тръгне|пак|в|на|python|bash)\b", " ", rest, flags=re.IGNORECASE)
    return words if len(re.findall(r"\w{2,}", rest)) > 1 else ""


def _table(words: str, files: list[str], said: list[str]) -> CodeRequest | None:
    tables = [item for item in files if PurePosixPath(item).suffix.lower() in TABLES]
    if not tables and _THE_TABLE.search(words):
        # Най-много три въпроса назад: по-стар файл едва ли е този, за който се пита.
        tables = [item for item in attached_files(reversed(said[-4:])) if PurePosixPath(item).suffix.lower() in TABLES]
    tested, relation = _TESTED.search(words), _RELATED.search(words)
    if not tables or not (tested or relation or _NUMBERS.search(words)):
        return None
    question = " ".join(words.split())[:MAX_TASK]
    language = _language(words)
    if language == "python" or (_PROGRAM.search(words) and not language):
        return CodeRequest("generate_code", {"prompt": question, "language": "python"}, files=tables[:3])
    tool = "analyze_statistics" if tested and not re.search(r"\bсредн|\bсбор|\bмедиан", words, re.IGNORECASE) else "analyze_data"
    return CodeRequest(tool, {"path": tables[0], "question": question}, talk=True)


def _new_code(words: str, files: list[str]) -> CodeRequest | None:
    language = _language(words)
    # „Напиши обява“ и „направи програма за събитието“ не са код.
    if files or not _WRITE.search(words) or not (_PROGRAM.search(words) or (language and _MADE.search(words))):
        return None
    if re.search(r"\b(?:обясни|как\s+се|какво\s+е)\b", words, re.IGNORECASE):
        return None
    language = language or "python"
    run = bool(_PROVE.search(words)) and not _NOT_RUN.search(words) and language in {"python", "bash"}
    return CodeRequest("generate_code", {"prompt": words.strip()[:MAX_TASK], "language": language, **({"run": True} if run else {})})


def _language(words: str) -> str:
    return next((name for name, pattern in _LANGUAGES if re.search(rf"(?:{pattern})", words, re.IGNORECASE)), "")


def _guess(code: str) -> str:
    first = code.lstrip().split("\n", 1)[0]
    if re.match(r"#!.*\b(?:ba)?sh\b|(?:echo|cd|ls|cat|grep|curl|sudo|export|chmod|mkdir)\s", first):
        return "bash"
    return "javascript" if re.match(r"(?:const|let|var|function)\s|console\.", first) else "python"


def _without_files(text: str) -> str:
    return re.sub(r"(?m)^\s*Файл:\s*\S.*$", "", text).strip()


def _loose_code(text: str) -> tuple[str, str, str]:
    """(the words, the code, its language) when the code was pasted without a frame around it."""
    inline = re.findall(r"`([^`\n]{3,})`", text)
    if len(inline) == 1 and _is_code(inline[0]):
        return text.replace(f"`{inline[0]}`", " "), inline[0], ""
    # „Пусни Python: print(1)“
    led = re.match(r"(?s)([^\n:]{3,120}?)\s*:\s+(\S.*)$", text)
    if led and (_RUN.search(led[1]) or _FIX.search(led[1])) and _is_code(led[2]):
        return led[1], led[2].strip(), _language(led[1])
    lines = text.split("\n")
    marked = [index for index, line in enumerate(lines) if _is_code_line(line)]
    if not marked:
        return text, "", ""
    first, last = marked[0], marked[-1]
    inside = lines[first : last + 1]
    # Между редовете с код може да има празни и отстъпени, но не и обикновени изречения.
    if any(line.strip() and not _is_code_line(line) and not line[:1].isspace() for line in inside):
        return text, "", ""
    words = "\n".join([*lines[:first], *lines[last + 1 :]])
    return words, "\n".join(inside), _language(words) if _language(words) in {"python", "bash", "javascript"} else ""


def _is_code(text: str) -> bool:
    lines = [line for line in text.strip().split("\n") if line.strip()]
    if not lines or not _is_code_line(lines[0]):
        return False
    try:
        ast.parse(text)
    except (SyntaxError, ValueError):
        return all(_is_code_line(line) or line[:1].isspace() for line in lines)
    return True


def _is_code_line(line: str) -> bool:
    """Cyrillic outside quotes and comments means a sentence, except for a name in the middle of a real statement."""
    return bool(_CODE_LINE.match(line[:200])) and not re.search(r"[а-яА-Я]{2,}", _QUOTED.sub("", line[:2000]))


